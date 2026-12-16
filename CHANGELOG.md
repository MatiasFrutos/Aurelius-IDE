# Changelog

Historial de cambios de Aurelius IDE (movido desde el README).

## Escritorio 1.2 — más rápido (Rust) y logo nuevo

- **Árbol de archivos**: `node_modules`, `target`, `.git` y otras carpetas pesadas ya no se recorren al abrir el proyecto; Rust las lee al expandirlas, un nivel por vez.
- **Búsqueda en el proyecto** en paralelo con el motor de ripgrep (`ignore`): usa todos los núcleos y respeta `.gitignore`.
- **Estadísticas del proyecto en Rust** (`project_stats`): archivos, líneas, lenguajes, más largos y TODO/FIXME de todo el proyecto, en lugar de leer hasta 250 archivos desde JavaScript.
- Lectura, escritura y borrado de archivos, monitor y `cargo check` corren en hilos aparte: la interfaz no se congela.
- Binario release con LTO y `codegen-units = 1`.
- **Arranque**: el JavaScript inicial bajó de 2,2 MB a 1,3 MB; los lenguajes del editor y la terminal se cargan cuando se usan por primera vez.
- **Escritura fluida**: los cambios se agrupan por cuadro y las pestañas solo se redibujan cuando cambia el estado guardado/sin guardar.
- **Logo nuevo** (terracota con «A» y destello) en los íconos de la app y la barra superior.

## Android 1.7 — estilo Arcilla y logo nuevo

- **Interfaz rediseñada con el estilo «Arcilla»** del escritorio: neutros cálidos, acento terracota, Inter para la interfaz y Source Serif para los títulos. Selección suave en lugar de barras de color y brillos.
- **Logo e icono nuevos**: la «A» crema con chispa sobre fondo terracota, en el lanzador, el arranque, el inicio y Ajustes.
- **Asistente de IA** más limpio: saludo ✻, mensajes propios en burbuja neutra, respuestas sin burbuja y compositor amplio con botón de envío terracota.
- **Más fluida**: fuera desenfoques, degradados, sombras grandes y animaciones continuas; los temas Oscuro, Grafito, AMOLED y Claro usan la nueva paleta (también en la barra de estado).

## Escritorio 1.1 — interfaz nueva «Arcilla» e instalador para Omarchy

- **Interfaz rediseñada**: neutros cálidos, acento terracota, tipografía Inter para la interfaz y Source Serif para títulos. El editor, el panel inferior y el asistente son tarjetas redondeadas que flotan sobre el fondo; pestañas, menús y barra de actividad con selección suave en lugar de bordes y brillos.
- **Asistente de IA** con saludo, tarjetas de habilidades y un compositor amplio con botón de envío redondeado.
- Paleta de comandos, apertura rápida, menús, modales y avisos con el mismo lenguaje visual. Tema claro y oscuro.
- Nueva paleta por defecto «Arcilla» (la anterior sigue como «Obsidiana») y acento terracota por defecto.
- El estilo se puede cambiar entre Arcilla, futurista y clásico desde Ajustes o la paleta («estilo»).
- **`instalar-omarchy.sh`**: instala dependencias, compila, crea el paquete de pacman y lo instala en un paso.

## Android 1.6 — 50 herramientas, marcadores y estadísticas del proyecto

- **10 herramientas nuevas** (50): JSON → tipos (TypeScript, Zod, Rust con serde, Go, Python), JSON → SQL (PostgreSQL, SQLite, MySQL), contraste WCAG, SVG (optimizar, data URI, componente React), minificar (CSS, HTML, JSON, SQL), `.env` (validar y convertir a JSON, Docker y compose), subredes IPv4 (CIDR), commit convencional (se pasa a la vista de Git), tipografía fluida con `clamp()` e inspector Unicode (caracteres invisibles).
- **Marcadores de línea**: se guardan por archivo, siguen a las ediciones y se ven en el margen. `Ctrl+F2` para poner o quitar, `F2` / `Shift+F2` para saltar y lista de todo el proyecto.
- **Operaciones con líneas** sobre la selección o el archivo: ordenar (A→Z, Z→A, por longitud), quitar duplicadas, vacías y espacios finales, invertir, unir, numerar y mezclar. Desde la paleta, el menú ⋮ y la tecla «Líneas» de la barra de selección.
- **Estadísticas del proyecto**: archivos, líneas, tamaño, TODO/FIXME, reparto por lenguaje y archivos más largos.
- **Búsqueda**: atajos para TODO/FIXME, `console.log`, `debugger`/`print` y claves escritas en el código, y búsquedas recientes.
- **Orquestador**: exportar una misión a Markdown (copiar o guardar en `docs/misiones/`).
- **Voz**: comandos nuevos para marcadores, operaciones con líneas, buscar los TODO y ver las estadísticas.

