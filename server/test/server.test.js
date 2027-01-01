import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager, normalizeCardCount, buildCardMatchDeck, cardIdentityKey, normalizeCardTimeSeconds } from '../gameEngine.js';
import { createApp, discordUserFromToken } from '../server.js';
import { GAMES_CATALOG } from '../gameData.js';
import { QUIZ_QUESTION_BANKS } from '../quizQuestions.js';
import { Leaderboard, weekStartFor, shiftWeek, weekEndIso } from '../leaderboard.js';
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

test('game catalog has thirteen activities and no Connect Four entry', () => {
  assert.equal(GAMES_CATALOG.length, 13);
  assert.ok(GAMES_CATALOG.some((game) => game.id === 'card-match' && game.category === 'new'));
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

test('host can promote a connected human to host; powers move, state preserved', () => {
  const rooms = manager();
  rooms.joinRoom(fakeSocket('socket-host'), { roomId: 'promote-room', user: { id: 'host', name: 'Host' } });
  rooms.joinRoom(fakeSocket('socket-friend'), { roomId: 'promote-room', user: { id: 'friend', name: 'Friend' } });
  const room = rooms.rooms.get('promote-room');
  room.players.get('host').score = 330; room.players.get('host').spectator = true;
  room.players.get('friend').score = 250;
  rooms.addDemoBot(room, 'host');
  room.players.get('friend').ready = true;
  const botId = [...room.players.values()].find((p) => p.isBot).id;

  // Non-host cannot promote; bots and self cannot be promoted.
  assert.equal(rooms.promoteHost(room, 'friend', 'host').ok, false);
  assert.equal(rooms.promoteHost(room, 'host', botId).ok, false);
  assert.equal(rooms.promoteHost(room, 'host', 'host').ok, false);
  assert.equal(room.hostId, 'host');

  assert.deepEqual(rooms.promoteHost(room, 'host', 'friend'), { ok: true });
  assert.equal(room.hostId, 'friend');
  // Points / ready / spectate preserved for both; old host stays in room.
  assert.equal(room.players.get('host').score, 330);
  assert.equal(room.players.get('host').spectator, true);
  assert.equal(room.players.get('friend').score, 250);
  assert.equal(room.players.get('friend').ready, true);

  // Powers moved: old host cannot select/kick/promote, new host can select.
  rooms.selectGame(room, 'host', 'trivia-clash');
  assert.notEqual(room.selectedGameId, 'trivia-clash');
  assert.equal(rooms.kickPlayer(room, 'host', 'friend').ok, false);
  assert.equal(rooms.promoteHost(room, 'host', 'friend').ok, false);
  rooms.selectGame(room, 'friend', 'trivia-clash');
  assert.equal(room.selectedGameId, 'trivia-clash');

  // Disconnected target cannot be promoted.
  room.players.get('host').connected = false;
  assert.equal(rooms.promoteHost(room, 'friend', 'host').ok, false);
  assert.equal(room.hostId, 'friend');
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
  a.emit('room:toggle_ready');
  b.emit('room:toggle_ready');
  await new Promise((resolve) => setTimeout(resolve, 50));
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
  const entries = new Map(); // `${week}:${id}` -> row
  const queries = [];
  // Minimal fake of the Neon tagged-template SQL client.
  const sql = async (strings, ...values) => {
    const q = strings.join('?');
    queries.push(q);
    if (q.includes('CREATE TABLE') || q.includes('ALTER TABLE') || q.includes('DO $$')) return [];
    if (q.includes('UPDATE leaderboard_entries')) return []; // migration backfill
    if (q.includes('WITH claimed AS')) {
      // Atomic award: [matchId, ids[], names[], avatars[], points[], wins[], weekStart]
      const [matchId, ids, names, avatars, pointsArr, winsArr, weekStart] = values;
      if (matches.has(matchId)) return [{ awarded: 0 }];
      matches.add(matchId);
      ids.forEach((id, i) => {
        const key = `${weekStart}:${id}`;
        const e = entries.get(key) || { week_start: weekStart, user_id: id, name: names[i], avatar: avatars[i], points: 0, games: 0, wins: 0 };
        e.name = names[i]; if (avatars[i]) e.avatar = avatars[i];
        e.points = Math.max(0, e.points + pointsArr[i]); e.games += 1; e.wins += winsArr[i];
        entries.set(key, e);
      });
      return [{ awarded: ids.length }];
    }
    if (q.includes('FROM leaderboard_entries')) {
      const [weekStart, limit] = values;
      return [...entries.values()]
        .filter((e) => e.week_start === weekStart)
        .sort((a, b) => b.points - a.points)
        .slice(0, limit);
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
  // Friday 2026-01-02 23:00 Riyadh = 20:00 UTC -> week starting Sat 2025-12-27.
  const friday = new Date('2026-01-02T20:00:00Z');
  // Saturday 2026-01-03 00:30 Riyadh = Fri 21:30 UTC -> new week 2026-01-03.
  const saturday = new Date('2026-01-02T21:30:00Z');
  assert.equal(await lb.awardMatchAsync('pg-match-1', ranking, friday), true);
  assert.equal(await lb.awardMatchAsync('pg-match-1', ranking, friday), false); // dedupe
  assert.equal(await lb.awardMatchAsync('pg-match-solo', [ranking[0]], friday), false); // anti-farming
  const weeklyFriday = await lb.weeklyAsync(20, friday);
  assert.equal(weeklyFriday.weekStart, '2025-12-27');
  assert.equal(weeklyFriday.entries.length, 2);
  assert.equal(weeklyFriday.entries[0].totalPoints, 200);
  // New week starts empty; last week champions preserved.
  const weeklySaturday = await lb.weeklyAsync(20, saturday);
  assert.equal(weeklySaturday.weekStart, '2026-01-03');
  assert.equal(weeklySaturday.entries.length, 0);
  assert.equal(weeklySaturday.previousWeek.weekStart, '2025-12-27');
  assert.equal(weeklySaturday.previousWeek.entries[0].name, 'Firas');
  assert.equal(weeklySaturday.previousWeek.entries[0].totalPoints, 200);
  assert.ok(queries.some((q) => q.includes('ADD COLUMN IF NOT EXISTS week_start')));
  assert.ok(queries.some((q) => q.includes('PRIMARY KEY (week_start, user_id)')));
});

test('weekly leaderboard week starts Saturday 00:00 Asia/Riyadh', () => {
  // 2026-01-03 is a Saturday. Riyadh = UTC+3.
  assert.equal(weekStartFor(new Date('2026-01-02T20:59:59Z')), '2025-12-27'); // Fri 23:59 Riyadh
  assert.equal(weekStartFor(new Date('2026-01-02T21:00:00Z')), '2026-01-03'); // Sat 00:00 Riyadh
  assert.equal(weekStartFor(new Date('2026-01-03T10:00:00Z')), '2026-01-03'); // Sat afternoon
  assert.equal(weekStartFor(new Date('2026-01-08T10:00:00Z')), '2026-01-03'); // Thursday
  assert.equal(weekStartFor(new Date('2026-01-09T20:00:00Z')), '2026-01-03'); // Fri 23:00 Riyadh
  assert.equal(weekStartFor(new Date('2026-01-09T21:00:00Z')), '2026-01-10'); // next Sat 00:00
  assert.equal(shiftWeek('2026-01-03', -1), '2025-12-27');
  assert.equal(weekEndIso('2026-01-03'), '2026-01-09T21:00:00.000Z'); // Sat 00:00 Riyadh
});

test('weekly leaderboard file mode keeps previous week champions', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zzue-lb-week-')), 'lb.json');
  const lb = new Leaderboard(file);
  const ranking = [
    { id: '111111111111111111', name: 'Firas', avatar: null, isBot: false, matchScore: 300 },
    { id: '222222222222222222', name: 'Guest', avatar: null, isBot: false, matchScore: 120 },
  ];
  const friday = new Date('2026-01-02T20:00:00Z');
  const saturday = new Date('2026-01-02T21:30:00Z');
  assert.equal(lb.awardMatch('week-match-1', ranking, friday), true);
  let weekly = lb.weekly(20, saturday);
  assert.equal(weekly.weekStart, '2026-01-03');
  assert.equal(weekly.entries.length, 0); // new week empty
  assert.equal(weekly.previousWeek.entries[0].totalPoints, 300);
  // Award in the new week does not touch last week.
  assert.equal(lb.awardMatch('week-match-2', ranking, saturday), true);
  weekly = lb.weekly(20, saturday);
  assert.equal(weekly.entries[0].totalPoints, 300);
  assert.equal(weekly.previousWeek.entries[0].totalPoints, 300);
  const reloaded = new Leaderboard(file);
  assert.equal(reloaded.weekly(20, saturday).previousWeek.entries.length, 2);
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

function readyAll(room) {
  for (const p of room.players.values()) if (!p.isBot && p.connected !== false) p.ready = true;
}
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

test('rate limits: chat burst, code cooldown, pixel cooldown, price lock', () => {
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
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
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
  readyAll(room2); rooms2.startGame(room2, '11111');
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
  readyAll(room); rooms.startGame(room, '11111');
  assert.ok(room.gameState.endsAt > Date.now());
  const firstTurn = room.gameState.turnOrder[room.gameState.turnIndex];
  const timer = room.timers[room.timers.length - 1];
  timer._onTimeout();
  clearTimeout(timer);
  assert.notEqual(room.gameState.turnOrder[room.gameState.turnIndex], firstTurn);
  rooms.clearTimers(room);
  rooms.backToLobby(room, '11111');
  rooms.selectGame(room, '11111', 'tic-tac-toe');
  readyAll(room); rooms.startGame(room, '11111');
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
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
  assert.equal([...room.players.values()].filter((p) => p.isBot).length, 1);
  rooms.clearTimers(room);
  const rooms2 = manager();
  const { room: room2 } = roomWith(rooms2, 'drawsolo', [{ id: '11111', name: 'A' }]);
  rooms2.selectGame(room2, '11111', 'draw-guess');
  readyAll(room2); assert.equal(rooms2.startGame(room2, '11111').ok, true);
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
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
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
  const lobbyStart = rooms.startGame(room, '11111'); assert.ok(lobbyStart.error || lobbyStart.errorAr); // lobby: no start
  rooms.selectGame(room, '11111', 'hidden-treasure');
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
  const matchId = room.currentMatchId;
  rooms.selectGame(room, '11111', 'trivia-clash');
  assert.equal(room.selectedGameId, 'hidden-treasure');
  assert.equal(room.phase, 'playing');
  const again = rooms.startGame(room, '11111'); // mid-match: phase guard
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
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
  // 2 connected humans + auto bot = 3 participants; disconnected C excluded.
  assert.equal(room.matchParticipants.has('33333'), false);
  assert.equal(room.matchParticipants.size, 3);
  assert.notEqual(room.gameState.impostorId, '33333');
  rooms.clearTimers(room);
  rooms.backToLobby(room, '11111');
  rooms.selectGame(room, '11111', 'tic-tac-toe');
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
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
  readyAll(room); rooms.startGame(room, '11111');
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

// ---- Third-audit fix regression tests ----
import { validateDrawStroke, splitDrawStroke } from '../server.js';

test('long draw stroke (1000 points) validates and splits without loss', () => {
  const points = Array.from({ length: 1000 }, (_, i) => ({ x: (i % 100) / 100, y: Math.floor(i / 100) / 10 }));
  const stroke = validateDrawStroke({ color: '#ef4444', size: 6, points });
  assert.ok(stroke);
  assert.equal(stroke.points.length, 1000);
  const chunks = splitDrawStroke(stroke);
  assert.ok(chunks.length >= 5);
  assert.ok(chunks.every((c) => c.points.length <= 200));
  // Reassembled (dropping overlap point) equals the original.
  const joined = chunks.flatMap((c, i) => (i === 0 ? c.points : c.points.slice(1)));
  assert.deepEqual(joined, points);
  assert.equal(validateDrawStroke({ color: '#ef4444', size: 6, points: Array(2001).fill({ x: 0, y: 0 }) }), null);
});

test('anti-farm: quick rematch blocked with notice, full-length match always counts', async () => {
  let awards = 0;
  const lb = { persistent: true, awardMatchAsync: async () => { awards += 1; return true; } };
  const rooms = new RoomManager({ to() { return { emit() {} }; } }, lb);
  const { room } = roomWith(rooms, 'farm', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  const ranking = [
    { id: '11111', name: 'A', isBot: false, matchScore: 100 },
    { id: '22222', name: 'B', isBot: false, matchScore: 0 },
  ];
  room.phase = 'results';
  room.matchStartedAt = Date.now() - 20000; // full-length match
  assert.equal(await rooms.awardLeaderboard(room, ranking), true);
  // Immediate short rematch: blocked + notice.
  rooms.newMatchId(room);
  room.matchStartedAt = Date.now() - 3000;
  assert.equal(await rooms.awardLeaderboard(room, ranking), false);
  assert.equal(room.leaderboardNotice.code, 'cooldown');
  assert.equal(awards, 1);
  // But a full-length rematch right after still counts (legit play).
  rooms.newMatchId(room);
  room.matchStartedAt = Date.now() - 16000;
  assert.equal(await rooms.awardLeaderboard(room, ranking), true);
  assert.equal(awards, 2);
  assert.equal(room.leaderboardNotice, null);
});

test('leaderboard write failure retries and only marks awarded after success', async () => {
  let attempts = 0;
  const lb = {
    persistent: true,
    awardMatchAsync: async () => {
      attempts += 1;
      if (attempts < 3) throw new Error('neon down');
      return true;
    },
  };
  const rooms = new RoomManager({ to() { return { emit() {} }; } }, lb);
  const { room } = roomWith(rooms, 'retry', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  room.phase = 'results';
  room.matchStartedAt = Date.now() - 20000;
  const ranking = [
    { id: '11111', name: 'A', isBot: false, matchScore: 10 },
    { id: '22222', name: 'B', isBot: false, matchScore: 5 },
  ];
  assert.equal(await rooms.awardLeaderboard(room, ranking), true);
  assert.equal(attempts, 3);
  assert.equal(room.matchAwarded, true);
});

test('kicked mid-match participant is excluded from results and leaderboard', async () => {
  const awarded = [];
  const lb = { persistent: true, awardMatchAsync: async (id, ranking) => { awarded.push(ranking.map((r) => r.id)); return true; } };
  const rooms = new RoomManager({ to() { return { emit() {} }; } }, lb);
  const { room } = roomWith(rooms, 'kickmid', [
    { id: '11111', name: 'A' }, { id: '22222', name: 'B' }, { id: '33333', name: 'C' },
  ]);
  rooms.selectGame(room, '11111', 'trivia-clash');
  readyAll(room); rooms.startGame(room, '11111');
  room.gameState.matchScores['33333'] = 500;
  assert.equal(rooms.kickPlayer(room, '11111', '33333').ok, true);
  assert.equal(room.matchParticipants.has('33333'), false);
  room.matchStartedAt = Date.now() - 20000;
  rooms.finishGame(room, room.gameState.matchScores);
  assert.deepEqual(room.lastResults.ranking.map((r) => r.id).sort(), ['11111', '22222']);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(awarded[0].sort(), ['11111', '22222']);
  rooms.clearTimers(room);
});

test('draw and impostor words never repeat in a room until bank exhausted', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'norepeat', [
    { id: '11111', name: 'A' }, { id: '22222', name: 'B' }, { id: '33333', name: 'C' },
  ]);
  const seenDraw = new Set();
  for (let i = 0; i < 20; i += 1) {
    const w = rooms.pickVariant(room, 'draw-word', () => ({ ar: `w${Math.floor(Math.random() * 72)}` }), (x) => x.ar);
    assert.equal(seenDraw.has(w.ar), false);
    seenDraw.add(w.ar);
  }
  // Real banks via game init paths:
  rooms.selectGame(room, '11111', 'draw-guess');
  readyAll(room); rooms.startGame(room, '11111');
  const choices1 = room.gameState.wordChoices.map((w) => w.ar);
  rooms.clearTimers(room);
  rooms.nextDrawRound(room);
  const choices2 = room.gameState.wordChoices.map((w) => w.ar);
  assert.equal(new Set([...choices1, ...choices2]).size, 6);
  rooms.clearTimers(room);
  rooms.backToLobby(room, '11111');
  rooms.selectGame(room, '11111', 'impostor-word');
  readyAll(room); rooms.startGame(room, '11111');
  const imp1 = room.gameState.wordObj.wordAr;
  rooms.clearTimers(room);
  rooms.nextImpostorRound(room);
  assert.notEqual(room.gameState.wordObj.wordAr, imp1);
  rooms.clearTimers(room);
  assert.equal(isDictionaryWord('خباز'), true);
  assert.equal(isDictionaryWord('نجار'), true);
});

test('never-repeat: many rounds of every game in one room have zero repeats', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'never', [
    { id: '11111', name: 'A' }, { id: '22222', name: 'B' }, { id: '33333', name: 'C' },
  ]);
  room.matchParticipants = new Set(['11111', '22222', '33333']);
  room.phase = 'playing';
  const uniq = (arr, label) => assert.equal(new Set(arr).size, arr.length, label);

  // Draw choices: 60 rounds x 3 choices, all distinct words.
  rooms.initDrawGuess(room);
  const drawSeen = [];
  for (let i = 0; i < 60; i += 1) {
    room.gameState.round = 0; room.gameState.totalRounds = 999;
    rooms.nextDrawRound(room);
    drawSeen.push(...room.gameState.wordChoices.map((w) => w.ar));
    rooms.clearTimers(room);
  }
  uniq(drawSeen, 'draw words repeat');

  // Impostor: 60 rounds distinct.
  rooms.initImpostorWord(room);
  const impSeen = [];
  for (let i = 0; i < 60; i += 1) {
    room.gameState.round = 0; room.gameState.totalRounds = 999;
    rooms.nextImpostorRound(room);
    impSeen.push(room.gameState.wordObj.wordAr);
    rooms.clearTimers(room);
  }
  uniq(impSeen, 'impostor words repeat');

  // Code-breaker: 100 codes distinct.
  rooms.initCodeBreaker(room);
  const codeSeen = [];
  for (let i = 0; i < 100; i += 1) {
    room.gameState.round = 0; room.gameState.totalRounds = 999;
    rooms.nextCodeRound(room);
    codeSeen.push(room.gameState.code.join(','));
    rooms.clearTimers(room);
  }
  uniq(codeSeen, 'codes repeat');

  // Pixel: 80 rounds distinct scenes/variants.
  rooms.initPixelReveal(room);
  const pixelSeen = [];
  for (let i = 0; i < 80; i += 1) {
    room.gameState.round = 0; room.gameState.totalRounds = 999;
    rooms.nextPixelRound(room);
    const gs = room.gameState;
    pixelSeen.push(`${gs.scene.ar}|${gs.modifier.id}|${gs.flip}|${gs.sceneCount}`);
    rooms.clearTimers(room);
  }
  uniq(pixelSeen, 'pixel repeats');
  // First 72 are distinct scenes.
  uniq(pixelSeen.slice(0, 71).map((s) => s.split('|')[0]), 'pixel scenes repeat early');

  // Price: 80 rounds distinct product/price.
  rooms.initGuessPrice(room);
  const priceSeen = [];
  for (let i = 0; i < 80; i += 1) {
    room.gameState.round = 0; room.gameState.totalRounds = 999;
    rooms.nextPriceRound(room);
    priceSeen.push(`${room.gameState.product.ar}|${room.gameState.price}`);
    rooms.clearTimers(room);
  }
  uniq(priceSeen, 'price repeats');

  // Who-am-I: 60 rounds distinct entry/variant.
  rooms.initWhoAmI(room);
  const whoSeen = [];
  for (let i = 0; i < 60; i += 1) {
    room.gameState.round = 0; room.gameState.totalRounds = 999;
    rooms.nextWhoRound(room);
    whoSeen.push(`${room.gameState.entry.ar}|${room.gameState.clueOrder.join('')}`);
    rooms.clearTimers(room);
  }
  uniq(whoSeen, 'who repeats');

  // Treasure layouts: 100 distinct.
  rooms.initHiddenTreasure(room);
  const layoutSeen = [];
  for (let i = 0; i < 100; i += 1) {
    room.gameState.round = 0; room.gameState.totalRounds = 999;
    rooms.nextTreasureRound(room);
    layoutSeen.push(`${[...room.gameState.treasures].sort((a, b) => a - b)}|${[...room.gameState.bombs].sort((a, b) => a - b)}`);
    rooms.clearTimers(room);
  }
  uniq(layoutSeen, 'treasure layouts repeat');

  // Reaction color+delay: 84 rounds distinct.
  rooms.initReactionArena(room);
  const reactionSeen = [];
  for (let i = 0; i < 84; i += 1) {
    room.gameState.round = 0; room.gameState.totalRounds = 999;
    rooms.nextReactionRound(room);
    reactionSeen.push([...rooms.usedSet(room, 'reaction-round')].pop());
    rooms.clearTimers(room);
  }
  uniq(reactionSeen, 'reaction repeats');

  // Memory sequences: track keys across matches.
  const seqSeen = [];
  for (let m = 0; m < 10; m += 1) {
    rooms.initMemorySequence(room);
    for (let i = 0; i < 5; i += 1) {
      seqSeen.push(room.gameState.sequence.join(','));
      rooms.clearTimers(room);
      rooms.nextMemoryRound(room);
    }
    rooms.clearTimers(room);
  }
  uniq(seqSeen, 'memory sequences repeat');

  // Word chain: starter never repeats; word used in one match rejected later.
  const starters = [];
  for (let i = 0; i < 30; i += 1) {
    rooms.initWordChain(room);
    starters.push(room.gameState.chain[0].word);
    rooms.clearTimers(room);
  }
  uniq(starters, 'chain starters repeat');

  // Trivia: 20 matches x 6 = 120 questions, no repeats.
  const triviaSeen = [];
  for (let i = 0; i < 20; i += 1) {
    room.settings.rounds = 6;
    rooms.initTriviaClash(room, 'mixed');
    triviaSeen.push(...room.gameState.questions.map((q) => q.id || q.qEn));
    rooms.clearTimers(room);
  }
  uniq(triviaSeen, 'trivia repeats');
});

test('ready gate: start blocked until every connected human is ready', () => {
  const rooms = manager();
  const { room, sockets } = roomWith(rooms, 'ready-gate', [
    { id: '11111', name: 'A' }, { id: '22222', name: 'B' }, { id: '33333', name: 'C' },
  ]);
  rooms.selectGame(room, '11111', 'hidden-treasure');
  // Nobody ready (select resets ready): blocked, names listed.
  let res = rooms.startGame(room, '11111');
  assert.equal(res.ok, false);
  assert.equal(res.code, 'not_ready');
  assert.deepEqual(res.notReady.sort(), ['A', 'B', 'C']);
  assert.equal(room.phase, 'setup');
  // Host + B ready, C not: still blocked.
  rooms.toggleReady(room, '11111');
  rooms.toggleReady(room, '22222');
  res = rooms.startGame(room, '11111');
  assert.equal(res.ok, false);
  assert.deepEqual(res.notReady, ['C']);
  assert.equal(res.readyCount, 2);
  // C disconnects (grace): excluded, start allowed.
  rooms.leaveRoom(sockets[2]);
  res = rooms.startGame(room, '11111');
  assert.equal(res.ok, true);
  rooms.clearTimers(room);
  // Finish -> ready reset; play again blocked until all ready again.
  rooms.finishGame(room, {});
  assert.equal(room.phase, 'results');
  assert.equal([...room.players.values()].filter((p) => !p.isBot && p.connected !== false).every((p) => !p.ready), true);
  res = rooms.startGame(room, '11111');
  assert.equal(res.ok, false);
  assert.equal(res.code, 'not_ready');
  rooms.toggleReady(room, '11111');
  rooms.toggleReady(room, '22222');
  res = rooms.startGame(room, '11111');
  assert.equal(res.ok, true);
  rooms.clearTimers(room);
  for (const p of room.players.values()) { if (p.disconnectTimer) clearTimeout(p.disconnectTimer); if (p.hostTransferTimer) clearTimeout(p.hostTransferTimer); }

  // Selecting a game resets ready; bots are auto-ready.
  const rooms2 = manager();
  const { room: room2 } = roomWith(rooms2, 'ready-bot', [{ id: '11111', name: 'A' }]);
  rooms2.toggleReady(room2, '11111');
  assert.equal(room2.players.get('11111').ready, true);
  rooms2.selectGame(room2, '11111', 'impostor-word');
  assert.equal(room2.players.get('11111').ready, false); // reset on select
  rooms2.addDemoBot(room2, '11111');
  const bot = [...room2.players.values()].find((p) => p.isBot);
  assert.equal(bot.ready, true);
  rooms2.toggleReady(room2, '11111');
  assert.equal(rooms2.startGame(room2, '11111').ok, true); // human ready + bots auto-ready
  rooms2.clearTimers(room2);
});

test('client TimedGame defines its own nowMs state (regression: every game crashed on start)', () => {
  const appSource = fs.readFileSync(new URL('../../client/src/App.jsx', import.meta.url), 'utf8');
  const timedGame = appSource.match(/function TimedGame[\s\S]*?\n}\n/);
  assert.ok(timedGame, 'TimedGame component exists');
  assert.match(timedGame[0], /const \[nowMs, setNowMs\] = useState\(/);
  assert.match(appSource, /class GameErrorBoundary extends React\.Component/);
});

test('tic-tac-toe rematch works and replaces a ghost seat with a bot', () => {
  const rooms = manager();
  rooms.joinRoom(fakeSocket('s1'), { roomId: 'ttt-rematch', user: { id: 'a', name: 'A' } });
  rooms.joinRoom(fakeSocket('s2'), { roomId: 'ttt-rematch', user: { id: 'b', name: 'B' } });
  const room = rooms.rooms.get('ttt-rematch');
  room.phase = 'playing';
  room.selectedGameId = 'tic-tac-toe';
  room.gameState = { type: 'tic-tac-toe', size: 3, board: Array(9).fill(null), seats: ['a', 'ghost'], turn: 0, winner: 0, winningLine: [0, 1, 2], matchScores: {}, endsAt: null };
  room.players.get('a').ready = true;
  const result = rooms.rematchBoardGame(room, 'a', false);
  assert.equal(result.ok, true);
  assert.equal(room.gameState.winner, null);
  assert.ok(room.players.has(room.gameState.seats[1]));
  assert.equal(room.players.get(room.gameState.seats[1]).isBot, true);
  rooms.clearTimers(room);
});

test('draw secret word typed by spectator or guessed player never reaches chat', () => {
  const rooms = manager();
  rooms.joinRoom(fakeSocket('s1'), { roomId: 'draw-leak', user: { id: 'artist', name: 'Artist' } });
  rooms.joinRoom(fakeSocket('s2'), { roomId: 'draw-leak', user: { id: 'spec', name: 'Spec' } });
  const room = rooms.rooms.get('draw-leak');
  room.phase = 'playing';
  room.selectedGameId = 'draw-guess';
  room.matchParticipants = new Set(['artist']);
  room.gameState = { type: 'draw-guess', subPhase: 'drawing', artistId: 'artist', word: { ar: 'تفاحة', en: 'Apple' }, guessedIds: [], roundScores: {}, strokes: [] };
  rooms.handleChat(room, 'spec', 'تفاحة');
  assert.equal(room.chat.some((m) => m.text === 'تفاحة'), false);
  rooms.clearTimers(room);
});

test('impostor clue and vote lock on first submission', () => {
  const rooms = manager();
  const room = rooms.getOrCreateRoom('impostor-lock');
  room.phase = 'playing';
  room.matchParticipants = new Set(['a', 'b', 'c']);
  for (const id of ['a', 'b', 'c']) room.players.set(id, { id, name: id, isBot: false, connected: true, ready: true, score: 0 });
  room.gameState = { type: 'impostor-word', subPhase: 'clues', round: 1, totalRounds: 1, impostorId: 'c', clues: {}, votes: {}, matchScores: {}, endsAt: null };
  rooms.submitImpostorClue(room, 'a', 'أول');
  rooms.submitImpostorClue(room, 'a', 'ثاني');
  assert.equal(room.gameState.clues.a, 'أول');
  room.gameState.subPhase = 'voting';
  rooms.submitImpostorVote(room, 'a', 'b');
  rooms.submitImpostorVote(room, 'a', 'c');
  assert.equal(room.gameState.votes.a, 'b');
  rooms.clearTimers(room);
});

test('word-chain dead letters ء/ئ map to a playable letter', () => {
  const rooms = manager();
  assert.equal(rooms.chainNeedLetter('سماء'), 'ا');
  assert.equal(rooms.chainNeedLetter('ناشئ'), 'ي');
  assert.equal(rooms.chainNeedLetter('كتاب'), 'ب');
});

test('spectate: late joiner spectates every game and receives no secrets', () => {
  const rooms = manager();
  const room = rooms.getOrCreateRoom('spectate-all');
  room.phase = 'playing';
  room.matchParticipants = new Set(['a', 'b']);
  for (const id of ['a', 'b', 'late']) {
    room.players.set(id, { id, name: id, isBot: false, connected: true, ready: true, spectator: false, score: 0 });
  }
  const states = {
    'draw-guess': { subPhase: 'drawing', artistId: 'a', wordChoices: [{ ar: 'سر', en: 'Secret' }], word: { ar: 'سر', en: 'Secret', catAr: 'x', catEn: 'x' }, strokes: [], guessedIds: [] },
    'trivia-clash': { subPhase: 'question', currentQuestion: { catAr: 'x', catEn: 'x', qAr: '؟', qEn: '?', optionsAr: ['1', '2', '3', '4'], optionsEn: ['1', '2', '3', '4'], answer: 2 }, answers: {}, streaks: {} },
    'impostor-word': { subPhase: 'clues', impostorId: 'b', wordObj: { wordAr: 'سر', wordEn: 'Secret', catAr: 'x', catEn: 'x' }, clues: { a: 'تلميح' }, votes: {} },
    'tic-tac-toe': { size: 3, board: Array(9).fill(null), seats: ['a', 'b'], turn: 0, winner: null, winningLine: [] },
    'reaction-arena': { subPhase: 'waiting', goAt: 123, targetColor: 'green', times: {}, roundWinnerId: null },
    'code-breaker': { subPhase: 'playing', code: ['red', 'blue', 'green', 'pink'], guesses: [], maxAttempts: 8, won: false },
    'pixel-reveal': { subPhase: 'playing', scene: { emoji: '🦁', ar: 'أسد', en: 'Lion' }, modifier: null, flip: false, sceneCount: 1, wrongGuesses: [], wrongCounts: {}, guessedBy: null, startedAt: Date.now() },
    'word-chain': { subPhase: 'playing', chain: [{ word: 'كتاب', by: null }], order: ['a', 'b'], turnIndex: 0, notice: null },
    'memory-sequence': { subPhase: 'input', sequence: [1, 2], pressIndex: 0, currentPlayerId: 'a', lastPressed: null, failed: false },
    'guess-price': { subPhase: 'playing', product: { emoji: '⌚', ar: 'ساعة', en: 'Watch', min: 10, max: 100 }, price: 55, guesses: { a: 50 }, roundGains: {} },
    'who-am-i': { subPhase: 'playing', entry: { ar: 'أسد', en: 'Lion', cluesAr: ['1', '2', '3'], cluesEn: ['1', '2', '3'] }, clueOrder: [0, 1, 2], cluesShown: 1, wrongGuesses: [], wrongCounts: {}, guessedBy: null },
    'hidden-treasure': { subPhase: 'playing', size: 5, treasures: [1, 2], bombs: [3], dug: {}, digsLeft: 10, treasuresFound: 0, turnOrder: ['a', 'b'], turnIndex: 0, lastDig: null },
  };
  assert.equal(Object.keys(states).length, 12);
  for (const [type, gs] of Object.entries(states)) {
    room.gameState = { type, round: 1, totalRounds: 1, matchScores: {}, endsAt: null, ...gs };
    const view = rooms.sanitizeGameStateForUser(room, 'late');
    assert.equal(view.spectating, true, `${type} late joiner spectates`);
    assert.equal(view.spectateReason, 'late', `${type} reason`);
    assert.deepEqual(view.participantIds, ['a', 'b'], `${type} participants`);
    assert.ok(view.stillPlayingIds.includes('a'), `${type} still playing`);
  }
  room.gameState = { type: 'draw-guess', round: 1, totalRounds: 1, matchScores: {}, ...states['draw-guess'] };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'late').word, null);
  room.gameState = { type: 'impostor-word', round: 1, totalRounds: 1, matchScores: {}, ...states['impostor-word'] };
  const imp = rooms.sanitizeGameStateForUser(room, 'late');
  assert.equal(imp.secretWord, null); assert.equal(imp.category, null); assert.deepEqual(imp.clues, {});
  room.gameState = { type: 'code-breaker', round: 1, totalRounds: 1, matchScores: {}, ...states['code-breaker'] };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'late').code, null);
  room.gameState = { type: 'pixel-reveal', round: 1, totalRounds: 1, matchScores: {}, ...states['pixel-reveal'] };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'late').answer, null);
  room.gameState = { type: 'guess-price', round: 1, totalRounds: 1, matchScores: {}, ...states['guess-price'] };
  const price = rooms.sanitizeGameStateForUser(room, 'late');
  assert.equal(price.price, null); assert.deepEqual(price.guesses, {});
  room.gameState = { type: 'who-am-i', round: 1, totalRounds: 1, matchScores: {}, ...states['who-am-i'] };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'late').answer, null);
  room.gameState = { type: 'hidden-treasure', round: 1, totalRounds: 1, matchScores: {}, ...states['hidden-treasure'] };
  const treasure = rooms.sanitizeGameStateForUser(room, 'late');
  assert.deepEqual(treasure.treasures, []); assert.deepEqual(treasure.bombs, []);
  room.gameState = { type: 'trivia-clash', round: 1, totalRounds: 1, matchScores: {}, ...states['trivia-clash'] };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'late').question.answer, null);
  room.gameState = { type: 'reaction-arena', round: 1, totalRounds: 1, matchScores: {}, ...states['reaction-arena'] };
  assert.equal(rooms.sanitizeGameStateForUser(room, 'late').targetColor, null);
  rooms.clearTimers(room);
});

