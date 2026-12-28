// The instant-play page: /r/?repo=owner/repo
//
// A replay is playable from the CDN as soon as it is uploaded, a little before GitHub Pages
// publishes the repository's own share page (/r/<owner>/<repo>/). This page reads the replay's
// meta.json from the CDN, fills in the same stage and controls as a share page, starts story.js,
// and turns the Share buttons on once the share page exists.

import { parseRepo } from './validate.mjs';
import { ReplayError, bindStatus, repoPath, sharePageExists } from './replay-client.js';

const $ = (id) => document.getElementById(id);
const cfgEl = $('stage-config');
const cfg = JSON.parse(cfgEl.textContent);
const apiBase = String(cfg.apiBase || '').replace(/\/+$/, '');

const raw = new URLSearchParams(location.search).get('repo');
const parsed = parseRepo(raw || '');

const POLL_MS = 4000;
const POLL_LIMIT_MS = 90 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (n) => Number(n).toLocaleString('en-US');

function showError(message) {
  $('shell-loading').hidden = true;
  $('shell-title').textContent = 'Replay not available';
  const e = $('shell-error');
  e.textContent = message;
  e.hidden = false;
}

function years(meta) {
  const a = String(meta.first || '').slice(0, 4);
  const b = String(meta.last || '').slice(0, 4);
  return !a ? '' : a === b || !b ? a : `${a}–${b}`;
}

function pill(value, label) {
  const li = document.createElement('li');
  const strong = document.createElement('strong');
  strong.textContent = value;
  li.append(strong, ' ' + label);
  return li;
}

/** The replay's meta.json, or null when it has not been generated. Throws when it cannot be read. */
async function fetchMeta(o, r) {
  let res;
  try {
    res = await fetch(`${apiBase}/r/${o}/${r}/meta.json`, { cache: 'no-cache' });
  } catch {
    throw new Error('Could not reach the replay service. Check your connection and try again.');
  }
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`The replay service answered ${res.status}. Please try again.`);
  try {
    return await res.json();
  } catch {
    throw new Error('The replay data could not be read.');
  }
}

// ---- share buttons: off until the share page is published
const shareBar = document.querySelector('.share');
const copy = $('copy-link');
const shareLinks = [...document.querySelectorAll('[data-share]')];
const shareStatus = $('share-status');

function setShare(ready, text) {
  copy.disabled = !ready;
  for (const a of shareLinks) {
    a.classList.toggle('is-disabled', !ready);
    if (ready) a.removeAttribute('aria-disabled');
    else a.setAttribute('aria-disabled', 'true');
  }
  shareBar.classList.toggle('is-pending', !ready);
  shareStatus.textContent = text;
}

// Links that are not ready must not open anything (story.js still keeps their href current).
shareBar.addEventListener('click', (ev) => {
  const a = ev.target.closest && ev.target.closest('[data-share]');
  if (a && a.getAttribute('aria-disabled') === 'true') ev.preventDefault();
}, true);

async function watchSharePage(o, r) {
  setShare(false, 'Preparing your shareable link (~30 s)…');
  const started = Date.now();
  for (;;) {
    if (await sharePageExists(o, r)) {
      setShare(true, 'Share link ready');
      return;
    }
    if (Date.now() - started > POLL_LIMIT_MS) {
      setShare(false, 'The share link is taking longer than usual. Reload this page in a minute.');
      return;
    }
    await sleep(POLL_MS);
  }
}

// ---- fill in and start
async function show(o, r, meta) {
  const info = meta.meta || {};
  const full = typeof meta.fullName === 'string' && meta.fullName.toLowerCase() === `${o}/${r}` ? meta.fullName : `${o}/${r}`;
  const dir = `${apiBase}/r/${o}/${r}`;
  cfg.title = full;
  cfg.arcade = `${dir}/arcade.html`;
  cfg.src = `${dir}/history.json.gz`;
  cfg.sharePath = repoPath(o, r);
  cfgEl.textContent = JSON.stringify(cfg);

  document.title = `${full}: history replayed · repolapse`;
  $('shell-title').textContent = full;
  $('frame').title = full;
  $('standalone').href = cfg.arcade;
  const pills = $('shell-pills');
  pills.textContent = '';
  if (info.commits != null) pills.append(pill(num(info.commits), 'commits'));
  if (info.authors != null) pills.append(pill(num(info.authors), 'authors'));
  if (info.files != null) pills.append(pill(num(info.files), 'files'));
  if (years(info)) pills.append(pill(years(info), ''));
  $('shell-summary').textContent = info.commits == null ? `${full}, replayed as a pixel-art mine or a city.`
    : `${full}: ${num(info.commits)} commits by ${num(info.authors)} authors${years(info) ? ', ' + years(info) : ''}, replayed as a pixel-art mine or a city.`;
  const repoLink = $('shell-repo');
  repoLink.href = `https://github.com/${full}`;
  repoLink.textContent = `github.com/${full}`;

  $('shell-loading').hidden = true;
  $('shell-missing').hidden = true;
  $('shell-error').hidden = true;
  $('shell-live').hidden = false;

  const script = document.createElement('script');
  script.src = '/assets/story.js';
  document.body.append(script);
  watchSharePage(o, r);
}

async function main() {
  if (!raw) {
    location.replace('/#replay');
    return;
  }
  if (parsed.error) {
    showError(parsed.error);
    return;
  }
  const o = parsed.owner.toLowerCase();
  const r = parsed.repo.toLowerCase();
  if (!apiBase) {
    // No cloud service (the local generator): its own page is the one to open.
    location.replace(repoPath(o, r));
    return;
  }
  document.title = `${parsed.fullName} · repolapse`;
  $('shell-title').textContent = parsed.fullName;

  let meta;
  try {
    meta = await fetchMeta(o, r);
  } catch (e) {
    showError(e.message);
    return;
  }
  if (meta) {
    await show(o, r, meta);
    return;
  }

  // Not generated yet: offer to make it right here.
  $('shell-loading').hidden = true;
  $('shell-missing-text').textContent = `${parsed.fullName} has not been replayed yet. Make its replay now: it usually takes under a minute.`;
  const missing = $('shell-missing');
  missing.hidden = false;
  const button = $('shell-generate');
  const run = bindStatus(missing, {
    button,
    // The replay is uploaded: read its meta.json (the CDN may need a moment) and play it.
    onReady: async () => {
      let found = null;
      for (let i = 0; i < 6 && !found; i++) {
        found = await fetchMeta(o, r).catch(() => null);
        if (!found) await sleep(1500);
      }
      if (!found) throw new ReplayError('The replay is ready but could not be loaded yet. Reload this page in a moment.');
      await show(o, r, found);
    },
  });
  button.addEventListener('click', () => run(parsed.fullName));
}

main();
