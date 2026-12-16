// src-tauri/src/core/project_index.rs
//! Recorridos rápidos del proyecto en paralelo (búsqueda de contenido y estadísticas).
//! Usan el caminante de `ignore` (el de ripgrep): respeta .gitignore, salta carpetas pesadas
//! y reparte el trabajo entre todos los núcleos.

use ignore::{WalkBuilder, WalkState};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;
use std::time::Instant;

use crate::core::fs::{is_searchable_file, normalize_path_string, SEARCH_IGNORED_DIRS};

/// Tamaño máximo de archivo que se lee para contar líneas o buscar TODO.
const MAX_STATS_FILE_SIZE: u64 = 4 * 1024 * 1024;
const MAX_TODO_HITS: usize = 300;
const MAX_LARGEST: usize = 12;

fn walker(root: &Path, max_depth: usize) -> WalkBuilder {
    let mut builder = WalkBuilder::new(root);

    builder
        .hidden(false)
        .parents(false)
        .ignore(true)
        .git_ignore(true)
        .git_exclude(true)
        .git_global(false)
        .require_git(false)
        .follow_links(false)
        .max_depth(Some(max_depth))
        .threads(
            std::thread::available_parallelism()
                .map(|n| n.get().min(12))
                .unwrap_or(4),
        )
        .filter_entry(|entry| {
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            !(is_dir && SEARCH_IGNORED_DIRS.contains(&entry.file_name().to_str().unwrap_or("")))
        });

    builder
}

/// Lee un archivo de texto: devuelve None si es binario (tiene bytes NUL) o no es UTF-8.
fn read_text(path: &Path, max_size: u64) -> Option<String> {
    let meta = fs::metadata(path).ok()?;

    if meta.len() > max_size {
        return None;
    }

    let mut bytes = Vec::with_capacity(meta.len() as usize);
    fs::File::open(path).ok()?.read_to_end(&mut bytes).ok()?;

    if bytes[..bytes.len().min(8192)].contains(&0) {
        return None;
    }

    String::from_utf8(bytes).ok()
}

// ---------------------------------------------------------------------------
// Búsqueda
// ---------------------------------------------------------------------------

pub fn search(
    root: &Path,
    query: &str,
    max_results: usize,
    max_file_size: u64,
    max_depth: usize,
) -> Vec<crate::core::fs::SearchResult> {
    use crate::core::fs::SearchResult;

    let found = AtomicUsize::new(0);
    let (tx, rx) = mpsc::channel::<SearchResult>();

    walker(root, max_depth).build_parallel().run(|| {
        let tx = tx.clone();
        let found = &found;

        Box::new(move |entry| {
            if found.load(Ordering::Relaxed) >= max_results {
                return WalkState::Quit;
            }

            let Ok(entry) = entry else {
                return WalkState::Continue;
            };

            if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                return WalkState::Continue;
            }

            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let path_text = normalize_path_string(path);

            if name.to_lowercase().contains(query) {
                found.fetch_add(1, Ordering::Relaxed);
                let _ = tx.send(SearchResult {
                    path: path_text.clone(),
                    name: name.clone(),
                    line_number: 0,
                    line_text: path_text.clone(),
                    match_kind: "Archivo".to_string(),
                });
            }

            if !is_searchable_file(path) {
                return WalkState::Continue;
            }

            let Some(content) = read_text(path, max_file_size) else {
                return WalkState::Continue;
            };

            // Filtro rápido: una sola pasada sobre todo el archivo antes de mirar línea por línea.
            let lower = content.to_lowercase();

            if !lower.contains(query) {
                return WalkState::Continue;
            }

            for (index, (line, lower_line)) in content.lines().zip(lower.lines()).enumerate() {
                if !lower_line.contains(query) {
                    continue;
                }

                if found.fetch_add(1, Ordering::Relaxed) >= max_results {
                    return WalkState::Quit;
                }

                let _ = tx.send(SearchResult {
                    path: path_text.clone(),
                    name: name.clone(),
                    line_number: index + 1,
                    line_text: line.trim().chars().take(220).collect(),
                    match_kind: "Contenido".to_string(),
                });
            }

            WalkState::Continue
        })
    });

    drop(tx);

    let mut results: Vec<SearchResult> = rx.into_iter().collect();
    results.sort_by(|a, b| a.path.cmp(&b.path).then(a.line_number.cmp(&b.line_number)));
    results.truncate(max_results);
    results
}

