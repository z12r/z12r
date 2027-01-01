import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

// 🎬 أفلام ومسلسلات — a fully separate legal catalog section.
// Data comes from our server (Apple iTunes RSS for movies, TVMaze for
// series): official posters/summaries, official Apple preview videos and
// legal watch links only. Continue-watching + favorites live in
// localStorage per user and never touch games/leaderboard data.

const GENRE_AR = {
  'Action & Adventure': 'أكشن ومغامرات', Action: 'أكشن', Adventure: 'مغامرات',
  Comedy: 'كوميديا', Drama: 'دراما', 'Sci-Fi & Fantasy': 'خيال علمي وفانتازيا',
  'Science-Fiction': 'خيال علمي', Fantasy: 'فانتازيا', Horror: 'رعب',
  'Kids & Family': 'عائلي', Family: 'عائلي', Romance: 'رومانسي',
  Thriller: 'إثارة', Crime: 'جريمة', Mystery: 'غموض', Classics: 'كلاسيكيات',
  Documentary: 'وثائقي', Sports: 'رياضة', Western: 'غربي', History: 'تاريخي',
  War: 'حرب', Music: 'موسيقى', Legal: 'قانوني', Medical: 'طبي',
  Musicals: 'غنائي', Foreign: 'أجنبي', 'Short Films': 'قصير',
  'Special Interest': 'اهتمامات خاصة', Urban: 'حضري', Holiday: 'أعياد',
};
const MOVIE_GENRES = [
  ['trending', 'رائج الآن', 'Trending'], ['action', 'أكشن ومغامرات', 'Action'],
  ['comedy', 'كوميديا', 'Comedy'], ['drama', 'دراما', 'Drama'],
  ['scifi', 'خيال علمي وفانتازيا', 'Sci-Fi & Fantasy'], ['horror', 'رعب', 'Horror'],
  ['family', 'عائلي', 'Family'], ['romance', 'رومانسي', 'Romance'],
  ['thriller', 'إثارة', 'Thriller'], ['classics', 'كلاسيكيات', 'Classics'],
  ['documentary', 'وثائقي', 'Documentary'], ['sports', 'رياضة', 'Sports'],
  ['western', 'غربي', 'Western'],
];
const SHOW_GENRES = [
  ['', 'رائج الآن', 'Trending'], ['Drama', 'دراما', 'Drama'], ['Comedy', 'كوميديا', 'Comedy'],
  ['Action', 'أكشن', 'Action'], ['Crime', 'جريمة', 'Crime'], ['Thriller', 'إثارة', 'Thriller'],
  ['Science-Fiction', 'خيال علمي', 'Sci-Fi'], ['Fantasy', 'فانتازيا', 'Fantasy'],
  ['Horror', 'رعب', 'Horror'], ['Romance', 'رومانسي', 'Romance'],
  ['Mystery', 'غموض', 'Mystery'], ['Adventure', 'مغامرات', 'Adventure'],
  ['Family', 'عائلي', 'Family'], ['History', 'تاريخي', 'History'], ['War', 'حرب', 'War'],
  ['Western', 'غربي', 'Western'], ['Music', 'موسيقى', 'Music'], ['Sports', 'رياضة', 'Sports'],
  ['Legal', 'قانوني', 'Legal'], ['Medical', 'طبي', 'Medical'],
];

async function api(path) {
  for (const prefix of ['/.proxy', '']) {
    try {
      const res = await fetch(`${prefix}${path}`);
      if (res.ok) return await res.json();
    } catch { /* try next prefix */ }
  }
  throw new Error('unavailable');
}

function snapshot(item) {
  return {
    id: item.id, type: item.type, title: item.title, year: item.year,
    genres: item.genres || [], summary: item.summary || '', poster: item.poster || null,
    rating: item.rating ?? null, runtime: item.runtime ?? null,
    previewUrl: item.previewUrl || null, watchUrl: item.watchUrl || null,
    watchLabel: item.watchLabel || null, imdbUrl: item.imdbUrl || null,
    director: item.director || null, price: item.price || null,
    rentalPrice: item.rentalPrice || null, network: item.network || null,
    status: item.status || null, source: item.source || null,
  };
}

function loadLibrary(userId) {
  try {
    const raw = localStorage.getItem(`zzue_media_v1_${userId || 'guest'}`);
    const data = raw ? JSON.parse(raw) : null;
    if (data && Array.isArray(data.continue) && Array.isArray(data.favorites)) return data;
  } catch { /* corrupted storage starts fresh */ }
  return { continue: [], favorites: [] };
}

