'use strict';
/* Εργαλεία pixel art, εικονίδια και φυτά. Όλα ζωγραφίζονται στον browser του επισκέπτη:
   το Pi δεν στέλνει καμία εικόνα. */
const Sprites = (() => {

  // ---------- Εργαλεία ----------

  /** Τυχαίοι αριθμοί με σταθερό seed: το ίδιο φυτό βγαίνει ίδιο κάθε φορά. */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const hexCache = new Map();
  function rgb(hex) {
    let c = hexCache.get(hex);
    if (!c) {
      const n = parseInt(hex.slice(1), 16);
      c = [n >> 16, (n >> 8) & 255, n & 255];
      hexCache.set(hex, c);
    }
    return c;
  }
  const mix = (a, b, t) => {
    const x = rgb(a), y = rgb(b);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };

  // Πίνακας Bayer 4×4 για dithering
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const dither = (x, y, t) => t * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5;

  /** Επιφάνεια από pixels. */
  class Buf {
    constructor(w, h) { this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4); }
    set(x, y, hex, alpha = 255) {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= this.w || y >= this.h || !hex) return;
      const c = rgb(hex), i = (y * this.w + x) * 4;
      this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = alpha;
    }
    has(x, y) {
      return x >= 0 && y >= 0 && x < this.w && y < this.h && this.d[(y * this.w + x) * 4 + 3] > 0;
    }
    rect(x, y, w, h, hex) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, hex);
    }
    line(x0, y0, x1, y1, hex) {
      x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) {
        this.set(x0, y0, hex);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }
    curve(x0, y0, cx, cy, x1, y1, hex, each) {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.6) + 2;
      for (let i = 0; i <= n; i++) {
        const t = i / n, k = 1 - t;
        const x = k * k * x0 + 2 * k * t * cx + t * t * x1, y = k * k * y0 + 2 * k * t * cy + t * t * y1;
        if (hex) this.set(x, y, hex);
        if (each) each(x, y, t);
      }
    }
    stamp(rows, pal, x, y, flip = false) {
      rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) {
          const ch = row[flip ? row.length - 1 - i : i];
          if (ch !== '.' && ch !== ' ') this.set(x + i, y + j, pal[ch]);
        }
      });
    }
    canvas() {
      const c = document.createElement('canvas');
      c.width = this.w; c.height = this.h;
      c.getContext('2d').putImageData(new ImageData(this.d, this.w, this.h), 0, 0);
      return c;
    }
  }

  // ---------- Εικονίδια 16×16 ----------

  const PAL = {
    k: '#2a1a16', w: '#fff8e6', g: '#4f9a3a', G: '#2f6a2c', l: '#94d65c', p: '#f093c0', P: '#b33d7c',
    b: '#4aa3e8', B: '#23639f', c: '#b5e4f7', r: '#e4543c', R: '#9c2a22', y: '#ffd24a', o: '#e8912c',
    n: '#8a5631', N: '#5a3620', s: '#c4c6bd', S: '#7b817c', t: '#dcb788', v: '#9a6fd0', V: '#5f3f94',
  };

  const ICONS = {
    co2: [
      '................',
      '.....kkkk.......',
      '....kwwwwkkk....',
      '...kwwwwwwwwk...',
      '.kkwwwwwwwwwwkk.',
      'kwwwwwwwwwwwwwwk',
      'kwwwwwwwwwwwwwwk',
      'kswwwwwwwwwwwwsk',
      '.kssssssssssssk.',
      '..kkkkkkkkkkkk..',
      '................',
      '...vv.....vv....',
      '...vv..v..vv....',
      '......vvv.......',
      '.v.....v.....v..',
      '................'],
    temp: [
      '......kkk.......',
      '.....kwwwk......',
      '.....kwwwk.kk...',
      '.....kwwwk......',
      '.....kwrwk.kk...',
      '.....kwrwk......',
      '.....kwrwk.kk...',
      '.....kwrwk......',
      '.....kwrwk.kk...',
      '....kkwrwkk.....',
      '...kwwrrrwwk....',
      '...kwrrrrrwk....',
      '...kwryrrRwk....',
      '...kwrrrRRwk....',
      '....kwwRwwk.....',
      '.....kkkkk......'],
    hum: [
      '.......kk.......',
      '......kbbk......',
      '......kbbk......',
      '.....kbbbbk.....',
      '.....kbbbbk.....',
      '....kbcbbbbk....',
      '...kbccbbbbbk...',
      '...kbcbbbbbbk...',
      '..kbccbbbbbbbk..',
      '..kbcbbbbbbbBk..',
      '..kbcbbbbbbbBk..',
      '..kbbbbbbbbBBk..',
      '...kbbbbbbBBk...',
      '....kBBBBBBk....',
      '.....kkkkkk.....',
      '................'],
    lux: [
      '.y....kkkk....y.',
      '..y..kyyyyk..y..',
      '....kywwyyyk....',
      '...kywwyyyyyk...',
      '...kywyyyyyyk...',
      '.y.kyyyyyyyyk.y.',
      '...kyyyyyyyok...',
      '...kyyyyyyook...',
      '....kyykkyok....',
      '.....kykkok.....',
      '..y..kykkok..y..',
      '.y...kkkkkk...y.',
      '.....ksssSk.....',
      '.....kSSSSk.....',
      '.....ksssSk.....',
      '......kkkk......'],
    soil: [
      '................',
      '....kkk..kkk....',
      '...klllkkgggk...',
      '...kgllgkgggk...',
      '....kgggkggk....',
      '.....kkgGkk.....',
      '.......Gk.......',
      '.......Gk.......',
      '..kkkkkGkkkkkk..',
      '.knnnnnGnnnnnnk.',
      'knntnnnnnnnntnnk',
      'knnnnnnnnnnnnnnk',
      'kNnnntnnnnntnnNk',
      'kNNnnnnnnnnnnNNk',
      '.kNNNNNNNNNNNNk.',
      '..kkkkkkkkkkkk..'],
    heart: [
      '................',
      '..kkkk....kkkk..',
      '.krrrrk..krrrrk.',
      'krwwrrrkkrrrrrrk',
      'krwrrrrrrrrrrrrk',
      'krrrrrrrrrrrrrrk',
      'krrrrrrrrrrrrrRk',
      'krrrrrrrrrrrrrRk',
      '.krrrrrrrrrrrRk.',
      '..krrrrrrrrrRk..',
      '...krrrrrrrRk...',
      '....krrrrrRk....',
      '.....krrrRk.....',
      '......krRk......',
      '.......kk.......',
      '................'],
    heartHalf: [
      '................',
      '..kkkk....kkkk..',
      '.krrrrk..kSSSSk.',
      'krwwrrrkkSSSSSSk',
      'krwrrrrrSSSSSSSk',
      'krrrrrrrSSSSSSSk',
      'krrrrrrrSSSSSSSk',
      'krrrrrrrSSSSSSSk',
      '.krrrrrrSSSSSSk.',
      '..krrrrrSSSSSk..',
      '...krrrrSSSSk...',
      '....krrrSSSk....',
      '.....krrSSk.....',
      '......krSk......',
      '.......kk.......',
      '................'],
    heartEmpty: [
      '................',
      '..kkkk....kkkk..',
      '.kSSSSk..kSSSSk.',
      'kSSSSSSkkSSSSSSk',
      'kSSSSSSSSSSSSSSk',
      'kSSSSSSSSSSSSSSk',
      'kSSSSSSSSSSSSSSk',
      'kSSSSSSSSSSSSSSk',
      '.kSSSSSSSSSSSSk.',
      '..kSSSSSSSSSSk..',
      '...kSSSSSSSSk...',
      '....kSSSSSSk....',
      '.....kSSSSk.....',
      '......kSSk......',
      '.......kk.......',
      '................'],
    coin: [
      '................',
      '.....kkkkkk.....',
      '...kkyyyyyykk...',
      '..kywwyyyyyyok..',
      '..kwyyykkyyyok..',
      '.kywyykyyyyyyok.',
      '.kywyykyyyyyyok.',
      '.kyyyyykkyyyyok.',
      '.kyyyyyyykyyyok.',
      '.kyyyyyyykyyyok.',
      '.kyyyyykkyyyyok.',
      '..kyyyyyyyyyok..',
      '..kyyyyyyyyook..',
      '...kkooooookk...',
      '.....kkkkkk.....',
      '................'],
    star: [
      '.......kk.......',
      '......kyyk......',
      '......kyyk......',
      '.....kyyyyk.....',
      '.....kywyyk.....',
      'kkkkkywyyyykkkkk',
      'kyyyywyyyyyyyyok',
      '.kyyyyyyyyyyyok.',
      '..kyyykyykyyok..',
      '...kyykyykyok...',
      '...kyyyyyyyok...',
      '..kyyyyyyyyyok..',
      '..kyyyyokyyyok..',
      '.kyyook..kkoook.',
      '.kyok......kook.',
      '..kk........kk..'],
    calendar: [
      '................',
      '...kk......kk...',
      '.kkkkkkkkkkkkkk.',
      '.krrkkrrrrkkrrk.',
      '.krrrrrrrrrrrRk.',
      '.kkkkkkkkkkkkkk.',
      '.kwwwwwwwwwwwwk.',
      '.kwSSwSSwSSwSwk.',
      '.kwwwwwwwwwwwwk.',
      '.kwSSwSSwSSwSwk.',
      '.kwwwwwwwwwwwwk.',
      '.kwSSwggwSSwSwk.',
      '.kwwwwggwwwwwwk.',
      '.kwwwwwwwwwwwwk.',
      '.kkkkkkkkkkkkkk.',
      '................'],
    rain: [
      '................',
      '.....kkkkk......',
      '...kksssssk.....',
      '..kssssssskkk...',
      '.ksssssssssssk..',
      '.kSSssssssssSk..',
      '..kkkkkkkkkkk...',
      '................',
      '..b...b...b.....',
      '..b...b...b..k..',
      '....b...b...klk.',
      '....b...b..kllk.',
      '..b...b...klgk..',
      '..b...b...kgGk..',
      '...........kk...',
      '................'],
    chip: [
      '................',
      '....k..k..k.....',
      '....y..y..y.....',
      '..kkkkkkkkkkkk..',
      '..kggggggggggk..',
      '.ykgkkkkkkkkgky.',
      '..kgkSSSSSSkgk..',
      '..kgkSswsSSkgk..',
      '.ykgkSwsSSSkgky.',
      '..kgkSSSSSSkgk..',
      '..kgkSSSSSSkgk..',
      '.ykgkkkkkkkkgky.',
      '..kgGGGGGGGGgk..',
      '..kkkkkkkkkkkk..',
      '....y..y..y.....',
      '....k..k..k.....'],
    shield: [
      '................',
      '.kkkkkkkkkkkkkk.',
      '.kwggggggggggGk.',
      '.kggggggggggGGk.',
      '.kgggggggggwwGk.',
      '.kggggggggwwGGk.',
      '.kggwwgggwwgGGk.',
      '.kgggwwgwwggGGk.',
      '..kgggwwwggGGk..',
      '..kggggwgggGGk..',
      '...kggggggGGk...',
      '...kkggggGGkk...',
      '....kkggGGkk....',
      '.....kkGGkk.....',
      '......kkkk......',
      '................'],
    lock: [
      '................',
      '.....kkkkkk.....',
      '....kssssssk....',
      '...kskkkkkksk...',
      '...ksk....ksk...',
      '...ksk....ksk...',
      '..kkkkkkkkkkkk..',
      '..kSSSSSSSSSSk..',
      '..kSSSSkkSSSSk..',
      '..kSSSkkkkSSSk..',
      '..kSSSSkkSSSSk..',
      '..kSSSSkkSSSSk..',
      '..kSSSSSSSSSSk..',
      '..kkkkkkkkkkkk..',
      '................',
      '................'],
  };

  // Μονόχρωμα εικονίδια 9×9: παίρνουν το χρώμα του κειμένου
  const GLYPHS = {
    up:     ['....#....', '...###...', '..#####..', '.#######.', '...###...', '...###...', '...###...', '...###...', '.........'],
    down:   ['.........', '...###...', '...###...', '...###...', '...###...', '.#######.', '..#####..', '...###...', '....#....'],
    flat:   ['.........', '.........', '.....#...', '.######..', '.#######.', '.######..', '.....#...', '.........', '.........'],
    ok:     ['.........', '........#', '.......##', '......##.', '#....##..', '##..##...', '.####....', '..##.....', '.........'],
    warn:   ['...###...', '...###...', '...###...', '...###...', '...###...', '.........', '...###...', '...###...', '.........'],
    bad:    ['##.....##', '###...###', '.###.###.', '..#####..', '...###...', '..#####..', '.###.###.', '###...###', '##.....##'],
    next:   ['..#......', '..##.....', '..###....', '..####...', '..#####..', '..####...', '..###....', '..##.....', '..#......'],
    prev:   ['......#..', '.....##..', '....###..', '...####..', '..#####..', '...####..', '....###..', '.....##..', '......#..'],
    plus:   ['.........', '...###...', '...###...', '.#######.', '.#######.', '.#######.', '...###...', '...###...', '.........'],
    minus:  ['.........', '.........', '.........', '.#######.', '.#######.', '.#######.', '.........', '.........', '.........'],
    home:   ['....#....', '...###...', '..#####..', '.#######.', '#########', '.#######.', '.##...##.', '.##...##.', '.##...##.'],
    chart:  ['#........', '#......##', '#.....##.', '#.##.##..', '#.#####..', '###..#...', '##.......', '#........', '#########'],
    leaf:   ['.......##', '...######', '..######.', '.###.###.', '.##.####.', '.#.####..', '.######..', '##.......', '#........'],
    trophy: ['#########', '#.#####.#', '#.#####.#', '.#######.', '..#####..', '...###...', '....#....', '...###...', '..#####..'],
    gear:   ['...###...', '.#.###.#.', '.#######.', '###...###', '###...###', '###...###', '.#######.', '.#.###.#.', '...###...'],
    sun:    ['....#....', '.#.....#.', '...###...', '..#####..', '#.#####.#', '..#####..', '...###...', '.#.....#.', '....#....'],
    moon:   ['...####..', '..###....', '.###.....', '.###.....', '.###.....', '.####....', '..#####.#', '...#####.', '.........'],
    pad:    ['.........', '.#######.', '###.#####', '#...##.##', '###.###.#', '#########', '##.....##', '#.......#', '.........'],
    full:   ['###...###', '#.......#', '#.......#', '.........', '.........', '.........', '#.......#', '#.......#', '###...###'],
    code:   ['.........', '..#...#..', '.##...##.', '##..#..##', '#...#...#', '##..#..##', '.##...##.', '..#...#..', '.........'],
    bug:    ['.#.....#.', '..#.#.#..', '...###...', '##.###.##', '..#####..', '###.#.###', '..#####..', '##.###.##', '#...#...#'],
    table:  ['#########', '#..#....#', '#########', '#..#....#', '#########', '#..#....#', '#########', '#..#....#', '#########'],
    reset:  ['.........', '..####..#', '.##..####', '##....###', '##...####', '##.......', '.##...##.', '..#####..', '.........'],
    ghost:  ['..#####..', '.#######.', '##.##.###', '##.##.###', '#########', '#########', '#########', '#########', '#.##.##.#'],
  };

  // ---------- Βάτραχος ----------

  const FROG_PAL = { k: '#1d3320', g: '#6cc04a', G: '#439433', l: '#a6e26e', y: '#f3efb0', w: '#fffbe8', e: '#241712', p: '#f093a0', b: '#7cc8f0' };
  const FROG_BODY = [
    '...kkkk....kkkk...',
    '..kllggk..kllggk..',
    '..k1111k..k1111k..',
    '..k2222kkkk2222k..',
    '..kg33ggggggg33k..',
    '.kgggggggggggggGk.',
    '.kgpgkggggggkgpGk.',
    '.kggggkkkkkkgggGk.',
    '..kgggyyyyyyggGk..',
    '.kkgGyyyyyyyyGgkk.',
    'kggkGyyyyyyyyGkGgk',
    'kgGkGyyyyyyyyGkGGk',
    '.kkGkkGyyyyGkkGkk.',
    '..kggkkkkkkkkggk..',
    '...kkk......kkk...'];
  const EYES = {
    open:   { 1: 'weew', 2: 'weew', 3: 'gg' },
    closed: { 1: 'gggg', 2: 'eeee', 3: 'gg' },
    worry:  { 1: 'ggGg', 2: 'weew', 3: 'ww' },
  };
  function frog(eyes = 'open') {
    const set = EYES[eyes], count = {};
    const rows = FROG_BODY.map((row, j) => {
      count.i = 0;
      return row.replace(/[123]/g, d => { const s = set[d]; return s[count.i++ % s.length]; });
    });
    const b = new Buf(18, 15);
    b.stamp(rows, FROG_PAL, 0, 0);
    return b.canvas();
  }

  // ---------- Φύλλα και φυτά ----------

  /** Φύλλο με αρχή (x,y), γωνία, μήκος και μισό πλάτος. Το fn(u, v, top, edge, x, y) δίνει το χρώμα κάθε pixel:
      u: 0 στη βάση, 1 στη μύτη · v: -1..1 εγκάρσια · top: αρνητικό στην πάνω πλευρά · edge: απόσταση από την άκρη. */
  function leaf(b, x, y, ang, len, wid, fn, shape = 0.75) {
    const ca = Math.cos(ang), sa = Math.sin(ang), r = Math.ceil(len + 2);
    for (let py = -r; py <= r; py++) for (let px = -r; px <= r; px++) {
      const u = (px * ca + py * sa) / len, v = -px * sa + py * ca;
      if (u < 0 || u > 1) continue;
      const hw = wid * Math.pow(Math.sin(Math.PI * Math.pow(u, shape)), 0.75);
      if (hw < 0.3 || Math.abs(v) > hw) continue;
      const X = Math.round(x) + px, Y = Math.round(y) + py;
      b.set(X, Y, fn(u, v / hw, (v / hw) * ca, hw - Math.abs(v), X, Y));
    }
  }

  // Παλέτες: υγιές φυτό, και πώς ξεθωριάζει όταν ξεραίνεται το χώμα
  const wilt = (hex, dry) => dry ? mix(hex, '#a8843c', dry * 0.27) : hex;

  /** Φυτώνια: πλατιά φύλλα ανά ζεύγη, με λεπτές φλέβες. stems: βλαστοί [x0, y0, x1, y1] από πίσω προς τα μπροστά. */
  function fittonia(w, h, seed, stems, colors, dry) {
    const b = new Buf(w, h), R = rng(seed), [ink, rim, dark, light, vein, stem] = colors.map(c => wilt(c, dry));
    const one = (x, y, a, l, wid) => leaf(b, x, y, a, l, wid, (u, v, top, edge) => {
      if (edge < 0.8) return ink;
      const av = Math.abs(v);
      if (av < 0.14 && u < 0.9) return vein;
      if (edge < 1.7) return rim;
      if ((u * l - av * 2.6 + 9) % 3.6 < 1) return vein;   // πλάγιες φλέβες, γερμένες προς τη μύτη
      return top < 0.1 ? light : dark;
    }, 0.9);
    stems.forEach(([x0, y0, x1, y1]) => {
      y1 += dry * 3;
      const d = dry * 0.3;
      b.curve(x0, y0, x0 + (x1 - x0) * 0.35, y1 + 7, x1, y1, stem, null);
      one(x1, y1 - 1, -0.35 + d - R() * 0.2, 12, 5);
      one(x1, y1 - 1, Math.PI + 0.35 - d + R() * 0.2, 12, 5);
      one(x1, y1 + 1, 0.6 + d + R() * 0.2, 14, 6);
      one(x1, y1 + 1, Math.PI - 0.6 - d - R() * 0.2, 14, 6);
      one(x1, y1 + 1, -Math.PI / 2 + (R() - 0.5) * 0.4, 9, 4);
    });
    return b;
  }
  const RED = ['#2e1a20', '#50552f', '#a32a4c', '#d9466b', '#ffb4c0', '#8a5a4a'];
  const WHITE = ['#14361f', '#2a6b3a', '#2c743c', '#459a4c', '#eefadc', '#7f9a55'];

  const MOSS = ['#234d1c', '#3b7424', '#66a02d', '#a0cc3f', '#dcf27c'];
  /** Μαξιλάρι από βρύα πάνω σε άλλο σχέδιο. cx: κέντρο, base(x): πού πατάει, half: μισό πλάτος, h: ύψος. */
  function mossMound(b, cx, base, half, h, seed, dry = 0) {
    const R = rng(seed), tones = MOSS.map(c => wilt(c, dry));
    for (let x = Math.round(cx - half); x <= cx + half; x++) {
      const u = (x - cx) / half, foot = Math.round(base(x)) + (R() < 0.4 ? 1 : 0);
      const tall = h * Math.pow(Math.max(0, 1 - u * u), 0.55) + (R() < 0.4 ? 1 : 0);
      for (let i = 0; i <= tall; i++) {
        // φως από πάνω αριστερά, σκιά στη βάση, και κόκκοι για βελούδινη υφή
        const lit = i / (h + 1) * 3.6 - u * 0.7 + (R() - 0.5) * 1.7 + (i >= tall - 1 ? 0.7 : 0);
        b.set(x, foot - i, tones[Math.max(0, Math.min(4, Math.round(lit)))]);
      }
    }
  }
  /** Σποριόφυτο: κοτσανάκι με πορτοκαλί κάψα. */
  function spore(b, x, y, h, dry = 0) {
    b.line(x, y, x, y - h, wilt('#8a4a2a', dry)); b.set(x, y - h - 1, wilt('#ffab3d', dry)); b.set(x + 1, y - h - 1, wilt('#c9601f', dry));
  }

  const PLANTS = {
    fittoniaRed: dry => fittonia(56, 40, 7, [[27, 39, 28, 10], [27, 39, 13, 17], [29, 39, 43, 16], [28, 39, 28, 25]], RED, dry),
    // Η δεύτερη κόκκινη: ψηλή και αραιή, βγαίνει πίσω από τον κορμό
    fittoniaTall: dry => fittonia(46, 54, 12, [[23, 53, 24, 10], [22, 53, 13, 24], [24, 53, 33, 27], [23, 53, 23, 39]], RED, dry),
    fittoniaWhite: dry => fittonia(58, 46, 21, [[29, 45, 29, 10], [28, 45, 13, 18], [30, 45, 45, 17], [28, 45, 21, 30], [30, 45, 39, 31]], WHITE, dry),

    selaginella(dry) {
      const b = new Buf(50, 50), R = rng(5), c = h => wilt(h, dry);
      const tones = ['#1f5a28', '#2f7d33', '#4ba53c', '#79c94c', '#b5ea77'].map(c);
      const tuft = (x, y, k) => {
        const a = tones[Math.max(0, k - 1)], m = tones[k], t = tones[Math.min(4, k + 1)];
        b.stamp(['..t.t..', '.tmtmt.', 'tmmmmmt', '.amama.', '..aaa..'], { a, m, t }, x - 3, y - 2);
      };
      const spots = [];
      for (let i = 0; i < 150; i++) {
        const v = Math.pow(R(), 0.8), half = 22 * Math.sqrt(1 - Math.pow(1 - v, 1.7) * 0.92);
        spots.push([25 + (R() * 2 - 1) * half, 5 + v * 41, R()]);
      }
      spots.sort((p, q) => p[1] - q[1]);
      spots.forEach(([x, y, r]) => {
        const lit = 1 - y / 50, side = (25 - x) / 60;
        tuft(Math.round(x), Math.round(y), Math.max(0, Math.min(3, Math.round(lit * 2.2 + side + r * 1.6))));
      });
      return b;
    },

    fern(dry) {
      const b = new Buf(62, 44), c = h => wilt(h, dry);
      const dark = c('#2c7030'), mid = c('#4a9c3c'), light = c('#86cf55'), rib = c('#3a5a24');
      const frond = (x1, y1, cx, cy, big, tone) => {
        let last = -1;
        b.curve(31, 43, cx, cy, x1, y1, null, (x, y, t) => {
          const step = Math.floor(t * 17);
          if (step === last || t < 0.12) return;
          last = step;
          const L = Math.max(1, big * Math.sin(Math.PI * Math.pow(t, 0.62)) + 0.6);
          const dir = x1 < 31 ? -1 : 1;
          for (let i = 1; i <= L; i++) {
            b.set(x + dir * i * 0.6, y - i, i >= L - 1 ? light : tone);
            b.set(x + dir * i * 0.6 - dir, y + i * 0.9, i >= L - 1 ? tone : dark);
          }
        });
        b.curve(31, 43, cx, cy, x1, y1, rib);
      };
      const d = dry * 4;
      frond(4, 24 + d, 16, 8 + d, 5, dark); frond(58, 22 + d, 46, 8 + d, 5, dark);
      frond(12, 11 + d, 22, 12, 5, mid); frond(50, 9 + d, 40, 12, 5, mid);
      frond(30, 4 + d, 28, 20, 5, mid); frond(2, 36 + d / 2, 16, 20 + d, 5, mid); frond(60, 35 + d / 2, 46, 18 + d, 5, mid);
      return b;
    },

    moss(dry) {
      const b = new Buf(60, 30), foot = () => 28;
      mossMound(b, 42, foot, 15, 13, 5, dry); mossMound(b, 20, foot, 18, 19, 3, dry); mossMound(b, 33, foot, 12, 8, 9, dry); mossMound(b, 8, foot, 8, 6, 11, dry);
      [[13, 13, 5], [18, 11, 6], [24, 12, 5], [40, 17, 5], [46, 18, 4]].forEach(([x, y, h]) => spore(b, x, y, h, dry));
      return b;
    },
  };

  const plantCache = new Map();
  /** Σχέδιο φυτού σε canvas. dry: 0 υγιές, 1 μαραίνεται λίγο, 2 ξεραίνεται. */
  function plant(name, dry = 0) {
    const key = name + dry;
    if (!plantCache.has(key)) plantCache.set(key, (PLANTS[name] || PLANTS.moss)(dry).canvas());
    return plantCache.get(key);
  }

  // ---------- Εικονίδια ως CSS ----------

  function url(rows, pal) {
    const b = new Buf(rows[0].length, rows.length);
    b.stamp(rows, pal, 0, 0);
    return b.canvas().toDataURL();
  }

  function installIcons() {
    let css = '';
    for (const [name, rows] of Object.entries(ICONS)) css += `.i-${name}{background-image:url(${url(rows, PAL)})}`;
    for (const [name, rows] of Object.entries(GLYPHS)) {
      const u = url(rows, { '#': '#000000' });
      css += `.g-${name}{-webkit-mask-image:url(${u});mask-image:url(${u})}`;
    }
    const tag = document.createElement('style');
    tag.textContent = css;
    document.head.append(tag);

    const link = document.createElement('link');
    link.rel = 'icon';
    link.href = url(ICONS.soil, PAL);
    document.head.append(link);
  }

  return { Buf, rng, rgb, mix, dither, BAYER, frog, plant, mossMound, spore, installIcons, ICONS, PAL };
})();
