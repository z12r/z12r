import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../gameEngine.js';
import { createApp, discordUserFromToken } from '../server.js';
import { GAMES_CATALOG } from '../gameData.js';
import { QUIZ_QUESTION_BANKS } from '../quizQuestions.js';
import { Leaderboard } from '../leaderboard.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { io as connect } from '../../client/node_modules/socket.io-client/build/esm/index.js';

function fakeSocket(id) {
  return { id, data: {}, join() {} };
}
function manager() {
  return new RoomManager({ to() { return { emit() {} }; } });
}

test('room join requires server-derived identity and caps rooms at eight players', () => {
  const rooms = manager();
  const noUser = rooms.joinRoom(fakeSocket('socket-0'), { roomId: 'room' });
  assert.equal(noUser.error, 'Invalid room or authenticated user');
  for (let i = 0; i < 8; i += 1) {
    const result = rooms.joinRoom(fakeSocket(`socket-${i}`), { roomId: 'room', user: { id: `discord-${i}`, name: `Player ${i}` } });
    assert.equal(result.error, undefined);
  }
  const full = rooms.joinRoom(fakeSocket('socket-9'), { roomId: 'room', user: { id: 'discord-9' } });
  assert.equal(full.error, 'Room is full');
});

test('game catalog has twelve activities and no Connect Four entry', () => {
  assert.equal(GAMES_CATALOG.length, 12);
  assert.equal(GAMES_CATALOG.some((game) => game.id === 'connect-four'), false);
});

test('all six quiz packs contain 1,000 unique four-choice questions', () => {
  assert.deepEqual(Object.keys(QUIZ_QUESTION_BANKS).sort(), ['culture', 'gaming', 'geography', 'mixed', 'science', 'sports']);
  for (const [pack, questions] of Object.entries(QUIZ_QUESTION_BANKS)) {
    assert.equal(questions.length, 1000, `${pack} question count`);
    assert.equal(new Set(questions.map((question) => question.id)).size, 1000, `${pack} ids`);
    assert.equal(new Set(questions.map((question) => question.qAr.trim().normalize('NFKC'))).size, 1000, `${pack} Arabic questions`);
    assert.ok(questions.every((question) => question.optionsAr.length === 4 && question.optionsEn.length === 4));
  }
});

test('quiz questions are not repeated in a room before a bank is exhausted', () => {
  const rooms = manager();
  const room = rooms.getOrCreateRoom('quiz-memory');
  room.settings.rounds = 6;
  rooms.initTriviaClash(room, 'geography');
  const firstIds = room.gameState.questions.map((question) => question.id);
  rooms.clearTimers(room);
  rooms.initTriviaClash(room, 'geography');
  const secondIds = room.gameState.questions.map((question) => question.id);
  assert.equal(new Set([...firstIds, ...secondIds]).size, 12);
  rooms.clearTimers(room);
});

test('only the host can kick another human player, and the kicked player is notified', () => {
  const events = [];
  const rooms = new RoomManager({ to(target) { return { emit(event, payload) { events.push({ target, event, payload }); } }; } });
  const hostSocket = fakeSocket('socket-host');
  const guestSocket = fakeSocket('socket-guest');
  rooms.joinRoom(hostSocket, { roomId: 'kick-room', user: { id: 'host', name: 'Host' } });
  rooms.joinRoom(guestSocket, { roomId: 'kick-room', user: { id: 'guest', name: 'Guest' } });
  const room = rooms.rooms.get('kick-room');

  assert.equal(rooms.kickPlayer(room, 'guest', 'host').ok, false);
  assert.equal(rooms.kickPlayer(room, 'host', 'host').ok, false);
  assert.equal(room.players.has('guest'), true);
  assert.deepEqual(rooms.kickPlayer(room, 'host', 'guest'), { ok: true });
  assert.equal(room.players.has('guest'), false);
  assert.ok(events.some((event) => event.target === 'socket-guest' && event.event === 'room:kicked'));
});

