'use strict';
/* Γραφήματα σε pixel art, χωρίς εξωτερικές βιβλιοθήκες.
   Η καμπύλη ζωγραφίζεται σε πλέγμα από «κελιά» και μεγεθύνεται, το κείμενο μπαίνει από πάνω σε πλήρη ανάλυση. */
const Charts = (() => {
  const { rgb, dither } = Sprites;
  const MIN = 60e3, HOUR = 36e5, DAY = 864e5;
  const css = name => getComputedStyle(document.body).getPropertyValue(name).trim();
  const pad = n => String(n).padStart(2, '0');

  /** Στρογγυλές τιμές για τον κάθετο άξονα. */
  function niceTicks(lo, hi, count) {
    const raw = (hi - lo) / count || 1, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag, out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toFixed(6));
    return out;
  }

  const TIME_STEPS = [MIN, 5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR,
    DAY, 2 * DAY, 4 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 60 * DAY, 90 * DAY, 180 * DAY, 365 * DAY];
  const MONTHS = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];

  function timeTicks(from, to, maxCount) {
    const step = TIME_STEPS.find(s => (to - from) / s <= maxCount) || 365 * DAY, out = [];
    const d = new Date(from);
    if (step >= 30 * DAY) {
      const months = Math.round(step / (30 * DAY));
      d.setDate(1); d.setHours(0, 0, 0, 0);
      while (d.getMonth() % Math.min(12, months)) d.setMonth(d.getMonth() - 1);
      for (; d <= to; d.setMonth(d.getMonth() + months)) if (d >= from) out.push({ t: +d, label: `${MONTHS[d.getMonth()]} ${pad(d.getFullYear() % 100)}` });
    } else if (step >= DAY) {
      d.setHours(0, 0, 0, 0);
      for (; d <= to; d.setDate(d.getDate() + step / DAY)) if (d >= from) out.push({ t: +d, label: `${d.getDate()}/${d.getMonth() + 1}` });
    } else {
      d.setHours(0, 0, 0, 0);
      const base = +d;
      for (let t = base + Math.ceil((from - base) / step) * step; t <= to; t += step) {
        const x = new Date(t), midnight = !x.getHours() && !x.getMinutes();
        out.push({ t, label: midnight ? `${x.getDate()}/${x.getMonth() + 1}` : `${pad(x.getHours())}:${pad(x.getMinutes())}`, strong: midnight });
      }
    }
    return out;
  }

  /** Θέση του πιο κοντινού σημείου στη χρονική στιγμή t. */
  function nearest(points, t) {
    if (!points.length) return -1;
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (points[m].t < t) lo = m; else hi = m; }
    return Math.abs(points[lo].t - t) <= Math.abs(points[hi].t - t) ? lo : hi;
  }

  /** Σχεδιάζει γραμμή και γέμισμα σε πλέγμα cols × rows. Επιστρέφει canvas. */
  function plot({ cols, rows, points, ghost = [], x, y, color, muted, gap }) {
    const c = document.createElement('canvas');
    c.width = cols; c.height = rows;
    const g = c.getContext('2d'), img = g.createImageData(cols, rows), d = img.data;
    const set = (i, j, col, a) => {
      if (i < 0 || j < 0 || i >= cols || j >= rows) return;
      const k = (j * cols + i) * 4;
      d[k] = col[0]; d[k + 1] = col[1]; d[k + 2] = col[2]; d[k + 3] = a;
    };

    const trace = (pts, cell) => {   // Bresenham από σημείο σε σημείο, με διακοπή όπου λείπουν μετρήσεις
      let prev = null;
      pts.forEach(p => {
        const i = Math.round(x(p.t)), j = Math.round(y(p.v));
        if (!prev || p.t - prev.t > gap) { cell(i, j, 0); prev = { t: p.t, i, j }; return; }
        let { i: a, j: b } = prev;
        const dx = Math.abs(i - a), dy = -Math.abs(j - b), sx = a < i ? 1 : -1, sy = b < j ? 1 : -1;
        let err = dx + dy, n = 0;
        while (a !== i || b !== j) {
          const e2 = 2 * err;
          if (e2 >= dy) { err += dy; a += sx; }
          if (e2 <= dx) { err += dx; b += sy; }
          cell(a, b, n++);
        }
        prev = { t: p.t, i, j };
      });
    };

    const tops = new Map(), line = [];
    trace(points, (i, j) => { line.push([i, j]); if (!tops.has(i) || tops.get(i) > j) tops.set(i, j); });
    const main = rgb(color);
    tops.forEach((top, i) => {
      for (let j = top + 1; j < rows; j++) {
        const t = 0.6 * (1 - (j - top) / Math.max(6, rows - top));
        if (dither(i, j, t)) set(i, j, main, 88);
      }
    });
    if (ghost.length) { const m = rgb(muted); trace(ghost, (i, j) => { if ((i + j) % 3) set(i, j, m, 210); }); }
    line.forEach(([i, j]) => set(i, j, main, 255));
    g.putImageData(img, 0, 0);
    return c;
  }

  class Chart {
    /** opts: color (μεταβλητή CSS), dec, unit, bounds [min,max], onHover(t), onZoom(from,to), onKey(ενέργεια), format(τιμή, δεκαδικά), formatTime(t) */
    constructor(box, opts) {
      this.box = box; this.o = opts; this.points = []; this.ghost = []; this.events = []; this.limits = [];
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('role', 'img');
      this.tip = document.createElement('div');
      this.tip.className = 'tip'; this.tip.hidden = true;
      this.tipValue = document.createElement('b'); this.tipTime = document.createElement('span'); this.tipGhost = document.createElement('span');
      this.tip.append(this.tipValue, this.tipTime, this.tipGhost);
      box.append(this.canvas, this.tip);
      this.ctx = this.canvas.getContext('2d');
      new ResizeObserver(() => this.render()).observe(box);
      this.bind();
    }

    setData(data) { Object.assign(this, data); this.hover = null; this.render(); }

    render() {
      const w = this.box.clientWidth, h = this.box.clientHeight;
      if (!w || !h || this.from == null) return;
      const dpr = window.devicePixelRatio || 1, C = Math.max(2, Math.round((w > 460 ? 3 : 2) * dpr));
      const cv = this.canvas, g = this.ctx;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      g.imageSmoothingEnabled = false;
      const font = (size, weight = 500) => `${weight} ${Math.round(size * dpr)}px Handjet, monospace`;

      // όρια κάθετου άξονα
      const all = this.points.concat(this.ghost).map(p => p.v);
      let lo = Math.min(...all), hi = Math.max(...all);
      if (!all.length) { lo = 0; hi = 1; }   // άδειο γράφημα
      const padv = Math.max((hi - lo) * 0.12, this.o.minSpan / 2 || 0.5);
      lo -= padv; hi += padv;
      const [bLo, bHi] = this.o.bounds || [null, null];
      if (bLo != null) lo = Math.max(bLo, lo);
      if (bHi != null) hi = Math.min(bHi, hi);
      if (hi <= lo) hi = lo + 1;

      const ticks = all.length ? niceTicks(lo, hi, 4) : [], fmt = v => this.o.format(v, ticks.some(t => t % 1) ? 1 : 0);
      g.font = font(17);
      const left = Math.ceil(Math.max(...ticks.map(t => g.measureText(fmt(t)).width), 0) + 10 * dpr);
      const top = Math.round(8 * dpr), bottom = Math.round(24 * dpr), right = Math.round(8 * dpr);
      const cols = Math.floor((cv.width - left - right) / C), rows = Math.floor((cv.height - top - bottom) / C);
      const x = t => (t - this.from) / (this.to - this.from) * (cols - 1), y = v => (rows - 1) - (v - lo) / (hi - lo) * (rows - 1);
      this.geo = { left, top, cols, rows, C, dpr, x, y };

      const text = css('--muted'), grid = css('--grid');
      // νύχτες (σκούρες ζώνες) και πλέγμα
      const span = this.to - this.from;
      if (span <= 10 * DAY) {
        const dark = i => {
          const t = new Date(this.from + i / (cols - 1) * span), sun = Scene.sunTimes(t), hr = t.getHours() + t.getMinutes() / 60;
          return hr < sun.rise || hr > sun.set;
        };
        g.fillStyle = css('--night-band');
        for (let i = 0, s = -1; i <= cols; i++) {
          const n = i < cols && dark(i);
          if (n && s < 0) s = i;
          if (!n && s >= 0) { g.fillRect(left + s * C, top, (i - s) * C, rows * C); s = -1; }
        }
      }
      g.fillStyle = grid;
      ticks.forEach(t => g.fillRect(left, top + Math.round(y(t)) * C + (C >> 1), cols * C, Math.max(1, Math.round(dpr))));

      // άξονες
      g.fillStyle = text; g.font = font(17); g.textBaseline = 'middle'; g.textAlign = 'right';
      ticks.forEach(t => g.fillText(fmt(t), left - 6 * dpr, top + (y(t) + 0.5) * C));
      g.textBaseline = 'alphabetic'; g.textAlign = 'center';
      timeTicks(this.from, this.to, Math.max(2, Math.floor(w / 74))).forEach(t => {
        const X = left + (Math.round(x(t.t)) + 0.5) * C, half = g.measureText(t.label).width / 2;
        g.fillStyle = grid; g.fillRect(X - C / 2, top + rows * C, C, C);
        g.fillStyle = text; g.font = font(17, t.strong ? 700 : 500);
        if (X + half <= cv.width && X - half >= 0) g.fillText(t.label, X, cv.height - 5 * dpr);
      });

      // ιδανικά όρια: διακεκομμένη γραμμή με την τιμή της, κάτω από την καμπύλη
      g.font = font(16); g.textAlign = 'right';
      this.limits.forEach(({ value, label }) => {
        if (value <= lo || value >= hi) return;
        const Y = top + Math.round(y(value)) * C;
        g.fillStyle = css('--text');
        for (let i = 0; i < cols; i += 5) g.fillRect(left + i * C, Y, 3 * C, Math.max(1, C >> 1));
        const tw = g.measureText(label).width, above = Y - 6 * dpr > top + 14 * dpr;
        g.fillStyle = css('--panel'); g.fillRect(left + cols * C - tw - 8 * dpr, above ? Y - 19 * dpr : Y + 4 * dpr, tw + 8 * dpr, 16 * dpr);
        g.fillStyle = css('--text'); g.fillText(label, left + cols * C - 4 * dpr, above ? Y - 6 * dpr : Y + 17 * dpr);
      });

      g.drawImage(plot({ cols, rows, points: this.points, ghost: this.ghost, x, y,
        color: css(this.o.color), muted: text, gap: this.gap }), left, top, cols * C, rows * C);

      // συμβάντα (ποτίσματα): σταγόνα πάνω στο γράφημα
      this.events.forEach(ev => {
        if (ev.t < this.from || ev.t > this.to) return;
        const X = left + Math.round(x(ev.t)) * C;
        g.fillStyle = css('--hum');
        for (let j = 7; j < rows; j += 2) g.fillRect(X, top + j * C, C, C);
        ['..#..', '.###.', '#####', '#####', '.###.'].forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') g.fillRect(X + (i - 2) * C, top + (j + 1) * C, C, C); }));
      });

      // τελευταίο σημείο
      const last = this.points[this.points.length - 1];
      if (last) this.block(g, last, css(this.o.color));
      if (!this.points.length) {
        g.fillStyle = text; g.font = font(20); g.textAlign = 'center';
        g.fillText('Δεν υπάρχουν μετρήσεις σε αυτό το διάστημα', left + cols * C / 2, top + rows * C / 2);
      }
      this.base = document.createElement('canvas');
      this.base.width = cv.width; this.base.height = cv.height;
      this.base.getContext('2d').drawImage(cv, 0, 0);
      this.overlay();
    }

    block(g, p, color) {
      const { left, top, C, x, y } = this.geo, X = left + Math.round(x(p.t)) * C, Y = top + Math.round(y(p.v)) * C;
      g.fillStyle = css('--panel'); g.fillRect(X - 2 * C, Y - 2 * C, 5 * C, 5 * C);
      g.fillStyle = color; g.fillRect(X - C, Y - C, 3 * C, 3 * C);
    }

    overlay() {
      if (!this.base) return;
      const g = this.ctx, { left, top, cols, rows, C, dpr, x } = this.geo;
      g.clearRect(0, 0, this.canvas.width, this.canvas.height);
      g.drawImage(this.base, 0, 0);
      if (this.drag) {
        const a = Math.min(this.drag.a, this.drag.b), b = Math.max(this.drag.a, this.drag.b);
        g.globalAlpha = 0.25; g.fillStyle = css('--accent');
        g.fillRect(a * dpr, top, (b - a) * dpr, rows * C);
        g.globalAlpha = 1; g.fillRect(a * dpr, top, C, rows * C); g.fillRect(b * dpr, top, C, rows * C);
      }
      const i = this.hover == null ? -1 : nearest(this.points, this.hover), p = this.points[i];
      this.tip.hidden = !p || !!this.drag;
      if (!p) return;
      const X = left + Math.round(x(p.t)) * C;
      g.fillStyle = css('--text');
      for (let j = 0; j < rows; j += 2) g.fillRect(X, top + j * C, C, C);
      this.block(g, p, css(this.o.color));
      this.tipValue.textContent = `${this.o.format(p.v, this.o.dec)} ${this.o.unit}`;
      this.tipTime.textContent = this.o.formatTime(p.t);
      const old = this.ghost[nearest(this.ghost, p.t)];
      this.tipGhost.textContent = old && Math.abs(old.t - p.t) <= this.gap ? `πριν: ${this.o.format(old.v, this.o.dec)}` : '';
      const px = X / dpr, w = this.tip.offsetWidth, max = this.box.clientWidth;
      this.tip.style.left = Math.max(0, px + 14 + w > max ? px - 14 - w : px + 14) + 'px';
    }

    setHover(t) { this.hover = t; this.overlay(); }

    timeAt(cssX) {
      const { left, cols, C, dpr } = this.geo;
      const k = Math.max(0, Math.min(1, (cssX * dpr - left) / (cols * C)));
      return this.from + k * (this.to - this.from);
    }

    bind() {
      const cv = this.canvas, pos = e => e.clientX - cv.getBoundingClientRect().left;
      cv.addEventListener('pointerdown', e => {
        if (!this.geo) return;
        if (e.pointerType === 'mouse' && e.button === 0) { this.down = pos(e); cv.setPointerCapture(e.pointerId); }
        else this.o.onHover(this.timeAt(pos(e)));
      });
      cv.addEventListener('pointermove', e => {
        if (!this.geo) return;
        const x = pos(e);
        if (this.down != null && Math.abs(x - this.down) > 5) { this.drag = { a: this.down, b: x }; this.overlay(); }
        else this.o.onHover(this.timeAt(x));
      });
      const end = zoom => {
        const d = this.drag;
        this.drag = this.down = null;
        if (d) { this.overlay(); if (zoom) this.o.onZoom(this.timeAt(Math.min(d.a, d.b)), this.timeAt(Math.max(d.a, d.b))); }
      };
      cv.addEventListener('pointerup', () => end(true));
      cv.addEventListener('pointercancel', () => end(false));
      cv.addEventListener('pointerleave', () => { if (this.down == null) this.o.onHover(null); });
      cv.addEventListener('blur', () => this.o.onHover(null));
      cv.addEventListener('keydown', e => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key], act = { '+': 'in', '=': 'in', '-': 'out', Escape: 'reset' }[e.key];
        if (step && this.points.length) {
          const i = this.hover == null ? this.points.length - 1 : nearest(this.points, this.hover) + step * (e.shiftKey ? 10 : 1);
          this.o.onHover(this.points[Math.max(0, Math.min(this.points.length - 1, i))].t);
          e.preventDefault();
        } else if (act) { this.o.onKey(act); e.preventDefault(); }
      });
    }
  }

  /** Μικρό γράφημα για τις κάρτες. */
  function spark(canvas, points, colorVar, from, to, gap) {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
    if (!w) return;
    const cols = Math.floor(w / 3), rows = Math.floor(h / 3), g = canvas.getContext('2d');
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    g.imageSmoothingEnabled = false;
    if (points.length < 2) return;
    const vs = points.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
    g.drawImage(plot({ cols, rows, points, color: css(colorVar), muted: '#000000', gap,
      x: t => (t - from) / (to - from) * (cols - 1), y: v => hi === lo ? rows / 2 : (rows - 2) - (v - lo) / span * (rows - 3) }),
    0, 0, cols * Math.round(3 * dpr), rows * Math.round(3 * dpr));
  }

  return { Chart, spark, nearest, css, DAY, HOUR };
})();