## Android 1.5 — orquestador de IA, edición por voz y 40 herramientas

- **Orquestador de IA**: equipo de agentes (proveedor + modelo + rol + instrucciones) que trabajan en paralelo. Modos Auto (plan en JSON, reparto, ejecución concurrente y síntesis), Todos, Cadena y Manual, con plantillas. Streaming por agente, detener, reintentar, historial y aplicación de archivos con revisión de diferencias.
- **Edición por voz**: comandos del editor, dictado con símbolos hablados y cambios con IA revisados en el visor de diferencias; escucha continua. Usa el reconocedor del sistema (`RecognizerIntent`), sin permiso de micrófono.
- **8 herramientas nuevas** (40): cURL → código, `.gitignore`, Docker, chmod, códigos HTTP, datos de prueba, zonas horarias y semver.
- `ai.streamText()`: streaming reutilizable con cualquier proveedor (lo usan el chat, la voz y el orquestador).
- Barra inferior: la burbuja del elemento activo sigue al ícono con cualquier tamaño de letra.

## Android 1.4 — más herramientas, snippets e interacciones

- **8 herramientas nuevas** (32 en total): calculadora de programador (hex/bin/bits, sin `eval`, con historial), consultas JSON con comodines, Markdown → HTML, cifrado AES-GCM (PBKDF2-SHA256, 210 000 iteraciones), imagen → Base64, escalas de color 50–950, sombras CSS y gestor de snippets. Se cargan bajo demanda.
- **Snippets** integrados para 9 lenguajes y propios, en el autocompletado, la tecla ⚡ y `/` en la paleta.
- **Barra de selección**: copiar, cortar, pegar, IA sobre la selección, siguiente coincidencia, envolver, mayúsculas, comentar, sangrar y borrar.
- **Pestañas**: menú al mantener pulsado (cerrar otras / a la derecha, copiar ruta), reabrir la cerrada (`Ctrl+Shift+T`), `Ctrl+Tab` y deslizar sobre la barra de estado. La pestaña activa siempre queda visible.
- **Papelera con «Deshacer»** al eliminar archivos, **favoritos** en Inicio y la paleta, **deslizar para refrescar**, vibración háptica y Markdown con vista previa en vivo.
- **Fluidez**: chunk principal más pequeño, Git e isomorphic-git precargados en reposo, árbol del explorador en paralelo y estadísticas con shimmer.
- 42 comprobaciones E2E, 797 textos traducidos a los 12 idiomas.

## Android 1.3 — 12 idiomas y copia de seguridad de la configuración

- **12 idiomas**: español, inglés, portugués (Brasil), francés, alemán, italiano, polaco, turco, ruso, chino simplificado, japonés y coreano. Detección del idioma del sistema y selector en *Ajustes → Idioma*. Traducción al vuelo de toda la interfaz sin tocar el contenido del usuario; frases internas del editor, fechas, cron y prompts de la IA localizados.
- **Exportar e importar la configuración** (*Ajustes → Copia de seguridad*): ajustes, idioma, IA, Git, conversaciones e historiales en un `.json`, por archivo, compartir o portapapeles. Claves y tokens solo si se marcan; al importar se conservan las claves locales.
- Herramientas de traducción (`i18n-extract`, `i18n-check`, recorrido de cobertura) y CI que falla si quedan textos sin traducir.
- Plurales sin sufijos españoles sueltos; nombres de proyectos, ramas y conversaciones nunca se traducen.

## Android 1.2 — Git, 24 herramientas, pruebas y Google Play

- **Git integrado** (isomorphic-git sobre el puente nativo): clonar por HTTPS, cambios con diferencias respecto al último commit, commit, push, pull, ramas, historial y mensaje de commit con IA.
- **8 herramientas nuevas** (24 en total): cliente HTTP, CSV y tablas Markdown, YAML ⇄ JSON, SQL, cron, QR, gradientes CSS y unidades CSS.
- **Emmet** en HTML/CSS/JSX/Vue y **formateo de SQL**. La tecla ⇥ de la barra actúa como el Tab físico.
- El código que insertan la IA y las herramientas **respeta la sangría**; textos internos del editor en español.
- **Reportar respuestas de la IA** (requisito de Google Play para IA generativa).
- **Pruebas**: 12 pruebas de la parte nativa en la JVM (archivos, zip-slip, rutas, token, terminal, HTTP binario) y 20 comprobaciones E2E (editor, Prettier, Emmet, IA, herramientas, búsqueda y Git contra un servidor real). Ambas en el CI.
- **Fluidez**: barra de estado por fotograma, menos trabajo por tecla, Git y su polyfill cargados solo al usarlos.
- **Google Play**: carpeta `android/playstore/` con ícono, gráfico destacado, 8 capturas de móvil, capturas de tablet, ficha completa y política de privacidad; opción `--aab` para el App Bundle.

