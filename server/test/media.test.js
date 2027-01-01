import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  normalizeAppleMovie, normalizeTvmazeShow, isExcludedShow,
  resolveSearchTerm, validateMediaQuery, allowedImageUrl, upscaleAppleArtwork,
  MOVIE_GENRES, SHOW_GENRES,
} from '../media.js';
import { createApp } from '../server.js';

const appleEntry = (overrides = {}) => ({
  'im:name': { label: 'Dune: Part Two' },
  'im:image': [{ label: 'https://is1-ssl.mzstatic.com/image/thumb/Video/v4/x/115x170bb.png' }],
  summary: { label: 'Paul unites with Chani.' },
  'im:price': { label: '$14.99' },
  'im:rentalPrice': { label: '$5.99' },
  title: { label: 'Dune: Part Two - Denis Villeneuve' },
  link: [
    { attributes: { rel: 'alternate', href: 'https://itunes.apple.com/us/movie/dune-part-two/id1725365997?uo=2' } },
    { attributes: { rel: 'enclosure', href: 'https://video-ssl.itunes.apple.com/itunes-assets/x.m4v' } },
  ],
  id: { attributes: { 'im:id': '1725365997' } },
  'im:artist': { label: 'Denis Villeneuve' },
  category: { attributes: { 'im:id': '4413', label: 'Sci-Fi & Fantasy' } },
  'im:releaseDate': { label: '2024-03-01T00:00:00-08:00' },
  ...overrides,
});

