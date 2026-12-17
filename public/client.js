// Alles, was im Browser passiert: Bildschirme anzeigen, Eingaben an den Server schicken.
/* global io */
const socket = io();
const $ = (id) => document.getElementById(id);

let state = null; // letzter Spielstand vom Server
let clockOffset = 0; // Unterschied zwischen Server-Uhr und eigener Uhr
let lastRenderKey = ''; // damit die Bühne nicht ständig neu gebaut wird
let draftTimer = null;

// ---------- Name & Wiedereinstieg merken ----------
const store = {
  get name() { return localStorage.getItem('pp_name') || ''; },
  set name(v) { localStorage.setItem('pp_name', v); },
  // Pro Tab gespeichert: so kannst du zum Testen mehrere Tabs als verschiedene Spieler öffnen.
  get session() { try { return JSON.parse(sessionStorage.getItem('pp_session')); } catch { return null; } },
  set session(v) { sessionStorage.setItem('pp_session', JSON.stringify(v)); },
};

$('nameInput').value = store.name;
const inviteCode = new URLSearchParams(location.search).get('r');
if (inviteCode) {
  $('inviteCode').textContent = inviteCode.toUpperCase();
  $('codeInput').value = inviteCode.toUpperCase();
  $('joinInvite').classList.remove('hidden');
}

function currentName() {
  const n = $('nameInput').value.trim();
  if (n) store.name = n;
  return n;
}

function showScreen(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
}

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), 2500);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Startseite ----------
function needName() {
  if (currentName()) return false;
  $('homeError').textContent = 'Bitte gib zuerst einen Namen ein 🙂';
  $('nameInput').focus();
  return true;
}

$('createBtn').onclick = () => {
  if (needName()) return;
  $('chatLog').innerHTML = '';
  socket.emit('create', { name: currentName() }, handleJoin);
};

function joinRoom(code) {
  if (needName()) return;
  code = String(code || '').trim().toUpperCase();
  if (code.length !== 4) {
    $('homeError').textContent = 'Der Code hat 4 Buchstaben.';
    return;
  }
  const s = store.session;
  $('chatLog').innerHTML = '';
  socket.emit('join', { code, name: currentName(), key: s && s.code === code ? s.key : null }, handleJoin);
}
$('joinBtn').onclick = () => joinRoom($('codeInput').value);
$('joinInviteBtn').onclick = () => joinRoom(inviteCode);
$('codeInput').addEventListener('keydown', (e) => e.key === 'Enter' && joinRoom($('codeInput').value));

function handleJoin(res) {
  if (!res || res.error) {
    $('homeError').textContent = (res && res.error) || 'Hat nicht geklappt.';
    if (res && res.error) store.session = null;
    return;
  }
  $('homeError').textContent = '';
  store.session = { code: res.code, key: res.key };
  history.replaceState(null, '', '?r=' + res.code);
}

// Nach einem Verbindungsabbruch (z. B. iPad im Standby) automatisch wieder rein.
socket.on('connect', () => {
  const s = store.session;
  if (s && s.code && store.name) {
    socket.emit('join', { code: s.code, name: store.name, key: s.key }, (res) => {
      if (res && res.error) {
        store.session = null;
        state = null;
        showScreen('home');
      }
    });
  }
});

// ---------- Lobby ----------
$('shareBtn').onclick = async () => {
  const url = location.origin + '/?r=' + state.code;
  if (navigator.share) {
    try { await navigator.share({ title: 'PromptParty', text: 'Komm in meinen PromptParty-Raum!', url }); return; } catch { /* abgebrochen */ }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link kopiert! 📋');
  } catch {
    $('shareHint').textContent = url;
  }
};

$('leaveBtn').onclick = () => {
  socket.emit('leave');
  store.session = null;
  state = null;
  history.replaceState(null, '', '/');
  showScreen('home');
};

