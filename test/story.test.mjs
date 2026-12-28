import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/assets/story.js', import.meta.url), 'utf8');

// Runs story.js against a minimal DOM and returns what the page would show.
function boot(search = '', overrides = {}) {
  const listeners = {};
  const el = () => ({
    href: '', hidden: false, checked: false, textContent: '', dataset: {},
    setAttribute() {}, removeAttribute() {}, addEventListener() {}, append() {}, replaceWith() {},
    cloneNode() { return { src: '', removeAttribute() {}, replaceWith() {}, contentWindow: win } },
  });
  const frame = { src: '', removeAttribute() {}, replaceWith() {}, cloneNode() { return frame; }, contentWindow: null };
  const win = { frame };
  const standalone = el();
  const upnext = el(); upnext.hidden = true;
  const upnextGo = el();
  const handlers = {};
  const hook = (id) => { const e = el(); e.addEventListener = (t, f) => { handlers[id + ':' + t] = f; }; return e; };
  const config = {
    arcade: '/arcade/x.html', src: '/data/x.json.gz', terminalStyle: 'skyline', duration: 30,
    title: 'X story', shareBase: 'https://example.org', sharePath: '/s/x/', nextStory: { url: '/s/y/', title: 'Y', thumb: '/thumbs/y.jpg', meta: '' },
    ...overrides,
  };
  const ids = {
    'stage-config': { textContent: JSON.stringify(config) }, stage: el(), frame, 'view-group': el(),
    standalone, upnext, 'upnext-go': upnextGo, 'upnext-replay': hook('replay'), 'upnext-close': hook('close'), 'copy-link': null, 'copy-status': null,
  };
  const share = ['linkedin', 'x'].map((kind) => Object.assign(el(), { dataset: { share: kind } }));
  frame.contentWindow = win;
  const location = { search, hash: '', pathname: '/s/x/', origin: 'http://h', href: 'http://h/s/x/' };
  const context = {
    document: {
      getElementById: (id) => ids[id], createElement: el,
      addEventListener: (t, f) => { handlers['doc:' + t] = f; },
      querySelectorAll: (q) => (q === '[data-share]' ? share : []),
    },
    window: { addEventListener: (t, f) => { listeners[t] = f; } },
    location, history: { replaceState: (a, b, url) => { location.replaced = url; } },
    localStorage: { getItem: () => null, setItem() {} },
    URLSearchParams, URL, encodeURIComponent, JSON, Object, String, Number, Math,
  };
  context.window.frame = frame;
  vm.runInNewContext(source, context);
  const send = (data, origin = 'http://h', source = frame.contentWindow) => listeners.message({ origin, source, data });
  return { location, frame, standalone, share, send, upnext, upnextGo, handlers };
}

test('arcade options message is reduced to its hash', () => {
  const page = boot();
  page.send({
    type: 'repolapse-options', style: 'sediments', duration: 30, speed: 1, highlight: '', hud: 'all', scenery: 'all',
    hash: 'style=sediments&speed=2',
  });
  assert.equal(page.location.replaced, '/s/x/?style=sediments&speed=2');
  assert.equal(page.standalone.href, '/arcade/x.html#style=sediments&speed=2');
  assert.match(decodeURIComponent(page.share[0].href), /\/s\/x\/\?style=sediments&speed=2$/);
  assert.doesNotMatch(page.location.replaced, /hash=|hud=|scenery=/);
});

test('arcade defaults leave the address clean', () => {
  const page = boot('?style=sediments');
  page.send({ type: 'repolapse-options', style: 'authors', hash: '' });
  assert.equal(page.location.replaced, '/s/x/');
  assert.equal(page.standalone.href, '/arcade/x.html');
});

test('deep link keeps the style for the Arcade frame', () => {
  const page = boot('?mode=arcade&style=sediments');
  assert.equal(page.frame.src, '/arcade/x.html?embed=1#style=sediments');
});

test('terminal deep link and options message', () => {
  const page = boot('?mode=terminal&style=petri');
  assert.match(page.frame.src, /^\/play\/\?embed=1.*style=petri/);
  page.send({ type: 'repolapse-options', style: 'treemap', pace: '', duration: '30', scenery: '' });
  assert.equal(page.location.replaced, '/s/x/?mode=terminal&style=treemap');
  assert.match(page.standalone.href, /^\/play\/\?src=.*style=treemap/);
});