test('malformed numeric game inputs are ignored without exceptions', () => {
  const rooms = manager();
  const socket = fakeSocket('socket-a');
  rooms.joinRoom(socket, { roomId: 'room', user: { id: 'a', name: 'A' } });
  const room = rooms.rooms.get('room');
  room.gameState = { type: 'trivia-clash', subPhase: 'question', answers: {}, startedAt: Date.now() };
  assert.doesNotThrow(() => rooms.submitTriviaAnswer(room, 'a', 'not-an-option'));
  room.gameState = { type: 'tic-tac-toe', winner: null, seats: ['a', 'b'], turn: 0, size: 3, board: Array(9).fill(null) };
  assert.doesNotThrow(() => rooms.playTicTacToeCell(room, 'a', 1.5));
});

test('draw and impostor secrets are not exposed to other users', () => {
  const rooms = manager();
  const room = rooms.getOrCreateRoom('room');
  room.gameState = {
    type: 'draw-guess', round: 1, totalRounds: 1, artistId: 'artist', subPhase: 'drawing',
    wordChoices: [], word: { ar: 'سر', en: 'Secret', catAr: 'x', catEn: 'x' }, strokes: [], guessedIds: [], roundScores: {}, matchScores: {}, endsAt: null,
  };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'guest').word, null);
  assert.equal(rooms.sanitizeGameStateForUser(room, 'artist').word.en, 'Secret');
  room.matchParticipants = new Set(['citizen', 'spy']);
  room.gameState = { type: 'impostor-word', round: 1, totalRounds: 1, subPhase: 'clues', impostorId: 'spy', wordObj: { wordAr: 'سر', wordEn: 'Secret', catAr: 'x', catEn: 'x' }, clues: {}, votes: {}, accusedId: null, impostorGuess: null, roundOutcome: null, matchScores: {}, endsAt: null };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'citizen').secretWord.en, 'Secret');
  assert.equal(rooms.sanitizeGameStateForUser(room, 'spy').secretWord, null);
  assert.equal(rooms.sanitizeGameStateForUser(room, 'spectator').secretWord, null);
});

test('Discord token validation derives identity from /users/@me', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer valid-token');
    return { ok: true, async json() { return { id: '123', username: 'user', global_name: 'Verified User', avatar: 'avatar' }; } };
  };
  try {
    assert.deepEqual(await discordUserFromToken('valid-token'), { id: '123', name: 'Verified User', avatar: 'avatar' });
    assert.equal(await discordUserFromToken('short'), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function once(socket, event, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeout);
    const onEvent = (...args) => {
      clearTimeout(timer);
      resolve(args.length > 1 ? args : args[0]);
    };
    socket.once(event, onEvent);
  });
}

function join(socket, roomId, id) {
  return new Promise((resolve, reject) => {
    socket.emit('room:join', { roomId, user: { id, name: id } }, (result) => {
      if (!result?.ok) reject(new Error(result?.error || 'join failed'));
      else resolve(result);
    });
  });
}

