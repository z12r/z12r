// Legal movies & series catalog (no pirated streams, ever).
// Movies: Apple iTunes top-movies RSS (official posters, summaries and
// official preview videos + Apple TV purchase/rental links).
// Series: TVMaze public API (official posters, ratings, seasons/episodes,
// official-site / IMDb links). No API keys required.
// The excluded animation category the owner asked to leave out is filtered
// here on the server so it can never reach the client.

export const MOVIE_GENRES = [
  { id: 'trending', appleId: null, ar: 'رائج الآن', en: 'Trending' },
  { id: 'action', appleId: 4401, ar: 'أكشن ومغامرات', en: 'Action & Adventure' },
  { id: 'comedy', appleId: 4404, ar: 'كوميديا', en: 'Comedy' },
  { id: 'drama', appleId: 4406, ar: 'دراما', en: 'Drama' },
  { id: 'scifi', appleId: 4413, ar: 'خيال علمي وفانتازيا', en: 'Sci-Fi & Fantasy' },
  { id: 'horror', appleId: 4408, ar: 'رعب', en: 'Horror' },
  { id: 'family', appleId: 4410, ar: 'عائلي', en: 'Kids & Family' },
  { id: 'romance', appleId: 4412, ar: 'رومانسي', en: 'Romance' },
  { id: 'thriller', appleId: 4416, ar: 'إثارة', en: 'Thriller' },
  { id: 'classics', appleId: 4403, ar: 'كلاسيكيات', en: 'Classics' },
  { id: 'documentary', appleId: 4405, ar: 'وثائقي', en: 'Documentary' },
  { id: 'sports', appleId: 4417, ar: 'رياضة', en: 'Sports' },
  { id: 'western', appleId: 4418, ar: 'غربي', en: 'Western' },
];

export const SHOW_GENRES = [
  'Drama', 'Comedy', 'Action', 'Crime', 'Thriller', 'Science-Fiction',
  'Fantasy', 'Horror', 'Romance', 'Mystery', 'Adventure', 'Family',
  'History', 'War', 'Western', 'Music', 'Sports', 'Legal', 'Medical',
];

// Popular Arabic title aliases -> the English title the sources index by.
export const ARABIC_ALIASES = new Map(Object.entries({
  'المنتقمون': 'Avengers', 'أفنجرز': 'Avengers', 'افنجرز': 'Avengers',
  'كثيب': 'Dune', 'دون': 'Dune', 'أوبنهايمر': 'Oppenheimer', 'اوبنهايمر': 'Oppenheimer',
  'الجوكر': 'Joker', 'جوكر': 'Joker', 'باتمان': 'Batman', 'الرجل الوطواط': 'Batman',
  'سبايدرمان': 'Spider-Man', 'الرجل العنكبوت': 'Spider-Man',
  'هاري بوتر': 'Harry Potter', 'سيد الخواتم': 'The Lord of the Rings',
  'حرب النجوم': 'Star Wars', 'جون ويك': 'John Wick', 'توب غن': 'Top Gun',
  'الأسد الملك': 'The Lion King', 'الاسد الملك': 'The Lion King',
  'فروزن': 'Frozen', 'ملكة الثلج': 'Frozen', 'موفاسا': 'Mufasa',
  'بريكنق باد': 'Breaking Bad', 'بريكينغ باد': 'Breaking Bad', 'اختلال ضال': 'Breaking Bad',
  'لعبة العروش': 'Game of Thrones', 'صراع العروش': 'Game of Thrones',
  'بيت التنين': 'House of the Dragon', 'ذا لاست اوف اس': 'The Last of Us',
  'الأخير منا': 'The Last of Us', 'الاخير منا': 'The Last of Us',
  'ونزداي': 'Wednesday', 'الأربعاء': 'Wednesday', 'الاربعاء': 'Wednesday',
  'لعبة الحبار': 'Squid Game', 'سكيود غيم': 'Squid Game',
  'سرقة المال': 'Money Heist', 'لا كاسا دي بابيل': 'Money Heist',
  'المانتاليست': 'The Mentalist', 'ذا منتاليست': 'The Mentalist',
  'فايكنغ': 'Vikings', 'الفايكنج': 'Vikings', 'بيكي بلايندرز': 'Peaky Blinders',
  'شيرلوك': 'Sherlock', 'الموتى السائرون': 'The Walking Dead',
  'أشياء غريبة': 'Stranger Things', 'اشياء غريبة': 'Stranger Things',
  'ذا ويتشر': 'The Witcher', 'الساحر': 'The Witcher',
  'ذا بويز': 'The Boys', 'فول أوت': 'Fallout', 'فول اوت': 'Fallout',
  'لوكي': 'Loki', 'واندا فيجن': 'WandaVision', 'ذا أوفيس': 'The Office',
  'فريندز': 'Friends', 'الأصدقاء': 'Friends', 'الاصدقاء': 'Friends',
  'كيف قابلت أمك': 'How I Met Your Mother', 'ذا بيغ بانغ': 'The Big Bang Theory',
  'بريزون بريك': 'Prison Break', 'الهروب من السجن': 'Prison Break',
  'لوست': 'Lost', 'الضياع': 'Lost', 'هانيبال': 'Hannibal',
  'ترو ديتيكتيف': 'True Detective', 'ذا كراون': 'The Crown', 'التاج': 'The Crown',
  'تشيرنوبيل': 'Chernobyl', 'دارك': 'Dark', 'المظلم': 'Dark',
  'ذا ماندالوريان': 'The Mandalorian', 'شوغون': 'Shogun',
  'سيفرنس': 'Severance', 'سيلو': 'Silo', 'تيد لاسو': 'Ted Lasso',
  'ذا بير': 'The Bear', 'الدب': 'The Bear', 'سكسشن': 'Succession',
}));