test('legacy ?mode=city still opens Terminal', () => {
  const page = boot('?mode=city&style=petri');
  assert.match(page.frame.src, /^\/play\/\?embed=1.*style=petri/);
  page.send({ type: 'repolapse-options', style: 'treemap', duration: '30' });
  assert.equal(page.location.replaced, '/s/x/?mode=terminal&style=treemap');
});

test('embedded arcade gets ?embed=1, standalone does not', () => {
  const page = boot('?style=sediments');
  assert.equal(page.frame.src, '/arcade/x.html?embed=1#style=sediments');
  assert.equal(page.standalone.href, '/arcade/x.html#style=sediments');
});

test('LinkedIn share opens the composer with title and url', () => {
  const page = boot();
  assert.equal(page.share[0].href,
    'https://www.linkedin.com/feed/?shareActive=true&text=' + encodeURIComponent('X story\nhttps://example.org/s/x/'));
});

test('end of replay shows the overlay, never navigates', () => {
  const page = boot();
  page.send({ type: 'repolapse-ended' });
  assert.equal(page.upnext.hidden, false);
  assert.equal(page.location.href, 'http://h/s/x/');
  assert.equal(page.upnextGo.href, '/s/y/');
});

test('Watch next follows the current mode', () => {
  const page = boot('?mode=terminal');
  assert.equal(page.upnextGo.href, '/s/y/?mode=terminal');
});

test('dismiss, Escape and Replay hide the overlay', () => {
  const page = boot();
  page.send({ type: 'repolapse-ended' });
  page.handlers['close:click']();
  assert.equal(page.upnext.hidden, true);
  page.send({ type: 'repolapse-ended' });
  page.handlers['doc:keydown']({ key: 'Escape' });
  assert.equal(page.upnext.hidden, true);
  page.send({ type: 'repolapse-ended' });
  page.handlers['replay:click']();
  assert.equal(page.upnext.hidden, true);
});

const CDN = 'https://d3fvrhzepx09lq.cloudfront.net';
const cdnConfig = { arcade: `${CDN}/r/o/r/arcade.html`, src: `${CDN}/r/o/r/history.json.gz`, sharePath: '/r/o/r/' };

test('options from the Arcade on the replay CDN are accepted', () => {
  const page = boot('', cdnConfig);
  assert.equal(page.frame.src, `${CDN}/r/o/r/arcade.html?embed=1`);
  page.send({ type: 'repolapse-options', style: 'sediments', hash: 'style=sediments&speed=2' }, CDN);
  assert.equal(page.location.replaced, '/s/x/?style=sediments&speed=2');
  assert.equal(page.standalone.href, `${CDN}/r/o/r/arcade.html#style=sediments&speed=2`);
  assert.match(decodeURIComponent(page.share[0].href), /\/r\/o\/r\/\?style=sediments&speed=2$/);
});

test('messages from any other origin are rejected', () => {
  const page = boot('', cdnConfig);
  page.send({ type: 'repolapse-options', hash: 'speed=2' }, 'https://evil.example');
  assert.doesNotMatch(String(page.location.replaced), /speed=2/);
  assert.doesNotMatch(page.standalone.href, /speed=2/);
  page.send({ type: 'repolapse-ended' }, 'https://evil.example');
  assert.equal(page.upnext.hidden, true);
});

test('a same-site page does not trust a CDN origin it does not embed', () => {
  const page = boot('');
  page.send({ type: 'repolapse-options', hash: 'speed=2' }, CDN);
  assert.doesNotMatch(String(page.location.replaced), /speed=2/);
});

test('messages from another window are rejected even from the CDN origin', () => {
  const page = boot('', cdnConfig);
  page.send({ type: 'repolapse-options', hash: 'speed=2' }, CDN, {});
  assert.doesNotMatch(String(page.location.replaced), /speed=2/);
});

test('instant-play page keeps ?repo= in the address and out of the options', () => {
  const page = boot('?repo=o/r&style=sediments', { ...cdnConfig, shell: true });
  assert.equal(page.frame.src, `${CDN}/r/o/r/arcade.html?embed=1#style=sediments`);
  page.send({ type: 'repolapse-options', style: 'sediments', hash: 'style=sediments&speed=2' }, CDN);
  assert.equal(page.location.replaced, '/s/x/?repo=o/r&style=sediments&speed=2');
  assert.doesNotMatch(decodeURIComponent(page.share[0].href), /repo=/);
});