// ---------------------------------------------------------------------------
// Estadísticas del proyecto
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct LanguageStat {
    pub ext: String,
    pub files: usize,
    pub lines: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct FileStat {
    pub path: String,
    pub lines: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct TodoHit {
    pub path: String,
    pub line: usize,
    pub kind: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectStats {
    pub files: usize,
    pub text_files: usize,
    pub dirs: usize,
    pub bytes: u64,
    pub lines: u64,
    pub todos: usize,
    pub languages: Vec<LanguageStat>,
    pub largest: Vec<FileStat>,
    pub todo_hits: Vec<TodoHit>,
    pub elapsed_ms: u128,
}

enum Item {
    Dir,
    File {
        path: String,
        ext: String,
        bytes: u64,
        lines: Option<u64>,
        todos: Vec<(usize, String, String)>,
    },
}

fn extension_of(path: &Path) -> String {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");

    match name {
        "Dockerfile" | "Makefile" | "Cargo.lock" | "PKGBUILD" => return name.to_lowercase(),
        _ => {}
    }

    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_else(|| "(sin ext)".to_string())
}

fn todo_kind(line: &str) -> Option<&'static str> {
    ["TODO", "FIXME", "HACK", "XXX"].into_iter().find(|tag| {
        line.match_indices(tag).any(|(i, _)| {
            let before = line[..i].chars().next_back();
            let after = line[i + tag.len()..].chars().next();
            !before.map(|c| c.is_alphanumeric() || c == '_').unwrap_or(false)
                && !after.map(|c| c.is_alphanumeric() || c == '_').unwrap_or(false)
        })
    })
}

pub fn project_stats(root: &Path) -> ProjectStats {
    let started = Instant::now();
    let (tx, rx) = mpsc::channel::<Item>();

    walker(root, 64).build_parallel().run(|| {
        let tx = tx.clone();

        Box::new(move |entry| {
            let Ok(entry) = entry else {
                return WalkState::Continue;
            };

            if entry.depth() == 0 {
                return WalkState::Continue;
            }

            let Some(file_type) = entry.file_type() else {
                return WalkState::Continue;
            };

            if file_type.is_dir() {
                let _ = tx.send(Item::Dir);
                return WalkState::Continue;
            }

            if !file_type.is_file() {
                return WalkState::Continue;
            }

            let path = entry.path();
            let bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
            let mut lines = None;
            let mut todos = Vec::new();

            if is_searchable_file(path) {
                if let Some(text) = read_text(path, MAX_STATS_FILE_SIZE) {
                    let count = text.as_bytes().iter().filter(|&&b| b == b'\n').count() as u64;
                    lines = Some(if !text.is_empty() && !text.ends_with('\n') { count + 1 } else { count });

                    if text.contains("TODO") || text.contains("FIXME") || text.contains("HACK") || text.contains("XXX") {
                        for (index, line) in text.lines().enumerate() {
                            if let Some(kind) = todo_kind(line) {
                                todos.push((index + 1, kind.to_string(), line.trim().chars().take(180).collect()));
                            }
                        }
                    }
                }
            }

            let _ = tx.send(Item::File {
                path: normalize_path_string(path),
                ext: extension_of(path),
                bytes,
                lines,
                todos,
            });

            WalkState::Continue
        })
    });

    drop(tx);

    let mut stats = ProjectStats {
        files: 0,
        text_files: 0,
        dirs: 0,
        bytes: 0,
        lines: 0,
        todos: 0,
        languages: Vec::new(),
        largest: Vec::new(),
        todo_hits: Vec::new(),
        elapsed_ms: 0,
    };
    let mut languages: HashMap<String, LanguageStat> = HashMap::new();
    let mut largest: Vec<FileStat> = Vec::new();

    for item in rx {
        match item {
            Item::Dir => stats.dirs += 1,
            Item::File { path, ext, bytes, lines, todos } => {
                stats.files += 1;
                stats.bytes += bytes;

                let lang = languages.entry(ext.clone()).or_insert_with(|| LanguageStat {
                    ext,
                    files: 0,
                    lines: 0,
                    bytes: 0,
                });
                lang.files += 1;
                lang.bytes += bytes;

                if let Some(lines) = lines {
                    stats.text_files += 1;
                    stats.lines += lines;
                    lang.lines += lines;
                    largest.push(FileStat { path: path.clone(), lines, bytes });
                }

                stats.todos += todos.len();

                for (line, kind, text) in todos {
                    if stats.todo_hits.len() < MAX_TODO_HITS {
                        stats.todo_hits.push(TodoHit { path: path.clone(), line, kind, text });
                    }
                }
            }
        }
    }

    largest.sort_by(|a, b| b.lines.cmp(&a.lines));
    largest.truncate(MAX_LARGEST);

    let mut languages: Vec<LanguageStat> = languages.into_values().collect();
    languages.sort_by(|a, b| b.lines.cmp(&a.lines).then(b.files.cmp(&a.files)));

    stats.todo_hits.sort_by(|a, b| a.path.cmp(&b.path).then(a.line.cmp(&b.line)));
    stats.languages = languages;
    stats.largest = largest;
    stats.elapsed_ms = started.elapsed().as_millis();
    stats
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("aurelius-index-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        fs::write(dir.join("src/main.js"), "const a = 1;\n// TODO: revisar\nconsole.log(a);\n").unwrap();
        fs::write(dir.join("src/lib.rs"), "fn main() {\n    // FIXME algo\n}").unwrap();
        fs::write(dir.join("node_modules/pkg/index.js"), "console.log('no contar');\n").unwrap();
        fs::write(dir.join("logo.bin"), [0u8, 1, 2, 3]).unwrap();
        fs::write(dir.join(".gitignore"), "ignorado.txt\n").unwrap();
        fs::write(dir.join("ignorado.txt"), "console.log\n").unwrap();
        dir
    }

    #[test]
    fn stats_cuentan_lineas_y_todos() {
        let dir = fixture();
        let stats = project_stats(&dir);

        // src/main.js, src/lib.rs, logo.bin, .gitignore (node_modules e ignorado.txt quedan fuera)
        assert_eq!(stats.files, 4, "{:?}", stats.largest);
        assert_eq!(stats.todos, 2);
        assert_eq!(stats.lines, 3 + 3 + 1);
        assert!(stats.languages.iter().any(|l| l.ext == "js" && l.lines == 3));
        assert!(!stats.largest.iter().any(|f| f.path.contains("node_modules")));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn busqueda_respeta_gitignore_y_ordena() {
        let dir = fixture();
        let results = search(&dir, "console.log", 50, 640 * 1024, 12);

        assert_eq!(results.len(), 1, "{:?}", results);
        assert!(results[0].path.ends_with("src/main.js"));
        assert_eq!(results[0].line_number, 3);

        let by_name = search(&dir, "lib.rs", 50, 640 * 1024, 12);
        assert!(by_name.iter().any(|r| r.match_kind == "Archivo"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn todo_kind_exige_palabra_completa() {
        assert_eq!(todo_kind("// TODO: x"), Some("TODO"));
        assert_eq!(todo_kind("let todos = TODOS;"), None);
        assert_eq!(todo_kind("FIXME"), Some("FIXME"));
    }
}
