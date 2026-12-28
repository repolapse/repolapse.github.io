// HTML templates, shared by the static builder (scripts/build.mjs) and the local
// server (server.mjs). Both produce the same pages from the same functions, so a
// repository replayed on this Mac looks exactly like a curated story.
//
// All in-site links are root-relative (/s/..., /assets/...); only the Open Graph,
// canonical and share addresses use the public base address.

import { esc, jsonForScript, absolute, socialTags } from './html.mjs';

export const DEFAULT_BASE_URL = 'https://repolapse.github.io';
// The replay service of the published site: the cloud API and the CDN that serves the replays.
export const DEFAULT_API_BASE = 'https://d3fvrhzepx09lq.cloudfront.net';
export const DOCS_URL = 'https://ctaverna.github.io/projects/repolapse/';
export const GITHUB_URL = 'https://github.com/ctaverna/repolapse';
export const CITY_STYLES = ['skyline', 'treemap', 'petri'];
export const ARCADE_STYLES = ['authors', 'sediments'];

export const SORTS = [
  ['featured', 'Featured'],
  ['commits', 'Most commits'],
  ['authors', 'Most authors'],
  ['newest', 'Most recent'],
  ['oldest', 'Oldest first'],
];

export const EXAMPLES = ['pallets/flask', 'tiangolo/fastapi', 'jqlang/jq', 'ctaverna/repolapse'];

// ---------------------------------------------------------------- helpers

export function slugOf(entry) {
  return entry.file.replace(/\.json(\.gz)?$/, '');
}

export function yearsOf(entry) {
  const a = String(entry.first).slice(0, 4);
  const b = String(entry.last).slice(0, 4);
  return a === b ? a : `${a}–${b}`;
}

const nf = new Intl.NumberFormat('en-US');
export const num = (n) => nf.format(n);

/** Deterministic skyline for the hero: no randomness, so builds are reproducible. */
function skyline() {
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const parts = [];
  let x = 0;
  while (x < 1200) {
    const w = 18 + Math.floor(rand() * 34);
    const h = 30 + Math.floor(rand() * 130);
    const y = 200 - h;
    parts.push(`<rect x="${x}" y="${y}" width="${w - 3}" height="${h}" fill="#0f1626"/>`);
    for (let wy = y + 8; wy < 192; wy += 12) {
      for (let wx = x + 5; wx < x + w - 9; wx += 9) {
        const r = rand();
        if (r > 0.82) parts.push(`<rect x="${wx}" y="${wy}" width="3" height="4" fill="${r > 0.95 ? '#4fd1e8' : '#f6b73c'}" opacity="${(0.4 + r * 0.5).toFixed(2)}"/>`);
      }
    }
    x += w;
  }
  return `<svg class="skyline" viewBox="0 0 1200 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}

const FAVICON = '<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">';

export function nav() {
  return `<header class="topbar">
<nav class="nav" aria-label="Main">
<a class="brand" href="/"><span class="brand-mark" aria-hidden="true"></span>repolapse</a>
<ul class="nav-links">
<li><a href="/#gallery">Gallery</a></li>
<li><a href="/#replay">Replay a repo</a></li>
<li><a href="${esc(DOCS_URL)}" rel="noopener">Docs<span class="ext" aria-hidden="true"> ↗</span></a></li>
<li><a href="${esc(GITHUB_URL)}" rel="noopener">GitHub<span class="ext" aria-hidden="true"> ↗</span></a></li>
</ul>
</nav>
</header>`;
}

export function footer() {
  return `<footer class="footer">
<p>repolapse replays the history of a git repository as a pixel-art mine or a city. Open source, MIT licensed.</p>
<p><a href="${esc(GITHUB_URL)}" rel="noopener">GitHub</a> · <a href="${esc(DOCS_URL)}" rel="noopener">Docs</a> · <a href="/#gallery">Gallery</a> · <a href="/#replay">Replay a repo</a></p>
</footer>`;
}

/** A whole page. `head` is extra markup for <head>; `scripts` goes before </body>. */
export function layout({ title, description, path, image, base = DEFAULT_BASE_URL, bodyClass = '', live = false, apiBase, body, head = '', scripts = '', robots = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b0f1a">
<title>${esc(title)}</title>
${socialTags({ title, description, path, image, base })}
${robots ? `<meta name="robots" content="${esc(robots)}">` : ''}
${FAVICON}
<link rel="stylesheet" href="/assets/site.css">
${head}
</head>
<body class="${esc(bodyClass)}"${live ? ' data-live="true"' : ''}${apiBase ? ` data-api-base="${esc(apiBase)}"` : ''}>
<a class="skip" href="#main">Skip to content</a>
${nav()}
<main id="main">
${body}
</main>
${footer()}
${scripts}
</body>
</html>
`;
}

