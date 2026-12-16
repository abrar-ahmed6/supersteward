{
  // Supersteward. Data comes from the build (cards, round, progress); answers and the live progress record live in the
  // artifact's db. Capabilities used when the viewer has them: db, comments, dictation, sample.
  const DATA = JSON.parse(document.getElementById('rv-data').textContent);
  const ROUND = DATA.round;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // ---------- icons and status glyphs ----------
  // One family of outline icons (the page's symbols, i-<name>), always beside a word, hidden from screen readers. A
  // state has one glyph (g-<shape>) wherever it shows, coloured by data-s: the ring fills as a thing moves along.
  const ic = (n, cls) => '<svg class="i' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const SHAPE = { open: 'ring', waiting: 'needs', stuck: 'stuck', working: 'half', review: 'three', done: 'done', unchecked: 'unchecked',
    draft: 'half', changed: 'needs', sent: 'three', settled: 'done', later: 'later', none: 'none', 'later-on': 'later-on', 'none-on': 'none-on', picked: 'done',
    pick: 'ring', box: 'box', 'box-on': 'box-on' };
  const gl = s => '<svg class="g" data-s="' + s + '" aria-hidden="true"><use href="#g-' + (SHAPE[s] || 'ring') + '"/></svg>';
  // A glyph that changes state while the reviewer is looking sweeps into its new state (once; transform and opacity
  // only), from the moment the saved answers have settled: never under Reduce Motion, never for one off screen.
  let glyphsMove = false;
  const setGlyph = (svg, s) => {
    if (!svg || svg.dataset.s === s) return;
    svg.dataset.s = s; svg.firstElementChild.setAttribute('href', '#g-' + (SHAPE[s] || 'ring'));
    if (!glyphsMove || reduce.matches || !svg.getClientRects().length) return;
    svg.classList.remove('anim'); svg.getBoundingClientRect(); svg.classList.add('anim');
  };
  document.addEventListener('animationend', ev => { if (ev.target.classList && ev.target.classList.contains('anim')) ev.target.classList.remove('anim'); });
  const ICON = { chev: ic('chev', 'chev'), tick: ic('check'), mic: ic('mic'), wand: ic('wand'), sparkle: ic('sparkle'), play: ic('play'), pause: ic('pause'), out: ic('out', 'out'), file: ic('file'), up: ic('up', 'tri') };
  // ---------- Claude's words: a small, safe Markdown ----------
  // Everything is escaped first; then only these come back: **bold**, *italic* or _italic_, `code`, https links (in a
  // new tab), lists (- or 1.), > quotes and line breaks. Anything else stays as typed. The reviewer's own words never
  // pass through here.
  // Every rule runs in time that grows with the line, never with its square: a bare link's tail is trimmed by a loop,
  // link words and bold are bounded, and a line longer than MD_LONG keeps only `code` and bare links.
  const MD_URL = /https:\/\/(?:[^\s&<>\u0000]|&amp;)+/g, MD_LONG = 2000;
  const mdLink = (href, text) => '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + text + '</a>';
  // What ends a bare link without belonging to it: punctuation, a quote, emphasis marks, an & (escaped) and a closing
  // bracket the link didn't open (a link may hold balanced brackets: …/Foo_(bar)).
  const URL_ENDS = ['&#39;', '&quot;', '&amp;'];
  const trimUrl = m => {
    let end = m.length, open = 0, shut = 0;
    for (let i = 0; i < end; i++) { const c = m.charCodeAt(i); if (c === 40) open++; else if (c === 41) shut++; }
    for (;;) {
      const ent = URL_ENDS.find(e => m.endsWith(e, end));
      if (ent) { end -= ent.length; continue; }
      const ch = m[end - 1];
      if (ch === ')' && shut > open) { shut--; end--; continue; }
      if (ch && '.,;:!?*_]\u201d\u2019\u00bb'.includes(ch)) { end--; continue; }
      return [m.slice(0, end), m.slice(end)];
    }
  };
  // Emphasis opens after a space, the start or an opening mark, and closes before a space, the end or a closing mark:
  // `src/*.ts and lib/*.ts` and snake_case names stay as written.
  const EM_OPEN = '(^|[\\s(\\[\\u201c\\u2018;>\\u0000])', EM_SHUT = '(?=$|[\\s.,;:!?)\\]\\u201d\\u2019&<\\u0000])';
  const EM_STAR = new RegExp(EM_OPEN + '\\*(?=[^\\s*])([^*\\n]{0,300}?[^\\s*])\\*' + EM_SHUT, 'g');
  const EM_LINE = new RegExp(EM_OPEN + '_(?=[^\\s_])([^_\\n]{0,300}?[^\\s_])_' + EM_SHUT, 'g');
  const mdInline = s => {
    const kept = [], hold = h => '\u0000' + (kept.push(h) - 1) + '\u0000';
    s = s.replace(/`([^`\n]+)`/g, (m, c) => hold('<code>' + c + '</code>'));
    const long = s.length > MD_LONG;
    if (!long) s = s.replace(/\[([^\]\n\u0000]{1,300})\]\((https:\/\/(?:[^\s&<>()\u0000]|&amp;|\([^\s&<>()\u0000]{0,200}\))+)\)/g, (m, t, u) => hold(mdLink(u, t)));
    s = s.replace(MD_URL, m => { const [u, tail] = trimUrl(m); return (u.length > 8 ? hold(mdLink(u, u)) : u) + tail; });
    if (!long) {
      s = s.replace(/\*\*(?=[^\s*])((?:[^*\n]|\*(?!\*)){0,300}?\S)\*\*/g, '<strong>$1</strong>');
      s = s.replace(EM_STAR, '$1<em>$2</em>').replace(EM_LINE, '$1<em>$2</em>');
    }
    return s.replace(/\u0000(\d+)\u0000/g, (m, i) => kept[+i]);
  };
  const md = t => {
    const lines = esc(String(t ?? '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '')).split('\n'), out = [];
    let para = [], list = null;
    const endPara = () => { if (para.length) out.push('<p>' + para.map(mdInline).join('<br>') + '</p>'); para = []; };
    const endList = () => { if (list) out.push('<' + list.tag + (list.start > 1 ? ' start="' + list.start + '"' : '') + '>' + list.items.map(x => '<li>' + mdInline(x) + '</li>').join('') + '</' + list.tag + '>'); list = null; };
    for (const line of lines) {
      const ul = /^\s*[-*•]\s+(.+)$/.exec(line), ol = /^\s*(\d{1,4})[.)]\s+(.+)$/.exec(line), qt = /^\s*&gt;\s?(.*)$/.exec(line);
      if (ul || ol) {
        const tag = ul ? 'ul' : 'ol';
        endPara(); if (list && list.tag !== tag) endList();
        if (!list) list = { tag, start: ol ? +ol[1] : 1, items: [] };
        list.items.push(ul ? ul[1] : ol[2]);
      } else if (qt) {
        endPara(); endList();
        const last = out[out.length - 1];
        if (last && last.startsWith('<blockquote>')) out[out.length - 1] = last.slice(0, -13) + '<br>' + mdInline(qt[1]) + '</blockquote>';
        else out.push('<blockquote>' + mdInline(qt[1]) + '</blockquote>');
      } else if (!line.trim()) { endPara(); endList(); }
      else if (list && /^\s{2,}\S/.test(line)) list.items[list.items.length - 1] += '<br>' + line.trim();
      else { endList(); para.push(line); }
    }
    endPara(); endList();
    return out.join('');
  };
  // One line of Claude's words inside other text (an evidence phrase, a round's note): inline marks only.
  const mdLine = t => mdInline(esc(String(t ?? '').replace(/\u0000/g, '')));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // The runtime gives window.claude.use; outside it (a file opened locally) every capability is absent.
  const inRuntime = !!(window.claude && typeof window.claude.use === 'function');
  const use = name => (inRuntime ? Promise.resolve(window.claude.use(name)).catch(() => null) : Promise.resolve(null));
  const cardKeys = new Set(DATA.cards.map(c => c.key));
  const itemsById = new Map(DATA.cards.map(c => [c.key, c]));
  const order = new Map(DATA.cards.map((c, i) => [c.key, i]));
  // Ids come from outside (cards, options, the db): every collection keyed by one has no prototype, and every read by
  // one checks the key is its own, so an option called "constructor" is an option, never JavaScript's (B14).
  const dict = () => Object.create(null);
  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const own = (o, k) => (has(o, k) ? o[k] : undefined);
  const toDict = o => { const d = dict(); if (o && typeof o === 'object') for (const k of Object.keys(o)) d[k] = o[k]; return d; };
  // key -> answers. verdict is "none" (None of these) or "later" (Decide later). The words on screen are the answer:
  // nothing keeps the words a rewrite replaced or a transcript (Undo keeps them on this device only, while it lasts).
  // useNote: the reviewer chose their note as the answer to a card that asks for a pick, for the words in useNoteFor.
  // seen: the card as it was when they answered (its signature, question, options, evidence and Claude's pick), so a
  // card Claude changes later says what changed. kept: they kept their answer after such a change. conflict: another
  // answer saved elsewhere at the same time, waiting beside this one for the reviewer. cleared: the picks None of these
  // or Decide later cleared (Undo gives them back, after a reload too). rev: the answer's revision (see answers).
  const state = dict();
  const blank = () => ({ picks: [], verdict: '', notes: dict(), note: '', useNote: false, useNoteFor: null, seen: null, kept: false, conflict: null, cleared: null, legacySent: null, rev: 0, updatedAt: 0, writes: dict() });
  const get = key => (has(state, key) ? state[key] : (state[key] = blank()));
  const omit = (o, k) => { const c = toDict(o); delete c[k]; return c; };
  // What the db holds for each card as this visit last read or wrote it, and when (a tick of `clock`): the version both
  // sides start from when answers made here meet answers saved elsewhere (another tab, another device, an earlier visit).
  // Each save counts up `rev` in the record, so a read older than what this visit already knows (a stale copy) is no
  // news, never taken for a newer answer.
  const base = dict(), known = dict(); let clock = 0;
  // Who saved: each visit (a tab, a device, a reload) has an id of its own, and each record says how many of each
  // visit's saves it holds (`writes`: visit id → its saves, counted). The db keeps only the last of two saves made at
  // the same moment, so a visit that reads a record without its own last save knows that save was replaced, and joins
  // the two again from the newest record both sides hold (`saw`: what this visit last read or wrote, per card).
  const ME = (() => { try { return Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(36)).join(''); } catch (e) { return Math.random().toString(36).slice(2) + Date.now().toString(36); } })();
  let saves = 0;
  const wrote = dict(), saw = dict();
  const setBase = (key, rec, tick) => { base[key] = rec; known[key] = tick; const h = has(saw, key) ? saw[key] : (saw[key] = []); if (h[h.length - 1] !== rec) h.push(rec); if (h.length > 30) h.shift(); };
  // A read that never answers (a dropped connection) must not hold anything up: past its time it counts as failed.
  const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no({ code: 'timeout' }), ms))]);

  // ---------- the page's store: every db call goes through here ----------
  // The rest of the page asks for what it needs (this round's answers, one card's answer, saving one, the live progress
  // record) and never meets the runtime's own shapes (collection, where, doc, onSnapshot), so another host could stand
  // in by giving the same few calls. Delivered data is frozen: every read hands back a copy.
  const store = (() => {
    let db = null, col = null;
    const copy = d => JSON.parse(JSON.stringify(d || {}));
    const answers = () => (col ||= db.collection('answers'));     // asked for on first use, after the live record starts
    return {
      connect: async () => { db = await use('db'); return !!db; },
      // This round's saved answers as [{id, data}]; where the db can't filter, all of them (the caller keeps this round's).
      roundAnswers: async round => {
        let snap;
        try { snap = await answers().where('round', '==', round).get(); } catch (e) { snap = await answers().get(); }
        return snap.docs.map(d => ({ id: d.id, data: copy(d.data()) }));
      },
      answer: async key => { const snap = await answers().doc(key).get(); return snap && snap.exists ? copy(snap.data()) : null; },
      saveAnswer: (key, body) => answers().doc(key).set(body),
      // One send: one record beside the answers ("<round>--send.<id>"), saved again as its parts post.
      saveSend: (round, id, body) => answers().doc(round + '--send.' + id).set(body),
      send: async (round, id) => { const snap = await answers().doc(round + '--send.' + id).get(); return snap && snap.exists ? copy(snap.data()) : null; },
      // The live progress record (supersteward.py sync puts it in "progress", document "now"), each time it changes.
      // fn(record), fn({}) when the line works but holds no record yet (a Reconnect that worked), or fn(null, error) once
      // the live line drops.
      watchProgress: fn => {
        try { return db.collection('progress').onSnapshot(snap => { const d = snap.docs.find(x => x.id === 'now'); fn(d ? copy(d.data()) : {}); }, e => fn(null, e || {})); } catch (e) { fn(null, e || {}); return null; }
      },
    };
  })();
  // ---------- the line to Claude: Send's comment calls go through here ----------
  const toClaude = (() => {
    let c = null;
    return {
      connect: async () => { c = await use('comments'); return !!c; },
      on: () => !!c,
      // 'available', or why not: 'no_session' (no Claude session watching), 'writers_only', 'off'.
      can: async () => { if (!c || !c.canSendToClaude) return 'off'; try { return await c.canSendToClaude(); } catch (e) { return 'off'; } },
      start: async text => (await c.sendToClaude({ anchor: await c.anchorFor($('.head h1')), text })).threadId,
      reply: (thread, text) => c.reply(thread, text),
    };
  })();
  // ---------- this device's memory ----------
  // What the page keeps on this device (how Details were left on each tab, what has been on screen), where the frame
  // lets it keep anything. Storage can be missing or throw: then nothing is kept, and nothing else changes.
  const device = (() => {
    let s = null;
    try { s = window.localStorage; s.setItem('supersteward.probe', '1'); s.removeItem('supersteward.probe'); } catch (e) { s = null; }
    const safe = f => { try { return s ? f(s) : null; } catch (e) { return null; } };
    // Pages published before the rename kept the same things under 'heimdall.': read one once, then keep it
    // under the new name, so nobody's Details or New marks reset. Dropping a key drops its old copy too, so
    // what was dropped (a send's stash, the one Details setting) never comes back from under the old name.
    const KEY = 'supersteward.', LEGACY = 'heimdall.';
    const read = (x, k) => {
      const v = x.getItem(k);
      if (v !== null || !k.startsWith(KEY)) return v;
      const was = x.getItem(LEGACY + k.slice(KEY.length));
      if (was !== null) x.setItem(k, was);
      return was;
    };
    return { ok: !!s, get: k => safe(x => read(x, k)), set: (k, v) => safe(x => x.setItem(k, v)), drop: k => safe(x => { x.removeItem(k); if (k.startsWith(KEY)) x.removeItem(LEGACY + k.slice(KEY.length)); }) };
  })();

  // linked: the db answered and the saved answers were asked for once; until then nothing saves.
  let linked = false, loaded = false, dictCap = null, canSend = 'off', sample = null;
  // Voice and Improve: 'wait' until the runtime answers, then 'on', or why not: 'browser' (this browser or window
  // can't take dictation), 'off' (voice was refused for this page), 'declined' (Claude wasn't allowed in this visit),
  // 'none' (not possible for this viewer: hidden).
  let dictState = 'wait', sampleState = 'wait', canWrite = true;
  // Until the saved answers arrive (or ten seconds pass), notes are read-only and picks wait, so nothing typed early
  // can overwrite what was saved on an earlier visit.
  let ready = false;
  // Signed out (no db for this viewer): the page is for reading only, and says how to answer (A1).
  let viewOnly = false;
  const canEdit = () => ready && !viewOnly && canWrite;

  // ---------- small things ----------
  const toastEl = $('#toast'); let toastTimer = 0, toastUndo = null, toastAt = 0, toastMin = 0, toastHeld = false;
  const toastQueue = [];
  const holdToast = () => { toastHeld = true; clearTimeout(toastTimer); };
  const letToastGo = () => { toastHeld = false; if (toastEl.classList.contains('on')) { clearTimeout(toastTimer); const ms = Math.max(1500, toastMin - (Date.now() - toastAt)); toastEl.style.setProperty('--t', ms + 'ms'); toastTimer = setTimeout(hideToast, ms); } };
  // A toast stays at least 5 seconds, or 50 ms for each character, whichever is longer; with Undo, at least 8 seconds.
  const toastFor = (msg, undo) => Math.max(undo ? 8000 : 5000, 50 * String(msg).length);
  toastEl.addEventListener('pointerenter', holdToast); toastEl.addEventListener('focusin', holdToast);
  toastEl.addEventListener('pointerleave', letToastGo); toastEl.addEventListener('focusout', letToastGo);
  // The next waiting toast shows once this one has had its time.
  const hideToast = () => { toastEl.classList.remove('on', 'act'); toastUndo = null; if (toastQueue.length) { const n = toastQueue.shift(); setTimeout(() => showToast(n.msg, n.undo), 200); } };
  // A toast can carry Undo for the step it reports; it stays a little longer then. A second toast never cuts the first
  // short: it waits its turn (once each).
  const toast = (msg, undo) => {
    if (toastEl.classList.contains('on') && (toastHeld || Date.now() - toastAt < toastMin)) {
      if (toastEl.firstChild && toastEl.firstChild.textContent === msg && !undo) return;
      if (!toastQueue.some(x => x.msg === msg)) toastQueue.push({ msg, undo });
      return;
    }
    showToast(msg, undo);
  };
  const showToast = (msg, undo) => {
    toastUndo = undo || null; toastAt = Date.now(); toastMin = toastFor(msg, !!undo); toastEl.style.setProperty('--t', toastMin + 'ms');
    toastEl.replaceChildren(document.createTextNode(msg));
    if (undo) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = 'Undo';
      b.addEventListener('click', () => { const f = toastUndo; hideToast(); if (f) f(); });
      toastEl.append(b);
    }
    toastEl.classList.toggle('act', !!undo); toastEl.classList.add('on');
    clearTimeout(toastTimer); if (!toastHeld) toastTimer = setTimeout(hideToast, toastMin);
  };
  // A quiet word for screen readers about something that changed on its own (an answer arriving, a choice taken).
  const sayEl = $('#say');
  const say = t => { if (!sayEl) return; sayEl.textContent = ''; requestAnimationFrame(() => { sayEl.textContent = t; }); };
  const day = ms => { try { return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch (e) { return ''; } };
  const num = x => (typeof x === 'number' && isFinite(x) ? x : null);
  const plural = (n, w, ws) => n + ' ' + (n === 1 ? w : ws || w + 's');
  // Figures as data, compact and whole: 182k and 1.2M tokens; 45s, 41m, 2h 15m and 3d 4h (two units at most, joined by a
  // no-break space, so a value never parts from its unit or its pair). Words ("3 minutes") only inside sentences.
  const NB = '\u00a0';
  const fmtTok = n => (n >= 999500 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n)));
  const fmtMin = m => {
    m = Math.max(0, m); if (m > 0 && m < 1) return Math.round(m * 60) + 's';
    m = Math.round(m); if (m < 60) return m + 'm';
    const d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), r = m % 60;
    return d ? d + 'd' + (h ? NB + h + 'h' : '') : h + 'h' + (r ? NB + r + 'm' : '');
  };
  // A figure set large: its units smaller, beside their numbers (2h 15m, 46%).
  const unitHtml = t => esc(t).replace(/(\d)([a-zA-Z%]+)/g, '$1<span class="u">$2</span>');
  const when = v => { const t = Date.parse(v || ''); return isNaN(t) ? null : t; };
  const ago = t => { const sec = (Date.now() - t) / 1000; return sec < 60 ? 'just now' : sec < 3600 ? Math.floor(sec / 60) + 'm ago' : sec < 86400 ? Math.floor(sec / 3600) + 'h ago' : sec < 172800 ? 'yesterday' : day(t); };
  const prettyModel = m => { const x = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(String(m || '')); return x ? x[1][0].toUpperCase() + x[1].slice(1) + ' ' + x[2] + (x[3] ? '.' + x[3] : '') : String(m || ''); };
  const https = u => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');
  const sentence = t => { t = String(t || '').trim(); t = t.charAt(0).toUpperCase() + t.slice(1); return /[.!?…]$/.test(t) ? t : t + '.'; };
  const hhmm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const sentWhen = ms => { const d = new Date(ms); return d.toDateString() === new Date().toDateString() ? hhmm(d) : day(ms) + ', ' + hhmm(d); };
  const hash = t => { let h = 5381; for (const ch of String(t)) h = (Math.imul(h, 33) + ch.codePointAt(0)) >>> 0; return h.toString(36); };

  // ---------- Details: technical evidence, closed unless the reviewer opens it ----------
  // Opening or closing one is remembered on this device for its own tab (Review, Work and Insights apart: the owner's
  // call) and becomes how that tab's Details start on the next visit; where the page can't keep anything (a frame that
  // refuses storage), every Details starts closed.
  const TAB = { c: 'review', w: 'work', i: 'insights' };
  const tabOf = id => TAB[String(id).split(':')[0]] || 'review';
  // The one setting Review and Work shared in the first build of 0.4.0 becomes where each of them starts, once.
  const shared = device.get('supersteward.details');
  if (shared) { ['review', 'work'].forEach(t => { if (device.get('supersteward.details.' + t) === null) device.set('supersteward.details.' + t, shared); }); device.drop('supersteward.details'); }
  const startOpen = Object.fromEntries(Object.values(TAB).map(t => [t, device.get('supersteward.details.' + t) === 'open']));
  const detailsState = new Map();    // a Details the reviewer opened or closed on this visit keeps that when Work redraws
  // Its summary, the same everywhere: an icon, a label ("Details", or on Work "Worked 41m"), a hint, a chevron last.
  const details = (id, inner, o = {}) => {
    if (!inner) return '';
    const open = detailsState.has(id) ? detailsState.get(id) : startOpen[tabOf(id)];
    return '<details class="more" data-id="' + esc(id) + '" data-was="' + (open ? 'open' : 'closed') + '"' + (open ? ' open' : '') + '><summary>' + ic(o.icon || 'code') + '<span>' + (o.label || 'Details') + '</span>'
      + (o.hint ? '<span class="hint">' + esc(o.hint) + '</span>' : '') + ICON.chev + '</summary><div class="more-body">' + inner + '</div></details>';
  };
  // A file list the reviewer opened stays open when Work redraws (each minute, or when a newer record arrives).
  const openFiles = new Set();
  document.addEventListener('toggle', ev => {
    const d = ev.target;
    if (d.matches?.('details.more')) {
      if (d.open === (d.dataset.was === 'open')) return;     // as drawn: not the reviewer's doing
      d.dataset.was = d.open ? 'open' : 'closed'; detailsState.set(d.dataset.id, d.open);
      device.set('supersteward.details.' + tabOf(d.dataset.id), d.open ? 'open' : 'closed');
    } else if (d.matches?.('details.files[data-id]')) { if (d.open) openFiles.add(d.dataset.id); else openFiles.delete(d.dataset.id); }
  }, true);

  // ---------- new since you looked, on this device ----------
  // One quiet word: New on a card or a piece of work this device hasn't had on screen, Updated on a piece of work whose
  // state, note, summary, next step, checks or findings changed since it was last on screen. The first visit is where
  // looking starts: everything it knows when it opens counts as seen, once, and work that arrives or changes while it
  // is open is marked (A8). After that an item counts as seen once most of it has been on screen: 60% of the card or row,
  // or of the screen when it is taller than the screen; its word stays until the page is opened again. A card that has
  // an answer shows no New (the reviewer answered it, here or elsewhere), but counts as seen only once it has been on
  // screen here. Where the page can't keep anything, every visit is a first one and nothing is marked.
  const SEEN = 'supersteward.seen.' + hash(document.title);
  const seenRec = (() => { try { const v = JSON.parse(device.get(SEEN) || 'null'); return v && typeof v === 'object' && v.c && v.w ? { c: toDict(v.c), w: toDict(v.w) } : null; } catch (e) { return null; } })();
  const firstLook = !seenRec;
  const seenHere = seenRec || { c: dict(), w: dict() };
  // What makes a piece of work Updated: its state and words, its checks, findings and evidence, and its git state.
  const gitSig = g => (g && typeof g === 'object' ? [g.branch, g.pushed, g.merged, g.pr && g.pr.state, g.changes && g.changes.files].map(v => String(v ?? '')).join('/') : '');
  const workSig = x => hash([x.status, x.title, x.note, x.summary, x.next, JSON.stringify(x.checks || null), JSON.stringify(x.findings || null), x.reopened, JSON.stringify(x.evidence || null), gitSig(x.git)].map(v => String(v ?? '')).join('\u0001'));
  const words = new Map();           // this visit's word for each item ('c:<card>' or 'w:<work>'), kept once it's seen
  let keepAt = 0;
  // Written a moment later (at once when the page goes away), joined with what another tab of this page kept meanwhile;
  // only the newest 400 of each kind.
  const writeSeen = () => {
    clearTimeout(keepAt); keepAt = 0;
    let now = null; try { now = JSON.parse(device.get(SEEN) || 'null'); } catch (e) {}
    const trim = o => Object.fromEntries(Object.entries(o).slice(-400));
    device.set(SEEN, JSON.stringify({ c: trim({ ...(now && now.c), ...seenHere.c }), w: trim({ ...(now && now.w), ...seenHere.w }) }));
  };
  const keepSeen = () => { if (device.ok && !keepAt) keepAt = setTimeout(writeSeen, 300); };
  let baselined = false;
  const baseline = () => {           // the first visit: everything it knows when it opens counts as seen, once
    if (!firstLook || !device.ok || baselined) return;
    baselined = true;
    DATA.cards.forEach(c => { seenHere.c[c.key] = 1; });
    workItems().forEach(x => { seenHere.w[x.id] = workSig(x); });
    keepSeen();
  };
  const markHtml = (id, word) => (word ? '<span class="new" data-seen="' + esc(id) + '"><span class="vh">, </span>' + word + '<span class="vh"> since you looked</span></span>' : '');
  const cardMark = c => {
    if (firstLook) return '';
    const k = 'c:' + c.key;
    if (!has(seenHere.c, c.key) && !words.has(k)) words.set(k, 'New');
    return markHtml(k, words.get(k));
  };
  const workMark = x => {
    if (firstLook && !device.ok) return '';         // nothing can be kept here: every visit is a first one
    const k = 'w:' + x.id, had = own(seenHere.w, x.id);
    if (had === undefined) words.set(k, 'New');
    else if (had !== workSig(x) && words.get(k) !== 'New') words.set(k, 'Updated');
    return markHtml(k, words.get(k));
  };
  // On screen: 60% of the card or row in sight (of the screen, for one taller than it) while the page is in front.
  const seenRow = el => el.closest('#view-review > .dec, #view-work .w') || el;
  const onScreen = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => {
    if (document.visibilityState !== 'visible') return;
    for (const e of es) {
      const tall = e.boundingClientRect.height, view = e.rootBounds ? e.rootBounds.height : innerHeight;
      if (!e.isIntersecting || !tall || e.intersectionRect.height / Math.min(tall, view) < 0.6) continue;
      const id = e.target.dataset.seenRow; if (!id) continue;
      onScreen.unobserve(e.target);
      if (id.startsWith('c:')) seenHere.c[id.slice(2)] = 1;
      else { const x = workItems().find(w => 'w:' + w.id === id); if (x) seenHere.w[x.id] = workSig(x); }
      keepSeen();
    }
  }, { threshold: Array.from({ length: 21 }, (_, i) => i / 20) }) : null;
  const watchSeen = root => { if (onScreen) $$('[data-seen]', root).forEach(m => { const el = seenRow(m); el.dataset.seenRow = m.dataset.seen; onScreen.unobserve(el); onScreen.observe(el); }); };
  const unwatchSeen = root => { if (onScreen) $$('[data-seen]', root).forEach(m => onScreen.unobserve(seenRow(m))); };

  // ---------- where it is in the code ----------
  // Each link opens the file at its line in a new tab; work that isn't pushed has no address yet and says so.
  const codeLink = c => {
    if (!c || typeof c.path !== 'string') return '';
    const at = num(c.line) ? ':' + c.line + (num(c.end) ? '–' + c.end : '') : '', label = c.label ? '<em>' + esc(c.label) + '</em>' : '';
    const body = ICON.file + '<span class="p">' + esc(c.path) + (at ? '<span class="l">' + at + '</span>' : '') + '</span>' + label;
    const url = https(c.url);
    return url ? '<li><a href="' + esc(url) + '" target="_blank" rel="noopener" title="Open in a new tab">' + body + ICON.out + '</a></li>'
      : '<li><span class="local">' + body + (c.local ? '<em>Only on this computer</em>' : '') + '</span></li>';
  };
  const codeLinks = list => (Array.isArray(list) && list.length ? '<ul class="code" aria-label="Where this is in the code">' + list.map(codeLink).join('') + '</ul>' : '');

  // ---------- decisions ----------
  const fmtDur = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const noteBlock = (key, opt, value, label) => {
    const wait = !ready && cardKeys.has(key), ro = wait || viewOnly;
    return '<div class="note" data-item="' + esc(key) + '"' + (opt ? ' data-opt="' + esc(opt) + '"' : '') + '>'
      + '<div class="field"><textarea rows="1" placeholder="' + esc(viewOnly ? '' : wait ? 'Loading your answers…' : label) + '" aria-label="' + esc(label) + '"' + (ro ? ' readonly' : '') + '>' + esc(value) + '</textarea>'
      + '<div class="tools"><button type="button" class="btn ghost small" data-act="tidy" hidden>' + ICON.wand + 'Improve</button>'
      + '<button type="button" class="btn ghost icon mic" data-act="mic" aria-label="Speak your note" hidden' + (wait ? ' disabled' : '') + '>' + ICON.mic + '</button></div></div>'
      + '<div class="partial" aria-live="polite"></div>'
      + '<div class="note-foot"><span class="why" aria-live="polite"></span><span class="state"></span><button type="button" class="btn ghost small" data-act="tidy-undo" hidden>' + ic('undo') + '<span>Undo rewrite</span></button></div>'
      + '<div class="tidy" hidden></div></div>';
  };
  // A card's picks are a radio group on a "one" card and a group of checkboxes on a "many" card. Space or Enter picks
  // (they are buttons), and picking a chosen one again clears it. Each is named by its option, never by its state:
  // aria-checked says whether it's picked. A radio group is one stop in the Tab order (the chosen one, else the first),
  // and the arrow keys move between its radios without picking. Claude's pick is never chosen for the reviewer.
  const pickRole = c => (c.mode === 'many' ? 'checkbox' : 'radio');
  const groupAttrs = c => ' role="' + (c.mode === 'many' ? 'group' : 'radiogroup') + '" aria-labelledby="t-' + esc(c.key) + '"';
  const optName = (c, o) => o.label || 'option ' + (c.options.indexOf(o) + 1);
  const stop = (c, id) => { if (c.mode !== 'one') return ''; const ids = c.choices.length ? c.choices.map(x => x.id) : c.options.map(x => x.id), s = get(c.key); return ' tabindex="' + (id === (ids.find(x => s.picks.includes(x)) || ids[0]) ? 0 : -1) + '"'; };
  // A radio ring on a one-answer card, a box on a many-answer card; picked, it fills with the accent and a check.
  const pickMark = (c, on) => (c.mode === 'many' ? (on ? 'box-on' : 'box') : (on ? 'picked' : 'pick'));
  const pickInner = (c, on) => gl(pickMark(c, on)) + '<span>' + (on ? 'Picked' : 'Pick') + '</span>';
  const pickBtn = (c, o, on) => '<button type="button" class="btn small" data-act="pick" role="' + pickRole(c) + '" aria-checked="' + on + '" aria-label="' + esc('Pick ' + optName(c, o)) + '"' + stop(c, o.id)
    + (canEdit() ? '' : ' disabled') + '>' + pickInner(c, on) + '</button>';
  // The Tab stop moves to the radio given (the arrow keys), else to the chosen one, else stays where it was.
  const rove = (group, to) => {
    const rs = $$('[role="radio"]', group); if (!rs.length) return;
    const t = to || rs.find(b => b.getAttribute('aria-checked') === 'true') || rs.find(b => b.tabIndex === 0) || rs[0];
    rs.forEach(b => { b.tabIndex = b === t ? 0 : -1; });
  };
  document.addEventListener('keydown', ev => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const b = ev.target.closest?.('[role="radio"]'), g = b && b.closest('[role="radiogroup"]'); if (!g) return;
    const rs = $$('[role="radio"]', g).filter(x => !x.disabled), i = rs.indexOf(b), k = ev.key;
    const j = k === 'ArrowRight' || k === 'ArrowDown' ? i + 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? i - 1 : k === 'Home' ? 0 : k === 'End' ? rs.length - 1 : null;
    if (j === null || i < 0) return;
    ev.preventDefault();
    const to = rs[(j + rs.length) % rs.length]; rove(g, to); to.focus();
  });
  const picksOnTiles = c => c.mode !== 'none' && !c.choices.length;
  const LET = i => (i > 25 ? LET(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
  const kbd = i => '<span class="key" aria-hidden="true">' + LET(i) + '</span>';
  // A note on an option: beside Pick, an icon button named in words; with no Pick beside it, the words show too.
  const noteName = (o, has) => (has ? 'Your note on ' : 'Add a note on ') + (o.label || 'this');
  const noteBtn = (c, o, has) => {
    const alone = !picksOnTiles(c);
    return '<button type="button" class="btn ghost ' + (alone ? 'small' : 'icon') + ' note-btn" data-act="note-toggle" aria-expanded="' + has + '"' + (alone ? '' : ' aria-label="' + esc(noteName(o, has)) + '"') + '>'
      + ic('note') + (alone ? '<span>' + (has ? 'Note' : 'Add a note') + '</span>' : '') + '</button>';
  };
  // A note that arrived (saved elsewhere, or just written) opens its field, and its button says there's a note.
  const syncNoteBtn = (b, has) => {
    const t = b.closest('.tile'), c = t && itemsById.get(t.dataset.item), o = c && c.options.find(x => x.id === t.dataset.opt); if (!o) return;
    b.setAttribute('aria-expanded', 'true');
    if (b.hasAttribute('aria-label')) b.setAttribute('aria-label', noteName(o, has)); else { const w = $('span', b); if (w) w.textContent = has ? 'Note' : 'Add a note'; }
  };
  const tile = (c, o) => {
    const s = get(c.key), on = s.picks.includes(o.id);
    const note = own(s.notes, o.id) || '';
    // A text option is its words, in the serif Claude's own words use; a film or still opens full screen. A card's only
    // picture (often a side-by-side comparison) gets the whole row; a landscape one, two columns.
    const wide = o.type === 'text' ? '' : c.options.length === 1 ? ' solo' : o.w / o.h > 1.25 ? ' wide' : '';
    const body = o.type === 'text'
      ? '<div class="txt">' + esc(o.text) + '<span class="tick">' + ICON.tick + '</span></div>'
      : '<button type="button" class="media" data-act="open" style="--ar:' + o.w + '/' + o.h + '" aria-label="Open ' + esc(o.label || 'this') + ' full screen' + (o.type === 'video' ? ' (film, ' + fmtDur(o.dur) + ')' : '') + '">'
        + (o.type === 'video'
          ? '<video muted loop playsinline preload="metadata" poster="' + esc(o.poster) + '" src="' + esc(o.src) + '"></video><span class="dur">' + ICON.play + fmtDur(o.dur) + '</span>'
          : '<span class="wait">Loading picture…</span><img loading="lazy" decoding="async" src="' + esc(o.src) + '" alt="' + esc(o.label) + '">')
        + '<span class="tick">' + ICON.tick + '</span></button>';
    return '<figure class="tile' + wide + (o.type === 'text' ? ' text' : '') + '" data-item="' + esc(c.key) + '" data-opt="' + esc(o.id) + '"' + (on ? ' data-picked' : '') + (wide === ' solo' && o.h ? ' style="--solo-ar:' + (o.w / o.h).toFixed(3) + '"' : '') + '>'
      + body
      // One line under it: its letter when the pictures are what's picked, and its label (Claude's pick is said once,
      // in Claude's box under the options).
      // Always there, so the tiles of a row keep their rows: picture, caption, actions.
      + '<figcaption class="cap">' + (picksOnTiles(c) ? kbd(c.options.indexOf(o)) : '') + (o.label ? '<span class="label">' + esc(o.label) + '</span>' : '') + '</figcaption>'
      + '<div class="tile-foot"><div class="row">' + (picksOnTiles(c) ? pickBtn(c, o, on) : '') + noteBtn(c, o, !!note) + '</div>'
      + '<div class="tile-note"' + (note ? '' : ' hidden') + '>' + noteBlock(c.key, o.id, note, 'Your note on ' + (o.label || 'this')) + '</div></div>'
      + '</figure>';
  };
  // After Claude's pick: None of these, an option row with its glyph where a letter goes, and Decide later, a quiet
  // button; each says in a line what it does. Pressed, None of these lights as a picked option does and its glyph
  // fills; Decide later sits on a deeper fill with its glyph filled. Each comes with Undo.
  const VERDICT = { none: 'None of these', later: 'Decide later' };
  const verdictBtn = (v, s, k) => {
    const on = s.verdict === v, at = ' data-act="verdict" data-v="' + v + '" aria-pressed="' + on + '" aria-describedby="v' + v[0] + '-' + k + '"' + (canEdit() ? '' : ' disabled');
    return v === 'none' ? '<button type="button" class="btn opt"' + at + ' aria-label="' + VERDICT.none + '"><span class="key gk">' + gl(on ? 'none-on' : 'none') + '</span><span class="l">' + VERDICT.none + '<span class="d" id="vn-' + k + '">None of them works; say why in your note.</span></span></button>'
      : '<p class="later"><button type="button" class="btn small"' + at + '>' + gl(on ? 'later-on' : 'later') + '<span>' + VERDICT.later + '</span></button><span class="d" id="vl-' + k + '">Keep it open; Claude won’t act on it yet.</span></p>';
  };
  const pickable = c => c.mode !== 'none' && (c.options.length > 0 || c.choices.length > 0);
  // What counts: the moment a film note starts with is no note on its own (N3, noteText with the answer hash below);
  // picks and notes on options that are gone from the card no longer count (R5).
  const optsOf = c => (c.choices.length ? c.choices : c.options);
  const validPicks = (c, s) => s.picks.filter(id => optsOf(c).some(x => x.id === id));
  const liveNotes = (c, s) => Object.fromEntries(c.options.filter(o => noteText(own(s.notes, o.id))).map(o => [o.id, own(s.notes, o.id)]));
  const anyNote = (c, s) => !!noteText(s.note) || Object.keys(liveNotes(c, s)).length > 0;
  // What a card's answer is: 'answer'; 'later' (Decide later); 'note' (notes on a card that asks for a pick, with no
  // pick: a note alone never answers it, R1); or '' (nothing yet). A card with nothing to pick is answered by its notes.
  // The note answers a card with picks only when the reviewer said so, for those very words (noteOk).
  const kindOf = (c, s) => {
    if (!pickable(c)) return anyNote(c, s) ? 'answer' : '';
    if (s.verdict === 'later') return 'later';
    if (s.verdict === 'none' || validPicks(c, s).length || noteOk(s)) return 'answer';
    return anyNote(c, s) ? 'note' : '';
  };
  // The card as the reviewer saw it when they answered, and what Claude changed in it since: the question, how many
  // answers it takes, each option (its words, and its picture, film or wording by content) and choice, Claude's pick,
  // the evidence and how easy it is to undo. Answers saved before 0.6 carry no signature and give no signal; those of
  // 0.6's first build say what they knew (the question, the options and Claude's pick), and only a real change there
  // counts.
  const qNorm = t => String(t || '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  const evKey = e => (!e ? '' : typeof e === 'string' ? 'text:' + e : (e.state || '') + ':' + (e.how || ''));
  const snapOf = c => ({ sig: c.sig || '', q: hash(qNorm(c.title) + '\u0001' + qNorm(c.line)), m: c.mode, p: c.pick || '', e: evKey(c.evidence), r: c.reversible || '',
    o: Object.fromEntries(c.options.map(x => [x.id, [x.label || '', hash([x.type || '', x.hash || x.src || '', x.text || ''].join('\u0001'))]])),
    ch: Object.fromEntries(c.choices.map(x => [x.id, x.label || ''])) });
  const readSnap = v => {
    if (!v || typeof v !== 'object' || typeof v.sig !== 'string' || !v.sig) return null;
    const str = t => (typeof t === 'string' ? t : ''), o = dict();
    for (const [k, a] of Object.entries(v.o && typeof v.o === 'object' ? v.o : {})) if (Array.isArray(a)) o[k] = [str(a[0]), str(a[1])];
    const s = { sig: v.sig, q: str(v.q), p: str(v.p), o };
    if (typeof v.m === 'string') { s.m = v.m; s.e = str(v.e); s.r = str(v.r); s.ch = dict(); for (const [k, x] of Object.entries(v.ch && typeof v.ch === 'object' ? v.ch : {})) s.ch[k] = str(x); }
    return s;
  };
  const EV_WORD = { verified: 'Verified', inferred: 'Inferred', unverified: 'Not verified' };
  const evWord = k => { const st = String(k || '').split(':')[0]; return !k ? 'none' : st === 'text' ? 'a description' : EV_WORD[st] || 'none'; };
  const changesOf = (c, s) => {
    const was = s.seen; if (!was || !was.sig || !c.sig || was.sig === c.sig) return null;
    const now = snapOf(c), out = [], v2 = typeof was.m === 'string';
    const name = (o, id) => '“' + ((has(o, id) && (Array.isArray(o[id]) ? o[id][0] : o[id])) || id) + '”';
    if (v2 ? was.q !== now.q : was.q && was.q !== hash((c.title || '') + '\u0001' + (c.line || ''))) out.push('The question changed.');
    if (v2 && was.m !== now.m) out.push(now.m === 'many' ? 'It now takes several answers.' : now.m === 'one' ? 'It now takes one answer.' : 'It now asks only for a note.');
    const wo = was.o, no = v2 ? now.o : Object.fromEntries(optsOf(c).map(x => [x.id, [x.label || '', hash([x.type || '', x.src || '', x.text || ''].join('\u0001'))]]));
    for (const id of Object.keys(no)) if (!has(wo, id)) out.push('Option ' + name(no, id) + ' added.');
    for (const id of Object.keys(wo)) if (!has(no, id)) out.push('Option ' + name(wo, id) + ' removed.');
    for (const id of Object.keys(no)) if (has(wo, id)) {
      if (wo[id][0] !== no[id][0]) out.push('Option ' + name(wo, id) + ' is now ' + name(no, id) + '.');
      else if (wo[id][1] !== no[id][1]) { const o = c.options.find(x => x.id === id); out.push('Option ' + name(no, id) + ' has a new ' + (o && o.type === 'video' ? 'film' : o && o.type === 'image' ? 'picture' : 'wording') + '.'); }
    }
    if (v2) {
      const wc = was.ch, nc = now.ch;
      for (const id of Object.keys(nc)) if (!has(wc, id)) out.push('Choice ' + name(nc, id) + ' added.');
      for (const id of Object.keys(wc)) if (!has(nc, id)) out.push('Choice ' + name(wc, id) + ' removed.');
      for (const id of Object.keys(nc)) if (has(wc, id) && wc[id] !== nc[id]) out.push('Choice ' + name(wc, id) + ' is now ' + name(nc, id) + '.');
    }
    const all = sn => { const d = dict(); for (const [k, v] of Object.entries(sn.o || {})) d[k] = v; for (const [k, v] of Object.entries(sn.ch || {})) d[k] = [v]; return d; };
    const W = all(was), N = v2 ? all(now) : no;
    if ((was.p || '') !== now.p) out.push(was.p && now.p ? 'Claude’s pick changed from ' + name(W, was.p) + ' to ' + name(N, now.p) + '.' : now.p ? 'Claude now suggests ' + name(N, now.p) + '.' : 'Claude no longer suggests ' + name(W, was.p) + '.');
    if (v2 && was.e !== now.e) out.push(evWord(was.e) !== evWord(now.e) ? 'The evidence is now ' + evWord(now.e) + ' (it was ' + evWord(was.e) + ').' : 'Claude’s evidence changed.');
    if (v2 && was.r !== now.r) out.push(now.r === 'hard' ? 'It is now hard to undo.' : now.r === 'easy' ? 'It is now easy to change later.' : 'It no longer says how easy it is to undo.');
    return out.length ? out : v2 ? ['The card changed.'] : null;
  };
  // A card Claude changed after it was answered (or left for later): its answer as saved counts here, even when the
  // option it picked is gone (R5).
  const storedKind = (c, s) => (!pickable(c) ? (anyNote(c, s) ? 'answer' : '') : s.verdict === 'later' ? 'later' : s.verdict === 'none' || s.picks.length || noteOk(s) ? 'answer' : '');
  const changedOf = c => { const s = get(c.key); return storedKind(c, s) ? changesOf(c, s) : null; };
  // What a pick rests on, in one of three states, each a word and its own icon (never colour alone); a plain line from
  // an earlier round still shows as it was written.
  const EVIDENCE = { verified: ['shield', 'Verified', 'good'], inferred: ['scan', 'Inferred', 'info'], unverified: ['dashed', 'Not verified', 'warn'] };
  const evidenceHtml = e => {
    if (!e) return '';
    if (typeof e === 'string') return '<span class="meta-i">' + ic('flask') + '<span>' + mdLine(e) + '</span></span>';
    const v = EVIDENCE[e.state]; if (!v) return '';
    return '<span class="meta-i" data-ev="' + e.state + '" data-tone="' + v[2] + '">' + ic(v[0]) + '<span><b>' + esc(v[1]) + '</b>' + (e.how ? ': ' + mdLine(e.how) : '') + '</span></span>';
  };
  const REVERSIBLE = { easy: 'Easy to change later', hard: 'Hard to undo' };
  const choiceBtn = (c, x, on, i) => '<button type="button" class="btn opt" data-act="choose" data-choice="' + esc(x.id) + '"' + (c.mode === 'none' ? '' : ' role="' + pickRole(c) + '" aria-checked="' + on + '"' + stop(c, x.id))
    + (c.mode === 'none' || !canEdit() ? ' disabled' : '') + '>' + kbd(i) + '<span class="l">' + esc(x.label) + '</span></button>';
  // The control that folds an open card (or an opened finished task) again: named Fold, described by the title.
  const foldUp = (act, ctl, by, shown) => '<button type="button" class="fold-up" data-act="' + act + '" aria-expanded="true" aria-controls="' + ctl + '" aria-label="Fold" aria-describedby="' + by + '" title="Fold"' + (shown ? '' : ' hidden') + '>' + ICON.chev + '</button>';
  // Where a card stands, as its glyph shows it: open, a draft, sent, settled, left for later, or changed since answered.
  const cardState = c => {
    const s = get(c.key), t = statusOf(c, s);
    if (t === CHANGED || t === CONFLICT) return 'changed';
    if (kindOf(c, s) === 'later') return 'later';
    return t === 'Settled' ? 'settled' : t.startsWith('Sent') || t === 'Accepted in chat' ? 'sent' : t === 'Draft' || t === 'Not saved' || t === 'Saving…' ? 'draft' : 'open';
  };
  const card = c => {
    const s = get(c.key), k = esc(c.key), st = cardState(c);
    const pickLabel = c.pick ? ((c.choices.find(x => x.id === c.pick) || c.options.find(x => x.id === c.pick) || {}).label || '') : '';
    // How easy the decision is to change later, and what Claude's pick rests on: each an icon and its words.
    const meta = [REVERSIBLE[c.reversible] ? '<span class="meta-i">' + ic(c.reversible === 'hard' ? 'lock' : 'undo') + '<span>' + esc(REVERSIBLE[c.reversible]) + '</span></span>' : '',
      evidenceHtml(c.evidence)].filter(Boolean);
    const tilesPick = picksOnTiles(c), metaHtml = meta.length ? '<p class="claude-meta">' + meta.join('') + '</p>' : '';
    return '<article class="dec" id="item-' + k + '" data-item="' + k + '" data-state="' + st + '">'
      // Folded once answered: the decision, the answer and where it stands on one row; opening it shows the card again.
      + '<h2 class="fold" hidden><button type="button" data-act="unfold" aria-expanded="false" aria-controls="body-' + k + '">' + gl(st) + '<span class="fold-l"><span class="fold-t">' + esc(c.title) + '</span><span class="fold-a"></span></span><span class="fold-s"></span>' + ICON.chev + '</button></h2>'
      + '<div class="dec-body" id="body-' + k + '">'
      + '<h2 class="title" tabindex="-1">' + gl(st) + '<span class="tt"><span id="t-' + k + '">' + esc(c.title) + '</span><span class="vh st-word"></span>' + cardMark(c) + '</span></h2>'
      + foldUp('fold', 'body-' + k, 't-' + k)
      // `from` quotes the reviewer: their words exactly as written, never formatted.
      + (c.from ? '<p class="from">' + ic('note') + '<span>' + esc(c.from) + '</span></p>' : '')
      + (c.line ? '<div class="line md">' + md(c.line) + '</div>' : '') + (c.live ? '<p class="live-note">' + mdLine(c.live) + '</p>' : '')
      // What changed since the reviewer answered (Claude's change), or on another device just before Send; filled in place.
      + '<div class="changed" role="note" hidden></div><div class="elsewhere" role="note" hidden></div><div class="conflict" role="note" hidden></div>'
      // How easy it is to undo and what the pick rests on come before the options, so they inform the choice (T6).
      + metaHtml
      + (c.options.length ? '<div class="opts' + (c.options.every(o => o.type === 'text') ? ' text' : '') + '"' + (tilesPick ? groupAttrs(c) : '') + '>' + c.options.map(o => tile(c, o)).join('') + '</div>' : '')
      + (c.choices.length ? '<div class="choices"' + (c.mode === 'none' ? '' : groupAttrs(c)) + '>' + c.choices.map((x, i) => choiceBtn(c, x, s.picks.includes(x.id), i)).join('') + '</div>' : '')
      // Claude's suggestion: its own quiet box (never picked for the reviewer): the pick, and why in Claude's message type.
      + (c.pick && c.why ? '<div class="claude"><p class="suggest">' + ICON.sparkle + '<span>Claude suggests <b>' + esc(pickLabel || c.pick) + '</b></span></p><div class="why md">' + md(sentence(c.why)) + '</div></div>' : '')
      // None of these and Decide later, and under them what was chosen, when it goes, and Undo while the card is open.
      + (pickable(c) ? '<div class="verdicts">' + verdictBtn('none', s, k) + verdictBtn('later', s, k) + '<p class="v-note" hidden></p></div>' : '')
      + noteBlock(c.key, null, s.note, c.mode === 'none' ? 'Anything to change?' : 'Add a note')
      // A note answers a card that asks for a pick only when the reviewer says so (R1).
      + (pickable(c) ? '<p class="note-use" hidden><button type="button" class="btn ghost small quiet" data-act="use-note" aria-pressed="false" aria-describedby="t-' + k + '">' + gl('box') + '<span>Use my note as the answer</span></button></p>' : '')
      + details('c:' + c.key, codeLinks(c.code))
      + '</div></article>';
  };
  const views = { review: $('#view-review'), work: $('#view-work'), insights: $('#view-insights') };
  const rail = $('#rail');
  let railKey = '', spyAt = 0;
  const renderRail = () => {
    rail.hidden = DATA.cards.length < 2;
    rail.innerHTML = '<ol>' + DATA.cards.map(c => '<li><a href="#item-' + esc(c.key) + '" data-act="goto" data-key="' + esc(c.key) + '">' + gl(cardState(c)) + '<span>' + esc(c.title) + '</span></a></li>').join('') + '</ol>';
    spy();
  };
  // The decision in view: the last whose top has passed a line 30% down the window; at the page's end, the one the
  // reviewer went to from the rail, when it is on screen.
  const spy = () => {
    spyAt = 0; if (!rail.getClientRects().length) return;
    const line = innerHeight * 0.3, end = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    let k = '';
    for (const el of $$('#view-review > .dec')) if (!k || el.getBoundingClientRect().top <= line) k = el.dataset.item;
    const r = end && railKey && document.getElementById('item-' + railKey); if (r && r.getBoundingClientRect().top < innerHeight) k = railKey;
    $$('a', rail).forEach(a => { if (a.dataset.key === k) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current'); });
  };
  const spySoon = () => { if (!spyAt) spyAt = requestAnimationFrame(spy); };
  addEventListener('scroll', spySoon, { passive: true }); addEventListener('resize', spySoon, { passive: true });
  const renderItems = () => {
    unwatchSeen(views.review);
    // Who can read the answers is said before anything is written (T8).
    views.review.innerHTML = DATA.cards.length ? '<p class="audience">' + ic('user') + '<span>People who can open this page can read your saved answers.</span></p>' + DATA.cards.map(card).join('')
      : '<p class="empty">When Claude adds decisions, open this page again to see them.</p>';     // the top line says there are none (E2)
    $$('#view-review .new').forEach(m => { m.hidden = true; });       // shown once the saved answers say the card has none
    watchSeen(views.review);
    growAll($$('#view-review .note textarea'));
    syncAllTools();
    watchVideos(); renderBar(); renderSummary(); renderRail();
  };
  // A note's height follows its words and its width: measured when it's drawn or typed in, and again whenever its
  // width changes. A field drawn inside a hidden tab or a folded card has no width yet, so it's measured once it
  // shows; a phone turning or a panel opening beside the page does the same. The second measure waits a frame, so a
  // height never changes inside the observer's own callback.
  const sized = new WeakMap(), watched = new WeakSet(), regrow = new Set(); let regrowAt = 0;
  const fit = typeof ResizeObserver === 'function' ? new ResizeObserver(es => {
    for (const { target: ta, contentRect: r } of es) {
      if (!ta.isConnected) { fit.unobserve(ta); continue; }
      if (!r.width) { sized.delete(ta); continue; }           // hidden: measured again once it shows
      if (sized.get(ta) === r.width) continue;               // only its height changed, which grow did
      sized.set(ta, r.width); regrow.add(ta);
    }
    if (regrow.size && !regrowAt) regrowAt = requestAnimationFrame(() => { regrowAt = 0; const list = [...regrow].filter(ta => ta.isConnected); regrow.clear(); growAll(list); });
  }) : null;
  const grow = ta => growAll([ta]);
  const growAll = list => {
    list.forEach(ta => { if (fit && !watched.has(ta)) { watched.add(ta); fit.observe(ta); } ta.style.height = 'auto'; });
    const hs = list.map(ta => [ta.scrollHeight, parseFloat(getComputedStyle(ta).minHeight) || 40]);
    list.forEach((ta, i) => { const [h, min] = hs[i]; ta.style.height = Math.min(240, Math.max(min, h)) + 'px'; ta.style.overflow = h > 240 ? 'auto' : 'hidden'; });
  };

  // One film plays at a time, so a phone isn't decoding three at once: the one the reviewer pointed at or tapped, else
  // the first that is mostly on screen. Never with Reduce Motion, and never while the page is hidden.
  let io = null, chosen = null;
  const seen = new Set();
  const playOne = () => {
    const films = $$('#view-review video'), live = document.visibilityState === 'visible' && !cur;
    const pick = live ? (seen.has(chosen) ? chosen : films.find(v => seen.has(v)) || null) : null;
    films.forEach(v => { if (v === pick) v.play().catch(() => {}); else if (!v.paused) v.pause(); });
  };
  const watchVideos = () => {
    io?.disconnect(); seen.clear();
    if (reduce.matches || !('IntersectionObserver' in window)) { $$('#view-review video').forEach(v => v.pause()); return; }
    io = new IntersectionObserver(es => { es.forEach(e => { if (e.isIntersecting && e.intersectionRatio >= 0.6) seen.add(e.target); else seen.delete(e.target); }); playOne(); }, { threshold: [0, 0.6, 1] });
    $$('#view-review video').forEach(v => io.observe(v));
  };
  const choose = el => { const v = el.closest('.tile')?.querySelector('video'); if (v && v !== chosen) { chosen = v; playOne(); } };
  document.addEventListener('pointerover', ev => { if (ev.pointerType === 'mouse' && ev.target.closest?.('.tile .media')) choose(ev.target); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { $$('video').forEach(v => v.pause()); saveNow(); if (keepAt) writeSeen(); }
    else { watchVideos(); checkSend(); refreshAnswers(); watchSeen(document); }       // what another tab or device saved meanwhile joins in
  });
  addEventListener('pagehide', () => { saveNow(); if (keepAt) writeSeen(); });

  // ---------- routing ----------
  const ALIAS = { waiting: 'review', progress: 'work', plan: 'work', board: 'review' };   // the addresses of earlier versions
  const route = () => {
    const name = (location.hash || '#review').slice(1), view = views[ALIAS[name] || name] ? ALIAS[name] || name : 'review';
    const was = document.body.dataset.view;
    for (const [k, el] of Object.entries(views)) el.hidden = k !== view;
    $$('.tabs a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + view ? 'page' : 'false'));
    document.body.dataset.view = view;
    if (view === 'review') spySoon();
    if (view === 'work') renderWork();
    if (view === 'insights') safely(renderInsights);
    bar.dataset.away = view === 'review' ? '' : '1'; renderBar();
    placePill(!!was && was !== view);
    // The new tab's content fades in (120 ms, opacity only); the tab left goes at once.
    if (was && was !== view && !reduce.matches) { const el = views[view]; el.classList.remove('fade'); el.getBoundingClientRect(); el.classList.add('fade'); }
  };
  addEventListener('hashchange', route);
  views.review.parentElement.addEventListener('animationend', ev => { if (ev.target.classList.contains('view')) ev.target.classList.remove('fade'); });
  // The tabs' pill sits under the tab shown and slides to the next (transform only: it moves, and scales from the old
  // tab's width to the new one's). Placed again when the tabs change size (fonts loading, a count appearing).
  const tabsEl = $('.tabs'), pill = $('.tabs .pill');
  let pillAt = null;
  const placePill = slide => {
    const a = $('.tabs a[aria-current="page"]'); if (!a || !pill) return;
    const x = a.offsetLeft, w = a.offsetWidth, from = pillAt;
    if (from && from.x === x && from.w === w) return;
    pillAt = { x, w }; pill.style.width = w + 'px';
    pill.style.transition = 'none';
    if (!slide || !from || !from.w || reduce.matches) { pill.style.transform = 'translateX(' + x + 'px)'; return; }
    pill.style.transform = 'translateX(' + from.x + 'px) scaleX(' + (from.w / w).toFixed(4) + ')';
    pill.getBoundingClientRect();
    pill.style.transition = ''; pill.style.transform = 'translateX(' + x + 'px)';
  };
  if (typeof ResizeObserver === 'function' && tabsEl) new ResizeObserver(() => placePill(false)).observe(tabsEl);
  // A redraw that meets data it can't draw leaves what's shown, never the step that called it (a save, a send).
  const safely = fn => { try { fn(); } catch (e) { if (window.console) console.warn('Supersteward: could not draw', e); } };

  // ---------- answers: read, joined and saved without losing any ----------
  // Identity and order come from revisions and content, never from a device's clock: a time is a receipt, nothing more.
  // Each card's answer has a revision (rev) that only goes up: a change here sets it past both this visit's and the
  // db's; a join that changes the answer does the same; a join that takes the db's answer takes its rev. Its hash
  // (answerHash) names what it says. Send records it, and settles and compares by it; supersteward.py computes the same.
  //
  // The answer hash (record contract v3, §1), one block that stands alone: the checks read it from the built page and
  // test it against the vectors supersteward.py's tests hold. What an answer says, as canonical JSON (keys in UTF-16
  // order, strings exactly as JSON.stringify writes them, no separator inside free text): the picks, None of these or
  // Decide later, the note and the notes on options (a film's moment alone is no note: ASCII digits only, as in
  // supersteward.py), whether the note is the answer (for the words it was given for), and the card it answered (its
  // signature). Kept after a change, the revision, a conflict and the like are not part of it.
  const STAMPS = /At [0-9]+(?:\.[0-9]+)? s of [0-9]+(?:\.[0-9]+)? s:/g;
  const noteText = t => (typeof t === 'string' && t.replace(STAMPS, '').trim() ? t.trim() : '');
  const textHash = t => { let a = 5381, b = 2166136261; for (const ch of String(t)) { const cp = ch.codePointAt(0); a = (Math.imul(a, 33) + cp) >>> 0; b = Math.imul(b ^ cp, 16777619) >>> 0; } return a.toString(36) + '-' + b.toString(36); };
  const noteOk = s => s.useNote === true && !!noteText(s.note) && (s.useNoteFor == null || s.useNoteFor === textHash(noteText(s.note)));
  const canon = v => (Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v));
  const hashed = (s, sig) => {
    const ns = s.notes && typeof s.notes === 'object' ? s.notes : {}, notes = Object.create(null);
    for (const k of Object.keys(ns)) { const t = noteText(ns[k]); if (t) notes[k] = t; }
    return { picks: [...new Set((Array.isArray(s.picks) ? s.picks : []).filter(x => typeof x === 'string'))].sort(), verdict: s.verdict === 'none' || s.verdict === 'later' ? s.verdict : '',
      note: noteText(s.note), notes, useNote: noteOk(s), sig };
  };
  const answerHash = s => textHash(canon(hashed(s, s.seen && typeof s.seen === 'object' && typeof s.seen.sig === 'string' ? s.seen.sig : '')));
  // An answer from before 0.6, which never said what card it answered, compares without it.
  const looseHash = s => textHash(canon(hashed(s, ''))); // The answer hash ends here. (On a code line: the build drops whole-line comments.)
  // Everything a record holds besides its counters, in a fixed order: the same answer, saved twice, is one answer.
  const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(q => [q, x[q]])) : x));
  const bodySig = s => stable([answerHash(s), !!s.kept, s.conflict || null, s.cleared || null, s.useNoteFor ?? null, s.seen || null, s.legacySent || null]);
  const sameSetS = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  const answerOf = s => ({ picks: [...s.picks], verdict: s.verdict || '', note: s.note, notes: toDict(s.notes), useNote: noteOk(s) });
  // Two sides changed the same thing since the version both started from (`was`): a field only one side changed takes
  // that side's; picks on a card that takes several join; of two notes where one only carries on the other's words, the
  // longer stays. Anything else is two different answers: this side's stays in place (nothing moves under the
  // reviewer's cursor), the db's waits beside it (`conflict`), the card shows both, and it can't go until the reviewer
  // chooses. Never by whose clock is later.
  const merge3 = (key, was, mine, theirs) => {
    const c = itemsById.get(key), out = { ...mine, picks: [...mine.picks], notes: toDict(mine.notes) };
    const one = f => (stable(mine[f] ?? null) === stable(was[f] ?? null) ? theirs[f] ?? null : mine[f] ?? null);
    const prior = one('conflict'), cf = prior ? { ...prior, ...(prior.notes ? { notes: toDict(prior.notes) } : {}) } : {};
    const ans = s => ({ picks: [...s.picks], verdict: s.verdict || '' }), eqA = (a, b) => sameSetS(a.picks, b.picks) && a.verdict === b.verdict;
    const A0 = ans(was), A1 = ans(mine), A2 = ans(theirs);
    if (eqA(A1, A0) || eqA(A1, A2)) { out.picks = A2.picks; out.verdict = A2.verdict; }
    else if (!eqA(A2, A0)) {
      if (c && c.mode === 'many' && !A0.verdict && !A1.verdict && !A2.verdict) out.picks = [...new Set([...A1.picks, ...A2.picks])].filter(x => (A1.picks.includes(x) && A2.picks.includes(x)) || !A0.picks.includes(x));
      else cf.picks = A2;
    }
    const pick3 = (n0, n1, n2, park) => {
      if (n1 === n2 || n1 === n0) return n2;
      if (n2 === n0) return n1;
      const a = n1.trim(), b = n2.trim();
      if (norm(a) === norm(b) || (b && a.startsWith(b))) return a === b ? n2 : n1;
      if (a && b.startsWith(a)) return n2;
      park(n2); return n1;
    };
    out.note = pick3(was.note, mine.note, theirs.note, v => { cf.note = v; });
    const notes = dict();
    for (const o of new Set([...Object.keys(mine.notes), ...Object.keys(theirs.notes), ...Object.keys(was.notes)])) {
      const n = pick3(own(was.notes, o) || '', own(mine.notes, o) || '', own(theirs.notes, o) || '', v => { (cf.notes ||= dict())[o] = v; });
      if (n.trim()) notes[o] = n;
    }
    out.notes = notes;
    // Whether the note is the answer goes with the words it was given for: the side that changed it holds (R1).
    const u = stable([mine.useNote, mine.useNoteFor]) === stable([was.useNote, was.useNoteFor]) ? theirs : mine;
    out.useNote = !!u.useNote; out.useNoteFor = u.useNoteFor ?? null;
    out.seen = one('seen'); out.kept = !!one('kept'); out.cleared = one('cleared');
    out.legacySent = theirs.legacySent || mine.legacySent || null;
    out.conflict = tidyConflict(cf, out);
    out.writes = theirs.writes; out.updatedAt = Math.max(mine.updatedAt || 0, theirs.updatedAt || 0);
    // The db's answer keeps its rev; this side's own change, already past the db's, keeps its own; a new join goes past both.
    out.rev = bodySig(out) === bodySig(theirs) ? theirs.rev || 0
      : bodySig(out) === bodySig(mine) && (mine.rev || 0) > (theirs.rev || 0) ? mine.rev : Math.max(mine.rev || 0, theirs.rev || 0) + 1;
    return { state: out, arrived: bodySig(out) !== bodySig(mine) && !out.conflict, met: !!out.conflict && stable(out.conflict) !== stable(mine.conflict || null) };
  };
  // A parked answer the same as the one in place is no conflict.
  const tidyConflict = (cf, s) => {
    const out = {};
    if (cf.picks && !(sameSetS(cf.picks.picks, s.picks) && (cf.picks.verdict || '') === (s.verdict || ''))) out.picks = { picks: [...cf.picks.picks], verdict: cf.picks.verdict || '' };
    if (typeof cf.note === 'string' && norm(cf.note) !== norm(s.note)) out.note = cf.note;
    const ns = dict();
    for (const [o, t] of Object.entries(cf.notes || {})) if (norm(t) !== norm(own(s.notes, o) || '')) ns[o] = t;
    if (Object.keys(ns).length) out.notes = ns;
    return Object.keys(out).length ? out : null;
  };
  // The record as saved: the answer as it stands, nothing more (N1), with its revision and hash.
  const bodyOf = (key, s) => {
    const c = itemsById.get(key), body = { v: 2, round: ROUND.id, card: c.id, picks: s.picks, notes: s.notes, note: s.note, rev: s.rev || 0, hash: answerHash(s), updatedAt: s.updatedAt || 0 };
    if (s.verdict) body.verdict = s.verdict;
    if (s.useNote) { body.useNote = true; if (typeof s.useNoteFor === 'string') body.useNoteFor = s.useNoteFor; }
    if (s.kept) body.kept = true;
    for (const f of ['seen', 'conflict', 'cleared', 'legacySent']) if (s[f]) body[f] = s[f];
    return body;
  };
  // A saved answer, read defensively: whatever the db holds, only strings and lists of strings get through (an empty
  // note on an option carries nothing). Words kept beside a note by earlier versions (rawNote, tidied, spokenNote and
  // the like) are left unread: the words on screen are the answer. A draft of an earlier version that says it was sent
  // keeps that (legacySent): what was sent, when its words are still the ones sent, else only that something was.
  const docState = v => {
    v = v && typeof v === 'object' ? v : {};
    const obj = o => (o && typeof o === 'object' && !Array.isArray(o) ? o : {}), list = a => (Array.isArray(a) ? a.filter(x => typeof x === 'string') : []);
    const strs = o => { const d = dict(); for (const [k, t] of Object.entries(obj(o))) if (typeof t === 'string' && t.trim()) d[k] = t; return d; };
    const str = t => (typeof t === 'string' ? t : '');
    const counts = o => { const d = dict(); for (const [k, n] of Object.entries(obj(o))) if (typeof n === 'number' && isFinite(n) && n > 0) d[k] = n; return d; };
    const cf = obj(v.conflict), conflict = {};
    if (cf.picks && typeof cf.picks === 'object') conflict.picks = { picks: list(cf.picks.picks), verdict: cf.picks.verdict === 'none' || cf.picks.verdict === 'later' ? cf.picks.verdict : '' };
    if (typeof cf.note === 'string') conflict.note = cf.note;
    if (Object.keys(obj(cf.notes)).length) { conflict.notes = dict(); for (const [k, t] of Object.entries(cf.notes)) if (typeof t === 'string') conflict.notes[k] = t; }
    const cl = obj(v.cleared);
    const s = { ...blank(), picks: list(v.picks), verdict: v.verdict === 'none' || v.verdict === 'later' ? v.verdict : '', notes: strs(v.notes), note: str(v.note),
      useNote: v.useNote === true, useNoteFor: typeof v.useNoteFor === 'string' ? v.useNoteFor : null, seen: readSnap(v.seen), kept: v.kept === true, conflict: Object.keys(conflict).length ? conflict : null,
      cleared: Array.isArray(cl.picks) ? { picks: list(cl.picks) } : null, rev: Number.isInteger(v.rev) && v.rev > 0 ? v.rev : 0, updatedAt: num(v.updatedAt) || 0, writes: counts(v.writes) };
    if (v.v === 2) {
      const ls = obj(v.legacySent);
      if (num(ls.at) > 0) s.legacySent = { at: ls.at, rev: Number.isInteger(ls.rev) ? ls.rev : 0, state: ls.state && typeof ls.state === 'object' ? readAnswer(ls.state) : null };
    } else if (num(v.sentAt) > 0) s.legacySent = { at: v.sentAt, rev: s.rev, state: (num(v.updatedAt) || 0) <= v.sentAt ? answerOf(s) : null };
    return s;
  };
  const readAnswer = a => { const d = docState(a); return { picks: d.picks, verdict: d.verdict, note: d.note, notes: d.notes, useNote: a.useNote === true }; };
  // A record older than what this visit knows: a lower rev, holding no save this visit hasn't seen (a stale copy of the
  // record, from a read that lags). A lower rev that holds a save this visit hasn't seen is news: a save made elsewhere
  // from an older copy.
  const fresher = (t, b) => Object.entries(t.writes || {}).some(([id, n]) => n > (own(b.writes || {}, id) || 0));
  const stale = (key, theirs) => has(known, key) && (theirs.rev || 0) < (base[key].rev || 0) && !fresher(theirs, base[key]);
  // This visit's last save of the card isn't in the record as read: a save made elsewhere at the same moment replaced it.
  const replaced = (key, theirs) => (own(wrote, key) || 0) > (own(theirs.writes || {}, ME) || 0);
  // Record t holds record r: every save r holds, t holds too (or a later save of the same visit, which carries it).
  const holds = (t, r) => Object.entries(r.writes || {}).every(([id, n]) => n <= (own(t.writes || {}, id) || 0));
  // Another visit (a tab, a device) saved this card since `w` (its record's save counts then).
  const movedSince = (key, w) => has(base, key) && Object.entries(base[key].writes || {}).some(([id, n]) => id !== ME && n > (own(w || {}, id) || 0));
  // A card's record, as read, joined with this visit's answer. A stale copy is no news (`older`). A record that lost
  // this visit's last save is joined from the newest record this visit read or wrote that it still holds (what both
  // sides started from), so the changes of both stay; the joined answer is then saved again. Otherwise it's joined from
  // what this visit last read or wrote.
  const joinRead = (key, read) => {
    const older = stale(key, read), theirs = older ? base[key] : read, lost = !older && replaced(key, theirs);
    const was = lost ? [...(own(saw, key) || [])].reverse().find(x => holds(theirs, x)) || blank() : has(known, key) ? base[key] : blank();
    const r = merge3(key, was, get(key), theirs);
    if (lost) wrote[key] = own(theirs.writes || {}, ME) || 0;       // its words are in the joined answer now, which saves next
    return { r, theirs, older, lost };
  };
  // Saves a card's answer as joined from `from` (the record as read): the record carries the answer's rev and hash, and
  // counts this save under this visit's id beside every other visit's count from `from`.
  const put = (key, s, from) => {
    const n = ++saves, body = { ...bodyOf(key, s), by: ME, writes: { ...(from.writes || {}), [ME]: n } };
    return store.saveAnswer(key, body).then(() => { if (n > (own(wrote, key) || 0)) { wrote[key] = n; setBase(key, docState(body), ++clock); } return body.rev; });
  };
  const timers = dict(), writing = dict(), again = dict(), retry = dict(), checks = dict(), failedAt = dict();
  // This visit holds a change the db hasn't confirmed: its answer isn't the one the db last gave or took.
  const pending = key => bodySig(get(key)) !== bodySig(has(base, key) ? base[key] : blank());
  // Saving…, Saved and Not saved, under each note of the card: shown, not announced (the bar says what didn't save).
  const setState = (key, text) => $$('.note[data-item="' + CSS.escape(key) + '"] .state').forEach(el => { el.textContent = text; });
  // A change: the answer's revision moves past what this visit and the db hold, and it saves a moment later.
  const save = key => {
    const s = get(key); s.rev = Math.max(s.rev || 0, has(base, key) ? base[key].rev || 0 : 0) + 1; s.updatedAt = Date.now();
    setState(key, linked || !loaded ? 'Saving…' : 'Not saved: open this page signed in to Claude to keep your answers.');
    clearTimeout(timers[key]); timers[key] = setTimeout(() => { timers[key] = 0; flush(key); }, 700);
    safely(renderBar); safely(renderSummary); safely(() => syncFold(key));
  };
  // A save that fails: the card says so and stays open, the bar says so with Retry, and it is tried again, waiting longer
  // each time (3, 6, 12, 24, then every 30 seconds). A refusal (this viewer may not save here) stops it, makes the page
  // read-only, and offers to copy the answers.
  const DENIED = ['permission_denied', 'forbidden', 'not_granted', 'unauthenticated'], tries = dict();
  const failed = (key, e, rev) => {
    failedAt[key] = Math.max(own(failedAt, key) || 0, rev || get(key).rev || 0);
    unsaved.add(key);
    if (DENIED.includes(e && e.code)) return refuse(e);
    safely(() => showAnswer(key)); safely(renderBar);
    const n = (tries[key] = (own(tries, key) || 0) + 1);
    setState(key, 'Not saved yet. Trying again…');
    clearTimeout(retry[key]); retry[key] = setTimeout(() => flush(key), Math.min(30000, 3000 * 2 ** Math.min(n - 1, 4)));
  };
  // A save of revision `rev` went through. Saved shows only when nothing newer waits, and an older success never clears
  // a newer failure.
  const savedOk = (key, rev) => {
    if (rev >= (own(failedAt, key) || 0)) delete failedAt[key];
    if (has(failedAt, key)) return;
    tries[key] = 0;
    if (pending(key)) { setState(key, 'Saving…'); return; }
    setState(key, 'Saved'); dropStash(key);
    if (unsaved.delete(key)) { safely(() => showAnswer(key)); }
    safely(renderBar); safely(() => syncFold(key));
  };
  // A save made at the same moment as one in another tab can be replaced by it: a moment after saving, the card is read
  // once more, so a replaced save is found and joined again while the page is still open.
  const checkLater = key => { clearTimeout(checks[key]); checks[key] = setTimeout(() => { checks[key] = 0; if (!timers[key] && !writing[key]) flush(key); }, 2000); };
  // Each save reads the card's saved answer first and joins it, field by field, with what this visit changed, so a save
  // keeps what another tab or device saved before it; a save of this visit that another replaced is joined again (see
  // joinRead). One write at a time per card. A read that fails leaves the change unsaved, and says so.
  const flush = async key => {
    if (!linked) { setState(key, loaded ? 'Not saved: open this page signed in to Claude to keep your answers.' : 'Saving once your saved answers load…'); return; }
    if (!canWrite) return;
    if (writing[key]) { again[key] = true; return; }
    writing[key] = true; clearTimeout(retry[key]); retry[key] = 0; clearTimeout(checks[key]);
    try {
      const tick = ++clock;
      let read;
      try { const d = await within(store.answer(key), 8000); read = d ? docState(d) : blank(); }
      catch (e) {
        again[key] = false;
        if (DENIED.includes(e && e.code)) { unsaved.add(key); refuse(e); return; }
        unsaved.add(key); setState(key, 'Not saved yet. Trying again…'); safely(() => showAnswer(key)); safely(renderBar);
        retry[key] = setTimeout(() => flush(key), 3000); return;
      }
      const { r, theirs } = joinRead(key, read);
      setBase(key, theirs, tick);
      if (bodySig(r.state) !== bodySig(get(key)) || r.state.rev !== get(key).rev) { state[key] = r.state; safely(() => showCard(key)); safely(renderBar); safely(renderSummary); arrivedSay(key, r); }
      if (bodySig(r.state) === bodySig(theirs)) { savedOk(key, theirs.rev || 0); return; }
      setState(key, 'Saving…');
      try { savedOk(key, await within(put(key, r.state, theirs), 15000)); checkLater(key); }
      catch (e) { failed(key, e, r.state.rev); }
    } finally {
      writing[key] = false;
      if (again[key]) { again[key] = false; flush(key); }
    }
  };
  // Another device's answer arrived in place, or two different answers met (then the card shows both).
  const arrivedSay = (key, r) => {
    const c = itemsById.get(key); if (!c) return;
    if (r.met) say('Two different answers were saved for “' + c.title + '”. Choose which to use.');
    else if (r.arrived) toast('Another edit arrived on “' + c.title + '”.');
  };
  // Leaving the page, or hiding it (on a phone that can be the last moment the page runs): nothing is written without
  // reading the card first, so a tab that closes can never write an old copy over a newer save from elsewhere (A6). The
  // changes not yet confirmed are kept on this device and each is saved the usual way; whatever the page has no time to
  // save is joined in and saved on its next visit here.
  const STASH = 'supersteward.pending.' + hash(document.title) + '.' + ROUND.id;
  const readStash = () => { try { const v = JSON.parse(device.get(STASH) || 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? toDict(v) : dict(); } catch (e) { return dict(); } };
  const writeStash = v => { if (Object.keys(v).length) device.set(STASH, JSON.stringify(v)); else if (device.get(STASH)) device.drop(STASH); };
  const stash = () => {
    const v = readStash();
    for (const [id, x] of Object.entries(v)) if (!x || x.by === ME) delete v[id];
    for (const key of cardKeys) if (pending(key) && (timers[key] || writing[key] || retry[key] || unsaved.has(key) || (get(key).rev || 0) > (has(base, key) ? base[key].rev || 0 : 0))) v[key + '|' + ME] = { key, by: ME, state: bodyOf(key, get(key)), base: has(base, key) ? bodyOf(key, base[key]) : null };
    writeStash(v);
  };
  const dropStash = key => { const v = readStash(), id = key + '|' + ME; if (!has(v, id)) return; delete v[id]; writeStash(v); };
  const saveNow = () => { stash(); for (const key of cardKeys) if (timers[key]) { clearTimeout(timers[key]); timers[key] = 0; flush(key); } };
  // On the next visit here, what didn't save is joined with what the db holds now, from the copy it was made from, and
  // kept as this visit's own until it saves.
  const unstash = () => {
    const v = readStash(); let took = false;
    for (const [id, x] of Object.entries(v)) {
      if (x && x.by === ME) continue;
      delete v[id]; took = true;
      const key = x && typeof x.key === 'string' ? x.key : '';
      if (!cardKeys.has(key) || !x.state || typeof x.state !== 'object') continue;
      const mine = docState(x.state), was = x.base ? docState(x.base) : blank(), theirs = get(key);
      const r = merge3(key, was, mine, theirs);
      if (bodySig(r.state) === bodySig(theirs)) continue;
      state[key] = r.state; showCard(key); flush(key);
    }
    if (took) { writeStash(v); stash(); }
  };
  // The sends' records of this round, as read (see "send to Claude"); then every saved answer, each joined with this
  // visit's (a card being written, or read more recently on its own, keeps what it has). Returns the cards that changed
  // here, and the cards whose answers here aren't saved yet.
  const loadAnswers = async () => {
    const tick = ++clock;
    const docs = await store.roundAnswers(ROUND.id);
    readSends(docs.filter(d => d.data && d.data.kind === 'send' && d.data.round === ROUND.id && String(d.id).startsWith(ROUND.id + '--send.')));
    const saved = new Map(docs.filter(d => cardKeys.has(d.id)).map(d => [d.id, docState(d.data)]));
    const out = { changed: [], unsaved: [], met: [], arrived: [] };
    for (const key of cardKeys) {
      if ((own(known, key) || 0) > tick || writing[key]) continue;
      const { r, theirs, older } = joinRead(key, saved.get(key) || blank());
      if (older) continue;
      setBase(key, theirs, tick);
      if (bodySig(r.state) !== bodySig(get(key)) || r.state.rev !== get(key).rev) { state[key] = r.state; out.changed.push(key); }
      if (r.met) out.met.push(key); else if (r.arrived && loaded) out.arrived.push(key);
      if (bodySig(r.state) !== bodySig(theirs)) out.unsaved.push(key);
    }
    verified = true; slowLoad = false;
    return out;
  };
  const afterLoad = (r, first) => {
    r.changed.forEach(showCard);
    if (first) unstash();
    renderBar(); renderSummary(); syncViewer();
    r.met.forEach(k => arrivedSay(k, { met: true })); r.arrived.forEach(k => arrivedSay(k, { arrived: true }));
    r.unsaved.forEach(k => { if (!writing[k]) flush(k); });
    foldLeft(first && !activeKey && scrollY < 1);     // a reload that keeps its place leaves what's on screen open
  };
  // Answers saved in another tab or on another device since this page read them join in, in place: when the reviewer
  // comes back to the page, and before each Send. A read is waited for 8 seconds at most, but one that answers later
  // still joins in and is shown, so what a note field shows is always what the next keystroke saves.
  let refreshing = null;
  const refreshAnswers = () => {
    if (!linked || !ready) return Promise.resolve();
    if (!refreshing) {
      const run = loadAnswers().then(r => afterLoad(r, false), () => {});
      refreshing = within(run, 8000).catch(() => {}).finally(() => { refreshing = null; });
    }
    return refreshing;
  };

  // ---------- interactions ----------
  let doneOpen = false;
  const openWork = new Set();        // finished work the reviewer unfolded
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const tileEl = b.closest('.tile'), key = b.closest('[data-item]')?.dataset.item;
    const act = b.dataset.act;
    const off = b.getAttribute('aria-disabled') === 'true';
    if (act === 'mic') return off ? explain(b) : mic(b);
    if (act === 'tidy') return off ? explain(b) : tidy(b.closest('.note'));
    if (act === 'tidy-use') return useTidy(b.closest('.note'));
    if (act === 'tidy-keep') { const box = b.closest('.note'); closeTidy(box); return $('textarea', box)?.focus({ preventScroll: true }); }
    if (act === 'tidy-retry') { const box = b.closest('.note'); closeTidy(box); return tidy(box); }
    if (act === 'tidy-undo') return undoTidy(b.closest('.note'));
    if (act === 'unfold') return unfold(b.closest('.dec'));
    if (act === 'fold') { const el = b.closest('.dec'); keepPlace(() => setFold(el, true)); return $('.fold button', el).focus(); }
    if (act === 'why') return toast(b.title);
    if (act === 'verdict') return setVerdict(key, b.dataset.v);
    if (act === 'verdict-undo') return undoVerdict(key);
    if (act === 'use-note') return useNote(key);
    if (act === 'keep') return keepAnswer(key);
    if (act === 'conflict') return settleConflict(key, b.dataset.field || 'picks', b.dataset.side);
    if (act === 'bar-drop') return dropRest(recovering());
    if (act === 'bar-retry') { for (const k of unsaved) { clearTimeout(retry[k]); retry[k] = 0; flush(k); } return; }
    if (act === 'bar-show') { const k = [...unsaved][0]; return k && goTo(k); }
    if (act === 'copy-answers') return copyAnswers(b);
    if (act === 'relive') return liveTrying ? undefined : startProgressLive();
    if (act === 'goto') { ev.preventDefault(); if (b.closest('#rail')) railKey = b.dataset.key; return goTo(b.dataset.key); }
    if (act === 'done-toggle') { doneOpen = !doneOpen; return renderWork(); }
    if (act === 'work-open' || act === 'work-close') {
      const id = b.closest('.w').dataset.id; if (act === 'work-open') openWork.add(id); else openWork.delete(id); renderWork();
      const row = $('#view-work .w[data-id="' + CSS.escape(id) + '"] ' + (act === 'work-open' ? '.w-title' : '.w-fold')); if (row) { if (act === 'work-open') row.tabIndex = -1; row.focus({ preventScroll: act === 'work-open' }); }
      return;
    }
    if (act === 'open' && tileEl) return openViewer(key, tileEl.dataset.opt, b);
    if (act === 'pick' && tileEl) return pick(key, tileEl.dataset.opt);
    if (act === 'choose') return pick(key, b.dataset.choice);
    if (act === 'note-toggle' && tileEl) {
      const box = $('.tile-note', tileEl), open = box.hidden;
      box.hidden = !open; b.setAttribute('aria-expanded', open);
      if (open) { const ta = $('textarea', box); grow(ta); ta.focus(); }
    }
  });
  // The picks, None of these and Decide later as they stand, on the card and in the viewer: aria-checked on the picks,
  // aria-pressed on None of these and Decide later, so a screen reader hears each one change.
  const offered = new Set();         // cards where Use my note as the answer has been offered (said once)
  const showAnswer = key => {
    const c = itemsById.get(key), s = get(key), el = document.getElementById('item-' + key); if (!c || !el) return;
    $$('[data-act="choose"]', el).forEach(x => { x.disabled = !canEdit() || c.mode === 'none'; if (x.hasAttribute('role')) { const on = s.picks.includes(x.dataset.choice); x.setAttribute('aria-checked', on); setGlyph($('.g', x), pickMark(c, on)); } });
    $$('.tile', el).forEach(t => {
      const on = s.picks.includes(t.dataset.opt); t.toggleAttribute('data-picked', on);
      const pb = $('[data-act="pick"]', t), o = c.options.find(x => x.id === t.dataset.opt);
      if (pb && o) { pb.disabled = !canEdit(); pb.setAttribute('aria-checked', on); setGlyph($('.g', pb), pickMark(c, on)); pb.lastElementChild.textContent = on ? 'Picked' : 'Pick'; }
    });
    $$('[role="radiogroup"]', el).forEach(g => rove(g));
    $$('[data-act="verdict"]', el).forEach(x => { const on = s.verdict === x.dataset.v; x.disabled = !canEdit(); x.setAttribute('aria-pressed', on); setGlyph($('.g', x), on ? x.dataset.v + '-on' : x.dataset.v); });
    syncVNote(key);
    const nt = $('.dec-body > .note textarea', el);
    if (nt && canEdit()) nt.placeholder = s.verdict === 'none' && !s.note.trim() ? 'What would work better? (optional)' : (c.mode === 'none' ? 'Anything to change?' : 'Add a note');
    // A note on a card that asks for a pick: the offer to make it the answer, while nothing is picked (R1). It answers
    // only for the words it was given for: changed elsewhere, it is offered again.
    const nu = $('.note-use', el), nb = nu && $('[data-act="use-note"]', nu);
    if (nu) {
      const was = nu.hidden;
      nu.hidden = !canEdit() || !noteText(s.note) || !!validPicks(c, s).length || !!s.verdict;
      nb.setAttribute('aria-pressed', noteOk(s)); setGlyph($('.g', nb), noteOk(s) ? 'box-on' : 'box');
      if (was && !nu.hidden && !offered.has(key)) { offered.add(key); say('You can use this note as your answer to “' + c.title + '”.'); }
    }
    syncChanged(key);
    // New: hidden once the card has an answer (the reviewer answered it, here or elsewhere); it counts as seen only
    // once it has been on screen here.
    const nm = $('.dec-body > h2.title .new', el);
    if (nm) nm.hidden = !ready || !!kindOf(c, s);
    // A folded card whose answer was taken back (Undo, or another tab), or that changed, opens whole again: never a
    // blank folded row, and never a change out of sight.
    if (el.hasAttribute('data-folded') && !foldable(c)) keepPlace(() => setFold(el, false));
    syncFold(key); syncViewer();
  };
  // Under None of these and Decide later: what was chosen, and whether it goes with the next send or when it went, with
  // Undo while it stands (V1, V2, V3), after a reload too.
  const syncVNote = key => {
    const c = itemsById.get(key), s = get(key), el = document.getElementById('item-' + key), vn = el && $('.v-note', el); if (!c || !vn) return;
    const h = s.verdict ? headOf(c.id) : null, sent = !!h && !readyOf(key) && h.kind !== 'withdrawn';
    const when = sent ? (h.source === 'chat' ? ' Accepted in chat.' : ' Sent ' + sentWhen(h.at) + '.') : ' Included in your next send.';
    const t = s.verdict === 'later' ? 'Left for later.' + when : s.verdict === 'none' ? 'None of these: Claude will look again.' + when : '';
    vn.hidden = !t;
    const html = t ? '<span>' + esc(t) + '</span>' + (canEdit() ? '<button type="button" class="btn ghost small" data-act="verdict-undo">' + ic('undo') + '<span>Undo</span></button>' : '') : '';
    if (vn.innerHTML !== html) vn.innerHTML = html;
  };
  // Claude changed the card after it was answered: what changed, and Keep my answer (when the answer still fits the
  // card). Changing the answer clears it too; a note or a film's moment alone does not.
  const syncChanged = key => {
    const c = itemsById.get(key), s = get(key), el = document.getElementById('item-' + key), box = el && $('.changed', el); if (!box) return;
    const list = changedOf(c), fits = !!list && !!kindOf(c, s);
    box.hidden = !list;
    if (list) box.innerHTML = '<p>' + gl('changed') + '<span><b>Changed since you answered.</b> ' + esc(list.join(' ')) + (fits ? '' : ' Your answer no longer fits it: answer again.') + '</span></p>'
      + (canEdit() && fits ? '<button type="button" class="btn small" data-act="keep">' + ic('check') + '<span>Keep my answer</span></button>' : '');
    // Two different answers saved for the same card (here and elsewhere): both shown, each named by its words, and the
    // card waits for the reviewer's choice (A5).
    const cf = $('.conflict', el), x = s.conflict;
    cf.hidden = !x || !canEdit();
    if (!x || !canEdit()) { cf.innerHTML = ''; return; }
    const meta = cardMeta(c), rows = [];
    if (x.picks) rows.push(['picks', answerLineOf(meta, { ...x.picks, note: '', notes: {}, useNote: false }), answerLineOf(meta, { picks: s.picks, verdict: s.verdict, note: '', notes: {}, useNote: false })]);
    if (typeof x.note === 'string') rows.push(['note', x.note.trim() ? q(firstWords(x.note, 14)) : 'no note', s.note.trim() ? q(firstWords(s.note, 14)) : 'no note']);
    for (const [o, tx] of Object.entries(x.notes || {})) rows.push(['opt:' + o, tx.trim() ? q(firstWords(tx, 14)) : 'no note', (own(s.notes, o) || '').trim() ? q(firstWords(own(s.notes, o), 14)) : 'no note', labelIn(meta, o)]);
    cf.innerHTML = '<p>' + gl('changed') + '<span><b>Two different answers were saved.</b> Choose which to use.</span></p>'
      + rows.map(([f, other, here, on]) => '<div class="row" role="group" aria-label="' + esc(on ? 'Your note on ' + on : f === 'note' ? 'Your note' : 'Your answer') + '">'
        + '<button type="button" class="btn small" data-act="conflict" data-field="' + esc(f) + '" data-side="other">Use ' + esc(other) + '</button>'
        + '<button type="button" class="btn ghost small" data-act="conflict" data-field="' + esc(f) + '" data-side="this">Keep ' + esc(here) + '</button>'
        + (f !== 'picks' && other !== 'no note' && here !== 'no note' ? '<button type="button" class="btn ghost small" data-act="conflict" data-field="' + esc(f) + '" data-side="both">Keep both</button>' : '') + '</div>').join('');
  };
  // The reviewer's choice between two saved answers: the chosen one stays, the other goes, and the card can go again.
  const settleConflict = (key, field, side) => {
    const s = get(key), x = s.conflict; if (!x || !canEdit()) return;
    const cf = { ...x, ...(x.notes ? { notes: toDict(x.notes) } : {}) };
    if (field === 'picks' && cf.picks) { if (side === 'other') { s.picks = [...cf.picks.picks]; s.verdict = cf.picks.verdict || ''; s.cleared = null; } delete cf.picks; }
    else if (field === 'note' && typeof cf.note === 'string') { if (side === 'other') { s.note = cf.note; if (!noteText(s.note)) s.useNote = false; } else if (side === 'both') s.note = both(s.note, cf.note); delete cf.note; }
    else if (field.startsWith('opt:') && cf.notes && has(cf.notes, field.slice(4))) { const o = field.slice(4), v = side === 'other' ? cf.notes[o] : side === 'both' ? both(own(s.notes, o) || '', cf.notes[o]) : null; if (v !== null) s.notes = v.trim() ? { ...s.notes, [o]: v } : omit(s.notes, o); delete cf.notes[o]; if (!Object.keys(cf.notes).length) delete cf.notes; }
    s.notes = toDict(s.notes);
    s.conflict = Object.keys(cf).length ? cf : null;
    touch(key, field === 'picks'); showCard(key); save(key);
    focusTitle(key); say(s.conflict ? 'Chosen. One more to choose.' : 'Chosen.');
  };
  const both = (a, b) => { const have = new Set(a.split('\n').map(l => l.trim())), add = b.split('\n').filter(l => l.trim() && !have.has(l.trim())); return [a.replace(/\s+$/, ''), ...add].filter(Boolean).join('\n'); };
  const focusTitle = key => { const el = document.getElementById('item-' + key); $('.dec-body h2', el || document.body)?.focus({ preventScroll: true }); };
  // Keep my answer: it stands for the card as it is now (its picks of options that are gone drop), and goes again as a
  // confirmation.
  const keepAnswer = key => {
    const s = get(key), c = itemsById.get(key); if (!c || !canEdit() || !kindOf(c, s)) return;
    s.picks = validPicks(c, s); s.notes = toDict(liveNotes(c, s)); s.seen = snapOf(c); s.kept = true;
    showAnswer(key); save(key); focusTitle(key); say('Kept your answer for the card as it is now.');
  };
  // The reviewer deciding: what they answered is the card as it is now. A note (or a film's moment) that doesn't decide
  // anything leaves the card's change for them to look at.
  const touch = (key, decides = true) => {
    const s = get(key), c = itemsById.get(key);
    if (c && decides) { s.seen = snapOf(c); s.kept = false; }
    $$('.elsewhere', document.getElementById('item-' + key) || document.body).forEach(x => { x.hidden = true; });
  };
  const useNote = key => {
    const s = get(key), c = itemsById.get(key); if (!c || !canEdit() || !pickable(c)) return;
    if (noteOk(s)) { s.useNote = false; s.useNoteFor = null; } else { s.useNote = true; s.useNoteFor = textHash(noteText(s.note)); }
    touch(key); showAnswer(key); save(key);
  };
  const pick = (key, opt) => {
    const c = itemsById.get(key), s = get(key); if (!c || !cardKeys.has(key) || c.mode === 'none' || !canEdit()) return;
    if (s.picks.includes(opt)) s.picks = s.picks.filter(x => x !== opt);
    else s.picks = c.mode === 'one' ? [opt] : [...validPicks(c, s), opt];
    s.verdict = ''; s.useNote = false; s.useNoteFor = null; s.cleared = null;
    touch(key); showAnswer(key); save(key);
  };
  // None of these, or Decide later: either one stands in for the picks. Pressing it again, or Undo, takes it back, and
  // the picks it cleared come back with it (kept with the answer, so Undo works after a reload too).
  const setVerdict = (key, v) => {
    const c = itemsById.get(key), s = get(key); if (!c || !pickable(c) || !canEdit() || !VERDICT[v]) return;
    if (s.verdict === v) { s.verdict = ''; s.picks = s.cleared ? [...s.cleared.picks] : []; s.cleared = null; }
    else { if (!s.verdict) s.cleared = { picks: [...s.picks] }; s.verdict = v; s.picks = []; s.useNote = false; s.useNoteFor = null; }
    touch(key); showAnswer(key); save(key);
    if (s.verdict) toast(v === 'none' ? 'Marked “None of these”.' : 'Left for later.', () => undoVerdict(key, v));     // the card says when it goes
  };
  // Undo takes it back only while it still stands: a pick made since is the reviewer's newer answer, and stays. A card
  // that folded meanwhile opens again, showing what Undo gave back; focus goes back to the button it undid.
  const undoVerdict = (key, v) => {
    const s = get(key); if (!s.verdict || (v && s.verdict !== v) || !canEdit()) return;
    const was = s.verdict;
    s.verdict = ''; s.picks = s.cleared ? [...s.cleared.picks] : []; s.cleared = null;
    const el = document.getElementById('item-' + key); if (el && el.hasAttribute('data-folded')) keepPlace(() => setFold(el, false));
    touch(key); showAnswer(key); save(key);
    $('[data-act="verdict"][data-v="' + was + '"]', el || document.body)?.focus({ preventScroll: true });
    say(was === 'later' ? 'Decide later taken back.' : 'None of these taken back.');
  };
  document.addEventListener('input', ev => {
    const ta = ev.target.closest('.note textarea'); if (!ta) return;
    const box = ta.closest('.note'), key = box.dataset.item, opt = box.dataset.opt, empty = !ta.value.trim();
    grow(ta);
    const run = runs.get(box);
    if (run && ta.value.trim() !== run.from) closeTidy(box);       // the rewrite was of other words
    else if (!run) { const p = $('.tidy', box); if (p && !p.hidden) { p.hidden = true; p.innerHTML = ''; } }
    syncTools(box);
    // Typed over, a rewrite can no longer be undone from here.
    const u = undos.get(box); if (u && ta.value !== u.after) { undos.delete(box); syncUndo(box); }
    if (!cardKeys.has(key) || !canEdit()) return;
    const s = get(key), c = itemsById.get(key);
    if (opt) s.notes = empty ? omit(s.notes, opt) : toDict({ ...s.notes, [opt]: ta.value });
    else {
      // The reviewer's own words, typed here while their note is the answer, stay the answer.
      const was = noteOk(s);
      s.note = ta.value;
      if (empty) { s.useNote = false; s.useNoteFor = null; } else if (was) s.useNoteFor = textHash(noteText(s.note));
    }
    // A note decides only where it is the answer: on a card with nothing to pick, or one whose note is the answer.
    touch(key, !pickable(c) || (!opt && noteOk(s)));
    showAnswer(key); save(key);
  });

  // ---------- answered cards fold to one row ----------
  // A card folds once it has an answer or was left for later; never one that changed since it was answered, or whose
  // latest change hasn't saved.
  const foldable = c => { const s = get(c.key), k = kindOf(c, s); return (k === 'answer' || k === 'later') && !changedOf(c) && !unsaved.has(c.key) && !s.conflict; };
  const firstWords = (t, n = 10) => { const w = String(t).trim().split(/\s+/); return w.slice(0, n).join(' ') + (w.length > n ? '…' : ''); };
  const labelOf = (c, id) => (optsOf(c).find(x => x.id === id) || {}).label || id;
  // An answer in a few words: what was chosen, then the note, with how many notes there are on options.
  const answerText = (c, s) => {
    const kind = kindOf(c, s), picks = validPicks(c, s);
    const what = s.verdict === 'none' ? 'None of these' : kind === 'later' ? 'Left for later' : picks.map(id => labelOf(c, id)).join(', ');
    const note = noteText(s.note), on = Object.keys(liveNotes(c, s)).length;
    const words = note ? '“' + firstWords(note) + '”' : !what && on ? '“' + firstWords(Object.values(liveNotes(c, s))[0]) + '”' : '';
    const more = on && (note || what) ? plural(on, 'note') + ' on options' : '';
    return [what, words, more].filter(Boolean).join(' · ');
  };
  // Where an answer stands, on its folded row and (for screen readers) by its title: Saving… (changed here, not
  // confirmed by the db yet), Draft (saved, not sent), Sent 08:14 (posted to Comments: the time its part posted),
  // Accepted in chat (Claude took it from chat, as the reviewer said), Settled (Claude replied to or resolved the very
  // send that holds this exact answer: from Claude's record, never from silence, never by time, and never for Decide
  // later, which Claude doesn't act on). An answer changed since it was sent is a draft again until the next send. Two
  // answers saved at once, a card Claude changed, or a change that didn't save say so first.
  const CHANGED = 'Changed since you answered', CONFLICT = 'Two answers saved';
  const statusOf = (c, s) => {
    if (unsaved.has(c.key)) return 'Not saved';
    if (s.conflict) return CONFLICT;
    if (changedOf(c)) return CHANGED;
    const kind = kindOf(c, s); if (!kind) return '';
    const h = readyOf(c.key) ? null : headOf(c.id);
    if (h) return kind !== 'later' && settledOf(c, s, h) ? 'Settled' : h.source === 'chat' ? 'Accepted in chat' : 'Sent ' + sentWhen(h.at);
    if (pending(c.key)) return 'Saving…';
    return kind === 'note' ? '' : 'Draft';
  };
  const syncFold = key => {
    const c = itemsById.get(key), el = document.getElementById('item-' + key); if (!c || !el) return;
    const s = get(key), fa = $('.fold-a', el), fs = $('.fold-s', el), st = cardState(c), word = statusOf(c, s), sw = $('.st-word', el);
    if (fa) fa.textContent = answerText(c, s);
    if (fs) fs.textContent = word;
    if (sw) sw.textContent = word ? ', ' + word : '';
    el.toggleAttribute('data-alert', st === 'changed' || unsaved.has(key));
    const fu = $('.fold-up', el); if (fu) fu.hidden = !foldable(c);
    if (el.dataset.state !== st) { el.dataset.state = st; [...$$('.fold button > .g, .dec-body > h2.title > .g', el), $('#rail [data-key="' + CSS.escape(key) + '"] > .g')].forEach(g => setGlyph(g, st)); }
  };
  const syncFolds = () => DATA.cards.forEach(c => syncFold(c.key));
  let activeKey = null, pointerAt = 0;
  // Being worked in: focus inside it, a note being dictated into, or a note being improved (running or shown).
  const busyIn = el => {
    const a = document.activeElement;
    return (a && a !== document.body && el.contains(a)) || (busy && !!micTa && el.contains(micTa)) || [...runs.keys()].some(b => el.contains(b)) || $$('.tidy', el).some(p => !p.hidden);
  };
  const setFold = (el, on) => {
    const c = itemsById.get(el.dataset.item); if (!c) return;
    el.toggleAttribute('data-folded', on);
    $('.dec-body', el).hidden = on; $('.fold', el).hidden = !on;
    $('.fold button', el).setAttribute('aria-expanded', !on);
    if (on) syncFold(c.key);
  };
  // Folds the answered cards the reviewer has left. One still in sight stays open, so nothing moves under them, unless
  // the page is only now settling at its top (its saved answers just arrived); one being worked in never folds. Folding
  // a card above the screen keeps what's on it in place.
  const foldLeft = all => keepPlace(() => {
    for (const el of $$('#view-review > .dec')) {
      const c = itemsById.get(el.dataset.item);
      if (!c || el.dataset.item === activeKey || el.hasAttribute('data-folded') || !foldable(c) || busyIn(el)) continue;
      if (!all) { const r = el.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) continue; }
      setFold(el, true);
    }
  });
  // Folding or opening cards above the screen keeps what's on screen where it was.
  const keepPlace = fn => {
    const anchor = $$('#view-review > .dec').find(el => el.getBoundingClientRect().bottom > 0), top0 = anchor ? anchor.getBoundingClientRect().top : 0;
    fn();
    if (anchor) { const d = anchor.getBoundingClientRect().top - top0; if (Math.abs(d) > 0.5) scrollBy(0, d); }
  };
  const unfold = el => {
    if (!el) return;
    setFold(el, false); enter(el.dataset.item);
    $$('textarea', el).forEach(grow);
    $('.dec-body h2', el).focus({ preventScroll: true });
  };
  // The card the reviewer works in: where they click, or where keyboard focus goes. Moving to another card folds the
  // answered ones left behind.
  const enter = key => { if (!key || key === activeKey) return; activeKey = key; foldLeft(false); };
  document.addEventListener('pointerdown', () => { pointerAt = Date.now(); }, true);
  // The card is read before the click is handled (a button it removes, like Keep mine, has no card after), and entered
  // after, so nothing folds under the click itself.
  let clicked = null;
  document.addEventListener('click', ev => { clicked = ev.target.closest?.('#view-review > .dec')?.dataset.item || null; }, true);
  document.addEventListener('click', () => { if (clicked) enter(clicked); clicked = null; });
  let told = false;
  document.addEventListener('focusin', ev => {
    if (ev.target.closest?.('.tile')) choose(ev.target);
    const el = ev.target.closest?.('#view-review > .dec');
    if (el && Date.now() - pointerAt > 400) enter(el.dataset.item);
    // Where voice could work but doesn't here, the first note written in says why, once.
    const ta = ev.target.closest?.('.note textarea'), m = ta && $('[data-act="mic"]', ta.closest('.note'));
    if (!told && m && !m.hidden && m.getAttribute('aria-disabled') === 'true') { told = true; explain(m); }
  });

  // ---------- improve a note (Claude in the page) ----------
  // One fixed instruction; the rewrite shows under the field and replaces the note only on "Use this". The words it
  // replaced stay on this device for Undo rewrite while the field holds the rewrite; they are never saved or sent (N1).
  const TIDY = 'Rewrite the note below into clear, specific, polite feedback for the person building this. '
    + 'Keep every request and every question. Invent nothing. Keep the names of screens, features and options exactly as written. '
    + 'Keep the tone of preference, such as “I like” and “I don’t like”. Write in the first person, as the note’s author. '
    + 'Output only the rewritten note, with no preamble and no quotation marks.';
  const NEVER = ['sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'];
  const runs = new Map(), undos = new Map();
  const syncUndo = box => { const b = $('[data-act="tidy-undo"]', box); if (b) b.hidden = !undos.has(box) || !canEdit(); };
  // Improve and the microphone, as this viewer can have them. A control the reviewer could turn on (voice in another
  // browser or window, voice refused for this page, Claude not allowed in this visit) shows dimmed and says how when
  // tapped; one that can't work for them stays hidden: off the claude.ai page, signed out, or not an editor.
  const fixable = () => linked && canWrite && canSend !== 'writers_only';
  const dim = (b, on) => { b.classList.toggle('is-off', on); if (on) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); };
  const syncTools = box => {
    const wait = !ready && cardKeys.has(box.dataset.item);
    const t = $('[data-act="tidy"]', box);
    if (t) {
      const words = $('textarea', box).value.trim().split(/\s+/).filter(Boolean).length;
      t.hidden = !(sampleState === 'on' || (sampleState === 'declined' && fixable())) || runs.has(box) || wait || viewOnly;
      const off = sampleState !== 'on' || words < 3, w = $('.why', box);
      dim(t, off); t.title = off ? WHY[sampleState === 'on' ? 'few' : sampleState] || '' : '';
      if (!off && w && w.dataset.for === 'tidy') { w.textContent = ''; delete w.dataset.for; }
    }
    const m = $('[data-act="mic"]', box);
    if (m) {
      m.hidden = !(dictState === 'on' || ((dictState === 'browser' || dictState === 'off') && fixable())) || viewOnly;
      dim(m, dictState !== 'on');
      m.disabled = wait || (dictState === 'on' && busy && m !== micBtn);
      if (m.hidden || dictState === 'on') { const w = $('.why', box); if (w && w.dataset.for === 'mic') { w.textContent = ''; delete w.dataset.for; } }
    }
  };
  const syncAllTools = () => $$('.note').forEach(syncTools);
  const WHY = {
    browser: 'Voice works in Chrome, or in the Claude desktop app’s main window.',
    off: 'Voice is off. Allow it in this page’s Permissions menu, or in your browser.',
    declined: 'Improve needs your OK to use Claude: reload the page to be asked again.',
    few: 'Write a few words first.',
  };
  const explain = b => {
    const box = b.closest('.note'), what = b.dataset.act === 'mic' ? 'mic' : 'tidy', why = WHY[what === 'mic' ? dictState : sampleState === 'on' ? 'few' : sampleState];
    if (!box || !why) return;
    $$('.note .why').forEach(x => { x.textContent = ''; delete x.dataset.for; });
    const w = $('.why', box); w.textContent = why; w.dataset.for = what;
  };
  const about = box => {
    const c = itemsById.get(box.dataset.item); if (!c) return '';
    const o = box.dataset.opt && c.options.find(x => x.id === box.dataset.opt);
    return c.title + (o && o.label ? ', ' + o.label : '');
  };
  const tidy = async box => {
    if (!sample || sampleState !== 'on' || runs.has(box) || !canEdit()) return;
    const ta = $('textarea', box), panel = $('.tidy', box), note = ta.value.trim(); if (!note) return;
    const run = { ctl: new AbortController(), text: '', done: false, from: note, late: false }; runs.set(box, run);
    panel.hidden = false;
    panel.innerHTML = '<p class="tidy-text is-wait" aria-live="polite">Improving…</p><div class="row"><button type="button" class="btn small primary" data-act="tidy-use" disabled>Use this</button><button type="button" class="btn ghost small" data-act="tidy-keep">Keep mine</button></div>';
    syncTools(box);
    const out = $('.tidy-text', panel), ctx = about(box);
    const failWith = (msg, again) => {
      const had = panel.contains(document.activeElement);
      panel.innerHTML = '<p class="tidy-msg">' + esc(msg) + '</p><div class="row">' + (again ? '<button type="button" class="btn small" data-act="tidy-retry">' + ic('repeat') + '<span>Try again</span></button>' : '')
        + '<button type="button" class="btn ghost small" data-act="tidy-keep">Close</button></div>';
      if (had) $('button', panel)?.focus({ preventScroll: true });
      say(msg);
    };
    const shut = () => { const had = panel.contains(document.activeElement); panel.hidden = true; panel.innerHTML = ''; if (had) ta.focus({ preventScroll: true }); };
    // A rewrite that takes longer than 30 seconds stops and says so, whether or not the host stops it (N7).
    const timer = setTimeout(() => { run.late = true; run.ctl.abort(); if (runs.get(box) === run) { runs.delete(box); failWith('Claude took too long. Your note is unchanged.', true); syncTools(box); } }, 30000);
    try {
      const res = await sample(TIDY + (ctx ? '\n\nThe note is about “' + ctx + '”. Use that only to understand the note; add nothing from it.' : '') + '\n\nThe note:\n<<<\n' + note + '\n>>>', {
        modelTier: 'quick', signal: run.ctl.signal,
        onText: ({ text }) => { out.classList.remove('is-wait'); out.textContent = text; },
      });
      clearTimeout(timer);
      if (runs.get(box) !== run) return;
      // A rewrite cut short is never offered as the note (N7).
      if (res && res.truncated) { runs.delete(box); failWith('The rewrite was cut short. Your note is unchanged.', true); syncTools(box); return; }
      run.text = String((res && res.text) || '').trim(); run.done = true;
      if (!run.text) { runs.delete(box); failWith('Claude sent back no rewrite. Your note is unchanged.', true); syncTools(box); return; }
      out.classList.remove('is-wait'); out.textContent = run.text;
      $('[data-act="tidy-use"]', panel).disabled = !run.text;
    } catch (e) {
      clearTimeout(timer);
      if (runs.get(box) !== run) return;          // closed with Keep mine
      runs.delete(box);
      const code = e && e.code;
      if (code === 'cancelled' && !run.late) shut();
      else if (code === 'not_granted') {          // the reviewer said no to Claude here: dimmed, and says how to undo that
        sampleState = 'declined'; shut(); syncAllTools();
        const b = $('[data-act="tidy"]', box); if (b) explain(b);
      } else {
        if (NEVER.includes(code)) { sampleState = 'none'; syncAllTools(); }
        const msg = run.late ? 'Claude took too long. Your note is unchanged.' : NEVER.includes(code) ? 'Improving isn’t available here. Your note is unchanged.' : code === 'rate_limited' ? 'Too many requests just now. Try again in a minute.'
          : code === 'refused' ? 'Claude couldn’t rewrite this one. Your note is unchanged.' : code === 'session_expired' ? 'Sign in to Claude again to improve notes.' : 'Couldn’t improve it just now. Your note is unchanged.';
        failWith(msg, !NEVER.includes(code) && code !== 'session_expired');
      }
      syncTools(box);
    }
  };
  const closeTidy = box => {
    if (!box) return;
    const run = runs.get(box); runs.delete(box); if (run && !run.done) run.ctl.abort();
    const p = $('.tidy', box); if (p) { p.hidden = true; p.innerHTML = ''; }
    syncTools(box);
  };
  // Use this: the rewrite becomes the note. Undo rewrite gives the words back while the field still holds the rewrite.
  const useTidy = box => {
    const run = runs.get(box); if (!run || !run.done || !run.text || !canEdit()) return;
    const ta = $('textarea', box), before = ta.value;
    ta.value = run.text;
    closeTidy(box);
    undos.set(box, { before, after: run.text });
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    syncUndo(box);
    ta.focus({ preventScroll: true });
  };
  // Undo rewrite gives the words back only while the field still holds the rewrite: words arrived from elsewhere since
  // (or typed here) are never replaced by it (B12).
  const undoTidy = box => {
    const u = undos.get(box); if (!u || !canEdit()) return;
    const ta = $('textarea', box); undos.delete(box);
    if (ta.value !== u.after) { syncUndo(box); return; }
    ta.value = u.before; ta.dispatchEvent(new Event('input', { bubbles: true }));
    syncUndo(box); ta.focus({ preventScroll: true });
  };

  // ---------- voice ----------
  let micBtn = null, micTa = null, busy = false;
  const micState = st => { busy = st !== 'idle'; if (micBtn) micBtn.dataset.state = st; $$('[data-act="mic"]').forEach(b => { if (b !== micBtn && dictState === 'on') b.disabled = busy; }); };
  const mic = b => {
    if (!dictCap || viewOnly || (!ready && cardKeys.has(b.closest('.note')?.dataset.item))) return;
    if (micBtn === b && busy) { dictCap.stop().catch(() => {}); return; }
    if (busy) return;
    micBtn = b; micTa = $('textarea', b.closest('.note')); micState('starting');
    dictCap.start().catch(e => {
      const code = e && e.code;
      if (code === 'not_granted') { dictState = 'off'; syncAllTools(); explain(b); }        // the reviewer can turn it back on
      else if (code === 'unavailable') { dictState = 'none'; syncAllTools(); toast('Voice isn’t available for this account. Typing still works.'); }
      else if (code === 'no_gesture') toast('Tap the microphone again to start.');
      else if (code !== 'dismissed' && code !== 'stopped') toast('Voice isn’t available right now. Typing still works.');
      micState('idle'); micBtn = null;
    });
  };
  const wireVoice = d => {
    dictCap = d; dictState = 'on';
    d.onState(({ state: st, reason }) => {
      micState(st || 'idle');
      if (st === 'idle') {
        if (micTa) $('.partial', micTa.closest('.note')).textContent = '';
        if (reason === 'time_limit') toast('Voice stopped at its time limit. Tap the microphone to carry on.');
        if (reason === 'not_granted') { dictState = 'off'; syncAllTools(); }
        if (reason === 'unavailable') { dictState = 'none'; syncAllTools(); }
        if (reason === 'rate_limited' || reason === 'upstream_error' || reason === 'unavailable') toast('Voice stopped. Typing still works.');
        micBtn = null;
      }
    });
    d.onPartial(({ text }) => { if (micTa) $('.partial', micTa.closest('.note')).textContent = text; });
    d.onFinal(({ text }) => {
      const t = String(text || '').trim();
      if (!micTa || !t) return;
      const box = micTa.closest('.note'), v = micTa.value;
      micTa.value = v + (v && !/\s$/.test(v) ? ' ' : '') + t;
      micTa.dispatchEvent(new Event('input', { bubbles: true }));
      $('.partial', box).textContent = '';
    });
    syncAllTools();
  };

  // ---------- send to Claude ----------
  // One send is one record in the db and one comment (4 KiB at most), or a few in one thread when long. The record is
  // saved before anything posts, and each part that posts moves it forward. What the page knows is kept apart (E20):
  // changed here (Saving…), saved to the db (Draft), posted to Comments (Sent, from the record), and Claude replied
  // (Settled, from Claude's record). Nothing kept on the device is taken as proof that something was saved or sent.
  const bar = $('#sendbar'), barText = $('#sendbar p'), barMsg = $('#barmsg'), barSay = $('#barsay'), barActs = $('#baracts'), sendBtn = $('#send'), sendLabel = $('#send span'), whatBtn = $('#what'), whatBox = $('#whatgoes');
  let sending = '', sendPart = 0, sendTotal = 0;   // '' | 'checking' | 'claiming' | 'posting': one send at a time
  let sendError = '', sendErrorFor = '';   // why the last send didn't go, and the send it was about: in the bar until the next one
  let unsure = '';                   // a send whose last part may or may not have posted (its id)
  let stopped = null;                // S3: { keys, why }: cards another device changed or sent after Send was pressed
  let lagging = false;               // a part posted but its record hasn't saved yet: the page keeps trying
  let verified = false, slowLoad = false;     // the saved answers have loaded once: Send waits for that (A4)
  let newerRound = '';               // Claude's record has moved on to a newer round: these answers are out of date
  const unsaved = new Set();         // cards whose latest change didn't save (A3)
  const recs = new Map();            // this round's send records, as last read or written: id -> record
  const byId = new Map(DATA.cards.map(c => [c.id, c]));
  const newSub = () => { try { return 's' + Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(36)).join('').slice(0, 10); } catch (e) { return 's' + Math.random().toString(36).slice(2, 12); } };
  let nextSub = newSub();            // the id the next send carries: What goes counts its parts with it
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // A send record, read defensively, or one of 0.6's first build when it adds up. Anything that doesn't add up is never
  // taken for a send.
  const KINDS = ['answer', 'note', 'later', 'withdrawn'];
  const readRec = (sub, r) => {
    if (!sub || !r || typeof r !== 'object' || r.kind !== 'send' || r.round !== ROUND.id) return null;
    if (r.v === 2) {
      const parts = Array.isArray(r.parts) ? r.parts : null, cards = r.cards && typeof r.cards === 'object' && !Array.isArray(r.cards) ? r.cards : null;
      if (!parts || !cards || r.id !== sub || r.total !== parts.length || !(r.total >= 1) || !Number.isInteger(r.postedParts) || r.postedParts < 0 || r.postedParts > r.total) return null;
      if (!['pending', 'posted', 'dropped'].includes(r.status) || (r.status === 'posted') !== (r.postedParts === r.total) || (r.postedParts > 0 && typeof r.thread !== 'string')) return null;
      const where = dict();
      for (const [i, p] of parts.entries()) {
        if (!p || typeof p.text !== 'string' || !Array.isArray(p.cards)) return null;
        for (const cid of p.cards) { if (typeof cid !== 'string' || has(where, cid) || !has(cards, cid)) return null; where[cid] = i; }
      }
      for (const [cid, e] of Object.entries(cards)) if (!has(where, cid) || !e || !KINDS.includes(e.kind) || !Number.isInteger(e.rev) || typeof e.hash !== 'string' || !Array.isArray(e.supersedes) || !e.state || typeof e.state !== 'object' || !e.card || typeof e.card !== 'object') return null;
      return { ...r, where, postedAt: Array.isArray(r.postedAt) ? r.postedAt.filter(num) : [] };
    }
    // 0.6's first build: sending | sent | cut | failed, with a posted flag per card; read only when it adds up.
    if (!r.cards || typeof r.cards !== 'object' || !['sending', 'sent', 'cut', 'failed'].includes(r.status)) return null;
    const es = Object.values(r.cards), any = es.some(e => e && e.posted === true);
    if ((r.status === 'failed' && any) || (r.status === 'sent' && es.some(e => !e || e.posted !== true))) return null;
    return { old: true, id: sub, at: num(r.at) || 0, cards: r.cards };
  };
  // A record kept here only moves forward: more parts posted, never fewer; posted or dropped stays so. What it holds
  // (its parts and answers) never changes after its first save.
  const keepRec = r => {
    const was = recs.get(r.id);
    if (!was || was.old || r.old) { recs.set(r.id, r); return r; }
    const ahead = r.postedParts > was.postedParts ? r : was;
    const out = { ...was, postedParts: ahead.postedParts, thread: was.thread || r.thread, postedAt: ahead.postedAt, owner: r.owner || was.owner,
      status: was.status === 'dropped' || r.status === 'dropped' ? (ahead.postedParts === was.total ? 'posted' : 'dropped') : ahead.postedParts === was.total ? 'posted' : 'pending' };
    recs.set(r.id, out); return out;
  };
  const wire = r => { const { where, firstHere, ...body } = r; return body; };
  // Each card's confirmed answers: from this round's send records (an answer counts once the part that ends it posted),
  // from Claude's record (progress "sent": answers Claude took from chat, and sends the db doesn't hold), and from drafts
  // of earlier versions that say they were sent. `loose` ones never said which card they answered: compared without it.
  const entriesOf = cid => {
    const out = [], subs = new Set();
    for (const r of recs.values()) {
      if (r.old) {
        const e = own(r.cards, cid);
        if (e && e.posted === true && e.state && typeof e.state === 'object') { const st = readAnswer(e.state); out.push({ sub: r.id, source: 'legacy', loose: true, rev: 0, hash: looseHash(st), kind: KINDS.includes(e.kind) ? e.kind : 'answer', at: r.at, state: st, supersedes: [] }); subs.add(r.id); }
        continue;
      }
      if (!has(r.where, cid) || r.where[cid] >= r.postedParts) continue;
      const e = r.cards[cid];
      out.push({ sub: r.id, source: 'page', rev: e.rev, hash: e.hash, kind: e.kind, at: r.postedAt[r.where[cid]] || r.at || 0, state: readAnswer(e.state), card: e.card, supersedes: e.supersedes.filter(x => typeof x === 'string') });
      subs.add(r.id);
    }
    const told = progressRec.sent && typeof progressRec.sent === 'object' ? own(progressRec.sent, cid) : null;
    if (Array.isArray(told)) for (const e of told) {
      if (!e || typeof e.sub !== 'string' || subs.has(e.sub) || typeof e.hash !== 'string') continue;
      const legacy = e.source === 'legacy';
      out.push({ sub: e.sub, source: e.source === 'chat' ? 'chat' : legacy ? 'legacy' : 'page', loose: legacy, rev: Number.isInteger(e.rev) ? e.rev : 0, hash: e.hash, kind: KINDS.includes(e.kind) ? e.kind : 'answer',
        at: num(e.at) || 0, state: e.state && typeof e.state === 'object' ? readAnswer(e.state) : null, supersedes: Array.isArray(e.supersedes) ? e.supersedes.filter(x => typeof x === 'string') : [] });
      subs.add(e.sub);
    }
    const c = byId.get(cid), ls = c && get(c.key).legacySent;
    if (ls && !subs.has('sent-' + ls.at)) out.push({ sub: 'sent-' + ls.at, source: 'legacy', loose: true, rev: ls.rev || 0, hash: ls.state ? looseHash(ls.state) : '', kind: ls.state ? kindOf(c, ls.state) || 'answer' : 'answer', at: ls.at, state: ls.state, supersedes: [] });
    return out;
  };
  // The answers that stand: those no other replaces. An earlier version's answer stands only until a send of this one.
  // Two that stand with different answers (two devices sent at once) are a conflict: the next send replaces both.
  const headsOf = cid => {
    const es = entriesOf(cid), now = es.filter(e => e.source !== 'legacy');
    if (!now.length) return es.filter(e => e.source === 'legacy').sort((a, b) => b.rev - a.rev || (a.sub < b.sub ? 1 : a.sub > b.sub ? -1 : 0)).slice(0, 1);
    const gone = new Set(now.flatMap(e => e.supersedes));
    return now.filter(e => !gone.has(e.sub));
  };
  const split = hs => hs.length > 1 && new Set(hs.map(h => h.hash)).size > 1;
  const headOf = cid => { const hs = headsOf(cid); return !hs.length || split(hs) ? null : hs.reduce((a, b) => (b.rev > a.rev ? b : a)); };
  const matches = (s, h) => !!h.hash && h.hash === (h.loose ? looseHash(s) : answerHash(s));
  // What a card's next send carries: 'answer', 'note' (notes on a card that asks for a pick, with no pick), 'later',
  // 'withdrawn' (an answer or deferral that stands is now cleared, S9), or '' (nothing new). The answer that stands is no
  // news; when two stand, the next send settles which.
  const readyOf = key => {
    const c = itemsById.get(key), s = get(key), k = kindOf(c, s), hs = headsOf(c.id);
    if (!hs.length) return k;
    if (!split(hs) && hs.every(h => matches(s, h))) return '';
    if (hs.some(h => h.kind === 'answer' || h.kind === 'later') && k !== 'answer' && k !== 'later') return 'withdrawn';
    return k;
  };
  // Held back until the reviewer looks: two different answers saved, or a card Claude changed since it was answered.
  const heldOf = key => (get(key).conflict ? 'conflict' : changedOf(itemsById.get(key)) ? 'changed' : '');
  const goesAs = key => (heldOf(key) ? '' : readyOf(key));
  const outgoing = () => DATA.cards.filter(c => goesAs(c.key)).map(c => c.key);
  const tally = keys => { const t = { answer: 0, updated: 0, note: 0, withdrawn: 0, later: 0 }; for (const k of keys) { const g = goesAs(k); if (g === 'answer' && headsOf(itemsById.get(k).id).length) t.updated++; else if (g) t[g]++; } return t; };
  const andList = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
  const readyText = t => {
    const go = [t.answer && plural(t.answer, 'answer'), t.updated && plural(t.updated, 'updated answer'), t.note && plural(t.note, 'note'), t.withdrawn && plural(t.withdrawn, 'withdrawn answer')].filter(Boolean);
    return [go.length ? andList(go) + ' ready.' : '', t.later ? plural(t.later, 'decision') + ' left for later.' : ''].filter(Boolean).join(' ');
  };
  const settledFor = cid => { const m = progressRec.settled, x = m && typeof m === 'object' ? own(m, cid) : null; return x && typeof x === 'object' && typeof x.sub === 'string' && typeof x.hash === 'string' ? x : null; };
  // Settled: Claude replied to or resolved the very send that holds this exact answer (its record says which), never by
  // time, and never for Decide later, which Claude doesn't act on.
  const settledOf = (c, s, h) => { const x = settledFor(c.id); return !!h && !!x && x.sub === h.sub && matches(s, { hash: x.hash, loose: h.loose }); };
  // What one card's answer carries in a send, taken when Send is pressed: kind, revision, hash, the card it answered
  // (its signature), the answers it replaces, the answer itself, and the card's words as shown (B4).
  const cardMeta = c => ({ title: c.title, line: c.line || '', mode: c.mode, pick: c.pick || '', options: c.options.map(o => ({ id: o.id, label: o.label || '' })), choices: c.choices.map(x => ({ id: x.id, label: x.label || '' })) });
  const shownAnswer = (c, s) => ({ picks: validPicks(c, s), verdict: s.verdict || '', note: s.note, notes: liveNotes(c, s), useNote: noteOk(s), kept: !!s.kept });
  const entryFor = (key, kind) => {
    const c = itemsById.get(key), s = get(key), hs = headsOf(c.id), h = headOf(c.id) || hs[0] || null;
    const e = { kind: kind || goesAs(key), rev: s.rev || 0, hash: answerHash(s), sig: (s.seen && s.seen.sig) || '', supersedes: hs.map(x => x.sub), state: shownAnswer(c, s), card: cardMeta(c) };
    if (h) e.was = { sub: h.sub, kind: h.kind, state: h.state, ...(h.card ? { card: h.card } : {}) };
    return e;
  };
  // The message, built once for the comment and for What goes alike: the reviewer's words as data, quoted, each later
  // line of a note indented so it can never pass for a heading of its own.
  const checkSend = async () => { canSend = await toClaude.can(); renderBar(); syncAllTools(); };
  const LIMIT = 3900;                                // bytes per comment; the runtime takes at most 4 KiB
  const enc = new TextEncoder(), size = t => enc.encode(t).length;
  const clean = t => String(t ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, ' ');
  const q = t => '“' + clean(t).trim().replace(/\n/g, '\n    ') + '”';
  const norm = t => clean(t).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();   // words only: case and punctuation don't count
  const labelIn = (card, id) => ((card.choices.length ? card.choices : card.options).find(x => x.id === id) || card.options.find(x => x.id === id) || {}).label || id;
  const metaPickable = card => card.mode !== 'none' && (card.options.length > 0 || card.choices.length > 0);
  const answerLineOf = (card, st) => {               // an answer in one line: what a send replaces, a change elsewhere
    if (!st) return 'an answer';
    const n = noteText(st.note);
    if (st.verdict === 'none') return 'None of these';
    if (st.verdict === 'later') return 'Decide later';
    if (st.picks.length) return 'Picked ' + st.picks.map(id => q(labelIn(card, id))).join(', ');
    if (n) return (metaPickable(card) && st.useNote ? 'Answered in a note: ' : 'Note: ') + q(firstWords(n, 12));
    return 'no answer';
  };
  const linesOf = e => {
    const st = e.state, card = e.card, picks = st.picks, note = noteText(st.note), pk = metaPickable(card), L = [];
    if (e.kind === 'withdrawn') L.push('Withdrawn: you cleared the answer from ' + (e.was ? 'send ' + e.was.sub + ' (it was: ' + answerLineOf(e.was.card && Array.isArray(e.was.card.options) ? { choices: [], ...e.was.card } : card, e.was.state) + ').' : 'an earlier send.'));
    if (st.verdict === 'none') L.push('None of these');
    else if (st.verdict === 'later') L.push('Decide later');
    else if (picks.length) L.push('Picked: ' + picks.map(id => q(labelIn(card, id))).join(', '));
    else if (note && !pk) L.push('Note: ' + q(st.note));
    else if (note && st.useNote) L.push('Answered in a note: ' + q(st.note));
    else if (note) L.push('Note (no pick yet): ' + q(st.note));
    for (const o of card.options) { const t = own(st.notes, o.id); if (noteText(t)) L.push('On ' + q(o.label || o.id) + ': ' + q(t)); }
    if (note && pk && (st.verdict || picks.length)) L.push('Also: ' + q(st.note));
    if (st.kept) L.push('Kept after the card changed.');
    if (e.was && e.kind !== 'withdrawn') L.push('Replaces your answer from send ' + e.was.sub + '.');
    return L;
  };
  const block = (cid, e) => ['• ' + clean(e.card.title).replace(/\s*\n\s*/g, ' ') + ' [' + cid + ']', ...linesOf(e).map(l => '  ' + l)].join('\n');
  const cutLine = (line, room) => {                  // one line longer than a comment: cut between words
    if (size(line) <= room) return [line];
    const out = []; let cur = '';
    for (const w of line.match(/\S+\s*|\s+/g) || []) {
      if (size(cur + w) <= room) { cur += w; continue; }
      if (cur) out.push(cur);
      cur = w;
      while (size(cur) > room) {                     // one word longer than a comment: cut between characters, never inside one
        const chars = Array.from(cur); let n = chars.length;
        while (n > 1 && size(chars.slice(0, n).join('')) > room) n = Math.floor(n * 0.9);
        out.push(chars.slice(0, n).join('')); cur = chars.slice(n).join('');
      }
    }
    if (cur) out.push(cur);
    return out;
  };
  // The comments to post, each with the cards whose answer ends in it: a card counts as sent once its last piece is.
  // Every part names the send it belongs to: one send, one id (N16).
  const messages = (list, sub) => {
    const head = 'Answers from Supersteward, ' + clean(ROUND.title).replace(/\s*\n\s*/g, ' ') + ' [' + ROUND.id + ']' + (sub ? ', send ' + sub : ', not sent');
    const room = LIMIT - size(head) - 120;          // room for the part number and the "parts follow" line
    const pieces = [];
    for (const [cid, e] of list) {
      const b = block(cid, e);
      if (size(b) <= room) { pieces.push({ text: b, key: cid, last: true }); continue; }
      const chunks = []; let cur = '';
      for (const line of b.split('\n')) for (const w of cutLine(line, room - 24)) {
        const next = cur ? cur + '\n' + w : w;
        if (size(next) <= room) cur = next; else { chunks.push(cur); cur = '  (continued) ' + w.trimStart(); }
      }
      if (cur) chunks.push(cur);
      chunks.forEach((t, i) => pieces.push({ text: t, key: cid, last: i === chunks.length - 1 }));
    }
    const joined = ps => ps.map(x => x.text).join('\n\n');
    const parts = []; let cur = [];
    for (const x of pieces) { if (cur.length && size(joined([...cur, x])) > room) { parts.push(cur); cur = []; } cur.push(x); }
    if (cur.length) parts.push(cur);
    const n = parts.length;
    return parts.map((ps, i) => ({ done: ps.filter(x => x.last).map(x => x.key),
      text: (n > 1 ? head + ', part ' + (i + 1) + ' of ' + n : head) + ':\n\n' + joined(ps)
        + (n > 1 && i === 0 ? '\n\n(' + (n === 2 ? 'Part 2 follows' : 'Parts 2 to ' + n + ' follow') + ' in this thread.)' : '') }));
  };
  // Why a send didn't go, in the bar beside Send (E10 to E12): it stays until the next send.
  const failText = code => 'That didn’t send. ' + (code === 'rate_limited' ? 'Wait a moment, then send again.'
    : code === 'claude_unavailable' ? 'Claude can’t take answers right now. Try again soon.'
    : code === 'thread_limit' ? 'This page has no room for another comment thread. Ask Claude in chat to use your saved answers.'
    : code === 'consent_required' ? 'Sending needs your OK first.'
    : code === 'forbidden' || code === 'not_granted' ? 'Sending isn’t allowed here.'
    : 'Try again.');
  // The last send of this round that posted anything (its confirmed time), and one still unfinished.
  const recovering = () => { let best = null; for (const r of recs.values()) if (!r.old && r.status === 'pending' && (!best || (r.at || 0) > (best.at || 0))) best = r; return best; };
  const lastPosted = () => {
    const standing = new Set(DATA.cards.flatMap(c => headsOf(c.id).map(h => h.sub)));
    let best = null;
    for (const r of recs.values()) if (!r.old && r.postedParts > 0) { const t = r.postedAt[r.postedParts - 1] || r.at || 0, s = standing.has(r.id) ? 1 : 0; if (!best || s > best.s || (s === best.s && t > best.t)) best = { r, t, s }; }
    return best;
  };
  // Claude replied to a send once its record settles every answer the send posted (Decide later aside).
  const repliedTo = r => { const es = Object.entries(r.cards).filter(([cid, e]) => r.where[cid] < r.postedParts && e.kind !== 'later'); return es.length > 0 && es.every(([cid, e]) => { const x = settledFor(cid); return !!x && x.sub === r.id && x.hash === e.hash; }); };
  const leftOf = r => Object.entries(r.cards).filter(([cid]) => r.where[cid] >= r.postedParts);
  // A card in what's left of a send whose answer here is no longer the one the send holds: its answer now, in one line.
  const nowIfChanged = (cid, e) => { const c = byId.get(cid); if (!c) return ''; const s = get(c.key); return answerHash(s) === e.hash ? '' : answerLineOf(cardMeta(c), shownAnswer(c, s)); };
  // ---------- the bar ----------
  const WHY_OFF = { no_session: 'Claude isn’t connected. Ask Claude in chat to use your saved answers.', writers_only: 'Only editors of this page can send answers to Claude.', off: 'Comments aren’t available here.' };
  let sayTimer = 0, actsHtml = '';
  const announce = msg => { barSay.textContent = msg; clearTimeout(sayTimer); sayTimer = setTimeout(() => { barSay.textContent = ''; }, 10000); };
  // The bar says only what it knows (C5, S2, S7). Send stays in the Tab order when it can't send, with its reason beside
  // it (E16, E17). What Send did, and a change that didn't save, is also said to screen readers from a status outside
  // the bar (WCAG 4.1.3), kept long enough to be heard; the counts as you answer are not.
  const renderBar = () => {
    if (sendErrorFor) { const r = recs.get(sendErrorFor); if (!r || r.status !== 'pending') { sendError = ''; sendErrorFor = ''; } }
    const keys = outgoing(), n = keys.length, ready_ = readyText(tally(keys)), rec = recovering();
    const held = DATA.cards.map(c => heldOf(c.key)).filter(Boolean), nConf = held.filter(x => x === 'conflict').length, nChg = held.length - nConf;
    const why = [nConf ? (nConf === 1 ? 'One card has' : nConf + ' cards have') + ' two different answers saved: choose one before it goes.' : '',
      nChg ? (nChg === 1 ? 'One card' : nChg + ' cards') + ' changed since you answered: check ' + (nChg === 1 ? 'it before it goes.' : 'them before they go.') : ''].filter(Boolean).join(' ');
    let g = 'open', msg = '', can = false, show = true, acts = [], what = '', loud = true, label = 'Send to Claude';
    if (viewOnly || !canWrite) show = false;           // the notice at the top says why; no second line here
    else if (newerRound) { g = 'waiting'; msg = 'Claude has started a newer round. Reload the page to see it.'; }
    else if (sending) { g = 'draft'; label = 'Sending…'; msg = sending === 'checking' ? 'Checking for changes from other devices…' : sending === 'claiming' ? 'Checking no other tab is sending it…' : sendTotal > 1 ? 'Sending part ' + Math.min(sendPart + 1, sendTotal) + ' of ' + sendTotal + '…' : 'Sending…'; }
    else if (!verified) { msg = slowLoad ? 'Your saved answers haven’t loaded yet. Send waits for them.' : 'Loading your saved answers…'; loud = false; }
    else if (rec) {
      const left = leftOf(rec).filter(([cid, e]) => nowIfChanged(cid, e)).length;
      g = rec.postedParts ? 'sent' : 'waiting';
      msg = rec.postedParts ? rec.postedParts + ' of ' + rec.total + ' parts sent. ' + (sendError && unsure !== rec.id ? sendError : 'Couldn’t confirm part ' + (rec.postedParts + 1) + '. Check Comments before trying again.')
        : 'Couldn’t confirm delivery. Check Comments before trying again.';
      if (left) msg += ' ' + (left === 1 ? 'One answer has' : left + ' answers have') + ' changed since.';
      label = !rec.postedParts ? 'Try again' : left ? 'Finish as it was' : 'Send the rest';
      what = 'What’s left'; acts.push(['bar-drop', rec.postedParts ? 'Drop the rest' : 'Drop it']);
      can = canSend === 'available';
      if (!can) msg += ' ' + (WHY_OFF[canSend] || WHY_OFF.off);
    }
    else if (canSend !== 'available') { g = n ? 'draft' : 'open'; msg = [ready_, WHY_OFF[canSend] || WHY_OFF.off].filter(Boolean).join(' '); loud = false; }
    else if (sendError) { g = 'waiting'; msg = sendError; can = n > 0; what = n ? 'What goes' : ''; }
    else if (stopped) { g = 'waiting'; msg = stopped.why; can = n > 0; what = n ? 'What goes' : ''; }
    else if (unsaved.size) { g = 'waiting'; msg = (unsaved.size === 1 ? 'One change hasn’t saved.' : unsaved.size + ' changes haven’t saved.') + (ready_ ? ' ' + ready_ : ''); acts.push(['bar-show', 'Show'], ['bar-retry', 'Retry']); can = n > 0; what = n ? 'What goes' : ''; }
    else if (n) { g = 'draft'; msg = [ready_, why].filter(Boolean).join(' '); can = true; what = 'What goes'; loud = false; }
    else if (why) { g = 'waiting'; msg = why; loud = false; }
    else {
      const lp = lastPosted();
      if (lp) { const rep = repliedTo(lp.r); g = rep ? 'settled' : 'sent'; msg = rep ? 'Claude replied to your ' + sentWhen(lp.t) + ' send.' : 'Sent ' + sentWhen(lp.t) + '.'; }
      else if (DATA.cards.some(c => headsOf(c.id).length)) { msg = 'Nothing new to send.'; loud = false; }
      else { msg = 'No answers yet.'; loud = false; }
    }
    if (lagging && show) msg += ' This page couldn’t record the send yet: keep it open.';
    if (loud && msg && barSay.textContent !== msg) announce(msg);
    const old = $(':scope > svg.g', barText);
    if (!old) barText.insertAdjacentHTML('afterbegin', gl(g));
    else if (old.dataset.s !== g) { old.dataset.s = g; old.firstElementChild.setAttribute('href', '#g-' + (SHAPE[g] || 'ring')); }
    if (barMsg.textContent !== msg) barMsg.textContent = msg;
    sendBtn.hidden = !show; sendBtn.removeAttribute('disabled');
    sendBtn.setAttribute('aria-disabled', String(!can || !!sending));
    if (sendLabel.textContent !== label) sendLabel.textContent = label;
    whatBtn.hidden = !(what && show);
    if (what && whatBtn.textContent !== what) whatBtn.textContent = what;
    if (whatBtn.hidden) { if (!whatBox.hidden) closeWhat(); } else renderWhat();
    const ah = show ? acts.map(([a, t]) => '<button type="button" class="what" data-act="' + a + '">' + esc(t) + '</button>').join('') : '';
    if (ah !== actsHtml) { const f = document.activeElement && barActs.contains(document.activeElement) ? document.activeElement.dataset.act : ''; actsHtml = ah; barActs.innerHTML = ah; if (f) $('[data-act="' + f + '"]', barActs)?.focus(); }
    bar.hidden = !!bar.dataset.away || !DATA.cards.length || !show;
    if (!barWatch) barHeight();
  };
  // The page knows how tall Send is (--bar-h): Review pads its end by that, anything scrolled to (a control the
  // keyboard reaches) stops above it, and a toast sits above it, so Send never covers a decision. Measured again
  // whenever its size changes, after layout (never mid-render), and set only on those three: the property isn't
  // inherited, so a change restyles them alone, not the whole page.
  const barHeight = () => {
    const h = bar.hidden ? 0 : Math.ceil(bar.getBoundingClientRect().height); if (h === barH) return;
    barH = h; for (const el of [document.documentElement, $('.wrap'), toastEl]) if (el) el.style.setProperty('--bar-h', h + 'px');
  };
  let barH = -1;
  const barWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(barHeight) : null;
  if (barWatch) barWatch.observe(bar);
  // A message shown while What goes is open sits above its list (--what-h), never over it.
  const whatHeight = () => { const h = whatBox.hidden || bar.hidden ? 0 : Math.ceil(whatBox.getBoundingClientRect().height) + 8; toastEl.style.setProperty('--what-h', h + 'px'); };
  const whatWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(whatHeight) : null;
  if (whatWatch) whatWatch.observe(whatBox);
  // What goes (S10), and What's left of a send cut short: each card and exactly the lines the message carries for it,
  // from the same builder as the comment, with the real number of parts. Redrawn while open, as answers change.
  let whatHtml = '';
  const whatItems = list => '<ul>' + list.map(([cid, e, now]) => { const c = byId.get(cid); return '<li><a href="#item-' + esc(c ? c.key : cid) + '" data-act="goto" data-key="' + esc(c ? c.key : '') + '">' + esc(e.card.title) + '</a>'
    + linesOf(e).map(l => '<span>' + esc(l) + '</span>').join('') + (now ? '<span class="now">' + esc('Your answer now: ' + now) + '</span>' : '') + '</li>'; }).join('') + '</ul>';
  const renderWhat = () => {
    if (whatBox.hidden) return;
    const rec = recovering();
    let html = '';
    if (rec) html = whatItems(leftOf(rec).map(([cid, e]) => [cid, e, nowIfChanged(cid, e)])) + '<p>' + (rec.total - rec.postedParts) + ' of ' + plural(rec.total, 'part') + ' still to go.</p>';
    else {
      const list = outgoing().map(k => [itemsById.get(k).id, entryFor(k)]); if (!list.length) return closeWhat();
      const parts = messages(list, nextSub).length;
      html = whatItems(list) + (parts > 1 ? '<p>It goes in ' + parts + ' parts.</p>' : '');
    }
    if (html !== whatHtml) { whatHtml = html; whatBox.innerHTML = html; }
  };
  const openWhat = () => { whatBox.hidden = false; whatBtn.setAttribute('aria-expanded', 'true'); whatHtml = ''; renderWhat(); whatHeight(); };
  const closeWhat = () => { whatBox.hidden = true; whatBtn.setAttribute('aria-expanded', 'false'); whatHeight(); };
  whatBtn.addEventListener('click', () => (whatBox.hidden ? openWhat() : closeWhat()));
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !whatBox.hidden) { closeWhat(); whatBtn.focus(); } });
  const goTo = key => {
    closeWhat(); const el = document.getElementById('item-' + key); if (!el) return;
    if (el.hasAttribute('data-folded')) unfold(el);
    el.scrollIntoView({ block: 'start', behavior: reduce.matches ? 'auto' : 'smooth' }); $('.dec-body h2', el)?.focus({ preventScroll: true });
  };
  // ---------- one send ----------
  // A part that posted is noted on this device too, until its record has it: the record only moves forward.
  const RECEIPT = 'supersteward.sent.' + hash(document.title) + '.' + ROUND.id;
  const receipts = () => { try { const v = JSON.parse(device.get(RECEIPT) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const receipt = (r, drop) => { const v = receipts(); if (drop) delete v[r.id]; else v[r.id] = { postedParts: r.postedParts, thread: r.thread, postedAt: r.postedAt }; if (Object.keys(v).length) device.set(RECEIPT, JSON.stringify(v)); else device.drop(RECEIPT); };
  // Saves a record's newest state, one write after another per send, tried again a few times; if it still can't, the
  // bar says so and it keeps trying while the page is open.
  const chains = dict();
  const record = id => (chains[id] = (own(chains, id) || Promise.resolve()).then(async () => {
    for (let n = 0; n < 4; n++) {
      const r = recs.get(id);
      try { await within(store.saveSend(ROUND.id, id, wire(r)), 8000); if (recs.get(id).postedParts === r.postedParts) receipt(r, true); lagging = false; return true; }
      catch (e) { await wait(1500 * (n + 1)); }
    }
    lagging = true; safely(renderBar); setTimeout(() => record(id), 15000); return false;
  }));
  const store_read = async id => readRec(id, await within(store.send(ROUND.id, id), 6000));
  const readSends = docs => {
    for (const d of docs) { const sub = String(d.id).split('--send.')[1], r = readRec(sub, d.data); if (r) keepRec(r); }
    for (const [id, x] of Object.entries(receipts())) {
      const r = recs.get(id);
      if (r && !r.old && x && Number.isInteger(x.postedParts) && x.postedParts > r.postedParts && x.postedParts <= r.total && typeof x.thread === 'string') { keepRec({ ...r, postedParts: x.postedParts, thread: x.thread, postedAt: Array.isArray(x.postedAt) ? x.postedAt : r.postedAt }); record(id); }
      else if (r && !r.old && x && x.postedParts <= r.postedParts) receipt(r, true);
    }
  };
  // Comments that answered with an error code didn't post; one that never answered, or answered something unknown, may
  // have: that send stays open with the same id, and the bar says to check Comments first.
  const DEFINITE = ['rate_limited', 'claude_unavailable', 'thread_limit', 'consent_required', 'forbidden', 'not_granted', 'no_session', 'writers_only', 'invalid_argument', 'too_large'];
  const postParts = async (rec, from0) => {
    sending = 'posting'; sendTotal = rec.total; sendPart = rec.postedParts; renderBar();
    for (let i = rec.postedParts; i < rec.total; i++) {
      if (newerRound) return;                        // Claude has moved on: the rest waits, and the bar says why
      // Before each part (but a new send's first): the record as the db holds it now. A part another tab posted isn't
      // posted again; a tab that took the send over goes on alone.
      if (i > 0 || !from0) {
        let now = null;
        try { now = await store_read(rec.id); } catch (e) { halt('Couldn’t reach the record of this send, so the rest waits. Try again.'); return; }
        if (now) { rec = keepRec(now); if (rec.postedParts > i) { i = rec.postedParts - 1; sendPart = rec.postedParts; continue; } if (rec.owner && rec.owner.by !== ME) { setTimeout(() => refreshAnswers(), 4000); halt('Another tab is sending the rest of this.', rec.id); return; } if (rec.status !== 'pending') return; }
        if (newerRound) return;
      }
      let thread = rec.thread;
      try { const text = rec.parts[i].text; if (!thread) thread = await within(toClaude.start(text), 20000); else await within(toClaude.reply(thread, text), 20000); }
      catch (e) {
        const code = e && e.code;
        if (DEFINITE.includes(code) && i === 0 && !rec.thread) { keepRec({ ...rec, status: 'dropped' }); record(rec.id); halt(failText(code)); return; }    // nothing went: the answers stay ready
        if (DEFINITE.includes(code)) halt(failText(code)); else unsure = rec.id;
        return;
      }
      if (typeof thread !== 'string' || !thread) { unsure = rec.id; return; }
      rec = keepRec({ ...rec, thread, postedParts: i + 1, postedAt: [...rec.postedAt, Date.now()], status: i + 1 === rec.total ? 'posted' : 'pending' });
      receipt(rec); unsure = ''; sendPart = rec.postedParts;
      safely(renderBar); safely(syncFolds); safely(renderSummary); DATA.cards.forEach(c => safely(() => syncVNote(c.key)));
      await record(rec.id);
    }
    halt(''); nextSub = rec.id === nextSub ? newSub() : nextSub;
    if (rec.status === 'posted') announce('Sent ' + sentWhen(Date.now()) + '.');
  };
  const halt = (msg, id) => { sendError = msg; sendErrorFor = id || ''; };
  // Every included card's own changes saved first: a card still saving is waited for, one that can't be saved stops it.
  const savedAll = async keys => {
    for (const k of keys) { if (timers[k]) { clearTimeout(timers[k]); timers[k] = 0; flush(k); } else if (pending(k) && !writing[k] && !retry[k]) flush(k); }
    const t0 = performance.now();
    while (performance.now() - t0 < 6000) {
      if (keys.some(k => has(failedAt, k) || (unsaved.has(k) && !writing[k] && retry[k]))) return false;
      if (keys.every(k => !writing[k] && !timers[k] && !retry[k] && !unsaved.has(k))) return true;
      await wait(100);
    }
    return false;
  };
  const focusCard = key => { const el = document.getElementById('item-' + key); if (el) { el.scrollIntoView({ block: 'start', behavior: reduce.matches ? 'auto' : 'smooth' }); $('.dec-body h2', el)?.focus({ preventScroll: true }); } };
  const showElsewhere = (k, e, went) => {
    const c = itemsById.get(k), el = document.getElementById('item-' + k); if (!c || !el) return;
    if (el.hasAttribute('data-folded')) setFold(el, false);
    const now = linesOf({ ...entryFor(k, kindOf(c, get(k)) || 'answer'), was: null }).join(' ') || 'no answer', before = linesOf({ ...e, was: null, kind: e.kind === 'withdrawn' ? 'note' : e.kind }).join(' ') || 'no answer';
    const box = $('.elsewhere', el); box.hidden = false;
    box.innerHTML = '<p>' + gl('changed') + '<span>' + (went ? '<b>Sent from another tab or device just now.</b> ' : '<b>Changed on another device.</b> Now: ' + esc(now) + ' Before: ') + esc(went ? now : before) + '</span></p>';
  };
  // A new send. What the reviewer sees when they press Send is what goes: their answers are taken at the press; the
  // cards' own saves finish; what other devices saved is read; and if another device changed or sent one of these cards
  // meanwhile, nothing goes and those cards show it. The record is saved before anything posts.
  const oddStop = (id, e) => {
    const r = id && recs.get(id);
    if (r && r.status === 'pending') unsure = r.id; else halt('That didn’t send. Try again.');
    if (window.console) console.warn('Supersteward: send stopped', e);
  };
  const sendNew = async () => {
    const keys = outgoing(); if (!keys.length) return;
    let made = '';
    const caught = keys.map(k => [k, entryFor(k)]), w0 = dict(), h0 = dict();
    for (const k of keys) { w0[k] = has(base, k) ? { writes: { ...base[k].writes }, rev: base[k].rev || 0, mine: own(base[k].writes || {}, ME) || 0 } : { writes: {}, rev: 0, mine: 0 }; h0[k] = headsOf(itemsById.get(k).id).map(h => h.sub).sort().join(); }
    const elsewhere = k => has(base, k) && (movedSince(k, w0[k].writes) || ((base[k].rev || 0) > w0[k].rev && (own(base[k].writes || {}, ME) || 0) === w0[k].mine));
    sending = 'checking'; halt(''); unsure = ''; stopped = null; $$('#view-review .elsewhere').forEach(x => { x.hidden = true; }); closeWhat(); renderBar();
    try {
      if (!(await savedAll(keys))) return halt('One change hasn’t saved, so nothing was sent. Try again.');
      try { await within(loadAnswers().then(r => afterLoad(r, false)), 6000); }
      catch (e) { return halt('Couldn’t check for changes from other devices, so nothing was sent. Try again.'); }
      if (newerRound) return;
      const went = caught.filter(([k]) => headsOf(itemsById.get(k).id).map(h => h.sub).sort().join() !== h0[k]);
      const moved = caught.filter(([k, e]) => !went.some(([x]) => x === k) && ((elsewhere(k) && answerHash(get(k)) !== e.hash) || get(k).conflict));
      if (moved.length || went.length) {
        stopped = { keys: [...moved, ...went].map(([k]) => k), why: moved.length ? 'An answer changed on another device. Check it, then send.' : 'Another tab or device just sent this. Check, then send.' };
        moved.forEach(([k, e]) => showElsewhere(k, e)); went.forEach(([k, e]) => showElsewhere(k, e, true));
        focusCard(stopped.keys[0]); return;
      }
      const sub = nextSub; nextSub = newSub();
      const list = caught.map(([k, e]) => [itemsById.get(k).id, e]);
      let parts;
      try { parts = messages(list, sub); } catch (e) { return halt('That didn’t send: the message couldn’t be put together. Try again.'); }
      const rec = { kind: 'send', v: 2, round: ROUND.id, id: sub, by: ME, at: Date.now(), status: 'pending', total: parts.length, postedParts: 0, thread: null, postedAt: [], owner: { by: ME },
        parts: parts.map(p => ({ text: p.text, cards: p.done })), cards: Object.fromEntries(list) };
      try { await within(store.saveSend(ROUND.id, sub, rec), 8000); }
      catch (e) {
        // Nothing posts. A save that lands late is marked dropped after it, so it can't pass for a send.
        chains[sub] = (own(chains, sub) || Promise.resolve()).then(() => store.saveSend(ROUND.id, sub, { ...rec, status: 'dropped' })).catch(() => {});
        return halt('Couldn’t record this send, so nothing was sent. Try again.');
      }
      keepRec({ ...rec, where: Object.fromEntries(parts.flatMap((p, i) => p.done.map(cid => [cid, i]))) }); made = sub;
      await postParts(recs.get(sub), true);
    } catch (e) { oddStop(made, e); }
    finally { sending = ''; renderBar(); renderSummary(); syncFolds(); checkSend(); }
  };
  // The rest of a send cut short, or a send whose delivery is unsure: the same send, the same id and thread. This tab
  // claims it in its record, then reads it back: if another tab claimed it since, that tab goes on alone.
  const resumeSend = async rec => {
    sending = 'claiming'; halt(''); closeWhat(); renderBar();
    try {
      const unreachable = () => halt('Couldn’t reach the record of this send. Try again.');
      let now = null;
      try { now = await store_read(rec.id); } catch (e) { return unreachable(); }
      if (!now) return unreachable();
      const cur = keepRec(now); if (cur.status !== 'pending') return;
      try { await within(store.saveSend(ROUND.id, rec.id, wire({ ...cur, owner: { by: ME } })), 8000); } catch (e) { return unreachable(); }
      await wait(1200);
      try { now = await store_read(rec.id); } catch (e) { return unreachable(); }
      if (!now) return unreachable();
      const r = keepRec(now);
      if (r.status !== 'pending') return;
      if (!r.owner || r.owner.by !== ME) { setTimeout(() => refreshAnswers(), 4000); return halt('Another tab is sending the rest of this.', r.id); }
      unsure = '';
      await postParts(r, false);
    } catch (e) { oddStop(rec.id, e); }
    finally { sending = ''; renderBar(); renderSummary(); syncFolds(); checkSend(); }
  };
  // Drop the rest: what posted stays sent; what didn't never goes, and the answers as they are now are ready to send.
  const dropRest = async rec => {
    if (!rec || sending) return;
    keepRec({ ...rec, status: 'dropped' }); halt(''); unsure = ''; renderBar(); syncFolds();
    const ok = await record(rec.id);
    toast(ok ? (rec.postedParts ? 'Dropped the rest of that send. Your answers as they are now are ready to send.' : 'Dropped that send. Your answers are ready to send.') : 'Couldn’t save that yet: the page keeps trying.');
  };
  sendBtn.addEventListener('click', () => {
    if (sending || sendBtn.getAttribute('aria-disabled') === 'true' || !toClaude.on()) return;
    const rec = recovering();
    return rec ? resumeSend(rec) : sendNew();
  });

  // ---------- viewer ----------
  const lb = $('#viewer'), stage = $('.lb-stage', lb), frame = $('.frame', lb);
  const lbTitle = $('.lb-title b', lb), lbCount = $('.lb-title span', lb), lbPick = $('#lb-pick'), lbNote = $('#lb-note'), lbVid = $('.lb-vid', lb);
  const playBtn = $('#lb-play'), scrub = $('#lb-scrub'), timeEl = $('.lb-vid .t', lb);
  let cur = null, opener = null, z = { s: 1, x: 0, y: 0 }, mediaEl = null, raf = 0;
  const apply = () => { frame.style.transform = 'translate(' + z.x + 'px,' + z.y + 'px) scale(' + z.s + ')'; stage.classList.toggle('zoomed', z.s > 1.01); };
  const clampPan = () => {
    if (!mediaEl) return;
    const r = stage.getBoundingClientRect(), w = mediaEl.offsetWidth * z.s, h = mediaEl.offsetHeight * z.s;
    const mx = Math.max(0, (w - r.width) / 2 + 40), my = Math.max(0, (h - r.height) / 2 + 40);
    z.x = Math.min(mx, Math.max(-mx, z.x)); z.y = Math.min(my, Math.max(-my, z.y));
  };
  const zoomAt = (ns, cx, cy) => {
    ns = Math.min(5, Math.max(1, ns));
    const r = stage.getBoundingClientRect(), qx = cx - (r.left + r.width / 2), qy = cy - (r.top + r.height / 2);
    z.x = qx - ns * (qx - z.x) / z.s; z.y = qy - ns * (qy - z.y) / z.s; z.s = ns;
    if (ns === 1) { z.x = 0; z.y = 0; }
    clampPan(); apply();
  };
  const tick = () => { if (!mediaEl || mediaEl.tagName !== 'VIDEO') return; const d = mediaEl.duration || 0; scrub.value = d ? Math.round(mediaEl.currentTime / d * 1000) : 0; timeEl.textContent = mediaEl.currentTime.toFixed(2) + ' / ' + d.toFixed(2) + ' s'; raf = requestAnimationFrame(tick); };
  const syncViewer = () => {
    if (!cur) return;
    const c = itemsById.get(cur.id), s = get(cur.id), on = s.picks.includes(cur.opt);
    lbPick.hidden = viewOnly || !canWrite || c.mode === 'none' || c.choices.length > 0; lbNote.hidden = viewOnly || !canWrite;
    lbPick.setAttribute('aria-pressed', on); lbPick.innerHTML = gl(pickMark(c, on)) + (on ? 'Picked' : 'Pick this');
  };
  const media = c => c.options.filter(o => o.type !== 'text');
  const show = () => {
    const c = itemsById.get(cur.id), list = media(c), i = list.findIndex(o => o.id === cur.opt), o = list[i];
    z = { s: 1, x: 0, y: 0 }; apply();
    frame.innerHTML = o.type === 'video'
      ? '<video src="' + esc(o.src) + '" poster="' + esc(o.poster) + '" playsinline muted loop' + (reduce.matches ? '' : ' autoplay') + '></video>'
      : '<img src="' + esc(o.src) + '" alt="' + esc(o.label) + '" draggable="false">';
    mediaEl = frame.firstElementChild;
    lbTitle.textContent = (o.label || c.title);
    lbCount.textContent = c.title + (list.length > 1 ? ' · ' + (i + 1) + ' of ' + list.length : '');
    $('.lb-nav.prev', lb).hidden = $('.lb-nav.next', lb).hidden = list.length < 2;
    lbVid.hidden = o.type !== 'video'; $('.lb-rates', lb).hidden = o.type !== 'video';
    cancelAnimationFrame(raf); if (o.type === 'video') raf = requestAnimationFrame(tick);
    $$('#viewer [data-rate]').forEach(b => b.setAttribute('aria-pressed', b.dataset.rate === '1'));
    if (o.type === 'video') {
      const v = mediaEl; v.playbackRate = 1;
      const upd = () => { if (v !== mediaEl) return; playBtn.innerHTML = v.paused ? ICON.play : ICON.pause; playBtn.setAttribute('aria-label', v.paused ? 'Play' : 'Pause'); };
      v.addEventListener('play', upd); v.addEventListener('pause', upd); upd();
    }
    syncViewer();
  };
  const step = d => { const list = media(itemsById.get(cur.id)), n = list.length; if (n < 2) return; const i = list.findIndex(o => o.id === cur.opt); cur.opt = list[(i + d + n) % n].id; show(); };
  const openViewer = (id, opt, from) => {
    if (!itemsById.has(id)) return;
    cur = { id, opt }; opener = from;
    $$('.view video').forEach(v => v.pause());
    lb.hidden = false; requestAnimationFrame(() => lb.classList.add('on'));
    document.documentElement.style.overflow = 'hidden';
    show(); $('#lb-close').focus();
  };
  const closeViewer = () => {
    if (!cur) return;
    cancelAnimationFrame(raf); lb.classList.remove('on'); lb.hidden = true; frame.innerHTML = ''; mediaEl = null; cur = null;
    document.documentElement.style.overflow = '';
    opener?.focus(); playOne();
  };
  $('#lb-close').addEventListener('click', closeViewer);
  $('.lb-nav.prev', lb).addEventListener('click', () => step(-1));
  $('.lb-nav.next', lb).addEventListener('click', () => step(1));
  lbPick.addEventListener('click', () => cur && pick(cur.id, cur.opt));
  lbNote.addEventListener('click', () => {
    if (!cur || viewOnly) return; const { id, opt } = cur;
    if (!ready) { closeViewer(); toast('One moment: your saved answers are still loading.'); return; }
    // On a film, the note starts with the moment it stopped at, so Claude can step to that exact frame. The moment
    // alone is no note: it counts once words follow it.
    if (mediaEl?.tagName === 'VIDEO') mediaEl.pause();
    const stamp = mediaEl?.tagName === 'VIDEO' && mediaEl.duration ? 'At ' + mediaEl.currentTime.toFixed(2) + ' s of ' + mediaEl.duration.toFixed(2) + ' s: ' : '';
    closeViewer();
    const t = document.querySelector('.tile[data-item="' + CSS.escape(id) + '"][data-opt="' + CSS.escape(opt) + '"]');
    if (!t) return; const box = $('.tile-note', t); box.hidden = false; $('[data-act="note-toggle"]', t).setAttribute('aria-expanded', 'true');
    const ta = $('textarea', box);
    if (stamp) {
      ta.value = (ta.value.trim() ? ta.value.replace(/\s*$/, '\n') : '') + stamp;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }
    grow(ta); t.scrollIntoView({ block: 'center', behavior: reduce.matches ? 'auto' : 'smooth' }); ta.focus({ preventScroll: true });
  });
  playBtn.addEventListener('click', () => { if (mediaEl?.tagName === 'VIDEO') mediaEl.paused ? mediaEl.play().catch(() => {}) : mediaEl.pause(); });
  scrub.addEventListener('input', () => { if (mediaEl?.tagName === 'VIDEO' && mediaEl.duration) { mediaEl.pause(); mediaEl.currentTime = scrub.value / 1000 * mediaEl.duration; } });
  lb.addEventListener('click', ev => {
    const st = ev.target.closest('[data-step]'); if (st) return frameStep(+st.dataset.step);
    const b = ev.target.closest('[data-rate]'); if (!b || mediaEl?.tagName !== 'VIDEO') return; mediaEl.playbackRate = +b.dataset.rate; $$('#viewer [data-rate]').forEach(x => x.setAttribute('aria-pressed', x === b));
  });
  const frameStep = d => {
    if (mediaEl?.tagName !== 'VIDEO') return;
    const o = cur && itemsById.get(cur.id)?.options.find(x => x.id === cur.opt), fps = num(o?.fps) || 30;
    mediaEl.pause(); mediaEl.currentTime = Math.max(0, Math.min(mediaEl.duration || 0, mediaEl.currentTime + d / fps));
  };
  document.addEventListener('keydown', ev => {
    if (!cur) return;
    const k = ev.key;
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && ev.target === scrub) return;   // the scrubber seeks with its own arrows
    if (k === 'Escape') { ev.preventDefault(); closeViewer(); }
    else if (k === 'ArrowLeft') { ev.preventDefault(); step(-1); }
    else if (k === 'ArrowRight') { ev.preventDefault(); step(1); }
    else if (k === ' ' && mediaEl?.tagName === 'VIDEO' && !ev.target.closest('button,input')) { ev.preventDefault(); playBtn.click(); }
    else if (k === ',') frameStep(-1);
    else if (k === '.') frameStep(1);
    else if (k === '+' || k === '=') { const r = stage.getBoundingClientRect(); zoomAt(z.s * 1.5, r.left + r.width / 2, r.top + r.height / 2); }
    else if (k === '-') { const r = stage.getBoundingClientRect(); zoomAt(z.s / 1.5, r.left + r.width / 2, r.top + r.height / 2); }
    else if (k === '0') zoomAt(1, 0, 0);
    else if (k === 'Tab') {
      const f = [...lb.querySelectorAll('button:not([hidden]):not([disabled]),input:not([hidden])')].filter(el => el.offsetParent !== null);
      if (!f.length) return; const i = f.indexOf(document.activeElement);
      if (ev.shiftKey && i <= 0) { ev.preventDefault(); f[f.length - 1].focus(); } else if (!ev.shiftKey && i === f.length - 1) { ev.preventDefault(); f[0].focus(); }
    }
  });
  stage.addEventListener('wheel', ev => { if (!cur) return; ev.preventDefault(); zoomAt(z.s * Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.012 : 0.004)), ev.clientX, ev.clientY); }, { passive: false });
  let lastType = 'mouse';
  stage.addEventListener('dblclick', ev => { if (lastType !== 'touch') zoomAt(z.s > 1.01 ? 1 : 2.5, ev.clientX, ev.clientY); });
  const ptrs = new Map(); let pinch = null, drag = null, swipe = null, lastTap = null;
  stage.addEventListener('pointerdown', ev => {
    lastType = ev.pointerType;
    if (ev.target.closest('.lb-nav')) return;
    stage.setPointerCapture(ev.pointerId); ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: z.s }; drag = swipe = null; }
    else if (z.s > 1.01) { drag = { x: ev.clientX - z.x, y: ev.clientY - z.y }; stage.classList.add('dragging'); }
    else swipe = { x: ev.clientX, y: ev.clientY, t: performance.now() };
  });
  stage.addEventListener('pointermove', ev => {
    if (!ptrs.has(ev.pointerId)) return; ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pinch && ptrs.size === 2) { const [a, b] = [...ptrs.values()]; zoomAt(pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2); }
    else if (drag) { z.x = ev.clientX - drag.x; z.y = ev.clientY - drag.y; clampPan(); apply(); }
  });
  const up = ev => {
    if (!ptrs.has(ev.pointerId)) return; ptrs.delete(ev.pointerId);
    if (swipe && ptrs.size === 0) {
      const dx = ev.clientX - swipe.x, dy = ev.clientY - swipe.y, dt = performance.now() - swipe.t;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 600) step(dx < 0 ? 1 : -1);
      else if (ev.pointerType === 'touch' && Math.hypot(dx, dy) < 10 && dt < 250) {
        const now = performance.now();
        if (lastTap && now - lastTap.t < 320 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 30) { zoomAt(z.s > 1.01 ? 1 : 2.5, ev.clientX, ev.clientY); lastTap = null; }
        else lastTap = { t: now, x: ev.clientX, y: ev.clientY };
      }
    }
    if (ptrs.size < 2) pinch = null; if (!ptrs.size) { drag = null; swipe = null; stage.classList.remove('dragging'); }
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);

  // ---------- numbers: levels against the usual, or a budget ----------
  // A figure is Above usual past 1.3 times the usual (the median of three or more), and Far above usual past twice
  // it; with a budget set, Near budget past 80% of it and Over budget past it. Colour always comes with words.
  const median = xs => { const v = xs.filter(x => x > 0).sort((a, b) => a - b); if (v.length < 3) return 0; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const level = (val, usual, budget) => {
    if (!(val > 0)) return null;
    if (budget > 0) { const r = val / budget; return r > 1 ? ['very', 'Over budget'] : r >= 0.8 ? ['high', 'Near budget'] : null; }
    if (!usual) return null;
    const r = val / usual; return r > 2 ? ['very', 'Far above usual'] : r > 1.3 ? ['high', 'Above usual'] : null;
  };
  const lvHtml = lv => (lv ? '<span class="lv" data-l="' + lv[0] + '">' + ICON.up + esc(lv[1]) + '</span>' : '');
  const pct = (v, max) => (max > 0 ? Math.max(1.5, Math.min(100, v / max * 100)).toFixed(1) : '0');

  // ---------- work: who is on what, where it stands, and what it took ----------
  const STATUS = { stuck: 'Stuck', waiting: 'Needs you', working: 'In progress', review: 'Being checked', done: 'Done' };
  const GROUPS = ['waiting', 'stuck', 'working', 'review'];
  const KIND = { main: 'Main session', session: 'Side session', subagent: 'Helper agent', person: 'Person' };
  const KIND_ICON = { main: 'terminal', session: 'window', subagent: 'bot', person: 'user' };
  const DAY = 864e5, FOLDED_SHOWN = 8;
  let progressRec = DATA.progress || { work: [], rounds: [] }, progressLive = false;
  const workItems = () => (progressRec.work || []).filter(x => x && typeof x === 'object' && x.id);
  const gitLink = (text, url) => (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(text) + ICON.out + '</a>' : esc(text));
  // A chip: an icon and a few words; its icon tinted by what they mean (good, warn, bad, info, merged), or plain.
  const chip = (icon, html, tone, cls) => '<span class="chip' + (cls ? ' ' + cls : '') + '"' + (tone ? ' data-tone="' + tone + '"' : '') + '>' + icon + '<span>' + html + '</span></span>';
  // A part of a row's quiet line: an icon and its words, a link when it has an address.
  const metaI = (icon, html, tone, url, cls) => {
    const at = ' class="' + cls + '"' + (tone ? ' data-tone="' + tone + '"' : ''), inner = icon + '<span>' + html + '</span>';
    return url ? '<a' + at + ' href="' + esc(url) + '" target="_blank" rel="noopener">' + inner + ICON.out + '</a>' : '<span' + at + '>' + inner + '</span>';
  };
  // Where a piece of work lives, in a few plain words, its icon coloured by its state: merged (violet), waiting to merge
  // (green, its pull request's number and link), on GitHub (blue), only on this computer (amber).
  const placeOf = g => {
    if (!g || !(g.branch || g.worktree)) return '';
    const host = g.host || 'the server', pr = g.pr && num(g.pr.number) ? g.pr : null, prUrl = pr ? https(pr.url) : '', n = pr ? ' <span class="num">#' + pr.number + '</span>' : '';
    if ((pr && pr.state === 'MERGED') || g.merged === true) return metaI(ic('merge'), esc('Merged into ' + (g.base || 'main')) + n, 'merged', prUrl, 'place');
    if (pr && pr.state === 'OPEN') return metaI(ic('pr'), 'Waiting to merge' + n, 'good', prUrl, 'place');
    if (g.folder === 'gone') return metaI(ic('x'), 'Its folder is gone', '', '', 'place');
    if (g.exists === false) return metaI(ic('branch'), 'Branch not found', '', '', 'place');
    if (!g.pushed && (num(g.ahead) || num(g.dirty))) return metaI(ic('laptop'), 'Only on this computer', 'warn', '', 'place');
    if (g.pushed) return metaI(ic('cloud'), esc('On ' + host + (num(g.dirty) ? ', with changes only on this computer' : '')), num(g.dirty) ? 'warn' : 'info', '', 'place');
    if (g.newCommits === 0) return metaI(ic('dashed'), 'No changes yet', '', '', 'place');
    return '';
  };
  // A pull request closed without merging says so beside it: the place says where the branch is.
  const closedPr = g => { const pr = g && g.pr && num(g.pr.number) ? g.pr : null; return pr && pr.state === 'CLOSED' && g.merged !== true ? metaI(ic('pr-closed'), 'PR <span class="num">#' + pr.number + '</span> closed', 'bad', https(pr.url), 'pr') : ''; };
  // The repository and the branch, as Claude's composer shows them: one quiet part of the line.
  const gitPart = g => (g && g.branch ? '<span class="w-git">' + ic('branch') + '<span>' + esc([String(g.repo || '').split('/').pop(), g.branch].filter(Boolean).join(' · ')) + '</span></span>' : '');
  // Everything git says about it, for Details: uncommitted changes, commits only here, the pull request, how far behind.
  const gitFacts = g => {
    if (!g || !(g.branch || g.worktree)) return [];
    const host = g.host || 'the server', base = g.base || 'main', out = [];
    const pr = g.pr && num(g.pr.number) ? g.pr : null, prUrl = pr ? https(pr.url) : '';
    const merged = (pr && pr.state === 'MERGED') || g.merged === true;
    if (g.folder === 'gone') out.push(['', esc('Its folder is gone')]);
    if (g.exists === false && !merged) out.push(['', esc('Branch not found')]);
    if (num(g.dirty)) out.push(['warn', esc(plural(g.dirty, 'change') + ' not committed yet')]);
    if (merged) out.push(['merged', gitLink('Merged into ' + base + (pr ? ' (PR #' + pr.number + ')' : ''), prUrl)]);
    else if (pr && pr.state === 'OPEN') out.push(['good', gitLink('Waiting to merge (PR #' + pr.number + ')', prUrl)]);
    else if (pr && pr.state === 'CLOSED') out.push(['bad', gitLink('PR #' + pr.number + ' closed without merging', prUrl)]);
    if (!merged && g.exists !== false) {
      if (num(g.ahead) && !g.pushed) out.push(['warn', esc(plural(g.ahead, 'commit') + ' only on this computer')]);
      else if (g.pushed && !(pr && pr.state === 'OPEN')) out.push(['info', esc('On ' + host)]);
      if (num(g.behind)) out.push(['', esc(g.behind + ' behind ' + host)]);
      if (g.newCommits === 0 && !num(g.dirty)) out.push(['', esc('No changes yet')]);
    }
    return out;
  };
  // Claude's "next", with its label inside the first paragraph (or above a list).
  const nextHtml = t => { const h = md(t); return h.startsWith('<p>') ? '<p><b>Next:</b> ' + h.slice(3) : '<p><b>Next:</b></p>' + h; };
  // Lines added and removed: two columns of tabular figures, each right-aligned; a zero is grey.
  const addDel = (a, d) => '<span class="add' + (a ? '' : ' z') + '">+' + (a ?? '·') + '</span><span class="del' + (d ? '' : ' z') + '">−' + (d ?? '·') + '</span>';
  // A path cut in its middle when it must be: the folders give way first, the file's own name stays whole.
  const pathHtml = p => { const i = p.lastIndexOf('/') + 1; return (i ? '<span class="d">' + esc(p.slice(0, i)) + '</span>' : '') + '<span class="b">' + esc(p.slice(i)) + '</span>'; };
  // Time and tokens running high are one alarm on the row, naming each: "Time and tokens far above usual"; levels that
  // differ say so ("Tokens far above usual, time above usual"). Red when either is far above usual or over budget.
  const alarmChip = list => {
    const hi = list.filter(([, lv]) => lv).sort((p, q) => (p[1][0] === 'very' ? 0 : 1) - (q[1][0] === 'very' ? 0 : 1)); if (!hi.length) return '';
    const same = hi.every(([, lv]) => lv[1] === hi[0][1][1]), name = (n, i) => (i ? n.toLowerCase() : n);
    const text = same ? andList(hi.map(([n], i) => name(n, i))) + ' ' + hi[0][1][1].toLowerCase() : hi.map(([n, lv], i) => name(n, i) + ' ' + lv[1].toLowerCase()).join(', ');
    return chip(ICON.up, esc(text), hi[0][1][0] === 'very' ? 'bad' : 'warn', 'alarm');
  };
  // A row in Linear's order: its status glyph on the column, the title and how fresh it is; a quiet line of who and the
  // model; a row of chips (where it lives in git, checks, review findings, Not checked, an alarm when it runs high);
  // what it delivered, where it stands and what's next, in Claude's message type; and "Worked 2h 15m", which opens the
  // property rows (Details).
  const workRow = (x, ref, b) => {
    const who = x.who || {}, g = x.git || {}, ch = g.changes && typeof g.changes === 'object' ? g.changes : null;
    const upd = when(x.updated), tok = num(x.tokens), min = num(x.minutes), ctx = num(x.context), done = x.status === 'done';
    const ck = x.checks && typeof x.checks === 'object' ? x.checks : null;
    // Being checked or done with no checks recorded says so on the row, plainly, rather than looking finished.
    const unchecked = (x.status === 'review' || done) && !(ck && num(ck.run)), mark = workMark(x);
    const glyph = gl(done && unchecked ? 'unchecked' : STATUS[x.status] ? x.status : 'open');
    const notChecked = unchecked ? chip(gl('unchecked'), 'Not checked', 'warn', 'unchecked') : '';
    if (done && upd && Date.now() - upd > DAY && !openWork.has(x.id)) {
      // Finished more than a day ago: folded to one row, opened on request.
      return '<li class="w" id="w-' + hash(x.id) + '" data-id="' + esc(x.id) + '" data-status="done" data-folded><button type="button" class="w-fold" data-act="work-open" aria-expanded="false" aria-controls="w-' + hash(x.id) + '">' + glyph
        + '<span class="w-fold-l"><span class="w-fold-t"><span class="w-title">' + esc(x.title) + '</span>' + mark + '</span><span class="w-when">' + esc('Done ' + ago(upd)) + notChecked + '</span></span>' + ICON.chev + '</button></li>';
    }
    const meta = [KIND[who.kind] ? '<span>' + ic(KIND_ICON[who.kind]) + esc(KIND[who.kind]) + '</span>' : '', x.model ? '<span>' + ic('cpu') + esc(prettyModel(x.model)) + '</span>' : '', gitPart(g), placeOf(g), closedPr(g)].filter(Boolean);
    const chips = [];
    if (ck && num(ck.run)) {
      const passed = num(ck.passed) || 0;
      chips.push(passed >= ck.run ? chip(ic('check'), passed + '/' + ck.run + '<span class="vh"> checks passed</span>', 'good', 'checks')
        : chip(ic('x'), (ck.run - passed) + ' failed<span class="vh">: ' + passed + ' of ' + ck.run + ' checks passed</span>', 'bad', 'checks'));
    }
    const fd = x.findings && typeof x.findings === 'object' ? x.findings : null;
    const fixed = fd ? num(fd.fixed) || 0 : 0, open = fd && num(fd.found) ? fd.found - fixed : 0;
    if (fd && num(fd.found)) chips.push(open > 0 ? chip(ic('scan'), plural(open, 'finding') + ' to fix', 'warn', 'findings') : chip(ic('scan'), plural(fd.found, 'finding') + ' fixed', 'good', 'findings'));
    chips.push(notChecked, num(x.reopened) ? chip(ic('reopen'), esc('Reopened ' + plural(x.reopened, 'time')), 'warn', 'reopened') : '');
    const tokLv = tok ? level(tok, ref.usualTok, b.workTokens) : null, minLv = min ? level(min, ref.usualMin, b.workMinutes) : null;
    chips.push(alarmChip([['Time', minLv], ['Tokens', tokLv]]));
    if (ctx !== null && ctx >= 90 && !done) chips.push(chip(ic('memory'), 'Memory ' + Math.round(ctx) + '% full', 'bad', 'memory'));
    // Details: Linear's property rows, a label with its icon, then the value.
    const props = [];
    if (who.name) props.push([KIND_ICON[who.kind] || 'user', 'Agent', '<code>' + esc(who.name) + '</code>']);
    if (x.model || x.effort) props.push(['cpu', 'Model', esc([prettyModel(x.model), x.effort ? x.effort + ' effort' : ''].filter(Boolean).join(', '))]);
    if (g.branch) props.push(['branch', 'Branch', '<code>' + esc(g.branch) + '</code>']);
    const facts = gitFacts(g);
    if (facts.length) props.push(['commit', 'Git', facts.map(([t, h]) => '<span class="ln"' + (t ? ' data-tone="' + t + '"' : '') + '>' + h + '</span>').join('')]);
    if (ch && num(ch.files)) {
      const text = esc(plural(ch.files, 'file')) + ' ' + addDel(num(ch.added) || 0, num(ch.removed) || 0);
      props.push(['file', 'Changes', https(ch.url) ? '<a href="' + esc(ch.url) + '" target="_blank" rel="noopener" title="All the changes, in a new tab">' + text + ICON.out + '</a>' : text]);
    }
    if (ck && num(ck.run)) {
      const ok = (num(ck.passed) || 0) >= ck.run, ran = when(ck.at);
      const about = [ck.what && 'What ran: ' + ck.what, ck.where && 'Where: ' + ck.where, ck.rev && 'Revision ' + ck.rev, ran && 'Ran ' + ago(ran), ck.skipped && 'Not covered: ' + ck.skipped].filter(x => typeof x === 'string');
      props.push([ok ? 'check' : 'x', 'Checks', '<span class="ln">' + esc(ok ? 'All ' + ck.run + ' checks passed' : (num(ck.passed) || 0) + ' of ' + ck.run + ' checks passed') + '</span>'
        + about.map(t => '<span class="ln">' + esc(t) + '</span>').join('') + (https(ck.url) ? '<span class="ln"><a href="' + esc(ck.url) + '" target="_blank" rel="noopener">The evidence' + ICON.out + '</a></span>' : ''), ok ? 'good' : 'bad']);
    }
    const ev = x.evidence && typeof x.evidence === 'object' ? EVIDENCE[x.evidence.state] : null;
    if (ev) props.push([ev[0], 'Evidence', esc(ev[1]) + (x.evidence.how ? ': ' + mdLine(x.evidence.how) : ''), ev[2]]);
    if (fd && num(fd.found)) props.push(['scan', 'Review', esc(fd.found + ' found, ' + fixed + ' fixed'), open > 0 ? 'warn' : '']);
    if (tok) props.push(['coins', 'Tokens', esc(fmtTok(tok)) + lvHtml(tokLv)]);
    if (ctx !== null && !done) props.push(['memory', 'Memory', esc(Math.round(ctx) + '% full'), ctx >= 90 ? 'bad' : ctx >= 70 ? 'warn' : '']);
    const files = ch && Array.isArray(ch.list) ? ch.list.filter(f => f && typeof f.path === 'string') : [];
    const inner = (props.length ? '<ul class="facts">' + props.map(([i, k, v, t]) => '<li' + (t ? ' data-tone="' + t + '"' : '') + '><span class="k">' + ic(i) + k + '</span><span class="v">' + v + '</span></li>').join('') + '</ul>' : '')
      + codeLinks(x.code)
      + (files.length ? '<details class="files" data-id="' + esc(x.id) + '"' + (openFiles.has(x.id) ? ' open' : '') + '><summary>' + ic('file') + '<span>' + esc(plural(num(ch.files) || files.length, 'file') + ' changed') + '</span>' + ICON.chev + '</summary><ul class="kids">'
        + files.map(f => '<li><span class="p">' + (https(f.url) ? '<a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + pathHtml(f.path) + ICON.out + '</a>' : pathHtml(f.path)) + '</span>'
          + '<span class="n">' + addDel(num(f.added), num(f.removed)) + '</span></li>').join('')
        + ((num(ch.files) || 0) > files.length ? '<li class="more">' + plural(ch.files - files.length, 'more file') + '</li>' : '') + '</ul></details>' : '');
    const chipRow = chips.filter(Boolean);
    const body = (x.summary ? '<div class="w-sum md">' + md(x.summary) + '</div>' : '') + (x.note ? '<div class="w-note md">' + md(x.note) + '</div>' : '')
      + (x.next ? '<div class="w-next">' + ic('next') + '<div class="md">' + nextHtml(x.next) + '</div></div>' : '');
    const worked = min ? esc('Worked ' + fmtMin(min)) : '', h = hash(x.id), reopen = done && upd && Date.now() - upd > DAY;
    return '<li class="w" id="w-' + h + '" data-id="' + esc(x.id) + '" data-status="' + esc(x.status) + '">'
      + '<div class="w-top">' + glyph + '<p class="w-title" id="wt-' + h + '">' + esc(x.title) + mark + '</p>' + (upd ? '<span class="w-age"><span class="vh">Updated </span>' + esc(ago(upd)) + '</span>' : '') + '</div>'
      + (reopen ? foldUp('work-close', 'w-' + h, 'wt-' + h, true) : '')
      + (meta.length ? '<p class="w-meta">' + meta.join('') + '</p>' : '')
      + (chipRow.length ? '<div class="w-chips">' + chipRow.join('') + '</div>' : '')
      + (body ? '<div class="w-body">' + body + '</div>' : '')
      // Time worked opens Details; with nothing behind it, it's a plain line.
      + (inner ? details('w:' + x.id, inner, { label: worked || 'Details', icon: min ? 'clock' : 'list-checks' })
        : worked ? '<p class="w-time">' + ic('clock') + '<span>' + worked + '</span></p>' : '')
      + '</li>';
  };
  const renderWork = () => {
    const rec = progressRec, b = rec.budgets || {}, items = workItems();
    const byTime = (p, q) => (when(q.updated) || 0) - (when(p.updated) || 0);
    const toks = items.map(x => num(x.tokens) || 0), mins = items.map(x => num(x.minutes) || 0);
    const ref = { usualTok: median(toks), usualMin: median(mins) };
    let html = '';
    for (const k of GROUPS) {
      const list = items.filter(x => x.status === k).sort(byTime);
      if (list.length) html += '<section class="group" data-group="' + k + '"><h2>' + gl(k) + esc(STATUS[k]) + ' <span class="n">' + list.length + '</span></h2><ol class="rows">' + list.map(x => workRow(x, ref, b)).join('') + '</ol></section>';
    }
    // Done: the last day's work in full; older work folds to one row each (the first few shown), in the same order.
    const done = items.filter(x => x.status === 'done').sort(byTime);
    const old = x => { const t = when(x.updated); return !!t && Date.now() - t > DAY && !openWork.has(x.id); };
    let folded = 0;
    const rows = done.map(x => (old(x) && ++folded > FOLDED_SHOWN && !doneOpen ? '' : workRow(x, ref, b))).join('');
    if (done.length) html += '<section class="group" data-group="done"><h2>' + gl('done') + 'Done <span class="n">' + done.length + '</span></h2>'
      + '<ol class="rows">' + rows + '</ol>'
      + (folded > FOLDED_SHOWN ? '<button type="button" class="btn ghost small toggle" data-act="done-toggle" aria-expanded="' + doneOpen + '">' + ic('down', doneOpen ? 'flip' : '') + (doneOpen ? 'Show fewer' : 'Show ' + (folded - FOLDED_SHOWN) + ' more') + '</button>' : '') + '</section>';
    if (!items.length) html += '<p class="empty">No tasks recorded yet.</p>';
    unwatchSeen(views.work); views.work.innerHTML = html; watchSeen(views.work);
  };

  // ---------- insights: the numbers, each with a sentence ----------
  // Each figure is a row: its icon on the column, its name and a line under it on the gutter, a bar where a share
  // helps, and the value: one right edge, tabular figures, coloured by what it means, never on a chip.
  const statL = (label, small) => '<div class="stat-l"><b>' + esc(label) + '</b>' + (small ? '<small>' + small + '</small>' : '') + '</div>';
  const statBar = (label, sub, val, max, valText, lv, mark, icon, stale) => '<li class="stat has-bar">' + (icon || '') + statL(label, sub || lv ? esc(sub) + (sub && lv ? ' ' : '') + lvHtml(lv) : '')
    + '<div class="bar" aria-hidden="true"' + (stale ? ' data-stale' : '') + '><i' + (lv ? ' data-l="' + lv[0] + '"' : '') + ' style="width:' + pct(val, max) + '%"></i>' + (mark !== null && mark !== undefined ? '<b style="left:' + mark.toFixed(1) + '%"></b>' : '') + '</div>'
    + '<span class="stat-v"' + (stale ? ' data-stale' : '') + '>' + esc(valText) + '</span></li>';
  const statText = (label, sub, valText, tone, icon) => '<li class="stat">' + (icon || '') + statL(label, sub ? esc(sub) : '')
    + '<span class="stat-v"' + (tone ? ' data-tone="' + tone + '"' : '') + '>' + esc(valText) + '</span></li>';
  const section = (key, title, say, rows, after, h = 'h2', icon = '', extra = '') => '<section class="sec" data-k="' + key + '"><' + h + '>' + (icon ? ic(icon) : '') + '<span>' + esc(title) + '</span>' + extra + '</' + h + '>' + (say ? '<p class="say">' + esc(say) + '</p>' : '')
    + (rows.length ? '<ul class="stats">' + rows.join('') + '</ul>' : '') + (after ? '<p class="note-line">' + after + '</p>' : '') + '</section>';
  // A sparkline of the recent rounds, oldest to newest, the newest marked: the usual as a dashed line, the area under
  // the line a fine still dot pattern. Only with three rounds or more that have a figure. It takes its colour from where
  // it sits (what the change means, or grey).
  let sparks = 0;
  const spark = (vals, W = 64, H = 28) => {
    const pts = vals.map((v, i) => [i, v]).filter(([, v]) => v > 0); if (pts.length < 3) return '';
    const P = 3, n = Math.max(1, vals.length - 1), ys = pts.map(q => q[1]), usual = median(ys), lo = Math.min(...ys, usual || Infinity), hi = Math.max(...ys);
    const y = v => +(hi === lo ? H / 2 : P + (H - 2 * P) * (1 - (v - lo) / (hi - lo))).toFixed(1);
    const xy = pts.map(([i, v]) => [+(P + (W - 2 * P) * i / n).toFixed(1), y(v)]);
    const line = xy.map(q => q.join(',')).join(' '), last = xy[xy.length - 1], id = 'sp' + (++sparks);
    return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true"><defs><pattern id="' + id + '" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".8" fill="currentColor" stroke="none"/></pattern></defs>'
      + '<polygon class="area" fill="url(#' + id + ')" points="' + xy[0][0] + ',' + H + ' ' + line + ' ' + last[0] + ',' + H + '"/>'
      + (usual ? '<line class="usual" x1="0" x2="' + W + '" y1="' + y(usual) + '" y2="' + y(usual) + '"/>' : '')
      + '<polyline points="' + line + '"/><circle class="end" cx="' + last[0] + '" cy="' + last[1] + '" r="2.5"/></svg>';
  };
  // Each round's measures. More of any of them is worse, except waiting on you: that is shown, never marked (it's the
  // reviewer's time to spend), so it has no level on its bars and no place in What moved.
  const roundMeasures = b => {
    const prep = r => { const s0 = when(r.started), p1 = when(r.published); return s0 && p1 ? (p1 - s0) / 60000 : s0 && r.current && !p1 ? (Date.now() - s0) / 60000 : 0; };
    const wait = r => { const p1 = when(r.published), a1 = when(r.answered); return p1 && a1 ? (a1 - p1) / 60000 : p1 && r.current && !a1 ? (Date.now() - p1) / 60000 : 0; };
    const pts = r => (num(r.usageEnd) !== null && num(r.usageStart) !== null ? Math.max(0, r.usageEnd - r.usageStart) : 0);
    return [
      { name: 'Time to prepare', icon: 'clock', f: prep, fmt: fmtMin, budget: (b.roundHours || 0) * 60, note: r => (when(r.published) ? '' : r.current ? 'so far' : ''), done: r => !!when(r.published), more: 'took longer to prepare', less: 'was quicker to prepare' },
      { name: 'Waiting on you', icon: 'user', f: wait, fmt: fmtMin, budget: 0, unmarked: true, note: r => (when(r.answered) ? '' : r.current && when(r.published) ? 'still waiting' : ''), done: r => !!when(r.answered) },
      { name: 'Agent tokens', icon: 'coins', f: r => num(r.tokens) || 0, fmt: fmtTok, budget: b.roundTokens || 0, note: () => '', done: r => !r.current, more: 'used more agent tokens', less: 'used fewer agent tokens' },
      { name: 'Weekly limit used', icon: 'gauge', f: pts, fmt: v => Math.round(v * 10) / 10 + '%', budget: b.roundPoints || 0, note: () => '', done: r => num(r.usageEnd) !== null, more: 'used more of the weekly limit', less: 'used less of the weekly limit' },
      { name: 'Money', icon: 'dollar', f: r => num(r.usd) || 0, fmt: v => '$' + v.toFixed(2), budget: b.roundUsd || 0, note: () => '', done: r => !r.current, more: 'cost more', less: 'cost less' },
    ];
  };
  // What moved: the newest round against the usual (the median of three or more rounds), in one plain sentence and the
  // three measures at most that moved most, with their real numbers. Colour says better or worse, always with words.
  // Time waiting on the reviewer never counts: it's theirs to spend. A figure still running (a round being prepared)
  // counts only once it's above usual: it can only grow. With fewer than three rounds to compare, it says so rather
  // than guess.
  const MOVED = Math.log(1.15);              // within 15% of usual hasn't moved
  // The change against the usual: shown as a figure with its triangle ("▼ 23%", "▲ 2.4×"), said in words to a screen
  // reader ("23% less than usual", "2.4 times the usual").
  const changeShown = r => (r >= 2 ? (r >= 10 ? Math.round(r) : Math.round(r * 10) / 10) + '×' : Math.round(Math.abs(r - 1) * 100) + '%');
  const changeWords = r => (r >= 2 ? (r >= 10 ? Math.round(r) : Math.round(r * 10) / 10) + ' times the usual' : Math.round(Math.abs(r - 1) * 100) + '% ' + (r > 1 ? 'more' : 'less') + ' than usual');
  const whatMoved = (rounds, measures) => {
    const M = measures.filter(m => !m.unmarked), R = rounds[0], n = rounds.filter(r => M.some(m => m.f(r) > 0)).length, top = [];
    let underWay = false;                    // something below usual that may still grow
    if (n >= 3) {
      for (const m of M) {
        const vals = rounds.map(m.f), v = vals[0], usual = median(vals);
        if (!(v > 0) || !usual) continue;
        const r = v / usual;
        if (r < 1 && !m.done(R)) { underWay = true; continue; }
        if (Math.abs(Math.log(r)) < MOVED) continue;
        top.push({ m, v, usual, r, running: !m.done(R), vals: vals.slice().reverse() });
      }
      top.sort((p, q) => Math.abs(Math.log(q.r)) - Math.abs(Math.log(p.r)));
      top.length = Math.min(top.length, 3);
    }
    const name = R.title || R.id, hasR = M.some(m => m.f(R) > 0);
    const say = n >= 3 && !hasR ? name + ' has no figures yet.' : n < 3 ? 'Too early to say what moved: that needs three rounds to compare, and there ' + ['are none', 'is one', 'are two'][n] + ' so far.'
      : top.length ? name + ' ' + andList(top.map(x => (x.r > 1 ? x.m.more : x.m.less))) + ' than usual.'
      : underWay ? name + ' is still going: nothing has moved far from usual so far.' : name + ': nothing moved far from usual.';
    // Each as Profound shows a measure, as a tile: its name; the figure large in tabular figures, its units smaller; the
    // recent rounds as a sparkline standing on the figure's baseline; and the change against the usual on one line,
    // coloured by meaning, its triangle saying which way. A tile alone takes the whole row and a wider sparkline.
    const lone = top.length === 1;
    const rows = top.map(x => {
      const how = x.r > 1 ? 'worse' : 'better';
      return '<li class="moved' + (lone ? ' lone' : '') + '" data-m="' + how + '"><p class="mv-l">' + ic(x.m.icon) + '<span>' + esc(x.m.name) + '</span></p>'
        + '<span class="mv-v">' + unitHtml(x.m.fmt(x.v)) + (x.running ? '<span class="sf"> so far</span>' : '') + '</span>' + (lone ? spark(x.vals, 160, 40) : spark(x.vals))
        + '<p class="mv-d"><span class="mv">' + ICON.up + '<span aria-hidden="true">' + esc(changeShown(x.r)) + '</span><span class="vh">' + esc(changeWords(x.r)) + '</span></span>'
        + '<span class="mv-u">usual ' + esc(x.m.fmt(x.usual)) + '</span></p></li>';
    });
    return '<p class="say">' + esc(say) + '</p>' + (rows.length ? '<ul class="tiles">' + rows.join('') + '</ul>' : '');
  };
  const renderInsights = () => {
    const rec = progressRec, b = rec.budgets || {}, items = workItems();
    let html = '';
    // What moved leads; each round, measure by measure and newest first, sits behind its Details.
    const rounds = (rec.rounds || []).filter(r => r && typeof r === 'object').slice(-6).reverse();
    if (rounds.length) {
      const M = roundMeasures(b), parts = [];
      for (const m of M) {
        const vals = rounds.map(m.f); if (!vals.some(v => v > 0)) continue;
        const usual = m.unmarked ? 0 : median(vals), max = Math.max(...vals, m.budget);
        const lvs = vals.map(v => (m.unmarked ? null : level(v, usual, m.budget)));
        const flagged = rounds.findIndex((r, i) => lvs[i]);
        let say = flagged >= 0 ? (rounds[flagged].title || rounds[flagged].id) + ': ' + lvs[flagged][1].toLowerCase() + (usual && !m.budget ? ' (usual is ' + m.fmt(usual) + ')' : m.budget ? ' (budget ' + m.fmt(m.budget) + ')' : '') + '.' : usual ? 'Usual is about ' + m.fmt(usual) + ' a round.' : '';
        if (flagged >= 0 && rounds[flagged].note) say += ' ' + rounds[flagged].note;
        parts.push(section('measure', m.name, say, rounds.map((r, i) => (vals[i] > 0 ? statBar(r.title || r.id, [r.started ? day(when(r.started)) : '', m.note(r)].filter(Boolean).join(', '), vals[i], max, m.fmt(vals[i]), lvs[i], null) : '')).filter(Boolean), '', 'h3', m.icon, spark(vals.slice().reverse())));
      }
      html += '<section class="sec" data-k="moved"><h2>' + ic('trend') + '<span>What moved</span></h2>' + whatMoved(rounds, M)
        + details('i:rounds', parts.join(''), { icon: 'calendar', hint: plural(rounds.length, 'round') + ', measure by measure' }) + '</section>';
    }
    // This week, as claude.ai's own usage page shows it: the share used, where today falls, and the pace.
    const wk = rec.weekly && num(rec.weekly.percent) !== null ? rec.weekly : null;
    if (wk) {
      const resets = when(wk.resetsAt), start = resets ? resets - 7 * 864e5 : null, read = when(wk.at), now = Date.now();
      const nowPct = start && now > start && now < resets ? (now - start) / (resets - start) * 100 : null;
      let say = '';
      if (start && read && read > start && read < resets && resets > now) {
        const pace = wk.percent / ((read - start) / (resets - start));
        if (pace > 100) say = 'At this pace the limit runs out before it resets.';
        else if (pace >= 80) say = 'At this pace you’ll use about ' + Math.round(pace) + '% by the reset.';
      }
      // A reading from before the last reset is last week's: said so, greyed and never marked, apart from this week's.
      const stale = !!resets && resets <= now;
      const sub = stale ? (read ? 'Last recorded ' + day(read) + ', before the reset' : 'Recorded before the reset')
        : [resets ? 'Resets ' + new Date(resets).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : '', read ? 'read ' + ago(read) : ''].filter(Boolean).join(' · ');
      const lv = stale ? null : wk.percent >= 90 ? ['very', 'Nearly used up'] : wk.percent >= 75 ? ['high', 'Running low'] : null;
      html += section('week', 'This week', say, [statBar('Weekly limit', sub, wk.percent, 100, Math.round(wk.percent) + '%', lv, nowPct, ic('gauge'), stale)],
        nowPct !== null ? esc('The mark is today: day ' + (Math.floor((now - start) / 864e5) + 1) + ' of 7.') : '', 'h2', 'calendar');
    }
    // Quality: what was checked, what review found, what came back.
    const live = items.filter(x => x.status === 'review' || x.status === 'done');
    const checked = live.filter(x => x.checks && num(x.checks.run)), allPass = checked.filter(x => (num(x.checks.passed) || 0) >= x.checks.run);
    const unchecked = live.filter(x => !(x.checks && num(x.checks.run)));
    const found = items.reduce((n, x) => n + (num(x.findings?.found) || 0), 0), fixed = items.reduce((n, x) => n + (num(x.findings?.fixed) || 0), 0);
    const reopened = items.filter(x => num(x.reopened));
    const dec = rec.decisions && typeof rec.decisions === 'object' ? rec.decisions : null;
    const rework = dec && Array.isArray(dec.rework) ? dec.rework.filter(r => r && typeof r === 'object') : [];
    const reworkN = dec ? (num(dec.reworkCount) ?? rework.length) : 0;
    // Numerals in the value column, words in the line under each name.
    const q = [];
    if (checked.length || unchecked.length) q.push(statText('Checks', [checked.length ? 'Pieces that passed every check' : 'None recorded', unchecked.length ? plural(unchecked.length, 'finished piece') + ' not checked' : ''].filter(Boolean).join(' · '),
      checked.length ? allPass.length + '/' + checked.length : '–', allPass.length < checked.length ? 'bad' : unchecked.length ? 'warn' : checked.length ? 'good' : '', ic('check')));
    if (found) q.push(statText('Review findings fixed', fixed >= found ? 'All fixed' : (found - fixed) + ' still open', fixed + '/' + found, fixed < found ? 'warn' : 'good', ic('scan')));
    if (items.length) q.push(statText('Reopened after you approved', reopened.length ? reopened.map(x => String(x.title || '')).join(', ') : 'Nothing came back', String(reopened.length), reopened.length ? 'warn' : '', ic('reopen')));
    if (dec) q.push(statText('Asked again', reworkN ? rework.map(r => String(r.title || r.id || '') + ' (' + plural(num(r.rounds) || 2, 'round') + ')').join(', ') + (reworkN > rework.length ? ' and ' + (reworkN - rework.length) + ' more' : '') : 'No repeated decisions recorded', String(reworkN), '', ic('repeat')));
    if (q.length) html += section('quality', 'Quality', '', q, '', 'h2', 'shield');
    // Your decisions: counts, never a score.
    const open = DATA.cards.filter(c => c.mode !== 'none'), done = open.filter(answered).length, later = open.filter(deferred).length;
    const d = [];
    if (open.length) d.push(statBar('This round', done === open.length ? 'All answered' : [open.length - done - later ? (open.length - done - later) + ' still need you' : '', later ? later + ' left for later' : ''].filter(Boolean).join(', '), done, open.length, done + ' of ' + open.length, null, null, ic('inbox')));
    if (dec && num(dec.asked)) {
      d.push(statText('Answered before', 'In ' + plural(dec.rounds, 'round'), dec.answered + ' of ' + dec.asked, '', gl('settled')));
      if (num(dec.withPick)) d.push(statText('Went with Claude’s pick', 'Of the decisions where Claude had one. A count, not a score', dec.matched + ' of ' + dec.withPick, '', ic('sparkle')));
      if (num(dec.noneFit)) d.push(statText('None of these', 'Times none of the options fit', String(dec.noneFit), '', gl('none')));
      if (num(dec.noteOnly)) d.push(statText('A note instead of a pick', 'No option picked, a note left instead', String(dec.noteOnly), '', ic('note')));
      if (num(dec.later)) d.push(statText('Left for later', 'Decisions put off to a later round', String(dec.later), '', gl('later')));
    }
    if (d.length) html += section('decisions', 'Your decisions', '', d, '', 'h2', 'list-checks');
    // The work itself.
    if (items.length) {
      const count = k => items.filter(x => x.status === k).length;
      const open2 = items.filter(x => x.status !== 'done' && x.git && x.git.changes && num(x.git.changes.files) && !x.git.merged);
      const files = open2.reduce((n, x) => n + x.git.changes.files, 0), add = open2.reduce((n, x) => n + (num(x.git.changes.added) || 0), 0), del = open2.reduce((n, x) => n + (num(x.git.changes.removed) || 0), 0);
      const w = [statText('Done', '', String(count('done')), '', gl('done')), statText('In progress', count('review') ? count('review') + ' being checked' : '', String(count('working') + count('review')), '', gl('working'))];
      if (count('waiting')) w.push(statText('Needs you', '', String(count('waiting')), '', gl('waiting')));
      if (count('stuck')) w.push(statText('Stuck', items.filter(x => x.status === 'stuck').map(x => x.title).join(', '), String(count('stuck')), 'bad', gl('stuck')));
      if (files) w.push(statText('Files not merged yet', 'On ' + plural(open2.length, 'branch', 'branches') + ', +' + add + ' −' + del + ' lines', String(files), '', ic('branch')));
      html += section('work', 'Work', '', w, '', 'h2', 'layers');
    }
    if (rec.note) html += '<p class="note-line">' + mdLine(rec.note) + '</p>';
    views.insights.innerHTML = html || '<p class="empty">There are no recorded rounds yet. The numbers show here after Claude logs the first round.</p>';
  };

  // ---------- at a glance ----------
  // Answered: a pick, None of these, or the note chosen as the answer (a card with nothing to pick: its note). Decide
  // later is apart: neither answered nor waiting on the reviewer now, and counted where it can be found. A card Claude
  // changed after it was answered needs the reviewer again.
  const deferred = c => kindOf(c, get(c.key)) === 'later' && !changedOf(c);
  const answered = c => kindOf(c, get(c.key)) === 'answer' && !changedOf(c);
  const whyLi = (tone, html, why) => '<li data-tone="' + tone + '"><button type="button" class="why" data-act="why" title="' + esc(why) + '">' + html + '</button></li>';
  const renderSummary = () => {
    const asks = DATA.cards.filter(c => c.mode !== 'none');
    const open = asks.filter(c => !answered(c) && !deferred(c)).length, later = asks.filter(deferred).length;
    const items = workItems(), count = k => items.filter(x => x.status === k).length;
    const wr = progressRec.weekly, resets = wr ? when(wr.resetsAt) : null;
    const wk = wr && (!resets || resets > Date.now()) ? num(wr.percent) : null, out = [];
    // Each with the glyph of its state and that state's colour, always in words too. With nothing left to decide it says
    // the review is complete; with decisions left for later, how many (never "complete").
    if (!DATA.cards.length) out.push('<li>' + gl('open') + '<span>No decisions in this round</span></li>');
    else if (open) {
      out.push(whyLi('warn', gl('waiting') + '<span><b>' + open + '</b> ' + (open === 1 ? 'decision needs you' : 'decisions need you') + '</span>', 'Not answered yet: answer below, then send them to Claude.'));
      if (later) out.push('<li>' + gl('later') + '<span><b>' + later + '</b> left for later</span></li>');
    } else if (later) out.push('<li>' + gl('later') + '<span><b>' + later + '</b> ' + (later === 1 ? 'decision' : 'decisions') + ' left for later</span></li>');
    // Everything answered says so; only once nothing waits to go does it say the answers were sent (MY a).
    else out.push('<li data-tone="good">' + gl('done') + '<span>' + (!asks.length ? 'No decisions waiting' : outgoing().length || DATA.cards.some(c => pending(c.key)) ? 'All decisions answered' : 'All answers sent') + '</span></li>');
    if (count('stuck')) out.push(whyLi('bad', gl('stuck') + '<span><b>' + count('stuck') + '</b> stuck</span>', 'Claude can’t go on with ' + (count('stuck') === 1 ? 'this task' : 'these tasks') + ' without help. See Work.'));
    if (count('working') + count('review')) out.push('<li data-tone="info">' + gl('working') + '<span><b>' + (count('working') + count('review')) + '</b> in progress</span></li>');
    if (wk !== null) { const html = ic('gauge') + '<span><b>' + Math.round(wk) + '%</b> of this week’s limit</span>'; out.push(wk >= 75 ? whyLi(wk >= 90 ? 'bad' : 'warn', html, (wk >= 90 ? 'Almost all' : 'Most') + ' of this week’s usage limit is used' + (resets ? '; it resets ' + new Date(resets).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '') + '.') : '<li>' + html + '</li>'); }
    $('#summary').innerHTML = out.join('');
    if (!views.insights.hidden) safely(renderInsights);     // its count of this round's answers follows them
    $('#n-review').textContent = open || '';
    const active = items.filter(x => x.status !== 'done').length; $('#n-work').textContent = active || '';
  };
  // The live record (supersteward.py sync puts it in db "progress", document "now"); the copy built into the page until then.
  // When the record was last brought up to date: on the header's line, under the title, on every screen.
  let liveBroken = false, liveTrying = false, liveStop = null;
  // Reconnect keeps its place (and focus) while it tries: it says so, and only a record that arrives ends the failure.
  const renderLive = () => {
    if (liveBroken) {
      $$('.upd').forEach(el => {
        if (!$('[data-act="relive"]', el)) el.innerHTML = '<span>Live updates stopped.</span> <button type="button" class="relive" data-act="relive">Reconnect</button>';
        const bb = $('[data-act="relive"]', el); bb.textContent = liveTrying ? 'Reconnecting…' : 'Reconnect'; bb.setAttribute('aria-disabled', String(liveTrying));
        el.hidden = false; el.removeAttribute('data-on');
      });
      return;
    }
    const upd = when(progressRec.updated), text = upd ? (progressLive ? 'Live, updated ' : 'Updated ') + ago(upd) : '';
    $$('.upd').forEach(el => { el.innerHTML = ic('clock') + '<span>' + esc(text) + '</span>'; el.title = upd ? new Date(upd).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''; el.hidden = !text; el.toggleAttribute('data-on', progressLive); });
  };
  const rerender = () => { if (!views.work.hidden) safely(renderWork); safely(renderSummary); safely(syncFolds); safely(renderBar); DATA.cards.forEach(c => safely(() => syncVNote(c.key))); renderLive(); };     // renderSummary redraws Insights when it shows
  const builtAt = when(progressRec.updated) || 0;
  const startProgressLive = () => {
    if (typeof liveStop === 'function') { try { liveStop(); } catch (e) {} }
    const wasBroken = liveBroken, focused = !!document.activeElement && !!document.activeElement.matches && document.activeElement.matches('[data-act="relive"]');
    if (liveBroken) { liveTrying = true; renderLive(); }
    liveStop = store.watchProgress(v => {
      if (!v) { liveBroken = true; liveTrying = false; progressLive = false; renderLive(); if (wasBroken) say('Live updates are still stopped.'); return; }
      if (liveBroken) {
        liveBroken = false; liveTrying = false; renderLive(); say('Live updates are back.');
        if (focused) { const u = $('.upd:not([hidden])'); if (u) { u.tabIndex = -1; u.focus({ preventScroll: true }); } }
      }
      if (!Array.isArray(v.work) && !Array.isArray(v.rounds)) return;
      if (!Array.isArray(v.work)) v.work = [];
      if (!Array.isArray(v.rounds)) v.rounds = [];
      if (v.round && ROUND.id && v.round !== ROUND.id) {                              // a record from another round
        // Newer when Claude's list of rounds has it after this one (A7: the whole list, not only the last costs), or,
        // where this round isn't in the list at all, when Claude wrote it after this page was built.
        const ord = Array.isArray(v.order) ? v.order : v.rounds.map(r => r && (r.round || r.id)), i = ord.indexOf(ROUND.id), j = ord.indexOf(v.round);
        const newer = i >= 0 ? j > i : (when(v.updated) || 0) > builtAt;
        if (newer && newerRound !== v.round) { newerRound = v.round; renderBar(); }
        return;
      }
      if ((when(v.updated) || 0) <= (when(progressRec.updated) || 0)) return;         // not newer than what's shown
      progressRec = v; progressLive = true; rerender();
    });
  };
  setInterval(() => { if (document.visibilityState === 'visible') rerender(); }, 60000);   // keeps "updated 3m ago" true

  // ---------- start ----------
  baseline(); renderItems(); route(); renderLive();
  // A picture says it's loading until it has, and says so in its frame if it can't, rather than leaving it blank.
  document.addEventListener('load', ev => { const m = ev.target; if (m instanceof HTMLImageElement) m.closest('.media')?.setAttribute('data-ready', ''); }, true);
  document.addEventListener('error', ev => {
    const m = ev.target; if (!(m instanceof HTMLImageElement)) return;
    const box = m.closest('.media'); if (!box) return;
    box.setAttribute('data-ready', ''); if (!box.querySelector('.fail')) box.insertAdjacentHTML('beforeend', '<span class="fail">Couldn’t load this picture</span>');
  }, true);
  // Glyphs move once the saved answers have settled in, so the page doesn't animate what it only now learned.
  const settle = () => setTimeout(() => { glyphsMove = true; }, 300);
  // One card's answers as they stand, in place: nothing is drawn again, so the field being typed in keeps its caret, a
  // field being dictated into keeps listening, and open notes and Improve panels stay open.
  const showCard = key => {
    const c = itemsById.get(key), el = document.getElementById('item-' + key); if (!c || !el) return;
    const s = get(key), focused = document.activeElement && document.activeElement.matches('textarea') ? document.activeElement : null;
    showAnswer(key);
    $$('.note', el).forEach(box => {
      const ta = $('textarea', box), opt = box.dataset.opt, want = opt ? (own(s.notes, opt) || '') : s.note;
      ta.readOnly = !canEdit();
      if (viewOnly) ta.placeholder = ''; else if (!ready) ta.placeholder = 'Loading your answers…'; else if (ta.placeholder === 'Loading your answers…') ta.placeholder = ta.getAttribute('aria-label');
      if (want !== ta.value) {
        closeTidy(box);                            // a rewrite of the words that were there no longer fits
        if (undos.delete(box)) syncUndo(box);      // nor does Undo rewrite: the words are another's now
        // The field being typed in takes the joined note too (the saved words first), with the caret where it was
        // counted from the end, so the next key adds to both rather than dropping the saved words.
        if (ta === focused) { const fromEnd = ta.value.length - ta.selectionEnd; ta.value = want; const at = Math.max(0, want.length - fromEnd); ta.setSelectionRange(at, at); }
        else ta.value = want;
      }
      const tn = box.closest('.tile-note');
      if (tn && want.trim() && tn.hidden) {        // an option's saved note opens, as it would when the card is drawn
        tn.hidden = false;
        const tg = $('[data-act="note-toggle"]', tn.closest('.tile')); if (tg) syncNoteBtn(tg, true);
      }
      grow(ta); syncTools(box);
    });
  };
  const redraw = () => { DATA.cards.forEach(c => showCard(c.key)); renderBar(); renderSummary(); syncViewer(); };
  const openEditing = () => { if (ready) return; ready = true; redraw(); settle(); };
  // Past ten seconds the cards open for writing; the bar says Send waits for the saved answers (no toast).
  const loadTimer = setTimeout(() => { if (!loaded) { slowLoad = true; openEditing(); renderBar(); } }, 10000);
  const showViewOnly = () => { if (!$('.viewonly')) views.review.insertAdjacentHTML('afterbegin', '<p class="viewonly">' + ic('lock') + '<span>You can read this page. To answer, open it signed in to Claude.</span></p>'); };
  // The db refused a save for good (this viewer may not save here): everything turns read-only, says why, and offers
  // the answers to copy into chat, so nothing written is lost (A2, direction 10).
  const refuse = e => {
    if (!canWrite) return;
    canWrite = false; syncAllTools();
    $$('.note .state').forEach(el => { if (el.textContent) el.textContent = 'Not saved'; });
    if (!$('.readonly')) views.review.insertAdjacentHTML('afterbegin', '<div class="viewonly readonly"><p>' + ic('lock') + '<span>This page couldn’t save your answers' + (canSend === 'writers_only' ? ': only its editors can.' : '.') + ' Copy them to paste in chat with Claude.</span></p>'
      + '<button type="button" class="btn small" data-act="copy-answers">' + ic('note') + '<span>Copy my answers</span></button><textarea class="copybox" readonly hidden aria-label="Your answers"></textarea></div>');
    safely(redraw); safely(renderBar);
  };
  const copyAnswers = async () => {
    const list = DATA.cards.filter(c => kindOf(c, get(c.key)) || headsOf(c.id).length).map(c => [c.id, entryFor(c.key, kindOf(c, get(c.key)) || 'withdrawn')]);
    const text = list.length ? messages(list, '').map(p => p.text).join('\n\n') : 'No answers yet.';
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {}
    const box = $('.copybox');
    if (!ok && box) { box.hidden = false; box.value = text; grow(box); box.focus(); box.select(); try { ok = document.execCommand('copy'); } catch (e) {} }
    toast(ok ? 'Copied. Paste them in chat with Claude.' : 'Select the answers below and copy them.');
  };
  // A read that fails is tried again a few times (3, 6, 9, 12, 15 s); meanwhile each card reads its own saved answer
  // before it saves.
  let settledOnce = false;
  const retryLoad = n => setTimeout(() => loadAnswers().then(r => { afterLoad(r, !settledOnce); settledOnce = true; }, () => { if (n < 5) retryLoad(n + 1); }), 3000 * n);
  store.connect().then(async ok => {
    // Signed out: read-only, also when that is learned after the fields opened for writing (A1).
    if (!ok) { loaded = true; viewOnly = true; clearTimeout(loadTimer); showViewOnly(); if (ready) redraw(); else openEditing(); renderBar(); syncAllTools(); return; }
    startProgressLive();                   // Work and Insights go live at once, whatever the answers take
    let r = null;
    try { r = await within(loadAnswers(), 10000); } catch (e) { r = null; }      // a first read that never answers is tried again (A4)
    linked = true; loaded = true; clearTimeout(loadTimer);
    ready = true; redraw(); syncAllTools();
    if (r) { afterLoad(r, true); settledOnce = true; settle(); return; }
    slowLoad = true; renderBar(); retryLoad(1); settle();      // the bar says Send waits for them
    Object.keys(timers).forEach(k => { if (!timers[k]) flush(k); });      // edits made before the page connected: each card reads its own first
  });
  use('dictation').then(d => { if (d) wireVoice(d); else { dictState = inRuntime ? 'browser' : 'none'; syncAllTools(); } });
  toClaude.connect().then(checkSend);
  use('sample').then(s => { if (typeof s === 'function') { sample = s; sampleState = 'on'; } else sampleState = 'none'; syncAllTools(); });
  renderBar();
}
