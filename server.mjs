// Local prototype server. Zero dependencies.
//
//   node server.mjs [--port 4173]        (or PORT=4173 node server.mjs)
//
// Serves docs/ (the static site), and adds what a static host cannot do: replay any
// public GitHub repository on this machine by running bin/repolapse. Binds to
// 127.0.0.1 only.
//
// Everything that comes from a visitor is validated (lib/validate.mjs) before it
// reaches a file path or a child process, and child processes are started with
// execFile and an argument list, never through a shell.

import http from 'node:http';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, sep, extname, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { parseRepo, cloneUrl } from './lib/validate.mjs';
import { layout, renderHome, renderRepoPage, renderRepoPending } from './lib/render.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
const DIST = join(ROOT, 'docs');
const CACHE = join(ROOT, 'cache');
const TMP = join(ROOT, '.tmp');
const BIN = join(ROOT, 'bin', process.platform === 'win32' ? 'repolapse.exe' : 'repolapse');

const MAX_BODY = 4 * 1024;
const MAX_HISTORY_BYTES = 25 * 1024 * 1024;
const MAX_HISTORY_UNPACKED = 128 * 1024 * 1024;
const PROCESS_TIMEOUT_MS = 120_000;
const MAX_PARALLEL_JOBS = 2;
const JOB_KEEP_MS = 60 * 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  // The player decompresses .json.gz itself: it is served as an opaque file, with no
  // Content-Encoding, exactly as GitHub Pages does.
  '.gz': 'application/gzip',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

// ------------------------------------------------------------------ cache

export const keyDir = (owner, repo) => join(CACHE, owner.toLowerCase(), repo.toLowerCase());

