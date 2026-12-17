// Bildgenerierung. Das ist die EINZIGE Stelle, die du ändern musst,
// wenn du einen anderen Bild-Anbieter nutzen willst.
//
// Anbieter (Umgebungsvariable IMAGE_PROVIDER):
//   (leer)       = Standard: Cloudflare FLUX.1 schnell, wenn Zugangsdaten eingetragen sind
//                  (gute Bilder, ca. 170 Bilder pro Tag gratis), sonst Pollinations
//                  (kostenlos ohne Anmeldung, aber deutlich schlechtere Bilder)
//   placeholder  = bunte Testbilder ganz ohne Internet
//
// Weitere Einstellungen:
//   CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN = Zugangsdaten für Cloudflare (siehe README)
//   IMAGE_STEPS        = Qualitätsstufen bei FLUX (1 bis 8, Standard 4; mehr = besser, aber teurer)
//   TRANSLATE_PROMPTS  = "false" schaltet das Übersetzen ins Englische aus
//   POLLINATIONS_TOKEN = optionaler Schlüssel von https://enter.pollinations.ai
//   IMAGE_DAILY_LIMIT  = maximale Bilder pro Tag (Standard 300), schützt vor Überraschungen

const env = process.env;
const DAILY_LIMIT = parseInt(env.IMAGE_DAILY_LIMIT || '300', 10);
const TIMEOUT_MS = 45000;

const CF_ACCOUNT = env.CLOUDFLARE_ACCOUNT_ID;
const CF_TOKEN = env.CLOUDFLARE_API_TOKEN;
const CF_BASE = env.CLOUDFLARE_API_BASE || 'https://api.cloudflare.com/client/v4';
const CF_IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
// Llama 3.1 statt 3.2: für 3.2 müsste man bei Cloudflare erst Lizenzbedingungen bestätigen.
const CF_TEXT_MODEL = '@cf/meta/llama-3.1-8b-instruct';
const hasCloudflare = !!(CF_ACCOUNT && CF_TOKEN);

// Sobald Cloudflare-Zugangsdaten eingetragen sind, wird Cloudflare benutzt (außer im Testbild-Modus).
let PROVIDER = (env.IMAGE_PROVIDER || 'auto').toLowerCase();
if (PROVIDER !== 'placeholder') PROVIDER = hasCloudflare ? 'cloudflare' : 'pollinations';

let usage = { day: today(), count: 0 };

// Die letzten Ereignisse rund um die Bild-KI, zu sehen unter /status (hilft bei der Fehlersuche).
const recent = [];
function note(kind, text) {
  recent.unshift({ time: new Date().toISOString(), kind, text: String(text).slice(0, 300) });
  if (recent.length > 30) recent.pop();
  if (kind !== 'ok') console.warn(`[Bild-KI] ${kind}: ${text}`);
}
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

// Erkennt anhand der ersten Bytes, ob es ein JPEG, PNG oder WebP ist.
function imageType(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  return 'image/jpeg';
}

// ---------- Cloudflare Workers AI ----------

async function cloudflareRun(model, body, ms) {
  const res = await fetchWithTimeout(`${CF_BASE}/accounts/${CF_ACCOUNT}/ai/run/${model}`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + CF_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, ms);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.success === false) {
    const first = data && data.errors && data.errors[0];
    const msg = first ? `${first.message}${first.code ? ' (Code ' + first.code + ')' : ''}` : 'Status ' + res.status;
    const err = new Error('Cloudflare: ' + msg);
    err.status = res.status;
    err.code = first && first.code;
    // Kurze Aussetzer (überlastet, Zeitüberschreitung, Serverfehler) lohnen einen neuen Versuch.
    err.retryable = res.status === 429 || res.status === 408 || res.status >= 500 || [3040, 3007, 3008].includes(err.code);
    if (err.code === 3036) err.message = 'Cloudflare: Das Gratis-Kontingent für heute ist aufgebraucht (Code 3036)';
    // Sicherheitsfilter der KI hat den Prompt abgelehnt
    if (/nsfw|unsafe|safety|flagged|inappropriate/i.test(msg)) err.rejected = true;
    throw err;
  }
  return data.result;
}