test('spectate: eliminated/finished players watch the rest live and cannot act', () => {
  const rooms = manager();
  const room = rooms.getOrCreateRoom('spectate-elim');
  room.phase = 'playing';
  room.matchParticipants = new Set(['a', 'b', 'c']);
  for (const id of ['a', 'b', 'c']) {
    room.players.set(id, { id, name: id, isBot: false, connected: true, ready: true, spectator: false, score: 0 });
  }
  // Reaction false start = out for the round, others still playing.
  room.gameState = { type: 'reaction-arena', round: 1, totalRounds: 5, subPhase: 'waiting', goAt: null, targetColor: 'green', times: {}, roundWinnerId: null, matchScores: {}, endsAt: null };
  rooms.tapReaction(room, 'a', 'green');
  let view = rooms.sanitizeGameStateForUser(room, 'a');
  assert.equal(view.spectating, true); assert.equal(view.spectateReason, 'eliminated');
  assert.deepEqual(view.stillPlayingIds.sort(), ['b', 'c']);
  rooms.tapReaction(room, 'a', 'green');
  assert.equal(room.gameState.times.a, 'false_start');
  // Impostor caught: citizens spectate the last-chance guess, impostor acts.
  room.gameState = { type: 'impostor-word', round: 1, totalRounds: 1, subPhase: 'voting', impostorId: 'c', wordObj: { wordAr: 'سر', wordEn: 'Secret', catAr: 'x', catEn: 'x' }, clues: { a: 'x', b: 'y', c: 'z' }, votes: {}, accusedId: null, impostorGuess: null, roundOutcome: null, matchScores: {}, endsAt: null };
  rooms.submitImpostorVote(room, 'a', 'c');
  view = rooms.sanitizeGameStateForUser(room, 'a');
  assert.equal(view.spectating, true); assert.equal(view.spectateReason, 'finished');
  rooms.submitImpostorVote(room, 'b', 'c');
  rooms.submitImpostorVote(room, 'c', 'a');
  assert.equal(room.gameState.subPhase, 'impostor_guess');
  view = rooms.sanitizeGameStateForUser(room, 'a');
  assert.equal(view.spectating, true); assert.equal(view.spectateReason, 'eliminated');
  assert.deepEqual(view.stillPlayingIds, ['c']);
  assert.equal(rooms.sanitizeGameStateForUser(room, 'c').spectating, false);
  rooms.submitImpostorFinalGuess(room, 'a', 'سر');
  assert.equal(room.gameState.subPhase, 'impostor_guess', 'spectating citizen cannot guess for the impostor');
  rooms.submitImpostorFinalGuess(room, 'c', 'غلط');
  assert.equal(room.gameState.subPhase, 'round_end');
  assert.equal(rooms.sanitizeGameStateForUser(room, 'a').spectating, false);
  // Pixel: burning all 8 wrong guesses eliminates you for the round.
  room.gameState = { type: 'pixel-reveal', round: 1, totalRounds: 1, subPhase: 'playing', scene: { emoji: '🦁', ar: 'أسد', en: 'Lion' }, modifier: null, wrongGuesses: [], wrongCounts: { a: 7 }, guessedBy: null, startedAt: Date.now(), matchScores: {}, endsAt: null };
  rooms.submitPixelGuess(room, 'a', 'زرافة');
  view = rooms.sanitizeGameStateForUser(room, 'a');
  assert.equal(view.spectating, true); assert.equal(view.spectateReason, 'eliminated');
  rooms.submitPixelGuess(room, 'a', 'أسد');
  assert.equal(room.gameState.subPhase, 'playing', 'eliminated player cannot guess the answer');
  assert.equal(room.gameState.guessedBy, null);
  // Draw: already guessed = finished, watches artist + remaining guessers.
  room.selectedGameId = 'draw-guess';
  room.gameState = { type: 'draw-guess', round: 1, totalRounds: 1, subPhase: 'drawing', artistId: 'b', wordChoices: [], word: { ar: 'سر', en: 'Secret', catAr: 'x', catEn: 'x' }, strokes: [], guessedIds: [], roundScores: {}, matchScores: {}, endsAt: null };
  rooms.handleChat(room, 'a', 'سر');
  view = rooms.sanitizeGameStateForUser(room, 'a');
  assert.equal(view.spectating, true); assert.equal(view.spectateReason, 'finished');
  assert.deepEqual(view.stillPlayingIds.sort(), ['b', 'c']);
  const scoreAfterGuess = room.players.get('a').score;
  rooms.handleChat(room, 'a', 'سر');
  assert.equal(room.players.get('a').score, scoreAfterGuess, 'finished guesser cannot score twice');
  // Trivia answered + price locked = finished spectate.
  room.gameState = { type: 'trivia-clash', round: 1, totalRounds: 1, subPhase: 'question', currentQuestion: { catAr: 'x', catEn: 'x', qAr: '؟', qEn: '?', optionsAr: ['1', '2', '3', '4'], optionsEn: ['1', '2', '3', '4'], answer: 0 }, answers: {}, streaks: {}, matchScores: {}, startedAt: Date.now(), endsAt: null };
  rooms.submitTriviaAnswer(room, 'a', 1);
  view = rooms.sanitizeGameStateForUser(room, 'a');
  assert.equal(view.spectating, true); assert.equal(view.spectateReason, 'finished');
  rooms.submitTriviaAnswer(room, 'a', 0);
  assert.equal(room.gameState.answers.a.option, 1, 'answered player cannot change answer while spectating');
  room.gameState = { type: 'guess-price', round: 1, totalRounds: 1, subPhase: 'playing', product: { emoji: '⌚', ar: 'ساعة', en: 'Watch', min: 10, max: 100 }, price: 55, guesses: {}, roundGains: {}, matchScores: {}, endsAt: null };
  rooms.submitPriceGuess(room, 'a', 50);
  view = rooms.sanitizeGameStateForUser(room, 'a');
  assert.equal(view.spectating, true); assert.equal(view.spectateReason, 'finished');
  rooms.clearTimers(room);
});

