package com.aurelius.ide;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.speech.RecognizerIntent;
import android.view.HapticFeedbackConstants;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Puente JS ⇄ Android. Todas las operaciones son asíncronas: JS llama a
 * {@code call(token, id, método, argsJson)} y el resultado vuelve por
 * {@code window.__aurNative.done(id, ok, json)}. Los flujos (terminal, HTTP)
 * se emiten como eventos con {@code window.__aurNative.event(tipo, json)}.
 */
final class NativeBridge {

    private static final int REQ_IMPORT_FILES = 4101;
    private static final int REQ_IMPORT_TREE = 4102;
    private static final int REQ_IMPORT_ZIP = 4103;
    private static final int REQ_EXPORT_ZIP = 4104;
    private static final int REQ_EXPORT_FILE = 4105;
    private static final int REQ_EXPORT_TREE = 4106;
    private static final int REQ_EXPORT_TEXT = 4107;
    private static final int REQ_IMPORT_TEXT = 4108;
    private static final int REQ_VOICE = 4109;

    private static final long MAX_TEXT = 8L * 1024 * 1024;
    private static final Set<String> SKIP_DIRS = new HashSet<>(Arrays.asList(
            ".git", "node_modules", ".gradle", "build", "dist", "target", ".next", ".cache", "__pycache__", ".venv"));

    private final Activity activity;
    private final WebView web;
    private Handler uiHandler;

    private synchronized Handler ui() {
        if (uiHandler == null) uiHandler = new Handler(Looper.getMainLooper());
        return uiHandler;
    }
    private final ExecutorService io = Executors.newFixedThreadPool(3);
    private final ExecutorService streams = Executors.newCachedThreadPool();
    private final File workspace;
    private final String token;
    private final SharedPreferences prefs;

    private final Map<String, ShellSession> shells = new ConcurrentHashMap<>();
    private final Map<String, HttpStream> https = new ConcurrentHashMap<>();
    private final Map<Integer, Pending> pending = new HashMap<>();

    private static final class Pending {
        final String callId;
        final JSONObject args;

        Pending(String callId, JSONObject args) {
            this.callId = callId;
            this.args = args;
        }
    }

    NativeBridge(Activity activity, WebView web) {
        this(activity, web, new File(activity.getFilesDir(), "workspace"),
                activity.getSharedPreferences("aurelius", Context.MODE_PRIVATE));
    }

    /** Constructor de pruebas: solo archivos, búsqueda, zip, terminal y HTTP (sin Activity ni WebView). */
    NativeBridge(File workspaceDir) {
        this(null, null, workspaceDir, null);
    }

