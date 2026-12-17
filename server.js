// Startpunkt des Servers: liefert die Webseite aus und verbindet die Spieler in Echtzeit.
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { createRoom, getRoom } = require('./src/game');
const { PROVIDER, status } = require('./src/images');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 20000, pingTimeout: 30000 });

app.use(express.static(path.join(__dirname, 'public')));

// Die von der KI erzeugten Bilder werden über diese Adresse an alle Spieler ausgeliefert.
app.get('/img/:code/:id', (req, res) => {
  const room = getRoom(req.params.code);
  const img = room && room.turn && room.turn.image;
  if (!img || img.id !== req.params.id) return res.status(404).send('Bild nicht gefunden');
  res.set('Content-Type', img.contentType);
  res.set('Cache-Control', 'private, max-age=600');
  res.send(img.buffer);
});

app.get('/health', (req, res) => res.send('ok'));

// Zeigt, ob die Bild-KI läuft und welche Fehler zuletzt kamen (ohne Schlüssel oder Prompts).
app.get('/status', (req, res) => {
  res.type('text/plain; charset=utf-8').send(JSON.stringify(status(), null, 2));
});

io.on('connection', (socket) => {
  const room = () => getRoom(socket.data.roomCode);
  const me = () => socket.data.playerId;

  // Wer schon in einem anderen Raum ist, verlässt ihn zuerst.
  const leaveOld = (newCode) => {
    const old = room();
    if (old && old.code !== newCode) {
      socket.leave(old.code);
      old.leave(me());
    }
  };

  socket.on('create', ({ name } = {}, reply) => {
    leaveOld(null);
    const r = createRoom(io);
    const result = r.join(socket, name, null);
    if (typeof reply === 'function') reply({ ...result, code: r.code });
  });

  socket.on('join', ({ code, name, key } = {}, reply) => {
    const r = getRoom(code);
    if (r) leaveOld(r.code);
    const result = r ? r.join(socket, name, key) : { error: 'Diesen Raum gibt es nicht (mehr).' };
    if (typeof reply === 'function') reply({ ...result, code: r && r.code });
  });

  socket.on('settings', (s) => room() && room().updateSettings(me(), s || {}));
  socket.on('start', () => room() && room().start(me()));
  socket.on('lobby', () => room() && room().backToLobby(me()));
  socket.on('choose', (word) => room() && room().chooseWord(me(), word));
  socket.on('draft', (text) => room() && room().saveDraft(me(), text));
  socket.on('prompt', (text) => room() && room().submitPrompt(me(), text));
  socket.on('chat', (text) => room() && room().chat(me(), text));
  socket.on('leave', () => {
    const r = room();
    if (r) {
      socket.leave(r.code);
      r.leave(me());
    }
    socket.data.roomCode = null;
  });
  socket.on('disconnect', () => room() && room().disconnect(me(), socket.id));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`PromptParty läuft auf http://localhost:${PORT} (Bilder: ${PROVIDER})`);
});
