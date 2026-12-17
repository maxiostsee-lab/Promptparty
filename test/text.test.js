const test = require('node:test');
const assert = require('node:assert');
const { checkGuess, findForbiddenPart, maskWord, isInappropriate } = require('../src/text');

test('Raten: richtig, knapp daneben, falsch', () => {
  assert.strictEqual(checkGuess('pinguin', 'Pinguin'), 'correct');
  assert.strictEqual(checkGuess('Tung tung TUNG sahur!', 'Tung Tung Tung Sahur'), 'correct');
  assert.strictEqual(checkGuess('doener', 'Döner'), 'correct');
  assert.strictEqual(checkGuess('pingiun', 'Pinguin'), 'close');
  assert.strictEqual(checkGuess('katze', 'Pinguin'), 'wrong');
  assert.strictEqual(checkGuess('', 'Pinguin'), 'wrong');
});

test('Prompt darf den Begriff nicht verraten', () => {
  assert.ok(findForbiddenPart('ein süßer Pinguin am Strand', 'Pinguin'));
  assert.ok(findForbiddenPart('drei Pinguine tanzen', 'Pinguin'));
  assert.ok(findForbiddenPart('a wooden man saying tung', 'Tung Tung Tung Sahur'));
  assert.ok(findForbiddenPart('pizza with pineapple', 'Pizza Hawaii'));
  assert.strictEqual(findForbiddenPart('black and white bird on ice', 'Pinguin'), null);
  // Füllwörter aus dem Begriff sind erlaubt
  assert.strictEqual(findForbiddenPart('a clownfish lost in the ocean', 'Findet Nemo'), null);
  assert.strictEqual(findForbiddenPart('lion cub held up on a rock, der sunrise', 'König der Löwen'), null);
});

test('Hinweis zeigt nur Striche und Leerzeichen', () => {
  assert.strictEqual(maskWord('Pizza Hawaii'), '_____ ______');
  assert.strictEqual(maskWord('Pizza', new Set([0])), 'P____');
});

test('Einfacher Inhaltsfilter', () => {
  assert.ok(isInappropriate('naked person'));
  assert.ok(!isInappropriate('cute dog in a hat'));
});
