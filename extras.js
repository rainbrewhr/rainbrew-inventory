/* Rainbrew Inventory - screens that carry the old system's print, report and filter features (plus new ones).
   Registers views on window.RB.views; app.js decides which role sees which tab. */
(function () {
  'use strict';
  var R = window.RB, S = R.S, sb = R.sb, esc = R.esc, fmt = R.fmt, when = R.when, $ = R.$, q = R.q, rpc = R.rpc, act = R.act, toast = R.toast, opts = R.opts, pill = R.pill, V = R.views;
  var UNITS = ['bottle', 'box', 'jar', 'g', 'kg', 'pack', 'pcs', 'sack', 'bag', 'gallon', 'roll', 'can'];
  var F = { stock: {}, release: {}, buy: {}, hist: {}, items: {}, count: {}, rep: {}, prod: {} };
  var REQSEL = 'id,type,station,requester_name,status,notes,created_at,updated_at,request_items(id,item_id,requested_qty,fulfilled_qty,remaining_qty,status,unit,items(name,unit))';
  var nowFmt = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' });
  function nowManila() { return nowFmt.format(new Date()); }
  function today() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()); }
  function bounds(from, to) { return [from + 'T00:00:00+08:00', new Date(new Date(to + 'T00:00:00+08:00').getTime() + 864e5).toISOString()]; }
  function uniq(list) { return Array.from(new Set(list.filter(Boolean))).sort(); }
  function cats() { return uniq(S.items.map(function (i) { return i.category; })); }
  function flat(key) { return uniq([].concat.apply([], S.items.map(function (i) { return i[key] || []; }))); }
  function isOps() { return R.OPS.concat('Viewer').indexOf(R.role()) >= 0; }
  function supMap() { var m = {}; (S.suppliers || []).forEach(function (s) { m[s.id] = s.name; }); return m; }

  /* ---------- print + export ---------- */
  var LOGO = new URL('icon-192.png', location.href).href;
  var PRINT_CSS = 'body{font:12px/1.4 Arial,sans-serif;color:#000;margin:0}h1{font-size:16px;margin:4px 0}h2{font-size:13px;margin:14px 0 4px}' +
    'table{width:100%;border-collapse:collapse;table-layout:fixed;margin:4px 0 8px}th,td{border:1px solid #444;padding:3px 5px;text-align:left;vertical-align:top;font-size:11px;overflow-wrap:anywhere;word-break:break-word}' +
    'td{height:19px}th{background:#eee}td.n,th.n{text-align:right}.c{text-align:center}.t{font-size:15px;font-weight:bold}.m{font-size:11px}' +
    '.sig{margin-top:14px}.gen{font-size:10px;color:#444}.slip{page-break-after:always}.slip:last-child{page-break-after:auto}.hd{text-align:center;margin-bottom:8px}.hd p{margin:2px 0}.no{color:#666}' +
    '.lg{display:block;margin:0 auto 4px;height:15mm;width:auto}.slip .lg{height:10mm}tr{page-break-inside:avoid}' +
    'table.is td{height:30px}table.is th{font-size:10.5px}table.meta td{height:auto;padding:5px 7px}table.meta td b{display:block;font-size:9.5px;font-weight:normal;color:#444;text-transform:uppercase;letter-spacing:.04em}' +
    '.sigs{display:flex;gap:18px;margin-top:26px}.sigs div{flex:1;font-size:10.5px}.sigs i{display:block;border-top:1px solid #000;margin-top:34px;padding-top:3px;font-style:normal;font-size:10px;color:#333}' +
    '.sheet h2{margin:12px 0 3px}.sheet .t{margin:2px 0}.fld{display:inline-block;border-bottom:1px solid #000;min-width:55mm;height:14px}';
  function printHtml(title, body, size) {
    var f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    var d = f.contentWindow.document;
    d.open();
    d.write('<!doctype html><meta charset="utf-8"><title>' + esc(title) + '</title><style>' + PRINT_CSS + '@page{size:' + (size || 'A4') + ';margin:' + (size === 'A6' ? '6mm' : '12mm') + '}</style>' + body);
    d.close();
    var tries = 0;
    (function go() {
      var imgs = [].slice.call(d.images), ready = imgs.every(function (i) { return i.complete; });
      if (!ready && tries++ < 20) return setTimeout(go, 100);
      f.contentWindow.focus(); f.contentWindow.print();
      setTimeout(function () { f.remove(); }, 2000);
    })();
  }
  function csv(name, rows) {
    var t = rows.map(function (r) { return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + t], { type: 'text/csv' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
  }
  // every table gets fixed column widths (same on every page of a document); text wraps so nothing is cut off
  function widthsFor(n) {
    var first = n <= 3 ? 46 : n <= 5 ? 34 : 26, rest = (100 - first) / (n - 1);
    return [first].concat(Array.apply(null, Array(n - 1)).map(function () { return Math.round(rest * 10) / 10; }));
  }
  function table(head, rows, numCols, widths) {
    numCols = numCols || []; widths = widths || widthsFor(head.length);
    if (!rows.length) return '<p class="no">No records found.</p>';
    return '<table><colgroup>' + widths.map(function (w) { return '<col style="width:' + w + '%">'; }).join('') + '</colgroup><thead><tr>' + head.map(function (h, i) { return '<th' + (numCols.indexOf(i) >= 0 ? ' class="n"' : '') + '>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return '<td' + (numCols.indexOf(i) >= 0 ? ' class="n"' : '') + '>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
  }
  function docHead(title, sub) {
    return '<div class="hd"><img class="lg" src="' + LOGO + '" alt="Rainbrew"><b>RAINBREW COFFEE SHOP</b><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '<p class="gen">Generated: ' + esc(nowManila()) + ' (Manila)</p></div>';
  }
  function slip(r) {
    var rows = (r.request_items || []).filter(function (l) { return l.status !== 'Removed'; }).map(function (l) {
      var it = S.map.get(l.item_id);
      return '<tr><td>' + esc(l.items && l.items.name) + '</td><td class="n">' + fmt(l.requested_qty) + '</td><td>' + esc(l.unit || '') + '</td><td>' + esc(it ? (it.stocked_at || []).join(' / ') : '') + '</td></tr>';
    }).join('');
    return '<section class="slip"><div class="c"><img class="lg" src="' + LOGO + '" alt="Rainbrew"><b>RAINBREW COFFEE SHOP</b></div><div class="c t">' + (r.type === 'Purchase' ? 'PURCHASE REQUEST' : 'STOCK REQUEST') + '</div><div class="c"><b>' + esc(r.id) + ' · ' + esc(r.status) + '</b></div>' +
      '<p class="m">Date: ' + esc(when(r.created_at)) + ' | Requester: ' + esc(r.requester_name || '') + ' | Requesting station: ' + esc(r.station || '') + (r.notes ? ' | Note: ' + esc(r.notes) : '') + '</p>' +
      '<table><colgroup><col style="width:38%"><col style="width:12%"><col style="width:14%"><col style="width:36%"></colgroup><thead><tr><th>Item</th><th class="n">Qty</th><th>Unit</th><th>Stock Room / Location</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="sig">Prepared / checked by: ____________________</p><p class="gen">Generated: ' + esc(nowManila()) + ' (Manila)</p></section>';
  }
  /* ---------- A4 issue sheets: one page per request, with Released / Received columns and signatures ---------- */
  function locOf(it) { return it ? (it.stocked_at || []).join(' / ') : ''; }
  function sigBlock() { return '<div class="sigs"><div>Released by (stock room)<i>Name · signature · date and time</i></div><div>Received by (station)<i>Name · signature · date and time</i></div><div>Checked by<i>Name · signature · date and time</i></div></div>'; }
  function issueSheet(r) {
    var open = r.status === 'Pending' || r.status === 'Partial', buy = r.type === 'Purchase';
    var ls = (r.request_items || []).filter(function (l) { return l.status !== 'Removed' && l.status !== 'Cancelled'; });
    var rows = ls.map(function (l, i) {
      var it = S.map.get(l.item_id), done = Number(l.fulfilled_qty) || 0;
      return '<tr><td class="n">' + (i + 1) + '</td><td>' + esc(l.items && l.items.name) + '</td><td>' + esc(l.unit || '') + '</td><td>' + esc(locOf(it)) + '</td><td class="n">' + fmt(l.requested_qty) + '</td><td class="n">' + (open && it ? fmt(it.current_stock) : '') + '</td><td class="n">' + (done ? fmt(done) : '') + '</td><td></td><td></td></tr>';
    });
    for (var k = 0; k < 3; k++) rows.push('<tr><td class="n">' + (ls.length + k + 1) + '</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>');
    return '<section class="slip sheet"><div class="c"><img class="lg" src="' + LOGO + '" alt="Rainbrew"><b>RAINBREW COFFEE SHOP</b></div><div class="c t">' + (buy ? 'BUY REQUEST SHEET' : 'STOCK ISSUE SHEET') + '</div><div class="c"><b>' + esc(r.id) + '</b></div>' +
      '<table class="meta"><colgroup><col style="width:25%"><col style="width:25%"><col style="width:25%"><col style="width:25%"></colgroup><tbody><tr><td><b>Date requested</b>' + esc(when(r.created_at)) + '</td><td><b>Requested by</b>' + esc(r.requester_name || '') + '</td><td><b>Deliver to (station)</b>' + esc(r.station || '') + '</td><td><b>Status</b>' + esc(r.status) + '</td></tr>' + (r.notes ? '<tr><td colspan="4"><b>Note</b>' + esc(r.notes) + '</td></tr>' : '') + '</tbody></table>' +
      '<table class="is"><colgroup>' + [4, 27, 7, 17, 9, 8, 9, 10, 9].map(function (w) { return '<col style="width:' + w + '%">'; }).join('') + '</colgroup><thead><tr><th class="n">#</th><th>Item</th><th>Unit</th><th>Stock room / location</th><th class="n">Requested</th><th class="n">In stock</th><th class="n">Released</th><th>Received</th><th>Remarks</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>' +
      sigBlock() + '<p class="gen" style="margin-top:12px">Generated: ' + esc(nowManila()) + ' (Manila) · Keep the signed copy with the station\'s records.</p></section>';
  }
  function pickListHtml(reqs) {
    var agg = {}, n = 0;
    reqs.filter(function (r) { return r.type === 'Transfer' && (r.status === 'Pending' || r.status === 'Partial'); }).forEach(function (r) {
      n++;
      (r.request_items || []).filter(function (l) { return l.status === 'Pending' || l.status === 'Partial'; }).forEach(function (l) {
        var a = agg[l.item_id] || (agg[l.item_id] = { it: S.map.get(l.item_id), name: l.items && l.items.name, unit: l.unit, qty: 0, forWho: [] });
        a.qty += Number(l.remaining_qty); a.forWho.push((r.station || '?') + ' ' + fmt(l.remaining_qty) + ' (' + r.id + ')');
      });
    });
    var groups = {};
    Object.keys(agg).forEach(function (k) { var a = agg[k], g = locOf(a.it) || 'No location set'; (groups[g] = groups[g] || []).push(a); });
    var names = Object.keys(groups).sort();
    if (!names.length) return '';
    return '<section class="sheet"><div class="c"><img class="lg" src="' + LOGO + '" alt="Rainbrew"><b>RAINBREW COFFEE SHOP</b></div><div class="c t">PICK LIST</div><div class="c">' + n + ' open request(s) · walk the stock room once, tick each item as you pick it</div>' +
      names.map(function (g) {
        return '<h2>' + esc(g) + '</h2><table class="is"><colgroup>' + [6, 28, 7, 9, 9, 28, 13].map(function (w) { return '<col style="width:' + w + '%">'; }).join('') + '</colgroup><thead><tr><th>Picked</th><th>Item</th><th>Unit</th><th class="n">To pick</th><th class="n">In stock</th><th>For (station · request)</th><th>Remarks</th></tr></thead><tbody>' +
          groups[g].sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }).map(function (a) { return '<tr><td></td><td>' + esc(a.name) + '</td><td>' + esc(a.unit || '') + '</td><td class="n"><b>' + fmt(a.qty) + '</b></td><td class="n">' + (a.it ? fmt(a.it.current_stock) : '') + '</td><td>' + esc(a.forWho.join('; ')) + '</td><td></td></tr>'; }).join('') + '</tbody></table>';
      }).join('') + '<p class="gen" style="margin-top:10px">Generated: ' + esc(nowManila()) + ' (Manila)</p></section>';
  }
  function blankSheet() {
    var rows = []; for (var k = 1; k <= 22; k++) rows.push('<tr><td class="n">' + k + '</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>');
    return '<section class="slip sheet"><div class="c"><img class="lg" src="' + LOGO + '" alt="Rainbrew"><b>RAINBREW COFFEE SHOP</b></div><div class="c t">STOCK ISSUE SHEET</div>' +
      '<p class="m" style="margin:10px 0 6px">Date: <span class="fld"></span> &nbsp; Station: <span class="fld"></span> &nbsp; Requested by: <span class="fld"></span></p>' +
      '<table class="is"><colgroup>' + [5, 37, 9, 12, 12, 12, 13].map(function (w) { return '<col style="width:' + w + '%">'; }).join('') + '</colgroup><thead><tr><th class="n">#</th><th>Item</th><th>Unit</th><th class="n">Requested</th><th class="n">Released</th><th>Received</th><th>Remarks</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>' + sigBlock() + '</section>';
  }
  function printSheets(list, title) { if (!list.length) return toast('Nothing to print', true); printHtml(title || 'Issue sheets', list.map(issueSheet).join(''), 'A4'); }
  function printSlips(list, title) { if (!list.length) return toast('Nothing to print', true); printHtml(title || 'Request slips', list.map(slip).join(''), 'A6'); }

  /* ---------- filter bars ---------- */
  function ftogText(st, keys) { var n = keys.filter(function (k) { return st[k]; }).length; return 'Filter' + (n ? ' (' + n + ')' : ''); }
  function fbar(defs, st) {
    var more = defs[0].t === 's' && defs.length > 2;
    return '<div class="card fcard"><div class="filters">' + defs.map(function (d, n) {
      return (n === 1 && more ? '<button type="button" class="btn alt sm ftog" aria-expanded="false">' + ftogText(st, defs.slice(1).map(function (x) { return x.k; })) + '</button>' : '') + field(d);
    }).join('') + '</div></div>';
    function field(d) {
      if (d.t === 's') return '<div class="wide" style="position:relative"><input data-k="' + d.k + '" type="search" placeholder="' + esc(d.ph) + '" value="' + esc(st[d.k] || '') + '" aria-label="' + esc(d.ph) + '"></div>';
      if (d.t === 'd') return '<label style="margin:0">' + esc(d.ph) + '<input type="date" data-k="' + d.k + '" value="' + esc(st[d.k] || '') + '"></label>';
      return '<select data-k="' + d.k + '" aria-label="' + esc(d.ph) + '">' + opts(d.o, st[d.k] || '', d.ph) + '</select>';
    }
  }
  function wire(box, st, cb) {
    box.querySelectorAll('.ftog').forEach(function (b) {
      var fs = b.parentNode, keys = [].map.call(fs.querySelectorAll('[data-k]'), function (x) { return x.dataset.k; }).slice(1);
      b.onclick = function () { b.setAttribute('aria-expanded', String(fs.classList.toggle('open'))); };
      fs.addEventListener('change', function () { setTimeout(function () { b.textContent = ftogText(st, keys); }, 0); });
    });
    box.querySelectorAll('[data-k]').forEach(function (el) {
      el.addEventListener(el.type === 'search' ? 'input' : 'change', function () { st[el.dataset.k] = el.value; cb(); });
    });
  }
  /* ---------- sections: Commissary / Frozen & packed / Main store (one choice, remembered across screens) ---------- */
  var SECTIONS = [['', 'All sections', null], ['Main store', 'Main store', 'var(--sec-main)'], ['Commissary', 'Commissary', 'var(--sec-com)'], ['Frozen & packed', 'Frozen & packed', 'var(--sec-fro)']];
  try { S.section = localStorage.getItem('rb_sec') || ''; } catch (e) { S.section = ''; }
  function secOf(i) { return i.section || 'Main store'; }
  function inSec(i) { return !S.section || secOf(i) === S.section; }
  function secTitle(t) { return t + (S.section ? ' · ' + S.section : ''); }
  function secBar() {
    var act = S.items.filter(function (i) { return i.active; });
    return '<div class="secbar" role="group" aria-label="Section">' + SECTIONS.map(function (x) {
      var n = x[0] ? act.filter(function (i) { return secOf(i) === x[0]; }).length : act.length;
      return '<button type="button" data-secb="' + esc(x[0]) + '" aria-pressed="' + (S.section === x[0]) + '">' + (x[2] ? '<i style="background:' + x[2] + '"></i>' : '') + esc(x[1]) + ' <b>' + n + '</b></button>';
    }).join('') + '</div>';
  }
  function wireSec(box) {
    box.querySelectorAll('[data-secb]').forEach(function (b) {
      b.onclick = function () { S.section = b.dataset.secb; try { localStorage.setItem('rb_sec', S.section); } catch (e) { /* ignore */ } R.show(R.current()); };
    });
  }
  R.secOf = secOf;
  function hit(item, st) {
    if (!inSec(item)) return false;
    var t = (st.q || '').toLowerCase();
    if (t && item.name.toLowerCase().indexOf(t) < 0) return false;
    if (st.cat && item.category !== st.cat) return false;
    if (st.loc && (item.stocked_at || []).indexOf(st.loc) < 0) return false;
    if (st.stn && (item.used_by || []).indexOf(st.stn) < 0) return false;
    if (st.sup && item.supplier_id !== st.sup) return false;
    if (st.status && item.status !== st.status) return false;
    return true;
  }

  /* ---------- admin: cancel or delete a request (shared by History, Release and Buy list) ---------- */
  function adminBtns(id, status) {
    if (R.role() !== 'Admin') return '';
    return (['Pending', 'Partial'].indexOf(status) >= 0 ? '<button class="tlink" data-cancel="' + esc(id) + '">Cancel request</button>' : '') + '<button class="tlink" data-del="' + esc(id) + '">Delete</button>';
  }
  function lineBtns(l, reqStatus) {
    if (R.role() !== 'Admin' || ['Pending', 'Partial'].indexOf(reqStatus) < 0 || ['Pending', 'Partial'].indexOf(l.status) < 0) return '';
    var nm = (l.items && l.items.name) || (S.map.get(l.item_id) || {}).name || '';
    return '<span class="lbtns"><button type="button" class="icon-btn" data-eline="' + l.id + '" data-req="' + l.requested_qty + '" data-ful="' + l.fulfilled_qty + '" data-name="' + esc(nm) + '" data-unit="' + esc(l.unit || '') + '" aria-label="Edit quantity" title="Edit quantity">' + R.icon('edit') + '</button>' +
      '<button type="button" class="icon-btn" data-rline="' + l.id + '" data-name="' + esc(nm) + '" data-ful="' + l.fulfilled_qty + '" aria-label="Remove item from request" title="Remove item from request">' + R.icon('x') + '</button></span>';
  }
  function bindAdmin(root, after) {
    root.addEventListener('click', async function (e) {
      var el = e.target.closest('[data-eline]'), rl = e.target.closest('[data-rline]');
      if (el) {
        var d0 = el.dataset, ful = Number(d0.ful) || 0;
        var nq = await R.ui.popup({ title: 'Change quantity', icon: 'edit', tone: 'accent',
          body: '<p class="muted" style="margin:0 0 6px"><b style="color:var(--text)">' + esc(d0.name) + '</b> · asked ' + esc(fmt(d0.req)) + ' ' + esc(d0.unit) + (ful ? ' · ' + esc(fmt(ful)) + ' already done' : '') + '</p><label>New quantity</label><input id="nq" type="number" min="' + (ful || 0) + '" step="any" inputmode="decimal" value="' + esc(d0.req) + '">',
          actions: [{ label: 'Cancel', kind: 'alt', value: null }, { label: 'Save', kind: 'primary-go', run: function (m) { var v = Number($('#nq', m).value); if (!(v > 0)) throw new Error('Enter a quantity above zero'); if (v < ful) throw new Error(fmt(ful) + ' is already done, so it cannot go below that'); return v; } }] });
        if (nq === null || nq === undefined || nq === true) return;
        act(el, async function () { await rpc('edit_request_item', { p_line: +d0.eline, p_qty: nq }); toast('Quantity updated'); await after(); });
        return;
      }
      if (rl) {
        if (Number(rl.dataset.ful) > 0) return toast('Part of this item is already done. Lower the quantity instead.', true);
        var go = await R.ui.confirm('Remove ' + rl.dataset.name + ' from this request? If it is the last item, the whole request is cancelled.', { title: 'Remove item', danger: true, ok: 'Remove item' }); if (!go) return;
        act(rl, async function () { await rpc('remove_request_item', { p_line: +rl.dataset.rline }); toast('Item removed'); await after(); });
        return;
      }
      var c = e.target.closest('[data-cancel]'), d = e.target.closest('[data-del]'); if (!c && !d) return;
      var btn = c || d, id = (c || d).dataset[c ? 'cancel' : 'del'];
      if (c) {
        var why = await R.ui.ask({ title: 'Cancel ' + id, icon: 'alert', label: 'Reason (optional)', multiline: true, placeholder: 'Why is this being cancelled?', ok: 'Cancel request' }); if (why === null) return;
        act(btn, async function () { await rpc('cancel_request', { p_req: id, p_reason: why }); toast(id + ' cancelled'); await after(); });
      } else {
        var yes = await R.ui.confirm('Delete ' + id + ' for good? It disappears from every list. Stock that was already released or received stays in the stock records.', { title: 'Delete request', danger: true, ok: 'Delete' }); if (!yes) return;
        act(btn, async function () { await rpc('delete_request', { p_req: id }); toast(id + ' deleted'); await after(); });
      }
    });
  }

  /* ---------- Stock levels (filters, print, csv, item ledger) ---------- */
  V.stock = async function (box) {
    await R.loadCatalog();
    var sups = await R.suppliers(), st = F.stock, sm = supMap();
    var np = R.takeNav();
    if (np.status !== undefined) st.status = np.status;
    if (np.cat !== undefined) { st.cat = np.cat; st.q = ''; }
    if (np.q) st.q = np.q;
    var all = S.items.filter(function (i) { return i.active && inSec(i); });
    var tally = { '': all.length, CRITICAL: 0, LOW: 0, OK: 0, EMPTY: 0 };
    all.forEach(function (i) { tally[bucket(i)] += 1; });
    var CH = [['', 'Any status', null], ['CRITICAL', 'Critical / out', 'var(--crit)'], ['LOW', 'Low', 'var(--warn)'], ['OK', 'In stock', 'var(--ok)'], ['EMPTY', 'Not stocked', 'var(--line2)']];
    box.innerHTML = secBar() + '<div class="chips" id="chips"></div>' +
      fbar([{ t: 's', k: 'q', ph: 'Search by item name…' }, { t: 'c', k: 'cat', ph: 'All categories', o: cats() }, { t: 'c', k: 'loc', ph: 'All stock rooms', o: flat('stocked_at') }, { t: 'c', k: 'stn', ph: 'All stations', o: flat('used_by') },
        { t: 'c', k: 'sup', ph: 'All suppliers', o: sups.map(function (s) { return { value: s.id, label: s.name }; }) }, { t: 'c', k: 'sort', ph: 'Sort: urgent first', o: SORT_OPTS }], st) +
      '<div class="card tbl"><table class="one"><thead><tr><th>Item</th><th class="hm">Location</th><th class="num">Stock</th><th class="num hm">Reorder</th><th>Status</th><th></th></tr></thead><tbody id="sb"></tbody></table></div><div class="row"><p class="muted grow" id="sn" style="margin:0"></p><button class="tlink" id="sp">Print</button><button class="tlink" id="sc">Download CSV</button></div>';
    var list = [];
    function chips() {
      $('#chips', box).innerHTML = CH.map(function (c) { return '<button class="chip' + ((st.status || '') === c[0] ? ' on' : '') + '" data-ch="' + c[0] + '">' + (c[2] ? '<i style="background:' + c[2] + '"></i>' : '') + c[1] + ' <b>' + tally[c[0]] + '</b></button>'; }).join('');
    }
    function draw() {
      list = S.items.filter(function (i) { return i.active && hit(i, st); }).sort(sorter(st.sort || 'urgency', sm));
      $('#sb', box).innerHTML = list.map(function (i) {
        var tone = i.status === 'CRITICAL' ? 'crit' : i.status === 'LOW' ? 'warn' : 'ok';
        return '<tr class="click" data-id="' + i.id + '"><td><div class="cell-name"><span class="ico ' + tone + '">' + R.icon('stock') + '</span><span><b>' + esc(i.name) + '</b><span>' + esc(i.category || '') + '</span></span></div></td><td class="hm">' + esc((i.stocked_at || []).join(' / ')) + '</td><td class="num">' + fmt(i.current_stock) + ' <span class="muted">' + esc(i.unit || '') + '</span></td><td class="num hm">' + fmt(i.reorder_point) + '</td><td>' + pill(i.status) + '</td><td class="chv" style="width:20px;color:var(--line2)">' + R.icon('chevr', 'sm') + '</td></tr>';
      }).join('') || '<tr><td colspan="6">' + R.ui.empty('search', 'No items match', 'Try a different search or clear a filter.') + '</td></tr>';
      $('#sn', box).textContent = list.length + ' of ' + all.length + ' items shown';
      chips();
    }
    wire(box, st, draw); wireSec(box); draw();
    $('#chips', box).onclick = function (e) { var c = e.target.closest('[data-ch]'); if (c) { st.status = c.dataset.ch; draw(); } };
    $('#sb', box).onclick = function (e) { var tr = e.target.closest('tr[data-id]'); if (tr) R.openItem(tr.dataset.id); };
    $('#sp', box).onclick = function () {
      printHtml('Stock levels', docHead(secTitle('Stock Levels'), list.length + ' item(s)') + table(['Item', 'Category', 'Location', 'Stock', 'Unit', 'Reorder', 'Status'], list.map(function (i) { return [i.name, i.category, (i.stocked_at || []).join(' / '), fmt(i.current_stock), i.unit, fmt(i.reorder_point), i.status]; }), [3, 5]));
    };
    $('#sc', box).onclick = function () { csv('stock-levels-' + today() + '.csv', [['Item', 'Category', 'Location', 'Stock', 'Unit', 'Reorder point', 'Critical level', 'PAR', 'Supplier', 'Status']].concat(list.map(function (i) { return [i.name, i.category, (i.stocked_at || []).join(' / '), i.current_stock, i.unit, i.reorder_point, i.critical_level, i.par_target, sm[i.supplier_id] || '', i.status]; }))); };
  };

  /* ---------- Release (filters + A6 print) ---------- */
  V.release = async function (box) {
    await R.loadCatalog(true);
    var sts = await R.stations(), st = F.release;
    var reqs = await q(R.requestSelect('Transfer'));
    box.innerHTML = '<div class="row" style="margin:0 0 8px"><span class="grow">' + reqs.length + ' open station request(s)</span><button class="tlink" id="pa">Print…</button></div>' +
      fbar([{ t: 's', k: 'q', ph: 'Search ID or requester…' }, { t: 'c', k: 'stn', ph: 'All stations', o: sts }, { t: 'c', k: 'status', ph: 'Pending + Partial', o: ['Pending', 'Partial'] }], st) + '<div id="rl"></div>';
    function visible() {
      var t = (st.q || '').toLowerCase();
      return reqs.filter(function (r) { return (!st.stn || r.station === st.stn) && (!st.status || r.status === st.status) && (!t || (r.id + ' ' + (r.requester_name || '')).toLowerCase().indexOf(t) >= 0); });
    }
    function draw() {
      var out = $('#rl', box); out.innerHTML = '';
      var vis = visible();
      if (!vis.length) { out.innerHTML = '<div class="card">' + R.ui.empty('done', 'Nothing to release', 'New station requests show up here as soon as someone sends one.') + '</div>'; return; }
      vis.forEach(function (r) {
        var c = document.createElement('div'); c.className = 'card';
        var lines = R.openLines(r);
        c.innerHTML = '<div class="row"><h2 class="grow">' + esc(r.id) + ' → ' + esc(r.station || '') + '</h2>' + pill(r.status) + '</div>' +
          '<p class="muted">' + esc(r.requester_name || '') + ' · ' + esc(when(r.created_at)) + (r.notes ? ' · ' + esc(r.notes) : '') + '</p>' +
          '<div class="tbl"><table class="rel"><thead><tr><th>Item</th><th class="num">Asked</th><th class="num">In stock</th><th class="num">Release</th>' + (R.role() === 'Admin' ? '<th></th>' : '') + '</tr></thead><tbody>' +
          lines.map(function (l) {
            var it = S.map.get(l.item_id), s = it ? Number(it.current_stock) : 0, def = Math.max(0, Math.min(Number(l.remaining_qty), s));
            return '<tr data-line="' + l.id + '"><td>' + esc(l.items.name) + '<div class="muted">' + esc(l.unit || '') + (it && it.stocked_at && it.stocked_at.length ? ' · ' + esc(it.stocked_at.join(' / ')) : '') + '</div></td><td class="num">' + fmt(l.remaining_qty) + '</td><td class="num">' + fmt(s) + '</td><td class="num"><input type="number" min="0" step="any" inputmode="decimal" value="' + def + '" style="width:92px"></td>' + (R.role() === 'Admin' ? '<td>' + lineBtns(l, r.status) + '</td>' : '') + '</tr>';
          }).join('') + '</tbody></table></div><div class="row" style="margin-top:10px"><button class="btn" data-go>Release</button><button class="btn alt" data-no>Reject</button></div><div class="row links"><button class="tlink" data-p4>Print A4</button><button class="tlink" data-pr>Print A6</button>' + adminBtns(r.id, r.status) + '</div>';
        $('[data-pr]', c).onclick = function () { printSlips([r], r.id); };
        $('[data-p4]', c).onclick = function () { printSheets([r], r.id); };
        $('[data-go]', c).onclick = function (e) {
          act(e.currentTarget, async function () {
            var ls = [].map.call(c.querySelectorAll('tr[data-line]'), function (tr) { return { line_id: +tr.dataset.line, qty: +$('input', tr).value }; }).filter(function (x) { return x.qty > 0; });
            if (!ls.length) throw new Error('Enter a quantity to release');
            await rpc('release_request', { p_req: r.id, p_lines: ls });
            toast(r.id + ' released'); await R.loadCatalog(true); R.show('release');
          });
        };
        $('[data-no]', c).onclick = async function (e) {
          var btn = e.currentTarget;
          var why = await R.ui.ask({ title: 'Reject ' + r.id, icon: 'alert', label: 'Reason (optional)', multiline: true, placeholder: 'Why is this being rejected?', ok: 'Reject request' }); if (why === null) return;
          act(btn, async function () { await rpc('reject_request', { p_req: r.id, p_reason: why }); toast(r.id + ' rejected'); R.show('release'); });
        };
        out.appendChild(c);
      });
    }
    bindAdmin($('#rl', box), function () { return R.show('release'); });
    wire(box, st, draw); draw();
    $('#pa', box).onclick = function () {
      var vis = visible();
      var opt = function (k, t, d, ic) { return '<button type="button" class="pchoice" data-pk="' + k + '"><span class="ico accent">' + R.icon(ic) + '</span><span><b>' + t + '</b><small>' + d + '</small></span></button>'; };
      R.ui.popup({ title: 'Print', icon: 'print', tone: 'accent',
        body: '<p class="muted" style="margin:0 0 10px">' + vis.length + ' open request(s) shown.</p><div class="pchoices">' +
          opt('sheets', 'Issue sheets (A4)', 'One page per request with Released and Received columns and signature lines.', 'req') +
          opt('pick', 'Pick list by stock room (A4)', 'Every open item added up and grouped by location, so you walk the shelves once.', 'room') +
          opt('slips', 'Request slips (A6)', 'Small slips, one per request.', 'release') +
          opt('blank', 'Blank issue sheet (A4)', 'Empty form to fill in by hand.', 'edit') + '</div>',
        actions: [{ label: 'Close', kind: 'alt', value: null }] });
      setTimeout(function () {
        var m = document.querySelector('.modal'); if (!m) return;
        m.addEventListener('click', function (e) {
          var b = e.target.closest('[data-pk]'); if (!b) return; var k = b.dataset.pk, x = m.querySelector('[data-x]'); if (x) x.click();
          setTimeout(function () {
            if (k === 'sheets') printSheets(vis, 'Issue sheets');
            else if (k === 'slips') printSlips(vis, 'Open requests');
            else if (k === 'pick') { var h = pickListHtml(vis); if (!h) return toast('No open station requests to pick', true); printHtml('Pick list', h, 'A4'); }
            else printHtml('Blank issue sheet', blankSheet(), 'A4');
          }, 80);
        });
      }, 0);
    };
  };

  /* ---------- Buy list: see every product first, tick what needs buying, then work the list by supplier ---------- */
  var LIST_W = [26, 9, 14, 8, 19, 16, 8], PICK_W = [34, 10, 10, 12, 16, 18];
  function urg(i) { return i.status === 'CRITICAL' ? 0 : i.status === 'LOW' ? 1 : i.status === 'EMPTY' ? 3 : 2; }
  function bucket(i) { return ['CRITICAL', 'LOW', 'OK', 'EMPTY'][urg(i) === 3 ? 3 : urg(i)]; }
  function ratio(i) { var r = Number(i.reorder_point); return r > 0 ? Number(i.current_stock) / r : 1e9; }
  function byName(a, b) { return String(a.name).localeCompare(String(b.name)); }
  function sorter(key, sm) {
    var f = {
      urgency: function (a, b) { return urg(a) - urg(b) || (Number(a.current_stock) > 0) - (Number(b.current_stock) > 0) || ratio(a) - ratio(b) || Number(a.current_stock) - Number(b.current_stock) || byName(a, b); },
      low: function (a, b) { return Number(a.current_stock) - Number(b.current_stock) || byName(a, b); },
      high: function (a, b) { return Number(b.current_stock) - Number(a.current_stock) || byName(a, b); },
      name: byName,
      cat: function (a, b) { return String(a.category || '~').localeCompare(String(b.category || '~')) || byName(a, b); },
      loc: function (a, b) { var x = (a.stocked_at || []).join(' / ') || '~', y = (b.stocked_at || []).join(' / ') || '~'; return x.localeCompare(y) || byName(a, b); },
      sup: function (a, b) { return String((sm || {})[a.supplier_id] || '~').localeCompare(String((sm || {})[b.supplier_id] || '~')) || byName(a, b); }
    };
    return f[key] || f.urgency;
  }
  var SORT_OPTS = [{ value: 'low', label: 'Sort: stock, lowest first' }, { value: 'high', label: 'Sort: stock, highest first' }, { value: 'name', label: 'Sort: name A–Z' }, { value: 'loc', label: 'Sort: stock room' }, { value: 'cat', label: 'Sort: category' }, { value: 'sup', label: 'Sort: supplier' }];
  V.buy = async function (box) {
    await R.loadCatalog(true);
    var sups = await R.suppliers(), sm = supMap(), st = F.buy;
    var purs = await q(R.requestSelect('Purchase'));
    var KEY = 'rb_buy_' + (S.user && S.user.id);
    if (!st.loaded) {
      st.loaded = true; st.sel = {}; st.lineQty = {}; st.actual = {}; st.view = ''; st.mode = '';
      try { var sv = JSON.parse(localStorage.getItem(KEY) || '{}'); if (sv.v === 3) { st.sel = sv.sel || {}; st.lineQty = sv.lineQty || {}; st.actual = sv.actual || {}; st.mode = sv.mode || ''; } } catch (e) { /* start empty */ }
    }
    function persist() { try { localStorage.setItem(KEY, JSON.stringify({ v: 3, sel: st.sel, lineQty: st.lineQty, actual: st.actual, mode: st.mode })); } catch (e) { /* storage unavailable */ } }
    var asked = {};
    purs.forEach(function (p) {
      R.openLines(p).forEach(function (l) {
        var a = asked[l.item_id] || (asked[l.item_id] = { qty: 0, who: [], reqs: [] });
        a.qty += Number(l.remaining_qty); if (p.requester_name && a.who.indexOf(p.requester_name) < 0) a.who.push(p.requester_name);
        a.reqs.push({ id: p.id, who: p.requester_name || 'staff', qty: Number(l.remaining_qty) });
      });
    });
    function askText(a) { return a.reqs.map(function (x) { return x.id + ' · ' + x.who + ' · ' + fmt(x.qty); }).join('  |  '); }
    function defQty(i) { return String(R.suggested(i)); }
    Object.keys(st.sel).forEach(function (id) { var it = S.map.get(id); if (!it || !it.active) delete st.sel[id]; });
    persist();
    R.afterReceive = function (ids) {
      ids.forEach(function (id) { delete st.sel[id]; delete st.actual['I' + id]; });
      purs.forEach(function (p) { (p.request_items || []).forEach(function (l) { if (ids.indexOf(l.item_id) >= 0) { delete st.actual['L' + l.id]; delete st.lineQty['L' + l.id]; } }); });
      persist();
    };
    var all = S.items.filter(function (i) { return i.active && inSec(i); });
    var nsel = function () { return entries().length; };
    function alt(i) { return [sm[i.alt_supplier_1_id], sm[i.alt_supplier_2_id]].filter(Boolean).join(', '); }
    st.view = 'pick'; // always open on the full product list; "To buy" is one tap away
    st.pst = st.pst || ''; st.sort = st.sort || '';

    box.innerHTML = '<div><span id="bact" class="row"></span><div class="seg" id="bseg"><button data-v="pick">All products</button><button data-v="list">To buy <b id="bnum"></b></button></div><p class="muted" id="bn" style="margin:10px 0 0"></p></div><div id="bbody"></div>';
    var body = $('#bbody', box);
    function head() {
      $('#bnum', box).textContent = nsel();
      box.querySelectorAll('#bseg button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === st.view); });
    }
    $('#bseg', box).onclick = function (e) { var b = e.target.closest('button[data-v]'); if (b) { st.view = b.dataset.v; render(); } };

    /* ---- step 1: every product, with filters and sorters ---- */
    function pick() {
      var tally = { '': all.length, CRITICAL: 0, LOW: 0, OK: 0, EMPTY: 0, ASKED: 0 };
      all.forEach(function (i) { tally[bucket(i)] += 1; if (asked[i.id]) tally.ASKED += 1; });
      var CH = [['', 'Any status', null], ['CRITICAL', 'Critical / out', 'var(--crit)'], ['LOW', 'Low', 'var(--warn)'], ['OK', 'In stock', 'var(--ok)'], ['EMPTY', 'Not stocked', 'var(--line2)'], ['ASKED', 'Asked by staff', 'var(--accent)']];
      body.innerHTML = secBar() + '<div class="chips" id="bch"></div>' +
        fbar([{ t: 's', k: 'q', ph: 'Search item…' }, { t: 'c', k: 'cat', ph: 'All categories', o: cats() }, { t: 'c', k: 'loc', ph: 'All stock rooms', o: flat('stocked_at') }, { t: 'c', k: 'sup', ph: 'All suppliers', o: sups.map(function (s) { return { value: s.id, label: s.name }; }) }, { t: 'c', k: 'sort', ph: 'Sort: urgent first', o: SORT_OPTS }], st) +
        '<div class="selbar"><button class="tlink" id="bsl"></button><button class="tlink" id="bss">Select all shown</button><button class="tlink" id="bsc">Clear</button></div>' +
        '<div class="card tbl"><table class="fx"><colgroup>' + PICK_W.map(function (w) { return '<col style="width:' + w + '%">'; }).join('') + '</colgroup><thead><tr><th>Item</th><th class="num">In stock</th><th class="num">Reorder at</th><th>Status</th><th>Supplier</th><th class="num">Order qty</th></tr></thead><tbody id="bp2"></tbody></table></div><div class="nfoot"><p class="muted" id="bpn"></p><button class="btn" id="bgo"></button></div>';
      var shown = [];
      function chips() { $('#bch', box).innerHTML = CH.map(function (c) { return '<button class="chip' + (st.pst === c[0] ? ' on' : '') + '" data-ch="' + c[0] + '">' + (c[2] ? '<i style="background:' + c[2] + '"></i>' : '') + c[1] + ' <b>' + tally[c[0]] + '</b></button>'; }).join(''); }
      function row(i) {
        var on = Object.prototype.hasOwnProperty.call(st.sel, i.id), a = asked[i.id];
        return '<tr class="click' + (on ? ' sel' : '') + '" data-pick="' + i.id + '"><td><label class="pickc"><input type="checkbox"' + (on ? ' checked' : '') + ' aria-label="Select ' + esc(i.name) + '"><span class="cell-name"><span><b>' + esc(i.name) + '</b><span>' + esc(i.category || '') + '</span>' +
          (a ? '<span class="askb">' + a.reqs.map(function (x) { return esc(x.id) + ' · ' + esc(x.who) + ' · ' + fmt(x.qty); }).join('<br>') + '</span>' : '') + '</span></span></label></td>' +
          '<td class="num">' + fmt(i.current_stock) + ' <span class="muted">' + esc(i.unit || '') + '</span></td><td class="num">' + (i.reorder_point != null ? fmt(i.reorder_point) : '—') + '</td><td>' + pill(i.status) + '</td><td>' + esc(sm[i.supplier_id] || '—') + '</td>' +
          '<td class="num' + (on ? '' : ' off') + '">' + (on ? '<input type="number" min="0" step="any" inputmode="decimal" data-qty="' + i.id + '" value="' + esc(st.sel[i.id]) + '" aria-label="Order qty">' : '<span class="muted">—</span>') + '</td></tr>';
      }
      function draw() {
        shown = all.filter(function (i) {
          if (!hit(i, { q: st.q, cat: st.cat, sup: st.sup, loc: st.loc })) return false;
          if (st.pst === 'ASKED') return !!asked[i.id];
          if (st.pst) return bucket(i) === st.pst;
          return true;
        }).sort(sorter(st.sort || 'urgency', sm));
        $('#bp2', box).innerHTML = shown.map(row).join('') || '<tr><td colspan="6">' + R.ui.empty('search', 'No items match', 'Try a different search or clear a filter.') + '</td></tr>';
        $('#bpn', box).textContent = shown.length + ' of ' + all.length + ' products shown';
        var lowN = all.filter(function (i) { return urg(i) < 2; }).length;
        $('#bsl', box).textContent = 'Select low & critical (' + lowN + ')';
        $('#bgo', box).textContent = nsel() ? 'Review buy list (' + nsel() + ')' : 'Nothing selected yet';
        $('#bgo', box).disabled = !nsel();
        chips(); head();
      }
      function toggle(id, on) { if (on) st.sel[id] = st.sel[id] || defQty(S.map.get(id)); else delete st.sel[id]; persist(); }
      body.onclick = function (e) {
        var c = e.target.closest('[data-ch]'); if (c) { st.pst = c.dataset.ch; draw(); return; }
        if (e.target.closest('.numstep,input[type=number]')) return;
        var tr = e.target.closest('tr[data-pick]'); if (!tr) return;
        var id = tr.dataset.pick, cb = $('input[type=checkbox]', tr);
        var now = e.target === cb ? cb.checked : !Object.prototype.hasOwnProperty.call(st.sel, id);
        toggle(id, now);
        var fresh = document.createElement('tbody'); fresh.innerHTML = row(S.map.get(id));
        tr.replaceWith(fresh.firstChild); $('#bgo', box).textContent = nsel() ? 'Review buy list (' + nsel() + ')' : 'Nothing selected yet'; $('#bgo', box).disabled = !nsel(); head();
        if (now) { var qi = body.querySelector('input[data-qty="' + id + '"]'); if (qi) { qi.focus(); qi.select(); } }
      };
      body.addEventListener('input', function (e) { var el = e.target.closest('[data-qty]'); if (el) { st.sel[el.dataset.qty] = el.value; persist(); } });
      $('#bsl', box).onclick = function () { all.filter(function (i) { return urg(i) < 2; }).forEach(function (i) { toggle(i.id, true); }); draw(); };
      $('#bss', box).onclick = function () { shown.forEach(function (i) { toggle(i.id, true); }); draw(); };
      $('#bsc', box).onclick = function () { st.sel = {}; persist(); draw(); };
      $('#bgo', box).onclick = function () { st.view = 'list'; render(); };
      wire(box, st, draw); wireSec(body); draw();
    }

    /* ---- step 2: everything to buy. Staff purchase requests keep their own lines (never merged); your own ticks sit beside them ---- */
    var MODES = [['sup', 'By supplier'], ['all', 'One list'], ['req', 'By request']];
    var COLDEF = { item: ['Item', 0], sup: ['Supplier', 0], stock: ['In stock', 1], qty: ['Order qty', 1], unit: ['Unit', 0], alt: ['Alternative supplier', 0], act: ['Actual bought qty', 1], rm: ['', 0] };
    var LAYOUT = { sup: [['item', 26], ['stock', 9], ['qty', 14], ['unit', 8], ['alt', 19], ['act', 16], ['rm', 8]], all: [['item', 23], ['sup', 14], ['stock', 8], ['qty', 14], ['unit', 7], ['alt', 15], ['act', 14], ['rm', 5]], req: [['item', 28], ['sup', 16], ['stock', 9], ['qty', 15], ['unit', 8], ['act', 16], ['rm', 8]] };
    function entries() {
      var out = [];
      purs.slice().sort(function (a, b) { return String(a.created_at).localeCompare(String(b.created_at)); }).forEach(function (p) {
        R.openLines(p).forEach(function (l) { var it = S.map.get(l.item_id); if (!it) return; var k = 'L' + l.id; out.push({ key: k, item: it, qty: st.lineQty[k] != null ? st.lineQty[k] : String(l.remaining_qty), req: p, line: l }); });
      });
      Object.keys(st.sel).forEach(function (id) { var it = S.map.get(id); if (it) out.push({ key: 'I' + id, item: it, qty: st.sel[id], req: null }); });
      return out;
    }
    function boughtOf(e) { return st.actual[e.key] == null ? '' : st.actual[e.key]; }
    function list() {
      var es = entries().filter(function (e) { return inSec(e.item); }); st.mode = st.mode || 'sup';
      body.innerHTML = secBar() + '<div class="seg" id="bmode">' + MODES.map(function (m) { return '<button data-m="' + m[0] + '" class="' + (st.mode === m[0] ? 'on' : '') + '">' + m[1] + '</button>'; }).join('') + '</div><div id="bg"></div>';
      var out = $('#bg', box), nreq = purs.filter(function (p) { return R.openLines(p).length; }).length;
      $('#bn', box).textContent = es.length + ' line(s) to buy · ' + nreq + ' staff request(s)';
      wireSec(body);
      $('#bmode', box).onclick = function (ev) { var b = ev.target.closest('button[data-m]'); if (b) { st.mode = b.dataset.m; persist(); list(); } };
      // groups for the chosen view
      var groups = [];
      if (st.mode === 'sup') { var g = {}; es.forEach(function (e) { var k = sm[e.item.supplier_id] || 'No supplier set'; (g[k] = g[k] || []).push(e); }); groups = Object.keys(g).sort().map(function (k) { return { title: k, es: g[k], kind: 'sup' }; }); }
      else if (st.mode === 'all') groups = es.length ? [{ title: 'All items', es: es, kind: 'all' }] : [];
      else {
        purs.forEach(function (p) { var ge = es.filter(function (e) { return e.req && e.req.id === p.id; }); if (ge.length) groups.push({ title: p.id + ' · ' + (p.requester_name || 'staff'), sub: when(p.created_at) + ' · ' + p.status + (p.notes ? ' · ' + p.notes : ''), es: ge, kind: 'req', req: p }); });
        var own = es.filter(function (e) { return !e.req; }); if (own.length) groups.push({ title: 'Added by procurement', sub: 'Ticked in All products', es: own, kind: 'own' });
      }
      var lay = LAYOUT[st.mode];
      function cellFor(c, e) {
        var i = e.item;
        if (c === 'item') return '<td>' + esc(i.name) + (e.req && st.mode !== 'req' ? '<div class="askb">' + esc(e.req.id) + ' · ' + esc(e.req.requester_name || 'staff') + '</div>' : '') + '</td>';
        if (c === 'sup') return '<td>' + esc(sm[i.supplier_id] || '—') + '</td>';
        if (c === 'stock') return '<td class="num">' + fmt(i.current_stock) + '</td>';
        if (c === 'qty') return '<td class="num"><input type="number" min="0" step="any" inputmode="decimal" data-ek="' + e.key + '" value="' + esc(e.qty) + '" aria-label="Order qty"></td>';
        if (c === 'unit') return '<td>' + esc(R.unitFor(i)) + '</td>';
        if (c === 'alt') return '<td>' + esc(alt(i)) + '</td>';
        if (c === 'act') return '<td class="num"><input type="number" min="0" step="any" inputmode="decimal" data-act="' + e.key + '" value="' + esc(boughtOf(e)) + '" aria-label="Actual bought qty"></td>';
        return '<td>' + (e.req ? lineBtns(e.line, e.req.status) : '<button class="icon-btn" data-un="' + i.id + '" aria-label="Remove from list" type="button">' + R.icon('x') + '</button>') + '</td>';
      }
      function textOf(c, e) { var i = e.item; return c === 'item' ? i.name : c === 'sup' ? (sm[i.supplier_id] || '') : c === 'stock' ? fmt(i.current_stock) : c === 'qty' ? fmt(e.qty) : c === 'unit' ? R.unitFor(i) : c === 'alt' ? alt(i) : c === 'act' ? boughtOf(e) : ''; }
      function docTable(ges, mode) {
        var L = mode === 'sup' ? [['item', 28], ['stock', 10], ['qty', 12], ['unit', 10], ['alt', 22], ['act', 18]] : mode === 'all' ? [['item', 24], ['sup', 15], ['stock', 9], ['qty', 11], ['unit', 8], ['alt', 17], ['act', 16]] : [['item', 32], ['sup', 18], ['stock', 10], ['qty', 12], ['unit', 10], ['act', 18]];
        var head = L.map(function (c) { return COLDEF[c[0]][0]; });
        var rows = ges.map(function (e) { return L.map(function (c) { return textOf(c[0], e); }); });
        var num = []; L.forEach(function (c, k) { if (['stock', 'qty', 'act'].indexOf(c[0]) >= 0) num.push(k); });
        return table(head, rows, num, L.map(function (c) { return c[1]; }));
      }
      function docFor(gs) {
        if (st.mode === 'req') return gs.map(function (g) { return '<div class="slip">' + docHead(g.req ? 'Purchase Request ' + g.req.id : 'Purchase list (procurement)', (g.req ? 'Requested by ' + (g.req.requester_name || 'staff') + ' · ' : '') + (g.sub || '')) + docTable(g.es, 'req') + '<p class="sig">Prepared / checked by: ____________________</p></div>'; }).join('');
        return docHead(secTitle('Procurement Buy List'), today()) + gs.map(function (g) { return (st.mode === 'sup' ? '<h2>' + esc(g.title) + '</h2>' : '') + docTable(g.es, st.mode); }).join('') + '<p class="sig">Prepared / checked by: ____________________</p>';
      }
      function copyText(g) { return g.title + '\n' + g.es.map(function (e) { return '- ' + e.item.name + ': ' + fmt(e.qty) + ' ' + R.unitFor(e.item) + (e.req ? ' (' + e.req.id + ')' : ''); }).join('\n'); }
      if (!groups.length) out.innerHTML = '<div class="card">' + R.ui.empty('buy', 'Nothing to buy yet', 'Staff buy requests appear here by themselves. For anything else, tick products in All products.', '<button class="btn alt" id="bto" style="margin-top:14px">Choose items</button>') + '</div>';
      var bto = $('#bto', box); if (bto) bto.onclick = function () { st.view = 'pick'; render(); };
      groups.forEach(function (g) {
        var c = document.createElement('div'); c.className = 'card';
        c.innerHTML = '<div class="row"><div class="grow"><h2 style="margin:0">' + esc(g.title) + '</h2>' + (g.sub ? '<p class="muted" style="margin:4px 0 0">' + esc(g.sub) + '</p>' : '') + '</div><button class="btn alt sm" data-p>Print</button><button class="btn alt sm" data-c>Copy</button>' + (navigator.share ? '<button class="btn alt sm" data-sh>Share</button>' : '') + '<button class="btn sm" data-r>Received</button>' + (g.req ? adminBtns(g.req.id, g.req.status) : '') + '</div><div class="tbl"><table class="fx"><colgroup>' + lay.map(function (x) { return '<col style="width:' + x[1] + '%">'; }).join('') + '</colgroup><thead><tr>' +
          lay.map(function (x) { return '<th' + (COLDEF[x[0]][1] ? ' class="num"' : '') + '>' + esc(COLDEF[x[0]][0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          g.es.map(function (e) { return '<tr class="click" data-item="' + e.item.id + '">' + lay.map(function (x) { return cellFor(x[0], e); }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
        $('[data-p]', c).onclick = function () { printHtml(g.title, docFor([g]), 'A4'); };
        $('[data-c]', c).onclick = function () { var t = copyText(g); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Copied'); }, function () { R.ui.copy(t); }); };
        var sh = $('[data-sh]', c); if (sh) sh.onclick = function () { navigator.share({ title: 'Buy list · ' + g.title, text: copyText(g) }).catch(function () { /* cancelled */ }); };
        $('[data-r]', c).onclick = function () {
          var sum = {}, order = [];
          g.es.forEach(function (e) { var v = Number(boughtOf(e)); if (!(v > 0)) return; if (!sum[e.item.id]) { sum[e.item.id] = { item: e.item, qty: 0 }; order.push(e.item.id); } sum[e.item.id].qty += v; });
          if (!order.length) return toast('Type the actual bought quantities first', true);
          var lines = order.map(function (id) { return sum[id]; });
          R.ui.popup({ title: 'Receive into stock', icon: 'receive', tone: 'accent',
            body: '<p class="muted" style="margin:0 0 8px">' + esc(g.title) + ' · ' + lines.length + ' item(s). Stock goes up as soon as you confirm.</p><div class="alist">' + lines.map(function (l) { return '<div class="arow" style="cursor:default"><span class="grow"><b>' + esc(l.item.name) + '</b></span><b>+' + fmt(l.qty) + ' ' + esc(l.item.unit || '') + '</b></div>'; }).join('') + '</div><label>Note (e.g. invoice no.)</label><input id="rcn" placeholder="Optional">',
            actions: [{ label: 'Cancel', kind: 'alt', value: null }, { label: 'Receive', icon: 'check', kind: 'primary-go', run: async function (m) {
              var note = $('#rcn', m).value.trim(), jobs = [];
              if (g.kind === 'sup' || g.req) {
                var sn = g.kind === 'sup' ? (g.title === 'No supplier set' ? '' : g.title) : (function () { var u = uniq(lines.map(function (l) { return sm[l.item.supplier_id] || ''; })); return u.length === 1 ? u[0] : ''; })();
                jobs.push({ sup: sn, ls: lines });
              } else {
                var bys = {}; lines.forEach(function (l) { var k = sm[l.item.supplier_id] || ''; (bys[k] = bys[k] || []).push(l); });
                Object.keys(bys).forEach(function (k) { jobs.push({ sup: k, ls: bys[k] }); });
              }
              var done = [];
              for (var n = 0; n < jobs.length; n++) {
                await rpc('receive_stock', { p_supplier: jobs[n].sup, p_ref: g.req ? g.req.id : '', p_note: note, p_lines: jobs[n].ls.map(function (l) { return { item_id: l.item.id, qty: l.qty }; }) });
                jobs[n].ls.forEach(function (l) { done.push(l.item.id); });
                if (R.afterReceive) R.afterReceive(done);
              }
              await R.loadCatalog(true); toast('Received · ' + done.length + ' item(s) added to stock'); R.show('buy'); return true;
            } }] });
        };
        out.appendChild(c);
      });
      if (!out.dataset.adm) { out.dataset.adm = '1'; bindAdmin(out, function () { return R.show('buy'); }); }
      out.onclick = function (ev) {
        var u = ev.target.closest('[data-un]'); if (u) { delete st.sel[u.dataset.un]; delete st.actual['I' + u.dataset.un]; persist(); list(); head(); return; }
        if (ev.target.closest('input,button,select,a,.numstep')) return;
        var tr = ev.target.closest('tr[data-item]'); if (tr) R.openItem(tr.dataset.item);
      };
      out.oninput = function (ev) {
        var a = ev.target.closest('[data-act]'); if (a) { st.actual[a.dataset.act] = a.value; persist(); return; }
        var qn = ev.target.closest('[data-ek]'); if (!qn) return; var k = qn.dataset.ek;
        if (k.charAt(0) === 'L') st.lineQty[k] = qn.value; else st.sel[k.slice(1)] = qn.value; persist();
      };
      $('#bact', box).innerHTML = '<button class="btn alt sm" id="bp">Print all</button><button class="btn alt sm" id="bc">CSV</button>';
      $('#bp', box).onclick = function () { if (!groups.length) return toast('Nothing to print yet', true); printHtml('Buy list', docFor(groups), 'A4'); };
      $('#bc', box).onclick = function () { csv('buy-list-' + today() + '.csv', [['Supplier', 'Item', 'In stock', 'Order qty', 'Unit', 'Alternative supplier', 'Actual bought qty']].concat(es.map(function (e) { return [sm[e.item.supplier_id] || '', e.item.name, fmt(e.item.current_stock), fmt(e.qty), R.unitFor(e.item), alt(e.item), boughtOf(e)]; }))); };
      head();
    }
    function render() { $('#bact', box).innerHTML = ''; if (st.view === 'list') list(); else { $('#bn', box).textContent = 'Tick what you need to buy. Staff requests are already under To buy.'; pick(); } $('#bn', box).classList.toggle('pickhint', st.view !== 'list'); head(); }
    render();
  };


  /* ---------- Production log: ingredients used -> product made (commissary), with optional recipes ---------- */
  V.prod = async function (box) {
    await R.loadCatalog(true);
    var res = await Promise.all([
      q(sb.from('recipes').select('id,name,output_item_id,output_qty,notes,recipe_inputs(item_id,qty)').eq('active', true).order('name')),
      q(sb.from('productions').select('id,ts,user_name,recipe_name,output_item_id,output_qty,expected_qty,note,production_inputs(item_id,qty)').order('ts', { ascending: false }).limit(15))
    ]);
    var recs = res[0], hist = res[1], st = F.prod, act_ = S.items.filter(function (i) { return i.active; });
    function byName(v) { var t = String(v || '').trim().toUpperCase(); return act_.filter(function (i) { return String(i.name).toUpperCase() === t; })[0]; }
    var names = act_.slice().sort(function (a, b) { return (R.secOf(b) === 'Commissary') - (R.secOf(a) === 'Commissary') || String(a.name).localeCompare(String(b.name)); });
    var dl = '<datalist id="ppl">' + names.map(function (i) { return '<option value="' + esc(i.name) + '">'; }).join('') + '</datalist>';
    function recLine(rc) {
      var out = S.map.get(rc.output_item_id);
      return '<div class="item"><div class="grow"><b>' + esc(rc.name) + '</b><div class="muted">' + fmt(rc.output_qty) + ' ' + esc(out ? out.unit || '' : '') + ' ' + esc(out ? out.name : '') + ' ← ' + rc.recipe_inputs.map(function (x) { var it = S.map.get(x.item_id); return fmt(x.qty) + ' ' + esc(it ? (it.unit || '') + ' ' + it.name : '?'); }).join(', ') + '</div></div>' +
        '<button class="btn alt sm" data-redit="' + rc.id + '">Edit</button><button class="btn alt sm" data-rdel="' + rc.id + '">Remove</button></div>';
    }
    box.innerHTML = dl +
      '<div class="card"><div class="row"><h2 class="grow">Record a batch</h2></div><p class="muted" style="margin:0 0 4px">Ingredients used come out of stock and the product made goes in, in one step.</p>' +
      '<label for="prc">Recipe (optional)</label><select id="prc">' + opts(recs.map(function (x) { return { value: x.id, label: x.name }; }), st.recipe || '', 'No recipe: I will type what I used') + '</select>' +
      '<div class="row" style="align-items:flex-end;margin-top:6px"><div class="field" style="flex:2;min-width:200px"><label for="pp">Product made</label><input id="pp" list="ppl" autocomplete="off" placeholder="Type to search, e.g. SIOMAI"></div>' +
      '<div class="field" id="prb" style="flex:0 0 auto;min-width:0"><label for="pbn">Batches</label><input id="pbn" type="number" min="1" step="any" inputmode="decimal" value="' + esc(st.batches || 1) + '"></div>' +
      '<div class="field" style="flex:0 0 auto;min-width:0"><label for="pq">Actual quantity made</label><input id="pq" type="number" min="0" step="any" inputmode="decimal" placeholder="0"></div></div>' +
      '<p class="muted" id="pyd" style="margin:8px 0 0"></p>' +
      '<label>Ingredients used</label><div id="lb"></div><p id="psh" style="margin:6px 0 0;color:var(--crit);font-weight:600"></p>' +
      '<label for="pn">Note (optional)</label><input id="pn" placeholder="e.g. batch for weekend"><div style="margin-top:12px"><button class="btn" id="pgo">Record batch</button></div></div>' +
      '<div class="card"><div class="row"><h2 class="grow">Recipes</h2><button class="btn alt sm" id="rnew">New recipe</button></div>' +
      (recs.length ? '<div class="list">' + recs.map(recLine).join('') + '</div>' : R.ui.empty('prod', 'No recipes yet', 'Save the ingredients of a product once, then record a batch in two taps.')) + '</div>' +
      '<div class="card"><h2>Recent batches</h2>' + (hist.length ? '<div class="list">' + hist.map(function (h) {
        var out = S.map.get(h.output_item_id), y = h.expected_qty ? Math.round(h.output_qty / h.expected_qty * 100) : null;
        return '<div class="item"><div class="grow"><b>' + esc(out ? out.name : '?') + ' · ' + fmt(h.output_qty) + ' ' + esc(out ? out.unit || '' : '') + '</b> ' + (y != null ? '<span class="pill ' + (y < 90 ? 'Pending' : 'OK') + '">' + y + '% of ' + fmt(h.expected_qty) + '</span>' : '') +
          '<div class="muted">' + esc(h.id) + ' · ' + esc(when(h.ts)) + ' · ' + esc(h.user_name || '') + (h.recipe_name ? ' · ' + esc(h.recipe_name) : '') + '</div><div class="muted">Used: ' + h.production_inputs.map(function (x) { var it = S.map.get(x.item_id); return fmt(x.qty) + ' ' + esc(it ? (it.unit || '') + ' ' + it.name : '?'); }).join(', ') + (h.note ? ' · ' + esc(h.note) : '') + '</div></div></div>';
      }).join('') + '</div>' : R.ui.empty('history', 'No batches yet', 'Recorded batches appear here with their yield.')) + '</div>';
    var lb = R.lineBuilder($('#lb', box), { stock: true, noNew: true, key: 'prod' });
    function curRecipe() { var id = $('#prc', box).value; return recs.filter(function (x) { return x.id === id; })[0]; }
    function expected() { var rc = curRecipe(); return rc ? rc.output_qty * (Number($('#pbn', box).value) || 1) : null; }
    function check() {
      var short = [];
      lb.lines.forEach(function (l) { if (Number(l.qty) > Number(l.item.current_stock)) short.push(l.item.name + ' (have ' + fmt(l.item.current_stock) + ', need ' + fmt(l.qty) + ')'); });
      $('#psh', box).textContent = short.length ? 'Not enough in stock: ' + short.join('; ') : '';
      var ex = expected(), got = Number($('#pq', box).value);
      $('#pyd', box).textContent = ex ? 'Expected ' + fmt(ex) + (got ? ' · you made ' + fmt(got) + ' = ' + Math.round(got / ex * 100) + '% yield' : '') : '';
      $('#prb', box).style.display = curRecipe() ? '' : 'none';
    }
    function applyRecipe() {
      var rc = curRecipe(); st.recipe = rc ? rc.id : '';
      if (rc) {
        var b = Number($('#pbn', box).value) || 1, out = S.map.get(rc.output_item_id);
        $('#pp', box).value = out ? out.name : ''; $('#pq', box).value = String(Math.round(rc.output_qty * b * 1000) / 1000);
        lb.set(rc.recipe_inputs.map(function (x) { return { item: S.map.get(x.item_id), qty: String(Math.round(x.qty * b * 1000) / 1000) }; }).filter(function (x) { return x.item; }));
      }
      check();
    }
    $('#prc', box).onchange = function () { $('#pbn', box).value = 1; st.batches = 1; applyRecipe(); };
    $('#pbn', box).oninput = function () { st.batches = $('#pbn', box).value; applyRecipe(); };
    box.addEventListener('input', function (e) { if (e.target.closest('#lb') || e.target.id === 'pq') check(); });
    box.addEventListener('click', function (e) { if (e.target.closest('#lb')) setTimeout(check, 0); });
    check();
    $('#pgo', box).onclick = function (ev) {
      act(ev.currentTarget, async function () {
        var out = byName($('#pp', box).value); if (!out) throw new Error('Pick the product from the list');
        var made = Number($('#pq', box).value); if (!(made > 0)) throw new Error('Enter how much was made');
        var ls = lb.lines.map(function (l) { return { item_id: l.item.id, qty: +l.qty }; }); if (!ls.length) throw new Error('Add the ingredients used, with quantities');
        var rc = curRecipe();
        var id = await rpc('log_production', { p_output_item: out.id, p_output_qty: made, p_inputs: ls, p_recipe: rc ? rc.id : null, p_expected: expected(), p_note: $('#pn', box).value.trim() || null });
        lb.reset(); st.recipe = ''; toast('Recorded · ' + id + ' · ' + out.name + ' +' + fmt(made)); await R.loadCatalog(true); R.show('prod');
      });
    };
    function editor(rc) {
      var lbR = null;
      var p = R.ui.popup({ title: rc ? 'Edit recipe' : 'New recipe', icon: 'prod', tone: 'accent',
        body: '<label for="rn1">Recipe name</label><input id="rn1" value="' + esc(rc ? rc.name : '') + '" placeholder="e.g. Siomai (1 batch)"><div class="row" style="align-items:flex-end"><div class="field" style="flex:2;min-width:180px"><label for="rp1">Product made</label><input id="rp1" list="ppl" autocomplete="off" value="' + esc(rc && S.map.get(rc.output_item_id) ? S.map.get(rc.output_item_id).name : '') + '" placeholder="Type to search"></div><div class="field" style="flex:0 0 auto;min-width:0"><label for="rq1">One batch makes</label><input id="rq1" type="number" min="0" step="any" inputmode="decimal" value="' + esc(rc ? rc.output_qty : '') + '"></div></div><label>Ingredients for one batch</label><div id="rlb"></div><label for="rno">Notes (optional)</label><input id="rno" value="' + esc(rc && rc.notes || '') + '">',
        actions: [{ label: 'Cancel', kind: 'alt', value: null }, { label: 'Save recipe', icon: 'check', kind: 'primary-go', run: async function (m) {
          var out = byName($('#rp1', m).value); if (!out) throw new Error('Pick the product from the list');
          var ls = lbR.lines.map(function (l) { return { item_id: l.item.id, qty: +l.qty }; });
          await rpc('save_recipe', { p_id: rc ? rc.id : null, p_name: $('#rn1', m).value, p_output_item: out.id, p_output_qty: Number($('#rq1', m).value), p_inputs: ls, p_notes: $('#rno', m).value });
          toast('Recipe saved'); R.show('prod'); return true;
        } }] });
      setTimeout(function () {
        var m = document.querySelector('.modal'); if (!m) return;
        $('.sheet', m).style.maxWidth = '640px';
        lbR = R.lineBuilder($('#rlb', m), { stock: false, noNew: true });
        if (rc) lbR.set(rc.recipe_inputs.map(function (x) { return { item: S.map.get(x.item_id), qty: String(x.qty) }; }).filter(function (x) { return x.item; }));
      }, 0);
      return p;
    }
    $('#rnew', box).onclick = function () { editor(null); };
    box.addEventListener('click', function (e) {
      var ed = e.target.closest('[data-redit]'), dl2 = e.target.closest('[data-rdel]');
      if (ed) editor(recs.filter(function (x) { return x.id === ed.dataset.redit; })[0]);
      if (dl2) R.ui.confirm('Remove this recipe? Batches already recorded stay in the log.', { title: 'Remove recipe', danger: true, ok: 'Remove' }).then(function (ok) { if (ok) act(dl2, async function () { await q(sb.from('recipes').update({ active: false }).eq('id', dl2.dataset.rdel)); toast('Recipe removed'); R.show('prod'); }); });
    });
  };

  /* ---------- Count (stock room adjusts; stations are snapshot logs) ---------- */
  V.count = async function (box) {
    await R.loadCatalog(true);
    var sts = await R.stations(), st = F.count;
    box.innerHTML = '<div class="card"><label style="margin-top:0">Where are you counting?</label><select id="cw">' + opts([{ value: '', label: 'Stock room (adjusts stock)' }].concat(sts.map(function (s) { return { value: s, label: s + ' (log only)' }; })), st.where || '') + '</select>' +
      '<p class="muted" id="ch"></p></div>' + secBar() + fbar([{ t: 's', k: 'q', ph: 'Filter items…' }, { t: 'c', k: 'cat', ph: 'All categories', o: cats() }, { t: 'c', k: 'loc', ph: 'All stock rooms', o: flat('stocked_at') }], st) +
      '<div class="card tbl"><table class="one cnt"><thead><tr><th>Item</th><th class="num" id="sh">System</th><th class="num">Counted</th></tr></thead><tbody id="ct"></tbody></table></div><div class="nfoot"><p class="muted" id="cn"></p><button class="btn" id="cgo">Post count</button></div>';
    var items = S.items.filter(function (i) { return i.active && inSec(i); });
    function station() { return $('#cw', box).value; }
    st.counts = st.counts || {};
    function bucket() { var k = station() || '_room'; return st.counts[k] || (st.counts[k] = {}); }
    function tally() { var n = Object.keys(bucket()).length; $('#cn', box).textContent = n ? n + ' item(s) counted so far. They stay here while you search or filter.' : ''; }
    function draw() {
      var s = station(), keep = bucket();
      var list = items.filter(function (i) { return hit(i, st) && (!s || (i.used_by || []).indexOf(s) >= 0 || (i.used_by || []).indexOf('ALL') >= 0); });
      $('#sh', box).hidden = !!s;
      $('#ch', box).textContent = s ? 'Counts at a station are saved as a dated snapshot only. They do not change stock room quantities.' : 'Type the counted quantity for what you counted and leave the rest blank. Differences are posted as adjustments.';
      $('#ct', box).innerHTML = list.map(function (i) {
        return '<tr><td>' + esc(i.name) + '<div class="muted">' + esc(i.unit || '') + ' · ' + esc((i.stocked_at || []).join(' / ')) + '</div></td>' + (s ? '' : '<td class="num">' + fmt(i.current_stock) + '</td>') + '<td class="num"' + (s ? ' colspan="2"' : '') + '><input type="number" min="0" step="any" inputmode="decimal" data-id="' + i.id + '" data-sys="' + i.current_stock + '" value="' + esc(keep[i.id] == null ? '' : keep[i.id]) + '" style="width:92px"></td></tr>';
      }).join('') || '<tr><td class="muted">No items match.</td></tr>';
    }
    $('#cw', box).onchange = function () { st.where = station(); draw(); };
    $('#ct', box).addEventListener('input', function (e) { var el = e.target.closest('input[data-id]'); if (!el) return; if (el.value === '') delete bucket()[el.dataset.id]; else bucket()[el.dataset.id] = el.value; tally(); });
    wire(box, st, draw); wireSec(box); draw(); tally();
    $('#cgo', box).onclick = function (e) {
      act(e.currentTarget, async function () {
        var s = station();
        var bk = bucket(), ls = Object.keys(bk).map(function (id) { var it = S.map.get(id); return it ? { item_id: id, counted: +bk[id], diff: +bk[id] - Number(it.current_stock) } : null; }).filter(Boolean);
        if (!ls.length) throw new Error('Enter at least one counted quantity');
        if (s) {
          if (!(await R.ui.confirm('Save a snapshot of ' + ls.length + ' item(s) at ' + s + '? This is a log only and does not change stock.', { title: 'Save station snapshot', ok: 'Save snapshot' }))) return;
          var sid = await rpc('next_id', { p_prefix: 'SNP' });
          await q(sb.from('station_stock_snapshots').insert(ls.map(function (l) { return { snapshot_id: sid, location: s, item_id: l.item_id, counted_qty: l.counted, counted_by: S.profile.name }; })));
          toast('Snapshot saved · ' + sid);
        } else {
          var off = ls.filter(function (l) { return l.diff !== 0; }).length;
          if (!(await R.ui.confirm('Post ' + ls.length + ' counted item(s)? ' + off + ' differ from the system and will be adjusted.', { title: 'Post stock count', ok: 'Post count' }))) return;
          var id = await rpc('record_count', { p_lines: ls.map(function (l) { return { item_id: l.item_id, counted: l.counted }; }) });
          toast('Count posted · ' + id);
        }
        st.counts[s || '_room'] = {}; await R.loadCatalog(true); R.show('count');
      });
    };
  };

  /* ---------- History (filters, A6 print, csv) ---------- */
  V.history = async function (box, mine) {
    var sts = await R.stations(), st = F.hist, canMov = isOps();
    box.innerHTML = '' + fbar([{ t: 's', k: 'q', ph: 'ID, e.g. REQ-1104-1' }].concat(mine || !canMov ? [] : [{ t: 's', k: 'item', ph: 'Item name (movements)' }]).concat([
        { t: 'c', k: 'type', ph: 'Any type', o: [{ value: 'Transfer', label: 'Station request' }, { value: 'Purchase', label: 'Buy request' }] },
        { t: 'c', k: 'status', ph: 'Any status', o: ['Pending', 'Partial', 'Released', 'Received', 'Rejected', 'Cancelled'] }, { t: 'c', k: 'stn', ph: 'Any station', o: sts },
        { t: 'd', k: 'from', ph: 'From' }, { t: 'd', k: 'to', ph: 'To' }]), st) + '<div id="hr"></div><div class="row"><button class="tlink" id="hp">Print slips (A6)</button><button class="tlink" id="hc">Download CSV</button></div>';
    var out = $('#hr', box), last = { reqs: [], mv: [] }, timer;
    async function run() {
      out.innerHTML = '<div class="skeleton"></div>';
      var term = (st.q || '').trim().replace(/[%,()]/g, ''), item = (st.item || '').trim().replace(/[%,()]/g, '');
      var rq = sb.from('requests').select(REQSEL).order('created_at', { ascending: false }).limit(50);
      if (term) rq = rq.ilike('id', '%' + term + '%');
      if (st.type) rq = rq.eq('type', st.type);
      if (st.status) rq = rq.eq('status', st.status);
      if (st.stn) rq = rq.eq('station', st.stn);
      var b = st.from || st.to ? bounds(st.from || st.to, st.to || st.from) : null;
      if (st.from) rq = rq.gte('created_at', st.from + 'T00:00:00+08:00');
      if (st.to) rq = rq.lt('created_at', bounds(st.to, st.to)[1]);
      var jobs = [rq];
      var wantMov = canMov && (term || item || b);
      if (wantMov) {
        var mv = sb.from('stock_movements').select('ts,type,signed_qty,reference,station,supplier,user_name,items!inner(name,unit)').order('ts', { ascending: false }).limit(150);
        if (term) mv = mv.ilike('reference', '%' + term + '%');
        if (item) mv = mv.ilike('items.name', '%' + item + '%');
        if (b) mv = mv.gte('ts', b[0]).lt('ts', b[1]);
        jobs.push(mv);
      }
      var r = await Promise.all(jobs);
      if (r[0].error) { out.innerHTML = '<div class="card">' + esc(r[0].error.message) + '</div>'; return; }
      last.reqs = r[0].data || []; last.mv = (r[1] && r[1].data) || [];
      out.innerHTML = last.reqs.map(function (x) {
        return '<div class="card"><div class="row"><h2 class="grow">' + esc(x.id) + (x.station ? ' · ' + esc(x.station) : '') + '</h2>' + pill(x.status) + '</div>' +
          '<p class="muted">' + esc(x.requester_name || '') + ' · ' + esc(when(x.created_at)) + (x.notes ? ' · ' + esc(x.notes) : '') + '</p><div class="tbl"><table class="one"><tbody>' +
          (x.request_items || []).map(function (l) { return '<tr><td>' + esc(l.items ? l.items.name : '') + '</td><td class="num">' + fmt(l.fulfilled_qty) + ' / ' + fmt(l.requested_qty) + ' ' + esc(l.unit || '') + '</td><td>' + pill(l.status) + '</td>' + (R.role() === 'Admin' ? '<td>' + lineBtns(l, x.status) + '</td>' : '') + '</tr>'; }).join('') + '</tbody></table></div><div class="row links"><button class="tlink" data-p4="' + esc(x.id) + '">Print A4</button><button class="tlink" data-pr="' + esc(x.id) + '">Print A6</button>' + adminBtns(x.id, x.status) + '</div></div>';
      }).join('') || '<div class="card">' + R.ui.empty(mine ? 'req' : 'search', mine ? 'No requests yet' : 'No requests found', mine ? 'Open New request to send your first one.' : 'Try a different ID, status or date range.') + '</div>';
      if (last.mv.length) {
        out.insertAdjacentHTML('beforeend', '<div class="card"><h2>Stock movements (' + last.mv.length + ')</h2><div class="tbl"><table><tbody>' + last.mv.map(function (m) {
          return '<tr><td class="muted">' + esc(when(m.ts)) + '</td><td>' + esc(m.type) + '</td><td>' + esc(m.items ? m.items.name : '') + '</td><td class="num">' + (m.signed_qty > 0 ? '+' : '') + fmt(m.signed_qty) + '</td><td class="muted hm">' + esc(m.reference || '') + '</td></tr>';
        }).join('') + '</tbody></table></div></div>');
      }
    }
    function later() { clearTimeout(timer); timer = setTimeout(run, 250); }
    wire(box, st, later);
    out.addEventListener('click', function (e) {
      var p = e.target.closest('[data-pr]'), p4 = e.target.closest('[data-p4]');
      if (p) printSlips(last.reqs.filter(function (x) { return x.id === p.dataset.pr; }), p.dataset.pr);
      if (p4) printSheets(last.reqs.filter(function (x) { return x.id === p4.dataset.p4; }), p4.dataset.p4);
    });
    bindAdmin(out, run);
    $('#hp', box).onclick = function () { printSlips(last.reqs, 'Request slips'); };
    $('#hc', box).onclick = function () {
      var rows = [['Request', 'Type', 'Station', 'Requester', 'Status', 'Created', 'Item', 'Requested', 'Fulfilled', 'Unit']];
      last.reqs.forEach(function (x) { (x.request_items || []).forEach(function (l) { rows.push([x.id, x.type, x.station, x.requester_name, x.status, x.created_at, l.items && l.items.name, l.requested_qty, l.fulfilled_qty, l.unit]); }); });
      if (last.mv.length) { rows.push([]); rows.push(['When', 'Type', 'Item', 'Qty', 'Reference', 'Station', 'Supplier', 'User']); last.mv.forEach(function (m) { rows.push([m.ts, m.type, m.items && m.items.name, m.signed_qty, m.reference, m.station, m.supplier, m.user_name]); }); }
      csv('history-' + today() + '.csv', rows);
    };
    await run();
  };

  /* ---------- Reports (daily transactions, counts, waste, slips, stock levels) ---------- */
  V.reports = async function (box) {
    await R.loadCatalog(true);
    var st = F.rep; st.from = st.from || today(); st.to = st.to || today();
    box.innerHTML = '<div class="card"><h2>Reports</h2><div class="row"><label class="grow" style="margin:0">From<input type="date" id="rf" value="' + st.from + '"></label><label class="grow" style="margin:0">To<input type="date" id="rt" value="' + st.to + '"></label></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn" data-r="txn">Daily transactions</button><button class="btn" data-r="count">Stock counts</button><button class="btn" data-r="waste">Waste</button><button class="btn" data-r="slips">Request slips (A6)</button><button class="btn" data-r="levels">Stock levels</button></div></div><div id="ro"></div>';
    var out = $('#ro', box);
    function show(rep) {
      out.innerHTML = '<div class="card"><div class="row"><h2 class="grow">' + esc(rep.title) + '</h2><button class="btn alt sm" id="rpb">Print</button><button class="btn alt sm" id="rcb">CSV</button></div><p class="muted">' + esc(rep.sub) + '</p><div class="tbl">' + rep.html + '</div></div>';
      $('#rpb', box).onclick = function () { printHtml(rep.title, docHead(rep.title, rep.sub) + rep.html + '<p class="gen">Generated by Rainbrew Inventory System.</p>', rep.size); };
      $('#rcb', box).onclick = function () { csv(rep.file + '-' + st.from + '_' + st.to + '.csv', rep.csv); };
    }
    var BUILD = {
      txn: async function (b) {
        var res = await Promise.all([
          q(sb.from('requests').select(REQSEL).gte('created_at', b[0]).lt('created_at', b[1]).order('created_at')),
          q(sb.from('stock_movements').select('ts,type,signed_qty,reference,station,supplier,user_name,note,items(name,unit)').in('type', ['RECEIVE', 'RELEASE']).gte('ts', b[0]).lt('ts', b[1]).order('ts'))]);
        var reqs = res[0], mv = res[1], rcv = mv.filter(function (m) { return m.type === 'RECEIVE'; }), rel = mv.filter(function (m) { return m.type === 'RELEASE'; });
        var lines = [].concat.apply([], reqs.map(function (r) { return (r.request_items || []).map(function (l) { return [r.id, l.items && l.items.name, fmt(l.requested_qty) + ' ' + (l.unit || ''), fmt(l.fulfilled_qty) + ' ' + (l.unit || ''), fmt(l.remaining_qty) + ' ' + (l.unit || ''), l.status]; }); }));
        var rq = reqs.map(function (r) { return [r.id, when(r.created_at), r.type === 'Purchase' ? 'Buy request' : 'Stock request', r.requester_name, r.station, r.status, r.notes]; });
        var rv = rcv.map(function (m) { return [when(m.ts), m.reference, m.items && m.items.name, fmt(m.signed_qty) + ' ' + (m.items ? m.items.unit : ''), m.supplier, m.user_name]; });
        var rl = rel.map(function (m) { return [when(m.ts), m.reference, m.items && m.items.name, fmt(-m.signed_qty) + ' ' + (m.items ? m.items.unit : ''), m.station || m.note, m.user_name]; });
        return { title: 'Daily Transaction Report', file: 'transactions', size: 'A4',
          html: '<h2>Requests</h2>' + table(['Request ID', 'Date / Time', 'Type', 'Requester', 'Station', 'Status', 'Notes'], rq) + '<h2>Request item details</h2>' + table(['Request', 'Item', 'Requested', 'Fulfilled', 'Remaining', 'Status'], lines) +
            '<h2>Receiving transactions</h2>' + table(['When', 'Reference', 'Item', 'Qty', 'Supplier', 'By'], rv) + '<h2>Releases</h2>' + table(['When', 'Reference', 'Item', 'Qty', 'To', 'By'], rl),
          csv: [['Section', 'A', 'B', 'C', 'D', 'E', 'F', 'G']].concat(rq.map(function (r) { return ['Request'].concat(r); }), lines.map(function (r) { return ['Request item'].concat(r); }), rv.map(function (r) { return ['Receiving'].concat(r); }), rl.map(function (r) { return ['Release'].concat(r); })) };
      },
      count: async function (b) {
        var res = await Promise.all([
          q(sb.from('stock_counts').select('count_id,ts,system_qty,counted_qty,variance,counted_by,items(name,unit)').gte('ts', b[0]).lt('ts', b[1]).order('ts').order('id')),
          q(sb.from('station_stock_snapshots').select('snapshot_id,ts,location,counted_qty,counted_by,items(name,unit)').gte('ts', b[0]).lt('ts', b[1]).order('ts'))]);
        var c = res[0].map(function (x) { return ['Stock Room', x.count_id, x.items && x.items.name, fmt(x.system_qty), fmt(x.counted_qty), (x.variance > 0 ? '+' : '') + fmt(x.variance), x.counted_by, when(x.ts)]; });
        var sn = res[1].map(function (x) { return [x.location, x.snapshot_id, x.items && x.items.name, fmt(x.counted_qty), x.counted_by, when(x.ts)]; });
        var off = res[0].filter(function (x) { return Number(x.variance) !== 0; }).length;
        return { title: 'Stock Count Report', file: 'stock-counts', size: 'A4',
          html: '<p>' + res[0].length + ' counted line(s), ' + off + ' with a difference.</p>' + table(['Location', 'Count', 'Item', 'System', 'Counted', 'Difference', 'Counted by', 'When'], c, [3, 4, 5]) + '<h2>Station snapshots (log only)</h2>' + table(['Station', 'Snapshot', 'Item', 'Counted', 'By', 'When'], sn, [3]),
          csv: [['Location', 'Count', 'Item', 'System', 'Counted', 'Difference', 'Counted by', 'When']].concat(c, [[]], sn) };
      },
      waste: async function (b) {
        var res = await Promise.all([
          q(sb.from('stock_movements').select('ts,signed_qty,reference,user_name,note,items(name,unit)').eq('type', 'WASTE').gte('ts', b[0]).lt('ts', b[1]).order('ts')),
          q(sb.from('station_waste_log').select('log_id,ts,station,qty,unit,reason,note,user_name,items(name)').gte('ts', b[0]).lt('ts', b[1]).order('ts'))]);
        var a = res[0].map(function (m) { return [when(m.ts), m.reference, m.items && m.items.name, fmt(-m.signed_qty) + ' ' + (m.items ? m.items.unit : ''), m.note, m.user_name]; });
        var s = res[1].map(function (m) { return [when(m.ts), m.log_id, m.station, m.items && m.items.name, fmt(m.qty) + ' ' + (m.unit || ''), m.reason || m.note, m.user_name]; });
        return { title: 'Waste Report', file: 'waste', size: 'A4',
          html: '<h2>Stock room waste (deducted)</h2>' + table(['When', 'Ref', 'Item', 'Qty', 'Reason', 'By'], a) + '<h2>Station waste (log only)</h2>' + table(['When', 'Ref', 'Station', 'Item', 'Qty', 'Reason', 'By'], s),
          csv: [['When', 'Ref', 'Item', 'Qty', 'Reason', 'By']].concat(a, [[]], [['When', 'Ref', 'Station', 'Item', 'Qty', 'Reason', 'By']], s) };
      },
      slips: async function (b) {
        var reqs = await q(sb.from('requests').select(REQSEL).gte('created_at', b[0]).lt('created_at', b[1]).order('created_at'));
        var rows = [['Request', 'Type', 'Station', 'Status', 'Item', 'Qty', 'Unit']];
        reqs.forEach(function (r) { (r.request_items || []).forEach(function (l) { rows.push([r.id, r.type, r.station, r.status, l.items && l.items.name, l.requested_qty, l.unit]); }); });
        return { title: 'Request Archive (A6)', file: 'request-slips', size: 'A6', html: reqs.map(slip).join('') || '<p class="no">No requests in this period.</p>', csv: rows };
      },
      levels: async function () {
        var items = S.items.filter(function (i) { return i.active; });
        var byCat = {}; items.forEach(function (i) { (byCat[i.category || 'Uncategorised'] = byCat[i.category || 'Uncategorised'] || []).push(i); });
        return { title: 'Stock Level Report', file: 'stock-levels', size: 'A4',
          html: Object.keys(byCat).sort().map(function (c) { return '<h2>' + esc(c) + '</h2>' + table(['Item', 'Location', 'Stock', 'Unit', 'Status'], byCat[c].map(function (i) { return [i.name, (i.stocked_at || []).join(' / '), fmt(i.current_stock), i.unit, i.status]; }), [2]); }).join(''),
          csv: [['Category', 'Item', 'Location', 'Stock', 'Unit', 'Status']].concat(items.map(function (i) { return [i.category, i.name, (i.stocked_at || []).join(' / '), i.current_stock, i.unit, i.status]; })) };
      }
    };
    box.querySelectorAll('[data-r]').forEach(function (btn) {
      btn.onclick = function () {
        act(btn, async function () {
          st.from = $('#rf', box).value; st.to = $('#rt', box).value;
          if (!st.from || !st.to || st.to < st.from) throw new Error('Pick a valid date range');
          out.innerHTML = '<div class="skeleton"></div>';
          var rep = await BUILD[btn.dataset.r](bounds(st.from, st.to));
          rep.sub = st.from === st.to ? st.from : st.from + ' to ' + st.to;
          show(rep);
        });
      };
    });
  };

  /* ---------- Items (filters, health check, add item with opening balance, full editor) ---------- */
  function icon_info() { return R.icon('info', 'sm'); }
  V.items = async function (box) {
    await R.loadCatalog(true);
    var res = await Promise.all([R.suppliers(), q(sb.from('locations').select('name,type,active').order('name')), q(sb.from('profiles').select('name,role,station,approved,active'))]);
    var sups = S.suppliers = res[0], locs = res[1], people = res[2], st = F.items, sm = supMap();
    var np = R.takeNav(); if (np.q) st.q = np.q;
    var supOpts = sups.map(function (s) { return { value: s.id, label: s.name }; });
    var act_ = S.items.filter(function (i) { return i.active; });
    var checks = [
      ['nosup', 'Items without a supplier', act_.filter(function (i) { return !i.supplier_id; }).length],
      ['noreorder', 'Items without a reorder point (no low-stock alert)', act_.filter(function (i) { return i.reorder_point == null; }).length],
      ['nocrit', 'Items without a critical level', act_.filter(function (i) { return i.critical_level == null; }).length],
      ['nopar', 'Items without a PAR / target', act_.filter(function (i) { return i.par_target == null; }).length],
      ['noloc', 'Items without a stock room location', act_.filter(function (i) { return !(i.stocked_at || []).length; }).length],
      ['neg', 'Items with negative stock', act_.filter(function (i) { return Number(i.current_stock) < 0; }).length]];
    var pend = people.filter(function (p) { return !p.approved; }).length, nost = people.filter(function (p) { return p.active && p.approved && (p.role === 'Station Staff' || p.role === 'Requester') && !p.station; }).map(function (p) { return p.name; });
    var NEED = { nosup: function (i) { return !i.supplier_id; }, noreorder: function (i) { return i.reorder_point == null; }, nocrit: function (i) { return i.critical_level == null; }, nopar: function (i) { return i.par_target == null; }, noloc: function (i) { return !(i.stocked_at || []).length; }, neg: function (i) { return Number(i.current_stock) < 0; }, inactive: function (i) { return !i.active; } };
    var COLS = [
      { f: 'name', h: 'Item', w: 240, k: 'txt' }, { f: 'current_stock', h: 'In stock', w: 100, k: 'ro', num: 1 }, { f: 'category', h: 'Category', w: 160, k: 'txt' }, { f: 'section', h: 'Section', w: 160, k: 'sec' }, { f: 'unit', h: 'Unit', w: 90, k: 'unit' },
      { f: 'supplier_id', h: 'Supplier', w: 180, k: 'sup' }, { f: 'purchase_unit', h: 'Buy unit', w: 100, k: 'txt' }, { f: 'order_multiple', h: 'Order in', w: 90, k: 'num', num: 1 }, { f: 'lead_time_days', h: 'Lead days', w: 90, k: 'num', num: 1 },
      { f: 'reorder_point', h: 'Reorder at', w: 100, k: 'num', num: 1 }, { f: 'critical_level', h: 'Critical at', w: 100, k: 'num', num: 1 }, { f: 'par_target', h: 'PAR', w: 90, k: 'num', num: 1 },
      { f: 'alt_supplier_1_id', h: 'Alt supplier 1', w: 170, k: 'sup' }, { f: 'alt_supplier_2_id', h: 'Alt supplier 2', w: 170, k: 'sup' }, { f: 'stocked_at', h: 'Stock room', w: 170, k: 'arr' }, { f: 'used_by', h: 'Used by', w: 190, k: 'arr' },
      { f: 'pack_conversion', h: 'Pack / conversion', w: 150, k: 'txt' }, { f: 'notes', h: 'Notes', w: 220, k: 'txt' }, { f: 'active', h: 'On', w: 60, k: 'chk' }];
    var notes = [];
    if (pend) notes.push(pend + ' account(s) waiting for approval — see People');
    if (nost.length) notes.push('No station set for: ' + nost.join(', '));
    var needLabel = function (k, t) { var n = (checks.filter(function (c) { return c[0] === k; })[0] || [0, 0, 0])[2]; return { value: k, label: t + (n ? ' (' + n + ')' : '') }; };
    box.innerHTML = (notes.length ? '<div class="card note">' + icon_info() + '<span>' + esc(notes.join(' · ')) + '</span></div>' : '') + '<div class="tools2">' +
      '<details class="card"><summary><b>Add item</b></summary><div class="row" style="margin-top:8px"><input id="an" class="grow" placeholder="Item name"><input id="ac" list="cl" class="grow" placeholder="Category"><select id="au" style="max-width:110px">' + opts(UNITS, '', 'Unit') + '</select></div>' +
      '<div class="row" style="margin-top:8px"><input id="al" list="ll" class="grow" placeholder="Stock room / location (comma separated)"><input id="as" list="sl" class="grow" placeholder="Used by stations (comma separated)"></div>' +
      '<div class="row" style="margin-top:8px"><select id="ap" class="grow sup-sel">' + R.supOptions(sups, '', 'Supplier') + '</select><input id="ab" style="max-width:110px" placeholder="Buy unit"><input id="ak" style="max-width:130px" placeholder="Pack / conversion"></div>' +
      '<div class="row" style="margin-top:8px"><input id="ar" type="number" step="any" placeholder="Reorder at"><input id="ax" type="number" step="any" placeholder="Critical at"><input id="ag" type="number" step="any" placeholder="PAR / target"><input id="ao" type="number" step="any" placeholder="Opening stock"></div>' +
      '<div style="margin-top:10px"><button class="btn" id="aadd">Add item</button></div><datalist id="cl">' + cats().map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist><datalist id="ll">' + locs.filter(function (l) { return l.type === 'Stock Room'; }).map(function (l) { return '<option value="' + esc(l.name) + '">'; }).join('') + '</datalist><datalist id="sl">' + locs.filter(function (l) { return l.type === 'Station'; }).map(function (l) { return '<option value="' + esc(l.name) + '">'; }).join('') + '</datalist></details>' +
      '<details class="card"><summary><b>Suppliers (' + sups.length + ')</b></summary><div class="row" style="margin:8px 0"><input id="sn" class="grow" placeholder="New supplier name"><button class="btn alt" id="sadd">Add supplier</button></div><div class="tbl"><table><thead><tr><th>Supplier</th><th class="num">Items</th><th></th></tr></thead><tbody id="sl2">' +
        sups.map(function (sp) { var n = S.items.filter(function (i) { return i.supplier_id === sp.id || i.alt_supplier_1_id === sp.id || i.alt_supplier_2_id === sp.id; }).length; return '<tr data-sid="' + sp.id + '"><td><input data-sf value="' + esc(sp.name) + '"></td><td class="num">' + n + '</td><td>' + (n ? '' : '<button class="btn alt sm" data-sdel>Delete</button>') + '</td></tr>'; }).join('') + '</tbody></table></div></details></div>' +
      secBar() +
      fbar([{ t: 's', k: 'q', ph: 'Search items…' }, { t: 'c', k: 'cat', ph: 'All categories', o: cats() }, { t: 'c', k: 'loc', ph: 'All stock rooms', o: flat('stocked_at') }, { t: 'c', k: 'sup', ph: 'All suppliers', o: supOpts },
        { t: 'c', k: 'need', ph: 'All items', o: [needLabel('nosup', 'No supplier'), needLabel('noreorder', 'No reorder point'), needLabel('nocrit', 'No critical level'), needLabel('nopar', 'No PAR'), needLabel('noloc', 'No location'), needLabel('neg', 'Negative stock'), { value: 'inactive', label: 'Inactive' }] }, { t: 'c', k: 'sort', ph: 'Sort: name (A–Z)', o: SORT_OPTS }], st) +
      '<div class="row" style="margin:0 0 10px"><button class="tlink" id="isug">Suggest levels from usage</button><span class="muted" id="isugn"></span></div>' +
      '<p class="muted" id="ihint" style="margin:0 0 8px"><span id="icount"></span> <button type="button" class="tlink touch" id="iall">Show all fields</button><span class="keyhint"> · Click a cell. <b>Arrow keys</b> move, <b>Enter</b> or typing edits, <b>Shift</b> + click or arrows selects a range, drag the small square to fill, <b>Ctrl+C</b> / <b>Ctrl+V</b> copy and paste (one value pastes into every selected cell), <b>Delete</b> clears, <b>Ctrl+Z</b> undoes. Changes save by themselves.</span> <span id="isave" class="isave"></span></p>' +
      '<div class="chips" id="ifilt"></div><div class="sheet-wrap"><table class="sheet items few"><colgroup>' + COLS.map(function (c) { return '<col style="width:' + c.w + 'px">'; }).join('') + '</colgroup><thead><tr>' + COLS.map(function (c, ci) { return '<th' + (c.num ? ' class="num"' : '') + '><span class="hn">' + esc(c.h) + '</span><span class="hs"></span><button type="button" class="hm" data-hm="' + ci + '" aria-label="Sort and filter ' + esc(c.h) + '" title="Sort and filter"></button></th>'; }).join('') + '</tr></thead><tbody id="it"></tbody></table></div>';
    /* ---------- spreadsheet grid (Google Sheets style): select, arrows, range, drag-fill, copy / paste, undo ---------- */
    var rows = [], G = { a: null, f: null }, undoS = [], redoS = [], pendingSaves = 0, clipM = null, editing = null, dragSel = false, fillDrag = null;
    $('#iall', box).onclick = function () { this.textContent = $('table.items', box).classList.toggle('few') ? 'Show all fields' : 'Show fewer fields'; };
    var wrap = $('.sheet-wrap', box), tb = $('#it', box), handle = document.createElement('div');
    handle.className = 'fillh'; handle.hidden = true; wrap.appendChild(handle); wrap.tabIndex = 0;
    var SECS = ['Main store', 'Commissary', 'Frozen & packed'];
    function isSmall() { return window.matchMedia('(max-width:767px), (max-width:1023px) and (pointer:coarse)').matches; }
    function status(t, cls) { var el = $('#isave', box); if (el) { el.textContent = t; el.className = 'isave ' + (cls || ''); } }
    function supName(id) { var s = (S.suppliers || []).filter(function (x) { return x.id === id; })[0]; return s ? s.name : ''; }
    function raw(i, c) {
      if (!i) return '';
      var col = COLS[c], v = i[col.f];
      if (col.k === 'chk') return v ? 'TRUE' : 'FALSE';
      if (col.k === 'sup') return supName(v);
      if (col.k === 'arr') return (v || []).join(', ');
      return v == null ? '' : String(v);
    }
    function shown(i, c) {
      if (!i) return '';
      var col = COLS[c], v = i[col.f];
      if (col.k === 'chk') return v ? 'On' : 'Off';
      if (col.k === 'num' || col.k === 'ro') return v == null ? '' : fmt(v);
      return raw(i, c);
    }
    function parseCell(c, text) {
      var col = COLS[c], t = String(text == null ? '' : text).trim();
      if (col.k === 'ro') return { ok: false, why: 'In stock is read-only. Use Adjust stock to change it.' };
      if (col.k === 'num') { if (t === '') return { ok: true, v: null }; var n = Number(t.replace(/,/g, '')); return isFinite(n) && n >= 0 ? { ok: true, v: n } : { ok: false, why: '"' + t + '" is not a number' }; }
      if (col.k === 'chk') { if (/^(true|yes|y|1|x|on)$/i.test(t)) return { ok: true, v: true }; if (/^(false|no|n|0|off)?$/i.test(t)) return { ok: true, v: false }; return { ok: false, why: 'Use TRUE or FALSE' }; }
      if (col.k === 'sec') { var m = SECS.filter(function (s) { return s.toUpperCase() === t.toUpperCase(); })[0]; return m ? { ok: true, v: m } : { ok: false, why: '"' + t + '" is not a section' }; }
      if (col.k === 'sup') { if (t === '') return { ok: true, v: null }; var sp = (S.suppliers || []).filter(function (s) { return String(s.name).toUpperCase() === t.toUpperCase(); })[0]; return sp ? { ok: true, v: sp.id } : { ok: false, why: '"' + t + '" is not a supplier in the list' }; }
      if (col.k === 'arr') return { ok: true, v: t.split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean) };
      if (col.f === 'name') return t ? { ok: true, v: t.toUpperCase() } : { ok: false, why: 'An item needs a name' };
      return { ok: true, v: t === '' ? null : t };
    }
    function tdAt(r, c) { return tb.rows[r] && tb.rows[r].cells[c]; }
    function paintCell(r, c) { var td = tdAt(r, c); if (td && td.firstChild && !td.classList.contains('editing')) td.firstChild.textContent = shown(itemAt(r), c); }
    function repaintAll() { for (var r = 0; r < rows.length; r++) for (var c = 0; c < COLS.length; c++) paintCell(r, c); }
    var refreshT = null;
    function refreshSoon() { clearTimeout(refreshT); refreshT = setTimeout(function () { if (!wrap.isConnected) return; if (pendingSaves || editing) return refreshSoon(); R.loadCatalog(true).catch(function () { /* the next refresh will catch up */ }); }, 700); }
    function itemAt(r) { return S.map.get(rows[r]); }
    function rowOfId(id) { for (var k = 0; k < rows.length; k++) if (rows[k] === id) return k; return -1; }
    function cOfField(f) { for (var k = 0; k < COLS.length; k++) if (COLS[k].f === f) return k; return -1; }
    // apply [{id, f, old, val}] locally, then save in the background
    function applyChanges(chs, track) {
      if (!chs.length) return;
      var byId = {};
      chs.forEach(function (x) { var it = S.map.get(x.id); if (!it) return; it[x.f] = x.val; var r = rowOfId(x.id), c = cOfField(x.f); if (r >= 0 && c >= 0) paintCell(r, c); (byId[x.id] = byId[x.id] || {})[x.f] = x.val; });
      Object.keys(byId).forEach(function (id) { var it2 = S.map.get(id); if (it2) R.recalc(it2); }); R.refreshAlerts();
      if (track) { undoS.push(chs); if (undoS.length > 100) undoS.shift(); redoS.length = 0; }
      var ids = Object.keys(byId); pendingSaves++; status('Saving ' + chs.length + ' cell' + (chs.length > 1 ? 's' : '') + '…', '');
      (async function () {
        var failed = null;
        for (var n = 0; n < ids.length; n += 10) {
          var res = await Promise.all(ids.slice(n, n + 10).map(function (id) { return sb.from('items').update(byId[id]).eq('id', id); }));
          var bad = res.filter(function (x) { return x.error; })[0]; if (bad) { failed = bad.error.message; break; }
        }
        pendingSaves--;
        if (failed) {
          chs.forEach(function (x) { var it = S.map.get(x.id); if (it) { it[x.f] = x.old; R.recalc(it); } var r = rowOfId(x.id), c = cOfField(x.f); if (r >= 0 && c >= 0) paintCell(r, c); });
          status(failed, 'err'); toast(failed, true); return;
        }
        R.markDirty(); if (!pendingSaves) { status('All changes saved', 'ok'); refreshSoon(); }
      })();
    }
    // set many cells from text: [{r, c, text}]
    function setCells(list) {
      var chs = [], skipped = 0, why = '';
      list.forEach(function (x) {
        var it = itemAt(x.r); if (!it || x.c < 0 || x.c >= COLS.length) return;
        var p = parseCell(x.c, x.text); if (!p.ok) { skipped++; why = p.why; var td = tdAt(x.r, x.c); if (td) { td.classList.add('bad'); setTimeout(function () { td.classList.remove('bad'); }, 1400); } return; }
        var old = it[COLS[x.c].f]; if (JSON.stringify(old == null ? null : old) === JSON.stringify(p.v)) return;
        chs.push({ id: it.id, f: COLS[x.c].f, old: old, val: p.v });
      });
      applyChanges(chs, true);
      if (skipped) status(skipped === 1 ? why : skipped + ' cell(s) skipped: ' + why, 'err');
      else if (!chs.length) status('Nothing changed', '');
      return chs.length;
    }
    function undoRedo(from, to, label) {
      var b = from.pop(); if (!b) return status('Nothing to ' + label, '');
      var undoing = label === 'undo';
      applyChanges(b.map(function (x) { return undoing ? { id: x.id, f: x.f, old: x.val, val: x.old } : { id: x.id, f: x.f, old: x.old, val: x.val }; }), false); to.push(b);
    }

    /* selection */
    function rng() { if (!G.a) return null; return { r1: Math.min(G.a.r, G.f.r), r2: Math.max(G.a.r, G.f.r), c1: Math.min(G.a.c, G.f.c), c2: Math.max(G.a.c, G.f.c) }; }
    function paintSel() {
      tb.querySelectorAll('td.sel,td.act').forEach(function (td) { td.classList.remove('sel', 'act'); });
      var q_ = rng(); if (!q_ || editing) { handle.hidden = true; return; }
      for (var r = q_.r1; r <= q_.r2; r++) for (var c = q_.c1; c <= q_.c2; c++) { var td = tdAt(r, c); if (td) td.classList.add('sel'); }
      var at = tdAt(G.a.r, G.a.c); if (at) at.classList.add('act');
      var last = tdAt(q_.r2, q_.c2);
      if (last && !isSmall()) { var wr = wrap.getBoundingClientRect(), tr_ = last.getBoundingClientRect(); handle.style.left = (tr_.right - wr.left + wrap.scrollLeft - 6) + 'px'; handle.style.top = (tr_.bottom - wr.top + wrap.scrollTop - 6) + 'px'; handle.hidden = false; } else handle.hidden = true;
    }
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
    function select(a, f, keep) { G.a = a; G.f = f || a; paintSel(); var t = tdAt(G.f.r, G.f.c); if (t && !keep) t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); if (t) setTimeout(paintSel, 0); }
    function posOf(td) { var tr = td.parentNode; return { r: tr.rowIndex - tr.parentNode.parentNode.tHead.rows.length, c: td.cellIndex }; }
    function tsv(q_) {
      var out = [];
      for (var r = q_.r1; r <= q_.r2; r++) { var line = []; for (var c = q_.c1; c <= q_.c2; c++) { var v = raw(itemAt(r), c); line.push(/[\t\n"]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v); } out.push(line.join('\t')); }
      return out.join('\n');
    }
    function parseTsv(t) {
      var rowsA = [], row = [], cur = '', inQ = false;
      t = t.replace(/\r\n?/g, '\n'); if (t.charAt(t.length - 1) === '\n') t = t.slice(0, -1);
      for (var k = 0; k < t.length; k++) {
        var ch = t.charAt(k);
        if (inQ) { if (ch === '"') { if (t.charAt(k + 1) === '"') { cur += '"'; k++; } else inQ = false; } else cur += ch; }
        else if (ch === '"' && cur === '') inQ = true;
        else if (ch === '\t') { row.push(cur); cur = ''; }
        else if (ch === '\n') { row.push(cur); rowsA.push(row); row = []; cur = ''; }
        else cur += ch;
      }
      row.push(cur); rowsA.push(row); return rowsA;
    }
    function markClip(q_) { tb.querySelectorAll('td.clipm').forEach(function (t) { t.classList.remove('clipm'); }); clipM = q_; if (!q_) return; for (var r = q_.r1; r <= q_.r2; r++) for (var c = q_.c1; c <= q_.c2; c++) { var t = tdAt(r, c); if (t) t.classList.add('clipm'); } }
    function clearRange(q_) { var l = []; for (var r = q_.r1; r <= q_.r2; r++) for (var c = q_.c1; c <= q_.c2; c++) if (COLS[c].k !== 'ro') l.push({ r: r, c: c, text: COLS[c].k === 'chk' ? 'FALSE' : '' }); setCells(l); }
    function fillBy(q_, dir) { // copy the first row (down) or first column (right) of the range across the rest
      var l = [];
      if (dir === 'down') { var r0 = q_.r1, rh = q_.r2 - q_.r1; if (rh === 0) { if (q_.r1 === 0) return; r0 = q_.r1 - 1; rh = 1; } for (var r = r0 + 1; r <= r0 + rh; r++) for (var c = q_.c1; c <= q_.c2; c++) l.push({ r: r, c: c, text: raw(itemAt(r0), c) }); }
      else { var c0 = q_.c1, cw = q_.c2 - q_.c1; if (cw === 0) { if (q_.c1 === 0) return; c0 = q_.c1 - 1; cw = 1; } for (var r2 = q_.r1; r2 <= q_.r2; r2++) for (var c2 = c0 + 1; c2 <= c0 + cw; c2++) l.push({ r: r2, c: c2, text: raw(itemAt(r2), c0) }); }
      setCells(l);
    }

    /* editing: in place on a PC, a small popup on phones and tablets */
    function optionsFor(c) { var k = COLS[c].k; return k === 'sec' ? SECS : k === 'unit' ? UNITS.concat(['']) : null; }
    function popupEdit(r, c) {
      var col = COLS[c], it = itemAt(r); if (col.k === 'ro') return toast('In stock is read-only. Use Adjust stock to change it.', true);
      var cur = raw(it, c), field;
      if (col.k === 'sup') field = '<select id="pe">' + R.supOptions(S.suppliers, it[col.f] || '', '—').replace(/<option value="__new__">[^<]*<\/option>/, '') + '</select>';
      else if (col.k === 'sec') field = '<select id="pe">' + opts(SECS, cur) + '</select>';
      else if (col.k === 'unit') field = '<select id="pe">' + opts(UNITS.indexOf(cur) >= 0 || !cur ? UNITS : UNITS.concat([cur]), cur, '—') + '</select>';
      else if (col.k === 'chk') field = '<select id="pe"><option value="TRUE"' + (it[col.f] ? ' selected' : '') + '>On</option><option value="FALSE"' + (it[col.f] ? '' : ' selected') + '>Off</option></select>';
      else field = '<input id="pe" ' + (col.k === 'num' ? 'inputmode="decimal" ' : '') + 'autocomplete="off" value="' + esc(cur) + '"' + (col.f === 'category' ? ' list="cl"' : col.k === 'arr' ? ' list="' + (col.f === 'stocked_at' ? 'll' : 'sl') + '"' : '') + '>';
      R.ui.popup({ title: col.h, icon: 'edit', tone: 'accent', body: '<p class="muted" style="margin:0 0 8px"><b style="color:var(--text)">' + esc(it.name) + '</b></p><label for="pe">' + esc(col.h) + '</label>' + field + (col.k === 'arr' ? '<p class="muted" style="margin:6px 0 0">Separate several with commas.</p>' : ''),
        actions: [{ label: 'Cancel', kind: 'alt', value: null }, { label: 'Save', icon: 'check', kind: 'primary-go', run: function (m) { var e2 = $('#pe', m), t = e2.tagName === 'SELECT' && (col.k === 'sup') ? (e2.value ? e2.options[e2.selectedIndex].text : '') : e2.value; var p = parseCell(c, t); if (!p.ok) throw new Error(p.why); setCells([{ r: r, c: c, text: t }]); return true; } }] });
    }
    function startEdit(initial) {
      if (!G.a || editing) return;
      var r = G.a.r, c = G.a.c, col = COLS[c], it = itemAt(r); if (!it) return;
      if (col.k === 'ro') return status('In stock is read-only. Use Adjust stock to change it.', 'err');
      if (isSmall()) return popupEdit(r, c);
      var td = tdAt(r, c), ed, opts_ = optionsFor(c);
      if (col.k === 'chk') { setCells([{ r: r, c: c, text: it[col.f] ? 'FALSE' : 'TRUE' }]); return; }
      if (col.k === 'sup') { ed = document.createElement('select'); ed.innerHTML = '<option value="">—</option>' + (S.suppliers || []).map(function (s) { return '<option value="' + esc(s.name) + '"' + (s.id === it[col.f] ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join(''); }
      else if (opts_) { var cur = raw(it, c); ed = document.createElement('select'); ed.innerHTML = opts_.concat(opts_.indexOf(cur) >= 0 || !cur ? [] : [cur]).map(function (o) { return '<option value="' + esc(o) + '"' + (o === cur ? ' selected' : '') + '>' + (o === '' ? '—' : esc(o)) + '</option>'; }).join(''); }
      else { ed = document.createElement('input'); ed.value = initial !== undefined ? initial : raw(it, c); ed.autocomplete = 'off'; if (col.k === 'num') ed.inputMode = 'decimal'; if (col.f === 'category') ed.setAttribute('list', 'cl'); else if (col.k === 'arr') ed.setAttribute('list', col.f === 'stocked_at' ? 'll' : 'sl'); }
      ed.className = 'ed'; td.classList.add('editing'); td.firstChild.style.display = 'none'; td.appendChild(ed);
      editing = { r: r, c: c, el: ed, td: td }; handle.hidden = true;
      ed.focus(); if (ed.tagName === 'INPUT') { var n = ed.value.length; try { ed.setSelectionRange(n, n); } catch (x) { /* ignore */ } }
      ed.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); endEdit(true, e.shiftKey ? 'up' : 'down'); }
        else if (e.key === 'Tab') { e.preventDefault(); endEdit(true, e.shiftKey ? 'left' : 'right'); }
        else if (e.key === 'Escape') { e.preventDefault(); endEdit(false); }
      });
      ed.addEventListener('blur', function () { if (editing && editing.el === ed) endEdit(true); });
      if (ed.tagName === 'SELECT') ed.addEventListener('change', function () { endEdit(true); });
    }
    function endEdit(commit, move) {
      if (!editing) return; var e = editing; editing = null;
      var t = e.el.tagName === 'SELECT' && COLS[e.c].k !== 'unit' && COLS[e.c].k !== 'sec' ? e.el.value : e.el.value;
      e.td.classList.remove('editing'); e.td.firstChild.style.display = ''; if (e.el.parentNode) e.el.parentNode.removeChild(e.el);
      if (commit) setCells([{ r: e.r, c: e.c, text: t }]);
      var a = { r: e.r, c: e.c };
      if (move === 'down') a.r = clamp(a.r + 1, 0, rows.length - 1); else if (move === 'up') a.r = clamp(a.r - 1, 0, rows.length - 1); else if (move === 'right') a.c = clamp(a.c + 1, 0, COLS.length - 1); else if (move === 'left') a.c = clamp(a.c - 1, 0, COLS.length - 1);
      select(a); wrap.focus({ preventScroll: true });
    }

    /* mouse: click, drag to select, shift-click, header = whole column, double-click to edit, drag the square to fill */
    tb.addEventListener('mousedown', function (e) {
      if (e.button !== 0 || isSmall()) return; var td = e.target.closest('td'); if (!td || td.closest('tbody') !== tb || !td.hasAttribute('data-c')) return;
      if (editing) { if (editing.td === td) return; endEdit(true); }
      e.preventDefault(); wrap.focus({ preventScroll: true }); var p = posOf(td);
      if (e.shiftKey && G.a) select(G.a, p, true); else select(p, p, true);
      dragSel = true;
    });
    tb.addEventListener('mouseover', function (e) { if (!dragSel) return; var td = e.target.closest('td'); if (!td || !td.hasAttribute('data-c')) return; select(G.a, posOf(td), true); });
    tb.addEventListener('dblclick', function (e) { if (isSmall()) return; var td = e.target.closest('td'); if (!td || !td.hasAttribute('data-c')) return; select(posOf(td)); startEdit(); });
    tb.addEventListener('click', function (e) { if (!isSmall()) return; var td = e.target.closest('td'); if (!td || !td.hasAttribute('data-c')) return; if (td.cellIndex === 0 && false) return; popupEdit(td.parentNode.rowIndex - tb.parentNode.tHead.rows.length, td.cellIndex); });
    $('thead', wrap).addEventListener('mousedown', function (e) {
      var th = e.target.closest('th'); if (!th || e.target.closest('.hm') || isSmall() || !rows.length) return; e.preventDefault(); wrap.focus({ preventScroll: true });
      var c = th.cellIndex; if (e.shiftKey && G.a) select(G.a, { r: rows.length - 1, c: c }, true); else select({ r: 0, c: c }, { r: rows.length - 1, c: c }, true);
    });
    handle.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); var q_ = rng(); if (!q_) return; fillDrag = { q: q_, to: null }; });
    document.addEventListener('mousemove', function (e) {
      if (!wrap.isConnected) return;
      if (dragSel || fillDrag) { var wr = wrap.getBoundingClientRect(); if (e.clientY > wr.bottom - 24) wrap.scrollTop += 24; else if (e.clientY < wr.top + 50) wrap.scrollTop -= 24; if (e.clientX > wr.right - 24) wrap.scrollLeft += 24; else if (e.clientX < wr.left + 260) wrap.scrollLeft -= 24; }
      if (!fillDrag) return;
      var el = document.elementFromPoint(e.clientX, e.clientY), td = el && el.closest ? el.closest('td[data-c]') : null; if (!td || td.closest('tbody') !== tb) return;
      var p = posOf(td), q_ = fillDrag.q, dr = p.r > q_.r2 ? p.r - q_.r2 : p.r < q_.r1 ? p.r - q_.r1 : 0, dc = p.c > q_.c2 ? p.c - q_.c2 : p.c < q_.c1 ? p.c - q_.c1 : 0, t;
      if (!dr && !dc) t = null; else if (Math.abs(dr) >= Math.abs(dc)) t = dr > 0 ? { r1: q_.r2 + 1, r2: p.r, c1: q_.c1, c2: q_.c2 } : { r1: p.r, r2: q_.r1 - 1, c1: q_.c1, c2: q_.c2 }; else t = dc > 0 ? { r1: q_.r1, r2: q_.r2, c1: q_.c2 + 1, c2: p.c } : { r1: q_.r1, r2: q_.r2, c1: p.c, c2: q_.c1 - 1 };
      tb.querySelectorAll('td.fillprev').forEach(function (x) { x.classList.remove('fillprev'); }); fillDrag.to = t;
      if (t) for (var r = t.r1; r <= t.r2; r++) for (var c = t.c1; c <= t.c2; c++) { var x = tdAt(r, c); if (x) x.classList.add('fillprev'); }
    });
    document.addEventListener('mouseup', function () {
      if (dragSel) { dragSel = false; paintSel(); }
      if (!fillDrag) return; var f = fillDrag; fillDrag = null; tb.querySelectorAll('td.fillprev').forEach(function (x) { x.classList.remove('fillprev'); });
      if (!f.to) return; var q_ = f.q, t = f.to, l = [], h = q_.r2 - q_.r1 + 1, w = q_.c2 - q_.c1 + 1;
      for (var r = t.r1; r <= t.r2; r++) for (var c = t.c1; c <= t.c2; c++) { var sr = q_.r1 + (((r - q_.r1) % h) + h) % h, sc = q_.c1 + (((c - q_.c1) % w) + w) % w; l.push({ r: r, c: c, text: raw(itemAt(sr), sc) }); }
      setCells(l);
      select({ r: Math.min(q_.r1, t.r1), c: Math.min(q_.c1, t.c1) }, { r: Math.max(q_.r2, t.r2), c: Math.max(q_.c2, t.c2) }, true);
    });
    wrap.addEventListener('scroll', function () { if (G.a && !editing) paintSel(); });

    /* keyboard */
    wrap.addEventListener('keydown', function (e) {
      if (editing || !G.a || e.target !== wrap) return;
      var k = e.key, ctrl = e.ctrlKey || e.metaKey, sh = e.shiftKey, last = rows.length - 1, lc = COLS.length - 1, f = G.f, mv = null;
      if (k === 'ArrowDown') mv = { r: ctrl ? last : f.r + 1, c: f.c }; else if (k === 'ArrowUp') mv = { r: ctrl ? 0 : f.r - 1, c: f.c };
      else if (k === 'ArrowRight') mv = { r: f.r, c: ctrl ? lc : f.c + 1 }; else if (k === 'ArrowLeft') mv = { r: f.r, c: ctrl ? 0 : f.c - 1 };
      else if (k === 'PageDown') mv = { r: f.r + 15, c: f.c }; else if (k === 'PageUp') mv = { r: f.r - 15, c: f.c };
      else if (k === 'Home') mv = { r: ctrl ? 0 : f.r, c: 0 }; else if (k === 'End') mv = { r: ctrl ? last : f.r, c: lc };
      else if (k === 'Tab') mv = { r: f.r, c: f.c + (sh ? -1 : 1) };
      if (mv) { e.preventDefault(); mv = { r: clamp(mv.r, 0, last), c: clamp(mv.c, 0, lc) }; if (sh && k !== 'Tab') select(G.a, mv); else select(mv); return; }
      if (ctrl && (k === 'a' || k === 'A')) { e.preventDefault(); select({ r: 0, c: 0 }, { r: last, c: lc }); return; }
      if (ctrl && (k === 'z' || k === 'Z')) { e.preventDefault(); if (sh) undoRedo(redoS, undoS, 'redo'); else undoRedo(undoS, redoS, 'undo'); return; }
      if (ctrl && (k === 'y' || k === 'Y')) { e.preventDefault(); undoRedo(redoS, undoS, 'redo'); return; }
      if (ctrl && (k === 'd' || k === 'D')) { e.preventDefault(); fillBy(rng(), 'down'); return; }
      if (ctrl && (k === 'r' || k === 'R')) { e.preventDefault(); fillBy(rng(), 'right'); return; }
      if (k === 'Enter' || k === 'F2') { e.preventDefault(); startEdit(); return; }
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); clearRange(rng()); return; }
      if (k === 'Escape') { markClip(null); return; }
      if (k === ' ' && COLS[G.a.c].k === 'chk') { e.preventDefault(); startEdit(); return; }
      if (k.length === 1 && !ctrl && !e.altKey) { e.preventDefault(); startEdit(k); }
    });
    wrap.addEventListener('copy', function (e) { if (editing || !G.a) return; var q_ = rng(); e.clipboardData.setData('text/plain', tsv(q_)); e.preventDefault(); markClip(q_); status('Copied ' + (q_.r2 - q_.r1 + 1) * (q_.c2 - q_.c1 + 1) + ' cell(s)', ''); });
    wrap.addEventListener('cut', function (e) { if (editing || !G.a) return; var q_ = rng(); e.clipboardData.setData('text/plain', tsv(q_)); e.preventDefault(); clearRange(q_); });
    wrap.addEventListener('paste', function (e) {
      if (editing || !G.a) return; e.preventDefault();
      var m = parseTsv((e.clipboardData || window.clipboardData).getData('text')), q_ = rng(), l = [];
      if (m.length === 1 && m[0].length === 1 && (q_.r2 > q_.r1 || q_.c2 > q_.c1)) { for (var r = q_.r1; r <= q_.r2; r++) for (var c = q_.c1; c <= q_.c2; c++) l.push({ r: r, c: c, text: m[0][0] }); }
      else m.forEach(function (line, i) { line.forEach(function (v, j) { if (q_.r1 + i < rows.length && q_.c1 + j < COLS.length) l.push({ r: q_.r1 + i, c: q_.c1 + j, text: v }); }); });
      var n = setCells(l); markClip(null);
      select({ r: q_.r1, c: q_.c1 }, { r: Math.min(rows.length - 1, q_.r1 + Math.max(m.length, 1) - 1 + (m.length === 1 ? q_.r2 - q_.r1 : 0)), c: Math.min(COLS.length - 1, q_.c1 + Math.max(m[0].length, 1) - 1 + (m.length === 1 && m[0].length === 1 ? q_.c2 - q_.c1 : 0)) });
    });

    /* column sort and filter (header menus) */
    st.colFilters = st.colFilters || {};
    function sortKey(i, c) { var k = COLS[c].k; if (k === 'num' || k === 'ro') { var v = i[COLS[c].f]; return v == null ? null : Number(v); } if (k === 'chk') return i[COLS[c].f] ? 1 : 0; return raw(i, c); }
    function cmpCol(c, dir) {
      var k = COLS[c].k, numeric = k === 'num' || k === 'ro' || k === 'chk';
      return function (a, b) {
        var x = sortKey(a, c), y = sortKey(b, c), xe = x === null || x === '', ye = y === null || y === ''; if (xe && ye) return byName(a, b); if (xe) return 1; if (ye) return -1;
        var d = numeric ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }); if (dir === 'desc') d = -d; return d || byName(a, b);
      };
    }
    function colIndex(f) { return cOfField(f); }
    function passBase(i) { if (st.need === 'inactive') return !i.active && hit(i, st); return (st.need ? NEED[st.need](i) && i.active : i.active) && hit(i, st); }
    function passCols(i, exceptF) { return Object.keys(st.colFilters).every(function (f) { if (f === exceptF) return true; var c = colIndex(f); return c < 0 || st.colFilters[f].indexOf(raw(i, c)) >= 0; }); }
    function paintHeads() {
      [].forEach.call($('thead', wrap).rows[0].cells, function (th, c) {
        var f = COLS[c].f, on = st.colSort && st.colSort.f === f;
        th.classList.toggle('sorted', !!on); th.classList.toggle('filtered', !!st.colFilters[f]);
        var si = $('.hs', th); if (si) si.textContent = on ? (st.colSort.dir === 'desc' ? ' ↓' : ' ↑') : '';
      });
      var fl = Object.keys(st.colFilters), box2 = $('#ifilt', box);
      box2.innerHTML = fl.length || st.colSort ? (st.colSort ? '<button type="button" class="chip" data-clrs="1">Sorted by ' + esc(COLS[colIndex(st.colSort.f)].h) + ' ' + (['num', 'ro', 'chk'].indexOf(COLS[colIndex(st.colSort.f)].k) >= 0 ? (st.colSort.dir === 'desc' ? 'high → low' : 'low → high') : (st.colSort.dir === 'desc' ? 'Z → A' : 'A → Z')) + ' ✕</button>' : '') + fl.map(function (f) { return '<button type="button" class="chip" data-clrf="' + f + '">' + esc(COLS[colIndex(f)].h) + ': ' + st.colFilters[f].length + ' value(s) ✕</button>'; }).join('') + (fl.length > 1 ? '<button type="button" class="chip" data-clra="1">Clear all filters</button>' : '') : '';
    }
    box.addEventListener('click', function (e) {
      var cf = e.target.closest('[data-clrf]'), ca = e.target.closest('[data-clra]'), cs = e.target.closest('[data-clrs]');
      if (cf) { delete st.colFilters[cf.dataset.clrf]; draw(); } else if (ca) { st.colFilters = {}; draw(); } else if (cs) { st.colSort = null; draw(); }
    });
    var menu = null;
    function closeMenu() { if (menu) { menu.remove(); menu = null; document.removeEventListener('mousedown', outsideMenu, true); document.removeEventListener('keydown', escMenu, true); } }
    function outsideMenu(e) { if (menu && !menu.contains(e.target) && !e.target.closest('.hm')) closeMenu(); }
    function escMenu(e) { if (e.key === 'Escape') closeMenu(); }
    function openMenu(c, btn) {
      closeMenu(); var col = COLS[c], num = col.k === 'num' || col.k === 'ro' || col.k === 'chk', cur = st.colSort && st.colSort.f === col.f ? st.colSort.dir : '';
      var counts = {}; S.items.filter(function (i) { return passBase(i) && passCols(i, col.f); }).forEach(function (i) { var v = raw(i, c); counts[v] = (counts[v] || 0) + 1; });
      var keys = Object.keys(counts).sort(function (x, y) { if (x === '') return 1; if (y === '') return -1; return col.k === 'num' || col.k === 'ro' ? Number(x) - Number(y) : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }); });
      var chosen = st.colFilters[col.f] ? st.colFilters[col.f].slice() : null;
      menu = document.createElement('div'); menu.className = 'hmenu'; menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', 'Sort and filter ' + col.h);
      menu.innerHTML = '<button type="button" data-ms="asc"' + (cur === 'asc' ? ' class="on"' : '') + '>' + (num ? 'Sort low → high' : 'Sort A → Z') + '</button><button type="button" data-ms="desc"' + (cur === 'desc' ? ' class="on"' : '') + '>' + (num ? 'Sort high → low' : 'Sort Z → A') + '</button>' + (cur ? '<button type="button" data-ms="">Clear sort</button>' : '') +
        '<hr><div class="hq"><input type="search" placeholder="Search values" aria-label="Search values"></div><div class="hb"><button type="button" data-sa>Select all</button><button type="button" data-sn>Clear</button></div><div class="hl">' +
        keys.map(function (k) { return '<label><input type="checkbox" value="' + esc(k) + '"' + (!chosen || chosen.indexOf(k) >= 0 ? ' checked' : '') + '><span>' + (k === '' ? '(Blank)' : esc(k)) + '</span><i>' + counts[k] + '</i></label>'; }).join('') + '</div>' +
        '<div class="ha"><button type="button" data-cx>Cancel</button><button type="button" class="pri" data-ok>OK</button></div>';
      document.body.appendChild(menu);
      var r = btn.getBoundingClientRect(), mw = menu.offsetWidth, left = Math.max(8, Math.min(r.left, innerWidth - mw - 8)), top = r.bottom + 4; if (top + menu.offsetHeight > innerHeight - 8) top = Math.max(8, innerHeight - menu.offsetHeight - 8);
      menu.style.left = left + 'px'; menu.style.top = top + 'px';
      menu.addEventListener('click', function (e) {
        var ms = e.target.closest('[data-ms]');
        if (ms) { st.colSort = ms.dataset.ms ? { f: col.f, dir: ms.dataset.ms } : null; closeMenu(); draw(); return; }
        if (e.target.closest('[data-sa]')) menu.querySelectorAll('.hl input').forEach(function (x) { if (x.closest('label').style.display !== 'none') x.checked = true; });
        if (e.target.closest('[data-sn]')) menu.querySelectorAll('.hl input').forEach(function (x) { if (x.closest('label').style.display !== 'none') x.checked = false; });
        if (e.target.closest('[data-cx]')) closeMenu();
        if (e.target.closest('[data-ok]')) {
          var all = [].slice.call(menu.querySelectorAll('.hl input')), picked = all.filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
          if (picked.length === all.length) delete st.colFilters[col.f]; else st.colFilters[col.f] = picked;
          closeMenu(); draw();
        }
      });
      $('.hq input', menu).addEventListener('input', function (e) { var t = e.target.value.toLowerCase(); menu.querySelectorAll('.hl label').forEach(function (l) { l.style.display = l.textContent.toLowerCase().indexOf(t) >= 0 ? '' : 'none'; }); });
      document.addEventListener('mousedown', outsideMenu, true); document.addEventListener('keydown', escMenu, true); $('.hq input', menu).focus();
    }
    $('thead', wrap).addEventListener('click', function (e) { var b = e.target.closest('.hm'); if (b) { e.stopPropagation(); openMenu(+b.dataset.hm, b); } });
    R.onCatalog = function () { if (wrap.isConnected) repaintAll(); };

    function draw() {
      if (st.sortSeen !== st.sort) { st.colSort = null; st.sortSeen = st.sort; } // picking a preset in the Sort box replaces a column sort
      var list = S.items.filter(function (i) { return passBase(i) && passCols(i); }).sort(st.colSort ? cmpCol(colIndex(st.colSort.f), st.colSort.dir) : sorter(st.sort || 'name', sm));
      if (editing) endEdit(false); rows = list.map(function (i) { return i.id; }); G.a = G.f = null; clipM = null; handle.hidden = true;
      $('#icount', box).textContent = list.length + ' item(s)';
      tb.innerHTML = list.map(function (i) { return '<tr data-id="' + i.id + '">' + COLS.map(function (c, ci) { return '<td data-c="' + ci + '" data-label="' + esc(c.h) + '" class="' + (c.num ? 'num ' : '') + (c.k === 'ro' ? 'ro ' : '') + (c.k === 'chk' ? 'ck' : '') + '"><div class="cv">' + esc(shown(i, ci)) + '</div></td>'; }).join('') + '</tr>'; }).join('') || '<tr><td colspan="' + COLS.length + '" class="muted" style="padding:14px">No items match.</td></tr>';
      paintHeads();
    }
    wire(box, st, draw); wireSec(box); st.sortSeen = st.sort; draw();
    var missing = S.items.filter(function (i) { return i.active && (i.reorder_point == null || i.critical_level == null || i.par_target == null); }).length;
    $('#isugn', box).textContent = missing ? missing + ' item(s) have no reorder, critical or PAR level yet.' : 'Every item has its levels set.';
    $('#isug', box).onclick = function (ev) {
      act(ev.currentTarget, async function () {
        var DAYS = 60, since = new Date(Date.now() - DAYS * 864e5).toISOString();
        var mv = await q(sb.from('stock_movements').select('item_id,signed_qty,ts').in('type', ['RELEASE', 'PRODUCE_USE']).gte('ts', since).limit(5000));
        if (!mv.length) throw new Error('No releases or production in the last ' + DAYS + ' days to learn from yet.');
        var first = mv.reduce(function (a, m) { return m.ts < a ? m.ts : a; }, mv[0].ts);
        var span = Math.max(7, Math.min(DAYS, Math.round((Date.now() - new Date(first).getTime()) / 864e5)));
        var used = {}; mv.forEach(function (m) { used[m.item_id] = (used[m.item_id] || 0) - Number(m.signed_qty); });
        var up = function (x) { return Math.max(1, Math.ceil(x)); };
        var rows = S.items.filter(function (i) { return i.active && used[i.id] > 0 && (i.reorder_point == null || i.critical_level == null || i.par_target == null); }).map(function (i) {
          var d = used[i.id] / span, c = i.critical_level != null ? Number(i.critical_level) : up(d * 3), ro = i.reorder_point != null ? Number(i.reorder_point) : Math.max(up(d * 7), c + 1), p = i.par_target != null ? Number(i.par_target) : Math.max(up(d * 14), ro + 1);
          return { item: i, week: d * 7, c: c, r: ro, p: p };
        }).sort(function (a, b) { return b.week - a.week; });
        if (!rows.length) throw new Error('No items without levels were released in the last ' + span + ' days. Type the rest into the sheet.');
        var cellIn = function (k, v, id) { return '<td class="num"><input data-nostep="1" type="number" min="0" step="any" inputmode="decimal" data-sg="' + k + '" value="' + v + '" aria-label="' + k + ' for ' + esc(id) + '" style="width:76px;text-align:right"></td>'; };
        var p = R.ui.popup({ title: 'Suggested levels', icon: 'sliders', tone: 'accent',
          body: '<p class="muted" style="margin:0 0 10px">From what was released or used in production in the last ' + span + ' days: <b style="color:var(--text)">critical</b> = about 3 days of use, <b style="color:var(--text)">reorder</b> = 7 days, <b style="color:var(--text)">PAR</b> = 14 days. Change any number, untick what you do not want, then apply.</p>' +
            '<div class="tbl" style="max-height:52vh;overflow:auto"><table><thead><tr><th><input type="checkbox" id="sgall" checked aria-label="Select all"></th><th>Item</th><th class="num">Used / week</th><th class="num">Critical at</th><th class="num">Reorder at</th><th class="num">PAR</th></tr></thead><tbody>' +
            rows.map(function (x) { return '<tr data-sid="' + x.item.id + '"><td><input type="checkbox" checked data-sgc aria-label="Apply to ' + esc(x.item.name) + '"></td><td>' + esc(x.item.name) + '<div class="muted">' + esc(x.item.unit || '') + ' · in stock ' + fmt(x.item.current_stock) + '</div></td><td class="num">' + fmt(Math.round(x.week * 10) / 10) + '</td>' + cellIn('critical_level', x.c, x.item.name) + cellIn('reorder_point', x.r, x.item.name) + cellIn('par_target', x.p, x.item.name) + '</tr>'; }).join('') + '</tbody></table></div>',
          actions: [{ label: 'Cancel', kind: 'alt', value: null }, { label: 'Apply to ticked items', icon: 'check', kind: 'primary-go', run: async function (m) {
            var todo = [].filter.call(m.querySelectorAll('tr[data-sid]'), function (tr) { return $('[data-sgc]', tr).checked; }).map(function (tr) {
              var patch = {}; tr.querySelectorAll('[data-sg]').forEach(function (inp) { var v = Number(inp.value); if (inp.value !== '' && isFinite(v) && v >= 0) patch[inp.dataset.sg] = v; });
              return { id: tr.dataset.sid, patch: patch };
            }).filter(function (t) { return Object.keys(t.patch).length; });
            if (!todo.length) throw new Error('Tick at least one item');
            for (var n = 0; n < todo.length; n += 10) {
              var res = await Promise.all(todo.slice(n, n + 10).map(function (t) { return sb.from('items').update(t.patch).eq('id', t.id); }));
              var bad = res.filter(function (x) { return x.error; })[0]; if (bad) throw new Error(bad.error.message);
            }
            R.markDirty(); await R.loadCatalog(true); toast('Levels set for ' + todo.length + ' item(s)'); R.show('items'); return true;
          } }] });
        setTimeout(function () {
          var m = document.querySelector('.modal'); if (!m) return;
          $('.sheet', m).style.maxWidth = '780px';
          var all = $('#sgall', m); if (all) all.onchange = function () { m.querySelectorAll('[data-sgc]').forEach(function (c) { c.checked = all.checked; }); };
        }, 0);
        await p;
      });
    };
    box.querySelectorAll('[data-need]').forEach(function (b) { b.onclick = function () { st.need = b.dataset.need; $('[data-k=need]', box).value = st.need; draw(); $('#it', box).scrollIntoView({ behavior: 'smooth' }); }; });
    $('#aadd', box).onclick = function (e) {
      act(e.currentTarget, async function () {
        function v(id) { return $('#' + id, box).value.trim(); }
        function list(id) { return v(id).split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean); }
        if (!v('an')) throw new Error('Enter an item name');
        var p = { name: v('an'), category: v('ac'), unit: v('au'), stocked_at: list('al'), used_by: list('as'), supplier_id: v('ap'), purchase_unit: v('ab'), pack_conversion: v('ak'), reorder_point: v('ar'), critical_level: v('ax'), par_target: v('ag') };
        await rpc('add_item', { p: p, p_opening: v('ao') === '' ? null : +v('ao') });
        toast('Item added'); await R.loadCatalog(true); R.show('items');
      });
    };
    $('#sl2', box).addEventListener('change', function (e) {
      var inp = e.target.closest('[data-sf]'); if (!inp) return;
      var nm = inp.value.trim().toUpperCase(); if (!nm) return;
      sb.from('suppliers').update({ name: nm }).eq('id', inp.closest('tr').dataset.sid).then(function (r) { if (r.error) return toast(r.error.message, true); S.suppliers = null; toast('Saved'); });
    });
    $('#sl2', box).addEventListener('click', function (e) {
      var d = e.target.closest('[data-sdel]'); if (!d) return; R.ui.confirm('Delete this supplier?', { title: 'Delete supplier', danger: true, ok: 'Delete' }).then(function (ok) { if (!ok) return;
      act(d, async function () { await q(sb.from('suppliers').delete().eq('id', d.closest('tr').dataset.sid)); S.suppliers = null; toast('Deleted'); R.show('items'); }); });
    });
    $('#sadd', box).onclick = function (e) {
      act(e.currentTarget, async function () {
        var name = $('#sn', box).value.trim().toUpperCase(); if (!name) throw new Error('Enter a supplier name');
        await q(sb.from('suppliers').insert({ name: name }));
        S.suppliers = null; toast('Supplier added'); R.show('items');
      });
    };
  };
})();
