// The stage of a story or repository page: Arcade (default) or Terminal, in one iframe.
//
// State lives in the page address (?mode=terminal&style=treemap...), written with
// history.replaceState so the Back button is not filled with every click.
// The two players tell the page what the visitor chose (postMessage
// "repolapse-options") and when the replay is over ("repolapse-ended").

(function () {
  'use strict';

  var cfg = JSON.parse(document.getElementById('stage-config').textContent);
  var frameBox = document.getElementById('stage');
  var frame = document.getElementById('frame');
  var viewGroup = document.getElementById('view-group');
  var standalone = document.getElementById('standalone');
  var upnext = document.getElementById('upnext');
  var upnextGo = document.getElementById('upnext-go');
  var upnextReplay = document.getElementById('upnext-replay');
  var upnextClose = document.getElementById('upnext-close');
  var modeButtons = document.querySelectorAll('[data-mode]');

  var ARCADE_STYLES = ['authors', 'sediments'];
  var TERMINAL_STYLES = ['skyline', 'treemap', 'petri'];
  var LABELS = { authors: 'Authors', sediments: 'Sediments', skyline: 'Skyline', treemap: 'Treemap', petri: 'Petri' };
  // The Arcade page may live on another origin (the replay CDN): its messages are accepted from there too.
  var arcadeOrigin = location.origin;
  try { arcadeOrigin = new URL(cfg.arcade, location.href).origin; } catch (e) { /* keep the page origin */ }
  var RESERVED = ['mode', 'repo', 'src', 'embed', 'options', 'controls', 'font', 'autoplay'];

  var TERMINAL_DEFAULT = cfg.terminalStyle || cfg.cityStyle || 'skyline';
  var mode = 'arcade';
  var opts = {}; // what differs from the defaults, as the players report it

  // ---- address -> state
  function readAddress() {
    var q = new URLSearchParams(location.search);
    var h = new URLSearchParams(location.hash.replace(/^#/, ''));
    var m = q.get('mode');
    mode = m === 'terminal' || m === 'city' ? 'terminal' : 'arcade';
    opts = {};
    [q, h].forEach(function (params) {
      params.forEach(function (v, k) {
        if (/^[a-z]{1,20}$/.test(k) && RESERVED.indexOf(k) < 0 && v && v.length <= 200) opts[k] = v;
      });
    });
    var styles = mode === 'terminal' ? TERMINAL_STYLES : ARCADE_STYLES;
    if (opts.style && styles.indexOf(opts.style) < 0) delete opts.style;
  }

  function query(entries) {
    var p = new URLSearchParams();
    entries.forEach(function (kv) { if (kv[1] !== '' && kv[1] != null) p.set(kv[0], String(kv[1])); });
    return p.toString();
  }

  function optionEntries(skip) {
    return Object.keys(opts).filter(function (k) { return skip.indexOf(k) < 0; }).map(function (k) { return [k, opts[k]]; });
  }

  // ---- state -> addresses
  function arcadeUrl(embedded) {
    var h = query(optionEntries([]));
    return cfg.arcade + (embedded ? '?embed=1' : '') + (h ? '#' + h : '');
  }

  function terminalUrl(embedded) {
    var style = opts.style || TERMINAL_DEFAULT;
    var base = embedded
      ? [['embed', 1], ['options', 1], ['controls', 1], ['font', 12]]
      : [];
    base.push(['src', cfg.src], ['style', style]);
    if (!opts.scenery && cfg.scenery && style === TERMINAL_DEFAULT) base.push(['scenery', cfg.scenery]);
    if (!opts.duration && cfg.duration) base.push(['duration', cfg.duration]);
    return '/play/?' + query(base.concat(optionEntries(['style'])));
  }

  function frameUrl() { return mode === 'terminal' ? terminalUrl(true) : arcadeUrl(true); }
  function standaloneUrl() { return mode === 'terminal' ? terminalUrl(false) : arcadeUrl(false); }

  function pageQuery() {
    var entries = mode === 'terminal' ? [['mode', 'terminal']] : [];
    return query(entries.concat(optionEntries([])));
  }

  function shareUrl() {
    var q = pageQuery();
    return cfg.shareBase.replace(/\/+$/, '') + cfg.sharePath + (q ? '?' + q : '');
  }

  // The instant-play page (/r/?repo=owner/repo) keeps its ?repo= in the address.
  var keepRepo = cfg.shell ? new URLSearchParams(location.search).get('repo') : null;

  function addressQuery() {
    var q = pageQuery();
    return keepRepo ? 'repo=' + encodeURIComponent(keepRepo).replace(/%2F/gi, '/') + (q ? '&' + q : '') : q;
  }

  // ---- paint
  function currentStyle() {
    return opts.style || (mode === 'terminal' ? TERMINAL_DEFAULT : 'authors');
  }

  function renderViews() {
    var styles = mode === 'terminal' ? TERMINAL_STYLES : ARCADE_STYLES;
    viewGroup.textContent = '';
    styles.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'seg-btn';
      b.textContent = LABELS[s];
      b.setAttribute('aria-pressed', String(s === currentStyle()));
      b.addEventListener('click', function () { choose(mode, s); });
      viewGroup.append(b);
    });
    viewGroup.setAttribute('aria-label', mode === 'terminal' ? 'Terminal view' : 'Arcade view');
    modeButtons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); });
  }

  function updateLinks() {
    standalone.href = standaloneUrl();
    var url = shareUrl();
    var title = cfg.title;
    document.querySelectorAll('[data-share]').forEach(function (a) {
      var u = encodeURIComponent(url);
      var t = encodeURIComponent(title);
      var kind = a.dataset.share;
      a.href = kind === 'linkedin' ? 'https://www.linkedin.com/feed/?shareActive=true&text=' + encodeURIComponent(title + '\n' + url)
        : kind === 'bluesky' ? 'https://bsky.app/intent/compose?text=' + encodeURIComponent(title + ' ' + url)
        : kind === 'x' ? 'https://twitter.com/intent/tweet?text=' + t + '&url=' + u
        : kind === 'hn' ? 'https://news.ycombinator.com/submitlink?u=' + u + '&t=' + t
        : 'https://www.reddit.com/submit?url=' + u + '&title=' + t;
    });
    if (upnextGo && cfg.nextStory) upnextGo.href = cfg.nextStory.url + (mode === 'terminal' ? '?mode=terminal' : '');
    var q = addressQuery();
    history.replaceState(null, '', location.pathname + (q ? '?' + q : ''));
    renderViews();
  }

  // The iframe is replaced rather than navigated: changing only the #hash of the
  // same page would not reload it.
  function hideUpnext() { if (upnext) upnext.hidden = true; }

  function loadFrame() {
    hideUpnext();
    var next = frame.cloneNode(false);
    next.removeAttribute('src');
    frame.replaceWith(next);
    frame = next;
    frame.src = frameUrl();
  }

  function choose(newMode, style) {
    mode = newMode;
    opts = {};
    if (style) opts.style = style;
    loadFrame();
    updateLinks();
  }

  // ---- messages from the players
  window.addEventListener('message', function (ev) {
    if ((ev.origin !== location.origin && ev.origin !== arcadeOrigin) || ev.source !== frame.contentWindow) return;
    var m = ev.data;
    if (!m || typeof m !== 'object') return;
    if (m.type === 'repolapse-options') {
      var next = {};
      if (mode === 'arcade') {
        // The Arcade sends every choice, and in "hash" only what differs from its defaults: that is what the address keeps.
        new URLSearchParams(typeof m.hash === 'string' ? m.hash : '').forEach(function (v, k) {
          if (/^[a-z]{1,20}$/.test(k) && RESERVED.indexOf(k) < 0 && v && v.length <= 200) next[k] = v;
        });
        opts = next;
        updateLinks();
        return;
      }
      Object.keys(m).forEach(function (k) {
        var v = m[k];
        if (k === 'type' || !/^[a-z]{1,20}$/.test(k) || RESERVED.indexOf(k) >= 0) return;
        if ((typeof v === 'string' || typeof v === 'number') && String(v) !== '' && String(v).length <= 200) next[k] = String(v);
      });
      // The page's own defaults are not worth writing into the address.
      if (mode === 'terminal' && next.style === TERMINAL_DEFAULT) delete next.style;
      if (mode === 'terminal' && next.duration && Number(next.duration) === Number(cfg.duration)) delete next.duration;
      opts = next;
      updateLinks();
    } else if (m.type === 'repolapse-ended') {
      if (upnext) upnext.hidden = false;
    }
  });

  // ---- controls
  modeButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.mode !== mode) choose(b.dataset.mode, '');
    });
  });

  if (upnextClose) upnextClose.addEventListener('click', hideUpnext);
  if (upnextReplay) upnextReplay.addEventListener('click', function () { loadFrame(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') hideUpnext(); });

  var copy = document.getElementById('copy-link');
  var copyStatus = document.getElementById('copy-status');
  if (copy) {
    copy.addEventListener('click', function () {
      var url = shareUrl();
      var done = function () {
        copy.textContent = 'Copied ✓';
        copyStatus.textContent = 'Link copied';
        setTimeout(function () { copy.textContent = 'Copy link'; copyStatus.textContent = ''; }, 2000);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { window.prompt('Copy this link', url); });
      } else {
        window.prompt('Copy this link', url);
      }
    });
  }

  readAddress();
  loadFrame();
  updateLinks();
})();
