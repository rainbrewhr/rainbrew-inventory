/* Scan paper: photo -> the scan-paper function reads it -> a person checks the lines -> save_scan posts them.
   Nothing touches stock before Save. Admin only for now (see TABS.scan in app.js). */
(function () {
  'use strict';
  var R = window.RB, S = R.S, V = R.views, esc = R.esc, fmt = R.fmt, $ = R.$;
  var HOUR = 36e5, MAX = 2000;
  var KINDS = {
    log: { tab: 'Release log', verb: 'Log', done: 'Release logged', about: 'Takes the items out of stock, with the name of who took them.' },
    del: { tab: 'Receipt or delivery', verb: 'Receive', done: 'Delivery received', about: 'Adds the items to stock, the same as Receive delivery.' },
    req: { tab: 'Stock request', verb: 'Request', done: 'Request sent', about: 'Sends a stock request. Stock changes when it is released.' }
  };
  var ERR = {
    no_key: 'Scanning is not set up yet: the Gemini key is missing in Supabase.',
    key: 'Google did not accept the Gemini key. Check the key saved in Supabase.',
    limit: 'Today\'s free scans are used up, or there were too many in one minute. Try again later, or type the items in.',
    busy: 'The reader did not answer. Try again in a minute, or type the items in.',
    unreadable: 'No item lines could be read. Take the photo again: flat paper, good light, the whole page in view.',
    bad_photo: 'That photo could not be used. Take it again.',
    role: 'Your role cannot scan papers.'
  };
  var UNIT = { cs: 'case', bx: 'box', pk: 'pack', pck: 'pack', pkt: 'pack', packet: 'pack', btl: 'bottle', btls: 'bottle', bot: 'bottle', bots: 'bottle', pc: 'pcs', piece: 'pcs', ea: 'pcs', pcs: 'pcs', kilo: 'kg', kgs: 'kg', kls: 'kg', kl: 'kg', gram: 'g', gm: 'g', grams: 'g', gms: 'g', sck: 'sack', sk: 'sack', gal: 'gallon', gals: 'gallon', rl: 'roll', rls: 'roll', cn: 'can', bxs: 'box', boxe: 'box' };
  var dayFmt = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
  var timeFmt = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });
  var isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' });
  var st = { kind: 'log', step: 'start' }, ref = { words: {}, packs: {}, names: [], stations: [], suppliers: [], lastCount: null };

  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function word(s) { return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
  function unitOf(s) { var u = String(s || '').toLowerCase().replace(/[^a-z]/g, ''); return UNIT[u] || UNIT[u.replace(/s$/, '')] || (u === 'pcs' ? u : u.replace(/s$/, '')); }
  function round(n) { return Math.round(Math.max(0, n || 0) * 1000) / 1000; }
  function itemOf(l) { return l.item && S.map.get(l.item); }
  function when(t) { var d = new Date(t); return (isoDay.format(d) === isoDay.format(new Date()) ? 'Today' : dayFmt.format(d)) + ', ' + timeFmt.format(d); }
  function uuid() {
    if (window.crypto.randomUUID) return window.crypto.randomUUID();
    var b = window.crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    var h = Array.from(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  /* how many of the item's own unit are in one unit as written; 0 = the person has to say */
  function perOf(l) {
    var i = itemOf(l), u = unitOf(l.unit), own = unitOf(i && i.unit);
    if (!i || !u || u === own) return 1;
    if (l.per) return l.per;
    if (u === 'kg' && own === 'g') return 1000;
    if (u === 'g' && own === 'kg') return 0.001;
    return ref.packs[l.item + '|' + u] || 0;
  }
  function base(l) { return round(l.qty * perOf(l)); }
  function asks(l) {
    var a = [];
    if (!itemOf(l) || (l.others.length && !l.okItem)) a.push('item');
    if (!(l.qty > 0) || (l.opts.length && !l.okQty)) a.push('qty');
    if (itemOf(l) && !perOf(l)) a.push('per');
    if (st.kind === 'log' && !l.who) a.push('who');
    return a;
  }

  /* ---------- photo ---------- */
  function shrink(file) {
    return new Promise(function (ok, no) {
      var im = new Image(), url = URL.createObjectURL(file);
      im.onerror = function () { URL.revokeObjectURL(url); no(new Error('That file is not a photo this phone can open.')); };
      im.onload = function () {
        var k = Math.min(1, MAX / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); ok(c);
      };
      im.src = url;
    });
  }
  async function hashOf(blob) {
    try { return Array.from(new Uint8Array(await window.crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), function (x) { return (x + 256).toString(16).slice(1); }).join(''); } catch (e) { return null; }
  }

  async function read(file, redraw) {
    var kind = st.kind, job = st = { kind: kind, step: 'busy', id: uuid(), head: {}, lines: [] };
    var live = function () { return st === job; };
    try {
      var c = await shrink(file); if (!live()) return;
      job.w = c.width; job.h = c.height; job.src = c.toDataURL('image/jpeg', 0.85); redraw();
      job.blob = await (await fetch(job.src)).blob(); job.hash = await hashOf(job.blob);
      var same = job.hash && await R.rpc('scan_twin', { p_kind: kind, p_hash: job.hash, p_head: {}, p_lines: [] }); if (!live()) return;
      if (same) { job.twin = same; job.step = 'twin'; job.unread = true; return redraw(); }
      await readPhoto(job, live);
    } catch (e) { if (live()) { job.step = 'start'; job.err = navigator.onLine === false ? 'You are offline. Reconnect, then try again.' : (e.message || String(e)); } }
    if (live()) redraw();
  }
  async function readPhoto(job, live) {
    job.step = 'busy';
    var r = await R.sb.functions.invoke('scan-paper', { body: { kind: job.kind, image: job.src.slice(job.src.indexOf(',') + 1) } });
    if (!live()) return;
    if (r.error || !r.data || r.data.error) throw new Error(ERR[r.data && r.data.error] || ERR.busy);
    take(job, r.data);
    var same = await R.rpc('scan_twin', { p_kind: job.kind, p_hash: null, p_head: job.head, p_lines: job.lines.filter(function (l) { return itemOf(l) && perOf(l) && l.qty > 0; }).map(function (l) { return { item_id: l.item, qty: base(l) }; }) });
    job.twin = same; job.step = same ? 'twin' : 'check';
  }
  function take(job, d) {
    var find = function (list, v) { var k = word(v); return k && list.filter(function (x) { return word(x) === k; })[0]; };
    job.head = { date: d.date || '', ref: d.ref || '', supplier: find(ref.suppliers, d.supplier) || String(d.supplier || '').toUpperCase(), station: find(ref.stations, d.station) || find(ref.stations, d.station + ' station') || '' };
    job.lines = d.lines.map(function (l) {
      var known = ref.words[word(l.text)], it = known && S.map.get(known), mem = !!(it && it.active);
      return { raw: l.text, qty: l.qty || 0, opts: l.opts || [], unit: l.unit || '', item: mem ? known : l.item, others: mem ? [] : l.others || [], unclear: !!(l.others || []).length, mem: mem, person: l.person || '', who: find(ref.names, l.person) || '', box: l.box };
    });
  }

  /* ---------- pick an item ---------- */
  function pick(title, start) {
    var chosen = null;
    var p = R.ui.popup({ title: title, body: '<input class="lb-q" id="sq" type="search" placeholder="Search items" autocomplete="off" aria-label="Search items"><div class="suggest spick" id="sl"></div>',
      actions: [{ label: 'Cancel', kind: 'alt', value: null }, { label: 'Choose', kind: 'hide', run: function () { return chosen; } }] });
    var m = document.body.lastElementChild, qi = $('#sq', m), li = $('#sl', m);
    function draw() {
      var ws = qi.value.trim().toLowerCase().split(/\s+/).filter(Boolean), typed = qi.value.trim();
      var hits = S.items.filter(function (i) { var n = i.name.toLowerCase(); return i.active && ws.every(function (w) { return n.indexOf(w) >= 0; }); });
      li.innerHTML = hits.slice(0, 40).map(function (i) { return '<button type="button" data-id="' + i.id + '"><span>' + esc(i.name) + '</span><span class="muted">' + fmt(i.current_stock) + ' ' + esc(i.unit || '') + '</span></button>'; }).join('') +
        (typed ? '<button type="button" data-new><span><b>Add “' + esc(typed) + '” as a new item</b></span></button>' : '');
    }
    qi.value = start || ''; draw(); if (start && !li.querySelector('[data-id]')) { qi.value = start.split(/\s+/)[0]; draw(); if (!li.querySelector('[data-id]')) { qi.value = start; draw(); } }
    qi.oninput = draw;
    li.onclick = function (e) { var b = e.target.closest('button'); if (!b) return; chosen = b.dataset.id ? S.map.get(b.dataset.id) : { add: qi.value.trim() }; $('[data-a="1"]', m).click(); };
    return p.then(function (x) { return x && x.add ? R.newProduct(x.add) : x; });
  }

  /* ---------- screens ---------- */
  function thumb(l) { return l.box && st.src ? '<canvas class="crop" data-crop="' + st.lines.indexOf(l) + '"></canvas>' : '<span class="crop">' + esc(l.raw + (l.qty ? ' ' + l.qty : '') + (l.unit ? ' ' + l.unit : '')) + '</span>'; }
  function drawCrops(box) {
    var list = box.querySelectorAll('canvas[data-crop]'); if (!list.length) return;
    var im = new Image();
    im.onload = function () {
      list.forEach(function (c) {
        var l = st.lines[+c.dataset.crop]; if (!l || !l.box) return;
        var b = l.box, py = Math.max(8, (b[2] - b[0]) * 0.25), y0 = Math.max(0, b[0] - py) / 1000 * im.height, y1 = Math.min(1000, b[2] + py) / 1000 * im.height, x0 = Math.max(0, b[1] - 15) / 1000 * im.width, x1 = Math.min(1000, b[3] + 15) / 1000 * im.width;
        c.width = Math.round(x1 - x0); c.height = Math.round(y1 - y0); c.getContext('2d').drawImage(im, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
      });
    };
    im.src = st.src;
  }
  function photoHtml(src) { return '<div class="sphoto" id="sz"><img src="' + esc(src) + '" alt="The scanned paper"></div>'; }

  function startHtml(recent) {
    return '<div class="scan2"><div><div class="seg" role="tablist">' + Object.keys(KINDS).map(function (k) { return '<button type="button" role="tab" data-k="' + k + '" class="' + (k === st.kind ? 'on' : '') + '" aria-selected="' + (k === st.kind) + '">' + KINDS[k].tab + '</button>'; }).join('') + '</div>' +
      '<p class="nnote">' + KINDS[st.kind].about + ' You check every line before it is saved.</p>' +
      (st.err ? '<p class="nnote n-out" role="alert">' + esc(st.err) + '</p>' : '') +
      '<button type="button" class="nmain" id="s-cam">Take photo</button><button type="button" class="nlink" id="s-file">Choose a photo</button>' +
      '<p class="nnote">The photo and the item list are sent to Google to be read. Cover prices, bank details and anything private first.</p>' +
      '<input type="file" id="f-cam" accept="image/*" capture="environment" hidden><input type="file" id="f-file" accept="image/*" hidden></div>' +
      '<div><h2>Saved papers</h2>' + (recent.length ? recent.map(function (r) { return '<button type="button" class="nrow" data-scan="' + r.id + '"><span class="nt">' + esc(KINDS[r.kind].tab) + '<span class="nl"><small>' + esc(when(r.created_at) + ', ' + plural(r.lines.length, 'line')) + '</small></span></span><span class="nside">' + (r.undone_at ? 'Undone' : esc(r.refs[0] + (r.refs.length > 1 ? ' +' + (r.refs.length - 1) : ''))) + '</span></button>'; }).join('') : '<p class="nnote">Papers you scan and save are listed here with their photo.</p>') + '</div></div>';
  }
  function busyHtml() { return '<div class="scan2"><div role="status"><h2>Reading the paper…</h2><p class="nnote">This can take up to a minute. Keep the app open.</p><button type="button" class="nlink" id="s-stop">Cancel</button></div><div>' + (st.src ? photoHtml(st.src) : '') + '</div></div>'; }
  function twinHtml() {
    return '<h2>This paper looks already saved</h2><p class="nnote">' + (st.unread ? 'The same photo' : 'A paper with the same items and quantities') + ' was saved ' + esc(when(st.twin.at)) + ' by ' + esc(st.twin.user || 'someone') + '. Saving it again would count it twice.</p>' +
      '<button type="button" class="nmain" id="s-old">Open the saved paper</button><button type="button" class="nlink" id="s-diff">This is a different paper</button> <button type="button" class="nlink" id="s-new">Scan another paper</button>';
  }
  function sub(l) {
    var i = itemOf(l), out = [], per = perOf(l); if (!i) return 'Read as “' + esc(l.raw) + '”';
    var u = ' ' + esc(i.unit || ''), have = Number(i.current_stock);
    if (per && per !== 1) out.push(fmt(l.qty) + ' ' + esc(unitOf(l.unit)) + ' = ' + fmt(base(l)) + u);
    var total = st.lines.reduce(function (n, x) { return n + (x.item === l.item ? base(x) : 0); }, 0);
    out.push(st.kind === 'log' && total > have ? '<span class="n-low">Only ' + fmt(have) + u + ' in the system</span>' : fmt(have) + u + (st.kind === 'log' ? ' left' : ' in stock'));
    if (l.mem) out.push('“' + esc(l.raw) + '”, remembered');
    return out.join(', ');
  }
  function askHtml(l) {
    var a = asks(l), i = itemOf(l); if (!a.length) return '';
    return '<div class="sask">' + thumb(l) + a.map(function (k) {
      if (k === 'item') {
        var c = [l.item].concat(l.others).filter(function (id, n, all) { return id && S.map.get(id) && all.indexOf(id) === n; });
        return '<div class="sq"><b>' + (c.length ? 'Which item is this?' : 'No matching item found. Which item is this?') + '</b>' + c.map(function (id) { return '<button type="button" class="btn alt" data-item="' + id + '">' + esc(S.map.get(id).name) + '</button>'; }).join('') + '<button type="button" class="nlink" data-pick>' + (c.length ? 'Another item' : 'Choose an item') + '</button></div>';
      }
      if (k === 'qty') return '<div class="sq"><b>' + (l.opts.length ? 'Is this ' + l.opts.map(fmt).join(' or ') + '?' : 'How many?') + '</b>' + l.opts.map(function (n) { return '<button type="button" class="btn alt" data-q="' + n + '">' + fmt(n) + '</button>'; }).join('') + (l.opts.length ? '' : '<span class="muted">Type the quantity above.</span>') + '</div>';
      if (k === 'per') return '<div class="sq"><b>How many ' + esc(i.unit || '') + ' in 1 ' + esc(unitOf(l.unit)) + '?</b><input class="nfield" type="number" data-ns="1" data-perin inputmode="decimal" min="0" step="any" aria-label="' + esc(i.unit || '') + ' in 1 ' + esc(unitOf(l.unit)) + '"><button type="button" class="btn alt" data-per>Use</button><button type="button" class="nlink" data-same>It is the same as 1 ' + esc(i.unit || '') + '</button></div>';
      return '<div class="sq"><b>Who took this?' + (l.person ? ' Read as “' + esc(l.person) + '”' : '') + '</b><select class="nfield" data-who aria-label="Taken by"><option value="">Choose</option>' + ref.names.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') + (l.person ? '<option value="+' + esc(l.person) + '">Add “' + esc(l.person) + '”</option>' : '') + '<option value="+">Add a name…</option></select></div>';
    }).join('') + '</div>';
  }
  function lineHtml(l, n) {
    var i = itemOf(l), nm = esc(i ? i.name : l.raw || 'Item'), a = asks(l);
    return '<div class="nrow sln' + (a.length ? ' ask' : '') + '" data-i="' + n + '"><span class="nt"><button type="button" class="snm" data-pick aria-label="Change item, ' + nm + '">' + nm + '</button><span class="nl"><small>' + small(l) + '</small></span></span>' +
      '<span class="nstep"><button type="button" data-d="-1" aria-label="Less ' + nm + '">−</button><input data-ns="1" data-qty type="number" inputmode="decimal" min="0" step="any" value="' + l.qty + '" aria-label="Quantity, ' + nm + '"><button type="button" data-d="1" aria-label="More ' + nm + '">+</button></span>' +
      '<button type="button" class="icon-btn" data-rm aria-label="Remove ' + nm + '">' + R.icon('x') + '</button>' + askHtml(l) + '</div>';
  }
  function footText() {
    var left = st.lines.filter(function (l) { return asks(l).length; }).length;
    return st.saveErr ? st.saveErr : left ? plural(left, 'line') + ' to check before saving' : st.kind === 'req' && !st.head.station ? 'Choose the station' : st.lines.length ? 'All lines checked' : 'No lines left';
  }
  function canSave() { return st.lines.length && !st.saving && !st.lines.some(function (l) { return asks(l).length; }) && (st.kind !== 'req' || st.head.station); }
  function saveText() { return st.saving ? 'Saving…' : st.sent ? 'Try again' : KINDS[st.kind].verb + ' ' + plural(st.lines.length, 'item'); }
  function countNote() {
    return st.kind !== 'req' && st.head.date && ref.lastCount && isoDay.format(new Date(ref.lastCount)) > st.head.date ? '<p class="nnote n-low">Stock was counted on ' + dayFmt.format(new Date(ref.lastCount)) + ', after this paper. Remove the items that were in that count, or they will be counted twice.</p>' : '';
  }
  function small(l) { return sub(l) + (st.kind === 'log' && l.who ? ', <button type="button" class="swho" data-chwho>' + esc(l.who) + '</button>' : ''); }
  function checkHtml() {
    var h = st.head;
    return '<div class="scan2 chk"><div><div class="row"><h2 class="grow">' + plural(st.lines.length, 'line') + '</h2><button type="button" class="nlink sph" id="s-ph">' + (st.photo ? 'Hide photo' : 'Show photo') + '</button><button type="button" class="nlink" id="s-new">Retake photo</button></div>' +
      '<div class="shead">' + (st.kind === 'del' ? '<div><label for="h-s">Supplier</label><input class="nfield" id="h-s" data-h="supplier" list="h-sl" value="' + esc(h.supplier) + '"><datalist id="h-sl">' + ref.suppliers.map(function (s) { return '<option value="' + esc(s) + '">'; }).join('') + '</datalist></div><div><label for="h-r">Receipt no.</label><input class="nfield" id="h-r" data-h="ref" value="' + esc(h.ref) + '"></div>' : '') +
      (st.kind === 'req' ? '<div><label for="h-t">Station</label><select class="nfield" id="h-t" data-h="station">' + R.opts(ref.stations, h.station, 'Choose') + '</select></div>' : '') +
      '<div><label for="h-d">Date on the paper</label><input class="nfield" id="h-d" type="date" data-h="date" value="' + esc(h.date) + '"></div></div>' +
      '<div id="s-cw">' + countNote() + '</div>' +
      '<div class="sphb' + (st.photo ? '' : ' shut') + '">' + photoHtml(st.src) + '</div>' +
      '<div id="s-li">' + st.lines.map(lineHtml).join('') + '</div><button type="button" class="nlink" id="s-add">Add a line</button>' +
      '<div class="nfoot"><p class="nnote" id="s-ft" role="status">' + esc(footText()) + '</p><button type="button" class="nmain" id="s-go"' + (canSave() ? '' : ' disabled') + '>' + saveText() + '</button></div></div>' +
      '<div class="sside">' + photoHtml(st.src) + '</div></div>';
  }
  function doneHtml() {
    var r = st.rec, k = KINDS[r.kind], fresh = !r.undone_at && Date.now() - new Date(r.created_at) < HOUR;
    return '<div class="scan2"><div><h2>' + (r.undone_at ? 'Undone: ' + k.tab.toLowerCase() : k.done) + ', ' + plural(r.lines.length, 'item') + '</h2><p class="nnote">' + esc(when(r.created_at) + ' by ' + (r.user_name || '') + '. Saved as ' + r.refs.join(', ')) + '.' + (r.kind === 'del' && r.head.supplier ? ' From ' + esc(r.head.supplier) + '.' : '') + (r.head.station && r.kind === 'req' ? ' For ' + esc(r.head.station) + '.' : '') + (r.photo ? '' : ' The photo was not kept.') + '</p>' +
      r.lines.map(function (l) { return '<div class="nrow"><span class="nt">' + esc(l.name) + '<span class="nl"><small>' + fmt(l.qty) + ' ' + esc(l.unit || '') + (l.who ? ', ' + esc(l.who) : '') + '</small></span></span>' + (r.kind === 'req' ? '' : '<span class="nside">' + fmt(l.before) + ' to <b class="' + (Number(l.after) < 0 ? 'n-low' : '') + '">' + fmt(l.after) + '</b> ' + esc(l.unit || '') + '</span>') + '</div>'; }).join('') +
      '<div style="margin-top:14px"><button type="button" class="nmain" id="s-new">Scan another paper</button>' + (fresh ? '<button type="button" class="nlink" id="s-undo">Undo</button>' : '') + '</div></div><div id="s-pic">' + (st.src ? photoHtml(st.src) : '') + '</div></div>';
  }

  V.scan = async function (box) {
    await R.loadCatalog(true);
    var res = await Promise.all([R.rpc('release_home'), R.stations(), R.suppliers(), R.q(R.sb.from('scan_words').select('word,item_id').limit(5000)), R.q(R.sb.from('scan_packs').select('item_id,unit,per').limit(5000)), papers()]);
    ref.names = res[0].names.slice(); ref.lastCount = res[0].last_count; ref.stations = res[1]; ref.suppliers = res[2].map(function (s) { return s.name; });
    ref.words = {}; res[3].forEach(function (w) { ref.words[w.word] = w.item_id; });
    ref.packs = {}; res[4].forEach(function (p) { ref.packs[p.item_id + '|' + p.unit] = Number(p.per); });
    var recent = res[5], mine = st;
    st.lines && st.lines.forEach(function (l) { if (l.who && ref.names.indexOf(l.who) < 0) ref.names.push(l.who); });
    box.className = 'npage nscan';

    function papers() { return R.q(R.sb.from('paper_scans').select('*').order('created_at', { ascending: false }).limit(15)); }
    function draw(top) {
      if (R.current() !== 'scan') return;
      ref.names.sort(function (a, b) { return a.localeCompare(b); });
      box.innerHTML = { start: function () { return startHtml(recent); }, busy: busyHtml, twin: twinHtml, check: checkHtml, done: doneHtml }[st.step]();
      drawCrops(box); if (top) window.scrollTo(0, 0);
      if (st.step === 'done' && !st.src && st.rec.photo) loadPhoto(st);
    }
    // after typing or a stepper: update in place, so the tap that ended the typing still lands on its button
    function touch(row) {
      var l = row && st.lines[+row.dataset.i];
      if (row && row.classList.contains('ask')) { var nw = document.createElement('div'); nw.innerHTML = lineHtml(l, +row.dataset.i); row.replaceWith(nw.firstChild); drawCrops(box); }
      else if (row && asks(l).length) return draw();
      else if (row) $('[data-qty]', row).value = String(l.qty);
      box.querySelectorAll('.sln').forEach(function (el) { $('small', el).innerHTML = small(st.lines[+el.dataset.i]); });
      $('#s-cw', box).innerHTML = countNote(); $('#s-ft', box).textContent = footText();
      var go = $('#s-go', box); go.disabled = !canSave(); go.textContent = saveText();
    }
    async function loadPhoto(job) {
      try { var r = await R.sb.storage.from('paper-scans').createSignedUrl(job.rec.photo, 3600); if (r.data && st === job) { job.src = r.data.signedUrl; draw(); } } catch (e) { /* the record still shows without its photo */ }
    }
    V.scan.redraw = function () { draw(true); }; // a read that finishes after the tab was reopened draws the newest screen
    function reset() { st = { kind: st.kind, step: 'start' }; }
    async function open(id) {
      var rows = await R.q(R.sb.from('paper_scans').select('*').eq('id', id).limit(1)); if (!rows[0]) throw new Error('That paper was not found');
      st = { kind: rows[0].kind, step: 'done', rec: rows[0] }; draw(true);
    }
    function setWho(l, name) {
      if (ref.names.map(word).indexOf(word(name)) < 0) ref.names.push(name); else name = ref.names.filter(function (n) { return word(n) === word(name); })[0];
      var was = word(l.person); l.who = name;
      st.lines.forEach(function (x) { if (!x.who && word(x.person) === was) x.who = name; }); // the same name (or a blank) on other lines is the same person
    }
    async function askName(l) {
      var n = String(await R.ui.ask({ title: 'Add a name', label: 'Name', required: true, ok: 'Add name' }) || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      if (n) setWho(l, n); draw();
    }
    function setItem(l, it) { if (l.item !== it.id) { l.per = 0; l.mem = false; } l.item = it.id; l.okItem = true; if (l.raw && !l.unclear) l.learn = true; }

    async function save(force) {
      if (!canSave()) return;
      var job = st; job.saving = true; job.saveErr = ''; draw();
      try {
        if (!job.photoName && job.blob) {
          var up = await R.sb.storage.from('paper-scans').upload(job.id + '.jpg', job.blob, { contentType: 'image/jpeg' });
          if (!up.error || /exist/i.test(up.error.message || '')) job.photoName = job.id + '.jpg';
        }
        var args = job.sent || { p_id: job.id, p_kind: job.kind, p_head: job.head, p_photo: job.photoName || null, p_hash: job.hash || null, p_lines: job.lines.map(function (l) {
          var o = { item_id: l.item, qty: base(l), who: l.who || '' };
          if (l.learn) o.word = word(l.raw);
          if (l.per && unitOf(l.unit)) { o.unit = unitOf(l.unit); o.per = l.per; }
          return o;
        }) };
        args.p_force = !!(force || job.force); job.sent = args;
        var r; try { r = await R.sb.rpc('save_scan', args); } catch (e) { r = { error: { message: String(e) } }; }
        if (r.error) {
          if (r.error.code) { job.sent = null; throw new Error(r.error.message); } // refused, so nothing was saved
          throw new Error('No answer from the server yet. Try again; it will not be saved twice.');
        }
        job.saving = false;
        if (r.data.twin) { job.sent = null; job.twin = r.data.twin; job.step = 'twin'; job.unread = false; return draw(true); }
        R.markDirty(); job.rec = r.data; job.step = 'done';
        if (st === job) draw(true);
        try { await R.loadCatalog(true); } catch (e2) { /* shows on the next refresh */ }
      } catch (e) { job.saving = false; job.saveErr = e.message || String(e); if (st === job) draw(); }
    }

    box.addEventListener('change', function (e) {
      var t = e.target;
      if (t.type === 'file') { if (t.files[0]) read(t.files[0], function () { V.scan.redraw(); }); return; }
      if (st.step !== 'check') return;
      if (t.dataset.h) { st.head[t.dataset.h] = t.value.trim(); return touch(); }
      var row = t.closest('.sln'), l = row && st.lines[+row.dataset.i]; if (!l || st.sent) return;
      if ('qty' in t.dataset) { l.qty = round(parseFloat(t.value)); l.okQty = l.qty > 0; touch(row); }
      if ('who' in t.dataset && t.value) { if (t.value === '+') askName(l); else { setWho(l, t.value.replace(/^\+/, '')); draw(); } }
    });
    box.addEventListener('focusin', function (e) { if (e.target.matches('.nstep input')) e.target.select(); });
    box.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      if (e.target.matches('.nstep input')) e.target.blur();
      if (e.target.matches('[data-perin]')) $('[data-per]', e.target.closest('.sq')).click();
    });
    box.addEventListener('click', function (e) {
      var z = e.target.closest('.sphoto'); if (z) return z.classList.toggle('big');
      var b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.k) { st = { kind: b.dataset.k, step: 'start' }; return draw(); }
      if (b.dataset.scan) return R.act(b, function () { return open(b.dataset.scan); });
      switch (b.id) {
        case 's-cam': return $('#f-cam', box).click();
        case 's-file': return $('#f-file', box).click();
        case 's-stop': reset(); return draw();
        case 's-old': return R.act(b, function () { return open(st.twin.id); });
        case 's-new': return R.act(b, async function () {
          if (st.step === 'check' && !(await R.ui.confirm('The lines you checked will be cleared.', { title: 'Take a new photo?', ok: 'Take a new photo' }))) return;
          reset(); recent = await papers(); draw(true);
        });
        case 's-diff':
          st.force = true;
          if (!st.unread) { st.step = 'check'; return draw(true); }
          return (async function (job) {
            st.unread = false; st.step = 'busy'; draw();
            try { await readPhoto(job, function () { return st === job; }); if (st === job) job.step = 'check'; } catch (x) { if (st === job) { job.step = 'start'; job.err = x.message; } }
            if (st === job) V.scan.redraw();
          })(st);
        case 's-ph': st.photo = !st.photo; return draw();
        case 's-go': return save();
        case 's-add': if (st.sent) return; return pick('Add a line', '').then(function (it) { if (it) { st.lines.push({ raw: '', qty: 1, opts: [], unit: '', item: it.id, others: [], person: '', who: st.lines.length ? st.lines[st.lines.length - 1].who : '', box: null }); draw(); } });
        case 's-undo': return R.act(b, async function () {
          await R.rpc('undo_scan', { p_id: st.rec.id }); st.rec.undone_at = new Date().toISOString();
          if (st.lines && st.lines.length) { st.step = 'check'; st.id = uuid(); st.sent = null; st.photoName = null; st.twin = null; st.rec = null; R.toast('Undone. The lines are back so you can fix them.'); } else R.toast('Undone');
          try { await R.loadCatalog(true); } catch (x) { /* shows on the next refresh */ }
          draw(true);
        });
      }
      var row = b.closest('.sln'), l = row && st.lines[+row.dataset.i]; if (!l || st.saving || st.sent) return;
      if (b.dataset.d) { l.qty = round(l.qty + Number(b.dataset.d)); l.okQty = l.qty > 0; return touch(row); }
      if (b.dataset.q) { l.qty = Number(b.dataset.q); l.okQty = true; return draw(); }
      if (b.dataset.item) { setItem(l, S.map.get(b.dataset.item)); return draw(); }
      if ('pick' in b.dataset) return pick(l.raw ? 'Which item is “' + l.raw + '”?' : 'Change item', itemOf(l) ? '' : l.raw).then(function (it) { if (it) { setItem(l, it); draw(); } });
      if ('per' in b.dataset) { var inp = $('[data-perin]', row), v = round(parseFloat(inp.value)); if (!v) return inp.focus(); l.per = v; return draw(); }
      if ('same' in b.dataset) { l.per = 1; return draw(); }
      if ('chwho' in b.dataset) { l.who = ''; return draw(); }
      if ('rm' in b.dataset) { st.lines.splice(+row.dataset.i, 1); return draw(); }
    });
    if (mine !== st) recent = await papers();
    // R.show puts this box on the page after this returns
    box.innerHTML = { start: function () { return startHtml(recent); }, busy: busyHtml, twin: twinHtml, check: checkHtml, done: doneHtml }[st.step](); drawCrops(box);
    if (st.step === 'done' && !st.src && st.rec.photo) loadPhoto(st);
  };
})();