## Android 1.1 — más herramientas, más fluida, más premium

- **Inicio**: nuevo panel con el proyecto activo (archivos, tamaño, última modificación), acciones rápidas, recientes, proyectos, herramientas e IA.
- **Herramientas**: 16 utilidades sin conexión (JSON → TypeScript, Base64, URL, hash, JWT, regex, colores, timestamps, UUID, contraseñas, lorem, comparar textos…).
- **Formatear con Prettier** (sin conexión, carga bajo demanda) y formatear al guardar.
- **Visor de diferencias**: la IA ya no reemplaza a ciegas; también para cambios sin guardar e historial.
- **Historial local** de versiones por archivo con restaurar.
- **Ir a símbolo** (`@`), **modo lectura** sin teclado, **pantalla completa** inmersiva, mantener pantalla encendida, visor de imágenes.
- **Plantillas** de proyecto (Web, Tailwind, React sin build, Express, Python, Notas).
- **Fluidez**: el puente nativo está listo desde el primer milisegundo (token en `index.html`), precarga de lenguajes en segundo plano, terminal con salida incremental y colores ANSI, WebView con prerasterizado y prioridad alta, diferencias y Prettier fuera del paquete inicial.
- **Diseño**: transiciones con muelle, respuesta táctil uniforme, nueva navegación (Inicio · Editor · Buscar · Terminal · IA) y tablet a pantalla completa en Inicio/Herramientas/Ajustes.

## Android 1.0 — nueva app móvil

Nueva carpeta [`android/`](android/README.md) con la app para Android (APK de ~1 MB, Android 7.0+):
editor CodeMirror 6 con pestañas y autoguardado, barra de teclas extra y pellizco para el zoom,
explorador con proyectos (importar carpeta del dispositivo y devolver los cambios, `.zip`, «Abrir con»),
vista previa en vivo de HTML/Markdown/JavaScript, búsqueda y reemplazo en el proyecto, terminal `sh`,
asistente de IA en streaming (Claude, OpenAI, Gemini, OpenRouter, Ollama), paleta de comandos,
temas y diseño adaptado a tablet. Se compila con `npm run android:apk` (sin SDK manager) o con Gradle,
y el CI genera el APK como artefacto.

## v2.0 — rediseño visual y nuevas funciones

**Diseño:** nueva paleta *Obsidian* (plana, sin glow), tokens de acento configurables (`--au-accent-rgb`), superficies *Midnight* (AMOLED) y *Graphite*, animaciones cortas (≤ 200 ms) desactivables, nuevo icono y logo vectorial.

**Atajos nuevos**

| Atajo | Acción |
| --- | --- |
| `Alt+Z` | Modo Zen (solo editor; `Esc` para salir) |
| `Alt+A` | Apariencia: tema, superficie, acento, minimapa, animaciones |
| `Alt+H` | Historial local del archivo (se guarda una versión en cada `Ctrl+S`; diff + restaurar) |
| `Alt+J` | Scratchpad flotante con autoguardado |
| `Alt+T` | Flow timer (Pomodoro 25/5) en la barra de estado; clic derecho = reiniciar |
| `Ctrl+rueda` | Zoom de fuente en el editor |
| `Ctrl+Shift+K` (terminal) | Limpiar terminal |

**Editor:** minimapa con arrastre, muestras de color inline (clic en `#rrggbb` abre el selector nativo), `TODO/FIXME/HACK/NOTE` resaltados, paréntesis arcoíris.

**Herramientas de texto (paleta de comandos):** JSON formatear/minificar, camel/Pascal/snake/kebab, ordenar y deduplicar líneas, Base64/URL, insertar UUID / fecha ISO / timestamp, copiar ruta.

**Terminal — correcciones:** la salida inicial del shell ya no se pierde (carrera entre `spawn` y el listener); caracteres UTF-8 multibyte ya no se corrompen entre lecturas del PTY; el auto-scroll respeta si el usuario subió en el historial; `Ctrl+C` copia solo con selección (si no, SIGINT); `Ctrl+V` pega; enlaces clicables con `Ctrl+clic`; el tema sigue al tema/acento de la app; se recogen los procesos hijos al cerrar.

## v2.1

