# Voice Reply — versión estable Mac (Claude Code)

Snapshot de lo que corre en producción en la Mac de Adonis (3-dic-2026): servidor MCP `voice` + hook `Stop`.
Distinto del MCP de la raíz (`mcp-server.js`); aquí `speak` acepta `mood`, `then` e `interrupt`, y hay modo `request`/`auto`.

## Instalar
1. `cd mac-stable && npm install`
2. Copiar la carpeta a `~/.claude-voice-mcp/` (o ajustar las rutas).
3. Registrar el MCP: `claude mcp add -s user voice -- node ~/.claude-voice-mcp/server.mjs`
4. En `~/.claude/settings.json`:
   - permisos: `mcp__voice__speak`, `mcp__voice__set_voice_mode`, `mcp__voice__get_voice_mode`
   - hook: `"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "node \"$HOME/.claude-voice-mcp/stop-hook.mjs\"", "timeout": 10}]}]}`
5. En el `CLAUDE.md` global, pedir que cada respuesta termine con una línea `🔊[ánimo] resumen hablado`.
6. La app del orbe (Electron, "Voice Reply.app") lee `~/.claude-voice/queue.jsonl` y habla; no está en este repo.

## Cómo funciona
El hook toma la última línea `🔊` de la respuesta (con ánimo opcional entre corchetes) y la encola; solo habla si `~/.claude-voice/mode` es `auto`.
Nota: el hook aún escribe `~/.claude-voice/hook.log` (debug temporal).