test('Socket.IO integration: drawing, cleanup, and host-only player kicking', async (t) => {
  const previousDemo = process.env.ENABLE_BROWSER_DEMO;
  process.env.ENABLE_BROWSER_DEMO = 'true';
  const { server, rooms } = createApp({ enableStatic: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const url = `http://127.0.0.1:${address.port}`;
  const a = connect(url, { transports: ['websocket'] });
  const b = connect(url, { transports: ['websocket'] });
  let c;
  let d;
  t.after(async () => {
    a.close();
    b.close();
    c?.close();
    d?.close();
    for (const room of rooms.rooms.values()) rooms.clearTimers(room);
    await new Promise((resolve) => server.close(resolve));
    if (previousDemo === undefined) delete process.env.ENABLE_BROWSER_DEMO;
    else process.env.ENABLE_BROWSER_DEMO = previousDemo;
  });
  await Promise.all([once(a, 'connect'), once(b, 'connect')]);

  await join(a, 'integration-draw', 'artist');
  await join(b, 'integration-draw', 'guest');
  const setupState = once(b, 'room:state');
  a.emit('room:select_game', { gameId: 'draw-guess' });
  const selected = await setupState;
  assert.equal(selected.selectedGameId, 'draw-guess');
  const joinedState = once(b, 'room:state');
  a.emit('room:start_game', {}, (result) => assert.equal(result.ok, true));
  const startState = await joinedState;
  assert.equal(startState.players.length, 2);
  assert.equal(startState.gameState.type, 'draw-guess');
  assert.equal(startState.gameState.artistId, 'demo:artist');
  assert.equal(startState.gameState.subPhase, 'choosing');

  const drawingState = once(a, 'room:state');
  a.emit('draw:choose_word', { index: 0 });
  const drawing = await drawingState;
  assert.equal(drawing.gameState.subPhase, 'drawing');

  const stroke = { color: '#ef4444', size: 6, points: [{ x: 0.1, y: 0.2 }, { x: 0.4, y: 0.5 }] };
  const receivedStroke = once(b, 'draw:stroke');
  a.emit('draw:stroke', stroke);
  assert.deepEqual(await receivedStroke, stroke);
  assert.deepEqual(rooms.rooms.get('integration-draw').gameState.strokes, [stroke]);

  const rejected = once(b, 'draw:error');
  b.emit('draw:stroke', stroke);
  assert.equal((await rejected).code, 'not_active_artist');
  assert.equal(rooms.rooms.get('integration-draw').gameState.strokes.length, 1);

  const preview = once(b, 'draw:preview');
  a.emit('draw:preview', { ...stroke, id: 'ignored-by-server' });
  assert.equal((await preview).id, `${a.id}-active`);
  const invalid = once(a, 'draw:error');
  a.emit('draw:stroke', { ...stroke, points: [{ x: 2, y: 0 }] });
  assert.equal((await invalid).code, 'invalid_stroke');

  const cleared = once(b, 'draw:clear');
  a.emit('draw:clear');
  await cleared;
  assert.deepEqual(rooms.rooms.get('integration-draw').gameState.strokes, []);

  const disconnected = once(a, 'room:state');
  b.disconnect();
  const afterLeave = await disconnected;
  // Disconnect grace: player is kept (marked disconnected), not wiped.
  const guestAfter = afterLeave.players.find((player) => player.id === 'demo:guest');
  assert.ok(guestAfter);
  assert.equal(guestAfter.connected, false);

  c = connect(url, { transports: ['websocket'] });
  d = connect(url, { transports: ['websocket'] });
  await Promise.all([once(c, 'connect'), once(d, 'connect')]);
  await join(c, 'integration-kick', 'one');
  await join(d, 'integration-kick', 'two');
  const denied = await new Promise((resolve) => d.emit('room:kick', { targetId: 'demo:one' }, resolve));
  assert.equal(denied.ok, false);
  assert.equal(rooms.rooms.get('integration-kick').players.has('demo:one'), true);

  const kickedNotice = once(d, 'room:kicked');
  const updatedState = once(c, 'room:state');
  const allowed = await new Promise((resolve) => c.emit('room:kick', { targetId: 'demo:two' }, resolve));
  assert.equal(allowed.ok, true);
  assert.deepEqual(await kickedNotice, { roomId: 'integration-kick' });
  const afterKick = await updatedState;
  assert.equal(afterKick.players.some((player) => player.id === 'demo:two'), false);
});

test('leaderboard awards a match once, skips bots, and persists', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zzue-lb-')), 'lb.json');
  const lb = new Leaderboard(file);
  const ranking = [
    { id: '111111111111111111', name: 'Firas', avatar: 'abcdef0123456789abcdef0123456789', isBot: false, matchScore: 300 },
    { id: '222222222222222222', name: 'Guest', avatar: null, isBot: false, matchScore: 120 },
    { id: 'bot-1', name: 'Bot', avatar: null, isBot: true, matchScore: 999 },
  ];
  assert.equal(lb.awardMatch('match-1', ranking), true);
  assert.equal(lb.awardMatch('match-1', ranking), false); // no double count
  const top = lb.top(20);
  assert.equal(top.length, 2);
  assert.deepEqual(
    { name: top[0].name, totalPoints: top[0].totalPoints, gamesPlayed: top[0].gamesPlayed, wins: top[0].wins },
    { name: 'Firas', totalPoints: 300, gamesPlayed: 1, wins: 1 },
  );
  // Anti-farming: 1 human + bot must not count.
  assert.equal(lb.awardMatch('match-solo', [ranking[0], ranking[2]]), false);
  const reloaded = new Leaderboard(file);
  assert.equal(reloaded.top(1)[0].totalPoints, 300);
  assert.equal(reloaded.awardMatch('match-1', ranking), false);
});


test('leaderboard uses Postgres when a SQL client is provided', async () => {
  const matches = new Set();
  const entries = new Map();
  const queries = [];
  // Minimal fake of the Neon tagged-template SQL client.
  const sql = async (strings, ...values) => {
    const q = strings.join('?');
    queries.push(q);
    if (q.includes('CREATE TABLE')) return [];
    if (q.includes('WITH claimed AS')) {
      // Atomic award statement: [matchId, ids[], names[], avatars[], points[], wins[]]
      const [matchId, ids, names, avatars, pointsArr, winsArr] = values;
      if (matches.has(matchId)) return [{ awarded: 0 }];
      matches.add(matchId);
      ids.forEach((id, i) => {
        const e = entries.get(id) || { user_id: id, name: names[i], avatar: avatars[i], points: 0, games: 0, wins: 0 };
        e.name = names[i]; if (avatars[i]) e.avatar = avatars[i];
        e.points = Math.max(0, e.points + pointsArr[i]); e.games += 1; e.wins += winsArr[i];
        entries.set(id, e);
      });
      return [{ awarded: ids.length }];
    }
    if (q.includes('FROM leaderboard_entries')) {
      return [...entries.values()].sort((a, b) => b.points - a.points).slice(0, values[0]);
    }
    throw new Error(`unexpected query: ${q}`);
  };
  const lb = new Leaderboard(null, { sql });
  assert.equal(lb.mode, 'postgres');
  assert.equal(lb.persistent, true);
  const ranking = [
    { id: '111111111111111111', name: 'Firas', avatar: null, isBot: false, matchScore: 200 },
    { id: '222222222222222222', name: 'Guest', avatar: null, isBot: false, matchScore: 50 },
  ];
  assert.equal(await lb.awardMatchAsync('pg-match-1', ranking), true);
  assert.equal(await lb.awardMatchAsync('pg-match-1', ranking), false); // dedupe via match table
  assert.equal(await lb.awardMatchAsync('pg-match-solo', [ranking[0]]), false); // anti-farming
  const top = await lb.topAsync(20);
  assert.equal(top.length, 2);
  assert.deepEqual(
    { name: top[0].name, totalPoints: top[0].totalPoints, gamesPlayed: top[0].gamesPlayed, wins: top[0].wins },
    { name: 'Firas', totalPoints: 200, gamesPlayed: 1, wins: 1 },
  );
  assert.ok(queries.some((q) => q.includes('leaderboard_entries')));
});

test('hidden treasure never leaks positions before digging and awards team points', () => {
  const rooms = manager();
  rooms.joinRoom(fakeSocket('s1'), { roomId: 'treasure', user: { id: '111111111111111111', name: 'A' } });
  const room = rooms.rooms.get('treasure');
  room.selectedGameId = 'hidden-treasure';
  room.settings.rounds = 1;
  rooms.initHiddenTreasure(room);
  const gs = room.gameState;
  assert.equal(gs.treasures.length, 5);
  assert.equal(gs.bombs.length, 4);
  const sanitized = rooms.sanitizeGameStateForUser(room, '111111111111111111');
  assert.deepEqual(sanitized.treasures, []);
  assert.deepEqual(sanitized.bombs, []);
  const before = room.players.get('111111111111111111').score;
  rooms.digTreasure(room, '111111111111111111', gs.treasures[0]);
  assert.equal(gs.dug[gs.treasures[0]].result, 'treasure');
  assert.ok(room.players.get('111111111111111111').score > before);
  rooms.clearTimers(room);
});

// ---- Audit-fix regression tests ----
import { isDictionaryWord, guessMatches } from '../gameEngine.js';
import { corsOriginAllowed } from '../server.js';

function roomWith(rooms, roomId, users) {
  const sockets = users.map((u) => fakeSocket(`s-${u.id}`));
  users.forEach((u, i) => rooms.joinRoom(sockets[i], { roomId, user: u }));
  return { room: rooms.rooms.get(roomId), sockets };
}

test('reaction target color is hidden until go; tic-tac-toe state is explicit', () => {
  const rooms = manager();
  const room = rooms.getOrCreateRoom('rx');
  room.gameState = { type: 'reaction-arena', round: 1, totalRounds: 5, subPhase: 'waiting', goAt: 123, targetColor: 'pink', times: {}, roundWinnerId: null, matchScores: {}, endsAt: null };
  const waiting = rooms.sanitizeGameStateForUser(room, 'a');
  assert.equal(waiting.targetColor, null);
  assert.equal(waiting.goAt, null);
  room.gameState.subPhase = 'go';
  assert.equal(rooms.sanitizeGameStateForUser(room, 'a').targetColor, 'pink');
  room.gameState = { type: 'tic-tac-toe', size: 3, board: Array(9).fill(null), seats: ['a', 'b'], turn: 0, winner: null, winningLine: [], matchScores: {}, endsAt: 999, secret: 'x' };
  const ttt = rooms.sanitizeGameStateForUser(room, 'a');
  assert.equal(ttt.secret, undefined);
  assert.equal(ttt.endsAt, 999);
  room.gameState = { type: 'unknown-game', secret: 'leak' };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'a').secret, undefined);
});

