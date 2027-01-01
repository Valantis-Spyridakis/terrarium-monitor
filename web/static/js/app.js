'use strict';
/* Η λογική της σελίδας: φέρνει μετρήσεις από το Pi και γεμίζει κάρτες, γραφήματα, φυτά και ρεκόρ.
   Στη δημόσια έκδοση, που δεν έχει server, στα ίδια ερωτήματα απαντάει το thingspeak.js.
   Κάθε λεπτό ζητάει μόνο το μικρό /api/latest. Τα υπόλοιπα φορτώνουν όταν μπει νέα μέτρηση ή ανοίξει η σελίδα τους. */
(() => {
  const CONFIG = JSON.parse(document.getElementById('config').textContent);
  const $ = id => document.getElementById(id);

  /** Φτιάχνει στοιχείο HTML. Τα κείμενα μπαίνουν πάντα ως κείμενο, ποτέ ως HTML. */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter(k => k != null && k !== false));
    return el;
  }
  const icon = name => h('i', { class: `ic i-${name}` });
  const glyph = name => h('i', { class: `gl g-${name}` });
  const CO2 = () => [h('span', {}, 'CO', h('sub', {}, '2'))];

  // ---------- Ρυθμίσεις αυτής της συσκευής ----------

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('terrarium') || '{}'); } catch (e) { /* χωρίς αποθήκευση */ }
  const save = change => {
    Object.assign(saved, change);
    try { localStorage.setItem('terrarium', JSON.stringify(saved)); } catch (e) { /* ισχύει ως το κλείσιμο */ }
  };
  const limitsOf = key => (saved.limits && saved.limits[key]) || CONFIG.limits[key];

  // ---------- Μετρήσεις ----------

  const METRICS = [
    { k: 'co2', src: 'scd30', name: CO2, plain: 'CO2', unit: 'ppm', dec: 0, color: '--co2', gauge: [400, 2800], minSpan: 60,
      about: 'Το διοξείδιο του άνθρακα στον αέρα του terrarium, σε μέρη ανά εκατομμύριο (ppm). Μειώνεται όταν υπάρχει φως, λόγω της φωτοσύνθεσης, και αυξάνεται στο σκοτάδι, λόγω της αναπνοής.' },
    { k: 'temperature', src: 'scd30', icon: 'temp', name: () => ['Θερμοκρασία'], plain: 'Θερμοκρασία', unit: '°C', dec: 1, color: '--temp', gauge: [10, 35], minSpan: 1.5,
      about: 'Η θερμοκρασία του αέρα μέσα στο terrarium, σε βαθμούς Κελσίου.' },
    { k: 'humidity', src: 'scd30', icon: 'hum', name: () => ['Υγρασία αέρα'], plain: 'Υγρασία αέρα', unit: '%', dec: 1, color: '--hum', gauge: [0, 100], bounds: [0, 100], minSpan: 4,
      about: 'Η σχετική υγρασία: πόσους υδρατμούς έχει ο αέρας, ως ποσοστό των περισσότερων που μπορεί να συγκρατήσει στην ίδια θερμοκρασία.' },
    { k: 'lux', src: 'tsl', icon: 'lux', name: () => ['Φως'], plain: 'Φως', unit: 'lux', dec: 0, color: '--lux', gauge: [0, 24], limit: 'light', bounds: [0, null], minSpan: 10,
      about: 'Η ένταση του φωτισμού στο σημείο του αισθητήρα, σε lux. Η αξιολόγηση γίνεται με τις ώρες φωτός του 24ώρου και όχι με την τιμή της στιγμής.' },
    { k: 'percentage', src: 'soil', icon: 'soil', name: () => ['Υγρασία εδάφους'], plain: 'Υγρασία εδάφους', unit: '%', dec: 0, color: '--soil', gauge: [0, 100], limit: 'soil', bounds: [0, 100], minSpan: 6,
      about: 'Πόσο νερό έχει το χώμα γύρω από τον αισθητήρα. Το 0% αντιστοιχεί στην τιμή του στον στεγνό αέρα και το 100% στην τιμή του μέσα σε νερό.' },
  ];
  METRICS.forEach(m => { m.icon = m.icon || m.k; m.limit = m.limit || m.k; });
  const metric = k => METRICS.find(m => m.k === k);
  const SENSOR_NAMES = { scd30: 'αέρα (SCD30)', tsl: 'φωτός (TSL2591)', soil: 'εδάφους' };

  const num = (v, dec = 0) => v == null ? '—' : Number(v).toLocaleString('el-GR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const withUnit = (text, unit) => text + (unit === '%' ? '' : ' ') + unit;
  const pad = n => String(n).padStart(2, '0');
  const parse = ts => { const [y, mo, d, hh, mm, ss] = ts.split(/[- :]/).map(Number); return new Date(y, mo - 1, d, hh || 0, mm || 0, ss || 0).getTime(); };
  const stamp = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const field = t => stamp(t).slice(0, 16).replace(' ', 'T');   // η μορφή που θέλουν τα πεδία ημερομηνίας
  const DAYS = ['Κυρ', 'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ'];
  const MONTHS = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
  const time = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const date = (t, year) => { const d = new Date(t); return `${d.getDate()} ${MONTHS[d.getMonth()]}${year ? ' ' + d.getFullYear() : ''}`; };
  const when = t => `${DAYS[new Date(t).getDay()]} ${date(t)}, ${time(t)}`;
  const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
  function span(ms) {
    const m = Math.round(ms / 6e4);
    if (m < 60) return count(Math.max(1, m), 'λεπτό', 'λεπτά');
    if (m < 48 * 60) return count(Math.round(m / 60), 'ώρα', 'ώρες');
    return count(Math.round(m / 1440), 'ημέρα', 'ημέρες');
  }

  /** «2 ώρες» -> «2 ωρών», για το «μέσος όρος …». */
  const genitive = text => text.replace(/λεπτά$/, 'λεπτών').replace(/λεπτό$/, 'λεπτού').replace(/ώρες$/, 'ωρών').replace(/ώρα$/, 'ώρας').replace(/ημέρες$/, 'ημερών').replace(/ημέρα$/, 'ημέρας');

  // ---------- Επικοινωνία με το Pi ή, στη δημόσια έκδοση, με το ThingSpeak ----------

  const PUBLIC = typeof ThingSpeak !== 'undefined';
  const SOURCE = PUBLIC ? 'Το ThingSpeak' : 'Το Raspberry Pi';
  // Η δημόσια έκδοση δεν έχει τη σελίδα «Σύστημα» ούτε τα επιτεύγματα (δες index.html)
  const STATUS = PUBLIC ? null : { href: '#systima', text: 'Κατάσταση αισθητήρων' };

  const store = { latest: null, day: null, summary: null };
  let clockShift = 0;   // διαφορά ρολογιού Pi και συσκευής
  const now = () => Date.now() + clockShift;

  async function api(path) {
    const r = await (PUBLIC ? ThingSpeak.answer(path) : fetch('/api/' + path));
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    const server = r.headers.get('X-Server-Time');
    if (server) clockShift = Math.round((parse(server) - Date.now()) / 1000) * 1000;
    return r.json();
  }
  function trouble(message) { $('alert').hidden = !message; $('alert').textContent = message || ''; }

  const stampOf = src => { const row = store.latest && store.latest.latest[src]; return row && row.timestamp ? parse(row.timestamp) : null; };
  const interval = () => (store.latest ? store.latest.interval : 900) * 1000;
  const isStale = src => { const t = stampOf(src); return t == null || now() - t > Math.max(3 * interval(), 30 * 6e4); };
  const version = d => d && Object.values(d.latest).map(r => r.timestamp || '').join('|');

  /** Κατάσταση μιας τιμής ως προς τα όρια: good, warn, bad, και προς τα πού ξεφεύγει. */
  function judge(value, { good, ok }) {
    if (value == null) return { level: 'none', dir: 0 };
    const out = ([lo, hi]) => lo != null && value < lo ? -1 : hi != null && value > hi ? 1 : 0;
    if (!out(good)) return { level: 'good', dir: 0 };
    return out(ok) ? { level: 'bad', dir: out(ok) } : { level: 'warn', dir: out(good) };
  }

  /** Τρέχουσα εικόνα μιας μέτρησης. Το φως κρίνεται από τις ώρες φωτισμού, όχι από τα lux της στιγμής. */
  function reading(m) {
    const row = (store.latest && store.latest.latest[m.src]) || {}, old = (store.latest && store.latest.hour_ago[m.src]) || {};
    const value = row[m.k] == null ? null : row[m.k];
    const judged = m.k === 'lux' ? store.latest && store.latest.light_hours : value;
    const stale = isStale(m.src);
    const st = stale ? { level: 'none', dir: 0 } : judge(judged, limitsOf(m.limit));
    return { value, judged, stale, old: old[m.k] == null ? null : old[m.k], ...st };
  }
  const WORDS = {
    good: () => 'Ιδανική τιμή', warn: d => d > 0 ? 'Λίγο πάνω από το ιδανικό' : 'Λίγο κάτω από το ιδανικό',
    bad: d => d > 0 ? 'Πάνω από το ανεκτό όριο' : 'Κάτω από το ανεκτό όριο', none: () => 'Δεν υπάρχει αξιολόγηση',
  };
  const MARK = { good: 'ok', warn: 'warn', bad: 'bad', none: 'minus' };
  function statusEl(r, m) {
    let text = WORDS[r.level](r.dir);
    if (r.stale) text = r.value == null ? 'Δεν υπάρχει μέτρηση' : 'Η μέτρηση είναι παλιά';
    else if (m && m.k === 'lux') text = r.judged == null ? 'Χρειάζονται μετρήσεις 24 ωρών' : `${num(r.judged, 1)} ώρες φωτός`;
    return h('div', { class: `status s-${r.level}` }, glyph(MARK[r.level]), h('span', {}, text));
  }

  // ---------- Κάρτες ----------

  function gauge(m, r) {
    const [lo, hi] = m.gauge, n = 16, lim = limitsOf(m.limit).good, el = h('div', { class: 'gauge', 'aria-hidden': 'true' });
    const at = r.judged == null ? -1 : Math.max(0, Math.min(n - 1, Math.floor((r.judged - lo) / (hi - lo) * n)));
    for (let i = 0; i < n; i++) {
      const v = lo + (i + 0.5) / n * (hi - lo);
      const zone = (lim[0] == null || v >= lim[0]) && (lim[1] == null || v <= lim[1]);
      el.append(h('i', { class: [zone && 'zone', i === at && 'at'].filter(Boolean).join(' ') }));
    }
    return el;
  }

  function trend(m, r) {
    if (r.value == null || r.old == null || r.stale) return h('div', { class: 'trend' });
    const d = r.value - r.old, flat = Math.abs(d) < (m.dec ? 0.1 : 1);
    return h('div', { class: 'trend' }, glyph(flat ? 'flat' : d > 0 ? 'up' : 'down'),
      flat ? 'Σταθερή τιμή' : `${d > 0 ? '+' : '−'}${withUnit(num(Math.abs(d), m.dec), m.unit)} σε μία ώρα`);
  }

  function renderCards() {
    $('cards').replaceChildren(...METRICS.map(m => {
      const r = reading(m);
      return h('a', { class: 'card panel', href: '#grafimata/' + m.k },
        h('div', { class: 'card-head' }, icon(m.icon), h('span', {}, m.name())),
        h('div', { class: 'value' }, num(r.value, m.dec), h('small', {}, m.unit)),
        trend(m, r), gauge(m, r), statusEl(r, m),
        h('canvas', { 'data-k': m.k, 'aria-hidden': 'true' }));
    }));
    renderSparks();
  }

  const points = (data, m) => data.data[m.src].filter(p => p[m.k] != null).map(p => ({ t: parse(p.timestamp), v: p[m.k] }));
  const gapOf = data => 3.2 * Math.max(data.range.bucket * 1000, interval());

  function renderSparks() {
    if (!store.day) return;
    const from = parse(store.day.range.from), to = parse(store.day.range.to);
    document.querySelectorAll('.card canvas').forEach(c => {
      const m = metric(c.dataset.k);
      Charts.spark(c, points(store.day, m), m.color, from, to, gapOf(store.day));
    });
  }

  // ---------- Σκηνή ----------

  /** Η λάμπα εμφανίζεται αναμμένη από το ίδιο όριο lux που μετράει και τις ώρες φωτός. Χωρίς πρόσφατη μέτρηση μένει σβηστή. */
  function lampOn() { const r = reading(metric('lux')); return !r.stale && r.value >= CONFIG.lightOnLux; }

  const askedHoliday = new URLSearchParams(location.search).get('giorti');   // για δοκιμή (δες holidays.js)
  const opened = Date.now(), rehearsed = askedHoliday && +Holidays.rehearsal(askedHoliday, new Date());
  /** Η ώρα για τις γιορτές: του Pi, ή της δοκιμής. */
  const partyTime = () => new Date(rehearsed ? rehearsed + Date.now() - opened : now());
  const todaysHoliday = () => askedHoliday && askedHoliday !== 'allagi' ? Holidays.get(askedHoliday) : Holidays.on(partyTime());
  let holiday = null;
  /** Βάζει ή βγάζει τα γιορτινά, με την ημερομηνία του Pi. Ελέγχεται κάθε δευτερόλεπτο, για τις οθόνες που μένουν ανοιχτές. */
  function checkHoliday() {
    const next = todaysHoliday(), id = next ? next.id : undefined;
    if (!askedHoliday && saved.holiday !== id) save({ holiday: id });
    if (next !== holiday || document.documentElement.dataset.holiday !== id) { holiday = next; Holidays.dress(holiday); layoutSpots(); }
  }

  function renderScene() {
    checkHoliday();
    const all = METRICS.map(reading), by = k => reading(metric(k));
    const soil = by('percentage'), co2 = by('co2'), temp = by('temperature'), d = new Date(now());
    Scene.set({
      lamp: lampOn(), humidity: by('humidity').value, co2: co2.value, temperature: temp.value, soil: soil.value,
      dry: soil.stale || soil.dir >= 0 ? 0 : soil.level === 'bad' ? 2 : 1,
      hot: temp.level !== 'good' && temp.dir > 0,
      mood: all.some(r => r.level === 'bad') ? 'worry' : 'open',
      co2Color: { good: '#6be05a', warn: '#ffc93c', bad: '#ff5a45' }[co2.level],
      hour: d.getHours() + d.getMinutes() / 60, date: partyTime(), clock: partyTime, holiday,
    });
    drawFrog($('portrait'), all.some(r => r.level === 'bad'));
  }
  /** Μία φορά σε κάθε δευτερόλεπτο, μόλις αλλάξει: προχωράει η αντίστροφη μέτρηση και, όταν έρθει η ώρα, αλλάζει η γιορτή. */
  function everySecond() {
    if (todaysHoliday() !== holiday) { tickClock(); renderScene(); sayIndex = 0; say(messages()[0]); }
    if (holiday && holiday.id === 'xristougenna') Scene.redraw();
    setTimeout(everySecond, 1005 - partyTime() % 1000);
  }
  function drawFrog(canvas, worry) {
    const hat = holiday && holiday.hat, up = hat ? -hat.y : 0, c = canvas.getContext('2d');
    canvas.height = 15 + up;   // σβήνει και το προηγούμενο σχέδιο
    c.drawImage(Sprites.frog(worry ? 'worry' : 'open'), 0, up);
    if (hat) c.drawImage(hat.img, hat.x, 0);
  }

  /** Σημεία της σκηνής που πατιούνται: θέση σε pixels της σκηνής, ως προς το κέντρο του terrarium. */
  const plantSpot = (id, x, y, w, hh) => ({ id, x, y, w, h: hh, plant: true });
  const SPOTS = [
    { id: 'lamp', x: -92, y: 27, w: 184, h: 14, label: 'Λάμπα' },
    { id: 'pi', x: -35, y: 47, w: 24, h: 10, label: 'Raspberry Pi' },
    { id: 'arduino', x: 3, y: 44, w: 33, h: 12, label: 'Arduino' },
    { id: 'tsl', x: 3, y: 78, w: 26, h: 13, label: 'Αισθητήρας φωτός' },
    { id: 'scd30', x: 3, y: 91, w: 26, h: 12, label: 'Αισθητήρας αέρα' },
    { id: 'frog', x: -31, y: 98, w: 20, h: 17, label: 'Δημήτρης, ο βάτραχος' },
    plantSpot('selaginella', -96, 82, 42, 24), plantSpot('selaginella', 64, 86, 32, 26), plantSpot('fern', -54, 78, 22, 26),
    plantSpot('fittonia', 28, 66, 34, 34), plantSpot('fittonia', -83, 106, 53, 24), plantSpot('nerve', 4, 101, 52, 30),
    plantSpot('moss', -96, 130, 62, 16), plantSpot('moss', 6, 131, 45, 15),
    { id: 'soil', x: -96, y: 147, w: 192, h: 23, label: 'Χώμα και χαλίκι' },
    { id: 'probe', x: 52, y: 129, w: 13, h: 39, label: 'Αισθητήρας εδάφους' },
  ];
  let layout = null;
  function layoutSpots(next = layout) {
    if (!(layout = next)) return;
    const { W, cx, unit } = layout;
    const seen = s => cx + s.x + s.w / 2 > 0 && cx + s.x + s.w / 2 < W;   // στο κινητό κάποια στολίδια μένουν έξω από την εικόνα
    $('spots').replaceChildren(...[...SPOTS, ...(holiday ? holiday.spots.filter(s => seen(s) && (!s.when || s.when(partyTime()))) : [])].map(s => {
      const label = s.plant ? CONFIG.plants.find(p => p.id === s.id)?.name : s.label;
      return label && h('button', { class: 'spot', type: 'button', title: label, 'aria-label': label, onclick: () => s.say ? say(s.say) : describe(s.id),
        style: `left:${(cx + s.x) * unit}px;top:${s.y * unit}px;width:${s.w * unit}px;height:${s.h * unit}px` });
    }).filter(Boolean));
  }

  // ---------- Ο Δημήτρης, ο βάτραχος, μιλάει ----------

  const link = (m, text = 'Δες το γράφημα') => ({ href: '#grafimata/' + m, text });
  const ADVICE = {
    'co2+': v => ['Υψηλό διοξείδιο του άνθρακα', `Το διοξείδιο του άνθρακα (CO2) είναι ${v} ppm. Στο σφραγισμένο terrarium συγκεντρώνεται τη νύχτα και μειώνεται με το φως, χάρη στη φωτοσύνθεση. Αν μένει υψηλό και την ημέρα, έλεγξε αν η λάμπα ανάβει κανονικά.`],
    'temperature+': v => ['Υψηλή θερμοκρασία', `Η θερμοκρασία είναι ${v} °C. Το κλειστό γυαλί συγκρατεί τη θερμότητα, γι’ αυτό απομάκρυνε το terrarium από τον ήλιο και το καλοριφέρ.`],
    'temperature-': v => ['Χαμηλή θερμοκρασία', `Η θερμοκρασία είναι ${v} °C. Τα τροπικά φυτά χρειάζονται περισσότερη ζέστη, γι’ αυτό απομάκρυνε το terrarium από ρεύματα αέρα και κρύα παράθυρα.`],
    'humidity+': v => ['Υψηλή υγρασία αέρα', `Η σχετική υγρασία του αέρα είναι ${v}%. Σε ένα σφραγισμένο terrarium αυτό είναι συνηθισμένο, γιατί το νερό που εξατμίζεται δεν μπορεί να φύγει.`],
    'humidity-': v => ['Χαμηλή υγρασία αέρα', `Η σχετική υγρασία του αέρα είναι ${v}%. Σε ένα σφραγισμένο terrarium δεν μειώνεται εύκολα, οπότε έλεγξε αν το καπάκι κλείνει καλά.`],
    'lux+': (v, r) => ['Πολλές ώρες φωτός', `Το τελευταίο 24ωρο το terrarium είχε φως για ${num(r.judged, 1)} ώρες. Τα φυτά χρειάζονται και σκοτάδι, οπότε μείωσε τις ώρες που ανάβει η λάμπα.`],
    'lux-': (v, r) => ['Λίγες ώρες φωτός', `Το τελευταίο 24ωρο το terrarium είχε φως μόνο για ${num(r.judged, 1)} ώρες. Τα φυτά χρειάζονται περισσότερο φως για τη φωτοσύνθεση, οπότε αύξησε τις ώρες που ανάβει η λάμπα.`],
    'percentage+': v => ['Πολύ υγρό χώμα', `Η υγρασία του χώματος είναι ${v}%. Ίσως συγκεντρώθηκε νερό γύρω από τον αισθητήρα. Αν μείνει έτσι για πολλές ημέρες, οι ρίζες μπορεί να σαπίσουν.`],
    'percentage-': v => ['Το χώμα στεγνώνει', `Η υγρασία του χώματος είναι ${v}%. Κανονικά το νερό ανακυκλώνεται μέσα στο terrarium και δεν χάνεται. Έλεγξε αν το καπάκι κλείνει καλά και αν ο αισθητήρας είναι σωστά τοποθετημένος στο χώμα.`],
  };
  const FACTS = [
    ['Το ήξερες;', 'Με το φως τα φυτά κάνουν φωτοσύνθεση: απορροφούν διοξείδιο του άνθρακα (CO2) και παράγουν οξυγόνο. Στο σκοτάδι η φωτοσύνθεση σταματά, αλλά τα φυτά και οι μικροοργανισμοί του χώματος συνεχίζουν να αναπνέουν. Γι’ αυτό το CO2 αυξάνεται τη νύχτα.', link('co2')],
    ['Το ήξερες;', 'Το terrarium είναι σφραγισμένο και δεν χρειάζεται πότισμα. Το νερό εξατμίζεται από το χώμα και τα φύλλα, γίνεται σταγόνες πάνω στο τζάμι και επιστρέφει στο χώμα, όπως στον κύκλο του νερού στη φύση.', link('humidity')],
    ['Το ήξερες;', 'Το χαλίκι στον πυθμένα λειτουργεί ως αποστράγγιση. Το επιπλέον νερό συγκεντρώνεται εκεί, ώστε οι ρίζες να μη μένουν συνέχεια μέσα σε νερό και να μη σαπίζουν.', null],
    ['Το ήξερες;', 'Ο ζεστός αέρας μπορεί να συγκρατήσει περισσότερους υδρατμούς από τον κρύο. Γι’ αυτό, όταν ανεβαίνει η θερμοκρασία, η σχετική υγρασία συνήθως μειώνεται.', link('temperature')],
    ['Γεια σου, είμαι ο Δημήτρης!', 'Πάτησε στην εικόνα πάνω στη λάμπα, σε έναν αισθητήρα ή σε ένα φυτό, και θα σου εξηγήσω τι είναι και τι κάνει.', null],
  ];

  function messages() {
    if (!store.latest) return [['Μισό λεπτό', `Ζητάω τις μετρήσεις από ${PUBLIC ? 'το ThingSpeak' : 'το Raspberry Pi'}…`, null]];
    const list = [];
    const empty = Object.values(store.latest.latest).every(r => !r.timestamp);
    if (empty) return [['Δεν υπάρχουν μετρήσεις', (PUBLIC ? 'Το ThingSpeak δεν έχει ακόμη καμία μέτρηση.' : 'Η βάση δεδομένων είναι ακόμη άδεια.') + ' Μόλις γίνει η πρώτη μέτρηση, οι τιμές θα εμφανιστούν εδώ.', STATUS]];
    // Αν σταμάτησαν όλα μαζί, από το internet δεν φαίνεται αν φταίει το Pi, η σύνδεσή του ή οι αισθητήρες
    const silent = PUBLIC && Object.keys(SENSOR_NAMES).every(isStale);
    if (silent) list.push(['Δεν έρχονται νέες μετρήσεις', `Η τελευταία μέτρηση έφτασε στο ThingSpeak πριν από ${span(now() - Math.max(...Object.keys(SENSOR_NAMES).map(stampOf)))}. Ίσως το Raspberry Pi είναι κλειστό ή δεν έχει σύνδεση στο internet.`, STATUS]);
    for (const [src, name] of Object.entries(SENSOR_NAMES)) {
      if (silent || !isStale(src)) continue;
      const t = stampOf(src);
      list.push(['Ένας αισθητήρας δεν απαντά', `Ο αισθητήρας ${name} ${t ? `δεν έχει στείλει μέτρηση εδώ και ${span(now() - t)}` : 'δεν έχει στείλει ακόμη καμία μέτρηση'}. Έλεγξε τα καλώδια και τη σύνδεσή του.`, STATUS]);
    }
    const rs = METRICS.map(m => ({ m, r: reading(m) }));
    ['bad', 'warn'].forEach(level => rs.filter(x => x.r.level === level).forEach(({ m, r }) => {
      const say = ADVICE[m.k + (r.dir > 0 ? '+' : '-')];
      if (say) list.push([...say(num(r.value, m.dec), r), link(m.k)]);
    }));
    const allGood = !list.length;
    if (holiday) list.push(holiday.say(partyTime()));
    if (allGood) list.push(['Όλα καλά', `Οι μετρήσεις βρίσκονται μέσα στα ιδανικά όρια. Η θερμοκρασία είναι ${num(reading(metric('temperature')).value, 1)} °C, η υγρασία του αέρα ${num(reading(metric('humidity')).value, 1)}% και η υγρασία του χώματος ${num(reading(metric('percentage')).value)}%.`, null]);
    const calm = store.summary && store.summary.calm;
    if (calm && calm.current > 0 && rs.every(({ r }) => r.level !== 'bad' && !r.stale)) {
      list.push(['Ημέρες χωρίς προβλήματα', `Το terrarium συμπλήρωσε ${count(calm.current, 'ημέρα', 'ημέρες')} χωρίς προβλήματα. ${calm.current >= calm.best ? 'Είναι το μεγαλύτερο διάστημα μέχρι σήμερα!' : `Το μεγαλύτερο διάστημα μέχρι σήμερα είναι ${count(calm.best, 'ημέρα', 'ημέρες')}.`}`, { href: '#rekor', text: 'Δες το ημερολόγιο' }]);
    }
    return list.concat(FACTS);
  }

  let sayIndex = 0, typing = null, spoken = '';
  function say([title, text, to]) {
    clearInterval(typing);
    $('say-title').textContent = title;
    $('say-link').hidden = !to;
    if (to) { $('say-link').href = to.href; $('say-link').textContent = to.text; }
    if (spoken !== text) $('say-live').textContent = `${title}${/[;!]$/.test(title) ? '' : '.'} ${text}`;
    spoken = text;
    let i = saved.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches ? text.length : 0;
    const show = () => { $('say').textContent = text.slice(0, i); $('say-rest').textContent = text.slice(i); };
    show();
    typing = setInterval(() => { i += 2; show(); if (i >= text.length) clearInterval(typing); }, 30);
  }
  function describe(id) {
    const v = k => num(reading(metric(k)).value, metric(k).dec);
    const about = {
      lamp: () => ['Λάμπα', `Είναι λάμπα LED ενυδρείου. Αντικαθιστά το φως του ήλιου, ώστε τα φυτά να κάνουν φωτοσύνθεση. ${reading(metric('lux')).stale ? 'Δεν υπάρχει πρόσφατη μέτρηση φωτός, γι’ αυτό εμφανίζεται σβηστή.' : `Ο αισθητήρας μετρά ${v('lux')} lux, οπότε εμφανίζεται ${lampOn() ? 'αναμμένη' : 'σβηστή'}.`}${reading(metric('lux')).judged == null ? '' : ` Το τελευταίο 24ωρο το terrarium είχε φως για ${num(store.latest.light_hours, 1)} ώρες.`}`, link('lux')],
      tsl: () => ['Αισθητήρας φωτός TSL2591', `Βρίσκεται στη σκεπή της λευκής θήκης, που μοιάζει με σπιτάκι, και μετρά την ένταση του φωτός μέσα από το στρογγυλό παράθυρο. Τώρα δείχνει ${v('lux')} lux. Από τις μετρήσεις του υπολογίζονται και οι ώρες φωτός κάθε 24ώρου.`, link('lux')],
      scd30: () => ['Αισθητήρας αέρα SCD30', `Βρίσκεται στο κάτω μέρος της λευκής θήκης, όπου ο αέρας μπαίνει από τις σχισμές. Μετρά το διοξείδιο του άνθρακα (${v('co2')} ppm), τη θερμοκρασία (${v('temperature')} °C) και την υγρασία του αέρα (${v('humidity')}%). Το λαμπάκι δείχνει την κατάσταση του CO2: πράσινο, κίτρινο ή κόκκινο.`, link('co2')],
      probe: () => ['Αισθητήρας εδάφους', `Είναι χωρητικός αισθητήρας. Η μαύρη λάμα του βρίσκεται μέσα στο χώμα και ανιχνεύει πόσο νερό υπάρχει γύρω της. Τώρα η υγρασία του χώματος είναι ${v('percentage')}%. Η τιμή φτάνει στο Raspberry Pi μέσω του Arduino.`, link('percentage')],
      soil: () => ['Χώμα και χαλίκι', `Το σκούρο τμήμα δείχνει το υγρό χώμα και ανεβαίνει όσο αυξάνεται η υγρασία, που τώρα είναι ${v('percentage')}%. Το χαλίκι από κάτω συγκεντρώνει το επιπλέον νερό, ώστε να μη σαπίζουν οι ρίζες.`, link('percentage')],
      pi: () => ['Raspberry Pi', `Είναι ο μικρός υπολογιστής του συστήματος. Κάθε ${span(interval())} διαβάζει τους αισθητήρες και αποθηκεύει τις τιμές στη βάση δεδομένων. ${PUBLIC ? 'Τις στέλνει και στο ThingSpeak, από όπου τις διαβάζει η ιστοσελίδα που βλέπεις.' : 'Από αυτόν φορτώνει και η ιστοσελίδα που βλέπεις.'}`, PUBLIC ? null : { href: '#systima', text: 'Κατάσταση συστήματος' }],
      arduino: () => ['Arduino', 'Ο αισθητήρας εδάφους δίνει αναλογικό σήμα, που το Raspberry Pi δεν μπορεί να διαβάσει απευθείας. Το Arduino μετατρέπει το σήμα σε αριθμό και τον στέλνει στο Raspberry Pi με καλώδιο USB.', null],
      frog: () => messages()[++sayIndex % messages().length],
    };
    const plant = CONFIG.plants.find(p => p.id === id);
    if (!store.latest && !plant) return;
    say(plant ? [plant.name, plant.about, { href: '#fyta/' + id, text: 'Δες τη φροντίδα' }] : about[id]());
  }

  function renderFresh() {
    const last = Math.max(...['scd30', 'tsl', 'soil'].map(s => stampOf(s) || 0));
    if (!store.latest) return;
    if (!last) { $('fresh-text').textContent = 'Δεν υπάρχει ακόμη καμία μέτρηση'; return; }
    const age = Math.max(0, now() - last), part = Math.min(1, age / interval());
    $('fresh-text').textContent = age < 6e4 ? 'Η τελευταία μέτρηση έγινε μόλις τώρα' : `Τελευταία μέτρηση: πριν από ${span(age)}`;
    $('fresh-bar').replaceChildren(...Array.from({ length: 15 }, (_, i) => h('i', { class: i < part * 15 ? 'on' : '' })));
    $('fresh-next').textContent = part < 1 ? `Επόμενη μέτρηση: σε ${span(interval() - age)}` : age < 3 * interval() ? 'Αναμένεται η επόμενη μέτρηση' : '';
  }

  // ---------- Γραφήματα ----------

  const view = { hours: 24, from: null, to: null, ghost: false, failed: false };
  const charts = {};
  let loadId = 0;

  function buildCharts() {
    $('charts').append(...METRICS.map((m, i) => {
      const plotBox = h('div', { class: 'plot' }), table = h('div', { class: 'scroll', hidden: true, tabindex: '0' });
      const stats = h('div', { class: 'chart-stats' });
      const csv = h('a', { class: 'btn', download: true, title: 'Λήψη των μετρήσεων σε αρχείο CSV (ανοίγει στο Excel)', 'aria-label': `Λήψη CSV: ${m.plain}` }, 'CSV');
      if (PUBLIC) { csv.href = '#grafimata'; csv.addEventListener('click', () => ThingSpeak.fillCsv(csv, m.src, rangeQuery())); }
      const toggle = h('button', { class: 'btn square', type: 'button', 'aria-pressed': 'false', title: 'Προβολή σε πίνακα', 'aria-label': `Προβολή σε πίνακα: ${m.plain}` }, glyph('table'));
      const chart = new Charts.Chart(plotBox, {
        color: m.color, dec: m.dec, unit: m.unit, bounds: m.bounds, minSpan: m.minSpan, format: num, formatTime: when,
        onHover: t => Object.values(charts).forEach(c => c.chart.setHover(t)),
        onZoom: (a, b) => setRange(a, b), onKey: act,
      });
      toggle.addEventListener('click', () => {
        const on = table.hidden;
        toggle.setAttribute('aria-pressed', on); table.hidden = !on; plotBox.hidden = on;
        if (on) fillTable(m);
      });
      charts[m.k] = { chart, stats, csv, table };
      return h('article', { class: 'chart panel' + (i === 0 ? ' wide' : ''), id: 'chart-' + m.k },
        h('div', { class: 'chart-head' }, icon(m.icon), h('h2', {}, m.name(), ` (${m.unit})`), stats, csv, toggle), h('p', { class: 'about' }, m.about), plotBox, table);
    }));
  }

  function fillTable(m) {
    const { chart, table } = charts[m.k];
    if (table.hidden) return;
    table.replaceChildren(h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Ώρα'), h('th', {}, m.unit))),
      h('tbody', {}, [...chart.points].reverse().map(p => h('tr', {}, h('td', {}, when(p.t)), h('td', {}, num(p.v, m.dec)))))));
  }

  const rangeQuery = () => view.from ? `from=${encodeURIComponent(stamp(view.from))}&to=${encodeURIComponent(stamp(view.to))}` : `hours=${view.hours}`;

  function limitLines(m) {
    if (m.k === 'lux') return [];
    const [lo, hi] = limitsOf(m.limit).good, out = [];
    if (lo != null && !(m.bounds && lo <= m.bounds[0])) out.push({ value: lo, label: `ιδανικά από ${num(lo)}` });
    if (hi != null && !(m.bounds && hi >= m.bounds[1])) out.push({ value: hi, label: `ιδανικά έως ${num(hi)}` });
    return out;
  }

  async function loadCharts() {
    const id = ++loadId;
    view.failed = false;
    $('charts').classList.add('loading');
    try {
      const data = await api('history?' + rangeQuery());
      const from = parse(data.range.from), to = parse(data.range.to), len = to - from;
      const before = view.ghost && (view.from || view.hours) ? await api(`history?from=${encodeURIComponent(stamp(from - len))}&to=${encodeURIComponent(stamp(from))}`) : null;
      if (id !== loadId) return;   // στο μεταξύ ζητήθηκε άλλο διάστημα
      METRICS.forEach(m => {
        const c = charts[m.k], s = data.stats[m.src][m.k];
        const pts = points(data, m);
        c.chart.setData({
          points: pts, ghost: before ? points(before, m).map(p => ({ t: p.t + len, v: p.v })) : [],
          from, to, gap: gapOf(data), limits: limitLines(m),
        });
        c.chart.canvas.setAttribute('aria-label', pts.length
          ? `${m.plain}: ελάχιστο ${num(s.min, m.dec)}, μέσος όρος ${num(s.avg, m.dec)}, μέγιστο ${num(s.max, m.dec)} ${m.unit}` : `${m.plain}: καμία μέτρηση`);
        c.stats.replaceChildren(...[['ελάχιστο', s.min], ['μέσος όρος', s.avg], ['μέγιστο', s.max]].map(([t, v]) => h('span', {}, t + ' ', h('b', {}, num(v, m.dec)))));
        if (!PUBLIC) c.csv.href = `/api/export/${m.src}?` + rangeQuery();
        fillTable(m);
      });
      view.shownFrom = from; view.shownTo = to;
      $('from').value = field(from); $('to').value = field(to); limitTo();
      const b = data.range.bucket;
      $('info').textContent = `${when(from)} έως ${when(to)}` + (b * 1000 > 1.5 * interval() ? `. Κάθε σημείο είναι ο μέσος όρος ${genitive(span(b * 1000))}` : '')
        + (view.ghost && before ? '. Οι τελείες δείχνουν το αμέσως προηγούμενο διάστημα.' : '');
      trouble('');
    } catch (e) {
      console.error(e);
      if (id === loadId) {
        view.failed = true;   // το loadPage() ξαναζητάει το ίδιο διάστημα
        trouble(SOURCE + ' δεν απαντά. Εμφανίζονται τα τελευταία διαθέσιμα δεδομένα και γίνεται νέα προσπάθεια κάθε λεπτό.');
      }
    } finally {
      if (id === loadId) $('charts').classList.remove('loading');
    }
  }

  /** Το «έως» πρέπει να είναι τουλάχιστον ένα λεπτό μετά το «Από». Το μήνυμα το βγάζει ο browser. */
  function limitTo() { $('to').min = field(+new Date($('from').value) + 6e4); }

  function markPreset() {
    document.querySelectorAll('#presets .btn').forEach(b => b.setAttribute('aria-pressed', !view.from && +b.dataset.h === view.hours));
    document.querySelector('[data-act="reset"]').disabled = !view.from;
  }
  function setPreset(hours) { Object.assign(view, { hours, from: null, to: null }); markPreset(); loadCharts(); }
  function setRange(from, to) {
    if (!(to - from >= 60e3)) return;
    Object.assign(view, { from: Math.round(from), to: Math.round(to) });
    markPreset(); loadCharts();
  }
  function act(name) {
    const a = view.shownFrom, b = view.shownTo, len = b - a;
    if (name === 'reset') return setPreset(view.hours);
    if (!a) return;
    const latest = Math.max(b, now());
    if (name === 'prev') setRange(a - len, a);
    if (name === 'next') setRange(Math.min(a + len, latest - len), Math.min(b + len, latest));
    if (name === 'in' && len > 10 * 6e4) setRange(a + len / 4, b - len / 4);
    if (name === 'out') { const end = Math.min(b + len / 2, latest); setRange(end - len * 2, end); }
  }

  // ---------- Μέσος όρος ανά ώρα ----------

  let heatKey = 'temperature';
  const STEPS = 7;
  async function loadHeat() {
    try { store.hourly = await api('hourly?days=14'); renderHeat(); } catch (e) { console.error(e); done.heat = null; }
  }
  function renderHeat() {
    if (!store.hourly) return;
    const m = metric(heatKey), cells = new Map(store.hourly.data[heatKey].filter(r => r[1] != null));
    const values = [...cells.values()], lo = Math.min(...values), hi = Math.max(...values);
    const tone = i => `background:color-mix(in srgb, var(${m.color}) ${Math.round(8 + i / (STEPS - 1) * 92)}%, var(--panel))`;
    const out = h('output', {}, 'Επίλεξε ένα τετράγωνο για να δεις την τιμή του');
    const body = [...store.hourly.days].reverse().map(day => {
      const t = parse(day);
      return h('tr', {}, h('th', { scope: 'row' }, `${DAYS[new Date(t).getDay()]} ${new Date(t).getDate()}/${new Date(t).getMonth() + 1}`),
        Array.from({ length: 24 }, (_, hr) => {
          const v = cells.get(`${day} ${pad(hr)}`), label = `${date(t)}, ${pad(hr)}:00: ${v == null ? 'χωρίς μέτρηση' : withUnit(num(v, m.dec), m.unit)}`;
          const td = h('td', { style: v == null ? null : tone(hi === lo ? 0 : Math.min(STEPS - 1, Math.floor((v - lo) / (hi - lo) * STEPS))) },
            h('span', { class: 'sr' }, v == null ? '' : num(v, m.dec)));
          td.addEventListener('pointerenter', () => { out.textContent = label; });
          return td;
        }));
    });
    $('heat').replaceChildren(h('table', {},
      h('caption', { class: 'sr' }, `${m.plain}: μέσος όρος ανά ώρα, τελευταίες 14 ημέρες`),
      h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'sr' }, 'Ημέρα')), Array.from({ length: 24 }, (_, i) => h('th', { scope: 'col' }, i % 3 ? h('span', { class: 'sr' }, pad(i)) : pad(i))))),
      h('tbody', {}, body)));
    $('heat-legend').replaceChildren(...(values.length ? [h('span', {}, num(lo, m.dec)), h('span', { class: 'ramp' }, Array.from({ length: STEPS }, (_, i) => h('i', { style: tone(i) }))), h('span', {}, withUnit(num(hi, m.dec), m.unit)), out] : ['Δεν υπάρχουν μετρήσεις για τις τελευταίες 14 ημέρες.']));
    document.querySelectorAll('#heat-pick .btn').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === heatKey));
  }

  // ---------- Φυτά ----------

  const NEEDS = [['temperature', 'temp', 'Θερμοκρασία', '°C', 3], ['humidity', 'hum', 'Υγρασία αέρα', '%', 10], ['soil', 'soil', 'Υγρασία χώματος', '%', 10]];
  function renderPlants(focus) {
    $('plants').replaceChildren(...CONFIG.plants.map(p => {
      const results = NEEDS.filter(([k]) => p.needs[k]).map(([k, ic, label, unit, slack]) => {
        const [lo, hi] = p.needs[k], r = reading(metric(k === 'soil' ? 'percentage' : k));
        return { ic, label, text: withUnit(`${num(lo)}–${num(hi)}`, unit), ...(r.stale ? { level: 'none', dir: 0 } : judge(r.value, { good: [lo, hi], ok: [lo - slack, hi + slack] })) };
      });
      const worst = ['bad', 'warn', 'good', 'none'].find(l => results.some(r => r.level === l));
      const mood = { good: 'Οι συνθήκες είναι ιδανικές', warn: 'Οι συνθήκες χρειάζονται προσοχή', bad: 'Οι συνθήκες είναι ακατάλληλες', none: 'Δεν υπάρχουν πρόσφατες μετρήσεις' }[worst];
      const dry = results.find(r => r.ic === 'soil'), src = Sprites.plant(p.sprite, dry && dry.dir < 0 ? (dry.level === 'bad' ? 2 : 1) : 0);
      const pic = h('canvas', { width: src.width, height: src.height, style: `width:${src.width * 3}px;height:${src.height * 3}px`, 'aria-hidden': 'true' });
      pic.getContext('2d').drawImage(src, 0, 0);
      return h('article', { class: 'plant panel' + (focus === p.id ? ' found' : ''), id: 'plant-' + p.id },
        h('div', { class: 'plant-pic' }, pic),
        h('div', { class: 'plant-body' },
          h('div', {}, h('h2', {}, p.name, p.count > 1 ? ` ×${p.count}` : ''), h('p', { class: 'latin' }, p.rank && `${p.rank}: `, h('i', { lang: 'la' }, p.latin))),
          h('div', { class: `status s-${worst}` }, glyph(MARK[worst]), h('span', {}, mood)),
          h('p', {}, p.about),
          p.care && h('p', {}, p.care),
          h('h3', {}, 'Ιδανικές συνθήκες'), h('ul', { class: 'needs' }, results.map(r => h('li', {}, icon(r.ic), h('span', {}, r.label), h('b', {}, r.text),
            h('span', { class: `s-${r.level}`, title: WORDS[r.level](r.dir) }, glyph(MARK[r.level]), h('span', { class: 'sr' }, WORDS[r.level](r.dir))))))));
    }));
  }

  // ---------- Ρεκόρ ----------

  const BADGES = {
    first: ['soil', 'Πρώτη μέτρηση', () => 'Καταγράφηκε η πρώτη μέτρηση'],
    k1: ['coin', 'Χίλιες μετρήσεις', () => 'Καταγράφηκαν 1.000 μετρήσεις'],
    k10: ['star', 'Δέκα χιλιάδες μετρήσεις', () => 'Καταγράφηκαν 10.000 μετρήσεις'],
    month: ['calendar', 'Ένας μήνας λειτουργίας', () => '30 ημέρες με μετρήσεις'],
    soil: ['hum', 'Κύκλος του νερού', () => `7 συνεχόμενες ημέρες με υγρασία χώματος τουλάχιστον ${num(CONFIG.limits.soil.ok[0])}%, χωρίς πότισμα`],
    temp: ['temp', 'Ιδανική θερμοκρασία', () => '7 συνεχόμενες ημέρες με θερμοκρασία μέσα στα ιδανικά όρια'],
    humid: ['rain', 'Τροπικό κλίμα', () => '7 συνεχόμενες ημέρες με μέση υγρασία αέρα τουλάχιστον 70%'],
    light: ['lux', 'Σωστός φωτισμός', () => '7 συνεχόμενες ημέρες με ιδανικές ώρες φωτός'],
    uptime: ['chip', 'Αξιόπιστο σύστημα', () => 'Έγινε τουλάχιστον το 95% των μετρήσεων της τελευταίας εβδομάδας'],
    calm: ['shield', 'Μήνας χωρίς προβλήματα', () => '30 συνεχόμενες ημέρες χωρίς προβλήματα'],
  };
  function meter(part, n, label, hot) {
    return h('div', { class: 'meter' }, Array.from({ length: n }, (_, i) => h('i', { class: i < Math.round(part * n) || (i === 0 && part > 0) ? 'on' + (hot ? ' hot' : '') : '' })), label && h('em', {}, label));
  }

  // ---------- Ημέρες χωρίς προβλήματα ----------

  const DAY_STATE = { ok: 'χωρίς προβλήματα', bad: 'με πρόβλημα', none: 'χωρίς μετρήσεις' };
  function problemText(p) {
    if (p.silent) return `Ο αισθητήρας ${SENSOR_NAMES[p.silent]} δεν έστελνε αρκετές μετρήσεις`;
    if (p.metric === 'lux') return `${p.dir > 0 ? 'Πολλές' : 'Λίγες'} ώρες φωτός: ${num(p.value, 1)}`;
    const m = metric(p.metric);
    return `${m.plain}: ${p.dir > 0 ? 'ανέβηκε' : 'έπεσε'} ${{ '%': 'στο', '°C': 'στους' }[m.unit] || 'στα'} ${withUnit(num(p.value, m.dec), m.unit)}`;
  }
  const calmWords = n => n === 1 ? 'ημέρα χωρίς προβλήματα' : 'ημέρες χωρίς προβλήματα';

  function renderCalm(c) {
    const box = (d, cls) => h('i', { class: `day d-${d[1]}${cls || ''}`, title: `${date(parse(d[0]))}: ${DAY_STATE[d[1]]}` });
    $('calm').hidden = !c.days.length;
    $('calm').replaceChildren(icon('shield'), h('b', { class: 'big' }, num(c.current)), h('span', { class: 'calm-text' }, calmWords(c.current)),
      h('span', { class: 'days', 'aria-hidden': 'true' }, c.days.slice(-30).map(d => box(d))),
      h('span', { class: 'calm-best' }, `Ρεκόρ: ${num(c.best)}`));

    if (!c.days.length) { $('calm-log').replaceChildren(h('p', {}, 'Η καταμέτρηση αρχίζει με την πρώτη μέτρηση.')); return; }
    // ημερολόγιο: μία γραμμή ανά εβδομάδα, από Δευτέρα
    const lead = (new Date(parse(c.days[0][0])).getDay() + 6) % 7;
    const cells = [...Array(lead).fill(null), ...c.days];
    const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => cells.slice(i * 7, i * 7 + 7));
    const mark = { ok: 'ok', bad: 'bad', none: 'minus' };
    $('calm-log').replaceChildren(
      h('p', { class: 'calm-now' }, h('b', { class: 'big' }, num(c.current)), c.current === 1 ? ' ημέρα μέχρι σήμερα' : ' συνεχόμενες ημέρες', h('small', {}, `Ρεκόρ: ${count(c.best, 'ημέρα', 'ημέρες')}`)),
      h('table', { class: 'month' },
        h('thead', {}, h('tr', {}, [1, 2, 3, 4, 5, 6, 0].map(d => h('th', { scope: 'col' }, DAYS[d])))),
        h('tbody', {}, weeks.map(w => h('tr', {}, Array.from({ length: 7 }, (_, i) => w[i]
          ? h('td', { class: `d-${w[i][1]}`, title: `${date(parse(w[i][0]))}: ${DAY_STATE[w[i][1]]}` }, num(new Date(parse(w[i][0])).getDate()), glyph(mark[w[i][1]]), h('span', { class: 'sr' }, DAY_STATE[w[i][1]]))
          : h('td', {})))))),
      c.problems.length
        ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Ημερομηνία'), h('th', {}, 'Πρόβλημα'))),
          h('tbody', {}, c.problems.map(p => h('tr', {}, h('td', { class: 'when' }, date(parse(p.day), true)), h('td', {}, p.what.map(x => h('div', {}, problemText(x))))))))
        : h('p', {}, 'Δεν έχει καταγραφεί κανένα πρόβλημα.'),
      h('p', { class: 'note' }, 'Μια ημέρα έχει πρόβλημα όταν τουλάχιστον δύο μετρήσεις της είναι έξω από τα ανεκτά όρια, όταν οι ώρες φωτός είναι πολύ λίγες ή πάρα πολλές, ή όταν ένας αισθητήρας δεν στέλνει αρκετές μετρήσεις. Αν μια ημέρα δεν έχει καμία μέτρηση, η καταμέτρηση αρχίζει ξανά από το μηδέν.'));
  }

  function renderSummary() {
    const s = store.summary;
    if (!s) return;
    if (!s.total) { $('records').replaceChildren(h('p', {}, 'Τα ρεκόρ θα εμφανιστούν μετά τις πρώτες μετρήσεις.')); }
    else {
      const cell = (m, r) => h('td', {}, r ? [h('b', {}, withUnit(num(r.value, m.dec), m.unit)), h('small', {}, `${date(parse(r.timestamp), true)}, ${time(parse(r.timestamp))}`)] : '—');
      $('records').replaceChildren(h('p', {}, `Συνολικά ${count(s.total, 'μέτρηση', 'μετρήσεις')} από τις ${date(parse(s.since), true)}. Εδώ φαίνονται η χαμηλότερη και η υψηλότερη τιμή κάθε μεγέθους και το πότε καταγράφηκαν.`),
        h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Μέγεθος'), h('th', {}, 'Ελάχιστη τιμή'), h('th', {}, 'Μέγιστη τιμή'))),
          h('tbody', {}, METRICS.map(m => h('tr', {}, h('td', {}, m.name()), cell(m, s.records[m.k].min), cell(m, s.records[m.k].max))))));
    }

    renderCalm(s.calm);
    if (PUBLIC) return;

    const list = Object.entries(BADGES).map(([id, [ic, name, text]]) => ({ ic, name, text: text(), at: s.badges[id][0], goal: s.badges[id][1] }));
    $('badge-count').textContent = `${list.filter(b => b.at >= b.goal).length}/${list.length}`;
    $('badges').replaceChildren(...list.map(b => {
      const won = b.at >= b.goal;
      return h('div', { class: 'badge' + (won ? '' : ' locked') }, icon(won ? b.ic : 'lock'), h('div', {}, h('b', {}, b.name), h('span', {}, b.text)),
        won ? h('span', { class: 'status s-good' }, glyph('ok'), 'Ολοκληρώθηκε') : meter(b.at / b.goal, 10, `${num(b.at)} από ${num(b.goal)}`));
    }));
  }

  async function loadSummary() {
    try { store.summary = await api('summary'); renderSummary(); } catch (e) { console.error(e); done.summary = null; }
  }

  // ---------- Σύστημα ----------

  let bootedAt = null;   // πότε άνοιξε το Pi
  async function loadPi() {
    let p;
    try { p = await api('pi'); } catch (e) { return; }
    bootedAt = p.uptime_s == null ? null : Date.now() - p.uptime_s * 1000;
    if (page === 'diaxeirisi') Admin.renderCards();
    const row = (label, value, part, hot) => h('div', { class: 'row' }, h('span', {}, label), h('b', {}, value), part == null ? null : meter(part, 24, null, hot));
    const used = p.mem_total_mb - p.mem_free_mb, disk = p.disk_total_gb - p.disk_free_gb;
    $('pi').replaceChildren(h('div', { class: 'rows' },
      p.model && h('p', {}, p.model),
      p.cpu_temp != null && row('Θερμοκρασία επεξεργαστή', `${num(p.cpu_temp, 1)} °C`, p.cpu_temp / 85, p.cpu_temp >= 75),
      row('Φόρτος επεξεργαστή', `${num(p.load / p.cores * 100)}%`, Math.min(1, p.load / p.cores), p.load > p.cores),
      row('Μνήμη RAM', `${num(used)} από ${num(p.mem_total_mb)} MB`, used / p.mem_total_mb, used / p.mem_total_mb > 0.9),
      row('Χώρος στην κάρτα SD', `${num(disk, 1)} από ${num(p.disk_total_gb, 1)} GB`, disk / p.disk_total_gb, disk / p.disk_total_gb > 0.9),
      row('Μνήμη που χρησιμοποιεί η ιστοσελίδα', `${num(p.site_mb)} MB`),
      p.db_mb != null && row('Μέγεθος βάσης δεδομένων', `${num(p.db_mb, 1)} MB`),
      p.uptime_s != null && row('Σε λειτουργία εδώ και', span(p.uptime_s * 1000))));
  }

  function renderSensors() {
    const list = [['scd30', 'Αισθητήρας αέρα SCD30', 'Μετρά διοξείδιο του άνθρακα, θερμοκρασία και υγρασία αέρα. Συνδέεται απευθείας στο Raspberry Pi.'],
      ['tsl', 'Αισθητήρας φωτός TSL2591', 'Μετρά την ένταση του φωτισμού. Συνδέεται απευθείας στο Raspberry Pi.'],
      ['soil', 'Αισθητήρας εδάφους', 'Μετρά την υγρασία του χώματος. Συνδέεται μέσω του Arduino.']];
    $('sensors').replaceChildren(h('div', { class: 'rows' }, list.map(([src, name, what]) => {
      const t = stampOf(src), bad = isStale(src);
      return h('div', {}, h('b', {}, name), h('p', {}, what),
        h('div', { class: `status s-${bad ? 'bad' : 'good'}` }, glyph(bad ? 'bad' : 'ok'),
          h('span', {}, t == null ? 'Δεν έχει στείλει ακόμη καμία μέτρηση' : `${bad ? 'Δεν στέλνει μετρήσεις' : 'Λειτουργεί'}. Τελευταία μέτρηση: πριν από ${span(Math.max(0, now() - t))}`)));
    }), h('p', {}, `Οι αισθητήρες διαβάζονται κάθε ${span(interval())}.`)));
  }

  const THEMES = [['day', 'Ημέρα', 'sun'], ['night', 'Νύχτα', 'moon'], ['gb', 'Ρετρό', 'pad']];
  const MOTIONS = [['full', 'Πλήρης'], ['calm', 'Μειωμένη'], ['off', 'Καμία']];
  function setTheme(t, keep = true) {
    document.documentElement.dataset.theme = t;
    if (keep) save({ theme: t });
    Scene.setTheme(t);
    const i = THEMES.findIndex(x => x[0] === t), next = THEMES[(i + 1) % THEMES.length];
    $('theme').firstElementChild.className = `gl g-${THEMES[i][2]}`;
    $('theme').title = `Εμφάνιση: ${THEMES[i][1]}. Πάτησε για αλλαγή σε: ${next[1]}`;
    $('theme').setAttribute('aria-label', $('theme').title);
    $('theme').onclick = () => setTheme(next[0]);
    renderChoices();
    renderSparks();
    Object.values(charts).forEach(c => c.chart.render());
  }
  function setMotion(m, keep = true) { if (keep) save({ motion: m }); Scene.setMotion(m); renderChoices(m); }
  let motionNow = 'full';
  function renderChoices(m) {
    if (m) motionNow = m;
    if (PUBLIC) return;
    const fill = (id, options, current, pick) => $(id).replaceChildren($(id).querySelector('legend'),
      ...options.map(([v, label, g]) => h('button', { class: 'btn', type: 'button', 'aria-pressed': String(v === current), onclick: () => pick(v) }, g && glyph(g), label)));
    fill('set-theme', THEMES, document.documentElement.dataset.theme, setTheme);
    fill('set-motion', MOTIONS, motionNow, setMotion);
  }

  const LIMIT_ROWS = [['co2', CO2, 'ppm'], ['temperature', () => ['Θερμοκρασία'], '°C'], ['humidity', () => ['Υγρασία αέρα'], '%'], ['light', () => ['Φως'], 'ώρες το 24ωρο'], ['soil', () => ['Υγρασία εδάφους'], '%']];
  /** Ο πίνακας με τα πεδία των ορίων. Τον χρησιμοποιεί και η Διαχείριση. */
  function limitsTable(limits) {
    const field = (k, set, i, label) => h('input', { type: 'number', step: 'any', name: `${k}.${set}.${i}`, value: limits[k][set][i], 'aria-label': label });
    return h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Μέγεθος', 'Ιδανικό από', 'Ιδανικό έως', 'Ανεκτό από', 'Ανεκτό έως'].map(t => h('th', {}, t)))),
      h('tbody', {}, LIMIT_ROWS.map(([k, name, unit]) => h('tr', {}, h('td', {}, name(), ` (${unit})`),
        [['good', 0, 'ιδανικό από'], ['good', 1, 'ιδανικό έως'], ['ok', 0, 'ανεκτό από'], ['ok', 1, 'ανεκτό έως']].map(([set, i, t]) => h('td', {}, field(k, set, i, `${METRICS.find(m => m.limit === k).plain}: ${t}`))))))));
  }
  function readLimits(form) {
    const limits = {};
    LIMIT_ROWS.forEach(([k]) => { limits[k] = { good: [null, null], ok: [null, null] }; });
    new FormData(form).forEach((v, name) => { const [k, set, i] = name.split('.'); limits[k][set][i] = v === '' ? null : Number(v); });
    return limits;
  }
  function renderLimits() {
    $('limits').replaceChildren(limitsTable(Object.fromEntries(LIMIT_ROWS.map(([k]) => [k, limitsOf(k)]))),
      h('div', { class: 'group' }, h('button', { class: 'btn main', type: 'submit' }, 'Αποθήκευση ορίων'),
        h('button', { class: 'btn', type: 'button', disabled: !saved.limits, onclick: () => { save({ limits: undefined }); limitsChanged('Ισχύουν ξανά τα αρχικά όρια.'); } }, 'Επαναφορά αρχικών ορίων'),
        h('span', { id: 'limits-note', role: 'status' }, 'Αν ένα πεδίο μείνει κενό, δεν ισχύει όριο από εκείνη την πλευρά.')));
  }
  function limitsChanged(note) { renderLimits(); renderAll(); sayIndex = 0; say(messages()[0]); $('limits-note').textContent = note; }
  if (!PUBLIC) $('limits').addEventListener('submit', e => { e.preventDefault(); save({ limits: readLimits(e.target) }); limitsChanged('Τα νέα όρια αποθηκεύτηκαν.'); });

  // ---------- Διαχείριση ----------

  if (!PUBLIC) Admin.init($('v-diaxeirisi'), {
    h, icon, glyph, span, time, date, parse, now, limitsTable, readLimits,
    frog: drawFrog,
    refresh: () => refresh(),
    uptime: () => bootedAt && span(Date.now() - bootedAt),
    lastReading: () => Math.max(...Object.keys(SENSOR_NAMES).map(stampOf)) || null,
    silent: () => store.latest ? Object.keys(SENSOR_NAMES).filter(isStale).map(src => SENSOR_NAMES[src]) : [],
    /** Άλλαξαν τα όρια για όλους: ισχύουν αμέσως κι εδώ, αντί για όσα είχε κρατήσει μόνο αυτή η συσκευή. */
    limitsSaved(limits) { CONFIG.limits = limits; save({ limits: undefined }); done.summary = null; limitsChanged(''); },
  });

  // ---------- Πλήρης οθόνη ----------

  function kiosk(on) {
    document.body.classList.toggle('kiosk', on);
    if (on) location.hash = '#arxiki';
    Scene.resize();
  }
  $('kiosk').addEventListener('click', () => {
    kiosk(true);
    const el = document.documentElement;
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  });
  $('kiosk-off').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); kiosk(false); });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) kiosk(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('kiosk')) kiosk(false); });

  // ---------- Σελίδες και ανανέωση ----------

  const VIEWS = ['arxiki', 'grafimata', 'fyta', 'rekor', ...(PUBLIC ? [] : ['systima', 'diaxeirisi'])];
  let page = 'arxiki', target = null;
  const done = {};   // για ποια μέτρηση έχει ήδη φορτώσει κάθε κομμάτι

  /** Τρέχει το fn μόνο αν μπήκε νέα μέτρηση από την προηγούμενη φορά. */
  function fresh(name, fn) {
    const v = version(store.latest);
    if (done[name] === v) return null;
    done[name] = v;
    return fn();
  }
  function renderAll() {
    renderScene(); renderCards(); renderFresh();
    if (page === 'fyta') renderPlants(target);
    if (page === 'systima') renderSensors();
    if (page === 'diaxeirisi') Admin.renderCards();
  }
  async function loadPage() {
    if (!store.latest) return;
    if (page === 'grafimata') {
      if (!view.shownFrom || view.failed || (!view.from && fresh('charts', () => true))) { done.charts = version(store.latest); loadCharts(); }
      fresh('heat', loadHeat);
    }
    if (page === 'arxiki') {
      fresh('day', async () => { try { store.day = await api('history?hours=24'); renderSparks(); } catch (e) { done.day = null; } });
    }
    if (page === 'arxiki' || page === 'rekor') fresh('summary', loadSummary);
    if (page === 'systima' || page === 'diaxeirisi') loadPi();
  }
  function route() {
    const [name, sub] = location.hash.slice(1).split('/');
    page = VIEWS.includes(name) ? name : 'arxiki'; target = sub || null;
    VIEWS.forEach(v => { $('v-' + v).hidden = v !== page; });
    document.querySelectorAll('.tabs a').forEach(a => a.getAttribute('href') === '#' + (page === 'diaxeirisi' ? 'systima' : page) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    renderAll(); loadPage();
    if (page === 'systima') renderLimits();
    if (page === 'diaxeirisi') Admin.show();
    const el = target && ($('chart-' + target) || $('plant-' + target));
    if (el) el.scrollIntoView({ block: 'center' }); else window.scrollTo(0, 0);
  }

  async function refresh() {
    try {
      const first = !store.latest, before = version(store.latest), was = holiday;
      store.latest = await api('latest');
      trouble('');
      tickClock();   // μόλις έγινε γνωστή η ώρα του Pi
      renderAll();
      if (first || was !== holiday || before !== version(store.latest)) { sayIndex = 0; say(messages()[0]); }
      loadPage();
    } catch (e) {
      console.error(e);
      trouble(SOURCE + ' δεν απαντά. ' + (store.latest ? 'Εμφανίζονται τα τελευταία διαθέσιμα δεδομένα και γίνεται' : PUBLIC ? 'Έλεγξε ότι έχεις σύνδεση στο internet. Γίνεται' : 'Έλεγξε ότι είναι ανοιχτό και συνδεδεμένο στο δίκτυο. Γίνεται') + ' νέα προσπάθεια κάθε λεπτό.');
      renderFresh();
    }
  }

  function tickClock() { $('clock').textContent = time(now()); }

  // ---------- Ξεκίνημα ----------

  Sprites.installIcons();
  buildCharts();
  $('heat-pick').append(...METRICS.map(m => h('button', { class: 'btn', type: 'button', 'data-k': m.k, onclick: () => { heatKey = m.k; renderHeat(); } }, m.name())));
  Scene.init($('scene'), layoutSpots);
  setTheme(document.documentElement.dataset.theme, false);
  setMotion(saved.motion || (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'full'), false);
  markPreset();
  say(messages()[0]);

  $('say-next').addEventListener('click', () => describe('frog'));
  $('presets').addEventListener('click', e => { if (e.target.dataset.h !== undefined) setPreset(+e.target.dataset.h); });
  document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => act(b.dataset.act)));
  $('ghost').addEventListener('click', () => { view.ghost = !view.ghost; $('ghost').setAttribute('aria-pressed', view.ghost); loadCharts(); });
  $('from').addEventListener('input', limitTo);
  $('custom').addEventListener('submit', e => { e.preventDefault(); setRange(+new Date($('from').value), +new Date($('to').value)); });
  window.addEventListener('hashchange', route);
  window.addEventListener('resize', renderSparks);
  document.fonts.ready.then(() => Object.values(charts).forEach(c => c.chart.render()));

  route();
  tickClock();
  refresh();
  if (new URLSearchParams(location.search).has('kiosk')) kiosk(true);

  everySecond();
  setInterval(() => { tickClock(); renderFresh(); if (document.body.classList.contains('kiosk')) describe('frog'); }, 10e3);
  setInterval(() => { if (!document.hidden) refresh(); }, 60e3);
  setInterval(() => { if (!document.hidden && page === 'systima') loadPi(); }, 10e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { tickClock(); refresh(); } });
})();
