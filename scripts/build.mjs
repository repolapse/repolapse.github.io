// Builds the static site into docs/. Zero dependencies.
//
//   node scripts/build.mjs [--force] [--base-url https://repolapse.github.io]
//                          [--api-base https://d3fvrhzepx09lq.cloudfront.net]
//                          [--gallery DIR] [--thumbs DIR]
//
// Inputs:  ../repolapse-gallery/gallery/{index.json,*.json.gz}   (the curated histories)
//          src/thumbs/*.jpg (the story thumbnails, 800x420)
//          bin/repolapse (the program, makes the arcade pages), play/ (the web player)
// Output:  docs/, committed and published by GitHub Pages (main -> /docs) as the root of
//          repolapse.github.io.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_API_BASE, DEFAULT_BASE_URL, renderHome, renderNotFound, renderRepoShell, renderStory, slugOf } from '../lib/render.mjs';

const run = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const out = { force: false, baseUrl: DEFAULT_BASE_URL, apiBase: DEFAULT_API_BASE, gallery: resolve(ROOT, '../repolapse-gallery/gallery'),
    thumbs: resolve(ROOT, 'src/thumbs') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (!v) fail(`${a} needs a value`);
      return v;
    };
    if (a === '--force') out.force = true;
    else if (a === '--base-url') out.baseUrl = value().replace(/\/+$/, '');
    else if (a === '--api-base') out.apiBase = value().replace(/\/+$/, '');
    else if (a === '--gallery') out.gallery = resolve(value());
    else if (a === '--thumbs') out.thumbs = resolve(value());
    else fail(`Unknown option ${a}`);
  }
  return out;
}

function fail(message) {
  console.error(`build: ${message}`);
  process.exit(1);
}

const opts = parseArgs(process.argv.slice(2));
const DIST = join(ROOT, 'docs');
const BIN = join(ROOT, 'bin', process.platform === 'win32' ? 'repolapse.exe' : 'repolapse');

const write = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

// ---- inputs
const indexPath = join(opts.gallery, 'index.json');
if (!existsSync(indexPath)) fail(`${indexPath} not found. Use --gallery DIR to point at the gallery folder.`);
const index = JSON.parse(readFileSync(indexPath, 'utf8'));
const entries = index.entries;
if (!Array.isArray(entries) || !entries.length) fail('index.json has no entries.');

if (!existsSync(BIN)) {
  fail(`${BIN} is missing. Build the program first (go build -o repolapse-site/bin/repolapse ./cmd/repolapse in the repolapse repository); the arcade pages are made with it.`);
}

// ---- clean what is generated from scratch (arcade pages are kept: they are slow to make)
// The old output folder is not used any more.
rmSync(join(ROOT, 'dist'), { recursive: true, force: true });
for (const d of ['s', 'data', 'thumbs', 'assets', 'play']) rmSync(join(DIST, d), { recursive: true, force: true });
// docs/r/<owner>/<repo>/ pages are committed by the cloud generator after each online replay.
// They are not made by this build and must never be deleted: only the instant-play page,
// docs/r/index.html, is rewritten here.
rmSync(join(DIST, 'r', 'index.html'), { force: true });
mkdirSync(DIST, { recursive: true });

// ---- data and thumbnails
mkdirSync(join(DIST, 'data'), { recursive: true });
mkdirSync(join(DIST, 'thumbs'), { recursive: true });
cpSync(indexPath, join(DIST, 'data', 'index.json'));
for (const e of entries) {
  const src = join(opts.gallery, e.file);
  if (!existsSync(src)) fail(`${src} is listed in index.json but missing.`);
  cpSync(src, join(DIST, 'data', e.file));
  const thumb = join(opts.thumbs, slugOf(e) + '.jpg');
  if (existsSync(thumb)) cpSync(thumb, join(DIST, 'thumbs', slugOf(e) + '.jpg'));
  else console.warn(`build: no thumbnail for ${slugOf(e)} (${thumb})`);
}

// ---- assets
cpSync(join(ROOT, 'src', 'assets'), join(DIST, 'assets'), { recursive: true });
// The browser validates what is typed with the same code the server trusts.
cpSync(join(ROOT, 'lib', 'validate.mjs'), join(DIST, 'assets', 'validate.mjs'));

// ---- the web player
if (existsSync(join(ROOT, 'play', 'index.html'))) {
  cpSync(join(ROOT, 'play'), join(DIST, 'play'), { recursive: true });
  console.log('build: copied play/');
} else {
  console.warn('build: play/ has not been built yet, so Terminal mode will not work. Skipping it.');
}

// ---- arcade pages, made by the program
const binTime = statSync(BIN).mtimeMs;
let made = 0;
let kept = 0;
mkdirSync(join(DIST, 'arcade'), { recursive: true });
for (const e of entries) {
  const input = join(opts.gallery, e.file);
  const output = join(DIST, 'arcade', slugOf(e) + '.html');
  const fresh = existsSync(output) && statSync(output).mtimeMs > Math.max(statSync(input).mtimeMs, binTime);
  if (fresh && !opts.force) {
    kept++;
    continue;
  }
  try {
    await run(BIN, ['arcade', '-o', output, input], { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });
    made++;
  } catch (err) {
    fail(`could not make the arcade page of ${e.file}: ${(err.stderr || err.message || '').toString().trim()}`);
  }
}
console.log(`build: arcade pages: ${made} made, ${kept} up to date`);

// ---- pages
if (opts.apiBase && !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(opts.apiBase)) fail(`--api-base must look like https://host (got ${opts.apiBase})`);
write(join(DIST, 'index.html'), renderHome({ entries, base: opts.baseUrl, apiBase: opts.apiBase }));
write(join(DIST, 'r', 'index.html'), renderRepoShell({ base: opts.baseUrl, apiBase: opts.apiBase }));
write(join(DIST, '404.html'), renderNotFound({ base: opts.baseUrl }));
entries.forEach((entry, i) => {
  const page = renderStory({
    entry,
    prev: entries[(i - 1 + entries.length) % entries.length],
    next: entries[(i + 1) % entries.length],
    total: entries.length,
    base: opts.baseUrl,
  });
  write(join(DIST, 's', slugOf(entry), 'index.html'), page);
});

// ---- small extras for hosting
write(join(DIST, '.nojekyll'), '');
write(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${opts.baseUrl}/sitemap.xml\n`);
const urls = ['/', ...entries.map((e) => `/s/${slugOf(e)}/`)];
write(join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${opts.baseUrl}${u}</loc></url>`).join('\n')}\n</urlset>\n`);

const pages = 3 + entries.length;
console.log(`build: wrote ${pages} pages and ${readdirSync(join(DIST, 'data')).length} data files to ${DIST}`);
