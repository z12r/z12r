import {
  GAMES_CATALOG,
  DRAW_WORDS,
  IMPOSTOR_WORDS,
  TRIVIA_QUESTIONS,
  PIXEL_SCENES,
  PIXEL_MODIFIERS,
  PRICE_PRODUCTS,
  WHO_AM_I,
  WORD_CHAIN_STARTERS,
  ROUND_LIMITS,
  GUESS_ALIASES,
  normalizeGuess,
} from './gameData.js';
import { QUIZ_QUESTION_BANKS } from './quizQuestions.js';

const QUIZ_BANK_BY_GAME = {
  'trivia-clash': 'mixed',
};

const REACTION_COLORS = [
  { id: 'green', hex: '#22c55e', ar: 'الأخضر', en: 'green' },
  { id: 'blue', hex: '#3b82f6', ar: 'الأزرق', en: 'blue' },
  { id: 'amber', hex: '#f59e0b', ar: 'الأصفر', en: 'yellow' },
  { id: 'red', hex: '#ef4444', ar: 'الأحمر', en: 'red' },
  { id: 'pink', hex: '#ec4899', ar: 'الوردي', en: 'pink' },
  { id: 'purple', hex: '#a855f7', ar: 'البنفسجي', en: 'purple' },
];

const CODE_COLORS = [
  { id: 'red', hex: '#ef4444', ar: 'أحمر', en: 'Red' },
  { id: 'blue', hex: '#3b82f6', ar: 'أزرق', en: 'Blue' },
  { id: 'green', hex: '#22c55e', ar: 'أخضر', en: 'Green' },
  { id: 'yellow', hex: '#eab308', ar: 'أصفر', en: 'Yellow' },
  { id: 'purple', hex: '#a855f7', ar: 'بنفسجي', en: 'Purple' },
  { id: 'orange', hex: '#f97316', ar: 'برتقالي', en: 'Orange' },
  { id: 'pink', hex: '#ec4899', ar: 'وردي', en: 'Pink' },
  { id: 'cyan', hex: '#06b6d4', ar: 'سماوي', en: 'Cyan' },
];

// ---- طابق الكروت (Baloot memory pairs) ----
// Baloot deck: 8 ranks x 4 suits = 32 unique cards. ALL backs identical.
// Match = same rank + suit only. Counts above 64 reuse identities, so an
// identity may appear 4 times; every identity count is always even (2 or 4),
// so any two identical cards match and the board always fully clears.
export const CARD_RANKS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7'];
export const CARD_SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
export const CARD_COUNT_MIN = 8;
export const CARD_COUNT_MAX = 100;
export const CARD_COUNT_PRESETS = [20, 32, 50, 100];
// Match-time limit for طابق الكروت ONLY (host-chosen in setup).
// 0 = no limit (default, original behaviour). Presets are minutes in the
// UI; the server stores seconds and accepts a custom 1s..30min so the
// limit is always sane whatever a client sends.
export const CARD_TIME_PRESETS_SECONDS = [0, 60, 120, 180, 300, 600];
export const CARD_TIME_MAX_SECONDS = 1800;
export function normalizeCardTimeSeconds(value) {
  if (value === null || value === undefined || value === '') return 0;
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(CARD_TIME_MAX_SECONDS, n);
}

// Card count is ALWAYS an exact number of pairs: clamp to 8..100 and round
// an odd request up to the next even number (99 -> 100). Invalid -> 32.
export function normalizeCardCount(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return 32;
  const clamped = Math.min(CARD_COUNT_MAX, Math.max(CARD_COUNT_MIN, n));
  return clamped % 2 === 0 ? clamped : Math.min(CARD_COUNT_MAX, clamped + 1);
}

// Build the unshuffled deck: exactly two copies of each pair identity.
export function buildCardMatchDeck(count) {
  const total = normalizeCardCount(count);
  const cards = [];
  for (let pair = 0; pair < total / 2; pair += 1) {
    const within = pair % 32;
    const identity = {
      rank: CARD_RANKS[Math.floor(within / 4)],
      suit: CARD_SUITS[within % 4],
    };
    cards.push({ ...identity }, { ...identity });
  }
  return cards;
}
export const cardIdentityKey = (card) => `${card.rank}|${card.suit}`;

const AVATAR_COLORS = [
  '#5865F2', '#EB459E', '#FEE75C', '#57F287',
  '#ED4245', '#00B0F4', '#F59E0B', '#A855F7',
];

function shuffleWith(arr, rand) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function shuffle(arr) {
  return shuffleWith(arr, Math.random);
}
// Word-chain dictionary: every Arabic word that appears in our own content
// banks (quiz questions/options, draw words, scenes, starters...). Large
// enough for real words, rejects invented nonsense like «هلمة».
const ARABIC_DICTIONARY = (() => {
  const words = new Set();
  const addText = (text) => {
    for (const token of String(text || '').split(/[^\p{L}]+/u)) {
      const norm = normalizeGuess(token);
      if (norm.length >= 2 && /^[\u0600-\u06FF]+$/.test(norm)) words.add(norm);
    }
  };
  for (const bank of Object.values(QUIZ_QUESTION_BANKS)) {
    for (const q of bank) { addText(q.qAr); addText(q.catAr); (q.optionsAr || []).forEach(addText); }
  }
  TRIVIA_QUESTIONS.forEach((q) => { addText(q.qAr); (q.optionsAr || []).forEach(addText); });
  DRAW_WORDS.forEach((w) => { addText(w.ar); addText(w.catAr); });
  IMPOSTOR_WORDS.forEach((w) => { addText(w.wordAr); addText(w.catAr); });
  PIXEL_SCENES.forEach((w) => addText(w.ar));
  PRICE_PRODUCTS.forEach((w) => addText(w.ar));
  WHO_AM_I.forEach((w) => { addText(w.ar); w.cluesAr.forEach(addText); });
  WORD_CHAIN_STARTERS.forEach(addText);
  // Common everyday Arabic words the content banks may miss, so real words
  // are not rejected by the word-chain dictionary.
  const COMMON = 'خباز نجار حداد سباك كهربائي مزارع صياد جزار حلاق خياط رسام كاتب شاعر مغني ممثل مخرج صحفي محامي قاضي شرطي جندي ضابط سائق طيار بحار عالم باحث مخترع ممرض صيدلي بيطري محاسب مدير موظف عامل فلاح راعي تاجر بائع مشتري زبون ضيف جار قريب غريب بيت باب نافذة شارع مدينة قرية جبل نهر بحر شمس قمر نجم سماء أرض ماء نار هواء شجرة زهرة وردة تفاح موز عنب برتقال خبز أرز لحم سمك دجاج بيض حليب جبن سكر ملح قهوة شاي عصير كتاب قلم ورقة دفتر مدرسة جامعة معلم طالب طبيب مهندس سيارة قطار طائرة سفينة دراجة هاتف حاسوب تلفاز ساعة مفتاح حقيبة حذاء قميص فستان قبعة نظارة كرسي طاولة سرير مرآة مصباح صابون منشفة فرشاة معجون كلب قطة حصان جمل أسد نمر فيل زرافة قرد أرنب ثعلب ذئب دب بطريق بومة صقر حمامة فراشة نحلة نملة عنكبوت سلحفاة ضفدع ثعبان تمساح قرش حوت أخطبوط سرطان رجل امرأة طفل صديق أخ أخت أب أم جد جدة ابن ابنة عائلة حب سلام فرح حزن خوف أمل حلم وقت يوم ليل صباح مساء سنة شهر أسبوع ساعة دقيقة ثانية صيف شتاء ربيع خريف مطر ثلج رياح سحاب برق رعد قوس لون أحمر أزرق أخضر أصفر أسود أبيض وردي بنفسجي برتقالي بني رمادي ذهبي فضي كبير صغير طويل قصير سريع بطيء قوي ضعيف جميل قبيح سعيد حزين ذكي غبي نشيط كسول غني فقير جديد قديم نظيف وسخ حار بارد لذيذ حلو مر حامض مالح كرة لعبة أغنية موسيقى رقص رسم صورة فيلم قصة رواية شعر مسرح سينما حديقة ملعب سوق متجر مطعم فندق مستشفى صيدلية مكتبة متحف جسر طريق نفق برج قلعة قصر مسجد كنيسة معبد هرم صحراء غابة جزيرة شاطئ ميناء مطار محطة مكتب شركة بنك مصنع مزرعة حقل بستان وادي كهف شلال بحيرة بركة بئر سد خيمة نار حطب حجر رمل تراب طين حديد ذهب فضة نحاس زجاج خشب بلاستيك قماش جلد صوف قطن حرير ورق حبر طباشير مسطرة مقص سكين ملعقة شوكة صحن كوب إبريق قدر مقلاة فرن ثلاجة غسالة مروحة مكيف مدفأة تلفون راديو كاميرا سماعة شاحن بطارية مصعد درج سقف جدار أرضية غرفة مطبخ حمام صالة شرفة حديقة سياج بوابة جرس قفل سلسلة حبل خيط إبرة زر جيب محفظة نقود بطاقة جواز تذكرة خريطة بوصلة منظار عدسة مرآة مشط عطر كريم شامبو هدية هدايا لعبة ألعاب صديقة أصدقاء عائلة منزل غرفة نوم مطبخ حمام حديقة سيارة دراجة طائرة قطار سفينة هاتف كمبيوتر تلفزيون ثلاجة غسالة مكيف مروحة مصباح كرسي طاولة سرير خزانة مرآة ساعة نظارة حذاء قميص بنطلون فستان قبعة حقيبة محفظة مفتاح باب نافذة جدار سقف أرض شارع مدينة قرية جسر نفق برج قلعة مسجد مدرسة جامعة مستشفى صيدلية مكتبة متحف حديقة ملعب سوق مطعم فندق بنك شركة مكتب مطار محطة ميناء شاطئ جزيرة غابة صحراء جبل نهر بحر بحيرة شلال كهف وادي حقل مزرعة بستان';
  COMMON.split(' ').forEach(addText);
  return words;
})();

export function isDictionaryWord(word) {
  const norm = normalizeGuess(word);
  if (norm.length < 2) return false;
  if (/^(.)\1+$/.test(norm)) return false; // same letter repeated
  return ARABIC_DICTIONARY.has(norm);
}

// Guess matching with synonyms/aliases.
export function guessMatches(text, ar, en) {
  const norm = normalizeGuess(text);
  if (!norm) return false;
  const squashed = norm.replace(/\s+/g, '');
  const eq = (c) => { const s = normalizeGuess(c); return norm === s || squashed === s.replace(/\s+/g, ''); };
  if (eq(ar) || eq(en)) return true;
  const aliases = GUESS_ALIASES[ar] || [];
  return aliases.some(eq);
}

// True when a sentence CONTAINS the secret (exact match alone let
// "الكلمة هي قارب يا جماعة" leak the draw word into chat). Normalized
// substring with a minimum length so tiny secrets do not false-positive
// inside unrelated words.
export function textContainsSecret(text, ar, en) {
  const norm = normalizeGuess(text);
  if (!norm) return false;
  const candidates = [ar, en, ...(GUESS_ALIASES[ar] || [])];
  const squashed = norm.replace(/\s+/g, '');
  const tokens = norm.split(' ');
  return candidates.some((c) => {
    const secret = normalizeGuess(c);
    if (!secret) return false;
    if (norm === secret || tokens.includes(secret)) return true;
    const sq = secret.replace(/\s+/g, '');
    return sq.length >= 3 && squashed.includes(sq);
  });
}

// Team mode (وضع التيمات): cooperative «جديد ✨» games can be played
// blue vs red. Bots can be teammates; spectators sit out unassigned.
export const TEAM_GAMES = new Set([
  'code-breaker', 'pixel-reveal', 'word-chain', 'memory-sequence',
  'guess-price', 'who-am-i', 'hidden-treasure', 'card-match',
]);
export const TEAM_IDS = ['blue', 'red'];

export const DISCONNECT_GRACE_MS = 45000;
export const HOST_TRANSFER_MS = 10000;
// Anti-farm: the same participant set can only add leaderboard points once
// per cooldown window, so looping short matches cannot farm the board.
export const LEADERBOARD_AWARD_COOLDOWN_MS = 30000;
// A natural match that actually took this long is legit play, not farming:
// it always counts, even inside the cooldown window (quick rematches).
export const LEADERBOARD_MIN_MATCH_MS = 15000;
// Memory-sequence win cap (complete this length to finish the match).
export const MEMORY_SEQUENCE_MAX = 15;

export class RoomManager {
  constructor(io, leaderboard = null, options = {}) {
    this.io = io;
    this.rooms = new Map();
    this.leaderboard = leaderboard;
    this.awardCooldowns = new Map(); // userId -> last award ts (all rooms; per-user stops partner rotation farming)
    this.random = typeof options.random === 'function' ? options.random : null;
  }

