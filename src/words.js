// Wortlisten für PromptParty.
// Du kannst hier jederzeit Begriffe ergänzen oder neue Kategorien anlegen.
// Bewusst KEINE echten Personen: Bild-KIs blockieren die oft.

const CATEGORIES = {
  memes: {
    label: 'Memes & Internet',
    words: [
      'Tung Tung Tung Sahur', 'Ballerina Cappuccina', 'Tralalero Tralala', 'Bombardiro Crocodilo',
      'Brr Brr Patapim', 'Chimpanzini Bananini', 'Lirili Larila', 'Cappuccino Assassino',
      'Nyan Cat', 'Doge', 'Grumpy Cat', 'Troll Face', 'Stonks', 'This is fine',
      'Skibidi Toilet', 'Chill Guy', 'Rickroll', 'Sad Hamster', 'Moo Deng',
      'Pedro Waschbär', 'Keyboard Cat', 'Big Chungus', 'Banane mit Klebeband',
      'Wobbly Cat', 'Capybara Spa', 'Sus Impostor', 'Brainrot', 'Sigma Grindset',
    ],
  },
  tiere: {
    label: 'Tiere',
    words: [
      'Pinguin', 'Faultier', 'Giraffe', 'Oktopus', 'Flamingo', 'Wombat', 'Axolotl',
      'Nacktmull', 'Waschbär', 'Kugelfisch', 'Alpaka', 'Chamäleon', 'Igel', 'Erdmännchen',
      'Seepferdchen', 'Koala', 'Pfau', 'Krake', 'Hamster', 'Lama', 'Schnabeltier', 'Narwal',
    ],
  },
  essen: {
    label: 'Essen',
    words: [
      'Döner', 'Currywurst', 'Pizza Hawaii', 'Brezel', 'Sushi', 'Spaghetti', 'Pfannkuchen',
      'Wackelpudding', 'Popcorn', 'Schwarzwälder Kirschtorte', 'Gurkenglas', 'Avocado',
      'Zuckerwatte', 'Pommes', 'Käsefondue', 'Donut', 'Brokkoli', 'Spiegelei', 'Taco', 'Wassermelone',
    ],
  },
  filme: {
    label: 'Filme & Serien',
    words: [
      'Shrek', 'SpongeBob', 'Pikachu', 'Darth Vader', 'Minions', 'Yoda', 'Godzilla',
      'Harry Potter', 'Gollum', 'Elsa', 'Mario Kart', 'Hogwarts', 'Jurassic Park', 'Titanic',
      'Ghostbusters', 'Sonic', 'Batman', 'Stranger Things', 'Findet Nemo', 'König der Löwen',
    ],
  },
  zufall: {
    label: 'Zufall',
    words: [
      'Astronaut', 'Pirat', 'Vampir', 'Zauberer', 'Ninja', 'Roboter', 'Einhorn', 'Dinosaurier',
      'Vulkan', 'Achterbahn', 'Schneemann', 'Leuchtturm', 'Gartenzwerg', 'Ritterburg', 'UFO',
      'Zombie', 'Mumie', 'Hüpfburg', 'Weihnachtsmann', 'Feuerwehr', 'Toaster', 'Staubsauger',
    ],
  },
};

function categoryList() {
  return Object.entries(CATEGORIES).map(([id, c]) => ({ id, label: c.label, count: c.words.length }));
}

// Baut den Wort-Pool für einen Raum aus den gewählten Kategorien und eigenen Wörtern.
function buildPool(categoryIds, customWords, onlyCustom) {
  const pool = new Set();
  if (!onlyCustom) {
    for (const id of categoryIds || []) {
      const cat = CATEGORIES[id];
      if (cat) cat.words.forEach((w) => pool.add(w));
    }
  }
  for (const w of customWords || []) pool.add(w);
  if (pool.size < 3) {
    // Sicherheitsnetz: wenn zu wenig Wörter da sind, nimm alles.
    Object.values(CATEGORIES).forEach((c) => c.words.forEach((w) => pool.add(w)));
  }
  return [...pool];
}

// Zieht `n` zufällige Wörter, die nicht in `exclude` vorkommen (wenn möglich).
function pickWords(pool, n, exclude = new Set()) {
  let candidates = pool.filter((w) => !exclude.has(w));
  if (candidates.length < n) candidates = [...pool];
  const picked = [];
  while (picked.length < n && candidates.length) {
    const i = Math.floor(Math.random() * candidates.length);
    picked.push(candidates.splice(i, 1)[0]);
  }
  return picked;
}

// "Pinguin, Faultier\nDöner" -> ['Pinguin', 'Faultier', 'Döner']
function parseCustomWords(text) {
  return String(text || '')
    .split(/[,;\n]/)
    .map((w) => w.trim().replace(/\s+/g, ' '))
    .filter((w) => w.length >= 2 && w.length <= 40)
    .slice(0, 200);
}

module.exports = { CATEGORIES, categoryList, buildPool, pickWords, parseCustomWords };