test('spectate: voluntary spectator sits out, skips ready gate, cannot act or score', () => {
  const rooms = manager();
  const host = fakeSocket('s-host'); const guest = fakeSocket('s-guest'); const watcher = fakeSocket('s-watcher');
  rooms.joinRoom(host, { roomId: 'voluntary', user: { id: 'host', name: 'Host' } });
  rooms.joinRoom(guest, { roomId: 'voluntary', user: { id: 'guest', name: 'Guest' } });
  rooms.joinRoom(watcher, { roomId: 'voluntary', user: { id: 'watcher', name: 'Watcher' } });
  const room = rooms.rooms.get('voluntary');
  rooms.selectGame(room, 'host', 'trivia-clash');
  rooms.toggleSpectator(room, 'watcher');
  assert.equal(room.players.get('watcher').spectator, true);
  rooms.toggleReady(room, 'watcher');
  assert.equal(room.players.get('watcher').ready, false, 'spectator ready toggle is ignored');
  rooms.toggleReady(room, 'host');
  rooms.toggleReady(room, 'guest');
  const started = rooms.startGame(room, 'host');
  assert.equal(started.ok, true, 'spectator does not block the ready gate');
  assert.equal(room.matchParticipants.has('watcher'), false);
  const view = rooms.sanitizeGameStateForUser(room, 'watcher');
  assert.equal(view.spectating, true); assert.equal(view.spectateReason, 'voluntary');
  assert.deepEqual(view.stillPlayingIds.sort(), ['guest', 'host']);
  rooms.submitTriviaAnswer(room, 'watcher', room.gameState.currentQuestion.answer);
  assert.equal(room.gameState.answers.watcher, undefined, 'voluntary spectator cannot act');
  rooms.toggleSpectator(room, 'watcher');
  assert.equal(room.players.get('watcher').spectator, true, 'cannot toggle back mid-match');
  rooms.backToLobby(room, 'host');
  rooms.toggleSpectator(room, 'watcher');
  assert.equal(room.players.get('watcher').spectator, false);
  assert.equal(room.players.get('watcher').ready, false, 'returning player must ready up again');
  rooms.clearTimers(room);
});