function sendSettings() {
  socket.emit('settings', {
    rounds: $('setRounds').value,
    promptTime: $('setPromptTime').value,
    guessTime: $('setGuessTime').value,
    categories: [...document.querySelectorAll('#setCategories input:checked')].map((i) => i.value),
    customWords: $('setCustom').value,
    onlyCustom: $('setOnlyCustom').checked,
  });
}
['setRounds', 'setPromptTime', 'setGuessTime', 'setOnlyCustom'].forEach((id) => $(id).addEventListener('change', sendSettings));
let customTimer;
$('setCustom').addEventListener('input', () => {
  clearTimeout(customTimer);
  customTimer = setTimeout(sendSettings, 600);
});
$('startBtn').onclick = () => socket.emit('start');

function renderLobby() {
  const isHost = state.me === state.hostId;
  $('lobbyCode').textContent = state.code;
  $('playerCount').textContent = `(${state.players.length})`;
  $('lobbyPlayers').innerHTML = state.players
    .map((p) => `<li class="${p.connected ? '' : 'offline'}"><span class="emoji">${p.emoji}</span>${esc(p.name)}
      ${p.id === state.hostId ? '<span class="badge">Host</span>' : ''}${p.id === state.me ? '<span class="badge me">Du</span>' : ''}</li>`)
    .join('');

  const s = state.settings;
  const setIfIdle = (el, prop, val) => { if (document.activeElement !== el) el[prop] = val; };
  setIfIdle($('setRounds'), 'value', String(s.rounds));
  setIfIdle($('setPromptTime'), 'value', String(s.promptTime));
  setIfIdle($('setGuessTime'), 'value', String(s.guessTime));
  setIfIdle($('setCustom'), 'value', s.customWords);
  $('setOnlyCustom').checked = s.onlyCustom;

  const catBox = $('setCategories');
  if (!catBox.children.length) {
    catBox.innerHTML = state.categories
      .map((c) => `<label class="chip"><input type="checkbox" value="${c.id}"><span>${esc(c.label)}</span></label>`)
      .join('');
    catBox.querySelectorAll('input').forEach((i) => i.addEventListener('change', sendSettings));
  }
  catBox.querySelectorAll('input').forEach((i) => { i.checked = s.categories.includes(i.value); });

  document.querySelectorAll('#lobby select, #lobby textarea, #lobby .settings input, #setCategories input, #setOnlyCustom')
    .forEach((el) => { el.disabled = !isHost; });
  $('hostNote').textContent = isHost ? '' : '(stellt der Host ein)';
  $('startBtn').classList.toggle('hidden', !isHost);
  const enough = state.players.filter((p) => p.connected).length >= 2;
  $('startBtn').disabled = !enough;
  $('waitHost').textContent = isHost
    ? enough ? '' : 'Teile den Link – ihr braucht mindestens 2 Spieler.'
    : 'Warte, bis der Host das Spiel startet …';
}

// ---------- Spiel ----------
const LOADING_MESSAGES = [
  'Die KI mischt die Farben …', 'Pixel werden gebügelt …', 'Der Roboter spitzt seine Stifte …',
  'Kreativität wird hochgeladen …', 'Die KI überlegt, was du gemeint hast …', 'Fast fertig … wahrscheinlich …',
];

function playerName(id) {
  const p = state.players.find((x) => x.id === id);
  return p ? `${p.emoji} ${esc(p.name)}` : 'Jemand';
}

