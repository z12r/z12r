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
  room.gameState = { type: 'impostor-word', round: 1, totalRounds: 1, subPhase: 'clues', impostorId: 'spy', wordObj: { wordAr: 'سر', wordEn: 'Secret', catAr: 'x', catEn: 'x' }, clues: {}, votes: {}, accusedId: null, impostorGuess: null, roundOutcome: null, matchScores: {}, endsAt: null };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'citizen').secretWord.en, 'Secret');
  assert.equal(rooms.sanitizeGameStateForUser(room, 'spy').secretWord, null);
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
  assert.equal(afterLeave.players.some((player) => player.id === 'demo:guest'), false);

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
    if (q.includes('INSERT INTO leaderboard_matches')) {
      if (matches.has(values[0])) return [];
      matches.add(values[0]);
      return [{ match_id: values[0] }];
    }
    if (q.includes('INSERT INTO leaderboard_entries')) {
      const [id, name, avatar, points, win] = values;
      const e = entries.get(id) || { user_id: id, name, avatar, points: 0, games: 0, wins: 0 };
      e.name = name; if (avatar) e.avatar = avatar;
      e.points += points; e.games += 1; e.wins += win;
      entries.set(id, e);
      return [];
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
