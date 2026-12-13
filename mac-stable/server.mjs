import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DIR = path.join(os.homedir(), ".claude-voice");
const QUEUE = process.env.VOICE_QUEUE || path.join(DIR, "queue.jsonl");
const MODE_FILE = path.join(DIR, "mode");
const MODES = ["request", "auto"];

const getMode = () => {
  try {
    const m = fs.readFileSync(MODE_FILE, "utf8").trim();
    return MODES.includes(m) ? m : "request";
  } catch {
    return "request";
  }
};

const MOODS = ["neutral","happy","excited","thinking","curious","sarcastic","surprised","sleepy","sad","worried","alert","glitch","proud","wink"];
const MOOD_HELP = "Ánimo del orbe: " + MOODS.join(", ") + ". Desconocido = neutral.";
const append = (o) => { fs.mkdirSync(DIR, { recursive: true }); fs.appendFileSync(QUEUE, JSON.stringify({ t: Date.now(), ...o }) + "\n"); };

const text = (t) => ({ content: [{ type: "text", text: t }] });
const server = new McpServer({ name: "voice", version: "1.2.0" });

server.tool(
  "speak",
  "Dice un texto en voz alta por el Mac del usuario (Voice Reply). Di un resumen conversacional con personalidad Jarvis/TARS (seco, ingenioso, sarcasmo ligero, llama al usuario 'Adonis'): Resume TODO lo importante de la respuesta (resultado, cambios hechos, advertencias, pasos pendientes y cifras clave), sin recortar detalles relevantes: 2 a 6 frases naturales según la complejidad. Más sarcasmo ingenioso estilo mayordomo Jarvis o TARS de Interstellar (humor ~75%), pero se apaga en errores graves o riesgos. Sin markdown, código ni rutas largas.",
  {
    text: z.string().min(1).max(2500),
    mood: z.string().optional().describe(MOOD_HELP),
    then: z.string().optional().describe("Ánimo al terminar de hablar (por defecto neutral)."),
    interrupt: z.boolean().optional().describe("true corta lo que esté sonando; por defecto espera su turno."),
  },
  async ({ text: t, mood, then, interrupt }) => {
    append({ text: t, ...(mood ? { mood } : {}), ...(then ? { then } : {}), ...(interrupt ? { interrupt: true } : {}) });
    return text("ok");
  }
);

server.tool(
  "emote",
  "Cambia solo la expresión del orbe de Voice Reply, sin hablar. " + MOOD_HELP + " Vuelve a neutral tras `hold` ms.",
  {
    mood: z.string().describe(MOOD_HELP),
    hold: z.number().int().min(500).max(60000).optional().describe("Milisegundos que se mantiene (500-60000, por defecto 6000)."),
    then: z.string().optional(),
  },
  async ({ mood, hold, then }) => {
    append({ mood, ...(hold ? { hold } : {}), ...(then ? { then } : {}) });
    return text("ok");
  }
);

server.tool(
  "set_voice_mode",
  "Cambia el modo de voz. 'request': solo habla cuando el usuario lo pide. 'auto': el hook Stop lee en voz alta cada respuesta al terminar.",
  { mode: z.enum(["request", "auto"]) },
  async ({ mode }) => {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(MODE_FILE, mode + "\n");
    return text(`Modo de voz: ${mode}`);
  }
);

server.tool(
  "get_voice_mode",
  "Devuelve el modo de voz actual (request o auto).",
  {},
  async () => text(getMode())
);

await server.connect(new StdioServerTransport());
