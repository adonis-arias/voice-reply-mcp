# Voice Reply — versión estable Mac (Claude Code)

Snapshot de lo que corre en la Mac de Adonis (verificado dic-2026): un servidor MCP `voice` y un hook `Stop` que hacen que
Claude Code **hable** por el orbe de escritorio. Es independiente del MCP genérico de la raíz del repo (`mcp-server.js`).

```
Claude Code ──► MCP "voice" (server.mjs) ──┐
     │                                      ├─► ~/.claude-voice/queue.jsonl ─► app "Voice Reply" (Electron) ─► voz + orbe
     └─► hook Stop (stop-hook.mjs) ────────┘      (una línea JSON por evento)
```

La app del orbe **no sabe nada de Claude**: solo lee la cola. No está en este repo.

## Archivos

| Archivo | Función |
|---|---|
| `server.mjs` | Servidor MCP (stdio, SDK oficial + zod). Herramientas `speak`, `set_voice_mode`, `get_voice_mode`, `emote`. |
| `stop-hook.mjs` | Hook `Stop`: en modo `auto` toma la línea `🔊` de la última respuesta y la encola. |
| `package.json` / `package-lock.json` | Dependencias (`@modelcontextprotocol/sdk`, `zod`). |

## Estado en disco (`~/.claude-voice/`)

- `queue.jsonl`: cola de eventos. Formato: `{"t": <ms>, "text": "...", "mood"?: "...", "then"?: "...", "interrupt"?: true}`.
- `mode`: `request` (solo habla cuando se lo pides con `speak`) o `auto` (el hook habla cada respuesta). Por defecto `request`.
- `hook.log`: una línea por cada ejecución del hook (depuración; se puede borrar).
- Variable `VOICE_QUEUE` cambia la ruta de la cola (sirve para pruebas).

## Herramientas MCP

- **`speak`** `{text (1-2500), mood?, then?, interrupt?}`: encola el texto. `interrupt: true` corta lo que suena; por defecto espera su turno.
- **`emote`** `{mood, hold?}`: solo cambia la cara del orbe, sin hablar.
- **`set_voice_mode`** `{mode: "request"|"auto"}` y **`get_voice_mode`**.
- Ánimos válidos: `neutral, happy, excited, thinking, curious, sarcastic, surprised, sleepy, sad, worried, alert, glitch, proud, wink`. Uno desconocido cae en `neutral`.

## Cómo decide el hook qué decir

1. Si el modo no es `auto`, sale sin hacer nada.
2. Lee el final del transcript (últimos 4 MB, no el archivo entero) y espera hasta ~3 s a que aparezca la línea `🔊`, porque el `Stop` se dispara antes de que el último mensaje quede grabado.
3. Si en ese turno Claude ya llamó a `mcp__voice__speak`, no repite.
4. Toma la última línea `^🔊 ...` (ánimo opcional: `🔊[proud] texto`). Si no hay línea `🔊`, habla toda la respuesta limpiada de markdown.
5. Limpia código, enlaces, encabezados y símbolos; recorta a 1500 caracteres en límite de palabra.

## Instalación en otra máquina

1. Copia `mac-stable/` a `~/.claude-voice-mcp/` y ejecuta `npm install` dentro (Node 18+).
2. Registra el MCP a nivel usuario:
   `claude mcp add -s user voice -- node ~/.claude-voice-mcp/server.mjs`
3. En `~/.claude/settings.json` añade permisos y hook:
   ```json
   {
     "permissions": { "allow": ["mcp__voice__speak", "mcp__voice__set_voice_mode", "mcp__voice__get_voice_mode"] },
     "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "node \"$HOME/.claude-voice-mcp/stop-hook.mjs\"", "timeout": 10 } ] } ] }
   }
   ```
4. En el `CLAUDE.md` global pide que cada respuesta termine con una línea `🔊[ánimo] resumen hablado` (la personalidad, el tono y la longitud se definen ahí; el código no los impone).
5. Instala la app del orbe, que debe leer `~/.claude-voice/queue.jsonl` (modo local, sin SSH).
6. Reinicia Claude Code y activa el modo: pídele "activa la voz automática" (`set_voice_mode auto`).

## Verificación rápida

```bash
echo '{"t":1,"text":"prueba de voz","mood":"happy"}' >> ~/.claude-voice/queue.jsonl   # el orbe debe hablar
cat ~/.claude-voice/mode                                                              # request | auto
tail -3 ~/.claude-voice/hook.log                                                      # el hook se ejecuta tras cada respuesta
```

## Problemas conocidos

- **Habla un texto viejo o nada**: el hook agota 3 s sin ver la línea `🔊`. Revisa que el `CLAUDE.md` la pida.
- **Habla dos veces**: el turno usó `speak` y además el hook; el hook ya lo evita al detectar `mcp__voice__speak`, salvo que el nombre del MCP no sea `voice`.
- **Hook lento con sesiones enormes**: por eso lee solo la cola del transcript. Si el MCP se registra con otro nombre, ajusta la constante en el hook.
- Los cambios de instrucciones del MCP aplican solo a sesiones nuevas.