test('rate limits: chat burst, reactions, code cooldown, pixel cooldown, price lock', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'rl', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  for (let i = 0; i < 50; i += 1) rooms.handleChat(room, '11111', `msg ${i}`);
  assert.ok(room.chat.filter((m) => !m.system).length <= 6);
  room.matchParticipants = new Set(['11111', '22222']);
  room.phase = 'playing';
  rooms.initCodeBreaker(room);
  const colors = ['red', 'blue', 'green', 'yellow'];
  rooms.submitCodeGuess(room, '11111', colors);
  rooms.submitCodeGuess(room, '11111', colors);
  rooms.submitCodeGuess(room, '11111', colors);
  assert.equal(room.gameState.guesses.length, 1);
  rooms.clearTimers(room);
  rooms.initPixelReveal(room);
  rooms.submitPixelGuess(room, '11111', 'تخمين خاطئ');
  rooms.submitPixelGuess(room, '11111', 'تخمين ثاني');
  assert.equal(room.gameState.wrongGuesses.length, 1);
  rooms.clearTimers(room);
  rooms.initGuessPrice(room);
  rooms.submitPriceGuess(room, '11111', 100);
  rooms.submitPriceGuess(room, '11111', 999);
  assert.equal(room.gameState.guesses['11111'], 100);
  rooms.clearTimers(room);
});