function readMeta(owner, repo) {
  const dir = keyDir(owner, repo);
  try {
    if (!existsSync(join(dir, 'history.json.gz')) || !existsSync(join(dir, 'arcade.html'))) return null;
    return JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

const repoUrl = (owner, repo) => `/r/${owner.toLowerCase()}/${repo.toLowerCase()}/`;

function listRecent(limit = 20) {
  const out = [];
  if (!existsSync(CACHE)) return out;
  for (const owner of readdirSync(CACHE)) {
    let repos = [];
    try { repos = readdirSync(join(CACHE, owner)); } catch { continue; }
    for (const repo of repos) {
      const meta = readMeta(owner, repo);
      if (meta) out.push({ ...meta, url: repoUrl(meta.owner, meta.repo) });
    }
  }
  out.sort((a, b) => String(b.generatedAt).localeCompare(String(a.generatedAt)));
  return out.slice(0, limit);
}

// ------------------------------------------------------------------ jobs

const jobs = new Map(); // id -> job
const active = new Map(); // key -> job (running or queued)
const waiting = []; // jobs waiting for a free slot
let running = 0;

function publicJob(job) {
  const out = {
    jobId: job.id,
    status: job.status,
    step: job.status,
    owner: job.owner,
    repo: job.repo,
    elapsedMs: (job.endedAt || Date.now()) - job.createdAt,
  };
  if (job.status === 'error') out.error = job.error;
  if (job.status === 'done') {
    out.url = repoUrl(job.owner, job.repo);
    out.meta = job.meta;
  }
  return out;
}

function createJob({ owner, repo, fullName, key }) {
  const job = { id: randomUUID(), owner, repo, fullName, key, status: 'queued', createdAt: Date.now(), error: null, meta: null };
  jobs.set(job.id, job);
  active.set(key, job);
  waiting.push(job);
  pump();
  return job;
}

function pump() {
  while (running < MAX_PARALLEL_JOBS && waiting.length) {
    const job = waiting.shift();
    running++;
    execute(job)
      .catch((err) => {
        job.status = 'error';
        job.error = err instanceof JobError ? err.message : 'The replay could not be made.';
        if (!(err instanceof JobError)) console.error(`job ${job.fullName}:`, err);
      })
      .finally(() => {
        job.endedAt = Date.now();
        active.delete(job.key);
        running--;
        setTimeout(() => jobs.delete(job.id), JOB_KEEP_MS).unref();
        pump();
      });
  }
}

class JobError extends Error {}

function runProgram(args) {
  return new Promise((resolveRun, reject) => {
    execFile(BIN, args, {
      timeout: PROCESS_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      // A repository that asks for a password must fail, not wait for a terminal.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GCM_INTERACTIVE: 'never' },
    }, (err, stdout, stderr) => {
      if (!err) return resolveRun();
      if (err.killed || err.signal === 'SIGTERM') return reject(new JobError('This took too long (over two minutes). The repository may be very large; try a smaller one.'));
      reject(new JobError(friendlyError(String(stderr || err.message))));
    });
  });
}

function friendlyError(stderr) {
  const text = stderr.trim();
  if (/not found|could not read|authentication|terminal prompts disabled|403|404|does not exist/i.test(text)) {
    return 'That repository was not found, or it is not public.';
  }
  if (/timed? ?out|timeout/i.test(text)) return 'Cloning the repository timed out. Try again, or try a smaller repository.';
  if (/no commits|empty/i.test(text)) return 'That repository has no commits to replay.';
  const last = text.split('\n').filter(Boolean).pop() || 'unknown error';
  return `The program could not read this repository: ${last.slice(0, 200)}`;
}

/** Summary numbers from the history, which is JSON, gzip-compressed. */
export function summarizeHistory(gz) {
  let history;
  try {
    history = JSON.parse(gunzipSync(gz, { maxOutputLength: MAX_HISTORY_UNPACKED }).toString('utf8'));
  } catch {
    throw new JobError('The history that was written could not be read back.');
  }
  if (!history || history.format !== 'repolapse-history' || !Array.isArray(history.commits)) {
    throw new JobError('The history that was written is not in the expected format.');
  }
  if (!history.commits.length) throw new JobError('That repository has no commits to replay.');
  let first = '9999-99-99';
  let last = '0000-00-00';
  for (const c of history.commits) {
    if (typeof c.d !== 'string') continue;
    if (c.d < first) first = c.d;
    if (c.d > last) last = c.d;
  }
  return {
    name: history.source && typeof history.source.name === 'string' ? history.source.name : '',
    commits: history.commits.length,
    authors: Array.isArray(history.authors) ? history.authors.length : 0,
    files: Array.isArray(history.paths) ? history.paths.length : 0,
    first,
    last,
  };
}

async function execute(job) {
  const started = Date.now();
  if (!existsSync(BIN)) throw new JobError('The repolapse program (bin/repolapse) has not been built yet.');
  mkdirSync(TMP, { recursive: true });
  const stage = join(TMP, `job-${job.id}`);
  mkdirSync(stage, { recursive: true });
  try {
    const history = join(stage, 'history.json.gz');
    const arcade = join(stage, 'arcade.html');

    job.status = 'exporting';
    await runProgram(['export', '--clone-timeout', '60s', '-o', history, cloneUrl(job.owner, job.repo)]);
    if (!existsSync(history)) throw new JobError('The program did not write a history.');
    const bytes = statSync(history).size;
    if (bytes > MAX_HISTORY_BYTES) {
      throw new JobError(`This history is too large for a local replay (${(bytes / 1048576).toFixed(1)} MB, the limit is 25 MB).`);
    }
    const stats = summarizeHistory(readFileSync(history));

    job.status = 'building_arcade';
    await runProgram(['arcade', '-o', arcade, history]);
    if (!existsSync(arcade)) throw new JobError('The program did not write the arcade page.');

    const meta = {
      owner: job.owner,
      repo: job.repo,
      fullName: job.fullName,
      url: `https://github.com/${job.owner}/${job.repo}`,
      commits: stats.commits,
      authors: stats.authors,
      files: stats.files,
      first: stats.first,
      last: stats.last,
      bytes,
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
    };
    writeFileSync(join(stage, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');

    // The stage folder becomes the cache folder in one rename.
    const finalDir = keyDir(job.owner, job.repo);
    mkdirSync(dirname(finalDir), { recursive: true });
    rmSync(finalDir, { recursive: true, force: true });
    renameSync(stage, finalDir);
    job.meta = meta;
    job.status = 'done';
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// ------------------------------------------------------------------ http helpers

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...headers });
  res.end(body);
}

function sendJson(res, status, value) {
  send(res, status, JSON.stringify(value), { 'content-type': 'application/json; charset=utf-8' });
}

function sendHtml(res, status, html) {
  send(res, status, html, { 'content-type': MIME['.html'] });
}

function notFound(res) {
  sendHtml(res, 404, layout({
    title: 'Not found · repolapse',
    description: 'This page does not exist.',
    path: '/',
    robots: 'noindex',
    body: '<div class="wrap pending"><h1 class="story-title">Not found</h1><p class="lead">There is nothing at this address. <a href="/">Back to the home page</a>.</p></div>',
  }));
}

function sendFile(req, res, file, { immutable = false } = {}) {
  let st;
  try {
    st = statSync(file);
  } catch {
    return notFound(res);
  }
  if (!st.isFile()) return notFound(res);
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
    'content-length': st.size,
    'x-content-type-options': 'nosniff',
    'cache-control': immutable ? 'public, max-age=3600' : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Refuse requests that a web page of another origin could have sent (CSRF, DNS rebinding). */
function sameSite(req) {
  const port = req.socket.localPort;
  const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!allowedHosts.includes(String(req.headers.host || '').toLowerCase())) return false;
  const origin = req.headers.origin;
  if (origin && !allowedHosts.some((h) => origin === `http://${h}`)) return false;
  return true;
}

// ------------------------------------------------------------------ routes

async function handleApi(req, res, url, port) {
  const path = url.pathname;
  if (path === '/api/recent' && (req.method === 'GET' || req.method === 'HEAD')) {
    return sendJson(res, 200, { recent: listRecent() });
  }
  const jobMatch = /^\/api\/jobs\/([0-9a-f-]{36})$/.exec(path);
  if (jobMatch && req.method === 'GET') {
    const job = jobs.get(jobMatch[1]);
    return job ? sendJson(res, 200, publicJob(job)) : sendJson(res, 404, { error: 'Unknown job.' });
  }
  if (path === '/api/generate') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
    if (!sameSite(req)) return sendJson(res, 403, { error: 'Forbidden.' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
      return sendJson(res, 415, { error: 'Send JSON: {"repo": "owner/repo"}.' });
    }
    let payload;
    try {
      payload = JSON.parse(await readBody(req));
    } catch (err) {
      if (err.status === 413) return sendJson(res, 413, { error: 'The request is too large.' });
      return sendJson(res, 400, { error: 'The request is not valid JSON.' });
    }
    const parsed = parseRepo(payload && payload.repo);
    if (parsed.error) return sendJson(res, 400, { error: parsed.error });

    const { owner, repo, fullName, key } = parsed;
    const cached = readMeta(owner, repo);
    if (cached && !(payload && payload.force === true)) {
      return sendJson(res, 200, { status: 'done', cached: true, url: repoUrl(owner, repo), meta: cached });
    }
    const job = active.get(key) || createJob({ owner, repo, fullName, key });
    return sendJson(res, 202, publicJob(job));
  }
  return sendJson(res, 404, { error: 'Not found.' });
}

function handleRepoPage(req, res, url, port) {
  const m = /^\/r\/([^/]+)\/([^/]+)(\/?)$/.exec(url.pathname);
  if (!m) return notFound(res);
  let owner;
  let repo;
  try {
    owner = decodeURIComponent(m[1]);
    repo = decodeURIComponent(m[2]);
  } catch {
    return notFound(res);
  }
  const parsed = parseRepo(`${owner}/${repo}`);
  if (parsed.error || parsed.owner !== owner || (parsed.repo !== repo)) return notFound(res);
  if (!m[3]) {
    res.writeHead(301, { location: `/r/${m[1]}/${m[2]}/` + url.search });
    return res.end();
  }
  const origin = `http://${req.headers.host || `127.0.0.1:${port}`}`;
  const meta = readMeta(parsed.owner, parsed.repo);
  return sendHtml(res, 200, meta
    ? renderRepoPage({ meta, origin })
    : renderRepoPending({ owner: parsed.owner, repo: parsed.repo, origin }));
}

function handleCacheFile(req, res, url) {
  const m = /^\/cache\/([^/]+)\/([^/]+)\/(history\.json\.gz|arcade\.html)$/.exec(url.pathname);
  if (!m) return notFound(res);
  let owner;
  let repo;
  try {
    owner = decodeURIComponent(m[1]);
    repo = decodeURIComponent(m[2]);
  } catch {
    return notFound(res);
  }
  const parsed = parseRepo(`${owner}/${repo}`);
  if (parsed.error) return notFound(res);
  return sendFile(req, res, join(keyDir(parsed.owner, parsed.repo), m[3]));
}

// The home page of the local generator: the same page as the static one, but with the
// working "Replay a repo" form and the recent strip.
function handleHome(req, res) {
  let entries;
  try {
    entries = JSON.parse(readFileSync(join(DIST, 'data', 'index.json'), 'utf8')).entries;
  } catch {
    return null;
  }
  if (!Array.isArray(entries) || !entries.length) return null;
  return sendHtml(res, 200, renderHome({ entries, live: true }));
}

function handleStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return notFound(res);
  }
  if (pathname.includes('\0')) return notFound(res);
  let file = resolve(DIST, '.' + pathname);
  if (file !== DIST && !file.startsWith(DIST + sep)) return notFound(res);
  let st = null;
  try { st = statSync(file); } catch { /* not there */ }
  if (st && st.isDirectory()) {
    if (!pathname.endsWith('/')) {
      res.writeHead(301, { location: pathname + '/' + url.search });
      return res.end();
    }
    file = join(file, 'index.html');
  }
  return sendFile(req, res, file);
}

export function createApp(port) {
  return http.createServer(async (req, res) => {
    try {
      if (!['GET', 'HEAD', 'POST'].includes(req.method)) return send(res, 405, 'Method not allowed', { allow: 'GET, HEAD, POST' });
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url, port);
      if (req.method === 'POST') return send(res, 405, 'Method not allowed', { allow: 'GET, HEAD' });
      if (url.pathname.startsWith('/r/') && url.pathname !== '/r/') return handleRepoPage(req, res, url, port);
      if (url.pathname.startsWith('/cache/')) return handleCacheFile(req, res, url);
      if (!existsSync(DIST)) {
        return send(res, 503, 'docs/ does not exist yet. Run "npm run build" first.\n', { 'content-type': 'text/plain; charset=utf-8' });
      }
      if (url.pathname === '/' || url.pathname === '/index.html') {
        if (handleHome(req, res) !== null) return;
      }
      return handleStatic(req, res, url);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Internal error.' });
      else res.destroy();
    }
  });
}

// ------------------------------------------------------------------ main

function portFromArgs() {
  const i = process.argv.indexOf('--port');
  const raw = i >= 0 ? process.argv[i + 1] : process.env.PORT;
  const port = raw === undefined ? 4173 : Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`Invalid port: ${raw}`);
    process.exit(1);
  }
  return port;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = portFromArgs();
  const server = createApp(port);
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try --port ${port + 1}.` : err.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`repolapse site: http://127.0.0.1:${server.address().port}/`);
    if (!existsSync(DIST)) console.log('docs/ is missing: run "npm run build" first.');
    if (!existsSync(BIN)) console.log('bin/repolapse is missing: replaying a repo will not work until it is built.');
  });
}
