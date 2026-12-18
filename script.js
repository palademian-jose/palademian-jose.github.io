(function () {
  'use strict';

  var root = document.documentElement;
  window.__portfolio = true;
  var motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  var moving = motion.matches;

  /* ---------- Theme: follows the system until the visitor chooses ---------- */
  var themeButton = document.getElementById('theme');
  function currentTheme() {
    if (root.dataset.theme) return root.dataset.theme;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function labelTheme() {
    themeButton.textContent = currentTheme() === 'dark' ? 'Light theme' : 'Dark theme';
  }
  themeButton.addEventListener('click', function () {
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) {}
    labelTheme();
  });
  labelTheme();

  document.getElementById('year').textContent = new Date().getFullYear();

  /* ---------- The name: split into letters for the opening sequence ---------- */
  var i = 0;
  document.querySelectorAll('#name .line').forEach(function (line) {
    var text = line.textContent;
    line.textContent = '';
    for (var c = 0; c < text.length; c++) {
      var s = document.createElement('span');
      s.className = 'ch';
      s.textContent = text[c] === ' ' ? '\u00a0' : text[c];
      s.style.setProperty('--i', i++);
      line.appendChild(s);
    }
  });

  function start() {
    if (root.classList.contains('loaded')) return;
    root.classList.add('loaded');
    decode();
  }
  // Start once the display font is ready, so letters stretch in the right face.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(start);
    setTimeout(start, 1200);
  } else {
    start();
  }

  /* ---------- Role line resolves from scrambled glyphs, like a decoded flag ---------- */
  function decode() {
    var el = document.querySelector('[data-decode]');
    if (!el || !moving) return;
    var target = el.textContent;
    var glyphs = '01<>/{}[]#$%&*+=?';
    var t0 = performance.now() + 150;
    var dur = 1100;
    function frame(now) {
      var p = Math.min(1, Math.max(0, (now - t0) / dur));
      var shown = Math.floor(p * target.length);
      var out = '';
      for (var k = 0; k < target.length; k++) {
        var ch = target[k];
        if (k < shown || ch === ' ' || ch === ',') out += ch;
        else out += glyphs[(Math.random() * glyphs.length) | 0];
      }
      el.textContent = out;
      if (p < 1) requestAnimationFrame(frame);
      else el.textContent = target;
    }
    requestAnimationFrame(frame);
  }

  /* ---------- Trace field: spans stream across the cobalt like a live trace ---------- */
  function TraceField(canvas, opts) {
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var host = canvas.parentElement;
    var lanes = [];
    var w = 0, h = 0, dpr = 1;
    var running = false, visible = false, last = 0, raf = 0;
    var pointer = { x: -9999, y: -9999, tx: -9999, ty: -9999, inside: false };
    var auto = 0;
    var seed = opts.seed || 1;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

    // Diagonal hatching, the same pattern the page uses for ML and LLM projects.
    var tile = document.createElement('canvas');
    tile.width = tile.height = 8;
    var tc = tile.getContext('2d');
    tc.strokeStyle = '#ffffff';
    tc.lineWidth = 1.6;
    tc.beginPath();
    tc.moveTo(-2, 10); tc.lineTo(10, -2);
    tc.moveTo(-2, 2); tc.lineTo(2, -2);
    tc.moveTo(6, 10); tc.lineTo(10, 6);
    tc.stroke();
    var hatch = ctx.createPattern(tile, 'repeat');

    function makeSpan(x) {
      var r = rnd();
      return {
        x: x,
        len: 30 + Math.pow(rnd(), 1.6) * 340,
        kind: r < 0.56 ? 0 : r < 0.8 ? 1 : 2, // white, black, hatched
        a: 0.05 + rnd() * 0.11,
        glow: 0
      };
    }

    function build() {
      var laneH = w < 720 ? 18 : 22;
      var n = Math.ceil(h / laneH);
      lanes = [];
      for (var l = 0; l < n; l++) {
        var lane = { y: l * laneH + 3, hgt: laneH - 7, speed: (10 + rnd() * 34) * (opts.speed || 1), spans: [] };
        var x = -rnd() * 300;
        while (x < w + 400) {
          var s = makeSpan(x);
          lane.spans.push(s);
          x += s.len + 18 + rnd() * 220;
        }
        lanes.push(lane);
      }
    }

    function resize() {
      var r = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      build();
      draw(0);
    }

    function draw(dt) {
      ctx.clearRect(0, 0, w, h);
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 10 || 1);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 10 || 1);

      // When nobody is pointing, a slow playhead keeps the field alive.
      var px, py, pStrength;
      if (pointer.inside) { px = pointer.x; py = pointer.y; pStrength = 1; }
      else if (opts.autoPlayhead && moving) {
        auto += dt * 0.06;
        px = (auto % 1.25) * w; py = h * 0.5; pStrength = 0.45;
      } else { px = -9999; py = -9999; pStrength = 0; }

      for (var l = 0; l < lanes.length; l++) {
        var lane = lanes[l];
        var dy = Math.abs(lane.y + lane.hgt / 2 - py);
        var laneNear = Math.max(0, 1 - dy / 140);
        for (var k = 0; k < lane.spans.length; k++) {
          var s = lane.spans[k];
          s.x += lane.speed * dt;
          if (s.x > w + 20) {
            // recycle to the left of the first span in this lane
            var first = lane.spans[0];
            for (var q = 1; q < lane.spans.length; q++) if (lane.spans[q].x < first.x) first = lane.spans[q];
            var ns = makeSpan(0);
            ns.x = first.x - ns.len - 18 - rnd() * 220;
            lane.spans[k] = s = ns;
          }
          var hit = px >= s.x && px <= s.x + s.len;
          var near = pStrength * (hit ? Math.max(0.35, laneNear) : laneNear * 0.35 * Math.max(0, 1 - Math.abs(s.x + s.len / 2 - px) / 420));
          s.glow += (near - s.glow) * Math.min(1, dt * 8 || 1);
          var a = s.a + s.glow * 0.4;
          if (s.kind === 0) {
            ctx.fillStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
            ctx.fillRect(s.x, lane.y, s.len, lane.hgt);
          } else if (s.kind === 1) {
            ctx.fillStyle = 'rgba(0,0,0,' + (a * 1.5).toFixed(3) + ')';
            ctx.fillRect(s.x, lane.y, s.len, lane.hgt);
          } else {
            ctx.globalAlpha = Math.min(1, a * 1.6);
            ctx.fillStyle = hatch;
            ctx.fillRect(s.x, lane.y, s.len, lane.hgt);
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1;
            ctx.strokeRect(s.x + 0.5, lane.y + 0.5, s.len - 1, lane.hgt - 1);
            ctx.globalAlpha = 1;
          }
        }
      }

      if (pStrength > 0 && px > -100 && px < w + 100) {
        ctx.fillStyle = 'rgba(255,255,255,' + (0.85 * pStrength).toFixed(3) + ')';
        ctx.fillRect(Math.round(px), 0, 1.5, h);
        if (pointer.inside && opts.label) {
          ctx.font = '500 12px "IBM Plex Mono", ui-monospace, monospace';
          var ms = Math.max(0, Math.round((px / w) * 1750));
          var label = 't+' + ms + ' ms';
          var lx = px + 8 + 90 > w ? px - 98 : px + 8;
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(lx - 4, Math.max(70, py - 34), 90, 20);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(label, lx + 2, Math.max(70, py - 34) + 14);
        }
      }
    }

    function loop(now) {
      if (!running) return;
      var dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      draw(dt);
      raf = requestAnimationFrame(loop);
    }
    function play() {
      if (running || !moving || !visible || document.hidden) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    }
    function pause() { running = false; cancelAnimationFrame(raf); }

    var ro = new ResizeObserver(resize);
    ro.observe(canvas);
    var io = new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (visible) play(); else pause();
    });
    io.observe(canvas);
    document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); else play(); });
    motion.addEventListener && motion.addEventListener('change', function (e) {
      moving = e.matches;
      if (moving) play(); else { pause(); draw(0); }
    });

    host.addEventListener('pointermove', function (e) {
      var r = canvas.getBoundingClientRect();
      pointer.tx = e.clientX - r.left;
      pointer.ty = e.clientY - r.top;
      if (!pointer.inside) { pointer.x = pointer.tx; pointer.y = pointer.ty; }
      pointer.inside = e.pointerType === 'mouse' || e.pointerType === 'pen';
      if (!running) draw(0);
    });
    host.addEventListener('pointerleave', function () { pointer.inside = false; });
  }

  if (window.ResizeObserver && window.IntersectionObserver) {
    var f1 = document.getElementById('field');
    var f2 = document.getElementById('field2');
    if (f1) new TraceField(f1, { seed: 7, label: true, autoPlayhead: true });
    if (f2) new TraceField(f2, { seed: 42, label: false, autoPlayhead: false, speed: 0.7 });
  }

  /* ---------- Trace band: draws when it scrolls into view; Replay restarts it ---------- */
  var trace = document.getElementById('trace');
  function replay() {
    trace.classList.remove('play');
    void trace.offsetWidth;
    trace.classList.add('play');
  }
  document.getElementById('replay').addEventListener('click', replay);

  /* ---------- Count the project figures up when they appear ---------- */
  function countUp(dt) {
    var original = dt.textContent;
    var m = original.match(/^([\d.]+)(.*)$/);
    if (!m || !moving) return;
    var target = parseFloat(m[1]);
    var decimals = (m[1].split('.')[1] || '').length;
    var suffix = m[2];
    if (target === 0) return;
    var t0 = performance.now();
    var dur = 1200;
    function frame(now) {
      var p = Math.min(1, (now - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      dt.textContent = (target * e).toFixed(decimals) + suffix;
      if (p < 1) requestAnimationFrame(frame);
      else dt.textContent = original;
    }
    requestAnimationFrame(frame);
  }

  /* ---------- Reveal sections as they come into view ---------- */
  document.querySelectorAll('.grid .card').forEach(function (el, n) { el.style.setProperty('--i', n); });
  document.querySelectorAll('.skills > div').forEach(function (el, n) { el.style.setProperty('--i', n); });

  var revealTargets = document.querySelectorAll('.block-head, .project, .grid, .skills, .contact, #trace');
  if (window.IntersectionObserver) {
    var reveal = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        reveal.unobserve(el);
        if (el === trace) { replay(); return; }
        el.classList.add('in');
        if (el.classList.contains('project')) el.querySelectorAll('.facts dt').forEach(countUp);
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.12 });
    revealTargets.forEach(function (el) { reveal.observe(el); });
  } else {
    revealTargets.forEach(function (el) { el.classList.add('in'); });
    trace.classList.add('play');
  }

  /* ---------- Scroll: top bar, page trace, current section, timeline, hero depth ---------- */
  var nav = document.getElementById('nav');
  var field = document.querySelector('.field');
  var contact = document.getElementById('contact');
  var heroInner = document.querySelector('.hero-inner');
  var name = document.getElementById('name');
  var timeline = document.getElementById('timeline');
  var tlItems = timeline ? timeline.querySelectorAll('li') : [];
  var strip = document.getElementById('pagetrace');
  var navLinks = {};
  document.querySelectorAll('.nav nav a').forEach(function (a) { navLinks[a.getAttribute('href').slice(1)] = a; });

  var parts = [field].concat(Array.prototype.slice.call(document.querySelectorAll('[data-trace]')));
  var bars = parts.map(function () {
    var s = document.createElement('span');
    strip.appendChild(s);
    return s;
  });
  function sizeStrip() {
    parts.forEach(function (p, n) { bars[n].style.setProperty('--g', Math.max(1, p.offsetHeight)); });
  }

  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }
  function update() {
    ticking = false;
    var y = window.scrollY;
    var vh = window.innerHeight;
    var navH = nav.offsetHeight;
    var fieldBottom = field.getBoundingClientRect().bottom;
    var contactTop = contact.getBoundingClientRect().top;

    var overField = fieldBottom > navH;
    var overContact = contactTop <= navH;
    nav.classList.toggle('cobalt', overContact || (overField && y > 40));
    nav.classList.toggle('solid', !overField && !overContact);

    // Page trace: how far through each section the reader is
    var mid = vh * 0.5;
    var current = null;
    parts.forEach(function (p, n) {
      var r = p.getBoundingClientRect();
      var prog = Math.min(1, Math.max(0, (mid - r.top) / r.height));
      bars[n].style.setProperty('--p', prog.toFixed(3));
      if (r.top <= mid && r.bottom > mid) current = p.id;
    });
    Object.keys(navLinks).forEach(function (id) {
      if (id === current) navLinks[id].setAttribute('aria-current', 'true');
      else navLinks[id].removeAttribute('aria-current');
    });

    if (timeline) {
      var tr = timeline.getBoundingClientRect();
      var tp = Math.min(1, Math.max(0, (vh * 0.75 - tr.top) / tr.height));
      timeline.style.setProperty('--tl', moving ? tp.toFixed(3) : 1);
      tlItems.forEach(function (li) {
        li.classList.toggle('on', !moving || li.getBoundingClientRect().top + 18 < vh * 0.75);
      });
    }

    // Depth: the name drifts slower than the page as the hero leaves
    if (moving && y < vh * 1.2) {
      name.style.transform = 'translate3d(0,' + (y * 0.22).toFixed(1) + 'px,0)';
      heroInner.style.opacity = Math.max(0, 1 - y / (vh * 0.9)).toFixed(3);
    } else if (!moving) {
      name.style.transform = '';
      heroInner.style.opacity = '';
    }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', function () { sizeStrip(); onScroll(); });
  window.addEventListener('load', function () { sizeStrip(); update(); });
  sizeStrip();
  update();

  /* ---------- Pointer: screenshots tilt toward you, cards light up, buttons lean in ---------- */
  function pointerEffects() {
    document.querySelectorAll('.project .shot').forEach(function (shot) {
      shot.addEventListener('pointermove', function (e) {
        if (!moving || !finePointer.matches) return;
        var r = shot.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width;
        var yy = (e.clientY - r.top) / r.height;
        shot.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
        shot.style.setProperty('--my', (yy * 100).toFixed(1) + '%');
        shot.style.transform = 'perspective(1000px) rotateY(' + ((x - 0.5) * 7).toFixed(2) + 'deg) rotateX(' + ((0.5 - yy) * 6).toFixed(2) + 'deg) scale(1.015)';
      });
      shot.addEventListener('pointerleave', function () { shot.style.transform = ''; });
    });

    document.querySelectorAll('.card').forEach(function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
        card.style.setProperty('--my', (e.clientY - r.top) + 'px');
      });
    });

    document.querySelectorAll('.btn, .contact-links .mail').forEach(function (b) {
      b.addEventListener('pointermove', function (e) {
        if (!moving || !finePointer.matches) return;
        var r = b.getBoundingClientRect();
        var dx = e.clientX - (r.left + r.width / 2);
        var dy = e.clientY - (r.top + r.height / 2);
        b.style.transform = 'translate(' + (dx * 0.18).toFixed(1) + 'px,' + (dy * 0.28).toFixed(1) + 'px)';
      });
      b.addEventListener('pointerleave', function () { b.style.transform = ''; });
    });
  }
  pointerEffects();
})();