test('disconnect grace keeps player, points and host; reconnect restores', () => {
  const rooms = manager();
  const { room, sockets } = roomWith(rooms, 'grace', [{ id: '11111', name: 'Host' }, { id: '22222', name: 'Guest' }]);
  room.players.get('11111').score = 77;
  rooms.leaveRoom(sockets[0]);
  assert.equal(room.players.has('11111'), true);
  assert.equal(room.players.get('11111').connected, false);
  assert.equal(room.hostId, '11111');
  const back = fakeSocket('s-back');
  rooms.joinRoom(back, { roomId: 'grace', user: { id: '11111', name: 'Host' } });
  assert.equal(room.players.get('11111').connected, true);
  assert.equal(room.players.get('11111').score, 77);
  assert.equal(room.players.get('11111').disconnectTimer, null);
  // Grace expiry removes the player and transfers host.
  rooms.leaveRoom(back);
  const timer = room.players.get('11111').disconnectTimer;
  assert.ok(timer);
  timer._onTimeout();
  clearTimeout(timer);
  assert.equal(room.players.has('11111'), false);
  assert.equal(room.hostId, '22222');
});

test('leaderboard ranking excludes spectators and late joiners', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'spec', [
    { id: '11111', name: 'A' }, { id: '22222', name: 'B' }, { id: '33333', name: 'Spectator' },
  ]);
  room.selectedGameId = 'tic-tac-toe';
  rooms.selectGame(room, '11111', 'tic-tac-toe');
  assert.equal(rooms.startGame(room, '11111').ok, true);
  assert.deepEqual([...room.matchParticipants].sort(), ['11111', '22222']);
  rooms.playTicTacToeCell(room, '11111', 0);
  rooms.playTicTacToeCell(room, '22222', 3);
  rooms.playTicTacToeCell(room, '11111', 1);
  rooms.playTicTacToeCell(room, '22222', 4);
  rooms.playTicTacToeCell(room, '11111', 2);
  assert.equal(room.gameState.winner, 0);
  rooms.clearTimers(room);
  // Coop: late joiner gets no team points and is not in ranking.
  const rooms2 = manager();
  const { room: room2 } = roomWith(rooms2, 'late', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms2.selectGame(room2, '11111', 'hidden-treasure');
  rooms2.startGame(room2, '11111');
  rooms2.joinRoom(fakeSocket('s-late'), { roomId: 'late', user: { id: '33333', name: 'Late' } });
  const gs = room2.gameState;
  const treasureCell = gs.treasures[0];
  const turnId = gs.turnOrder[gs.turnIndex];
  rooms2.digTreasure(room2, '33333', treasureCell); // late joiner cannot dig
  assert.equal(gs.dug[treasureCell], undefined);
  rooms2.digTreasure(room2, turnId, treasureCell);
  assert.equal(room2.players.get('33333').score, 0);
  rooms2.finishGame(room2, gs.matchScores);
  assert.deepEqual(room2.lastResults.ranking.map((r) => r.id).sort(), ['11111', '22222']);
});

