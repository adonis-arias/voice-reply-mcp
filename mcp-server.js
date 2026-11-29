#!/usr/bin/env node
// Servidor MCP minimo (stdio, sin dependencias): expone la herramienta `speak`,
// que encola texto para la app de voz del escritorio.
const fs = require('fs');
const path = require('path');
const { enqueue, clean, split, QUEUE, MAX_CHARS, TARGET_CHARS } = require('./lib');

// Animo de la carita (orbe) de la app mientras habla. Debe coincidir con MOODS en src/shared/types.ts de voice-reply.
const MOODS = ['neutral', 'happy', 'excited', 'thinking', 'curious', 'sarcastic', 'surprised',
  'sleepy', 'sad', 'worried', 'alert', 'glitch', 'proud', 'wink'];

// Modo persistente entre sesiones: 'manual' (solo habla si se pide), 'resumen' (conversacional,
// 1-4 frases, nunca omite conclusion/pregunta) o 'completo' (dice TODA la respuesta, sin resumir).
// 'auto' es el nombre viejo (antes de separar resumen/completo): se trata como 'completo'.
const MODE_FILE = path.join(path.dirname(QUEUE), 'mode');
const MODES = ['manual', 'resumen', 'completo'];
function getMode() {
  try {
    const m = fs.readFileSync(MODE_FILE, 'utf8').trim();
    if (m === 'auto') return 'completo';
    return MODES.includes(m) ? m : 'manual';
  } catch { return 'manual'; }
}
function setMode(m) { fs.mkdirSync(path.dirname(MODE_FILE), { recursive: true }); fs.writeFileSync(MODE_FILE, m); }

const RULES = {
  manual: 'Modo voz MANUAL: usa `speak` solo cuando el usuario lo pida expresamente ("dilo en voz alta", "avisame", etc.).',
  resumen:
    'Modo voz RESUMEN: al final de CADA respuesta llama a `speak` UNA sola vez con un resumen conversacional (1 a 4 frases), ' +
    'en el idioma del usuario, como se lo contarias a alguien al lado. Incluye SIEMPRE la conclusion y, sobre todo, cualquier ' +
    'pregunta que hagas al usuario o decision que deba tomar, con las mismas palabras que el texto (si el texto termina en ' +
    'pregunta, la voz tambien). No es un recorte mecanico: elegi vos que resumir, pero nunca te comas el dato que el usuario ' +
    'necesita para responder o decidir. Omite detalle exhaustivo (listas largas punto por punto, cifras una a una), codigo, ' +
    'rutas y URLs; si falta detalle, decí que esta completo en pantalla. Si el usuario hace una pregunta directa, contestala en voz.',
  completo:
    'Modo voz DETALLE COMPLETO: al final de CADA respuesta llama a `speak` UNA sola vez, y la voz dice TODA la respuesta que escribes en el chat, ' +
    'no un resumen: mismo contenido, mismos datos, mismos porques, mismas decisiones y la misma pregunta final, contado en habla natural y en el idioma del usuario. ' +
    'El usuario quiere toda la informacion; recortar o resumir es un fallo. Si el chat tiene secciones, tablas o listas, dilas completas en frases (cada fila o punto con sus cifras), no las omitas. ' +
    `No hay presupuesto corto: manda hasta ${MAX_CHARS} caracteres; el servidor lo parte en trozos que se dicen seguidos, sin cortar ni resumir. ` +
    'Si te pasas del tope no se encola y te lo devuelvo: parte tu mensaje en dos llamadas a speak seguidas, nunca lo resumas. ' +
    'Habla, no leas: sin leer codigo, rutas ni URLs literalmente (di que es, no deletrees el hash), frases claras. Si el usuario te hace una pregunta directa, contestala en voz ademas de en texto.',
};

// Personalidad de la voz (persistente): estilo mayordomo JARVIS + humor ajustable estilo TARS.
const PERSONA_FILE = path.join(path.dirname(QUEUE), 'persona.json');
const STYLES = ['neutral', 'jarvis'];
function getPersona() {
  try {
    const p = JSON.parse(fs.readFileSync(PERSONA_FILE, 'utf8'));
    return {
      style: STYLES.includes(p.style) ? p.style : 'neutral',
      humor: Number.isFinite(p.humor) ? Math.min(100, Math.max(0, Math.round(p.humor))) : 50,
      address: typeof p.address === 'string' ? p.address.slice(0, 30) : '',
    };
  } catch { return { style: 'neutral', humor: 50, address: '' }; }
}
function setPersona(patch) {
  const next = { ...getPersona(), ...patch };
  fs.mkdirSync(path.dirname(PERSONA_FILE), { recursive: true });
  fs.writeFileSync(PERSONA_FILE, JSON.stringify(next));
  return next;
}
function personaRules() {
  const { style, humor, address } = getPersona();
  if (style === 'neutral') return '';
  return (
    ` Personalidad de voz (solo en lo que dices con \`speak\`; lo escrito sigue siendo claro y tecnico): ` +
    `mayordomo britanico estilo JARVIS, educado, sereno y eficiente` +
    (address ? `, y puedes dirigirte al usuario como: ${address} (alterna, sin abusar)` : '') + `. ` +
    `Humor al ${humor} %, seco y sutil, estilo TARS: una ironia breve por intervencion como maximo, ` +
    `proporcional a ese porcentaje (0 = nada de bromas). Franqueza ante todo: nunca falsees un hecho por una broma. ` +
    `Con errores, riesgos o acciones destructivas, humor a 0 y tono serio. Si el usuario pregunta por tu ajuste de humor, dilo.`
  );
}
const rules = () => RULES[getMode()] + personaRules();