function renderGame() {
  const t = state.turn;
  const isPrompter = t && t.prompterId === state.me;
  const me = state.players.find((p) => p.id === state.me);

  $('roundInfo').textContent = state.state === 'gameover' ? 'Ende' : `Runde ${state.round}/${state.settings.rounds}`;
  let hint = '';
  if (t && t.word && (isPrompter || state.state === 'reveal' || (me && me.guessed))) hint = t.word;
  else if (t && t.hint && ['guessing', 'generating', 'prompting'].includes(state.state)) hint = t.hint;
  $('hintWord').textContent = hint;
  $('hintWord').classList.toggle('known', !!(t && t.word));

  // Spielerliste
  $('gamePlayers').innerHTML = state.players
    .map((p, i) => `<div class="pl ${p.guessed ? 'guessed' : ''} ${t && p.id === t.prompterId ? 'prompter' : ''} ${p.connected ? '' : 'offline'}">
        <span class="rank">#${i + 1}</span><span class="emoji">${p.emoji}</span>
        <span class="pname">${esc(p.name)}${p.id === state.me ? ' (du)' : ''}</span>
        <span class="score">${p.score}</span>
        ${t && p.id === t.prompterId ? '<span class="tag">✍️</span>' : ''}
      </div>`)
    .join('');

  // Chat-Eingabe passend beschriften
  const input = $('chatInput');
  if (state.state === 'guessing' && !isPrompter && !(me && me.guessed)) input.placeholder = 'Rate hier …';
  else if (isPrompter || (me && me.guessed)) input.placeholder = 'Nachricht an alle, die es wissen …';
  else input.placeholder = 'Chatten …';

  // Bühne nur neu bauen, wenn sich wirklich etwas geändert hat
  const key = JSON.stringify([state.state, t && t.prompterId, t && t.choices, t && t.imageUrl, t && t.fallbackText,
    t && t.word, state.state === 'gameover' || state.state === 'reveal' ? state.players : null]);
  if (key === lastRenderKey) return;
  lastRenderKey = key;
  const stage = $('stage');
  clearInterval(renderGame.loadingTimer);

  if (state.state === 'choosing') {
    stage.innerHTML = isPrompter
      ? `<h2>Du bist dran! Wähle einen Begriff:</h2>
         <div class="choices">${t.choices.map((w) => `<button class="btn choice" data-word="${esc(w)}">${esc(w)}</button>`).join('')}</div>`
      : `<div class="waiting"><div class="big-emoji bounce">🤔</div><h2>${playerName(t.prompterId)} wählt einen Begriff …</h2></div>`;
    stage.querySelectorAll('.choice').forEach((b) => { b.onclick = () => socket.emit('choose', b.dataset.word); });
  } else if (state.state === 'prompting') {
    if (isPrompter) {
      stage.innerHTML = `<p class="label">Dein Begriff</p><div class="secret-word">${esc(t.word)}</div>
        <form id="promptForm" class="prompt-form">
          <textarea id="promptInput" maxlength="200" rows="3" placeholder="Beschreibe, was auf dem Bild sein soll – ohne den Begriff zu nennen!"></textarea>
          <div class="prompt-row"><span id="promptCount" class="hint">0/200</span>
          <button class="btn" type="submit">Bild erstellen 🎨</button></div>
          <p id="promptError" class="error"></p>
          <p class="hint">Tipp: Beschreibe genau, was zu sehen ist: wer oder was, wie es aussieht, was passiert. Wenn die Zeit abläuft, wird dein Text automatisch abgeschickt.</p>
        </form>`;
      const pi = $('promptInput');
      if (t.prompt) pi.value = t.prompt; // nach einer Ablehnung den alten Text zum Umschreiben zeigen
      pi.focus();
      pi.addEventListener('input', () => {
        $('promptCount').textContent = `${pi.value.length}/200`;
        $('promptError').textContent = '';
        clearTimeout(draftTimer);
        draftTimer = setTimeout(() => socket.emit('draft', pi.value), 300);
      });
      pi.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('promptForm').requestSubmit(); }
      });
      $('promptForm').onsubmit = (e) => {
        e.preventDefault();
        socket.emit('prompt', pi.value);
      };
    } else {
      stage.innerHTML = `<div class="waiting"><div class="big-emoji">✍️</div><h2>${playerName(t.prompterId)} schreibt einen Prompt</h2><div class="dots"><span></span><span></span><span></span></div></div>`;
    }
  } else if (state.state === 'generating') {
    stage.innerHTML = `<div class="waiting"><div class="palette spin">🎨</div><h2 id="loadingMsg">${LOADING_MESSAGES[0]}</h2>
      ${isPrompter ? `<p class="hint">Dein Prompt: „${esc(t.prompt)}“</p>` : ''}</div>`;
    let i = 0;
    renderGame.loadingTimer = setInterval(() => {
      const el = $('loadingMsg');
      if (el) el.textContent = LOADING_MESSAGES[++i % LOADING_MESSAGES.length];
    }, 2200);
  } else if (state.state === 'guessing') {
    stage.innerHTML = `${imageHtml(t)}
      ${isPrompter ? `<p class="hint center">Dein Prompt: „${esc(t.prompt)}“ – jetzt raten die anderen!</p>` : ''}`;
  } else if (state.state === 'reveal') {
    const pts = Object.entries(t.points || {}).sort((a, b) => b[1] - a[1]);
    stage.innerHTML = `<div class="reveal">
        <p class="label">${esc(t.reason || '')}</p>
        <p>Der Begriff war</p><div class="secret-word">${esc(t.word)}</div>
        ${t.prompt ? `<p class="hint">Prompt von ${playerName(t.prompterId)}: „${esc(t.prompt)}“</p>` : ''}
        ${t.imageUrl ? `<img class="thumb" src="${t.imageUrl}" alt="">` : ''}
        <ul class="points">${pts.length ? pts.map(([id, p]) => `<li>${playerName(id)} <b>+${p}</b></li>`).join('') : '<li>Diesmal keine Punkte 😅</li>'}</ul>
      </div>`;
  } else if (state.state === 'gameover') {
    const isHost = state.me === state.hostId;
    const medals = ['🥇', '🥈', '🥉'];
    stage.innerHTML = `<div class="gameover"><h2>🏆 Rangliste</h2>
      <ol class="ranking">${state.players.map((p, i) => `<li class="${i === 0 ? 'winner' : ''}"><span>${medals[i] || '#' + (i + 1)}</span>
        <span>${p.emoji} ${esc(p.name)}</span><b>${p.score}</b></li>`).join('')}</ol>
      ${isHost ? `<div class="row"><button id="againBtn" class="btn big">Nochmal spielen 🔁</button>
        <button id="toLobbyBtn" class="btn secondary">Einstellungen ändern</button></div>`
        : '<p class="hint">Warte auf den Host …</p>'}</div>`;
    if (isHost) {
      $('againBtn').onclick = () => socket.emit('start');
      $('toLobbyBtn').onclick = () => socket.emit('lobby');
    }
  }
}

