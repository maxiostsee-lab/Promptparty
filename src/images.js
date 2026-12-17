// Bildgenerierung. Das ist die EINZIGE Stelle, die du ändern musst,
// wenn du später einen anderen Bild-Anbieter (z. B. FLUX schnell über eine bezahlte API) nutzen willst.
//
// Einstellungen über Umgebungsvariablen:
//   IMAGE_PROVIDER     = pollinations (Standard, kostenlos) oder placeholder (zum Testen ohne Internet)
//   POLLINATIONS_TOKEN = optionaler Schlüssel von https://enter.pollinations.ai (weniger Wartezeit)
//   IMAGE_DAILY_LIMIT  = maximale Bilder pro Tag (Standard 300), schützt vor Überraschungen

const PROVIDER = (process.env.IMAGE_PROVIDER || 'pollinations').toLowerCase();
const DAILY_LIMIT = parseInt(process.env.IMAGE_DAILY_LIMIT || '300', 10);
const TIMEOUT_MS = 45000;

let usage = { day: today(), count: 0 };
function today() {
  return new Date().toISOString().slice(0, 10);
}

function checkDailyLimit() {
  if (usage.day !== today()) usage = { day: today(), count: 0 };
  if (usage.count >= DAILY_LIMIT) {
    throw new Error('Tageslimit für Bilder erreicht');
  }
  usage.count++;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithTimeout(url, options, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Kostenloser Dienst ohne Anmeldung. Ohne Schlüssel: etwa 1 Bild alle 45 Sekunden pro Server.
async function pollinations(prompt) {
  const seed = Math.floor(Math.random() * 1e9);
  const url =
    'https://image.pollinations.ai/prompt/' + encodeURIComponent(prompt) +
    `?width=768&height=768&seed=${seed}&safe=true&nologo=true`;
  const headers = {};
  if (process.env.POLLINATIONS_TOKEN) headers.Authorization = 'Bearer ' + process.env.POLLINATIONS_TOKEN;

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetchWithTimeout(url, { headers }, TIMEOUT_MS);
    if (res.ok) {
      const type = res.headers.get('content-type') || 'image/jpeg';
      if (!type.startsWith('image/')) throw new Error('Antwort war kein Bild');
      return { buffer: Buffer.from(await res.arrayBuffer()), contentType: type };
    }
    // 402/429 = zu viele Anfragen: kurz warten und einmal neu versuchen.
    if ((res.status === 402 || res.status === 429) && attempt === 0) {
      const wait = Math.min(parseInt(res.headers.get('retry-after') || '10', 10) || 10, 20);
      await sleep(wait * 1000);
      continue;
    }
    throw new Error('Bilddienst antwortete mit Status ' + res.status);
  }
  throw new Error('Bilddienst nicht erreichbar');
}

// Testbild ohne Internet: eine bunte Karte mit dem Prompt als Text.
async function placeholder(prompt) {
  await sleep(800);
  const esc = (s) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const lines = [];
  let line = '';
  for (const w of prompt.split(/\s+/)) {
    if ((line + ' ' + w).trim().length > 26) { lines.push(line.trim()); line = w; } else line += ' ' + w;
  }
  lines.push(line.trim());
  const hue = Math.floor(Math.random() * 360);
  const text = lines.slice(0, 8).map((l, i) =>
    `<text x="384" y="${300 + i * 44}" font-size="34" text-anchor="middle" fill="#fff" font-family="sans-serif">${esc(l)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="768">
<rect width="768" height="768" fill="hsl(${hue},70%,45%)"/>
<circle cx="150" cy="150" r="90" fill="hsl(${(hue + 120) % 360},80%,60%)"/>
<circle cx="640" cy="660" r="120" fill="hsl(${(hue + 240) % 360},80%,60%)"/>
<text x="384" y="200" font-size="40" text-anchor="middle" fill="#fff" font-family="sans-serif">🖼️ Testbild</text>${text}</svg>`;
  return { buffer: Buffer.from(svg), contentType: 'image/svg+xml' };
}

const PROVIDERS = { pollinations, placeholder };

async function generateImage(prompt) {
  const fn = PROVIDERS[PROVIDER] || pollinations;
  checkDailyLimit();
  return fn(prompt);
}

module.exports = { generateImage, PROVIDER };
