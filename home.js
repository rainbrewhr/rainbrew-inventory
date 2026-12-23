/* Home and Log release: the two screens used all day. Square design, see "Square screens" in DESIGN.md. */
(function () {
  'use strict';
  var R = window.RB, S = R.S, V = R.views, esc = R.esc, fmt = R.fmt, $ = R.$;
  var HOUR = 36e5;
  var dayFmt = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
  var timeFmt = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });
  function can(tab) { return R.allowed().indexOf(tab) >= 0; }
  function amount(n, unit) { return fmt(n) + (unit ? ' ' + unit : ''); }
  function plural(n) { return n + (n === 1 ? ' item' : ' items'); }
  function uuid() {
    if (window.crypto.randomUUID) return window.crypto.randomUUID();
    var b = window.crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    var h = Array.from(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  /* ---------- Home ---------- */
  V.home = async function (box) {
    var d = (await Promise.all([R.rpc('release_home'), R.loadCatalog()]))[0];
    var out = 0, low = 0;
    S.items.forEach(function (i) {
      if (!i.active || i.status === 'OK' || i.status === 'EMPTY') return;
      if (Number(i.current_stock) <= 0) out++; else low++;
    });
    function row(tab, icon, label, side) {
      return can(tab) ? '<button type="button" class="nrow" data-go="' + tab + '">' + R.icon(icon) + '<span class="nt">' + label + '</span><span class="nside">' + (side || '') + '</span></button>' : '';
    }
    var stock = [out ? '<span class="n-out">' + out + ' out</span>' : '', low ? '<span class="n-low">' + low + ' low</span>' : ''].filter(Boolean).join(', ') || 'All in stock';
    box.className = 'npage nhome';
    box.innerHTML = '<div><button type="button" class="nmain" data-go="log">Log release</button>' +
      row('scan', 'scan', 'Scan paper') +
      row('req', 'plus', 'Request stock') +
      row('buyreq', 'buy', 'Request to buy') +
      (d.waiting ? row('release', 'release', 'Release requests', d.waiting + ' waiting') : '') +
      row('count', 'count', 'Count stock', d.last_count ? 'Last count ' + dayFmt.format(new Date(d.last_count)) : '') +
      row('stock', 'stock', 'Stock', stock) +
      '<button type="button" class="nrow nmore" id="hm">' + R.icon('menu') + '<span class="nt">More</span></button></div>' +
      '<div><h2>Released today</h2>' +
      (d.today.length ? d.today.map(function (t) { return '<button type="button" class="nrow" data-item="' + t.item_id + '"><span class="nt">' + esc(t.name) + '</span><span class="nside">' + esc(amount(t.qty, t.unit) + (t.who ? ', ' + t.who : '')) + '</span></button>'; }).join('')
        : '<p class="nnote">Nothing released yet today.</p>') +
      (d.today.length >= 10 && can('reports') ? '<button type="button" class="nlink" data-go="reports">See all in Reports</button>' : '') + '</div>';
    box.onclick = function (e) {
      var g = e.target.closest('[data-go]'); if (g) return R.show(g.dataset.go);
      var i = e.target.closest('[data-item]'); if (i) return R.openItem(i.dataset.item);
      if (e.target.closest('#hm')) R.openDrawer();
    };
  };

  /* ---------- Log release ----------
     st.qty   item id -> quantity being logged (kept on the phone until it is saved)
     st.sent  a log that got no answer: its key and lines stay locked, so trying again can never deduct twice
     st.last  the log that can still be undone */
  V.log = async function (box) {
    var KEY = 'rb_log_' + S.user.id, st = { qty: {}, who: '' };
    try { st = Object.assign(st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* start empty */ }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* storage unavailable */ } }
    var d = (await Promise.all([R.rpc('release_home'), R.loadCatalog(true)]))[0];
    var names = d.names.slice(), often = d.often.filter(function (id) { return S.map.has(id); }), busy = false;
    Object.keys(st.qty).forEach(function (id) { if (!S.map.has(id) || !S.map.get(id).active) delete st.qty[id]; });
    if (st.who && names.indexOf(st.who) < 0) names.push(st.who);
    if (!st.last || Date.now() - st.last.at > HOUR) st.last = null;

    box.className = 'npage nlog';
    box.innerHTML = '<input class="nfield" id="lq" type="search" placeholder="Search items" aria-label="Search items" autocomplete="off" autocapitalize="off">' +
      '<div id="ll" role="status"></div><div id="li"></div>' +
      '<div class="nfoot"><p class="nnote" id="ln" role="status"></p><div class="nfoot2"><div><label for="lw">Taken by</label><select class="nfield" id="lw"></select></div><button type="button" class="nmain" id="lgo"></button></div></div>';
    var qi = $('#lq', box), li = $('#li', box), who = $('#lw', box), go = $('#lgo', box);

    function drawNames() {
      names.sort(function (a, b) { return a.localeCompare(b); });
      who.innerHTML = '<option value="">Choose</option>' + names.map(function (n) { return '<option' + (n === st.who ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '<option value="+">Add a name…</option>';
    }
    function left(i) {
      var n = st.qty[i.id] || 0, have = Number(i.current_stock), over = n > 0 && n > have;
      if (have < 0) return '<small class="n-low">Below zero (' + esc(amount(have, i.unit)) + '), needs a count</small>';
      return '<small class="' + (over ? 'n-low' : '') + '">' + (over ? 'Only ' + esc(amount(have, i.unit)) + ' in the system' : esc(amount(i.current_stock, i.unit)) + ' left') + '</small>';
    }
    function rowHtml(id) {
      var i = S.map.get(id), n = st.qty[id] || 0, nm = esc(i.name);
      return '<div class="nrow' + (n ? '' : ' zero') + '" data-id="' + id + '"><span class="nt">' + nm + '<span class="nl">' + left(i) + '</span></span><span class="nstep"><button type="button" data-d="-1" aria-label="Less ' + nm + '">−</button>' +
        '<input data-ns="1" type="number" inputmode="decimal" min="0" step="any" value="' + n + '" aria-label="Quantity, ' + nm + '"><button type="button" data-d="1" aria-label="Add ' + nm + '">+</button></span></div>';
    }
    function drawList() {
      var words = qi.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (words.length) {
        var hits = S.items.filter(function (i) { var n = i.name.toLowerCase(); return i.active && words.every(function (w) { return n.indexOf(w) >= 0; }); });
        hits.sort(function (a, b) { return (a.name.toLowerCase().indexOf(words[0]) > 0) - (b.name.toLowerCase().indexOf(words[0]) > 0) || a.name.localeCompare(b.name); });
        li.innerHTML = '<h2>Results</h2>' + (hits.length ? hits.slice(0, 30).map(function (i) { return rowHtml(i.id); }).join('') + (hits.length > 30 ? '<p class="nnote">Showing 30 of ' + hits.length + '. Type more of the name.</p>' : '')
          : '<p class="nnote">No item found. Try another word from its name.</p>');
      } else {
        var extra = Object.keys(st.qty).filter(function (id) { return often.indexOf(id) < 0; });
        li.innerHTML = (extra.length ? '<h2>Added</h2>' + extra.map(rowHtml).join('') : '') +
          (often.length ? '<h2>Often taken</h2>' + often.map(rowHtml).join('') : extra.length ? '' : '<p class="nnote">Search for the item that was taken.</p>');
      }
      drawFoot();
    }
    function drawFoot() {
      var ids = Object.keys(st.qty), over = ids.filter(function (id) { return st.qty[id] > Number(S.map.get(id).current_stock); }).length;
      go.textContent = st.sent ? 'Try again' : ids.length ? 'Log ' + plural(ids.length) : 'Log release';
      go.disabled = busy || !ids.length;
      $('#ln', box).textContent = st.sent ? 'No answer from the server yet. Try again; it will not be deducted twice.' : over ? plural(over) + (over === 1 ? ' is' : ' are') + ' more than the system has. You can still log it, then count it.' : '';
      box.querySelectorAll('.nstep button,.nstep input,#lw').forEach(function (el) { el.disabled = busy || !!st.sent; });
    }
    function drawLast() {
      var l = st.last;
      $('#ll', box).innerHTML = l ? '<div class="nrow"><span class="nt">Logged ' + plural(l.lines.length) + ', taken by ' + esc(l.who) + '<span class="nl"><small>' + timeFmt.format(new Date(l.at)) + '</small></span></span><button type="button" class="nlink" id="lu">Undo</button></div>' : '';
    }
    function setQty(row, n, typing) {
      var id = row.dataset.id; n = Math.round(Math.max(0, n || 0) * 1000) / 1000;
      if (n) st.qty[id] = n; else delete st.qty[id];
      if (!typing) row.querySelector('input').value = String(n);
      row.classList.toggle('zero', !n); row.querySelector('.nl').innerHTML = left(S.map.get(id));
      save(); drawFoot();
    }
    async function reload() { await R.loadCatalog(true); }

    qi.oninput = drawList;
    li.onclick = function (e) { var b = e.target.closest('[data-d]'); if (!b) return; var row = b.closest('.nrow'); setQty(row, (st.qty[row.dataset.id] || 0) + Number(b.dataset.d)); };
    li.addEventListener('focusin', function (e) { if (e.target.matches('input')) e.target.select(); });
    li.addEventListener('input', function (e) { setQty(e.target.closest('.nrow'), parseFloat(e.target.value), true); });
    li.addEventListener('focusout', function (e) { if (e.target.matches('input')) { var r = e.target.closest('.nrow'); e.target.value = String(st.qty[r.dataset.id] || 0); } });
    li.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
    who.onchange = async function () {
      if (who.value !== '+') { st.who = who.value; save(); return drawFoot(); }
      var n = await R.ui.ask({ title: 'Add a name', label: 'Name', required: true, ok: 'Add name' });
      n = String(n || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      if (n) { var same = names.filter(function (x) { return x.toLowerCase() === n.toLowerCase(); })[0]; if (!same) names.push(n); st.who = same || n; save(); }
      drawNames(); drawFoot();
    };
    go.onclick = async function () {
      if (!st.sent && !st.who) { $('#ln', box).textContent = 'Choose who took the items.'; return who.focus(); }
      var job = st.sent || { key: uuid(), who: st.who, lines: Object.keys(st.qty).map(function (id) { return { item_id: id, qty: st.qty[id] }; }) };
      st.sent = job; save(); busy = true; drawFoot(); go.textContent = 'Logging…';
      var res;
      try { res = await R.sb.rpc('log_release', { p_key: job.key, p_taken_by: job.who, p_lines: job.lines }); } catch (e) { res = { error: { message: String(e) } }; }
      busy = false;
      if (res.error) {
        if (res.error.code) { st.sent = null; save(); drawFoot(); return void ($('#ln', box).textContent = res.error.message); } // refused, so nothing was saved
        return drawFoot();
      }
      st.sent = null; st.qty = {}; st.last = { id: res.data, who: job.who, lines: job.lines, at: Date.now() }; save();
      R.markDirty(); try { await reload(); } catch (e) { /* the new balance shows on the next refresh */ }
      qi.value = ''; drawLast(); drawList(); window.scrollTo(0, 0);
    };
    $('#ll', box).onclick = function (e) {
      var b = e.target.closest('#lu'); if (!b || !st.last) return;
      R.act(b, async function () {
        var l = st.last; await R.rpc('undo_release', { p_id: l.id });
        st.last = null; if (!st.sent) l.lines.forEach(function (x) { if (S.map.has(x.item_id)) st.qty[x.item_id] = st.qty[x.item_id] || x.qty; }); save();
        try { await reload(); } catch (e2) { /* shows on the next refresh */ }
        drawLast(); drawList(); R.toast('Undone. The quantities are back so you can fix them.');
      });
    };
    drawNames(); drawLast(); drawList();
  };
})();