// ---------------------------------------------------------------- the Replay a repo module

export const CLI_COMMAND = 'repolapse arcade https://github.com/owner/repo';
export const INSTALL_URL = 'https://github.com/ctaverna/repolapse#install';

/** One line under the form: the command line works too. */
function cliTip() {
  return `<p class="cli-tip" id="cli">Or run locally: <code id="cli-cmd">${esc(CLI_COMMAND)}</code> · <a href="${esc(INSTALL_URL)}" rel="noopener">Install instructions<span class="ext" aria-hidden="true"> ↗</span></a></p>`;
}

/**
 * The "Replay a repo" card. `local` is true when the local generator (server.mjs) serves the
 * page: it replays on this computer. Otherwise the form talks to the cloud API.
 */
export function replayModule({ local = false } = {}) {
  const chips = EXAMPLES.map((r) => `<button type="button" class="chip" data-repo="${esc(r)}">${esc(r)}</button>`).join('\n');
  const recentOption = local ? '' : `
<label class="check" for="show-recent"><input type="checkbox" id="show-recent"> <span>Show in recent creations</span> <span class="hint">public repos with 10+ stars</span></label>`;
  const note = local
    ? 'The repository is cloned and turned into a replay on this computer. Nothing is uploaded.'
    : 'Public GitHub repositories only. The replay is made in the cloud and usually takes under a minute; fair-use limits apply.';
  return `<section id="replay" class="replay" aria-labelledby="replay-title">
<h2 id="replay-title">Replay a repo</h2>
<p class="lead">Enter any public GitHub repository (<code>owner/repo</code>) to explore its history as a pixel-art mine or city.</p>
<form id="replay-form" class="replay-form" novalidate>
<label class="sr-only" for="repo-input">GitHub repository</label>
<input id="repo-input" name="repo" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300" placeholder="owner/repo or https://github.com/owner/repo" aria-describedby="replay-error">
<button type="submit" class="btn btn-primary" id="replay-go">Replay</button>
</form>${recentOption}
<p class="chips" aria-label="Examples"><span class="chips-label">Try</span>
${chips}
</p>
<div id="replay-status" class="status" role="status" aria-live="polite" hidden>
<div class="bar" aria-hidden="true"><span></span></div>
<p class="status-text"></p>
</div>
<p id="replay-error" class="error" role="alert" hidden></p>
<p class="fineprint">${esc(note)}</p>
${cliTip()}
</section>`;
}

function recentStrip({ local = false } = {}) {
  return `<section id="recent" class="recent" aria-labelledby="recent-title" hidden>
<h2 id="recent-title">${local ? 'Recently replayed on this Mac' : 'Recent creations'}</h2>
<ul class="recent-list" id="recent-list"></ul>
</section>`;
}

// ---------------------------------------------------------------- home

/**
 * `live` is true when the local generator serves the page (same-origin /api/*). Otherwise the
 * form talks to `apiBase`, the cloud API.
 */
