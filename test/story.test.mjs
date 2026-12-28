import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/assets/story.js', import.meta.url), 'utf8');

// Runs story.js against a minimal DOM and returns what the page would show.
function boot(search = '') {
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
  };
  const ids = {
    'stage-config': { textContent: JSON.stringify(config) }, stage: el(), frame, 'view-group': el(),
    standalone, upnext, 'upnext-go': upnextGo, 'upnext-replay': hook('replay'), 'upnext-close': hook('close'), 'copy-link': null, 'copy-status': null,
  };
  const share = ['linkedin', 'x'].map((kind) => Object.assign(el(), { dataset: { share: kind } }));
  frame.contentWindow = win;
  const location = { search, hash: '', pathname: '/s/x/', origin: 'http://h', href: '' };
  const context = {
    document: {
      getElementById: (id) => ids[id], createElement: el,
      addEventListener: (t, f) => { handlers['doc:' + t] = f; },
      querySelectorAll: (q) => (q === '[data-share]' ? share : []),
    },
    window: { addEventListener: (t, f) => { listeners[t] = f; } },
    location, history: { replaceState: (a, b, url) => { location.replaced = url; } },
    localStorage: { getItem: () => null, setItem() {} },
    URLSearchParams, encodeURIComponent, JSON, Object, String, Number, Math,
  };
  context.window.frame = frame;
  vm.runInNewContext(source, context);
  const send = (data) => listeners.message({ origin: 'http://h', source: frame.contentWindow, data });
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
  assert.equal(page.location.href, '');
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