- Ventana sin barra de título nativa: controles propios (minimizar/maximizar/cerrar) en el topbar, que además arrastra la ventana.
- Interfaz sin degradados, halos ni orbes: superficies sólidas y líneas finas.
- Nuevos atajos: `Ctrl+Shift+O` ir a símbolo (funciones, clases, títulos, TODOs), `Alt+B` marcador (`Alt+.` / `Alt+,` navegar; clic en el margen), `Alt+W` ajuste de línea, `Alt+D` diff de cambios sin guardar.
- Paleta de comandos: ir a línea, duplicar/mover/eliminar línea, comentar, plegar/desplegar todo, seleccionar coincidencias.

## v2.2

- **Páginas a ancho completo:** Monitor, Tasks, Doctor, Ajustes y la nueva **Toolbox** ocupan todo el ancho (el sidebar se oculta en esas páginas; al abrir un archivo se vuelve al editor).
- **Toolbox (nueva página):** JSON, Regex, Codificar (Base64/URL/HTML/Hex/Unicode), Hash (SHA), JWT, Tiempo, Color (+contraste), Diff, Generadores (UUID/contraseñas/lorem) y Texto. Todo local.
- **Más herramientas en los paneles existentes:** Explorer (colapsar/expandir/revelar/terminal aquí/copiar ruta), Búsqueda (mayúsculas/palabra/regex/filtro por extensión/copiar), Git (fetch/pull/push/stash/log/diff/ramas/amend), Monitor (gráficas de historial, auto-actualización, copiar snapshot), Tasks (ejecutor de comandos con historial), Doctor (reporte Markdown, comandos de instalación), Ajustes (exportar/importar, atajos), IA (6 acciones rápidas nuevas) y barra de estado (selección, cursores, codificación).

## v2.3 — rendimiento e IA

- **Rendimiento:** al cambiar de panel/ajustes ya no se recrean el editor (CodeMirror) ni la terminal: se reutilizan sus vistas. Se quitaron `backdrop-filter` y animaciones que se repetían en cada render (costosas en WebKitGTK); los paréntesis arcoíris se desactivan en archivos muy grandes y el minimapa se espacia.
- **IA / Claude:** corregida la URL de Claude (`/v1/v1/messages` → 404), modelo por defecto actualizado, mensajes normalizados (Anthropic exige empezar con `user`), timeouts, mensajes de error legibles (401/404/429), OpenRouter con `error` dentro de un 200, y el prompt ya no se envía duplicado.
- **Ajustes → IA:** botón **Probar conexión**, sugerencias de modelos y migración automática de valores antiguos de Claude.

## v2.4

- **Nuevo logo/icono:** una "A" de trazo continuo (degradado cian→violeta) con travesaño; iconos Tauri regenerados.
- **Funciones nuevas:** archivos recientes (`Ctrl+E`), snippets con campos editables (`Alt+S`, gestor incluido), vista previa Markdown (`Alt+M`), reemplazar en todo el proyecto (panel Búsqueda; omite archivos con cambios sin guardar), menú contextual con copiar ruta / ruta relativa / mostrar en el gestor de archivos.
- **Toolbox:** +7 herramientas (Markdown, Números y px↔rem, URL, chmod, Cron, HTTP, TODOs del proyecto).
- **Correcciones:** el editor conserva el foco y el scroll al guardar; el Explorer, Búsqueda y Git ya no se descuadran con las barras de herramientas.

## v2.5

- **Aspecto empresarial:** tipografía más legible (se eliminaron los tamaños de 7–10 px), acento azul sobrio por defecto, esquinas y tarjetas consistentes, títulos y etiquetas discretos, IA con acciones rápidas en rejilla.
- **Toolbox (+7):** JSON→TypeScript, CSV⇄JSON, JSON⇄YAML, constructor de commits (Conventional Commits), plantillas de proyecto (.gitignore, LICENSE, README, CI de GitHub Actions, Dockerfile, SECURITY… con *Crear en el proyecto*), zonas horarias y analizador del proyecto (archivos y líneas por lenguaje).

## v2.6 — Personalización y limpieza visual

- **Personalización (`Alt+A`)**: 7 paletas completas (Obsidian, Nord, Dracula, Tokyo Night, Gruvbox, Rosé Pine, Bosque), color de acento libre (selector + hex), 3 paquetes de iconos del Explorer (minimal con puntos, lineal a color, monocromo) y **fondo configurable**: degradados, cuadrícula, puntos, partículas (con animación opcional y pausa si la ventana no está visible) o **imagen propia** (archivo o URL, con oscurecido, desenfoque y opacidad de paneles). Todo se guarda localmente y sin glow.
- **Editor**: cabecera compacta de una línea (ruta de migas), gutter y línea activa más sobrios.
- **Nuevas funciones**: búsqueda en la terminal (`Ctrl+F`), cerrar otras/guardadas, reabrir pestaña cerrada, comparar con otra pestaña, historial de notificaciones.
- **Correcciones**: el footer de Ajustes se superponía al hacer scroll (elementos sticky ahora opacos y sin hueco); el breadcrumb del editor se recortaba.