export function renderHome({ entries, base = DEFAULT_BASE_URL, live = false, apiBase = DEFAULT_API_BASE }) {
  const cards = entries.map((e, i) => {
    const slug = slugOf(e);
    return `<li class="card-item" data-index="${i}" data-commits="${e.commits}" data-authors="${e.authors}" data-first="${esc(e.first)}" data-last="${esc(e.last)}" data-text="${esc((e.name + ' ' + (e.summary || '') + ' ' + (e.watch || '')).toLowerCase())}">
<a class="card" href="/s/${esc(slug)}/">
<img src="/thumbs/${esc(slug)}.jpg" width="800" height="420" loading="lazy" alt="">
<span class="card-body">
<strong class="card-title">${esc(e.name)}</strong>
<span class="meta">${num(e.commits)} commits · ${num(e.authors)} authors · ${esc(yearsOf(e))}</span>
<span class="card-text">${esc(e.summary || '')}</span>
</span>
</a>
</li>`;
  }).join('\n');
  const options = SORTS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  const total = entries.length;
  const body = `<section class="hero">
${skyline()}
<div class="hero-inner">
<p class="eyebrow">Git history, replayed</p>
<h1>Watch a repository grow up.</h1>
<p class="hero-lead">repolapse replays the history of a project as a pixel-art mine or a glowing city skyline. Every shaft is a person, every crystal a change.</p>
<p class="hero-actions"><a class="btn btn-primary" href="#gallery">Browse ${total} stories</a> <a class="btn" href="#replay">Replay a repo</a></p>
</div>
</section>
<div class="wrap">
${replayModule({ local: live })}
${recentStrip({ local: live })}
<section id="gallery" class="gallery" aria-labelledby="gallery-title">
<h2 id="gallery-title">Gallery</h2>
<p class="lead">${total} histories picked to show different kinds of projects growing: a language, a database, a book, a crowd of strangers.</p>
<div class="toolbar">
<label class="sr-only" for="filter">Search stories</label>
<input id="filter" type="search" placeholder="Search stories" autocomplete="off">
<label class="sort-label" for="sort">Sort</label>
<select id="sort">${options}</select>
<p id="count" class="count" aria-live="polite">${total} of ${total} stories</p>
</div>
<ul id="grid" class="grid">
${cards}
</ul>
<p id="empty" class="empty" hidden>No story matches that search.</p>
</section>
</div>`;
  return layout({
    title: 'repolapse: watch a repository grow up',
    description: 'Replay the git history of a project as a pixel-art mine or a glowing city. Browse a gallery of famous repositories, or replay any public GitHub repo.',
    path: '/',
    image: '/thumbs/' + slugOf(entries[0]) + '.jpg',
    base,
    bodyClass: 'home',
    live,
    apiBase: live ? '' : apiBase,
    body,
    scripts: '<script type="module" src="/assets/home.js"></script>',
  });
}

// ---------------------------------------------------------------- stage (story and repo pages)

/**
 * The interactive stage and its controls. `cfg` is also sent to the browser as JSON
 * (see assets/story.js), so it holds only plain values.
 */
function endOverlay(cfg) {
  const n = cfg.nextStory;
  if (n) {
    return `<div class="upnext" id="upnext" role="dialog" aria-label="Up next" hidden>
<button type="button" class="upnext-close" id="upnext-close" aria-label="Close">×</button>
<p class="upnext-eyebrow">UP NEXT</p>
<img class="upnext-thumb" src="${esc(n.thumb)}" width="800" height="420" alt="" loading="lazy">
<p class="upnext-title">${esc(n.title)}</p>
<p class="upnext-meta">${esc(n.meta || '')}</p>
<div class="upnext-actions">
<a class="btn btn-primary" id="upnext-go" href="${esc(n.url)}">Watch next →</a>
<button type="button" class="btn btn-small" id="upnext-replay">Replay</button>
</div>
</div>`;
  }
  return `<div class="upnext" id="upnext" role="dialog" aria-label="Replay finished" hidden>
<button type="button" class="upnext-close" id="upnext-close" aria-label="Close">×</button>
<p class="upnext-eyebrow">REPLAY FINISHED</p>
<div class="upnext-actions">
<button type="button" class="btn btn-primary" id="upnext-replay">Replay</button>
<a class="btn btn-small" id="upnext-another" href="/#replay">Replay another repo →</a>
</div>
</div>`;
}