    private NativeBridge(Activity activity, WebView web, File workspaceDir, SharedPreferences prefs) {
        this.activity = activity;
        this.web = web;
        this.workspace = workspaceDir;
        //noinspection ResultOfMethodCallIgnored
        workspace.mkdirs();
        this.prefs = prefs;
        byte[] b = new byte[24];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x));
        this.token = sb.toString();
    }

    File workspaceRoot() {
        return workspace;
    }

    String token() {
        return token;
    }

    void shutdown() {
        for (ShellSession s : shells.values()) s.kill();
        for (HttpStream h : https.values()) h.abort();
        io.shutdownNow();
        streams.shutdownNow();
    }

    /* ------------------------------------------------------------------ */
    /* Entrada desde JS                                                    */
    /* ------------------------------------------------------------------ */

    @JavascriptInterface
    public String info() {
        try {
            JSONObject o = new JSONObject();
            o.put("platform", "android");
            o.put("api", Build.VERSION.SDK_INT);
            o.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            o.put("workspace", workspace.getAbsolutePath());
            o.put("version", activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionName);
            return o.toString();
        } catch (Exception e) {
            return "{\"platform\":\"android\"}";
        }
    }

    @JavascriptInterface
    public void call(final String tok, final String id, final String method, final String argsJson) {
        if (!token.equals(tok)) return; // marcos sin token (vista previa) no pueden usar el puente
        io.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    JSONObject args = argsJson == null || argsJson.isEmpty() ? new JSONObject() : new JSONObject(argsJson);
                    Object result = dispatch(id, method, args);
                    if (result != DEFERRED) done(id, true, result);
                } catch (Throwable e) {
                    String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    done(id, false, msg);
                }
            }
        });
    }

    private static final Object DEFERRED = new Object();

    Object dispatch(String id, String method, JSONObject a) throws Exception {
        switch (method) {
            case "fs.list": return list(a.optString("path"));
            case "fs.tree": return tree(a.optString("path"), a.optInt("limit", 20000));
            case "fs.read": return read(a.optString("path"));
            case "fs.write": write(a.optString("path"), a.optString("text")); return stat(a.optString("path"));
            case "fs.mkdir": mkdirs(resolve(a.optString("path"))); return true;
            case "fs.delete": deleteRec(resolve(a.optString("path"))); return true;
            case "fs.rename": return rename(a.optString("from"), a.optString("to"));
            case "fs.copy": copyRec(resolve(a.optString("from")), resolve(a.optString("to"))); return true;
            case "fs.stat": return stat(a.optString("path"));
            case "fs.search": return search(a);
            case "clipboard.set": setClipboard(a.optString("text")); return true;
            case "clipboard.get": return getClipboard();
            case "app.theme": ((MainActivity) activity).applyTheme(a.optString("bg"), a.optBoolean("light")); return true;
            case "app.haptic": haptic(); return true;
            case "app.open": ((MainActivity) activity).openExternal(a.optString("url")); return true;
            case "app.share": share(a); return true;
            case "app.keepAwake": ((MainActivity) activity).setKeepAwake(a.optBoolean("on")); return true;
            case "app.fullscreen": ((MainActivity) activity).setFullscreen(a.optBoolean("on")); return true;
            case "fs.du": return du(a.optString("path"));
            case "fs.readB64": return readB64(a.optString("path"));
            case "fs.writeB64": writeB64(a.optString("path"), a.optString("b64")); return true;
            case "fs.readMany": return readMany(a.optJSONArray("paths"));
            case "app.exit": activity.runOnUiThread(new Runnable() { public void run() { activity.finishAndRemoveTask(); } }); return true;
            case "shell.open": return shellOpen(a);
            case "shell.write": shellWrite(a); return true;
            case "shell.kill": shellKill(a.optString("id")); return true;
            case "http.request": httpRequest(a); return true;
            case "http.abort": httpAbort(a.optString("id")); return true;
            case "import.files": return startPicker(id, a, REQ_IMPORT_FILES);
            case "import.folder": return startPicker(id, a, REQ_IMPORT_TREE);
            case "import.zip": return startPicker(id, a, REQ_IMPORT_ZIP);
            case "export.zip": return startPicker(id, a, REQ_EXPORT_ZIP);
            case "export.file": return startPicker(id, a, REQ_EXPORT_FILE);
            case "export.folder": return startPicker(id, a, REQ_EXPORT_TREE);
            case "export.text": return startPicker(id, a, REQ_EXPORT_TEXT);
            case "import.text": return startPicker(id, a, REQ_IMPORT_TEXT);
            case "voice.available": return voiceAvailable();
            case "voice.listen":
                if (!voiceAvailable()) throw new IOException("Este dispositivo no tiene reconocimiento de voz");
                return startPicker(id, a, REQ_VOICE);
            case "sync.info": return syncInfo(a.optString("project"));
            case "sync.push": return syncPush(a.optString("project"));
            case "sync.pull": return syncPull(a.optString("project"));
            default: throw new IllegalArgumentException("Método desconocido: " + method);
        }
    }

    /* ------------------------------------------------------------------ */
    /* Salida hacia JS                                                     */
    /* ------------------------------------------------------------------ */

    private void done(String id, boolean ok, Object result) {
        String json;
        if (result instanceof JSONObject || result instanceof JSONArray) json = result.toString();
        else if (result instanceof String) json = JSONObject.quote((String) result);
        else if (result == null) json = "null";
        else json = String.valueOf(result);
        js("window.__aurNative&&__aurNative.done(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(json) + ")");
    }

    /** Emite un evento; {@code json} debe ser JSON válido. */
    void emit(String type, String json) {
        js("window.__aurNative&&__aurNative.event(" + JSONObject.quote(type) + "," + JSONObject.quote(json) + ")");
    }

    /** Destino de los mensajes hacia JS (en las pruebas se sustituye para capturarlos). */
    interface Sink {
        void send(String code);
    }

    private volatile Sink sink;

    void setSink(Sink s) {
        sink = s;
    }

    private void js(final String code) {
        Sink s = sink;
        if (s != null) {
            s.send(code);
            return;
        }
        ui().post(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript(code, null);
            }
        });
    }

    /* ------------------------------------------------------------------ */
    /* Sistema de archivos (rutas relativas al workspace)                  */
    /* ------------------------------------------------------------------ */

    private File resolve(String rel) throws IOException {
        if (rel == null) rel = "";
        File f = new File(workspace, rel);
        String root = workspace.getCanonicalPath();
        String canon = f.getCanonicalPath();
        if (!canon.equals(root) && !canon.startsWith(root + File.separator)) {
            throw new SecurityException("Ruta fuera del workspace");
        }
        return f;
    }

    private String relative(File f) throws IOException {
        String root = workspace.getCanonicalPath();
        String canon = f.getCanonicalPath();
        if (canon.equals(root)) return "";
        return canon.substring(root.length() + 1);
    }

    private JSONObject entry(File f) throws Exception {
        JSONObject o = new JSONObject();
        o.put("name", f.getName());
        o.put("path", relative(f));
        o.put("dir", f.isDirectory());
        o.put("size", f.isDirectory() ? 0 : f.length());
        o.put("mtime", f.lastModified());
        return o;
    }

    private static File[] sorted(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return new File[0];
        Arrays.sort(files, new Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                if (a.isDirectory() != b.isDirectory()) return a.isDirectory() ? -1 : 1;
                return a.getName().compareToIgnoreCase(b.getName());
            }
        });
        return files;
    }

    private JSONArray list(String rel) throws Exception {
        File dir = resolve(rel);
        JSONArray out = new JSONArray();
        if (!dir.isDirectory()) return out;
        for (File f : sorted(dir)) out.put(entry(f));
        return out;
    }

    private JSONArray tree(String rel, int limit) throws Exception {
        JSONArray out = new JSONArray();
        walk(resolve(rel), out, limit);
        return out;
    }

    private void walk(File dir, JSONArray out, int limit) throws Exception {
        for (File f : sorted(dir)) {
            if (out.length() >= limit) return;
            if (f.isDirectory()) {
                if (SKIP_DIRS.contains(f.getName())) continue;
                walk(f, out, limit);
            } else {
                out.put(relative(f));
            }
        }
    }

    /** Lectura binaria (Git, imágenes): contenido en base64. */
    private JSONObject readB64(String rel) throws Exception {
        File f = resolve(rel);
        if (!f.isFile()) throw new IOException("ENOENT: " + rel);
        JSONObject o = new JSONObject();
        o.put("b64", android.util.Base64.encodeToString(readAll(new FileInputStream(f)), android.util.Base64.NO_WRAP));
        o.put("size", f.length());
        o.put("mtime", f.lastModified());
        return o;
    }

    private void writeB64(String rel, String b64) throws Exception {
        File f = resolve(rel);
        mkdirs(f.getParentFile());
        byte[] data = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
        try (OutputStream out = new FileOutputStream(f)) {
            out.write(data);
        }
    }

    /** Varias lecturas de texto en una sola llamada (menos viajes por el puente). */
    private JSONObject readMany(JSONArray paths) throws Exception {
        JSONObject o = new JSONObject();
        if (paths == null) return o;
        for (int i = 0; i < paths.length(); i++) {
            String p = paths.optString(i);
            try {
                JSONObject r = read(p);
                o.put(p, r.has("text") ? r.get("text") : JSONObject.NULL);
            } catch (Exception e) {
                o.put(p, JSONObject.NULL);
            }
        }
        return o;
    }

    /** Archivos, carpetas y bytes de una carpeta (para el panel de inicio). */
    private JSONObject du(String rel) throws Exception {
        long[] acc = new long[3];
        duWalk(resolve(rel), acc, 0);
        JSONObject o = new JSONObject();
        o.put("files", acc[0]);
        o.put("dirs", acc[1]);
        o.put("bytes", acc[2]);
        o.put("mtime", resolve(rel).lastModified());
        return o;
    }

    private void duWalk(File dir, long[] acc, int depth) {
        File[] kids = dir.listFiles();
        if (kids == null || depth > 24) return;
        for (File f : kids) {
            if (f.isDirectory()) {
                if (SKIP_DIRS.contains(f.getName())) continue;
                acc[1]++;
                duWalk(f, acc, depth + 1);
            } else {
                acc[0]++;
                acc[2] += f.length();
            }
        }
    }

    private JSONObject stat(String rel) throws Exception {
        File f = resolve(rel);
        if (!f.exists()) {
            JSONObject o = new JSONObject();
            o.put("exists", false);
            return o;
        }
        JSONObject o = entry(f);
        o.put("exists", true);
        return o;
    }

    private JSONObject read(String rel) throws Exception {
        File f = resolve(rel);
        if (!f.isFile()) throw new IOException("No existe: " + rel);
        JSONObject o = new JSONObject();
        o.put("size", f.length());
        o.put("mtime", f.lastModified());
        if (f.length() > MAX_TEXT) {
            o.put("tooLarge", true);
            return o;
        }
        byte[] data = readAll(new FileInputStream(f));
        int probe = Math.min(data.length, 8000);
        for (int i = 0; i < probe; i++) {
            if (data[i] == 0) {
                o.put("binary", true);
                return o;
            }
        }
        o.put("text", new String(data, StandardCharsets.UTF_8));
        return o;
    }

    private void write(String rel, String text) throws Exception {
        File f = resolve(rel);
        mkdirs(f.getParentFile());
        File tmp = new File(f.getParentFile(), "." + f.getName() + ".aurtmp");
        try (OutputStream out = new FileOutputStream(tmp)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.flush();
        }
        if (!tmp.renameTo(f)) {
            try (OutputStream out = new FileOutputStream(f)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private static void mkdirs(File dir) throws IOException {
        if (dir != null && !dir.isDirectory() && !dir.mkdirs()) throw new IOException("No se pudo crear " + dir.getName());
    }

    private static void deleteRec(File f) throws IOException {
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRec(k);
        }
        if (f.exists() && !f.delete()) throw new IOException("No se pudo borrar " + f.getName());
    }

    private JSONObject rename(String from, String to) throws Exception {
        File a = resolve(from);
        File b = resolve(to);
        if (!a.exists()) throw new IOException("No existe: " + from);
        if (b.exists()) throw new IOException("Ya existe: " + to);
        mkdirs(b.getParentFile());
        if (!a.renameTo(b)) throw new IOException("No se pudo renombrar");
        return entry(b);
    }

    private static void copyRec(File from, File to) throws IOException {
        if (from.isDirectory()) {
            mkdirs(to);
            File[] kids = from.listFiles();
            if (kids != null) for (File k : kids) copyRec(k, new File(to, k.getName()));
        } else {
            mkdirs(to.getParentFile());
            try (InputStream in = new FileInputStream(from); OutputStream out = new FileOutputStream(to)) {
                pipe(in, out);
            }
        }
    }

    private JSONArray search(JSONObject a) throws Exception {
        String query = a.optString("query");
        boolean regex = a.optBoolean("regex");
        boolean caseSensitive = a.optBoolean("caseSensitive");
        int max = a.optInt("max", 500);
        int flags = caseSensitive ? 0 : Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
        Pattern p = Pattern.compile(regex ? query : Pattern.quote(query), flags);
        JSONArray out = new JSONArray();
        List<File> files = new ArrayList<>();
        collect(resolve(a.optString("path")), files);
        for (File f : files) {
            if (out.length() >= max) break;
            if (f.length() > 2 * 1024 * 1024) continue;
            byte[] data = readAll(new FileInputStream(f));
            boolean binary = false;
            for (int i = 0; i < Math.min(data.length, 4000); i++) if (data[i] == 0) { binary = true; break; }
            if (binary) continue;
            String[] lines = new String(data, StandardCharsets.UTF_8).split("\n", -1);
            for (int i = 0; i < lines.length && out.length() < max; i++) {
                Matcher m = p.matcher(lines[i]);
                if (m.find()) {
                    JSONObject o = new JSONObject();
                    o.put("path", relative(f));
                    o.put("line", i + 1);
                    o.put("col", m.start());
                    o.put("len", Math.max(1, m.end() - m.start()));
                    String text = lines[i];
                    if (text.length() > 300) text = text.substring(0, 300);
                    o.put("text", text);
                    out.put(o);
                }
            }
        }
        return out;
    }

    private void collect(File dir, List<File> out) {
        for (File f : sorted(dir)) {
            if (f.isDirectory()) {
                if (!SKIP_DIRS.contains(f.getName())) collect(f, out);
            } else {
                out.add(f);
            }
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        try (InputStream is = in) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            pipe(is, bo);
            return bo.toByteArray();
        }
    }

    private static void pipe(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    /* ------------------------------------------------------------------ */
    /* Portapapeles, vibración y compartir                                 */
    /* ------------------------------------------------------------------ */

    private void setClipboard(final String text) {
        ui().post(new Runnable() {
            @Override
            public void run() {
                ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Aurelius", text));
            }
        });
    }

    private String getClipboard() throws Exception {
        final String[] out = {""};
        final Object lock = new Object();
        synchronized (lock) {
            ui().post(new Runnable() {
                @Override
                public void run() {
                    try {
                        ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip().getItemCount() > 0) {
                            CharSequence t = cm.getPrimaryClip().getItemAt(0).coerceToText(activity);
                            out[0] = t == null ? "" : t.toString();
                        }
                    } catch (Exception ignored) {
                        // sin permiso o vacío
                    }
                    synchronized (lock) {
                        lock.notifyAll();
                    }
                }
            });
            lock.wait(2000);
        }
        return out[0];
    }

    private void haptic() {
        ui().post(new Runnable() {
            @Override
            public void run() {
                web.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            }
        });
    }

    private void share(JSONObject a) {
        final String chooser = a.optString("chooser", "Compartir");
        final Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_SUBJECT, a.optString("title"));
        send.putExtra(Intent.EXTRA_TEXT, a.optString("text"));
        ui().post(new Runnable() {
            @Override
            public void run() {
                activity.startActivity(Intent.createChooser(send, chooser));
            }
        });
    }

    /* ------------------------------------------------------------------ */
    /* Terminal: un /system/bin/sh persistente por sesión                  */
    /* ------------------------------------------------------------------ */

    private JSONObject shellOpen(JSONObject a) throws Exception {
        String id = a.optString("id");
        File cwd = resolve(a.optString("cwd"));
        Map<String, String> env = new HashMap<>();
        env.put("HOME", workspace.getAbsolutePath());
        env.put("TMPDIR", activity.getCacheDir().getAbsolutePath());
        env.put("TERM", "dumb");
        env.put("WORKSPACE", workspace.getAbsolutePath());
        ShellSession s = new ShellSession(id, cwd, env, new ShellSession.Listener() {
            @Override
            public void onOutput(String sid, String chunk) {
                emit("shell", "{\"id\":" + JSONObject.quote(sid) + ",\"type\":\"data\",\"data\":" + JSONObject.quote(chunk) + "}");
            }

            @Override
            public void onExit(String sid, int code) {
                shells.remove(sid);
                emit("shell", "{\"id\":" + JSONObject.quote(sid) + ",\"type\":\"exit\",\"code\":" + code + "}");
            }
        });
        ShellSession old = shells.put(id, s);
        if (old != null) old.kill();
        s.start(streams);
        JSONObject o = new JSONObject();
        o.put("id", id);
        o.put("home", workspace.getAbsolutePath());
        return o;
    }

    private void shellWrite(JSONObject a) throws IOException {
        ShellSession s = shells.get(a.optString("id"));
        if (s == null) throw new IOException("La sesión terminó");
        s.write(a.optString("data"));
    }

    private void shellKill(String id) {
        ShellSession s = shells.remove(id);
        if (s != null) s.kill();
    }

    /* ------------------------------------------------------------------ */
    /* HTTP nativo (sin CORS) con streaming para la IA                     */
    /* ------------------------------------------------------------------ */

    private void httpRequest(JSONObject a) {
        final String id = a.optString("id");
        final HttpStream h = new HttpStream(id, a, new HttpStream.Listener() {
            @Override
            public void onEvent(String json) {
                emit("http", json);
            }

            @Override
            public void onClose(String hid) {
                https.remove(hid);
            }
        });
        https.put(id, h);
        streams.execute(h);
    }

    private void httpAbort(String id) {
        HttpStream h = https.remove(id);
        if (h != null) h.abort();
    }

    /* ------------------------------------------------------------------ */
    /* Importar / exportar con el selector del sistema (SAF)               */
    /* ------------------------------------------------------------------ */

    private Object startPicker(String callId, JSONObject a, final int req) {
        final Intent i;
        switch (req) {
            case REQ_IMPORT_FILES:
                i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                break;
            case REQ_IMPORT_ZIP:
                i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/zip", "application/x-zip-compressed", "application/octet-stream"});
                break;
            case REQ_IMPORT_TREE:
            case REQ_EXPORT_TREE:
                i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                i.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                        | Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                break;
            case REQ_IMPORT_TEXT:
                i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/*", "application/octet-stream"});
                break;
            case REQ_EXPORT_TEXT:
                i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(a.optString("mime", "application/json"));
                i.putExtra(Intent.EXTRA_TITLE, a.optString("name", "aurelius.json"));
                break;
            case REQ_VOICE:
                // Reconocedor de voz del sistema: no requiere el permiso de micrófono en la app.
                i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
                if (!a.optString("lang").isEmpty()) {
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, a.optString("lang"));
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, a.optString("lang"));
                }
                if (!a.optString("prompt").isEmpty()) i.putExtra(RecognizerIntent.EXTRA_PROMPT, a.optString("prompt"));
                break;
            case REQ_EXPORT_ZIP:
                i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("application/zip");
                i.putExtra(Intent.EXTRA_TITLE, a.optString("name", "proyecto") + ".zip");
                break;
            default:
                i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_TITLE, a.optString("name", "archivo.txt"));
                break;
        }
        synchronized (pending) {
            pending.put(req, new Pending(callId, a));
        }
        ui().post(new Runnable() {
            @Override
            public void run() {
                try {
                    activity.startActivityForResult(i, req);
                } catch (Exception e) {
                    onActivityResult(req, Activity.RESULT_CANCELED, null);
                }
            }
        });
        return DEFERRED;
    }

    private boolean voiceAvailable() {
        Intent probe = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        return !activity.getPackageManager().queryIntentActivities(probe, 0).isEmpty();
    }

    void onActivityResult(final int req, final int resultCode, final Intent data) {
        final Pending p;
        synchronized (pending) {
            p = pending.remove(req);
        }
        if (p == null) return;
        if (resultCode != Activity.RESULT_OK || data == null) {
            done(p.callId, true, null); // cancelado
            return;
        }
        io.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    done(p.callId, true, handlePicked(req, p.args, data));
                } catch (Throwable e) {
                    done(p.callId, false, e.getMessage() != null ? e.getMessage() : e.toString());
                }
            }
        });
    }

    private Object handlePicked(int req, JSONObject a, Intent data) throws Exception {
        if (req == REQ_VOICE) {
            JSONArray out = new JSONArray();
            ArrayList<String> results = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (results != null) for (String r : results) out.put(r);
            return out;
        }
        ContentResolver cr = activity.getContentResolver();
        switch (req) {
            case REQ_IMPORT_FILES: {
                File dest = resolve(a.optString("dest"));
                mkdirs(dest);
                List<Uri> uris = new ArrayList<>();
                if (data.getClipData() != null) {
                    for (int k = 0; k < data.getClipData().getItemCount(); k++) uris.add(data.getClipData().getItemAt(k).getUri());
                } else if (data.getData() != null) {
                    uris.add(data.getData());
                }
                JSONArray out = new JSONArray();
                for (Uri u : uris) {
                    File f = uniqueFile(dest, safeName(displayName(u)));
                    try (InputStream in = cr.openInputStream(u); OutputStream os = new FileOutputStream(f)) {
                        if (in == null) continue;
                        pipe(in, os);
                    }
                    out.put(relative(f));
                }
                return out;
            }
            case REQ_IMPORT_ZIP: {
                Uri u = data.getData();
                String base = safeName(displayName(u)).replaceAll("(?i)\\.zip$", "");
                File dest = uniqueFile(workspace, base.isEmpty() ? "proyecto" : base);
                mkdirs(dest);
                try (InputStream in = cr.openInputStream(u)) {
                    unzip(in, dest);
                }
                flattenSingleRoot(dest);
                return relative(dest);
            }
            case REQ_IMPORT_TREE: {
                Uri tree = data.getData();
                persist(tree);
                String name = safeName(treeName(tree));
                File dest = uniqueFile(workspace, name.isEmpty() ? "carpeta" : name);
                mkdirs(dest);
                int[] count = {0};
                copyFromTree(cr, tree, DocumentsContract.getTreeDocumentId(tree), dest, count);
                prefs.edit().putString("link:" + dest.getName(), tree.toString()).apply();
                JSONObject o = new JSONObject();
                o.put("project", relative(dest));
                o.put("files", count[0]);
                return o;
            }
            case REQ_EXPORT_TREE: {
                Uri tree = data.getData();
                persist(tree);
                String project = a.optString("project");
                prefs.edit().putString("link:" + project, tree.toString()).apply();
                return syncPush(project);
            }
            case REQ_EXPORT_ZIP: {
                File src = resolve(a.optString("path"));
                try (OutputStream os = cr.openOutputStream(data.getData(), "wt")) {
                    if (os == null) throw new IOException("Destino no disponible");
                    ZipOutputStream zip = new ZipOutputStream(os);
                    zipRec(zip, src, src.getName());
                    zip.finish();
                }
                return true;
            }
            case REQ_EXPORT_TEXT: {
                try (OutputStream os = cr.openOutputStream(data.getData(), "wt")) {
                    if (os == null) throw new IOException("Destino no disponible");
                    os.write(a.optString("text").getBytes(StandardCharsets.UTF_8));
                }
                return true;
            }
            case REQ_IMPORT_TEXT: {
                return describeIncoming(data.getData());
            }
            case REQ_EXPORT_FILE: {
                File src = resolve(a.optString("path"));
                try (InputStream in = new FileInputStream(src); OutputStream os = cr.openOutputStream(data.getData(), "wt")) {
                    if (os == null) throw new IOException("Destino no disponible");
                    pipe(in, os);
                }
                return true;
            }
            default:
                return null;
        }
    }

    private void persist(Uri tree) {
        try {
            activity.getContentResolver().takePersistableUriPermission(tree,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception ignored) {
            // algunos proveedores no admiten permisos persistentes
        }
    }

    private String displayName(Uri u) {
        String name = null;
        try (Cursor c = activity.getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception ignored) {
            // sin nombre
        }
        if (name == null) name = u.getLastPathSegment();
        return name == null ? "archivo" : name;
    }

    private static String treeName(Uri tree) {
        String id = DocumentsContract.getTreeDocumentId(tree);
        int colon = id.lastIndexOf(':');
        String path = colon >= 0 ? id.substring(colon + 1) : id;
        int slash = path.lastIndexOf('/');
        String name = slash >= 0 ? path.substring(slash + 1) : path;
        return name.isEmpty() ? "almacenamiento" : name;
    }

    private static String safeName(String name) {
        String n = name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").trim();
        if (n.equals(".") || n.equals("..")) n = "_";
        return n;
    }

    private static File uniqueFile(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) return f;
        String base = name;
        String ext = "";
        int dot = name.lastIndexOf('.');
        if (dot > 0) {
            base = name.substring(0, dot);
            ext = name.substring(dot);
        }
        for (int i = 2; ; i++) {
            f = new File(dir, base + " (" + i + ")" + ext);
            if (!f.exists()) return f;
        }
    }

    void unzip(InputStream in, File dest) throws IOException {
        String root = dest.getCanonicalPath();
        try (ZipInputStream zin = new ZipInputStream(in)) {
            ZipEntry e;
            while ((e = zin.getNextEntry()) != null) {
                File out = new File(dest, e.getName());
                String canon = out.getCanonicalPath();
                if (!canon.startsWith(root + File.separator)) continue; // zip-slip
                if (e.isDirectory()) {
                    mkdirs(out);
                } else {
                    mkdirs(out.getParentFile());
                    try (OutputStream os = new FileOutputStream(out)) {
                        pipe(zin, os);
                    }
                }
            }
        }
    }

    /** Si el zip tenía una única carpeta raíz, la sube un nivel. */
    static void flattenSingleRoot(File dest) throws IOException {
        File[] kids = dest.listFiles();
        if (kids == null || kids.length != 1 || !kids[0].isDirectory()) return;
        File inner = kids[0];
        File tmp = new File(dest.getParentFile(), "." + dest.getName() + ".flatten");
        if (!inner.renameTo(tmp)) return;
        deleteRec(dest);
        if (!tmp.renameTo(dest)) throw new IOException("No se pudo reorganizar el zip");
    }

    static void zipRec(ZipOutputStream zip, File f, String name) throws IOException {
        if (f.isDirectory()) {
            if (SKIP_DIRS.contains(f.getName()) && !f.getName().equals(name)) return;
            File[] kids = sorted(f);
            if (kids.length == 0) {
                zip.putNextEntry(new ZipEntry(name + "/"));
                zip.closeEntry();
            }
            for (File k : kids) zipRec(zip, k, name + "/" + k.getName());
        } else {
            ZipEntry e = new ZipEntry(name);
            e.setTime(f.lastModified());
            zip.putNextEntry(e);
            try (InputStream in = new FileInputStream(f)) {
                pipe(in, zip);
            }
            zip.closeEntry();
        }
    }

    private void copyFromTree(ContentResolver cr, Uri tree, String docId, File dest, int[] count) throws Exception {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId);
        String[] cols = {DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE};
        try (Cursor c = cr.query(children, cols, null, null, null)) {
            if (c == null) return;
            while (c.moveToNext()) {
                String id = c.getString(0);
                String name = safeName(c.getString(1));
                String mime = c.getString(2);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    if (SKIP_DIRS.contains(name)) continue;
                    File d = new File(dest, name);
                    mkdirs(d);
                    copyFromTree(cr, tree, id, d, count);
                } else {
                    Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                    try (InputStream in = cr.openInputStream(doc); OutputStream os = new FileOutputStream(new File(dest, name))) {
                        if (in != null) pipe(in, os);
                    }
                    count[0]++;
                }
            }
        }
    }

    private JSONObject syncInfo(String project) throws Exception {
        JSONObject o = new JSONObject();
        String link = prefs.getString("link:" + project, null);
        o.put("linked", link != null);
        if (link != null) o.put("folder", treeName(Uri.parse(link)));
        return o;
    }

    /** Copia el proyecto del workspace a su carpeta vinculada del dispositivo (crea o sobrescribe; no borra). */
    private JSONObject syncPush(String project) throws Exception {
        String link = prefs.getString("link:" + project, null);
        if (link == null) throw new IOException("El proyecto no está vinculado a una carpeta");
        Uri tree = Uri.parse(link);
        ContentResolver cr = activity.getContentResolver();
        Uri rootDoc = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        int[] count = {0};
        pushDir(cr, tree, rootDoc, resolve(project), count);
        JSONObject o = new JSONObject();
        o.put("files", count[0]);
        o.put("folder", treeName(tree));
        return o;
    }

    private JSONObject syncPull(String project) throws Exception {
        String link = prefs.getString("link:" + project, null);
        if (link == null) throw new IOException("El proyecto no está vinculado a una carpeta");
        Uri tree = Uri.parse(link);
        int[] count = {0};
        File dest = resolve(project);
        mkdirs(dest);
        copyFromTree(activity.getContentResolver(), tree, DocumentsContract.getTreeDocumentId(tree), dest, count);
        JSONObject o = new JSONObject();
        o.put("files", count[0]);
        return o;
    }

    private void pushDir(ContentResolver cr, Uri tree, Uri parentDoc, File dir, int[] count) throws Exception {
        Map<String, String[]> existing = new HashMap<>(); // nombre -> {docId, mime}
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parentDoc));
        try (Cursor c = cr.query(children, new String[]{
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE}, null, null, null)) {
            while (c != null && c.moveToNext()) existing.put(c.getString(1), new String[]{c.getString(0), c.getString(2)});
        }
        for (File f : sorted(dir)) {
            String[] ex = existing.get(f.getName());
            if (f.isDirectory()) {
                if (SKIP_DIRS.contains(f.getName())) continue;
                Uri child;
                if (ex != null && DocumentsContract.Document.MIME_TYPE_DIR.equals(ex[1])) {
                    child = DocumentsContract.buildDocumentUriUsingTree(tree, ex[0]);
                } else {
                    child = DocumentsContract.createDocument(cr, parentDoc, DocumentsContract.Document.MIME_TYPE_DIR, f.getName());
                }
                if (child != null) pushDir(cr, tree, child, f, count);
            } else {
                Uri target = ex != null
                        ? DocumentsContract.buildDocumentUriUsingTree(tree, ex[0])
                        : DocumentsContract.createDocument(cr, parentDoc, "application/octet-stream", f.getName());
                if (target == null) continue;
                try (InputStream in = new FileInputStream(f); OutputStream os = cr.openOutputStream(target, "wt")) {
                    if (os != null) pipe(in, os);
                }
                count[0]++;
            }
        }
    }

    /** Describe un archivo recibido por "Abrir con" para la interfaz. */
    JSONObject describeIncoming(Uri uri) throws Exception {
        JSONObject o = new JSONObject();
        o.put("name", safeName(displayName(uri)));
        try (InputStream in = activity.getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("Sin contenido");
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            long total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_TEXT) throw new IOException("Archivo demasiado grande");
                bo.write(buf, 0, n);
            }
            o.put("text", new String(bo.toByteArray(), StandardCharsets.UTF_8));
        }
        return o;
    }
}