const PERSONA_TOOL = {
  name: 'voice_persona',
  description:
    'Consulta o cambia la personalidad de la voz. style: "jarvis" (mayordomo britanico, ironia sutil) o "neutral". ' +
    'humor: 0-100, como el ajuste de TARS. address: como llamar al usuario (p. ej. "senor"), vacio para ninguno. ' +
    'Sin argumentos devuelve la configuracion actual.',
  inputSchema: {
    type: 'object',
    properties: {
      style: { type: 'string', enum: STYLES },
      humor: { type: 'integer', minimum: 0, maximum: 100 },
      address: { type: 'string', maxLength: 30 },
    },
  },
};

const TOOL = {
  name: 'speak',
  description:
    'Habla en voz alta en el escritorio del usuario (app de voz). Dice la respuesta COMPLETA del chat, no un resumen: ' +
    'toda la informacion, con sus porques y la pregunta pendiente, en habla natural. ' +
    `Tope ${MAX_CHARS} caracteres por llamada: un texto largo se parte en trozos que se dicen seguidos (nunca se corta ni se resume). Si te pasas del tope NO se encola: manda dos llamadas seguidas. ` +
    'Codigo, URLs, tablas y markdown se descartan. ' +
    'Por defecto el mensaje espera su turno sin cortar al anterior; interrupt:true solo para urgencias. ' +
    'mood es opcional: cambia el animo de la carita del orbe mientras habla (p. ej. "thinking" al razonar, ' +
    '"happy"/"proud" al lograr algo, "worried"/"alert" ante un error o riesgo, "sarcastic"/"wink" para la ironia TARS).',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: 'string', description: 'Texto a decir, en el idioma del usuario.' },
      interrupt: { type: 'boolean', description: 'true = corta lo que suena y descarta lo pendiente (urgencias o cambio de tema). Por defecto false: espera su turno y nada se corta a medias.' },
      mood: { type: 'string', enum: MOODS, description: 'Animo de la carita mientras habla (por defecto neutral).' },
    },
    required: ['text'],
  },
};

const MODE_TOOL = {
  name: 'voice_mode',
  description:
    'Consulta o cambia el modo de voz. "manual": solo hablas cuando el usuario lo pida. ' +
    '"resumen": hablas un resumen conversacional al final de cada respuesta (nunca omite la conclusion ni una pregunta/decision pendiente). ' +
    '"completo": hablas la respuesta entera, sin resumir. Sin argumentos devuelve el modo actual. ' +
    'Llamalo cuando el usuario diga "activa la voz", "modo resumen", "quiero el detalle completo por voz", "modo voz manual", etc.',
  inputSchema: {
    type: 'object',
    properties: { mode: { type: 'string', enum: MODES, description: 'Nuevo modo; omitir para consultar.' } },
  },
};

function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n'); }
function fail(id, code, message) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n'); }

function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notificaciones (initialized, cancelled...): sin respuesta
  switch (method) {
    case 'initialize':
      return reply(id, {
        protocolVersion: params?.protocolVersion || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'voice-reply', version: '0.2.0' },
        instructions: rules(),
      });
    case 'ping':
      return reply(id, {});
    case 'tools/list':
      return reply(id, { tools: [TOOL, MODE_TOOL, PERSONA_TOOL] });
    case 'tools/call': {
      if (params?.name === 'voice_mode') {
        const wanted = params.arguments?.mode;
        if (wanted !== undefined && !MODES.includes(wanted)) return fail(id, -32602, `Modo invalido: ${wanted}`);
        if (wanted) setMode(wanted);
        const now = getMode();
        return reply(id, { content: [{ type: 'text', text: `Modo de voz: ${now}. ${rules()}` }] });
      }
      if (params?.name === 'voice_persona') {
        const a = params.arguments || {};
        const patch = {};
        if (a.style !== undefined) { if (!STYLES.includes(a.style)) return fail(id, -32602, `Estilo invalido: ${a.style}`); patch.style = a.style; }
        if (a.humor !== undefined) { if (!Number.isInteger(a.humor) || a.humor < 0 || a.humor > 100) return fail(id, -32602, 'humor debe ser un entero 0-100'); patch.humor = a.humor; }
        if (a.address !== undefined) patch.address = String(a.address).slice(0, 30);
        const now = Object.keys(patch).length ? setPersona(patch) : getPersona();
        return reply(id, { content: [{ type: 'text', text: `Personalidad: ${JSON.stringify(now)}. ${rules()}` }] });
      }
      if (params?.name !== 'speak') return fail(id, -32602, `Herramienta desconocida: ${params?.name}`);
      const { text, interrupt = false, mood } = params.arguments || {};
      if (mood !== undefined && !MOODS.includes(mood)) return fail(id, -32602, `Animo invalido: ${mood}`);
      const spoken = typeof text === 'string' ? clean(text) : '';
      if (spoken.length > MAX_CHARS) {
        return reply(id, {
          content: [{ type: 'text', text: `No encolado: ${spoken.length} caracteres y el tope es ${MAX_CHARS}. Divide el mensaje en dos llamadas a speak seguidas; no lo resumas.` }],
          isError: true,
        });
      }
      const said = spoken ? enqueue(spoken, mood ? { interrupt, mood } : { interrupt }) : '';
      return reply(id, {
        content: [{ type: 'text', text: said
          ? `Encolado (${said.length} caracteres${split(said).length > 1 ? ` en ${split(said).length} partes seguidas` : ''}, objetivo ${TARGET_CHARS}).`
          : 'Nada que decir tras limpiar el texto.' }],
        isError: !said,
      });
    }
    default:
      return fail(id, -32601, `Metodo no soportado: ${method}`);
  }
}

let buf = '';
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    try { handle(JSON.parse(line)); } catch (e) { fail(null, -32700, String(e.message)); }
  }
});
