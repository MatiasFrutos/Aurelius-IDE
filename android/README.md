# Aurelius IDE · Android

Versión para Android de Aurelius IDE: un editor de código rápido y cómodo para el móvil y la tablet,
con la misma identidad visual que la app de escritorio.

- **APK ligero** (~1,7 MB), sin Electron, sin frameworks pesados: una sola `Activity` con un `WebView`
  y la interfaz en JavaScript (CodeMirror 6) servida desde los assets.
- **Android 7.0+** (API 24), `targetSdk 35`. Pantalla completa con soporte de bordes (Android 15) y del teclado.

## Funciones

| | |
|---|---|
| **Inicio** | Panel con el proyecto activo y sus estadísticas, acciones rápidas, archivos recientes, proyectos, herramientas y estado de la IA. |
| **Editor** | CodeMirror 6, resaltado para 100+ lenguajes (carga bajo demanda y precarga en segundo plano), autocompletado, cierre de paréntesis, búsqueda y reemplazo, multi-cursor, historial por pestaña. Archivos de más de 1,5 MB sin resaltado para mantener la fluidez. |
| **Git** | Clonar por HTTPS (GitHub, GitLab, Gitea…), ver cambios y compararlos con el último commit, commit, push, pull, ramas, historial y mensajes de commit generados con IA. Token de acceso guardado solo en el dispositivo. Todo en JavaScript (isomorphic-git) sobre el puente nativo: sin CORS. |
| **Emmet** | En HTML, CSS, JSX y Vue: `ul>li.item*3` + ⇥ (o `Ctrl+E`). La tecla ⇥ de la barra se comporta como el Tab físico. |
| **Formatear** | Prettier integrado y sin conexión (JS, TS, JSX, JSON, CSS/SCSS/Less, HTML, Vue, Markdown, YAML) y SQL (sql-formatter), con opción de formatear al guardar. |
| **Diferencias** | Visor unificado de cambios: revisa lo que propone la IA antes de aplicarlo, los cambios sin guardar y las versiones del historial. |
| **Historial local** | Versiones anteriores de cada archivo (una cada 2 min como máximo, 30 por archivo), con comparación y restauración. |
| **Ir a símbolo** | `@` en la paleta: funciones, clases, métodos, reglas CSS y títulos de Markdown/HTML. |
| **Modo lectura** | Candado en la barra superior: desplázate por el código sin que aparezca el teclado. Pantalla completa inmersiva y opción de mantener la pantalla encendida. |
| **Herramientas** | 50 utilidades: cliente HTTP (REST, sin CORS, copiar como cURL), JSON (formatear, minificar, ordenar, → TypeScript), CSV ⇄ JSON y tablas Markdown, YAML ⇄ JSON, SQL, Base64, URL, hash (SHA-1/256/512, MD5), JWT, casos, líneas y texto, escapar, bases numéricas, probador de regex, cron (explicación y próximas ejecuciones), QR, colores (HEX/RGB/HSL y contraste), gradientes CSS, unidades CSS, fechas/timestamps, UUID, contraseñas, lorem ipsum, comparar textos, calculadora de programador (sin `eval`, con historial), consultas JSON (`users.*.name`), Markdown → HTML, cifrado AES-GCM con contraseña, imagen → Base64, escalas de color (50–950), sombras CSS, gestor de snippets, cURL → código (fetch, axios, Python requests, HTTPie), generador de `.gitignore`, Dockerfile + docker-compose + `.dockerignore`, permisos chmod, códigos HTTP, datos de prueba (JSON, CSV, SQL), zonas horarias, versiones semver, JSON → tipos (TypeScript, Zod, Rust/serde, Go, Python), JSON → SQL (PostgreSQL, SQLite, MySQL), contraste WCAG, SVG (optimizar, data URI, React), minificar, `.env`, subredes IPv4, commit convencional, tipografía fluida `clamp()` e inspector Unicode. Usan la selección del editor como entrada e insertan el resultado respetando la sangría. |
| **Plantillas** | Nuevo proyecto desde plantilla: Web, Landing Tailwind, React sin build, API Node + Express, Python, Notas Markdown o vacío. |
| **Pensado para el dedo** | Barra de teclas extra sobre el teclado (⇥, flechas con repetición, `{}` `()` `[]`, símbolos, deshacer, comentar…), pellizco para el tamaño de letra, deslizar desde el borde para el explorador, botón Atrás que cierra capas. |
| **Proyectos** | Workspace privado con varios proyectos. Importar carpeta del dispositivo (queda vinculada: *Guardar en…* devuelve los cambios), importar/exportar `.zip`, importar archivos sueltos, «Abrir con Aurelius» desde otras apps. |
| **Explorador** | Árbol con carpetas plegables, menú contextual (mantener pulsado o `⋮`): crear, renombrar/mover, duplicar, compartir, exportar, eliminar. |
| **Vista previa** | `▶` sobre un `.html` abre una vista en vivo (con CSS/JS/imágenes relativos) que se recarga al guardar; `.md` se renderiza; `.js` se ejecuta con consola; `.sh` va a la terminal. |
| **Buscar** | Búsqueda en todo el proyecto (texto o regex, mayúsculas) ejecutada en Java, con reemplazo masivo. |
| **Terminal** | `/system/bin/sh` persistente en la carpeta del proyecto, con colores ANSI y salida incremental (sin PTY: los programas interactivos no funcionan). |
| **IA** | Claude (Anthropic), OpenAI, Gemini, OpenRouter, Ollama en tu red o cualquier API compatible con OpenAI. Cada respuesta se puede copiar o **reportar** (se oculta; requisito de Google Play para IA generativa). Respuestas en streaming, acciones rápidas (explicar, revisar, corregir, refactorizar, tests, documentar) y botones en cada bloque de código: copiar, insertar, aplicar al archivo o crear archivo. |
| **Paleta** | Abrir archivo con búsqueda difusa, `>` comandos, `@` símbolos, `:` ir a línea. Atajos con teclado físico: `Ctrl+P`, `Ctrl+Shift+P`, `Ctrl+Shift+O`, `Ctrl+S`, `Shift+Alt+F`, `Ctrl+Shift+F`, `Ctrl+B`, `Ctrl+W`, `Ctrl+G`, `F5`. |
| **Orquestador de IA** | Varios agentes a la vez, cada uno con proveedor, modelo, rol (arquitecto, programador, revisor, tester, documentador, diseñador, seguridad) e instrucciones propias; reutilizan las claves de la IA. Modos: **Auto** (un agente planifica en JSON, reparte las tareas, se ejecutan en paralelo y se combinan), **Todos** (el mismo encargo a todos y síntesis), **Cadena** (cada paso recibe el resultado del anterior) y **Manual**, con plantillas («Implementar, probar y revisar», «Revisión 360°», «Funcionalidad completa», «Depurar un error»). Resultados en streaming por agente, detener y reintentar, historial de misiones y aplicación de los archivos propuestos (```` ```js:ruta ````) con revisión de diferencias. |
| **Productividad** | Marcadores de línea (`Ctrl+F2`, `F2`/`Shift+F2`, lista del proyecto), operaciones con líneas (ordenar, únicas, vacías, espacios finales, invertir, unir, numerar, mezclar), estadísticas del proyecto (lenguajes, líneas, TODO, archivos más largos), atajos de búsqueda (TODO/FIXME, `console.log`, claves en el código) y búsquedas recientes. |
| **Voz** | Botón de micrófono en la barra de estado, la barra de teclas, el chat y el orquestador. Modos **Comandos** («ir a la línea 40», «renombrar total a suma», «reemplazar var por let», «duplicar línea», «formatear», «abrir archivo app punto js», «mostrar terminal»…), **Dictado** (con «coma», «punto», «abrir paréntesis», «nueva línea»…) e **IA** (describe el cambio y se aplica tras ver las diferencias). Escucha continua, números hablados y español/inglés. Usa el reconocedor del sistema: sin permiso de micrófono. |
| **Snippets** | Plantillas por lenguaje (JS, HTML, CSS, Python, Markdown, SQL, shell, Rust, Go) en el autocompletado, tecla ⚡ y `/` en la paleta. Crea los tuyos (con `${1:campo}`) en *Herramientas → Snippets*; se incluyen en la copia de seguridad. |
| **Selección** | Al seleccionar, la barra de teclas muestra copiar, cortar, pegar, preguntar a la IA, siguiente coincidencia, envolver, cambiar mayúsculas, comentar, sangrar y borrar. |
| **Pestañas** | Mantén pulsada una pestaña: cerrar, cerrar otras o las de la derecha, reabrir la cerrada (`Ctrl+Shift+T`), copiar ruta. Desliza sobre la barra de estado para cambiar de pestaña (`Ctrl+Tab`). |
| **Papelera y favoritos** | Eliminar un archivo se puede deshacer (papelera de 7 días). Marca archivos como favoritos: aparecen en Inicio y primeros en la paleta. Desliza hacia abajo para refrescar el árbol, Inicio y Git. |
| **Tablet** | Desde 840 px de ancho: explorador fijo a la izquierda y el panel (IA, terminal, búsqueda, vista previa) junto al editor. |
| **Temas** | Oscuro, Grafito, AMOLED y Claro, con 8 colores de acento. |
| **12 idiomas** | Español, English, Português, Français, Deutsch, Italiano, Polski, Türkçe, Русский, 简体中文, 日本語 y 한국어. Se detecta el idioma del sistema y se cambia en *Ajustes → Idioma*. Fechas, horas y nombres de días según el idioma; la IA responde por defecto en el idioma elegido. |
| **Copia de seguridad** | *Ajustes → Copia de seguridad*: exporta ajustes, idioma, proveedores de IA, identidad de Git, conversaciones e historiales a un `.json` (archivo, compartir o portapapeles) e impórtalo en este u otro dispositivo. Las claves de API y los tokens solo se incluyen si lo marcas; al importar un archivo sin claves se conservan las del dispositivo. |

## Compilar

### Opción 1 — script (sin Android Studio ni SDK manager)

```bash
# Ubuntu / Debian
sudo apt-get install aapt zipalign apksigner dalvik-exchange openjdk-17-jdk
npm ci
npm run android:apk      # → android/build/outputs/aurelius-ide-<versión>.apk
```

El script descarga una vez el framework de Android 14 desde Maven Central (`~/.cache/aurelius-android`),
compila la interfaz con Vite, los recursos con `aapt2`, el Java con `javac` + `dx`, y alinea y firma el APK.

La versión de la app está en `android/version.json`: sube `versionCode` en cada entrega para que Android
la instale como actualización.

Firma: si no indicas otra, crea `android/keystore/aurelius-dev.jks` (ignorado por git).
**Guárdalo**: Android solo actualiza la app si el nuevo APK está firmado con la misma clave.
Para usar la tuya:

```bash
AURELIUS_KEYSTORE=~/claves/aurelius.jks AURELIUS_KEYSTORE_PASS=... AURELIUS_KEY_ALIAS=aurelius npm run android:apk
```

### Opción 2 — Gradle / Android Studio

Abre la carpeta `android/` en Android Studio (o `cd android && ./gradlew assembleDebug`).
La tarea `buildWeb` compila la interfaz antes de empaquetar (requiere `npm ci` en la raíz).

### Google Play (App Bundle)

```bash
bash android/scripts/build-apk.sh --aab      # → android/build/outputs/aurelius-ide-<versión>.aab
```

La ficha completa (textos, clasificación, seguridad de los datos, pasos de publicación) está en
[`playstore/PLAYSTORE.md`](playstore/PLAYSTORE.md), con el ícono, el gráfico destacado y las capturas
de móvil y tablet. Se regeneran con `node android/scripts/playstore-assets.cjs`.

### Traducciones

El español es el idioma fuente: los textos del código son las claves. `android/web/src/i18n.js` traduce la
interfaz al vuelo (texto, `placeholder`, `title`, `aria-label`) con un `MutationObserver` que nunca toca el
contenido del usuario (código, nombres de archivo, respuestas de la IA). En español no se activa.

```bash
node android/scripts/i18n-extract.mjs    # actualiza i18n/keys.json con los textos del código
node android/scripts/i18n-check.mjs      # comprueba que cada idioma tenga todas las claves y marcadores
node android/tests/e2e/i18n-coverage.cjs # recorre la app en cada idioma y lista lo que siga en español
```

Para añadir un idioma: crea `android/web/src/i18n/<código>.json` (mismas claves que `keys.json`) y añádelo a
`LANGS` en `i18n.js`.

### Pruebas

```bash
mvn -q test -f android/tests/jvm/pom.xml     # parte nativa (Java) en la JVM con el framework de Android 14
node android/tests/e2e/smoke.cjs             # interfaz completa + Git contra un servidor real (Playwright)
```

El CI ejecuta ambas en cada cambio y publica el APK como artefacto.

### Desarrollo de la interfaz

```bash
npm run android:dev      # http://127.0.0.1:1430 — en el navegador usa un sistema de archivos simulado
```

Con la app instalada en modo depuración (`build-apk.sh --debug`) puedes inspeccionar el WebView desde
`chrome://inspect`.

## Arquitectura

```
android/
├── app/src/main/
│   ├── AndroidManifest.xml
│   ├── java/com/aurelius/ide/
│   │   ├── MainActivity.java   WebView, bordes/teclado, tema de barras, intents, botón Atrás
│   │   ├── AssetServer.java    sirve la interfaz (https://appassets.androidplatform.net)
│   │   │                       y los proyectos para la vista previa (https://workspace.aurelius.invalid)
│   │   ├── NativeBridge.java   puente JS ⇄ Android asíncrono: archivos, búsqueda, SAF, zip, portapapeles
│   │   ├── ShellSession.java   terminal (/system/bin/sh)
│   │   └── HttpStream.java     HTTP nativo con streaming (IA sin CORS, Ollama en la LAN)
│   └── res/                    ícono adaptativo, tema, splash, configuración de red
├── web/                        interfaz (Vite + CodeMirror 6 + lucide)
│   └── src/  main · editor · explorer · search · terminal · ai · preview · palette · keybar …
├── scripts/build-apk.sh
└── vite.config.js
```

**Seguridad**

- Todas las rutas se validan contra el workspace (sin `..`), y los `.zip` contra *zip-slip*.
- El puente nativo exige un token que solo recibe el marco principal: el código de tus proyectos
  (vista previa en `iframe`) no puede usarlo.
- La vista previa vive en otro origen, así que no puede leer el almacenamiento de la app (claves de IA).
- Las claves de IA se guardan solo en el dispositivo y viajan únicamente al proveedor elegido.