// Bild-KIs verstehen Englisch viel besser als Deutsch. Darum übersetzen wir den Prompt vorher.
// Klappt das nicht, nehmen wir einfach den Original-Prompt.
async function toEnglish(prompt) {
  if (!hasCloudflare || env.TRANSLATE_PROMPTS === 'false') return prompt;
  try {
    const result = await cloudflareRun(CF_TEXT_MODEL, {
      messages: [
        {
          role: 'system',
          content:
            'You translate image prompts into English for an image generator. ' +
            'Translate the user text into natural English. Keep every detail and do not add or remove anything. ' +
            'Keep names of memes, characters and made-up words exactly as written. ' +
            'If the text is already English, return it unchanged. Reply with the translated prompt only, no quotes, no explanations.',
        },
        { role: 'user', content: prompt },
      ],
      max_tokens: 160,
      temperature: 0,
    }, 10000);
    const text = String((result && result.response) || '').trim().replace(/^["„“]+|["“”]+$/g, '');
    // Sicherheitsnetz: leere oder viel zu lange Antworten ignorieren.
    if (!text || text.length > prompt.length * 3 + 60) return prompt;
    return text;
  } catch (err) {
    note('Übersetzen fehlgeschlagen', err.name === 'AbortError' ? 'Zeitüberschreitung' : err.message);
    return prompt;
  }
}

async function cloudflare(english) {
  const steps = Math.min(8, Math.max(1, parseInt(env.IMAGE_STEPS || '4', 10) || 4));
  const waits = (env.CLOUDFLARE_RETRY_WAITS || '1500,4000').split(',').map(Number);
  let result;
  for (let attempt = 0; ; attempt++) {
    try {
      result = await cloudflareRun(CF_IMAGE_MODEL, { prompt: english, steps, seed: Math.floor(Math.random() * 1e6) }, TIMEOUT_MS);
      break;
    } catch (e) {
      let err = e;
      if (e.name === 'AbortError') {
        err = new Error('Cloudflare: Zeitüberschreitung');
        err.retryable = true;
      }
      note(`Cloudflare Versuch ${attempt + 1}`, err.message);
      if (err.rejected || !err.retryable || attempt >= waits.length) throw err;
      await sleep(waits[attempt]); // kurzer Aussetzer: gleich nochmal versuchen
    }
  }
  if (!result || !result.image) throw new Error('Cloudflare: kein Bild in der Antwort');
  const buffer = Buffer.from(result.image, 'base64');
  return { buffer, contentType: imageType(buffer) };
}

// ---------- Pollinations (gratis ohne Anmeldung) ----------
// Ohne Schlüssel: etwa 1 Bild alle 45 Sekunden pro Server.
async function pollinations(prompt) {
  const seed = Math.floor(Math.random() * 1e9);
  const url =
    'https://image.pollinations.ai/prompt/' + encodeURIComponent(prompt) +
    `?width=768&height=768&seed=${seed}&safe=true&nologo=true`;
  const headers = {};
  if (env.POLLINATIONS_TOKEN) headers.Authorization = 'Bearer ' + env.POLLINATIONS_TOKEN;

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

// ---------- Testbild ohne Internet ----------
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

async function generateImage(prompt) {
  try {
    checkDailyLimit();
  } catch (err) {
    note('Limit', err.message);
    throw err;
  }
  if (PROVIDER === 'placeholder') return placeholder(prompt);
  const english = await toEnglish(prompt);
  if (english !== prompt) console.log(`Prompt übersetzt: "${prompt}" -> "${english}"`);
  if (PROVIDER !== 'cloudflare') {
    const img = await pollinations(english).catch((e) => { note('Pollinations', e.message); throw e; });
    note('ok', 'Bild von Pollinations');
    return img;
  }
  try {
    const img = await cloudflare(english);
    note('ok', 'Bild von Cloudflare');
    return img;
  } catch (err) {
    if (err.rejected) throw err; // abgelehnte Prompts nicht einfach woanders malen lassen
    // Wenn Cloudflare ausfällt (z. B. Tageskontingent leer), springt Pollinations ein.
    const img = await pollinations(english).catch((e2) => {
      note('Ersatz Pollinations', e2.message);
      throw new Error(`${err.message} / Ersatz Pollinations: ${e2.message}`);
    });
    note('ok', 'Bild von Pollinations (Ersatz)');
    return { ...img, warning: `${err.message} – Ersatz-KI benutzt` };
  }
}

function status() {
  return {
    provider: PROVIDER,
    cloudflareEingerichtet: hasCloudflare,
    bilderHeute: usage.day === today() ? usage.count : 0,
    tageslimit: DAILY_LIMIT,
    letzteEreignisse: recent,
  };
}

module.exports = { generateImage, PROVIDER, status };
