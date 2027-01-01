'use strict';
/* Η σκηνή του terrarium. Ζωγραφίζεται σε μικρό canvas (~180 pixels ύψος) και μεγεθύνεται.
   Ό,τι δείχνει βγαίνει από τις μετρήσεις:
     φως → η λάμπα · υγρασία αέρα → σταγόνες και ομίχλη στο τζάμι · CO₂ → φυσαλίδες
     χώμα → μέχρι πού είναι βρεγμένο, και αν φυτά και βρύα είναι ζωηρά · ώρα → ο ουρανός στο παράθυρο
   Στις γιορτές το δωμάτιο στολίζεται γύρω από το terrarium (δες holidays.js). */
const Scene = (() => {
  const { Buf, rng, rgb, mix, dither, BAYER, frog, plant, mossMound, spore } = Sprites;
  const H = 184, MIN_W = 214;
  const HALF = 98;                      // μισό πλάτος του terrarium
  const LID_BACK = 46, LID_FRONT = 60, BASE = 170;

  let canvas, ctx, W = 320, cx = 160;
  let layers = null, layersKey = '';
  let state = { lamp: false, humidity: null, co2: null, temperature: null, soil: null, dry: 0, mood: 'open', hour: 12, date: new Date(), clock: () => new Date(), holiday: null };   // clock: η ώρα αυτή τη στιγμή, για την αντίστροφη μέτρηση
  let theme = 'day', motion = 'full', timer = null, frame = 0;
  let drops = [], motes = [];
  let onLayout = () => {};

  // ---------- Σχήμα terrarium: «φασόλι», όπως το πραγματικό ----------

  /** Η καμπύλη της μπροστινής πλευράς: μπαίνει προς τα μέσα στη μέση και στρογγυλεύει στις άκρες. */
  function front(x, y, dent = 5, round = 9) {
    const u = Math.min(1, Math.abs(x - cx) / HALF);
    let v = y - dent * (1 + Math.cos(Math.PI * Math.min(1, u / 0.62))) / 2;
    if (u > 0.8) v -= round * (1 - Math.sqrt(Math.max(0, 1 - ((u - 0.8) / 0.2) ** 2)));
    return v;
  }
  function back(x) {
    const u = Math.min(1, Math.abs(x - cx) / HALF);
    return u > 0.86 ? LID_BACK + 5 * (1 - Math.sqrt(Math.max(0, 1 - ((u - 0.86) / 0.14) ** 2))) : LID_BACK;
  }
  // Το χώμα: πίσω άκρη της επιφάνειας και το σημείο που ακουμπάει στο μπροστινό τζάμι
  const groundBack = x => 118 + 3 * Math.sin((x - cx) / 26) - 5 * Math.exp(-(((x - cx - 50) / 30) ** 2));
  const groundFront = x => front(x, 142, 4, 5) + 2 * Math.sin((x - cx) / 17 + 1);
  const pebbles = x => front(x, BASE - 12, 5, 8) + Math.round(Math.sin((x - cx) / 9));

  // ---------- Ήλιος και φεγγάρι ----------

  /** Ανατολή και δύση κατά προσέγγιση, για το γεωγραφικό πλάτος της Ελλάδας. */
  function sunTimes(date) {
    const start = Date.UTC(date.getFullYear(), 0, 0);
    const day = (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 864e5;
    const decl = -0.409 * Math.cos(2 * Math.PI * (day + 10) / 365);
    const half = Math.acos(Math.max(-1, Math.min(1, -Math.tan(0.65) * Math.tan(decl)))) * 12 / Math.PI;
    const winter = new Date(date.getFullYear(), 0, 1).getTimezoneOffset();
    const noon = 12.4 + (winter - date.getTimezoneOffset()) / 60;
    return { rise: noon - half, set: noon + half };
  }
  /** 0 = νύχτα, 1 = μέρα, ενδιάμεσα στο λυκαυγές και στο λυκόφως. */
  function daylight(hour, date) {
    const { rise, set } = sunTimes(date);
    const up = (hour - (rise - 0.7)) / 1.4, down = ((set + 0.7) - hour) / 1.4;
    return Math.max(0, Math.min(1, up, down));
  }
  /** Φάση του φεγγαριού: 0 νέα σελήνη, 0.5 πανσέληνος. */
  const moonPhase = date => (((date.getTime() / 864e5 - 10962.76) / 29.530588) % 1 + 1) % 1;

  // ---------- Στατικά επίπεδα ----------

  function drawRoom(b, day) {
    const wall = '#c9cdbd', wall2 = '#bfc4b3', trim = '#8fa0a0';
    for (let y = 0; y < 158; y++) for (let x = 0; x < W; x++) {
      b.set(x, y, ((x >> 4) + (y >> 4)) & 1 ? wall : wall2);
    }
    b.rect(0, 146, W, 2, '#e4e3d3'); b.rect(0, 148, W, 10, trim); b.rect(0, 148, W, 1, '#a9b7b4');
    drawWindow(b, cx - 170, 16, 58, 84, day);
    drawShelf(b, cx + 112);
    // τραπέζι
    b.rect(0, 156, W, 21, '#efe6d2'); b.rect(0, 156, W, 1, '#fffaf0');
    for (let x = 0; x < W; x++) for (let y = 157; y < 177; y++) if (dither(x, y, (y - 160) / 60)) b.set(x, y, '#dccfb4');
    b.rect(0, 177, W, H - 177, '#b58a5c'); b.rect(0, 177, W, 1, '#7a5638');
    const R = rng(9);
    for (let i = 0; i < W / 5; i++) { const x = R() * W, y = 179 + R() * 5; b.line(x, y, x + 4 + R() * 9, y, '#9d744a'); }
    // σκιά του terrarium πάνω στο τραπέζι
    for (let x = cx - HALF; x <= cx + HALF; x++) {
      const y0 = Math.round(front(x, BASE, 5, 10)) + 1;
      for (let y = y0; y < y0 + 5; y++) if (y < 177 && dither(x, y, 0.8 - (y - y0) / 6)) b.set(x, y, '#a89878');
    }
    if (state.holiday) state.holiday.wall(b, { cx, date: state.date });
  }

  function drawWindow(b, x0, y0, w, h, day) {
    const night = ['#0d1436', '#141d4a', '#202c63'], noon = ['#5fb2ea', '#86cbf2', '#bfe6f5'], dusk = ['#4a4a92', '#d97a86', '#f7b56a'];
    const sky = i => day < 0.5 ? mix(night[i], dusk[i], day * 2) : mix(dusk[i], noon[i], day * 2 - 1);
    const tones = [0, 1, 2].map(sky);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = y / h * 2, i = Math.min(1, Math.floor(t));
      b.set(x0 + x, y0 + y, dither(x, y, t - i) ? tones[i + 1] : tones[i]);
    }
    if (day < 0.35) {
      const R = rng(17);
      for (let i = 0; i < 26; i++) b.set(x0 + R() * w, y0 + R() * h * 0.7, R() < 0.3 ? '#fff8d8' : '#8fa3dc');
      const ph = moonPhase(state.date), mx = x0 + 40, my = y0 + 16, r = 7;
      const k = Math.cos(2 * Math.PI * ph);
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
        if (x * x + y * y > r * r + 2) continue;
        const e = Math.sqrt(Math.max(0, r * r - y * y)) * k, lit = ph < 0.5 ? x >= e : x <= -e;
        b.set(mx + x, my + y, lit ? ((x * 3 + y * 5) % 11 === 0 ? '#d8d2b0' : '#fbf5d9') : '#2a3566');
      }
    } else if (day > 0.8) {
      [[8, 18], [32, 32]].forEach(([x, y]) => b.stamp(['....www.....', '..wwwwwww...', '.wwwwwwwwww.', 'wwwwwwwwwwww', '.cccccccccc.'], { w: '#ffffff', c: '#d9effa' }, x0 + x, y0 + y));
    }
    // λόφοι με ελιές
    const snow = state.holiday && state.holiday.snow, hills = snow ? ['#c3d6e2', '#eef5f8'] : ['#5e9440', '#7fae5a'];
    for (let x = 0; x < w; x++) {
      const a = h - 20 - 6 * Math.sin(x / 13 + 1), c = h - 9 - 4 * Math.sin(x / 9 + 3);
      for (let y = Math.round(a); y < h; y++) b.set(x0 + x, y0 + y, mix(y > c ? hills[0] : hills[1], '#15233a', (1 - day) * (snow ? 0.55 : 0.75)));
    }
    [[9, 62], [24, 66], [44, 60]].forEach(([x, y]) => b.stamp(['.ggg.', 'ggggg', 'ggggg', '.gng.', '..n..', '..n..'],
      { g: mix('#3f6f38', '#101c30', (1 - day) * 0.75), n: mix('#5a3f2a', '#101c30', (1 - day) * 0.75) }, x0 + x, y0 + y + 4));
    if (state.holiday && state.holiday.sky) state.holiday.sky(b, x0, y0, w, h, day);
    // κούφωμα
    const f = '#7e98a3', hi = '#a9c0c6', lo = '#566d78';
    b.rect(x0 - 4, y0 - 4, w + 8, 4, f); b.rect(x0 - 4, y0 + h, w + 8, 5, f);
    b.rect(x0 - 4, y0 - 4, 4, h + 8, f); b.rect(x0 + w, y0 - 4, 4, h + 8, f);
    b.rect(x0 + w / 2 - 1, y0, 3, h, f); b.rect(x0, y0 + 38, w, 3, f);
    b.rect(x0 - 4, y0 - 4, w + 8, 1, hi); b.rect(x0 - 4, y0 + h + 4, w + 8, 1, lo); b.rect(x0 + w / 2 + 1, y0, 1, h, lo); b.rect(x0, y0 + 40, w, 1, lo);
  }

  function drawShelf(b, x0) {
    // ράφι με βιβλία, δοκιμαστικό σωλήνα και γλαστράκι
    const wood = '#a8754a', hi = '#cc9a66', lo = '#6f4a2c';
    const board = y => { b.rect(x0, y, 78, 4, wood); b.rect(x0, y, 78, 1, hi); b.rect(x0, y + 4, 78, 1, lo); };
    board(50); board(98);
    const books = [['#b3473a', 6, 26], ['#3f6f9c', 5, 30], ['#d9a441', 7, 24], ['#4f7f4a', 5, 28], ['#7a5a96', 6, 31]];
    let x = x0 + 4;
    books.forEach(([c, w, h]) => {
      b.rect(x, 50 - h, w, h, c); b.rect(x, 50 - h, 1, h, mix(c, '#ffffff', 0.25)); b.rect(x + w - 1, 50 - h, 1, h, mix(c, '#000000', 0.3));
      b.rect(x + 1, 50 - h + 4, w - 2, 1, '#f3e6c0'); b.rect(x + 1, 50 - h + 6, w - 2, 1, '#f3e6c0');
      x += w + 1;
    });
    // κωνική φιάλη
    b.stamp(['...wwww...', '....cc....', '....cc....', '....cc....', '...c..c...', '...c..c...', '..c....c..', '..cggggc..', '.cgglgggc.', '.cggggggc.', 'cggglggggc', 'cccccccccc'],
      { w: '#ffffff', c: '#e3f3f2', g: '#67b9a8', l: '#a7e3d3' }, x0 + 44, 38);
    // υπολογιστής με γράφημα
    b.rect(x0 + 6, 66, 42, 28, '#33363d'); b.rect(x0 + 8, 68, 38, 23, '#16323a'); b.rect(x0 + 22, 94, 10, 4, '#24262b');
    let py = 82;
    const R = rng(4);
    for (let i = 0; i < 36; i++) { py = Math.max(72, Math.min(88, py + Math.round((R() - 0.5) * 4))); b.set(x0 + 9 + i, py, '#7be07b'); if (i % 9 === 0) b.rect(x0 + 9 + i, 69, 1, 21, '#1f4a50'); }
    // γλαστράκι με κάκτο
    b.stamp(['....gg....', '...gllg...', '.g.gllg.g.', '.gggllggg.', '..ggllgg..', '...gllg...', '.oooooooo.', '.oRRRRRRo.', '..oooooo..', '..oooooo..'],
      { g: '#3f8a45', l: '#7cc45a', o: '#c9693c', R: '#8f4325' }, x0 + 58, 88);
  }

  /** Εσωτερικό: πίσω τζάμι, χαλίκι, χώμα. Το βρεγμένο χώμα φτάνει ως το ποσοστό της μέτρησης. */
  function drawInside(b) {
    const soil = state.soil == null ? 0.5 : state.soil / 100;
    const R = rng(31), wet = ['#1d1512', '#261b16', '#32241c'], dryC = ['#5f4732', '#6f553c', '#826648'];
    const pebble = ['#d8cfb0', '#bfb48f', '#a39873', '#8a805f', '#e9e2c8'];
    for (let x = cx - HALF + 1; x < cx + HALF; x++) {
      const top = Math.round(front(x, LID_FRONT, 4, 7)), bottom = Math.round(front(x, BASE, 5, 10)) - 3;
      const gb = groundBack(x), gf = groundFront(x), pb = pebbles(x);
      for (let y = top; y <= bottom; y++) {
        if (y < gb) {   // ο τοίχος πίσω από το τζάμι, λίγο πιο πράσινος
          const edge = Math.min(x - (cx - HALF), cx + HALF - x);
          b.set(x, y, dither(x, y, 0.25 + (y - 60) / 160) ? '#aebfae' : (edge < 10 ? '#b3c4bd' : '#bccabb'));
        } else if (y < gf) {   // επιφάνεια, όπως φαίνεται από ψηλά
          const t = (y - gb) / (gf - gb), r = R();
          const c = soil > 0.3 ? ['#2a1e17', '#382820', '#463226'] : ['#5a4330', '#6b5139', '#7d6145'];
          b.set(x, y, r < 0.12 ? c[2] : dither(x, y, t * 0.7) ? c[1] : c[0]);
        } else if (y < pb) {   // τομή του χώματος μέσα από το τζάμι
          const depth = (pb - y) / (pb - gf);   // 1 στην επιφάνεια, 0 στο χαλίκι
          const isWet = dither(x, y, (soil - depth) * 5 + 0.5), pal = isWet ? wet : dryC, r = R();
          b.set(x, y, r < 0.1 ? pal[2] : r < 0.45 ? pal[1] : pal[0]);
          if (!isWet && r > 0.985) b.set(x, y, '#3d2c1e');
        }
        else b.set(x, y, dither(x, y, 0.4) ? '#8a805f' : '#6a6148');   // φόντο πίσω από το χαλίκι
        if (y === Math.round(gf) && y < pb) b.set(x, y, soil > 0.3 ? '#54402f' : '#927250');
      }
    }
    // χαλίκι: στρογγυλές πετρούλες
    for (let i = 0; i < 520; i++) {
      const x = cx - HALF + 3 + R() * (2 * HALF - 6), top = pebbles(x) + 1, bottom = front(x, BASE, 5, 10) - 4;
      const y = top + R() * (bottom - top), c = pebble[Math.floor(R() * 5)];
      b.set(x, y, c); b.set(x + 1, y, c); b.set(x, y - 1, mix(c, '#ffffff', 0.25)); b.set(x + 1, y + 1, '#6a6148'); b.set(x + 2, y, '#7b7156');
    }
  }

  function blob(b, pts, fn) {   // γεμίζει πολύγωνο
    const ys = pts.map(p => p[1]), xs = pts.map(p => p[0]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) b.set(x, y, fn(x, y));
    }
  }
  function outline(b, color) {
    const add = [];
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
      if (!b.has(x, y) && (b.has(x - 1, y) || b.has(x + 1, y) || b.has(x, y - 1) || b.has(x, y + 1))) add.push([x, y]);
    }
    add.forEach(([x, y]) => b.set(x, y, color));
  }

  /** Κορμός, πέτρες, φελλός. */
  function drawHardscape(b) {
    const R = rng(12);
    const log = new Buf(W, H);
    for (let i = 0; i <= 104; i++) {
      const t = i / 104, x = cx - 66 + i, mid = 123 - 19 * t + 3 * Math.sin(t * 5), half = 6.5 + 3.2 * Math.sin(t * 3.4 + 0.4) + (t > 0.94 ? -(t - 0.94) * 70 : 0);
      for (let y = Math.round(mid - half); y <= mid + half; y++) {
        const v = (y - mid) / half, grain = Math.sin(y * 1.7 + x * 0.12 + Math.sin(x * 0.07) * 4);
        let c = v < -0.55 ? '#e8d6b8' : v < 0.1 ? '#cdb592' : v < 0.6 ? '#a98f6e' : '#7d664b';
        if (grain > 0.72) c = mix(c, '#6d563c', 0.45);
        log.set(x, y, c);
      }
    }
    log.stamp(['.kk.', 'knnk', 'knkk', '.kk.'], { k: '#5e4933', n: '#8b7255' }, cx - 34, 113);
    outline(log, '#4b3a29');
    b.d.set(blend(b.d, log.d));

    // λευκή πέτρα
    const stones = new Buf(W, H);
    blob(stones, [[cx - 48, 139], [cx - 45, 130], [cx - 37, 127], [cx - 31, 131], [cx - 28, 139], [cx - 37, 142]],
      (x, y) => (y - 127 + (x - cx + 42) * 0.4) < 6 ? '#f6f2e6' : R() < 0.2 ? '#b9b2a0' : '#d9d3c2');
    // κόκκινη ηφαιστειακή πέτρα
    blob(stones, [[cx + 60, 141], [cx + 62, 131], [cx + 70, 127], [cx + 82, 128], [cx + 87, 135], [cx + 85, 143], [cx + 72, 146]],
      (x, y) => R() < 0.17 ? '#5b2a20' : (y - 127) - (x - cx - 74) * 0.2 < 6 ? '#c4664a' : R() < 0.15 ? '#d98a68' : '#96442f');
    outline(stones, '#3a2a22');
    // φελλός
    const cork = new Buf(W, H);
    blob(cork, [[cx - 30, 143], [cx - 26, 134], [cx - 17, 126], [cx - 8, 118], [cx + 2, 115], [cx + 9, 119], [cx + 7, 129], [cx + 1, 139], [cx - 10, 145], [cx - 22, 147]],
      (x, y) => {
        const n = Math.sin(x * 0.9 + y * 0.5) + Math.sin(x * 0.35 - y * 0.8) + R() * 1.2;
        const lit = (x - cx + 30) * 0.35 + (y - 115) * 0.9;
        return n < -0.7 ? '#4a3524' : n > 1.9 ? '#d8b98c' : lit < 16 ? '#b8946a' : lit < 30 ? '#94714d' : '#745538';
      });
    outline(cork, '#35261a');
    b.d.set(blend(b.d, stones.d)); b.d.set(blend(b.d, cork.d));
  }

  // Βρύα: [x από το κέντρο, μισό πλάτος, ύψος, πόσα pixels πιο πίσω από το μπροστινό τζάμι]
  const MOSS_BACK = [[-60, 14, 6, 18], [6, 16, 6, 18], [62, 15, 6, 18], [-86, 11, 8, 11], [-34, 13, 7, 12], [24, 13, 7, 11], [52, 11, 7, 10], [88, 9, 8, 10]];
  const MOSS_FRONT = [[-72, 11, 8, 1], [-88, 9, 13, 0], [-52, 8, 6, 0], [15, 9, 9, 0], [29, 9, 6, 0], [43, 9, 11, 0], [66, 4, 4, 0], [91, 7, 12, 0]];
  const SPORES = [[-91, 11, 6], [-86, 11, 7], [12, 7, 6], [17, 8, 5], [40, 9, 6], [45, 10, 7], [90, 10, 6]];   // [x, πόσο ψηλά ξεκινάει, ύψος]
  function drawMoss(b, mounds) {
    mounds.forEach(([dx, half, h, away], i) => mossMound(b, cx + dx, x => groundFront(x) + 2 - away, half, h, 40 + i * 7 + away, state.dry));
  }
  /** Βρύα πάνω στον κορμό και στον φελλό. */
  function drawMossOnWood(b) {
    [[-50, 11, 3, 114], [32, 7, 3, 98]].forEach(([dx, half, h, y], i) => mossMound(b, cx + dx, x => y - (x - cx - dx) * 0.15, half, h, 80 + i, state.dry));
    mossMound(b, cx + 1, x => 119 + Math.abs(x - cx - 1) * 0.6, 8, 3, 90, state.dry);
  }

  /** Αισθητήρας εδάφους, όπως είναι ο DFRobot Capacitive v1.0: μαύρη πλακέτα με κρεμ σύνδεσμο και τσιπάκι πάνω,
      εγκοπές στα πλάγια, λευκή γραμμή, κάθετα γράμματα, το ρομποτάκι και μύτη. Μπαίνει στο χώμα λίγο κάτω από
      τη γραμμή, και η λάμα φαίνεται από το μπροστινό τζάμι. */
  function drawProbe(b) {
    const x = cx + 53, ground = Math.round(groundFront(cx + 58)), y = ground - 11;
    b.curve(x + 2, 101, x + 7, 108, x + 6, y - 5, '#1c1c20'); b.curve(x + 3, 101, x + 8, 108, x + 7, y - 5, '#33343c');
    b.curve(x + 6, y - 5, x + 5, y - 3, x + 5, y - 1, '#8d9096'); b.curve(x + 6, y - 5, x + 6, y - 3, x + 6, y - 1, '#d8463c'); b.curve(x + 7, y - 5, x + 7, y - 3, x + 7, y - 1, '#3b5fd0');
    b.stamp([
      'ooooCCCCCoo',
      'odddCgCgCdo',
      'odbdCCCCCdo',
      'odbdpdpdpdo',
      'oddbdddbddo',
      'odpccccpddo',
      'odpccccpddo',
      'odpccccpddo',
      '.oddddddpo.',
      '.odbpdpbdo.',
      '.odddddddo.',
      'odddddddddo',
      'odwwwwwwwdo',
      'odddddddddo',
      'odtdddwdtdo',
      'odtdddmdtdo',
      'odtdwdwdtdo',
      'odtdmdwdtdo',
      'odtdwdmdtdo',
      'odtdwdddtdo',
      'odtdmdwdtdo',
      'odtdddmdtdo',
      'odtdwdwdtdo',
      'odtdmdddtdo',
      'odtdddddtdo',
      'odtddddwtdo',
      'odtdwwwdtdo',
      'odtwdwwdtdo',
      'odtwdwwwtdo',
      'odtwdwwdtdo',
      'odtdwwwdtdo',
      'odtddddwtdo',
      '.oddtttddo.',
      '..odddddo..',
      '...odddo...',
      '....odo....',
      '.....o.....'], { o: '#7c838e', d: '#14161b', t: '#343842', C: '#f1e7c6', g: '#a39d86', p: '#d5d8dc', c: '#565a63', b: '#b57a4e', w: '#ffffff', m: '#9aa0ab' }, x, y);
    // λίγο χώμα μπροστά, εκεί που μπαίνει
    [[0, 3], [0, 4], [1, 4], [0, 5], [1, 5], [2, 5], [10, 3], [9, 4], [10, 4], [8, 5], [9, 5], [10, 5]].forEach(([i, k]) => b.set(x + i, ground + k, k < 5 ? '#6b4f3a' : '#4a3629'));
  }

  function blend(dst, src) {
    for (let i = 0; i < src.length; i += 4) if (src[i + 3]) { dst[i] = src[i]; dst[i + 1] = src[i + 1]; dst[i + 2] = src[i + 2]; dst[i + 3] = 255; }
    return dst;
  }

  /** Καλώδια που κατεβαίνουν από το καπάκι, και το σπιτάκι των αισθητήρων πάνω στον κορμό:
      κάτω ο SCD30 με τις σχισμές, στη σκεπή ο TSL2591 με το στρογγυλό παράθυρο προς τα πάνω. */
  function drawSensors(b) {
    const cable = (x0, y0, qx, qy, x1, y1, c, hi) => { b.curve(x0, y0, qx, qy, x1, y1, c); if (hi) b.curve(x0 + 1, y0, qx + 1, qy, x1 + 1, y1, hi); };
    cable(cx + 21, 60, cx + 76, 80, cx + 55, 101, '#1c1c20', '#33343c');
    cable(cx + 6, 60, cx - 12, 76, cx + 5, 92, '#1c1c20', '#33343c');
    cable(cx + 15, 60, cx + 4, 76, cx + 5, 92, '#1c1c20', '#33343c');
    b.curve(cx + 1, 86, cx + 1, 92, cx + 7, 94, '#d8574a'); b.curve(cx, 87, cx, 94, cx + 7, 95, '#3b5fb8');
    b.stamp([
      '.....kkkkkkkkkkkkkk.....',
      '...kkwwwwwwwwwwwwwwkk...',
      '..kwwwwwwkkkkkkwwwwwwk..',
      '.kwwwwwwkbccbbbkwwwwwwk.',
      '.kwwwwwwkbcbbbbkwwwwwwk.',
      'kwwwwwwwwkkkkkkwwwwwwwsk',
      'kwwwwwwwwwwwwwwwwwwwwssk',
      'kwwwwwwwwwwwwwwwwwwwsssk',
      '.kssssssssssssssssssssk.',
      '..kkkkkkkkkkkkkkkkkkkk..',
      '..kwwwwwwwwwwwwwwwwssk..',
      '..kwwwwwwwkkkkkkkkwssk..',
      '..kwLwwwwwwwwwwwwwwssk..',
      '..kwwwwwwwkkkkkkkkwssk..',
      '..kwwwwwwwwwwwwwwwwssk..',
      '..kwwwwwwwkkkkkkkkwssk..',
      '..kwwwwwwwwwwwwwwwwssk..',
      '..kssssssssssssssssssk..',
      '..kkkkkkkkkkkkkkkkkkkk..'], { k: '#59646b', w: '#f7f8f4', s: '#cbd3d4', L: '#8a969b', b: '#24344a', c: '#8fc0dc' }, cx + 4, 82);
  }

  /** Μπροστινό τζάμι, βάση, καπάκι με Raspberry Pi και Arduino, λάμπα. */
  function drawFront(b) {
    const glass = '#dff3f1', shade = '#8fb4b4';
    for (let x = cx - HALF; x <= cx + HALF; x++) {
      const bottom = Math.round(front(x, BASE, 5, 10));
      for (let y = bottom - 2; y <= bottom + 1; y++) b.set(x, y, y === bottom - 2 ? '#c9bfa6' : y === bottom + 1 ? '#5d5343' : '#94876d');
    }
    for (let y = Math.round(front(cx - HALF, LID_FRONT, 4, 7)); y <= front(cx - HALF, BASE, 5, 10); y++) {
      b.set(cx - HALF, y, shade); b.set(cx - HALF + 1, y, glass); b.set(cx + HALF, y, shade); b.set(cx + HALF - 1, y, glass);
      if (y > 66 && y < 150 && y % 9 < 6) { b.set(cx - HALF + 4, y, glass); b.set(cx + HALF - 4, y, glass); }
    }
    // ανταύγειες
    [[-84, 74, 26], [-79, 74, 18], [70, 70, 30], [76, 70, 22]].forEach(([dx, y0, n]) => {
      for (let i = 0; i < n; i++) if (i % 4 !== 3) b.set(cx + dx - (i >> 1), y0 + i, '#eefaf7');
    });
    // καπάκι
    for (let x = cx - HALF - 2; x <= cx + HALF + 2; x++) {
      const y0 = Math.round(back(x)), y1 = Math.round(front(x, LID_FRONT, 4, 7));
      for (let y = y0; y <= y1 + 3; y++) {
        b.set(x, y, y === y0 ? '#7fa9ad' : y > y1 + 2 ? '#a08c5e' : y > y1 ? '#e6d9ae' : y === y1 ? '#8cc7c4' : dither(x, y, 0.35 + (y - y0) / 40) ? '#cfe9e8' : '#b4d6d8');
      }
    }
    // Raspberry Pi
    b.stamp([
      '.kkkkkkkkkkkkkkkkkkkk.',
      'kggggggggggggggggggggk',
      'kgyyyyyyyyyyyyggLgggSk',
      'kggkkkkkggwwwggggggSSk',
      'kggkSSSkggwwwggkkggSSk',
      'kGGkkkkkGGGGGGGkkGGGSk',
      '.kkkkkkkkkkkkkkkkkkkk.'],
      { k: '#1c3a26', g: '#3d9b57', G: '#2c7441', y: '#d8b64a', S: '#c6cdd0', w: '#e8ede6', L: '#1f5b30' }, cx - 34, 48);
    // breadboard και Arduino πάνω στη βάση
    b.stamp([
      '.................bbbbbbbbbbbb..',
      'wwwwwwwwwwwwwwwwkbBBBBBBBBBBbk.',
      'wrrrrrrrrrrrrrrwkbkkkkkkBBLBbSk',
      'wswswswswswswswwkbkssssKBBBBbSk',
      'wwwwwwwwwwwwwwwwkbkkkkkkBBBBbSk',
      'wswswswswswswswwkbBBBBBBBBBBbk.',
      'wbbbbbbbbbbbbbbwkbbbbbbbbbbbbk.',
      'yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy',
      '.oooooooooooooooooooooooooooooo'],
      { w: '#f5f3ea', s: '#a9aca4', r: '#d9695a', b: '#1f6f8f', B: '#2b8fb0', k: '#1c2f38', K: '#1c2f38', S: '#c6cdd0', L: '#1b5c74', y: '#ffd24a', o: '#d99a24' }, cx + 4, 45);
    // καλωδιοταινία και καλωδιάκια
    ['#d8574a', '#f2efe4', '#3b3f8f', '#2a2a30', '#9a6fd0'].forEach((c, i) => b.curve(cx - 24 + i * 2, 49, cx - 4 + i, 36 - i * 2, cx + 7 + i * 2, 48, c));
    // λάμπα
    b.rect(cx - 92, 30, 184, 7, '#2e2a2b'); b.rect(cx - 92, 30, 184, 1, '#5c5557'); b.rect(cx - 90, 33, 180, 1, '#453f41'); b.rect(cx - 92, 37, 184, 1, '#151314');
    b.rect(cx - 88, 38, 176, 1, '#c9d3d6');
    [-84, 72].forEach(dx => {
      b.rect(cx + dx, 29, 12, 9, '#474143'); b.rect(cx + dx, 29, 12, 1, '#6e6769');
      b.rect(cx + dx + 3, 38, 5, 7, '#d9dddb'); b.rect(cx + dx + 2, 45, 7, 2, '#9fb0b4');
    });
  }

  // ---------- Σύνθεση ----------

  function build() {
    const day = Math.round(daylight(state.hour, state.date) * 8) / 8;
    const lamp = state.lamp, wetStep = state.soil == null ? -1 : Math.round(state.soil / 4);
    const holiday = state.holiday;
    const key = [W, day, lamp, wetStep, state.dry, state.date.toDateString(), holiday && holiday.id].join('|');
    if (key === layersKey) return;
    layersKey = key;
    const back0 = new Buf(W, H), mid = new Buf(W, H), moss = new Buf(W, H), top = new Buf(W, H);
    drawRoom(back0, day); drawInside(back0); drawMoss(back0, MOSS_BACK);
    drawHardscape(mid); drawMossOnWood(mid); drawSensors(mid);
    drawProbe(moss); drawMoss(moss, MOSS_FRONT);
    SPORES.forEach(([dx, up, h]) => spore(moss, cx + dx, Math.round(groundFront(cx + dx)) - up, h, state.dry));
    drawFront(top);
    if (holiday) holiday.table(top, { cx, date: state.date });
    layers = { back: back0.canvas(), mid: mid.canvas(), moss: moss.canvas(), top: top.canvas(), light: lightMap(day, lamp), day, lamp };
    seedParticles();
  }

  /** Χάρτης φωτισμού: πολλαπλασιάζεται πάνω στη σκηνή. Σκοτεινιάζει τη νύχτα, φωτίζει κάτω από τη λάμπα.
      Με σβηστή λάμπα το terrarium είναι πιο σκούρο από το δωμάτιο, ώστε η διαφορά να φαίνεται και την ημέρα. */
  function lightMap(day, lamp) {
    const b = new Buf(W, H);
    const levels = ['#626eae', '#7f86b8', '#a8a7c6', '#d4d0cd', '#ffffff'];
    const ambient = day * 4;
    const glass = Array.from({ length: W }, (_, x) => Math.abs(x - cx) <= HALF ? [back(x), front(x, BASE, 5, 10)] : [H, 0]);   // πάνω και κάτω άκρη του γυαλιού
    const px = b.d;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = ambient;
      const dx = Math.abs(x - cx), inTank = dx < HALF && y > LID_BACK && y < BASE;
      if (!lamp && y > glass[x][0] && y <= glass[x][1]) v *= 0.6;
      if (lamp) {
        const fall = inTank ? 1.15 - Math.max(0, y - 80) / 260 : Math.max(0, 0.95 - Math.hypot(Math.max(0, dx - HALF + 14) / 90, Math.max(0, Math.abs(y - 92) - 60) / 60));
        v = Math.max(v, fall * 4);
      }
      // το παράθυρο και η οθόνη έχουν δικό τους φως
      if ((x >= cx - 170 && x < cx - 112 && y >= 16 && y < 100) || (x >= cx + 120 && x < cx + 158 && y >= 68 && y < 91)) v = 4;
      v = Math.max(0, Math.min(4, v));
      const i = Math.min(3, Math.floor(v)), c = rgb(dither(x, y, v - i) ? levels[i + 1] : levels[i]), k = (y * W + x) * 4;
      px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 255;
    }
    return b.canvas();
  }

  function seedParticles() {
    const R = rng(77), hum = state.humidity == null ? 0 : state.humidity;
    // σταγόνες στο τζάμι: από 65% και πάνω, όλο και περισσότερες
    drops = Array.from({ length: Math.round(Math.max(0, hum - 65) * 2.2) }, () => ({
      x: cx - 88 + R() * 176, y: 66 + R() * R() * 46, big: R() < 0.35, slide: R() < 0.12 ? 0.15 + R() * 0.25 : 0 }));
    // φυσαλίδες CO₂: μία για κάθε 120 ppm πάνω από τον καθαρό αέρα
    const n = state.co2 == null ? 0 : Math.min(26, Math.max(0, Math.round((state.co2 - 420) / 120)));
    motes = Array.from({ length: n }, () => ({ x: cx - 80 + R() * 160, y: 66 + R() * 62, s: 0.2 + R() * 0.35, p: R() * 7 }));
  }

  // Φυτά: [σχέδιο, x κέντρο, y βάση, καθρέφτης, επίπεδο]
  const PLANTS = [
    ['fittoniaTall', 42, 119, false, 0],
    ['fern', -24, 122, false, 0],
    ['selaginella', -72, 130, false, 1],
    ['selaginella', 71, 134, true, 1],
    ['fittoniaRed', -57, 143, false, 1],
    ['fittoniaWhite', 31, 143, false, 1],
  ];

  function sway(img, x, y, flip, seed, amount) {
    const w = img.width, h = img.height, band = 6;
    if (!amount) { blit(img, 0, 0, w, h, x, y, flip); return; }
    for (let j = 0; j < h; j += band) {
      const lift = 1 - j / h, off = Math.round(Math.sin(frame * 0.12 + seed + j * 0.03) * 1.6 * lift * lift * amount);
      blit(img, 0, j, w, Math.min(band, h - j), x + off, y + j, flip);
    }
  }
  function blit(img, sx, sy, w, h, x, y, flip) {
    if (!flip) { ctx.drawImage(img, sx, sy, w, h, x, y, w, h); return; }
    ctx.save(); ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(img, sx, sy, w, h, 0, 0, w, h); ctx.restore();
  }
  const dot = (x, y, c, w = 1, h = 1) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };

  function draw() {
    if (!layers) return;
    const moving = motion !== 'off', wind = moving ? 1 : 0;
    ctx.globalCompositeOperation = 'source-over';
    const holiday = state.holiday, room = { dot, pic: (img, x, y) => ctx.drawImage(img, x, y), frame, moving, cx, day: layers.day, date: state.clock() };
    ctx.drawImage(layers.back, 0, 0);
    if (holiday && holiday.window) holiday.window(room);
    const plants = z => PLANTS.forEach(([name, dx, y, flip, layer], i) => {
      if (layer !== z) return;
      const img = plant(name, state.dry);
      sway(img, Math.round(cx + dx - img.width / 2), y - img.height, flip, i * 1.7, wind);
    });
    plants(0);
    ctx.drawImage(layers.mid, 0, 0);

    // βάτραχος πάνω στον κορμό
    const asleep = !layers.lamp && layers.day < 0.3;
    const blink = moving && frame % 46 < 2;
    const face = asleep || blink ? 'closed' : state.mood;
    const breath = moving && Math.floor(frame / 9) % 2 ? 1 : 0;
    const f = frog(face);
    ctx.drawImage(f, 0, 0, 18, 9, cx - 30, 99 + breath, 18, 9);
    ctx.drawImage(f, 0, 9, 18, 6, cx - 30, 108, 18, 6);
    if (holiday) ctx.drawImage(holiday.hat.img, cx - 30 + holiday.hat.x, 99 + breath + holiday.hat.y);
    if (holiday && holiday.beside) holiday.beside(room);
    // ομίχλη όταν η υγρασία είναι πολύ ψηλή
    if (state.humidity > 85) {
      ctx.fillStyle = 'rgba(242,251,248,0.7)';
      const dense = 0.08 + (state.humidity - 85) / 15 * 0.3;
      for (let y = 100; y < 126; y++) for (let x = cx - 92; x < cx + 92; x += 1) {
        const wave = Math.sin((x + frame * 0.5) / 21) * 5 + Math.sin((x - frame * 0.3) / 9) * 2;
        const t = dense * (1 - Math.abs(y - 113 - wave) / 9);
        if (t > 0 && t * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5) ctx.fillRect(x, y, 1, 1);
      }
    }
    plants(1);
    ctx.drawImage(layers.moss, 0, 0);   // μπροστά από τα κοτσάνια, ώστε τα φυτά να βγαίνουν μέσα από τα βρύα

    // φυσαλίδες CO₂
    motes.forEach(m => {
      if (moving) { m.y -= m.s; if (m.y < 66) m.y = 128; }
      const x = m.x + Math.sin(frame * 0.08 + m.p) * 3;
      dot(x, m.y, '#f3ecff', 2, 2); dot(x + 1, m.y + 1, '#b79be0');
    });
    // σταγόνες στο τζάμι
    drops.forEach(d => {
      if (moving && d.slide) { d.y += d.slide; if (d.y > 128) d.y = 66; }
      dot(d.x, d.y, '#e9fbff', 1, d.big ? 2 : 1); if (d.big) dot(d.x, d.y + 2, '#7fb6c4');
    });
    ctx.drawImage(layers.top, 0, 0);

    // φωτισμός
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(layers.light, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    if (layers.lamp) {
      dot(cx - 88, 38, '#ffffff', 176, 2);
      for (let x = cx - 88; x < cx + 88; x += 8) dot(x, 40, '#dff2ff', 4, 1);
      ctx.fillStyle = 'rgba(255,255,235,0.10)';   // ακτίνες
      for (let i = 0; i < 5; i++) {
        const x = cx - 78 + i * 36 + (moving ? Math.round(Math.sin(frame * 0.03 + i) * 2) : 0);
        for (let y = 64; y < 124; y += 2) ctx.fillRect(x - ((y - 64) >> 3), y, 9 + ((y - 64) >> 2), 2);
      }
    } else if (layers.day < 0.3) {   // πυγολαμπίδες
      for (let i = 0; i < 7; i++) {
        const t = frame * 0.05 + i * 2.3;
        if (Math.sin(t * 1.7) < -0.1) continue;
        const x = cx + Math.sin(t * 0.5 + i) * (30 + i * 8), y = 92 + Math.cos(t * 0.7 + i * 1.3) * 16;
        dot(x - 1, y, 'rgba(214,240,110,0.35)', 3, 1); dot(x, y - 1, 'rgba(214,240,110,0.35)', 1, 3); dot(x, y, '#f6ffb0');
      }
    }
    if (holiday && holiday.glow) holiday.glow(room);
    // LED: Raspberry Pi, Arduino, και στο σπιτάκι των αισθητήρων το χρώμα της κατάστασης του CO₂
    dot(cx - 18, 50, !moving || frame % 11 < 7 ? '#8dff6a' : '#1f5b30');
    dot(cx + 30, 47, !moving || frame % 5 < 2 ? '#ffe14a' : '#8a6a1c');
    dot(cx + 8, 94, state.co2Color || '#8a969b', 2, 2);
    if (asleep) {
      const z = moving ? Math.floor(frame / 7) % 4 : 2;
      for (let i = 0; i < z; i++) { const x = cx - 12 + i * 5, y = 94 - i * 5; dot(x, y, '#eef3ff', 3); dot(x + 1, y + 1, '#eef3ff'); dot(x, y + 2, '#eef3ff', 3); }
    } else if (state.temperature != null && state.hot) {
      dot(cx - 13, 98 + (moving ? Math.floor(frame / 3) % 6 : 0), '#8fd4ff', 1, 2);
    }
    if (theme === 'gb') retro();
  }

  // Τέσσερις πράσινες αποχρώσεις, όπως στις παλιές φορητές κονσόλες
  const GB = ['#0f380f', '#306230', '#8bac0f', '#a8c81c'].map(rgb);
  function retro() {
    const img = ctx.getImageData(0, 0, W, H), d = img.data, gain = layers.lamp || layers.day > 0.5 ? 3.3 : 4.8;
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255 * gain - 0.15;
      const x = p % W, y = (p / W) | 0, f = Math.floor(l);
      const c = GB[Math.max(0, Math.min(3, (l - f) * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5 ? f + 1 : f))];
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
    }
    ctx.putImageData(img, 0, 0);
  }

  // ---------- Μέγεθος, χρόνος ----------

  /** Διαλέγει ακέραιο πλήθος pixels οθόνης ανά pixel της σκηνής, ώστε να μένει καθαρή παντού. */
  function resize() {
    const box = canvas.parentElement.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (!box.width) return;
    const width = Math.round(box.width * dpr), least = box.width < 700 ? MIN_W : 300;
    let scale = Math.max(1, Math.floor(width / least));
    const full = document.body.classList.contains('kiosk'), room = full ? box.height : Math.max(280, window.innerHeight * 0.64);
    scale = Math.max(1, Math.min(scale, Math.floor(room * dpr / H)));
    if (!full && width / scale > 440) scale++;   // σε χαμηλές οθόνες: καλύτερα λίγο ψηλότερη σκηνή παρά μικρό terrarium
    W = Math.ceil(width / scale); cx = Math.floor(W / 2);
    canvas.width = W; canvas.height = H;
    canvas.style.width = W * scale / dpr + 'px'; canvas.style.height = H * scale / dpr + 'px';
    ctx.imageSmoothingEnabled = false;
    layersKey = '';
    build(); draw();
    onLayout({ W, H, cx, unit: scale / dpr });
  }

  function tick() { frame++; draw(); }

  /** Η κίνηση σταματάει όταν η σκηνή δεν φαίνεται, ώστε να μη δουλεύει άδικα ο επεξεργαστής. */
  let visible = true;
  function schedule() {
    clearInterval(timer);
    timer = null;
    if (motion !== 'off' && visible && !document.hidden) timer = setInterval(tick, motion === 'calm' ? 250 : 100);
  }

  return {
    init(el, layout) {
      canvas = el; ctx = canvas.getContext('2d', { willReadFrequently: true }); onLayout = layout;
      new ResizeObserver(resize).observe(canvas.parentElement);
      document.addEventListener('visibilitychange', schedule);
      new IntersectionObserver(e => { visible = e[e.length - 1].isIntersecting; schedule(); }).observe(canvas);
      resize(); schedule();
    },
    set(next) { Object.assign(state, next); if (canvas) { build(); seedParticles(); draw(); } },
    setTheme(t) { theme = t; if (canvas) draw(); },
    setMotion(m) { motion = m; if (canvas) { schedule(); draw(); } },
    resize: () => canvas && resize(),
    redraw: () => { if (canvas && visible && !timer && !document.hidden) draw(); },   // όταν η κίνηση είναι κλειστή
    sunTimes, daylight,
  };
})();