  newMatchId(room) {
    room.currentMatchId = `${room.roomId}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    room.matchAwarded = false;
    room.leaderboardNotice = null;
    return room.currentMatchId;
  }

  // Add a finished match to the persistent leaderboard exactly once.
  async awardLeaderboard(room, ranking) {
    if (!this.leaderboard || room.matchAwarded) return false;
    // Only matches that reach the natural results phase count; a host
    // aborting back to the lobby mid-match never awards points.
    if (room.phase !== 'results' && room.gameState?.type !== 'tic-tac-toe') return false;
    const humanIds = ranking.filter((r) => !r.isBot).map((r) => r.id);
    const key = [...humanIds].sort().join(',');
    const now = Date.now();
    const matchMs = room.matchStartedAt ? now - room.matchStartedAt : 0;
    const legitDuration = matchMs >= LEADERBOARD_MIN_MATCH_MS;
    // Per-user cooldown: rotating a third partner (A+B then A+C) must not
    // reset the anti-farm window for A.
    const lastAwardAt = Math.max(0, ...humanIds.map((id) => this.awardCooldowns.get(id) || 0));
    if (!legitDuration && now - lastAwardAt < LEADERBOARD_AWARD_COOLDOWN_MS) {
      room.matchAwarded = true;
      room.leaderboardNotice = { code: 'cooldown', at: now };
      if (room.lastResults) room.lastResults.leaderboardNotice = room.leaderboardNotice;
      return false;
    }
    const matchId = room.currentMatchId || this.newMatchId(room);
    // Reserve the cooldown synchronously so a second short match finishing
    // during a slow DB write cannot also slip through the window.
    if (!legitDuration) for (const id of humanIds) this.awardCooldowns.set(id, now);
    // Retry transient DB failures; only mark awarded/cooldown AFTER a
    // successful write (idempotent via the match table, so retries safe).
    const delays = [0, 500, 1500];
    let lastError = null;
    for (const delay of delays) {
      if (delay) await new Promise((r) => { const t = setTimeout(r, delay); if (t.unref) t.unref(); });
      try {
        const counted = await this.leaderboard.awardMatchAsync(matchId, ranking);
        // A new match may have started while the DB write was in flight;
        // never flag ITS room state as awarded (that ate its points).
        if (room.currentMatchId === matchId) {
          room.matchAwarded = true;
          if (counted) room.leaderboardNotice = null;
        }
        if (counted) {
          room.lastLeaderboardAward = { key, at: Date.now() };
          for (const id of humanIds) this.awardCooldowns.set(id, Date.now());
          if (this.awardCooldowns.size > 5000) {
            const cutoff = Date.now() - LEADERBOARD_AWARD_COOLDOWN_MS;
            for (const [id, at] of this.awardCooldowns) if (at < cutoff) this.awardCooldowns.delete(id);
          }
        }
        return counted;
      } catch (error) {
        lastError = error;
      }
    }
    console.error('[ZZUE Activity] leaderboard award:', lastError?.message);
    if (room.currentMatchId === matchId) {
      room.leaderboardNotice = { code: 'write_failed', at: Date.now() };
      if (room.lastResults) room.lastResults.leaderboardNotice = room.leaderboardNotice;
    }
    if (this.rooms.get(room.roomId) === room) this.broadcastRoom(room);
    return false;
  }

  getOrCreateRoom(roomId) {
    this.pruneIdleRooms();
    const candidate = typeof roomId === 'string' ? roomId.trim() : '';
    const cleanId = (candidate || 'ZZUE-MAIN').slice(0, 64);
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanId)) return null;
    if (!this.rooms.has(cleanId) && this.rooms.size >= 200) return null;
    if (!this.rooms.has(cleanId)) {
      this.rooms.set(cleanId, {
        roomId: cleanId,
        groupName: '',
        hostId: null,
        players: new Map(),
        kickedIds: new Set(),
        selectedGameId: 'draw-guess',
        phase: 'lobby', // lobby | setup | playing | results
        settings: {
          rounds: 5,
          gridSize: 3,
          drawTime: 65,
          cardCount: 32,
          cardTimeSeconds: 0,
        },
        chat: [],
        usedQuizQuestions: new Map(),
        usedContent: {},
        gameState: null,
        timers: [],
        lastResults: null,
        teamMode: false,
        teamModeChoice: null, // null = auto at 4 humans | 'on' | 'off' (host)
        matchTeams: null, // snapshot {playerId: 'blue'|'red'} for live match
        matchParticipants: null,
        matchParticipantInfo: {},
        rateLimits: new Map(),
        lastActivityAt: Date.now(),
        lastLeaderboardAward: null,
        leaderboardNotice: null,
        matchStartedAt: null,
      });
    }
    return this.rooms.get(cleanId);
  }

  clearTimers(room) {
    for (const t of room.timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    room.timers = [];
  }

  // The card-match deadline timer lives outside room.timers so the
  // per-turn AFK re-arming (clearTimers) can never cancel the match clock.
  clearCardDeadline(room) {
    const gs = room.gameState;
    if (gs?.matchDeadlineTimer) {
      clearTimeout(gs.matchDeadlineTimer);
      gs.matchDeadlineTimer = null;
    }
  }

  schedule(room, fn, ms) {
    const t = setTimeout(() => {
      room.timers = room.timers.filter((x) => x !== t);
      try { fn(); } catch (error) { console.error('[ZZUE Activity] timer error:', error?.message); }
    }, ms);
    room.timers.push(t);
    return t;
  }

  // Per-player rate limit: at most `limit` actions per window.
  allowAction(room, userId, action, limit, windowMs) {
    const player = room.players.get(userId);
    if (player?.isBot) return true;
    if (!room.rateLimits) room.rateLimits = new Map();
    const key = `${userId}:${action}`;
    const now = Date.now();
    const hits = (room.rateLimits.get(key) || []).filter((t) => now - t < windowMs);
    if (hits.length >= limit) { room.rateLimits.set(key, hits); return false; }
    hits.push(now);
    room.rateLimits.set(key, hits);
    if (room.rateLimits.size > 400) {
      for (const [k, v] of room.rateLimits) {
        if (!v.some((t) => now - t < 60000)) room.rateLimits.delete(k);
      }
    }
    return true;
  }

  // Only players present at match start may play/score in that match.
  canPlay(room, userId) {
    if (!room.matchParticipants) return room.players.has(userId);
    return room.matchParticipants.has(userId);
  }

  getConnectedHumans(room) {
    return this.getHumanPlayers(room).filter((p) => p.connected !== false);
  }

  // Turn order = connected participants (humans + bots), in join order.
  // In a team match turns alternate blue/red (within-team join order kept)
  // so turn games (cards/treasure/chain/memory) pass between teams.
  getTurnPlayers(room) {
    const players = [...room.players.values()].filter(
      (p) => this.canPlay(room, p.id) && (p.isBot || p.connected !== false),
    );
    if (!room.matchTeams) return players;
    const blue = players.filter((p) => room.matchTeams[p.id] === 'blue');
    const red = players.filter((p) => room.matchTeams[p.id] === 'red');
    const rest = players.filter((p) => !room.matchTeams[p.id]);
    const order = [];
    for (let i = 0; i < Math.max(blue.length, red.length); i += 1) {
      if (blue[i]) order.push(blue[i]);
      if (red[i]) order.push(red[i]);
    }
    return [...order, ...rest];
  }

  // ---- Team mode (وضع التيمات) ----
  isTeamGame(gameId) { return TEAM_GAMES.has(gameId); }

  // Players who would play the next match: bots + connected humans who are
  // not spectating and did not join late. Spectators stay unassigned.
  teamParticipants(room) {
    return [...room.players.values()].filter(
      (p) => p.isBot || (p.connected !== false && !p.spectator && !p.lateJoiner),
    );
  }

  teamCounts(room) {
    const counts = { blue: 0, red: 0 };
    for (const p of this.teamParticipants(room)) {
      if (p.team === 'blue' || p.team === 'red') counts[p.team] += 1;
    }
    return counts;
  }

  // Give every participating player a team (smaller team first); clear the
  // team of spectators/late joiners until they opt in to play.
  ensureTeamAssignments(room) {
    if (!room.teamMode || !this.isTeamGame(room.selectedGameId)) return;
    for (const p of room.players.values()) {
      if (!p.isBot && (p.spectator || p.lateJoiner)) p.team = null;
    }
    for (const p of this.teamParticipants(room)) {
      if (p.team !== 'blue' && p.team !== 'red') {
        const counts = this.teamCounts(room);
        p.team = counts.blue <= counts.red ? 'blue' : 'red';
      }
    }
  }

  // Auto-enable team selection when 4 participating humans are present
  // (unless the host explicitly turned it off). Returns true if it flipped on.
  maybeAutoTeamMode(room) {
    if (room.teamMode || room.teamModeChoice === 'off') return false;
    if (!this.isTeamGame(room.selectedGameId)) return false;
    if (room.phase === 'playing') return false;
    const humans = this.teamParticipants(room).filter((p) => !p.isBot).length;
    if (humans < 4) return false;
    room.teamMode = true;
    this.ensureTeamAssignments(room);
    return true;
  }

  teamBalanceError(room) {
    const counts = this.teamCounts(room);
    if (counts.blue === 0 || counts.red === 0) {
      return {
        ok: false, code: 'team_empty',
        errorAr: 'وضع التيمات شغال بس فيه فريق فاضي — وزّع اللاعبين على الفريقين أو أضف بوت، أو طفّ وضع التيمات.',
        errorEn: 'Team mode is on but one team is empty — split players across both teams or add a bot, or turn team mode off.',
      };
    }
    if (Math.abs(counts.blue - counts.red) > 1) {
      return {
        ok: false, code: 'team_imbalance',
        errorAr: `التيمات مو متوازنة (🔵 ${counts.blue} ضد 🔴 ${counts.red}) — الفرق لازم يكون لاعب واحد بالكثير. اضغط «خلط عشوائي» أو بدّل لاعب.`,
        errorEn: `Teams are unbalanced (blue ${counts.blue} vs red ${counts.red}) — they may differ by at most one player. Shuffle or move a player.`,
      };
    }
    return null;
  }

  setTeamMode(room, requesterId, enabled) {
    if (room.hostId !== requesterId) return { ok: false, error: 'Only host can change team mode' };
    if (room.phase === 'playing') return { ok: false, error: 'Cannot change team mode during a match' };
    if (!this.isTeamGame(room.selectedGameId)) {
      return { ok: false, errorAr: 'وضع التيمات متاح في الألعاب التعاونية بس.', errorEn: 'Team mode is only available in cooperative games.' };
    }
    room.teamMode = enabled === true;
    room.teamModeChoice = room.teamMode ? 'on' : 'off';
    if (room.teamMode) this.ensureTeamAssignments(room);
    this.resetReady(room); // changed setup = everyone confirms again
    this.broadcastRoom(room);
    return { ok: true, teamMode: room.teamMode };
  }

  // Host taps a player/bot to move them to the other team (or an explicit one).
  assignTeam(room, requesterId, targetId, team = null) {
    if (room.hostId !== requesterId) return { ok: false, error: 'Only host can assign teams' };
    if (room.phase === 'playing') return { ok: false, error: 'Cannot change teams during a match' };
    if (!room.teamMode || !this.isTeamGame(room.selectedGameId)) return { ok: false, error: 'Team mode is off' };
    const target = this.teamParticipants(room).find((p) => p.id === targetId);
    if (!target) return { ok: false, error: 'Player is not playing' };
    target.team = TEAM_IDS.includes(team) ? team : (target.team === 'blue' ? 'red' : 'blue');
    this.resetReady(room);
    this.broadcastRoom(room);
    return { ok: true, targetId, team: target.team };
  }

  shuffleTeams(room, requesterId) {
    if (room.hostId !== requesterId) return { ok: false, error: 'Only host can shuffle teams' };
    if (room.phase === 'playing') return { ok: false, error: 'Cannot change teams during a match' };
    if (!room.teamMode || !this.isTeamGame(room.selectedGameId)) return { ok: false, error: 'Team mode is off' };
    const players = shuffle(this.teamParticipants(room));
    players.forEach((p, i) => { p.team = i % 2 === 0 ? 'blue' : 'red'; });
    this.resetReady(room);
    this.broadcastRoom(room);
    return { ok: true };
  }

  // Live team totals = sum of members' match points (bots included).
  teamScores(room, matchScores = {}) {
    const totals = { blue: 0, red: 0 };
    if (!room.matchTeams) return totals;
    for (const [id, team] of Object.entries(room.matchTeams)) {
      if (team === 'blue' || team === 'red') totals[team] += matchScores[id] || 0;
    }
    return totals;
  }

  // Match participants (present at start), optionally only connected ones.
  getParticipants(room, { connectedOnly = false } = {}) {
    return [...room.players.values()].filter(
      (p) => this.canPlay(room, p.id) && (!connectedOnly || p.isBot || p.connected !== false),
    );
  }

  // Players that count toward a game's minimum: bots + connected humans.
  // A human inside the disconnect grace period does not count.
  countEligiblePlayers(room) {
    return [...room.players.values()].filter((p) => p.isBot || (p.connected !== false && !p.spectator && !p.lateJoiner)).length;
  }

  // Ready gate: bots are always ready; every connected human (host
  // included) must press ready before a match can start. Humans inside
  // the disconnect grace period are excluded.
  resetReady(room) {
    for (const p of room.players.values()) p.ready = !!p.isBot;
  }

  readyGate(room, onlyIds = null) {
    // Voluntary spectators sit the match out: they never block the gate.
    let humans = this.getConnectedHumans(room)
      .filter((p) => !p.spectator && !p.lateJoiner && (!onlyIds || onlyIds.includes(p.id)));
    if (!onlyIds && room.selectedGameId === 'tic-tac-toe') {
      // Only the first two eligible players get seats; extra humans watch
      // and must not block the ready gate.
      const seated = [...room.players.values()]
        .filter((pl) => pl.isBot || (pl.connected !== false && !pl.spectator && !pl.lateJoiner))
        .slice(0, 2).map((pl) => pl.id);
      humans = humans.filter((p) => seated.includes(p.id));
    }
    const notReady = humans.filter((p) => !p.ready);
    return {
      ok: notReady.length === 0,
      readyCount: humans.length - notReady.length,
      total: humans.length,
      notReadyNames: notReady.map((p) => p.name),
    };
  }

  readyGateError(gate) {
    const names = gate.notReadyNames.join('، ');
    return {
      ok: false,
      code: 'not_ready',
      readyCount: gate.readyCount,
      total: gate.total,
      notReady: gate.notReadyNames,
      errorAr: `ما يقدر يبدأ إلا إذا الكل جاهز (${gate.readyCount}/${gate.total}). مو جاهز: ${names}`,
      errorEn: `Cannot start until everyone is ready (${gate.readyCount}/${gate.total}). Not ready: ${gate.notReadyNames.join(', ')}`,
    };
  }

  addSystemMessage(room, textAr, textEn, extra = {}) {
    room.chat.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      system: true,
      textAr,
      textEn,
      ts: Date.now(),
      ...extra,
    });
    if (room.chat.length > 60) room.chat = room.chat.slice(-60);
  }

  joinRoom(socket, { roomId, user }) {
    const room = this.getOrCreateRoom(roomId);
    if (!room || !user || typeof user.id !== 'string' || !user.id.trim()) {
      return { error: 'Invalid room or authenticated user' };
    }
    const userId = user.id.trim().slice(0, 64);
    if (room.kickedIds?.has(userId)) return { error: 'You were kicked from this room' };
    // One account must not fill the 200-room budget and block everyone
    // else: at most 5 rooms per user (rejoining your own room is free).
    if (!room.players.has(userId)) {
      let userRooms = 0;
      for (const r of this.rooms.values()) if (r.players.has(userId)) userRooms += 1;
      if (userRooms >= 5) return { error: 'Too many rooms for this user' };
    }
    const existing = room.players.get(userId);
    if (!existing && room.players.size >= 8) return { error: 'Room is full' };
    const color = existing?.color || AVATAR_COLORS[room.players.size % AVATAR_COLORS.length];

    if (existing?.disconnectTimer) {
      clearTimeout(existing.disconnectTimer);
      existing.disconnectTimer = null;
    }
    if (existing?.hostTransferTimer) {
      clearTimeout(existing.hostTransferTimer);
      existing.hostTransferTimer = null;
    }
    room.lastActivityAt = Date.now();
    const player = {
      id: userId,
      socketId: socket.id,
      name: String(user?.name || 'لاعب').slice(0, 24),
      avatar: user?.avatar || null,
      color,
      ready: existing?.ready || false,
      team: existing?.team || null,
      spectator: existing?.spectator || false,
      // Joined mid-match = spectating that match; not counted in the
      // ready gate until they opt in (ready / play toggle).
      lateJoiner: existing ? !!existing.lateJoiner : room.phase === 'playing',
      score: existing?.score || 0,
      isBot: false,
      connected: true,
      disconnectTimer: null,
    };

    // Capture whose turn it is BEFORE this (re)join changes the connected
    // list; turnIndex alone would hand the turn to the reconnecting player.
    const gsBefore = room.phase === 'playing' ? room.gameState : null;
    const chainTurnId = gsBefore?.type === 'word-chain' && gsBefore.order?.length
      ? gsBefore.order[gsBefore.turnIndex % gsBefore.order.length] : null;
    const treasureTurnId = gsBefore?.type === 'hidden-treasure' && gsBefore.turnOrder?.length
      ? gsBefore.turnOrder[gsBefore.turnIndex % gsBefore.turnOrder.length] : null;
    const cardTurnId = gsBefore?.type === 'card-match' && gsBefore.turnOrder?.length
      ? gsBefore.turnOrder[gsBefore.turnIndex % gsBefore.turnOrder.length] : null;
    room.players.set(userId, player);
    if (chainTurnId) {
      const order = this.getTurnPlayers(room).map((p) => p.id);
      gsBefore.order = order;
      const idx = order.indexOf(chainTurnId);
      if (idx >= 0) gsBefore.turnIndex = idx;
    }
    if (treasureTurnId) {
      const order = this.getTurnPlayers(room).map((p) => p.id);
      gsBefore.turnOrder = order;
      const idx = order.indexOf(treasureTurnId);
      if (idx >= 0) gsBefore.turnIndex = idx;
    }
    if (cardTurnId) {
      const order = this.getTurnPlayers(room).map((p) => p.id);
      gsBefore.turnOrder = order;
      const idx = order.indexOf(cardTurnId);
      if (idx >= 0) gsBefore.turnIndex = idx;
    }
    if (gsBefore?.type === 'hidden-treasure' && gsBefore.subPhase === 'playing'
      && (!room.timers.length)) this.armTreasureTimer(room);
    if (gsBefore?.type === 'card-match' && gsBefore.subPhase === 'playing' && !gsBefore.lock
      && (!room.timers.length)) this.armCardTimer(room);
    if (gsBefore?.type === 'memory-sequence' && gsBefore.subPhase === 'input'
      && (!gsBefore.currentPlayerId || room.players.get(gsBefore.currentPlayerId)?.connected === false)) {
      this.armMemoryInput(room);
      this.maybeBotMemory(room);
    }
    if (existing?.socketId && existing.socketId !== socket.id) {
      const old = this.io.sockets?.sockets?.get(existing.socketId);
      if (old) { old.leave?.(room.roomId); if (old.data) { old.data.roomId = null; old.data.userId = null; } }
    }
    socket.join(room.roomId);
    socket.data.roomId = room.roomId;
    socket.data.userId = userId;

    if (!room.hostId || !room.players.has(room.hostId)) {
      room.hostId = userId;
    }

    if (!existing) {
      this.addSystemMessage(
        room,
        `انضم ${player.name} إلى الجلسة!`,
        `${player.name} joined the lobby!`
      );
    }
    // 4 participating humans in a co-op game: team selection appears.
    this.maybeAutoTeamMode(room);
    this.ensureTeamAssignments(room);

    this.broadcastRoom(room);
    return { room, player };
  }

  // Socket disconnect: keep the player (points, host, ready) for a grace
  // period so a brief network drop does not wipe them from the match.
  leaveRoom(socket, { immediate = false } = {}) {
    const { roomId, userId } = socket.data || {};
    if (!roomId || !this.rooms.has(roomId)) return;
    const room = this.rooms.get(roomId);
    const player = room.players.get(userId);
    if (!player) return;
    if (player.socketId !== socket.id) return;
    if (immediate) {
      this.removePlayer(room, userId);
      return;
    }
    player.connected = false;
    player.socketId = null;
    this.addSystemMessage(
      room,
      `انقطع اتصال ${player.name} مؤقتاً...`,
      `${player.name} disconnected temporarily...`
    );
    this.onPlayerUnavailable(room, userId);
    if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    if (room.hostId === userId) {
      if (player.hostTransferTimer) clearTimeout(player.hostTransferTimer);
      player.hostTransferTimer = setTimeout(() => {
        player.hostTransferTimer = null;
        if (this.rooms.get(roomId) !== room || room.hostId !== userId) return;
        if (room.players.get(userId)?.connected !== false) return;
        const next = this.getConnectedHumans(room)[0];
        if (next) {
          room.hostId = next.id; if (room.phase !== 'playing') next.lateJoiner = false;
          this.addSystemMessage(room, `انتقلت المضيفة إلى ${next.name} لانقطاع المضيف.`, `Host moved to ${next.name} (host disconnected).`);
          this.broadcastRoom(room);
        }
      }, HOST_TRANSFER_MS);
      if (player.hostTransferTimer.unref) player.hostTransferTimer.unref();
    }
    player.disconnectTimer = setTimeout(() => {
      player.disconnectTimer = null;
      if (this.rooms.get(roomId) === room && room.players.get(userId)?.connected === false) {
        this.removePlayer(room, userId);
      }
    }, DISCONNECT_GRACE_MS);
    if (player.disconnectTimer.unref) player.disconnectTimer.unref();
    this.broadcastRoom(room);
  }

  // A player became unavailable (disconnect/kick/leave): advance any turn
  // that was waiting on them so games never stall.
  onPlayerUnavailable(room, userId, removed = false) {
    const gs = room.gameState;
    if (!gs || room.phase !== 'playing') return;
    if (gs.type === 'word-chain' && gs.subPhase === 'playing') {
      const order = this.getTurnPlayers(room).map((p) => p.id);
      const current = gs.order?.[gs.turnIndex % Math.max(1, gs.order.length)];
      gs.order = order;
      if (current === userId || !order.includes(current)) {
        gs.turnIndex = 0;
        if (order.length) { this.armWordChainTimer(room); this.maybeBotChain(room); }
      } else {
        gs.turnIndex = Math.max(0, order.indexOf(current));
      }
    }
    if (gs.type === 'memory-sequence' && gs.subPhase === 'input' && gs.currentPlayerId === userId) {
      this.armMemoryInput(room);
      this.maybeBotMemory(room);
    }
    if (gs.type === 'hidden-treasure' && gs.subPhase === 'playing') {
      const current = gs.turnOrder?.[gs.turnIndex % Math.max(1, gs.turnOrder.length)];
      gs.turnOrder = this.getTurnPlayers(room).map((p) => p.id);
      if (current === userId || !gs.turnOrder.includes(current)) gs.turnIndex = 0;
      else gs.turnIndex = Math.max(0, gs.turnOrder.indexOf(current));
      this.armTreasureTimer(room);
    }
    if (gs.type === 'card-match') {
      if (gs.markers) delete gs.markers[userId]; // marker leaves with its player
    }
    if (gs.type === 'card-match' && gs.subPhase === 'playing') {
      const current = gs.turnOrder?.[gs.turnIndex % Math.max(1, gs.turnOrder.length)];
      gs.turnOrder = this.getTurnPlayers(room).map((p) => p.id);
      if (current === userId || !gs.turnOrder.includes(current)) {
        // Their open unmatched cards flip back and the turn moves on.
        gs.flipped = [];
        gs.lock = false;
        gs.turnIndex = 0;
      } else {
        gs.turnIndex = Math.max(0, gs.turnOrder.indexOf(current));
      }
      // While mismatch cards are showing (lock), armCardTimer would
      // clearTimers and kill the flip-back timer, wedging the board.
      if (gs.turnOrder.length && !gs.lock) this.armCardTimer(room);
    }
    if (gs.type === 'tic-tac-toe' && gs.winner === null && gs.seats[gs.turn] === userId) {
      this.armTicTacToeTimer(room, 8000);
    }
    if (gs.type === 'draw-guess' && gs.artistId === userId && gs.subPhase === 'choosing') {
      this.replaceDrawArtist(room);
    }
    if (gs.type === 'draw-guess' && gs.artistId === userId && gs.subPhase === 'drawing') {
      this.finishDrawRound(room);
    }
    if (gs.type === 'impostor-word' && gs.impostorId === userId && gs.subPhase === 'impostor_guess') {
      this.finishImpostorRound(room, 'citizens');
    }
    // Simultaneous games: if everyone still connected has acted, finish
    // the round now instead of waiting out the full phase timer.
    const turnIds = this.getTurnPlayers(room).map((p) => p.id);
    if (turnIds.length) {
      if (gs.type === 'trivia-clash' && gs.subPhase === 'question'
        && turnIds.every((id) => gs.answers[id] !== undefined)) this.revealTriviaRound(room);
      else if (gs.type === 'impostor-word' && gs.subPhase === 'clues') this.checkImpostorCluesDone(room);
      else if (gs.type === 'impostor-word' && gs.subPhase === 'voting'
        && turnIds.every((id) => gs.votes[id])) this.resolveImpostorVotes(room);
      else if (gs.type === 'guess-price' && gs.subPhase === 'playing'
        && turnIds.every((id) => gs.guesses[id] !== undefined)) this.finishPriceRound(room);
      else if (gs.type === 'reaction-arena' && gs.subPhase === 'go'
        && turnIds.every((id) => gs.times[id] !== undefined)) this.finishReactionRound(room);
      else if (gs.type === 'draw-guess' && gs.subPhase === 'drawing') {
        const nonArtists = turnIds.filter((id) => id !== gs.artistId);
        if (nonArtists.length && nonArtists.every((id) => gs.guessedIds.includes(id))) this.finishDrawRound(room);
      }
    }
  }

  removePlayer(room, userId) {
    const player = room.players.get(userId);
    if (!player) return;
    if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    if (player.hostTransferTimer) clearTimeout(player.hostTransferTimer);
    room.players.delete(userId);
    this.addSystemMessage(
      room,
      `غادر ${player.name} الجلسة.`,
      `${player.name} left the lobby.`
    );
    const humans = this.getHumanPlayers(room);
    if (humans.length === 0) {
      this.clearCardDeadline(room);
      this.clearTimers(room);
      this.rooms.delete(room.roomId);
      return;
    }
    if (room.hostId === userId) {
      const connected = this.getConnectedHumans(room);
      room.hostId = (connected[0] || humans[0]).id; if (room.phase !== 'playing') room.players.get(room.hostId).lateJoiner = false;
    }
    this.onPlayerUnavailable(room, userId, true);
    if (room.phase === 'playing') {
      const activeCount = this.getTurnPlayers(room).length;
      const cat = GAMES_CATALOG.find((g) => g.id === room.selectedGameId);
      if (cat && activeCount < cat.minPlayers) {
        this.clearCardDeadline(room);
        this.clearTimers(room);
        room.phase = 'lobby';
        room.gameState = null;
        room.matchParticipants = null;
        this.addSystemMessage(
          room,
          'تمت العودة للّوبي بسبب عدم توفر عدد كافٍ من اللاعبين.',
          'Returned to lobby because there were not enough players.'
        );
      }
    }
    this.broadcastRoom(room);
  }

  getHumanPlayers(room) {
    return [...room.players.values()].filter((p) => !p.isBot);
  }

  getActivePlayers(room) {
    return [...room.players.values()];
  }

  addDemoBot(room, requesterId, internal = false) {
    if (room.hostId !== requesterId) return;
    if (!internal && room.phase !== 'lobby' && room.phase !== 'setup') return;
    if (internal && room.phase === 'playing') return;
    const bots = [...room.players.values()].filter((p) => p.isBot);
    if (bots.length >= 3 || room.players.size >= 8) return;
    const botNames = ['بوت ذكي', 'بوت الصقر', 'بوت النجم'];
    const botId = `bot-${Date.now()}-${bots.length + 1}`;
    room.players.set(botId, {
      id: botId,
      socketId: null,
      name: botNames[bots.length % botNames.length],
      avatar: null,
      color: AVATAR_COLORS[(room.players.size + 2) % AVATAR_COLORS.length],
      ready: true,
      team: null,
      spectator: false,
      score: 0,
      isBot: true,
      connected: true,
    });
    this.ensureTeamAssignments(room); // bot joins the smaller team
    this.resetReady(room);
    this.broadcastRoom(room);
  }

  removeBots(room, requesterId) {
    if (room.hostId !== requesterId) return;
    if (room.phase !== 'lobby' && room.phase !== 'setup') return;
    for (const [id, p] of room.players.entries()) {
      if (p.isBot) room.players.delete(id);
    }
    this.resetReady(room);
    this.broadcastRoom(room);
  }

  kickPlayer(room, requesterId, targetId) {
    if (room.hostId !== requesterId) return { ok: false, error: 'Only host can kick players' };
    if (typeof targetId !== 'string' || !targetId || targetId === room.hostId) {
      return { ok: false, error: 'Invalid player' };
    }
    const target = room.players.get(targetId);
    if (!target || target.isBot) return { ok: false, error: 'Player not found' };

    const targetSocket = target.socketId ? this.io.sockets?.sockets?.get(target.socketId) : null;
    if (target.socketId) {
      this.io.to(target.socketId).emit('room:kicked', { roomId: room.roomId });
    }
    room.kickedIds = room.kickedIds || new Set();
    room.kickedIds.add(targetId);
    // Kicked mid-match: no results, no leaderboard, no score.
    room.matchParticipants?.delete(targetId);
    if (room.matchParticipantInfo) delete room.matchParticipantInfo[targetId];
    if (room.gameState?.matchScores) delete room.gameState.matchScores[targetId];
    if (room.gameState?.roundScores) delete room.gameState.roundScores[targetId];
    // A kicked player's pending vote/guess/answer/clue must not sway
    // resolution or ranks for the players who remain.
    const kgs = room.gameState;
    if (kgs) {
      for (const field of ['votes', 'guesses', 'answers', 'clues', 'times', 'wrongCounts']) {
        if (kgs[field] && typeof kgs[field] === 'object') delete kgs[field][targetId];
      }
      if (Array.isArray(kgs.guessedIds)) kgs.guessedIds = kgs.guessedIds.filter((id) => id !== targetId);
      if (Array.isArray(kgs.wrongGuesses)) kgs.wrongGuesses = kgs.wrongGuesses.filter((g) => g.by !== targetId);
      if (kgs.markers) delete kgs.markers[targetId];
    }
    targetSocket?.leave(room.roomId);
    if (targetSocket?.data) {
      targetSocket.data.roomId = null;
      targetSocket.data.userId = null;
    }
    this.removePlayer(room, targetId);
    return { ok: true };
  }

  // Host hands the host role to another connected human without leaving.
  // Safe in any phase: host powers are lobby/setup actions, and live checks
  // (e.g. impostor voting) read room.hostId at call time. Points, ready and
  // spectate state of both players are untouched.
  promoteHost(room, requesterId, targetId) {
    if (room.hostId !== requesterId) return { ok: false, error: 'Only host can promote' };
    if (typeof targetId !== 'string' || !targetId || targetId === room.hostId) {
      return { ok: false, error: 'Invalid player' };
    }
    const target = room.players.get(targetId);
    if (!target || target.isBot) return { ok: false, error: 'Player not found' };
    if (target.connected === false) return { ok: false, error: 'Player is disconnected' };
    const oldHost = room.players.get(requesterId);
    if (oldHost?.hostTransferTimer) { clearTimeout(oldHost.hostTransferTimer); oldHost.hostTransferTimer = null; }
    room.hostId = targetId;
    if (room.phase !== 'playing') target.lateJoiner = false; // host counts in ready gate
    this.addSystemMessage(room, `صار ${target.name} هو المضيف`, `${target.name} is now the host`);
    this.broadcastRoom(room);
    return { ok: true };
  }

  selectGame(room, requesterId, gameId) {
    if (room.hostId !== requesterId) return;
    // Phase guard: never change the game mid-match. Host returns to the
    // lobby first; old timers are cleared on that transition.
    if (room.phase !== 'lobby' && room.phase !== 'setup') return;
    this.clearTimers(room);
    const found = GAMES_CATALOG.find((g) => g.id === gameId);
    if (!found) return;
    room.selectedGameId = gameId;
    room.phase = 'setup';
    if (gameId === 'reaction-arena') room.settings.rounds = 5;
    else if (QUIZ_BANK_BY_GAME[gameId]) room.settings.rounds = 6;
    else if (gameId === 'draw-guess') room.settings.rounds = Math.min(6, Math.max(2, room.players.size * 2));
    else if (gameId === 'impostor-word') room.settings.rounds = 3;
    else if (gameId === 'code-breaker') room.settings.rounds = 3;
    else if (['pixel-reveal', 'guess-price', 'who-am-i'].includes(gameId)) room.settings.rounds = 5;
    else if (gameId === 'hidden-treasure') room.settings.rounds = 3;
    else if (gameId === 'card-match') {
      room.settings.cardCount = normalizeCardCount(room.settings.cardCount ?? 32);
      room.settings.cardTimeSeconds = normalizeCardTimeSeconds(room.settings.cardTimeSeconds ?? 0);
    }
    this.maybeAutoTeamMode(room);
    this.ensureTeamAssignments(room);
    this.resetReady(room);
    this.broadcastRoom(room);
  }

  updateSettings(room, requesterId, partial) {
    if (room.hostId !== requesterId) return;
    if (room.phase !== 'lobby' && room.phase !== 'setup') return;
    if (!partial || typeof partial !== 'object' || Array.isArray(partial)) return;
    const next = { ...room.settings };
    if (Number.isInteger(partial.rounds)) {
      const limits = ROUND_LIMITS[room.selectedGameId] || { min: 1, max: 12 };
      next.rounds = Math.min(limits.max, Math.max(limits.min, partial.rounds));
    }
    if (Number.isInteger(partial.gridSize) && [3, 4].includes(partial.gridSize)) next.gridSize = partial.gridSize;
    if (Number.isInteger(partial.drawTime)) next.drawTime = Math.min(90, Math.max(35, partial.drawTime));
    if (partial.cardCount !== undefined) next.cardCount = normalizeCardCount(partial.cardCount);
    // Match time exists for طابق الكروت only; ignore it for other games.
    if (partial.cardTimeSeconds !== undefined && room.selectedGameId === 'card-match') {
      next.cardTimeSeconds = normalizeCardTimeSeconds(partial.cardTimeSeconds);
    }
    room.settings = next;
    this.resetReady(room); // changed setup = everyone confirms again
    this.broadcastRoom(room);
  }

  toggleReady(room, userId) {
    const tttDone = room.gameState?.type === 'tic-tac-toe' && room.gameState.winner !== null;
    if (room.phase === 'playing' && !tttDone) return;
    const p = room.players.get(userId);
    if (!p || p.isBot || p.spectator) return;
    if (p.lateJoiner) {
      p.lateJoiner = false; p.ready = true;
      if (this.maybeAutoTeamMode(room)) this.resetReady(room);
      this.ensureTeamAssignments(room);
      this.broadcastRoom(room); return;
    }
    p.ready = !p.ready;
    this.broadcastRoom(room);
  }

  // Voluntary spectate: sit out the next match and watch it live. Only
  // between matches (lobby/setup/results, or after a tic-tac-toe board
  // finished) so nobody can dodge a live match or its scoring.
  toggleSpectator(room, userId) {
    const tttDone = room.gameState?.type === 'tic-tac-toe' && room.gameState.winner !== null;
    if (room.phase === 'playing' && !tttDone) return;
    const p = room.players.get(userId);
    if (!p || p.isBot) return;
    if (p.lateJoiner) {
      p.lateJoiner = false; p.spectator = false; p.ready = false;
      this.maybeAutoTeamMode(room);
      this.ensureTeamAssignments(room);
      this.broadcastRoom(room); return;
    }
    p.spectator = !p.spectator;
    if (p.spectator) p.team = null; // spectators are not on a team
    if (!p.spectator) {
      p.ready = false; // back in: confirm readiness again
      this.maybeAutoTeamMode(room);
      this.ensureTeamAssignments(room);
    }
    this.broadcastRoom(room);
  }

  backToLobby(room, requesterId) {
    if (room.hostId !== requesterId) return;
    this.clearCardDeadline(room);
    this.clearTimers(room);
    room.matchStartedAt = null; // aborted match: no leaderboard award
    room.phase = 'lobby';
    room.gameState = null;
    room.lastResults = null;
    room.matchTeams = null;
    room.matchParticipants = null;
    this.resetReady(room);
    this.broadcastRoom(room);
  }


  handleChat(room, userId, rawText) {
    const p = room.players.get(userId);
    const text = (typeof rawText === 'string' ? rawText : '').trim().slice(0, 140);
    if (!p || !text) return;
    if (!this.allowAction(room, userId, 'chat', 6, 10000)) return;

    // Intercept guess if Draw & Guess is in drawing phase
    if (
      room.phase === 'playing' &&
      room.selectedGameId === 'draw-guess' &&
      room.gameState?.subPhase === 'drawing'
    ) {
      const gs = room.gameState;
      if (userId !== gs.artistId && !room.players.get(userId)?.isBot && !this.allowAction(room, userId, 'draw-guess', 1, 1500)) return;
      if (userId !== gs.artistId && this.canPlay(room, userId) && !gs.guessedIds.includes(userId)) {
        if (textContainsSecret(text, gs.word.ar, gs.word.en) || (gs.word.baseAr && textContainsSecret(text, gs.word.baseAr, gs.word.baseEn))) {
          gs.guessedIds.push(userId);
          const rank = gs.guessedIds.length;
          const pts = rank === 1 ? 120 : rank === 2 ? 90 : 70;
          p.score += pts;
          gs.roundScores[userId] = (gs.roundScores[userId] || 0) + pts;
          const artist = room.players.get(gs.artistId);
          if (artist) {
            artist.score += 35;
            gs.roundScores[gs.artistId] = (gs.roundScores[gs.artistId] || 0) + 35;
          }
          this.addSystemMessage(
            room,
            `🎉 ${p.name} خمّن الكلمة بنجاح! (+${pts} نقطة)`,
            `🎉 ${p.name} guessed the word! (+${pts} pts)`,
            { correctGuess: true }
          );

          const nonArtists = this.getTurnPlayers(room).filter((x) => x.id !== gs.artistId);
          if (nonArtists.every((x) => gs.guessedIds.includes(x.id))) {
            this.finishDrawRound(room);
            return;
          }
          this.broadcastRoom(room);
          return;
        }
      }
      // Anyone else typing the exact word (artist, spectator, already
      // guessed) must not leak it into chat for players still guessing.
      if (textContainsSecret(text, gs.word.ar, gs.word.en)
        || (gs.word.baseAr && textContainsSecret(text, gs.word.baseAr, gs.word.baseEn))) {
        return;
      }
    }
    if (room.phase === 'playing' && room.selectedGameId === 'draw-guess'
      && room.gameState?.subPhase === 'choosing' && Array.isArray(room.gameState.wordChoices)) {
      if (room.gameState.wordChoices.some((w) => textContainsSecret(text, w.ar, w.en))) return;
    }
    // Same guard for other secret-answer games while a round is live.
    if (room.phase === 'playing' && room.gameState && room.gameState.subPhase !== 'round_end') {
      const gs = room.gameState;
      const secrets = [];
      if (gs.type === 'impostor-word' && gs.wordObj) {
        secrets.push([gs.wordObj.wordAr, gs.wordObj.wordEn]);
        if (gs.wordObj.baseAr) secrets.push([gs.wordObj.baseAr, gs.wordObj.baseEn]);
      }
      if (gs.type === 'pixel-reveal' && gs.scene) secrets.push([gs.scene.ar, gs.scene.en]);
      if (gs.type === 'who-am-i' && gs.entry) secrets.push([gs.entry.ar, gs.entry.en]);
      if (secrets.some(([ar, en]) => textContainsSecret(text, ar, en))) return;
      // Trivia correct option / memory sequence must not leak via chat.
      // (State is gs.currentQuestion with optionsAr/optionsEn/answer —
      // the old gs.question guard never matched anything.)
      if (gs.type === 'trivia-clash' && gs.currentQuestion) {
        const q = gs.currentQuestion;
        const correctAr = q.optionsAr?.[q.answer];
        const correctEn = q.optionsEn?.[q.answer];
        if (correctAr && textContainsSecret(text, correctAr, correctEn)) return;
      }
      if (gs.type === 'memory-sequence' && Array.isArray(gs.sequence) && gs.sequence.length) {
        const digits = normalizeGuess(text).replace(/[^0-9]/g, '');
        if (digits && digits.includes(gs.sequence.join(''))) return;
      }
    }

    room.chat.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: userId,
      senderName: p.name,
      senderColor: p.color,
      text,
      ts: Date.now(),
    });
    if (room.chat.length > 60) room.chat = room.chat.slice(-60);
    this.broadcastRoom(room);
  }

  startGame(room, requesterId) {
    if (room.hostId !== requesterId) return { error: 'Only host can start' };
    // Phase guard: a match can only start from setup (or Play Again from
    // results), never restart or swap games mid-match (that also minted
    // fresh leaderboard matches).
    if (room.phase !== 'setup' && room.phase !== 'results') {
      return { errorAr: 'لا يمكن بدء لعبة أثناء مباراة جارية. ارجع للّوبي أولاً.', errorEn: 'Cannot start during a match. Return to the lobby first.' };
    }
    const cat = GAMES_CATALOG.find((g) => g.id === room.selectedGameId);
    if (!cat) return { error: 'Game not found' };

    const gate = this.readyGate(room);
    if (!gate.ok) return this.readyGateError(gate);
    if (!this.getConnectedHumans(room).some((pl) => !pl.spectator && !pl.lateJoiner)) {
      return {
        errorAr: 'لازم لاعب حقيقي واحد على الأقل يلعب، ما ينفع الكل يتفرج.',
        errorEn: 'At least one real player must play — everyone cannot spectate.',
      };
    }

    // Auto-add AI bots until the minimum player count is reached
    // (e.g. impostor with 2 humans gets a bot; draw-guess solo gets a guesser).
    while (cat.supportsBot && this.countEligiblePlayers(room) < cat.minPlayers) {
      const before = room.players.size;
      this.addDemoBot(room, requesterId, true);
      if (room.players.size === before) break;
    }

    if (this.countEligiblePlayers(room) < cat.minPlayers) {
      return {
        errorAr: `هذه اللعبة تحتاج ${cat.minPlayers} لاعبين على الأقل للبدء.`,
        errorEn: `This game requires at least ${cat.minPlayers} players.`,
      };
    }

    const teamMatch = room.teamMode && this.isTeamGame(cat.id);
    if (teamMatch) {
      this.ensureTeamAssignments(room);
      const balanceError = this.teamBalanceError(room);
      if (balanceError) return balanceError;
    }

    this.clearTimers(room);
    room.phase = 'playing';
    room.lastResults = null;
    room.matchStartedAt = Date.now();
    room.lastActivityAt = Date.now();
    this.newMatchId(room);
    // Snapshot who is actually playing this match. Spectators and late
    // joiners neither score nor count toward the persistent leaderboard.
    room.matchParticipants = new Set(
      [...room.players.values()]
        .filter((pl) => pl.isBot || (pl.connected !== false && !pl.spectator && !pl.lateJoiner))
        .map((pl) => pl.id),
    );
    if (cat.id === 'tic-tac-toe') {
      // Seats go to the first two connected players, never a disconnected
      // player sitting in the grace period.
      room.matchParticipants = new Set(
        [...room.players.values()]
          .filter((pl) => pl.isBot || (pl.connected !== false && !pl.spectator && !pl.lateJoiner))
          .slice(0, 2)
          .map((pl) => pl.id),
      );
      for (const pl of room.players.values()) {
        if (!pl.isBot && !room.matchParticipants.has(pl.id) && !pl.spectator) pl.lateJoiner = true;
      }
    }
    room.matchParticipantInfo = {};
    room.matchStartScores = {};
    for (const id of room.matchParticipants) {
      const pl = room.players.get(id);
      if (pl) {
        room.matchParticipantInfo[id] = { id: pl.id, name: pl.name, avatar: pl.avatar, color: pl.color, isBot: pl.isBot, team: teamMatch ? (pl.team || null) : null };
        room.matchStartScores[id] = pl.score || 0;
      }
    }

    room.matchTeams = teamMatch
      ? Object.fromEntries([...room.matchParticipants].map((id) => [id, room.players.get(id)?.team || null]))
      : null;

    switch (cat.id) {
      case 'draw-guess':
        this.initDrawGuess(room);
        break;
      case 'trivia-clash':
        this.initTriviaClash(room, QUIZ_BANK_BY_GAME[cat.id]);
        break;
      case 'impostor-word':
        this.initImpostorWord(room);
        break;
      case 'tic-tac-toe':
        this.initTicTacToe(room);
        break;
      case 'reaction-arena':
        this.initReactionArena(room);
        break;
      case 'code-breaker': this.initCodeBreaker(room); break;
      case 'pixel-reveal': this.initPixelReveal(room); break;
      case 'word-chain': this.initWordChain(room); break;
      case 'memory-sequence': this.initMemorySequence(room); break;
      case 'guess-price': this.initGuessPrice(room); break;
      case 'who-am-i': this.initWhoAmI(room); break;
      case 'hidden-treasure': this.initHiddenTreasure(room); break;
      case 'card-match': this.initCardMatch(room); break;
    }
    this.broadcastRoom(room);
    return { ok: true };
  }

  // ==================== 1. DRAW & GUESS ====================
  initDrawGuess(room) {
    const humans = this.getHumanPlayers(room).filter((pl) => this.canPlay(room, pl.id) && pl.connected !== false);
    const totalRounds = this.roundsSetting(room, Math.max(2, humans.length), ROUND_LIMITS['draw-guess'].min, ROUND_LIMITS['draw-guess'].max);
    room.gameState = {
      type: 'draw-guess',
      round: 0,
      totalRounds,
      artistOrder: humans.map((p) => p.id),
      artistId: null,
      subPhase: 'choosing', // choosing | drawing | round_end
      wordChoices: [],
      word: null,
      strokes: [],
      guessedIds: [],
      roundScores: {},
      matchScores: {},
      endsAt: null,
    };
    this.nextDrawRound(room);
  }

  nextDrawRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'draw-guess') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) {
      this.finishGame(room, gs.matchScores);
      return;
    }
    const order = gs.artistOrder.filter((id) => room.players.get(id)?.connected !== false && room.players.has(id));
    if (order.length === 0) {
      this.backToLobby(room, room.hostId);
      return;
    }
    gs.artistId = order[(gs.round - 1) % order.length];
    gs.subPhase = 'choosing';
    gs.wordChoices = [0, 1, 2].map(() => this.pickVariant(room, 'draw-word',
      () => DRAW_WORDS[Math.floor(Math.random() * DRAW_WORDS.length)],
      (w) => w.ar,
      () => {
        const base = DRAW_WORDS[Math.floor(Math.random() * DRAW_WORDS.length)];
        const adj = [['ذهبي','Golden'],['عملاق','Giant'],['صغير','Tiny'],['طائر','Flying'],['نائم','Sleeping'],['ضاحك','Laughing'],['سريع','Fast'],['ملون','Colorful'],['سحري','Magic'],['مضيء','Glowing'],['راقص','Dancing'],['مبتسم','Smiling']][Math.floor(Math.random() * 12)];
        return { ...base, ar: `${adj[0]} ${base.ar}`, en: `${adj[1]} ${base.en}`, baseAr: base.ar, baseEn: base.en };
      },
      DRAW_WORDS.length));
    gs.word = null;
    gs.strokes = [];
    gs.guessedIds = [];
    gs.roundScores = {};
    gs.endsAt = Date.now() + 12000;

    this.schedule(room, () => {
      if (room.gameState?.subPhase === 'choosing') {
        this.chooseDrawWord(room, gs.artistId, 0);
      }
    }, 12000);
    this.broadcastRoom(room);
  }

  // Artist disconnected while choosing: hand the round to another connected
  // human participant instead of auto-picking a word for a ghost drawer.
  replaceDrawArtist(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'draw-guess' || gs.subPhase !== 'choosing') return;
    const replacement = gs.artistOrder.find(
      (id) => id !== gs.artistId && room.players.get(id)?.connected !== false && room.players.has(id),
    );
    this.clearTimers(room);
    if (!replacement) { this.finishDrawRound(room); return; }
    gs.artistId = replacement;
    gs.wordChoices = [0, 1, 2].map(() => this.pickVariant(room, 'draw-word',
      () => DRAW_WORDS[Math.floor(Math.random() * DRAW_WORDS.length)],
      (w) => w.ar,
      () => {
        const base = DRAW_WORDS[Math.floor(Math.random() * DRAW_WORDS.length)];
        const adj = [['ذهبي','Golden'],['عملاق','Giant'],['صغير','Tiny'],['طائر','Flying'],['نائم','Sleeping'],['ضاحك','Laughing'],['سريع','Fast'],['ملون','Colorful'],['سحري','Magic'],['مضيء','Glowing'],['راقص','Dancing'],['مبتسم','Smiling']][Math.floor(Math.random() * 12)];
        return { ...base, ar: `${adj[0]} ${base.ar}`, en: `${adj[1]} ${base.en}`, baseAr: base.ar, baseEn: base.en };
      },
      DRAW_WORDS.length));
    gs.endsAt = Date.now() + 12000;
    this.schedule(room, () => {
      if (room.gameState?.subPhase === 'choosing') this.chooseDrawWord(room, gs.artistId, 0);
    }, 12000);
    this.broadcastRoom(room);
  }

  chooseDrawWord(room, userId, choiceIndex) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'draw-guess' || gs.subPhase !== 'choosing' || userId !== gs.artistId) return;
    if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= gs.wordChoices.length) return;
    this.clearTimers(room);
    gs.word = gs.wordChoices[choiceIndex] || gs.wordChoices[0];
    gs.subPhase = 'drawing';
    const drawSecs = Math.min(90, Math.max(35, Number(room.settings.drawTime) || 65));
    gs.endsAt = Date.now() + drawSecs * 1000;

    this.schedule(room, () => {
      this.finishDrawRound(room);
    }, drawSecs * 1000);
    // Bots guess (never draw): sometimes right late in the round.
    for (const bot of [...room.players.values()].filter((pl) => pl.isBot && this.canPlay(room, pl.id))) {
      const delay = Math.floor(drawSecs * 1000 * (0.45 + Math.random() * 0.4));
      this.schedule(room, () => {
        if (room.gameState?.type !== 'draw-guess' || room.gameState.subPhase !== 'drawing') return;
        const word = Math.random() < 0.45 ? gs.word.ar : DRAW_WORDS[Math.floor(Math.random() * DRAW_WORDS.length)].ar;
        this.handleChat(room, bot.id, word);
      }, delay);
    }
    this.broadcastRoom(room);
  }

  finishDrawRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'draw-guess' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.endsAt = Date.now() + 4500;
    for (const [uid, pts] of Object.entries(gs.roundScores)) {
      gs.matchScores[uid] = (gs.matchScores[uid] || 0) + pts;
    }
    this.schedule(room, () => this.nextDrawRound(room), 4500);
    this.broadcastRoom(room);
  }

  // ==================== 2. TRIVIA CLASH ====================
  initTriviaClash(room, packId = 'mixed') {
    const totalRounds = this.roundsSetting(room, 6, ROUND_LIMITS['trivia-clash'].min, ROUND_LIMITS['trivia-clash'].max);
    const bank = QUIZ_QUESTION_BANKS[packId] || TRIVIA_QUESTIONS;
    if (!(room.usedQuizQuestions instanceof Map)) room.usedQuizQuestions = new Map();
    let used = room.usedQuizQuestions.get(packId) || new Set();
    // Never repeat: first pass uses unseen questions; if the 1,000-question
    // bank ever exhausts in a room, questions return only with a different
    // option order (tracked variant), never the exact same presentation.
    const variantUsed = this.usedSet(room, `trivia-variant-${packId}`);
    const questions = [];
    const inMatch = new Set();
    const shuffledBank = shuffle(bank);
    for (const q of shuffledBank) {
      if (questions.length >= totalRounds) break;
      const qid = q.id || q.qEn;
      if (used.has(qid) || inMatch.has(qid)) continue;
      used.add(qid); inMatch.add(qid);
      variantUsed.add(`${qid}|0,1,2,3`);
      questions.push(q);
    }
    let triviaGuard = 0;
    while (questions.length < totalRounds && triviaGuard < 200000) {
      triviaGuard += 1;
      const q = shuffledBank[Math.floor(Math.random() * shuffledBank.length)];
      const qid = q.id || q.qEn;
      if (inMatch.has(qid) && bank.length > totalRounds) continue;
      const perm = shuffle([0, 1, 2, 3]);
      const vkey = `${qid}|${perm.join(',')}`;
      if (variantUsed.has(vkey)) continue;
      variantUsed.add(vkey); inMatch.add(qid);
      questions.push({
        ...q,
        optionsAr: perm.map((i) => q.optionsAr[i]),
        optionsEn: perm.map((i) => q.optionsEn[i]),
        answer: perm.indexOf(q.answer),
      });
    }
    room.usedQuizQuestions.set(packId, used);
    room.gameState = {
      type: 'trivia-clash',
      round: 0,
      totalRounds: questions.length,
      questions,
      currentQuestion: null,
      subPhase: 'question', // question | reveal
      answers: {}, // userId -> { option, ms }
      streaks: {},
      matchScores: {},
      roundGains: {},
      startedAt: null,
      endsAt: null,
    };
    this.nextTriviaRound(room);
  }

  nextTriviaRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'trivia-clash') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) {
      this.finishGame(room, gs.matchScores);
      return;
    }
    gs.currentQuestion = gs.questions[gs.round - 1];
    gs.subPhase = 'question';
    gs.answers = {};
    gs.roundGains = {};
    gs.startedAt = Date.now();
    gs.endsAt = Date.now() + 15000;

    // Schedule bot answers
    for (const p of room.players.values()) {
      if (p.isBot && this.canPlay(room, p.id)) {
        const delay = 2200 + Math.floor(Math.random() * 4200);
        this.schedule(room, () => {
          if (room.gameState?.subPhase !== 'question') return;
          const correct = Math.random() < 0.7;
          const opt = correct
            ? gs.currentQuestion.answer
            : (gs.currentQuestion.answer + 1 + Math.floor(Math.random() * 3)) % 4;
          this.submitTriviaAnswer(room, p.id, opt);
        }, delay);
      }
    }

    this.schedule(room, () => this.revealTriviaRound(room), 15000);
    this.broadcastRoom(room);
  }

  submitTriviaAnswer(room, userId, optionIndex) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'trivia-clash' || gs.subPhase !== 'question') return;
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex > 3 || !this.canPlay(room, userId)) return;
    if (gs.answers[userId] !== undefined) return;
    gs.answers[userId] = {
      option: Number(optionIndex),
      ms: Math.max(100, Date.now() - gs.startedAt),
    };
    const allIds = this.getTurnPlayers(room).map((pl) => pl.id);
    if (allIds.length && allIds.every((id) => gs.answers[id] !== undefined)) {
      this.revealTriviaRound(room);
    } else {
      this.broadcastRoom(room);
    }
  }

  revealTriviaRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'trivia-clash' || gs.subPhase === 'reveal') return;
    this.clearTimers(room);
    gs.subPhase = 'reveal';
    gs.endsAt = Date.now() + 4500;

    const correctIdx = gs.currentQuestion.answer;
    for (const p of this.getParticipants(room)) {
      const ans = gs.answers[p.id];
      if (ans && ans.option === correctIdx) {
        gs.streaks[p.id] = (gs.streaks[p.id] || 0) + 1;
        const speedBonus = Math.max(0, Math.round((15000 - ans.ms) / 250));
        const streakBonus = Math.min(60, (gs.streaks[p.id] - 1) * 20);
        const pts = 100 + speedBonus + streakBonus;
        p.score += pts;
        gs.matchScores[p.id] = (gs.matchScores[p.id] || 0) + pts;
        gs.roundGains[p.id] = pts;
      } else {
        gs.streaks[p.id] = 0;
        gs.roundGains[p.id] = 0;
      }
    }

    this.schedule(room, () => this.nextTriviaRound(room), 4500);
    this.broadcastRoom(room);
  }

  // ==================== 4. IMPOSTOR WORD (مين الجاسوس؟) ====================
  initImpostorWord(room) {
    const totalRounds = this.roundsSetting(room, 3, ROUND_LIMITS['impostor-word'].min, ROUND_LIMITS['impostor-word'].max);
    room.gameState = {
      type: 'impostor-word',
      round: 0,
      totalRounds,
      subPhase: 'clues', // clues | voting | impostor_guess | round_end
      wordObj: null,
      impostorId: null,
      clues: {}, // userId -> string
      votes: {}, // voterId -> targetId
      accusedId: null,
      impostorGuess: null,
      roundOutcome: null,
      matchScores: {},
      endsAt: null,
    };
    this.nextImpostorRound(room);
  }

  nextImpostorRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) {
      this.finishGame(room, gs.matchScores);
      return;
    }
    // Only connected match participants play: spectators/late joiners never
    // see the secret, never score, and are never picked as impostor.
    const players = this.getParticipants(room, { connectedOnly: true });
    if (players.length < 2) { this.finishGame(room, gs.matchScores); return; }
    gs.wordObj = this.pickVariant(room, 'impostor-word',
      () => IMPOSTOR_WORDS[Math.floor(Math.random() * IMPOSTOR_WORDS.length)],
      (w) => w.wordAr,
      () => {
        const base = IMPOSTOR_WORDS[Math.floor(Math.random() * IMPOSTOR_WORDS.length)];
        const q = [['في الليل','at Night'],['مع الأصدقاء','with Friends'],['في الشتاء','in Winter'],['في الصيف','in Summer'],['في المدرسة','at School'],['في السفر','while Traveling'],['في البيت','at Home'],['في رمضان','in Ramadan'],['يوم الجمعة','on Friday'],['في العيد','at Eid']][Math.floor(Math.random() * 10)];
        return { ...base, wordAr: `${base.wordAr} ${q[0]}`, wordEn: `${base.wordEn} ${q[1]}`, baseAr: base.wordAr, baseEn: base.wordEn };
      },
      IMPOSTOR_WORDS.length);
    gs.impostorId = players[Math.floor(Math.random() * players.length)].id;
    gs.subPhase = 'clues';
    gs.clues = {};
    gs.votes = {};
    gs.accusedId = null;
    gs.impostorGuess = null;
    gs.roundOutcome = null;
    gs.endsAt = Date.now() + 90000;

    // Bots submit simple clues automatically
    for (const p of players) {
      if (p.isBot) {
        this.schedule(room, () => {
          if (room.gameState?.subPhase !== 'clues') return;
          // Same clue pool for impostor and citizen bots: different
          // fixed lines told everyone exactly who the impostor was.
          const BOT_CLUES = ['شيء معروف ويحبه الكثير!', 'تلميح ذكي مرتبط بالتصنيف!', 'كلنا نعرفه زين!', 'يخطر على البال بسرعة!', 'من الأشياء المشهورة عندنا!'];
          gs.clues[p.id] = BOT_CLUES[Math.floor(Math.random() * BOT_CLUES.length)];
          this.checkImpostorCluesDone(room);
        }, 1800 + Math.random() * 2000);
      }
    }

    this.schedule(room, () => this.startImpostorVoting(room), 90000);
    this.broadcastRoom(room);
  }

  submitImpostorClue(room, userId, clueText) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'clues') return;
    if (!this.canPlay(room, userId)) return;
    const text = typeof clueText === 'string' ? clueText.trim().slice(0, 80) : '';
    if (!text || gs.clues[userId]) return; // first clue locks
    // A clue must never contain the secret word itself (that hands it to
    // the impostor verbatim). Reject without locking the clue slot.
    if (gs.wordObj && (textContainsSecret(text, gs.wordObj.wordAr, gs.wordObj.wordEn)
      || (gs.wordObj.baseAr && textContainsSecret(text, gs.wordObj.baseAr, gs.wordObj.baseEn)))) {
      gs.clueNotice = { userId, ar: 'تلميحك يحتوي الكلمة نفسها! اكتب تلميحًا ثانيًا بدونها.', en: 'Your clue contains the word itself! Write another clue without it.', ts: Date.now() };
      this.broadcastRoom(room);
      return;
    }
    gs.clueNotice = null;
    gs.clues[userId] = text;
    this.checkImpostorCluesDone(room);
  }

  checkImpostorCluesDone(room) {
    const gs = room.gameState;
    const allIds = this.getTurnPlayers(room).map((pl) => pl.id);
    if (allIds.length && allIds.every((id) => Boolean(gs.clues[id]))) {
      this.startImpostorVoting(room);
    } else {
      this.broadcastRoom(room);
    }
  }

  startImpostorVoting(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'clues') return;
    this.clearTimers(room);
    gs.subPhase = 'voting';
    gs.votes = {};
    gs.endsAt = Date.now() + 35000;

    const players = this.getParticipants(room, { connectedOnly: true });
    for (const p of players) {
      if (p.isBot) {
        this.schedule(room, () => {
          if (room.gameState?.subPhase !== 'voting') return;
          const others = players.filter((x) => x.id !== p.id);
          const pick = others[Math.floor(Math.random() * others.length)];
          if (pick) this.submitImpostorVote(room, p.id, pick.id);
        }, 1500 + Math.random() * 2500);
      }
    }

    this.schedule(room, () => this.resolveImpostorVotes(room), 35000);
    this.broadcastRoom(room);
  }

  submitImpostorVote(room, voterId, targetId) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'voting') return;
    if (typeof targetId !== 'string' || voterId === targetId || !this.canPlay(room, voterId) || !this.canPlay(room, targetId)) return;
    if (gs.votes[voterId]) return; // first vote locks
    gs.votes[voterId] = targetId;

    const allIds = this.getTurnPlayers(room).map((pl) => pl.id);
    if (allIds.length && allIds.every((id) => Boolean(gs.votes[id]))) {
      this.resolveImpostorVotes(room);
    } else {
      this.broadcastRoom(room);
    }
  }

  resolveImpostorVotes(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'voting') return;
    this.clearTimers(room);

    const tally = {};
    for (const targetId of Object.values(gs.votes)) {
      tally[targetId] = (tally[targetId] || 0) + 1;
    }
    const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    const top = sorted[0];
    const isTie = sorted.length > 1 && sorted[1][1] === top[1];
    gs.accusedId = !top || isTie ? null : top[0];

    if (gs.accusedId === gs.impostorId) {
      // Impostor caught! Give impostor one chance to guess the word
      gs.subPhase = 'impostor_guess';
      gs.endsAt = Date.now() + 18000;
      const imp = room.players.get(gs.impostorId);
      if (imp?.isBot) {
        this.schedule(room, () => this.submitImpostorFinalGuess(room, gs.impostorId, 'تخمين'), 2000);
      } else {
        this.schedule(room, () => this.finishImpostorRound(room, 'citizens'), 18000);
      }
      this.broadcastRoom(room);
    } else {
      this.finishImpostorRound(room, 'impostor_escaped');
    }
  }

  submitImpostorFinalGuess(room, userId, guessText) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase !== 'impostor_guess') return;
    if (userId !== gs.impostorId) return;
    if (typeof guessText !== 'string') return;
    gs.impostorGuess = guessText.trim().slice(0, 60);
    const norm = normalizeGuess(gs.impostorGuess);
    const right = guessMatches(gs.impostorGuess, gs.wordObj.wordAr, gs.wordObj.wordEn) || (gs.wordObj.baseAr && guessMatches(gs.impostorGuess, gs.wordObj.baseAr, gs.wordObj.baseEn));
    this.finishImpostorRound(room, right ? 'impostor_guessed' : 'citizens');
  }

  finishImpostorRound(room, outcome) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'impostor-word' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.roundOutcome = outcome;
    gs.endsAt = Date.now() + 5500;

    if (outcome === 'citizens') {
      for (const p of this.getParticipants(room)) {
        if (p.id !== gs.impostorId) {
          p.score += 100;
          gs.matchScores[p.id] = (gs.matchScores[p.id] || 0) + 100;
        }
      }
    } else {
      const imp = room.players.get(gs.impostorId);
      if (imp) {
        imp.score += 180;
        gs.matchScores[imp.id] = (gs.matchScores[imp.id] || 0) + 180;
      }
    }

    this.schedule(room, () => this.nextImpostorRound(room), 5500);
    this.broadcastRoom(room);
  }

  // ==================== 5. TIC-TAC-TOE PRO ====================
  initTicTacToe(room) {
    const players = this.getParticipants(room, { connectedOnly: true });
    const size = Number(room.settings.gridSize) === 4 ? 4 : 3;
    const seats = [players[0].id, players[1].id];
    room.gameState = {
      type: 'tic-tac-toe',
      size,
      board: Array(size * size).fill(null),
      seats,
      turn: 0,
      winner: null, // null | 0 | 1 | 'draw'
      winningLine: [],
      matchScores: { [seats[0]]: 0, [seats[1]]: 0 },
      endsAt: null,
    };
    this.armTicTacToeTimer(room);
    this.maybeTriggerTicTacToeBot(room);
  }

  getTicTacToeLines(size) {
    const lines = [];
    for (let r = 0; r < size; r++) {
      lines.push(Array.from({ length: size }, (_, c) => r * size + c));
    }
    for (let c = 0; c < size; c++) {
      lines.push(Array.from({ length: size }, (_, r) => r * size + c));
    }
    lines.push(Array.from({ length: size }, (_, i) => i * size + i));
    lines.push(Array.from({ length: size }, (_, i) => i * size + (size - 1 - i)));
    return lines;
  }

  checkTicTacToeWin(board, size) {
    for (const line of this.getTicTacToeLines(size)) {
      const first = board[line[0]];
      if (first !== null && line.every((idx) => board[idx] === first)) {
        return { winner: first, line };
      }
    }
    if (board.every((x) => x !== null)) return { winner: 'draw', line: [] };
    return null;
  }

  // AFK guard: 30s per move, then a random legal move is played.
  armTicTacToeTimer(room, ms = 30000) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'tic-tac-toe' || gs.winner !== null) return;
    this.clearTimers(room);
    gs.endsAt = Date.now() + ms;
    const turnAtArm = gs.turn;
    this.schedule(room, () => {
      if (room.gameState !== gs || gs.winner !== null || gs.turn !== turnAtArm) return;
      const empty = gs.board.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);
      if (!empty.length) return;
      this.playTicTacToeCell(room, gs.seats[gs.turn], empty[Math.floor(Math.random() * empty.length)]);
    }, ms);
  }

  playTicTacToeCell(room, userId, idx) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'tic-tac-toe' || gs.winner !== null) return;
    if (gs.seats[gs.turn] !== userId) return;
    if (!Number.isInteger(idx) || idx < 0 || idx >= gs.board.length || gs.board[idx] !== null) return;

    gs.board[idx] = gs.turn;
    const res = this.checkTicTacToeWin(gs.board, gs.size);
    if (res) {
      gs.winner = res.winner;
      gs.winningLine = res.line;
      this.resetReady(room); // rematch needs everyone ready again
      gs.endsAt = null;
      this.clearTimers(room);
      if (res.winner === 0 || res.winner === 1) {
        const winId = gs.seats[res.winner];
        const wp = room.players.get(winId);
        if (wp) wp.score += 100;
        gs.matchScores[winId] = (gs.matchScores[winId] || 0) + 100;
      }
      this.awardLeaderboard(room, gs.seats.filter((id) => !room.matchParticipants || room.matchParticipants.has(id)).map((id) => {
        const p = room.players.get(id) || room.matchParticipantInfo?.[id] || { id, name: 'لاعب', avatar: null, isBot: false };
        return { id: p.id, name: p.name, avatar: p.avatar, isBot: p.isBot, matchScore: gs.matchScores[id] || 0 };
      })).catch((e)=>console.error('[ZZUE] award:',e?.message));
    } else {
      gs.turn = gs.turn === 0 ? 1 : 0;
      this.armTicTacToeTimer(room);
      this.maybeTriggerTicTacToeBot(room);
    }
    this.broadcastRoom(room);
  }

  rematchBoardGame(room, userId, swap = false) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'tic-tac-toe' || gs.winner === null) return { ok: false };
    if (!gs.seats.includes(userId) && room.hostId !== userId) return { ok: false };
    const gate = this.readyGate(room, gs.seats);
    if (!gate.ok) return this.readyGateError(gate);
    const seats = swap ? [gs.seats[1], gs.seats[0]] : [...gs.seats];
    this.clearTimers(room);
    room.matchStartedAt = Date.now();
    this.newMatchId(room);
    // A seat whose player left/was kicked gets a bot, never a ghost id.
    for (let i = 0; i < seats.length; i += 1) {
      if (!room.players.has(seats[i])) {
        const botId = `bot-${Date.now()}-ttt${i}`;
        room.players.set(botId, {
          id: botId, socketId: null, name: 'بوت ذكي', avatar: null,
          color: AVATAR_COLORS[(room.players.size + 2) % AVATAR_COLORS.length],
          ready: true, spectator: false, score: 0, isBot: true, connected: true,
        });
        seats[i] = botId;
      }
    }
    room.matchParticipants = new Set(seats);
    room.matchStartScores = {};
    for (const id of seats) room.matchStartScores[id] = room.players.get(id)?.score || 0;
    room.matchParticipantInfo = {};
    for (const id of seats) {
      const pl = room.players.get(id);
      if (pl) room.matchParticipantInfo[id] = { id: pl.id, name: pl.name, avatar: pl.avatar, color: pl.color, isBot: pl.isBot };
    }
    room.gameState = {
      type: 'tic-tac-toe', size: gs.size, board: Array(gs.size * gs.size).fill(null),
      seats, turn: 0, winner: null, winningLine: [], matchScores: {}, endsAt: null,
    };
    this.armTicTacToeTimer(room);
    this.broadcastRoom(room);
    this.maybeTriggerTicTacToeBot(room);
    return { ok: true };
  }

  maybeTriggerTicTacToeBot(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'tic-tac-toe' || gs.winner !== null) return;
    const botId = gs.seats[gs.turn];
    const p = room.players.get(botId);
    if (!p?.isBot) return;

    this.schedule(room, () => {
      const empty = gs.board.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);
      if (empty.length === 0) return;
      const tryCell = (i, who) => {
        const copy = [...gs.board];
        copy[i] = who;
        return this.checkTicTacToeWin(copy, gs.size)?.winner === who;
      };
      let move = empty.find((i) => tryCell(i, gs.turn));
      if (move === undefined) move = empty.find((i) => tryCell(i, 1 - gs.turn));
      if (move === undefined && gs.size === 3 && gs.board[4] === null) move = 4;
      if (move === undefined) move = empty[Math.floor(Math.random() * empty.length)];
      this.playTicTacToeCell(room, botId, move);
    }, 550);
  }

  // ==================== 6. REACTION ARENA ====================
  initReactionArena(room) {
    const totalRounds = this.roundsSetting(room, 5, ROUND_LIMITS['reaction-arena'].min, ROUND_LIMITS['reaction-arena'].max);
    room.gameState = {
      type: 'reaction-arena',
      round: 0,
      totalRounds,
      subPhase: 'waiting', // waiting | go | round_end
      goAt: null,
      targetColor: null,
      times: {}, // userId -> number (ms) | 'false_start'
      roundWinnerId: null,
      matchScores: {},
      endsAt: null,
    };
    this.nextReactionRound(room);
  }

  nextReactionRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'reaction-arena') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) {
      this.finishGame(room, gs.matchScores);
      return;
    }
    gs.subPhase = 'waiting';
    gs.goAt = null;
    const pick = this.pickVariant(room, 'reaction-round',
      () => ({
        color: REACTION_COLORS[Math.floor(Math.random() * REACTION_COLORS.length)].id,
        delay: 1800 + Math.floor(Math.random() * 15) * 200,
      }),
      (v) => `${v.color}|${v.delay}`,
      () => ({
        color: REACTION_COLORS[Math.floor(Math.random() * REACTION_COLORS.length)].id,
        delay: 1800 + Math.floor(Math.random() * 2800),
      }),
      REACTION_COLORS.length * 15);
    gs.targetColor = pick.color;
    gs.times = {};
    gs.roundWinnerId = null;
    gs.endsAt = null;

    const delay = pick.delay;
    this.schedule(room, () => {
      if (room.gameState?.type !== 'reaction-arena' || room.gameState?.subPhase !== 'waiting') return;
      gs.subPhase = 'go';
      gs.goAt = Date.now();
      gs.endsAt = Date.now() + 4000;

      // Bots react between 220ms and 390ms
      for (const p of room.players.values()) {
        if (p.isBot && this.canPlay(room, p.id)) {
          const botMs = 220 + Math.floor(Math.random() * 170);
          this.schedule(room, () => this.tapReaction(room, p.id, gs.targetColor), botMs);
        }
      }

      this.schedule(room, () => this.finishReactionRound(room), 4000);
      this.broadcastRoom(room);
    }, delay);

    this.broadcastRoom(room);
  }

  tapReaction(room, userId, colorId) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'reaction-arena' || !this.canPlay(room, userId)) return;
    if (gs.times[userId] !== undefined) return;

    if (gs.subPhase === 'waiting') {
      gs.times[userId] = 'false_start';
      const allIds = this.getTurnPlayers(room).map((pl) => pl.id);
      if (allIds.length && allIds.every((id) => gs.times[id] !== undefined)) {
        this.finishReactionRound(room);
      } else {
        this.broadcastRoom(room);
      }
      return;
    }

    if (gs.subPhase === 'go') {
      gs.times[userId] = colorId === gs.targetColor
        ? Math.max(40, Date.now() - gs.goAt)
        : 'wrong_color';
      const allIds = this.getTurnPlayers(room).map((pl) => pl.id);
      if (allIds.length && allIds.every((id) => gs.times[id] !== undefined)) {
        this.finishReactionRound(room);
      } else {
        this.broadcastRoom(room);
      }
    }
  }

  finishReactionRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'reaction-arena' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.endsAt = Date.now() + 3500;

    const valid = Object.entries(gs.times)
      .filter(([, v]) => typeof v === 'number')
      .sort((a, b) => a[1] - b[1]);

    const rewards = [100, 65, 40, 20];
    valid.forEach(([uid], idx) => {
      const pts = rewards[idx] || 15;
      const p = room.players.get(uid);
      if (p) p.score += pts;
      gs.matchScores[uid] = (gs.matchScores[uid] || 0) + pts;
    });
    gs.roundWinnerId = valid[0]?.[0] || null;

    this.schedule(room, () => this.nextReactionRound(room), 3500);
    this.broadcastRoom(room);
  }

  // ==================== NEW COOPERATIVE GAMES ====================
  // Content never repeats in a room: every item/variant key is tracked in
  // room.usedContent; procedural variants (modifiers, random prices, clue
  // orders, random codes) make exact repeats effectively impossible.
  // Never-repeat picker: used keys live on the room for the whole room
  // session (across matches). When a finite bank is exhausted, makeVariant
  // generates a new procedural variant (adjective/qualifier/descriptor/
  // combination) instead of ever repeating an exact item.
  pickVariant(room, key, make, keyOf, makeVariant = null, totalVariants = Infinity) {
    room.usedContent = room.usedContent || {};
    const used = room.usedContent[key] || (room.usedContent[key] = new Set());
    const tryMake = (fn) => {
      for (let attempt = 0; attempt < 1000; attempt += 1) {
        const item = fn();
        const k = keyOf(item);
        if (!used.has(k)) { used.add(k); return item; }
      }
      return null;
    };
    if (used.size < totalVariants) {
      const item = tryMake(make);
      if (item) return item;
    }
    if (makeVariant) {
      const variant = tryMake(makeVariant);
      if (variant) return variant;
    }
    // Never recycle used keys (Firas: content must not repeat, even after
    // a bank is exhausted). Keep generating variants; variant spaces are
    // combinatorial (modifier pairs/prices/layouts), so a fresh key is
    // found long before this loop ends. Only if a maker literally cannot
    // produce anything new do we return its output rather than crash a
    // timer and kill the server.
    for (let round = 0; round < 20; round += 1) {
      const item = tryMake(makeVariant || make) || tryMake(make);
      if (item) return item;
    }
    return (makeVariant || make)();
  }

  usedSet(room, key) {
    room.usedContent = room.usedContent || {};
    const set = room.usedContent[key] || (room.usedContent[key] = new Set());
    // No eviction: dropping old keys would let content repeat inside the
    // room session, which Firas forbids. Keys are short strings and idle
    // rooms are pruned whole.
    return set;
  }

  addScore(room, gs, userId, pts) {
    if (!this.canPlay(room, userId)) return;
    const p = room.players.get(userId);
    if (p) p.score += pts;
    gs.matchScores[userId] = (gs.matchScores[userId] || 0) + pts;
  }

  teamAward(room, gs, pts, bonusUserId = null, bonus = 0) {
    // Team match: the scoring player's whole team (humans + bots) earns the
    // points, the scorer earns the bonus; the other team earns nothing.
    // A collective award with no scorer earns nothing in a team match.
    if (room.matchTeams) {
      const team = bonusUserId ? room.matchTeams[bonusUserId] : null;
      if (!team) return;
      for (const id of Object.keys(room.matchTeams)) {
        if (room.matchTeams[id] === team && room.players.has(id)) {
          this.addScore(room, gs, id, pts + (id === bonusUserId ? bonus : 0));
        }
      }
      return;
    }
    // Co-op points go to human participants from match start (incl. a
    // participant briefly disconnected), never spectators/late joiners.
    for (const p of this.getHumanPlayers(room).filter((pl) => this.canPlay(room, pl.id))) {
      this.addScore(room, gs, p.id, pts + (p.id === bonusUserId ? bonus : 0));
    }
  }

  roundsSetting(room, fallback, min = 1, max = 8) {
    return Math.min(max, Math.max(min, Number(room.settings.rounds) || fallback));
  }

  // ---- فك الشفرة الجماعي ----
  initCodeBreaker(room) {
    room.gameState = {
      type: 'code-breaker', round: 0, totalRounds: this.roundsSetting(room, 3, 1, 6),
      subPhase: 'playing', code: null, guesses: [], maxAttempts: 8,
      won: false, matchScores: {}, endsAt: null,
    };
    this.nextCodeRound(room);
  }

  nextCodeRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'code-breaker') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) { this.finishGame(room, gs.matchScores); return; }
    gs.code = this.pickVariant(room, 'code-breaker',
      () => shuffle(CODE_COLORS.map((c) => c.id)).slice(0, 4),
      (code) => code.join(','),
      () => Array.from({ length: 4 }, () => CODE_COLORS[Math.floor(Math.random() * CODE_COLORS.length)].id),
      1680); // P(8,4) distinct codes, then repeat-color codes
    gs.guesses = [];
    gs.won = false;
    gs.subPhase = 'playing';
    gs.endsAt = Date.now() + 180000;
    this.schedule(room, () => this.finishCodeRound(room, false), 180000);
    // Bots share at most 2 guesses per code so they cannot burn the team's
    // 8 attempts, and they wait so humans lead.
    gs.botGuessesLeft = 2;
    for (const bot of [...room.players.values()].filter((pl) => pl.isBot && this.canPlay(room, pl.id))) {
      [45000, 90000].forEach((delay) => {
        this.schedule(room, () => {
          if (room.gameState?.type !== 'code-breaker' || room.gameState.subPhase !== 'playing') return;
          if ((gs.botGuessesLeft || 0) <= 0) return;
          gs.botGuessesLeft -= 1;
          this.submitCodeGuess(room, bot.id, shuffle(CODE_COLORS.map((c) => c.id)).slice(0, 4));
        }, delay + Math.random() * 8000);
      });
    }
    this.broadcastRoom(room);
  }

  submitCodeGuess(room, userId, colors) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'code-breaker' || gs.subPhase !== 'playing' || !this.canPlay(room, userId)) return;
    if (!Array.isArray(colors) || colors.length !== 4) return;
    if (!colors.every((c) => CODE_COLORS.some((x) => x.id === c))) return;
    // One player cannot burn all team attempts instantly. Malformed guesses
    // above do not consume the cooldown.
    if (!this.allowAction(room, userId, 'code-guess', 1, 3000)) return;
    let exact = 0;
    const codeRest = {};
    const guessRest = {};
    colors.forEach((c, i) => {
      if (gs.code[i] === c) exact += 1;
      else {
        codeRest[gs.code[i]] = (codeRest[gs.code[i]] || 0) + 1;
        guessRest[c] = (guessRest[c] || 0) + 1;
      }
    });
    let partial = 0;
    for (const c of Object.keys(guessRest)) partial += Math.min(guessRest[c], codeRest[c] || 0);
    gs.guesses.push({ by: userId, colors: [...colors], exact, partial });
    if (exact === 4) { this.finishCodeRound(room, true, userId); return; }
    if (gs.guesses.length >= gs.maxAttempts) { this.finishCodeRound(room, false); return; }
    this.broadcastRoom(room);
  }

  finishCodeRound(room, won, winnerId = null) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'code-breaker' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.won = won;
    gs.endsAt = Date.now() + 4000;
    if (won) {
      const pts = 60 + (gs.maxAttempts - gs.guesses.length) * 15;
      this.teamAward(room, gs, pts, winnerId, 30);
      if (!room.matchTeams && winnerId && room.players.get(winnerId)?.isBot) this.addScore(room, gs, winnerId, pts + 30);
    }
    this.schedule(room, () => this.nextCodeRound(room), 4000);
    this.broadcastRoom(room);
  }

  // ---- الصورة المشوشة ----
  initPixelReveal(room) {
    room.gameState = {
      type: 'pixel-reveal', round: 0, totalRounds: this.roundsSetting(room, 5),
      subPhase: 'playing', scene: null, modifier: null, startedAt: null,
      wrongGuesses: [], wrongCounts: {}, guessedBy: null, matchScores: {}, endsAt: null,
    };
    this.nextPixelRound(room);
  }

  nextPixelRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'pixel-reveal') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) { this.finishGame(room, gs.matchScores); return; }
    const pick = this.pickVariant(room, 'pixel-reveal', () => ({
      scene: PIXEL_SCENES[Math.floor(Math.random() * PIXEL_SCENES.length)],
      modifier: PIXEL_MODIFIERS[Math.floor(Math.random() * PIXEL_MODIFIERS.length)],
      flip: Math.random() < 0.5,
      count: 1,
    }), (v) => (v.count > 1 || v.variant ? `${v.scene.ar}|${v.modifier.id}|${v.flip ? 1 : 0}|${v.count}` : v.scene.ar),
    () => ({
      scene: PIXEL_SCENES[Math.floor(Math.random() * PIXEL_SCENES.length)],
      modifier: PIXEL_MODIFIERS[Math.floor(Math.random() * PIXEL_MODIFIERS.length)],
      flip: Math.random() < 0.5,
      count: 2 + Math.floor(Math.random() * 4),
      variant: true,
    }),
    PIXEL_SCENES.length);
    gs.scene = pick.scene;
    gs.modifier = pick.modifier;
    gs.flip = pick.flip;
    gs.sceneCount = pick.count || 1;
    gs.wrongGuesses = [];
    gs.wrongCounts = {};
    gs.guessedBy = null;
    gs.subPhase = 'playing';
    gs.startedAt = Date.now();
    gs.endsAt = Date.now() + 30000;
    this.schedule(room, () => this.finishPixelRound(room, null), 30000);
    for (const bot of [...room.players.values()].filter((pl) => pl.isBot && this.canPlay(room, pl.id))) {
      this.schedule(room, () => {
        if (room.gameState?.type !== 'pixel-reveal' || room.gameState.subPhase !== 'playing') return;
        const guess = Math.random() < 0.18 ? gs.scene.ar
          : PIXEL_SCENES[Math.floor(Math.random() * PIXEL_SCENES.length)].ar;
        this.submitPixelGuess(room, bot.id, guess);
      }, 22000 + Math.random() * 6000);
    }
    this.broadcastRoom(room);
  }

  submitPixelGuess(room, userId, raw) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'pixel-reveal' || gs.subPhase !== 'playing' || !this.canPlay(room, userId)) return;
    const text = typeof raw === 'string' ? raw.trim().slice(0, 40) : '';
    if (!text) return; // empty/malformed guesses never consume cooldown
    if ((gs.wrongCounts?.[userId] || 0) >= 8) return;
    if (!this.allowAction(room, userId, 'pixel-guess', 1, 2000)) return;
    if (guessMatches(text, gs.scene.ar, gs.scene.en)) {
      this.finishPixelRound(room, userId);
      return;
    }
    gs.wrongCounts[userId] = (gs.wrongCounts[userId] || 0) + 1;
    // A "wrong" guess that embeds the answer in a sentence must not be
    // broadcast verbatim to opponents/teammates.
    gs.wrongGuesses.push({ by: userId, text: textContainsSecret(text, gs.scene.ar, gs.scene.en) ? '•••' : text });
    if (gs.wrongGuesses.length > 12) gs.wrongGuesses = gs.wrongGuesses.slice(-12);
    const turnIds = this.getTurnPlayers(room).map((pl) => pl.id);
    if (turnIds.length && turnIds.every((id) => (gs.wrongCounts[id] || 0) >= 8)) {
      this.finishPixelRound(room, null);
      return;
    }
    this.broadcastRoom(room);
  }

  finishPixelRound(room, winnerId) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'pixel-reveal' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.guessedBy = winnerId;
    gs.endsAt = Date.now() + 3500;
    if (winnerId) {
      const elapsed = Math.floor((Date.now() - gs.startedAt) / 1000);
      const pts = Math.max(30, 150 - elapsed * 4);
      this.teamAward(room, gs, pts, winnerId, 40);
      if (!room.matchTeams && winnerId && room.players.get(winnerId)?.isBot) this.addScore(room, gs, winnerId, pts + 40);
    }
    this.schedule(room, () => this.nextPixelRound(room), 3500);
    this.broadcastRoom(room);
  }

  // ---- سلسلة الكلمات ----
  initWordChain(room) {
    const humans = this.getTurnPlayers(room);
    // Curated starters only: the full dictionary pool produced garbage
    // starters mined from quiz text («هقار», «كوانتك»...).
    const pool = [...new Set([...WORD_CHAIN_STARTERS, ...DRAW_WORDS.map((w) => w.ar)])]
      .filter((w) => !w.includes(' ')); // single-word starters only
    const roomWords = this.usedSet(room, 'word-chain-words');
    const starter = this.pickVariant(room, 'word-chain-starter',
      () => pool[Math.floor(Math.random() * pool.length)], (w) => normalizeGuess(w),
      () => `${pool[Math.floor(Math.random() * pool.length)]} ${pool[Math.floor(Math.random() * pool.length)]}`,
      pool.length);
    roomWords.add(normalizeGuess(starter));
    room.gameState = {
      type: 'word-chain', round: 1, totalRounds: 1, subPhase: 'playing',
      chain: [{ word: starter, by: null }],
      usedWords: [normalizeGuess(starter)],
      order: humans.map((p) => p.id), turnIndex: 0,
      notice: null, matchScores: {}, endsAt: null,
    };
    this.armWordChainTimer(room);
    this.maybeBotChain(room);
    this.broadcastRoom(room);
  }

  maybeBotChain(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'word-chain' || gs.subPhase !== 'playing') return;
    const order = this.getTurnPlayers(room).map((pl) => pl.id);
    gs.order = order;
    const currentId = order[gs.turnIndex % Math.max(1, order.length)];
    const bot = room.players.get(currentId);
    if (!bot?.isBot) return;
    this.schedule(room, () => {
      if (room.gameState !== gs || gs.subPhase !== 'playing') return;
      const need = this.chainNeedLetter(gs.chain[gs.chain.length - 1].word);
      const roomWords = this.usedSet(room, 'word-chain-words');
      const candidates = [...ARABIC_DICTIONARY].filter(
        (w) => w.startsWith(need) && w.length >= 3 && !gs.usedWords.includes(w) && !roomWords.has(w),
      );
      if (candidates.length) {
        this.submitChainWord(room, bot.id, candidates[Math.floor(Math.random() * candidates.length)]);
      } else {
        // Bot has no word for this letter: skip its turn, game continues.
        const order2 = this.getTurnPlayers(room).map((pl) => pl.id);
        if (order2.length > 1) {
          gs.turnIndex = (gs.turnIndex + 1) % order2.length;
          this.armWordChainTimer(room);
          this.maybeBotChain(room);
          this.broadcastRoom(room);
        }
      }
    }, 1800 + Math.random() * 2000);
  }

  // Letters no Arabic word starts with map to their base letter, so a word
  // ending in ء/ئ/ؤ (سماء، ماء، شيء) never makes the next turn impossible.
  chainNeedLetter(word) {
    const last = normalizeGuess(word).slice(-1);
    return { 'ء': 'ا', 'ئ': 'ي', 'ؤ': 'و' }[last] || last;
  }

  wordChainTurnSeconds(gs) {
    return Math.max(8, 20 - Math.floor(gs.chain.length / 4));
  }

  armWordChainTimer(room) {
    const gs = room.gameState;
    this.clearTimers(room);
    gs.endsAt = Date.now() + this.wordChainTurnSeconds(gs) * 1000;
    this.schedule(room, () => {
      if (room.gameState?.type !== 'word-chain' || room.gameState.subPhase !== 'playing') return;
      gs.subPhase = 'round_end';
      gs.endsAt = Date.now() + 4000;
      if (gs.chain.length > 1) this.teamAward(room, gs, gs.chain.length * 5, gs.chain[gs.chain.length - 1]?.by || null);
      this.schedule(room, () => this.finishGame(room, gs.matchScores), 4000);
      this.broadcastRoom(room);
    }, this.wordChainTurnSeconds(gs) * 1000);
  }

  submitChainWord(room, userId, raw) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'word-chain' || gs.subPhase !== 'playing') return;
    const order = this.getTurnPlayers(room).map((pl) => pl.id);
    if (!order.length) return;
    gs.order = order;
    const currentId = order[gs.turnIndex % order.length];
    if (userId !== currentId) return;
    const word = String(raw || '').trim().slice(0, 30);
    const norm = normalizeGuess(word);
    const lastWord = gs.chain[gs.chain.length - 1].word;
    const need = this.chainNeedLetter(lastWord);
    const fail = (ar, en) => {
      gs.notice = { userId, ar, en, ts: Date.now() };
      this.broadcastRoom(room);
    };
    if (norm.length < 2) return fail('الكلمة قصيرة مرة، اكتب كلمة من حرفين على الأقل', 'Too short — at least 2 letters');
    if (!isDictionaryWord(word)) return fail('هذه مو كلمة معروفة، اكتب كلمة عربية حقيقية', 'Not a known Arabic word');
    if (this.chainNeedLetter(norm.slice(0, 1) + 'x') !== need && !norm.startsWith(need)) return fail(`لازم تبدأ بحرف «${need}»`, `Must start with “${need}”`);
    if (gs.usedWords.includes(norm) || this.usedSet(room, 'word-chain-words').has(norm)) return fail('هذه الكلمة انقالت قبل في هالغرفة، اختر غيرها', 'Already used in this room — pick another');
    this.usedSet(room, 'word-chain-words').add(norm);
    gs.usedWords.push(norm);
    gs.chain.push({ word, by: userId });
    gs.notice = null;
    this.addScore(room, gs, userId, 10);
    gs.turnIndex = (gs.turnIndex + 1) % order.length;
    this.armWordChainTimer(room);
    this.maybeBotChain(room);
    this.broadcastRoom(room);
  }

  // ---- الذاكرة الجماعية ----
  initMemorySequence(room) {
    room.gameState = {
      type: 'memory-sequence', round: 0, totalRounds: 0, subPhase: 'showing',
      sequence: [], pressIndex: 0, currentPlayerId: null, lastPressed: null,
      failed: false, matchScores: {}, endsAt: null,
    };
    this.nextMemoryRound(room);
  }

  nextMemoryRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'memory-sequence') return;
    this.clearTimers(room);
    // Sequence never repeats in the room: choose the next pad so the full
    // sequence key is new (also across matches).
    const usedSeq = this.usedSet(room, 'memory-sequence');
    // Append pads until the full sequence is new in this room (a fresh
    // match may need a longer starting sequence once short ones are used).
    for (let extra = 0; extra < 6; extra += 1) {
      let pad = Math.floor(Math.random() * 4);
      for (let attempt = 0; attempt < 4; attempt += 1) {
        if (!usedSeq.has([...gs.sequence, pad].join(','))) break;
        pad = (pad + 1) % 4;
      }
      gs.sequence.push(pad);
      if (!usedSeq.has(gs.sequence.join(','))) break;
    }
    usedSeq.add(gs.sequence.join(','));
    gs.round = gs.sequence.length;
    gs.pressIndex = 0;
    gs.failed = false;
    gs.subPhase = 'showing';
    gs.currentPlayerId = null;
    gs.lastPressed = null;
    const showMs = gs.sequence.length * 650 + 700;
    gs.endsAt = Date.now() + showMs;
    this.schedule(room, () => {
      if (room.gameState?.type !== 'memory-sequence') return;
      gs.subPhase = 'input';
      this.armMemoryInput(room);
      this.maybeBotMemory(room);
      this.broadcastRoom(room);
    }, showMs);
    this.broadcastRoom(room);
  }

  maybeBotMemory(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'memory-sequence' || gs.subPhase !== 'input') return;
    const bot = room.players.get(gs.currentPlayerId);
    if (!bot?.isBot) return;
    this.schedule(room, () => {
      if (room.gameState !== gs || gs.subPhase !== 'input' || gs.currentPlayerId !== bot.id) return;
      const correct = gs.sequence[gs.pressIndex];
      const pad = Math.random() < 0.85 ? correct : Math.floor(Math.random() * 4);
      this.pressMemoryPad(room, bot.id, pad);
    }, 900 + Math.random() * 900);
  }

  armMemoryInput(room) {
    const gs = room.gameState;
    const humans = this.getTurnPlayers(room);
    // Nobody connected: still arm the fail timer so the game can never
    // soft-lock with no current player and no timer.
    gs.currentPlayerId = humans.length ? humans[gs.pressIndex % humans.length].id : null;
    this.clearTimers(room);
    gs.endsAt = Date.now() + 10000;
    this.schedule(room, () => this.failMemory(room), 10000);
  }

  pressMemoryPad(room, userId, pad) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'memory-sequence' || gs.subPhase !== 'input') return;
    if (userId !== gs.currentPlayerId) return;
    if (typeof pad !== 'number' && typeof pad !== 'string') return;
    const padIndex = Number(pad);
    if (!Number.isInteger(padIndex) || padIndex < 0 || padIndex > 3) return;
    gs.lastPressed = { pad: padIndex, by: userId, ts: Date.now() };
    if (padIndex !== gs.sequence[gs.pressIndex]) { this.failMemory(room); return; }
    this.addScore(room, gs, userId, 5);
    gs.pressIndex += 1;
    if (gs.pressIndex >= gs.sequence.length) {
      this.clearTimers(room);
      gs.subPhase = 'round_end';
      gs.currentPlayerId = null;
      this.teamAward(room, gs, 20, userId);
      if (gs.sequence.length >= MEMORY_SEQUENCE_MAX) {
        // Win cap: without it perfect play farmed unbounded leaderboard
        // points in a single match (sequence/points grew forever).
        gs.completed = true;
        this.teamAward(room, gs, 100, userId);
        gs.endsAt = Date.now() + 4000;
        this.schedule(room, () => this.finishGame(room, gs.matchScores), 4000);
      } else {
        gs.endsAt = Date.now() + 1600;
        this.schedule(room, () => this.nextMemoryRound(room), 1600);
      }
      this.broadcastRoom(room);
      return;
    }
    this.armMemoryInput(room);
    this.maybeBotMemory(room);
    this.broadcastRoom(room);
  }

  failMemory(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'memory-sequence' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.failed = true;
    gs.currentPlayerId = null;
    gs.endsAt = Date.now() + 4000;
    this.schedule(room, () => this.finishGame(room, gs.matchScores), 4000);
    this.broadcastRoom(room);
  }

  // ---- خمّن السعر ----
  initGuessPrice(room) {
    room.gameState = {
      type: 'guess-price', round: 0, totalRounds: this.roundsSetting(room, 5),
      subPhase: 'playing', product: null, price: null, guesses: {},
      roundGains: {}, matchScores: {}, endsAt: null,
    };
    this.nextPriceRound(room);
  }

  nextPriceRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'guess-price') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) { this.finishGame(room, gs.matchScores); return; }
    const pick = this.pickVariant(room, 'guess-price', () => {
      const product = PRICE_PRODUCTS[Math.floor(Math.random() * PRICE_PRODUCTS.length)];
      const price = Math.max(5, Math.round(product.min + Math.random() * (product.max - product.min)));
      return { product, price };
    }, (v) => (v.variant ? `${v.product.ar}|${v.price}` : v.product.ar),
    () => {
      const base = PRICE_PRODUCTS[Math.floor(Math.random() * PRICE_PRODUCTS.length)];
      const desc = [['أحمر','Red'],['أزرق','Blue'],['ذهبي','Gold'],['فضي','Silver'],['كبير','Large'],['صغير','Small'],['إصدار خاص','Special Edition'],['فاخر','Luxury'],['رياضي','Sport'],['كلاسيك','Classic']][Math.floor(Math.random() * 10)];
      const price = Math.max(5, Math.round(base.min + Math.random() * (base.max - base.min)));
      return { product: { ...base, ar: `${base.ar} ${desc[0]}`, en: `${base.en} ${desc[1]}` }, price, variant: true };
    },
    PRICE_PRODUCTS.length);
    gs.product = pick.product;
    gs.price = pick.price;
    gs.guesses = {};
    gs.roundGains = {};
    gs.subPhase = 'playing';
    gs.endsAt = Date.now() + 25000;
    this.schedule(room, () => this.finishPriceRound(room), 25000);
    for (const bot of [...room.players.values()].filter((pl) => pl.isBot && this.canPlay(room, pl.id))) {
      this.schedule(room, () => {
        if (room.gameState?.type !== 'guess-price' || room.gameState.subPhase !== 'playing') return;
        const guess = Math.round((gs.product.min + Math.random() * (gs.product.max - gs.product.min)) / 5) * 5;
        this.submitPriceGuess(room, bot.id, guess);
      }, 3000 + Math.random() * 6000);
    }
    this.broadcastRoom(room);
  }

  submitPriceGuess(room, userId, raw) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'guess-price' || gs.subPhase !== 'playing' || !this.canPlay(room, userId)) return;
    if (gs.guesses[userId] !== undefined) return; // guess is locked once submitted
    if (typeof raw !== 'number' && typeof raw !== 'string') return;
    const value = Math.round(Number(raw));
    if (!Number.isFinite(value) || value <= 0 || value > 1000000) return;
    gs.guesses[userId] = value;
    const humans = this.getTurnPlayers(room);
    if (humans.length && humans.every((p) => gs.guesses[p.id] !== undefined)) {
      this.finishPriceRound(room);
      return;
    }
    this.broadcastRoom(room);
  }

  finishPriceRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'guess-price' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.endsAt = Date.now() + 4500;
    const entries = Object.entries(gs.guesses)
      .map(([uid, guess]) => ({ uid, guess, diff: Math.abs(guess - gs.price) / gs.price }))
      .sort((a, b) => a.diff - b.diff);
    entries.forEach((entry) => {
      // Equal closeness earns equal points (no order penalty on ties);
      // rank only breaks by diff itself.
      const rank = entries.filter((e) => e.diff < entry.diff - 1e-9).length;
      const pts = Math.max(10, Math.round(150 * (1 - Math.min(entry.diff, 1))) - rank * 10);
      gs.roundGains[entry.uid] = pts;
      this.addScore(room, gs, entry.uid, pts);
    });
    this.schedule(room, () => this.nextPriceRound(room), 4500);
    this.broadcastRoom(room);
  }

  // ---- من أنا؟ ----
  initWhoAmI(room) {
    room.gameState = {
      type: 'who-am-i', round: 0, totalRounds: this.roundsSetting(room, 5),
      subPhase: 'playing', entry: null, clueOrder: [], cluesShown: 1,
      wrongGuesses: [], wrongCounts: {}, guessedBy: null, startedAt: null,
      matchScores: {}, endsAt: null,
    };
    this.nextWhoRound(room);
  }

  nextWhoRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'who-am-i') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) { this.finishGame(room, gs.matchScores); return; }
    // Entry first (never repeats until bank exhausted), then clue-order
    // variants; presentation set guarantees exact entry+order never repeats.
    const presentations = this.usedSet(room, 'who-presentation');
    let pick = null;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      pick = this.pickVariant(room, 'who-am-i', () => ({
        entry: WHO_AM_I[Math.floor(Math.random() * WHO_AM_I.length)],
        clueOrder: shuffle([0, 1, 2]),
      }), (v) => (v.variant ? `${v.entry.ar}|${v.clueOrder.join('')}` : v.entry.ar),
      () => ({
        entry: WHO_AM_I[Math.floor(Math.random() * WHO_AM_I.length)],
        clueOrder: shuffle([0, 1, 2]),
        variant: true,
      }),
      WHO_AM_I.length);
      const presentation = `${pick.entry.ar}|${pick.clueOrder.join('')}`;
      if (!presentations.has(presentation)) { presentations.add(presentation); break; }
    }
    gs.entry = pick.entry;
    gs.clueOrder = pick.clueOrder;
    gs.cluesShown = 1;
    gs.wrongGuesses = [];
    gs.wrongCounts = {};
    gs.guessedBy = null;
    gs.subPhase = 'playing';
    gs.startedAt = Date.now();
    gs.endsAt = Date.now() + 35000;
    [12000, 24000].forEach((delay) => {
      this.schedule(room, () => {
        if (room.gameState?.type !== 'who-am-i' || room.gameState.subPhase !== 'playing') return;
        gs.cluesShown = Math.min(3, gs.cluesShown + 1);
        this.broadcastRoom(room);
      }, delay);
    });
    this.schedule(room, () => this.finishWhoRound(room, null), 35000);
    for (const bot of [...room.players.values()].filter((pl) => pl.isBot && this.canPlay(room, pl.id))) {
      this.schedule(room, () => {
        if (room.gameState?.type !== 'who-am-i' || room.gameState.subPhase !== 'playing') return;
        const guess = Math.random() < 0.18 ? gs.entry.ar
          : WHO_AM_I[Math.floor(Math.random() * WHO_AM_I.length)].ar;
        this.submitWhoGuess(room, bot.id, guess);
      }, 26000 + Math.random() * 7000);
    }
    this.broadcastRoom(room);
  }

  submitWhoGuess(room, userId, raw) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'who-am-i' || gs.subPhase !== 'playing' || !this.canPlay(room, userId)) return;
    const text = typeof raw === 'string' ? raw.trim().slice(0, 40) : '';
    if (!text) return; // empty/malformed guesses never consume cooldown
    if ((gs.wrongCounts?.[userId] || 0) >= 8) return;
    if (!this.allowAction(room, userId, 'who-guess', 1, 2000)) return;
    if (guessMatches(text, gs.entry.ar, gs.entry.en)) {
      this.finishWhoRound(room, userId);
      return;
    }
    gs.wrongCounts[userId] = (gs.wrongCounts[userId] || 0) + 1;
    gs.wrongGuesses.push({ by: userId, text: textContainsSecret(text, gs.entry.ar, gs.entry.en) ? '•••' : text });
    if (gs.wrongGuesses.length > 12) gs.wrongGuesses = gs.wrongGuesses.slice(-12);
    const turnIds = this.getTurnPlayers(room).map((pl) => pl.id);
    if (turnIds.length && turnIds.every((id) => (gs.wrongCounts[id] || 0) >= 8)) {
      this.finishWhoRound(room, null);
      return;
    }
    this.broadcastRoom(room);
  }

  finishWhoRound(room, winnerId) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'who-am-i' || gs.subPhase === 'round_end') return;
    this.clearTimers(room);
    gs.subPhase = 'round_end';
    gs.guessedBy = winnerId;
    const cluesAtWin = gs.cluesShown;
    gs.cluesShown = 3;
    gs.endsAt = Date.now() + 4000;
    if (winnerId) {
      const pts = [150, 100, 60][cluesAtWin - 1] || 60;
      this.teamAward(room, gs, pts, winnerId, 40);
      if (!room.matchTeams && winnerId && room.players.get(winnerId)?.isBot) this.addScore(room, gs, winnerId, pts + 40);
    }
    this.schedule(room, () => this.nextWhoRound(room), 4000);
    this.broadcastRoom(room);
  }


  // ---- الكنز المخفي ----
  initHiddenTreasure(room) {
    room.gameState = {
      type: 'hidden-treasure', round: 0, totalRounds: this.roundsSetting(room, 3, 1, 6),
      subPhase: 'playing', size: 5, treasures: [], bombs: [], dug: {},
      digsLeft: 0, treasuresFound: 0, turnOrder: [], turnIndex: 0,
      lastDig: null, matchScores: {}, endsAt: null,
    };
    this.nextTreasureRound(room);
  }

  nextTreasureRound(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'hidden-treasure') return;
    this.clearTimers(room);
    gs.round += 1;
    if (gs.round > gs.totalRounds) { this.finishGame(room, gs.matchScores); return; }
    const layout = this.pickVariant(room, 'hidden-treasure-layout', () => {
      const cells = shuffle(Array.from({ length: gs.size * gs.size }, (_, i) => i));
      return { treasures: cells.slice(0, 5), bombs: cells.slice(5, 9) };
    }, (v) => `${[...v.treasures].sort((a, b) => a - b).join(',')}|${[...v.bombs].sort((a, b) => a - b).join(',')}`);
    gs.treasures = layout.treasures;
    gs.bombs = layout.bombs;
    gs.dug = {};
    gs.digsLeft = 12;
    gs.treasuresFound = 0;
    gs.lastDig = null;
    gs.subPhase = 'playing';
    gs.turnOrder = this.getTurnPlayers(room).map((p) => p.id);
    gs.turnIndex = (gs.round - 1) % Math.max(1, gs.turnOrder.length);
    this.armTreasureTimer(room);
    this.broadcastRoom(room);
  }

  treasureHint(gs, index) {
    const x = index % gs.size;
    const y = Math.floor(index / gs.size);
    let count = 0;
    for (const t of gs.treasures) {
      const tx = t % gs.size;
      const ty = Math.floor(t / gs.size);
      if (Math.abs(tx - x) <= 1 && Math.abs(ty - y) <= 1 && t !== index) count += 1;
    }
    return count;
  }

  // AFK guard: 20s per dig, then the turn passes to the next player.
  armTreasureTimer(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'hidden-treasure' || gs.subPhase !== 'playing') return;
    this.clearTimers(room);
    gs.turnOrder = this.getTurnPlayers(room).map((pl) => pl.id);
    if (!gs.turnOrder.length) { gs.endsAt = null; return; }
    gs.turnIndex %= gs.turnOrder.length;
    gs.endsAt = Date.now() + 20000;
    const turnAtArm = gs.turnOrder[gs.turnIndex];
    this.schedule(room, () => {
      if (room.gameState !== gs || gs.subPhase !== 'playing') return;
      // AFK timeout consumes a dig, so an all-AFK round still terminates.
      gs.digsLeft = Math.max(0, gs.digsLeft - 1);
      gs.lastDig = { index: null, result: 'timeout', by: turnAtArm };
      if (gs.digsLeft <= 0) {
        this.clearTimers(room);
        gs.subPhase = 'round_end';
        gs.endsAt = Date.now() + 4500;
        this.schedule(room, () => this.nextTreasureRound(room), 4500);
        this.broadcastRoom(room);
        return;
      }
      const order = this.getTurnPlayers(room).map((pl) => pl.id);
      const idx = order.indexOf(turnAtArm);
      gs.turnOrder = order;
      gs.turnIndex = order.length ? (idx + 1) % order.length : 0;
      this.armTreasureTimer(room);
      this.broadcastRoom(room);
    }, 20000);
    this.maybeBotTreasure(room);
  }

  maybeBotTreasure(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'hidden-treasure' || gs.subPhase !== 'playing') return;
    const bot = room.players.get(gs.turnOrder[gs.turnIndex % Math.max(1, gs.turnOrder.length)]);
    if (!bot?.isBot) return;
    this.schedule(room, () => {
      if (room.gameState !== gs || gs.subPhase !== 'playing') return;
      const undug = Array.from({ length: gs.size * gs.size }, (_, i) => i).filter((i) => !gs.dug[i]);
      if (undug.length) this.digTreasure(room, bot.id, undug[Math.floor(Math.random() * undug.length)]);
    }, 1400 + Math.random() * 1200);
  }

  digTreasure(room, userId, index) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'hidden-treasure' || gs.subPhase !== 'playing') return;
    if (!Number.isInteger(index) || index < 0 || index >= gs.size * gs.size) return;
    if (gs.dug[index]) return;
    if (!this.canPlay(room, userId)) return;
    gs.turnOrder = this.getTurnPlayers(room).map((pl) => pl.id);
    if (!gs.turnOrder.includes(userId)) return;
    if (gs.turnOrder[gs.turnIndex % gs.turnOrder.length] !== userId) return;

    gs.digsLeft -= 1;
    let result = 'empty';
    if (gs.treasures.includes(index)) {
      result = 'treasure';
      gs.treasuresFound += 1;
      this.teamAward(room, gs, 40, userId, 30);
      if (!room.matchTeams && room.players.get(userId)?.isBot) this.addScore(room, gs, userId, 70);
    } else if (gs.bombs.includes(index)) {
      result = 'bomb';
      gs.digsLeft = Math.max(0, gs.digsLeft - 1); // bomb costs an extra dig
      this.addScore(room, gs, userId, -20);
    }
    gs.dug[index] = { result, by: userId, hint: result === 'empty' ? this.treasureHint(gs, index) : null };
    gs.lastDig = { index, result, by: userId };
    gs.turnIndex = (gs.turnIndex + 1) % Math.max(1, gs.turnOrder.length);

    if (gs.treasuresFound >= gs.treasures.length || gs.digsLeft <= 0) {
      this.clearTimers(room);
      gs.subPhase = 'round_end';
      gs.endsAt = Date.now() + 4500;
      if (gs.treasuresFound >= gs.treasures.length) this.teamAward(room, gs, 50, userId);
      this.schedule(room, () => this.nextTreasureRound(room), 4500);
    } else {
      this.armTreasureTimer(room);
    }
    this.broadcastRoom(room);
  }

  // ---- طابق الكروت 🃏 (Baloot memory pairs) ----
  initCardMatch(room) {
    const cardCount = normalizeCardCount(room.settings.cardCount ?? 32);
    const cardTimeSeconds = normalizeCardTimeSeconds(room.settings.cardTimeSeconds ?? 0);
    // No-repeat layout per room session (per card count).
    const layout = this.pickVariant(room, `card-match-layout-${cardCount}`,
      () => shuffle(buildCardMatchDeck(cardCount)),
      (cards) => cards.map(cardIdentityKey).join(','));
    room.gameState = {
      type: 'card-match', round: 1, totalRounds: 1,
      subPhase: 'playing', cardCount, totalPairs: cardCount / 2,
      cards: layout.map((c) => ({ ...c, matched: false, matchedBy: null })),
      flipped: [], lock: false, pairsFound: 0, pairsBy: {}, markers: {},
      turnOrder: this.getTurnPlayers(room).map((p) => p.id), turnIndex: 0,
      lastFlip: null, botMemory: {}, matchScores: {}, endsAt: null, consecutiveTimeouts: 0,
      cardTimeSeconds,
      matchEndsAt: cardTimeSeconds > 0 ? Date.now() + cardTimeSeconds * 1000 : null,
      matchDeadlineTimer: null, timeExpired: false,
    };
    this.armCardDeadline(room);
    this.armCardTimer(room);
    this.broadcastRoom(room);
  }

  cardTurnId(gs) {
    return gs.turnOrder.length ? gs.turnOrder[gs.turnIndex % gs.turnOrder.length] : null;
  }

  // Host-chosen match clock (طابق الكروت only). Independent of the 30s
  // per-turn AFK timer: expiry ends the match immediately at current
  // scores (solo, group and teams — finishGame ranks individuals and
  // names the winning team / tie from the same scores).
  armCardDeadline(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'card-match' || !gs.matchEndsAt) return;
    this.clearCardDeadline(room);
    const ms = Math.max(0, gs.matchEndsAt - Date.now());
    gs.matchDeadlineTimer = setTimeout(() => {
      gs.matchDeadlineTimer = null;
      try { this.expireCardMatch(room, gs); } catch (error) {
        console.error('[ZZUE Activity] card deadline error:', error?.message);
      }
    }, ms);
    if (gs.matchDeadlineTimer.unref) gs.matchDeadlineTimer.unref();
  }

  expireCardMatch(room, expectedGs = null) {
    if (this.rooms.get(room.roomId) !== room) return false;
    const gs = room.gameState;
    if (!gs || gs.type !== 'card-match') return false;
    if (expectedGs && gs !== expectedGs) return false;
    if (room.phase !== 'playing' || gs.subPhase !== 'playing') return false;
    if (!gs.matchEndsAt || Date.now() < gs.matchEndsAt) return false;
    gs.timeExpired = true;
    gs.flipped = [];
    gs.lock = false;
    gs.markers = {};
    this.clearCardDeadline(room);
    this.finishGame(room, gs.matchScores, 'time');
    return true;
  }

  // AFK guard: 30s to flip; timeout flips open cards back and passes turn.
  armCardTimer(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'card-match' || gs.subPhase !== 'playing') return;
    this.clearTimers(room);
    const keepId = this.cardTurnId(gs);
    gs.turnOrder = this.getTurnPlayers(room).map((p) => p.id);
    if (!gs.turnOrder.length) { gs.endsAt = null; return; }
    const idx = gs.turnOrder.indexOf(keepId);
    gs.turnIndex = idx >= 0 ? idx : 0;
    gs.endsAt = Date.now() + 30000;
    const turnAtArm = this.cardTurnId(gs);
    this.schedule(room, () => {
      if (room.gameState !== gs || gs.subPhase !== 'playing' || gs.lock) return;
      gs.consecutiveTimeouts = (gs.consecutiveTimeouts || 0) + 1;
      // Everyone AFK: end the match with current scores instead of hanging.
      if (gs.consecutiveTimeouts >= Math.max(6, gs.turnOrder.length * 3)) {
        gs.flipped = [];
        this.finishGame(room, gs.matchScores);
        return;
      }
      gs.flipped = [];
      gs.lastFlip = { index: null, result: 'timeout', by: turnAtArm };
      const order = this.getTurnPlayers(room).map((p) => p.id);
      gs.turnOrder = order;
      const at = order.indexOf(turnAtArm);
      gs.turnIndex = order.length ? (at + 1) % order.length : 0;
      this.armCardTimer(room);
      this.broadcastRoom(room);
    }, 30000);
    this.maybeBotCard(room);
  }

  // Bots remember revealed positions imperfectly (70% per reveal), so they
  // play like a decent human memory, never perfectly.
  rememberCardForBots(room, index) {
    const gs = room.gameState;
    const key = cardIdentityKey(gs.cards[index]);
    for (const p of room.players.values()) {
      if (!p.isBot || !this.canPlay(room, p.id)) continue;
      if (Math.random() < 0.7) {
        gs.botMemory[p.id] = gs.botMemory[p.id] || {};
        gs.botMemory[p.id][index] = key;
      }
    }
  }

  chooseBotCardIndex(room, botId) {
    const gs = room.gameState;
    const open = gs.cards.map((c, i) => i)
      .filter((i) => !gs.cards[i].matched && !gs.flipped.includes(i));
    if (!open.length) return null;
    const memory = gs.botMemory[botId] || {};
    const known = open.filter((i) => memory[i] === cardIdentityKey(gs.cards[i]));
    if (gs.flipped.length === 1) {
      const mateKey = cardIdentityKey(gs.cards[gs.flipped[0]]);
      const mate = known.find((i) => memory[i] === mateKey);
      if (mate !== undefined && Math.random() < 0.85) return mate;
    } else if (known.length >= 2 && Math.random() < 0.8) {
      const byKey = {};
      for (const i of known) (byKey[memory[i]] = byKey[memory[i]] || []).push(i);
      const pair = Object.values(byKey).find((list) => list.length >= 2);
      if (pair) return pair[0];
    }
    const unknown = open.filter((i) => !known.includes(i));
    const pool = unknown.length ? unknown : open;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  maybeBotCard(room) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'card-match' || gs.subPhase !== 'playing' || gs.lock) return;
    const bot = room.players.get(this.cardTurnId(gs));
    if (!bot?.isBot) return;
    this.schedule(room, () => {
      if (room.gameState !== gs || gs.subPhase !== 'playing' || gs.lock) return;
      if (this.cardTurnId(gs) !== bot.id) return;
      const index = this.chooseBotCardIndex(room, bot.id);
      if (index !== null) this.flipCard(room, bot.id, index);
    }, 900 + Math.random() * 800);
  }

  // 👉 تأشير: point at a face-down card for your teammate. Visible to
  // everyone (opponent too, per Firas), reveals nothing, no turn/points
  // effect. One marker per player; index null or same card clears it.
  markCard(room, userId, index) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'card-match' || gs.subPhase !== 'playing') return;
    if (this.expireCardMatch(room, gs)) return; // no marking after time
    if (!this.canPlay(room, userId)) return; // spectator cannot mark
    if (!gs.markers) gs.markers = {};
    if (!this.allowAction(room, userId, 'card-mark', 30, 10000)) return;
    if (index === null || index === undefined || gs.markers[userId] === index) {
      if (!(userId in gs.markers)) return;
      delete gs.markers[userId];
      this.broadcastRoom(room);
      return;
    }
    if (!Number.isInteger(index) || index < 0 || index >= gs.cards.length) return;
    const card = gs.cards[index];
    if (card.matched || gs.flipped.includes(index)) return; // face-down only
    gs.markers[userId] = index;
    this.broadcastRoom(room);
  }

  flipCard(room, userId, index) {
    const gs = room.gameState;
    if (!gs || gs.type !== 'card-match' || gs.subPhase !== 'playing') return;
    if (this.expireCardMatch(room, gs)) return; // no flips after time
    if (gs.lock) return;
    if (!Number.isInteger(index) || index < 0 || index >= gs.cards.length) return;
    if (!this.canPlay(room, userId)) return; // spectator/late joiner cannot flip
    gs.turnOrder = this.getTurnPlayers(room).map((p) => p.id);
    if (this.cardTurnId(gs) !== userId) return;
    const card = gs.cards[index];
    if (card.matched || gs.flipped.includes(index)) return;
    if (!this.allowAction(room, userId, 'card-flip', 30, 10000)) return;

    gs.consecutiveTimeouts = 0;
    gs.flipped.push(index);
    if (gs.markers) {
      for (const [markerId, at] of Object.entries(gs.markers)) {
        if (at === index) delete gs.markers[markerId];
      }
    }
    this.rememberCardForBots(room, index);
    gs.lastFlip = { index, result: 'flip', by: userId };

    if (gs.flipped.length === 1) {
      this.armCardTimer(room); // fresh 30s for the second card (+ bot move)
      this.broadcastRoom(room);
      return;
    }
    const [a, b] = gs.flipped;
    if (cardIdentityKey(gs.cards[a]) === cardIdentityKey(gs.cards[b])) {
      gs.cards[a].matched = true; gs.cards[a].matchedBy = userId;
      gs.cards[b].matched = true; gs.cards[b].matchedBy = userId;
      gs.flipped = [];
      gs.pairsFound += 1;
      gs.pairsBy[userId] = (gs.pairsBy[userId] || 0) + 1;
      this.addScore(room, gs, userId, 10);
      gs.lastFlip = { index, result: 'match', by: userId };
      if (gs.pairsFound >= gs.totalPairs) {
        this.clearTimers(room);
        gs.markers = {};
        gs.subPhase = 'round_end';
        gs.endsAt = Date.now() + 4000;
        this.schedule(room, () => {
          if (room.gameState === gs) this.finishGame(room, gs.matchScores);
        }, 4000);
      } else {
        this.armCardTimer(room); // match = same player flips again
      }
      this.broadcastRoom(room);
      return;
    }
    // Mismatch: show both briefly, flip back, turn passes.
    gs.lock = true;
    gs.lastFlip = { index, result: 'mismatch', by: userId };
    this.clearTimers(room);
    gs.endsAt = Date.now() + 1100;
    this.schedule(room, () => {
      if (room.gameState !== gs || gs.subPhase !== 'playing') return;
      gs.flipped = [];
      gs.lock = false;
      const order = this.getTurnPlayers(room).map((p) => p.id);
      gs.turnOrder = order;
      const at = order.indexOf(userId);
      gs.turnIndex = order.length ? (at + 1) % order.length : 0;
      this.armCardTimer(room);
      this.broadcastRoom(room);
    }, 1100);
    this.broadcastRoom(room);
  }

  // ==================== FINISH & SANITIZED BROADCAST ====================
  finishGame(room, matchScores = {}, endReason = null) {
    this.clearCardDeadline(room);
    this.clearTimers(room);
    room.phase = 'results';
    const participantIds = room.matchParticipants
      ? [...room.matchParticipants]
      : [...room.players.keys()];
    // Points invariant: session total = total at match start + match
    // points, exactly, for humans and bots. Reconcile here so a stale or
    // double-added score can never make results/list math look wrong.
    if (room.matchStartScores) {
      for (const id of participantIds) {
        const pl = room.players.get(id);
        if (pl && room.matchStartScores[id] !== undefined) {
          pl.score = room.matchStartScores[id] + (matchScores[id] || 0);
        }
      }
    }
    const ranking = participantIds
      .map((id) => {
        const p = room.players.get(id) || room.matchParticipantInfo?.[id] || { id, name: 'لاعب', avatar: null, color: '#5865F2', isBot: false, score: 0 };
        return {
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          color: p.color,
          isBot: p.isBot,
          matchScore: matchScores[p.id] || 0,
          team: room.matchTeams ? (room.matchTeams[id] || null) : null,
          totalScore: room.players.get(id)?.score || 0,
        };
      })
      .sort((a, b) => b.matchScore - a.matchScore || b.totalScore - a.totalScore);

    let teams = null;
    if (room.matchTeams) {
      const totals = this.teamScores(room, matchScores);
      teams = {
        blue: { score: totals.blue, memberIds: participantIds.filter((id) => room.matchTeams[id] === 'blue') },
        red: { score: totals.red, memberIds: participantIds.filter((id) => room.matchTeams[id] === 'red') },
        winner: totals.blue === totals.red ? 'tie' : (totals.blue > totals.red ? 'blue' : 'red'),
      };
    }
    room.lastResults = {
      gameId: room.selectedGameId,
      ranking,
      teams,
      endReason,
    };
    this.awardLeaderboard(room, ranking).catch((e)=>console.error('[ZZUE] award:',e?.message));
    this.resetReady(room); // play again needs everyone ready again
    room.matchParticipants = null;
    room.matchStartScores = null;
    room.matchTeams = null;
    room.gameState = null;
    this.broadcastRoom(room);
  }

  // Universal spectate state, computed per user for every game.
  // spectating=true when the user is watching the rest of the match/round
  // instead of acting: joined after the start (late), chose to spectate
  // (voluntary), was voted out / is waiting on the impostor's last guess
  // (eliminated), or already finished their part of this round while the
  // others are still playing (finished: guessed, answered, voted, tapped,
  // locked a price, or burned all wrong guesses). Turn-waiting in
  // word-chain/memory/treasure is NOT spectating — their turn is coming.
  spectateInfo(room, userId) {
    const gs = room.gameState;
    if (!gs) return { spectating: false, spectateReason: null, stillPlayingIds: [], participantIds: [] };
    const participant = this.canPlay(room, userId);
    const player = room.players.get(userId);
    const baseIds = gs.type === 'tic-tac-toe' && Array.isArray(gs.seats)
      ? [...gs.seats]
      : room.matchParticipants ? [...room.matchParticipants] : [...room.players.keys()];
    const connected = (id) => {
      const pl = room.players.get(id);
      return !!pl && (pl.isBot || pl.connected !== false);
    };
    let activeIds = baseIds.filter(connected);
    let reason = null;
    if (!participant) {
      reason = player?.spectator ? 'voluntary' : 'late';
    } else if (gs.type === 'draw-guess' && gs.subPhase === 'drawing' && gs.guessedIds?.includes(userId)) {
      reason = 'finished';
      activeIds = activeIds.filter((id) => id === gs.artistId || !gs.guessedIds.includes(id));
    } else if (gs.type === 'trivia-clash' && gs.subPhase === 'question' && gs.answers?.[userId] !== undefined) {
      reason = 'finished';
      activeIds = activeIds.filter((id) => gs.answers[id] === undefined);
    } else if (gs.type === 'impostor-word' && gs.subPhase === 'clues' && gs.clues?.[userId]) {
      reason = 'finished';
      activeIds = activeIds.filter((id) => !gs.clues[id]);
    } else if (gs.type === 'impostor-word' && gs.subPhase === 'voting' && gs.votes?.[userId]) {
      reason = 'finished';
      activeIds = activeIds.filter((id) => !gs.votes[id]);
    } else if (gs.type === 'impostor-word' && gs.subPhase === 'impostor_guess' && userId !== gs.impostorId) {
      // The impostor was caught/voted out; everyone else watches their
      // last-chance guess live instead of acting.
      reason = 'eliminated';
      activeIds = activeIds.filter((id) => id === gs.impostorId);
    } else if (gs.type === 'reaction-arena' && gs.subPhase !== 'round_end' && gs.times?.[userId] !== undefined) {
      reason = gs.times[userId] === 'false_start' || gs.times[userId] === 'wrong_color' ? 'eliminated' : 'finished';
      activeIds = activeIds.filter((id) => gs.times[id] === undefined);
    } else if ((gs.type === 'pixel-reveal' || gs.type === 'who-am-i')
      && gs.subPhase === 'playing' && (gs.wrongCounts?.[userId] || 0) >= 8) {
      reason = 'eliminated';
      activeIds = activeIds.filter((id) => (gs.wrongCounts?.[id] || 0) < 8);
    } else if (gs.type === 'guess-price' && gs.subPhase === 'playing' && gs.guesses?.[userId] !== undefined) {
      reason = 'finished';
      activeIds = activeIds.filter((id) => gs.guesses[id] === undefined);
    }
    if (gs.type === 'tic-tac-toe' && gs.winner !== null) reason = null; // board done: rematch UI
    if (gs.subPhase === 'round_end') reason = participant ? null : reason;
    return {
      spectating: !!reason,
      spectateReason: reason,
      stillPlayingIds: reason ? activeIds.filter((id) => id !== userId) : [],
      participantIds: baseIds,
    };
  }

  sanitizeGameStateForUser(room, userId) {
    const state = this.sanitizeGameStateRaw(room, userId);
    if (!state) return null;
    const out = { ...state, ...this.spectateInfo(room, userId) };
    if (room.matchTeams) {
      out.teamMode = true;
      out.playerTeams = room.matchTeams;
      out.teamScores = this.teamScores(room, room.gameState?.matchScores || {});
    }
    return out;
  }

  sanitizeGameStateRaw(room, userId) {
    const gs = room.gameState;
    if (!gs) return null;

    if (gs.type === 'draw-guess') {
      const isArtist = userId === gs.artistId;
      const reveal = gs.subPhase === 'round_end' || isArtist || gs.guessedIds.includes(userId);
      return {
        type: gs.type,
        round: gs.round,
        totalRounds: gs.totalRounds,
        artistId: gs.artistId,
        subPhase: gs.subPhase,
        wordChoices: isArtist && gs.subPhase === 'choosing' ? gs.wordChoices : [],
        word: reveal ? gs.word : null,
        wordMeta: gs.word
          ? {
              catAr: gs.word.catAr,
              catEn: gs.word.catEn,
              lengthAr: gs.word.ar.length,
              lengthEn: gs.word.en.length,
            }
          : null,
        strokes: gs.strokes,
        guessedIds: gs.guessedIds,
        roundScores: gs.roundScores,
        matchScores: gs.matchScores,
        endsAt: gs.endsAt,
      };
    }

    if (gs.type === 'trivia-clash') {
      const q = gs.currentQuestion;
      return {
        type: gs.type,
        round: gs.round,
        totalRounds: gs.totalRounds,
        subPhase: gs.subPhase,
        question: q
          ? {
              catAr: q.catAr,
              catEn: q.catEn,
              qAr: q.qAr,
              qEn: q.qEn,
              optionsAr: q.optionsAr,
              optionsEn: q.optionsEn,
              answer: gs.subPhase === 'reveal' ? q.answer : null,
            }
          : null,
        answeredIds: Object.keys(gs.answers),
        myAnswer: gs.answers[userId]?.option ?? null,
        roundGains: gs.subPhase === 'reveal' ? gs.roundGains : {},
        streaks: gs.streaks,
        matchScores: gs.matchScores,
        endsAt: gs.endsAt,
      };
    }

    if (gs.type === 'impostor-word') {
      const participant = this.canPlay(room, userId);
      const isImpostor = participant && userId === gs.impostorId;
      const revealAll = gs.subPhase === 'round_end';
      return {
        type: gs.type,
        round: gs.round,
        totalRounds: gs.totalRounds,
        subPhase: gs.subPhase,
        isImpostor,
        spectating: !participant,
        category: participant || revealAll
          ? (gs.wordObj ? { ar: gs.wordObj.catAr, en: gs.wordObj.catEn } : null)
          : null,
        secretWord: (participant && !isImpostor) || revealAll
          ? { ar: gs.wordObj?.wordAr, en: gs.wordObj?.wordEn }
          : null,
        impostorId: revealAll || (participant && gs.subPhase === 'impostor_guess') ? gs.impostorId : null,
        clues: participant || revealAll ? gs.clues : {},
        clueNotice: gs.clueNotice?.userId === userId ? gs.clueNotice : null,
        votedIds: Object.keys(gs.votes),
        votes: revealAll ? gs.votes : {},
        myVote: gs.votes[userId] || null,
        accusedId: gs.accusedId,
        impostorGuess: gs.impostorGuess,
        roundOutcome: gs.roundOutcome,
        matchScores: gs.matchScores,
        endsAt: gs.endsAt,
      };
    }

    if (gs.type === 'code-breaker') {
      return { type: gs.type, round: gs.round, totalRounds: gs.totalRounds, subPhase: gs.subPhase,
        colors: CODE_COLORS, guesses: gs.guesses, maxAttempts: gs.maxAttempts, won: gs.won,
        code: gs.subPhase === 'round_end' ? gs.code : null,
        matchScores: gs.matchScores, endsAt: gs.endsAt };
    }
    if (gs.type === 'pixel-reveal') {
      const reveal = gs.subPhase === 'round_end';
      return { type: gs.type, round: gs.round, totalRounds: gs.totalRounds, subPhase: gs.subPhase,
        emoji: gs.scene?.emoji, flip: gs.flip, modifier: gs.modifier, sceneCount: gs.sceneCount || 1,
        answer: reveal ? { ar: gs.scene?.ar, en: gs.scene?.en } : null,
        wrongGuesses: gs.wrongGuesses, guessedBy: gs.guessedBy,
        startedAt: gs.startedAt, matchScores: gs.matchScores, endsAt: gs.endsAt };
    }
    if (gs.type === 'word-chain') {
      const order = this.getTurnPlayers(room).map((pl) => pl.id);
      return { type: gs.type, round: gs.round, totalRounds: gs.totalRounds, subPhase: gs.subPhase,
        chain: gs.chain, currentPlayerId: order.length ? order[gs.turnIndex % order.length] : null,
        turnSeconds: this.wordChainTurnSeconds(gs), notice: gs.notice,
        matchScores: gs.matchScores, endsAt: gs.endsAt };
    }
    if (gs.type === 'memory-sequence') {
      return { type: gs.type, round: gs.round, totalRounds: gs.totalRounds, subPhase: gs.subPhase,
        sequence: gs.subPhase === 'input' ? [] : gs.sequence,
        sequenceLength: gs.sequence.length, pressIndex: gs.pressIndex,
        currentPlayerId: gs.currentPlayerId, lastPressed: gs.lastPressed, failed: gs.failed,
        matchScores: gs.matchScores, endsAt: gs.endsAt };
    }
    if (gs.type === 'guess-price') {
      const reveal = gs.subPhase === 'round_end';
      return { type: gs.type, round: gs.round, totalRounds: gs.totalRounds, subPhase: gs.subPhase,
        product: gs.product ? { emoji: gs.product.emoji, ar: gs.product.ar, en: gs.product.en } : null,
        price: reveal ? gs.price : null,
        guessedIds: Object.keys(gs.guesses), myGuess: gs.guesses[userId] ?? null,
        guesses: reveal ? gs.guesses : {}, roundGains: reveal ? gs.roundGains : {},
        matchScores: gs.matchScores, endsAt: gs.endsAt };
    }
    if (gs.type === 'who-am-i') {
      const reveal = gs.subPhase === 'round_end';
      const shown = gs.clueOrder.slice(0, gs.cluesShown);
      return { type: gs.type, round: gs.round, totalRounds: gs.totalRounds, subPhase: gs.subPhase,
        cluesAr: shown.map((i) => gs.entry?.cluesAr[i]),
        cluesEn: shown.map((i) => gs.entry?.cluesEn[i]),
        cluesShown: gs.cluesShown,
        answer: reveal ? { ar: gs.entry?.ar, en: gs.entry?.en } : null,
        wrongGuesses: gs.wrongGuesses, guessedBy: gs.guessedBy,
        matchScores: gs.matchScores, endsAt: gs.endsAt };
    }

    if (gs.type === 'card-match') {
      // Hidden faces never leave the server: only flipped/matched cards
      // reveal rank+suit. All backs identical; nothing distinguishes them.
      return { type: gs.type, round: gs.round, totalRounds: gs.totalRounds, subPhase: gs.subPhase,
        cardCount: gs.cardCount, totalPairs: gs.totalPairs, pairsFound: gs.pairsFound,
        pairsBy: gs.pairsBy, flipped: gs.flipped, lock: gs.lock, lastFlip: gs.lastFlip, markers: gs.markers || {},
        turnId: gs.turnOrder.length ? gs.turnOrder[gs.turnIndex % gs.turnOrder.length] : null,
        cards: gs.cards.map((c, i) => ({
          matched: c.matched,
          matchedBy: c.matchedBy,
          face: c.matched || gs.flipped.includes(i) ? { rank: c.rank, suit: c.suit } : null,
        })),
        matchScores: gs.matchScores, endsAt: gs.endsAt,
        cardTimeSeconds: gs.cardTimeSeconds || 0, matchEndsAt: gs.matchEndsAt || null };
    }

    if (gs.type === 'hidden-treasure') {
      const reveal = gs.subPhase === 'round_end';
      return { type: gs.type, round: gs.round, totalRounds: gs.totalRounds, subPhase: gs.subPhase,
        size: gs.size, dug: gs.dug, digsLeft: gs.digsLeft,
        treasuresFound: gs.treasuresFound, treasuresTotal: gs.treasures.length,
        turnId: gs.turnOrder.length ? gs.turnOrder[gs.turnIndex % gs.turnOrder.length] : null,
        lastDig: gs.lastDig,
        treasures: reveal ? gs.treasures : [], bombs: reveal ? gs.bombs : [],
        matchScores: gs.matchScores, endsAt: gs.endsAt };
    }


    if (gs.type === 'reaction-arena') {
      const reveal = gs.subPhase === 'go' || gs.subPhase === 'round_end';
      return {
        type: gs.type, round: gs.round, totalRounds: gs.totalRounds,
        subPhase: gs.subPhase, goAt: reveal ? gs.goAt : null,
        targetColor: reveal ? gs.targetColor : null,
        colors: REACTION_COLORS, times: gs.times,
        roundWinnerId: gs.roundWinnerId, matchScores: gs.matchScores, endsAt: gs.endsAt,
      };
    }
    if (gs.type === 'tic-tac-toe') {
      return {
        type: gs.type, size: gs.size, board: gs.board, seats: gs.seats,
        turn: gs.turn, winner: gs.winner, winningLine: gs.winningLine,
        matchScores: gs.matchScores, endsAt: gs.endsAt || null,
      };
    }
    // Unknown game type: never leak raw state.
    return { type: gs.type, subPhase: gs.subPhase || null, endsAt: gs.endsAt || null };
  }

  // Drop rooms idle for 2h with nobody connected (memory hygiene).
  pruneIdleRooms(now = Date.now()) {
    for (const [id, room] of this.rooms) {
      const anyConnected = [...room.players.values()].some((p) => !p.isBot && p.connected !== false);
      if (!anyConnected && now - (room.lastActivityAt || 0) > 2 * 60 * 60 * 1000) {
        this.clearCardDeadline(room);
        this.clearTimers(room);
        for (const p of room.players.values()) {
          if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
          if (p.hostTransferTimer) clearTimeout(p.hostTransferTimer);
        }
        this.rooms.delete(id);
      }
    }
  }

  broadcastRoom(room) {
    room.lastActivityAt = Date.now();
    const playersList = [...room.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      ready: p.ready,
      team: p.team || null,
      spectator: !!p.spectator,
      lateJoiner: !!p.lateJoiner,
      score: p.score,
      isBot: p.isBot,
      connected: p.connected !== false,
    }));

    for (const p of room.players.values()) {
      if (!p.socketId) continue;
      this.io.to(p.socketId).emit('room:state', {
        roomId: room.roomId,
        groupName: '',
        hostId: room.hostId,
        phase: room.phase,
        selectedGameId: room.selectedGameId,
        teamMode: !!room.teamMode && this.isTeamGame(room.selectedGameId),
        settings: room.settings,
        players: playersList,
        chat: room.chat,
        catalog: GAMES_CATALOG,
        gameState: this.sanitizeGameStateForUser(room, p.id),
        lastResults: room.lastResults,
        leaderboardNotice: room.leaderboardNotice || null,
        serverTime: Date.now(),
      });
    }
  }
}
