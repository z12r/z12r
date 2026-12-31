import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { neon } from '@neondatabase/serverless';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FILE = process.env.LEADERBOARD_FILE
  || path.resolve(__dirname, 'data', 'leaderboard.json');
const MAX_REMEMBERED_MATCHES = 500;

// Cumulative leaderboard.
//
// Persistence modes:
// - DATABASE_URL set (e.g. a free Neon Postgres project): entries and
//   awarded match ids live in Postgres, so the leaderboard is truly
//   permanent across Render redeploys/restarts.
// - No DATABASE_URL: JSON file on disk (local dev / tests). On Render's
//   free tier that file is ephemeral and resets on redeploy/restart.
export class Leaderboard {
  // new Leaderboard()            -> DATABASE_URL ? Postgres : default file
  // new Leaderboard(filePath)    -> file mode (tests / local)
  // new Leaderboard(null, {sql}) -> injected SQL client (tests)
  constructor(filePath = null, { databaseUrl = process.env.DATABASE_URL, sql = null } = {}) {
    this.sql = sql || (!filePath && databaseUrl ? neon(databaseUrl) : null);
    this.mode = this.sql ? 'postgres' : 'file';
    this.schemaReady = null;
    this.filePath = filePath || DEFAULT_FILE;
    this.entries = new Map(); // userId -> {id,name,avatar,totalPoints,gamesPlayed,wins,updatedAt}
    this.awardedMatchIds = [];
    if (this.mode === 'file') this.load();
  }

  get persistent() {
    return this.mode === 'postgres';
  }

