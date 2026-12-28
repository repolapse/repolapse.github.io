// Talks to the local generator (server.mjs): starts a job, polls it, goes to the replay.
// Used by the home page and by the page of a repository that is not generated yet.

import { parseRepo } from './validate.mjs';

const STEP_TEXT = {
  queued: 'Waiting for a free slot…',
  exporting: 'Cloning the repository and reading its history…',
  building_arcade: 'Building the arcade page…',
  done: 'Done. Opening the replay…',
};

const GIVE_UP_MS = 5 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ReplayError extends Error {}

/**
 * Generate (or fetch from cache) the replay of `input` and resolve with the page address.
 * `onStep(step, elapsedMs)` is called while the job runs.
 */
export async function replay(input, { onStep = () => {}, force = false } = {}) {
  const parsed = parseRepo(input);
  if (parsed.error) throw new ReplayError(parsed.error);

  let res;
  try {
    res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ repo: parsed.fullName, force }),
    });
  } catch {
    throw new ReplayError('Could not reach the local generator. Start it with "npm start" in repolapse-site, then reload this page.');
  }
  if (res.status === 404 || res.status === 405) {
    throw new ReplayError('Replaying a new repository needs the local generator. Run "npm start" in repolapse-site and open http://127.0.0.1:4173/.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ReplayError(data.error || `The generator answered ${res.status}.`);
  if (data.status === 'done') return data.url;

  const started = Date.now();
  onStep(data.step || 'queued', 0);
  for (;;) {
    await sleep(900);
    const elapsed = Date.now() - started;
    if (elapsed > GIVE_UP_MS) {
      throw new ReplayError('This is taking too long. The repository may be very large; try a smaller one.');
    }
    let job;
    try {
      const r = await fetch(`/api/jobs/${encodeURIComponent(data.jobId)}`);
      job = await r.json();
      if (!r.ok) throw new Error(job.error || 'bad answer');
    } catch {
      throw new ReplayError('Lost contact with the local generator.');
    }
    if (job.status === 'error') throw new ReplayError(job.error || 'The replay could not be made.');
    if (job.status === 'done') return job.url;
    onStep(job.status, elapsed);
  }
}

/** Wire the status bar and error line of a page to a replay run. Returns a function to start it. */
export function bindStatus(root, { button, onStart } = {}) {
  const status = root.querySelector('#replay-status');
  const text = status.querySelector('.status-text');
  const error = root.querySelector('#replay-error');
  let busy = false;
  return async function run(input, options = {}) {
    if (busy) return;
    busy = true;
    error.hidden = true;
    status.hidden = false;
    text.textContent = 'Starting…';
    if (button) button.disabled = true;
    if (onStart) onStart();
    try {
      const url = await replay(input, {
        ...options,
        onStep: (step, ms) => {
          const secs = Math.round(ms / 1000);
          text.textContent = (STEP_TEXT[step] || 'Working…') + (secs >= 3 ? ` ${secs}s` : '');
        },
      });
      text.textContent = STEP_TEXT.done;
      location.href = url;
    } catch (e) {
      status.hidden = true;
      error.textContent = e instanceof ReplayError ? e.message : 'Something went wrong. Please try again.';
      error.hidden = false;
      if (button) button.disabled = false;
      busy = false;
    }
  };
}