const stripHtml = (value) => (typeof value === 'string'
  ? value.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  : '');
const cleanText = (value, max = 2000) => stripHtml(value).slice(0, max);
const yearOf = (value) => {
  const match = typeof value === 'string' ? value.match(/^(\d{4})/) : null;
  return match ? Number(match[1]) : null;
};
export const imageProxyUrl = (url) => (typeof url === 'string' && url.startsWith('https://')
  ? `/.proxy/api/media/image?u=${encodeURIComponent(url)}` : null);

// Apple artwork URLs end in /<w>x<h>bb.png — ask Apple for a bigger poster.
export function upscaleAppleArtwork(url) {
  if (typeof url !== 'string') return null;
  return url.replace(/\/\d+x\d+bb\.(png|jpg)$/i, '/600x900bb.jpg');
}

export function normalizeAppleMovie(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const category = entry.category?.attributes || {};
  // Owner excluded this category entirely — never surface it.
  if (String(category['im:id']) === '4402' || /anime/i.test(category.label || '')) return null;
  const title = cleanText(entry['im:name']?.label, 200);
  const appleId = entry.id?.attributes?.['im:id'];
  if (!title || !/^\d+$/.test(String(appleId || ''))) return null;
  const images = Array.isArray(entry['im:image']) ? entry['im:image'] : [];
  const poster = upscaleAppleArtwork(images[images.length - 1]?.label || images[0]?.label);
  const links = Array.isArray(entry.link) ? entry.link : [entry.link].filter(Boolean);
  const watch = links.find((l) => l?.attributes?.rel === 'alternate')?.attributes?.href;
  const preview = links.find((l) => l?.attributes?.rel === 'enclosure'
    && /^https:\/\/video-ssl\.itunes\.apple\.com\//.test(l.attributes.href || ''));
  return {
    id: `movie:${appleId}`,
    type: 'movie',
    title,
    year: yearOf(entry['im:releaseDate']?.label),
    genres: category.label ? [category.label] : [],
    summary: cleanText(entry.summary?.label, 1200),
    poster: imageProxyUrl(poster),
    rating: null,
    runtime: null,
    director: cleanText(entry['im:artist']?.label, 120) || null,
    price: cleanText(entry['im:price']?.label, 20) || null,
    rentalPrice: cleanText(entry['im:rentalPrice']?.label, 20) || null,
    previewUrl: preview ? preview.attributes.href : null,
    watchUrl: typeof watch === 'string' && watch.startsWith('https://') ? watch : null,
    watchLabel: 'Apple TV',
    source: 'Apple',
  };
}

export function isExcludedShow(show) {
  if (!show || typeof show !== 'object') return true;
  const genres = Array.isArray(show.genres) ? show.genres : [];
  if (genres.some((g) => /anime/i.test(String(g)))) return true;
  // Japanese-language animation is exactly what the owner excluded.
  if (show.language === 'Japanese' && genres.some((g) => /animation/i.test(String(g)))) return true;
  return false;
}

export function normalizeTvmazeShow(show) {
  if (!show || typeof show !== 'object' || isExcludedShow(show)) return null;
  if (!Number.isInteger(show.id) || typeof show.name !== 'string' || !show.name.trim()) return null;
  const imdb = show.externals?.imdb;
  const official = typeof show.officialSite === 'string' && /^https?:\/\//.test(show.officialSite)
    ? show.officialSite : null;
  return {
    id: `show:${show.id}`,
    type: 'show',
    title: cleanText(show.name, 200),
    year: yearOf(show.premiered),
    genres: (Array.isArray(show.genres) ? show.genres : []).map((g) => cleanText(g, 40)).filter(Boolean),
    summary: cleanText(show.summary, 1200),
    poster: imageProxyUrl(show.image?.original || show.image?.medium),
    rating: typeof show.rating?.average === 'number' ? show.rating.average : null,
    runtime: Number.isInteger(show.averageRuntime) ? show.averageRuntime
      : (Number.isInteger(show.runtime) ? show.runtime : null),
    status: cleanText(show.status, 40) || null,
    network: cleanText(show.webChannel?.name || show.network?.name, 80) || null,
    language: cleanText(show.language, 40) || null,
    premiered: typeof show.premiered === 'string' ? show.premiered : null,
    ended: typeof show.ended === 'string' ? show.ended : null,
    previewUrl: null,
    watchUrl: official || (typeof imdb === 'string' && /^tt\d+$/.test(imdb)
      ? `https://www.imdb.com/title/${imdb}/` : (typeof show.url === 'string' ? show.url : null)),
    watchLabel: official ? 'official' : 'IMDb',
    imdbUrl: typeof imdb === 'string' && /^tt\d+$/.test(imdb) ? `https://www.imdb.com/title/${imdb}/` : null,
    source: 'TVMaze',
    weight: Number.isInteger(show.weight) ? show.weight : 0,
  };
}

export function validateMediaQuery(raw) {
  if (typeof raw !== 'string') return null;
  const q = raw.replace(/\s+/g, ' ').trim().slice(0, 80);
  return q.length >= 2 ? q : null;
}

export function resolveSearchTerm(query) {
  const q = validateMediaQuery(query);
  if (!q) return null;
  return ARABIC_ALIASES.get(q) || ARABIC_ALIASES.get(q.replace(/^ال/, '')) || q;
}

const IMAGE_HOSTS = [/\.mzstatic\.com$/i, /^static\.tvmaze\.com$/i];
export function allowedImageUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 600) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (!IMAGE_HOSTS.some((re) => re.test(url.hostname))) return null;
    return url.toString();
  } catch { return null; }
}

