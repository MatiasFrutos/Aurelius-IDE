# Ficha de Google Play — Aurelius IDE

Todo lo que pide Play Console para publicar la app, listo para copiar y pegar.
Los recursos gráficos están en esta carpeta y se regeneran con
`node android/scripts/playstore-assets.cjs` (después de `npm run android:web`).

---

## 1. Datos de la app

| Campo | Valor |
| --- | --- |
| **Nombre de la app** (máx. 30) | `Aurelius IDE: Código y Git` |
| **ID del paquete** | `com.aurelius.ide` |
| **Categoría** | Herramientas *(alternativa: Productividad)* |
| **Idioma predeterminado** | Español (es-ES) — añade es-419 si quieres variante latinoamericana |
| **Precio** | Gratis |
| **Anuncios** | No contiene anuncios |
| **Público objetivo** | 18 años o más (herramienta para desarrolladores) |
| **Sitio web** | https://github.com/MatiasFrutos/Aurelius-IDE |
| **Correo de contacto** | *(tu correo de soporte; es obligatorio y será público)* |
| **Política de privacidad (URL)** | Publica [`PRIVACY.md`](PRIVACY.md) (GitHub Pages o el enlace del archivo en GitHub) y pega su URL |

## 2. Descripción breve (máx. 80 caracteres)

```
Editor de código con Git, equipo de IA, voz y 50 herramientas para Android
```

## 3. Descripción completa (máx. 4000 caracteres)

```
Aurelius IDE convierte tu Android en un entorno de desarrollo de verdad. Escribe, ejecuta, versiona y mejora tu código desde el móvil o la tablet, con la comodidad de un editor de escritorio y una interfaz pensada para el dedo.

✦ EDITOR POTENTE
• Resaltado para más de 100 lenguajes: JavaScript, TypeScript, HTML, CSS, Python, Rust, Go, Kotlin, SQL y más.
• Autocompletado, cierre automático de paréntesis, multicursor y búsqueda con reemplazo.
• Barra de teclas extra sobre el teclado: Tab, flechas con repetición, llaves, paréntesis y símbolos a un toque.
• Emmet para HTML y CSS: escribe ul>li*3 y pulsa Tab.
• Formatear documento con Prettier (JS, TS, JSON, CSS, HTML, Markdown, YAML) y SQL.
• Ir a símbolo, ir a línea, paleta de comandos y atajos con teclado físico.
• Marcadores de línea, operaciones con líneas (ordenar, únicas, unir) y estadísticas del proyecto.
• Autoguardado, historial local de versiones y comparación de cambios.

✦ GIT INTEGRADO
• Clona repositorios de GitHub, GitLab, Gitea o tu propio servidor por HTTPS.
• Ve los cambios, compara cada archivo con el último commit y haz commit, push y pull.
• Ramas y mensajes de commit con IA.

✦ ASISTENTE DE IA
• Compatible con Claude (Anthropic), OpenAI, Google Gemini, OpenRouter, Ollama en tu red local y cualquier API compatible con OpenAI.
• Explica, revisa, corrige, refactoriza o escribe tests con el archivo como contexto.
• Revisa los cambios propuestos en una vista de diferencias antes de aplicarlos.
• Tus claves de API se guardan solo en tu dispositivo.

✦ ORQUESTADOR: UN EQUIPO DE IA
• Conecta varios agentes a la vez (Claude, GPT, Gemini, Ollama…), cada uno con su modelo y su rol: arquitecto, programador, revisor, tester, documentador.
• Escribe un objetivo y el orquestador lo planifica, reparte las tareas, las ejecuta en paralelo y combina los resultados.
• Modos: automático, todos a la vez, en cadena (cada paso recibe el anterior) o manual, con plantillas.
• Los archivos que proponen los agentes se aplican al proyecto con revisión de cambios.

✦ EDITA POR VOZ
• Comandos: «ir a la línea 40», «renombrar total a suma», «duplicar línea», «formatear», «abrir archivo app.js».
• Dictado con símbolos: «console punto log abrir paréntesis…».
• Describe el cambio («agrega validación de email») y la IA lo aplica tras mostrarte las diferencias.

✦ VISTA PREVIA Y EJECUCIÓN
• Vista previa en vivo de páginas HTML con su CSS, JavaScript e imágenes: se recarga al guardar.
• Markdown renderizado y JavaScript con consola integrada.
• Terminal con la shell de Android y colores ANSI.

✦ 50 HERRAMIENTAS PARA DESARROLLADORES (SIN CONEXIÓN)
Cliente HTTP, JSON, JSON → tipos (TypeScript, Rust, Go, Python), JSON → SQL, CSV, YAML, Base64, hash, JWT, regex, cron, QR, colores, contraste WCAG, SVG, minificar, .env, subredes IPv4, commit convencional, cifrado AES, cURL → código, Dockerfile, chmod, códigos HTTP, datos de prueba, semver, inspector Unicode y más.

✦ TUS PROYECTOS, BAJO TU CONTROL
• Varios proyectos con explorador de archivos y menú contextual.
• Plantillas: web, landing con Tailwind, React sin compilar, API con Node y Express, Python y notas.
• Importa una carpeta del teléfono y guarda los cambios de vuelta en ella. Importa y exporta .zip.
• Abre archivos de código desde otras apps con «Abrir con Aurelius».
• Búsqueda y reemplazo en todo el proyecto.

✦ DISEÑO PREMIUM Y EN TU IDIOMA
• 12 idiomas: español, inglés, portugués, francés, alemán, italiano, polaco, turco, ruso, chino, japonés y coreano.
• Exporta e importa tu configuración para llevarla a otro dispositivo.
• Temas Oscuro, Grafito, AMOLED y Claro con 8 colores de acento.
• Diseño adaptado a tablet con paneles lado a lado.
• Rápido y ligero: menos de 3 MB, sin publicidad y sin cuentas.

Aurelius IDE no recopila tus datos. Tus archivos se quedan en el almacenamiento privado de la app y solo salen de tu dispositivo cuando tú lo decides: al usar Git con tu servidor o al preguntar a la IA con el proveedor que configures.
```

