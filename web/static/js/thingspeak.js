'use strict';
/* Μόνο για τη δημόσια έκδοση του site, που δεν έχει server.
   Διαβάζει το δημόσιο κανάλι του ThingSpeak και απαντάει στα ίδια ερωτήματα με το web/app.py
   (latest, history, hourly, summary και CSV). Αν αλλάξει ένας υπολογισμός εκεί, πρέπει να αλλάξει και εδώ. */
const ThingSpeak = (() => {
  const CONFIG = JSON.parse(document.getElementById('config').textContent);
  const { channel, timezone } = CONFIG.thingspeak, LIMITS = CONFIG.limits;
  const PAGE = 8000;         // οι περισσότερες εγγραφές που δίνει το ThingSpeak σε κάθε αίτημα
  const FIRST = 200;         // για την πρώτη εικόνα αρκούν δύο ημέρες
  const MAX_POINTS = 500;    // μέγιστα σημεία ανά γράφημα
  const HOUR = 3600, DAY = 86400;
  const FIELDS = ['co2', 'temperature', 'humidity', 'lux', 'visible', 'infrared', 'raw', 'percentage'];   // field1 έως field8
  // αισθητήρας -> όνομα του αρχείου CSV, στήλες για τα γραφήματα, όλες οι στήλες
  const SENSORS = {
    scd30: { table: 'scd30_readings', cols: ['co2', 'temperature', 'humidity'], all: ['co2', 'temperature', 'humidity'] },
    tsl: { table: 'tsl2591_readings', cols: ['lux'], all: ['lux', 'visible', 'infrared'] },
    soil: { table: 'soil_moisture_readings', cols: ['percentage'], all: ['raw', 'percentage'] },
  };

  // ---------- Ώρα ----------
  // Όπως και στη βάση του Pi, οι ώρες είναι τοπικές και χωρίς ζώνη: «2026-01-31 18:30:00».
  // Για τις πράξεις γίνονται δευτερόλεπτα, σαν να ήταν UTC.

  const secs = ts => Date.parse(ts.replace(' ', 'T') + 'Z') / 1000;
  const stamp = s => new Date(s * 1000).toISOString().slice(0, 19).replace('T', ' ');
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  /** Η ώρα που έχει τώρα το Pi, όπου κι αν βρίσκεται ο επισκέπτης. */
  function now() {
    const p = Object.fromEntries(clock.formatToParts(new Date()).map(x => [x.type, x.value]));
    return secs(`${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`);
  }

  // ---------- Εγγραφές του καναλιού ----------

  let rows = [];          // με χρονολογική σειρά
  let complete = false;   // έχουν φορτώσει όλες, από την πρώτη ημέρα
  let queue = Promise.resolve();
  const last = () => rows.reduce((a, b) => b.id > a.id ? b : a);

  /** Μία γραμμή CSV του ThingSpeak: ώρα, αριθμός εγγραφής, field1 έως field8. */
  function parseLine(line) {
    const [time, id, ...values] = line.split(','), row = { line, id: Number(id), ts: time.slice(0, 19) };
    row.s = secs(row.ts);
    FIELDS.forEach((name, i) => { const v = values[i]; row[name] = v && Number.isFinite(Number(v)) ? Number(v) : null; });
    return row;
  }
  const parseRows = text => text.split('\n').filter(l => /^\d{4}-/.test(l)).map(parseLine).filter(r => r.id && Number.isFinite(r.s));

  async function request(params) {
    const url = `https://api.thingspeak.com/channels/${channel}/feeds.csv?` + new URLSearchParams({ timezone, ...params });
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`ThingSpeak: ${r.status}`);
    const text = await r.text();
    if (!text.startsWith('created_at')) throw new Error('ThingSpeak: άγνωστη απάντηση');
    return parseRows(text);
  }
  function add(list) {
    const known = new Set(rows.map(r => r.id)), news = list.filter(r => !known.has(r.id));
    if (news.length) rows = rows.concat(news).sort((a, b) => a.s - b.s);
    return news.length;
  }

  // Όσες εγγραφές κατέβηκαν μένουν στον browser, ώστε στην επόμενη επίσκεψη να ζητηθούν μόνο οι καινούριες.
  const STORE = 'terrarium-thingspeak', KEY = `rows-${channel}`;
  async function restore() {
    try {
      const saved = await (await caches.open(STORE)).match(KEY);
      if (saved) { rows = parseRows(await saved.text()).sort((a, b) => a.s - b.s); complete = rows.length > 0; }
    } catch (e) { /* χωρίς αποθήκευση: κατεβαίνουν όλες ξανά */ }
  }
  async function keep() {
    try { await (await caches.open(STORE)).put(KEY, new Response(rows.map(r => r.line).join('\n'))); } catch (e) { /* το ίδιο */ }
  }

  /** Φέρνει όσες εγγραφές λείπουν. Τα διαστήματα επικαλύπτονται δύο ώρες, για την αλλαγή της ώρας τον Οκτώβριο. */
  async function newer() {
    if (!rows.length) await restore();
    if (rows.length) {
      const end = last();
      if (now() - end.s < interval() - 30) return;   // δεν είναι ακόμη ώρα για την επόμενη μέτρηση
      const list = await request({ results: PAGE, start: stamp(end.s - 2 * HOUR) });
      if (list.some(r => r.id === end.id)) {
        if (add(list) && complete) await keep();
        return;
      }
      rows = []; complete = false;   // το κανάλι άδειασε ή πέρασαν πολλοί μήνες: από την αρχή
    }
    const list = await request({ results: FIRST });
    add(list);
    complete = list.length < FIRST;
    if (complete && rows.length) await keep();
  }
  /** Φορτώνει προς τα πίσω, μέχρι τη στιγμή from. */
  async function older(from) {
    if (complete || !rows.length || rows[0].s <= from) return;
    while (!complete && rows[0].s > from) {
      const list = await request({ results: PAGE, end: stamp(rows[0].s + 2 * HOUR) });
      complete = !add(list) || list.length < PAGE;
    }
    if (complete) await keep();
  }
  /** Ένα αίτημα τη φορά, ώστε να μην κατεβαίνουν δύο φορές οι ίδιες εγγραφές. */
  function load(fn) {
    const job = queue.then(fn);
    queue = job.catch(() => {});
    return job;
  }

  // ---------- Βοηθητικά ----------

  const of = key => rows.filter(r => SENSORS[key].cols.every(c => r[c] != null));
  const between = (list, a, b) => list.filter(r => r.s >= a && r.s <= b);
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
  const round = (v, dec = 0) => v == null ? null : Number(v.toFixed(dec));
  const low = list => list.reduce((a, b) => Math.min(a, b)), high = list => list.reduce((a, b) => Math.max(a, b));
  function groupBy(list, key) {
    const out = new Map();
    list.forEach(r => { const k = key(r); if (out.has(k)) out.get(k).push(r); else out.set(k, [r]); });
    return out;
  }
  const pick = (r, cols) => r ? Object.fromEntries([['timestamp', r.ts], ...cols.map(c => [c, r[c]])]) : {};
  const lit = list => mean(list.map(r => r.lux >= CONFIG.lightOnLux ? 1 : 0));   // μέρος των μετρήσεων που είχαν φως

  /** Κάθε πόσα δευτερόλεπτα γίνεται μέτρηση, από τις τελευταίες εγγραφές. */
  function interval() {
    const best = Object.keys(SENSORS).map(k => of(k).slice(-12)).reduce((a, b) => b.length > a.length ? b : a);
    const gaps = best.slice(1).map((r, i) => r.s - best[i].s).sort((a, b) => a - b), mid = gaps.length >> 1;
    return gaps.length ? Math.max(60, Math.round(gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2)) : 900;
  }

  function range(q) {
    if (q.get('from') && q.get('to')) {
      const a = secs(q.get('from')), b = secs(q.get('to'));
      return [a, b <= a ? a + 60 : b];
    }
    const hours = Number(q.get('hours') || 24), end = now();
    return [hours > 0 ? end - hours * HOUR : rows.length ? rows[0].s : end - DAY, end];
  }
  /** Από πότε χρειάζονται εγγραφές για να απαντηθεί το ερώτημα. */
  const start = q => q.get('from') ? secs(q.get('from')) : Number(q.get('hours')) > 0 ? now() - q.get('hours') * HOUR : -Infinity;

  // ---------- Απαντήσεις ----------

  function latest() {
    const out = { interval: interval(), latest: {}, hour_ago: {}, light_hours: null };
    for (const [key, { all }] of Object.entries(SENSORS)) {
      const list = of(key), end = list[list.length - 1];
      out.latest[key] = pick(end, all);
      // Η μέτρηση πριν από περίπου μία ώρα, για τα βελάκια της τάσης
      if (end) out.hour_ago[key] = pick(between(list, end.s - 3 * HOUR, end.s - 55 * 60).pop(), all);
    }
    const day = of('tsl').filter(r => r.s >= now() - DAY);
    if (day.length && day[day.length - 1].s - day[0].s >= 20 * HOUR) out.light_hours = round(lit(day) * 24, 1);
    return out;
  }

  function history(q) {
    const [a, b] = range(q), bucket = Math.max(1, Math.ceil((b - a) / MAX_POINTS)), data = {}, stats = {};
    for (const [key, { cols }] of Object.entries(SENSORS)) {
      const list = between(of(key), a, b);
      data[key] = [...groupBy(list, r => Math.floor(r.s / bucket)).values()].map(g =>
        Object.fromEntries([['timestamp', g[0].ts], ...cols.map(c => [c, round(mean(g.map(r => r[c])), 2)])]));
      stats[key] = Object.fromEntries(cols.map(c => {
        const v = list.map(r => r[c]);
        return [c, v.length ? { min: low(v), avg: round(mean(v), 2), max: high(v) } : { min: null, avg: null, max: null }];
      }));
    }
    return { range: { from: stamp(a), to: stamp(b), bucket }, data, stats };
  }

  function hourly(q) {
    const days = Number(q.get('days') || 14), today = secs(stamp(now()).slice(0, 10) + ' 00:00:00'), first = today - (days - 1) * DAY;
    const out = { days: Array.from({ length: days }, (_, i) => stamp(first + i * DAY).slice(0, 10)), data: {} };
    for (const [key, { cols }] of Object.entries(SENSORS)) {
      const hours = [...groupBy(of(key).filter(r => r.s >= first), r => r.ts.slice(0, 13))];
      cols.forEach(c => { out.data[c] = hours.map(([h, g]) => [h, round(mean(g.map(r => r[c])), 2)]); });
    }
    return out;
  }

  // ---------- Σύνοψη: ρεκόρ, επιτεύγματα, ημέρες χωρίς προβλήματα ----------

  const inside = (a, b, [lo, hi]) => a != null && b != null && (lo == null || a >= lo) && (hi == null || b <= hi);

  /** Μία γραμμή ανά ημέρα: πόσες μετρήσεις, ελάχιστα, μέγιστα και πόσες ήταν έξω από τα ανεκτά όρια. */
  function daily(list, cols) {
    return [...groupBy(list, r => r.ts.slice(0, 10))].map(([day, g]) => {
      const out = { day, n: g.length, first: g[0].s, last: g[g.length - 1].s };
      cols.forEach(c => {
        const v = g.map(r => r[c]), [lo, hi] = c === 'lux' ? [null, null] : LIMITS[c === 'percentage' ? 'soil' : c].ok;
        const positive = c === 'co2' ? v.filter(x => x > 0) : v;
        out[c] = { min: positive.length ? low(positive) : null, max: high(v), avg: mean(v),
          low: lo == null ? 0 : v.filter(x => x < lo).length, high: hi == null ? 0 : v.filter(x => x > hi).length };
      });
      if (cols.includes('lux')) out.light = lit(g) * 24;
      return out;
    });
  }

  /** Τα προβλήματα μιας ημέρας. Μία μεμονωμένη μέτρηση έξω από τα όρια δεν μετράει, γιατί μπορεί να είναι σφάλμα του αισθητήρα. */
  function problemsOf(byKey, isToday) {
    const found = [], most = high(Object.values(byKey).map(r => r ? r.n : 0));
    for (const [key, r] of Object.entries(byKey)) {
      // Όποιος αισθητήρας έδωσε λιγότερες από τις μισές μετρήσεις, δεν λειτουργούσε σωστά
      if (most >= 4 && (r ? r.n : 0) < most / 2) found.push({ silent: key });
    }
    for (const [key, col] of [['scd30', 'co2'], ['scd30', 'temperature'], ['scd30', 'humidity'], ['soil', 'percentage']]) {
      const r = byKey[key];
      if (r && r[col].low >= 2) found.push({ metric: col, dir: -1, value: r[col].min });
      if (r && r[col].high >= 2) found.push({ metric: col, dir: 1, value: r[col].max });
    }
    // Οι ώρες φωτός κρίνονται μόνο σε ημέρες που τελείωσαν και έχουν μετρήσεις για όλο το 24ωρο
    const r = byKey.tsl, ok = LIMITS.light.ok;
    if (r && !isToday && r.last - r.first >= 20 * HOUR && !inside(r.light, r.light, ok)) {
      found.push({ metric: 'lux', value: round(r.light, 1), dir: ok[0] != null && r.light < ok[0] ? -1 : 1 });
    }
    return found;
  }

  function calmDays(days) {
    const byDay = Object.fromEntries(Object.entries(days).filter(([, list]) => list.length).map(([k, list]) => [k, new Map(list.map(r => [r.day, r]))]));
    const first = Object.fromEntries(Object.keys(byDay).map(k => [k, days[k][0].day])), log = [];   // [ημέρα, null = καμία μέτρηση ή τα προβλήματά της]
    if (Object.keys(byDay).length) {
      const today = stamp(now()).slice(0, 10);
      for (let s = secs(Object.values(first).sort()[0] + ' 00:00:00'); s <= now(); s += DAY) {
        const day = stamp(s).slice(0, 10);
        // Ένας αισθητήρας μετράει από την ημέρα που μπήκε, όχι από πριν
        const found = Object.fromEntries(Object.keys(byDay).filter(k => first[k] <= day).map(k => [k, byDay[k].get(day)]));
        log.push([day, Object.values(found).some(Boolean) ? problemsOf(found, day === today) : null]);
      }
    }
    const ended = log.length && log[log.length - 1][1] == null ? log.slice(0, -1) : log;   // λίγο μετά τα μεσάνυχτα δεν υπάρχει ακόμη μέτρηση
    let best = 0, run = 0;
    ended.forEach(([, p]) => { run = p && !p.length ? run + 1 : 0; best = Math.max(best, run); });
    return {
      current: run, best,
      days: log.slice(-35).map(([day, p]) => [day, p == null ? 'none' : p.length ? 'bad' : 'ok']),
      problems: log.filter(([, p]) => p && p.length).reverse().slice(0, 10).map(([day, what]) => ({ day, what })),
    };
  }

  /** Οι περισσότερες συνεχόμενες ημέρες που ισχύει το test. */
  function streak(list, test) {
    let best = 0, run = 0, prev = null;
    list.forEach(r => {
      const s = secs(r.day + ' 00:00:00'), good = test(r);
      run = good ? (prev != null && s - prev === DAY ? run + 1 : 1) : 0;
      prev = good ? s : null;
      best = Math.max(best, run);
    });
    return best;
  }

  function summary() {
    // raw >= 1000: ο αισθητήρας εδάφους είναι αποσυνδεδεμένος, όχι στεγνός
    const lists = { scd30: of('scd30'), tsl: of('tsl'), soil: of('soil').filter(r => r.raw < 1000) };
    const days = Object.fromEntries(Object.entries(lists).map(([k, list]) => [k, daily(list, SENSORS[k].cols)]));
    const calm = calmDays(days), records = {};
    for (const [key, { cols }] of Object.entries(SENSORS)) {
      for (const c of cols) {
        const list = c === 'co2' ? lists[key].filter(r => r.co2 > 0) : lists[key];
        const best = better => { const r = list.length ? list.reduce((a, b) => better(b[c], a[c]) ? b : a) : null; return r && { value: r[c], timestamp: r.ts }; };
        records[c] = { min: best((x, y) => x < y), max: best((x, y) => x > y) };
      }
    }
    const total = high(Object.values(lists).map(l => l.length));
    const week = high(Object.keys(SENSORS).map(k => of(k).filter(r => r.s >= now() - 7 * DAY).length));
    const soilMin = LIMITS.soil.ok[0] || 0;
    return {
      total, since: Object.values(days).filter(l => l.length).map(l => l[0].day).sort()[0] || null, records, calm,
      // επίτευγμα -> [πού βρίσκεται, στόχος]
      badges: {
        first: [Math.min(total, 1), 1], k1: [total, 1000], k10: [total, 10000],
        month: [high(Object.values(days).map(l => l.length)), 30],
        soil: [streak(days.soil, r => r.percentage.min >= soilMin), 7],
        temp: [streak(days.scd30, r => inside(r.temperature.min, r.temperature.max, LIMITS.temperature.good)), 7],
        humid: [streak(days.scd30, r => r.humidity.avg >= 70), 7],
        light: [streak(days.tsl, r => inside(r.light, r.light, LIMITS.light.good)), 7],
        uptime: [Math.min(100, Math.round(100 * week / (7 * DAY / interval()))), 95],
        calm: [calm.best, 30],
      },
    };
  }

  // ---------- Τι καλεί το app.js ----------

  /** Απαντάει σαν να ήταν ο server, π.χ. answer('history?hours=24'). */
  async function answer(path) {
    const [name, query] = path.split('?'), q = new URLSearchParams(query);
    if (name === 'latest') await load(newer);
    else await load(() => older(name === 'history' ? start(q) : name === 'hourly' ? now() - (Number(q.get('days')) + 1) * DAY : -Infinity));
    const data = { latest, history, hourly, summary }[name](q);
    return new Response(JSON.stringify(data), { headers: { 'X-Server-Time': stamp(now()) } });
  }

  /** Βάζει στον σύνδεσμο ένα αρχείο CSV με τις μετρήσεις του διαστήματος. */
  function fillCsv(a, key, query) {
    const [from, to] = range(new URLSearchParams(query)), { table, all } = SENSORS[key];
    const lines = between(of(key), from, to).map(r => [r.ts, ...all.map(c => r[c] ?? '')].join(','));
    const url = URL.createObjectURL(new Blob([['timestamp', ...all].join(',') + '\r\n' + lines.map(l => l + '\r\n').join('')], { type: 'text/csv' }));
    a.href = url; a.download = `${table}.csv`;
    setTimeout(() => URL.revokeObjectURL(url), 60e3);
  }

  return { answer, fillCsv };
})();
