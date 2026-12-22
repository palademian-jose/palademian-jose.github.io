/* The cobalt field: span bars streaming across a canvas, as if a trace were being recorded.
   Nine of the bars are "ours". As the visitor scrolls they leave the stream and settle
   exactly onto the nine project bars of #trace, then the real DOM bars take over.

   Everything is drawn from three things: time (the stream drifts), scroll position (how far
   each of the nine has settled) and the pointer (a playhead that lights the bars it crosses).
   Without canvas support, or without this file, the page is complete: the bars in #trace are
   ordinary elements and stay visible.

   Exposes window.portfolioField = { supported, replay, inspect }. */
(function () {
  'use strict';

  const api = window.portfolioField = {
    supported: false,
    replay: function () { return false; },  // true when a replay started
    inspect: function () { return []; }     // where the nine bars are now, in viewport pixels
  };

  const probe = document.createElement('canvas');
  if (!probe.getContext || !probe.getContext('2d') || !window.ResizeObserver ||
      !window.IntersectionObserver || !window.matchMedia) return;

  const motionQuery = window.matchMedia('(prefers-reduced-motion: no-preference)');

  /* ---------- Small maths ---------- */
  const clamp01 = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
  const mix = function (a, b, t) { return a + (b - a) * t; };
  const smooth = function (v) { v = clamp01(v); return v * v * (3 - 2 * v); };
  // Leaves gently, then spends most of its time slowing down: the "settling into place" curve.
  const settleEase = function (t, lead, tail) {
    t = clamp01(t);
    return 1 - Math.pow(1 - Math.pow(t, lead), tail);
  };
  // Frame-rate independent smoothing factor
  const follow = function (rate, dt) { return 1 - Math.exp(-rate * dt); };

  /* ---------- Kinds of bar: the same code as the rest of the page ---------- */
  const SOLID = 0, BLACK = 1, HATCH = 2, OUTLINE = 3;
  // How strongly each kind has to be drawn to look equally present on cobalt
  const WEIGHT = [1, 1.7, 1.55, 1.8];

  // Three depths: far bars are thin, slow and faint; near bars are thick, quick and clearer.
  const DEPTHS = [
    { size: 5, speed: 8, alphaMin: 0.07, alphaMax: 0.13, lenMin: 50, lenMax: 230 },
    { size: 11, speed: 19, alphaMin: 0.08, alphaMax: 0.17, lenMin: 40, lenMax: 300 },
    { size: 18, speed: 36, alphaMin: 0.10, alphaMax: 0.23, lenMin: 36, lenMax: 380 }
  ];

  const RUSH = 1.1;          // seconds for the opening rush
  const DOCK = 0.86;         // share of a bar's journey spent moving; the rest hands over to the DOM bar
  const REPLAY = 1.6;        // seconds

  function Field(canvas, opts) {
    const ctx = canvas.getContext('2d');
    const host = opts.host;

    let w = 0, h = 0, dpr = 1, rawDpr = 0;
    let maxDpr = 2, pace = 16;        // sharpness limit, lowered once if frames keep coming late
    let lanes = [];
    let moving = motionQuery.matches;
    let visible = false, running = false, raf = 0, last = 0;
    let age = opts.rush ? 0 : RUSH;   // seconds since the opening began
    let boost = 0, lastScroll = window.scrollY;

    // Playhead: follows the mouse, or sweeps slowly by itself
    const head = { x: -40, y: 0, power: 0, inside: false, mx: 0, my: 0 };

    // Text to keep clear, as a soft low-resolution mask in host coordinates
    const quiet = document.createElement('canvas');
    let quietH = 0;
    const hatch = document.createElement('canvas');   // one long hatched strip, cut to length per bar
    const beam = document.createElement('canvas');    // the playhead's vertical fall-off

    // Document positions, measured on resize and derived from scrollY while scrolling
    let hostTop = 0, hostH = 0;
    const handoff = opts.trace ? new Handoff(opts.trace) : null;

    let seed = opts.seed;
    const rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    /* ---------- Building the stream ---------- */
    // A lane is a belt: its bars keep their spacing and the whole belt wraps around.
    function build() {
      seed = opts.seed;
      lanes = [];
      const phone = w < 720;
      const scale = phone ? 0.8 : 1;
      const gap = phone ? 11 : 9;
      const count = handoff ? handoff.bars.length : 0;
      let own = 0, y = 4, previous = -1;
      while (y < h) {
        // The nine are spread evenly from top to bottom, in order, so their paths never tangle
        const mine = own < count && y >= h * (0.09 + 0.8 * own / Math.max(1, count - 1)) ? own++ : -1;
        let depth = 2;
        if (mine < 0) {
          const r = rnd();
          depth = r < 0.42 ? 0 : r < 0.76 ? 1 : 2;
          if (depth === previous && depth > 0) depth--;
        }
        previous = depth;
        const d = DEPTHS[depth];
        const lane = {
          y: Math.round(y), size: Math.round(d.size * scale),
          speed: d.speed * (0.75 + rnd() * 0.5) * opts.speed * scale,
          rush: 0.9 + rnd() * 0.5,
          at: 0, pace: 1, length: 0, longest: 0, own: mine, bars: []
        };
        let x = 0;
        if (mine >= 0) {
          const b = handoff.bars[mine];
          b.streamW = Math.max(56, Math.min(300, b.w * 0.55)) * (b.kind === OUTLINE ? 0.8 : 1);
          b.streamH = lane.size;
          lane.bars.push({ x: 0, len: b.streamW, kind: b.kind, alpha: 0.42, glow: 0, own: mine });
          lane.longest = b.streamW;
          x = b.streamW + 40 + rnd() * 160;
        }
        const need = w + 60 + (mine >= 0 ? 0 : d.lenMax * scale);
        while (x < need + lane.longest) {
          const r = rnd();
          const len = (d.lenMin + Math.pow(rnd(), 1.7) * (d.lenMax - d.lenMin)) * scale;
          lane.bars.push({
            x: x, len: len,
            kind: r < 0.54 ? SOLID : r < 0.8 ? BLACK : HATCH,
            alpha: mix(d.alphaMin, d.alphaMax, rnd()) * opts.alpha,
            glow: 0, own: -1
          });
          lane.longest = Math.max(lane.longest, len);
          x += len + 20 + rnd() * 240 * scale;
        }
        lane.length = x;
        lane.at = mine >= 0 ? lane.longest + rnd() * w * 0.75 : rnd() * x;
        lanes.push(lane);
        y += lane.size + gap;
      }
    }

    // White diagonal stripes measured from the bar's own top left corner: the same geometry
    // as the repeating-linear-gradient(135deg, ...) on the page.
    function buildSprites() {
      const sw = Math.ceil(w) + 8, sh = 64;
      hatch.width = Math.round(sw * dpr);
      hatch.height = Math.round(sh * dpr);
      const hc = hatch.getContext('2d');
      hc.scale(dpr, dpr);
      hc.fillStyle = '#ffffff';
      hc.beginPath();
      const step = (handoff ? handoff.period : 7) * Math.SQRT2, on = (handoff ? handoff.stripe : 2) * Math.SQRT2;
      for (let x = 0; x < sw + sh; x += step) {
        hc.moveTo(x, 0); hc.lineTo(x + on, 0); hc.lineTo(x + on - sh, sh); hc.lineTo(x - sh, sh); hc.closePath();
      }
      hc.fill();

      beam.width = 1; beam.height = 256;
      const bc = beam.getContext('2d');
      const g = bc.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.3, 'rgba(255,255,255,0.35)');
      g.addColorStop(0.5, 'rgba(255,255,255,1)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.35)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      bc.fillStyle = g;
      bc.fillRect(0, 0, 1, 256);
    }

    // For every 8 px cell: how close is it to text? That much is erased from the bars.
    function buildQuiet(top, side) {
      const rects = [];
      const range = document.createRange();
      opts.quiet.forEach(function (q) {
        if (q.wide && w < 760) return;
        document.querySelectorAll(q.select).forEach(function (el) {
          range.selectNodeContents(el);   // the text itself, not the full-width block around it
          const r = range.getBoundingClientRect();
          // The top bar is fixed: what counts is the text under it before any scrolling
          const from = q.fixed ? 0 : top;
          if (r.width) rects.push({ l: r.left - side - (q.before || 0), r: r.right - side, t: r.top - from, b: r.bottom - from, s: q.strength, f: q.feather || 76 });
        });
      });
      const cell = 8;
      const maxBottom = rects.reduce(function (m, r) { return Math.max(m, r.b); }, 0);
      quietH = rects.length ? Math.ceil((maxBottom + 90) / cell) * cell : 0;
      if (!quietH) return;
      const cols = Math.ceil(w / cell), rows = quietH / cell;
      quiet.width = cols; quiet.height = rows;
      const qc = quiet.getContext('2d');
      const img = qc.createImageData(cols, rows);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const x = (i + 0.5) * w / cols, y = (j + 0.5) * cell;
          let a = 0;
          for (let k = 0; k < rects.length; k++) {
            const r = rects[k];
            const dx = Math.max(r.l - x, 0, x - r.r), dy = Math.max(r.t - y, 0, y - r.b);
            a = Math.max(a, r.s * smooth(1 - (Math.sqrt(dx * dx + dy * dy) - r.f * 0.13) / r.f));
          }
          img.data[(j * cols + i) * 4 + 3] = Math.round(a * 255);
        }
      }
      qc.putImageData(img, 0, 0);
    }

    // The only place that reads layout. Runs on resize and a few known moments, never per frame.
    function measure() {
      const r = host.getBoundingClientRect();
      hostTop = r.top + window.scrollY;
      hostH = r.height;
      if (handoff) handoff.measure(h, canvas.getBoundingClientRect().left);
      buildQuiet(r.top, r.left);
    }

    function resize() {
      const cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (!cw || !ch) return;
      rawDpr = window.devicePixelRatio || 1;
      const nextDpr = Math.min(rawDpr, maxDpr);
      const resized = cw !== w || ch !== h;
      const redraw = resized || nextDpr !== dpr;
      w = cw; h = ch; dpr = nextDpr;
      measure();
      if (redraw) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        buildSprites();
      }
      if (resized) build();
      if (moving && handoff) handoff.snap(window.scrollY);
      draw(0);
    }

    /* ---------- Drawing ---------- */
    function paint(kind, x, y, len, size, alpha, edge) {
      ctx.globalAlpha = alpha > 1 ? 1 : alpha;
      if (kind === SOLID) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, len, size); return; }
      if (kind === BLACK) { ctx.fillStyle = '#000000'; ctx.fillRect(x, y, len, size); return; }
      if (kind === HATCH && len > 1) {
        const cut = Math.min(len, w);
        ctx.drawImage(hatch, 0, 0, cut * dpr, size * dpr, x, y, cut, size);
      }
      // Frame, drawn inside the bar like an inset box-shadow
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, len, edge);
      ctx.fillRect(x, y + size - edge, len, edge);
      ctx.fillRect(x, y + edge, edge, size - 2 * edge);
      ctx.fillRect(x + len - edge, y + edge, edge, size - 2 * edge);
    }

    function draw(dt) {
      const scroll = window.scrollY;
      // Where the sticky canvas is in the viewport, without asking the layout
      const top = hostTop - scroll;
      const canvasTop = !moving || !opts.sticky ? top : top > 0 ? top : Math.min(0, top + hostH - h);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);

      if (dt > 0) {
        age += dt;
        // Scrolling pushes the stream along a little, then it relaxes
        const v = Math.min(3, Math.abs(scroll - lastScroll) / dt / 700);
        boost += (v - boost) * follow(v > boost ? 9 : 2.5, dt);
      }
      lastScroll = scroll;

      if (handoff && moving) handoff.update(scroll, dt);
      const panelTop = handoff && moving ? handoff.top - scroll - canvasTop : h * 2;
      const panelBottom = panelTop + (handoff ? handoff.height : 0);

      movePlayhead(dt, canvasTop, panelTop);

      const braking = moving ? Math.pow(1 - clamp01(age / RUSH), 4) : 0;
      const kGlow = dt > 0 ? follow(head.inside ? 12 : 6, dt) : 0;

      for (let l = 0; l < lanes.length; l++) {
        const lane = lanes[l];
        const mid = lane.y + lane.size / 2;
        // Bars that the panel is about to reach step aside, just ahead of its top edge
        const cleared = smooth((mid - panelTop + 120) / 110) * (1 - smooth((mid - panelBottom - 8) / 70));
        // A lane holds still while its own bar is away, so the bar has a fixed place to return to
        const away = lane.own >= 0 && handoff.bars[lane.own].p > 0;
        if (dt > 0) {
          lane.pace += ((away ? 0 : 1) - lane.pace) * follow(7, dt);
          lane.at = (lane.at + lane.speed * (1 + boost) * lane.pace * dt) % lane.length;
        }
        const rushed = braking * lane.rush * (w * 1.15 + lane.longest);
        const shift = cleared * cleared * 180 - lane.longest - rushed;
        const stretch = rushed * 0.18;
        const nearHead = head.power * smooth(1 - Math.abs(mid - head.y) / 190);

        for (let k = 0; k < lane.bars.length; k++) {
          const b = lane.bars[k];
          let x = b.x + lane.at;
          if (x >= lane.length) x -= lane.length;
          x += shift;
          if (b.own >= 0) {
            const mine = handoff.bars[b.own];
            mine.x0 = x - cleared * cleared * 180; mine.y0 = lane.y;
          }
          if (x > w || x + b.len < 0) { if (b.own < 0) { b.glow = 0; continue; } }
          const lit = head.x >= x && head.x <= x + b.len ? 0.3 * head.power + 0.7 * nearHead : 0;
          b.glow += (lit - b.glow) * (lit > b.glow ? kGlow : kGlow * 0.35);
          if (b.own >= 0) { handoff.bars[b.own].glow = b.glow; continue; }
          const alpha = (b.alpha + b.glow * 0.46) * (1 - cleared) * WEIGHT[b.kind];
          if (alpha > 0.004) paint(b.kind, x - stretch, lane.y, b.len + stretch, lane.size, alpha, 1);
        }
      }

      if (handoff && moving) handoff.draw(paint, scroll + canvasTop, dpr);
      else if (handoff) handoff.drawStill(paint);

      // Quieten everything that lies behind text
      const hush = handoff && handoff.done ? Math.min(quietH, handoff.top - hostTop) : quietH;
      if (hush > 8 && top - canvasTop + hush > 0) {
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-out';
        ctx.drawImage(quiet, 0, 0, quiet.width, hush / 8, 0, top - canvasTop, w, hush);
        ctx.globalCompositeOperation = 'source-over';
      }

      if (head.power > 0.01) {
        const line = Math.round(head.x * dpr) / dpr;
        const end = Math.min(h, panelTop);
        if (end > 0) {
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = 0.2 * head.power;
          ctx.fillRect(line, 0, 1, end);
          ctx.save();
          ctx.beginPath(); ctx.rect(line - 1, 0, 4, end); ctx.clip();
          ctx.globalAlpha = 0.8 * head.power;
          ctx.drawImage(beam, line, head.y - 220, 1.5, 440);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;

      // A still frame ends at the fold: fade its lower edge instead of cutting bars in half
      if (!moving && opts.sticky) {
        ctx.globalCompositeOperation = 'destination-out';
        const g = ctx.createLinearGradient(0, h - 160, 0, h);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.fillStyle = g;
        ctx.fillRect(0, h - 160, w, 160);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    function movePlayhead(dt, canvasTop, panelTop) {
      if (!moving || dt <= 0) { if (!moving) head.power = 0; return; }
      let power = 0;
      if (head.inside) {
        const k = follow(11, dt);
        head.x += (head.mx - head.x) * k;
        head.y += (head.my - canvasTop - head.y) * k;
        power = opts.playhead;
      } else if (opts.auto && age > RUSH) {
        head.x += w / 15 * dt;
        head.y += (h * 0.3 - head.y) * follow(1.5, dt);
        if (head.x > w * 1.12) head.x = -w * 0.06;
        power = opts.auto;
      }
      // It belongs to the stream, so it goes when the panel has taken over the screen
      power *= smooth((panelTop - h * 0.12) / (h * 0.35));
      head.power += (power - head.power) * follow(5, dt);
    }

    /* ---------- Running only when it can be seen ---------- */
    function loop(now) {
      if (!running) return;
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      pace += (Math.min(100, now - last) - pace) * 0.02;
      last = now;
      if (pace > 28 && age > 3 && maxDpr > 1.25) { maxDpr = 1.25; resize(); }
      if ((window.devicePixelRatio || 1) !== rawDpr) resize();
      try { draw(dt); } catch (err) {
        // Never leave the project bars hidden behind a broken canvas
        pause(); moving = false; if (handoff) handoff.stop();
        throw err;
      }
    }
    function play() {
      if (running || !moving || !visible || document.hidden || !w) return;
      running = true;
      lastScroll = window.scrollY;
      last = performance.now();
      if (handoff) handoff.snap(lastScroll);
      raf = requestAnimationFrame(loop);
    }
    function pause() {
      running = false;
      cancelAnimationFrame(raf);
      if (handoff && moving) handoff.snap(window.scrollY);
    }

    function setMotion(on) {
      pause();
      moving = on;
      age = RUSH;
      // A still picture scrolls away with the hero instead of staying behind the trace
      if (opts.sticky) canvas.style.position = on ? '' : 'absolute';
      if (handoff) { if (on) handoff.start(); else handoff.stop(); }
      if (w) { measure(); if (on && handoff) handoff.snap(window.scrollY); draw(0); }
      play();
    }

    /* ---------- Wiring ---------- */
    if (handoff && moving) handoff.start();
    if (!moving && opts.sticky) canvas.style.position = 'absolute';

    const sizes = new ResizeObserver(resize);
    sizes.observe(canvas);
    sizes.observe(host);
    new IntersectionObserver(function (entries) {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) play(); else pause();
    }).observe(canvas);

    document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); else play(); });
    if (motionQuery.addEventListener) motionQuery.addEventListener('change', function (e) { setMotion(e.matches); });
    window.addEventListener('beforeprint', function () { if (handoff) handoff.stop(); });
    window.addEventListener('afterprint', function () { if (handoff && moving) { handoff.start(); handoff.snap(window.scrollY); } });
    canvas.addEventListener('contextrestored', function () { w = 0; resize(); });

    // Text changes width while fonts load and while the name opens up, without resizing the host
    const settleLayout = function () { if (w) { measure(); if (!running) draw(0); } };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(settleLayout);
    window.addEventListener('load', function () { settleLayout(); setTimeout(settleLayout, 1800); });

    host.addEventListener('pointermove', function (e) {
      head.inside = e.pointerType !== 'touch';
      head.mx = e.clientX;
      head.my = e.clientY;
    }, { passive: true });
    host.addEventListener('pointerleave', function () { head.inside = false; });

    this.replay = function () {
      if (!handoff || !running) return false;
      return handoff.replay();
    };
    this.inspect = function () { return handoff ? handoff.inspect() : []; };
  }

  /* ---------- The hand-off: nine bars from the stream to the trace ---------- */
  function Handoff(trace) {
    const self = this;
    const spans = Array.prototype.slice.call(trace.querySelectorAll('.span'));
    this.top = 0;       // document position of the panel
    this.height = 0;
    this.done = false;  // all nine have landed
    this.stripe = 2; this.period = 7; this.edge = 1.5;
    let on = false, settled = false, shownSettle = -1, clock = -1, checked = false, scrollNow = 0;
    let vh = 1, left = 0;

    this.bars = spans.map(function (span, n) {
      const c = span.classList;
      return {
        span: span, el: span.querySelector('.s-bar i'),
        order: parseFloat(span.style.getPropertyValue('--d')) || n,
        kind: c.contains('root') ? OUTLINE : c.contains('b') ? BLACK : c.contains('c') ? HATCH : SOLID,
        x: 0, y: 0, w: 0, h: 0,            // where the DOM bar is: canvas x, document y
        x0: 0, y0: 0, streamW: 80, streamH: 18,  // where it is in the stream
        from: 0, to: 0,                    // panel positions between which it travels
        p: 0, glow: 0, dock: -1
      };
    });
    const bars = this.bars;
    const now = { x: 0, y: 0, w: 0, h: 0 };  // scratch, so nothing is allocated per frame

    this.measure = function (viewH, canvasLeft) {
      vh = viewH;
      left = canvasLeft;
      const sy = window.scrollY;
      const t = trace.getBoundingClientRect();
      self.top = t.top + sy;
      self.height = t.height;
      for (let n = 0; n < bars.length; n++) {
        const b = bars[n];
        const r = b.el.getBoundingClientRect();
        b.x = r.left - left; b.y = r.top + sy; b.w = r.width; b.h = r.height;
        const down = b.y + b.h / 2 - self.top;
        // Settled at the latest when the bar itself is 25% up from the bottom edge
        b.to = vh * 0.75 - down;
      }
      // Where the whole panel fits the screen, land closer together, the last one when the panel's
      // top is a third of the way down: bars that travel in step keep their order and never pile up.
      const count = bars.length - 1;
      const fits = bars[count].to > vh * 0.1;
      for (let n = 0; n <= count; n++) {
        const b = bars[n];
        if (fits) b.to = vh * mix(0.52, 0.33, n / Math.max(1, count));
        // Leaves about half a screen earlier, but never before the visitor has started to scroll
        b.from = Math.max(b.to + vh * 0.12, Math.min(b.to + vh * 0.62, self.top - vh * (0.03 + 0.012 * n)));
      }
      readStyle();
    };

    // Stripe and outline sizes come from the stylesheet, so canvas and DOM bars stay identical
    const readStyle = function () {
      const c = trace.querySelector('.span.c .s-bar i'), o = trace.querySelector('.span.root .s-bar i');
      const stripes = c && getComputedStyle(c).backgroundImage.match(/[\d.]+(?=px)/g);
      if (stripes && stripes.length > 2) {
        self.stripe = parseFloat(stripes[1]) || self.stripe;
        self.period = parseFloat(stripes[stripes.length - 1]) || self.period;
      }
      const line = o && getComputedStyle(o).boxShadow.match(/[\d.]+(?=px)/g);
      if (line && line.length === 4) self.edge = parseFloat(line[3]) || self.edge;
    };

    const target = function (b, scroll) { return clamp01((b.from - (self.top - scroll)) / (b.from - b.to)); };

    // During a replay each bar bursts out in turn and comes back, whatever the scroll position
    const replayed = function (b) {
      const out = clamp01((clock - b.order * 0.018) / 0.42);
      const back = clamp01((clock - 0.46 - b.order * 0.04) / 0.8);
      return back > 0 ? back : 1 - out;
    };

    this.update = function (scroll, dt) {
      scrollNow = scroll;
      if (clock >= 0) { clock += dt; if (clock > REPLAY) clock = -1; }
      const k = follow(14, dt);
      let sum = 0;
      for (let n = 0; n < bars.length; n++) {
        const b = bars[n];
        const goal = target(b, scroll);
        if (clock >= 0) b.p = Math.min(goal, replayed(b));
        // Following the scroll with a little weight smooths wheel steps and turns jumps into a flight
        else if (Math.abs(goal - b.p) < 0.002) b.p = goal;
        else b.p += (goal - b.p) * k;
        sum += b.p;
      }
      // Look once more at the real bars just before the first one lands
      if (sum > 0.4 && !checked) { checked = true; self.measure(vh, left); }
      else if (sum === 0) checked = false;
      show(sum / bars.length);
    };

    // Tell the page where we are. DOM bars fade in over the canvas bars once those have arrived.
    const show = function (progress) {
      let docked = 0;
      for (let n = 0; n < bars.length; n++) {
        const b = bars[n];
        const dock = smooth((b.p - DOCK) / (1 - DOCK));
        if (dock !== b.dock) {
          b.el.style.opacity = dock === 0 || dock === 1 ? dock : dock.toFixed(3);
          if ((dock === 1) !== (b.dock === 1)) b.span.classList.toggle('docked', dock === 1);
          b.dock = dock;
        }
        if (dock === 1) docked++;
      }
      const all = docked === bars.length;
      if (all !== settled) { settled = self.done = all; trace.classList.toggle('settled', all); }
      if (Math.abs(progress - shownSettle) > 0.002 || (all && shownSettle !== 1)) {
        shownSettle = all ? 1 : progress;
        trace.style.setProperty('--settle', shownSettle.toFixed(3));
      }
    };

    // Position at progress p. Height, side and width run on slightly different curves, so a bar
    // drops towards its row, slides along it and then draws itself out to full length.
    const place = function (b, p, offset) {
      const t = p / DOCK;
      const ey = settleEase(t, 1.5, 3);
      const ex = settleEase(t, 1.9, 3.4);
      const ew = settleEase((t - 0.22) / 0.78, 1.6, 3);
      now.x = mix(b.x0, b.x, ex);
      now.y = mix(b.y0, b.y - offset, ey);
      now.w = mix(b.streamW, b.w, ew);
      now.h = mix(b.streamH, b.h, ey);
    };

    this.draw = function (paint, offset, px) {
      for (let n = 0; n < bars.length; n++) {
        const b = bars[n];
        if (b.dock === 1) continue;   // the DOM bar is showing
        place(b, b.p, offset);
        if (b.p >= DOCK) {
          // Browsers paint boxes on whole device pixels, so do the same while the DOM bar fades in
          const right = Math.round((now.x + now.w) * px) / px, bottom = Math.round((now.y + now.h) * px) / px;
          now.x = Math.round(now.x * px) / px; now.y = Math.round(now.y * px) / px;
          now.w = right - now.x; now.h = bottom - now.y;
        }
        const strength = mix(0.42 * WEIGHT[b.kind] + b.glow * 0.4, 1, smooth(b.p / 0.7));
        paint(b.kind, now.x, now.y, now.w, now.h, strength, mix(1, self.edge, b.p));
      }
    };
    this.drawStill = function (paint) {
      for (let n = 0; n < bars.length; n++) {
        const b = bars[n];
        paint(b.kind, b.x0, b.y0, b.streamW, b.streamH, 0.3 * WEIGHT[b.kind], 1);
      }
    };

    // Jump straight to where the scroll position says we should be (page load, resize, coming back)
    this.snap = function (scroll) {
      if (!on) return;
      clock = -1;
      scrollNow = scroll;
      let sum = 0;
      for (let n = 0; n < bars.length; n++) sum += bars[n].p = target(bars[n], scroll);
      show(sum / bars.length);
    };
    this.start = function () { on = true; trace.classList.add('handoff'); };
    // Give the trace back to plain HTML and CSS
    this.stop = function () {
      on = false; settled = self.done = false; shownSettle = -1; clock = -1;
      trace.classList.remove('handoff', 'settled');
      trace.style.removeProperty('--settle');
      bars.forEach(function (b) { b.p = 0; b.dock = -1; b.el.style.opacity = ''; b.span.classList.remove('docked'); });
    };
    this.replay = function () {
      if (!on) return false;
      clock = 0;
      return true;
    };
    this.inspect = function () {
      return bars.map(function (b) {
        place(b, b.p, scrollNow);
        return { p: b.p, x: now.x + left, y: now.y, w: now.w, h: now.h };
      });
    };
  }

  /* ---------- The two fields on the page ---------- */
  const hero = document.getElementById('field');
  const wrap = document.getElementById('field-wrap');
  const trace = document.getElementById('trace');
  if (hero && wrap && trace && trace.querySelector('.s-bar i')) {
    const field = new Field(hero, {
      host: wrap, trace: trace, sticky: true, seed: 11, speed: 1, alpha: 1,
      rush: window.scrollY < window.innerHeight * 0.5, playhead: 1, auto: 0.5,
      quiet: [
        { select: '#hero h1 .line', strength: 0.8 },
        { select: '#hero .role, #hero .lede, #hero .sub, #hero .cta, #hero .reading', strength: 0.92 },
        { select: '.nav .brand, .nav-links a', strength: 0.75, feather: 30, fixed: true },
        { select: '.trace-title, .trace-foot p', strength: 0.85, feather: 14 },
        { select: '.legend .k', strength: 0.85, feather: 14, before: 34 },   // with the colour swatch
        { select: '.trace .s-name', strength: 0.85, feather: 14, wide: true }   // on phones names touch their bars
      ]
    });
    api.supported = true;
    api.replay = field.replay;
    api.inspect = field.inspect;
  }

  const contactCanvas = document.getElementById('field2');
  const contact = document.getElementById('contact');
  if (contactCanvas && contact) {
    new Field(contactCanvas, {
      host: contact, trace: null, sticky: false, seed: 42, speed: 0.55, alpha: 0.8,
      rush: false, playhead: 0.6, auto: 0,
      quiet: [{ select: '.contact-line, .contact-mail, .contact-links', strength: 0.92 }]
    });
  }
})();