## 4. Novedades de esta versión (máx. 500 caracteres)

```
Versión 1.6
• 10 herramientas nuevas (50): JSON → tipos (TypeScript, Rust, Go, Python), JSON → SQL, contraste WCAG, SVG, minificar, .env, subredes IPv4, commit convencional, clamp() e inspector Unicode.
• Marcadores de línea y operaciones con líneas (ordenar, únicas, unir…).
• Estadísticas del proyecto y búsqueda rápida de TODO/FIXME.
• Exporta las misiones del orquestador a Markdown.
```

## 5. Recursos gráficos

| Recurso | Archivo | Requisito de Play |
| --- | --- | --- |
| Icono de la app | `icon-512.png` | 512 × 512 PNG de 32 bits |
| Gráfico destacado | `feature-graphic.jpg` | 1024 × 500 JPG o PNG de 24 bits |
| Capturas de teléfono (8) | `screenshots/phone/*.jpg` | 1080 × 2160 (relación 1:2), entre 2 y 8 |
| Capturas de tablet de 7" (5) | `screenshots/tablet-7/*.jpg` | 1920 × 1200 |
| Capturas de tablet de 10" (5) | `screenshots/tablet-10/*.jpg` | 2560 × 1600 |

Orden recomendado de las capturas de teléfono:

1. `01-editor.jpg` — Un editor de verdad, hecho para el móvil
2. `02-home.jpg` — Tu espacio de trabajo, en un vistazo
3. `03-orch.jpg` — Un equipo de IA trabajando a la vez
4. `04-voice.jpg` — Edita tu código con la voz
5. `05-ai.jpg` — IA integrada: explica, corrige y crea
6. `06-git.jpg` — Git en tu bolsillo
7. `07-preview.jpg` — Vista previa en vivo
8. `08-tools.jpg` — 50 herramientas para desarrolladores

## 6. Clasificación de contenido (cuestionario IARC)

- Categoría: **Utilidad, productividad, comunicación u otra**.
- Violencia, sexo, lenguaje, drogas, apuestas: **No** en todas.
- ¿Los usuarios pueden interactuar o intercambiar contenido entre sí? **No**.
- ¿Comparte la ubicación del usuario? **No**.
- ¿Permite compras digitales? **No**.
- ¿Contiene contenido generado por IA? **Sí** — respuestas de modelos de terceros elegidos y configurados por el usuario. La app permite **reportar y ocultar** cualquier respuesta desde el propio chat (botón «Reportar»).

Resultado esperado: **PEGI 3 / Para todos**.

## 7. Seguridad de los datos (Data safety)

Respuestas sugeridas, coherentes con el funcionamiento de la app:

- **¿La app recopila o comparte alguno de los tipos de datos de usuario obligatorios?** → **Sí**, solo por la función de IA opcional:
  - **Contenido de la app → Otro contenido generado por el usuario** (código y preguntas que el usuario envía al asistente).
    - **Compartido** con el proveedor de IA que el propio usuario configura (Anthropic, OpenAI, Google, OpenRouter u otro). No lo recibe el desarrollador.
    - Finalidad: **Funcionalidad de la app**.
    - **Opcional**: solo se envía cuando el usuario usa el asistente.
