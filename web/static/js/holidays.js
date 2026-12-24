'use strict';
/* Οι γιορτές: πότε αρχίζει και πότε τελειώνει η καθεμία, και τα στολίδια της σε pixel art.
   Τα στολίδια μπαίνουν γύρω από το terrarium και στον βάτραχο, ποτέ πάνω σε όσα δείχνουν μετρήσεις.
   Για δοκιμή, η διεύθυνση /?giorti=xristougenna δείχνει μια γιορτή όποια μέρα κι αν είναι (kamia = καμία). */
const Holidays = (() => {
  const { Buf, rng, rgb, mix, dither } = Sprites;

  // ---------- Ημερολόγιο ----------

  const day = (year, month, date) => new Date(year, month - 1, date);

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

  function snowflakes(b, cx) {
    [[-78, 9], [-52, 16], [-22, 8], [12, 15], [40, 9]].forEach(([dx, y], i) => {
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

  // ---------- Ο κατάλογος ----------

  const TREE = { x: -148, y: 101, w: 44, h: 68, label: 'Χριστουγεννιάτικο δέντρο',
    say: ['Το δέντρο', 'Το έλατο είναι αειθαλές φυτό: κρατάει τις βελόνες του όλο τον χειμώνα. Αυτό εδώ είναι από pixels, οπότε δεν χρειάστηκε να κοπεί κανένα δέντρο.'] };

  /* id: το όνομα στη διεύθυνση και στα χρώματα του style.css
     when: πρώτη και τελευταία ημέρα, για την περίοδο που αρχίζει μέσα στο έτος y. Αν δύο γιορτές πέσουν μαζί, ισχύει η πρώτη της λίστας
     say: τι λέει ο βάτραχος · spots: στολίδια που πατιούνται, σε pixels της σκηνής ως προς το κέντρο του terrarium
     wall, table: στολίδια πίσω και μπροστά από το terrarium · sky, window, beside, glow: όσα είναι στο παράθυρο, δίπλα στον βάτραχο ή ανάβουν
     hat, icon, motif, trim: καπέλο του βατράχου, εικονίδιο της κεφαλίδας, σχέδιο στο φόντο, γιρλάντα κάτω από την κεφαλίδα */
  const LIST = [
    {
      id: 'protoxronia', name: 'Πρωτοχρονιά', when: y => [day(y, 12, 31), day(y + 1, 1, 2)], snow: true,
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
      say: date => [date.getMonth() === 11 && date.getDate() <= 25 ? 'Καλά Χριστούγεννα!' : 'Χρόνια πολλά!', 'Στόλισα δέντρο και καραβάκι δίπλα στο terrarium. Τα στολίδια υπάρχουν μόνο στην εικόνα: τα φυτά συνεχίζουν κανονικά τη ζωή τους μέσα στο γυαλί.'],
      spots: [TREE, { x: 104, y: 114, w: 48, h: 56, label: 'Καραβάκι',
        say: ['Το καραβάκι', 'Στα ελληνικά νησιά και στα παράλια στόλιζαν παλιά καραβάκια αντί για δέντρα. Συνδέονται με τους ναυτικούς και με τον προστάτη τους, τον Άγιο Νικόλαο, που γιορτάζει στις 6 Δεκεμβρίου.'] }],
      wall(b, { cx }) { snowflakes(b, cx); tree(b, cx - 126, 169); boat(b, cx + 128, 169); },
      table(b, { cx }) {
        garland(b, cx, '#d8392f'); snowman(b, cx + 52, 59);
        gift(b, cx - 109, 176, 14, 12, '#2f74b8', '#ffd24a'); gift(b, cx + 95, 177, 13, 10, '#d8392f', '#fff3da');
      },
      window: snowfall,
      glow: twinkle,
      hat: { x: 2, y: -9, pal: { k: '#5a1712', r: '#d8392f', R: '#a3241f', w: '#fff8ee', s: '#cfd3dc' },
        rows: ['.....kkkk.....', '...kkrrrrkk...', '..krrrrrrrrk..', '.krrrrrrRkrRk.', '.krrrrrRk.kwwk', 'krrrrrrRk.kwsk', 'kwwwwwwwwwwkk.', 'wwwwwwwwwwwws.', 'wwwwwwwwwwwss.', '.ssssssssssss.'] },
      icon: ['.......yy.......', '......yyyy......', '.......kk.......', '......kggk......', '.....kglggk.....', '....kgrgggGk....', '...kkgggyGGkk...', '....kglgggGk....', '...kgyggrgGGk...', '..kgglgggggGGk..', '.kkkgggyggGGkkk.', '..kgrlggggrGGk..', '.kglggygggggGGk.', 'kkkkkkknnkkkkkkk', '......knNk......', '......kkkk......'],
      motif: ['...#...', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '...#...'], motifColor: '#ffffff',
      trim: { step: 16, color: '#2d7544', item: ['.kk.', 'kbbk', 'bwbb', 'bbbb', '.bb.'], pals: ['#e4543c', '#ffd24a', '#4aa3e8', '#7bd06a'].map(b => ({ k: '#33211a', b, w: '#ffffff' })) },
    },
  ];

  // ---------- Ποια γιορτή είναι ----------

  const get = id => LIST.find(x => x.id === id) || null;
  function on(date) {
    const year = date.getFullYear(), today = day(year, date.getMonth() + 1, date.getDate());
    return LIST.find(x => [year - 1, year].some(y => { const [from, to] = x.when(y); return today >= from && today <= to; })) || null;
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
    icon.stamp(x.icon, Sprites.PAL, 0, 0);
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

  return { get, on, dress };
})();
