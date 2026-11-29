const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voice-reply-'));

function mcp(queueDir, messages, env = {}) {
  const input = messages.map((m) => JSON.stringify(m)).join('\n') + '\n';
  const out = spawnSync('node', [path.join(ROOT, 'mcp-server.js')], {
    input, encoding: 'utf8',
    env: { ...process.env, VOICE_MAX_CHARS: '', VOICE_TARGET_CHARS: '', ...env, VOICE_QUEUE: path.join(queueDir, 'queue.jsonl') },
  }).stdout;
  return out.trim().split('\n').map((l) => JSON.parse(l));
}
const call = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });

test('clean() quita codigo, enlaces, tablas y markdown', () => {
  const { clean } = require('../lib');
  assert.strictEqual(clean('## Hola\n```js\nx()\n```\nMira `a.js` y https://x.com **bien**'), 'Hola Mira a.js y bien');
  assert.strictEqual(clean('```solo codigo```'), '');
  assert.strictEqual(clean('| a | b |\ntexto'), 'texto');
});

test('clean() no recorta: el limite lo decide quien llama', () => {
  const { clean } = require('../lib');
  assert.strictEqual(clean('Frase uno. '.repeat(500)).length, 'Frase uno.'.length * 500 + 499);
});

test('fit() recorta en fin de frase y, si no hay, en espacio; nunca a media palabra', () => {
  const { fit } = require('../lib');
  const frases = fit('Frase uno. '.repeat(100), 100);
  assert.ok(frases.length <= 100 && frases.endsWith('.'));
  const corrido = fit('palabra '.repeat(50), 100);
  assert.ok(corrido.length <= 100 && /palabra$/.test(corrido));
  assert.strictEqual(fit('corto', 100), 'corto');
});

test('el trozo nunca supera el de la app (2000); el tope total es aparte y mayor', () => {
  const run = (env) => spawnSync('node', ['-e', "const l=require('./lib');console.log(l.MAX_CHARS,l.TARGET_CHARS,l.CHUNK_MAX)"], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, VOICE_MAX_CHARS: '', VOICE_TARGET_CHARS: '', VOICE_CHUNK_CHARS: '', ...env },
  }).stdout.trim();
  assert.strictEqual(run({}), '12000 1800 1800');
  assert.strictEqual(run({ VOICE_MAX_CHARS: '2500' }), '2500 1800 1800');
  assert.strictEqual(run({ VOICE_CHUNK_CHARS: '9999' }), '12000 1800 2000'); // nunca mas que la app
});

test('MCP: un texto largo se parte en trozos seguidos, sin perder ni resumir nada', () => {
  const dir = tmp();
  const largo = Array.from({ length: 160 }, (_, i) => `Esta es la frase numero ${i + 1} del mensaje largo.`).join(' '); // ~7500
  const res = mcp(dir, [call(1, 'speak', { text: largo.slice(0, 5800), interrupt: true })]);
  assert.strictEqual(res[0].result.isError, false);
  assert.match(res[0].result.content[0].text, /en \d+ partes seguidas/);
  const lines = fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(lines.length >= 4);
  assert.ok(lines.every((l) => l.text.length <= 1800));
  assert.deepStrictEqual(lines.map((l) => l.interrupt), lines.map((_, i) => i === 0));
  assert.strictEqual(lines.map((l) => l.text).join(' '), clean5800(largo));
});
function clean5800(t) { return require('../lib').fit(require('../lib').clean(t.slice(0, 5800))); }

test('MCP: pasarse del tope NO encola ni corta, y explica que hacer', () => {
  const dir = tmp();
  const largo = 'Esto es una frase de relleno para voz. '.repeat(5); // ~195 caracteres
  const res = mcp(dir, [
    call(1, 'speak', { text: largo }),
    call(2, 'speak', { text: 'Texto algo largo para el objetivo pero dentro del tope, ya ves.' }),
    call(3, 'speak', { text: 'Corto.' }),
  ], { VOICE_MAX_CHARS: '100', VOICE_TARGET_CHARS: '40' });
  assert.strictEqual(res[0].result.isError, true);
  assert.match(res[0].result.content[0].text, /No encolado: \d+ caracteres y el tope es 100.*Divide el mensaje en dos llamadas/);
  assert.strictEqual(res[1].result.isError, false);
  assert.match(res[1].result.content[0].text, /^Encolado \(\d+ caracteres, objetivo \d+\)\.$/);
  assert.doesNotMatch(res[2].result.content[0].text, /Largo para voz|partes/);
  const lines = fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual(lines.map((l) => l.text.slice(0, 5)), ['Texto', 'Corto']);
});

