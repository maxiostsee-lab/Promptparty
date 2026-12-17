// Spielt eine komplette Runde mit 3 Spielern durch (ohne Internet, mit Testbildern).
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { io } = require('socket.io-client');

const PORT = 3999;
const URL = `http://localhost:${PORT}`;

function startServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      env: { ...process.env, PORT, IMAGE_PROVIDER: 'placeholder' },
    });
    proc.stdout.on('data', (d) => String(d).includes('läuft') && resolve(proc));
    proc.on('error', reject);
  });
}

function client() {
  const s = io(URL, { transports: ['websocket'], forceNew: true });
  s.states = [];
  s.chats = [];
  s.on('state', (st) => { s.last = st; s.states.push(st); });
  s.on('chat', (m) => s.chats.push(m));
  return s;
}

const call = (s, ev, data) => new Promise((r) => s.emit(ev, data, r));
const waitFor = async (fn, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('Zeitüberschreitung');
};

test('Eine ganze Partie mit 3 Spielern', async (t) => {
  const server = await startServer();
  const players = [client(), client(), client()];
  t.after(() => { players.forEach((p) => p.close()); server.kill(); });

  const created = await call(players[0], 'create', { name: 'Maxi' });
  assert.ok(created.code && created.code.length === 4);
  await call(players[1], 'join', { code: created.code, name: 'Lena' });
  const bad = await call(players[2], 'join', { code: 'ZZZZ', name: 'Tom' });
  assert.ok(bad.error);
  await call(players[2], 'join', { code: created.code.toLowerCase(), name: 'Tom' });
  await waitFor(() => players[0].last && players[0].last.players.length === 3);

  // Nur der Host darf Einstellungen ändern
  players[1].emit('settings', { rounds: 9 });
  players[0].emit('settings', { rounds: 1, promptTime: 20, guessTime: 60 });
  await waitFor(() => players[2].last.settings.rounds === 1);

  players[0].emit('start');
  // In Runde 1 ist jeder einmal dran: 3 Züge
  for (let turn = 0; turn < 3; turn++) {
    const st = await waitFor(() => players[0].last.state === 'choosing' && players[0].last.turn);
    const prompterId = st.prompterId;
    const prompter = players.find((p) => p.last.me === prompterId);
    const guessers = players.filter((p) => p !== prompter);
    await waitFor(() => guessers.every((g) => g.last.state === 'choosing' && g.last.turn.prompterId === prompterId));
    assert.strictEqual(guessers[0].last.turn.choices, null, 'Rater sehen die Auswahl nicht');
    const choices = await waitFor(() => prompter.last.turn && prompter.last.turn.choices);
    assert.strictEqual(choices.length, 3);
    const word = choices[0];
    prompter.emit('choose', word);
    await waitFor(() => guessers[0].last.state === 'prompting');
    assert.strictEqual(guessers[0].last.turn.word, null, 'Rater kennen das Wort nicht');

    // Prompt mit dem Begriff wird abgelehnt
    const err = new Promise((r) => prompter.once('promptError', r));
    prompter.emit('prompt', 'ein Bild von ' + word);
    assert.match(await err, /verrät/);

    prompter.emit('prompt', 'something funny and colorful');
    await waitFor(() => guessers[0].last.state === 'guessing');
    const imgUrl = guessers[0].last.turn.imageUrl;
    assert.ok(imgUrl);
    const res = await fetch(URL + imgUrl);
    assert.strictEqual(res.status, 200);

    // Falsch raten, dann richtig raten
    guessers[0].emit('chat', 'zzzz falsch');
    guessers[0].emit('chat', word);
    await waitFor(() => guessers[0].last.players.find((p) => p.id === guessers[0].last.me).guessed);
    assert.ok(guessers[1].chats.some((m) => m.type === 'correct'));
    assert.ok(!guessers[1].chats.some((m) => m.text === word), 'Das richtige Wort wird nicht verraten');
    guessers[1].emit('chat', word);
    await waitFor(() => players[0].last.state === 'reveal');
    assert.strictEqual(guessers[1].last.turn.word, word);
  }
  const end = await waitFor(() => players[0].last.state === 'gameover' && players[0].last, 15000);
  assert.ok(end.players.every((p) => p.score > 0));
});

test('Wer mitten im Spiel dazukommt, ist in der Runde noch als Prompter dran', async (t) => {
  const server = await startServer();
  const a = client();
  const b = client();
  const c = client();
  t.after(() => { [a, b, c].forEach((p) => p.close()); server.kill(); });
  const { code } = await call(a, 'create', { name: 'A' });
  await call(b, 'join', { code, name: 'B' });
  await waitFor(() => a.last && a.last.players.length === 2);
  a.emit('settings', { rounds: 1 });
  await waitFor(() => a.last.settings.rounds === 1);
  a.emit('start');
  await waitFor(() => a.last.state === 'choosing');
  await call(c, 'join', { code, name: 'C' }); // kommt zu spät
  const prompters = new Set();
  const all = [a, b, c];
  while (true) {
    const st = await waitFor(() => (a.last.state === 'choosing' || a.last.state === 'gameover') && a.last, 15000);
    if (st.state === 'gameover') break;
    const pid = st.turn.prompterId;
    prompters.add(pid);
    const p = all.find((x) => x.last && x.last.me === pid);
    const choices = await waitFor(() => p.last.turn && p.last.turn.choices);
    p.emit('choose', choices[0]);
    await waitFor(() => p.last.state === 'prompting');
    p.emit('prompt', 'something funny and colorful');
    await waitFor(() => a.last.state === 'guessing');
    for (const g of all) if (g !== p) g.emit('chat', choices[0]);
    await waitFor(() => a.last.state === 'reveal');
    await waitFor(() => a.last.state !== 'reveal', 10000);
  }
  assert.strictEqual(prompters.size, 3, 'alle drei waren einmal dran');
  assert.ok(prompters.has(c.last.me));
});
