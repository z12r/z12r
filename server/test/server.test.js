import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../gameEngine.js';
import { createApp, discordUserFromToken } from '../server.js';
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

test('malformed numeric game inputs are ignored without exceptions', () => {
  const rooms = manager();
  const socket = fakeSocket('socket-a');
  rooms.joinRoom(socket, { roomId: 'room', user: { id: 'a', name: 'A' } });
  const room = rooms.rooms.get('room');
  room.gameState = { type: 'connect-four', winner: null, seats: ['a', 'b'], turn: 0, rows: 6, cols: 7, board: Array.from({ length: 6 }, () => Array(7).fill(null)) };
  assert.doesNotThrow(() => rooms.dropConnectFourDisc(room, 'a', 'not-a-column'));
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

test('Socket.IO integration: presence, draw strokes, rejection, cleanup, and board move', async (t) => {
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
  await join(c, 'integration-board', 'one');
  await join(d, 'integration-board', 'two');
  const boardSelected = once(d, 'room:state');
  c.emit('room:select_game', { gameId: 'connect-four' });
  await boardSelected;
  const boardStarted = once(d, 'room:state');
  c.emit('room:start_game', {}, (result) => assert.equal(result.ok, true));
  await boardStarted;
  const boardMove = once(d, 'room:state');
  c.emit('c4:drop', { col: 3 });
  const board = await boardMove;
  assert.equal(board.gameState.board[5][3], 0);
});