## v2.7 — Asistente de IA con skills y streaming

- **Respuestas en vivo (streaming)** para Ollama, OpenAI, OpenRouter y Claude, con botón **Detener** (comandos Tauri `chat_with_ai_stream` / `ai_cancel`; modo clásico como respaldo).
- **Skills configurables**: 10 integradas (Revisor, Tests, Documentador, Explicador, Refactor, Seguridad, Commit, SQL, Traductor…) y las tuyas: nombre, comando `/slash`, icono, instrucciones, temperatura propia y contexto automático. Importar/exportar JSON.
- **Slash commands**: escribe `/` en el chat para invocar una skill en un mensaje.
- **Contexto elegible**: archivo activo, selección, pestañas abiertas y estructura del proyecto (se adjunta solo al último mensaje).
- **Conversaciones**: varias, con historial, nueva, eliminar y exportar a Markdown. Editar y reenviar, regenerar y copiar.
- **Acciones sobre el código** de cada respuesta: copiar, insertar en el cursor, **aplicar al archivo con vista previa de diff** (deshacible con Ctrl+Z) o guardar como archivo nuevo.
- **Configuración**: temperatura, máximo de tokens, instrucciones personalizadas globales y contexto por defecto.
- **Terminal** rediseñada: pestañas de solo texto, iconos sin cajas, lista de terminales plana y barra de estado sin pastillas.
- **Barra de estado**: rama Git y nº de cambios (clic abre Git). Toolbox: JSONPath y biblioteca de regex.
- **Corrección**: el indicador "Guardado/Sin guardar" del editor ahora se actualiza al escribir.

## v2.8 — Ventanas y barra derecha

- **Paleta de comandos y Quick Open** estilo *launcher*: solo búsqueda grande + lista compacta (descripción solo en la fila activa, grupo como texto, atajos como teclas), sin tarjetas de resumen ni cabeceras.
- **Menú contextual** compacto de una línea por acción, con peligro en rojo y separadores finos.
- **Modales** limpios (icono, título, mensaje, campo y botones), **avisos** centrados abajo y compactos (ya no tapan el chat), overlays con la misma familia visual. Sin `backdrop-filter` ni glow.
- **Barra derecha (asistente)**: composer como una sola tarjeta con chips integrados, burbujas sobrias, cabecera más limpia; **barra de actividad** con indicador lateral.

## v2.9 — Centro de Git y herramientas en todas las páginas

- **Centro de Git** (`Ctrl+Shift+G`, botón en el panel Git o clic en la rama de la barra de estado): cambios con diff en color, *stage/unstage/descartar* por archivo o todos, **commit con mensaje generado por IA**, commit + push, amend, historial con diff de cada commit, ramas (crear, cambiar, borrar), stash (guardar, aplicar, pop, borrar), fetch/pull/push con ahead/behind. Backend Rust `git_run` con **lista blanca** de subcomandos, tiempo límite y tope de salida.
- **Monitor**: procesos principales (CPU/RAM), discos con alerta al 90 %, red con velocidad, batería, uptime, host y kernel.
- **Doctor**: detecta 26 herramientas adicionales (Node, pnpm, Python, Go, Docker, Compose, kubectl, Ollama, gh…) con su versión y copia el informe.
- **Tasks**: comandos favoritos (★) con acceso rápido. **Búsqueda**: historial de consultas.
- **Inicio**: *Nuevo proyecto desde plantilla* (Vite, React, Vue, Node, Rust, Python, Go, HTML) y *Clonar repositorio*.
- **Toolbox**: SQL (formatear/minificar), Imagen⇄Base64, Gradiente CSS, cURL→fetch.
- **Ajustes**: datos y privacidad (borrar chats de IA, olvidar API Key, copiar diagnóstico) y Acerca de.
- **Sin glow**: se eliminan los halos de color de modales y avisos y las sombras de texto.

## v3.0 — Más herramientas y pulido premium

