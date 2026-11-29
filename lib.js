// Logica comun: limpiar texto para voz y encolarlo (hook Stop, CLI y servidor MCP).
const fs = require('fs');
const os = require('os');
const path = require('path');

const QUEUE = process.env.VOICE_QUEUE || path.join(os.homedir(), '.claude-voice', 'queue.jsonl');
// Tamano de cada trozo hablado (no un limite que descarta: solo cuanto dura cada intervencion).
const CHUNK_CHARS = Number(process.env.VOICE_CHUNK_CHARS || 600);

function clean(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/[#*_>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parte texto largo en trozos hablables: corta en el ultimo fin de frase (o espacio) antes de
 * `max`, nunca a media palabra. No descarta nada: si no hay donde cortar bien, corta en seco,
 * pero el resto siempre sigue en el proximo trozo.
 */
function splitChunks(text, max = CHUNK_CHARS) {
  const chunks = [];
  let rest = text;
  while (rest.length > max) {
    const cut = rest.slice(0, max);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    let splitAt;
    if (end > max * 0.5) splitAt = end + 1;
    else {
      const sp = cut.lastIndexOf(' ');
      splitAt = sp > max * 0.5 ? sp : max;
    }
    chunks.push(rest.slice(0, splitAt).trim());
    rest = rest.slice(splitAt).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

// Encola el texto completo, partido en trozos seguidos si hace falta (ninguno se pierde).
// Solo el primer trozo respeta `extra.interrupt`; el resto nunca interrumpe: espera su turno.
// Devuelve el texto completo encolado, o '' si no quedo nada que decir.
function enqueue(raw, extra = {}) {
  const text = clean(raw);
  if (!text) return '';
  const chunks = splitChunks(text);
  fs.mkdirSync(path.dirname(QUEUE), { recursive: true });
  const base = Date.now();
  chunks.forEach((chunk, i) => {
    const line = { t: base + i, seq: i, text: chunk, ...extra };
    if (i > 0) line.interrupt = false;
    fs.appendFileSync(QUEUE, JSON.stringify(line) + '\n');
  });
  return text;
}

module.exports = { QUEUE, clean, splitChunks, enqueue };
