// Ejemplos de comandos de voz. No se traducen: el reconocedor de comandos entiende español e inglés;
// en otros idiomas se muestran en inglés (y cualquier otra frase va a la IA como instrucción).
const ES = [
  ["Navegar", ["ir a la línea 42", "ir al final", "buscar usuario", "siguiente pestaña", "abrir archivo index punto html", "mostrar terminal", "marcador", "siguiente marcador", "buscar los TODO"]],
  ["Editar", ["deshacer", "rehacer", "borrar línea", "duplicar línea", "subir línea", "comentar", "sangrar", "seleccionar todo", "seleccionar bloque", "copiar", "pegar"]],
  ["Código", ["renombrar total a suma", "reemplazar var por let", "escribir const total igual cero punto y coma", "formatear", "guardar", "ejecutar", "nuevo archivo app punto js", "ordenar líneas", "quitar duplicados", "unir líneas", "estadísticas"]],
  ["IA", ["IA, agrega validación de email", "IA, convierte esto en async await", "pregunta qué hace este archivo", "orquestar crea una API REST con tests"]],
  ["Control", ["parar", "ayuda"]]
];
const EN = [
  ["Navegar", ["go to line 42", "go to end", "find user", "next tab", "open file index dot html", "show terminal", "bookmark", "next bookmark", "find todos"]],
  ["Editar", ["undo", "redo", "delete line", "duplicate line", "move up", "comment", "indent", "select all", "select block", "copy", "paste"]],
  ["Código", ["rename total to sum", "replace var with let", "type const total equals zero semicolon", "format", "save", "run", "new file app dot js", "sort lines", "remove duplicates", "join lines", "project stats"]],
  ["IA", ["AI, add email validation", "AI, convert this to async await", "ask what this file does", "orchestrate build a REST API with tests"]],
  ["Control", ["stop", "help"]]
];

export const helpFor = (lang) => (lang === "es" ? ES : EN);
export const hintFor = (lang) => (lang === "es"
  ? "Ejemplos: «ir a la línea 20», «renombrar total a suma», «IA, agrega manejo de errores»"
  : "Examples: “go to line 20”, “rename total to sum”, “AI, add error handling”");
