/* Everything on the page that responds or moves, apart from the canvas (field.js).
   Start states and keyframes are in motion.css. This file splits, measures, observes and
   switches classes. Each feature starts on its own, so one failing leaves the rest working. */
(function () {
  'use strict';

  window.__portfolio = true;

  var root = document.documentElement;
  root.classList.add('js');   // this file may arrive after index.html gave up waiting for it
  var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var moving = !reducedQuery.matches;
  var onMotionChange = [];   // called with the new value of `moving`

  function $(id) { return document.getElementById(id); }
  function all(selector, from) {
    return Array.prototype.slice.call((from || document).querySelectorAll(selector));
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function listen(query, fn) {
    if (query.addEventListener) query.addEventListener('change', fn);
    else if (query.addListener) query.addListener(fn);
  }

  // If a feature breaks, drop `js` so that no start state can keep content hidden.
  function feature(fn) {
    try { fn(); } catch (err) {
      root.classList.remove('js');
      if (window.console) console.error(err);
    }
  }

  listen(reducedQuery, function () {
    moving = !reducedQuery.matches;
    onMotionChange.forEach(function (fn) { fn(moving); });
  });

  /* ---------- Opening: each letter is recorded as a span, then read as a letter ---------- */
  feature(function opening() {
    var heading = $('name');
    var lines = all('.line', heading).map(function (el) { return { el: el, text: el.textContent }; });
    var started = false;
    var endTimer = 0;

    // Arriving part-way down the page (an anchor, a reload, the back button): no opening.
    function arrivedElsewhere() {
      var id = location.hash.slice(1);
      return window.scrollY > 40 || (id && id !== 'top' && !!$(id));
    }

    // Fix each letter's slot at its final width, kerning included. A letter can then change
    // width inside its slot without moving the letters after it.
    function split() {
      var index = 0;
      var measured = lines.map(function (line) {
        var node = line.el.firstChild;
        var em = parseFloat(getComputedStyle(line.el).fontSize);
        var range = document.createRange();
        var boxes = line.text.split('').map(function (_, n) {
          range.setStart(node, n);
          range.setEnd(node, n + 1);
          return range.getBoundingClientRect();
        });
        return boxes.map(function (box, n) {
          var end = n + 1 < boxes.length ? boxes[n + 1].left : box.right;
          return (end - box.left) / em;
        });
      });
      lines.forEach(function (line, l) {
        var slots = document.createDocumentFragment();
        line.text.split('').forEach(function (letter, n) {
          var slot = document.createElement('span');
          slot.className = 'ch';
          slot.style.width = measured[l][n].toFixed(4) + 'em';
          if (letter !== ' ') {
            slot.style.setProperty('--i', index++);
            slot.appendChild(document.createElement('i'));
            var glyph = document.createElement('b');
            glyph.textContent = letter;
            slot.appendChild(glyph);
          }
          slots.appendChild(slot);
        });
        line.el.textContent = '';
        line.el.appendChild(slots);
      });
    }

    // Back to plain text, so the name resizes and wraps like any other heading.
    function finish() {
      clearTimeout(endTimer);
      root.classList.remove('opening');
      lines.forEach(function (line) { line.el.textContent = line.text; });
    }

    function start() {
      if (started) return;
      started = true;
      if (moving && root.classList.contains('pre') && !arrivedElsewhere()) {
        split();
        root.classList.add('opening');
        endTimer = setTimeout(finish, 1700);
      }
      root.classList.add('loaded');
    }

    onMotionChange.push(function (on) { if (!on && started) finish(); });

    if (!moving || !document.fonts || !document.fonts.load) { start(); return; }
    var style = getComputedStyle(heading);
    document.fonts.load(style.fontWeight + ' 40px ' + style.fontFamily).then(start, start);
    setTimeout(start, 700);
  });

  /* ---------- Theme: follows the system until the visitor chooses ---------- */
  var themeChanged = function () {};   // set by the top bar, which owns the browser bar colour
  feature(function theme() {
    var button = $('theme');
    var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

    function current() {
      return root.dataset.theme || (darkQuery.matches ? 'dark' : 'light');
    }
    function refresh() {
      button.setAttribute('aria-label', current() === 'dark' ? 'Use light theme' : 'Use dark theme');
      themeChanged();
    }
    function apply(next) {
      root.classList.add('theme-switching');   // no colour fades: the change is one clean step
      root.dataset.theme = next;
      refresh();
      void root.offsetWidth;
      root.classList.remove('theme-switching');
    }

    button.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('theme', next); } catch (e) {}
      if (!moving || !document.startViewTransition) { apply(next); return; }
      root.classList.add('theme-wipe');
      var change = document.startViewTransition(function () { apply(next); });
      function done() { root.classList.remove('theme-wipe'); }
      change.ready.catch(function () {});   // skipped, for example in a hidden tab
      change.finished.then(done, done);
    });
    listen(darkQuery, refresh);
    refresh();
  });

  /* ---------- Phone menu ---------- */
  feature(function menu() {
    var nav = $('nav');
    var button = $('menu');
    var links = $('sections');
    var behind = all('.skip, main, .foot');

    function isOpen() { return nav.classList.contains('open'); }
    function set(open) {
      if (open === isOpen()) return;
      nav.classList.toggle('open', open);
      root.classList.toggle('menu-open', open);
      button.setAttribute('aria-expanded', String(open));
      behind.forEach(function (el) { el.inert = open; });
    }

    button.addEventListener('click', function (e) {
      set(!isOpen());
      // The links come before the button, so a keyboard user is taken to the first one.
      if (isOpen() && e.detail === 0) links.querySelector('a').focus();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !isOpen()) return;
      set(false);
      button.focus();
    });
    // Closed before the browser follows the link, so the page can scroll again.
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
    document.addEventListener('pointerdown', function (e) { if (!nav.contains(e.target) || e.target === links) set(false); });
    window.addEventListener('resize', function () {
      if (isOpen() && getComputedStyle(button).display === 'none') set(false);
    });
  });

  /* ---------- Top bar, page trace, current section, timeline ---------- */
  feature(function scrolling() {
    var nav = $('nav');
    var field = $('field-wrap');
    var cobalt = [field, $('p-trace'), $('contact')];   // sections with a cobalt ground
    var timeline = $('timeline');
    var entries = all('li', timeline);
    var tint = document.querySelector('meta[name="theme-color"]');
    var parts = [field].concat(all('[data-trace]'));
    var links = {};
    all('#sections a').forEach(function (a) { links[a.hash.slice(1)] = a; });

    var strip = $('pagetrace');
    var bars = parts.map(function () { return strip.appendChild(document.createElement('span')); });

    // Positions are read here only, never while scrolling.
    var at = null;
    function measure() {
      var y = window.scrollY;
      function box(el) {
        var r = el.getBoundingClientRect();
        return { top: r.top + y, height: r.height };
      }
      at = {
        vh: window.innerHeight,
        max: Math.max(1, root.scrollHeight - window.innerHeight),
        nav: nav.offsetHeight,
        cobalt: cobalt.map(box),
        parts: parts.map(box),
        timeline: box(timeline),
        entries: entries.map(function (li) { return li.getBoundingClientRect().top + y; })
      };
      parts.forEach(function (_, n) {
        bars[n].style.setProperty('--g', Math.max(1, Math.round(at.parts[n].height)));
      });
    }

    var barState = null;
    function setTint() {
      if (tint) tint.content = getComputedStyle(root).getPropertyValue(barState === 'solid' ? '--paper' : '--cobalt').trim() || '#1d3fd1';
    }
    themeChanged = setTint;

    var shown = {};
    function put(key, el, name, value) {   // write only what changed
      if (shown[key] === value) return;
      shown[key] = value;
      el.style.setProperty(name, value);
    }

    var queued = false;
    function update() {
      queued = false;
      var y = window.scrollY;
      var vh = at.vh;

      // The bar takes the colour of whatever is behind its lower half.
      var under = y + at.nav * 0.6;
      var overCobalt = at.cobalt.some(function (c) { return under >= c.top && under < c.top + c.height; });
      var state = !overCobalt ? 'solid' : y <= 40 ? '' : 'cobalt';
      if (state !== barState) {
        barState = state;
        nav.classList.toggle('cobalt', state === 'cobalt');
        nav.classList.toggle('solid', state === 'solid');
        setTint();
      }

      // The reading line sits a third of the way down the window. It starts at the top of
      // the page and slides to the very end at the bottom, so every bar can fill.
      var third = 0.35 * vh;
      var nearEnd = clamp((y - (at.max - 0.5 * vh)) / (0.5 * vh), 0, 1);
      var line = y + Math.min(third, y) + (vh - third) * nearEnd;
      var current = '';
      at.parts.forEach(function (p, n) {
        put('p' + n, bars[n], '--p', clamp((line - p.top) / p.height, 0, 1).toFixed(3));
        if (line >= p.top) current = parts[n].id;
      });
      if (shown.current !== current) {
        shown.current = current;
        Object.keys(links).forEach(function (id) {
          if (id === current) links[id].setAttribute('aria-current', 'true');
          else links[id].removeAttribute('aria-current');
        });
      }

      // The timeline draws as it is read; each entry switches on when the line reaches it.
      var front = y + vh * 0.75;
      put('tl', timeline, '--tl', moving ? clamp((front - at.timeline.top) / at.timeline.height, 0, 1).toFixed(3) : '1');
      entries.forEach(function (li, n) {
        li.classList.toggle('on', !moving || front > at.entries[n] + 12);
      });
    }
    function queue() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(update);
    }
    function remeasure() { measure(); queue(); }

    measure();
    update();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', remeasure);
    window.addEventListener('load', remeasure);
    if (window.ResizeObserver) new ResizeObserver(remeasure).observe(document.body);
    onMotionChange.push(queue);
  });

  /* ---------- First time in view ---------- */
  // Calls `fn` once, when `el` is first in view by `amount` (0 to 1).
  function whenSeen(el, fn, amount, margin) {
    if (!el) return;
    if (!window.IntersectionObserver) { fn(); return; }
    var seen = new IntersectionObserver(function (changes) {
      if (!changes.some(function (c) { return c.isIntersecting; })) return;
      seen.disconnect();
      fn();
    }, { threshold: amount || 0, rootMargin: margin || '0px 0px -8% 0px' });
    seen.observe(el);
  }
  function show(el) { el.classList.add('in'); }

  /* ---------- Section titles and the contact line are drawn from the left ---------- */
  feature(function titles() {
    all('.section-title, .contact-line').forEach(function (title) {
      // The clip goes on an inner element: a clipped element does not count as in view.
      var ink = document.createElement('span');
      ink.className = 'ink';
      while (title.firstChild) ink.appendChild(title.firstChild);
      title.appendChild(ink);
      whenSeen(title, function () { show(title); }, 0.6);
    });
  });

  /* ---------- Screenshots: a bar records the frame, then uncovers it ---------- */
  feature(function screenshots() {
    all('.shot').forEach(function (shot) {
      var bar = document.createElement('span');
      bar.className = 'shot-bar';
      bar.setAttribute('aria-hidden', 'true');
      shot.appendChild(bar);
      whenSeen(shot, function () {
        var img = shot.querySelector('img');
        // Wait a moment for a picture that is still loading, rather than uncover an empty frame.
        var ready = img && !img.complete && img.decode ? img.decode().catch(function () {}) : null;
        if (!ready) { show(shot); return; }
        ready.then(function () { show(shot); });
        setTimeout(function () { show(shot); }, 1200);
      }, 0.15);
    });
  });

  /* ---------- Figures count up once ---------- */
  feature(function figures() {
    if (!window.IntersectionObserver) return;
    all('.facts').forEach(function (facts) {
      if (facts.closest('.cat-c')) return;   // measured results: a half-counted score would read as a wrong one
      var counters = all('dt', facts).map(function (dt) {
        var m = dt.textContent.match(/^(\d+(?:\.(\d+))?)(.*)$/);
        if (!m || parseFloat(m[1]) < 2 && !m[2]) return null;   // 0 and 1 have nothing to count
        return { dt: dt, to: parseFloat(m[1]), decimals: (m[2] || '').length, unit: m[3] };
      }).filter(Boolean);

      // The real figure stays in the page and keeps its width. The counting one is generated
      // content, lined up on its left edge (see .count in motion.css).
      function write(p) {
        counters.forEach(function (c) {
          c.span.dataset.now = (c.to * p).toFixed(c.decimals) + c.unit;
        });
      }
      function end() {
        counters.forEach(function (c) { if (c.span) c.dt.textContent = c.span.textContent; c.span = null; });
        counters = [];
      }

      whenSeen(facts, function () {   // just before it scrolls in: set to zero
        if (!moving) { counters = []; return; }
        counters.forEach(function (c) {
          c.span = document.createElement('span');
          c.span.className = 'count';
          c.span.textContent = c.dt.textContent;
          c.dt.textContent = '';
          c.dt.appendChild(c.span);
        });
        write(0);
        whenSeen(facts, function () {
          var t0 = 0;
          requestAnimationFrame(function frame(now) {
            if (!counters.length) return;
            t0 = t0 || now;
            var p = Math.min(1, (now - t0) / 900);
            if (p === 1) { end(); return; }
            write(1 - Math.pow(1 - p, 3));
            requestAnimationFrame(frame);
          });
        }, 0, '0px');   // from the first visible pixel, so a figure never rests on zero
      }, 0, '0px 0px 160px 0px');
      onMotionChange.push(function (on) { if (!on) end(); });
    });
  });

  /* ---------- Campus Swap: 24 accepts race for one lock ---------- */
  feature(function race() {
    var LANES = 24;
    var LOCK = 0.72;
    var figure = $('race');
    var track = figure.querySelector('.race-lanes');
    var text = figure.querySelector('.race-text');
    var intro = text.textContent;
    var lanes = [];
    var shown = null;   // winner of the last finished state, see result()
    var run = 0;   // number of the latest run; an older one stops when it changes

    for (var n = 0; n < LANES; n++) {
      var el = document.createElement('div');
      el.className = 'lane';
      el.appendChild(document.createElement('i'));
      track.appendChild(el);
      lanes.push({ el: el, bar: el.firstChild, r: 0 });
    }
    var lock = document.createElement('div');
    lock.className = 'race-lock';
    track.appendChild(lock);
    figure.hidden = false;

    function setBar(lane, r) {
      lane.r = r;
      lane.bar.style.setProperty('--r', r.toFixed(4));
    }
    function reset() {
      figure.classList.remove('locked', 'done');
      lanes.forEach(function (lane) {
        lane.el.classList.remove('won', 'held');
        setBar(lane, 0);
      });
    }
    function report(winner) {
      figure.classList.add('done');
      text.textContent = 'Request ' + (lanes.indexOf(winner) + 1) + ' took the lock and made the sale. The other ' + (LANES - 1) + ' stopped there.';
    }
    function result() {   // the finished state at once
      run++;
      reset();
      // Nothing moves here, so the same winner twice would look like a dead button.
      var others = lanes.filter(function (lane) { return lane !== shown; });
      var winner = shown = others[Math.floor(Math.random() * others.length)];
      figure.classList.add('locked');
      lanes.forEach(function (lane) {
        lane.el.classList.add(lane === winner ? 'won' : 'held');
        setBar(lane, lane === winner ? 1 : LOCK);
      });
      report(winner);
    }

    function start() {
      if (!moving) { result(); return; }
      var id = ++run;
      var winner = null;
      var last = 0;
      var time = 0;
      reset();
      text.style.minHeight = text.offsetHeight + 'px';   // the button must not jump
      text.textContent = intro;
      // Every request has its own pace and wavers a little, so the lead can change hands.
      lanes.forEach(function (lane) {
        lane.pace = 0.6 + Math.random() * 0.14;   // of the track, per second
        lane.phase = Math.random() * 6.28;
        lane.waver = 3 + Math.random() * 3;
      });
      requestAnimationFrame(function frame(now) {
        if (id !== run) return;
        var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
        last = now;
        time += dt;
        var ahead = null;
        lanes.forEach(function (lane) {
          if (lane === winner || lane.r >= LOCK) return;
          lane.next = lane.r + lane.pace * (1 + 0.45 * Math.sin(lane.phase + time * lane.waver)) * dt;
          if (!winner && lane.next >= LOCK && (!ahead || lane.next > ahead.next)) ahead = lane;
        });
        if (ahead) {
          winner = ahead;
          winner.el.classList.add('won');
          figure.classList.add('locked');
        }
        var busy = false;
        lanes.forEach(function (lane) {
          if (lane === winner) {
            setBar(lane, Math.min(1, lane.r + 0.9 * dt));
            busy = busy || lane.r < 1;
          } else if (lane.r < LOCK) {
            setBar(lane, Math.min(LOCK, lane.next));
            if (lane.r >= LOCK) lane.el.classList.add('held');
            else busy = true;
          }
        });
        if (busy) requestAnimationFrame(frame);
        else report(winner);
      });
    }

    $('race-run').addEventListener('click', function () {
      text.setAttribute('role', 'status');   // announce results that were asked for
      start();
    });
    window.addEventListener('resize', function () { text.style.minHeight = ''; });
    onMotionChange.push(function (on) { if (!on) result(); });
    if (moving) whenSeen(figure, start, 0.5);
    else result();
  });

  /* ---------- Fraud: the payments are laid out, then the one fraud is marked ---------- */
  feature(function odds() {
    var figure = $('odds');
    whenSeen(figure, function () { show(figure); }, 0.4);
  });

  /* ---------- The trace: Replay, and a plain draw-in when the canvas is not there ---------- */
  feature(function trace() {
    var panel = $('trace');
    function canvas() {
      var f = window.portfolioField;
      return moving && f && f.supported && typeof f.replay === 'function' ? f : null;
    }
    function draw() {
      panel.classList.remove('play');
      void panel.offsetWidth;   // restart the CSS animations
      panel.classList.add('play');
    }
    $('replay').addEventListener('click', function () {
      var f = canvas();
      if (f) { panel.classList.remove('play', 'waiting'); f.replay(); }
      else draw();
    });
    if (moving && !canvas()) {
      panel.classList.add('waiting');
      whenSeen(panel, function () {
        panel.classList.remove('waiting');
        if (!panel.classList.contains('handoff')) draw();
      }, 0.25);
    }
  });

  /* ---------- Playgrounds: the code and data of one are fetched when it is first opened ---------- */
  feature(function playgrounds() {
    all('[data-play]').forEach(function (button) {
      var name = button.dataset.play;
      var panel = $('play-' + name);
      var label = button.querySelector('.play-label');
      var project = panel.closest('.project, li');
      var ready = null;

      function set(open) {
        button.setAttribute('aria-expanded', String(open));
        label.textContent = open ? 'Close playground' : 'Try it here';
        panel.hidden = !open;
        project.classList.toggle('playing', open);
      }
      function start() {
        set(true);
        if (!ready) panel.textContent = '';
        ready = ready || import('./play/play.js').then(function (play) { return play.open(name, panel); });
        ready.then(function (field) {
          panel.classList.add('ready');
          panel.scrollIntoView({ block: 'start' });
          // On a touch screen, focus would bring up the keyboard over the answer
          if (field && window.matchMedia('(pointer: fine)').matches) field.focus({ preventScroll: true });
        }).catch(function () {
          ready = null;
          panel.textContent = 'This playground could not be loaded. Check your connection, then close it and try again.';
        });
      }
      button.hidden = false;
      button.addEventListener('click', function () { if (panel.hidden) start(); else set(false); });
      if (location.hash === '#play-' + name) start();   // a link straight to a playground
    });
  });

  /* ---------- Copy the address ---------- */
  feature(function copy() {
    var button = $('copy');
    var status = $('copy-status');
    var label = button.textContent;
    var timer = 0;
    if (!navigator.clipboard || !navigator.clipboard.writeText) return;
    button.hidden = false;

    function say(short, long) {
      button.style.minWidth = button.offsetWidth + 'px';   // the button keeps its size
      button.textContent = short;
      status.textContent = long;
      clearTimeout(timer);
      timer = setTimeout(function () {
        button.textContent = label;
        button.style.minWidth = '';
        button.classList.remove('copied');
        status.textContent = '';
      }, 2000);
    }
    button.addEventListener('click', function () {
      navigator.clipboard.writeText(button.dataset.copy).then(function () {
        button.classList.add('copied');
        say('Copied', 'Copied');
      }, function () {
        say('Not copied', 'Not copied. The address is ' + button.dataset.copy);
      });
    });
  });

  /* ---------- Arriving at an anchor ---------- */
  // The race was added above most anchors after the browser had already gone to one.
  feature(function arrive() {
    var visit = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    var id = location.hash.slice(1);
    var target = id && $(id);
    if (!target || (visit && visit.type !== 'navigate')) return;
    var touched = false;
    ['wheel', 'touchmove', 'keydown', 'pointerdown'].forEach(function (type) {
      window.addEventListener(type, function () { touched = true; }, { passive: true, once: true });
    });
    function align() { if (!touched) target.scrollIntoView({ behavior: 'instant', block: 'start' }); }
    align();
    window.addEventListener('load', align);
  });

  feature(function year() { $('year').textContent = new Date().getFullYear(); });
})();