test('AFK timers exist for treasure and tic-tac-toe and pass the turn', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'afk', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms.selectGame(room, '11111', 'hidden-treasure');
  rooms.startGame(room, '11111');
  assert.ok(room.gameState.endsAt > Date.now());
  const firstTurn = room.gameState.turnOrder[room.gameState.turnIndex];
  const timer = room.timers[room.timers.length - 1];
  timer._onTimeout();
  clearTimeout(timer);
  assert.notEqual(room.gameState.turnOrder[room.gameState.turnIndex], firstTurn);
  rooms.clearTimers(room);
  rooms.backToLobby(room, '11111');
  rooms.selectGame(room, '11111', 'tic-tac-toe');
  rooms.startGame(room, '11111');
  assert.ok(room.gameState.endsAt > Date.now());
  const tttTimer = room.timers[room.timers.length - 1];
  tttTimer._onTimeout();
  clearTimeout(tttTimer);
  assert.equal(room.gameState.board.filter((c) => c !== null).length, 1);
  rooms.clearTimers(room);
});

test('bots fill minimum players: impostor 2 humans, draw solo bot never draws', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'imp', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms.selectGame(room, '11111', 'impostor-word');
  assert.equal(rooms.startGame(room, '11111').ok, true);
  assert.equal([...room.players.values()].filter((p) => p.isBot).length, 1);
  rooms.clearTimers(room);
  const rooms2 = manager();
  const { room: room2 } = roomWith(rooms2, 'drawsolo', [{ id: '11111', name: 'A' }]);
  rooms2.selectGame(room2, '11111', 'draw-guess');
  assert.equal(rooms2.startGame(room2, '11111').ok, true);
  assert.equal(room2.gameState.artistId, '11111');
  rooms2.clearTimers(room2);
});

test('word-chain dictionary rejects nonsense, aliases match synonyms', () => {
  assert.equal(isDictionaryWord('هلمة'), false);
  assert.equal(isDictionaryWord('كتاب'), true);
  assert.equal(isDictionaryWord('مممم'), false);
  assert.equal(guessMatches('جيتار', 'قيتار', 'Guitar'), true);
  assert.equal(guessMatches('سيكل', 'دراجة', 'Bicycle'), true);
  assert.equal(guessMatches('شنطة', 'الحقيبة', 'Bag'), true);
  assert.equal(guessMatches('بطيخ', 'قيتار', 'Guitar'), false);
});

