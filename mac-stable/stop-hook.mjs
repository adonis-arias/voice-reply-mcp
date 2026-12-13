// Hook Stop de Claude Code: en modo "auto" lee en voz alta la última respuesta.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DIR = path.join(os.homedir(), ".claude-voice");
const QUEUE = process.env.VOICE_QUEUE || path.join(DIR, "queue.jsonl");
const MAX = 1500;

const readStdin = async () => {
  let s = "";
  for await (const c of process.stdin) s += c;
  return s;
};

const clean = (t) =>
  t
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[*_>|~]/g, "")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();

// Lee solo los últimos 4 MB del transcript (un transcript completo puede pesar cientos de MB).
const tailLines = (p, bytes = 4 << 20) => {
  const fd = fs.openSync(p, "r");
  try {
    const { size } = fs.fstatSync(fd);
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString("utf8").split("\n");
    if (start > 0) lines.shift(); // primera línea cortada
    return lines;
  } finally {
    fs.closeSync(fd);
  }
};

// DEBUG temporal: registrar cada invocación del hook (quitar cuando se confirme que dispara).
try { fs.appendFileSync(path.join(DIR, "hook.log"), new Date().toISOString() + " invoked\n"); } catch {}

try {
  let mode = "request";
  try { mode = fs.readFileSync(path.join(DIR, "mode"), "utf8").trim(); } catch {}
  if (mode !== "auto") process.exit(0);

  const input = JSON.parse(await readStdin());

  // El Stop se dispara antes de que el último mensaje quede grabado en el transcript:
  // leer con reintentos hasta ver el resumen "🔊" (o agotar ~3 s) y no hablar un texto viejo.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const isUserPrompt = (e) => {
    if (e.type !== "user") return false;
    const c = e.message?.content;
    return typeof c === "string" || (Array.isArray(c) && c.some((b) => b.type === "text"));
  };
  const readTurn = () => {
    const lines = tailLines(input.transcript_path).filter(Boolean);
    const entries = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    let start = 0;
    for (let i = entries.length - 1; i >= 0; i--) if (isUserPrompt(entries[i])) { start = i + 1; break; }
    return entries.slice(start).filter((e) => e.type === "assistant");
  };
  const lastText = (turn) => {
    let t = "";
    for (const e of turn) for (const b of e.message?.content || []) if (b.type === "text" && b.text.trim()) t = b.text;
    return t;
  };
  let turn = readTurn();
  for (let i = 0; i < 10 && !/^\s*🔊/m.test(lastText(turn)); i++) {
    await sleep(300);
    turn = readTurn();
  }

  // Si Claude ya habló con speak en este turno, no repetir.
  const spoke = turn.some((e) => (e.message?.content || []).some((b) => b.type === "tool_use" && b.name === "mcp__voice__speak"));
  if (spoke) process.exit(0);

  const last = lastText(turn);
  // Preferir la línea de resumen hablado "🔊 ..." que Claude escribe al final.
  const marked = [...last.matchAll(/^\s*🔊\s*(.+)$/gm)].pop();
  // Ánimo opcional: "🔊[sarcastic] texto"
  const mm = marked ? /^\[([A-Za-z]+)\]\s*(.*)$/.exec(marked[1]) : null;
  const mood = mm ? mm[1].toLowerCase() : undefined;
  let text = clean(mm ? mm[2] : marked ? marked[1] : last);
  if (!text) process.exit(0);
  if (text.length > MAX) text = text.slice(0, MAX).replace(/\s+\S*$/, "") + "…";

  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(QUEUE, JSON.stringify({ t: Date.now(), text, ...(mood ? { mood } : {}) }) + "\n");
} catch {}
process.exit(0);