- **Editor (paleta de comandos):** 15 transformaciones nuevas — ordenar numéricamente, quitar líneas vacías, unir/numerar/mezclar líneas, Title Case, CONSTANT_CASE, comillas, escapar/desescapar HTML, tabs↔espacios, indentar/desindentar y **Estadísticas del texto** (líneas, palabras, caracteres, bytes, tiempo de lectura).
- **Toolbox (+4):** Unidades CSS (px/rem/pt/vw/cm…), Contraste WCAG (AA/AAA), `.env` ⇄ JSON y Escapar texto (JSON, HTML, RegExp, SQL, Shell).
- **Pulido visual:** foco nítido sin halos, scrollbars finas, chips de teclas, microinteracciones y animación de entrada de overlays (`src/styles/premium.css`). Sin glow.

## v3.1 — Herramientas para programadores

- **Toolbox (+5):** SemVer (bump, comparar, rangos `^ ~ >= <`), Referencia HTTP (códigos y puertos con búsqueda y copiado), `.gitignore` (12 plantillas, crear/anexar en el proyecto), Datos de prueba (JSON/CSV/SQL INSERT) y chuleta de Git con comandos copiables.
- **Editor:** JSON ordenar claves, líneas ⇄ array JSON, envolver en `console.log`, insertar comentario TODO.

## v3.2 — Terminal más limpia y rápida

- Salida agrupada en un solo `write` por frame (fluido con builds y logs masivos), Unicode 11 (CJK, emojis), contraste mínimo WCAG, cursor fino con contorno al perder foco, scroll rápido con Alt.
- Fondo del terminal unificado con el panel; cabecera y lista de sesiones planas, sin degradados ni halos; scrollbar solo al pasar el mouse.
- Renderer WebGL opcional: comando «Terminal: alternar renderer WebGL (experimental)». Desactivado por defecto porque en algunos entornos (GPU por software) no pinta texto.

## v3.3 — Más funciones en todas las páginas

- **Explorer:** copiar árbol del proyecto (texto) y archivos por extensión.
- **Búsqueda:** atajos TODO / FIXME / HACK / console.log.
- **Git:** copiar rama, copiar último commit y abrir el remoto en el navegador.
- **Ajustes:** buscador que filtra las secciones.
- **Editor:** copiar como bloque Markdown, copiar con números de línea, duplicar selección.
- **IA:** copiar última respuesta y estimar tokens de la conversación.
- **Toolbox (+3):** calculadora de fechas, tamaños y transferencia, diff de JSON.

## v3.3.1 — Fix: Expandir / Revelar congelaban la app

- «Expandir» ya no abre carpetas pesadas (`node_modules`, `target`, `dist`, `.git`…) y se detiene al llegar a ~500 filas visibles (aviso si el proyecto es grande).
- Al abrir un proyecto, las carpetas pesadas arrancan colapsadas.
- «Revelar» valida que el archivo esté dentro del proyecto, limita el recorrido y hace scroll al archivo activo.

## v3.4 — Buscador del Toolbox y más herramientas

- **Toolbox:** buscador de herramientas (atajo `/`), favoritos con ★ que se fijan al inicio, pestañas compactas con scroll; +2 herramientas: Slug y ramas, Cabeceras HTTP (→ fetch / cURL / JSON).
- **Monitor:** tabla de procesos ordenable por columna (nombre, PID, CPU, RAM).
- **Tasks:** filtro de tareas. **Doctor:** filtro «Solo problemas».
- **Editor:** CRLF ⇄ LF, quitar acentos, colapsar espacios.
- **Visual:** eliminados los halos de foco restantes en Explorer, Editor, paletas y buscadores (foco con borde nítido, sin glow).

## v3.5 — Más fluido y rápido

- **Rendimiento:** el Quick Open ya no aplana el árbol de archivos completo en cada render (solo con el panel abierto, y con caché por árbol); el refresco de iconos del chat ya no se duplica tras cada render.
- **Modo rápido** (Ajustes o paleta «Rendimiento: alternar modo rápido»): sin animaciones, transiciones, blur ni fondo animado.
- **Explorer:** «Ocultar .archivos». **Monitor:** copiar tabla de procesos.
- **Git (paleta):** blame de la línea actual e historial del archivo activo.
- **Pestañas (paleta):** siguiente / anterior, cerrar a la derecha, cerrar todas las guardadas.

## v3.6 — Modo Agente en el chat de IA

