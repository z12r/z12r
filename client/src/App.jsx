import React, { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Palette,
  Brain,
  Globe2,
  FlaskConical,
  Gamepad2,
  BookOpen,
  UserSearch,
  Hash,
  Zap,
  Users,
  Volume2,
  VolumeX,
  Globe,
  ArrowRight,
  ArrowLeft,
  Play,
  Copy,
  Check,
  Bot,
  Trophy,
  Send,
  Sparkles,
  CheckCircle2,
  Home,
  MessageCircle,
  KeyRound,
  Image,
  Link2,
  Grid2x2,
  Tag,
  HelpCircle,
  Gem,
  Share2,
  Layers,
  Clapperboard,
} from 'lucide-react';
import { initDiscordSession, getSocketPath, updateDiscordPresence } from './lib/discord.js';
import { TEXT } from './lib/i18n.js';
import { sfx } from './lib/sound.js';

// Code-split: each game loads on demand, keeping the lobby bundle small.
const DrawGuessGame = lazy(() => import('./games/DrawGuessGame.jsx'));
const TriviaClashGame = lazy(() => import('./games/TriviaClashGame.jsx'));
const ImpostorWordGame = lazy(() => import('./games/ImpostorWordGame.jsx'));
const TicTacToeGame = lazy(() => import('./games/TicTacToeGame.jsx'));
const ReactionArenaGame = lazy(() => import('./games/ReactionArenaGame.jsx'));
const NewGames = () => import('./games/NewGames.jsx');
const CodeBreakerGame = lazy(() => NewGames().then((m) => ({ default: m.CodeBreakerGame })));
const PixelRevealGame = lazy(() => NewGames().then((m) => ({ default: m.PixelRevealGame })));
const WordChainGame = lazy(() => NewGames().then((m) => ({ default: m.WordChainGame })));
const MemorySequenceGame = lazy(() => NewGames().then((m) => ({ default: m.MemorySequenceGame })));
const GuessPriceGame = lazy(() => NewGames().then((m) => ({ default: m.GuessPriceGame })));
const WhoAmIGame = lazy(() => NewGames().then((m) => ({ default: m.WhoAmIGame })));
const HiddenTreasureGame = lazy(() => NewGames().then((m) => ({ default: m.HiddenTreasureGame })));
const CardMatchGame = lazy(() => NewGames().then((m) => ({ default: m.CardMatchGame })));

// 🎬 أفلام ومسلسلات: separate legal catalog section, lazy so games stay light.
const MediaSection = lazy(() => import('./media/MediaSection.jsx'));

// Server sends avatar as a hash; the image must go through our proxy
// (Discord's sandbox blocks direct cdn.discordapp.com images).
export function avatarUrl(id, hash) {
  if (!id || !hash || !/^(a_)?[a-f0-9]{16,64}$/i.test(hash)) return null;
  return `/.proxy/api/avatar/${id}/${hash}`;
}
function PlayerAvatar({ player, background }) {
  const url = avatarUrl(player.id, player.avatar);
  return (
    <div className="avatar" style={{ background: background || player.color || '#7c5cff' }}>
      {url ? <img src={url} alt={player.name} onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null}
      {(player.name || '?').slice(0, 1).toUpperCase()}
    </div>
  );
}

const GAME_ICONS = {
  'draw-guess': Palette,
  'trivia-clash': Brain,
  'impostor-word': UserSearch,
  'tic-tac-toe': Hash,
  'reaction-arena': Zap,
  'code-breaker': KeyRound,
  'pixel-reveal': Image,
  'word-chain': Link2,
  'memory-sequence': Grid2x2,
  'guess-price': Tag,
  'who-am-i': HelpCircle,
  'hidden-treasure': Gem,
  'card-match': Layers,
};

// Timer ticking lives here so only the game area re-renders every 300ms,
// not the whole page (lobby/sidebar/topbar stay still while scrolling).
function TimedGame({ endsAt, matchEndsAt, phase, serverOffsetRef, children }) {
  const serverNow = () => Date.now() + (serverOffsetRef?.current || 0);
  const [nowMs, setNowMs] = useState(serverNow);
  useEffect(() => {
    const latest = Math.max(endsAt || 0, matchEndsAt || 0);
    if (!latest || latest <= serverNow()) return undefined;
    setNowMs(serverNow());
    const interval = setInterval(() => {
      const now = serverNow();
      setNowMs(now);
      if (now >= latest) clearInterval(interval);
    }, 300);
    return () => clearInterval(interval);
  }, [endsAt, matchEndsAt]);
  const timeLeft = endsAt ? Math.max(0, Math.ceil((endsAt - nowMs) / 1000)) : 0;
  const matchTimeLeft = matchEndsAt ? Math.max(0, Math.ceil((matchEndsAt - nowMs) / 1000)) : null;
  const lastTickRef = useRef(0);
  useEffect(() => {
    if (phase === 'playing' && timeLeft > 0 && timeLeft <= 3 && lastTickRef.current !== timeLeft) {
      lastTickRef.current = timeLeft;
      sfx.tick();
    }
    if (timeLeft > 3) lastTickRef.current = 0;
  }, [timeLeft, phase]);
  return children(timeLeft, matchTimeLeft);
}

// A crash inside one game must never blank the whole Activity:
// show a recoverable message instead of a white screen.
class GameErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { crashed: false };
  }
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  componentDidCatch(error) {
    console.error('Game crashed:', error);
  }
  render() {
    if (!this.state.crashed) return this.props.children;
    const ar = this.props.lang === 'ar';
    return (
      <div className="panel" style={{ textAlign: 'center', padding: 24 }}>
        <div style={{ fontWeight: 900, marginBottom: 8 }}>
          {ar ? '⚠️ صارت مشكلة في عرض اللعبة' : '⚠️ The game failed to display'}
        </div>
        <div style={{ marginBottom: 14, opacity: 0.85 }}>
          {ar ? 'اضغط إعادة التحميل، وإذا استمرت اقفل الـ Activity وافتحه من جديد.' : 'Tap reload; if it persists, fully close and reopen the Activity.'}
        </div>
        <button type="button" className="btn btn-primary" style={{ minHeight: 48, padding: '10px 22px' }}
          onClick={() => window.location.reload()}>
          {ar ? 'إعادة التحميل' : 'Reload'}
        </button>
      </div>
    );
  }
}


// Memoized so dock tab switches / unrelated state changes do not re-render
// all 13 game cards (visible stutter on weak laptops).
const GameCard = memo(function GameCard({ game, lang, isHost, featured, wide, playersLabel, selectLabel, onlyHostLabel, onSelect }) {
  const Icon = GAME_ICONS[game.id] || Sparkles;
  return (
    <div className={`game-card ${featured ? 'game-card-featured' : ''} ${wide ? 'game-card-wide' : ''}`} style={{ '--card-accent': game.accent }}
      onClick={() => { if (isHost) onSelect(game.id); }}>
      <div className="game-card-top">
        <div className="game-icon-box" style={{ background: game.accent }}><Icon size={24} /></div>
        <span className="game-badge">{lang === 'ar' ? game.badgeAr : game.badgeEn}</span>
      </div>
      <h3>{lang === 'ar' ? game.titleAr : game.titleEn}</h3>
      <p>{lang === 'ar' ? game.descAr : game.descEn}</p>
      <div className="game-meta">
        <span><Users size={13} style={{ verticalAlign: -2, marginInlineEnd: 4 }} />{game.minPlayers}-{game.maxPlayers} {playersLabel}</span>
        <span>⏱ {lang === 'ar' ? game.durationAr : game.durationEn}</span>
      </div>
      <button className="btn btn-primary" disabled={!isHost} onClick={(e) => { e.stopPropagation(); onSelect(game.id); }}>
        <Play size={15} />{isHost ? selectLabel : onlyHostLabel}
      </button>
    </div>
  );
});

