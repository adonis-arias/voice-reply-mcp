# Lecciones aprendidas

## Limpiar el texto antes de hablar (`lib.js`, `clean()`)
- Bloques de codigo (```` ``` ````): se eliminan por completo; leer codigo en voz alta es ruido.
- Codigo en linea: se conserva el contenido, sin las comillas invertidas.
- Enlaces `[texto](url)`: queda solo el texto. URLs sueltas: se descartan.
- Tablas (lineas con `|`): se eliminan.
- Vinetas y simbolos de markdown (`#`, `*`, `_`, `>`, `~`): se quitan.
- `clean()` ya no recorta. El MCP rechaza lo que pasa del tope (con el motivo) para que el modelo lo reescriba; solo el hook `Stop`, que no puede reescribir, usa `fit()` (fin de frase, luego espacio).
- Si tras limpiar no queda nada, no se encola.

## Voz hablada (modo automatico)
- Un resumen recortado se comio la pregunta final ("¿Como quieres que te llame?"). La voz debe incluir **siempre**
  la conclusion y cualquier pregunta o decision pendiente, con las mismas palabras que el texto.
- La voz es conversacion, no un extracto del texto: conclusion primero, el porque en llano y la pregunta al final, con un objetivo de ~900 caracteres.
- El modo automatico depende de que el modelo siga las instrucciones del MCP. Para garantizarlo hace falta un hook `Stop`.
- Las instrucciones del MCP (`instructions`) se cargan solo al iniciar la sesion: los cambios de modo/personalidad
  aplican a sesiones nuevas; en la sesion en curso hay que aplicarlos a mano.

## Mensajes que se oian cortados (causas reales)
- **`interrupt: true` por defecto en `speak`.** La app esta pensada al reves (`interrupt` falta = espera su turno); con `true` un mensaje nuevo corta el que suena y descarta los pendientes. Ahora el defecto es `false`.
- **Limites que no coincidian:** el MCP admitia 2500 y la app recorta en silencio a 2000 (`MAX_TEXT`). Ahora el tope del MCP nunca pasa de 2000.
- **El recorte era silencioso:** el modelo no sabia que se habia cortado y no podia reescribir. Ahora recibe un error con el exceso.
- El recorte antiguo podia cortar a media palabra si no habia fin de frase en la segunda mitad.

## Voces y servicios
- Un VPS sin tarjeta de sonido no puede hablar ni escuchar: `voice-mode` no sirve ahi. La voz sale en el equipo del usuario.
- Kokoro en un VPS saturado (carga ~9 en 6 nucleos) fue ~60 veces mas lento que el tiempo real (2,6 s de audio en 151 s).
  El problema era el servidor, no Kokoro. En un equipo local normal deberia ir mucho mejor (medirlo).
- Las voces naturales de Windows 11 (Narrador) solo las usa Narrador. **NaturalVoiceSAPIAdapter** (proyecto de la comunidad)
  las expone a SAPI; asi aparecen en `System.Speech`. Las que terminan en "Online" necesitan internet.
- `speechSynthesis` de Electron no listaba esas voces: la app tuvo que listar y hablar via PowerShell `System.Speech`.

## Arquitectura
- Una cola en un archivo + `ssh ... tail -F` es simple, robusto y agnostico de herramienta.
- MCP sobre stdio por SSH: necesita clave sin contrasena y `-T`; cualquier texto extra al conectar rompe el protocolo.
- El estado (`mode`, `persona.json`) vive en archivos: se comparte entre sesiones y dispositivos.
- `node --test tests/` toma la carpeta como archivo en Node 24; usar `node --test`.

## Seguridad
- Host y ruta de la cola se pasan a `ssh` como argumentos separados y se validan; nada se concatena en un shell local.
- No hay claves en el repo; la app usa solo autenticacion por clave SSH.
