// Home page: the "Replay a repo" form, the recent strip, and the gallery filter and sort.
// The form talks to the cloud API on the published site and to the local generator under
// "npm start" (see replay-client.js).

import { parseRepo } from './validate.mjs';
import { apiBaseOf, bindStatus, isLocal, repoPath } from './replay-client.js';

function initReplay() {
  const form = document.getElementById('replay-form');
  const input = document.getElementById('repo-input');
  const root = document.getElementById('replay');
  if (!form || !input || !root) return;
  const showRecent = document.getElementById('show-recent');
  const run = bindStatus(root, { button: document.getElementById('replay-go') });
  const errorLine = document.getElementById('replay-error');

  function start(value) {
    const parsed = parseRepo(value);
    if (parsed.error) {
      errorLine.textContent = parsed.error;
      errorLine.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    input.removeAttribute('aria-invalid');
    input.value = parsed.fullName;
    run(parsed.fullName, { showInRecent: !!(showRecent && showRecent.checked) });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    start(input.value);
  });
  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    errorLine.hidden = true;
  });
  for (const chip of root.querySelectorAll('.chip')) {
    chip.addEventListener('click', () => {
      input.value = chip.dataset.repo;
      start(chip.dataset.repo);
    });
  }
  loadRecent();
}

// Recent creations: hidden when empty or when the service cannot be reached.
async function loadRecent() {
  try {
    const res = await fetch(`${apiBaseOf()}/api/recent`, { headers: { accept: 'application/json' } });
    if (!res.ok) return;
    const data = await res.json();
    const items = Array.isArray(data.recent) ? data.recent : [];
    if (!items.length) return;
    const list = document.getElementById('recent-list');
    for (const m of items.slice(0, 20)) {
      const full = m.fullName || `${m.owner}/${m.repo}`;
      const commits = m.commits ?? (m.meta && m.meta.commits);
      let href = m.url;
      if (!isLocal() || !href) {
        const parsed = parseRepo(full);
        if (parsed.error) continue;
        // The share page appears on GitHub Pages a little after the replay itself.
        href = m.shareReady === false ? `/r/?repo=${parsed.key}` : repoPath(parsed.owner, parsed.repo);
      }
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = href;
      const name = document.createElement('strong');
      name.textContent = full;
      const meta = document.createElement('span');
      meta.textContent = commits == null ? '' : `${Number(commits).toLocaleString('en-US')} commits`;
      a.append(name, meta);
      li.append(a);
      list.append(li);
    }
    if (list.children.length) document.getElementById('recent').hidden = false;
  } catch {
    /* no strip */
  }
}

initReplay();

// ---- Gallery: search and sort over the cards that are already in the page
const grid = document.getElementById('grid');
const filter = document.getElementById('filter');
const sort = document.getElementById('sort');
const count = document.getElementById('count');
const empty = document.getElementById('empty');
const items = [...grid.children];
const total = items.length;

const by = {
  featured: (a, b) => a.dataset.index - b.dataset.index,
  commits: (a, b) => b.dataset.commits - a.dataset.commits,
  authors: (a, b) => b.dataset.authors - a.dataset.authors,
  newest: (a, b) => b.dataset.last.localeCompare(a.dataset.last),
  oldest: (a, b) => a.dataset.first.localeCompare(b.dataset.first),
};

function update() {
  const q = filter.value.trim().toLowerCase();
  const shown = items.filter((li) => !q || li.dataset.text.includes(q));
  shown.sort(by[sort.value] || by.featured);
  for (const li of items) li.hidden = !shown.includes(li);
  for (const li of shown) grid.append(li);
  count.textContent = `${shown.length} of ${total} stories`;
  empty.hidden = shown.length > 0;
  const url = new URL(location.href);
  q ? url.searchParams.set('q', q) : url.searchParams.delete('q');
  sort.value !== 'featured' ? url.searchParams.set('sort', sort.value) : url.searchParams.delete('sort');
  history.replaceState(null, '', url);
}

const initial = new URLSearchParams(location.search);
if (initial.get('q')) filter.value = initial.get('q').slice(0, 100);
if (by[initial.get('sort')]) sort.value = initial.get('sort');
filter.addEventListener('input', update);
sort.addEventListener('change', update);
if (filter.value || sort.value !== 'featured') update();