async function fetchJson(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'zzue-activity/1.0 (Discord Activity catalog)', Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`upstream ${response.status}`);
    return await response.json();
  } finally { clearTimeout(timer); }
}

// Small TTL cache with stale fallback: upstream hiccups must not blank
// the section, and repeat opens must not hammer Apple/TVMaze.
const cache = new Map();
export async function cached(key, ttlMs, loader) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  try {
    const value = await loader();
    if (cache.size > 200) cache.clear();
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (error) {
    if (hit) return hit.value;
    throw error;
  }
}

async function loadMovies(genreId) {
  const genre = MOVIE_GENRES.find((g) => g.id === genreId) || MOVIE_GENRES[0];
  const suffix = genre.appleId ? `/genre=${genre.appleId}` : '';
  const data = await fetchJson(`https://itunes.apple.com/sa/rss/topmovies/limit=50${suffix}/json`);
  const entries = Array.isArray(data?.feed?.entry) ? data.feed.entry : [];
  const seen = new Set();
  return entries.map(normalizeAppleMovie).filter((m) => m && !seen.has(m.id) && seen.add(m.id));
}

async function loadAllMoviesForSearch() {
  const lists = await Promise.all(MOVIE_GENRES.slice(1).map((g) => loadMovies(g.id).catch(() => [])));
  const byId = new Map();
  for (const list of lists) for (const movie of list) if (!byId.has(movie.id)) byId.set(movie.id, movie);
  return [...byId.values()];
}