test('CORS allows Discord origins and rejects others', () => {
  assert.equal(corsOriginAllowed('https://123456789.discordsays.com'), true);
  assert.equal(corsOriginAllowed('https://discord.com'), true);
  assert.equal(corsOriginAllowed('https://zzue-activity.onrender.com'), true);
  assert.equal(corsOriginAllowed('https://evil.example.com'), false);
  assert.equal(corsOriginAllowed('https://someone-else.onrender.com'), false);
  assert.equal(corsOriginAllowed('https://evil.discord.com'), false);
  assert.equal(corsOriginAllowed(undefined), true);
});

test('avatar images go through the proxy in the client', () => {
  const app = fs.readFileSync(new URL('../../client/src/App.jsx', import.meta.url), 'utf8');
  assert.equal(app.includes('src={p.avatar}'), false);
  assert.ok(app.includes('/.proxy/api/avatar/${id}/${hash}'));
});


// ---- Second-audit regression tests ----

test('impostor: spectator/late joiner gets no secret, no points, never impostor', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'imp-spec', [
    { id: '11111', name: 'A' }, { id: '22222', name: 'B' }, { id: '33333', name: 'C' },
  ]);
  rooms.selectGame(room, '11111', 'impostor-word');
  room.settings.rounds = 2;
  assert.equal(rooms.startGame(room, '11111').ok, true);
  rooms.joinRoom(fakeSocket('s-late'), { roomId: 'imp-spec', user: { id: '44444', name: 'Late' } });
  const late = rooms.sanitizeGameStateForUser(room, '44444');
  assert.equal(late.secretWord, null);
  assert.equal(late.category, null);
  assert.deepEqual(late.clues, {});
  assert.equal(late.spectating, true);
  // Finish round as citizens: late joiner must not score.
  rooms.finishImpostorRound(room, 'citizens');
  assert.equal(room.players.get('44444').score, 0);
  assert.equal(room.gameState.matchScores['44444'], undefined);
  // Next round: impostor is a participant, never the late joiner.
  rooms.clearTimers(room);
  rooms.nextImpostorRound(room);
  assert.notEqual(room.gameState.impostorId, '44444');
  assert.ok(['11111', '22222', '33333'].includes(room.gameState.impostorId));
  rooms.clearTimers(room);
});

test('phase guard: cannot select or restart mid-match; abort awards nothing', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'phase', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  assert.equal(rooms.startGame(room, '11111').error !== undefined || rooms.startGame(room, '11111').errorAr !== undefined, true); // lobby: no start
  rooms.selectGame(room, '11111', 'hidden-treasure');
  assert.equal(rooms.startGame(room, '11111').ok, true);
  const matchId = room.currentMatchId;
  rooms.selectGame(room, '11111', 'trivia-clash');
  assert.equal(room.selectedGameId, 'hidden-treasure');
  assert.equal(room.phase, 'playing');
  const again = rooms.startGame(room, '11111');
  assert.ok(again.errorAr || again.error);
  assert.equal(room.currentMatchId, matchId);
  rooms.backToLobby(room, '11111');
  assert.equal(room.phase, 'lobby');
  assert.equal(room.matchStartedAt, null);
  rooms.clearTimers(room);
});

test('minimum players counts connected only; TTT seats skip disconnected', () => {
  const rooms = manager();
  const { room, sockets } = roomWith(rooms, 'minconn', [
    { id: '11111', name: 'A' }, { id: '22222', name: 'B' }, { id: '33333', name: 'C' },
  ]);
  rooms.leaveRoom(sockets[2]); // C disconnected, in grace
  rooms.selectGame(room, '11111', 'impostor-word');
  assert.equal(rooms.startGame(room, '11111').ok, true);
  // 2 connected humans + auto bot = 3 participants; disconnected C excluded.
  assert.equal(room.matchParticipants.has('33333'), false);
  assert.equal(room.matchParticipants.size, 3);
  assert.notEqual(room.gameState.impostorId, '33333');
  rooms.clearTimers(room);
  rooms.backToLobby(room, '11111');
  rooms.selectGame(room, '11111', 'tic-tac-toe');
  assert.equal(rooms.startGame(room, '11111').ok, true);
  assert.deepEqual([...room.gameState.seats].sort(), ['11111', '22222']);
  rooms.clearTimers(room);
  for (const p of room.players.values()) { if (p.disconnectTimer) clearTimeout(p.disconnectTimer); if (p.hostTransferTimer) clearTimeout(p.hostTransferTimer); }
});

