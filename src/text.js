// Textfunktionen: Raten prüfen, Prompt prüfen, Hinweise bauen.

// Macht Text vergleichbar: klein, Umlaute ersetzt, nur Buchstaben/Ziffern/Leerzeichen.
function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Ohne Leerzeichen: "Tung Tung Sahur" -> "tungtungsahur"
function compact(text) {
  return normalize(text).replace(/ /g, '');
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// Ergebnis: 'correct', 'close' oder 'wrong'
function checkGuess(guess, word) {
  const g = compact(guess);
  const w = compact(word);
  if (!g) return 'wrong';
  if (g === w) return 'correct';
  const allowed = w.length <= 5 ? 1 : 2;
  if (levenshtein(g, w) <= allowed) return 'close';
  return 'wrong';
}

// Füllwörter, die im Prompt erlaubt bleiben, auch wenn sie im Begriff stehen.
const STOPWORDS = new Set([
  'der', 'die', 'das', 'ein', 'eine', 'einer', 'und', 'mit', 'auf', 'von', 'vom', 'zum', 'zur',
  'den', 'dem', 'des', 'the', 'and', 'with', 'for', 'is', 'of', 'an', 'im', 'in', 'am', 'is',
]);

// Prüft, ob der Prompt den Begriff (oder Teile davon) verrät.
// Gibt null zurück, wenn alles ok ist, sonst das verbotene Wort.
function findForbiddenPart(prompt, word) {
  const promptNorm = normalize(prompt);
  const promptTokens = promptNorm.split(' ').filter(Boolean);
  const promptCompact = promptNorm.replace(/ /g, '');
  const wordCompact = compact(word);
  const parts = normalize(word).split(' ').filter((p) => p.length >= 3 && !STOPWORDS.has(p));

  if (wordCompact.length >= 3 && promptCompact.includes(wordCompact)) return word;
  for (const part of parts) {
    for (const token of promptTokens) {
      // Kurze Teile (3 Buchstaben) müssen genau passen, längere dürfen auch in Wörtern stecken.
      if (token === part) return part;
      if (part.length >= 4 && token.includes(part)) return part;
      // Fast gleich geschrieben zählt auch ("pinguine", "pingiun").
      if (part.length >= 5 && Math.abs(token.length - part.length) <= 2 && levenshtein(token, part) <= 1) return part;
    }
  }
  return null;
}

// Sehr einfacher Filter für unangemessene Prompts. Die Bild-KI filtert zusätzlich (safe=true).
const BLOCKED = [
  'nackt', 'nude', 'naked', 'porn', 'porno', 'sex', 'nsfw', 'hentai', 'boobs', 'titten',
  'gore', 'blut spritz', 'hitler', 'nazi', 'hakenkreuz', 'swastika', 'kkk', 'vergewalt', 'rape',
];
function isInappropriate(prompt) {
  const p = ' ' + normalize(prompt) + ' ';
  return BLOCKED.some((b) => p.includes(normalize(b)));
}

// Hinweis wie "_ _ _ _   _ _ _" mit einigen aufgedeckten Buchstaben.
function maskWord(word, revealedIdx = new Set()) {
  return [...word]
    .map((ch, i) => {
      if (ch === ' ') return ' ';
      if (!/[\p{L}\p{N}]/u.test(ch)) return ch;
      return revealedIdx.has(i) ? ch : '_';
    })
    .join('');
}

module.exports = { normalize, compact, levenshtein, checkGuess, findForbiddenPart, isInappropriate, maskWord };