async function loadShows() {
  // TVMaze has no "popular" endpoint; first index pages + weight sorting
  // give a stable popular catalog. Cached hard on the server.
  const pages = await Promise.all([0, 1, 2].map((page) =>
    fetchJson(`https://api.tvmaze.com/shows?page=${page}`).catch(() => [])));
  const byId = new Map();
  for (const page of pages) {
    if (!Array.isArray(page)) continue;
    for (const raw of page) {
      const show = normalizeTvmazeShow(raw);
      if (show && !byId.has(show.id)) byId.set(show.id, show);
    }
  }
  return [...byId.values()].sort((a, b) => (b.weight - a.weight)
    || ((b.rating || 0) - (a.rating || 0)));
}

export function registerMediaRoutes(app, httpRateLimit) {
  const both = (path) => [path, `/.proxy${path}`];

  app.get(both('/api/media/movies'), httpRateLimit('media', 240, 60000), async (req, res) => {
    const genre = MOVIE_GENRES.some((g) => g.id === req.query.genre) ? req.query.genre : 'trending';
    try {
      const items = await cached(`movies:${genre}`, 6 * 3600000, () => loadMovies(genre));
      res.set('Cache-Control', 'public, max-age=1800');
      return res.json({ ok: true, type: 'movie', genre, source: 'Apple iTunes RSS (SA)', items });
    } catch (error) {
      console.error('[ZZUE Activity] media movies:', error.message);
      return res.status(502).json({ ok: false, error: 'Movies unavailable', items: [] });
    }
  });

  app.get(both('/api/media/shows'), httpRateLimit('media', 240, 60000), async (req, res) => {
    const genre = SHOW_GENRES.includes(req.query.genre) ? req.query.genre : null;
    const sort = req.query.sort === 'rating' ? 'rating' : 'popular';
    try {
      const all = await cached('shows:catalog', 12 * 3600000, loadShows);
      let items = genre ? all.filter((s) => s.genres.includes(genre)) : all;
      if (sort === 'rating') {
        items = [...items].filter((s) => s.rating).sort((a, b) => b.rating - a.rating);
      }
      res.set('Cache-Control', 'public, max-age=1800');
      return res.json({ ok: true, type: 'show', genre, sort, source: 'TVMaze', items: items.slice(0, 60) });
    } catch (error) {
      console.error('[ZZUE Activity] media shows:', error.message);
      return res.status(502).json({ ok: false, error: 'Shows unavailable', items: [] });
    }
  });

  app.get(both('/api/media/search'), httpRateLimit('media-search', 120, 60000), async (req, res) => {
    const type = req.query.type === 'show' ? 'show' : 'movie';
    const term = resolveSearchTerm(req.query.q);
    if (!term) return res.status(400).json({ ok: false, error: 'Invalid query', items: [] });
    try {
      let items;
      if (type === 'show') {
        const data = await cached(`search:show:${term.toLowerCase()}`, 3600000, () =>
          fetchJson(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(term)}`));
        items = (Array.isArray(data) ? data : [])
          .map((hit) => normalizeTvmazeShow(hit?.show)).filter(Boolean).slice(0, 30);
      } else {
        const all = await cached('movies:search-index', 6 * 3600000, loadAllMoviesForSearch);
        const needle = term.toLowerCase();
        items = all.filter((m) => m.title.toLowerCase().includes(needle)
          || (m.director || '').toLowerCase().includes(needle)).slice(0, 30);
      }
      return res.json({ ok: true, type, query: term, items });
    } catch (error) {
      console.error('[ZZUE Activity] media search:', error.message);
      return res.status(502).json({ ok: false, error: 'Search unavailable', items: [] });
    }
  });

  app.get(both('/api/media/show/:id'), httpRateLimit('media', 240, 60000), async (req, res) => {
    const id = req.params.id;
    if (!/^\d{1,9}$/.test(id)) return res.status(400).json({ ok: false, error: 'Invalid show' });
    try {
      const data = await cached(`show:${id}`, 12 * 3600000, () =>
        fetchJson(`https://api.tvmaze.com/shows/${id}?embed[]=seasons&embed[]=episodes`));
      const item = normalizeTvmazeShow(data);
      if (!item) return res.status(404).json({ ok: false, error: 'Show not found' });
      const seasons = (Array.isArray(data?._embedded?.seasons) ? data._embedded.seasons : [])
        .map((s) => ({
          number: s.number, episodeOrder: s.episodeOrder ?? null,
          premiereDate: s.premiereDate || null, endDate: s.endDate || null,
        })).filter((s) => Number.isInteger(s.number));
      const episodes = (Array.isArray(data?._embedded?.episodes) ? data._embedded.episodes : [])
        .slice(0, 600)
        .map((e) => ({
          season: e.season, number: e.number, name: cleanText(e.name, 160),
          airdate: e.airdate || null, runtime: Number.isInteger(e.runtime) ? e.runtime : null,
          summary: cleanText(e.summary, 500),
        }))
        .filter((e) => Number.isInteger(e.season) && Number.isInteger(e.number));
      return res.json({ ok: true, item, seasons, episodes });
    } catch (error) {
      console.error('[ZZUE Activity] media show:', error.message);
      return res.status(502).json({ ok: false, error: 'Show unavailable' });
    }
  });

  // Posters must come through our origin: the Activity CSP only allows
  // self images. Strict host allowlist prevents SSRF/open-proxy abuse.
  const imageCache = new Map();
  app.get(both('/api/media/image'), httpRateLimit('media-image', 1200, 60000), async (req, res) => {
    const url = allowedImageUrl(req.query.u);
    if (!url) return res.status(400).json({ error: 'Invalid image' });
    const hit = imageCache.get(url);
    if (hit && Date.now() - hit.at < 86400000) {
      res.set('Content-Type', hit.contentType);
      res.set('Cache-Control', 'public, max-age=86400');
      return res.send(hit.buffer);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(url, { redirect: 'follow', signal: controller.signal });
      if (!upstream.ok || !allowedImageUrl(upstream.url)) {
        return res.status(502).json({ error: 'Image unavailable' });
      }
      const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(contentType)) {
        return res.status(502).json({ error: 'Image unavailable' });
      }
      const chunks = [];
      let total = 0;
      for await (const chunk of upstream.body) {
        total += chunk.length;
        if (total > 1500 * 1024) { controller.abort(); return res.status(502).json({ error: 'Image unavailable' }); }
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);
      if (imageCache.size > 300) imageCache.clear();
      imageCache.set(url, { at: Date.now(), contentType, buffer });
      res.set('Content-Type', contentType);
      res.set('Cache-Control', 'public, max-age=86400');
      return res.send(buffer);
    } catch (error) {
      console.error('[ZZUE Activity] media image:', error.message);
      return res.status(502).json({ error: 'Image unavailable' });
    } finally { clearTimeout(timer); }
  });
}
