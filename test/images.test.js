// Prüft den Cloudflare-Weg mit einem nachgebauten Cloudflare-Server (ohne echtes Konto).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

test('Cloudflare: Prompt wird übersetzt und FLUX liefert ein Bild', async (t) => {
  const calls = [];
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const json = JSON.parse(body);
      calls.push({ url: req.url, auth: req.headers.authorization, json });
      res.setHeader('Content-Type', 'application/json');
      if (req.url.includes('llama')) {
        res.end(JSON.stringify({ success: true, result: { response: 'a penguin wearing sunglasses on the beach' } }));
      } else {
        res.end(JSON.stringify({ success: true, result: { image: jpeg.toString('base64') } }));
      }
    });
  });
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());

  process.env.CLOUDFLARE_ACCOUNT_ID = 'acc123';
  process.env.CLOUDFLARE_API_TOKEN = 'tok456';
  process.env.CLOUDFLARE_API_BASE = `http://localhost:${server.address().port}`;
  process.env.IMAGE_PROVIDER = 'pollinations'; // alte Einstellung: Cloudflare gewinnt trotzdem
  delete require.cache[require.resolve('../src/images')];
  const { generateImage, PROVIDER } = require('../src/images');
  assert.strictEqual(PROVIDER, 'cloudflare');

  const img = await generateImage('ein Vogel mit Sonnenbrille am Strand');
  assert.strictEqual(img.contentType, 'image/jpeg');
  assert.deepStrictEqual(img.buffer, jpeg);

  assert.strictEqual(calls.length, 2);
  assert.match(calls[0].url, /\/accounts\/acc123\/ai\/run\/@cf\/meta\/llama/);
  assert.strictEqual(calls[0].auth, 'Bearer tok456');
  assert.match(calls[1].url, /flux-1-schnell/);
  assert.strictEqual(calls[1].json.prompt, 'a penguin wearing sunglasses on the beach');
  assert.strictEqual(calls[1].json.steps, 4);
});
