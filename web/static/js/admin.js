'use strict';
/* Η σελίδα «Διαχείριση»: κουμπιά και ρυθμίσεις για το Pi, χωρίς τερματικό. Μιλάει με το web/admin.py.
   Δεν υπάρχει στη δημόσια έκδοση. Ό,τι κρατάει ώρα τρέχει στο Pi, και η σελίδα ρωτάει κάθε τόσο πώς πάει. */
const Admin = (() => {
  const IDLE = 30 * 6e4;        // μετά από τόση ώρα χωρίς χρήση, η σελίδα κλειδώνει
  const NOTE = 'terrarium-note';
  let root, tools, h, icon, glyph;
  let data = null;              // η απάντηση του /api/admin/status, ή null όσο η σελίδα είναι κλειδωμένη
  let job = null, update = null, busy = false, asking = null, open = null;
  let lastUse = 0, polling = 0, shown = '';
  const el = {};

  async function call(path, body) {
    let r;
    try {
      r = await fetch('/api/admin/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) { throw Object.assign(new Error('Το Raspberry Pi δεν απαντά. Έλεγξε ότι είναι ανοιχτό και στο ίδιο δίκτυο.'), { offline: true }); }
    const answer = await r.json().catch(() => null);
    if (r.ok) return answer;
    const error = new Error((answer && answer.error) || 'Το Raspberry Pi απάντησε με σφάλμα.');
    if (r.status === 401) { showLock(error.message); error.locked = true; }
    throw error;
  }

  // ---------- Κείμενα ----------

  /** Το «₂» δεν υπάρχει στη γραμματοσειρά, οπότε το CO₂ γράφεται με δείκτη. */
  const rich = text => text.split('CO₂').flatMap((part, i) => i ? [h('span', {}, 'CO', h('sub', {}, '2')), part] : [part]);
  const now = () => data.now * 1000 + (Date.now() - data.at);
  function when(t) {
    const day = x => new Date(x).toDateString();
    return (day(t) === day(now()) ? 'σήμερα' : day(t) === day(now() - 864e5) ? 'χθες' : tools.date(t)) + ', ' + tools.time(t);
  }

  const JOBS = {
    read: ['Γίνεται μέτρηση…', 'Διαβάζω τους αισθητήρες. Χρειάζεται λίγη ώρα.', 'Η μέτρηση έγινε', 'Η μέτρηση είχε πρόβλημα'],
    backup: ['Γράφεται το αντίγραφο…', 'Μη βγάλεις το USB ώσπου να τελειώσει.', 'Το αντίγραφο είναι έτοιμο', 'Δεν έγινε αντίγραφο'],
    usb: ['Ψάχνω για USB…', 'Χρειάζεται λίγα δευτερόλεπτα.', 'Επιλογή USB', 'Η αναζήτηση δεν έγινε'],
    use_usb: ['Γράφεται το πρώτο αντίγραφο…', 'Μη βγάλεις το USB ώσπου να τελειώσει.', 'Το USB είναι έτοιμο', 'Δεν έγινε αντίγραφο'],
    stop_backups: ['Σταματούν τα αντίγραφα…', '', 'Τα αντίγραφα σταμάτησαν', 'Δεν άλλαξε τίποτα'],
    find_copies: ['Ψάχνω για αντίγραφα…', 'Κοιτάζω αν υπάρχουν στα USB που είναι συνδεδεμένα στο Pi.', 'Επαναφορά από USB', 'Η αναζήτηση δεν έγινε'],
    restore: ['Γίνεται επαναφορά…', 'Μη βγάλεις το USB ώσπου να τελειώσει.', 'Η επαναφορά έγινε', 'Δεν έγινε επαναφορά'],
    check_update: ['Γίνεται έλεγχος…', 'Κοιτάζω αν υπάρχει νέα έκδοση στο GitHub.', '', 'Ο έλεγχος δεν έγινε'],
    update: ['Γίνεται ενημέρωση…', 'Μπορεί να κρατήσει μερικά λεπτά. Το site θα σταματήσει για λίγο και θα ανοίξει ξανά μόνο του.', 'Η ενημέρωση έγινε', 'Η ενημέρωση δεν έγινε'],
    calibrate: ['Γίνεται βαθμονόμηση…', 'Ακολούθησε τα βήματα πιο κάτω. Ώσπου να τελειώσει, οι αυτόματες μετρήσεις παραλείπονται.', 'Η βαθμονόμηση τελείωσε', 'Η βαθμονόμηση δεν έγινε'],
  };
  const KINDS = { read: 'Μέτρηση', backup: 'Αντίγραφο', update: 'Ενημέρωση', admin: 'Διαχείριση' };

  /** Τι λέει ο βάτραχος όταν δεν γίνεται κάτι: αν λειτουργούν όλα, ή τι χρειάζεται προσοχή. */
  function overall() {
    const last = kind => [...data.events].reverse().find(e => e.kind === kind) || { ok: true };
    const silent = tools.silent(), b = data.backup;
    if (silent.length > 2) return ['Δεν έρχονται μετρήσεις', 'Κανένας αισθητήρας δεν έχει στείλει πρόσφατη μέτρηση. Πάτησε «Μέτρηση τώρα» για να δεις αν απαντούν.', true];
    if (silent.length === 2) return ['Δύο αισθητήρες δεν απαντούν', `Δεν έρχονται μετρήσεις από τους αισθητήρες ${silent.join(' και ')}. Έλεγξε τα καλώδιά τους και πάτησε «Μέτρηση τώρα».`, true];
    if (silent.length) return ['Ένας αισθητήρας δεν απαντά', `Δεν έρχονται μετρήσεις από τον αισθητήρα ${silent[0]}. Έλεγξε τα καλώδιά του και πάτησε «Μέτρηση τώρα».`, true];
    if (!b) return ['Δεν κρατιούνται αντίγραφα', 'Οι μετρήσεις γίνονται κανονικά, αλλά αν χαλάσει η κάρτα SD θα χαθούν. Σύνδεσε ένα USB στο Pi και πάτησε «Επιλογή USB».', true];
    if (b.error) return ['Τα αντίγραφα έχουν πρόβλημα', b.error, true];
    if (!b.connected) return ['Λείπει το USB', 'Το USB για τα αντίγραφα δεν είναι συνδεδεμένο στο Pi. Σύνδεσέ το ή διάλεξε άλλο.', true];
    if (!last('backup').ok) return ['Το τελευταίο αντίγραφο δεν έγινε', `Αντίγραφο: ${last('backup').text}. Πάτησε «Αντίγραφο τώρα» για νέα προσπάθεια.`.replace('..', '.'), true];
    if (!last('update').ok) return ['Η τελευταία ενημέρωση δεν έγινε', `Ενημέρωση: ${last('update').text}.`, true];
    if (!last('read').ok) return ['Η τελευταία μέτρηση είχε πρόβλημα', `Μέτρηση: ${last('read').text}.`, true];
    return ['Όλα λειτουργούν', `Οι μετρήσεις και τα αντίγραφα γίνονται κανονικά${data.auto_update ? ', και το Pi ενημερώνεται μόνο του κάθε νύχτα' : ''}. Δεν χρειάζεται να κάνεις κάτι.`];
  }
  function say(title, text, worry) {
    tools.frog(el.frog, worry);
    el.title.replaceChildren(...rich(title));
    el.text.replaceChildren(...rich(text));
  }

  // ---------- Κλειδωμένη σελίδα ----------

  function gate(...content) {
    data = null; job = null; polling++;
    root.replaceChildren(h('div', { class: 'panel gate' }, icon('lock'), h('h2', {}, 'Διαχείριση'), ...content));
  }
  function showLock(note) {
    const input = h('input', { type: 'password', id: 'code', autocomplete: 'off', required: true });
    const error = h('p', { class: 'gate-note', role: 'alert' }, note || '');
    const button = h('button', { class: 'btn main', type: 'submit' }, 'Είσοδος');
    gate(h('p', {}, 'Γράψε τον κωδικό της Διαχείρισης. Οι υπόλοιπες σελίδες ανοίγουν χωρίς κωδικό.'),
      h('form', {
        class: 'group', onsubmit: async e => {
          e.preventDefault();
          button.disabled = true;
          try { await call('login', { code: input.value.trim() }); await load(); }
          catch (err) { error.textContent = err.message; button.disabled = false; input.select(); }
        },
      }, h('label', { for: 'code' }, 'Κωδικός'), input, button),
      error);
    input.focus({ preventScroll: true });
  }
  const showNoCode = () => gate(
    h('p', {}, 'Δεν έχει οριστεί κωδικός, οπότε η σελίδα είναι κλειστή. Όρισε έναν μία φορά, από το τερματικό του Pi:'),
    h('p', {}, h('code', {}, 'cd ~/terrarium-monitor && .venv/bin/python scripts/set_code.py')),
    h('button', { class: 'btn', type: 'button', onclick: show }, 'Νέος έλεγχος'));
  async function lock() {
    try { await call('logout', {}); showLock(); } catch (e) { if (!e.locked) say('Η σελίδα δεν κλείδωσε', e.message, true); }
  }

  // ---------- Φόρτωση και εργασίες ----------

  /** Ανοίγει τη σελίδα. Το καλεί το app.js κάθε φορά που επιλέγεται. */
  async function show() {
    if (data) return void refresh().catch(() => {});
    root.replaceChildren(h('p', { class: 'info' }, 'Φόρτωση…'));
    try {
      const state = await call('state');
      if (!state.code) showNoCode();
      else if (!state.open) showLock();
      else await load();
    } catch (e) { if (!e.locked) gate(h('p', {}, e.message), h('button', { class: 'btn', type: 'button', onclick: show }, 'Νέα προσπάθεια')); }
  }
  async function refresh() {
    data = { ...await call('status'), at: Date.now() };
    render();
  }
  async function load() {
    data = { ...await call('status'), at: Date.now() };
    lastUse = Date.now();
    open = asking = null; busy = false; job = data.job;
    build();
    let note = null;
    try { note = JSON.parse(sessionStorage.getItem(NOTE)); sessionStorage.removeItem(NOTE); } catch (e) { /* χωρίς αποθήκευση */ }
    say(...(note || overall()));
    if (job && job.state === 'running') { if (job.do === 'calibrate') toggle('calibrate'); follow(); }
  }

  const running = () => busy || !!(job && job.state === 'running');
  async function start(what, details) {
    asking = null; busy = true; render();
    try { job = await call('run', { do: what, ...details }); }
    catch (e) { busy = false; if (!e.locked) { say(JOBS[what][3], e.message, true); render(); } return; }
    busy = false;
    follow();
  }

  /** Ρωτάει το Pi πώς πάει η εργασία, ώσπου να τελειώσει. */
  async function follow() {
    const mine = ++polling, what = job.do, started = Date.now();
    say(JOBS[what][0], JOBS[what][1]);
    render();
    while (mine === polling) {
      await new Promise(done => setTimeout(done, what === 'calibrate' ? 1500 : 1000));
      if (mine !== polling) return;
      let next;
      try { next = await call('job'); }
      catch (e) {
        if (e.locked) return;
        // Στην ενημέρωση το site σταματάει για λίγο. Στις άλλες εργασίες μπορεί να χάθηκε το δίκτυο.
        if (Date.now() - started > 10 * 6e4) { job = null; say('Το Raspberry Pi δεν απαντά', e.message, true); render(); return; }
        continue;
      }
      if (what === 'update' && (!next || next.id !== job.id)) return updated();
      if (!next) { job = null; say('Η εργασία διακόπηκε', 'Το site ξεκίνησε ξανά πριν τελειώσει. Δοκίμασε ξανά.', true); render(); return; }
      job = next;
      if (job.state !== 'running') return finish();
      if (what === 'calibrate') renderDetail();
    }
  }
  async function finish() {
    const [, , done, failed] = JOBS[job.do], result = job;
    if (result.do === 'restore' && result.state === 'done') return reload([done, result.text]);      // άλλαξαν όλα τα γραφήματα και ίσως τα όρια
    let title = result.state === 'done' ? done : failed, text = result.text, worry = result.state !== 'done';
    if (result.do === 'check_update' && !worry) {
      update = result.data;
      worry = !!update.blocked;
      [title, text] = !update.new ? ['Έχεις την τελευταία έκδοση', 'Δεν χρειάζεται να κάνεις κάτι.']
        : ['Υπάρχει νέα έκδοση', update.blocked ? `${update.blocked} Δες την «Αντιμετώπιση προβλημάτων» στην τεκμηρίωση.` : `Η νεότερη αλλαγή είναι από τις ${tools.date(update.date * 1000)}. Πάτησε «Εγκατάσταση» για να μπει στο Pi. Οι μετρήσεις δεν πειράζονται.`];
    }
    if (result.do === 'usb' && !worry) { open = 'usb'; text = result.data.usable.length ? 'Διάλεξε πιο κάτω σε ποιο USB θα γράφονται τα αντίγραφα.' : 'Δεν βρέθηκε USB για αντίγραφα.'; }
    if (result.do === 'find_copies' && !worry) { open = 'restore'; text = result.data.usable.length ? 'Διάλεξε πιο κάτω από ποιο USB θα γίνει.' : 'Δεν βρέθηκε USB με αντίγραφα του terrarium.'; }
    if (result.do === 'use_usb' && !worry) open = null;
    if (result.do === 'update') update = null;
    try { await refresh(); } catch (e) { if (e.locked) return; }
    say(title, text, worry);
    tools.refresh();
    if (['usb', 'find_copies'].includes(result.do) && !worry) scrollToDetail();
  }
  /** Μετά την ενημέρωση το site ξεκίνησε ξανά: η σελίδα φορτώνει τη νέα έκδοση. */
  async function updated() {
    let note = ['Η ενημέρωση έγινε', 'Το site ξεκίνησε ξανά με τη νέα έκδοση.'];
    try {
      const last = [...(await call('status')).events].reverse().find(e => e.kind === 'update');
      if (last && !last.ok) note = [JOBS.update[3], `Ενημέρωση: ${last.text}.`, true];
    } catch (e) { if (e.locked) return; }
    reload(note);
  }
  /** Φορτώνει ξανά το site και μετά ο βάτραχος λέει το note. */
  function reload(note) {
    try { sessionStorage.setItem(NOTE, JSON.stringify(note)); } catch (e) { /* χωρίς αποθήκευση */ }
    location.reload();
  }

  async function set(change, title, text) {
    busy = true; render();
    let saved = null;
    try { saved = await call('settings', change); await refresh(); say(title, text); }
    catch (e) { if (e.locked) return null; say('Δεν αποθηκεύτηκε', e.message, true); saved = null; }
    busy = false; render();
    return saved;
  }

  async function power(what) {
    asking = null; busy = true; render();
    try { await call('power', { do: what }); }
    catch (e) { busy = false; if (!e.locked) { say('Δεν έγινε', e.message, true); render(); } return; }
    if (what === 'poweroff') return say('Το Pi σβήνει', 'Περίμενε ένα λεπτό πριν βγάλεις το καλώδιο ρεύματος. Για να ανοίξει ξανά, σύνδεσε πάλι το καλώδιο.');
    say('Το Pi ξεκινάει ξανά…', 'Χρειάζεται ένα με δύο λεπτά. Μην κλείσεις αυτή τη σελίδα.');
    const started = Date.now();
    while (Date.now() - started < 5 * 6e4) {
      await new Promise(done => setTimeout(done, 4000));
      try {
        const pi = await (await fetch('/api/pi')).json();
        if (pi.uptime_s * 1000 < Date.now() - started) { await load(); tools.refresh(); return say('Το Pi άνοιξε ξανά', 'Η επανεκκίνηση τελείωσε και οι μετρήσεις συνεχίζονται.'); }
      } catch (e) { if (e.locked) return; }
    }
    busy = false; render();
    say('Το Pi δεν απαντά ακόμη', 'Πέρασαν 5 λεπτά. Έλεγξε ότι έχει ρεύμα και ότι είναι στο δίκτυο.', true);
  }

  // ---------- Κάρτες, ρυθμίσεις και ιστορικό ----------

  const button = (label, onclick, props = {}) => h('button', { class: 'btn' + (props.main ? ' main' : ''), type: 'button', disabled: running(), onclick, 'aria-pressed': props.pressed, 'aria-expanded': props.expanded }, label);

  function build() {
    el.frog = h('canvas', { class: 'frog', width: 18, height: 15, 'aria-hidden': 'true' });
    el.title = h('b', { class: 'say-title' });
    el.text = h('p', {});
    for (const part of ['cards', 'detail', 'settings', 'events']) el[part] = h('div');
    el.say = h('div', { class: 'panel dialog admin-say', 'aria-live': 'polite' }, h('div', { class: 'speaker' }, el.frog, h('b', {}, 'Δημήτρης')), h('div', { class: 'dialog-text' }, el.title, el.text));
    el.cards.className = 'tasks';
    el.detail.className = 'panel box';
    el.events.className = 'events';
    shown = '';
    root.replaceChildren(
      h('div', { class: 'admin-head' }, h('h2', {}, 'Διαχείριση'), h('button', { class: 'btn', type: 'button', onclick: lock }, glyph('lock'), 'Κλείδωμα')),
      el.say, el.cards, el.detail,
      h('div', { class: 'cols' }, h('div', { class: 'panel box' }, h('h2', {}, 'Ρυθμίσεις'), el.settings), h('div', { class: 'panel box' }, h('h2', {}, 'Τι έγινε πρόσφατα'), el.events)));
    render();
  }

  function render() {
    if (!data) return;
    renderCards(); renderDetail();
    const row = (label, ...controls) => h('div', { class: 'option' }, h('b', {}, label), h('div', { class: 'group', role: 'group', 'aria-label': label }, ...controls));
    const more = (label, name) => button(open === name ? 'Κλείσιμο' : label, () => toggle(name), { expanded: String(open === name) });
    const every = [10, 15, 30];
    el.settings.replaceChildren(
      row('Μέτρηση κάθε', !every.includes(data.interval) && h('span', {}, data.interval ? `${data.interval} λεπτά` : 'άλλο διάστημα'),
        ...every.map(n => button(`${n} λεπτά`, () => data.interval !== n && set({ interval: n }, 'Η ρύθμιση αποθηκεύτηκε', `Από εδώ και πέρα γίνεται μέτρηση κάθε ${n} λεπτά.`), { pressed: String(data.interval === n) }))),
      row('Αυτόματη ενημέρωση κάθε νύχτα', ...[true, false].map(on => button(on ? 'Ναι' : 'Όχι', () => data.auto_update !== on && set({ auto_update: on }, 'Η ρύθμιση αποθηκεύτηκε',
        on ? 'Το Pi θα παίρνει μόνο του τις νέες εκδόσεις, κάθε νύχτα γύρω στις 04:00.' : 'Το Pi θα ενημερώνεται μόνο όταν το ζητάς από εδώ.'), { pressed: String(data.auto_update === on) }))),
      row('Όρια των μετρήσεων, για όλους', more('Αλλαγή', 'limits')),
      row('Κλειδί ThingSpeak', more(data.key ? 'Αλλαγή' : 'Προσθήκη', 'key')),
      row('Βαθμονόμηση αισθητήρων', more('Βήμα-βήμα', 'calibrate')),
      row('Παλιές μετρήσεις από USB', button(open === 'restore' ? 'Κλείσιμο' : 'Επαναφορά', () => open === 'restore' ? toggle('restore') : start('find_copies'), { expanded: String(open === 'restore') })));

    el.events.replaceChildren(data.events.length
      ? h('ul', {}, [...data.events].reverse().map(e => h('li', { class: e.ok ? null : 's-bad' }, h('span', {}, when(e.at * 1000)), h('span', {}, ...rich(`${KINDS[e.kind]}: ${e.text}`)))))
      : h('p', {}, 'Δεν έχει γίνει κάτι από την τελευταία εκκίνηση του Pi.'));
  }

  function renderCards() {
    const b = data.backup, last = tools.lastReading(), pi = tools.uptime();
    const card = (ic, name, text, ...buttons) => h('div', { class: 'panel task' }, h('h3', {}, icon(ic), name), h('p', {}, text), h('div', { class: 'group' }, ...buttons));
    const confirm = { reboot: 'Να γίνει επανεκκίνηση;', poweroff: 'Να σβήσει το Pi;' };
    const ask = (what, title, text) => () => { asking = what; say(title, text); render(); };
    el.cards.replaceChildren(
      card('co2', 'Μέτρηση', last ? `Τελευταία: πριν από ${tools.span(Math.max(0, tools.now() - last))}` : 'Δεν υπάρχει ακόμη μέτρηση',
        button('Μέτρηση τώρα', () => start('read'), { main: true })),
      card('shield', 'Αντίγραφο σε USB', !b ? 'Δεν έχει επιλεγεί USB' : b.last ? `Τελευταίο: ${when(tools.parse(b.last))}` : 'Χρειάζεται νέα επιλογή USB',
        b && !b.error && button('Αντίγραφο τώρα', () => start('backup'), { main: true }),
        button(!b || b.error ? 'Επιλογή USB' : 'USB', () => open === 'usb' ? toggle('usb') : start('usb'), { main: !b || !!b.error, expanded: String(open === 'usb') })),
      card('star', 'Ενημέρωση', update && update.new ? 'Υπάρχει νέα έκδοση' : data.checked ? `Έλεγχος: ${when(data.checked * 1000)}` : 'Δεν έχει γίνει έλεγχος',
        update && update.new && !update.blocked ? button('Εγκατάσταση', () => start('update'), { main: true }) : button('Έλεγχος τώρα', () => start('check_update'), { main: true })),
      card('chip', 'Raspberry Pi', confirm[asking] || (pi ? `Ανοιχτό εδώ και ${pi}` : 'Σε λειτουργία'),
        ...(asking ? [button('Ναι', () => power(asking), { main: true }), button('Άκυρο', () => { asking = null; say(...overall()); render(); })]
          : [button('Επανεκκίνηση', ask('reboot', 'Επανεκκίνηση του Pi', 'Το site θα σταματήσει για ένα με δύο λεπτά και θα ανοίξει ξανά μόνο του.')),
            button('Σβήσιμο', ask('poweroff', 'Σβήσιμο του Pi', 'Οι μετρήσεις θα σταματήσουν. Για να ανοίξει ξανά, πρέπει να βγάλεις και να βάλεις το καλώδιο ρεύματος.'))])));
  }

  // ---------- Το πλαίσιο που ανοίγει για USB, όρια, κλειδί και βαθμονόμηση ----------

  const HINTS = {
    usb: ['USB για τα αντίγραφα', 'Διάλεξε σε ποιο USB θα γράφονται.'],
    limits: ['Όρια των μετρήσεων', 'Άλλαξε ό,τι χρειάζεται και πάτησε «Αποθήκευση για όλους».'],
    key: ['Κλειδί ThingSpeak', 'Με αυτό το Pi στέλνει τις μετρήσεις στο κανάλι.'],
    calibrate: ['Βαθμονόμηση αισθητήρων', 'Διάλεξε αισθητήρα και θα σε καθοδηγήσω βήμα-βήμα.'],
  };
  function toggle(name) {
    open = open === name ? null : name;
    asking = null;
    say(...(open ? HINTS[name] : overall()));
    render();
    if (open) scrollToDetail();
  }
  /** Φέρνει το πλαίσιο ακριβώς κάτω από τον βάτραχο, που μένει στο πάνω μέρος της οθόνης. */
  function scrollToDetail() {
    el.detail.style.scrollMarginTop = `${parseInt(getComputedStyle(el.say).top) + el.say.offsetHeight + 20}px`;
    el.detail.scrollIntoView();
  }
  /** Κλείνει το πλαίσιο χωρίς να αλλάξει αυτό που λέει ο βάτραχος. */
  function shut() { open = null; render(); }
  function renderDetail() {
    // Ξαναφτιάχνεται μόνο όταν αλλάξει κάτι, ώστε να μη σβήνεται ό,τι γράφει εκείνη την ώρα ο χρήστης
    const calibrating = open === 'calibrate' && job && job.do === 'calibrate' && job.state === 'running';
    const key = JSON.stringify([open, calibrating && job, open === 'usb' && [job, data.backup], open === 'restore' && job, open === 'limits' && data.limits, open === 'key' && data.key]);
    if (key !== shown) {
      shown = key;
      el.detail.hidden = !open;
      el.detail.replaceChildren(...(open ? DETAILS[open]() : []));
    }
    if (!calibrating) el.detail.querySelectorAll('button').forEach(b => { b.disabled = running(); });
  }

  const DETAILS = {
    usb() {
      const list = job && job.do === 'usb' && job.state === 'done' ? job.data : { usable: [], unusable: [] }, b = data.backup;
      return [h('h2', {}, 'USB για τα αντίγραφα'),
        h('p', {}, 'Κάθε νύχτα αντιγράφονται στο USB η βάση, οι ρυθμίσεις και το κλειδί του ThingSpeak, στον φάκελο terrarium-backup. Τα υπόλοιπα αρχεία του USB δεν πειράζονται. Το κλειδί δεν είναι κρυπτογραφημένο, οπότε φύλαξε το USB σε ασφαλές μέρος.'),
        b && b.name && !b.connected && h('p', {}, h('b', {}, 'Έχει επιλεγεί: '), `${b.name}, αλλά δεν είναι συνδεδεμένο.`),
        ...list.usable.map(usb => h('div', { class: 'option' }, h('b', {}, usb.name),
          b && b.uuid === usb.uuid ? h('span', {}, 'Χρησιμοποιείται') : button('Επιλογή', () => start('use_usb', { uuid: usb.uuid }), { main: true }))),
        ...list.unusable.map(name => h('p', {}, `${name}: δεν αναγνωρίζεται η διαμόρφωσή του. Αν το σύνδεσες μόλις τώρα, κάνε νέα αναζήτηση. Αλλιώς χρειάζεται format ως FAT32 ή exFAT σε υπολογιστή, που σβήνει όλα τα αρχεία του.`)),
        !list.usable.length && h('p', {}, 'Σύνδεσε ένα USB στο Raspberry Pi και κάνε νέα αναζήτηση.'),
        h('div', { class: 'group' }, button('Νέα αναζήτηση', () => start('usb')), b && button('Διακοπή αντιγράφων', () => start('stop_backups')), button('Κλείσιμο', () => toggle('usb')))].filter(Boolean);
    },
    restore() {
      const list = job && job.do === 'find_copies' && job.state === 'done' ? job.data : { usable: [], unusable: [] };
      return [h('h2', {}, 'Επαναφορά από USB'),
        h('p', {}, 'Χρειάζεται μετά από νέα εγκατάσταση, π.χ. αν χάλασε η κάρτα SD. Οι μετρήσεις του USB προστίθενται σε όσες υπάρχουν στο Pi και δεν σβήνεται καμία. Η βαθμονόμηση, τα όρια και το κλειδί του ThingSpeak επανέρχονται μόνο αν λείπουν από το Pi.'),
        ...list.usable.map(usb => h('div', { class: 'option' }, h('div', {}, h('b', {}, usb.name), h('small', {}, `Τελευταίο αντίγραφο: ${when(tools.parse(usb.latest))}`)),
          button('Επαναφορά', () => start('restore', { uuid: usb.uuid }), { main: true }))),
        ...list.unusable.map(name => h('p', {}, `${name}: δεν αναγνωρίζεται η διαμόρφωσή του. Αν το σύνδεσες μόλις τώρα, κάνε νέα αναζήτηση. Αλλιώς δοκίμασέ το σε υπολογιστή. Μην κάνεις format, γιατί σβήνει όλα τα αρχεία του.`)),
        !list.usable.length && !running() && h('p', {}, 'Σύνδεσε στο Raspberry Pi το USB με τα αντίγραφα και κάνε νέα αναζήτηση.'),
        h('div', { class: 'group' }, button('Νέα αναζήτηση', () => start('find_copies')), button('Κλείσιμο', () => toggle('restore')))].filter(Boolean);
    },
    limits() {
      const form = h('form', {
        class: 'limits', onsubmit: async e => {
          e.preventDefault();
          const saved = await set({ limits: tools.readLimits(form) }, 'Τα νέα όρια αποθηκεύτηκαν', 'Ισχύουν για όλους τους επισκέπτες μόλις ανοίξουν ξανά το site.');
          if (saved) tools.limitsSaved(saved.limits);
        },
      }, tools.limitsTable(data.limits), h('div', { class: 'group' },
        h('button', { class: 'btn main', type: 'submit' }, 'Αποθήκευση για όλους'),
        data.own_limits && button('Επαναφορά αρχικών ορίων', async () => {
          const saved = await set({ limits: null }, 'Ισχύουν ξανά τα αρχικά όρια', 'Είναι οι τιμές που γράφει το αρχείο web/config.py.');
          if (saved) tools.limitsSaved(saved.limits);
        }), button('Κλείσιμο', () => toggle('limits'))));
      return [h('h2', {}, 'Όρια των μετρήσεων'),
        h('p', {}, 'Μέσα στα ιδανικά όρια η ένδειξη είναι πράσινη, μέσα στα ανεκτά κίτρινη και έξω από αυτά κόκκινη. Αν ένα πεδίο μείνει κενό, δεν ισχύει όριο από εκείνη την πλευρά. Με τα νέα όρια υπολογίζονται ξανά και οι ημέρες χωρίς προβλήματα.'), form,
        h('p', { class: 'note' }, 'Τα όρια στο δημόσιο site και στους δείκτες του ThingSpeak δεν αλλάζουν από εδώ.')];
    },
    key() {
      const input = h('input', { id: 'key', type: 'text', autocomplete: 'off', spellcheck: 'false', required: true, maxlength: 40 });
      return [h('h2', {}, 'Κλειδί ThingSpeak'),
        h('p', {}, data.key ? 'Υπάρχει ήδη κλειδί και δεν εμφανίζεται ποτέ εδώ. Αν γράψεις νέο, το παλιό αντικαθίσταται.' : 'Χωρίς κλειδί, οι μετρήσεις μένουν μόνο στο Pi και δεν φτάνουν στο δημόσιο site.'),
        h('p', {}, 'Το κλειδί είναι το Write API Key. Βρίσκεται στο ThingSpeak, στην καρτέλα API Keys του καναλιού.'),
        h('form', { class: 'group', onsubmit: async e => { e.preventDefault(); if (await set({ key: input.value }, 'Το κλειδί αποθηκεύτηκε', 'Θα χρησιμοποιηθεί στην επόμενη μέτρηση. Αν δεν είναι σωστό, θα το δεις στο «Τι έγινε πρόσφατα».')) shut(); } },
          h('label', { for: 'key' }, 'Νέο κλειδί'), input, h('button', { class: 'btn main', type: 'submit' }, 'Αποθήκευση'),
          data.key && button('Αφαίρεση κλειδιού', async () => { if (await set({ key: null }, 'Το κλειδί αφαιρέθηκε', 'Οι μετρήσεις δεν στέλνονται πια στο ThingSpeak.')) shut(); }), button('Κλείσιμο', () => toggle('key')))];
    },
    calibrate() {
      if (job && job.do === 'calibrate' && job.state === 'running') return calibrationStep();
      const done = name => data.calibrated[name] ? `Τελευταία: ${when(tools.parse(data.calibrated[name]))}` : 'Δεν έχει γίνει';
      return [h('h2', {}, 'Βαθμονόμηση αισθητήρων'),
        h('p', {}, 'Για να γίνει, πρέπει να ανοίξει το terrarium. Για το CO', h('sub', {}, '2'), ' και τη θερμοκρασία η αναμονή είναι από 5 έως 30 λεπτά. Στο μεταξύ οι αυτόματες μετρήσεις παραλείπονται, ώστε να μη γραφτούν λάθος τιμές.'),
        ...[['co2', 'CO₂', 'σε καθαρό εξωτερικό αέρα'], ['temperature', 'Θερμοκρασία', 'με ένα θερμόμετρο'], ['soil', 'Υγρασία εδάφους', 'στον αέρα και σε ένα ποτήρι νερό']].map(([name, title, how]) =>
          h('div', { class: 'option' }, h('div', {}, h('b', {}, ...rich(title)), `, ${how}`, h('small', {}, done(name))), button('Έναρξη', () => start('calibrate', { sensor: name })))),
        h('div', { class: 'group' }, button('Κλείσιμο', () => toggle('calibrate')))];
    },
  };

  /** Ένα βήμα της βαθμονόμησης: οδηγίες, αναμονή ή ερώτηση. Τα κείμενα έρχονται από το scripts/calibrate.py. */
  function calibrationStep() {
    // Οι αλλαγές γραμμής του τερματικού δεν ταιριάζουν εδώ, εκτός από τα αριθμημένα βήματα
    const flow = text => text.replace(/([^\n])\n(?=[^\n\S]*[^\s\d])/g, '$1 ').replace(/\n[^\n\S]+/g, '\n');
    const reply = (text, extra) => async () => {
      try { job = await call('answer', { id: job.id, text, ...extra }); renderDetail(); } catch (e) { if (!e.locked) say('Δεν στάλθηκε', e.message, true); }
    };
    const act = (label, onclick, main) => h('button', { class: 'btn' + (main ? ' main' : ''), type: 'button', onclick }, label);
    const q = job.question, number = h('input', { id: 'number', type: 'number', step: 'any', required: true });
    const stop = act('Διακοπή', reply('', { stop: true }));
    return [h('h2', {}, 'Βαθμονόμηση αισθητήρων'),
      h('div', { class: 'step' }, ...job.lines.map(text => h('p', {}, ...rich(flow(text)))),
        job.progress && h('p', {}, h('b', { class: 'big' }, job.progress.clock), ' ', ...rich(job.progress.progress)),
        q && q.text && h('p', {}, h('b', {}, ...rich(q.text)))),
      q && q.kind === 'number'
        ? h('form', { class: 'group', onsubmit: e => { e.preventDefault(); reply(number.value)(); } }, h('label', { for: 'number' }, 'Τιμή'), number, h('button', { class: 'btn main', type: 'submit' }, 'Συνέχεια'), stop)
        : h('div', { class: 'group' }, ...(!q ? [h('span', {}, 'Περίμενε…')] : q.kind === 'confirm' ? [act('Ναι', reply('ναι'), true), act('Όχι', reply('όχι'))] : [act('Συνέχεια', reply(''), true)]), stop)];
  }

  // ---------- Ξεκίνημα ----------

  function init(element, given) {
    root = element; tools = given; ({ h, icon, glyph } = given);
    for (const type of ['click', 'keydown']) root.addEventListener(type, () => { lastUse = Date.now(); });
    setInterval(() => { if (data && !running() && Date.now() - lastUse > IDLE) lock(); }, 30e3);
  }

  return { init, show, renderCards: () => { if (data && root.firstChild) renderCards(); } };
})();