  load() {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const data = JSON.parse(raw);
      if (Array.isArray(data.entries)) {
        for (const e of data.entries) {
          if (e && typeof e.id === 'string') this.entries.set(e.id, e);
        }
      }
      if (Array.isArray(data.awardedMatchIds)) {
        this.awardedMatchIds = data.awardedMatchIds.filter((x) => typeof x === 'string');
      }
    } catch {
      // Missing or corrupt file: start empty.
    }
  }

  persist() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const payload = JSON.stringify({
        entries: [...this.entries.values()],
        awardedMatchIds: this.awardedMatchIds.slice(-MAX_REMEMBERED_MATCHES),
      });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, payload);
      fs.renameSync(tmp, this.filePath);
    } catch (error) {
      console.error('[ZZUE Activity] leaderboard persist:', error.message);
    }
  }

  // Shared validation/normalization. Returns null when the match must not
  // count (anti-farming: solo / bot-only matches need 2+ real humans).
  normalizeRanking(ranking) {
    if (!Array.isArray(ranking)) return null;
    const humans = ranking.filter(
      (p) => p && !p.isBot && typeof p.id === 'string' && /^\d{5,25}$/.test(p.id),
    );
    if (humans.length < 2) return null;
    const best = Math.max(...humans.map((p) => Number(p.matchScore) || 0));
    return humans.map((p) => {
      // Negative match scores (e.g. treasure bombs) do subtract from the
      // cumulative total, floored at 0 per entry when applied.
      const points = Math.floor(Number(p.matchScore) || 0);
      const hash = typeof p.avatar === 'string'
        ? (p.avatar.match(/(a_)?[a-f0-9]{16,64}/i)?.[0] || null)
        : null;
      return {
        id: p.id,
        name: String(p.name || 'لاعب').slice(0, 24),
        avatar: hash,
        points,
        win: best > 0 && points === best ? 1 : 0,
      };
    });
  }

  // ranking: [{id, name, avatar, isBot, matchScore}]
  // Returns true if the match was counted, false if duplicate / not counted.
  // Synchronous file-mode award (kept for tests and local dev).
  awardMatch(matchId, ranking) {
    if (this.mode !== 'file') {
      throw new Error('awardMatch is file-mode only; use awardMatchAsync with Postgres');
    }
    if (!matchId) return false;
    if (this.awardedMatchIds.includes(matchId)) return false;
    const players = this.normalizeRanking(ranking);
    if (!players) return false;
    for (const p of players) {
      const existing = this.entries.get(p.id) || {
        id: p.id, name: '', avatar: null, totalPoints: 0, gamesPlayed: 0, wins: 0, updatedAt: 0,
      };
      existing.name = p.name || existing.name;
      if (p.avatar) existing.avatar = p.avatar;
      existing.totalPoints = Math.max(0, existing.totalPoints + p.points);
      existing.gamesPlayed += 1;
      existing.wins += p.win;
      existing.updatedAt = Date.now();
      this.entries.set(p.id, existing);
    }
    this.awardedMatchIds.push(matchId);
    if (this.awardedMatchIds.length > MAX_REMEMBERED_MATCHES) {
      this.awardedMatchIds = this.awardedMatchIds.slice(-MAX_REMEMBERED_MATCHES);
    }
    this.persist();
    return true;
  }

  top(limit = 20) {
    return [...this.entries.values()]
      .sort((a, b) => b.totalPoints - a.totalPoints || b.wins - a.wins || a.updatedAt - b.updatedAt)
      .slice(0, limit)
      .map((e) => ({
        id: e.id,
        name: e.name,
        avatar: e.avatar || null,
        totalPoints: e.totalPoints,
        gamesPlayed: e.gamesPlayed,
        wins: e.wins,
      }));
  }

  async ensureSchema() {
    if (!this.schemaReady) {
      this.schemaReady = (async () => {
        await this.sql`
          CREATE TABLE IF NOT EXISTS leaderboard_entries (
            user_id text PRIMARY KEY,
            name text NOT NULL DEFAULT '',
            avatar text,
            points bigint NOT NULL DEFAULT 0,
            games int NOT NULL DEFAULT 0,
            wins int NOT NULL DEFAULT 0,
            updated_at timestamptz NOT NULL DEFAULT now()
          )`;
        await this.sql`
          CREATE TABLE IF NOT EXISTS leaderboard_matches (
            match_id text PRIMARY KEY,
            created_at timestamptz NOT NULL DEFAULT now()
          )`;
      })().catch((error) => {
        this.schemaReady = null; // allow retry on next call
        throw error;
      });
    }
    return this.schemaReady;
  }

  // Async award used by the game engine in both modes.
  async awardMatchAsync(matchId, ranking) {
    if (this.mode === 'file') return this.awardMatch(matchId, ranking);
    if (!matchId) return false;
    const players = this.normalizeRanking(ranking);
    if (!players) return false;
    await this.ensureSchema();
    // Atomic award: claim + all upserts run as ONE SQL statement, so a
    // failure cannot leave a claimed match with partially-written points.
    // If the match was already claimed, the CTE yields no rows and nothing
    // is written. Points floor at 0 per entry.
    const values = players.map((p) => [p.id, p.name, p.avatar, p.points, p.win]);
    const rows = await this.sql`
      WITH claimed AS (
        INSERT INTO leaderboard_matches (match_id) VALUES (${matchId})
        ON CONFLICT (match_id) DO NOTHING
        RETURNING match_id
      ), incoming(user_id, name, avatar, points, win) AS (
        SELECT * FROM unnest(
          ${values.map((v) => v[0])}::text[],
          ${values.map((v) => v[1])}::text[],
          ${values.map((v) => v[2])}::text[],
          ${values.map((v) => v[3])}::bigint[],
          ${values.map((v) => v[4])}::int[]
        )
      ), upserted AS (
        INSERT INTO leaderboard_entries (user_id, name, avatar, points, games, wins, updated_at)
        SELECT i.user_id, i.name, i.avatar, GREATEST(0, i.points), 1, i.win, now()
        FROM incoming i CROSS JOIN claimed
        ON CONFLICT (user_id) DO UPDATE SET
          name = EXCLUDED.name,
          avatar = COALESCE(EXCLUDED.avatar, leaderboard_entries.avatar),
          points = GREATEST(0, leaderboard_entries.points + (SELECT i2.points FROM incoming i2 WHERE i2.user_id = leaderboard_entries.user_id)),
          games = leaderboard_entries.games + 1,
          wins = leaderboard_entries.wins + EXCLUDED.wins,
          updated_at = now()
        RETURNING user_id
      )
      SELECT count(*)::int AS awarded FROM upserted`;
    return Number(rows?.[0]?.awarded || 0) > 0;
  }

  async topAsync(limit = 20) {
    if (this.mode === 'file') return this.top(limit);
    await this.ensureSchema();
    const rows = await this.sql`
      SELECT user_id, name, avatar, points, games, wins
      FROM leaderboard_entries
      ORDER BY points DESC, wins DESC, updated_at ASC
      LIMIT ${limit}`;
    return rows.map((r) => ({
      id: r.user_id,
      name: r.name,
      avatar: r.avatar || null,
      totalPoints: Number(r.points) || 0,
      gamesPlayed: Number(r.games) || 0,
      wins: Number(r.wins) || 0,
    }));
  }
}