test('media: Apple movie normalization keeps official preview + legal link only', () => {
  const movie = normalizeAppleMovie(appleEntry());
  assert.equal(movie.id, 'movie:1725365997');
  assert.equal(movie.year, 2024);
  assert.match(movie.previewUrl, /^https:\/\/video-ssl\.itunes\.apple\.com\//);
  assert.match(movie.watchUrl, /^https:\/\/itunes\.apple\.com\//);
  assert.match(movie.poster, /\/\.proxy\/api\/media\/image\?u=/);
  assert.equal(movie.rating, null); // never invented
  // A preview from any other host is dropped, not trusted.
  const evil = normalizeAppleMovie(appleEntry({
    link: [{ attributes: { rel: 'enclosure', href: 'https://pirate.example/stream.m3u8' } }],
  }));
  assert.equal(evil.previewUrl, null);
  assert.equal(evil.watchUrl, null);
});

test('media: excluded category never surfaces (movies or series)', () => {
  const excludedMovie = normalizeAppleMovie(appleEntry({
    category: { attributes: { 'im:id': '4402', label: 'Anime' } },
  }));
  assert.equal(excludedMovie, null);
  assert.equal(MOVIE_GENRES.some((g) => g.appleId === 4402), false);
  assert.equal(SHOW_GENRES.some((g) => /anime/i.test(g)), false);
  assert.equal(isExcludedShow({ genres: ['Anime', 'Action'], language: 'Japanese' }), true);
  assert.equal(isExcludedShow({ genres: ['Animation'], language: 'Japanese' }), true);
  assert.equal(isExcludedShow({ genres: ['Animation', 'Comedy'], language: 'English' }), false);
  assert.equal(normalizeTvmazeShow({
    id: 1, name: 'Excluded', genres: ['Anime'], language: 'Japanese',
  }), null);
});

test('media: TVMaze normalization strips HTML and builds legal links', () => {
  const show = normalizeTvmazeShow({
    id: 169, name: 'Breaking Bad', genres: ['Drama', 'Crime'], language: 'English',
    status: 'Ended', averageRuntime: 60, premiered: '2008-01-20', ended: '2019-10-11',
    rating: { average: 9.2 }, weight: 100,
    summary: '<p>A <b>chemistry</b> teacher.</p>',
    image: { medium: 'https://static.tvmaze.com/uploads/images/medium_portrait/0/1.jpg', original: 'https://static.tvmaze.com/uploads/images/original_untouched/0/1.jpg' },
    network: { name: 'AMC' }, officialSite: 'https://www.amc.com/shows/breaking-bad',
    externals: { imdb: 'tt0903747' }, url: 'https://www.tvmaze.com/shows/169/breaking-bad',
  });
  assert.equal(show.id, 'show:169');
  assert.equal(show.summary, 'A chemistry teacher.');
  assert.equal(show.rating, 9.2);
  assert.equal(show.watchUrl, 'https://www.amc.com/shows/breaking-bad');
  assert.equal(show.imdbUrl, 'https://www.imdb.com/title/tt0903747/');
  assert.equal(normalizeTvmazeShow({ id: 'x', name: 'Bad' }), null);
  assert.equal(normalizeTvmazeShow(null), null);
});

test('media: Arabic aliases and query validation', () => {
  assert.equal(resolveSearchTerm('بريكنق باد'), 'Breaking Bad');
  assert.equal(resolveSearchTerm('لعبة العروش'), 'Game of Thrones');
  assert.equal(resolveSearchTerm('Dune'), 'Dune');
  assert.equal(resolveSearchTerm('x'), null);
  assert.equal(resolveSearchTerm(42), null);
  assert.equal(validateMediaQuery('  a   b  '), 'a b');
  assert.equal(validateMediaQuery('a'.repeat(200)).length, 80);
});

test('media: image proxy allowlist blocks SSRF/open proxy', () => {
  assert.ok(allowedImageUrl('https://is1-ssl.mzstatic.com/image/thumb/x/600x900bb.jpg'));
  assert.ok(allowedImageUrl('https://static.tvmaze.com/uploads/x.jpg'));
  assert.equal(allowedImageUrl('https://evil.example/x.jpg'), null);
  assert.equal(allowedImageUrl('http://static.tvmaze.com/x.jpg'), null);
  assert.equal(allowedImageUrl('https://static.tvmaze.com.evil.example/x.jpg'), null);
  assert.equal(allowedImageUrl('https://127.0.0.1/x.jpg'), null);
  assert.equal(allowedImageUrl(null), null);
  assert.equal(
    upscaleAppleArtwork('https://is1-ssl.mzstatic.com/x/115x170bb.png'),
    'https://is1-ssl.mzstatic.com/x/600x900bb.jpg',
  );
});

test('media: endpoints validate input without upstream calls', async (t) => {
  const { server } = createApp({ enableStatic: false });
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  const port = server.address().port;
  const get = async (path) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  assert.equal((await get('/api/media/search?type=movie&q=x')).status, 400);
  assert.equal((await get('/api/media/show/abc')).status, 400);
  assert.equal((await get('/api/media/image?u=https://evil.example/x.jpg')).status, 400);
  assert.equal((await get('/.proxy/api/media/image?u=not-a-url')).status, 400);
  const health = await get('/api/health');
  assert.equal(health.body.ok, true);
});

test('media: client section is separate, lazy, movies+series tabs only', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
  const media = fs.readFileSync(path.join(root, 'client/src/media/MediaSection.jsx'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'client/src/styles.css'), 'utf8');
  assert.match(app, /lazy\(\(\) => import\('\.\/media\/MediaSection\.jsx'\)\)/);
  assert.match(app, /أفلام ومسلسلات/);
  assert.match(media, /كمّل المشاهدة/);
  assert.match(media, /اختيارات لك/);
  assert.match(media, /zzue_media_v1_/);
  // No excluded-category tab or label anywhere in the client UI.
  assert.equal(/أنمي|انمي|anime/i.test(media), false);
  assert.equal(/أنمي|انمي/i.test(app), false);
  const mediaServer = fs.readFileSync(path.join(root, 'server/media.js'), 'utf8');
  assert.match(mediaServer, /itunes\.apple\.com\/sa\/rss\/topmovies/);
  // Flat design: the media CSS block adds no lag effects.
  const mediaCss = css.slice(css.indexOf('🎬 أفلام ومسلسلات'));
  assert.equal(/backdrop-filter|box-shadow|text-shadow|animation|transition|linear-gradient|radial-gradient/.test(mediaCss), false);
});
