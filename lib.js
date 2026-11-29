// Logica comun: limpiar texto para voz y encolarlo (hook Stop, CLI y servidor MCP).
const fs = require('fs');
const os = require('os');
const path = require('path');

const QUEUE = process.env.VOICE_QUEUE || path.join(os.homedir(), '.claude-voice', 'queue.jsonl');
// La app de escritorio recorta en silencio lo que pase de APP_MAX (MAX_TEXT en core.ts) POR MENSAJE.
// Por eso un texto largo NO se resume ni se manda entero: se parte en trozos de hasta CHUNK_MAX que
// se encolan seguidos y se dicen uno tras otro. MAX_CHARS es el tope TOTAL por llamada a `speak`.
const APP_MAX = 2000;
const CHUNK_MAX = Math.min(Number(process.env.VOICE_CHUNK_CHARS) || 1800, APP_MAX);
const MAX_CHARS = Number(process.env.VOICE_MAX_CHARS) || 12000;
// Lo normal para una respuesta hablada (~2 min). Por encima solo se parte en trozos, no se avisa.
const TARGET_CHARS = Math.min(Number(process.env.VOICE_TARGET_CHARS) || 1800, MAX_CHARS);

function clean(text) {
  // La voz de Windows se para en los caracteres fuera de Latin-1 (el signo menos «−», flechas,
  // rayas): la app pierde el resto del trozo. Se sustituyen antes de hablar.
  text = text
    .replace(/[−–—](?=\s*\d)/g, 'menos ')
    .replace(/[→⇒]/g, ' a ')
    .replace(/≈/g, ' aproximadamente ')
    .replace(/…/g, '...');
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/\|/g, ', ')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/[#*_>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Red de seguridad para quien no puede reescribir (hook Stop): recorta sin partir palabras,
// en el ultimo fin de frase si queda pasada la mitad; si no, en el ultimo espacio.
function fit(text, max = MAX_CHARS) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  let end = -1;
  for (const m of cut.matchAll(/[.?!](?=\s|$)/g)) end = m.index;
  if (end >= max / 2) return cut.slice(0, end + 1);
  const space = cut.lastIndexOf(' ');
  return space >= max / 2 ? cut.slice(0, space) : cut;
}

// Parte `text` en trozos de hasta `max`, sin partir palabras: en el ultimo fin de frase si queda
// pasada la mitad del trozo; si no, en el ultimo espacio. La union de los trozos es el texto entero.
function split(text, max = CHUNK_MAX) {
  const parts = [];
  let rest = text.trim();
  while (rest.length > max) {
    const cut = rest.slice(0, max);
    let end = -1;
    for (const m of cut.matchAll(/[.?!](?=\s|$)/g)) end = m.index;
    let at;
    if (end >= max / 2) at = end + 1;
    else {
      const space = cut.lastIndexOf(' ');
      at = space >= max / 2 ? space : max;
    }
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

// Devuelve el texto encolado, o '' si no quedo nada que decir. Un texto largo se encola en varios
// trozos seguidos; `interrupt` solo aplica al primero (los siguientes esperan su turno).
function enqueue(raw, extra = {}) {
  const text = fit(clean(raw));
  if (!text) return '';
  fs.mkdirSync(path.dirname(QUEUE), { recursive: true });
  const parts = split(text);
  const t = Date.now();
  // Cada trozo lleva su propio `t` (t + índice) y un `seq`: varios trozos con el mismo `t`
  // pueden leerse como un solo evento y uno de ellos se pierde.
  parts.forEach((part, i) => {
    const ex = i === 0 ? extra : { ...extra, interrupt: false };
    fs.appendFileSync(QUEUE, JSON.stringify({ t: t + i, seq: i, text: part, ...ex }) + '\n');
  });
  return text;
}

module.exports = { QUEUE, MAX_CHARS, TARGET_CHARS, CHUNK_MAX, clean, fit, split, enqueue };
