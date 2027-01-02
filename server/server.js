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
import { DISCOVERY_MEDIA } from './discoveryMedia.js';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env') });
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const int = (value) => Number.isInteger(value) ? value : null;
const DRAW_MAX_POINTS = 2000;
const DRAW_CHUNK_POINTS = 200;
const DRAW_PREVIEW_MAX_POINTS = 200;
const DRAW_MAX_STROKES = 600;
const DRAW_MAX_TOTAL_POINTS = 24000;
const DRAW_MAX_PAYLOAD_BYTES = 96 * 1024;
const DRAW_PREVIEW_LIMIT = 30;
const DRAW_PREVIEW_WINDOW_MS = 1000;
const SAFE_DRAW_COLORS = new Set(['#111827', '#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff']);

export function splitDrawStroke(stroke) {
  if (!stroke || stroke.points.length <= DRAW_CHUNK_POINTS) return [stroke];
  const chunks = [];
  for (let i = 0; i < stroke.points.length; i += DRAW_CHUNK_POINTS - 1) {
    chunks.push({ color: stroke.color, size: stroke.size, points: stroke.points.slice(i, i + DRAW_CHUNK_POINTS) });
    if (i + DRAW_CHUNK_POINTS >= stroke.points.length) break;
  }
  return chunks;
}

