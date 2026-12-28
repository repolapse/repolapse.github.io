import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRepo, cloneUrl } from '../lib/validate.mjs';
import { esc, jsonForScript, absolute, socialTags } from '../lib/html.mjs';
import { renderStory, renderHome, renderRepoPage, renderRepoPending, renderRepoShell, renderNotFound, slugOf } from '../lib/render.mjs';

const ok = (input, owner, repo) => {
  const r = parseRepo(input);
  assert.equal(r.error, undefined, `${input} should be valid: ${r.error}`);
  assert.equal(r.owner, owner);
  assert.equal(r.repo, repo);
  assert.equal(r.fullName, `${owner}/${repo}`);
};
const bad = (input) => {
  const r = parseRepo(input);
  assert.ok(r.error, `${JSON.stringify(input)} should be refused`);
  assert.equal(r.owner, undefined);
};

test('accepts owner/repo', () => {
  ok('pallets/flask', 'pallets', 'flask');
  ok('  tiangolo/fastapi  ', 'tiangolo', 'fastapi');
  ok('jqlang/jq', 'jqlang', 'jq');
  ok('a/b', 'a', 'b');
  ok('vercel/next.js', 'vercel', 'next.js');
  ok('some-org/my_repo-2.0', 'some-org', 'my_repo-2.0');
  ok('octocat/.github', 'octocat', '.github');
});

test('accepts GitHub URLs in the usual shapes', () => {
  ok('https://github.com/ctaverna/repolapse', 'ctaverna', 'repolapse');
  ok('https://github.com/ctaverna/repolapse.git', 'ctaverna', 'repolapse');
  ok('https://github.com/ctaverna/repolapse/', 'ctaverna', 'repolapse');
  ok('https://github.com/ctaverna/repolapse/tree/main/web', 'ctaverna', 'repolapse');
  ok('https://github.com/ctaverna/repolapse?tab=readme#top', 'ctaverna', 'repolapse');
  ok('github.com/ctaverna/repolapse', 'ctaverna', 'repolapse');
  ok('https://www.github.com/ctaverna/repolapse', 'ctaverna', 'repolapse');
  ok('HTTPS://GitHub.com/CTaverna/Repolapse', 'CTaverna', 'Repolapse');
});

test('the key ignores case, the name keeps it', () => {
  const r = parseRepo('Pallets/Flask');
  assert.equal(r.key, 'pallets/flask');
  assert.equal(r.fullName, 'Pallets/Flask');
});

test('refuses empty and non-string input', () => {
  for (const v of ['', '   ', '/', 'flask', 'owner/', '/repo', null, undefined, 42, {}, [], ['a/b']]) bad(v);
});

test('refuses path traversal and dot names', () => {
  for (const v of ['../etc/passwd', '../../x', 'a/..', 'a/.', '..', './a', 'a/b/../../c', '.../repo', 'a/..%2f', '%2e%2e/x']) bad(v);
});

test('refuses option injection and a leading dash', () => {
  for (const v of ['--upload-pack=touch /tmp/x', '--upload-pack=x/y', '-u/repo', 'owner/-repo', 'owner/--help', 'ext::sh -c id/x']) bad(v);
});

test('refuses shell and URL metacharacters', () => {
  for (const v of ['a/b;ls', 'a/b && id', 'a/b|id', 'a/$(id)', 'a/`id`', 'a/b\nc', 'a/b\0', 'a b/c', 'a/b c', 'a/<b>', 'a/b"c', "a/b'c", 'a/b\\c', 'user@host/x', 'a/b%20c', 'a/b*']) bad(v);
});

test('refuses other hosts and schemes', () => {
  for (const v of [
    'https://evil.com/a/b', 'http://evil.com/a/b', 'https://gitlab.com/a/b', 'gitlab.com/a/b', 'git@github.com:a/b.git',
    'ssh://github.com/a/b', 'file:///etc/passwd', 'ftp://github.com/a/b', 'https://github.com.evil.com/a/b',
    'https://evil.com/github.com/a/b', 'https://user:pw@github.com/a/b', '//github.com/a/b', 'javascript:alert(1)',
  ]) bad(v);
});

