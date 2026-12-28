// Home page: the command Copy button, the local generator (only when served by server.mjs),
// and the gallery filter and sort.

import { parseRepo } from './validate.mjs';
import { bindStatus } from './replay-client.js';

// ---- Run it locally: copy the command (works on static hosting too)
const copyButton = document.getElementById('cli-copy');
if (copyButton) {
  const cmd = document.getElementById('cli-cmd');
  const status = document.getElementById('cli-status');
  copyButton.addEventListener('click', async () => {
    const text = cmd.textContent.trim();
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      try { ok = document.execCommand('copy'); } catch { /* no clipboard */ }
      area.remove();
    }
    copyButton.textContent = ok ? 'Copied ✓' : 'Press Ctrl+C';
    status.textContent = ok ? 'Command copied' : '';
    setTimeout(() => { copyButton.textContent = 'Copy'; }, 2000);
  });
}

// ---- The local generator (only when server.mjs serves the page: <body data-live="true">)
if (document.body.dataset.live === 'true') await initLive();

async function initLive() {
  const { parseRepo } = await import('./validate.mjs');
  const { bindStatus } = await import('./replay-client.js');
  const form = document.getElementById('replay-form');
  const input = document.getElementById('repo-input');
  const root = document.getElementById('replay');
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
    run(parsed.fullName);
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

  // Recently replayed
  try {
    const res = await fetch('/api/recent', { headers: { accept: 'application/json' } });
    if (!res.ok) return;
    const data = await res.json();
    const items = Array.isArray(data.recent) ? data.recent : [];
    if (!items.length) return;
    const list = document.getElementById('recent-list');
    for (const m of items) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = m.url;
      const name = document.createElement('strong');
      name.textContent = m.fullName;
      const meta = document.createElement('span');
      meta.textContent = `${Number(m.commits).toLocaleString('en-US')} commits`;
      a.append(name, meta);
      li.append(a);
      list.append(li);
    }
    document.getElementById('recent').hidden = false;
  } catch {
    /* no strip */
  }
}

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
