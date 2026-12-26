// The script of the save editor's pages. It runs in the page (save-editor.js puts its source there), not in the server: ES5 only, and
// nothing from outside this function. The page is drawn by the server; a change sends { field, value } and gets the page back.
// No confirm() or prompt(): the game's WebView does not show them.
'use strict';

module.exports = function () {
  var page = document.getElementById('page'), win = document.getElementById('win'), said = document.getElementById('said');
  var data, timer, opener;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function button(cls, text, onclick) { var b = el('button', cls, text); b.type = 'button'; b.onclick = onclick; return b; }
  function up(e, attr) { while (e && e !== page) { if (e.getAttribute && e.getAttribute(attr) !== null) return e; e = e.parentNode; } return null; }

  function say(ok, head, sub) {
    clearTimeout(timer);
    said.className = ok ? 'pinmsg' : 'pinmsg err';
    said.innerHTML = '';
    said.appendChild(el('div', '', head));
    said.appendChild(el('small', '', sub));
    said.style.display = 'block';
    timer = setTimeout(function () { said.style.display = 'none'; }, ok ? 5000 : 8000);
  }

  // ---- the window over the page ------------------------------------------------------------------------------------------------
  function close() { win.className = 'win'; win.innerHTML = ''; if (opener && opener.focus) opener.focus(); opener = null; }
  function open(name, text, low) {
    win.innerHTML = '';
    var h = el('h2', '', name); h.id = 'wname'; win.appendChild(h);
    if (text) win.appendChild(el('p', '', text));
    win.className = 'win on' + (low ? ' low' : '');
  }
  function actions(label, go) {
    var a = el('div', 'acts');
    a.appendChild(button('vb', 'Cancel', close));
    if (go) a.appendChild(button('vb act', label, go));
    win.appendChild(a);
  }

  function send(id, value) {
    var x = new XMLHttpRequest();
    function failed(why) { document.body.className = 'hb'; say(false, 'Nothing was changed', why); }
    document.body.className = 'hb busy';
    x.open('POST', location.pathname);
    x.setRequestHeader('Content-Type', 'application/json');
    x.onerror = function () { failed('The server did not answer. Try again.'); };
    x.onload = function () {
      var r;
      try { r = JSON.parse(x.responseText); } catch (e) { r = {}; }
      if (!r.ok) return failed(r.why || 'Try again.');
      document.body.className = 'hb';
      close();
      say(true, r.said, 'Close the Notices when you are done: the game loads your changes.');
      if (r.page) draw(r.page); else location.href = document.querySelector('.back').href;
    };
    x.send(JSON.stringify({ field: id, value: value }));
  }

  // ---- the ways to give a value -------------------------------------------------------------------------------------------------
  function show(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ','); }
  function askNumber(id, f) {
    var box = el('input', 'in'), left = el('div'), keys = el('div', 'keys'), pad = el('div', 'npad'), fresh = true, k = ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'C', '0', '\u232b'];
    box.type = 'text'; box.value = f.value; box.setAttribute('inputmode', 'none'); box.setAttribute('aria-label', f.name); box.autocomplete = 'off'; box.maxLength = 20;
    function put(v) { box.value = v; fresh = false; }
    function press(c) { return function () { put(c === 'C' ? '' : c === '\u232b' ? String(box.value).slice(0, -1) : (fresh ? '' : box.value) + c); }; }
    function go() {
      var v = String(box.value).replace(/[ ,.]/g, ''), n = Number(v);
      if (!/^\d+$/.test(v) || !(f.orZero && n === 0) && (n < f.min || n > f.max || (n - f.min) % (f.step || 1))) return say(false, 'Not possible', limits);
      if (n === f.value) close(); else send(id, n);
    }
    var word = f.plain ? String : show, limits = (f.orZero ? '0, or from ' : 'From ') + word(f.min) + ' to ' + word(f.max) + (f.step > 1 ? ', in steps of ' + word(f.step) : '') + '.', i;
    open(f.name, '', true);
    left.appendChild(box);
    left.appendChild(el('p', '', limits));
    left.appendChild(button('vb', 'Lowest', function () { put(f.orZero ? 0 : f.min); }));
    left.appendChild(document.createTextNode(' '));
    left.appendChild(button('vb', 'Highest', function () { put(f.max); }));
    for (i = 0; i < k.length; i++) keys.appendChild(button('', k[i], press(k[i])));
    pad.appendChild(left); pad.appendChild(keys); win.appendChild(pad);
    actions('Save', go);
    box.onkeydown = function (e) { if (e.keyCode === 13) go(); else fresh = false; };
    box.focus(); box.select();
  }

  function askText(id, f) {
    var box = el('input', 'in');
    box.type = 'text'; box.value = f.value || ''; box.maxLength = f.max; box.setAttribute('aria-label', f.name); box.autocomplete = 'off';
    open(f.name, 'Up to ' + f.max + ' characters.', true);
    win.appendChild(box);
    actions('Save', function () { send(id, box.value); });
    box.onkeydown = function (e) { if (e.keyCode === 13) send(id, box.value); };
    box.focus();
  }

  function askSure(id, f) { open(f.name, f.ask, true); actions(f.label, function () { send(id, true); }); }

  // A long list: a search, the tags, and the rows as far as they are looked at. Returns what to do when its page or window scrolls
  function finder(into, src, row) {
    var list = el('div', 'found'), more = el('div', 'more'), box, tags, tag = '', hits = [], drawn = 0, i;
    function plain(s) { s = s.toLowerCase(); return s.normalize ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : s; }
    function draw(n) {
      for (var to = Math.min(hits.length, drawn + n); drawn < to; drawn++) list.insertBefore(row(hits[drawn]), more);
      more.textContent = drawn < hits.length ? show(hits.length - drawn) + ' more' : hits.length ? '' : 'Nothing found.';
    }
    function look() {
      var q = box ? plain(box.value).split(' ') : [''];
      hits = src.items.filter(function (it) {
        var text = plain(it[1] + ' ' + it[2]);
        return (!tag || String(it[4]).split(' ').indexOf(tag) >= 0) && q.every(function (w) { return text.indexOf(w) >= 0; });
      });
      while (list.firstChild !== more) list.removeChild(list.firstChild);
      drawn = 0; draw(40);
    }
    function pick(t) { return function () { tag = t; for (i = 0; i < tags.children.length; i++) tags.children[i].className = 'o' + (tags.children[i].kx === t ? ' on' : ''); look(); }; }
    function chip(t, name) { var b = button('o' + (t ? '' : ' on'), name, pick(t)); b.kx = t; tags.appendChild(b); }
    list.appendChild(more);
    if (src.items.length > 12) {
      var s = el('div', 'search'); box = el('input'); box.type = 'search'; box.placeholder = src.find || 'Find'; box.setAttribute('aria-label', src.find || 'Find'); box.autocomplete = 'off';
      box.oninput = look; s.appendChild(box); into.appendChild(s);
    }
    if (src.tags && src.tags.length) {
      tags = el('div', 'opts'); tags.style.marginTop = '8px'; chip('', 'All');
      for (i = 0; i < src.tags.length; i++) chip(src.tags[i][0], src.tags[i][1]);
      into.appendChild(tags);
    }
    into.appendChild(list);
    look();
    return function () { if (drawn < hits.length && more.getBoundingClientRect().top < window.innerHeight + 400) draw(40); };
  }
  function fill(r, it) {
    if (it[5]) r.appendChild(el('span', 'bdg ' + it[6], it[5]));
    if (it[3]) { var img = el('img', 'pic'); img.src = it[3]; img.alt = ''; r.appendChild(img); }
    var w = el('div', 'ot'); w.appendChild(el('b', '', it[1])); if (it[2]) w.appendChild(el('small', '', it[2])); r.appendChild(w);
    return r;
  }
  function askChoice(id, f) {
    open(f.name, '', false);
    var scrolled = finder(win, f, function (it) {
      return fill(button('op' + (it[0] === f.value ? ' on' : ''), '', function () {
        if (it[0] === f.value) return close();
        if (!f.ask) return send(id, it[0]);
        open(it[1], f.ask, true);
        actions(f.label || 'Yes', function () { send(id, it[0]); });
      }), it);
    });
    win.querySelector('.found').onscroll = scrolled;
    actions();
  }

  var ASK = { number: askNumber, text: askText, choice: askChoice, button: function (id, f) { if (f.ask) askSure(id, f); else send(id, true); } };

  function draw(html) {
    if (html) page.innerHTML = html;
    data = JSON.parse(document.getElementById('data').textContent);
    window.onscroll = null;
    [].forEach.call(page.querySelectorAll('[data-list]'), function (box) {
      var src = data.lists[box.getAttribute('data-list')];
      window.onscroll = finder(box, src, function (it) { var a = el('a', 'op'); a.href = src.to + it[0]; return fill(a, it); });
    });
  }

  page.onclick = function (e) {
    var b = up(e.target, 'data-f');
    if (!b || b.disabled) return;
    var id = b.getAttribute('data-f'), f = data.fields[id], i = b.getAttribute('data-i');
    opener = b;
    if (i === null) ASK[f.kind](id, f); else if (f.items[i][0] !== f.value) send(id, f.items[i][0]);
  };
  document.onkeydown = function (e) { if (e.keyCode === 27 && win.className !== 'win') close(); };
  draw();
};