function imageHtml(t) {
  if (t.imageUrl) return `<div class="image-wrap"><img src="${t.imageUrl}" alt="KI-Bild zum Raten"></div>`;
  if (t.fallbackText) {
    return `<div class="fallback"><div class="big-emoji">🤖💤</div><p>Die Bild-KI streikt gerade. Hier ist der Prompt:</p>
      <blockquote>„${esc(t.fallbackText)}“</blockquote></div>`;
  }
  return '';
}

// ---------- Chat ----------
$('chatForm').onsubmit = (e) => {
  e.preventDefault();
  const text = $('chatInput').value.trim();
  if (!text) return;
  socket.emit('chat', text);
  $('chatInput').value = '';
};

socket.on('chat', (m) => {
  const log = $('chatLog');
  const div = document.createElement('div');
  div.className = 'msg t-' + m.type;
  div.innerHTML = m.name ? `<b>${m.emoji || ''} ${esc(m.name)}:</b> ${esc(m.text)}` : esc(m.text);
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  log.appendChild(div);
  while (log.children.length > 150) log.firstChild.remove();
  if (atBottom) log.scrollTop = log.scrollHeight;
});

socket.on('promptError', (text) => {
  const el = $('promptError');
  if (el) el.textContent = text;
  else toast(text);
});

// ---------- Timer ----------
setInterval(() => {
  if (!state || !state.endsAt) {
    $('timer').classList.add('idle');
    $('timerText').textContent = state && state.state === 'generating' ? '⏳' : '–';
    return;
  }
  $('timer').classList.remove('idle');
  const left = Math.max(0, Math.ceil((state.endsAt - (Date.now() + clockOffset)) / 1000));
  $('timerText').textContent = left;
  $('timer').classList.toggle('urgent', left <= 10 && left > 0);
}, 250);

// ---------- Spielstand vom Server ----------
socket.on('state', (s) => {
  state = s;
  clockOffset = s.serverNow - Date.now();
  if (s.state === 'lobby') {
    lastRenderKey = '';
    showScreen('lobby');
    renderLobby();
  } else {
    showScreen('game');
    renderGame();
  }
});

socket.on('disconnect', () => toast('Verbindung weg … versuche es erneut'));
