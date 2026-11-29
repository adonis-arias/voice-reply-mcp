#!/usr/bin/env node
// PROTOTIPO (no instalado): hook Stop solo como respaldo de `speak`.
//  - Si el turno ya llamo a speak, no encola nada (sin duplicados ni linea que llegue 6-16 s despues).
//  - Si no, habla `last_assistant_message` del stdin del hook (sin leer el transcript: sin carrera).
//  - Solo lee la cola del transcript (ultimos 4 MB), no el fichero entero (234 MB = ~6 s y ~730 MB de RAM).
const fs = require('fs');
const { enqueue } = require(process.env.VOICE_LIB || './lib');
const SPEAK = 'mcp__voice-reply__speak';

function tailEntries(p, bytes = 4 << 20) {
  const fd = fs.openSync(p, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift(); // primera linea cortada
    const out = [];
    for (const l of lines) { try { out.push(JSON.parse(l)); } catch { /* linea incompleta */ } }
    return out;
  } finally { fs.closeSync(fd); }
}

// Estado del turno en curso: si llamo a speak y su ultimo texto visible.
function turnState(entries) {
  let spoke = false, last = '';
  for (const e of entries) {
    if (e.isSidechain) continue;
    const c = e.message?.content;
    if (e.type === 'user' && !e.isMeta) {
      const isResult = Array.isArray(c) && c.some((b) => b?.type === 'tool_result');
      if (!isResult) { spoke = false; last = ''; }
    }
    if (e.type === 'assistant' && Array.isArray(c)) {
      for (const b of c) {
        if (b.type === 'tool_use' && b.name === SPEAK) spoke = true;
        if (b.type === 'text' && b.text?.trim()) last = b.text;
      }
    }
  }
  return { spoke, last };
}

let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  let hook;
  try { hook = JSON.parse(input); } catch { enqueue(input); return; } // texto plano: CLI
  if (!hook || typeof hook !== 'object') return;
  if (hook.stop_hook_active) return;
  const st = hook.transcript_path ? turnState(tailEntries(hook.transcript_path)) : { spoke: false, last: '' };
  if (st.spoke) return; // speak ya hablo este turno
  const text = typeof hook.last_assistant_message === 'string' ? hook.last_assistant_message : (hook.text || st.last);
  if (text) enqueue(text);
});
