// Die Spiellogik: Räume, Spieler, Runden, Punkte.
const crypto = require('crypto');
const { categoryList, buildPool, pickWords, parseCustomWords, CATEGORIES } = require('./words');
const { checkGuess, findForbiddenPart, isInappropriate, maskWord } = require('./text');
const { generateImage } = require('./images');

const MAX_PLAYERS = 10;
const CHOOSE_TIME = 15; // Sekunden, um einen von 3 Begriffen zu wählen
const REVEAL_TIME = 7; // Sekunden, in denen die Auflösung gezeigt wird
const DISCONNECT_GRACE = 60; // so lange darf jemand weg sein (z. B. App gewechselt)
const EMOJIS = ['🦄', '🐸', '🐙', '🦊', '🐼', '🐧', '🦖', '🐝', '🦥', '🐢', '🦩', '🐹'];

const rooms = new Map();
const randomId = () => crypto.randomBytes(8).toString('hex');

function makeCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function cleanName(name) {
  const n = String(name || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return n || 'Gast' + Math.floor(Math.random() * 100);
}

class Room {
  constructor(io) {
    this.io = io;
    this.code = makeCode();
    this.players = new Map(); // id -> Spieler
    this.keyToId = new Map(); // geheimer Schlüssel des Browsers -> Spieler-ID
    this.hostId = null;
    this.settings = {
      rounds: 3,
      promptTime: 30,
      guessTime: 80,
      categories: Object.keys(CATEGORIES),
      customWords: '',
      onlyCustom: false,
    };
    this.state = 'lobby';
    this.timers = [];
    this.lastActive = Date.now();
    this.resetGame();
  }

  resetGame() {
    this.clearTimers();
    this.state = 'lobby';
    this.round = 0;
    this.queue = [];
    this.usedWords = new Set();
    this.turn = null;
    for (const p of this.players.values()) p.score = 0;
  }

  // ---------- Spieler ----------

  join(socket, name, key) {
    this.lastActive = Date.now();
    let player = key && this.players.get(this.keyToId.get(key));
    if (player) {
      // Bekannter Spieler kommt zurück (Seite neu geladen, Handy war kurz weg ...)
      clearTimeout(player.leaveTimer);
      if (player.socketId && player.socketId !== socket.id) {
        const old = this.io.sockets.sockets.get(player.socketId);
        if (old) old.disconnect(true);
      }
      player.connected = true;
      player.socketId = socket.id;
      if (name) player.name = cleanName(name);
    } else {
      if (this.players.size >= MAX_PLAYERS) return { error: 'Der Raum ist voll.' };
      const usedEmojis = new Set([...this.players.values()].map((p) => p.emoji));
      player = {
        id: randomId(),
        name: cleanName(name),
        emoji: EMOJIS.find((e) => !usedEmojis.has(e)) || '🙂',
        score: 0,
        connected: true,
        socketId: socket.id,
        chatTimes: [],
      };
      key = key || randomId();
      this.players.set(player.id, player);
      this.keyToId.set(key, player.id);
      if (!this.hostId) this.hostId = player.id;
      this.systemMessage(`${player.emoji} ${player.name} ist dabei!`);
      // Wer mitten im Spiel dazukommt, ist in dieser Runde auch noch als Prompter dran.
      if (this.round > 0 && this.state !== 'lobby' && this.state !== 'gameover') this.queue.push(player.id);
    }
    socket.join(this.code);
    socket.data.roomCode = this.code;
    socket.data.playerId = player.id;
    this.broadcast();
    return { ok: true, key, playerId: player.id };
  }

  disconnect(playerId, socketId) {
    const player = this.players.get(playerId);
    if (!player || player.socketId !== socketId) return;
    player.connected = false;
    player.socketId = null;
    player.leaveTimer = setTimeout(() => this.remove(playerId), DISCONNECT_GRACE * 1000);
    this.afterPlayerChange();
    this.broadcast();
  }

  leave(playerId) {
    this.remove(playerId);
  }

  remove(playerId) {
    const player = this.players.get(playerId);
    if (!player) return;
    clearTimeout(player.leaveTimer);
    this.players.delete(playerId);
    for (const [k, id] of this.keyToId) if (id === playerId) this.keyToId.delete(k);
    this.systemMessage(`${player.emoji} ${player.name} hat das Spiel verlassen.`);
    if (this.players.size === 0) {
      this.clearTimers();
      rooms.delete(this.code);
      return;
    }
    this.afterPlayerChange();
    this.broadcast();
  }

  afterPlayerChange() {
    const connected = this.connectedPlayers();
    // Wer kurz weg ist (z. B. App gewechselt), zählt noch mit, bis die Wartezeit um ist.
    if (!this.players.has(this.hostId) || !this.players.get(this.hostId).connected) {
      const next = connected[0] || [...this.players.values()][0];
      if (next && next.id !== this.hostId) this.hostId = next.id;
    }
    if (this.state === 'lobby' || this.state === 'gameover') return;
    if (this.players.size < 2) {
      this.systemMessage('Zu wenige Spieler – zurück in die Lobby.');
      this.resetGame();
      return;
    }
    const t = this.turn;
    if (!t) return;
    const prompter = this.players.get(t.prompterId);
    if (!prompter && ['choosing', 'prompting', 'generating', 'guessing'].includes(this.state)) {
      this.endTurn('Der Prompter ist weg.');
    } else if (this.state === 'guessing') {
      this.checkAllGuessed();
    }
  }

  connectedPlayers() {
    return [...this.players.values()].filter((p) => p.connected);
  }

  // ---------- Einstellungen & Start ----------

  updateSettings(playerId, s) {
    if (playerId !== this.hostId || this.state !== 'lobby') return;
    const clamp = (v, min, max, def) => {
      const n = parseInt(v, 10);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
    };
    const cur = this.settings;
    this.settings = {
      rounds: clamp(s.rounds, 1, 10, cur.rounds),
      promptTime: clamp(s.promptTime, 10, 120, cur.promptTime),
      guessTime: clamp(s.guessTime, 30, 180, cur.guessTime),
      categories: Array.isArray(s.categories) ? s.categories.filter((c) => CATEGORIES[c]) : cur.categories,
      customWords: typeof s.customWords === 'string' ? s.customWords.slice(0, 3000) : cur.customWords,
      onlyCustom: typeof s.onlyCustom === 'boolean' ? s.onlyCustom : cur.onlyCustom,
    };
    this.broadcast();
  }

  start(playerId) {
    if (playerId !== this.hostId) return;
    if (this.state !== 'lobby' && this.state !== 'gameover') return;
    if (this.connectedPlayers().length < 2) {
      return this.privateMessage(playerId, 'Ihr braucht mindestens 2 Spieler.');
    }
    this.resetGame();
    this.pool = buildPool(this.settings.categories, parseCustomWords(this.settings.customWords), this.settings.onlyCustom);
    this.systemMessage('🎉 Das Spiel startet!');
    this.nextTurn();
  }

  backToLobby(playerId) {
    if (playerId !== this.hostId) return;
    this.resetGame();
    this.broadcast();
  }

  // ---------- Ablauf einer Runde ----------

  nextTurn() {
    this.clearTimers();
    let prompterId = null;
    while (!prompterId) {
      if (this.queue.length === 0) {
        this.round++;
        if (this.round > this.settings.rounds) return this.gameOver();
        this.queue = this.connectedPlayers().map((p) => p.id);
      }
      const id = this.queue.shift();
      const p = this.players.get(id);
      if (p && p.connected) prompterId = id;
    }
    for (const p of this.players.values()) p.guessed = false;
    const choices = pickWords(this.pool, 3, this.usedWords);
    this.turn = {
      id: randomId(),
      prompterId,
      choices,
      word: null,
      draft: '',
      prompt: null,
      image: null,
      fallbackText: null,
      revealed: new Set(),
      points: {},
      guessCount: 0,
    };
    this.setPhase('choosing', CHOOSE_TIME, () => this.chooseWord(prompterId, choices[Math.floor(Math.random() * 3)]));
  }

  chooseWord(playerId, word) {
    const t = this.turn;
    if (this.state !== 'choosing' || !t || playerId !== t.prompterId || !t.choices.includes(word)) return;
    t.word = word;
    this.usedWords.add(word);
    this.startPrompting(t, this.settings.promptTime);
  }

  startPrompting(t, seconds) {
    this.setPhase('prompting', seconds, () => {
      // Zeit um: den Entwurf nehmen, falls er gültig ist.
      if (!this.submitPrompt(t.prompterId, t.draft, true)) {
        this.endTurn('Kein gültiger Prompt – leider keine Punkte.');
      }
    });
  }

  saveDraft(playerId, text) {
    const t = this.turn;
    if (this.state === 'prompting' && t && playerId === t.prompterId) t.draft = String(text || '').slice(0, 200);
  }

  // Gibt true zurück, wenn der Prompt angenommen wurde.
  submitPrompt(playerId, text, auto = false) {
    const t = this.turn;
    if (this.state !== 'prompting' || !t || playerId !== t.prompterId) return false;
    const prompt = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    let error = null;
    if (prompt.length < 3) error = 'Der Prompt ist zu kurz.';
    else if (isInappropriate(prompt)) error = 'Bitte nur jugendfreie Prompts 🙏';
    else {
      const bad = findForbiddenPart(prompt, t.word);
      if (bad) error = `„${bad}“ verrät den Begriff – beschreibe es anders!`;
    }
    if (error) {
      if (!auto) this.emitTo(playerId, 'promptError', error);
      return false;
    }
    t.prompt = prompt;
    this.setPhase('generating', 0);
    this.makeImage(t);
    return true;
  }

  async makeImage(t) {
    let problem = null;
    try {
      const img = await generateImage(t.prompt);
      t.image = { buffer: img.buffer, contentType: img.contentType, id: randomId() };
      if (img.warning) problem = img.warning;
    } catch (err) {
      console.warn('Bild fehlgeschlagen:', err.message);
      if (err.rejected && !t.retried && this.turn === t && this.state === 'generating') {
        // Die KI hat den Prompt abgelehnt: der Prompter darf es einmal anders formulieren.
        t.retried = true;
        t.draft = t.prompt;
        this.startPrompting(t, 25);
        this.emitTo(t.prompterId, 'promptError', 'Die Bild-KI hat diesen Prompt abgelehnt. Formuliere ihn bitte harmloser!');
        this.systemMessage('🤖 Die Bild-KI wollte das nicht malen – der Prompter versucht es nochmal.');
        return;
      }
      t.fallbackText = t.prompt;
      problem = err.message;
    }
    if (this.turn !== t || this.state !== 'generating') return; // Runde wurde inzwischen beendet
    const total = this.settings.guessTime;
    this.setPhase('guessing', total, () => this.endTurn('Die Zeit ist um!'));
    // Kurzer Hinweis im Chat, damit man sieht, was mit der Bild-KI los war.
    if (problem) this.systemMessage(`⚠️ Bild-KI: ${problem}`);
    if (t.fallbackText) this.systemMessage('🤖 Die Bild-KI streikt gerade – hier gibt es den Prompt als Text.');
    // Hinweise: nach 50 % und 75 % der Zeit wird je ein Buchstabe aufgedeckt.
    this.later(total * 0.5, () => this.revealLetter(t));
    this.later(total * 0.75, () => this.revealLetter(t));
  }

  revealLetter(t) {
    if (this.turn !== t || this.state !== 'guessing') return;
    const hidden = [...t.word].map((ch, i) => i).filter((i) => /[\p{L}\p{N}]/u.test(t.word[i]) && !t.revealed.has(i));
    if (hidden.length <= 1) return;
    t.revealed.add(hidden[Math.floor(Math.random() * hidden.length)]);
    this.broadcast();
  }

  checkAllGuessed() {
    const t = this.turn;
    if (this.state !== 'guessing' || !t) return;
    const guessers = this.connectedPlayers().filter((p) => p.id !== t.prompterId);
    if (guessers.length > 0 && guessers.every((p) => p.guessed)) this.endTurn('Alle haben es erraten! 🥳');
  }

  endTurn(reason) {
    const t = this.turn;
    if (!t || this.state === 'reveal') return;
    this.clearTimers();
    // Punkte für den Prompter: 100 pro richtigem Rater.
    const prompter = this.players.get(t.prompterId);
    if (prompter && t.guessCount > 0) {
      const pts = t.guessCount * 100;
      prompter.score += pts;
      t.points[prompter.id] = pts;
    }
    t.reason = reason;
    this.setPhase('reveal', REVEAL_TIME, () => this.nextTurn());
  }

  gameOver() {
    this.clearTimers();
    this.state = 'gameover';
    this.turn = null;
    this.endsAt = null;
    this.systemMessage('🏁 Spiel vorbei!');
    this.broadcast();
  }

  // ---------- Chat & Raten ----------

  chat(playerId, raw) {
    const player = this.players.get(playerId);
    const text = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!player || !text) return;
    // Einfacher Spam-Schutz: höchstens 5 Nachrichten in 3 Sekunden.
    const now = Date.now();
    player.chatTimes = player.chatTimes.filter((x) => now - x < 3000);
    if (player.chatTimes.length >= 5) return;
    player.chatTimes.push(now);

    const t = this.turn;
    const turnActive = t && t.word && ['prompting', 'generating', 'guessing'].includes(this.state);
    const knowsWord = turnActive && (player.id === t.prompterId || player.guessed);

    if (knowsWord) {
      // Wer das Wort kennt, schreibt nur an die anderen Wissenden, damit nichts verraten wird.
      const msg = { type: 'secret', name: player.name, emoji: player.emoji, text };
      for (const p of this.players.values()) {
        if (p.id === t.prompterId || p.guessed) this.emitTo(p.id, 'chat', msg);
      }
      return;
    }

    if (this.state === 'guessing' && t) {
      const result = checkGuess(text, t.word);
      if (result === 'correct') {
        player.guessed = true;
        const total = this.settings.guessTime * 1000;
        const left = Math.max(0, this.endsAt - Date.now());
        const pts = 100 + Math.round((400 * left) / total) + (t.guessCount === 0 ? 50 : 0);
        player.score += pts;
        t.points[player.id] = pts;
        t.guessCount++;
        this.broadcastChat({ type: 'correct', text: `${player.emoji} ${player.name} hat es erraten! (+${pts})` });
        this.broadcast();
        this.checkAllGuessed();
        return;
      }
      if (result === 'close') {
        this.emitTo(player.id, 'chat', { type: 'close', text: `„${text}“ ist knapp daneben! 🔥` });
        // Die anderen sehen die Nachricht trotzdem, so wie jede falsche Antwort.
      }
    }
    this.broadcastChat({ type: 'chat', name: player.name, emoji: player.emoji, text });
  }

  // ---------- Hilfsfunktionen ----------

  setPhase(state, seconds, onEnd) {
    this.clearTimers();
    this.state = state;
    this.endsAt = seconds ? Date.now() + seconds * 1000 : null;
    if (seconds && onEnd) this.later(seconds, onEnd);
    this.broadcast();
  }

  later(seconds, fn) {
    this.timers.push(setTimeout(fn, seconds * 1000));
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  emitTo(playerId, event, data) {
    const p = this.players.get(playerId);
    if (p && p.socketId) this.io.to(p.socketId).emit(event, data);
  }

  broadcastChat(msg) {
    this.io.to(this.code).emit('chat', msg);
  }

  systemMessage(text) {
    this.broadcastChat({ type: 'system', text });
  }

  privateMessage(playerId, text) {
    this.emitTo(playerId, 'chat', { type: 'system', text });
  }

  // Schickt jedem Spieler seinen eigenen Blick auf das Spiel.
  broadcast() {
    this.lastActive = Date.now();
    for (const p of this.players.values()) {
      if (p.socketId) this.io.to(p.socketId).emit('state', this.viewFor(p.id));
    }
  }

  viewFor(playerId) {
    const t = this.turn;
    const me = this.players.get(playerId);
    const isPrompter = t && t.prompterId === playerId;
    const showWord = t && t.word && (isPrompter || (me && me.guessed) || this.state === 'reveal');
    const view = {
      code: this.code,
      me: playerId,
      hostId: this.hostId,
      state: this.state,
      round: this.round,
      settings: this.settings,
      categories: categoryList(),
      serverNow: Date.now(),
      endsAt: this.endsAt,
      players: [...this.players.values()]
        .map((p) => ({
          id: p.id,
          name: p.name,
          emoji: p.emoji,
          score: p.score,
          connected: p.connected,
          guessed: !!p.guessed,
        }))
        .sort((a, b) => b.score - a.score),
    };
    if (t) {
      view.turn = {
        prompterId: t.prompterId,
        choices: isPrompter && this.state === 'choosing' ? t.choices : null,
        word: showWord ? t.word : null,
        hint: t.word ? maskWord(t.word, t.revealed) : null,
        imageUrl: t.image ? `/img/${this.code}/${t.image.id}` : null,
        fallbackText: t.fallbackText,
        prompt: this.state === 'reveal' || isPrompter ? t.prompt : null,
        points: this.state === 'reveal' ? t.points : null,
        reason: this.state === 'reveal' ? t.reason : null,
      };
    }
    return view;
  }
}

function createRoom(io) {
  const room = new Room(io);
  rooms.set(room.code, room);
  return room;
}

function getRoom(code) {
  return rooms.get(String(code || '').toUpperCase().trim());
}

// Leere oder vergessene Räume aufräumen.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const nobody = room.connectedPlayers().length === 0;
    if ((nobody && now - room.lastActive > 5 * 60 * 1000) || now - room.lastActive > 3 * 60 * 60 * 1000) {
      room.clearTimers();
      rooms.delete(room.code);
    }
  }
}, 60 * 1000).unref();

module.exports = { createRoom, getRoom, rooms };