export function validateDrawStroke(raw, maxPoints = DRAW_MAX_POINTS) {
  if (!isObject(raw) || !Array.isArray(raw.points) || raw.points.length < 1 || raw.points.length > maxPoints) return null;
  const color = typeof raw.color === 'string' && SAFE_DRAW_COLORS.has(raw.color.toLowerCase()) ? raw.color.toLowerCase() : null;
  const size = raw.size;
  if (!color || typeof size !== 'number' || !Number.isFinite(size) || size < 1 || size > 64) return null;
  const points = raw.points.map((point) => {
    if (!isObject(point) || typeof point.x !== 'number' || typeof point.y !== 'number') return null;
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) return null;
    return { x: Math.round(point.x * 1000) / 1000, y: Math.round(point.y * 1000) / 1000 };
  });
  if (points.some((point) => point === null)) return null;
  const safeStroke = { color, size, points };
  if (raw.delta === true) safeStroke.delta = true;
  if (Buffer.byteLength(JSON.stringify(safeStroke), 'utf8') > DRAW_MAX_PAYLOAD_BYTES) return null;
  return safeStroke;
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, redirect: 'error', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Timeout covers headers AND body: a slow-drip body must not hang a
// request (or hold memory) past the deadline.
export async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, redirect: 'error', signal: controller.signal });
    const data = await response.json().catch(() => null);
    return { response, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function discordUserFromToken(token) {
  if (typeof token !== 'string' || token.length < 10 || token.length > 4096) return null;
  const { response, data: user } = await fetchJsonWithTimeout('https://discord.com/api/users/@me', {
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => ({ response: { ok: false }, data: null }));
  if (!response.ok) return null;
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

// CORS: Discord Activity origins + same-origin/no-origin only.
export function corsOriginAllowed(origin) {
  if (!origin) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    if (protocol !== 'https:' && hostname !== 'localhost' && hostname !== '127.0.0.1') return false;
    // Exact origins only: our own Render service + Discord. The Activity
    // iframe itself runs on <app-id>.discordsays.com (Discord-controlled),
    // so that one suffix is required; no *.discord.com / *.onrender.com.
    const ownHost = (() => {
      try { return new URL(process.env.PUBLIC_ORIGIN || 'https://zzue-activity.onrender.com').hostname; }
      catch { return 'zzue-activity.onrender.com'; }
    })();
    return hostname === 'discord.com'
      || hostname === ownHost
      || hostname.endsWith('.discordsays.com')
      || hostname === 'localhost'
      || hostname === '127.0.0.1';
  } catch { return false; }
}
const corsOptions = {
  origin(origin, cb) { cb(null, corsOriginAllowed(origin)); },
  methods: ['GET', 'POST'],
};

// Simple in-memory HTTP rate limiter (per IP + bucket). Limits are generous
// because Discord Activity traffic may arrive via shared proxy IPs, so many
// real players can share one bucket; per-socket limits do the fine work.
const httpHits = new Map();
export function httpRateLimit(bucket, limit, windowMs) {
  return (req, res, next) => {
    const key = `${bucket}:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
    const now = Date.now();
    const hits = (httpHits.get(key) || []).filter((t) => now - t < windowMs);
    if (hits.length >= limit) return res.status(429).json({ error: 'Too many requests' });
    hits.push(now);
    httpHits.set(key, hits);
    if (httpHits.size > 5000) {
      for (const [k, v] of httpHits) {
        if (!v.some((t) => now - t < windowMs)) httpHits.delete(k);
      }
      if (httpHits.size > 10000) httpHits.clear();
    }
    return next();
  };
}

process.on('unhandledRejection', (e) => console.error('[ZZUE Activity] unhandledRejection:', e?.message));

export function createApp({ enableStatic = true, leaderboard = new Leaderboard() } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    // The Activity must stay embeddable by Discord only.
    res.set('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://cdn.discordapp.com",
      "connect-src 'self' https: wss:",
      "font-src 'self' data:",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors https://discord.com https://*.discord.com https://*.discordsays.com",
    ].join('; '));
    next();
  });
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: corsOptions,
    maxHttpBufferSize: 256 * 1024,
    transports: ['websocket', 'polling'],
    // Keep one canonical URL. Proxies should forward /.proxy/socket.io to /socket.io.
    path: '/socket.io',
  });
  const rooms = new RoomManager(io, leaderboard);

  app.use(cors(corsOptions));
  app.use(express.json({ limit: '32kb' }));
  // JSON body errors (413 etc.) as JSON, no HTML stack pages.
  app.use((err, _req, res, next) => {
    if (err && (err.type === 'entity.too.large' || err instanceof SyntaxError)) {
      return res.status(err.status || 400).json({ error: err.type === 'entity.too.large' ? 'Payload too large' : 'Invalid JSON' });
    }
    return next(err);
  });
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
  // Discovery listing media (Developer Portal links here). Whitelist only:
  // the name is a Map key lookup, never a filesystem path.
  app.get('/discovery/:name', (req, res) => {
    const buffer = DISCOVERY_MEDIA.get(req.params.name);
    if (!buffer) return res.status(404).json({ error: 'Not found' });
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    return res.send(buffer);
  });

  async function handleTokenExchange(req, res) {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const clientId = process.env.DISCORD_CLIENT_ID || process.env.VITE_DISCORD_CLIENT_ID;
      const clientSecret = process.env.DISCORD_CLIENT_SECRET;
      if (!code) return res.status(400).json({ error: 'Missing authorization code' });
      if (!clientId || !clientSecret) return res.status(500).json({ error: 'Discord OAuth is not configured' });
      const { response, data } = await fetchJsonWithTimeout('https://discord.com/api/oauth2/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code }),
      });
      if (!response.ok || typeof data.access_token !== 'string') return res.status(response.status || 400).json({ error: 'Discord token exchange failed' });
      return res.json({ access_token: data.access_token });
    } catch (error) {
      console.error('[ZZUE Activity] token exchange:', error.message);
      return res.status(502).json({ error: 'Discord token exchange unavailable' });
    }
  }
  app.post(['/api/token', '/.proxy/api/token'], httpRateLimit('token', 60, 60000), handleTokenExchange);
  app.get(['/api/leaderboard', '/.proxy/api/leaderboard'], httpRateLimit('leaderboard', 300, 60000), async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const weekly = await leaderboard.weeklyAsync(20);
      return res.json({ ok: true, persistent: leaderboard.persistent, ...weekly });
    } catch (error) {
      console.error('[ZZUE Activity] leaderboard read:', error.message);
      return res.status(502).json({ ok: false, error: 'Leaderboard unavailable', entries: [], previousWeek: { weekStart: null, entries: [] } });
    }
  });

  // Discord's Activity sandbox blocks direct cdn.discordapp.com images,
  // so serve player avatars through our own origin.
  const avatarCache = new Map(); // key -> {at, status, contentType, buffer}
  app.get(['/api/avatar/:userId/:hash', '/.proxy/api/avatar/:userId/:hash'], httpRateLimit('avatar', 600, 60000), async (req, res) => {
    const { userId, hash } = req.params;
    if (!/^\d{5,25}$/.test(userId) || !/^(a_)?[a-f0-9]{16,64}$/i.test(hash)) {
      return res.status(400).json({ error: 'Invalid avatar' });
    }
    const cacheKey = `${userId}/${hash}`;
    const cached = avatarCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 3600000) {
      if (!cached.buffer) return res.status(cached.status).json({ error: 'Avatar not found' });
      res.set('Content-Type', cached.contentType);
      res.set('Cache-Control', 'public, max-age=86400');
      return res.send(cached.buffer);
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      let upstream;
      try {
        upstream = await fetch(`https://cdn.discordapp.com/avatars/${userId}/${hash}.png?size=128`, { redirect: 'error', signal: controller.signal });
        if (!upstream.ok) {
          if (avatarCache.size > 500) avatarCache.clear();
          avatarCache.set(cacheKey, { at: Date.now(), status: upstream.status, buffer: null });
          return res.status(upstream.status).json({ error: 'Avatar not found' });
        }
        const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(contentType)) {
          return res.status(502).json({ error: 'Avatar unavailable' });
        }
        const declared = Number(upstream.headers.get('content-length') || 0);
        if (declared > 512 * 1024) return res.status(502).json({ error: 'Avatar unavailable' });
        // Stream with a hard cap instead of buffering an unbounded body.
        const chunks = [];
        let total = 0;
        for await (const chunk of upstream.body) {
          total += chunk.length;
          if (total > 512 * 1024) { controller.abort(); return res.status(502).json({ error: 'Avatar unavailable' }); }
          chunks.push(chunk);
        }
        const buffer = Buffer.concat(chunks);
        if (avatarCache.size > 500) avatarCache.clear();
        avatarCache.set(cacheKey, { at: Date.now(), status: 200, contentType, buffer });
        res.set('Content-Type', contentType);
        res.set('Cache-Control', 'public, max-age=86400');
        return res.send(buffer);
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      console.error('[ZZUE Activity] avatar proxy:', error.message);
      return res.status(502).json({ error: 'Avatar unavailable' });
    }
  });

  const connByIp = new Map();
  const clientIp = (socket) => {
    const xff = socket.handshake.headers?.['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim().slice(0, 64);
    return socket.handshake.address || 'unknown';
  };
  io.use((socket, next) => {
    if ((io.engine?.clientsCount || 0) >= 2000) return next(new Error('Server full'));
    const ip = clientIp(socket);
    const count = connByIp.get(ip) || 0;
    if (count >= 60) return next(new Error('Too many connections'));
    connByIp.set(ip, count + 1);
    socket.data.clientIp = ip;
    socket.on('disconnect', () => {
      const c = (connByIp.get(ip) || 1) - 1;
      if (c <= 0) connByIp.delete(ip); else connByIp.set(ip, c);
    });
    return next();
  });
  const joinAuthHits = new Map();
  io.on('connection', (socket) => {
    // Unauthenticated sockets must not squat forever.
    const joinDeadline = setTimeout(() => { if (!socket.data.roomId) socket.disconnect(true); }, 45000);
    if (joinDeadline.unref) joinDeadline.unref();
    socket.on('disconnect', () => clearTimeout(joinDeadline));
    // Global packet guard (unknown events included).
    let packetWindowStart = Date.now();
    let packetCount = 0;
    socket.use((_packet, next) => {
      const now = Date.now();
      if (now - packetWindowStart >= 10000) { packetWindowStart = now; packetCount = 0; }
      packetCount += 1;
      if (packetCount > 600) return next(new Error('Too many packets'));
      return next();
    });
    const getCtx = () => {
      const { roomId, userId } = socket.data || {};
      if (!roomId || !rooms.rooms.has(roomId) || typeof userId !== 'string') return {};
      const room = rooms.rooms.get(roomId);
      // A replaced (duplicate) socket must not act as the user anymore.
      if (room.players.get(userId)?.socketId !== socket.id) return {};
      return { room, userId };
    };
    const payload = (value) => isObject(value) ? value : {};
    // Per-socket spam guard for chat/guesses (engine also limits).
    const socketHits = new Map();
    // Every socket event is rate-limited per socket (normal play is far
    // below these caps; bursts that would flood room:state are dropped).
    // One bad handler must never take the whole server (all rooms) down.
    const safeOn = (event, handler) => socket.on(event, (...args) => {
      try {
        const result = handler(...args);
        if (result?.catch) result.catch((error) => console.error(`[ZZUE Activity] ${event}:`, error?.message));
      } catch (error) {
        console.error(`[ZZUE Activity] ${event}:`, error?.message);
        const cb = args[args.length - 1];
        if (typeof cb === 'function') cb({ ok: false, error: 'Server error' });
      }
    });
    const guarded = (event, limit, windowMs, handler) => {
      safeOn(event, (...args) => {
        if (!socketAllow(event, limit, windowMs)) {
          const cb = args[args.length - 1];
          if (typeof cb === 'function') cb({ ok: false, error: 'Too many requests' });
          return;
        }
        return handler(...args);
      });
    };
    const socketAllow = (action, limit, windowMs) => {
      const now = Date.now();
      const hits = (socketHits.get(action) || []).filter((t) => now - t < windowMs);
      if (hits.length >= limit) { socketHits.set(action, hits); return false; }
      hits.push(now);
      socketHits.set(action, hits);
      return true;
    };

    guarded('room:join', 10, 60000, async (raw, cb) => {
      // Auth attempts hit Discord /users/@me; cap per IP across sockets
      // (generous because Activity traffic shares proxy IPs).
      const ip = socket.data.clientIp || socket.handshake.address || 'unknown';
      const nowMs = Date.now();
      const hits = (joinAuthHits.get(ip) || []).filter((t) => nowMs - t < 60000);
      if (hits.length >= 120) return typeof cb === 'function' && cb({ ok: false, error: 'Too many join attempts' });
      hits.push(nowMs);
      joinAuthHits.set(ip, hits);
      if (joinAuthHits.size > 5000) {
        for (const [k, v] of joinAuthHits) if (!v.some((t) => nowMs - t < 60000)) joinAuthHits.delete(k);
      }
      const input = payload(raw);
      const user = await authenticateJoin(socket, input).catch(() => null);
      // Disconnected while Discord auth was in flight: joining now would
      // create a connected ghost host that freezes the room forever.
      if (!socket.connected) return;
      if (!user) return typeof cb === 'function' && cb({ ok: false, error: 'Discord authentication required' });
      if (socket.data.roomId) rooms.leaveRoom(socket, { immediate: true });
      const result = rooms.joinRoom(socket, { roomId: input.roomId, user });
      if (typeof cb === 'function') cb(result.error ? { ok: false, error: result.error } : { ok: true, roomId: result.room.roomId, userId: result.player.id });
    });
    guarded('room:select_game', 20, 10000, (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.selectGame(room, userId, typeof p.gameId === 'string' ? p.gameId : ''); });
    guarded('room:update_settings', 30, 10000, (raw) => { const { room, userId } = getCtx(); if (room) rooms.updateSettings(room, userId, raw); });
    guarded('room:toggle_ready', 20, 10000, () => { const { room, userId } = getCtx(); if (room) rooms.toggleReady(room, userId); });
    guarded('room:toggle_spectator', 20, 10000, () => { const { room, userId } = getCtx(); if (room) rooms.toggleSpectator(room, userId); });
    guarded('room:add_bot', 10, 10000, () => { const { room, userId } = getCtx(); if (room) rooms.addDemoBot(room, userId); });
    guarded('room:remove_bots', 10, 10000, () => { const { room, userId } = getCtx(); if (room) rooms.removeBots(room, userId); });
    guarded('room:kick', 10, 10000, (raw, cb) => {
      const { room, userId } = getCtx();
      const p = payload(raw);
      const result = room ? rooms.kickPlayer(room, userId, typeof p.targetId === 'string' ? p.targetId : '') : { ok: false, error: 'Not in a room' };
      if (typeof cb === 'function') cb(result);
    });
    guarded('room:promote_host', 10, 10000, (raw, cb) => {
      const { room, userId } = getCtx();
      const p = payload(raw);
      const result = room ? rooms.promoteHost(room, userId, typeof p.targetId === 'string' ? p.targetId : '') : { ok: false, error: 'Not in a room' };
      if (typeof cb === 'function') cb(result);
    });
    guarded('room:set_team_mode', 20, 10000, (raw, cb) => {
      const { room, userId } = getCtx();
      const p = payload(raw);
      const result = room ? rooms.setTeamMode(room, userId, p.enabled === true) : { ok: false, error: 'Not in a room' };
      if (typeof cb === 'function') cb(result);
    });
    guarded('room:assign_team', 30, 10000, (raw, cb) => {
      const { room, userId } = getCtx();
      const p = payload(raw);
      const result = room ? rooms.assignTeam(room, userId, typeof p.targetId === 'string' ? p.targetId : '', typeof p.team === 'string' ? p.team : null) : { ok: false, error: 'Not in a room' };
      if (typeof cb === 'function') cb(result);
    });
    guarded('room:shuffle_teams', 20, 10000, (_raw, cb) => {
      const { room, userId } = getCtx();
      const result = room ? rooms.shuffleTeams(room, userId) : { ok: false, error: 'Not in a room' };
      if (typeof cb === 'function') cb(result);
    });
    guarded('room:start_game', 10, 10000, (_raw, cb) => { const { room, userId } = getCtx(); if (room) { const result = rooms.startGame(room, userId); if (typeof cb === 'function') cb(result); } });
    guarded('room:back_to_lobby', 10, 10000, () => { const { room, userId } = getCtx(); if (room) rooms.backToLobby(room, userId); });
    safeOn('room:chat', (raw) => { if (!socketAllow('room:chat', 10, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.handleChat(room, userId, p.text); });
    guarded('draw:choose_word', 10, 10000, (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.chooseDrawWord(room, userId, int(p.index)); });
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
    safeOn('draw:preview', (raw) => {
      if (!previewAllowed()) return; // silent: no error amplification
      const { room } = getCtx();
      if (!isActiveArtist()) return;
      const stroke = validateDrawStroke(raw, DRAW_PREVIEW_MAX_POINTS);
      if (!stroke) return rejectDraw('invalid_stroke');
      socket.to(room.roomId).emit('draw:preview', { ...stroke, id: `${socket.id}-active` });
    });
    safeOn('draw:stroke', (raw) => {
      if (!socketAllow('draw:stroke', 240, 10000)) return rejectDraw('stroke_rate_limited');
      const { room, userId } = getCtx(); const gs = room?.gameState;
      if (!gs || gs.type !== 'draw-guess' || gs.subPhase !== 'drawing' || gs.artistId !== userId) return rejectDraw('not_active_artist');
      const safeStroke = validateDrawStroke(raw);
      if (!safeStroke) return rejectDraw('invalid_stroke');
      const chunks = splitDrawStroke(safeStroke);
      for (const chunk of chunks) {
        gs.strokes.push(chunk);
        socket.to(room.roomId).emit('draw:stroke', chunk);
      }
      if (gs.strokes.length > DRAW_MAX_STROKES) gs.strokes = gs.strokes.slice(-DRAW_MAX_STROKES);
      let totalPoints = gs.strokes.reduce((sum, st) => sum + (st.points?.length || 0), 0);
      while (totalPoints > DRAW_MAX_TOTAL_POINTS && gs.strokes.length) {
        totalPoints -= gs.strokes[0].points?.length || 0;
        gs.strokes.shift();
      }
      socket.to(room.roomId).emit('draw:preview', { id: `${socket.id}-active`, color: safeStroke.color, size: safeStroke.size, points: [] });
      socket.to(room.roomId).emit('draw:preview_remove', { id: `${socket.id}-active` });
    });
    guarded('draw:clear', 30, 10000, () => { const { room, userId } = getCtx(); const gs = room?.gameState; if (gs?.type === 'draw-guess' && gs.artistId === userId) { gs.strokes = []; io.to(room.roomId).emit('draw:clear'); io.to(room.roomId).emit('draw:preview', { id: `${socket.id}-active`, color: '#ffffff', size: 1, points: [] }); io.to(room.roomId).emit('draw:preview_remove', { id: `${socket.id}-active` }); } });
    guarded('draw:undo', 30, 10000, () => { const { room, userId } = getCtx(); const gs = room?.gameState; if (gs?.type === 'draw-guess' && gs.artistId === userId) { gs.strokes.pop(); io.to(room.roomId).emit('draw:replace_strokes', gs.strokes); io.to(room.roomId).emit('draw:preview', { id: `${socket.id}-active`, color: '#ffffff', size: 1, points: [] }); io.to(room.roomId).emit('draw:preview_remove', { id: `${socket.id}-active` }); } });
    guarded('trivia:answer', 20, 10000, (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitTriviaAnswer(room, userId, int(p.option)); });
    guarded('ttt:play', 60, 10000, (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.playTicTacToeCell(room, userId, int(p.index)); });
    guarded('board:rematch', 10, 10000, (raw, cb) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) { const result = rooms.rematchBoardGame(room, userId, p.swap === true); if (typeof cb === 'function') cb(result); } });
    guarded('impostor:clue', 20, 10000, (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitImpostorClue(room, userId, p.clue); });
    guarded('impostor:start_voting', 10, 10000, () => { const { room, userId } = getCtx(); if (room?.hostId === userId && rooms.canPlay(room, userId)) rooms.startImpostorVoting(room); });
    guarded('impostor:vote', 20, 10000, (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitImpostorVote(room, userId, p.targetId); });
    guarded('impostor:guess', 20, 10000, (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitImpostorFinalGuess(room, userId, p.guess); });
    guarded('reaction:tap', 60, 10000, (raw) => { const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.tapReaction(room, userId, typeof p.color === 'string' ? p.color : ''); });
    safeOn('code:guess', (raw) => { if (!socketAllow('code:guess', 10, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitCodeGuess(room, userId, p.colors); });
    safeOn('pixel:guess', (raw) => { if (!socketAllow('pixel:guess', 10, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitPixelGuess(room, userId, p.text); });
    safeOn('chain:word', (raw) => { if (!socketAllow('chain:word', 20, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitChainWord(room, userId, p.text); });
    safeOn('memory:press', (raw) => { if (!socketAllow('memory:press', 30, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.pressMemoryPad(room, userId, p.pad); });
    safeOn('price:guess', (raw) => { if (!socketAllow('price:guess', 5, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitPriceGuess(room, userId, p.value); });
    safeOn('treasure:dig', (raw) => { if (!socketAllow('treasure:dig', 20, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.digTreasure(room, userId, int(p.index)); });
    safeOn('cards:flip', (raw) => { if (!socketAllow('cards:flip', 60, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.flipCard(room, userId, int(p.index)); });
    safeOn('cards:mark', (raw) => { if (!socketAllow('cards:mark', 60, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.markCard(room, userId, p.index === null ? null : int(p.index)); });
    safeOn('who:guess', (raw) => { if (!socketAllow('who:guess', 10, 10000)) return; const { room, userId } = getCtx(); const p = payload(raw); if (room) rooms.submitWhoGuess(room, userId, p.text); });
    safeOn('disconnect', () => rooms.leaveRoom(socket));
  });

  if (enableStatic) {
    const clientDist = path.resolve(__dirname, '../client/dist');
    if (fs.existsSync(clientDist)) {
      app.use(express.static(clientDist, {
        setHeaders(res, filePath) {
          // Hashed assets never change: cache hard. index.html revalidates.
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.set('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.set('Cache-Control', 'no-cache');
          }
        },
      }));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/') || req.path.startsWith('/.proxy/')) return next();
        // File-like paths (/.env, /.git/config, *.map) are 404, not the SPA.
        if (/\.[a-z0-9]+$/i.test(req.path) || req.path.split('/').some((seg) => seg.startsWith('.'))) {
          return res.status(404).json({ error: 'Not found' });
        }
        return res.sendFile(path.join(clientDist, 'index.html'));
      });
    } else app.get('/', (_req, res) => res.send('ZZUE Activity Server running.'));
  }
  return { app, server, io, rooms, leaderboard };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const { server } = createApp();
  const port = Number(process.env.PORT || 3001);
  const host = process.env.HOST || '0.0.0.0';
  server.listen(port, host, () => console.log(`ZZUE Activity Server listening on ${host}:${port} (Socket.IO path /socket.io)`));
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 5000).unref();
    });
  }
}
