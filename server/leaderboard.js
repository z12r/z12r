import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { neon } from '@neondatabase/serverless';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FILE = process.env.LEADERBOARD_FILE
  || path.resolve(__dirname, 'data', 'leaderboard.json');
const MAX_REMEMBERED_MATCHES = 500;

// Weekly leaderboard: a new season starts every SATURDAY at 00:00
// Asia/Riyadh (week runs Saturday -> Friday). Entries are keyed by
// (week_start, user_id); past weeks are kept forever so previous-week
// champions stay viewable, and the current week simply starts empty.
//
// Persistence modes:
// - DATABASE_URL set (e.g. a free Neon Postgres project): entries and
//   awarded match ids live in Postgres, permanent across redeploys.
// - No DATABASE_URL: JSON file on disk (local dev / tests), same shape.

const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000; // Asia/Riyadh is UTC+3, no DST.
const DAY_MS = 24 * 60 * 60 * 1000;

function formatDateUTC(ms) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Saturday (YYYY-MM-DD, Riyadh calendar) that starts the week containing
// `date`. Saturday 00:00 Riyadh through Friday 23:59 Riyadh.
export function weekStartFor(date = new Date()) {
  const riyadhMs = date.getTime() + RIYADH_OFFSET_MS;
  const riyadh = new Date(riyadhMs);
  const midnightMs = Date.UTC(riyadh.getUTCFullYear(), riyadh.getUTCMonth(), riyadh.getUTCDate());
  const dow = new Date(midnightMs).getUTCDay(); // 0 Sun .. 6 Sat, Riyadh calendar
  const daysSinceSaturday = (dow + 1) % 7; // Sat->0, Sun->1, ... Fri->6
  return formatDateUTC(midnightMs - daysSinceSaturday * DAY_MS);
}

export function shiftWeek(weekStart, weeks) {
  const [y, m, d] = weekStart.split('-').map(Number);
  return formatDateUTC(Date.UTC(y, m - 1, d) + weeks * 7 * DAY_MS);
}

// Instant (ISO) when the given week ends / next week starts:
// next Saturday 00:00 Asia/Riyadh = Friday 21:00 UTC.
export function weekEndIso(weekStart) {
  const next = shiftWeek(weekStart, 1);
  const [y, m, d] = next.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - RIYADH_OFFSET_MS).toISOString();
}

