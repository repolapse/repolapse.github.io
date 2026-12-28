// Talks to the replay service: starts a job, polls it, goes to the replay.
//
// Two backends speak the same small protocol:
//   - the cloud API (<body data-api-base="https://...">), used by the published site;
//   - the local generator (server.mjs, <body data-live="true">), same origin, no data-api-base.
// Used by the home page, the instant-play page (/r/) and the page of a repository that is
// not generated yet on the local generator.

import { parseRepo } from './validate.mjs';

const STEP_TEXT = {
  queued: 'Queued…',
  checking: 'Checking the repository…',
  cloning: 'Cloning repository…',
  analyzing: 'Exporting git history…',
  rendering: 'Building arcade page…',
  uploading: 'Uploading replay…',
  publishing: 'Publishing share page…',
  // the local generator
  exporting: 'Cloning the repository and reading its history…',
  building_arcade: 'Building the arcade page…',
  done: 'Done. Opening the replay…',
};
const STEP_PERCENT = { queued: 6, checking: 12, cloning: 28, analyzing: 50, rendering: 68, uploading: 84, publishing: 94, done: 100 };

const GIVE_UP_MS = 5 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ReplayError extends Error {}

/** Where the replay service lives: '' (same origin) or an absolute address without a trailing slash. */
export function apiBaseOf() {
  const body = document.body;
  return (body.dataset.apiBase || '').replace(/\/+$/, '');
}

export function isLocal() {
  return document.body.dataset.live === 'true';
}

/** The page of a repository on this site, lowercase as the service writes it. */
export function repoPath(owner, repo) {
  return `/r/${owner.toLowerCase()}/${repo.toLowerCase()}/`;
}

function friendly(status, data, local) {
  const text = typeof data.error === 'string' ? data.error : '';
  if (status === 400) return text || 'That does not look like a GitHub repository (owner/repo).';
  if (status === 403) return text || 'This repository is not available.';
  if (status === 429) return text || 'You have reached the limit of replays for now. Try again later.';
  if (status === 503) return 'Online replay is temporarily paused. Please try again later.';
  if (status === 404 || status === 405) {
    return local
      ? 'Replaying a new repository needs the local generator. Run "npm start" in repolapse-site and open http://127.0.0.1:4173/.'
      : 'The replay service is not available right now. Please try again later.';
  }
  return text || `The replay service answered ${status}. Please try again.`;
}

/**
 * Generate (or fetch from cache) the replay of `input`.
 * Resolves with { owner, repo, url?, shareReady } once the replay can be watched.
 * `onStep(step, elapsedMs)` is called while the job runs.
 */
export async function replay(input, { onStep = () => {}, force = false, showInRecent = false } = {}) {
  const parsed = parseRepo(input);
  if (parsed.error) throw new ReplayError(parsed.error);
  const base = apiBaseOf();
  const local = isLocal();

  const body = { repo: parsed.fullName, force };
  if (!local) body.showInRecent = showInRecent === true;
  let res;
  try {
    res = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ReplayError(local
      ? 'Could not reach the local generator. Start it with "npm start" in repolapse-site, then reload this page.'
      : 'Could not reach the replay service. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ReplayError(friendly(res.status, data, local));
  const result = (d) => ({
    owner: d.owner || parsed.owner, repo: d.repo || parsed.repo, url: d.url, shareReady: d.shareReady === true,
  });
  if (data.replayReady === true || data.status === 'done') return result(data);

  const started = Date.now();
  onStep(data.step || data.status || 'queued', 0);
  let failures = 0;
  for (;;) {
    await sleep(1000);
    const elapsed = Date.now() - started;
    if (elapsed > GIVE_UP_MS) {
      throw new ReplayError('This is taking too long. The repository may be very large; try a smaller one.');
    }
    let job;
    try {
      const r = await fetch(`${base}/api/jobs/${encodeURIComponent(data.jobId)}`, { headers: { accept: 'application/json' } });
      job = await r.json();
      if (!r.ok) {
        if (r.status >= 500 && ++failures < 5) continue;
        throw new Error(job.error || 'bad answer');
      }
      failures = 0;
    } catch {
      if (++failures < 5) continue;
      throw new ReplayError('Lost contact with the replay service. Please try again.');
    }
    if (job.status === 'error') throw new ReplayError(job.error || 'The replay could not be made.');
    if (job.replayReady === true || job.status === 'done') return { ...result(job), owner: job.owner || parsed.owner, repo: job.repo || parsed.repo };
    onStep(job.step || job.status, elapsed);
  }
}

/** Does the static share page of this repository exist yet? (GitHub Pages publishes it a little later.) */
export async function sharePageExists(owner, repo) {
  try {
    const res = await fetch(`${repoPath(owner, repo)}?cb=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
    return res.status === 200;
  } catch {
    return false;
  }
}

/** Where to send the visitor once the replay is ready. */
export async function destinationOf(result) {
  if (isLocal() && result.url) return result.url;
  // The share page when GitHub Pages already serves it, else the instant-play page.
  if (await sharePageExists(result.owner, result.repo)) return repoPath(result.owner, result.repo);
  return `/r/?repo=${result.owner.toLowerCase()}/${result.repo.toLowerCase()}`;
}

/** Wire the status bar and error line of a page to a replay run. Returns a function to start it. */
export function bindStatus(root, { button, onStart, onReady } = {}) {
  const status = root.querySelector('#replay-status');
  const text = status.querySelector('.status-text');
  const barFill = status.querySelector('.bar span');
  const error = root.querySelector('#replay-error');
  let busy = false;
  return async function run(input, options = {}) {
    if (busy) return;
    busy = true;
    error.hidden = true;
    status.hidden = false;
    text.textContent = 'Starting…';
    if (barFill) barFill.style.width = '';
    if (button) button.disabled = true;
    if (onStart) onStart();
    try {
      const result = await replay(input, {
        ...options,
        onStep: (step, ms) => {
          const secs = Math.round(ms / 1000);
          text.textContent = (STEP_TEXT[step] || 'Working…') + (secs >= 3 ? ` ${secs}s` : '');
          if (barFill && STEP_PERCENT[step]) {
            status.classList.add('determinate');
            barFill.style.width = STEP_PERCENT[step] + '%';
          }
        },
      });
      text.textContent = STEP_TEXT.done;
      if (barFill) {
        status.classList.add('determinate');
        barFill.style.width = '100%';
      }
      if (onReady) await onReady(result);
      else location.href = await destinationOf(result);
    } catch (e) {
      status.hidden = true;
      status.classList.remove('determinate');
      error.textContent = e instanceof ReplayError ? e.message : 'Something went wrong. Please try again.';
      error.hidden = false;
      if (button) button.disabled = false;
      busy = false;
    }
  };
}