test('refuses names GitHub does not allow', () => {
  bad('-a/b');
  bad('a_b/c');
  bad('a.b/c');
  bad(`${'a'.repeat(40)}/repo`);
  bad(`owner/${'r'.repeat(101)}`);
  bad('x'.repeat(400));
  bad('https://github.com/' + 'a'.repeat(300) + '/b');
  bad('owner/repo/extra/path');
  ok('a'.repeat(39) + '/' + 'r'.repeat(100), 'a'.repeat(39), 'r'.repeat(100));
});

test('clone address is built only from validated parts', () => {
  const r = parseRepo('https://github.com/pallets/flask.git');
  assert.equal(cloneUrl(r.owner, r.repo), 'https://github.com/pallets/flask.git');
});

test('esc escapes the five HTML characters', () => {
  assert.equal(esc(`<a href="x" onclick='y'>&</a>`), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(12), '12');
});

test('jsonForScript cannot close a script block', () => {
  const out = jsonForScript({ t: '</script><script>alert(1)</script>&' });
  assert.ok(!out.includes('<'));
  assert.ok(!out.includes('>'));
  assert.deepEqual(JSON.parse(out), { t: '</script><script>alert(1)</script>&' });
});

test('absolute joins a base and a path', () => {
  assert.equal(absolute('https://repolapse.github.io/', '/s/a/'), 'https://repolapse.github.io/s/a/');
  assert.equal(absolute('https://x.io', 'thumbs/a.jpg'), 'https://x.io/thumbs/a.jpg');
});

