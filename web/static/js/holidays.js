'use strict';
/* Οι γιορτές: πότε αρχίζει και πότε τελειώνει η καθεμία, και τα στολίδια της σε pixel art.
   Τα στολίδια μπαίνουν γύρω από το terrarium και στον βάτραχο, ποτέ πάνω σε όσα δείχνουν μετρήσεις.
   Για δοκιμή, η διεύθυνση /?giorti=xristougenna δείχνει μια γιορτή όποια μέρα κι αν είναι (kamia = καμία,
   allagi = τα τελευταία 20 δευτερόλεπτα του χρόνου και η αλλαγή στην Πρωτοχρονιά). */
const Holidays = (() => {
  const { Buf, rng, rgb, mix, dither } = Sprites;

  // ---------- Ημερολόγιο ----------

  const day = (year, month, date) => new Date(year, month - 1, date);
  /** Κυριακή του Ορθόδοξου Πάσχα: αλγόριθμος του Meeus για το Ιουλιανό ημερολόγιο, συν 13 ημέρες. Ισχύει για τα έτη 1900 έως 2099. */
  function easter(year) {
    const d = (19 * (year % 19) + 15) % 30, e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
    return day(year, Math.floor((d + e + 114) / 31), (d + e + 114) % 31 + 14);
  }
  /** Τόσες ημέρες πριν ή μετά το Πάσχα. */
  const fromEaster = (year, days) => { const e = easter(year); return day(year, e.getMonth() + 1, e.getDate() + days); };

  // ---------- Εργαλεία για τα στολίδια ----------

  /** Κορδόνι που κρέμεται σε καμπύλες. Το each(x, y, i) καλείται σε κάθε θέση όπου κρεμιέται κάτι. */
  function string(b, x0, x1, y, step, sag, color, every = 0, each = null) {
    const n = Math.max(1, Math.round((x1 - x0) / step)), w = (x1 - x0) / n;
    const drop = x => { const t = ((x - x0) / w) % 1; return y + sag * 4 * t * (1 - t); };
    for (let x = x0; x <= x1; x++) b.set(x, drop(x), color);
    if (each) for (let x = x0 + every / 2, i = 0; x < x1; x += every, i++) each(Math.round(x), Math.round(drop(x)), i);
  }

  const halos = new Map();
  function halo(hex) {
    if (!halos.has(hex)) halos.set(hex, `rgba(${rgb(hex).join(',')},0.35)`);
    return halos.get(hex);
  }
  /** Λαμπάκια που ανάβουν πάνω από τη σκιά της νύχτας. Κάθε στιγμή ένα στα τρία είναι σβηστό. */
  function twinkle({ dot, frame, moving }) {
    lamps.forEach(([x, y, c], i) => {
      if (moving && (Math.floor(frame / 9) + i) % 3 === 0) return;
      dot(x - 1, y, halo(c), 4, 2); dot(x, y - 1, halo(c), 2, 4);
      dot(x, y, c, 2, 2); dot(x, y, '#ffffff');
    });
  }
  const lamps = [];   // τα λαμπάκια της σκηνής: [x, y, χρώμα]
  const LIGHTS = ['#ff5a4a', '#ffd24a', '#5fc8ff', '#7be07b'];

  function gift(b, x, y, w, h, paper, ribbon) {   // y: πού πατάει
    const top = y - h, mid = x + (w >> 1), ink = '#33211a';
    b.rect(x, top, w, h, ink); b.rect(x + 1, top + 1, w - 2, h - 2, paper);
    b.rect(x + 1, top + 1, 1, h - 2, mix(paper, '#ffffff', 0.35)); b.rect(x + w - 2, top + 1, 1, h - 2, mix(paper, '#000000', 0.25));
    b.rect(x + 1, top + 3, w - 2, 1, mix(paper, '#000000', 0.35));
    b.rect(mid - 1, top + 1, 2, h - 2, ribbon);
    b.stamp(['.oo..oo.', 'orro.rro', '.orrrro.', '...rr...'], { r: ribbon, o: mix(ribbon, ink, 0.45) }, mid - 4, top - 3);
  }

  // ---------- Χριστούγεννα και Πρωτοχρονιά ----------

  /** Έλατο σε κασπώ. x: κέντρο, y: πού πατάει. */
  function tree(b, x, y) {
    const tone = ['#143a28', '#1f5636', '#2d7544', '#4b9a57'], R = rng(24);
    b.rect(x - 2, y - 16, 5, 9, '#6f4a2c'); b.rect(x - 2, y - 16, 1, 9, '#94683f');
    b.stamp(['kkkkkkkkkkkkkkk', 'krrrrrrrrrrrRRk', '.kwwwwwwwwwwsk.', '.krrrrrrrrrRRk.', '.krrrrrrrrrRRk.', '..krrrrrrrRRk..', '..kkkkkkkkkkk..'],
      { k: '#4a1a16', r: '#b8352c', R: '#8a231e', w: '#fff3da', s: '#d8c8a8' }, x - 7, y - 7);
    [[11, 20, 21], [23, 20, 17], [35, 18, 13], [46, 16, 9]].forEach(([up, h, half]) => {   // από κάτω προς τα πάνω
      for (let j = 0; j < h; j++) {
        const w = Math.round(half * Math.pow((j + 1) / h, 0.9)) + (j % 4 === 3 ? 1 : 0);
        for (let i = -w; i <= w; i++) {
          const lit = 2.3 - i / half * 0.8 - (j / h) * 1.2 + (R() - 0.5) * 1.5 - (j > h - 3 ? 0.7 : 0);
          b.set(x + i, y - up - h + j, tone[Math.max(0, Math.min(3, Math.round(lit)))]);
        }
      }
    });
    [[-14, 14], [1, 14], [13, 15], [-7, 24], [8, 26], [-11, 33], [3, 36], [-5, 45], [5, 46], [-1, 55]].forEach(([dx, up], i) => {   // μπάλες
      const c = ['#e4543c', '#ffd24a', '#5aa9e6', '#f093c0'][i % 4];
      b.rect(x + dx, y - up, 3, 3, c); b.set(x + dx, y - up, mix(c, '#ffffff', 0.6)); b.set(x + dx + 2, y - up + 2, mix(c, '#000000', 0.35));
    });
    [[-18, 14], [-8, 17], [6, 19], [17, 13], [-13, 26], [1, 24], [12, 29], [-5, 34], [8, 38], [-8, 41], [0, 48]].forEach(([dx, up], i) => lamps.push([x + dx, y - up, LIGHTS[i % 4]]));
    b.stamp(['....k....', '...kyk...', '...kyk...', 'kkkkywkkk', 'kyyywyyok', '.kyyyyok.', '..kyyyk..', '.kyokyok.', '.kok.kok.', '.kk...kk.'], { k: '#7a5310', y: '#ffd24a', w: '#fff8d8', o: '#e8a12c' }, x - 4, y - 69);
    lamps.push([x, y - 66, '#ffd24a']);
  }

  /** Στολισμένο καραβάκι. x: κέντρο, y: πού πατάει. */
  function boat(b, x, y) {
    const wood = '#8a5a34', dark = '#4b2f1c', blue = '#2f74b8', white = '#f7f8f4';
    [[-13, 6], [8, 6]].forEach(([dx, w]) => { b.rect(x + dx, y - 5, w, 5, wood); b.rect(x + dx, y - 1, w, 1, dark); });   // βάση
    b.rect(x + 6, y - 24, 9, 9, white); b.rect(x + 5, y - 25, 11, 2, blue); b.rect(x + 8, y - 21, 2, 3, '#24455e'); b.rect(x + 12, y - 21, 2, 3, '#24455e');
    b.rect(x - 4, y - 47, 2, 32, wood); b.rect(x - 3, y - 47, 1, 32, dark);
    for (let i = -22; i <= 22; i++) {   // σκαρί: ανασηκωμένο στην πλώρη και στην πρύμνη
      const u = Math.abs(i) / 22, top = y - 15 - Math.round(6 * u ** 3), bottom = y - 4 - Math.round(9 * u ** 4);
      for (let j = top; j <= bottom; j++) {
        const k = j - top;
        b.set(x + i, j, u === 1 || j === bottom ? '#3a2a22' : k < 1 ? '#c98a4e' : k < 3 ? blue : k < 4 ? '#ffd24a' : dither(x + i, j, (i + 10) / 44 + k * 0.03) ? '#d3dadb' : white);
      }
    }
    b.line(x - 4, y - 45, x - 22, y - 22, '#5e4933'); b.line(x - 3, y - 45, x + 22, y - 22, '#5e4933');   // ξάρτια
    b.stamp(['....y....', '...yyy...', 'yyyywyyyy', '.yyywyyy.', '..yyyyy..', '.yyo.oyy.', '.yo...oy.'], { y: '#ffd24a', w: '#fff8d8', o: '#e8a12c' }, x - 8, y - 54);
    lamps.push([x - 4, y - 51, '#ffd24a']);
    for (let i = 1; i <= 4; i++) { lamps.push([x - 4 - i * 4, y - 45 + i * 5, LIGHTS[i % 4]]); lamps.push([x - 3 + i * 5.4, y - 45 + i * 5, LIGHTS[(i + 2) % 4]]); }
    for (let i = -2; i <= 2; i++) lamps.push([x + i * 7 - 1, y - 10, LIGHTS[(i + 6) % 4]]);
  }

  /** Πράσινη γιρλάντα πάνω στη λάμπα του terrarium, με φιόγκους και λαμπάκια. */
  function garland(b, cx, bow) {
    const R = rng(8), y = x => 29 + 5 * Math.abs(Math.sin((x - cx) / 46 * Math.PI));
    for (let x = cx - 92; x <= cx + 92; x++) for (let j = -2; j <= 2; j++) if (R() > 0.12) b.set(x, y(x) + j + (R() - 0.5), ['#1f5636', '#2d7544', '#4b9a57', '#173f2a'][Math.floor(R() * 4)]);
    for (let x = cx - 86, i = 0; x < cx + 90; x += 9, i++) if (Math.abs(x - cx - Math.round((x - cx) / 46) * 46) > 6) lamps.push([x, Math.round(y(x)), LIGHTS[i % 4]]);
    for (let i = -2; i <= 2; i++) b.stamp(['.oo...oo.', 'orro.orro', 'orrrorrro', '.orrwrro.', '..orrro..', '.orororo.', '.oro.oro.', '..o...o..'], { r: bow, o: mix(bow, '#2a0d0a', 0.55), w: mix(bow, '#ffffff', 0.5) }, cx + i * 46 - 4, 26);
  }

  function snowflakes(b, cx, places = [[-78, 9], [-52, 16], [-22, 8], [12, 15], [40, 9]]) {
    places.forEach(([dx, y], i) => {
      b.line(cx + dx, 0, cx + dx, y - 1, '#a3ab9c');
      b.stamp(['...w...', '.w.w.w.', '..www..', 'wwwwwww', '..www..', '.w.w.w.', '...w...'], { w: i % 2 ? '#ffffff' : '#eaf6ff' }, cx + dx - 3, y);
    });
  }

  function snowman(b, x, y) {
    b.stamp([
      '...kkkkk...',
      '...krrrk...',
      '.kkkkkkkkk.',
      '..kwwwwwk..',
      '..kwkwkwk..',
      '..kwwoook..',
      '..kkwwwkk..',
      '..rrrrrrr..',
      '.kwwwwrwsk.',
      'kwwwkwrwssk',
      'kwwwwwwwssk',
      'kwwwkwwwssk',
      '.kwwwwwssk.',
      '..kkkkkkk..'], { k: '#3a4650', r: '#d8392f', w: '#ffffff', s: '#c6d6e0', o: '#f08a2c' }, x, y - 14);
  }

  // Νιφάδες έξω από το παράθυρο: [x, y, ταχύτητα]
  const FLAKES = (() => { const R = rng(41); return Array.from({ length: 34 }, () => [R() * 58, R() * 84, 0.25 + R() * 0.45]); })();
  /** Ζωγραφίζει στο παράθυρο, χωρίς να πατάει πάνω στο κούφωμα. */
  const pane = (dot, cx, x, y, c) => { if (x >= 0 && x < 58 && y >= 0 && y < 84 && (x < 28 || x > 30) && (y < 38 || y > 40)) dot(cx - 170 + x, 16 + y, c); };
  function snowfall({ dot, frame, moving, cx }) {
    const t = moving ? frame : 0;
    FLAKES.forEach(([x, y, v], i) => pane(dot, cx, Math.floor((x + Math.sin(t * 0.05 + i) * 2 + 58) % 58), Math.floor((y + t * v) % 84), '#ffffff'));
  }

  const DIGITS = ['.###.|#...#|#..##|#.#.#|##..#|#...#|.###.', '..#..|.##..|..#..|..#..|..#..|..#..|.###.', '.###.|#...#|....#|..##.|.#...|#....|#####', '.###.|#...#|....#|..##.|....#|#...#|.###.', '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.',
    '#####|#....|####.|....#|....#|#...#|.###.', '.###.|#....|#....|####.|#...#|#...#|.###.', '#####|....#|...#.|..#..|.#...|.#...|.#...', '.###.|#...#|#...#|.###.|#...#|#...#|.###.', '.###.|#...#|#...#|.####|....#|....#|.###.'];
  /** Τα pixels ενός αριθμού, με 6 pixels βήμα για κάθε ψηφίο. */
  const digits = (number, each) => [...String(number)].forEach((ch, n) => DIGITS[ch].split('|').forEach((row, j) => [...row].forEach((c, i) => { if (c === '#') each(n * 6 + i, j, n); })));

  /** Ο αριθμός της νέας χρονιάς, σαν χρυσά μπαλόνια. */
  const balloons = (number, cx, each) => digits(number, (i, j, n) => each(cx - 35 + i * 2 + n, 7 + j * 2));
  function bigNumber(b, number, cx) {
    const x0 = cx - 35, y = 7, at = [];
    balloons(number, cx, (x, yy) => at.push([x, yy]));
    for (let n = 0; n < 4; n++) b.line(x0 + 4 + n * 13, 0, x0 + 4 + n * 13, y, '#a3ab9c');
    at.forEach(([x, yy]) => b.rect(x - 1, yy - 1, 4, 4, '#7a5310'));
    at.forEach(([x, yy]) => { b.rect(x, yy, 2, 2, '#ffd24a'); b.set(x, yy, '#fff3bd'); b.set(x + 1, yy + 1, '#e8a12c'); });
  }
  const newYear = date => date.getFullYear() + (date.getMonth() > 5 ? 1 : 0);

  // Η αντίστροφη μέτρηση: ένας πίνακας στον τοίχο, με ημέρες, ώρες, λεπτά και δευτερόλεπτα
  const TINY = { 'Α': '.#.|#.#|###|#.#|#.#', 'Δ': '..#..|.#.#.|.#.#.|#...#|#####', 'Ε': '###|#..|##.|#..|###', 'Η': '#.#|#.#|###|#.#|#.#', 'Λ': '..#..|.#.#.|.#.#.|#...#|#...#', 'Μ': '#...#|##.##|#.#.#|#...#|#...#', 'Π': '###|#.#|#.#|#.#|#.#',
    'Ρ': '###|#.#|###|#..|#..', 'Σ': '###|#..|.#.|#..|###', 'Τ': '###|.#.|.#.|.#.|.#.', 'Υ': '#.#|#.#|.#.|.#.|.#.', 'Ω': '.###.|#...#|#...#|.#.#.|##.##', '.': '.|.|.|.|#' };
  const BOARD = { w: 115, h: 25, x: -57, y: 1 };   // x: ως προς το κέντρο του terrarium
  const counting = date => date.getMonth() === 11;
  function countdownBoard(b, cx) {
    const x = cx + BOARD.x, { y, w, h } = BOARD;
    b.rect(x + 20, 0, 1, y, '#a3ab9c'); b.rect(x + w - 21, 0, 1, y, '#a3ab9c');
    b.rect(x, y, w, h, '#5a1712'); b.rect(x + 1, y + 1, w - 2, h - 2, '#b8352c'); b.rect(x + 1, y + 1, w - 2, 1, '#e4664f');
    for (let i = 0; i < 4; i++) b.rect(x + 2 + i * 28, y + 2, 27, h - 4, '#2a1715');
  }
  /** Οι αριθμοί και οι λέξεις του πίνακα. Ζωγραφίζονται πάνω από τη σκιά της νύχτας, μία φορά το δευτερόλεπτο. */
  let boardPic = null, boardLeft = -1;
  function countdown({ pic, cx, date }) {
    const left = Math.max(0, Math.ceil((day(date.getFullYear() + 1, 1, 1) - date) / 1000));
    if (left !== boardLeft) {
      const b = new Buf(BOARD.w, BOARD.h);
      [[Math.floor(left / 86400), 'ΗΜΕΡΕΣ'], [Math.floor(left / 3600) % 24, 'ΩΡΕΣ'], [Math.floor(left / 60) % 60, 'ΛΕΠΤΑ'], [left % 60, 'ΔΕΥΤ.']].forEach(([number, word], n) => {
        const x0 = 2 + n * 28, letters = [...word].map(ch => TINY[ch].split('|'));
        digits(String(number).padStart(2, '0'), (i, j) => { b.rect(x0 + 2 + i * 2 + (i > 5 ? 1 : 0), 3 + j * 2, 2, 2, '#ffd24a'); b.set(x0 + 2 + i * 2 + (i > 5 ? 1 : 0), 3 + j * 2, '#fff3bd'); });
        let x = x0 + (27 - letters.reduce((sum, l) => sum + l[0].length + 1, -1) >> 1);
        letters.forEach(l => { l.forEach((row, j) => [...row].forEach((c, i) => { if (c === '#') b.set(x + i, 18 + j, '#fff3da'); })); x += l[0].length + 1; });
      });
      boardPic = b.canvas(); boardLeft = left;
    }
    pic(boardPic, cx + BOARD.x, BOARD.y);
  }

  function vasilopita(b, x, y, year) {   // x: κέντρο
    b.rect(x - 23, y - 2, 47, 2, '#dfe6ea'); b.rect(x - 21, y, 43, 1, '#93a2ab');
    for (let i = -20; i <= 20; i++) {
      const bend = Math.sqrt(1 - (i / 21) ** 2), top = Math.round(y - 12 - 6 * bend), front = Math.round(y - 12 + 5 * bend), bottom = Math.round(y - 5 + 3 * bend);
      for (let j = top; j <= bottom; j++) {
        b.set(x + i, j, j === top || j === bottom || Math.abs(i) === 20 ? '#6b3f1c' : j <= front ? (dither(x + i, j, 0.16) ? '#f3e3c2' : '#ffffff') : dither(x + i, j, 0.3 + i / 50) ? '#b8742f' : '#d9964a');
      }
    }
    digits(year, (i, j) => b.set(x - 11 + i, y - 16 + j, '#b3473a'));
  }

  /** Πυροτεχνήματα στο παράθυρο, μόνο όταν έξω είναι νύχτα. */
  function fireworks({ dot, frame, moving, cx, day: light }) {
    if (light > 0.35) return;
    [[14, 22, '#ffd24a', 0], [43, 16, '#ff7ab0', 17], [17, 54, '#7be0ff', 31], [45, 56, '#9cf08a', 44]].forEach(([x, y, c, shift]) => {
      const t = moving ? (frame + shift) % 56 : 12;
      if (t > 24) return;
      const r = 2 + Math.min(t, 14) * 0.75;
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6, dx = Math.cos(a) * r, dy = Math.sin(a) * r;
        if (t > 16 && i % 2) continue;
        pane(dot, cx, Math.round(x + dx), Math.round(y + dy + t * t * 0.008), t > 18 ? halo(c) : c);
        if (t < 12) pane(dot, cx, Math.round(x + dx * 0.55), Math.round(y + dy * 0.55), '#ffffff');
      }
    });
  }

  // ---------- Κοινά για τις ανοιξιάτικες γιορτές ----------

  const PETALS = ['#ffffff', '#e4543c', '#f093c0', '#ffd24a', '#9a6fd0'];
  const core = petal => petal === '#ffffff' ? '#ffc02e' : petal === '#e4543c' ? '#2a1a16' : '#fff3bd';
  function flower(b, x, y, petal, big = true) {   // x, y: κέντρο
    const pal = { p: petal, q: mix(petal, '#33211a', 0.22), c: core(petal) };
    if (big) b.stamp(['.p.p.', 'ppppq', '.pcq.', 'ppqpq', '.p.q.'], pal, x - 2, y - 2);
    else b.stamp(['.p.', 'pcq', '.q.'], pal, x - 1, y - 1);
  }
  /** Κλαδί με λουλούδια πάνω στη λάμπα του terrarium. */
  function vine(b, cx, colors) {
    const R = rng(15), y = x => 31 + 3 * Math.sin((x - cx) / 15);
    for (let x = cx - 92; x <= cx + 92; x++) {
      b.set(x, y(x), '#2f6a2c');
      if (R() < 0.5) { const up = R() < 0.5 ? -1 : 1, c = R() < 0.5 ? '#4f9a3a' : '#7cc45a'; b.set(x, y(x) + up, c); b.set(x + 1, y(x) + up * 2, c); }
    }
    for (let x = cx - 88, i = 0; x <= cx + 90; x += 11, i++) flower(b, x, Math.round(y(x)) + (i % 2 ? 1 : -1), colors[i % colors.length]);
  }
  /** Ανθισμένοι λόφοι στο παράθυρο. */
  function meadow(b, x0, y0, w, h, light) {
    const R = rng(52);
    for (let i = 0; i < 46; i++) { const x = R() * w, y = h - 3 - R() * 13; b.set(x0 + x, y0 + y, mix(PETALS[Math.floor(R() * 4)], '#15233a', (1 - light) * 0.7)); }
  }
  /** Χρωματιστά σημαιάκια πάνω στη λάμπα. */
  function pennants(b, cx, colors) {
    b.rect(cx - 93, 28, 187, 1, '#5e4933');
    for (let i = -8; i <= 8; i++) {
      const c = colors[(i + 40) % colors.length], x = cx + i * 11;
      for (let j = 0; j < 8; j++) { const half = 4 - Math.floor(j / 2); b.rect(x - half, 29 + j, half * 2 + 1, 1, j ? c : mix(c, '#ffffff', 0.35)); b.set(x + half, 29 + j, mix(c, '#000000', 0.25)); }
    }
  }
  const PARTY = ['#e4543c', '#ffd24a', '#4aa3e8', '#7bd06a', '#c77be0'];

  // ---------- Τριών Ιεραρχών ----------

  const LETTERS = { 'Α': '.###.|#...#|#...#|#####|#...#|#...#|#...#', 'Β': '####.|#...#|#...#|####.|#...#|#...#|####.', 'Γ': '#####|#....|#....|#....|#....|#....|#....', 'Δ': '..#..|..#..|.#.#.|.#.#.|#...#|#...#|#####',
    'Ε': '#####|#....|#....|####.|#....|#....|#####', 'Ζ': '#####|....#|...#.|..#..|.#...|#....|#####', 'Η': '#...#|#...#|#...#|#####|#...#|#...#|#...#', 'Θ': '.###.|#...#|#...#|#.#.#|#...#|#...#|.###.' };
  /** Τα πρώτα γράμματα της αλφαβήτας, σε καρτέλες που κρέμονται από κορδόνι. */
  function alphabet(b, cx) {
    string(b, cx - 96, cx + 64, 2, 40, 4, '#8b7255', 20, (x, y, i) => {
      const color = ['#b3473a', '#3f6f9c', '#4f7f4a', '#7a5a96'][i % 4];
      b.rect(x - 5, y + 1, 11, 13, '#33211a'); b.rect(x - 4, y + 2, 9, 11, '#fff8e6'); b.rect(x - 4, y + 12, 9, 1, '#dcccb0'); b.rect(x, y, 1, 3, '#d9a441');
      Object.values(LETTERS)[i % 8].split('|').forEach((row, j) => [...row].forEach((c, k) => { if (c === '#') b.set(x - 2 + k, y + 4 + j, color); }));
    });
  }
  function bookPile(b, x, y) {
    [['#b3473a', 40, 0], ['#3f6f9c', 34, 2], ['#d9a441', 38, -2], ['#4f7f4a', 30, 1], ['#7a5a96', 33, -1]].forEach(([c, w, dx], i) => {
      const x0 = x - (w >> 1) + dx, y0 = y - (i + 1) * 8;
      b.rect(x0, y0, w, 8, '#33211a'); b.rect(x0 + 1, y0 + 1, w - 2, 6, c); b.rect(x0 + 1, y0 + 1, w - 2, 1, mix(c, '#ffffff', 0.3));
      const open = i % 2 ? x0 + 1 : x0 + w - 5; b.rect(open, y0 + 2, 4, 4, '#f3e6c0'); b.rect(open, y0 + 4, 4, 1, '#cdbb8d');
      b.rect(i % 2 ? x0 + w - 7 : x0 + 5, y0 + 1, 2, 6, '#f3e6c0');
    });
    b.stamp(['......nn...', '.....n.ggg.', '..kkknkkgg.', '.krrrnrrrk.', 'krwrrrrrrRk', 'krwrrrrrrRk', 'krrrrrrrrRk', 'krrrrrrrRRk', '.krrrrrRRk.', '..kkkkkkk..'], { k: '#5a1712', r: '#e4543c', R: '#a3241f', w: '#ffd9cf', n: '#5a3620', g: '#4f9a3a' }, x - 6, y - 50);
  }
  function owl(b, x, y) {
    b.stamp([
      '..kk..............kk..',
      '..knkkkkkkkkkkkkkknk..',
      '..knnnnnnnnnnnnnnnnk..',
      '..knnwwwwnnnnwwwwnnk..',
      '.knnwwwwwwnnwwwwwwnnk.',
      '.knwwwkkwwnnwwkkwwwnk.',
      '.knwwkkkkwyywkkkkwwnk.',
      '.knwwkkokwyywkokkwwnk.',
      '.knnwwkkwwyywwkkwwnnk.',
      '.knnnwwwwnyynwwwwnnnk.',
      '.kNnnnnnnnnnnnnnnnnNk.',
      '.kNNntttttttttttnnNNk.',
      '.kNNnttnttnttnttnnNNk.',
      '.kNNnttttttttttttnNNk.',
      '.kNNntnttnttnttntnNNk.',
      '..kNNttttttttttttNNk..',
      '..kNNntntttnttntnNNk..',
      '...kNNnttttttttnNNk...',
      '....kkNnnnnnnnnNkk....',
      '......kyyk..kyyk......'], { k: '#33211a', n: '#a8754a', N: '#7a5130', w: '#fff8e6', y: '#ffb52e', o: '#ffffff', t: '#e3c79b' }, x - 11, y - 28);
    b.stamp(['kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk', 'kwwwwwwwwwwwwwwwwkwwwwwwwwwwwwwwwk', 'kwsssssssssssssswkwsssssssssssssswk', 'kwwwwwwwwwwwwwwwwkwwwwwwwwwwwwwwwwk', '.kwssssssssssssswkwssssssssssssswk', '.kwwwwwwwwwwwwwwwkwwwwwwwwwwwwwwwk', '..kbbbbbbbbbbbbbbbbbbbbbbbbbbbbbk', '...kkkkkkkkkkkkkkkkkkkkkkkkkkkkk'], { k: '#33211a', w: '#fff8e6', s: '#b9ad8c', b: '#3f6f9c' }, x - 17, y - 8);
  }
  function pencilCup(b, x, y) {
    b.stamp(['..r...b....', '.kyk.kwk.g.', '.yoy.bcb.gk', '.yoy.bcbgk.', '.yoy.bcbgk.', '.yoykbcbgk.', 'kkkkkkkkkkk', 'kvvvvvvvvVk', 'kvvwvwvwvVk', 'kvvvvvvvvVk', '.kvvvvvvVk.', '.kkkkkkkkk.'], { k: '#33211a', r: '#33211a', y: '#ffd24a', o: '#e8a12c', w: '#f3e6c0', b: '#4aa3e8', c: '#8fd0ff', g: '#4f9a3a', v: '#d9695a', V: '#9c3a2e' }, x, y - 12);
  }

  // ---------- Απόκριες ----------

  /** Σερπαντίνες που κρέμονται από το ταβάνι. */
  function streamers(b, cx) {
    for (let i = -8; i <= 8; i++) {
      const x = cx + i * 12, len = 13 + (i * i * 7 + 20) % 13, c = PARTY[(i + 40) % 5];
      for (let y = 0; y < len; y++) { const dx = Math.round(Math.sin(y * 0.75 + i) * 2.4); b.rect(x + dx, y, 2, 1, Math.cos(y * 0.75 + i) > 0 ? c : mix(c, '#33211a', 0.3)); }
    }
  }
  function maypole(b, x, y) {
    const top = y - 62, ring = Array.from({ length: 10 }, (_, i) => { const a = i / 10 * 2 * Math.PI + 0.3; return [x + Math.cos(a) * 19, y - 8 + Math.sin(a) * 5, PARTY[i % 5], Math.sin(a)]; });
    const ribbon = ([px, py, c]) => { b.curve(x, top + 4, x + (px - x) * 0.35, y - 26, px, py - 5, mix(c, '#33211a', 0.25)); b.curve(x + 1, top + 4, x + (px - x) * 0.35 + 1, y - 26, px + 1, py - 5, c); };
    const dancer = ([px, py, c]) => b.stamp(['.hh.', '.ff.', 'cccc', 'fccf', '.cc.', 'cccc', '.kk.'], { h: '#5a3620', f: '#f3c69a', c, k: '#33211a' }, Math.round(px) - 2, Math.round(py) - 6);
    ring.filter(p => p[3] < 0).forEach(p => { ribbon(p); dancer(p); });
    for (let j = 0; j < 58; j++) for (let i = -1; i <= 1; i++) b.set(x + i, top + 2 + j, j < 26 ? PARTY[(j + i * 2 + 10 >> 1) % 5] : i < 0 ? '#cc9a66' : '#a8754a');
    b.rect(x - 7, y - 4, 15, 3, '#6f4a2c'); b.rect(x - 7, y - 4, 15, 1, '#a8754a');
    ring.filter(p => p[3] >= 0).forEach(p => { ribbon(p); dancer(p); });
    flower(b, x, top, '#ffd24a');
  }
  function mask(b, x, y) {   // x, y: κέντρο
    [['#4aa3e8', -15, -14], ['#ffd24a', -9, -19], ['#e4543c', -2, -22], ['#7bd06a', 5, -20], ['#4aa3e8', 11, -16]].forEach(([c, dx, dy]) => {   // φτερά
      for (let t = 0; t <= 1; t += 0.04) { const w = Math.round(3 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.15))); for (let i = -w; i <= w; i++) b.set(x + dx * (0.3 + t) + i, y - 4 + dy * t, i === 0 ? mix(c, '#ffffff', 0.5) : i < 0 ? c : mix(c, '#33211a', 0.2)); }
    });
    const half = ['...kkkk...........', '..kppppkkkk.....kk', '.kpyypppppykkkkkpp', '.kpppkkkkkkppppppp', 'kpppkeeeeeekkppppp', 'kppkeeeeeeeeekpppp', 'kppkeeeeeeeeekpppy', '.kppkeeeeeeekppppp', '.kpppkkkeekkpppppp', '..kpppppkkpppppppp', '...kkypppppyppppkk', '.....kkppppkkkkk..', '.......kkkk.......'];
    const pal = { k: '#4a1440', p: '#c8388f', y: '#ffd24a', e: '#2b2033' };
    b.stamp(half, pal, x - 18, y - 6); b.stamp(half, { ...pal, p: '#9a4fd0' }, x, y - 6, true);
    [-19, 18].forEach((dx, i) => b.curve(x + dx, y, x + dx * 1.35, y + 8, x + dx * 1.1, y + 20, i ? '#ffd24a' : '#e8a12c'));
  }
  function horn(b, x, y) {   // καραμούζα και κομφετί στο τραπέζι
    for (let i = 0; i < 24; i++) { const w = 1 + i * 0.2; b.rect(x - 12 + i, y - 5 - w, 1, w * 2, Math.floor((i + 2) / 4) % 2 ? '#ffd24a' : '#e4543c'); }
    b.rect(x - 15, y - 6, 4, 2, '#fff3bd'); b.rect(x + 12, y - 11, 2, 12, '#4aa3e8');
    const R = rng(63);
    for (let i = 0; i < 34; i++) b.set(x - 26 + R() * 52, y + R() * 6, PARTY[Math.floor(R() * 5)]);
  }
  function balloon(b, x, y, c) {   // x, y: κέντρο
    b.line(x, y + 7, x, y + 36, '#8b7255');
    for (let j = -7; j <= 6; j++) { const half = Math.round(5 * Math.sqrt(1 - (j / 7.4) ** 2)); for (let i = -half; i <= half; i++) b.set(x + i, y + j, Math.abs(i) === half || j === -7 ? mix(c, '#33211a', 0.45) : i > 1 + j * -0.3 ? mix(c, '#33211a', 0.12) : c); }
    b.rect(x - 3, y - 4, 1, 3, '#ffffff'); b.set(x - 2, y - 5, '#ffffff'); b.rect(x - 1, y + 7, 3, 1, mix(c, '#33211a', 0.4));
  }
  const CONFETTI = (() => { const R = rng(29); return Array.from({ length: 46 }, () => [R(), R() * 150, 0.3 + R() * 0.5, PARTY[Math.floor(R() * 5)]]); })();
  /** Κομφετί που πέφτει στο δωμάτιο, πίσω από το terrarium. */
  function confetti({ dot, frame, moving, cx }) {
    const t = moving ? frame : 0;
    CONFETTI.forEach(([u, y, v, c], i) => dot(u * cx * 2 + Math.sin(t * 0.08 + i) * 3, (y + t * v) % 156, c, (t + i) % 8 < 4 ? 2 : 1, 1));
  }

  // ---------- Καθαρά Δευτέρα ----------

  /** Χαρταετός: εξάγωνο με έξι χρωματιστά τρίγωνα και ουρά. x, y: κέντρο, r: ακτίνα. */
  function kite(b, x, y, r, colors, tail) {
    const at = i => [x + Math.sin(i * Math.PI / 3) * r, y - Math.cos(i * Math.PI / 3) * r];
    if (tail) {
      b.curve(x, y + r, x - tail * 0.7, y + r + tail * 0.35, x + tail * 0.4, y + r + tail * 0.8, '#5e4933');
      [0.35, 0.65, 0.95].forEach((t, n) => { const k = 1 - t, px = k * k * x + 2 * k * t * (x - tail * 0.7) + t * t * (x + tail * 0.4), py = k * k * (y + r) + 2 * k * t * (y + r + tail * 0.35) + t * t * (y + r + tail * 0.8); bow(b, Math.round(px) - 2, Math.round(py) - 2, colors[n % colors.length]); });
    }
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const edge = Math.max(Math.abs(i), Math.abs(i * 0.5 + j * 0.866), Math.abs(i * 0.5 - j * 0.866)) / (r * 0.866);   // 1 στην άκρη
      if (edge > 1) continue;
      const part = Math.floor(((Math.atan2(i, -j) / Math.PI * 3) + 6) % 6), c = colors[part % colors.length];
      b.set(x + i, y + j, edge > 1 - 1.3 / r ? mix(c, '#33211a', 0.55) : edge > 0.62 && edge < 0.62 + 1.5 / r ? '#ffffff' : j > 0 ? mix(c, '#33211a', 0.12) : c);
    }
    [0, 1, 2].forEach(i => { const [x0, y0] = at(i), [x1, y1] = at(i + 3); b.line(x0, y0, x1, y1, '#5e4933'); });
  }
  const bow = (b, x, y, c) => b.stamp(['c...c', 'cc.cc', '.ccc.', 'cc.cc', 'c...c'], { c }, x, y);
  const KITES = [['#e4543c', '#ffd24a', '#4aa3e8'], ['#7bd06a', '#ffffff', '#e8912c'], ['#c77be0', '#ffd24a', '#ffffff']];
  /** Χαρταετοί που πετούν έξω από το παράθυρο. */
  function flying({ dot, frame, moving, cx, day: light }) {
    if (light < 0.35) return;   // τη νύχτα δεν πετάει κανείς χαρταετό
    const t = moving ? frame * 0.05 : 0;
    [[13, 15, 0], [44, 27, 1], [17, 55, 2]].forEach(([x, y, n]) => {
      const px = Math.round(x + Math.sin(t + n * 2) * 3), py = Math.round(y + Math.sin(t * 1.4 + n) * 2), c = KITES[n];
      ['..a..', '.aab.', 'aaabb', 'cccaa', '.cca.', '..c..'].forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') pane(dot, cx, px - 2 + i, py - 3 + j, c['abc'.indexOf(ch)]); }));
      for (let i = 0; i < 9; i++) pane(dot, cx, px + Math.round(Math.sin(t * 3 - i * 0.7) * 1.4), py + 3 + i, i % 3 === 2 ? c[0] : '#5e4933');
    });
  }
  function lagana(b, x, y) {
    const R = rng(33);
    b.rect(x - 24, y - 4, 49, 4, '#8a5631'); b.rect(x - 24, y - 4, 49, 1, '#cc9a66'); b.rect(x - 24, y - 1, 49, 1, '#5a3620');
    for (let j = -7; j <= 4; j++) { const half = Math.round(17 * Math.sqrt(1 - (j / 7.6) ** 2)); for (let i = -half; i <= half; i++) b.set(x - 5 + i, y - 8 + j, Math.abs(i) >= half - 1 || j > 2 ? '#8a5426' : dither(x + i, y + j, (j + 7) / 12) ? '#c98a42' : '#e0aa60'); }
    [[-12, -3], [-5, -4], [2, -4], [8, -3], [-9, 0], [-2, 0], [5, 0]].forEach(([dx, dy]) => { b.rect(x - 5 + dx, y - 8 + dy, 3, 1, '#a8682c'); b.rect(x - 5 + dx, y - 7 + dy, 3, 1, '#f0c480'); });
    for (let i = 0; i < 26; i++) { const a = R() * 7, d = Math.sqrt(R()); b.set(x - 5 + Math.cos(a) * d * 14, y - 9 + Math.sin(a) * d * 5, '#fff3d6'); }
    b.stamp(['..kokoo...', '.oookooko.', 'kkkkkkkkkk', 'kwwwwwwwsk', '.kbbbbbbk.', '..kkkkkk..'], { k: '#33211a', o: '#4a3a5a', w: '#ffffff', s: '#cfd3dc', b: '#4aa3e8' }, x + 11, y - 10);
  }
  function spool(b, x, y) {   // καλούμπα: το κουβάρι με τον σπάγκο του χαρταετού
    b.stamp(['kkkkkkkkk', 'knnnnnnnk', 'kkkkkkkkk', '.kwwwwsk.', '.kwsswsk.', '.kwwwwsk.', '.kwsswsk.', '.kwwwwsk.', 'kkkkkkkkk', 'knnnnnnnk', 'kkkkkkkkk'], { k: '#33211a', n: '#c98a4e', w: '#fff8e6', s: '#d8c8a8' }, x, y - 11);
  }

  // ---------- Εθνικές γιορτές ----------

  const BLUE = '#0d5eaf', WHITE = '#ffffff';
  /** Η ελληνική σημαία στις επίσημες αναλογίες. u: pixels ανά λωρίδα · wave(i): πόσο ανεβοκατεβαίνει κάθε στήλη. */
  function flag(b, x, y, u, wave = null) {
    for (let i = 0; i < Math.round(13.5 * u); i++) {
      const lift = wave ? wave(i) : 0, slope = wave ? wave(i + 1) - wave(i - 1) : 0;
      for (let j = 0; j < 9 * u; j++) {
        const col = Math.floor(i / u), row = Math.floor(j / u), canton = col < 5 && row < 5;
        const white = canton ? col === 2 || row === 2 : row % 2 === 1, c = white ? WHITE : BLUE;
        b.set(x + i, y + j + Math.round(lift), slope > 0.35 ? mix(c, '#0a2038', white ? 0.16 : 0.25) : c);
      }
    }
  }
  /** Οκτώ στιγμιότυπα της σημαίας που κυματίζει. */
  const waving = u => Array.from({ length: 8 }, (_, n) => {
    const b = new Buf(Math.round(13.5 * u), 9 * u + 6);
    flag(b, 0, 3, u, i => Math.sin(i / (3.2 * u) - n * Math.PI / 4) * (u > 1 ? 1.9 : 1.1) * Math.min(1, i / (5 * u)));
    return b.canvas();
  });
  const small = waving(1), large = waving(2);
  const wave = ({ pic, frame, moving }, set, x, y) => pic(set[moving ? (frame >> 1) % 8 : 0], x, y - 3);
  function flagpole(b, x, y) {   // ο ιστός της μεγάλης σημαίας
    b.rect(x - 2, y - 66, 2, 62, '#d9dddb'); b.rect(x - 1, y - 66, 1, 62, '#8d9790'); b.rect(x - 3, y - 69, 4, 3, '#ffd24a'); b.set(x - 2, y - 69, '#fff3bd');
    b.rect(x - 8, y - 4, 14, 4, '#8a5631'); b.rect(x - 8, y - 4, 14, 1, '#cc9a66');
  }
  /** Γιρλάντα από σημαίες στον τοίχο. */
  const flagLine = (b, cx) => string(b, cx - 96, cx + 64, 3, 80, 5, '#8b7255', 20, (x, y) => flag(b, x - 7, y + 1, 1));
  /** Γαλανόλευκα υφάσματα πάνω στη λάμπα. */
  function drapes(b, cx) {
    for (let x = cx - 92; x < cx + 92; x++) {
      const u = ((x - cx + 92) % 23) / 23, half = Math.sqrt(1 - (u * 2 - 1) ** 2);
      for (let j = 0; j <= 9 * half; j++) { const ring = j / (9 * half + 0.01); b.set(x, 28 + j, ring > 0.72 ? BLUE : ring > 0.4 ? WHITE : '#2f7fd0'); }
    }
    for (let i = 0; i <= 8; i++) { const x = cx - 92 + i * 23; b.rect(x - 2, 27, 4, 4, '#ffd24a'); b.set(x - 1, 28, '#fff3bd'); }
  }
  function stick(b, x, y, h) { b.rect(x, y - h, 1, h, '#a8754a'); b.set(x, y - h - 1, '#ffd24a'); }
  function evzone(b, x, y) {
    b.rect(x - 12, y - 3, 25, 3, '#8a5631'); b.rect(x - 12, y - 3, 25, 1, '#cc9a66');
    b.stamp([
      '.....kkkkkkk.....',
      '....krrrrrrRk....',
      '....krrrrrrRkk...',
      '....krrrrrrRddk..',
      '...kkkkkkkkkkdk..',
      '...khhffffhhkdk..',
      '...kffeffefffdk..',
      '...kfpffffpfkdk..',
      '...kffhhhhffkdk..',
      '....kfffffFkkk...',
      '..kkkbyyyybkkk...',
      '.kwwkbbyybbkwwk..',
      'kwwwkbybbybkwwwk.',
      'kwwwkbbyybbkwwwk.',
      'kwwskybbbbykswwk.',
      'kwwskkkkkkkkswwk.',
      '.kffkrrrrrrkffk..',
      '..kkkwswswskkk...',
      '....kwswswsk.....',
      '...kwwswwswwk....',
      '..kwwswwswwswk...',
      '..kwswwswwswwk...',
      '.kwwswwwswwwswk..',
      '.kwswwwswwwswwk..',
      '.kkkkkkkkkkkkkk..',
      '....kwwk.kwwk....',
      '....kwwk.kwwk....',
      '....kddk.kddk....',
      '....kwwk.kwwk....',
      '..kkkrrk.krrkkk..',
      '.kddkrrk.krrkddk.',
      '.kkkkkkk.kkkkkkk.'], { k: '#2a1a16', r: '#d8392f', R: '#a3241f', d: '#23202a', h: '#4a2f1c', f: '#f3c69a', F: '#d9a070', e: '#241712', p: '#f0948a', b: '#1d3f78', y: '#ffd24a', w: '#ffffff', s: '#c6d0dc' }, x - 8, y - 35);
  }
  function laurel(b, x, y, r) {   // δάφνινο στεφάνι με γαλανόλευκη κορδέλα. x, y: κέντρο
    for (let n = 0; n < 11; n++) [-1, 1].forEach(side => {
      const a = Math.PI / 2 + side * (0.3 + n * 0.235), px = x + Math.cos(a) * r, py = y + Math.sin(a) * r, dark = n % 2;
      const tx = Math.cos(a + side * 1.2), ty = Math.sin(a + side * 1.2), ix = Math.cos(a + side * 2.2), iy = Math.sin(a + side * 2.2);
      [[tx, ty], [ix, iy]].forEach(([ux, uy], k) => { for (let t = 0; t < 6; t++) { b.set(px + ux * t, py + uy * t, t > 4 ? '#7cc45a' : k ? '#2f6a2c' : dark ? '#3f8a45' : '#4f9a3a'); if (t > 0 && t < 4) b.set(px + ux * t + 1, py + uy * t, k ? '#24531f' : '#2f6a2c'); } });
    });
    b.stamp(['..bb...bb..', '.bwwb.bwwb.', '.bbwwbwwbb.', '...bbbbb...', '..bwb.bwb..', '.bwb...bwb.', '.bwb...bwb.', 'bwb.....bwb', 'bwb.....bwb'], { b: BLUE, w: WHITE }, x - 5, y + r - 3);
  }
  function drum(b, x, y) {
    b.line(x - 6, y - 17, x + 14, y - 23, '#cc9a66'); b.line(x + 6, y - 17, x - 14, y - 23, '#a8754a'); b.rect(x + 13, y - 24, 3, 2, '#e8c79a'); b.rect(x - 15, y - 24, 3, 2, '#e8c79a');
    for (let i = -13; i <= 13; i++) {
      const bend = Math.round(3 * Math.sqrt(1 - (i / 13.6) ** 2)), edge = Math.abs(i) === 13;
      for (let j = y - 16 - bend; j <= y - 4 + bend; j++) {
        const top = j <= y - 16 + bend, rim = (j > y - 16 + bend && j <= y - 13 + bend) || j > y - 7 + bend, k = (i + 40) % 9, zig = Math.abs(k - 4) + y - 12 + bend;
        b.set(x + i, j, edge || j === y - 4 + bend ? '#33211a' : top ? '#fff8e6' : rim ? '#ffd24a' : j === zig ? WHITE : dither(x + i, j, (i + 6) / 30) ? '#0b4c8f' : BLUE);
      }
    }
  }

  // ---------- Πάσχα και Πρωτομαγιά ----------

  const RED_EGG = '#d1202f';
  function egg(b, x, y, c, band) {   // x: κέντρο, y: κορυφή
    [1, 2, 3, 3, 4, 4, 4, 3, 2].forEach((half, j) => { for (let i = -half; i <= half; i++) b.set(x + i, y + j, Math.abs(i) === half || j === 0 || j === 8 ? mix(c, '#33211a', 0.4) : i > 1 ? mix(c, '#33211a', 0.14) : c); });
    if (band) for (let i = -3; i <= 3; i++) { b.set(x + i, y + 4 + (i & 1), band); b.set(x + i, y + 6, i & 1 ? band : c); }
    b.set(x - 2, y + 2, '#ffffff'); b.set(x - 1, y + 1, mix(c, '#ffffff', 0.7));
  }
  function hangingEggs(b, cx) {
    [[-80, 10], [-52, 15], [-24, 9], [6, 16], [36, 10]].forEach(([dx, y], i) => {
      const c = [RED_EGG, '#4aa3e8', '#ffd24a', RED_EGG, '#9a6fd0'][i];
      b.line(cx + dx, 0, cx + dx, y - 1, '#a3ab9c'); egg(b, cx + dx, y, c, c === '#ffd24a' ? '#e4543c' : '#fff3bd');
      b.stamp(['c...c', '.ccc.', 'c...c'], { c: '#f093c0' }, cx + dx - 2, y - 2);
    });
  }
  function candle(b, x, y) {   // λαμπάδα
    b.rect(x - 7, y - 3, 15, 3, '#e8a12c'); b.rect(x - 7, y - 3, 15, 1, '#fff3bd'); b.rect(x - 3, y - 6, 7, 3, '#ffd24a');
    b.rect(x - 2, y - 52, 5, 46, '#fff8e6'); b.rect(x - 2, y - 52, 1, 46, '#ffffff'); b.rect(x + 2, y - 52, 1, 46, '#d8c8a8'); b.rect(x - 2, y - 52, 5, 1, '#e8dcc0'); b.rect(x, y - 54, 1, 2, '#33211a');
    b.stamp(['.oo...oo.', 'orro.orro', 'orrrorrro', '.orrwrro.', '..orrro..', '.orororo.', '.oro.oro.', 'oro...oro', 'oro...oro', 'oo.....oo'], { r: '#f093c0', o: '#b33d7c', w: '#ffffff' }, x - 4, y - 38);
    flower(b, x, y - 40, '#ffffff'); flower(b, x - 3, y - 26, '#e4543c', false); flower(b, x + 4, y - 24, '#ffd24a', false);
  }
  /** Η φλόγα της λαμπάδας. */
  function flame({ dot, frame, moving, cx }) {
    const x = cx - 140, y = 113, s = moving ? Math.round(Math.sin(frame * 0.9)) : 0;
    dot(x - 4, y - 5, halo('#ffd24a'), 9, 7); dot(x - 2, y - 7, halo('#ffd24a'), 5, 11);
    dot(x - 1, y - 2, '#ff9a2e', 3, 3); dot(x + (s > 0 ? 1 : 0), y - 5, '#ff9a2e', 1, 3); dot(x, y - 3, '#ffe27a', 1, 4); dot(x, y - 1, '#ffffff', 1, 2);
  }
  function basket(b, x, y) {   // x: κέντρο
    for (let a = 0; a <= Math.PI; a += 0.04) { b.set(x + Math.cos(a) * 11, y - 12 - Math.sin(a) * 15, '#8a5631'); b.set(x + Math.cos(a) * 10, y - 12 - Math.sin(a) * 14, '#c98a4e'); }
    [[-7, 19], [0, 21], [7, 19], [-4, 17], [4, 17]].forEach(([dx, up]) => egg(b, x + dx, y - up, RED_EGG, null));
    for (let j = 0; j < 12; j++) { const half = 13 - (j >> 2); for (let i = -half; i <= half; i++) b.set(x + i, y - 12 + j, Math.abs(i) === half || j === 11 ? '#5a3620' : j < 2 ? '#cc9a66' : ((i + 40 >> 1) + (j >> 1)) % 2 ? '#a8754a' : '#8a5631'); }
    b.stamp(['cc...cc', '.cc.cc.', '..ccc..', '.cc.cc.', '.c...c.'], { c: '#4aa3e8' }, x - 3, y - 12);
  }
  function tsoureki(b, x, y) {
    b.rect(x - 22, y - 2, 45, 2, '#dfe6ea'); b.rect(x - 20, y, 41, 1, '#93a2ab');
    for (let i = -19; i <= 19; i++) {
      const u = 1 - (i / 20) ** 2, top = Math.round(5 + 6 * Math.sqrt(u) + 1.6 * Math.abs(Math.sin(i / 3.9)));
      for (let j = 0; j < top; j++) {   // πλεξούδα: λοξές γραμμές που αλλάζουν φορά στη μέση
        const lane = (j < top / 2 ? i + j * 1.2 : i - j * 1.2) + 60, cut = lane % 8;
        b.set(x + i, y - 3 - j, j === top - 1 || Math.abs(i) === 19 ? '#6b3a16' : cut < 1.2 ? '#7f4a1e' : cut < 4 ? '#c47a32' : cut < 5.4 ? '#f0c07a' : '#dd9a48');
      }
    }
    egg(b, x + 9, y - 16, RED_EGG, null);
    [[-13, 8], [-8, 11], [-3, 7], [1, 11], [-10, 5], [15, 6]].forEach(([dx, up]) => b.rect(x + dx, y - up, 2, 1, '#fff3d6'));
  }
  function jug(b, x, y, stems) {   // κανάτα με κλαδιά. stems: ζωγραφίζει ό,τι βγαίνει από το στόμιο
    stems(x, y - 17);
    b.stamp(['.kkkkkkkkk...', '.kwwwwwwsk...', '..kbbbbbk.kk.', '..kwwwwskkkk.', '.kwwwwwwsk.kk', 'kwwbwwbwwsk.k', 'kwbbbbbbbsk.k', 'kwwbwwbwwskkk', 'kwwwwwwwwskk.', 'kwwwwwwwwsk..', 'kwbwbwbwbsk..', '.kwwwwwwsk...', '..kwwwwsk....', '..kbbbbbk....', '..kkkkkkk....'], { k: '#33485c', w: '#ffffff', s: '#cdd8e2', b: '#3f7fc0' }, x - 5, y - 15);
  }
  const lilac = b => (x, y) => [[-13, -20], [-4, -28], [7, -25], [14, -15]].forEach(([dx, dy], n) => {   // πασχαλιά
    b.curve(x, y + 2, x + dx * 0.3, y + dy * 0.6, x + dx, y + dy, '#5a7a3a');
    [[0.45, -4], [0.6, 4]].forEach(([t, s]) => b.stamp(['.gg.', 'ggGg', '.gG.'], { g: '#5fa84a', G: '#3f7a33' }, Math.round(x + dx * t + s) - 2, Math.round(y + dy * t)));
    const R = rng(70 + n);
    for (let i = 0; i < 70; i++) { const v = R(), half = 4.2 * Math.sin(Math.PI * (0.12 + v * 0.8)); b.set(x + dx + (R() * 2 - 1) * half, y + dy - 9 + v * 14, ['#9a6fd0', '#b892e6', '#d9c0f5', '#7a4fb0'][Math.floor(R() * 4)]); }
  });
  const wildflowers = b => (x, y) => [[-15, -16], [-10, -26], [-3, -20], [3, -31], [9, -22], [15, -27], [17, -13], [-5, -12], [7, -11]].forEach(([dx, dy], n) => {
    b.curve(x, y + 2, x + dx * 0.3, y + dy * 0.6, x + dx, y + dy, n % 2 ? '#4f9a3a' : '#2f6a2c');
    b.set(x + dx * 0.5 + 1, y + dy * 0.6, '#7cc45a'); b.set(x + dx * 0.5 + 2, y + dy * 0.6 - 1, '#7cc45a');
    flower(b, x + dx, y + dy, ['#e4543c', '#ffffff', '#5a8ae8', '#ffffff', '#e4543c', '#ffd24a', '#f093c0', '#ffd24a', '#e4543c'][n]);
  });
  function chick(b, x, y) {
    b.stamp(['...kkkkk...', '..kyyyyyk..', '.kywyyyyyk.', '.kykyyykyk.', '.kyyoooyyk.', '.kyyyoyyok.', 'kwkwwkwwkwk', 'kwwwwwwwwwk', 'kwwwwwwwwsk', '.kwwwwwwsk.', '..kkkkkkk..'], { k: '#5a3a16', y: '#ffd24a', o: '#e8822c', w: '#ffffff', s: '#d5dbe0' }, x, y - 11);
  }
  function flowerWreath(b, x, y, r) {   // x, y: κέντρο
    const R = rng(91);
    for (let i = 0; i < 420; i++) { const a = R() * 2 * Math.PI, d = r + (R() - 0.5) * 8; b.set(x + Math.cos(a) * d, y + Math.sin(a) * d, ['#2f6a2c', '#4f9a3a', '#7cc45a', '#24531f'][Math.floor(R() * 4)]); }
    for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * Math.PI, d = r + (i % 2 ? 2 : -2); flower(b, Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d), PETALS[(i * 2) % 5]); }
    b.line(x, y - r - 4, x, y - r - 9, '#8b7255');
  }
  /** Πεταλούδες στο δωμάτιο. */
  function butterflies({ dot, frame, moving, cx }) {
    [[-58, 14, '#ffb52e'], [30, 12, '#8fc4ff'], [-122, 108, '#f093c0'], [136, 114, '#ffd24a']].forEach(([dx, y, c], i) => {
      const t = moving ? frame * 0.06 + i * 2 : i * 2, px = cx + dx + Math.sin(t) * 10, py = y + Math.sin(t * 2.3) * 4, open = !moving || (frame + i) % 4 < 2;
      dot(px, py, '#33211a', 1, 4);
      if (open) { dot(px - 3, py - 1, c, 3, 3); dot(px + 1, py - 1, c, 3, 3); dot(px - 2, py + 2, c, 2, 2); dot(px + 1, py + 2, c, 2, 2); } else { dot(px - 1, py - 1, c, 1, 4); dot(px + 1, py - 1, c, 1, 4); }
    });
  }
  function daisyPot(b, x, y) { b.rect(x + 5, y - 9, 1, 4, '#4f9a3a'); b.rect(x + 2, y - 7, 1, 3, '#4f9a3a'); b.rect(x + 8, y - 8, 1, 4, '#4f9a3a'); flower(b, x + 5, y - 12, '#ffffff'); flower(b, x + 1, y - 8, '#f093c0', false); flower(b, x + 9, y - 9, '#ffd24a', false); b.stamp(['kkkkkkkkk', 'koooooooR', '.koooooRk', '.kkkkkkk.'], { k: '#5a2a16', o: '#d0703f', R: '#9c4a28' }, x + 1, y - 5); }

  // ---------- Ο κατάλογος ----------

  const PENNANT = ['ccccccc', 'ccccccc', '.ccccc.', '.ccccc.', '..ccc..', '...c...'];
  const FLAG = { x: -143, y: 100, w: 32, h: 70, label: 'Ελληνική σημαία',
    say: ['Η ελληνική σημαία', 'Έχει εννέα οριζόντιες λωρίδες, πέντε μπλε και τέσσερις λευκές, και πάνω αριστερά έναν λευκό σταυρό σε μπλε φόντο.'] };
  /** Όσα είναι ίδια στις δύο εθνικές επετείους. */
  const NATIONAL = {
    table(b, { cx }) { drapes(b, cx); [-64, 48].forEach(dx => { stick(b, cx + dx, 58, 15); b.rect(cx + dx - 2, 58, 5, 2, '#6f4a2c'); flag(b, cx + dx + 1, 43, 1); }); },
    window: room => wave(room, large, room.cx - 140, 104),
    beside: room => { room.dot(room.cx - 13, 84, '#a8754a', 1, 28); wave(room, small, room.cx - 12, 84); },
    icon: b => { b.rect(1, 1, 1, 15, '#d9dddb'); b.rect(0, 0, 3, 1, '#ffd24a'); flag(b, 2, 2, 1); },
    motif: ['...#...', '...#...', '...#...', '#######', '...#...', '...#...', '...#...'], motifColor: WHITE,
    trim: { step: 12, color: '#8b7255', item: PENNANT, pals: [{ c: BLUE }, { c: WHITE }] },
  };

  const TREE = { x: -148, y: 101, w: 44, h: 68, label: 'Χριστουγεννιάτικο δέντρο',
    say: ['Το δέντρο', 'Το έλατο είναι αειθαλές φυτό: κρατάει τις βελόνες του όλο τον χειμώνα. Αυτό εδώ είναι από pixels, οπότε δεν χρειάστηκε να κοπεί κανένα δέντρο.'] };

  /* id: το όνομα στη διεύθυνση και στα χρώματα του style.css
     when: πρώτη και τελευταία ημέρα, για την περίοδο που αρχίζει μέσα στο έτος y. Αν δύο γιορτές πέσουν μαζί, ισχύει η πρώτη της λίστας
     say: τι λέει ο βάτραχος · spots: στολίδια που πατιούνται, σε pixels της σκηνής ως προς το κέντρο του terrarium (με when: μόνο όσες ημέρες υπάρχουν)
     wall, table: στολίδια πίσω και μπροστά από το terrarium · sky, window, beside, glow: όσα είναι στο παράθυρο, δίπλα στον βάτραχο ή ανάβουν
     hat, icon, motif, trim: καπέλο του βατράχου, εικονίδιο της κεφαλίδας, σχέδιο στο φόντο, γιρλάντα κάτω από την κεφαλίδα */
  const LIST = [
    {
      id: 'protoxronia', name: 'Πρωτοχρονιά', when: y => [day(y, 1, 1), day(y, 1, 2)], snow: true,
      say: date => ['Καλή χρονιά!', `Εύχομαι το ${newYear(date)} να είναι γεμάτο υγεία, χαρά και πράσινα φύλλα. Τα στολίδια υπάρχουν μόνο στην εικόνα: στο πραγματικό terrarium δεν άλλαξε τίποτα.`],
      spots: [TREE, { x: 105, y: 148, w: 46, h: 22, label: 'Βασιλόπιτα',
        say: ['Η βασιλόπιτα', 'Κόβεται την Πρωτοχρονιά, στη γιορτή του Αγίου Βασιλείου. Σε ένα κομμάτι της είναι κρυμμένο το φλουρί, και όποιος το βρει θεωρείται ο τυχερός της χρονιάς.'] }],
      wall(b, { cx, date }) { bigNumber(b, newYear(date), cx); tree(b, cx - 126, 169); vasilopita(b, cx + 128, 169, newYear(date)); },
      table(b, { cx }) { garland(b, cx, '#e8a12c'); gift(b, cx - 109, 176, 14, 12, '#4a58a8', '#ffd24a'); snowman(b, cx + 52, 59); },
      window(room) { snowfall(room); fireworks(room); },
      glow(room) {
        twinkle(room);
        if (room.day < 0.35) balloons(newYear(room.date), room.cx, (x, y) => { room.dot(x, y, '#ffd24a', 2, 2); room.dot(x, y, '#fff3bd'); });
      },
      hat: { x: 4, y: -11, pal: { k: '#3a2a5a', a: '#6a4fc0', b: '#ffd24a', y: '#fff3bd', p: '#ff7ab0' },
        rows: ['...pyp....', '....p.....', '...kbk....', '...kbk....', '..kaabk...', '..kabbk...', '..kbbaak..', '.kbbaaak..', '.kbaaabk..', '.kaaabbbk.', 'kaaabbbaak', 'kkkkkkkkkk'] },
      icon: ['................', '...y........p...', '.....kkkkkk.....', '..p.kSSSSSSk.y..', '...kwwwwwwwwk...', '..kwwwwkkwwwwk..', '..kwwwwkkwwwwk..', '.kwwwwwkkwwwwwk.', '.kwwwwwkkwwwwwk.', '.kwwwwwkkkkwwwk.', '.kwwwwwwkkkwwwk.', '..kwwwwwwwwwwk..', '..kwwwwwwwwwwk..', '...kwwwwwwwwk...', '.y..kkkkkkkk..p.', '................'],
      motif: ['...#...', '...#...', '..###..', '#######', '..###..', '...#...', '...#...'], motifColor: '#ffe08a',
      trim: { step: 16, color: '#7a5310', item: ['.kyk.', 'kyyyk', 'yywyy', 'kyyyk', '.kyk.'], pals: [{ k: '#c98a1c', y: '#ffd24a', w: '#ffffff' }, { k: '#8d97a6', y: '#dfe6ee', w: '#ffffff' }] },
    },
    {
      id: 'xristougenna', name: 'Χριστούγεννα', when: y => [day(y, 12, 8), day(y + 1, 1, 6)], snow: true,
      say: date => [!counting(date) ? 'Χρόνια πολλά!' : date.getDate() <= 25 ? 'Καλά Χριστούγεννα!' : date.getDate() < 31 ? 'Χρόνια πολλά!' : 'Απόψε αλλάζει ο χρόνος!',
        `Στόλισα δέντρο και καραβάκι δίπλα στο terrarium. ${counting(date) ? `Ο πίνακας στον τοίχο μετράει αντίστροφα για το ${newYear(date)}. ` : ''}Τα στολίδια υπάρχουν μόνο στην εικόνα: τα φυτά συνεχίζουν κανονικά τη ζωή τους μέσα στο γυαλί.`],
      spots: [TREE, { x: 104, y: 114, w: 48, h: 56, label: 'Καραβάκι',
        say: ['Το καραβάκι', 'Στα ελληνικά νησιά και στα παράλια στόλιζαν παλιά καραβάκια αντί για δέντρα. Συνδέονται με τους ναυτικούς και με τον προστάτη τους, τον Άγιο Νικόλαο, που γιορτάζει στις 6 Δεκεμβρίου.'] },
        { ...BOARD, when: counting, label: 'Αντίστροφη μέτρηση',
          say: ['Η αντίστροφη μέτρηση', 'Δείχνει πόσος χρόνος μένει ως την Πρωτοχρονιά. Μόλις μηδενίσει, το site αλλάζει μόνο του και βάζει τα πρωτοχρονιάτικα στολίδια.'] }],
      wall(b, { cx, date }) { if (counting(date)) { countdownBoard(b, cx); snowflakes(b, cx, [[-78, 9], [78, 9]]); } else snowflakes(b, cx); tree(b, cx - 126, 169); boat(b, cx + 128, 169); },
      table(b, { cx }) {
        garland(b, cx, '#d8392f'); snowman(b, cx + 52, 59);
        gift(b, cx - 109, 176, 14, 12, '#2f74b8', '#ffd24a'); gift(b, cx + 95, 177, 13, 10, '#d8392f', '#fff3da');
      },
      window: snowfall,
      glow(room) { twinkle(room); if (counting(room.date)) countdown(room); },
      hat: { x: 2, y: -9, pal: { k: '#5a1712', r: '#d8392f', R: '#a3241f', w: '#fff8ee', s: '#cfd3dc' },
        rows: ['.....kkkk.....', '...kkrrrrkk...', '..krrrrrrrrk..', '.krrrrrrRkrRk.', '.krrrrrRk.kwwk', 'krrrrrrRk.kwsk', 'kwwwwwwwwwwkk.', 'wwwwwwwwwwwws.', 'wwwwwwwwwwwss.', '.ssssssssssss.'] },
      icon: ['.......yy.......', '......yyyy......', '.......kk.......', '......kggk......', '.....kglggk.....', '....kgrgggGk....', '...kkgggyGGkk...', '....kglgggGk....', '...kgyggrgGGk...', '..kgglgggggGGk..', '.kkkgggyggGGkkk.', '..kgrlggggrGGk..', '.kglggygggggGGk.', 'kkkkkkknnkkkkkkk', '......knNk......', '......kkkk......'],
      motif: ['...#...', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '...#...'], motifColor: '#ffffff',
      trim: { step: 16, color: '#2d7544', item: ['.kk.', 'kbbk', 'bwbb', 'bbbb', '.bb.'], pals: ['#e4543c', '#ffd24a', '#4aa3e8', '#7bd06a'].map(b => ({ k: '#33211a', b, w: '#ffffff' })) },
    },
    {
      id: 'ierarxes', name: 'Τριών Ιεραρχών', when: y => [day(y, 1, 29), day(y, 1, 30)],
      say: () => ['Η γιορτή των γραμμάτων', 'Στις 30 Ιανουαρίου γιορτάζουν οι Τρεις Ιεράρχες, οι προστάτες των γραμμάτων: ο Μέγας Βασίλειος, ο Γρηγόριος ο Θεολόγος και ο Ιωάννης ο Χρυσόστομος. Χρόνια πολλά σε μαθητές και δασκάλους!'],
      spots: [{ x: -147, y: 118, w: 42, h: 51, label: 'Βιβλία', say: ['Τα βιβλία', 'Το χαρτί φτιάχνεται κυρίως από ίνες ξύλου. Έτσι και ένα βιβλίο ξεκινάει τη ζωή του από ένα φυτό.'] },
        { x: 111, y: 140, w: 34, h: 30, label: 'Κουκουβάγια', say: ['Η κουκουβάγια', 'Στην αρχαία Ελλάδα ήταν το ιερό πουλί της Αθηνάς, της θεάς της σοφίας. Γι’ αυτό τη βλέπουμε ακόμη δίπλα σε βιβλία και σχολεία.'] }],
      wall(b, { cx }) { alphabet(b, cx); bookPile(b, cx - 126, 169); owl(b, cx + 128, 170); },
      table(b, { cx }) { pennants(b, cx, ['#b3473a', '#d9a441', '#3f6f9c', '#4f7f4a', '#7a5a96']); pencilCup(b, cx + 52, 59); },
      hat: { x: 0, y: -8, pal: { k: '#14161b', d: '#33363d', h: '#565a63', y: '#ffd24a', o: '#e8a12c' },
        rows: ['.......kkk........', '....kkkhhhkkk.....', '.kkkhhhhhhhhhkkk..', 'khhhhhhhyyyyyyyyk.', '.kkkddddddddkkk.y.', '....kkkdddkkk...y.', '....kdkkkkkdk...y.', '....kdddddddk..yoy', '....kkkkkkkkk..yoy'] },
      icon: ['................', '................', '.kkkkkk..kkkkkk.', 'kwwwwwwkkwwwwwwk', 'kwSSSSwwwwSSSSwk', 'kwwwwwwsswwwwwwk', 'kwSSSSwsswSSSwwk', 'kwwwwwwsswwwwwwk', 'kwSSSwwsswSSSSwk', 'kwwwwwwsswwwwwwk', 'kwSSSSwsswSSwwwk', 'kwwwwwwsswwwwwwk', 'krwwwwwwwwwwwwrk', 'krrrrrrkkrrrrrrk', '.kkkkkk..kkkkkk.', '................'],
      motif: ['..###..', '.#...#.', '#.....#', '#.....#', '.#...#.', '..#.#..', '###.###'], motifColor: '#fff3bd',
      trim: { step: 16, color: '#8b7255', item: ['.p.', 'ppp', 'yyy', 'yyY', 'yyY', 'www', '.k.'], pals: ['#ffd24a', '#e4543c', '#4aa3e8', '#7bd06a'].map(y => ({ p: '#f093c0', y, Y: mix(y, '#33211a', 0.2), w: '#f3e6c0', k: '#33211a' })) },
    },
    {
      id: 'apokries', name: 'Απόκριες', when: y => [fromEaster(y, -59), fromEaster(y, -49)],   // από την Τσικνοπέμπτη ως την τελευταία Κυριακή
      say: () => ['Καλές Απόκριες!', 'Κρέμασα σερπαντίνες, έφερα μάσκα και γαϊτανάκι, και έβαλα το πιο αστείο μου καπέλο. Εσύ τι θα ντυθείς;'],
      spots: [{ x: -147, y: 104, w: 42, h: 66, label: 'Γαϊτανάκι', say: ['Το γαϊτανάκι', 'Είναι χορός της Αποκριάς. Δώδεκα χορευτές κρατούν από μία κορδέλα και, καθώς γυρίζουν γύρω από τον στύλο, οι κορδέλες πλέκονται επάνω του. Στην Ελλάδα το έφεραν πρόσφυγες από τον Πόντο και τη Μικρά Ασία.'] },
        { x: 109, y: 107, w: 42, h: 38, label: 'Μάσκα', say: ['Η μάσκα', 'Και στη φύση υπάρχουν μεταμφιέσεις. Πολλά έντομα μοιάζουν με φύλλα ή κλαδιά, για να μην τα βλέπουν όσοι θέλουν να τα φάνε. Αυτό λέγεται καμουφλάζ.'] }],
      wall(b, { cx }) { streamers(b, cx); maypole(b, cx - 126, 170); mask(b, cx + 130, 130); horn(b, cx + 128, 168); },
      table(b, { cx }) { pennants(b, cx, PARTY); balloon(b, cx - 105, 134, '#e4543c'); balloon(b, cx + 105, 130, '#4aa3e8'); },
      window: confetti,
      hat: { x: 0, y: -10, pal: { k: '#2b1233', r: '#e4543c', b: '#6a4fc0', y: '#ffd24a', Y: '#e8a12c', w: '#fff8d8' },
        rows: ['.wy............wy.', 'yyYY..........yyYY', '.YYkk........kkYY.', '..krrkk....kkbbk..', '..krrrrkkkkbbbbk..', '...krrrrrbbbbbk...', '...krrrrrbbbbbk...', '..kyyyyyyyyyyyyk..', '..kYYYYYYYYYYYYk..', '...kkkkkkkkkkkk...'] },
      icon: ['................', '..yy...rr...bb..', '..yyy..rr..bbb..', '...yyy.rr.bbb...', '..kkkkk..kkkkk..', '.kppppPkkpppppk.', 'kppppppppppppppk', 'kppkkkkppkkkkppk', 'kpkwwwwkkwwwwkpk', 'kpkwwwwkkwwwwkpk', 'kppkkkkppkkkkppk', '.kpppppppppppPk.', '..kpppPkkpppPk..', '...kkkk..kkkk...', '................', '................'],
      motif: ['...#...', '..###..', '.##.##.', '##...##', '.##.##.', '..###..', '...#...'], motifColor: '#ffffff',
      trim: { step: 16, color: '#8b7255', item: PENNANT, pals: PARTY.map(c => ({ c })) },
    },
    {
      id: 'kathara', name: 'Καθαρά Δευτέρα', when: y => [fromEaster(y, -48), fromEaster(y, -48)],
      say: () => ['Καλή Σαρακοστή!', 'Σήμερα πετάμε χαρταετό και τρώμε λαγάνα. Τα φυτά μου δεν χρειάζονται τραπέζι: φτιάχνουν μόνα τους την τροφή τους, με φως, νερό και διοξείδιο του άνθρακα (CO2).'],
      spots: [{ x: -146, y: 106, w: 40, h: 60, label: 'Χαρταετός', say: ['Ο χαρταετός', 'Ανεβαίνει επειδή ο άνεμος χτυπάει τη γερμένη επιφάνειά του και τη σπρώχνει προς τα πάνω. Η ουρά του τον βοηθάει να μένει σταθερός.'] },
        { x: 103, y: 152, w: 50, h: 18, label: 'Λαγάνα', say: ['Η λαγάνα', 'Είναι το ψωμί της Καθαράς Δευτέρας. Στην παραδοσιακή συνταγή γίνεται χωρίς προζύμι, γι’ αυτό βγαίνει πλατιά και λεπτή.'] }],
      wall(b, { cx }) {
        string(b, cx - 96, cx + 64, 2, 80, 4, '#8b7255', 32, (x, y, i) => kite(b, x, y + 8, 6, KITES[i % 3], 8));
        kite(b, cx - 126, 126, 19, ['#e4543c', '#ffd24a', '#2f74b8'], 24); lagana(b, cx + 128, 170);
      },
      table(b, { cx }) { spool(b, cx + 53, 59); spool(b, cx - 108, 176); string(b, cx - 92, cx + 92, 29, 46, 5, '#8b7255', 11.5, (x, y, i) => bow(b, x - 2, y - 2, PARTY[i % 5])); },
      window: flying,
      hat: { x: 1, y: -6, pal: { k: '#33211a', r: '#2f74b8', R: '#1d4f86', w: '#fff8e6', y: '#ffd24a' },
        rows: ['......kyyk........', '....kkrrrrkk......', '..kkrrrrrrrrkk....', '..krrrwwwwrrrk....', '.krrrrwwwwrrrrkkkk', '.kRRRRRRRRRRRRRRRk', '.kkkkkkkkkkkkkkkk.'] },
      icon: ['................', '......kkkk......', '....kkrrkykk....', '...krrrrkyyyk...', '..krrrrrkyyyyk..', '..krrrrrkyyyyk..', '..kkkkkkkkkkkk..', '..kbbbbbkrrrrk..', '..kbbbbbkrrrrk..', '...kbbbbkrrrk...', '....kkbbkrkk....', '......kkkk......', '.......k........', '.....r.k.r......', '.....rrkrr......', '.....r.k.r......'],
      motif: ['..##...', '.####..', '######.', '.####..', '..##...', '...#...', '....##.'], motifColor: '#ffffff',
      trim: { step: 16, color: '#8b7255', item: ['cc...cc', 'ccc.ccc', '.ccCcc.', 'ccc.ccc', 'cc...cc'], pals: PARTY.map(c => ({ c, C: mix(c, '#33211a', 0.35) })) },
    },
    {
      id: 'martiou25', name: '25η Μαρτίου', when: y => [day(y, 3, 24), day(y, 3, 25)], ...NATIONAL,
      say: () => ['Χρόνια πολλά!', 'Στις 25 Μαρτίου γιορτάζουμε την Επανάσταση του 1821, με την οποία η Ελλάδα κέρδισε την ελευθερία της. Την ίδια ημέρα είναι και ο Ευαγγελισμός της Θεοτόκου.'],
      spots: [FLAG, { x: 115, y: 134, w: 27, h: 36, label: 'Τσολιάς', say: ['Ο τσολιάς', 'Φοράει φέσι, φουστανέλα και τσαρούχια με φούντα. Τη φουστανέλα τη φορούσαν πολλοί από τους αγωνιστές του 1821.'] }],
      wall(b, { cx }) { flagLine(b, cx); flagpole(b, cx - 140, 169); evzone(b, cx + 128, 170); },
      hat: { x: 1, y: -8, pal: { k: '#2a1a16', r: '#d8392f', R: '#a3241f', d: '#23202a', h: '#4a4456' },
        rows: ['....kkkkkkk......', '...krrrrrrRkkk...', '...krrrrrrRkhdk..', '...krrrrrrRkkhdk.', '..krrrrrrrrRkhdk.', '..krrrrrrrrRkhdk.', '..kRRRRRRRRRkhdk.', '..kkkkkkkkkkkhdk.', '.............hdk.', '............khdk.', '............kkkk.'] },
    },
    {
      id: 'pasxa', name: 'Πάσχα', when: y => [fromEaster(y, -8), fromEaster(y, 7)],   // από το Σάββατο του Λαζάρου ως την Κυριακή του Θωμά
      say: date => date < easter(date.getFullYear())
        ? ['Καλό Πάσχα!', 'Έφερα λαμπάδα, τσουρέκι και ένα καλάθι με κόκκινα αυγά. Υπάρχουν μόνο στην εικόνα, οπότε το τζάμι του terrarium δεν κινδυνεύει από το τσούγκρισμα.']
        : ['Χρόνια πολλά!', 'Έχω λαμπάδα, τσουρέκι και κόκκινα αυγά. Υπάρχουν μόνο στην εικόνα, οπότε το τζάμι του terrarium δεν κινδυνεύει από το τσούγκρισμα.'],
      spots: [{ x: -128, y: 141, w: 28, h: 29, label: 'Κόκκινα αυγά', say: ['Τα κόκκινα αυγά', 'Βάφονται τη Μεγάλη Πέμπτη, που γι’ αυτό λέγεται και Κοκκινοπέφτη. Στο τσούγκρισμα, όποιος κρατάει το αυγό που δεν έσπασε συνεχίζει με τον επόμενο.'] },
        { x: 120, y: 112, w: 36, h: 38, label: 'Πασχαλιά', say: ['Η πασχαλιά', 'Είναι θάμνος με μοβ ή λευκά αρωματικά άνθη. Πήρε το όνομά της επειδή ανθίζει την άνοιξη, κοντά στο Πάσχα.'] }],
      wall(b, { cx }) { hangingEggs(b, cx); jug(b, cx + 138, 160, lilac(b)); tsoureki(b, cx + 127, 171); candle(b, cx - 140, 169); basket(b, cx - 114, 170); },
      table(b, { cx }) { vine(b, cx, ['#e4543c', '#ffffff', '#ffd24a', '#f093c0']); chick(b, cx + 52, 59); },
      sky: meadow, window: butterflies, glow: flame,
      hat: { x: 1, y: -13, pal: { k: '#6b5a5e', w: '#ffffff', p: '#f7a8c4', s: '#d9d3da', b: '#f093c0', B: '#b33d7c' },
        rows: ['..kkk......kkk..', '.kwwwk....kwwwk.', '.kwpwk....kwpwk.', '.kwpwk....kwpwk.', '.kwpsk....kwpsk.', '.kwpsk....kwpsk.', '.kwpsk....kwpsk.', '.kwpsk....kwpsk.', '.kwpsk....kwpsk.', '.kwpsk....kwpsk.', '..kwsk....kwsk..', '.bbbbbbbbbbbbbb.', 'BBBBBBBBBBBBBBBB'] },
      icon: ['................', '......kkkk......', '.....krrrrk.....', '....kwwrrrrk....', '....kwrrrrrk....', '...kwrrrrrrRk...', '...krrrrrrrRk...', '..kyryyryyryRk..', '..kyyryyryyrRk..', '..krrrrrrrrrRk..', '..krrrrrrrrrRk..', '..krrrrrrrrRRk..', '...krrrrrrRRk...', '....kRRRRRRk....', '.....kkkkkk.....', '................'],
      motif: ['..###..', '.#.###.', '#.#####', '#.#####', '#######', '#######', '.#####.'], motifColor: '#fffbe0',
      trim: { step: 16, color: '#4f9a3a', item: ['.kkk.', 'kwcck', 'wcccc', 'zzzzz', 'ccccc', 'kcccK', '.kkk.'], pals: [RED_EGG, '#ffd24a', RED_EGG, '#4aa3e8'].map(c => ({ k: mix(c, '#33211a', 0.4), K: mix(c, '#33211a', 0.4), c, w: '#ffffff', z: c === '#ffd24a' ? '#e4543c' : '#fff3bd' })) },
    },
    {
      id: 'protomagia', name: 'Πρωτομαγιά', when: y => [day(y, 5, 1), day(y, 5, 1)],
      say: () => ['Καλό μήνα και καλή Πρωτομαγιά!', 'Έπλεξα ένα μαγιάτικο στεφάνι και γέμισα μια κανάτα με αγριολούλουδα. Σήμερα πάμε βόλτα στη φύση, χωρίς να πατάμε τα λουλούδια!'],
      spots: [{ x: -149, y: 106, w: 46, h: 48, label: 'Μαγιάτικο στεφάνι', say: ['Το μαγιάτικο στεφάνι', 'Πλέκεται την Πρωτομαγιά με λουλούδια και πρασινάδες και κρεμιέται στην πόρτα του σπιτιού.'] },
        { x: 108, y: 118, w: 42, h: 52, label: 'Αγριολούλουδα', say: ['Τα αγριολούλουδα', 'Οι μέλισσες και οι πεταλούδες μεταφέρουν γύρη από λουλούδι σε λουλούδι. Αυτό λέγεται επικονίαση, και χάρη σε αυτήν πολλά φυτά κάνουν σπόρους.'] }],
      wall(b, { cx }) {
        string(b, cx - 96, cx + 64, 3, 40, 5, '#4f9a3a', 10, (x, y, i) => flower(b, x, y, PETALS[i % 5], i % 2 === 0));
        flowerWreath(b, cx - 126, 130, 17); jug(b, cx + 126, 170, wildflowers(b));
      },
      table(b, { cx }) { vine(b, cx, PETALS); daisyPot(b, cx + 52, 59); },
      sky: meadow, window: butterflies,
      hat: { x: 0, y: -5, pal: { g: '#4f9a3a', G: '#2f6a2c', w: '#ffffff', y: '#ffc02e', r: '#e4543c', k: '#2a1a16', p: '#f093c0', c: '#fff3bd' },
        rows: ['.w.w...r.r...w.w..', 'wwwww.rrrrr.wwwwwp', '.wyw.p.rkr.p.wywpp', 'wwwwwppprrppppwwww', 'GwgwGgpgGrgGpGwgwG', '.GgGgGgGgGgGgGgG..'] },
      icon: ['................', '.....rr..ww.....', '....rrrrwwww....', '.pp.rkkrwyyw.bb.', 'pppprrrrwwwwbbbb', 'pyyp.rrggwwgbyyb', 'ppppgg....ggbbbb', '.ppg........gbb.', '.yyg........gww.', 'yyyygg....ggwwww', 'ykky.gvvgrrgwyyw', 'yyyyvvvvrrrrwwww', '.yy.vyyvrkkr.ww.', '....vvvvrrrr....', '.....vv..rr.....', '................'],
      motif: ['..#.#..', '.#####.', '###.###', '.#...#.', '###.###', '.#####.', '..#.#..'], motifColor: '#ffffff',
      trim: { step: 12, color: '#4f9a3a', item: ['.p.p.', 'ppppp', '.pcp.', 'ppppp', '.p.p.'], pals: PETALS.map(p => ({ p, c: core(p) })) },
    },
    {
      id: 'oktovriou28', name: '28η Οκτωβρίου', when: y => [day(y, 10, 27), day(y, 10, 28)], ...NATIONAL,
      say: () => ['Χρόνια πολλά!', 'Στις 28 Οκτωβρίου θυμόμαστε το «Όχι» του 1940, όταν η Ελλάδα αρνήθηκε να αφήσει τον ιταλικό στρατό να περάσει τα σύνορά της. Έτσι μπήκε στον Β΄ Παγκόσμιο Πόλεμο.'],
      spots: [FLAG, { x: 111, y: 107, w: 34, h: 40, label: 'Δάφνινο στεφάνι', say: ['Το δάφνινο στεφάνι', 'Στις εθνικές επετείους αφήνουμε δάφνινα στεφάνια στα μνημεία, για να τιμήσουμε όσους αγωνίστηκαν. Η δάφνη είναι αειθαλής, δηλαδή κρατάει τα φύλλα της όλο τον χρόνο.'] },
        { x: 112, y: 148, w: 32, h: 22, label: 'Τύμπανο', say: ['Το τύμπανο', 'Δίνει τον ρυθμό στις παρελάσεις, ώστε όλοι να βαδίζουν με το ίδιο βήμα.'] }],
      wall(b, { cx }) { flagLine(b, cx); flagpole(b, cx - 140, 169); laurel(b, cx + 128, 123, 13); drum(b, cx + 128, 170); },
      hat: { x: 1, y: -8, pal: { k: '#26220f', h: '#b9ac66', a: '#978b4b', d: '#484120', D: '#756b38', b: BLUE, w: WHITE },   // δίκοχο
        rows: ['...kk...........', '..khhkkk........', '..khhhhhkkk.....', '.kdhhhhhhhhkkk..', '.kaddhhhhhhhhak.', 'khaaadddhhhhhaak', 'khbbbaaadddhhaDk', 'khbwbaaaaaadddDk', 'kabbbaaaaaaaaDDk', '.kkkkkkkkkkkkkk.'] },
    },
  ];

  // ---------- Ποια γιορτή είναι ----------

  const get = id => LIST.find(x => x.id === id) || null;
  function on(date) {
    const year = date.getFullYear(), today = day(year, date.getMonth() + 1, date.getDate());
    return LIST.find(x => [year - 1, year].some(y => { const [from, to] = x.when(y); return today >= from && today <= to; })) || null;
  }

  /** Η ώρα όπου αρχίζει μια δοκιμή που θέλει συγκεκριμένη ημέρα: η αλλαγή του χρόνου, ή τα Χριστούγεννα όταν δεν είναι Δεκέμβριος. */
  function rehearsal(id, date) {
    const year = date.getFullYear();
    if (id === 'allagi') return new Date(year, 11, 31, 23, 59, 40);
    if (id === 'xristougenna' && !counting(date)) return new Date(year, 11, 24, date.getHours(), date.getMinutes(), date.getSeconds());
    return date;
  }

  // ---------- Σχέδια για το CSS ----------

  const GREENS = ['#0f380f', '#306230', '#8bac0f', '#c4de4a'];   // για το θέμα Ρετρό
  const retro = hex => { const c = rgb(hex); return GREENS[Math.min(3, Math.floor((c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 64))]; };
  const image = b => `url(${b.canvas().toDataURL()})`;

  /** Αραιό σχέδιο για το φόντο: δύο φορές σε κάθε πλακίδιο 32×32, στο κέντρο των τετραγώνων. */
  function motifTile(rows, color, alpha) {
    const b = new Buf(32, 32);
    [[0, 0], [16, 16]].forEach(([x, y]) => rows.forEach((row, j) => [...row].forEach((c, i) => { if (c === '#') b.set(x + i, y + j, color, alpha); })));
    return image(b);
  }
  /** Γιρλάντα που επαναλαμβάνεται οριζόντια, κάτω από την κεφαλίδα. */
  function trimTile({ step, color, item, pals }, paint) {
    const b = new Buf(step * pals.length, 10), w = item[0].length;
    string(b, 0, b.w, 0, step, 2.4, paint(color));
    pals.forEach((pal, i) => b.stamp(item, Object.fromEntries(Object.entries(pal).map(([k, c]) => [k, paint(c)])), i * step + (step - w >> 1), 3));
    return image(b);
  }
  function css(x) {
    const at = `[data-holiday="${x.id}"]`, icon = new Buf(16, 16);
    if (typeof x.icon === 'function') x.icon(icon); else icon.stamp(x.icon, Sprites.PAL, 0, 0);
    return `${at}{--motif:${motifTile(x.motif, x.motifColor, 80)};--trim:${trimTile(x.trim, c => c)};--trim-w:${x.trim.step * x.trim.pals.length}}`
      + `${at}[data-theme="night"]{--motif:${motifTile(x.motif, x.motifColor, 38)}}`
      + `${at}[data-theme="gb"]{--motif:${motifTile(x.motif, '#306230', 60)};--trim:${trimTile(x.trim, retro)}}`
      + `${at} .brand .ic{background-image:${image(icon)}}`;
  }

  LIST.forEach(x => {
    const { rows, pal } = x.hat, hat = new Buf(rows[0].length, rows.length);
    hat.stamp(rows, pal, 0, 0);
    x.hat.img = hat.canvas();
    const wall = x.wall;
    x.wall = (b, place) => { lamps.length = 0; wall(b, place); };   // η σκηνή ζωγραφίζεται από την αρχή
  });
  const style = document.createElement('style');

  /** Βάζει στη σελίδα τα χρώματα, το εικονίδιο και τα σχέδια της γιορτής, ή τα βγάζει. */
  function dress(x) {
    if (x) { style.textContent = css(x); document.head.append(style); document.documentElement.dataset.holiday = x.id; }
    else delete document.documentElement.dataset.holiday;
  }

  return { get, on, dress, rehearsal };
})();
