// Íconos lucide como cadenas SVG (rápidas de insertar con innerHTML).
import {
  Menu, FolderOpen, FileCode2, Search, SquareTerminal, Sparkles, Play, EllipsisVertical, X, Plus,
  FolderPlus, FilePlus, RefreshCw, ChevronRight, ChevronDown, Folder, File, FileText, Save, Settings,
  Undo2, Redo2, ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Copy, Trash2, Pencil, Share2, Download,
  Upload, Send, Square, History, MessageSquarePlus, Check, CaseSensitive, Regex, Replace, Eye, RotateCw,
  Keyboard, KeyboardOff, Command, Package, Link, CornerDownLeft, IndentIncrease, IndentDecrease, WrapText,
  Hash, TextCursorInput, ListTree, FolderSync, CircleStop, Bot, CodeXml, Terminal, FileJson, Image, Braces,
  Info, Palette, Type, Moon, Sun, Zap, Layers, ClipboardPaste, TextSelect, WandSparkles, Bug, FlaskConical,
  BookOpen, ScanSearch, ExternalLink, ChevronsUpDown, Maximize2, Minimize2, ListOrdered, MessageSquareQuote,
  Lock, LockOpen, House, Wrench, LayoutGrid, Rocket, Clock, FileDiff, AlignLeft, Server, Globe, Atom, NotebookPen,
  Smartphone, Pin, Star, GitBranch, QrCode, Table, Timer, Ruler, Send as SendIcon, Paintbrush, Database,
  Scissors, Calculator, SwatchBook, Box, KeyRound, FileSearch,
  Mic, MicOff, Workflow, AudioLines, ListChecks, GitMerge, Network, BrainCircuit, Split, Route, Crown,
  LoaderCircle, CircleCheck, CircleX, SlidersHorizontal, Users,
  Bookmark, ArrowDownAZ, ListFilter, Repeat, Shuffle, ChartPie, FileDown, ListTodo,
  Contrast, PenTool, GitCommitHorizontal, ALargeSmall, Pilcrow
} from "lucide";

const ICONS = {
  menu: Menu, "folder-open": FolderOpen, code: FileCode2, search: Search, terminal: SquareTerminal,
  sparkles: Sparkles, play: Play, more: EllipsisVertical, x: X, plus: Plus, "folder-plus": FolderPlus,
  "file-plus": FilePlus, refresh: RefreshCw, "chevron-right": ChevronRight, "chevron-down": ChevronDown,
  folder: Folder, file: File, "file-text": FileText, save: Save, settings: Settings, undo: Undo2, redo: Redo2,
  left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown, copy: Copy, trash: Trash2, pencil: Pencil,
  share: Share2, download: Download, upload: Upload, send: Send, stop: Square, history: History,
  "new-chat": MessageSquarePlus, check: Check, case: CaseSensitive, regex: Regex, replace: Replace, eye: Eye,
  reload: RotateCw, keyboard: Keyboard, "keyboard-off": KeyboardOff, command: Command, package: Package,
  link: Link, enter: CornerDownLeft, indent: IndentIncrease, outdent: IndentDecrease, wrap: WrapText, hash: Hash,
  cursor: TextCursorInput, tree: ListTree, sync: FolderSync, "circle-stop": CircleStop, bot: Bot, xml: CodeXml,
  shell: Terminal, json: FileJson, image: Image, braces: Braces, info: Info, palette: Palette, type: Type,
  moon: Moon, sun: Sun, zap: Zap, layers: Layers, paste: ClipboardPaste, select: TextSelect, wand: WandSparkles,
  bug: Bug, flask: FlaskConical, book: BookOpen, scan: ScanSearch, external: ExternalLink, updown: ChevronsUpDown,
  maximize: Maximize2, minimize: Minimize2, list: ListOrdered, quote: MessageSquareQuote,
  lock: Lock, unlock: LockOpen, home: House, wrench: Wrench, grid: LayoutGrid, rocket: Rocket, clock: Clock,
  diff: FileDiff, format: AlignLeft, server: Server, globe: Globe, atom: Atom, notebook: NotebookPen,
  phone: Smartphone, pin: Pin, star: Star, branch: GitBranch, qr: QrCode, table: Table, timer: Timer,
  ruler: Ruler, request: SendIcon, brush: Paintbrush, database: Database,
  scissors: Scissors, calculator: Calculator, swatch: SwatchBook, box: Box, key: KeyRound, filesearch: FileSearch,
  mic: Mic, "mic-off": MicOff, workflow: Workflow, waves: AudioLines, "list-checks": ListChecks, merge: GitMerge,
  network: Network, brain: BrainCircuit, split: Split, route: Route, crown: Crown, loader: LoaderCircle,
  "check-circle": CircleCheck, "x-circle": CircleX, sliders: SlidersHorizontal, users: Users,
  bookmark: Bookmark, sort: ArrowDownAZ, filter: ListFilter, repeat: Repeat, shuffle: Shuffle, chart: ChartPie,
  "file-down": FileDown, todo: ListTodo,
  contrast: Contrast, vector: PenTool, commit: GitCommitHorizontal, "text-size": ALargeSmall, pilcrow: Pilcrow
};