export class Leaderboard {
  // new Leaderboard()            -> DATABASE_URL ? Postgres : default file
  // new Leaderboard(filePath)    -> file mode (tests / local)
  // new Leaderboard(null, {sql}) -> injected SQL client (tests)
  constructor(filePath = null, { databaseUrl = process.env.DATABASE_URL, sql = null } = {}) {
    this.sql = sql || (!filePath && databaseUrl ? neon(databaseUrl) : null);
    this.mode = this.sql ? 'postgres' : 'file';
    this.schemaReady = null;
    this.filePath = filePath || DEFAULT_FILE;
    this.entries = new Map(); // `${weekStart}:${userId}` -> entry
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
          if (e && typeof e.id === 'string') {
            // Pre-weekly entries belong to the current week.
            const weekStart = typeof e.weekStart === 'string' ? e.weekStart : weekStartFor();
            this.entries.set(`${weekStart}:${e.id}`, { ...e, weekStart });
          }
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
      return true;
    } catch (error) {
      console.error('[ZZUE Activity] leaderboard persist:', error.message);
      return false;
    }
  }

  // Shared validation/normalization. Returns null when the match must not
  // count (anti-farming: solo / bot-only matches need 2+ real humans).
  normalizeRanking(ranking) {
    if (!Array.isArray(ranking)) return null;
    const seen = new Set();
    const humans = ranking.filter((p) => {
      if (!p || p.isBot || typeof p.id !== 'string' || !/^\d{5,25}$/.test(p.id)) return false;
      if (seen.has(p.id)) return false; // one human listed twice is not two humans
      seen.add(p.id);
      return true;
    });
    if (humans.length < 2) return null;
    const best = Math.max(...humans.map((p) => Math.floor(Number(p.matchScore) || 0)));
    return humans.map((p) => {
      // Negative match scores (e.g. treasure bombs) do subtract from the
      // weekly total, floored at 0 per entry when applied.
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
  awardMatch(matchId, ranking, now = new Date()) {
    if (this.mode !== 'file') {
      throw new Error('awardMatch is file-mode only; use awardMatchAsync with Postgres');
    }
    if (!matchId) return false;
    if (this.awardedMatchIds.includes(matchId)) return false;
    const players = this.normalizeRanking(ranking);
    if (!players) return false;
    const weekStart = weekStartFor(now);
    for (const p of players) {
      const key = `${weekStart}:${p.id}`;
      const existing = this.entries.get(key) || {
        id: p.id, weekStart, name: '', avatar: null,
        totalPoints: 0, gamesPlayed: 0, wins: 0, updatedAt: 0,
      };
      existing.name = p.name || existing.name;
      if (p.avatar) existing.avatar = p.avatar;
      existing.totalPoints = Math.max(0, existing.totalPoints + p.points);
      existing.gamesPlayed += 1;
      existing.wins += p.win;
      existing.updatedAt = Date.now();
      this.entries.set(key, existing);
    }
    this.awardedMatchIds.push(matchId);
    if (this.awardedMatchIds.length > MAX_REMEMBERED_MATCHES) {
      this.awardedMatchIds = this.awardedMatchIds.slice(-MAX_REMEMBERED_MATCHES);
    }
    if (!this.persist()) throw new Error('Leaderboard file write failed');
    return true;
  }

  top(limit = 20, weekStart = weekStartFor()) {
    return [...this.entries.values()]
      .filter((e) => e.weekStart === weekStart)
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

  weekly(limit = 20, now = new Date()) {
    const weekStart = weekStartFor(now);
    const previousWeekStart = shiftWeek(weekStart, -1);
    return {
      weekStart,
      weekEnd: weekEndIso(weekStart),
      nextReset: weekEndIso(weekStart),
      entries: this.top(limit, weekStart),
      previousWeek: {
        weekStart: previousWeekStart,
        entries: this.top(limit, previousWeekStart),
      },
    };
  }

  async ensureSchema() {
    if (!this.schemaReady) {
      this.schemaReady = (async () => {
        const currentWeek = weekStartFor();
        await this.sql`
          CREATE TABLE IF NOT EXISTS leaderboard_entries (
            week_start date NOT NULL,
            user_id text NOT NULL,
            name text NOT NULL DEFAULT '',
            avatar text,
            points bigint NOT NULL DEFAULT 0,
            games int NOT NULL DEFAULT 0,
            wins int NOT NULL DEFAULT 0,
            updated_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (week_start, user_id)
          )`;
        await this.sql`
          CREATE TABLE IF NOT EXISTS leaderboard_matches (
            match_id text PRIMARY KEY,
            created_at timestamptz NOT NULL DEFAULT now()
          )`;
        // Migration for the pre-weekly schema (user_id-only primary key):
        // add week_start, backfill existing rows into the current week,
        // then swap the primary key to (week_start, user_id). All steps
        // are idempotent so this is safe on every boot.
        await this.sql`
          ALTER TABLE leaderboard_entries
          ADD COLUMN IF NOT EXISTS week_start date`;
        await this.sql`
          UPDATE leaderboard_entries
          SET week_start = ${currentWeek}::date
          WHERE week_start IS NULL`;
        await this.sql`
          ALTER TABLE leaderboard_entries
          ALTER COLUMN week_start SET NOT NULL`;
        await this.sql`
          DO $$
          DECLARE
            pk_name text;
            pk_def text;
          BEGIN
            SELECT conname, pg_get_constraintdef(oid) INTO pk_name, pk_def
            FROM pg_constraint
            WHERE conrelid = 'leaderboard_entries'::regclass AND contype = 'p';
            IF pk_name IS NULL THEN
              ALTER TABLE leaderboard_entries
                ADD PRIMARY KEY (week_start, user_id);
            ELSIF pk_def NOT LIKE '%week_start%' THEN
              EXECUTE format('ALTER TABLE leaderboard_entries DROP CONSTRAINT %I', pk_name);
              ALTER TABLE leaderboard_entries
                ADD PRIMARY KEY (week_start, user_id);
            END IF;
          END $$`;
      })().catch((error) => {
        this.schemaReady = null; // allow retry on next call
        throw error;
      });
    }
    return this.schemaReady;
  }

  // Async award used by the game engine in both modes.
  async awardMatchAsync(matchId, ranking, now = new Date()) {
    if (this.mode === 'file') return this.awardMatch(matchId, ranking, now);
    if (!matchId) return false;
    const players = this.normalizeRanking(ranking);
    if (!players) return false;
    await this.ensureSchema();
    const weekStart = weekStartFor(now);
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
        INSERT INTO leaderboard_entries (week_start, user_id, name, avatar, points, games, wins, updated_at)
        SELECT ${weekStart}::date, i.user_id, i.name, i.avatar, GREATEST(0, i.points), 1, i.win, now()
        FROM incoming i CROSS JOIN claimed
        ON CONFLICT (week_start, user_id) DO UPDATE SET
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

  async topAsync(limit = 20, weekStart = weekStartFor()) {
    if (this.mode === 'file') return this.top(limit, weekStart);
    await this.ensureSchema();
    const rows = await this.sql`
      SELECT user_id, name, avatar, points, games, wins
      FROM leaderboard_entries
      WHERE week_start = ${weekStart}::date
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

  async weeklyAsync(limit = 20, now = new Date()) {
    const weekStart = weekStartFor(now);
    const previousWeekStart = shiftWeek(weekStart, -1);
    const [entries, previousEntries] = await Promise.all([
      this.topAsync(limit, weekStart),
      this.topAsync(limit, previousWeekStart),
    ]);
    return {
      weekStart,
      weekEnd: weekEndIso(weekStart),
      nextReset: weekEndIso(weekStart),
      entries,
      previousWeek: {
        weekStart: previousWeekStart,
        entries: previousEntries,
      },
    };
  }
}