- **Chip «Agente»** en el chat de la barra derecha (y comandos «IA: alternar modo Agente» / «IA: analizar el proyecto completo»). Funciona con Ollama, OpenAI, OpenRouter y Claude: el protocolo es de etiquetas, no depende de *tool calling* del proveedor.
- El agente recibe la estructura del proyecto (sin `node_modules`, `target`, etc.), **lee archivos bajo demanda** (`<read/>`, `<list/>`, hasta 8 rondas por consulta) y **propone cambios o archivos nuevos** (`<file path action>`).
- Cada cambio se **revisa con diff y se aprueba** (individual o «Aplicar todos» con selección). Rutas validadas: sin `..`, sin `.git`, sin `.env`; los archivos abiertos en el editor se modifican en el editor (sin guardar, `Ctrl+Z` deshace).
- Arranques rápidos: analizar proyecto, buscar bugs, crear tests, mejorar README.

## v3.7 — Explorer y ventanas más limpios + más herramientas

- **Explorer rediseñado:** cabecera sobria, contadores en una línea, barra de herramientas **solo con iconos** (tooltips), filtro fino, filas de 26 px con selección plana y contadores solo al pasar el mouse.
- **Ventanas:** overlays, modales, paleta de comandos y avisos unificados (borde fino, radio 14, cabeceras limpias, sin degradados ni resplandores, fondo atenuado sin blur).
- **Explorer:** mostrar en el gestor de archivos, copiar ruta relativa. **Búsqueda:** copiar rutas de los resultados. **Git:** ranking de autores. **Monitor:** alertas de RAM > 90 %. **Doctor:** copiar JSON. **Tasks:** copiar como Markdown.
- **IA (paleta):** explicar / arreglar / documentar / simplificar la selección.
- **Editor (paleta):** copiar ruta relativa.

## v3.8 — Terminal: herramientas nuevas y verificación

- **Verificado el backend PTY** (portable-pty): cwd, UTF-8, redimensionado y cierre/EOF correctos.
- **Paleta → Terminal (15 comandos):** ejecutar el archivo activo (js, ts, py, sh, go, rs, rb, php, lua, java), ejecutar la selección o línea, `cd` a la carpeta del archivo, nueva terminal en esa carpeta, **historial de comandos** propio (se recuerda lo que escribes), **comandos rápidos** (Git, Node, Rust, Docker, sistema), copiar toda la salida, guardar la salida en un `.log`, limpiar, interrumpir (Ctrl+C), ir al final, fuente +/−/restablecer y **explicar el error con la IA** (envía las últimas 60 líneas al asistente).
- Los comandos usan la terminal activa si hay una conectada; si no, abren una nueva ya con el comando.

## v3.9 — Perfil con foto y Monitor sin recargas

- **Perfil** (clic en el avatar, Ajustes → «Mi perfil y foto» o paleta «Perfil: editar mi perfil y foto»): nombre y **foto circular** (se recorta al centro y se reduce a 192×192 JPEG). Se muestra en la **barra superior**, en la **barra derecha** (cabecera del chat), en ambas o en ninguna. Sin foto: iniciales; sin nombre: icono. Se guarda localmente.
- **Fix Monitor:** la actualización automática y el botón «Refrescar» ya **no reconstruyen la página completa**; solo se actualizan los valores que cambian (sin parpadeo ni pérdida de scroll). Si el Monitor no está en pantalla, el refresco en segundo plano ya no re-renderiza nada.

## v4.0 — Perfiles de comportamiento, interfaz renovada y biblioteca de prompts

- **Perfiles de comportamiento de la IA** (selector en el chat, `Ctrl+Alt+P` para rotar, «IA: gestionar perfiles»): cada perfil define **modo** (Chat / Agente), **tono** (neutro, conciso, detallado, didáctico, crítico), **idioma**, **reglas propias** que se añaden al prompt de sistema, temperatura, máx. tokens y **modelo** opcionales, y para el agente: **permisos** (crear / modificar archivos), **máx. rondas de lectura** y **rutas vedadas** (no se leen ni se tocan). Incluye 7 perfiles integrados (Equilibrado, Conciso, Mentor, Revisor estricto, Arquitecto solo análisis, Agente ingeniero, Agente creador) y se pueden crear, duplicar, importar/exportar y restaurar. Los permisos se aplican en la interfaz y al escribir; toda modificación sigue requiriendo tu aprobación con diff.
- **Biblioteca de prompts:** «IA: usar / guardar el borrador como / borrar un prompt» (3 de ejemplo incluidos).
- **Interfaz:** botones de panel «fantasma» (sin pastillas con borde), cabecera del editor neutra, **Ajustes con cabecera compacta**, diálogos con foco nítido y botones planos, avisos más discretos, pestañas con subrayado de acento, formularios de skills/perfiles unificados.

## v4.1 — Idioma de toda la app y asistentes de voz

