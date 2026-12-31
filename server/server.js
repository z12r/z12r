import express from 'express';
import http from 'http';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { Server as SocketIOServer } from 'socket.io';
import { RoomManager } from './gameEngine.js';
import { Leaderboard } from './leaderboard.js';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env') });
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const int = (value) => Number.isInteger(value) ? value : null;
const DRAW_MAX_POINTS = 256;
const DRAW_MAX_STROKES = 600;
const DRAW_MAX_PAYLOAD_BYTES = 16 * 1024;
const DRAW_PREVIEW_LIMIT = 30;
const DRAW_PREVIEW_WINDOW_MS = 1000;
const SAFE_DRAW_COLORS = new Set(['#111827', '#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff']);

function validateDrawStroke(raw) {
  if (!isObject(raw) || !Array.isArray(raw.points) || raw.points.length < 1 || raw.points.length > DRAW_MAX_POINTS) return null;
  const color = typeof raw.color === 'string' && SAFE_DRAW_COLORS.has(raw.color.toLowerCase()) ? raw.color.toLowerCase() : null;
  const size = raw.size;
  if (!color || typeof size !== 'number' || !Number.isFinite(size) || size < 1 || size > 64) return null;
  const points = raw.points.map((point) => {
    if (!isObject(point) || typeof point.x !== 'number' || typeof point.y !== 'number') return null;
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) return null;
    return { x: point.x, y: point.y };
  });
  if (points.some((point) => point === null)) return null;
  const safeStroke = { color, size, points };
  if (Buffer.byteLength(JSON.stringify(safeStroke), 'utf8') > DRAW_MAX_PAYLOAD_BYTES) return null;
  return safeStroke;
}