- **¿Los datos se cifran en tránsito?** → **Sí** (HTTPS). *Excepción: si el usuario configura a propósito un servidor local por http, como Ollama en su red.*
- **¿Los usuarios pueden solicitar que se eliminen los datos?** → **Sí**: todo se guarda en el dispositivo y se borra desde la app (eliminar proyectos y conversaciones) o al desinstalarla.
- Git: los archivos se envían **solo** al servidor Git que el usuario indica al hacer push o pull; es una transferencia iniciada por el usuario a un servicio que él elige.
- **No** se recopilan: ubicación, contactos, identificadores, información financiera, de salud, fotos, audio, registros de fallos ni analíticas. La voz la procesa el servicio de reconocimiento del sistema; la app solo recibe el texto y no lo envía a ningún sitio salvo, si el usuario lo pide, al proveedor de IA.

## 8. Permisos

| Permiso | Motivo |
| --- | --- |
| `INTERNET` | IA, Git, cliente HTTP y recursos externos en la vista previa |
| `ACCESS_NETWORK_STATE` | Saber si hay conexión antes de las operaciones de red |

La edición por voz usa el reconocedor de voz del sistema (`RecognizerIntent`): la app **no** pide el permiso de micrófono ni graba audio; recibe solo el texto reconocido. Por eso se declara `<queries>` para `RECOGNIZE_SPEECH` (Android 11+), que no es un permiso.

No pide almacenamiento, micrófono, cámara, ubicación ni contactos: los archivos del dispositivo se abren con el selector del sistema (Storage Access Framework).

## 9. Acceso a la app

No requiere inicio de sesión ni cuenta: marca **«Toda la funcionalidad está disponible sin acceso especial»**.
*(La IA necesita una clave de API propia del usuario; no hace falta para revisar la app.)*

## 10. Publicar paso a paso

1. **Compila el App Bundle** (Play solo acepta `.aab`):
   - Con el script: `bash android/scripts/build-apk.sh --aab` → `android/build/outputs/aurelius-ide-<versión>.aab`.
   - O con Android Studio / Gradle: `cd android && ./gradlew bundleRelease`.
2. **Clave de subida**: crea una propia y guárdala bien:
   ```bash
   keytool -genkeypair -v -keystore ~/claves/aurelius-upload.jks -alias aurelius -keyalg RSA -keysize 4096 -validity 10000
   AURELIUS_KEYSTORE=~/claves/aurelius-upload.jks AURELIUS_KEYSTORE_PASS=... AURELIUS_KEY_ALIAS=aurelius \
     bash android/scripts/build-apk.sh --aab
   ```
   Activa **Firma de apps de Google Play** (Play App Signing) al crear la app: Google guarda la clave final y tú solo subes con la de subida.
3. En **Play Console → Crear app**: nombre, idioma, app gratuita, declaraciones.
4. Completa **Configurar la app**: política de privacidad, acceso a la app, anuncios (no), clasificación de contenido, público objetivo, seguridad de los datos (secciones 6–9).
5. **Ficha de Play Store**: textos de las secciones 1–3 y los recursos de la sección 5.
6. **Pruebas → Prueba interna**: sube el `.aab`, añade tu correo como tester e instala desde el enlace.
7. Cuentas personales nuevas: Google exige una **prueba cerrada con al menos 12 testers durante 14 días** antes de poder pasar a producción.
8. **Producción**: crea la versión, pega las «Novedades» (sección 4) y envía a revisión.
9. En cada actualización sube `versionCode` en `android/version.json`.

Requisitos técnicos ya cumplidos: `targetSdkVersion 35`, `minSdkVersion 24`, sin bibliotecas nativas (sin requisito de páginas de 16 KB), sin permisos sensibles.

---

## English listing (optional translation)

**Title:** `Aurelius IDE: Code & Git`

**Short description:**
```
Code editor with Git, an AI team, voice editing and 50 developer tools
```

**Full description (summary):**
```
Aurelius IDE turns your Android device into a real development environment. A fast code editor with syntax highlighting for 100+ languages, an extra-keys bar, Emmet, Prettier formatting and a command palette; built-in Git (clone, commit, push, pull, branches); an AI assistant that works with Claude, OpenAI, Gemini, OpenRouter and Ollama, with diff review before applying changes; live HTML preview, Markdown and JavaScript console; an AI orchestrator that runs several agents (different providers, models and roles) in parallel and merges their work; voice editing with commands, dictation and AI changes; an Android shell terminal; bookmarks, line operations and project stats; and 50 offline developer tools (HTTP client, JSON → types, JSON → SQL, CSV, YAML, Base64, hashes, JWT, regex, cron, QR, WCAG contrast, SVG, .env, IPv4 subnets and more). No ads, no account, your files stay on your device.
```