export function stageSection(cfg) {
  return `<section class="stage-section" aria-label="Replay">
<div class="stage-bar">
<div class="seg" role="group" aria-label="Mode">
<button type="button" class="seg-btn" data-mode="arcade" aria-pressed="true">Arcade</button>
<button type="button" class="seg-btn" data-mode="terminal" aria-pressed="false">Terminal</button>
</div>
<div class="seg" id="view-group" role="group" aria-label="View"></div>
<div class="stage-actions">
<a class="btn btn-small" id="standalone" href="${esc(cfg.arcade)}" target="_blank" rel="noopener">Open standalone ↗</a>
</div>
</div>
<div class="stage" id="stage">
<iframe id="frame" title="${esc(cfg.title)}" allow="fullscreen" allowfullscreen referrerpolicy="same-origin" src="about:blank"></iframe>
${endOverlay(cfg)}
<noscript><p class="noscript">Turn on JavaScript to watch the replay, or <a href="${esc(cfg.arcade)}">open the arcade page</a>.</p></noscript>
</div>
</section>
<script type="application/json" id="stage-config">${jsonForScript(cfg)}</script>`;
}

export function shareBar({ url, title }) {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  const links = [
    ['linkedin', 'LinkedIn', `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(title + '\n' + url)}`],
    ['bluesky', 'Bluesky', `https://bsky.app/intent/compose?text=${encodeURIComponent(title + ' ' + url)}`],
    ['x', 'X', `https://twitter.com/intent/tweet?text=${t}&url=${u}`],
    ['hn', 'Hacker News', `https://news.ycombinator.com/submitlink?u=${u}&t=${t}`],
    ['reddit', 'Reddit', `https://www.reddit.com/submit?url=${u}&title=${t}`],
  ];
  return `<div class="share" role="group" aria-label="Share">
<span class="share-label">Share</span>
<button type="button" class="btn btn-small" id="copy-link">Copy link</button>
${links.map(([id, label, href]) => `<a class="btn btn-small" data-share="${id}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`).join('\n')}
<span id="copy-status" class="sr-only" role="status" aria-live="polite"></span>
</div>`;
}

function pill(label, value) {
  return `<li><strong>${esc(value)}</strong> ${esc(label)}</li>`;
}

function tryAnother() {
  return `<aside class="try-another" aria-label="Replay another repository">
<div><strong>Try another repository</strong><span> Replay any public GitHub repo as a mine or a city.</span></div>
<a class="btn btn-primary" href="/#replay">Replay a repo</a>
</aside>`;
}

const STAGE_SCRIPT = '<script src="/assets/story.js" defer></script>';

// ---------------------------------------------------------------- curated story page

export function renderStory({ entry, prev, next, total, base = DEFAULT_BASE_URL }) {
  const slug = slugOf(entry);
  const path = `/s/${slug}/`;
  const description = entry.summary || entry.name;
  const cfg = {
    kind: 'story',
    title: entry.name,
    arcade: `/arcade/${slug}.html`,
    src: `/data/${entry.file}`,
    terminalStyle: CITY_STYLES.includes(entry.style) ? entry.style : 'skyline',
    scenery: entry.scenery || '',
    duration: entry.duration || 0,
    nextStory: next ? { url: `/s/${slugOf(next)}/`, title: next.name, thumb: `/thumbs/${slugOf(next)}.jpg`, meta: [`${num(next.commits)} commits`, `${num(next.authors)} authors`, yearsOf(next)].filter(Boolean).join(' · ') } : null,
    shareBase: base,
    sharePath: path,
  };
  const pills = [
    pill('commits', num(entry.commits)),
    pill('authors', num(entry.authors)),
    pill('files', num(entry.files)),
    pill('', yearsOf(entry)),
  ].join('');
  const body = `<div class="wrap story">
<p class="crumbs"><a href="/#gallery">← Back to all ${total} stories</a></p>
<h1 class="story-title">${esc(entry.name)}</h1>
${stageSection(cfg)}
<div class="story-details">
<ul class="pills" aria-label="Numbers">${pills}</ul>
<p class="summary">${esc(entry.summary || '')}</p>
${entry.watch ? `<aside class="watch"><strong>Watch for</strong><p>${esc(entry.watch)}</p></aside>` : ''}
<p class="repo-link">Repository: <a href="${esc(entry.url)}" rel="noopener">${esc(entry.url.replace(/^https:\/\//, ''))}</a>${entry.anonymized ? ' · names are anonymized' : ''}</p>
${shareBar({ url: absolute(base, path), title: entry.name })}
</div>
<nav class="pager" aria-label="Stories">
${prev ? `<a class="pager-link" href="/s/${esc(slugOf(prev))}/" rel="prev"><span>← Previous</span><strong>${esc(prev.name)}</strong></a>` : '<span></span>'}
${next ? `<a class="pager-link pager-next" href="/s/${esc(slugOf(next))}/" rel="next"><span>Next →</span><strong>${esc(next.name)}</strong></a>` : '<span></span>'}
</nav>
<p class="crumbs center"><a href="/#gallery">Back to all ${total} stories</a></p>
${tryAnother()}
</div>`;
  return layout({
    title: `${entry.name} · repolapse`,
    description,
    path,
    image: `/thumbs/${slug}.jpg`,
    base,
    bodyClass: 'story-page',
    body,
    scripts: STAGE_SCRIPT,
  });
}

// ---------------------------------------------------------------- repository pages (local generator)

/** The page of a repository that has been generated on this machine. */
export function renderRepoPage({ meta, origin = '', base = DEFAULT_BASE_URL }) {
  const dir = `/cache/${encodeURIComponent(meta.owner.toLowerCase())}/${encodeURIComponent(meta.repo.toLowerCase())}`;
  const path = `/r/${meta.owner.toLowerCase()}/${meta.repo.toLowerCase()}/`;
  const title = `${meta.fullName}: history replayed`;
  const years = String(meta.first).slice(0, 4) === String(meta.last).slice(0, 4)
    ? String(meta.first).slice(0, 4)
    : `${String(meta.first).slice(0, 4)}–${String(meta.last).slice(0, 4)}`;
  const description = `${meta.fullName}: ${num(meta.commits)} commits by ${num(meta.authors)} authors, ${years}, replayed as a pixel-art mine or a city.`;
  const cfg = {
    kind: 'repo',
    title: meta.fullName,
    arcade: `${dir}/arcade.html`,
    src: `${dir}/history.json.gz`,
    terminalStyle: 'skyline',
    scenery: '',
    duration: 0,
    shareBase: origin || base,
    sharePath: path,
  };
  const body = `<div class="wrap story">
<p class="crumbs"><a href="/">← Home</a> · <a href="/#replay">Replay another repo</a></p>
<h1 class="story-title">${esc(meta.fullName)}</h1>
${stageSection(cfg)}
<div class="story-details">
<ul class="pills" aria-label="Numbers">${pill('commits', num(meta.commits))}${pill('authors', num(meta.authors))}${pill('files', num(meta.files))}${pill('', years)}</ul>
<p class="summary">${esc(description)}</p>
<p class="repo-link">Repository: <a href="${esc(meta.url)}" rel="noopener">${esc(meta.url.replace(/^https:\/\//, ''))}</a></p>
<p class="fineprint">Generated on this computer ${meta.generatedAt ? 'on ' + esc(String(meta.generatedAt).slice(0, 10)) : ''}. <button type="button" class="linklike" id="regenerate">Regenerate</button></p>
${shareBar({ url: absolute(origin || base, path), title: `${meta.fullName} history replayed` })}
</div>
${tryAnother()}
</div>`;
  return layout({
    title: `${title} · repolapse`,
    description,
    path,
    base: origin || base,
    bodyClass: 'story-page',
    body,
    scripts: STAGE_SCRIPT + '\n<script type="module" src="/assets/repo-page.js"></script>',
    robots: 'noindex',
  });
}

/** The page of a repository that has not been generated yet: it starts the job itself. */
export function renderRepoPending({ owner, repo, origin = '', base = DEFAULT_BASE_URL }) {
  const full = `${owner}/${repo}`;
  const path = `/r/${owner.toLowerCase()}/${repo.toLowerCase()}/`;
  const body = `<div class="wrap pending">
<p class="crumbs"><a href="/">← Home</a></p>
<h1 class="story-title">${esc(full)}</h1>
<section class="replay" id="pending" data-repo="${esc(full)}" aria-live="polite">
<p class="lead">This repository has not been replayed on this Mac yet.</p>
<div id="replay-status" class="status" role="status" hidden>
<div class="bar" aria-hidden="true"><span></span></div>
<p class="status-text"></p>
</div>
<p id="replay-error" class="error" role="alert" hidden></p>
<p><button type="button" class="btn btn-primary" id="pending-go">Replay ${esc(full)}</button></p>
<p class="fineprint">Cloning and building usually takes between ten seconds and a minute. The page opens by itself when the replay is ready.</p>
</section>
</div>`;
  return layout({
    title: `${full} · repolapse`,
    description: `Replay the history of ${full} as a pixel-art mine or a city.`,
    path,
    base: origin || base,
    body,
    scripts: '<script type="module" src="/assets/repo-page.js"></script>',
    robots: 'noindex',
  });
}

// ---------------------------------------------------------------- instant-play shell (/r/?repo=owner/repo)

/**
 * /r/index.html: plays any replay straight from the CDN, before GitHub Pages has published the
 * repository's own share page. assets/instant-repo.js reads ?repo=owner/repo, loads the
 * replay's meta.json from `apiBase`, fills in this page and then starts assets/story.js.
 */
export function renderRepoShell({ base = DEFAULT_BASE_URL, apiBase = DEFAULT_API_BASE } = {}) {
  const cfg = {
    kind: 'repo', shell: true, apiBase, title: '', arcade: '', src: '', terminalStyle: 'skyline', scenery: '', duration: 0,
    shareBase: base, sharePath: '/r/',
  };
  const body = `<div class="wrap story" id="shell">
<p class="crumbs"><a href="/">← Home</a> · <a href="/#replay">Replay another repo</a></p>
<h1 class="story-title" id="shell-title">Loading replay…</h1>
<div id="shell-loading" class="status" role="status" aria-live="polite">
<div class="bar" aria-hidden="true"><span></span></div>
<p class="status-text">Loading the replay…</p>
</div>
<p id="shell-error" class="error" role="alert" hidden></p>
<section id="shell-missing" class="replay" hidden>
<p class="lead" id="shell-missing-text"></p>
<div id="replay-status" class="status" role="status" aria-live="polite" hidden>
<div class="bar" aria-hidden="true"><span></span></div>
<p class="status-text"></p>
</div>
<p id="replay-error" class="error" role="alert" hidden></p>
<p><button type="button" class="btn btn-primary" id="shell-generate">Replay this repository</button></p>
<p class="fineprint">Public GitHub repositories only. The replay is made in the cloud and usually takes under a minute.</p>
</section>
<div id="shell-live" hidden>
${stageSection(cfg)}
<div class="story-details">
<ul class="pills" id="shell-pills" aria-label="Numbers"></ul>
<p class="summary" id="shell-summary"></p>
<p class="repo-link">Repository: <a id="shell-repo" href="https://github.com/" rel="noopener"></a></p>
${shareBar({ url: absolute(base, '/r/'), title: 'repolapse' })}
<p class="fineprint share-status" id="share-status" role="status" aria-live="polite"></p>
</div>
</div>
${tryAnother()}
</div>`;
  return layout({
    title: 'Replay · repolapse',
    description: 'Replay the history of a GitHub repository as a pixel-art mine or a city.',
    path: '/r/',
    base,
    apiBase,
    bodyClass: 'story-page',
    body,
    scripts: '<script type="module" src="/assets/instant-repo.js"></script>',
    robots: 'noindex',
  });
}

// ---------------------------------------------------------------- 404

/** The page GitHub Pages serves for an unknown address. Links are root-relative. */
export function renderNotFound({ base = DEFAULT_BASE_URL } = {}) {
  return layout({
    title: 'Page not found · repolapse',
    description: 'This page does not exist.',
    path: '/404.html',
    base,
    robots: 'noindex',
    bodyClass: 'not-found',
    body: `<div class="wrap pending">
<h1 class="story-title">Page not found</h1>
<p class="lead">There is nothing at this address. Head back to the <a href="/">home page</a> or browse the <a href="/#gallery">gallery</a>.</p>
<p class="hero-actions"><a class="btn btn-primary" href="/">Home</a> <a class="btn" href="/#gallery">Gallery</a></p>
</div>`,
  });
}