test('MCP: interrupt es false por defecto (nada se corta a medias) y true solo si se pide', () => {
  const dir = tmp();
  mcp(dir, [call(1, 'speak', { text: 'Uno.' }), call(2, 'speak', { text: 'Dos.', interrupt: true })]);
  const lines = fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual(lines.map((l) => l.interrupt), [false, true]);
});

test('MCP: modo completo y la descripcion de speak comunican el presupuesto de caracteres', () => {
  const dir = tmp();
  mcp(dir, [call(1, 'voice_mode', { mode: 'completo' })]);
  const res = mcp(dir, [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }]);
  assert.match(res[0].result.instructions, /TODA la respuesta.*hasta 12000.*sin cortar ni resumir/);
  assert.match(res[0].result.instructions, /UNA sola vez/);
  assert.match(res[1].result.tools[0].description, /COMPLETA.*Tope 12000.*nunca se corta ni se resume/);
});

test('MCP: modo resumen pide conversacional pero nunca omitir conclusion/pregunta', () => {
  const dir = tmp();
  mcp(dir, [call(1, 'voice_mode', { mode: 'resumen' })]);
  const res = mcp(dir, [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }]);
  assert.match(res[0].result.instructions, /RESUMEN/);
  assert.match(res[0].result.instructions, /1 a 4 frases/);
  assert.match(res[0].result.instructions, /nunca te comas el dato/);
});

test('MCP: el modo "auto" (nombre viejo) se trata como completo', () => {
  const dir = tmp();
  mcp(dir, [call(1, 'voice_mode', { mode: 'completo' })]); // crea la carpeta de estado
  fs.writeFileSync(path.join(dir, 'mode'), 'auto');
  const res = mcp(dir, [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, call(2, 'voice_mode', {})]);
  assert.match(res[0].result.instructions, /DETALLE COMPLETO/);
  assert.match(res[1].result.content[0].text, /Modo de voz: completo/);
});

test('MCP: initialize, tools/list y speak encolan', () => {
  const dir = tmp();
  const res = mcp(dir, [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    call(3, 'speak', { text: 'Hola **mundo**' }),
    call(4, 'speak', { text: '```solo```' }),
  ]);
  assert.ok(res[0].result.instructions.includes('MANUAL'));
  assert.deepStrictEqual(res[1].result.tools.map((t) => t.name), ['speak', 'voice_mode', 'voice_persona']);
  assert.strictEqual(res[3].result.isError, true);
  const line = JSON.parse(fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').trim());
  assert.strictEqual(line.text, 'Hola mundo');
});

test('MCP: speak con mood valido lo encola, mood invalido falla', () => {
  const dir = tmp();
  const res = mcp(dir, [
    call(1, 'speak', { text: 'Listo.', mood: 'proud' }),
    call(2, 'speak', { text: 'Hola', mood: 'enojado' }),
  ]);
  assert.strictEqual(res[0].result.isError, false);
  assert.ok(res[1].error);
  const line = JSON.parse(fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').trim());
  assert.strictEqual(line.mood, 'proud');
});

test('MCP: voice_mode y voice_persona persisten y validan', () => {
  const dir = tmp();
  mcp(dir, [call(1, 'voice_mode', { mode: 'completo' }), call(2, 'voice_persona', { style: 'jarvis', humor: 75, address: 'joven' })]);
  const res = mcp(dir, [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    call(2, 'voice_mode', { mode: 'xx' }),
    call(3, 'voice_persona', { humor: 150 }),
  ]);
  assert.ok(res[0].result.instructions.includes('DETALLE COMPLETO'));
  assert.ok(res[0].result.instructions.includes('Humor al 75'));
  assert.ok(res[0].result.instructions.includes('joven'));
  assert.ok(res[1].error && res[2].error);
});

test('say.js: texto plano y hook Stop con transcript', () => {
  const dir = tmp();
  const env = { ...process.env, VOICE_QUEUE: path.join(dir, 'queue.jsonl') };
  spawnSync('node', [path.join(ROOT, 'say.js')], { input: 'Prueba plana.', env });
  const tr = path.join(dir, 't.jsonl');
  fs.writeFileSync(tr, [
    '{"type":"user","message":{"content":"hola"}}',
    '{"type":"assistant","message":{"content":[{"type":"text","text":"Primero."},{"type":"tool_use","name":"Bash","input":{}}]}}',
    '{"type":"assistant","message":{"content":[{"type":"text","text":"Respuesta **final**."}]}}',
  ].join('\n'));
  spawnSync('node', [path.join(ROOT, 'say.js')], { input: JSON.stringify({ transcript_path: tr }), env });
  const lines = fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual(lines.map((l) => l.text), ['Prueba plana.', 'Respuesta final.']);
});