test('host disconnect transfers host after 10s, keeps seat and points', () => {
  const rooms = manager();
  const { room, sockets } = roomWith(rooms, 'hostxfer', [{ id: '11111', name: 'Host' }, { id: '22222', name: 'Guest' }]);
  room.players.get('11111').score = 55;
  rooms.leaveRoom(sockets[0]);
  assert.equal(room.hostId, '11111'); // short grace first
  const timer = room.players.get('11111').hostTransferTimer;
  assert.ok(timer);
  timer._onTimeout();
  clearTimeout(timer);
  assert.equal(room.hostId, '22222');
  assert.equal(room.players.get('11111').score, 55); // seat/points kept
  // New host can run the lobby immediately.
  rooms.selectGame(room, '22222', 'trivia-clash');
  assert.equal(room.phase, 'setup');
  // Old host reconnects as a normal player.
  rooms.joinRoom(fakeSocket('s-back2'), { roomId: 'hostxfer', user: { id: '11111', name: 'Host' } });
  assert.equal(room.hostId, '22222');
  assert.equal(room.players.get('11111').connected, true);
  for (const p of room.players.values()) { if (p.disconnectTimer) clearTimeout(p.disconnectTimer); if (p.hostTransferTimer) clearTimeout(p.hostTransferTimer); }
});

test('treasure AFK timeout consumes a dig and round terminates', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'afk2', [{ id: '11111', name: 'A' }]);
  rooms.selectGame(room, '11111', 'hidden-treasure');
  room.settings.rounds = 1;
  rooms.startGame(room, '11111');
  const gs = room.gameState;
  gs.digsLeft = 2;
  let guard = 0;
  while (gs.subPhase === 'playing' && guard < 5) {
    const timer = room.timers[room.timers.length - 1];
    timer._onTimeout();
    clearTimeout(timer);
    guard += 1;
  }
  assert.equal(gs.subPhase, 'round_end');
  assert.equal(gs.digsLeft, 0);
  rooms.clearTimers(room);
});

test('guess cooldown not consumed by empty guess; wrong counter cannot be bypassed', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'guess2', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  room.matchParticipants = new Set(['11111', '22222']);
  room.phase = 'playing';
  rooms.initPixelReveal(room);
  rooms.submitPixelGuess(room, '11111', '');
  rooms.submitPixelGuess(room, '11111', null);
  rooms.submitPixelGuess(room, '11111', room.gameState.scene.ar); // correct right after empties
  assert.equal(room.gameState.subPhase, 'round_end');
  rooms.clearTimers(room);
  rooms.initPixelReveal(room);
  const gs = room.gameState;
  gs.wrongCounts['11111'] = 8;
  // Flood shared list with other players' guesses: counter must still block.
  for (let i = 0; i < 20; i += 1) gs.wrongGuesses.push({ by: '22222', text: `x${i}` });
  gs.wrongGuesses = gs.wrongGuesses.slice(-12);
  rooms.submitPixelGuess(room, '11111', 'تخمين آخر');
  assert.equal(gs.wrongCounts['11111'], 8);
  rooms.clearTimers(room);
});

test('leaderboard negative points subtract with floor at zero', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zzue-lb2-')), 'lb.json');
  const lb = new Leaderboard(file);
  const mk = (a, b) => [
    { id: '111111111111111111', name: 'A', avatar: null, isBot: false, matchScore: a },
    { id: '222222222222222222', name: 'B', avatar: null, isBot: false, matchScore: b },
  ];
  assert.equal(lb.awardMatch('m1', mk(100, 50)), true);
  assert.equal(lb.awardMatch('m2', mk(-30, -80)), true);
  const top = lb.top(2);
  assert.equal(top.find((e) => e.name === 'A').totalPoints, 70);
  assert.equal(top.find((e) => e.name === 'B').totalPoints, 0);
});