export async function discordUserFromToken(token) {
  if (typeof token !== 'string' || token.length < 10 || token.length > 4096) return null;
  const response = await fetch('https://discord.com/api/users/@me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const user = await response.json();
  if (!user || typeof user.id !== 'string' || !user.id) return null;
  return {
    id: user.id,
    name: typeof user.global_name === 'string' && user.global_name.trim()
      ? user.global_name.trim().slice(0, 24)
      : (typeof user.username === 'string' ? user.username.trim().slice(0, 24) : 'Discord player'),
    avatar: typeof user.avatar === 'string' ? user.avatar.slice(0, 256) : null,
  };
}

async function authenticateJoin(socket, payload) {
  const token = payload?.accessToken || socket.handshake.auth?.discordAccessToken;
  if (process.env.ENABLE_BROWSER_DEMO === 'true' && !token) {
    const demo = payload?.user;
    if (isObject(demo) && typeof demo.id === 'string' && demo.id.trim()) {
      return { id: `demo:${demo.id.trim().slice(0, 60)}`, name: String(demo.name || 'Browser demo').slice(0, 24), avatar: null };
    }
  }
  return discordUserFromToken(token);
}

export function createApp({ enableStatic = true, leaderboard = new Leaderboard() } = {}) {
  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
    transports: ['websocket', 'polling'],
    // Keep one canonical URL. Proxies should forward /.proxy/socket.io to /socket.io.
    path: '/socket.io',
  });
  const rooms = new RoomManager(io, leaderboard);

  app.use(cors());
  app.use(express.json({ limit: '32kb' }));
  app.get(['/api/health', '/.proxy/api/health'], (_req, res) => res.json({
    ok: true,
    bot: 'ZZUE',
    discordConfigured: Boolean((process.env.DISCORD_CLIENT_ID || process.env.VITE_DISCORD_CLIENT_ID) && process.env.DISCORD_CLIENT_SECRET),
    leaderboardPersistent: leaderboard.persistent,
  }));
  app.get(['/api/config', '/.proxy/api/config'], (_req, res) => res.json({
    clientId: process.env.DISCORD_CLIENT_ID || process.env.VITE_DISCORD_CLIENT_ID || '',
    botName: 'ZZUE',
  }));

  async function handleTokenExchange(req, res) {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const clientId = process.env.DISCORD_CLIENT_ID || process.env.VITE_DISCORD_CLIENT_ID;
      const clientSecret = process.env.DISCORD_CLIENT_SECRET;
      if (!code) return res.status(400).json({ error: 'Missing authorization code' });
      if (!clientId || !clientSecret) return res.status(500).json({ error: 'Discord OAuth is not configured' });
      const response = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.access_token !== 'string') return res.status(response.status || 400).json({ error: 'Discord token exchange failed' });
      return res.json({ access_token: data.access_token });
    } catch (error) {
      console.error('[ZZUE Activity] token exchange:', error.message);
      return res.status(502).json({ error: 'Discord token exchange unavailable' });
    }
  }
  app.post(['/api/token', '/.proxy/api/token'], handleTokenExchange);
  app.get(['/api/leaderboard', '/.proxy/api/leaderboard'], async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      return res.json({ ok: true, persistent: leaderboard.persistent, entries: await leaderboard.topAsync(20) });
    } catch (error) {
      console.error('[ZZUE Activity] leaderboard read:', error.message);
      return res.status(502).json({ ok: false, error: 'Leaderboard unavailable', entries: [] });
    }
  });

  // Discord's Activity sandbox blocks direct cdn.discordapp.com images,
  // so serve player avatars through our own origin.
  app.get(['/api/avatar/:userId/:hash', '/.proxy/api/avatar/:userId/:hash'], async (req, res) => {
    const { userId, hash } = req.params;
    if (!/^\d{5,25}$/.test(userId) || !/^(a_)?[a-f0-9]{16,64}$/i.test(hash)) {
      return res.status(400).json({ error: 'Invalid avatar' });
    }
    try {
      const upstream = await fetch(`https://cdn.discordapp.com/avatars/${userId}/${hash}.png?size=128`);
      if (!upstream.ok) return res.status(upstream.status).json({ error: 'Avatar not found' });
      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.set('Content-Type', upstream.headers.get('content-type') || 'image/png');
      res.set('Cache-Control', 'public, max-age=86400');
      return res.send(buffer);
    } catch (error) {
      console.error('[ZZUE Activity] avatar proxy:', error.message);
      return res.status(502).json({ error: 'Avatar unavailable' });
    }
  });

  io.on('connection', (socket) => {
    const getCtx = () => {
      const { roomId, userId } = socket.data || {};
      if (!roomId || !rooms.rooms.has(roomId) || typeof userId !== 'string') return {};
      return { room: rooms.rooms.get(roomId), userId };
    };
    const payload = (value) => isObject(value) ? value : {};

    socket.on('room:join', async (raw, cb) => {
      const input = payload(raw);
      const user = await authenticateJoin(socket, input).catch(() => null);
      if (!user) return typeof cb === 'function' && cb({ ok: false, error: 'Discord authentication required' });
      if (socket.data.roomId) rooms.leaveRoom(socket);
      const result = rooms.joinRoom(socket, { roomId: input.roomId, user });
      if (typeof cb === 'function') cb(result.error ? { ok: false, error: result.error } : { ok: true, roomId: result.room.roomId, userId: result.player.id });
    });
    socket.on('room:select_game', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.selectGame(room, userId, typeof p.gameId === 'string' ? p.gameId : ''); });
    socket.on('room:set_group_name', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.setGroupName(room, userId, p.name); });
    socket.on('room:update_settings', (raw) => { const { room, userId } = getCtx(); if (room) rooms.updateSettings(room, userId, raw); });
    socket.on('room:toggle_ready', () => { const { room, userId } = getCtx(); if (room) rooms.toggleReady(room, userId); });
    socket.on('room:add_bot', () => { const { room, userId } = getCtx(); if (room) rooms.addDemoBot(room, userId); });
    socket.on('room:remove_bots', () => { const { room, userId } = getCtx(); if (room) rooms.removeBots(room, userId); });
    socket.on('room:kick', (raw, cb) => {
      const { room, userId } = getCtx();
      const p = payload(raw);
      const result = room ? rooms.kickPlayer(room, userId, typeof p.targetId === 'string' ? p.targetId : '') : { ok: false, error: 'Not in a room' };
      if (typeof cb === 'function') cb(result);
    });
    socket.on('room:start_game', (_raw, cb) => { const { room, userId } = getCtx(); if (room) { const result = rooms.startGame(room, userId); if (typeof cb === 'function') cb(result); } });
    socket.on('room:back_to_lobby', () => { const { room, userId } = getCtx(); if (room) rooms.backToLobby(room, userId); });
    socket.on('room:chat', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.handleChat(room, userId, p.text); });
    socket.on('room:reaction', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.sendReaction(room, userId, p.emoji); });
    socket.on('draw:choose_word', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.chooseDrawWord(room, userId, int(p.index)); });
    const rejectDraw = (code) => socket.emit('draw:error', { code });
    const isActiveArtist = () => {
      const { room, userId } = getCtx();
      return room?.gameState?.type === 'draw-guess' && room.gameState.subPhase === 'drawing' && room.gameState.artistId === userId;
    };
    const previewAllowed = () => {
      const now = Date.now();
      const rate = socket.data.drawPreviewRate || { startedAt: now, count: 0 };
      if (now - rate.startedAt >= DRAW_PREVIEW_WINDOW_MS) {
        rate.startedAt = now;
        rate.count = 0;
      }
      if (rate.count >= DRAW_PREVIEW_LIMIT) {
        socket.data.drawPreviewRate = rate;
        return false;
      }
      rate.count += 1;
      socket.data.drawPreviewRate = rate;
      return true;
    };
    socket.on('draw:preview', (raw) => {
      const { room } = getCtx();
      if (!isActiveArtist()) return rejectDraw('not_active_artist');
      if (!previewAllowed()) return rejectDraw('preview_rate_limited');
      const stroke = validateDrawStroke(raw);
      if (!stroke) return rejectDraw('invalid_stroke');
      socket.to(room.roomId).emit('draw:preview', { ...stroke, id: `${socket.id}-active` });
    });
    socket.on('draw:stroke', (raw) => {
      const { room, userId } = getCtx(); const gs = room?.gameState;
      if (!gs || gs.type !== 'draw-guess' || gs.subPhase !== 'drawing' || gs.artistId !== userId) return rejectDraw('not_active_artist');
      const safeStroke = validateDrawStroke(raw);
      if (!safeStroke) return rejectDraw('invalid_stroke');
      gs.strokes.push(safeStroke);
      if (gs.strokes.length > DRAW_MAX_STROKES) gs.strokes = gs.strokes.slice(-DRAW_MAX_STROKES);
      socket.to(room.roomId).emit('draw:stroke', safeStroke);
      socket.to(room.roomId).emit('draw:preview', { id: `${socket.id}-active`, color: safeStroke.color, size: safeStroke.size, points: [] });
      socket.to(room.roomId).emit('draw:preview_remove', { id: `${socket.id}-active` });
    });
    socket.on('draw:clear', () => { const { room, userId } = getCtx(); const gs = room?.gameState; if (gs?.type === 'draw-guess' && gs.artistId === userId) { gs.strokes = []; io.to(room.roomId).emit('draw:clear'); io.to(room.roomId).emit('draw:preview', { id: `${socket.id}-active`, color: '#ffffff', size: 1, points: [] }); io.to(room.roomId).emit('draw:preview_remove', { id: `${socket.id}-active` }); } });
    socket.on('draw:undo', () => { const { room, userId } = getCtx(); const gs = room?.gameState; if (gs?.type === 'draw-guess' && gs.artistId === userId) { gs.strokes.pop(); io.to(room.roomId).emit('draw:replace_strokes', gs.strokes); io.to(room.roomId).emit('draw:preview', { id: `${socket.id}-active`, color: '#ffffff', size: 1, points: [] }); io.to(room.roomId).emit('draw:preview_remove', { id: `${socket.id}-active` }); } });
    socket.on('trivia:answer', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitTriviaAnswer(room, userId, int(p.option)); });
    socket.on('ttt:play', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.playTicTacToeCell(room, userId, int(p.index)); });
    socket.on('board:rematch', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.rematchBoardGame(room, userId, p.swap === true); });
    socket.on('impostor:clue', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitImpostorClue(room, userId, p.clue); });
    socket.on('impostor:start_voting', () => { const { room, userId } = getCtx(); if (room?.hostId === userId) rooms.startImpostorVoting(room); });
    socket.on('impostor:vote', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitImpostorVote(room, userId, p.targetId); });
    socket.on('impostor:guess', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitImpostorFinalGuess(room, userId, p.guess); });
    socket.on('reaction:tap', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.tapReaction(room, userId, typeof p.color === 'string' ? p.color : ''); });
    socket.on('code:guess', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitCodeGuess(room, userId, p.colors); });
    socket.on('pixel:guess', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitPixelGuess(room, userId, p.text); });
    socket.on('chain:word', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitChainWord(room, userId, p.text); });
    socket.on('memory:press', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.pressMemoryPad(room, userId, p.pad); });
    socket.on('price:guess', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitPriceGuess(room, userId, p.value); });
    socket.on('treasure:dig', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.digTreasure(room, userId, int(p.index)); });
    socket.on('who:guess', (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitWhoGuess(room, userId, p.text); });
    socket.on('disconnect', () => rooms.leaveRoom(socket));
  });

  if (enableStatic) {
    const clientDist = path.resolve(__dirname, '../client/dist');
    if (fs.existsSync(clientDist)) {
      app.use(express.static(clientDist));
      app.get('*', (req, res, next) => req.path.startsWith('/api/') || req.path.startsWith('/.proxy/') ? next() : res.sendFile(path.join(clientDist, 'index.html')));
    } else app.get('/', (_req, res) => res.send('ZZUE Activity Server running.'));
  }
  return { app, server, io, rooms, leaderboard };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const { server } = createApp();
  const port = Number(process.env.PORT || 3001);
  const host = process.env.HOST || '0.0.0.0';
  server.listen(port, host, () => console.log(`ZZUE Activity Server listening on ${host}:${port} (Socket.IO path /socket.io)`));
}