const cache = new Map();

function attrs(obj) {
  return Object.entries(obj).map(([k, v]) => `${k}="${v}"`).join(" ");
}

export function icon(name, size = 18) {
  const key = `${name}:${size}`;
  if (cache.has(key)) return cache.get(key);
  const node = ICONS[name] || ICONS.file;
  const children = node[2].map(([tag, a]) => `<${tag} ${attrs(a)}/>`).join("");
  const svg = `<svg class="ic" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${children}</svg>`;
  cache.set(key, svg);
  return svg;
}

/** Color y etiqueta corta por extensión para el explorador y las pestañas. */
const TYPES = {
  js: ["#f7df1e", "JS"], mjs: ["#f7df1e", "JS"], cjs: ["#f7df1e", "JS"], jsx: ["#61dafb", "JSX"],
  ts: ["#3b82f6", "TS"], tsx: ["#3b82f6", "TSX"], json: ["#fbbf24", "{}"], html: ["#f97316", "<>"],
  htm: ["#f97316", "<>"], css: ["#38bdf8", "#"], scss: ["#ec4899", "S"], sass: ["#ec4899", "S"],
  md: ["#a3a3a3", "M↓"], py: ["#60a5fa", "PY"], rs: ["#f97316", "RS"], go: ["#22d3ee", "GO"],
  java: ["#ef4444", "JV"], kt: ["#a78bfa", "KT"], php: ["#818cf8", "PHP"], rb: ["#ef4444", "RB"],
  c: ["#60a5fa", "C"], h: ["#60a5fa", "H"], cpp: ["#60a5fa", "C++"], cs: ["#a78bfa", "C#"],
  sh: ["#4ade80", "$"], bash: ["#4ade80", "$"], zsh: ["#4ade80", "$"], sql: ["#f472b6", "SQL"],
  yml: ["#f87171", "YML"], yaml: ["#f87171", "YML"], toml: ["#9ca3af", "TML"], xml: ["#fb923c", "XML"],
  svg: ["#fbbf24", "SVG"], vue: ["#4ade80", "V"], svelte: ["#f97316", "SV"], txt: ["#9ca3af", "TXT"],
  env: ["#facc15", "ENV"], lock: ["#6b7280", "LCK"], dockerfile: ["#38bdf8", "DK"], gitignore: ["#f87171", "GIT"]
};

export function fileType(name) {
  const lower = String(name).toLowerCase();
  const ext = lower.includes(".") ? lower.split(".").pop() : lower;
  return TYPES[ext] || TYPES[lower.replace(/^\./, "")] || ["#8a91a3", ext.slice(0, 3).toUpperCase() || "·"];
}

export function fileBadge(name) {
  const [color, label] = fileType(name);
  return `<span class="fbadge" style="--fc:${color}">${label}</span>`;
}
