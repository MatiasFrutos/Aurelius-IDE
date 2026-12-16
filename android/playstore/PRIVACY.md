# Política de privacidad — Aurelius IDE para Android

*Última actualización: 11 de diciembre de 2026*

Aurelius IDE («la app») es un editor de código para Android. Esta política explica qué datos maneja y cómo.

## Resumen

- **No recopilamos datos personales.** La app no tiene cuentas, analíticas, publicidad ni seguimiento.
- **Tus archivos se quedan en tu dispositivo**, en el almacenamiento privado de la app.
- Los datos solo salen del dispositivo **cuando tú lo decides**, hacia los servicios que tú configuras.

## Datos que se guardan en el dispositivo

- Tus proyectos y archivos, el historial local de versiones y las conversaciones con el asistente.
- Los ajustes de la app, incluidas las claves de API de IA y el token de Git que introduzcas.

Estos datos no se envían al desarrollador. Puedes borrarlos desde la app (eliminar proyectos o conversaciones, restablecer ajustes) o desinstalándola.

## Datos que se envían a terceros (solo por acción del usuario)

- **Asistente de IA (opcional):** cuando usas el asistente, el texto de tu pregunta y, si lo activas, el archivo o la selección actual se envían al proveedor de IA que hayas configurado (por ejemplo Anthropic, OpenAI, Google, OpenRouter o un servidor propio como Ollama), usando tu propia clave de API. El tratamiento de esos datos se rige por la política de privacidad de ese proveedor.
- **Orquestador de IA (opcional):** funciona igual que el asistente, pero puede enviar el objetivo y el contexto a varios proveedores a la vez: a cada uno solo le llega lo de los agentes que tú configuras con él.
- **Voz (opcional):** al tocar el micrófono, Android abre su servicio de reconocimiento de voz (por ejemplo, el de Google), que transcribe lo que dices según su propia política de privacidad. La app no graba audio ni pide el permiso de micrófono: solo recibe el texto, que se usa en el dispositivo o, si das una instrucción para la IA, se envía a tu proveedor de IA.
- **Git (opcional):** al clonar, hacer pull o push, la app se conecta al servidor Git que indiques (GitHub, GitLab u otro) y envía o recibe los archivos del repositorio, autenticándose con el token que hayas configurado.
- **Cliente HTTP y vista previa:** las peticiones que lances desde el cliente HTTP y los recursos externos que cargue una página en la vista previa se conectan a las direcciones que tú escribas.

Las conexiones usan HTTPS, salvo que configures expresamente una dirección `http://` (por ejemplo, un servidor en tu red local).

## Reportes de contenido de IA

Puedes reportar cualquier respuesta del asistente con el botón «Reportar». La respuesta se oculta en tu dispositivo. Si la versión publicada incluye un correo de reportes, se abrirá tu aplicación de correo con el motivo y el texto de la respuesta, y solo se enviará si tú lo confirmas.

## Permisos

- **Internet** y **estado de la red**: para el asistente de IA, Git, el cliente HTTP y la vista previa.

La app no accede a tu ubicación, contactos, cámara, micrófono ni al almacenamiento compartido (la voz pasa por el reconocedor del sistema, no por el micrófono de la app). Los archivos que importas o exportas se eligen con el selector del sistema.

## Menores

La app es una herramienta para desarrolladores y no está dirigida a menores de 13 años.

## Cambios

Si esta política cambia, se publicará la nueva versión en este mismo documento con su fecha de actualización.

## Contacto

Para cualquier consulta sobre privacidad, escribe al correo de contacto indicado en la ficha de Google Play o abre una incidencia en https://github.com/MatiasFrutos/Aurelius-IDE.
