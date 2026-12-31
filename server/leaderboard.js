import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FILE = process.env.LEADERBOARD_FILE
  || path.resolve(__dirname, 'data', 'leaderboard.json');
const MAX_REMEMBERED_MATCHES = 500;

// Cumulative leaderboard persisted to a JSON file on the server's disk.
// NOTE: on Render's free tier the filesystem is ephemeral, so this file is
// wiped on redeploy/restart. Persistence is best-effort until a persistent
// disk or external database is attached.
export class Leaderboard {
  constructor(filePath = DEFAULT_FILE) {
    this.filePath = filePath;
    this.entries = new Map(); // userId -> {id,name,avatar,totalPoints,gamesPlayed,wins,updatedAt}
    this.awardedMatchIds = [];
    this.load();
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

  // ranking: [{id, name, avatar, isBot, matchScore}]
  // Returns true if the match was counted, false if it was a duplicate.
  awardMatch(matchId, ranking) {
    if (!matchId || !Array.isArray(ranking)) return false;
    if (this.awardedMatchIds.includes(matchId)) return false;
    const humans = ranking.filter(
      (p) => p && !p.isBot && typeof p.id === 'string' && /^\d{5,25}$/.test(p.id),
    );
    // Anti-farming: solo / bot-only matches never count. Need 2+ real humans.
    if (humans.length < 2) return false;
    const best = Math.max(...humans.map((p) => Number(p.matchScore) || 0));
    for (const p of humans) {
      const points = Math.max(0, Number(p.matchScore) || 0);
      const existing = this.entries.get(p.id) || {
        id: p.id, name: '', avatar: null, totalPoints: 0, gamesPlayed: 0, wins: 0, updatedAt: 0,
      };
      existing.name = String(p.name || existing.name || 'لاعب').slice(0, 24);
      // avatar may arrive as a raw hash or a proxied URL; keep only the hash.
      const hash = typeof p.avatar === 'string'
        ? (p.avatar.match(/(a_)?[a-f0-9]{16,64}/i)?.[0] || null)
        : null;
      if (hash) existing.avatar = hash;
      existing.totalPoints += points;
      existing.gamesPlayed += 1;
      if (best > 0 && points === best) existing.wins += 1;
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
}
