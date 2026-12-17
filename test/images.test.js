// Prüft den Cloudflare-Weg mit einem nachgebauten Cloudflare-Server (ohne echtes Konto).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
let calls = [];
let fluxReplies = []; // vorbereitete Antworten für FLUX, eine pro Aufruf
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    calls.push({ url: req.url, auth: req.headers.authorization, json: JSON.parse(body) });
    res.setHeader('Content-Type', 'application/json');
    if (req.url.includes('llama')) {
      return res.end(JSON.stringify({ success: true, result: { response: 'a penguin wearing sunglasses on the beach' } }));
    }
    const reply = fluxReplies.shift() || { ok: true };
    if (reply.ok) return res.end(JSON.stringify({ success: true, result: { image: jpeg.toString('base64') } }));
    res.statusCode = reply.status || 500;
    res.end(JSON.stringify({ success: false, errors: [{ code: reply.code || 1000, message: reply.message }] }));
  });
});

let images;
test.before(async () => {
  await new Promise((r) => server.listen(0, r));
  process.env.CLOUDFLARE_ACCOUNT_ID = 'acc123';
  process.env.CLOUDFLARE_API_TOKEN = 'tok456';
  process.env.CLOUDFLARE_API_BASE = `http://localhost:${server.address().port}`;
  process.env.CLOUDFLARE_RETRY_WAITS = '10,10';
  process.env.IMAGE_PROVIDER = 'pollinations'; // alte Einstellung: Cloudflare gewinnt trotzdem
  delete require.cache[require.resolve('../src/images')];
  images = require('../src/images');
});
test.after(() => server.close());
test.beforeEach(() => { calls = []; fluxReplies = []; });

test('Cloudflare: Prompt wird übersetzt und FLUX liefert ein Bild', async () => {
  assert.strictEqual(images.PROVIDER, 'cloudflare');
  const img = await images.generateImage('ein Vogel mit Sonnenbrille am Strand');
  assert.strictEqual(img.contentType, 'image/jpeg');
  assert.deepStrictEqual(img.buffer, jpeg);
  assert.strictEqual(calls.length, 2);
  assert.match(calls[0].url, /\/accounts\/acc123\/ai\/run\/@cf\/meta\/llama/);
  assert.strictEqual(calls[0].auth, 'Bearer tok456');
  assert.match(calls[1].url, /flux-1-schnell/);
  assert.strictEqual(calls[1].json.prompt, 'a penguin wearing sunglasses on the beach');
  assert.strictEqual(calls[1].json.steps, 4);
});

test('Cloudflare: kurzer Fehler wird mit einem zweiten Versuch abgefangen', async () => {
  fluxReplies = [{ ok: false, status: 500, message: 'Internal error' }, { ok: true }];
  const img = await images.generateImage('ein Vogel');
  assert.deepStrictEqual(img.buffer, jpeg);
  assert.strictEqual(img.warning, undefined);
  assert.strictEqual(calls.filter((c) => c.url.includes('flux')).length, 2);
});

test('Cloudflare: vom Sicherheitsfilter abgelehnter Prompt wird gemeldet', async () => {
  fluxReplies = [{ ok: false, status: 400, code: 3030, message: 'Input prompt contains NSFW content.' }];
  await assert.rejects(images.generateImage('irgendwas'), (err) => err.rejected === true);
  assert.strictEqual(calls.filter((c) => c.url.includes('flux')).length, 1, 'kein zweiter Versuch');
});

test('Cloudflare: Überlastung (Code 3040) wird bis zu dreimal versucht, /status zeigt die Fehler', async () => {
  fluxReplies = [
    { ok: false, status: 429, code: 3040, message: 'Capacity temporarily exceeded' },
    { ok: false, status: 429, code: 3040, message: 'Capacity temporarily exceeded' },
    { ok: true },
  ];
  const img = await images.generateImage('ein Vogel');
  assert.deepStrictEqual(img.buffer, jpeg);
  assert.strictEqual(calls.filter((c) => c.url.includes('flux')).length, 3);
  const st = images.status();
  assert.strictEqual(st.provider, 'cloudflare');
  assert.match(st.letzteEreignisse[0].text, /Cloudflare/);
  assert.ok(st.letzteEreignisse.some((e) => /3040/.test(e.text)));
});