const Poster = memo(function Poster({ item, className }) {
  const [failed, setFailed] = useState(false);
  if (!item.poster || failed) {
    return <div className={`media-poster-fallback ${className || ''}`} aria-hidden="true">🎬</div>;
  }
  return (
    <img className={className} src={item.poster} alt={item.title} loading="lazy"
      onError={() => setFailed(true)} />
  );
});

export default function MediaSection({ lang, userId, onBack }) {
  const ar = lang === 'ar';
  const tr = useCallback((a, e) => (ar ? a : e), [ar]);
  const [tab, setTab] = useState('movie');
  const [genre, setGenre] = useState('trending');
  const [catalog, setCatalog] = useState([]);
  const [heroItems, setHeroItems] = useState([]);
  const [heroIndex, setHeroIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState(null);
  const [showDetail, setShowDetail] = useState(null);
  const [trailer, setTrailer] = useState(null);
  const [library, setLibrary] = useState(() => loadLibrary(userId));
  const searchSeq = useRef(0);
  const catalogSeq = useRef(0);
  const libraryOwnerRef = useRef(userId || 'guest');

  useEffect(() => {
    libraryOwnerRef.current = userId || 'guest';
    setLibrary(loadLibrary(userId));
  }, [userId]);
  useEffect(() => {
    // Never write one user's library under another user's key while the
    // Discord identity is still resolving.
    if (libraryOwnerRef.current !== (userId || 'guest')) return;
    try { localStorage.setItem(`zzue_media_v1_${userId || 'guest'}`, JSON.stringify(library)); } catch { /* full/blocked */ }
  }, [library, userId]);

  const loadCatalog = useCallback(async (nextTab, nextGenre) => {
    const seq = ++catalogSeq.current;
    setLoading(true);
    setError('');
    try {
      const path = nextTab === 'movie'
        ? `/api/media/movies?genre=${encodeURIComponent(nextGenre)}`
        : `/api/media/shows${nextGenre && nextGenre !== 'trending' ? `?genre=${encodeURIComponent(nextGenre)}` : ''}`;
      const data = await api(path);
      if (seq !== catalogSeq.current) return; // a newer tab/genre won
      const items = Array.isArray(data.items) ? data.items : [];
      setCatalog(items);
      if (nextGenre === 'trending' || nextGenre === '') {
        setHeroItems(items.slice(0, 6));
        setHeroIndex(0);
      }
    } catch {
      if (seq !== catalogSeq.current) return;
      setError(tr('تعذّر تحميل الكتالوج الآن، جرّب مرة ثانية.', 'Could not load the catalog, try again.'));
      setCatalog([]);
    } finally { if (seq === catalogSeq.current) setLoading(false); }
  }, [tr]);

  useEffect(() => { loadCatalog(tab, genre); }, [tab, genre, loadCatalog]);

  // Hero rotates between real trending titles; plain swap, no animation.
  useEffect(() => {
    if (heroItems.length < 2 || selected || trailer) return undefined;
    const timer = setInterval(() => setHeroIndex((i) => (i + 1) % heroItems.length), 9000);
    return () => clearInterval(timer);
  }, [heroItems, selected, trailer]);

  const switchTab = (next) => {
    setTab(next);
    setGenre(next === 'movie' ? 'trending' : '');
    setResults(null);
    setQuery('');
    setSelected(null);
    setShowDetail(null);
    setTrailer(null);
    setHeroItems([]);
  };

  const runSearch = async (event) => {
    event.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    const seq = ++searchSeq.current;
    setSearching(true);
    setSelected(null);
    try {
      const data = await api(`/api/media/search?type=${tab}&q=${encodeURIComponent(q)}`);
      if (seq === searchSeq.current) setResults(Array.isArray(data.items) ? data.items : []);
    } catch {
      if (seq === searchSeq.current) setResults([]);
    } finally { if (seq === searchSeq.current) setSearching(false); }
  };

  const favoriteIds = useMemo(() => new Set(library.favorites.map((f) => f.id)), [library.favorites]);
  const toggleFavorite = useCallback((item) => {
    setLibrary((lib) => ({
      ...lib,
      favorites: lib.favorites.some((f) => f.id === item.id)
        ? lib.favorites.filter((f) => f.id !== item.id)
        : [snapshot(item), ...lib.favorites].slice(0, 100),
    }));
  }, []);

  const addContinue = useCallback((item, patch = {}) => {
    setLibrary((lib) => {
      const existing = lib.continue.find((c) => c.id === item.id);
      const entry = {
        ...snapshot(item),
        progress: existing?.progress ?? 5,
        season: existing?.season ?? 1,
        episode: existing?.episode ?? 1,
        ...patch,
        updatedAt: Date.now(),
      };
      return { ...lib, continue: [entry, ...lib.continue.filter((c) => c.id !== item.id)].slice(0, 50) };
    });
  }, []);

  const updateContinue = useCallback((id, patch) => {
    setLibrary((lib) => ({
      ...lib,
      continue: lib.continue.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: Date.now() } : c)),
    }));
  }, []);

  const removeContinue = useCallback((id) => {
    setLibrary((lib) => ({ ...lib, continue: lib.continue.filter((c) => c.id !== id) }));
  }, []);

  const openDetail = useCallback(async (item) => {
    setSelected(item);
    setShowDetail(null);
    setTrailer(null);
    document.querySelector('.app-shell')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
    if (item.type === 'show') {
      try {
        const numericId = item.id.replace('show:', '');
        const data = await api(`/api/media/show/${encodeURIComponent(numericId)}`);
        setShowDetail(data);
        if (data.item) setSelected(data.item);
      } catch { /* detail still shows catalog data */ }
    }
  }, []);

  const play = useCallback((item) => {
    addContinue(item);
    if (item.previewUrl) {
      setSelected(item);
      setTrailer(item);
      return;
    }
    if (item.watchUrl) {
      const opened = window.open(item.watchUrl, '_blank', 'noopener,noreferrer');
      // Discord's webview can block popups: fall back to the detail page,
      // which carries the same legal link as a tappable anchor.
      if (!opened) openDetail(item);
    }
  }, [addContinue, openDetail]);

  const genreLabel = (g) => (ar ? (GENRE_AR[g] || g) : g);
  const metaLine = (item) => [
    item.year,
    item.type === 'movie' ? tr('فيلم', 'Movie') : tr('مسلسل', 'Series'),
    item.rating ? `⭐ ${item.rating}` : null,
    item.runtime ? `${item.runtime} ${tr('دقيقة', 'min')}` : null,
    (item.genres || []).slice(0, 2).map(genreLabel).join(' • ') || null,
  ].filter(Boolean).join(' · ');

  const picks = useMemo(() => {
    const taste = new Set();
    [...library.favorites, ...library.continue].forEach((item) => {
      if (item.type === tab) (item.genres || []).forEach((g) => taste.add(g));
    });
    const seen = new Set([...favoriteIds, ...library.continue.map((c) => c.id)]);
    const pool = catalog.filter((item) => !seen.has(item.id));
    const matched = taste.size
      ? pool.filter((item) => (item.genres || []).some((g) => taste.has(g)))
      : [];
    return (matched.length >= 4 ? matched : pool).slice(0, 20);
  }, [catalog, library, favoriteIds, tab]);

  const secondRow = useMemo(() => {
    if (tab === 'show') {
      return [...catalog].filter((s) => s.rating).sort((a, b) => b.rating - a.rating).slice(0, 20);
    }
    return [...catalog].filter((m) => m.year).sort((a, b) => b.year - a.year).slice(0, 20);
  }, [catalog, tab]);

  const continueHere = library.continue.filter((c) => c.type === tab);
  const hero = heroItems[heroIndex] || catalog[0] || null;
  const genres = tab === 'movie' ? MOVIE_GENRES : SHOW_GENRES;

  const renderCard = (item) => (
    <div className="media-card" key={item.id}>
      <button type="button" className="media-card-main" onClick={() => openDetail(item)}
        aria-label={`${tr('التفاصيل', 'Details')}: ${item.title}`}>
        <Poster item={item} className="media-card-poster" />
        <span className="media-card-title">{item.title}</span>
        <span className="media-card-meta">
          {[item.year, item.rating ? `⭐ ${item.rating}` : null,
            (item.genres || [])[0] ? genreLabel(item.genres[0]) : null].filter(Boolean).join(' · ')}
        </span>
      </button>
      <button type="button" className={`media-fav ${favoriteIds.has(item.id) ? 'is-fav' : ''}`}
        aria-pressed={favoriteIds.has(item.id)}
        aria-label={`${tr('مفضلة', 'Favorite')}: ${item.title}`}
        onClick={() => toggleFavorite(item)}>
        {favoriteIds.has(item.id) ? '♥' : '♡'}
      </button>
    </div>
  );

  const renderRow = (title, items) => (items.length ? (
    <section className="media-row-wrap">
      <h3 className="media-row-title">{title}</h3>
      <div className="media-row">{items.map(renderCard)}</div>
    </section>
  ) : null);

  if (selected) {
    const entry = library.continue.find((c) => c.id === selected.id);
    const seasons = showDetail?.seasons || [];
    const episodes = showDetail?.episodes || [];
    const currentSeason = entry?.season || 1;
    const seasonEpisodes = episodes.filter((e) => e.season === currentSeason);
    return (
      <div className="media-section" dir={ar ? 'rtl' : 'ltr'}>
        <button type="button" className="btn btn-ghost btn-sm media-back"
          onClick={() => { setSelected(null); setTrailer(null); document.querySelector('.app-shell')?.scrollTo(0, 0); window.scrollTo(0, 0); }}>
          {ar ? '→' : '←'} {tr('رجوع للقائمة', 'Back to list')}
        </button>
        <div className="media-detail">
          <Poster item={selected} className="media-detail-poster" />
          <div className="media-detail-body">
            <h2>{selected.title}</h2>
            <p className="media-meta">{metaLine(selected)}</p>
            {selected.director && <p className="media-meta">{tr('إخراج', 'Director')}: {selected.director}</p>}
            {selected.network && <p className="media-meta">{tr('الشبكة/المنصة', 'Network')}: {selected.network}{selected.status ? ` · ${selected.status}` : ''}</p>}
            {seasons.length > 0 && (
              <p className="media-meta">
                {seasons.length} {tr('مواسم', 'seasons')} · {episodes.length} {tr('حلقة', 'episodes')}
              </p>
            )}
            {selected.summary && <p className="media-summary">{selected.summary}</p>}
            <div className="media-actions">
              <button type="button" className="media-play-btn" onClick={() => play(selected)}>
                ▶ {selected.previewUrl ? tr('تشغيل المعاينة الرسمية', 'Play official preview') : tr('تشغيل', 'Play')}
              </button>
              <button type="button" className="btn btn-ghost" aria-pressed={favoriteIds.has(selected.id)}
                onClick={() => toggleFavorite(selected)}>
                {favoriteIds.has(selected.id) ? `♥ ${tr('في المفضلة', 'Favorited')}` : `♡ ${tr('أضف للمفضلة', 'Add to favorites')}`}
              </button>
              {selected.watchUrl && (
                <a className="btn btn-ghost media-link-btn" href={selected.watchUrl}
                  target="_blank" rel="noopener noreferrer" onClick={() => addContinue(selected)}>
                  🔗 {selected.type === 'movie'
                    ? `${tr('مشاهدة قانونية على', 'Watch legally on')} Apple TV${selected.rentalPrice ? ` (${tr('إيجار', 'rent')} ${selected.rentalPrice})` : ''}`
                    : tr('رابط المشاهدة القانوني', 'Legal watch link')}
                </a>
              )}
              {selected.imdbUrl && selected.watchUrl !== selected.imdbUrl && (
                <a className="btn btn-ghost media-link-btn" href={selected.imdbUrl}
                  target="_blank" rel="noopener noreferrer">IMDb</a>
              )}
            </div>
            <p className="media-note">
              {tr('التشغيل يعرض المعاينة الرسمية إن توفرت أو يفتح رابط المشاهدة القانوني.',
                'Play shows the official preview when available, or opens the legal watch link.')}
            </p>
            {trailer?.id === selected.id && selected.previewUrl && (
              <video className="media-trailer" src={selected.previewUrl} controls autoPlay playsInline />
            )}
            <div className="media-progress-box">
              <label>
                {tr('تقدّم المشاهدة', 'Watch progress')}: {entry?.progress ?? 0}%
                <input type="range" min="0" max="100" step="1" value={entry?.progress ?? 0}
                  onChange={(e) => addContinue(selected, { progress: Number(e.target.value) })} />
              </label>
              {selected.type === 'show' && seasons.length > 0 && (
                <div className="media-episode-controls">
                  <label>
                    {tr('الموسم', 'Season')}
                    <select value={currentSeason}
                      onChange={(e) => addContinue(selected, { season: Number(e.target.value), episode: 1, progress: 5 })}>
                      {seasons.map((s) => <option key={s.number} value={s.number}>{s.number}</option>)}
                    </select>
                  </label>
                  <label>
                    {tr('الحلقة', 'Episode')}
                    <select value={entry?.episode || 1}
                      onChange={(e) => addContinue(selected, { episode: Number(e.target.value), progress: 5 })}>
                      {[...new Set([...seasonEpisodes.map((e) => e.number), entry?.episode || 1])]
                        .sort((a, b) => a - b)
                        .map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>
        {seasonEpisodes.length > 0 && (
          <section className="media-row-wrap">
            <h3 className="media-row-title">{tr('حلقات الموسم', 'Season episodes')} {currentSeason}</h3>
            <div className="media-episodes">
              {seasonEpisodes.map((ep) => (
                <button type="button" key={`${ep.season}-${ep.number}`}
                  className={`media-episode ${(entry?.episode || 1) === ep.number ? 'is-current' : ''}`}
                  onClick={() => addContinue(selected, { season: ep.season, episode: ep.number, progress: 5 })}>
                  <strong>{tr('حلقة', 'Episode')} {ep.number}</strong>
                  <span>{ep.name}</span>
                  <small>{[ep.airdate, ep.runtime ? `${ep.runtime} ${tr('دقيقة', 'min')}` : null].filter(Boolean).join(' · ')}</small>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="media-section" dir={ar ? 'rtl' : 'ltr'}>
      <div className="media-head">
        <h2>🎬 {tr('أفلام ومسلسلات', 'Movies & Series')}</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          🎮 {tr('رجوع للألعاب', 'Back to games')}
        </button>
      </div>
      <div className="media-tabs" role="tablist" aria-label={tr('أفلام أو مسلسلات', 'Movies or series')}>
        <button type="button" role="tab" aria-selected={tab === 'movie'}
          className={`media-tab ${tab === 'movie' ? 'active' : ''}`} onClick={() => switchTab('movie')}>
          {tr('أفلام', 'Movies')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'show'}
          className={`media-tab ${tab === 'show' ? 'active' : ''}`} onClick={() => switchTab('show')}>
          {tr('مسلسلات', 'Series')}
        </button>
      </div>

      <form className="media-search" onSubmit={runSearch}>
        <input className="input" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder={tr('ابحث بالعربي أو الإنجليزي… مثال: بريكنق باد / Dune', 'Search a title… e.g. Dune')}
          aria-label={tr('بحث', 'Search')} maxLength={80} />
        <button type="submit" className="btn btn-primary" disabled={searching}>
          {searching ? '…' : tr('بحث', 'Search')}
        </button>
        {results && (
          <button type="button" className="btn btn-ghost" onClick={() => { setResults(null); setQuery(''); }}>
            ✕
          </button>
        )}
      </form>

      <div className="media-genres">
        {genres.map(([id, labelAr, labelEn]) => (
          <button type="button" key={id || 'trending'}
            className={`chip ${genre === id ? 'active' : ''}`}
            aria-pressed={genre === id}
            onClick={() => { setGenre(id); setResults(null); }}>
            {ar ? labelAr : labelEn}
          </button>
        ))}
      </div>

      {loading && <p className="media-status">{tr('جارٍ التحميل…', 'Loading…')}</p>}
      {error && (
        <div className="media-status" role="alert">
          {error}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => loadCatalog(tab, genre)}>
            {tr('إعادة المحاولة', 'Retry')}
          </button>
        </div>
      )}

      {results ? (
        <section className="media-row-wrap">
          <h3 className="media-row-title">{tr('نتائج البحث', 'Search results')} ({results.length})</h3>
          {results.length === 0
            ? <p className="media-status">{tr('ما لقينا نتائج — جرّب الاسم بالإنجليزي.', 'No results — try the English title.')}</p>
            : <div className="media-grid">{results.map(renderCard)}</div>}
        </section>
      ) : (
        <>
          {hero && !loading && (
            <section className="media-hero">
              <Poster item={hero} className="media-hero-poster" />
              <div className="media-hero-body">
                <p className="media-meta">{metaLine(hero)}</p>
                <h3>{hero.title}</h3>
                {hero.summary && <p className="media-hero-summary">{hero.summary}</p>}
                <div className="media-actions">
                  <button type="button" className="media-play-btn" onClick={() => play(hero)}>
                    ▶ {tr('تشغيل', 'Play')}
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => openDetail(hero)}>
                    {tr('التفاصيل', 'Details')}
                  </button>
                  <button type="button" className="btn btn-ghost" aria-pressed={favoriteIds.has(hero.id)}
                    aria-label={`${tr('مفضلة', 'Favorite')}: ${hero.title}`}
                    onClick={() => toggleFavorite(hero)}>
                    {favoriteIds.has(hero.id) ? '♥' : '♡'}
                  </button>
                </div>
                {heroItems.length > 1 && (
                  <div className="media-hero-dots">
                    {heroItems.map((item, i) => (
                      <button type="button" key={item.id} aria-label={item.title}
                        className={i === heroIndex ? 'active' : ''} onClick={() => setHeroIndex(i)} />
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {continueHere.length > 0 && (
            <section className="media-row-wrap">
              <h3 className="media-row-title">{tr('كمّل المشاهدة', 'Continue watching')}</h3>
              <div className="media-continue-row">
                {continueHere.map((entry) => (
                  <div className="media-continue-card" key={entry.id}>
                    <button type="button" className="media-continue-main" onClick={() => openDetail(entry)}>
                      <Poster item={entry} className="media-continue-poster" />
                      <span className="media-continue-info">
                        <strong>{entry.title}</strong>
                        <small>
                          {entry.type === 'show'
                            ? `${tr('موسم', 'S')}${entry.season || 1} · ${tr('حلقة', 'E')}${entry.episode || 1}`
                            : entry.year || ''}
                          {entry.runtime && entry.progress < 100
                            ? ` · ${tr('باقي', 'left')} ${Math.max(1, Math.round(entry.runtime * (1 - entry.progress / 100)))}m`
                            : ` · ${entry.progress}%`}
                        </small>
                        <span className="media-progress-track">
                          <span style={{ width: `${entry.progress}%` }} />
                        </span>
                      </span>
                    </button>
                    <button type="button" className="media-remove" aria-label={`${tr('إزالة', 'Remove')}: ${entry.title}`}
                      onClick={() => removeContinue(entry.id)}>×</button>
                    <div className="media-continue-controls">
                      <input type="range" min="0" max="100" step="1" value={entry.progress}
                        aria-label={`${tr('تقدّم المشاهدة', 'Watch progress')}: ${entry.title}`}
                        onChange={(e) => updateContinue(entry.id, { progress: Number(e.target.value) })} />
                      {entry.type === 'show' ? (
                        <button type="button" className="btn btn-ghost btn-sm"
                          onClick={() => updateContinue(entry.id, { episode: (entry.episode || 1) + 1, progress: 5 })}>
                          {tr('الحلقة التالية', 'Next episode')}
                        </button>
                      ) : (
                        <button type="button" className="btn btn-ghost btn-sm"
                          onClick={() => updateContinue(entry.id, { progress: 100 })}>
                          {tr('أكملته ✓', 'Finished ✓')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {renderRow(tr('اختيارات لك', 'Picks for you'), picks)}
          {renderRow(
            (genre === 'trending' || genre === '')
              ? tr('رائج الآن', 'Trending now')
              : (genres.find(([id]) => id === genre)?.[ar ? 1 : 2] || tr('حسب النوع', 'By genre')),
            catalog.slice(0, 20),
          )}
          {renderRow(tab === 'show' ? tr('الأعلى تقييمًا', 'Top rated') : tr('الأحدث', 'Newest'), secondRow)}
          {library.favorites.filter((f) => f.type === tab).length > 0
            && renderRow(tr('المفضلة ♥', 'Favorites ♥'), library.favorites.filter((f) => f.type === tab))}
          <p className="media-note">
            {tab === 'movie'
              ? tr('البيانات والصور والمعاينات الرسمية من Apple، والمشاهدة عبر Apple TV.',
                'Data, artwork and official previews from Apple; watch via Apple TV.')
              : tr('البيانات والصور من TVMaze، والروابط للمواقع الرسمية وIMDb.',
                'Data and artwork from TVMaze; links go to official sites and IMDb.')}
          </p>
        </>
      )}
    </div>
  );
}