test('Socket.IO spectate: late joiner and voluntary spectator watch live, actions rejected', async (t) => {
  const previousDemo = process.env.ENABLE_BROWSER_DEMO;
  process.env.ENABLE_BROWSER_DEMO = 'true';
  const { server, rooms } = createApp({ enableStatic: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const sockets = [];
  const connectTracked = () => {
    const socket = connect(url, { transports: ['websocket'] });
    socket.latestState = null;
    socket.on('room:state', (state) => { socket.latestState = state; });
    sockets.push(socket);
    return socket;
  };
  const waitState = async (socket, predicate, label) => {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      if (socket.latestState && predicate(socket.latestState)) return socket.latestState;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for ${label}: ${JSON.stringify(socket.latestState?.gameState)}`);
  };
  t.after(async () => {
    for (const socket of sockets) socket.close();
    for (const room of rooms.rooms.values()) rooms.clearTimers(room);
    await new Promise((resolve) => server.close(resolve));
    if (previousDemo === undefined) delete process.env.ENABLE_BROWSER_DEMO;
    else process.env.ENABLE_BROWSER_DEMO = previousDemo;
  });
  // Late joiner mid-match.
  const a = connectTracked(); const b = connectTracked(); const late = connectTracked();
  await Promise.all([once(a, 'connect'), once(b, 'connect'), once(late, 'connect')]);
  await join(a, 'spectate-late', 'a');
  await join(b, 'spectate-late', 'b');
  a.emit('room:select_game', { gameId: 'trivia-clash' });
  await waitState(b, (s) => s.selectedGameId === 'trivia-clash', 'select trivia');
  a.emit('room:toggle_ready'); b.emit('room:toggle_ready');
  await waitState(a, (s) => s.players.every((p) => p.ready), 'all ready');
  a.emit('room:start_game', {}, (result) => assert.equal(result.ok, true));
  await waitState(a, (s) => s.phase === 'playing' && s.gameState?.type === 'trivia-clash', 'match started');
  await join(late, 'spectate-late', 'late');
  const lateView = await waitState(late, (s) => s.gameState?.spectating === true, 'late spectating');
  assert.equal(lateView.gameState.spectateReason, 'late');
  assert.equal(lateView.gameState.question.answer, null);
  late.emit('trivia:answer', { option: 0 });
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.ok(!late.latestState.gameState.answeredIds.includes('demo:late'), 'late spectator answer rejected');
  a.emit('trivia:answer', { option: 0 });
  const aView = await waitState(a, (s) => s.gameState?.spectating === true, 'answered player spectates');
  assert.equal(aView.gameState.spectateReason, 'finished');
  assert.deepEqual(aView.gameState.stillPlayingIds, ['demo:b']);
  b.emit('trivia:answer', { option: 1 });
  await waitState(late, (s) => s.gameState?.subPhase === 'reveal', 'late spectator sees reveal live');
  // Voluntary spectator.
  const d = connectTracked(); const e = connectTracked(); const f = connectTracked();
  await Promise.all([once(d, 'connect'), once(e, 'connect'), once(f, 'connect')]);
  await join(d, 'spectate-voluntary', 'd');
  await join(e, 'spectate-voluntary', 'e');
  await join(f, 'spectate-voluntary', 'f');
  d.emit('room:select_game', { gameId: 'trivia-clash' });
  await waitState(f, (s) => s.selectedGameId === 'trivia-clash', 'select trivia 2');
  f.emit('room:toggle_spectator');
  await waitState(f, (s) => s.players.find((p) => p.id === 'demo:f')?.spectator === true, 'voluntary flag');
  d.emit('room:toggle_ready'); e.emit('room:toggle_ready');
  await waitState(d, (s) => s.players.filter((p) => !p.spectator).every((p) => p.ready), 'players ready');
  d.emit('room:start_game', {}, (result) => assert.equal(result.ok, true));
  const fView = await waitState(f, (s) => s.gameState?.spectating === true, 'voluntary spectating');
  assert.equal(fView.gameState.spectateReason, 'voluntary');
  f.emit('trivia:answer', { option: 0 });
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.ok(!f.latestState.gameState.answeredIds.includes('demo:f'), 'voluntary spectator answer rejected');
});

test('results totals match player-list scores; ready counter excludes spectator/disconnected', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'results-consistency', [
    { id: 'host1', name: 'Host' }, { id: 'late1', name: 'Late' },
    { id: 'watch1', name: 'Watcher' }, { id: 'disc1', name: 'Gone' },
  ]);
  room.players.set('bot1', { id: 'bot1', socketId: null, name: 'بوت النجم', avatar: null, color: '#fbbf24', ready: true, spectator: false, score: 80, isBot: true, connected: true });
  room.players.get('host1').score = 155;
  room.players.get('watch1').spectator = true;
  room.players.get('disc1').connected = false;
  room.phase = 'playing';
  room.matchParticipants = new Set(['host1', 'bot1']); // late joiner + watcher sat out
  rooms.finishGame(room, { host1: 5, bot1: 0 });
  const ranking = room.lastResults.ranking;
  assert.deepEqual(ranking.map((r) => r.id).sort(), ['bot1', 'host1'], 'only participants in results');
  for (const r of ranking) assert.equal(r.totalScore, room.players.get(r.id).score, 'results total = player-list score');
  assert.equal(ranking.find((r) => r.id === 'bot1').totalScore, 80, 'bot prior session points kept');
  // Ready gate: spectating late joiner does NOT count (host vs bots = 0/1).
  room.players.get('late1').lateJoiner = true;
  let gate = rooms.readyGate(room);
  assert.equal(gate.total, 1); assert.equal(gate.readyCount, 0);
  assert.deepEqual(gate.notReadyNames, ['Host']);
  rooms.toggleReady(room, 'late1'); // opting in counts them, ready
  gate = rooms.readyGate(room);
  assert.equal(gate.total, 2); assert.equal(gate.readyCount, 1);
  rooms.clearTimers(room);
  for (const p of room.players.values()) { if (p.disconnectTimer) clearTimeout(p.disconnectTimer); if (p.hostTransferTimer) clearTimeout(p.hostTransferTimer); }
});

test('points invariant: session total = start total + match points (stale score reconciled)', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'points-math', [{ id: 'host1', name: 'Host' }]);
  room.players.set('bot1', { id: 'bot1', socketId: null, name: 'بوت', avatar: null, color: '#fff', ready: true, spectator: false, score: 80, isBot: true, connected: true });
  room.players.get('host1').score = 155; // stale: +100 match points never added
  room.phase = 'playing';
  room.matchParticipants = new Set(['host1', 'bot1']);
  room.matchStartScores = { host1: 155, bot1: 80 };
  rooms.finishGame(room, { host1: 100, bot1: 65 });
  assert.equal(room.players.get('host1').score, 255);
  assert.equal(room.players.get('bot1').score, 145);
  assert.equal(room.lastResults.ranking.find((r) => r.id === 'host1').totalScore, 255);
  rooms.clearTimers(room);
});

test('card-match: exact pairs for presets/custom, odd corrected, identical backs (no variant)', () => {
  assert.equal(normalizeCardCount(50), 50);
  assert.equal(normalizeCardCount(100), 100);
  assert.equal(normalizeCardCount(51), 52); // odd -> next even, no unmatched card
  assert.equal(normalizeCardCount(99), 100);
  assert.equal(normalizeCardCount(3), 8);
  assert.equal(normalizeCardCount(500), 100);
  assert.equal(normalizeCardCount('x'), 32);
  for (const count of [8, 20, 32, 50, 64, 100]) {
    const deck = buildCardMatchDeck(count);
    assert.equal(deck.length, count);
    const counts = {};
    for (const card of deck) counts[cardIdentityKey(card)] = (counts[cardIdentityKey(card)] || 0) + 1;
    assert.ok(Object.values(counts).every((n) => n % 2 === 0), `every identity count even at ${count}`);
    assert.ok(deck.every((c) => !('variant' in c)), 'no variant on any card');
  }
  const bigCounts = {};
  for (const c of buildCardMatchDeck(100)) bigCounts[cardIdentityKey(c)] = (bigCounts[cardIdentityKey(c)] || 0) + 1;
  assert.ok(Object.values(bigCounts).every((n) => n === 2 || n === 4), '100 cards: identities appear 2 or 4 times, always clearable');
});

test('card-match: hidden faces never leak; turn, match extra turn, mismatch passes, spectator cannot flip', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'cards', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms.selectGame(room, '11111', 'card-match');
  rooms.updateSettings(room, '11111', { cardCount: 51 });
  assert.equal(room.settings.cardCount, 52); // odd custom corrected server-side
  rooms.updateSettings(room, '11111', { cardCount: 20 });
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
  const gs = room.gameState;
  assert.equal(gs.cards.length, 20);
  assert.equal(gs.totalPairs, 10);
  // No hidden face in any sanitized view (player or late spectator).
  rooms.joinRoom(fakeSocket('s-late'), { roomId: 'cards', user: { id: '33333', name: 'Late' } });
  for (const viewer of ['11111', '22222', '33333']) {
    const view = rooms.sanitizeGameStateForUser(room, viewer);
    assert.ok(view.cards.every((c) => c.face === null), `no leaked faces for ${viewer}`);
    assert.ok(view.cards.every((c) => !('variant' in c)), 'no back-distinguishing info sent');
  }
  assert.equal(rooms.sanitizeGameStateForUser(room, '33333').spectating, true);
  rooms.flipCard(room, '33333', 0); // spectator cannot flip
  assert.equal(gs.flipped.length, 0);
  const turnId = gs.turnOrder[gs.turnIndex];
  const otherId = turnId === '11111' ? '22222' : '11111';
  rooms.flipCard(room, otherId, 0); // not their turn
  assert.equal(gs.flipped.length, 0);
  // Mismatch: two different identities flip back and turn passes.
  const first = 0;
  const mismatch = gs.cards.findIndex((c, i) => i !== first && cardIdentityKey(c) !== cardIdentityKey(gs.cards[first]));
  rooms.flipCard(room, turnId, first);
  const midView = rooms.sanitizeGameStateForUser(room, '33333');
  assert.ok(midView.cards[first].face, 'flipped card is visible to spectator');
  assert.equal(midView.cards.filter((c) => c.face).length, 1, 'only the flipped card is revealed');
  rooms.flipCard(room, turnId, mismatch);
  assert.equal(gs.lock, true);
  const revealTimer = room.timers[room.timers.length - 1];
  revealTimer._onTimeout(); clearTimeout(revealTimer);
  assert.equal(gs.flipped.length, 0);
  assert.equal(gs.turnOrder[gs.turnIndex], otherId, 'mismatch passes the turn');
  // Match: pair stays, +10, same player flips again.
  const a = gs.cards.findIndex((c) => !c.matched);
  const b = gs.cards.findIndex((c, i) => i !== a && cardIdentityKey(c) === cardIdentityKey(gs.cards[a]));
  rooms.flipCard(room, otherId, a);
  rooms.flipCard(room, otherId, b);
  assert.equal(gs.pairsFound, 1);
  assert.equal(gs.pairsBy[otherId], 1);
  assert.equal(gs.matchScores[otherId], 10);
  assert.equal(gs.turnOrder[gs.turnIndex], otherId, 'match keeps the turn');
  assert.ok(gs.cards[a].matched && gs.cards[b].matched);
  rooms.clearTimers(room);
});

test('card-match: 👉 marker set/move/clear, visible to all, spectator cannot, clears on flip', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'cards-mark', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms.selectGame(room, '11111', 'card-match');
  rooms.updateSettings(room, '11111', { cardCount: 20 });
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
  const gs = room.gameState;
  rooms.joinRoom(fakeSocket('s-late2'), { roomId: 'cards-mark', user: { id: '33333', name: 'Late' } });
  // Participant marks anytime (even off-turn); visible to teammate/opponent/spectator.
  rooms.markCard(room, '22222', 3);
  assert.equal(gs.markers['22222'], 3);
  for (const viewer of ['11111', '22222', '33333']) {
    const view = rooms.sanitizeGameStateForUser(room, viewer);
    assert.equal(view.markers['22222'], 3, `marker visible to ${viewer}`);
    assert.equal(view.cards[3].face, null, 'marker does not reveal the face');
  }
  // Move marker, second player's marker coexists.
  rooms.markCard(room, '22222', 5);
  rooms.markCard(room, '11111', 5);
  assert.equal(gs.markers['22222'], 5);
  assert.equal(gs.markers['11111'], 5);
  // Spectator cannot mark; marking same card again clears own marker.
  rooms.markCard(room, '33333', 1);
  assert.equal(gs.markers['33333'], undefined);
  rooms.markCard(room, '11111', 5);
  assert.equal(gs.markers['11111'], undefined);
  assert.equal(gs.markers['22222'], 5);
  // Clear via null (client sends this when the تأشير toggle is turned off).
  rooms.markCard(room, '22222', null);
  assert.equal(gs.markers['22222'], undefined);
  // Marker auto-clears when its card is flipped (and matched cards cannot be marked).
  rooms.markCard(room, '22222', 7);
  const turnId = gs.turnOrder[gs.turnIndex];
  rooms.flipCard(room, turnId, 7);
  assert.equal(gs.markers['22222'], undefined, 'flip clears marker on that card');
  rooms.markCard(room, '22222', 7); // face-up card cannot be marked
  assert.equal(gs.markers['22222'], undefined);
  rooms.clearTimers(room);
});

test('card-match: solo with bot completes; layout does not repeat in room', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'cards-solo', [{ id: '11111', name: 'A' }]);
  rooms.addDemoBot(room, '11111');
  rooms.selectGame(room, '11111', 'card-match');
  rooms.updateSettings(room, '11111', { cardCount: 20 });
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
  const gs = room.gameState;
  const layout1 = gs.cards.map(cardIdentityKey).join(',');
  // Simulate: human flips known pairs, bot uses its own chooser on its turns.
  let guard = 0;
  while (gs.pairsFound < gs.totalPairs && guard < 500) {
    guard += 1;
    rooms.clearTimers(room);
    if (gs.lock) { // resolve mismatch reveal manually
      gs.flipped = []; gs.lock = false;
      gs.turnIndex = (gs.turnIndex + 1) % gs.turnOrder.length;
      continue;
    }
    const turnId = gs.turnOrder[gs.turnIndex];
    const player = room.players.get(turnId);
    if (player?.isBot) {
      const idx = rooms.chooseBotCardIndex(room, turnId);
      assert.notEqual(idx, null);
      rooms.flipCard(room, turnId, idx);
    } else if (gs.flipped.length === 1) {
      const mate = gs.cards.findIndex((c, i) => i !== gs.flipped[0] && !c.matched
        && cardIdentityKey(c) === cardIdentityKey(gs.cards[gs.flipped[0]]));
      rooms.flipCard(room, turnId, mate);
    } else {
      const a = gs.cards.findIndex((c) => !c.matched);
      rooms.flipCard(room, turnId, a);
    }
  }
  assert.equal(gs.pairsFound, gs.totalPairs, 'match completes');
  assert.equal(gs.subPhase, 'round_end');
  rooms.clearTimers(room);
  rooms.finishGame(room, gs.matchScores);
  assert.equal(room.phase, 'results');
  // Play again: new layout, never the same positions.
  rooms.selectGame(room, '11111', 'card-match');
  readyAll(room); assert.equal(rooms.startGame(room, '11111').ok, true);
  assert.notEqual(room.gameState.cards.map(cardIdentityKey).join(','), layout1);
  rooms.clearTimers(room);
});

test('team mode: auto-on at 4 humans, assign/shuffle/balance, host-only, spectator unassigned', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'teams-auto', [
    { id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' },
  ]);
  rooms.selectGame(room, 'a', 'card-match');
  assert.equal(room.teamMode, false, 'no auto team mode below 4 humans');
  rooms.joinRoom(fakeSocket('s-d'), { roomId: 'teams-auto', user: { id: 'd', name: 'D' } });
  assert.equal(room.teamMode, true, 'team selection appears automatically at 4 humans');
  assert.deepEqual(rooms.teamCounts(room), { blue: 2, red: 2 });

  // Non-host cannot toggle, assign, or shuffle.
  assert.equal(rooms.setTeamMode(room, 'b', false).ok, false);
  assert.equal(rooms.assignTeam(room, 'b', 'c').ok, false);
  assert.equal(rooms.shuffleTeams(room, 'b').ok, false);
  assert.equal(room.teamMode, true);

  // Host tap switches a player; imbalance blocks start with a clear error.
  readyAll(room);
  assert.equal(rooms.assignTeam(room, 'a', 'b', room.players.get('a').team).ok, true);
  assert.equal(room.players.get('a').ready, false, 'changing teams resets readiness');
  assert.deepEqual(rooms.teamCounts(room), { blue: 3, red: 1 });
  readyAll(room);
  const blocked = rooms.startGame(room, 'a');
  assert.equal(blocked.code, 'team_imbalance');
  assert.match(blocked.errorAr, /التيمات مو متوازنة/);
  assert.equal(room.phase, 'setup');

  // Shuffle rebalances 2v2.
  assert.equal(rooms.shuffleTeams(room, 'a').ok, true);
  assert.deepEqual(rooms.teamCounts(room), { blue: 2, red: 2 });

  // Spectator has no team and is excluded from the match snapshot.
  rooms.toggleSpectator(room, 'd');
  assert.equal(room.players.get('d').team, null);
  readyAll(room);
  assert.equal(rooms.startGame(room, 'a').ok, true);
  assert.equal(room.matchParticipants.size, 3);
  assert.equal(room.matchTeams.d, undefined, 'spectator not in match teams');
  rooms.clearTimers(room);
  rooms.backToLobby(room, 'a');

  // Host turning it off sticks: a 5th human does not re-enable it.
  rooms.selectGame(room, 'a', 'card-match');
  rooms.toggleSpectator(room, 'd'); // back to playing
  assert.ok(room.players.get('d').team, 'returning player gets a team');
  assert.equal(rooms.setTeamMode(room, 'a', false).ok, true);
  rooms.joinRoom(fakeSocket('s-e'), { roomId: 'teams-auto', user: { id: 'e', name: 'E' } });
  assert.equal(room.teamMode, false, 'host off choice is respected');

  // Team mode is co-op only.
  rooms.selectGame(room, 'a', 'trivia-clash');
  assert.equal(rooms.setTeamMode(room, 'a', true).ok, false);
});

test('team mode: bots fill teams (2 humans + 2 bots), bot can be moved', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'teams-bots', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
  rooms.selectGame(room, 'a', 'pixel-reveal');
  rooms.addDemoBot(room, 'a');
  rooms.addDemoBot(room, 'a');
  assert.equal(rooms.setTeamMode(room, 'a', true).ok, true);
  assert.deepEqual(rooms.teamCounts(room), { blue: 2, red: 2 });
  const bots = [...room.players.values()].filter((p) => p.isBot);
  assert.ok(bots.every((p) => p.team === 'blue' || p.team === 'red'), 'bots are on teams');
  const bot = bots[0];
  const before = bot.team;
  assert.equal(rooms.assignTeam(room, 'a', bot.id).ok, true);
  assert.notEqual(bot.team, before, 'host can move a bot to the other team');
  rooms.assignTeam(room, 'a', bot.id); // move back to balanced
  assert.deepEqual(rooms.teamCounts(room), { blue: 2, red: 2 });
});

test('team mode cards: turns alternate teams, totals aggregate, results name winning team', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'teams-cards', [
    { id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' },
  ]);
  rooms.selectGame(room, 'a', 'card-match');
  assert.equal(room.teamMode, true);
  // Blue = A+B, Red = C+D (join order would give A,B,C,D turns).
  rooms.assignTeam(room, 'a', 'a', 'blue'); rooms.assignTeam(room, 'a', 'b', 'blue');
  rooms.assignTeam(room, 'a', 'c', 'red'); rooms.assignTeam(room, 'a', 'd', 'red');
  rooms.updateSettings(room, 'a', { cardCount: 8 });
  readyAll(room);
  assert.equal(rooms.startGame(room, 'a').ok, true);
  const gs = room.gameState;
  assert.deepEqual(gs.turnOrder, ['a', 'c', 'b', 'd'], 'turns alternate blue/red');
  // A (blue) flips a matching pair twice (extra turn on match).
  for (let pair = 0; pair < 2; pair += 1) {
    const first = gs.cards.findIndex((c) => !c.matched);
    const mate = gs.cards.findIndex((c, i) => i !== first && !c.matched
      && cardIdentityKey(c) === cardIdentityKey(gs.cards[first]));
    rooms.flipCard(room, 'a', first);
    rooms.flipCard(room, 'a', mate);
  }
  assert.equal(gs.matchScores.a, 20);
  const view = rooms.sanitizeGameStateForUser(room, 'c');
  assert.equal(view.teamMode, true);
  assert.deepEqual(view.teamScores, { blue: 20, red: 0 }, 'live team totals aggregate members');
  rooms.clearTimers(room);
  rooms.finishGame(room, gs.matchScores);
  assert.equal(room.lastResults.teams.winner, 'blue');
  assert.equal(room.lastResults.teams.blue.score, 20);
  assert.equal(room.lastResults.teams.red.score, 0);
  assert.equal(room.lastResults.ranking.find((r) => r.id === 'a').team, 'blue');
  assert.equal(room.matchTeams, null, 'match team snapshot cleared after results');
});

test('team mode pixel-reveal: scoring team earns points, other team earns nothing', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'teams-pixel', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
  rooms.selectGame(room, 'a', 'pixel-reveal');
  rooms.addDemoBot(room, 'a');
  rooms.addDemoBot(room, 'a');
  rooms.setTeamMode(room, 'a', true);
  const bots = [...room.players.values()].filter((p) => p.isBot);
  rooms.assignTeam(room, 'a', 'a', 'blue'); rooms.assignTeam(room, 'a', bots[0].id, 'blue');
  rooms.assignTeam(room, 'a', 'b', 'red'); rooms.assignTeam(room, 'a', bots[1].id, 'red');
  readyAll(room);
  assert.equal(rooms.startGame(room, 'a').ok, true);
  const gs = room.gameState;
  rooms.submitPixelGuess(room, 'a', gs.scene.ar);
  assert.equal(gs.subPhase, 'round_end');
  assert.ok(gs.matchScores.a > 0, 'guesser scores');
  assert.ok(gs.matchScores[bots[0].id] > 0, 'bot teammate scores with the team');
  assert.equal(gs.matchScores.b || 0, 0, 'opposing human earns nothing');
  assert.equal(gs.matchScores[bots[1].id] || 0, 0, 'opposing bot earns nothing');
  const view = rooms.sanitizeGameStateForUser(room, 'b');
  assert.equal(view.teamScores.blue, (gs.matchScores.a || 0) + (gs.matchScores[bots[0].id] || 0));
  assert.equal(view.teamScores.red, 0);
  rooms.clearTimers(room);
});

test('audit fixes: kicked player cannot rejoin; duplicate socket invalidated', () => {
  const rooms = manager();
  const { room, sockets } = roomWith(rooms, 'audit-kick', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  assert.equal(rooms.kickPlayer(room, '11111', '22222').ok, true);
  const rejoin = rooms.joinRoom(fakeSocket('s-new'), { roomId: 'audit-kick', user: { id: '22222', name: 'B' } });
  assert.ok(rejoin.error, 'kicked user blocked from rejoining same room');
  // Duplicate socket for same user: old socket data cleared.
  const old = sockets[0];
  rooms.io.sockets = { sockets: new Map([[old.id, old]]) };
  rooms.joinRoom(fakeSocket('s-a2'), { roomId: 'audit-kick', user: { id: '11111', name: 'A' } });
  assert.equal(old.data.roomId, null);
  assert.equal(room.players.get('11111').socketId, 's-a2');
});

test('audit fixes: malformed pad/price/chat inputs ignored, trivia answer not leaked via chat', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'audit-types', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  room.phase = 'playing';
  room.matchParticipants = new Set(['11111', '22222']);
  room.gameState = { type: 'memory-sequence', subPhase: 'input', sequence: [0, 1], pressIndex: 0, currentPlayerId: '11111', matchScores: {} };
  rooms.pressMemoryPad(room, '11111', null);
  rooms.pressMemoryPad(room, '11111', true);
  assert.equal(room.gameState.pressIndex, 0, 'coerced pad does not press');
  room.gameState = { type: 'guess-price', subPhase: 'playing', guesses: {}, matchScores: {} };
  rooms.submitPriceGuess(room, '11111', true);
  assert.equal(room.gameState.guesses['11111'], undefined, 'boolean price ignored');
  room.selectedGameId = 'trivia-clash';
  room.gameState = { type: 'trivia-clash', subPhase: 'question', currentQuestion: { optionsAr: ['الرياض', 'جدة'], optionsEn: ['Riyadh', 'Jeddah'], answer: 0 }, answers: {}, matchScores: {} };
  const before = room.chat.length;
  rooms.handleChat(room, '22222', 'الرياض');
  assert.equal(room.chat.length, before, 'correct trivia answer blocked from chat');
  rooms.handleChat(room, '22222', 'أكيد الجواب الرياض يا جماعة');
  assert.equal(room.chat.length, before, 'sentence containing trivia answer blocked from chat');
  rooms.handleChat(room, '22222', { evil: true });
  assert.equal(room.chat.length, before, 'object chat ignored');
});

test('audit fixes: card-match ends when everyone AFK; TTT extra humans do not block ready gate', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'audit-cards', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms.selectGame(room, '11111', 'card-match');
  rooms.updateSettings(room, '11111', { cardCount: 8 });
  readyAll(room);
  let timerFn = null;
  rooms.schedule = (r, fn) => { timerFn = fn; return 0; };
  assert.equal(rooms.startGame(room, '11111').ok, true);
  for (let i = 0; i < 10 && room.phase === 'playing'; i += 1) timerFn();
  assert.equal(room.phase, 'results', 'all-AFK card match reaches results');

  const rooms2 = manager();
  const r2 = roomWith(rooms2, 'audit-ttt', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }, { id: '33333', name: 'C' }]).room;
  rooms2.selectGame(r2, '11111', 'tic-tac-toe');
  r2.players.get('11111').ready = true;
  r2.players.get('22222').ready = true;
  assert.equal(rooms2.readyGate(r2).ok, true, 'third human does not block TTT gate');
  assert.equal(rooms2.startGame(r2, '11111').ok, true);
  assert.equal(r2.players.get('33333').lateJoiner, true, 'extra human spectates TTT');
  rooms2.clearTimers(r2);
});

test('full-audit 2027-01-01: secret containment in chat/clue, memory cap, price tie, cooldown rotation, room cap', async () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'audit2', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }, { id: '33333', name: 'C' }]);
  room.phase = 'playing';
  room.matchParticipants = new Set(['11111', '22222', '33333']);
  // Impostor clue containing the word (or a sentence with it) is rejected, slot stays open.
  room.gameState = { type: 'impostor-word', round: 1, totalRounds: 1, subPhase: 'clues', impostorId: '33333', wordObj: { wordAr: 'المصنع', wordEn: 'Factory', catAr: 'x', catEn: 'x' }, clues: {}, votes: {}, matchScores: {}, endsAt: null };
  rooms.submitImpostorClue(room, '11111', 'شيء مثل المصنع تقريبًا');
  assert.equal(room.gameState.clues['11111'], undefined, 'clue containing secret rejected');
  assert.ok(room.gameState.clueNotice, 'clue rejection notice set');
  rooms.submitImpostorClue(room, '11111', 'مكان شغل كبير');
  assert.equal(room.gameState.clues['11111'], 'مكان شغل كبير', 'clean clue accepted after rejection');
  // Draw: artist sentence containing the word never reaches chat; guesser sentence counts.
  room.selectedGameId = 'draw-guess';
  room.gameState = { type: 'draw-guess', round: 1, totalRounds: 1, subPhase: 'drawing', artistId: '11111', wordChoices: [], word: { ar: 'قارب', en: 'Boat', catAr: 'x', catEn: 'x' }, strokes: [], guessedIds: [], roundScores: {}, matchScores: {}, endsAt: null };
  const chatBefore = room.chat.length;
  rooms.handleChat(room, '11111', 'الكلمة هي قارب يا جماعة');
  assert.equal(room.chat.length, chatBefore, 'artist sentence leak blocked');
  rooms.handleChat(room, '22222', 'أظنها قارب');
  assert.ok(room.gameState.guessedIds.includes('22222'), 'guesser sentence containing word counts');
  // Memory: completing length-15 sequence finishes the match (win cap).
  room.gameState = { type: 'memory-sequence', round: 15, totalRounds: 0, subPhase: 'input', sequence: Array(15).fill(0), pressIndex: 14, currentPlayerId: '11111', lastPressed: null, failed: false, matchScores: {}, endsAt: null };
  rooms.pressMemoryPad(room, '11111', 0);
  assert.equal(room.gameState.completed, true, 'memory win cap completes');
  rooms.clearTimers(room);
  // Price: equal closeness = equal points.
  room.gameState = { type: 'guess-price', round: 1, totalRounds: 1, subPhase: 'playing', product: { ar: 'x', en: 'x', min: 1, max: 200 }, price: 100, guesses: { '11111': 90, '22222': 110 }, roundGains: {}, matchScores: {}, endsAt: null };
  rooms.finishPriceRound(room);
  assert.equal(room.gameState.roundGains['11111'], room.gameState.roundGains['22222'], 'price tie equal points');
  rooms.clearTimers(room);
  // Reaction: everyone false-starts ends the round immediately.
  room.gameState = { type: 'reaction-arena', round: 1, totalRounds: 5, subPhase: 'waiting', goAt: null, targetColor: 'green', times: {}, roundWinnerId: null, matchScores: {}, endsAt: null };
  rooms.tapReaction(room, '11111', 'green');
  rooms.tapReaction(room, '22222', 'green');
  rooms.tapReaction(room, '33333', 'green');
  assert.equal(room.gameState.subPhase, 'round_end', 'all false-start ends reaction round');
  rooms.clearTimers(room);
  // Cooldown is per-user: rotating partner does not reset it.
  const lb = { persistent: false, awardMatchAsync: async () => true };
  const rooms2 = new RoomManager({ to() { return { emit() {} }; } }, lb);
  const mk = (id) => ({ roomId: id, phase: 'results', matchStartedAt: Date.now(), currentMatchId: `m-${id}`, matchAwarded: false, gameState: null, lastResults: null });
  const r1 = mk('c1'); rooms2.rooms.set('c1', r1);
  assert.equal(await rooms2.awardLeaderboard(r1, [{ id: '11111', matchScore: 10 }, { id: '22222', matchScore: 5 }]), true);
  const r2 = mk('c2'); rooms2.rooms.set('c2', r2);
  assert.equal(await rooms2.awardLeaderboard(r2, [{ id: '11111', matchScore: 10 }, { id: '33333', matchScore: 5 }]), false, 'partner rotation still cooled down');
  assert.equal(r2.leaderboardNotice.code, 'cooldown');
  // Rooms per user cap.
  const rooms3 = manager();
  for (let i = 0; i < 5; i += 1) {
    const res = rooms3.joinRoom(fakeSocket(`cap-${i}`), { roomId: `cap-room-${i}`, user: { id: '99999', name: 'Cap' } });
    assert.ok(!res.error, `room ${i} ok`);
  }
  const sixth = rooms3.joinRoom(fakeSocket('cap-6'), { roomId: 'cap-room-6', user: { id: '99999', name: 'Cap' } });
  assert.ok(sixth.error, 'sixth room for same user rejected');
});


test('card-match match time: host chooses, non-host rejected, ready resets, other games ignore it', () => {
  assert.equal(normalizeCardTimeSeconds(0), 0);
  assert.equal(normalizeCardTimeSeconds('x'), 0);
  assert.equal(normalizeCardTimeSeconds(-5), 0);
  assert.equal(normalizeCardTimeSeconds(120), 120);
  assert.equal(normalizeCardTimeSeconds(99999), 1800);
  const rooms = manager();
  const { room } = roomWith(rooms, 'cards-time-set', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms.selectGame(room, '11111', 'card-match');
  assert.equal(room.settings.cardTimeSeconds, 0, 'default is no limit');
  readyAll(room);
  rooms.updateSettings(room, '22222', { cardTimeSeconds: 60 });
  assert.equal(room.settings.cardTimeSeconds, 0, 'non-host cannot set match time');
  assert.equal(room.players.get('11111').ready, true, 'rejected change does not reset ready');
  rooms.updateSettings(room, '11111', { cardTimeSeconds: 180 });
  assert.equal(room.settings.cardTimeSeconds, 180, 'host sets match time');
  assert.equal(room.players.get('11111').ready, false, 'changing match time resets readiness');
  // The setting exists for طابق الكروت only.
  rooms.selectGame(room, '11111', 'trivia-clash');
  rooms.updateSettings(room, '11111', { cardTimeSeconds: 60 });
  assert.equal(room.settings.cardTimeSeconds, 180, 'other games ignore card match time');
  rooms.selectGame(room, '11111', 'card-match');
  assert.equal(room.settings.cardTimeSeconds, 180, 'choice persists when returning to cards');
});

test('card-match match time: expiry ends at current scores, no flips/marks after, spectator sees clock', async () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'cards-time-expire', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms.selectGame(room, '11111', 'card-match');
  rooms.updateSettings(room, '11111', { cardCount: 20, cardTimeSeconds: 1 });
  readyAll(room);
  assert.equal(rooms.startGame(room, '11111').ok, true);
  const gs = room.gameState;
  assert.equal(gs.cardTimeSeconds, 1);
  assert.ok(gs.matchEndsAt > Date.now() && gs.matchEndsAt <= Date.now() + 1000, 'server deadline set');
  // A scores one pair; B marks a card; late spectator sees the clock.
  const turnId = gs.turnOrder[gs.turnIndex];
  const a = gs.cards.findIndex((c) => !c.matched);
  const b = gs.cards.findIndex((c, i) => i !== a && cardIdentityKey(c) === cardIdentityKey(gs.cards[a]));
  rooms.flipCard(room, turnId, a);
  rooms.flipCard(room, turnId, b);
  assert.equal(gs.matchScores[turnId], 10);
  rooms.markCard(room, '22222', 3);
  rooms.joinRoom(fakeSocket('s-late-time'), { roomId: 'cards-time-expire', user: { id: '33333', name: 'Late' } });
  const specView = rooms.sanitizeGameStateForUser(room, '33333');
  assert.equal(specView.spectating, true);
  assert.equal(specView.matchEndsAt, gs.matchEndsAt, 'spectator receives the match clock');
  assert.equal(specView.cardTimeSeconds, 1);
  rooms.flipCard(room, '33333', 0);
  assert.equal(gs.flipped.length, 0, 'spectator cannot flip');
  // Real deadline fires and ends the match at current scores.
  await new Promise((r) => setTimeout(r, 1300));
  assert.equal(room.phase, 'results', 'time expiry reaches results');
  assert.equal(room.lastResults.endReason, 'time');
  assert.equal(room.lastResults.ranking.find((r) => r.id === turnId).matchScore, 10);
  assert.equal(room.gameState, null);
  // No flips/marks after expiry (state is results; handlers are inert).
  assert.doesNotThrow(() => { rooms.flipCard(room, turnId, 0); rooms.markCard(room, turnId, 0); });
  assert.equal(room.phase, 'results');
});

test('card-match match time: no limit never expires; teams expiry names winner and tie', () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'cards-time-none', [{ id: '11111', name: 'A' }]);
  rooms.selectGame(room, '11111', 'card-match');
  rooms.updateSettings(room, '11111', { cardCount: 8 });
  readyAll(room);
  assert.equal(rooms.startGame(room, '11111').ok, true);
  assert.equal(room.gameState.matchEndsAt, null, 'no limit = no deadline');
  assert.equal(rooms.expireCardMatch(room), false, 'no-limit match cannot expire');
  assert.equal(room.phase, 'playing');
  rooms.clearTimers(room);
  rooms.backToLobby(room, '11111');

  // Teams: blue ahead at expiry wins; equal scores tie.
  const rooms2 = manager();
  const r2 = roomWith(rooms2, 'cards-time-teams', [
    { id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' },
  ]).room;
  rooms2.selectGame(r2, 'a', 'card-match');
  rooms2.assignTeam(r2, 'a', 'a', 'blue'); rooms2.assignTeam(r2, 'a', 'b', 'blue');
  rooms2.assignTeam(r2, 'a', 'c', 'red'); rooms2.assignTeam(r2, 'a', 'd', 'red');
  rooms2.updateSettings(r2, 'a', { cardCount: 8, cardTimeSeconds: 300 });
  readyAll(r2);
  assert.equal(rooms2.startGame(r2, 'a').ok, true);
  const gs2 = r2.gameState;
  const first = gs2.cards.findIndex((c) => !c.matched);
  const mate = gs2.cards.findIndex((c, i) => i !== first && cardIdentityKey(c) === cardIdentityKey(gs2.cards[first]));
  rooms2.flipCard(r2, 'a', first);
  rooms2.flipCard(r2, 'a', mate);
  assert.equal(gs2.matchScores.a, 10);
  gs2.matchEndsAt = Date.now() - 1; // deadline reached
  rooms2.markCard(r2, 'c', 1);
  assert.equal(r2.phase, 'results', 'mark attempt after deadline expires instead');
  assert.equal(r2.lastResults.endReason, 'time');
  assert.equal(r2.lastResults.teams.winner, 'blue');
  assert.equal(r2.lastResults.teams.blue.score, 10);
  assert.equal(r2.lastResults.teams.red.score, 0);

  // Tie at expiry.
  rooms2.selectGame(r2, 'a', 'card-match');
  readyAll(r2);
  assert.equal(rooms2.startGame(r2, 'a').ok, true);
  r2.gameState.matchEndsAt = Date.now() - 1;
  assert.equal(rooms2.expireCardMatch(r2), true);
  assert.equal(r2.lastResults.teams.winner, 'tie');
  assert.equal(r2.lastResults.endReason, 'time');
});

test('harsh audit: secret containment vs tatweel/spaces/short/digits and embedded wrong guesses', async () => {
  const { textContainsSecret, guessMatches } = await import('../gameEngine.js');
  assert.equal(textContainsSecret('اـلـمـنـسـف', 'منسف', 'mansaf'), true);
  assert.equal(textContainsSecret('ق ا ر ب', 'قارب', 'boat'), true);
  assert.equal(textContainsSecret('الكلمة دب', 'دب', 'bear'), true);
  assert.equal(textContainsSecret('الإجابة ٨٦', '86', '86'), true);
  assert.equal(guessMatches('قــارب', 'قارب', 'boat'), true);
  const rooms = manager();
  const { room } = roomWith(rooms, 'pixel-leak', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms.selectGame(room, '11111', 'pixel-reveal');
  readyAll(room);
  assert.equal(rooms.startGame(room, '11111').ok, true);
  const answer = room.gameState.scene.ar;
  rooms.submitPixelGuess(room, '11111', `هي ${answer} يا جماعة`);
  assert.equal(room.gameState.wrongGuesses.at(-1).text, '•••');
  rooms.clearTimers(room);
});

test('harsh audit: cards mismatch lock survives third-player disconnect; play-again adds bots', async () => {
  const rooms = manager();
  const { room } = roomWith(rooms, 'cards-lock', [
    { id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' },
  ]);
  rooms.selectGame(room, 'a', 'card-match');
  rooms.updateSettings(room, 'a', { cardCount: 8 });
  readyAll(room);
  assert.equal(rooms.startGame(room, 'a').ok, true);
  const gs = room.gameState;
  const turnId = gs.turnOrder[gs.turnIndex];
  const i = gs.cards.findIndex((c) => !c.matched);
  const j = gs.cards.findIndex((c, k) => k !== i && cardIdentityKey(c) !== cardIdentityKey(gs.cards[i]));
  rooms.flipCard(room, turnId, i);
  rooms.flipCard(room, turnId, j);
  assert.equal(gs.lock, true);
  const third = [...room.players.keys()].find((id) => id !== turnId);
  rooms.onPlayerUnavailable(room, third);
  await new Promise((r) => setTimeout(r, 1300));
  assert.equal(gs.lock, false, 'flip-back timer was not killed');
  assert.deepEqual(gs.flipped, []);
  rooms.clearTimers(room);

  const rooms2 = manager();
  const r2 = roomWith(rooms2, 'again-bots', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]).room;
  rooms2.selectGame(r2, 'a', 'impostor-word');
  readyAll(r2);
  assert.equal(rooms2.startGame(r2, 'a').ok, true);
  rooms2.finishGame(r2, {});
  readyAll(r2);
  assert.equal(rooms2.startGame(r2, 'a').ok, true, 'play again from results auto-adds bot');
  rooms2.clearTimers(r2);
});

test('harsh audit: abandoned card deadline cannot award; draw preview capped', async () => {
  const awards = [];
  const rooms = new RoomManager({ to() { return { emit() {} }; } }, {
    awardMatchAsync: async (id, ranking) => { awards.push({ id, ranking }); return true; },
  });
  const { room } = roomWith(rooms, 'cards-abandon', [{ id: '11111', name: 'A' }, { id: '22222', name: 'B' }]);
  rooms.selectGame(room, '11111', 'card-match');
  rooms.updateSettings(room, '11111', { cardCount: 8, cardTimeSeconds: 60 });
  readyAll(room);
  assert.equal(rooms.startGame(room, '11111').ok, true);
  room.gameState.matchScores = { 11111: 50, 22222: 10 };
  room.gameState.matchEndsAt = Date.now() - 1;
  rooms.removePlayer(room, '11111');
  rooms.removePlayer(room, '22222');
  assert.equal(rooms.rooms.has('cards-abandon'), false);
  assert.equal(rooms.expireCardMatch(room), false);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(awards.length, 0);
  const { validateDrawStroke } = await import('../server.js');
  const pts = Array.from({ length: 201 }, () => ({ x: 0.123456, y: 0.5 }));
  assert.equal(validateDrawStroke({ color: '#ef4444', size: 4, points: pts }, 200), null);
  const ok = validateDrawStroke({ color: '#ef4444', size: 4, points: pts.slice(0, 200) }, 200);
  assert.equal(ok.points[0].x, 0.123);
});