- **Idioma (Español / English)** en toda la app: Ajustes, botón «Cambiar idioma» en Ajustes, paleta («Switch to English» / «Cambiar a Español») y por voz. Al cambiar, la ventana se recarga para que **todo** (también skills, perfiles, herramientas y plantillas, que se definían al cargar) salga en el idioma elegido. Corregido: antes esos textos siempre salían en español.
- **Asistentes de voz** (`Ctrl+Alt+V` o el botón del micrófono en el chat):
  - **Órdenes por voz**: «abre monitor», «abre git», «abre la terminal», «crea archivo», «cambia el idioma a inglés», «analiza el proyecto»… (coincidencia difusa con todos los comandos de la paleta).
  - **Dictado al chat**: «pregunta …» o cualquier frase que no sea una orden (modo automático); también modos «solo órdenes» y «solo chat».
  - **Lectura en voz alta**: botón «Leer» en cada respuesta, «lee la última respuesta», «para», y lectura automática opcional. El código se resume como «(bloque de código)».
  - **Motores**: Web Speech si el WebView lo trae; en Linux/WebKitGTK usa grabación del sistema (`pw-record`/`parecord`/`arecord`) + **whisper.cpp local** (nada sale de tu equipo) y `spd-say`/`espeak-ng` para hablar. Configuración en «Voz: configuración» (muestra qué falta instalar).

## v4.2 — Revisión general y calidad

- **Backend verificado de verdad:** el crate de Tauri compila completo (`cargo check`), `cargo clippy --all-targets -D warnings` sin avisos (se corrigieron 3) y **10 tests de Rust** nuevos en el repo (`cargo test`): Git con lista blanca y rechazos, timeout y tope de salida, parsers de procesos/discos/red, y todo el flujo de voz con binarios falsos.
- **CI** (`.github/workflows/ci.yml`): en cada PR corren `npm run build`, `cargo clippy` y `cargo test`.
- **Copia de seguridad** (Ajustes o paleta): exporta/importa perfil, IA (perfiles, skills, prompts), voz, apariencia y favoritos en un JSON (sin conversaciones ni claves); la importación solo acepta claves de Aurelius.
- **Rendimiento de arranque:** el renderer WebGL del terminal se carga solo si está activado (−110 KB en el bundle principal).
- Atajos nuevos en la lista de Ajustes; README actualizado.

## v4.3 — Estilo futurista, terminal y editor verificados en la app real

- **Estilo futurista** (por defecto; «Apariencia: alternar estilo futurista / clásico» o Ajustes): geometría precisa, líneas de 1 px, **marcas de esquina tipo HUD** en tarjetas y ventanas, **rejilla técnica** sutil en las páginas, botones y pestañas con **esquina cortada (chaflán)**, etiquetas y cifras en tipografía técnica, medidores segmentados, línea de barrido en la barra superior y segmento de acento. **Sin glow**: ni sombras de color, ni halos, ni desenfoque.
- **Pruebas en la app real** (Tauri + WebKitGTK + PTY, con `tauri-driver`; ver `scripts/e2e-real/`): terminal y editor verificados de punta a punta.
  - **Bug corregido (terminal):** las teclas podían llegar **desordenadas** al shell al escribir rápido (cada tecla era un `invoke` concurrente). Ahora la entrada va en una cola ordenada (0/30 rondas desordenadas; antes 4/30).
  - **Bug corregido (terminal):** el aviso «Terminal N conectada» salía **duplicado**.
- **Diseño adaptable por tamaño de panel** (`responsive.js`): la cabecera del editor ya no corta «Guardado»/nombre de archivo, las pestañas del panel inferior caben, la lista de terminales pasa a un riel de iconos cuando el panel es angosto. Auditoría automática de solapamientos y textos cortados en 4 tamaños de ventana (1024, 1280, 1366, 1920): sin hallazgos.

## v4.4 — Interfaz más pequeña y refinada

- **Escala real del WebView al 90 %** («densidad compacta», por defecto): toda la app, incluidos editor y terminal, se ve más pequeña y deja más espacio útil. Se aplica con el zoom nativo de Tauri (no CSS `zoom`), así el cursor, la selección y la rejilla de la terminal miden bien. Se combina con «Escala total» de Ajustes. Alternar en Ajustes o con «Apariencia: densidad compacta / cómoda».
- **Pesos tipográficos más finos:** se eliminaron los 900/920/950 repartidos por toda la hoja de estilos (más de 200 declaraciones) → todo pasa a 600/500; la interfaz deja de verse «tosca».
- **Controles y títulos más pequeños:** campos y selectores de 28 px, botones de 24 px, filas del árbol de 24 px, títulos de página de 17 px, hero de inicio de 23 px, diálogos de 388 px y paleta de 560 px, chat de IA más compacto, paleta con filas más bajas.