test('socialTags renders Open Graph and Twitter tags, escaped', () => {
  const html = socialTags({
    title: 'Redis "2009" <b>', description: 'A & B', path: '/s/redis/', image: '/thumbs/redis.jpg', base: 'https://repolapse.github.io',
  });
  assert.match(html, /<meta property="og:title" content="Redis &quot;2009&quot; &lt;b&gt;">/);
  assert.match(html, /<meta property="og:description" content="A &amp; B">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/repolapse\.github\.io\/s\/redis\/">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/repolapse\.github\.io\/thumbs\/redis\.jpg">/);
  assert.match(html, /<meta property="og:type" content="website">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/repolapse\.github\.io\/s\/redis\/">/);
});

const entry = {
  file: 'evil-2020.json.gz', name: 'Evil <script>alert(1)</script> story', url: 'https://github.com/o/r', anonymized: false,
  commits: 1234, authors: 5, files: 60, first: '2019-01-01', last: '2020-12-31',
  summary: 'Summary with "quotes" & <tags>.', watch: 'Watch <this>', style: 'petri', scenery: 'life,motion', duration: 30,
};

test('story page: own title, OG tags, escaped content, root-relative links', () => {
  const html = renderStory({ entry, prev: entry, next: entry, total: 16, base: 'https://example.test' });
  assert.match(html, /<title>Evil &lt;script&gt;alert\(1\)&lt;\/script&gt; story · repolapse<\/title>/);
  assert.match(html, /og:image" content="https:\/\/example\.test\/thumbs\/evil-2020\.jpg"/);
  assert.match(html, /og:url" content="https:\/\/example\.test\/s\/evil-2020\/"/);
  assert.match(html, /twitter:card" content="summary_large_image"/);
  assert.ok(!html.includes('<script>alert(1)'));
  assert.match(html, /href="\/#gallery"/);
  assert.match(html, /href="\/#replay"/);
  assert.match(html, /Watch for/);
  const cfg = JSON.parse(/<script type="application\/json" id="stage-config">(.*?)<\/script>/s.exec(html)[1]);
  assert.equal(cfg.arcade, '/arcade/evil-2020.html');
  assert.equal(cfg.src, '/data/evil-2020.json.gz');
  assert.equal(cfg.terminalStyle, 'petri');
  assert.match(html, />Arcade<\/button>/);
  assert.match(html, /data-mode="terminal"[^>]*>Terminal<\/button>/);
  assert.ok(!html.includes('id="fullscreen"') && !html.includes('id="autonext"'));
  assert.equal(cfg.nextStory.url, '/s/evil-2020/');
  assert.equal(cfg.nextStory.thumb, '/thumbs/evil-2020.jpg');
  assert.match(html, /id="upnext"[^>]*hidden/);
  assert.match(html, /UP NEXT/);
  assert.match(html, /id="upnext-go"[^>]*>Watch next →/);
  assert.match(html, /id="upnext-replay"/);
  assert.match(html, /aria-label="Close"/);
  assert.match(html, /linkedin\.com\/feed\/\?shareActive=true&amp;text=/);
  assert.ok(!html.includes('share-offsite'));
});

test('home page: nav, replay module, one card per story', () => {
  const html = renderHome({ entries: [entry, { ...entry, file: 'b.json.gz' }], base: 'https://example.test', live: true });
  assert.match(html, /Replay a repo/);
  assert.match(html, /Enter any public GitHub repository \(<code>owner\/repo<\/code>\)/);
  assert.equal((html.match(/class="card"/g) || []).length, 2);
  for (const r of ['pallets/flask', 'tiangolo/fastapi', 'jqlang/jq', 'ctaverna/repolapse']) assert.ok(html.includes(`data-repo="${r}"`));
  assert.match(html, /data-live="true"/);
  assert.match(html, /id="replay-form"/);
  assert.match(html, /id="recent"/);
  assert.match(html, /href="https:\/\/github\.com\/ctaverna\/repolapse"/);
  assert.match(html, /href="https:\/\/ctaverna\.github\.io\/projects\/repolapse\/"/);
});

test('static home page: live form on the cloud API, options, recent strip, one-line CLI tip', () => {
  const html = renderHome({ entries: [entry], base: 'https://example.test', apiBase: 'https://cdn.example.test' });
  assert.doesNotMatch(html, /Coming soon/);
  assert.match(html, /<body class="home" data-api-base="https:\/\/cdn\.example\.test">/);
  assert.doesNotMatch(html, /data-live/);
  assert.match(html, /id="replay-form"/);
  assert.doesNotMatch(html, /<input id="repo-input"[^>]* disabled/);
  assert.match(html, /id="replay-go"/);
  for (const r of ['pallets/flask', 'tiangolo/fastapi', 'jqlang/jq', 'ctaverna/repolapse']) assert.ok(html.includes(`data-repo="${r}"`));
  assert.match(html, /id="show-recent"/);
  assert.match(html, /Show in recent creations/);
  assert.match(html, /public repos with 10\+ stars/);
  assert.match(html, /id="recent"[^>]*hidden/);
  assert.match(html, /Recent creations/);
  assert.match(html, /Or run locally: <code id="cli-cmd">repolapse arcade https:\/\/github\.com\/owner\/repo<\/code>/);
  assert.match(html, /href="https:\/\/github\.com\/ctaverna\/repolapse#install"/);
});

test('local home page: same-origin API, no cloud options', () => {
  const html = renderHome({ entries: [entry], live: true });
  assert.match(html, /data-live="true"/);
  assert.doesNotMatch(html, /data-api-base/);
  assert.doesNotMatch(html, /id="show-recent"/);
  assert.match(html, /Recently replayed on this Mac/);
});

test('home.js and replay-client.js take the API address from the page', async () => {
  const { readFileSync } = await import('node:fs');
  const home = readFileSync(new URL('../src/assets/home.js', import.meta.url), 'utf8');
  const client = readFileSync(new URL('../src/assets/replay-client.js', import.meta.url), 'utf8');
  assert.doesNotMatch(home, /https?:\/\/d3fvrhzepx09lq/);
  assert.doesNotMatch(client, /https?:\/\/d3fvrhzepx09lq/);
  assert.match(client, /dataset\.apiBase/);
  assert.match(client, /showInRecent/);
  assert.match(home, /\/api\/recent/);
});

test('instant-play shell: stage, controls, share bar, no repository baked in', () => {
  const html = renderRepoShell({ base: 'https://example.test', apiBase: 'https://cdn.example.test' });
  assert.match(html, /data-api-base="https:\/\/cdn\.example\.test"/);
  assert.match(html, /noindex/);
  assert.match(html, /<script type="module" src="\/assets\/instant-repo\.js">/);
  assert.match(html, /data-mode="arcade"[^>]*aria-pressed="true"/);
  assert.match(html, /data-mode="terminal"/);
  assert.match(html, /id="view-group"/);
  assert.match(html, /id="standalone"/);
  assert.match(html, /id="upnext"[^>]*hidden/);
  assert.match(html, /id="copy-link"/);
  assert.equal((html.match(/data-share="/g) || []).length, 5);
  assert.match(html, /id="shell-generate"/);
  assert.match(html, /id="shell-live" hidden/);
  const cfg = JSON.parse(/<script type="application\/json" id="stage-config">([^<]*)<\/script>/.exec(html)[1]);
  assert.equal(cfg.shell, true);
  assert.equal(cfg.apiBase, 'https://cdn.example.test');
  assert.equal(cfg.shareBase, 'https://example.test');
});

test('instant-repo.js: validates, reads meta.json without cache, polls the share page', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../src/assets/instant-repo.js', import.meta.url), 'utf8');
  const client = readFileSync(new URL('../src/assets/replay-client.js', import.meta.url), 'utf8');
  assert.match(js, /parseRepo\(/);
  assert.match(js, /meta\.json`, \{ cache: 'no-cache' \}/);
  assert.match(js, /POLL_MS = 4000/);
  assert.match(js, /POLL_LIMIT_MS = 90 \* 1000/);
  assert.match(js, /Preparing your shareable link \(~30 s\)…/);
  assert.match(js, /Share link ready/);
  assert.match(client, /method: 'HEAD'/);
});

test('404 page: noindex, links home and to the gallery', () => {
  const html = renderNotFound({ base: 'https://example.test' });
  assert.match(html, /Page not found/);
  assert.match(html, /noindex/);
  assert.match(html, /href="\/"/);
  assert.match(html, /href="\/#gallery"/);
});

test('repo pages: escaped, noindex, served from the cache folder', () => {
  const meta = { owner: 'Pallets', repo: 'Flask', fullName: 'Pallets/Flask', url: 'https://github.com/Pallets/Flask', commits: 10, authors: 2, files: 3, first: '2010-01-01', last: '2012-01-01', generatedAt: '2026-12-27T10:00:00Z' };
  const html = renderRepoPage({ meta, origin: 'http://127.0.0.1:4173' });
  assert.match(html, /\/cache\/pallets\/flask\/arcade\.html/);
  assert.match(html, /noindex/);
  assert.match(html, /og:url" content="http:\/\/127\.0\.0\.1:4173\/r\/pallets\/flask\/"/);
  const pending = renderRepoPending({ owner: 'a', repo: 'b' });
  assert.match(pending, /data-repo="a\/b"/);
});

test('slugOf strips the history extension', () => {
  assert.equal(slugOf({ file: 'progit2.json.gz' }), 'progit2');
  assert.equal(slugOf({ file: 'x.json' }), 'x');
});

test('build keeps docs/r/<owner>/<repo>/ and only rewrites docs/r/index.html', async () => {
  const { readFileSync } = await import('node:fs');
  const build = readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(build, /\[[^\]]*'r'[^\]]*\]\.\.\.|\['s', 'data', 'thumbs', 'assets', 'play', 'r'\]/);
  assert.match(build, /rmSync\(join\(DIST, 'r', 'index\.html'\)/);
  assert.doesNotMatch(build, /rmSync\(join\(DIST, 'r'\)/);
});