export default function App() {
  const [lang, setLang] = useState(() => { try { return localStorage.getItem('zzue_lang') === 'en' ? 'en' : 'ar'; } catch { return 'ar'; } });
  const toggleLang = () => setLang((l) => { const next = l === 'ar' ? 'en' : 'ar'; try { localStorage.setItem('zzue_lang', next); } catch {} return next; });
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem('zzue_muted') === '1'; } catch { return false; } });
  const [session, setSession] = useState(null);
  const [bootError, setBootError] = useState(null);
  const [room, setRoom] = useState(null);
  const [category, setCategory] = useState('all');
  const [startError, setStartError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const [kickedNotice, setKickedNotice] = useState(false);
  const [confirmPromoteId, setConfirmPromoteId] = useState(null);
  const [confirmKickId, setConfirmKickId] = useState(null);
  const [serverUserId, setServerUserId] = useState(null);
  const [dockSection, setDockSection] = useState('home');
  const [leaderboard, setLeaderboard] = useState({ entries: [], previousWeek: { entries: [] }, nextReset: null });
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showMedia, setShowMedia] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [customCardCount, setCustomCardCount] = useState('');
  const [setupTab, setSetupTab] = useState('settings');
  const [cardCountNote, setCardCountNote] = useState('');
  const [customCardTime, setCustomCardTime] = useState('');
  const [cardTimeNote, setCardTimeNote] = useState('');
  useEffect(() => {
    const onVis = () => document.documentElement.classList.toggle('tab-hidden', document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Join modal state (browser preview only)
  const [joinName, setJoinName] = useState('');
  const [joinRoom, setJoinRoom] = useState('ZZUE-LOBBY');

  const socketRef = useRef(null);
  const stageRef = useRef(null);
  const gamesRef = useRef(null);
  const playersRef = useRef(null);
  const serverOffsetRef = useRef(0);

  const t = TEXT[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    let mounted = true;
    initDiscordSession()
      .then((s) => {
        if (!mounted) return;
        setSession(s);
        setJoinRoom(s.roomId || 'ZZUE-LOBBY');
        if (!s.needsNamePrompt) {
          connectSocket(s.roomId, s.user, s);
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setBootError(err.message || 'Failed to initialize Discord Activity');
      });

    return () => {
      mounted = false;
      if (socketRef.current) socketRef.current.disconnect();
    };
  }, []);

  useEffect(() => { sfx.muted = muted; }, [muted]);

  const refreshLeaderboard = () => {
    const load = (url) => fetch(url).then((r) => (r.ok ? r.json() : null));
    load('/.proxy/api/leaderboard')
      .then((data) => data?.entries ? data : load('/api/leaderboard'))
      .catch(() => load('/api/leaderboard').catch(() => null))
      .then((data) => { if (data?.entries) setLeaderboard(data); })
      .catch(() => {});
  };
  useEffect(() => { refreshLeaderboard(); }, []);
  useEffect(() => {
    if (room?.phase === 'lobby' || room?.phase === 'results') refreshLeaderboard();
  }, [room?.phase]);

  // Sound: round start / win fanfare on phase changes.
  const prevPhaseRef = useRef(null);
  useEffect(() => {
    const phase = room?.phase;
    if (phase && prevPhaseRef.current && phase !== prevPhaseRef.current) {
      if (phase === 'playing') sfx.roundStart();
      if (phase === 'results') sfx.win();
    }
    if (phase) prevPhaseRef.current = phase;
  }, [room?.phase]);

  const connectSocket = (roomId, user, authSession = session) => {
    if (socketRef.current) socketRef.current.disconnect();
    setRoom(null);
    setConnectionError('');
    setKickedNotice(false);

    const socket = io(window.location.origin, {
      path: getSocketPath(),
      transports: ['websocket', 'polling'],
      addTrailingSlash: true,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      const joinPayload = { roomId };
      if (authSession?.accessToken) joinPayload.accessToken = authSession.accessToken;
      if (authSession?.mode === 'browser') joinPayload.user = user;
      socket.emit('room:join', joinPayload, (ack) => {
        if (!ack?.ok) {
          setConnectionError(ack?.error || (lang === 'ar' ? 'تعذّر دخول الغرفة.' : 'Unable to join the room.'));
          socket.disconnect();
          return;
        }
        setServerUserId(ack.userId || null);
      });
    });

    socket.on('connect_error', (error) => {
      setConnectionError(error?.message || (lang === 'ar' ? 'تعذّر الاتصال بالخادم.' : 'Could not connect to the server.'));
    });

    socket.on('disconnect', (reason) => {
      if (reason !== 'io client disconnect') {
        setConnectionError(lang === 'ar' ? 'انقطع الاتصال بالخادم.' : 'Disconnected from the server.');
      }
    });

    socket.on('room:state', (rawState) => {
      if (!rawState || typeof rawState !== 'object') return;
      const nextState = {
        ...rawState,
        players: Array.isArray(rawState.players) ? rawState.players.filter(Boolean) : [],
        catalog: Array.isArray(rawState.catalog) ? rawState.catalog.filter(Boolean) : [],
        settings: rawState.settings && typeof rawState.settings === 'object' ? rawState.settings : {},
        chat: Array.isArray(rawState.chat) ? rawState.chat : [],
      };
      if (nextState.serverTime) serverOffsetRef.current = nextState.serverTime - Date.now();
      setRoom(nextState);
      setStartError('');
      const current = nextState.players?.find((p) => p.id === (serverUserId || authSession?.user?.id));
      if (current) {
        setServerUserId(current.id);
        setSession((previous) => previous ? {
          ...previous,
          user: { id: current.id, name: current.name, avatar: current.avatar || null },
        } : previous);
      }
      setConnectionError('');
    });

    socket.on('room:kicked', () => {
      setKickedNotice(true);
      setRoom(null);
      socket.disconnect();
    });

  };

  const handleJoinSubmit = (e) => {
    e.preventDefault();
    const cleanName = joinName.trim() || (lang === 'ar' ? 'لاعب' : 'Player');
    const cleanRoom = joinRoom.trim() || 'ZZUE-LOBBY';
    sessionStorage.setItem('zzue_player_name', cleanName);
    const updated = {
      ...session,
      roomId: cleanRoom,
      needsNamePrompt: false,
      user: { ...session.user, name: cleanName },
    };
    setSession(updated);
    connectSocket(cleanRoom, updated.user, updated);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    sfx.muted = next;
    try { localStorage.setItem('zzue_muted', next ? '1' : '0'); } catch {}
    if (!next) sfx.click();
  };

  const inviteFriends = async () => {
    sfx.click();
    const url = 'https://discord.com/activities/1566764007904518144';
    try {
      if (navigator.share) {
        await navigator.share({ title: lang === 'ar' ? 'تعال العب معنا!' : 'Come play with us!', url });
        return;
      }
      throw new Error('no share');
    } catch (err) {
      if (err?.name === 'AbortError') return; // user cancelled share sheet
      try {
        await navigator.clipboard.writeText(url);
        setInviteCopied(true);
        setTimeout(() => setInviteCopied(false), 2000);
      } catch {
        window.prompt(lang === 'ar' ? 'انسخ رابط الدعوة:' : 'Copy the invite link:', url);
      }
    }
  };

  const myId = serverUserId || session?.user?.id;

  const renderLeaderboardRows = (entries, emptyText) => (
    !entries || entries.length === 0 ? (
      <p style={{ fontSize: 14, textAlign: 'center', padding: 12 }}>{emptyText}</p>
    ) : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {entries.slice(0, 10).map((e, idx) => (
          <div
            key={e.id}
            className={`player-row ${e.id === myId ? 'me' : ''}`}
            style={{
              padding: '10px 14px',
              background: idx === 0 ? 'rgba(245,158,11,0.16)' : undefined,
              borderColor: idx === 0 ? 'rgba(245,158,11,0.45)' : undefined,
            }}
          >
            <span style={{ width: 30, fontSize: 17, fontWeight: 900 }}>
              {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
            </span>
            <PlayerAvatar player={e} background="#7c5cff" />
            <div style={{ flex: 1, textAlign: 'start' }}>
              <div style={{ fontWeight: 800 }}>{e.name}{e.id === myId ? ` (${t.youBadge})` : ''}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {e.gamesPlayed} {t.gamesPlayed} • {e.wins} {t.wins}
              </div>
            </div>
            <div style={{ fontWeight: 900, color: '#fbbf24' }}>{(Number(e.totalPoints) || 0).toLocaleString()} {t.points}</div>
          </div>
        ))}
      </div>
    )
  );
  const isHost = room?.hostId === myId;
  const me = room?.players?.find((p) => p.id === myId);
  const connectedHumans = (room?.players || []).filter((p) => !p.isBot && p.connected !== false && !p.spectator && !p.lateJoiner);
  const readyCount = connectedHumans.filter((p) => p.ready).length;
  const allReady = connectedHumans.length > 0 && readyCount === connectedHumans.length;
  const notReadyNames = connectedHumans.filter((p) => !p.ready).map((p) => p.name);
  // Single shared ready fraction: results, setup and player list must agree.
  const readyFraction = `${readyCount}/${connectedHumans.length}`;
  // Team mode (co-op «جديد ✨» games): server-authoritative, host-controlled.
  const teamGame = room?.catalog?.find((g) => g.id === room.selectedGameId)?.category === 'new';
  const teamMode = !!room?.teamMode && teamGame;
  const teamPlayers = (room?.players || []).filter((p) => p.isBot || (p.connected !== false && !p.spectator && !p.lateJoiner));
  const teamCounts = {
    blue: teamPlayers.filter((p) => p.team === 'blue').length,
    red: teamPlayers.filter((p) => p.team === 'red').length,
  };
  const teamInvalid = teamMode && (teamCounts.blue === 0 || teamCounts.red === 0
    || Math.abs(teamCounts.blue - teamCounts.red) > 1);
  const teamLabel = (team) => (team === 'blue' ? `🔵 ${t.teamBlue}` : `🔴 ${t.teamRed}`);
  const tttDone = room?.gameState?.type === 'tic-tac-toe' && room.gameState.winner !== null;
  const canToggleReady = !!room && (room.phase !== 'playing' || tttDone);
  const toggleReady = () => {
    sfx.click();
    socketRef.current?.emit('room:toggle_ready');
  };
  const selectedGame = room?.catalog?.find((g) => g.id === room.selectedGameId);

  // Keep the Discord profile presence in sync with what the player is doing.
  useEffect(() => {
    if (!session?.discordSdk || !room) return;
    const gameName = selectedGame ? (lang === 'ar' ? selectedGame.titleAr : selectedGame.titleEn) : '';
    const group = 'قروب العيال';
    if (room.phase === 'playing' && gameName) {
      updateDiscordPresence(session.discordSdk, `يلعب ${gameName}`, group);
    } else if ((room.phase === 'setup' || room.phase === 'results') && gameName) {
      updateDiscordPresence(session.discordSdk, `يلعب في ${group}`, gameName);
    } else {
      updateDiscordPresence(session.discordSdk, `يلعب في ${group}`, 'في قروب العيال');
    }
  }, [session?.discordSdk, room?.phase, selectedGame?.id, lang]);

  const filteredCatalog = useMemo(() => {
    if (!room?.catalog) return [];
    if (category === 'all') return room.catalog;
    return room.catalog.filter((g) => g.category === category);
  }, [room?.catalog, category]);

  const onSelectGame = useCallback((gameId) => {
    sfx.click();
    socketRef.current?.emit('room:select_game', { gameId });
  }, []);

  useEffect(() => {
    if (['setup', 'playing', 'results'].includes(room?.phase)) {
      setDockSection('games');
      setShowLeaderboard(false);
      setShowMedia(false);
      setSetupTab('settings');
    }
  }, [room?.phase]);

  const goToSection = (section) => {
    // Mobile: native DOCUMENT scrolling (no inner scroller — it trapped
    // upward scroll in the Discord webview). Desktop: .stage scroller.
    setDockSection(section);
    setShowMedia(section === 'media');
    sfx.click();
    if (section === 'media') {
      setShowLeaderboard(false);
      document.querySelector('.app-shell')?.scrollTo(0, 0);
      window.scrollTo(0, 0);
      return;
    }
    if (window.innerWidth <= 700) {
      // Mobile: dock switches VIEWS (one screen each); the fixed
      // .app-shell root is the only scroller — reset it to top.
      if (section === 'leaderboard') { setShowLeaderboard(true); refreshLeaderboard(); }
      if (section === 'home' || section === 'games') setShowLeaderboard(false);
      document.querySelector('.app-shell')?.scrollTo(0, 0);
      return;
    }
    const ws = document.querySelector('.workspace');
    const docScroll = !ws || ['visible', 'clip'].includes(getComputedStyle(ws).overflowY);
    const scroller = docScroll ? null : stageRef.current;
    const scrollTop = () => {
      if (docScroll) window.scrollTo(0, 0);
      else scroller?.scrollTo({ top: 0, behavior: 'auto' });
    };
    const scrollToEl = (el) => {
      if (!el) return;
      if (docScroll) {
        window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 8));
        return;
      }
      if (!scroller) return;
      const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      scroller.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
    };
    if (section === 'leaderboard') {
      setShowLeaderboard(true);
      refreshLeaderboard();
      scrollTop();
      return;
    }
    if (section === 'home' || section === 'games') setShowLeaderboard(false);
    if (section === 'home') scrollTop();
    if (section === 'games') scrollToEl(gamesRef.current);
    if (section === 'players') scrollToEl(playersRef.current);
  };

  const handleStartGame = () => {
    sfx.click();
    socketRef.current?.emit('room:start_game', {}, (res) => {
      if (res?.errorAr || res?.errorEn) {
        setStartError(lang === 'ar' ? res.errorAr : res.errorEn);
      } else {
        setStartError('');
      }
    });
  };

  if (bootError) {
    return (
      <div className="modal-backdrop">
        <div className="modal-card" style={{ textAlign: 'center' }}>
          <div className="brand-logo" style={{ margin: '0 auto', width: 52, height: 52, fontSize: 20 }}>Z</div>
          <h2>{lang === 'ar' ? 'تعذّر تشغيل قروب العيال' : 'Could not start Party Games Hub'}</h2>
          <p style={{ color: '#fca5a5', fontSize: 13.5, lineHeight: 1.6 }}>{bootError}</p>
          <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>
            {lang === 'ar' ? 'جرّب تسكّر الـ Activity وتفتحه من جديد.' : 'Try closing and reopening the Activity.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`app-shell mobile-view-${dockSection} phase-${room?.phase || 'boot'}`}>
      {/* Full-screen welcome experience for browser preview */}
      {session?.needsNamePrompt && (
        <div className="join-screen" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <div className="join-ambient join-ambient-one" aria-hidden="true" />
          <div className="join-ambient join-ambient-two" aria-hidden="true" />
          <div className="join-grid-glow" aria-hidden="true" />

          <div className="join-frame">
            <header className="join-topbar">
              <div className="join-brand-lockup">
                <div className="brand-logo join-brand-mark">ZZ</div>
                <div>
                  <div className="join-brand-name">{lang === 'ar' ? 'مركز' : 'PARTY'} <span>{lang === 'ar' ? 'الألعاب' : 'GAMES HUB'}</span></div>
                  <div className="join-brand-caption">PLAY TOGETHER</div>
                </div>
              </div>
              <div className="join-topbar-right">
                <span className="join-live-tag"><span /> {lang === 'ar' ? 'غرفتك بانتظارك' : 'YOUR PARTY IS READY'}</span>
                <button type="button" className="join-language-tag" onClick={toggleLang} aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل للعربية'}><Globe size={14} /> {lang === 'ar' ? 'AR' : 'EN'}</button>
              </div>
            </header>

            <div className="join-layout">
              <section className="join-story">
                <div className="join-eyebrow"><Sparkles size={15} /> {lang === 'ar' ? 'اللعب أحلى مع جماعتك' : 'BETTER TOGETHER'}</div>
                <h1>
                  {lang === 'ar' ? <>ليلتكم تبدأ<br /><span>بلحظة لعب.</span></> : <>Game night<br /><span>starts here.</span></>}
                </h1>
                <p className="join-story-copy">
                  {lang === 'ar'
                    ? 'اجمع أصحابك في غرفة واحدة، اختاروا لعبتكم، وخلو التحدي يبدأ.'
                    : 'Bring your friends into one room, pick a game, and let the good times begin.'}
                </p>

                <div className="join-highlights">
                  <div className="join-highlight">
                    <span className="join-highlight-icon violet"><Gamepad2 size={17} /></span>
                    <span><strong>13</strong><small>{lang === 'ar' ? 'ألعاب جماعية' : 'PARTY GAMES'}</small></span>
                  </div>
                  <div className="join-highlight">
                    <span className="join-highlight-icon cyan"><Users size={17} /></span>
                    <span><strong>1–8</strong><small>{lang === 'ar' ? 'لاعبين معًا' : 'PLAYERS'}</small></span>
                  </div>
                  <div className="join-highlight">
                    <span className="join-highlight-icon pink"><Zap size={17} /></span>
                    <span><strong>LIVE</strong><small>{lang === 'ar' ? 'تحدي مباشر' : 'REAL-TIME'}</small></span>
                  </div>
                </div>

                <div className="join-showcase" aria-hidden="true">
                  <div className="join-showcase-glow" />
                  <div className="join-showcase-orbit orbit-a" />
                  <div className="join-showcase-orbit orbit-b" />
                  <div className="join-showcase-card">
                    <div className="join-showcase-head">
                      <span className="join-showcase-brand"><i /> PARTY LOBBY</span>
                      <span className="join-showcase-live"><i /> LIVE</span>
                    </div>
                    <div className="join-showcase-title">
                      <div><small>{lang === 'ar' ? 'مساحتكم للعب' : 'YOUR PARTY SPACE'}</small><strong>{lang === 'ar' ? <>اختاروا<br />مهمتكم</> : <>Choose your<br />next challenge</>}</strong></div>
                      <div className="join-controller"><Gamepad2 size={30} strokeWidth={1.7} /></div>
                    </div>
                    <div className="join-game-tiles">
                      <div className="join-game-tile tile-purple"><span><Brain size={16} /></span><b>{lang === 'ar' ? 'تحدي المعلومات' : 'TRIVIA CLASH'}</b><small>{lang === 'ar' ? 'أثبت سرعة بديهتك' : 'Quick thinking'}</small></div>
                      <div className="join-game-tile tile-pink"><span><Palette size={16} /></span><b>{lang === 'ar' ? 'رسم وتخمين' : 'DRAW & GUESS'}</b><small>{lang === 'ar' ? 'ارسمها بطريقتك' : 'Make them guess'}</small></div>
                    </div>
                    <div className="join-showcase-foot"><span className="join-avatar-stack"><i>س</i><i>ن</i><i>م</i><i>+</i></span><span>{lang === 'ar' ? 'أصحابك بانتظارك' : 'FRIENDS ARE WAITING'}</span><ArrowLeft size={15} /></div>
                  </div>
                  <div className="join-float-badge badge-trophy"><Trophy size={15} /> {lang === 'ar' ? 'لحظة الفوز' : 'VICTORY MOMENT'}</div>
                  <div className="join-float-badge badge-zap"><Zap size={15} /> {lang === 'ar' ? 'دورك الآن!' : 'YOUR TURN!'}</div>
                </div>
              </section>

              <section className="join-panel-wrap">
                <form className="join-panel" onSubmit={handleJoinSubmit}>
                  <div className="join-panel-topline">
                    <span className="join-step-label">01 <i /> {lang === 'ar' ? 'ابدأ اللعب' : 'GET STARTED'}</span>
                    <span className="join-ready-label"><i /> READY</span>
                  </div>

                  <div className="join-panel-icon"><Play size={22} fill="currentColor" /></div>
                  <h2>{t.joinModalTitle}</h2>
                  <p className="join-panel-subtitle">{t.joinModalSub}</p>

                  <div className="join-form-fields">
                    <div className="join-field">
                      <label htmlFor="join-player-name">{t.yourName}</label>
                      <div className="join-input-wrap">
                        <span className="join-field-icon"><Users size={17} /></span>
                        <input
                          id="join-player-name"
                          className="input join-input"
                          autoFocus
                          required
                          maxLength={24}
                          value={joinName}
                          onChange={(e) => setJoinName(e.target.value)}
                          placeholder={lang === 'ar' ? 'مثال: فيصل' : 'e.g. Faisal'}
                        />
                      </div>
                    </div>

                    <div className="join-field">
                      <label htmlFor="join-room-code">{t.roomInput}</label>
                      <div className="join-input-wrap room-code-wrap">
                        <span className="join-room-prefix">#</span>
                        <input
                          id="join-room-code"
                          className="input join-input"
                          maxLength={32}
                          value={joinRoom}
                          onChange={(e) => setJoinRoom(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  <button className="join-submit" type="submit">
                    <span>{t.enterLobby}</span>
                    <span className="join-submit-icon">{lang === 'ar' ? <ArrowLeft size={18} /> : <ArrowRight size={18} />}</span>
                  </button>

                  <div className="join-card-footer">
                    <span><CheckCircle2 size={14} /> {lang === 'ar' ? 'دخول سريع — اللعب يبدأ خلال ثوانٍ' : 'Quick setup — your game starts in seconds'}</span>
                    <span className="join-footer-stars"><i>✦</i><i>✦</i><i>✦</i></span>
                  </div>
                </form>

                <div className="join-panel-note"><Sparkles size={14} /> {lang === 'ar' ? 'مصممة لتعيشوا اللحظة معًا' : 'MADE FOR YOUR NEXT GREAT MOMENT'}</div>
              </section>
            </div>

            <footer className="join-footer"><span>{lang === 'ar' ? 'قروب العيال' : 'PARTY GAMES HUB'} <i>•</i> {lang === 'ar' ? 'العبوا معًا' : 'PLAY TOGETHER'}</span><span>{lang === 'ar' ? 'غرفة واحدة. ضحك كثير.' : 'ONE ROOM. ALL THE FUN.'}</span></footer>
          </div>
        </div>
      )}

      <div className="app-scroll-content">
      {/* Top Navigation Bar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo">ZZ</div>
          <div>
            <div className="brand-title">{lang === 'ar' ? 'قروب العيال' : 'Party Games Hub'}</div>
            <div className="brand-sub">{t.brandSub}</div>
          </div>
        </div>

        <div className="topbar-meta">
          <span className={`pill ${session?.mode === 'discord' ? 'pill-live' : 'pill-preview'}`}>
            <Sparkles size={13} />
            {session?.mode === 'discord' ? t.discordLive : t.browserPreview}
          </span>

          {room && (
            <span className="pill">
              <Users size={13} />
              {room.players.length} {t.playersLabel}
            </span>
          )}

          <button
            className="icon-btn"
            onClick={toggleLang}
            title="Switch Language"
            aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل للعربية'}
          >
            <Globe size={17} />
          </button>

          <button className="pill" onClick={inviteFriends} title={t.inviteFriends} aria-label={t.inviteFriends}>
            {inviteCopied ? <Check size={13} color="#57f287" /> : <Share2 size={13} />}
            {inviteCopied ? t.inviteCopied : t.inviteFriends}
          </button>

          <button
            className="icon-btn"
            onClick={toggleMute}
            title={muted ? t.soundOff : t.soundOn}
            aria-label={muted ? t.soundOff : t.soundOn}
            style={muted ? { color: '#f87171', borderColor: 'rgba(248,113,113,.6)' } : undefined}
          >
            {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
        </div>
      </header>

      {connectionError && (
        <div role="alert" style={{ margin: '12px 18px 0', padding: '10px 14px', borderRadius: 10, background: 'rgba(237,66,69,0.16)', color: '#fca5a5', fontSize: 13 }}>
          {connectionError}
        </div>
      )}

      {/* Main Content + Sidebar */}
      {showMedia ? (
        <GameErrorBoundary lang={lang}>
          <Suspense fallback={<div className="panel" style={{ textAlign: 'center', margin: '24px auto', padding: 30 }}>{lang === 'ar' ? 'جارٍ تحميل الأفلام والمسلسلات…' : 'Loading movies & series…'}</div>}>
            <MediaSection lang={lang} userId={myId} onBack={() => goToSection('games')} />
          </Suspense>
        </GameErrorBoundary>
      ) : (
      <div className="workspace">
        <main className="stage" ref={stageRef}>
          <GameErrorBoundary lang={lang}>
          {showLeaderboard && room && room.phase !== 'lobby' && (
            <div className="panel lb-panel" style={{ padding: 18 }}>
              <h2 style={{ fontSize: 20, marginBottom: 4 }}>{t.leaderboardTitle}</h2>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>{t.leaderboardSub}</p>
              {renderLeaderboardRows(leaderboard.entries, t.leaderboardEmpty)}
              <div className="lb-previous">
                <h3 style={{ fontSize: 16, margin: '18px 0 10px' }}>{t.previousChampions}</h3>
                {renderLeaderboardRows(leaderboard.previousWeek?.entries || [], t.previousEmpty)}
              </div>
            </div>
          )}
          {!room ? (
            <div className="panel" style={{ textAlign: 'center', margin: 'auto', padding: 36 }}>
              <h3>{kickedNotice ? t.kickedNotice : lang === 'ar' ? 'جارٍ الاتصال بالغرفة...' : 'Connecting to the lobby...'}</h3>
              {kickedNotice && <p style={{ color: 'var(--text-muted)', marginTop: 8 }}>{t.kickedSub}</p>}
            </div>
          ) : room.phase === 'lobby' ? (
            <>
              {showLeaderboard && (
                <div className="panel lb-panel" style={{ padding: 18 }}>
                  <h2 style={{ fontSize: 20, marginBottom: 4 }}>{t.leaderboardTitle}</h2>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 6 }}>{t.leaderboardWeekly}</p>
                  {leaderboard.nextReset && (
                    <p style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>
                      🔄 {t.leaderboardResets}{' '}
                      {new Date(leaderboard.nextReset).toLocaleString(lang === 'ar' ? 'ar-SA' : 'en-US', {
                        weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
                        timeZone: 'Asia/Riyadh',
                      })}
                    </p>
                  )}
                  <p className="lb-sub" style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>{t.leaderboardSub}</p>
                  {renderLeaderboardRows(leaderboard.entries, t.leaderboardEmpty)}
                  <div className="lb-previous">
                    <h3 style={{ fontSize: 16, margin: '18px 0 10px' }}>{t.previousChampions}</h3>
                    {renderLeaderboardRows(leaderboard.previousWeek?.entries || [], t.previousEmpty)}
                  </div>
                </div>
              )}

              {!isHost && (
                <div className="waiting-host-banner" role="status">
                  ⏳ {lang === 'ar' ? 'بانتظار المضيف يختار اللعبة — تقدر تشوف الألعاب بس ما تقدر تختار' : 'Waiting for the host to pick a game — you can browse, but only the host chooses'}
                </div>
              )}

              {/* Organized Category Tabs */}
              {me && (
                <div className="mobile-ready-bar">
                  {!me.spectator && (
                    <button type="button" className={`ready-heading-btn ${me.ready ? 'is-ready' : ''}`} aria-pressed={!!me.ready} onClick={toggleReady}>
                      <CheckCircle2 size={20} /> {me.ready ? t.ready : t.notReady}
                    </button>
                  )}
                  <button type="button" className={`spectator-toggle-btn ${me.spectator ? 'is-spectating' : ''}`} aria-pressed={!!me.spectator}
                    onClick={() => { sfx.click(); socketRef.current?.emit('room:toggle_spectator'); }}>
                    {me.spectator || me.lateJoiner ? t.playToggle : t.spectateToggle}
                  </button>
                </div>
              )}
              <div className="tabs-row" ref={gamesRef}>
                {[
                  { id: 'all', label: `${t.catAll} (${room.catalog.length})` },
                  { id: 'new', label: t.catNew },
                  { id: 'party', label: t.catParty },
                  { id: 'strategy', label: t.catStrategy },
                  { id: 'speed', label: t.catSpeed },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    className={`tab-btn ${category === tab.id ? 'active' : ''}`}
                    onClick={() => {
                      sfx.click();
                      setCategory(tab.id);
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Games Cards Grid */}
              <div className="games-grid">
                {filteredCatalog.map((game, gameIndex) => (
                  <GameCard key={game.id} game={game} lang={lang} isHost={isHost}
                    featured={category === 'all' && gameIndex === 0}
                    wide={category === 'all' && gameIndex === 3}
                    playersLabel={t.playersLabel} selectLabel={t.selectGame}
                    onlyHostLabel={t.onlyHostSelect} onSelect={onSelectGame} />
                ))}
              </div>
            </>
          ) : room.phase === 'setup' && selectedGame ? (
            <div className={`panel setup-panel setup-tab-${setupTab}`} style={{ width: 'min(760px, 100%)', margin: '0 auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18, flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div className="game-icon-box" style={{ background: selectedGame.accent }}>
                    {React.createElement(GAME_ICONS[selectedGame.id] || Sparkles, { size: 24 })}
                  </div>
                  <div>
                    <h2 style={{ fontSize: 22 }}>{lang === 'ar' ? selectedGame.titleAr : selectedGame.titleEn}</h2>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                      {lang === 'ar' ? selectedGame.descAr : selectedGame.descEn}
                    </p>
                  </div>
                </div>
                {isHost && (
                  <button className="btn btn-ghost btn-sm" onClick={() => socketRef.current?.emit('room:back_to_lobby')}>
                    {lang === 'ar' ? <ArrowRight size={15} /> : <ArrowLeft size={15} />}
                    {t.backToLobby}
                  </button>
                )}
              </div>

              {teamGame && (
                <div className="setup-mobile-tabs" role="tablist">
                  <button type="button" role="tab" aria-selected={setupTab === 'settings'}
                    className={`tab-btn ${setupTab === 'settings' ? 'active' : ''}`}
                    onClick={() => { sfx.click(); setSetupTab('settings'); }}>
                    {lang === 'ar' ? '⚙️ الإعدادات' : '⚙️ Settings'}
                  </button>
                  <button type="button" role="tab" aria-selected={setupTab === 'teams'}
                    className={`tab-btn ${setupTab === 'teams' ? 'active' : ''}`}
                    onClick={() => { sfx.click(); setSetupTab('teams'); }}>
                    {lang === 'ar' ? '👥 التيمات' : '👥 Teams'}
                  </button>
                </div>
              )}

              <div className="setup-grid">
                {Array.isArray(selectedGame.roundsOptions) && (
                  <div className="setting-box">
                    <label>{t.rounds}</label>
                    <div className="chip-group">
                      {selectedGame.roundsOptions.map((n) => (
                        <button
                          key={n}
                          className={`chip ${Number(room.settings.rounds) === n ? 'active' : ''}`}
                          disabled={!isHost}
                          onClick={() => socketRef.current?.emit('room:update_settings', { rounds: n })}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selectedGame.id === 'draw-guess' && (
                  <div className="setting-box">
                    <label>{t.drawTime}</label>
                    <div className="chip-group">
                      {[45, 65, 80].map((s) => (
                        <button
                          key={s}
                          className={`chip ${Number(room.settings.drawTime) === s ? 'active' : ''}`}
                          disabled={!isHost}
                          onClick={() => socketRef.current?.emit('room:update_settings', { drawTime: s })}
                        >
                          {s}s
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selectedGame.id === 'tic-tac-toe' && (
                  <div className="setting-box">
                    <label>{t.gridSize}</label>
                    <div className="chip-group">
                      {[3, 4].map((sz) => (
                        <button
                          key={sz}
                          className={`chip ${Number(room.settings.gridSize) === sz ? 'active' : ''}`}
                          disabled={!isHost}
                          onClick={() => socketRef.current?.emit('room:update_settings', { gridSize: sz })}
                        >
                          {sz}×{sz}
                        </button>
                      ))}
                    </div>
                  </div>
                )}


                {selectedGame.id === 'card-match' && (
                  <div className="setting-box">
                    <label>{lang === 'ar' ? 'عدد الكروت 🃏 (كل كرت له زوج)' : 'Number of cards 🃏 (every card has a pair)'}</label>
                    <div className="chip-group">
                      {[20, 32, 50, 100].map((n) => (
                        <button
                          key={n}
                          className={`chip ${Number(room.settings.cardCount) === n ? 'active' : ''}`}
                          disabled={!isHost}
                          onClick={() => { setCardCountNote(''); socketRef.current?.emit('room:update_settings', { cardCount: n }); }}
                        >
                          {n} {lang === 'ar' ? 'كرت' : 'cards'}
                        </button>
                      ))}
                    </div>
                    {isHost && (
                      <form
                        style={{ display: 'flex', gap: 6, marginTop: 8 }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const western = customCardCount.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
                          const n = Math.floor(Number(western));
                          if (!Number.isFinite(n) || n < 8 || n > 100) {
                            setCardCountNote(lang === 'ar' ? '⚠️ اكتب عدداً من 8 إلى 100 كرت.' : '⚠️ Enter a number from 8 to 100 cards.');
                            return;
                          }
                          const even = n % 2 === 0 ? n : Math.min(100, n + 1);
                          setCardCountNote(even !== n
                            ? (lang === 'ar' ? `العدد لازم يكون زوجي عشان كل كرت له زوج يطابقه — صار ${even} كرت (${even / 2} زوج).` : `The count must be even so every card has a matching pair — set to ${even} cards (${even / 2} pairs).`)
                            : (lang === 'ar' ? `تمام: ${even} كرت (${even / 2} زوج).` : `Set: ${even} cards (${even / 2} pairs).`));
                          socketRef.current?.emit('room:update_settings', { cardCount: even });
                        }}
                      >
                        <input
                          className="input"
                          style={{ flex: 1, minWidth: 0 }}
                          value={customCardCount}
                          onChange={(e) => setCustomCardCount(e.target.value)}
                          placeholder={lang === 'ar' ? 'عدد مخصص (8-100)' : 'Custom count (8-100)'}
                          inputMode="numeric"
                          maxLength={3}
                          aria-label={lang === 'ar' ? 'عدد كروت مخصص' : 'Custom card count'}
                        />
                        <button type="submit" className="btn btn-primary btn-sm">
                          {lang === 'ar' ? 'تطبيق' : 'Apply'}
                        </button>
                      </form>
                    )}
                    <div style={{ fontSize: 13, fontWeight: 700, marginTop: 6 }}>
                      {lang === 'ar'
                        ? `الحالي: ${Number(room.settings.cardCount) || 32} كرت = ${(Number(room.settings.cardCount) || 32) / 2} زوج`
                        : `Current: ${Number(room.settings.cardCount) || 32} cards = ${(Number(room.settings.cardCount) || 32) / 2} pairs`}
                    </div>
                    {cardCountNote && (
                      <div role="status" style={{ fontSize: 13, color: '#fbbf24', fontWeight: 700, marginTop: 4 }}>{cardCountNote}</div>
                    )}
                  </div>
                )}

                {selectedGame.id === 'card-match' && (
                  <div className="setting-box">
                    <label>{lang === 'ar' ? 'وقت المباراة ⏱' : 'Match time ⏱'}</label>
                    <div className="chip-group">
                      {[0, 60, 120, 180, 300, 600].map((sec) => (
                        <button
                          key={sec}
                          className={`chip ${Number(room.settings.cardTimeSeconds || 0) === sec ? 'active' : ''}`}
                          disabled={!isHost}
                          aria-pressed={Number(room.settings.cardTimeSeconds || 0) === sec}
                          onClick={() => { setCardTimeNote(''); socketRef.current?.emit('room:update_settings', { cardTimeSeconds: sec }); }}
                        >
                          {sec === 0
                            ? (lang === 'ar' ? 'بدون حد' : 'No limit')
                            : lang === 'ar'
                              ? (sec === 60 ? 'دقيقة' : sec === 120 ? 'دقيقتين' : `${sec / 60} دقائق`)
                              : `${sec / 60} min`}
                        </button>
                      ))}
                    </div>
                    {isHost && (
                      <form
                        style={{ display: 'flex', gap: 6, marginTop: 8 }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const western = customCardTime.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
                          const mins = Math.floor(Number(western));
                          if (!Number.isFinite(mins) || mins < 1 || mins > 30) {
                            setCardTimeNote(lang === 'ar' ? '⚠️ اكتب وقتاً من 1 إلى 30 دقيقة.' : '⚠️ Enter a time from 1 to 30 minutes.');
                            return;
                          }
                          setCardTimeNote(lang === 'ar' ? `تمام: وقت المباراة ${mins} ${mins === 1 ? 'دقيقة' : mins === 2 ? 'دقيقتين' : mins <= 10 ? 'دقائق' : 'دقيقة'}.` : `Set: match time ${mins} min.`);
                          socketRef.current?.emit('room:update_settings', { cardTimeSeconds: mins * 60 });
                        }}
                      >
                        <input
                          className="input"
                          style={{ flex: 1, minWidth: 0 }}
                          value={customCardTime}
                          onChange={(e) => setCustomCardTime(e.target.value)}
                          placeholder={lang === 'ar' ? 'وقت مخصص بالدقائق (1-30)' : 'Custom minutes (1-30)'}
                          inputMode="numeric"
                          maxLength={2}
                          aria-label={lang === 'ar' ? 'وقت مباراة مخصص بالدقائق' : 'Custom match time in minutes'}
                        />
                        <button type="submit" className="btn btn-primary btn-sm">
                          {lang === 'ar' ? 'تطبيق' : 'Apply'}
                        </button>
                      </form>
                    )}
                    <div style={{ fontSize: 13, fontWeight: 700, marginTop: 6 }}>
                      {Number(room.settings.cardTimeSeconds || 0) > 0
                        ? (lang === 'ar'
                          ? `الحالي: ${Math.round(Number(room.settings.cardTimeSeconds) / 60)} ${Number(room.settings.cardTimeSeconds) === 60 ? 'دقيقة' : Number(room.settings.cardTimeSeconds) === 120 ? 'دقيقتين' : Number(room.settings.cardTimeSeconds) <= 600 ? 'دقائق' : 'دقيقة'} — ينتهي الوقت تنتهي المباراة بالنقاط الحالية`
                          : `Current: ${Math.round(Number(room.settings.cardTimeSeconds) / 60)} min — when time runs out the match ends at current scores`)
                        : (lang === 'ar' ? 'الحالي: بدون حد — المباراة تكمل لين تطابقون كل الكروت' : 'Current: no limit — play until every pair is matched')}
                    </div>
                    {cardTimeNote && (
                      <div role="status" style={{ fontSize: 13, color: '#fbbf24', fontWeight: 700, marginTop: 4 }}>{cardTimeNote}</div>
                    )}
                  </div>
                )}

                <div className="setting-box">
                  <label>{lang === 'ar' ? 'عدد اللاعبين المطلوب' : 'Required Players'}</label>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>
                    {room.players.filter((p) => !p.spectator).length} / {selectedGame.minPlayers}-{selectedGame.maxPlayers} {t.playersLabel}
                  </div>
                  {isHost && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <button className="btn btn-ghost btn-sm" onClick={() => socketRef.current?.emit('room:add_bot')}>
                        <Bot size={14} /> {t.addBot}
                      </button>
                      {room.players.some((p) => p.isBot) && (
                        <button className="btn btn-danger btn-sm" onClick={() => socketRef.current?.emit('room:remove_bots')}>
                          {t.removeBots}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>


              {teamGame && (
                <div className="setting-box team-panel">
                  <label>{t.teamMode}</label>
                  <div className="chip-group">
                    <button
                      className={`chip ${!teamMode ? 'active' : ''}`}
                      disabled={!isHost}
                      aria-pressed={!teamMode}
                      onClick={() => socketRef.current?.emit('room:set_team_mode', { enabled: false })}
                    >
                      {t.teamOff}
                    </button>
                    <button
                      className={`chip ${teamMode ? 'active' : ''}`}
                      disabled={!isHost}
                      aria-pressed={teamMode}
                      onClick={() => socketRef.current?.emit('room:set_team_mode', { enabled: true })}
                    >
                      {t.teamOn}
                    </button>
                    {teamMode && isHost && (
                      <button className="btn btn-ghost btn-sm" onClick={() => socketRef.current?.emit('room:shuffle_teams')}>
                        {t.teamShuffle}
                      </button>
                    )}
                  </div>
                  {teamMode ? (
                    <>
                      <div className="team-columns">
                        {['blue', 'red'].map((team) => (
                          <div key={team} className={`team-col ${team}`}>
                            <div className="team-col-title">{teamLabel(team)} ({teamCounts[team]})</div>
                            {teamPlayers.filter((p) => p.team === team).map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                className="team-member"
                                disabled={!isHost}
                                title={isHost ? t.teamSwitch : undefined}
                                aria-label={isHost ? `${t.teamSwitch}: ${p.name}` : p.name}
                                onClick={() => socketRef.current?.emit('room:assign_team', { targetId: p.id })}
                              >
                                {p.name}{p.isBot ? ` (${t.botBadge})` : ''}{p.id === myId ? ` (${t.youBadge})` : ''}
                              </button>
                            ))}
                          </div>
                        ))}
                      </div>
                      {isHost && <div className="team-hint">{t.teamTapHint}</div>}
                      {teamInvalid && <div role="alert" className="team-warning">⚠️ {t.teamImbalanced}</div>}
                    </>
                  ) : (
                    <div className="team-hint">{t.teamAutoHint}</div>
                  )}
                </div>
              )}

              {teamInvalid && setupTab !== 'teams' && (
                <div role="alert" className="team-warning" style={{ marginBottom: 14 }}>⚠️ {t.teamImbalanced}</div>
              )}
              {startError && (
                <div style={{ padding: '10px 14px', borderRadius: 10, background: 'rgba(237,66,69,0.16)', color: '#fca5a5', fontSize: 13, marginBottom: 14 }}>
                  {startError}
                </div>
              )}

              {me && (
                <div className="mobile-ready-bar">
                  {!me.spectator && (
                    <button type="button" className={`ready-heading-btn ${me.ready ? 'is-ready' : ''}`} aria-pressed={!!me.ready} onClick={toggleReady}>
                      <CheckCircle2 size={20} /> {me.ready ? t.ready : t.notReady}
                    </button>
                  )}
                  <button type="button" className={`spectator-toggle-btn ${me.spectator ? 'is-spectating' : ''}`} aria-pressed={!!me.spectator}
                    onClick={() => { sfx.click(); socketRef.current?.emit('room:toggle_spectator'); }}>
                    {me.spectator || me.lateJoiner ? t.playToggle : t.spectateToggle}
                  </button>
                </div>
              )}
              {!allReady && (
                <div role="status" style={{ textAlign: 'center', fontWeight: 800, color: '#fbbf24', marginBottom: 12 }}>
                  ⏳ {t.waitingReady} ({readyCount}/{connectedHumans.length})
                  {notReadyNames.length > 0 && <> — {t.notReadyBadge}: {notReadyNames.map((n, i) => <span key={i}>{i > 0 && (lang === 'ar' ? '، ' : ', ')}<bdi>{n}</bdi></span>)}</>}
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                {isHost ? (
                  <button
                    className="btn btn-success"
                    style={{ padding: '12px 26px', fontSize: 15, minHeight: 52 }}
                    disabled={!allReady || teamInvalid}
                    onClick={handleStartGame}
                  >
                    <Play size={17} /> {allReady ? t.startGame : `${t.waitingReady} (${readyFraction})`}
                  </button>
                ) : (
                  <span className="pill">{allReady ? t.waitingHostStart : `${t.waitingReady} (${readyFraction})`}</span>
                )}
              </div>
            </div>
          ) : room.phase === 'playing' && room.gameState ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h2 style={{ fontSize: 18, display: 'flex', alignItems: 'center', gap: 8 }}>
                  {selectedGame && React.createElement(GAME_ICONS[selectedGame.id] || Sparkles, { size: 20, color: selectedGame.accent })}
                  {selectedGame ? (lang === 'ar' ? selectedGame.titleAr : selectedGame.titleEn) : ''}
                </h2>
                {isHost && (
                  <button className="btn btn-ghost btn-sm" onClick={() => socketRef.current?.emit('room:back_to_lobby')}>
                    {lang === 'ar' ? <ArrowRight size={14} /> : <ArrowLeft size={14} />}
                    {t.backToLobby}
                  </button>
                )}
              </div>

              {room.leaderboardNotice?.code === 'cooldown' && (
                <div role="alert" style={{ color: '#fbbf24', fontWeight: 700, textAlign: 'center' }}>
                  {lang === 'ar' ? 'ما انحسبت بالصدارة — لعب سريع متكرر. العب مباراة كاملة عشان تنحسب.' : 'Not counted on the leaderboard — repeated fast play. Play a full match to count.'}
                </div>
              )}
              {room.gameState.spectating && (
                <div className="spectate-banner" role="status">
                  <div className="spectate-banner-title">{t.spectateBanner}</div>
                  <div className="spectate-banner-sub">
                    {room.gameState.spectateReason === 'late' ? t.spectateLate
                      : room.gameState.spectateReason === 'voluntary' ? t.spectateVoluntary
                        : room.gameState.spectateReason === 'eliminated' ? t.spectateEliminated
                          : t.spectateFinished}
                  </div>
                  {(room.gameState.stillPlayingIds || []).length > 0 && (
                    <div className="spectate-banner-sub">
                      {t.stillPlaying}: {(room.gameState.stillPlayingIds || [])
                        .map((id) => room.players.find((p) => p.id === id)?.name)
                        .filter(Boolean)
                        .join(lang === 'ar' ? '، ' : ', ')}
                    </div>
                  )}
                </div>
              )}
              {room.gameState.teamMode && room.gameState.teamScores && (
                <div className="team-score-bar" role="status">
                  <span className="team-score blue">🔵 {t.teamBlue} {room.gameState.teamScores.blue}</span>
                  <span className="team-score-sep">—</span>
                  <span className="team-score red">{room.gameState.teamScores.red} {t.teamRed} 🔴</span>
                </div>
              )}
              <TimedGame endsAt={room.gameState.endsAt} matchEndsAt={room.gameState.matchEndsAt} phase={room.phase} serverOffsetRef={serverOffsetRef}>{(timeLeft, matchTimeLeft) => (
              <GameErrorBoundary key={room.gameState.type} lang={lang}>
              <Suspense fallback={<div className="panel" style={{ textAlign: 'center', padding: 24 }}>{lang === 'ar' ? 'جارٍ تحميل اللعبة...' : 'Loading game...'}</div>}>
              {room.gameState.type === 'draw-guess' && (
                <DrawGuessGame socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'trivia-clash' && (
                <TriviaClashGame socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'impostor-word' && (
                <ImpostorWordGame socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'tic-tac-toe' && (
                <TicTacToeGame socket={socketRef.current} room={room} myId={myId} t={t} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'reaction-arena' && (
                <ReactionArenaGame socket={socketRef.current} room={room} myId={myId} lang={lang} />
              )}
              {room.gameState.type === 'code-breaker' && (
                <CodeBreakerGame key={room.gameState.round || 0} socket={socketRef.current} room={room} myId={myId} lang={lang} />
              )}
              {room.gameState.type === 'pixel-reveal' && (
                <PixelRevealGame key={room.gameState.round || 0} socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'word-chain' && (
                <WordChainGame key={room.gameState.round || 0} socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'memory-sequence' && (
                <MemorySequenceGame key={room.gameState.round || 0} socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'guess-price' && (
                <GuessPriceGame key={room.gameState.round || 0} socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'who-am-i' && (
                <WhoAmIGame key={room.gameState.round || 0} socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'hidden-treasure' && (
                <HiddenTreasureGame key={room.gameState.round || 0} socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} />
              )}
              {room.gameState.type === 'card-match' && (
                <CardMatchGame socket={socketRef.current} room={room} myId={myId} lang={lang} timeLeft={timeLeft} matchTimeLeft={matchTimeLeft} />
              )}
              </Suspense>
              </GameErrorBoundary>
              )}</TimedGame>
            </div>
          ) : room.phase === 'results' && room.lastResults ? (
            <div className="panel results-panel" style={{ margin: '0 auto', textAlign: 'center' }}>
              <Trophy size={48} color="#fbbf24" style={{ marginBottom: 10 }} />
              <h2 style={{ fontSize: 24, marginBottom: 18 }}>{t.resultsTitle}</h2>
              {room.lastResults.endReason === 'time' && (
                <div role="status" style={{ fontWeight: 800, color: '#fbbf24', marginBottom: 14 }}>
                  {lang === 'ar' ? '⏱ انتهى وقت المباراة — النتيجة بالنقاط الحالية' : '⏱ Match time is up — results at current scores'}
                </div>
              )}
              {room.lastResults.teams && (
                <div className={`team-result ${room.lastResults.teams.winner}`} role="status">
                  {room.lastResults.teams.winner === 'tie'
                    ? `🤝 ${t.teamTie}`
                    : `🏆 ${t.teamWinner}: ${teamLabel(room.lastResults.teams.winner)}`}
                  <div className="team-result-scores">
                    <span>🔵 {t.teamBlue} {room.lastResults.teams.blue.score}</span>
                    <span>—</span>
                    <span>{room.lastResults.teams.red.score} {t.teamRed} 🔴</span>
                  </div>
                </div>
              )}
              {teamInvalid && <div role="alert" className="team-warning">⚠️ {t.teamImbalanced}</div>}
              {room.lastResults.ranking.filter((r) => !r.isBot).length < 2 && (
                <div style={{ color: 'var(--text-muted)', fontWeight: 700, fontSize: 13, marginBottom: 14 }}>
                  {lang === 'ar' ? 'نقاطك ضد البوتات تنحسب في مجموع الجلسة، بس ما تنحسب في الصدارة إلا إذا لعبت مع لاعب حقيقي ثاني.' : 'Points vs bots count in your session total, but only count on the leaderboard when you play with another real player.'}
                </div>
              )}
              {(room.lastResults.leaderboardNotice?.code === 'cooldown' || room.leaderboardNotice?.code === 'cooldown') && (
                <div role="alert" style={{ color: '#fbbf24', fontWeight: 700, marginBottom: 14 }}>
                  {lang === 'ar' ? 'ما انحسبت بالصدارة — لعب سريع متكرر. العب مباراة كاملة عشان تنحسب.' : 'Not counted on the leaderboard — repeated fast play. Play a full match to count.'}
                </div>
              )}
              {(room.lastResults.leaderboardNotice?.code === 'write_failed' || room.leaderboardNotice?.code === 'write_failed') && (
                <div role="alert" style={{ color: '#fca5a5', fontWeight: 700, marginBottom: 14 }}>
                  {lang === 'ar' ? 'تعذّر حفظ نقاط الصدارة هالمرة.' : 'Leaderboard points could not be saved this time.'}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 22 }}>
                {room.lastResults.ranking.map((p, idx) => (
                  <div
                    key={p.id}
                    className="player-row results-row"
                    style={{
                      padding: '12px 16px',
                      background: idx === 0 ? 'rgba(245,158,11,0.16)' : 'var(--bg-surface)',
                      borderColor: idx === 0 ? 'rgba(245,158,11,0.45)' : 'var(--border)',
                    }}
                  >
                    <span style={{ width: 28, fontSize: 18, fontWeight: 900 }}>
                      {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                    </span>
                    <PlayerAvatar player={p} />
                    <div className="results-name" style={{ flex: 1, textAlign: 'start', fontWeight: 800 }}>
                      {p.name}
                      {p.team && <span className={`mini-tag team-badge ${p.team}`}>{teamLabel(p.team)}</span>}
                    </div>
                    <div className="results-points" style={{ textAlign: 'end' }}>
                      <div style={{ fontWeight: 900, color: '#57f287' }}>+{p.matchScore} {t.matchPts}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t.totalPts}: {room.players?.find((pl) => pl.id === p.id)?.score ?? p.totalScore}</div>
                    </div>
                  </div>
                ))}
              </div>

              {me && (
                <div className="mobile-ready-bar">
                  {!me.spectator && (
                    <button type="button" className={`ready-heading-btn ${me.ready ? 'is-ready' : ''}`} aria-pressed={!!me.ready} onClick={toggleReady}>
                      <CheckCircle2 size={20} /> {me.ready ? t.ready : t.notReady}
                    </button>
                  )}
                  <button type="button" className={`spectator-toggle-btn ${me.spectator ? 'is-spectating' : ''}`} aria-pressed={!!me.spectator}
                    onClick={() => { sfx.click(); socketRef.current?.emit('room:toggle_spectator'); }}>
                    {me.spectator || me.lateJoiner ? t.playToggle : t.spectateToggle}
                  </button>
                </div>
              )}
              <div role="status" style={{ fontWeight: 800, color: allReady ? '#57f287' : '#fbbf24', marginBottom: 14 }}>
                {allReady ? `✅ ${t.ready} (${readyFraction})` : `⏳ ${t.readyAgain} (${readyFraction})${notReadyNames.length ? ` — ${t.notReadyBadge}: ${notReadyNames.map((n) => `\u2068${n}\u2069`).join(lang === 'ar' ? '، ' : ', ')}` : ''}`}
              </div>
              {startError && (
                <div role="alert" style={{ padding: '10px 14px', borderRadius: 10, background: 'rgba(237,66,69,0.16)', color: '#fca5a5', fontSize: 13, marginBottom: 14 }}>
                  {startError}
                </div>
              )}
              {isHost && (
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <button className="btn btn-success" style={{ minHeight: 52 }} disabled={!allReady || teamInvalid} onClick={handleStartGame}>
                    <Play size={16} /> {allReady ? t.playAgain : `${t.waitingReady} (${readyFraction})`}
                  </button>
                  <button className="btn btn-ghost" onClick={() => socketRef.current?.emit('room:back_to_lobby')}>
                    {t.chooseAnother}
                  </button>
                </div>
              )}
            </div>
          ) : null}
          </GameErrorBoundary>
        </main>

        {/* Sidebar: players */}
        <aside className="sidebar" ref={playersRef}>
          <GameErrorBoundary lang={lang}>
          <div className="side-section">
            <div className="side-header players-header">
              <span>{t.playersPanel} ({room?.players?.length || 0})</span>
              {canToggleReady && me && !me.spectator && (
                <button
                  type="button"
                  className={`ready-heading-btn ${me.ready ? 'is-ready' : ''}`}
                  aria-pressed={!!me.ready}
                  onClick={toggleReady}
                >
                  <CheckCircle2 size={20} />
                  {me.ready ? t.ready : t.notReady}
                </button>
              )}
            </div>
            {canToggleReady && me && (
              <button
                type="button"
                className={`spectator-toggle-btn ${me.spectator ? 'is-spectating' : ''}`}
                aria-pressed={!!me.spectator}
                onClick={() => { sfx.click(); socketRef.current?.emit('room:toggle_spectator'); }}
              >
                {me.spectator || me.lateJoiner ? t.playToggle : t.spectateToggle}
              </button>
            )}
            {canToggleReady && connectedHumans.length > 0 && (
              <div role="status" className={`ready-summary ${allReady ? 'all-ready' : ''}`}>
                {allReady
                  ? `✅ ${lang === 'ar' ? 'الكل جاهز' : 'Everyone is ready'} (${readyFraction})`
                  : `⏳ ${t.waitingReady} (${readyFraction})`}
              </div>
            )}
            <div className="players-list">
              {(room?.players || [])
                .slice()
                .sort((a, b) => b.score - a.score)
                .map((p) => (
                  <div key={p.id} className={`player-row ${p.id === myId ? 'me' : ''}`} style={p.connected === false ? { opacity: 0.55 } : undefined}>
                    <PlayerAvatar player={p} />
                    <div className="player-info">
                      <div className="player-name">
                        <span>{p.name}</span>
                        {p.id === room.hostId && (
                          <span className="mini-tag host">
                            {t.hostBadge}
                          </span>
                        )}
                        {p.isBot && <span className="mini-tag bot">{t.botBadge}</span>}
                        {teamMode && p.team && !p.spectator && (isHost && room.phase !== 'playing' ? (
                          <button
                            type="button"
                            className={`mini-tag team-badge team-badge-btn ${p.team}`}
                            title={t.teamSwitch}
                            aria-label={`${t.teamSwitch}: ${p.name}`}
                            onClick={() => socketRef.current?.emit('room:assign_team', { targetId: p.id })}
                          >
                            {teamLabel(p.team)}
                          </button>
                        ) : (
                          <span className={`mini-tag team-badge ${p.team}`}>{teamLabel(p.team)}</span>
                        ))}
                        {!p.isBot && p.lateJoiner && (
                          <span className="mini-tag spectator-badge">{t.lateBadge}</span>
                        )}
                        {p.connected === false ? (
                          <span className="mini-tag disconnected">{t.disconnectedBadge}</span>
                        ) : p.spectator ? (
                          <span className="mini-tag spectator-badge">{t.spectatorBadge}</span>
                        ) : p.isBot || p.ready ? (
                          <span className="mini-tag ready-badge">{t.ready}</span>
                        ) : (
                          <span className="mini-tag not-ready-badge">{t.notReadyBadge}</span>
                        )}
                        {p.id === myId && <span className="mini-tag">{t.youBadge}</span>}
                      </div>
                    </div>
                    <span className="player-score">{p.score}</span>
                    {isHost && p.id !== myId && !p.isBot && (
                      <span className="player-actions">
                        {p.connected !== false && (
                          <button
                            className={`promote-btn ${confirmPromoteId === p.id ? 'confirming' : ''}`}
                            title={t.promotePlayer}
                            aria-label={`${t.promotePlayer}: ${p.name}`}
                            onClick={() => {
                              if (confirmPromoteId === p.id) {
                                setConfirmPromoteId(null);
                                socketRef.current?.emit('room:promote_host', { targetId: p.id });
                              } else {
                                setConfirmPromoteId(p.id);
                                setTimeout(() => setConfirmPromoteId((cur) => (cur === p.id ? null : cur)), 4000);
                              }
                            }}
                          >
                            {confirmPromoteId === p.id ? t.promoteConfirm : t.promotePlayer}
                          </button>
                        )}
                        <button
                          className={`kick-btn ${confirmKickId === p.id ? 'confirming' : ''}`}
                          title={t.kickPlayer}
                          aria-label={`${t.kickPlayer}: ${p.name}`}
                          onClick={() => {
                            if (confirmKickId === p.id) {
                              setConfirmKickId(null);
                              socketRef.current?.emit('room:kick', { targetId: p.id });
                            } else {
                              setConfirmKickId(p.id);
                              setTimeout(() => setConfirmKickId((cur) => (cur === p.id ? null : cur)), 4000);
                            }
                          }}
                        >
                          {confirmKickId === p.id ? t.kickConfirm : t.kickPlayer}
                        </button>
                      </span>
                    )}
                  </div>
                ))}
            </div>
          </div>
          </GameErrorBoundary>
        </aside>
      </div>
      )}

      {/* Floating bottom dock menu (violet futuristic design) */}
      <nav className="dock-menu" aria-label={lang === 'ar' ? 'القائمة الرئيسية' : 'Main menu'}>
        {[
          { id: 'home', label: lang === 'ar' ? 'الرئيسية' : 'Home', Icon: Home },
          { id: 'games', label: lang === 'ar' ? 'الألعاب' : 'Games', Icon: Gamepad2 },
          { id: 'players', label: lang === 'ar' ? 'اللاعبون' : 'Players', Icon: Users, badge: room?.players?.length || 0 },
          { id: 'leaderboard', label: t.leaderboard, Icon: Trophy },
          { id: 'media', label: lang === 'ar' ? '🎬 أفلام ومسلسلات' : '🎬 Movies & Series', Icon: Clapperboard },
        ].map(({ id, label, Icon, badge }) => (
          <button
            key={id}
            className={`dock-item ${dockSection === id ? 'active' : ''}`}
            onClick={() => goToSection(id)}
            aria-current={dockSection === id ? 'page' : undefined}
          >
            <Icon size={18} />
            <span>{label}</span>
            {badge > 0 && <span className="dock-badge">{badge}</span>}
          </button>
        ))}
      </nav>

      </div>
    </div>
  );
}
