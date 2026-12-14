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
    answered: 'half', sent: 'three', settled: 'done', later: 'later', none: 'none', 'later-on': 'later-on', 'none-on': 'none-on', picked: 'done',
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
  const ICON = { chev: ic('chev', 'chev'), tick: ic('check'), mic: ic('mic'), wand: ic('wand'), sparkle: ic('sparkle'), play: ic('play'), pause: ic('pause'), out: ic('out'), file: ic('file'), up: ic('up', 'tri') };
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
  // key -> answers. verdict is "none" (None of these) or "later" (Decide later). rawNote / rawNotes keep the words
  // before "Improve"; spokenNote / spokenNotes keep each dictated phrase exactly as transcribed, so Claude always has
  // the reviewer's own words.
  const state = {};
  const blank = () => ({ picks: [], verdict: '', notes: {}, note: '', rawNotes: {}, rawNote: '', spokenNotes: {}, spokenNote: [], tidied: '', tidiedNotes: {}, updatedAt: 0, sentAt: 0, rev: 0 });
  const get = key => (state[key] ||= blank());
  const omit = (o, k) => { const c = { ...o }; delete c[k]; return c; };
  const copy = o => JSON.parse(JSON.stringify(o));
  // What the db holds for each card as this visit last read or wrote it, and when (a tick of `clock`): the version both
  // sides start from when answers made here meet answers saved elsewhere (another tab, another device, an earlier visit).
  // Each save counts up `rev` in the record, so a read older than what this visit already knows (a stale copy) is no
  // news, never taken for a newer answer.
  const base = {}, known = {}; let clock = 0;
  // Who saved: each visit (a tab, a device, a reload) has an id of its own, and each record says how many of each
  // visit's saves it holds (`writes`: visit id → its saves, counted). The db keeps only the last of two saves made at
  // the same moment, so a visit that reads a record without its own last save knows that save was replaced, and joins
  // the two again from the newest record both sides hold (`saw`: what this visit last read or wrote, per card).
  const ME = (() => { try { return Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(36)).join(''); } catch (e) { return Math.random().toString(36).slice(2) + Date.now().toString(36); } })();
  let saves = 0;
  const wrote = {}, saw = {};
  const setBase = (key, rec, tick) => { base[key] = rec; known[key] = tick; const h = (saw[key] ||= []); if (h[h.length - 1] !== rec) h.push(rec); if (h.length > 30) h.shift(); };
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
      // The live progress record (supersteward.py sync puts it in "progress", document "now"), each time it changes.
      watchProgress: fn => {
        try { db.collection('progress').onSnapshot(snap => { const d = snap.docs.find(x => x.id === 'now'); if (d) fn(copy(d.data())); }, () => {}); } catch (e) {}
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
    // under the new name, so nobody's Details or New marks reset.
    const KEY = 'supersteward.', LEGACY = 'heimdall.';
    const read = (x, k) => {
      const v = x.getItem(k);
      if (v !== null || !k.startsWith(KEY)) return v;
      const was = x.getItem(LEGACY + k.slice(KEY.length));
      if (was !== null) x.setItem(k, was);
      return was;
    };
    return { ok: !!s, get: k => safe(x => read(x, k)), set: (k, v) => safe(x => x.setItem(k, v)), drop: k => safe(x => x.removeItem(k)) };
  })();

  // linked: the db answered and the saved answers were asked for once; until then nothing saves.
  let linked = false, loaded = false, dict = null, canSend = 'off', sample = null;
  // Voice and Improve: 'wait' until the runtime answers, then 'on', or why not: 'browser' (this browser or window
  // can't take dictation), 'off' (voice was refused for this page), 'declined' (Claude wasn't allowed in this visit),
  // 'none' (not possible for this viewer: hidden).
  let dictState = 'wait', sampleState = 'wait', canWrite = true;
  // Until the saved answers arrive (or ten seconds pass), notes are read-only and picks wait, so nothing typed early
  // can overwrite what was saved on an earlier visit.
  let ready = false;

  // ---------- small things ----------
  const toastEl = $('#toast'); let toastTimer = 0, toastUndo = null;
  const holdToast = () => clearTimeout(toastTimer);
  const letToastGo = () => { if (toastEl.classList.contains('on')) { clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 2500); } };
  toastEl.addEventListener('pointerenter', holdToast); toastEl.addEventListener('focusin', holdToast);
  toastEl.addEventListener('pointerleave', letToastGo); toastEl.addEventListener('focusout', letToastGo);
  const hideToast = () => { toastEl.classList.remove('on', 'act'); toastUndo = null; };
  // A toast can carry Undo for the step it reports; it stays a little longer then.
  const toast = (msg, undo) => {
    toastUndo = undo || null;
    toastEl.replaceChildren(document.createTextNode(msg));
    if (undo) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = 'Undo';
      b.addEventListener('click', () => { const f = toastUndo; hideToast(); if (f) f(); });
      toastEl.append(b);
    }
    toastEl.classList.toggle('act', !!undo); toastEl.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, undo ? 8000 : 3600);
  };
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
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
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
  // state, note, summary or next step changed since it was last on screen. The first visit marks nothing: it is where
  // looking starts, so everything it knows counts as seen. After that an item counts as seen once it has been on
  // screen, and its word stays until the page is opened again. A card that has an answer is never new: the reviewer saw
  // it, here or elsewhere. Where the page can't keep anything, every visit is a first one and nothing is marked.
  const SEEN = 'supersteward.seen.' + hash(document.title);
  const seenRec = (() => { try { const v = JSON.parse(device.get(SEEN) || 'null'); return v && typeof v === 'object' && v.c && v.w ? v : null; } catch (e) { return null; } })();
  const firstLook = !seenRec;
  const seenHere = seenRec || { c: {}, w: {} };
  const workSig = x => hash([x.status, x.title, x.note, x.summary, x.next].map(v => String(v ?? '')).join('\u0001'));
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
  const baseline = () => {           // the first visit: everything it knows counts as seen
    if (!firstLook || !device.ok) return;
    DATA.cards.forEach(c => { seenHere.c[c.key] = 1; });
    workItems().forEach(x => { seenHere.w[x.id] = workSig(x); });
    keepSeen();
  };
  const markHtml = (id, word) => (word ? '<span class="new" data-seen="' + esc(id) + '"><span class="vh">, </span>' + word + '<span class="vh"> since you looked</span></span>' : '');
  const cardMark = c => {
    if (firstLook) return '';
    const k = 'c:' + c.key;
    if (!(c.key in seenHere.c) && !words.has(k)) words.set(k, 'New');
    return markHtml(k, words.get(k));
  };
  const workMark = x => {
    if (firstLook) return '';
    const k = 'w:' + x.id, had = seenHere.w[x.id];
    if (had === undefined) words.set(k, 'New');
    else if (had !== workSig(x) && words.get(k) !== 'New') words.set(k, 'Updated');
    return markHtml(k, words.get(k));
  };
  // On screen: most of the word in sight while the page is in front.
  const onScreen = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => {
    if (document.visibilityState !== 'visible') return;
    for (const e of es) {
      if (!e.isIntersecting) continue;
      const id = e.target.dataset.seen; onScreen.unobserve(e.target);
      if (id.startsWith('c:')) seenHere.c[id.slice(2)] = 1;
      else { const x = workItems().find(w => 'w:' + w.id === id); if (x) seenHere.w[x.id] = workSig(x); }
      keepSeen();
    }
  }, { threshold: 0.6 }) : null;
  const watchSeen = root => { if (onScreen) $$('[data-seen]', root).forEach(el => { onScreen.unobserve(el); onScreen.observe(el); }); };
  const unwatchSeen = root => { if (onScreen) $$('[data-seen]', root).forEach(el => onScreen.unobserve(el)); };

  // ---------- where it is in the code ----------
  // Each link opens the file at its line in a new tab; work that isn't pushed has no address yet and says so.
  const codeLink = c => {
    if (!c || typeof c.path !== 'string') return '';
    const at = num(c.line) ? ':' + c.line + (num(c.end) ? '–' + c.end : '') : '', label = c.label ? '<em>' + esc(c.label) + '</em>' : '';
    const body = ICON.file + '<span class="p">' + esc(c.path) + (at ? '<span class="l">' + at + '</span>' : '') + '</span>' + label;
    const url = https(c.url);
    return url ? '<li><a href="' + esc(url) + '" target="_blank" rel="noopener" title="Open in a new tab">' + body + ICON.out + '</a></li>'
      : '<li><span class="local">' + body + (c.local ? '<em>only on this computer</em>' : '') + '</span></li>';
  };
  const codeLinks = list => (Array.isArray(list) && list.length ? '<ul class="code" aria-label="Where this is in the code">' + list.map(codeLink).join('') + '</ul>' : '');

  // ---------- decisions ----------
  const fmtDur = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const noteBlock = (key, opt, value, label) => {
    const wait = !ready && cardKeys.has(key);
    return '<div class="note" data-item="' + esc(key) + '"' + (opt ? ' data-opt="' + esc(opt) + '"' : '') + '>'
      + '<div class="field"><textarea rows="1" placeholder="' + esc(wait ? 'Loading your answers…' : label) + '" aria-label="' + esc(label) + '"' + (wait ? ' readonly' : '') + '>' + esc(value) + '</textarea>'
      + '<div class="tools"><button type="button" class="btn ghost small" data-act="tidy" hidden>' + ICON.wand + 'Improve</button>'
      + '<button type="button" class="btn ghost icon mic" data-act="mic" aria-label="Speak your note" hidden' + (wait ? ' disabled' : '') + '>' + ICON.mic + '</button></div></div>'
      + '<div class="partial" aria-live="polite"></div>'
      + '<div class="note-foot"><span class="why" aria-live="polite"></span><span class="state" aria-live="polite"></span></div>'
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
    + (ready ? '' : ' disabled') + '>' + pickInner(c, on) + '</button>';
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
    const s = get(c.key), on = s.picks.includes(o.id), theirs = !c.choices.length && c.pick === o.id;
    const note = s.notes[o.id] || '';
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
      // One line under it: the option's label, with Claude's mark after it when it's Claude's pick (said in words to a
      // screen reader). Always there, so the tiles of a row keep their rows: picture, caption, actions.
      + '<figcaption class="cap">' + (o.label ? '<span class="label">' + esc(o.label) + '</span>' : '') + (theirs ? ICON.sparkle + '<span class="vh">Claude suggests this</span>' : '') + '</figcaption>'
      + '<div class="tile-foot"><div class="row">' + (picksOnTiles(c) ? pickBtn(c, o, on) : '') + noteBtn(c, o, !!note) + '</div>'
      + '<div class="tile-note"' + (note ? '' : ' hidden') + '>' + noteBlock(c.key, o.id, note, 'Your note on ' + (o.label || 'this')) + '</div></div>'
      + '</figure>';
  };
  // "None of these" and "Decide later": quiet text actions under Claude's pick, beside the note, so Claude's view is read
  // before everything is turned down. Each comes with Undo.
  // Each is its glyph and its words; pressed, it sits on a quiet fill and its glyph fills (a disc with the mark cut out),
  // so pressed never rests on a fill alone.
  const VERDICT = { none: 'None of these', later: 'Decide later' };
  const verdictBtn = (v, s) => '<button type="button" class="btn ghost small quiet" data-act="verdict" data-v="' + v + '" aria-pressed="' + (s.verdict === v) + '"' + (ready ? '' : ' disabled') + '>' + gl(s.verdict === v ? v + '-on' : v) + '<span>' + VERDICT[v] + '</span></button>';
  const pickable = c => c.mode !== 'none' && (c.options.length > 0 || c.choices.length > 0);
  const REVERSIBLE = { easy: 'Easy to change later', hard: 'Hard to undo' };
  const choiceBtn = (c, x, on) => '<button type="button" class="btn" data-act="choose" data-choice="' + esc(x.id) + '"' + (c.mode === 'none' ? '' : ' role="' + pickRole(c) + '" aria-checked="' + on + '"' + stop(c, x.id))
    + (c.mode === 'none' || !ready ? ' disabled' : '') + '>' + (c.mode === 'none' ? '' : gl(pickMark(c, on))) + esc(x.label) + '</button>';
  // Where a card stands, as its glyph shows it: open, answered, sent, settled, or left for later.
  const cardState = c => {
    const s = get(c.key); if (s.verdict === 'later') return 'later';
    const t = statusOf(c, s); return t === 'Settled' ? 'settled' : t.startsWith('Sent') ? 'sent' : t === 'Answered' ? 'answered' : 'open';
  };
  const card = c => {
    const s = get(c.key), k = esc(c.key), st = cardState(c);
    const pickLabel = c.pick ? ((c.choices.find(x => x.id === c.pick) || c.options.find(x => x.id === c.pick) || {}).label || '') : '';
    // How easy the decision is to change later, and what Claude's pick rests on: each an icon and its words.
    const meta = [REVERSIBLE[c.reversible] ? '<span class="meta-i">' + ic(c.reversible === 'hard' ? 'lock' : 'undo') + '<span>' + esc(REVERSIBLE[c.reversible]) + '</span></span>' : '',
      c.evidence ? '<span class="meta-i">' + ic('flask') + '<span>' + mdLine(c.evidence) + '</span></span>' : ''].filter(Boolean);
    const tilesPick = picksOnTiles(c), metaHtml = meta.length ? '<p class="claude-meta">' + meta.join('') + '</p>' : '';
    return '<article class="dec" id="item-' + k + '" data-item="' + k + '" data-state="' + st + '">'
      // Folded once answered: the decision, the answer and where it stands on one row; opening it shows the card again.
      + '<h2 class="fold" hidden><button type="button" data-act="unfold" aria-expanded="false" aria-controls="body-' + k + '">' + gl(st) + '<span class="fold-l"><span class="fold-t">' + esc(c.title) + '</span><span class="fold-a"></span></span><span class="fold-s"></span>' + ICON.chev + '</button></h2>'
      + '<div class="dec-body" id="body-' + k + '">'
      + '<h2 class="title" tabindex="-1">' + gl(st) + '<span class="tt"><span id="t-' + k + '">' + esc(c.title) + '</span>' + cardMark(c) + '</span></h2>'
      // `from` quotes the reviewer: their words exactly as written, never formatted.
      + (c.from ? '<p class="from">' + ic('note') + '<span>' + esc(c.from) + '</span></p>' : '')
      + (c.line ? '<div class="line md">' + md(c.line) + '</div>' : '') + (c.live ? '<p class="live-note">' + mdLine(c.live) + '</p>' : '')
      + (c.options.length ? '<div class="opts' + (c.options.every(o => o.type === 'text') ? ' text' : '') + '"' + (tilesPick ? groupAttrs(c) : '') + '>' + c.options.map(o => tile(c, o)).join('') + '</div>' : '')
      + (c.choices.length ? '<div class="choices"' + (c.mode === 'none' ? '' : groupAttrs(c)) + '>' + c.choices.map(x => choiceBtn(c, x, s.picks.includes(x.id))).join('') + '</div>' : '')
      // Claude's suggestion: its own quiet box (never picked for the reviewer): the pick, why in Claude's message type, and
      // under it how easy it is to change and what it rests on (on a line of their own when there's no pick).
      + (c.pick && c.why ? '<div class="claude"><p class="suggest">' + ICON.sparkle + '<span>Claude suggests <b>' + esc(pickLabel || c.pick) + '</b></span></p><div class="why md">' + md(sentence(c.why)) + '</div>' + metaHtml + '</div>' : metaHtml)
      + (pickable(c) ? '<div class="verdicts">' + verdictBtn('none', s) + verdictBtn('later', s) + '</div>' : '')
      + noteBlock(c.key, null, s.note, c.mode === 'none' ? 'Anything to change?' : 'Add a note')
      + details('c:' + c.key, codeLinks(c.code))
      + '</div></article>';
  };
  const views = { review: $('#view-review'), work: $('#view-work'), insights: $('#view-insights') };
  const renderItems = () => {
    unwatchSeen(views.review);
    views.review.innerHTML = DATA.cards.length ? DATA.cards.map(card).join('') : '<p class="empty">No decisions waiting. New ones appear here.</p>';
    $$('#view-review .new').forEach(m => { m.hidden = true; });       // shown once the saved answers say the card has none
    watchSeen(views.review);
    growAll($$('#view-review .note textarea'));
    syncAllTools();
    watchVideos(); renderBar(); renderSummary();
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
  const hasNote = s => !!s.note.trim() || Object.values(s.notes).some(t => String(t).trim());
  const noteSig = s => Object.entries(s.notes).filter(([, t]) => String(t).trim()).map(([k, t]) => k + '\u0000' + t).sort().join('\u0001');
  // The same answer: picks, verdict and notes (an improved note's words behind it come with its text), and, for
  // sameAnswer, when it was sent.
  const sameWords = (a, b) => sameSet(a.picks, b.picks) && (a.verdict || '') === (b.verdict || '') && a.note === b.note && noteSig(a) === noteSig(b);
  const sameAnswer = (a, b) => sameWords(a, b) && (a.sentAt || 0) === (b.sentAt || 0);
  // The reviewer's own words behind a note: what they wrote before its last rewrite, and any words added after it.
  const ownWords = (note, raw, tidied) => {
    if (!raw) return note;
    if (tidied && note.startsWith(tidied)) { const added = note.slice(tidied.length).trim(); return added ? raw.trimEnd() + ' ' + added : raw; }
    return raw;
  };
  const join = (x, y) => String(x).replace(/\s*$/, '\n') + y;
  // The lines of `added` that `to` doesn't hold already: a line both sides have (each took it from the same save in a
  // third tab) is kept once.
  const newLines = (added, to) => { const have = new Set(String(to).split('\n').map(l => l.trim()).filter(Boolean)); return String(added).split('\n').filter(l => !have.has(l.trim())).join('\n').trim(); };
  // Two notes written apart become one, the saved words first. When either was improved, the words behind both are kept
  // together, and the joined note counts as the last rewrite.
  const joinNotes = (x, y) => {
    const more = newLines(y.note, x.note), spoken = [...new Set([...x.spoken, ...y.spoken])];
    if (!more) return { ...x, spoken };
    const note = join(x.note, more);
    if (!x.raw && !y.raw) return { note, raw: '', tidied: '', spoken };
    const xw = ownWords(x.note, x.raw, x.tidied), yw = newLines(ownWords(y.note, y.raw, y.tidied), xw);
    return { note, raw: yw ? join(xw, yw) : xw, tidied: note, spoken };
  };
  // A note with words added at its end (by the other side), keeping the words behind it.
  const extend = (x, added, from) => {
    added = newLines(added, x.note); if (!added) return x;
    const note = join(x.note, added), spoken = [...new Set([...x.spoken, ...from.spoken])];
    if (!x.raw) return { note, raw: '', tidied: '', spoken };
    return { note, raw: join(ownWords(x.note, x.raw, x.tidied), added), tidied: note, spoken };
  };
  // A note both sides changed: no words are lost. When one side only added words at the end of the note both started
  // from, those words follow the other side's note; otherwise the two notes are joined, the saved one first.
  const mergeNote = (n0, mine, theirs) => {
    if (!theirs.note.trim()) return mine;
    if (!mine.note.trim()) return theirs;
    if (norm(mine.note) === norm(theirs.note)) return { ...mine, spoken: [...new Set([...mine.spoken, ...theirs.spoken])] };
    if (n0.note.trim()) {
      if (theirs.note.startsWith(n0.note)) return extend(mine, theirs.note.slice(n0.note.length), theirs);
      if (mine.note.startsWith(n0.note)) return extend(theirs, mine.note.slice(n0.note.length), mine);
    }
    return joinNotes(theirs, mine);
  };
  // What this visit and the db each changed since the version both started from (`was`): a field only one side changed
  // takes that side's; a note both changed keeps both sets of words; picks both changed join on a "many" card, and on a
  // "one" card the answer changed last wins. Returns the joined answers, and whether notes were joined.
  const merge3 = (key, was, mine, theirs) => {
    const c = itemsById.get(key), out = copy(mine);
    let joined = false;
    const ans = s => ({ picks: s.picks, verdict: s.verdict || '' }), eqA = (a, b) => sameSet(a.picks, b.picks) && a.verdict === b.verdict;
    const A0 = ans(was), A1 = ans(mine), A2 = ans(theirs);
    if (eqA(A1, A0)) { out.picks = [...A2.picks]; out.verdict = A2.verdict; }
    else if (!eqA(A2, A0) && !eqA(A1, A2)) {
      if (c && c.mode === 'many' && !A1.verdict && !A2.verdict) {
        out.picks = [...new Set([...A1.picks, ...A2.picks])].filter(x => (A1.picks.includes(x) && A2.picks.includes(x)) || !A0.picks.includes(x));
      } else if ((theirs.updatedAt || 0) > (mine.updatedAt || 0)) { out.picks = [...A2.picks]; out.verdict = A2.verdict; }
    }
    const pick3 = (n0, n1, n2) => {
      if (n1.note === n2.note) return { ...n1, raw: n1.raw || n2.raw, tidied: n1.tidied || n2.tidied, spoken: [...new Set([...n1.spoken, ...n2.spoken])] };
      if (n1.note === n0.note) return n2;
      if (n2.note === n0.note) return n1;
      joined = true; return mergeNote(n0, n1, n2);
    };
    const main = s => ({ note: s.note, raw: s.rawNote, tidied: s.tidied, spoken: s.spokenNote });
    const m = pick3(main(was), main(mine), main(theirs));
    out.note = m.note; out.rawNote = m.raw; out.tidied = m.tidied; out.spokenNote = m.spoken;
    const of = (s, o) => ({ note: s.notes[o] || '', raw: s.rawNotes[o] || '', tidied: s.tidiedNotes[o] || '', spoken: s.spokenNotes[o] || [] });
    for (const o of new Set([...Object.keys(mine.notes), ...Object.keys(theirs.notes), ...Object.keys(was.notes)])) {
      const n = pick3(of(was, o), of(mine, o), of(theirs, o));
      const put = (obj, v) => (v && (!Array.isArray(v) || v.length) ? { ...obj, [o]: v } : omit(obj, o));
      out.notes = put(out.notes, n.note.trim() ? n.note : ''); out.rawNotes = put(out.rawNotes, n.raw);
      out.tidiedNotes = put(out.tidiedNotes, n.tidied); out.spokenNotes = put(out.spokenNotes, n.spoken);
    }
    out.sentAt = Math.max(mine.sentAt || 0, theirs.sentAt || 0);
    out.updatedAt = Math.max(mine.updatedAt || 0, theirs.updatedAt || 0);
    // A change one side made and hasn't sent stays ready to send, even when the other side sent later: that send didn't
    // carry it (the other tab's Send read the answers before this change was saved).
    const unsent = s => !sameWords(s, was) && (s.updatedAt || 0) > (s.sentAt || 0);
    if (unsent(mine) || unsent(theirs)) out.updatedAt = Math.max(out.updatedAt, out.sentAt + 1);
    return { state: out, joined };
  };
  // The record as saved: the reviewer's own words behind an improved note, the last rewrite (so a reload knows it) and
  // dictated phrases go only with notes that still hold words; an emptied note keeps them on this visit alone, for undo.
  const bodyOf = (key, s) => {
    const c = itemsById.get(key);
    const body = { round: ROUND.id, card: c.id, picks: s.picks, notes: s.notes, note: s.note, updatedAt: s.updatedAt, sentAt: s.sentAt || 0 };
    if (s.verdict) body.verdict = s.verdict;
    if (s.note.trim()) {
      const r = rawFor(s.note, s.rawNote, s.tidied); if (r) body.rawNote = r;
      if (s.tidied) body.tidied = s.tidied;
      if (s.spokenNote.length) body.spokenNote = s.spokenNote;
    }
    const live = o => Object.fromEntries(Object.entries(o).filter(([k, v]) => (Array.isArray(v) ? v.length : v) && (s.notes[k] || '').trim()));
    const rawNotes = Object.fromEntries(Object.entries(live(s.rawNotes)).map(([k, r]) => [k, rawFor(s.notes[k], r, s.tidiedNotes[k])]).filter(([, r]) => r));
    if (Object.keys(rawNotes).length) body.rawNotes = rawNotes;
    const tidiedNotes = live(s.tidiedNotes), spokenNotes = live(s.spokenNotes);
    if (Object.keys(tidiedNotes).length) body.tidiedNotes = tidiedNotes;
    if (Object.keys(spokenNotes).length) body.spokenNotes = spokenNotes;
    return body;
  };
  // A saved answer, read defensively: whatever the db holds, only strings and lists of strings get through (an empty
  // note on an option carries nothing).
  const docState = v => {
    const obj = o => (o && typeof o === 'object' && !Array.isArray(o) ? o : {}), list = a => (Array.isArray(a) ? a.filter(x => typeof x === 'string') : []);
    const strs = o => Object.fromEntries(Object.entries(obj(o)).filter(([, t]) => typeof t === 'string' && t.trim()));
    const lists = o => Object.fromEntries(Object.entries(obj(o)).map(([k, a]) => [k, list(a)]).filter(([, a]) => a.length));
    const str = t => (typeof t === 'string' ? t : '');
    const counts = o => Object.fromEntries(Object.entries(obj(o)).filter(([, n]) => typeof n === 'number' && isFinite(n) && n > 0));
    return { ...blank(), picks: list(v.picks), verdict: v.verdict === 'none' || v.verdict === 'later' ? v.verdict : '', notes: strs(v.notes), note: str(v.note),
      rawNotes: strs(v.rawNotes), rawNote: str(v.rawNote), spokenNotes: lists(v.spokenNotes), spokenNote: list(v.spokenNote), tidied: str(v.tidied),
      tidiedNotes: strs(v.tidiedNotes), updatedAt: +v.updatedAt || 0, sentAt: +v.sentAt || 0, rev: +v.rev || 0, writes: counts(v.writes) };
  };
  // A record older than what this visit knows: a lower rev, holding no save this visit hasn't seen (a stale copy of the
  // record, from a read that lags). A lower rev that holds a save this visit hasn't seen is news: a save made elsewhere
  // from an older copy.
  const fresher = (t, b) => Object.entries(t.writes || {}).some(([id, n]) => n > ((b.writes || {})[id] || 0));
  const stale = (key, theirs) => key in known && (theirs.rev || 0) < (base[key].rev || 0) && !fresher(theirs, base[key]);
  // This visit's last save of the card isn't in the record as read: a save made elsewhere at the same moment replaced it.
  const replaced = (key, theirs) => (wrote[key] || 0) > ((theirs.writes || {})[ME] || 0);
  // Record t holds record r: every save r holds, t holds too (or a later save of the same visit, which carries it).
  const holds = (t, r) => Object.entries(r.writes || {}).every(([id, n]) => n <= ((t.writes || {})[id] || 0));
  // A card's record, as read, joined with this visit's answer. A stale copy is no news (`older`). A record that lost
  // this visit's last save is joined from the newest record this visit read or wrote that it still holds (what both
  // sides started from), so the changes of both stay; the joined answer is then saved again. Otherwise it's joined from
  // what this visit last read or wrote.
  const joinRead = (key, read) => {
    const older = stale(key, read), theirs = older ? base[key] : read, lost = !older && replaced(key, theirs);
    const was = lost ? [...(saw[key] || [])].reverse().find(x => holds(theirs, x)) || blank() : key in known ? base[key] : blank();
    const r = merge3(key, was, get(key), theirs);
    if (lost) wrote[key] = (theirs.writes || {})[ME] || 0;       // its words are in the joined answer now, which saves next
    return { r, theirs, older, lost };
  };
  // Saves a card's answer as joined from `from` (the record as read, or as this visit last knew it): the record counts
  // up its rev, and counts this save under this visit's id beside every other visit's count from `from`.
  const put = (key, s, from) => {
    const n = ++saves, body = { ...bodyOf(key, s), rev: Math.max(from.rev || 0, key in known ? base[key].rev || 0 : 0) + 1, by: ME, writes: { ...(from.writes || {}), [ME]: n } };
    return store.saveAnswer(key, body).then(() => { if (n > (wrote[key] || 0)) { wrote[key] = n; setBase(key, docState(body), ++clock); } });
  };
  const timers = {}, writing = {}, again = {}, retry = {}, checks = {};
  const setState = (key, text) => $$('.note[data-item="' + CSS.escape(key) + '"] .state').forEach(el => { el.textContent = text; });
  const save = key => {
    get(key).updatedAt = Date.now();
    clearTimeout(timers[key]); timers[key] = setTimeout(() => { timers[key] = 0; flush(key); }, 700);
    safely(renderBar); safely(renderSummary); safely(() => syncFold(key));
  };
  const joinedToast = () => toast('Answers you saved elsewhere arrived. What you wrote here is kept with them.');
  const failed = (key, e) => {
    const denied = e && e.code === 'invalid_argument';
    if (denied) { canWrite = false; syncAllTools(); }
    setState(key, denied ? 'Only people who can edit this page can save.' : 'Couldn’t save. Trying again…');
    if (!denied) { clearTimeout(retry[key]); retry[key] = setTimeout(() => flush(key), 3000); }
  };
  // A save made at the same moment as one in another tab can be replaced by it: a moment after saving, the card is read
  // once more, so a replaced save is found and joined again while the page is still open.
  const checkLater = key => { clearTimeout(checks[key]); checks[key] = setTimeout(() => { checks[key] = 0; if (!timers[key] && !writing[key]) flush(key); }, 2000); };
  // Each save reads the card's saved answer first and joins it, field by field, with what this visit changed, so a save
  // keeps what another tab or device saved before it; a save of this visit that another replaced is joined again (see
  // joinRead). One write at a time per card.
  const flush = async key => {
    if (!linked) { setState(key, loaded ? 'Not saved: open this page signed in to Claude to keep your answers.' : 'Saving when the page connects…'); return; }
    if (writing[key]) { again[key] = true; return; }
    writing[key] = true; clearTimeout(retry[key]); retry[key] = 0; clearTimeout(checks[key]);
    try {
      const tick = ++clock;
      let read;
      try { const d = await within(store.answer(key), 8000); read = d ? docState(d) : blank(); }
      catch (e) { again[key] = false; setState(key, 'Saving once your earlier answers load…'); retry[key] = setTimeout(() => flush(key), 3000); return; }
      const { r, theirs } = joinRead(key, read);
      setBase(key, theirs, tick);
      if (!sameAnswer(r.state, get(key)) || r.state.updatedAt !== get(key).updatedAt) { state[key] = r.state; safely(() => showCard(key)); safely(renderBar); safely(renderSummary); if (r.joined) joinedToast(); }
      if (sameAnswer(r.state, theirs)) { setState(key, 'Saved'); return; }
      setState(key, 'Saving…');
      try { await put(key, r.state, theirs); setState(key, 'Saved'); checkLater(key); }
      catch (e) { failed(key, e); }
    } finally {
      writing[key] = false;
      if (again[key]) { again[key] = false; flush(key); }
    }
  };
  // Leaving the page, or hiding it (on a phone that can be the last moment the page runs): answers still waiting to
  // save are written at once, from what this visit last read plus its own changes, without reading first, since a read
  // may never come back. If another tab saved the card meanwhile, that tab's save is the one replaced, and it joins the
  // two again when it next reads the card. A card never read here waits for the usual save, so it can't replace what
  // was saved on an earlier visit.
  const saveNow = () => {
    for (const key of cardKeys) {
      if (!timers[key] && !writing[key] && !retry[key]) continue;
      if (timers[key]) { clearTimeout(timers[key]); timers[key] = 0; if (!(key in known) || !linked || !canWrite) { flush(key); continue; } }
      if (!(key in known) || !linked || !canWrite) continue;
      clearTimeout(retry[key]); retry[key] = 0;
      put(key, get(key), base[key]).then(() => { setState(key, 'Saved'); checkLater(key); }, e => failed(key, e));
    }
  };
  // Reads every saved answer of this round and joins each with this visit's (a card being written, or read more
  // recently on its own, keeps what it has). Returns the cards that changed here, any joined notes, and the cards
  // whose answers here aren't saved yet.
  const loadAnswers = async () => {
    const tick = ++clock;
    const saved = new Map((await store.roundAnswers(ROUND.id)).filter(d => cardKeys.has(d.id)).map(d => [d.id, docState(d.data)]));
    const out = { changed: [], joined: false, unsaved: [] };
    for (const key of cardKeys) {
      if ((known[key] || 0) > tick || writing[key]) continue;
      const { r, theirs, older } = joinRead(key, saved.get(key) || blank());
      if (older) continue;
      setBase(key, theirs, tick);
      if (!sameAnswer(r.state, get(key)) || r.state.updatedAt !== get(key).updatedAt) { state[key] = r.state; out.changed.push(key); }
      if (r.joined) out.joined = true;
      if (!sameAnswer(r.state, theirs)) out.unsaved.push(key);
    }
    return out;
  };
  const afterLoad = (r, first) => {
    r.changed.forEach(showCard); renderBar(); renderSummary(); syncViewer();
    if (r.joined) joinedToast();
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
    if (act === 'tidy-keep') return closeTidy(b.closest('.note'));
    if (act === 'unfold') return unfold(b.closest('.dec'));
    if (act === 'verdict') return setVerdict(key, b.dataset.v);
    if (act === 'done-toggle') { doneOpen = !doneOpen; return renderWork(); }
    if (act === 'work-open') {
      const id = b.closest('.w').dataset.id; openWork.add(id); renderWork();
      const row = $('#view-work .w[data-id="' + CSS.escape(id) + '"] .w-title'); if (row) { row.tabIndex = -1; row.focus({ preventScroll: true }); }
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
  const showAnswer = key => {
    const c = itemsById.get(key), s = get(key), el = document.getElementById('item-' + key); if (!c || !el) return;
    $$('[data-act="choose"]', el).forEach(x => { x.disabled = !ready || c.mode === 'none'; if (x.hasAttribute('role')) { const on = s.picks.includes(x.dataset.choice); x.setAttribute('aria-checked', on); setGlyph($('.g', x), pickMark(c, on)); } });
    $$('.tile', el).forEach(t => {
      const on = s.picks.includes(t.dataset.opt); t.toggleAttribute('data-picked', on);
      const pb = $('[data-act="pick"]', t), o = c.options.find(x => x.id === t.dataset.opt);
      if (pb && o) { pb.disabled = !ready; pb.setAttribute('aria-checked', on); setGlyph($('.g', pb), pickMark(c, on)); pb.lastElementChild.textContent = on ? 'Picked' : 'Pick'; }
    });
    $$('[role="radiogroup"]', el).forEach(g => rove(g));
    $$('[data-act="verdict"]', el).forEach(x => { const on = s.verdict === x.dataset.v; x.disabled = !ready; x.setAttribute('aria-pressed', on); setGlyph($('.g', x), on ? x.dataset.v + '-on' : x.dataset.v); });
    // New: only once the saved answers say the card has none (an answer means the reviewer has seen it, here or elsewhere).
    const nm = $('.dec-body > h2.title .new', el);
    if (nm) { const hide = !ready || settled(c); if (hide && ready && !(c.key in seenHere.c)) { seenHere.c[c.key] = 1; keepSeen(); } nm.hidden = hide; }
    // A folded card whose answer was taken back (Undo, or another tab) opens whole again: never a blank folded row.
    if (el.hasAttribute('data-folded') && !settled(c)) keepPlace(() => setFold(el, false));
    syncFold(key); syncViewer();
  };
  // The picks a None of these or Decide later cleared, per card, while it stands: turning it off gives them back.
  const held = {};
  const pick = (key, opt) => {
    const c = itemsById.get(key), s = get(key); if (!c || !cardKeys.has(key) || c.mode === 'none' || !ready) return;
    if (s.picks.includes(opt)) s.picks = s.picks.filter(x => x !== opt);
    else s.picks = c.mode === 'one' ? [opt] : [...s.picks, opt];
    s.verdict = ''; delete held[key];
    showAnswer(key); save(key);
  };
  // None of these, or Decide later: either one stands in for the picks. Pressing it again, or Undo, takes it back, and
  // the picks it cleared come back with it.
  const setVerdict = (key, v) => {
    const c = itemsById.get(key), s = get(key); if (!c || !pickable(c) || !ready || !VERDICT[v]) return;
    const was = { picks: [...s.picks], verdict: s.verdict, held: held[key] };
    if (s.verdict === v) { s.verdict = ''; s.picks = held[key] || []; delete held[key]; }
    else { if (!s.verdict) held[key] = [...s.picks]; s.verdict = v; s.picks = []; }
    showAnswer(key); save(key);
    // Undo takes it back only while it still stands: a pick made since is the reviewer's newer answer, and stays. A card
    // that folded meanwhile opens again, showing what Undo gave back.
    if (s.verdict) toast(v === 'none' ? 'Marked “None of these”.' : 'Left for later.', () => {
      const t = get(key); if (t.verdict !== v) return;
      t.picks = was.picks; t.verdict = was.verdict; if (was.held) held[key] = was.held; else delete held[key];
      const el = document.getElementById('item-' + key); if (el && el.hasAttribute('data-folded')) keepPlace(() => setFold(el, false));
      showAnswer(key); save(key);
    });
  };
  document.addEventListener('input', ev => {
    const ta = ev.target.closest('.note textarea'); if (!ta) return;
    const box = ta.closest('.note'), key = box.dataset.item, opt = box.dataset.opt, empty = !ta.value.trim();
    grow(ta);
    const run = runs.get(box);
    if (run && ta.value.trim() !== run.from) closeTidy(box);       // the rewrite was of other words
    else if (!run) { const p = $('.tidy', box); if (p && !p.hidden) { p.hidden = true; p.innerHTML = ''; } }
    syncTools(box);
    // The words behind an improved note (raw, tidied) are settled when the reviewer improves it again, never by
    // typing, so an undo brings a note back whole; they're saved and sent only while the note still holds its
    // rewrite's words.
    if (!cardKeys.has(key)) return;
    const s = get(key);
    if (opt) { if (empty) { s.notes = omit(s.notes, opt); s.spokenNotes = omit(s.spokenNotes, opt); } else s.notes = { ...s.notes, [opt]: ta.value }; }
    else { s.note = ta.value; if (empty) s.spokenNote = []; }
    save(key);
  });

  // ---------- answered cards fold to one row ----------
  const settled = c => { const s = get(c.key); return s.picks.length > 0 || !!s.verdict || hasNote(s); };
  const firstWords = (t, n = 10) => { const w = String(t).trim().split(/\s+/); return w.slice(0, n).join(' ') + (w.length > n ? '…' : ''); };
  const answerText = (c, s) => {
    const lab = o => (c.choices.find(x => x.id === o) || c.options.find(x => x.id === o) || {}).label || o;
    const what = s.verdict === 'none' ? 'None of these' : s.verdict === 'later' ? 'Later' : s.picks.map(lab).join(', ');
    const note = s.note.trim() || c.options.map(o => String(s.notes[o.id] || '').trim()).find(Boolean) || '';
    return [what, note ? '“' + firstWords(note) + '”' : ''].filter(Boolean).join(' · ');
  };
  // Where an answer stands, on its folded row: Answered (saved, not sent yet), Sent 08:14 (Claude has it; the local
  // time of the send), Settled (Claude replied to or resolved that send). Settled comes only from the record Claude
  // writes (progress "settled": the send it answered, per card), never from silence, and never for Decide later, which
  // Claude doesn't act on; an answer changed after it was sent is Answered again until the next send.
  const settledSend = c => { const m = progressRec.settled; return (m && typeof m === 'object' && num(m[c.id])) || 0; };
  const statusOf = (c, s) => {
    if (s.sentAt > 0 && !isNew(s)) return s.verdict !== 'later' && settledSend(c) >= s.sentAt ? 'Settled' : 'Sent ' + sentWhen(s.sentAt);
    return answered(c) ? 'Answered' : '';
  };
  const syncFold = key => {
    const c = itemsById.get(key), el = document.getElementById('item-' + key); if (!c || !el) return;
    const s = get(key), fa = $('.fold-a', el), fs = $('.fold-s', el), st = cardState(c);
    if (fa) fa.textContent = answerText(c, s);
    if (fs) { const t = statusOf(c, s); if (t === 'Answered') fs.innerHTML = '<span class="vh">Answered</span>'; else fs.textContent = t; }
    if (el.dataset.state !== st) { el.dataset.state = st; $$('.fold button > .g, .dec-body > h2.title > .g', el).forEach(g => setGlyph(g, st)); }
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
      if (!c || el.dataset.item === activeKey || el.hasAttribute('data-folded') || !settled(c) || busyIn(el)) continue;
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
  // One fixed instruction; the rewrite shows under the field and replaces the note only on "Use this", which keeps
  // the words before it beside it (rawNote, or rawNotes[option]) in the same db doc.
  const TIDY = 'Rewrite the note below into clear, specific, polite feedback for the person building this. '
    + 'Keep every request and every question. Invent nothing. Keep the names of screens, features and options exactly as written. '
    + 'Keep the tone of preference, such as “I like” and “I don’t like”. Write in the first person, as the note’s author. '
    + 'Output only the rewritten note, with no preamble and no quotation marks.';
  const NEVER = ['sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'];
  const runs = new Map();
  const lastTidy = box => { const id = box.dataset.item, opt = box.dataset.opt; if (!cardKeys.has(id)) return ''; const s = get(id); return (opt ? s.tidiedNotes[opt] : s.tidied) || ''; };
  const setLastTidy = (box, text) => {
    const id = box.dataset.item, opt = box.dataset.opt; if (!cardKeys.has(id)) return;
    const s = get(id);
    if (opt) s.tidiedNotes = text ? { ...s.tidiedNotes, [opt]: text } : omit(s.tidiedNotes, opt); else s.tidied = text;
  };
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
      t.hidden = !(sampleState === 'on' || (sampleState === 'declined' && fixable())) || runs.has(box) || wait || words < 3;
      dim(t, sampleState !== 'on');
    }
    const m = $('[data-act="mic"]', box);
    if (m) {
      m.hidden = !(dictState === 'on' || ((dictState === 'browser' || dictState === 'off') && fixable()));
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
  };
  const explain = b => {
    const box = b.closest('.note'), what = b.dataset.act === 'mic' ? 'mic' : 'tidy', why = WHY[what === 'mic' ? dictState : sampleState];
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
    if (!sample || sampleState !== 'on' || runs.has(box)) return;
    const ta = $('textarea', box), panel = $('.tidy', box), note = ta.value.trim(); if (!note) return;
    const run = { ctl: new AbortController(), text: '', done: false, from: note }; runs.set(box, run);
    panel.hidden = false;
    panel.innerHTML = '<p class="tidy-text is-wait" aria-live="polite">Improving…</p><div class="row"><button type="button" class="btn small primary" data-act="tidy-use" disabled>Use this</button><button type="button" class="btn ghost small" data-act="tidy-keep">Keep mine</button></div>';
    syncTools(box);
    const out = $('.tidy-text', panel), ctx = about(box);
    try {
      const { text } = await sample(TIDY + (ctx ? '\n\nThe note is about “' + ctx + '”. Use that only to understand the note; add nothing from it.' : '') + '\n\nThe note:\n<<<\n' + note + '\n>>>', {
        modelTier: 'quick', signal: run.ctl.signal,
        onText: ({ text }) => { out.classList.remove('is-wait'); out.textContent = text; },
      });
      run.text = String(text || '').trim(); run.done = true;
      out.classList.remove('is-wait'); out.textContent = run.text;
      $('[data-act="tidy-use"]', panel).disabled = !run.text;
    } catch (e) {
      if (runs.get(box) !== run) return;          // closed with Keep mine
      runs.delete(box);
      const code = e && e.code;
      if (code === 'cancelled') { panel.hidden = true; panel.innerHTML = ''; }
      else if (code === 'not_granted') {          // the reviewer said no to Claude here: dimmed, and says how to undo that
        sampleState = 'declined'; panel.hidden = true; panel.innerHTML = ''; syncAllTools();
        const b = $('[data-act="tidy"]', box); if (b) explain(b);
      } else {
        if (NEVER.includes(code)) { sampleState = 'none'; syncAllTools(); }
        const msg = NEVER.includes(code) ? 'Improving isn’t available here. Your note is unchanged.' : code === 'rate_limited' ? 'Too many requests just now. Try again in a minute.'
          : code === 'refused' ? 'Claude couldn’t rewrite this one. Your note is unchanged.' : code === 'session_expired' ? 'Sign in to Claude again to improve notes.' : 'Couldn’t improve it just now. Your note is unchanged.';
        panel.innerHTML = '<p class="tidy-msg">' + esc(msg) + '</p>';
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
  const useTidy = box => {
    const run = runs.get(box); if (!run || !run.done || !run.text) return;
    const ta = $('textarea', box), before = ta.value, id = box.dataset.item, opt = box.dataset.opt;
    // The reviewer's own words behind the note survive any number of rewrites, reloads included: their first words
    // stay, and words they add after a rewrite join them.
    const last = lastTidy(box), after = before.slice(last.length);
    const theirs = prev => {
      if (!prev) return before;                                            // the first rewrite: the field is all theirs
      if (!last || before === last) return prev;                           // improving the rewrite again (or one saved before this was kept)
      if (before.startsWith(last) && (/^\s/.test(after) || /[^\p{L}\p{N}]$/u.test(last))) {   // whole words added after it
        const added = after.trim(); return added ? prev.trimEnd() + ' ' + added : prev;
      }
      // Rewritten in their own words: under a third of the rewrite's words left, and most of the field's words new.
      if (overlap(before, last) < 0.3 && overlap(last, before) < 0.5) return before;
      return prev;                                                         // edited inside the rewrite: their first words stay
    };
    if (cardKeys.has(id)) {
      const s = get(id);
      if (opt) s.rawNotes = { ...s.rawNotes, [opt]: theirs(s.rawNotes[opt]) };
      else s.rawNote = theirs(s.rawNote);
    }
    ta.value = run.text; setLastTidy(box, run.text);
    closeTidy(box);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus({ preventScroll: true });
  };

  // ---------- voice ----------
  let micBtn = null, micTa = null, busy = false;
  const micState = st => { busy = st !== 'idle'; if (micBtn) micBtn.dataset.state = st; $$('[data-act="mic"]').forEach(b => { if (b !== micBtn && dictState === 'on') b.disabled = busy; }); };
  // Every settled phrase is kept as transcribed, beside the note it went into.
  const addSpoken = (box, text) => {
    const key = box.dataset.item, opt = box.dataset.opt; if (!cardKeys.has(key)) return;
    const s = get(key);
    if (opt) s.spokenNotes = { ...s.spokenNotes, [opt]: [...(s.spokenNotes[opt] || []), text] };
    else s.spokenNote = [...s.spokenNote, text];
  };
  const mic = b => {
    if (!dict || (!ready && cardKeys.has(b.closest('.note')?.dataset.item))) return;
    if (micBtn === b && busy) { dict.stop().catch(() => {}); return; }
    if (busy) return;
    micBtn = b; micTa = $('textarea', b.closest('.note')); micState('starting');
    dict.start().catch(e => {
      const code = e && e.code;
      if (code === 'not_granted') { dictState = 'off'; syncAllTools(); explain(b); }        // the reviewer can turn it back on
      else if (code === 'unavailable') { dictState = 'none'; syncAllTools(); toast('Voice isn’t available for this account. Typing still works.'); }
      else if (code === 'no_gesture') toast('Tap the microphone again to start.');
      else if (code !== 'dismissed' && code !== 'stopped') toast('Voice isn’t available right now. Typing still works.');
      micState('idle'); micBtn = null;
    });
  };
  const wireVoice = d => {
    dict = d; dictState = 'on';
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
      addSpoken(box, t);
      micTa.dispatchEvent(new Event('input', { bubbles: true }));
      $('.partial', box).textContent = '';
    });
    syncAllTools();
  };

  // ---------- send to Claude ----------
  // One comment per send (4 KiB at most); longer answers continue as replies in the same thread.
  const bar = $('#sendbar'), barText = $('#sendbar p'), sendBtn = $('#send'), sendLabel = $('#send span');
  let sending = false;               // one send at a time: the button stays off until it finishes
  let resume = null;                 // a send cut short: its thread, the parts still to post, and the cards in it
  const hasContent = s => s.picks.length > 0 || s.verdict === 'none' || hasNote(s);
  const isNew = s => s.updatedAt > (s.sentAt || 0);
  // An answer counts for Send when it's new since the last send: a pick, None of these, a note, or taking back one that
  // was sent. Decide later on its own isn't an answer: it waits in the db and goes along with the next answers sent.
  const pending = () => Object.entries(state).filter(([k, s]) => cardKeys.has(k) && isNew(s) && (hasContent(s) || s.sentAt > 0));
  const outgoing = () => {
    const list = pending(); if (!list.length) return list;
    const later = Object.entries(state).filter(([k, s]) => cardKeys.has(k) && isNew(s) && s.verdict === 'later' && !hasContent(s) && !(s.sentAt > 0));
    return [...list, ...later].sort((a, b) => order.get(a[0]) - order.get(b[0]));
  };
  const renderBar = () => {
    const n = pending().length, count = '<b>' + plural(n, 'answer') + '</b>';
    const why = { no_session: 'Claude isn’t connected to this page right now. They stay here; ask Claude in chat to read them.', writers_only: 'Only editors of this page can send them to Claude. They’re saved here.', off: 'Your answers save here as you go.' };
    // The glyph says where the answers stand: answered and waiting to go, or all sent.
    if (loaded && !linked) { barText.innerHTML = gl('open') + '<span>Open this page signed in to Claude to save and send your answers.</span>'; sendBtn.hidden = true; }
    else if (canSend === 'available') {
      // Short enough to sit on one line beside Send on a phone; Send itself says where they go.
      barText.innerHTML = n ? gl('answered') + '<span>' + count + ' ready.</span>' : gl('sent') + '<span>Everything has been sent.</span>';
      sendBtn.hidden = false; sendBtn.disabled = sending || !n;
    } else {
      barText.innerHTML = gl(n ? 'answered' : 'open') + '<span>' + (n ? count + ' saved. ' : '') + esc(why[canSend] || why.off) + '</span>';
      sendBtn.hidden = true;
    }
    bar.hidden = !!bar.dataset.away || !DATA.cards.length;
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
  const checkSend = async () => { canSend = await toClaude.can(); renderBar(); syncAllTools(); };
  const LIMIT = 3900;                                // bytes per comment; the runtime takes at most 4 KiB
  const enc = new TextEncoder(), size = t => enc.encode(t).length;
  const clean = t => String(t ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, ' ');
  const q = t => '“' + clean(t).trim() + '”';
  const norm = t => clean(t).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();   // words only: case and punctuation don't count
  // The share of b's words that a still holds: low once the reviewer has rewritten an improved note in their own words.
  const overlap = (a, b) => { const A = new Set(norm(a).split(' ')), B = [...new Set(norm(b).split(' '))].filter(Boolean); return B.length ? B.filter(w => A.has(w)).length / B.length : 1; };
  // The words behind a note count while the note still holds its last rewrite's words (or the rewrite isn't known).
  const rawFor = (note, raw, tidied) => (raw && String(note || '').trim() && (!tidied || String(note).startsWith(tidied) || overlap(note, tidied) >= 0.3) ? raw : '');
  const noteLines = (label, text, raw, spoken) => {
    const out = ['  ' + label + q(text)];
    if (raw && norm(raw) && norm(raw) !== norm(text)) out.push('    in your words: ' + q(raw));
    const said = norm(text) + '\n' + norm(raw || '');
    const extra = (spoken || []).filter(t => norm(t) && !said.includes(norm(t)));
    if (extra.length) out.push('    dictated: ' + extra.map(q).join(' '));
    return out;
  };
  const block = (key, s) => {
    const c = itemsById.get(key);
    const lab = o => (c.choices.find(x => x.id === o) || c.options.find(x => x.id === o) || {}).label || o;
    const lines = ['• ' + clean(c.title) + ' [' + c.id + ']'];
    if (s.verdict === 'none') lines.push('  None of these');
    else if (s.verdict === 'later') lines.push('  Decide later');
    else if (s.picks.length) lines.push('  Picked: ' + s.picks.map(o => q(lab(o))).join(', '));
    for (const o of c.options) { const t = s.notes[o.id]; if (t && t.trim()) lines.push(...noteLines('On ' + q(lab(o.id)) + ': ', t, rawFor(t, s.rawNotes[o.id], s.tidiedNotes[o.id]), s.spokenNotes[o.id])); }
    if (s.note.trim()) lines.push(...noteLines((c.mode === 'none' ? 'Note' : 'Also') + ': ', s.note, rawFor(s.note, s.rawNote, s.tidied), s.spokenNote));
    if (lines.length === 1) lines.push('  Cleared: no pick and no note now.');
    return lines.join('\n');
  };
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
  const messages = list => {
    const head = 'Answers from Supersteward, ' + clean(ROUND.title) + ' [' + ROUND.id + ']';
    const room = LIMIT - size(head) - 120;          // room for the part number and the "parts follow" line
    const pieces = [];
    for (const [k, s] of list) {
      const b = block(k, s);
      if (size(b) <= room) { pieces.push({ text: b, key: k, last: true }); continue; }
      const chunks = []; let cur = '';
      for (const line of b.split('\n')) for (const w of cutLine(line, room - 24)) {
        const next = cur ? cur + '\n' + w : w;
        if (size(next) <= room) cur = next; else { chunks.push(cur); cur = '  (continued) ' + w.trimStart(); }
      }
      if (cur) chunks.push(cur);
      chunks.forEach((t, i) => pieces.push({ text: t, key: k, last: i === chunks.length - 1 }));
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
  const failText = code => code === 'rate_limited' ? 'Give it a moment, then send again.'
    : code === 'claude_unavailable' ? 'Claude can’t take it right now. Your answers are saved here.'
    : code === 'thread_limit' ? 'This page holds as many comment threads as it can. Your answers are saved here; tell Claude in chat.'
    : code === 'consent_required' ? 'Sending needs your OK first. Your answers are saved here.'
    : code === 'forbidden' || code === 'not_granted' ? 'Sending isn’t allowed here. Your answers are saved.'
    : 'That didn’t send. Your answers are saved; try again.';
  sendBtn.addEventListener('click', async () => {
    if (sending || !toClaude.on()) return;
    sending = true; sendBtn.disabled = true; sendLabel.textContent = 'Sending…';
    let posted = 0, total = 0, parts = [], threadId = null, keys = [], at = 0, words = {};
    try {
      // Answers saved in another tab or on another device join first. Then what the page holds is what goes: a word
      // typed while it sends waits for the next Send, and a card counts as sent only once every piece of it is posted.
      // A send cut short carries on in its thread from the part that failed, as long as nothing in it has changed;
      // otherwise everything new goes as a fresh send.
      await within(refreshAnswers(), 4000).catch(() => {});     // a read that doesn't answer doesn't hold Send up
      const list = outgoing(); if (!list.length) return;
      const same = !!resume && list.every(([k]) => resume.keys.includes(k)) && resume.keys.every(k => (get(k).updatedAt || 0) <= resume.at);
      if (!same) resume = null;
      at = same ? resume.at : Date.now(); keys = same ? resume.keys : list.map(([k]) => k);
      parts = same ? resume.parts : messages(list); total = same ? resume.total : parts.length; threadId = same ? resume.threadId : null;
      words = same ? resume.words : Object.fromEntries(list.map(([k, s]) => [k, copy(s)]));     // each card's answer as it goes
      // A card whose answer changed while it was sending (words joined from another tab, however long ago they were
      // written) is marked sent and still counts as new: what went is not what it holds now.
      const mark = ks => ks.forEach(k => { const s = get(k); if ((s.sentAt || 0) < at) { s.sentAt = at; if (words[k] && !sameWords(s, words[k])) s.updatedAt = Math.max(s.updatedAt || 0, at + 1); flush(k); } });
      if (!threadId) {
        threadId = await toClaude.start(parts[0].text);
        posted = 1; mark(parts[0].done);
      }
      for (const part of parts.slice(posted)) { await toClaude.reply(threadId, part.text); posted++; mark(part.done); }
      resume = null;
      toast(total > 1 ? 'Sent in ' + total + ' parts. Claude has your answers.' : 'Sent. Claude has your answers.');
    } catch (e) {
      if (threadId && parts.length) {
        resume = { threadId, parts: parts.slice(posted), total, at, keys, words };
        toast('Sent ' + (total - resume.parts.length) + ' of ' + total + ' parts. Tap Send again to send the rest in the same thread; it’s all saved here too.');
      } else toast(failText(e && e.code));
    } finally {
      sending = false; sendLabel.textContent = 'Send to Claude'; renderBar(); renderSummary(); syncFolds(); checkSend();
    }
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
    lbPick.hidden = c.mode === 'none' || c.choices.length > 0;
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
    if (!cur) return; const { id, opt } = cur;
    if (!ready) { closeViewer(); toast('One moment: your saved answers are still loading.'); return; }
    // On a film, the note starts with the moment it was paused at, so Claude can step to that exact frame.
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
  // A chip: an icon and a few words, tinted by what they mean (good, warn, bad, info, merged), or plain.
  const chip = (icon, html, tone, cls) => '<span class="chip' + (cls ? ' ' + cls : '') + '"' + (tone ? ' data-tone="' + tone + '"' : '') + '>' + icon + '<span>' + html + '</span></span>';
  const chipLink = (icon, html, tone, url, cls) => (url ? '<a class="chip' + (cls ? ' ' + cls : '') + '"' + (tone ? ' data-tone="' + tone + '"' : '') + ' href="' + esc(url) + '" target="_blank" rel="noopener">' + icon + '<span>' + html + '</span>' + ICON.out + '</a>' : chip(icon, html, tone, cls));
  // Where a piece of work lives, in a few plain words, as one chip coloured by its state: merged (violet), waiting to
  // merge (green, its pull request's number and link), on GitHub (blue), only on this computer (amber).
  const placeOf = g => {
    if (!g || !(g.branch || g.worktree)) return '';
    const host = g.host || 'the server', pr = g.pr && num(g.pr.number) ? g.pr : null, prUrl = pr ? https(pr.url) : '', n = pr ? ' <span class="num">#' + pr.number + '</span>' : '';
    if ((pr && pr.state === 'MERGED') || g.merged === true) return chipLink(ic('merge'), esc('Merged into ' + (g.base || 'main')) + n, 'merged', prUrl, 'place');
    if (pr && pr.state === 'OPEN') return chipLink(ic('pr'), 'Waiting to merge' + n, 'good', prUrl, 'place');
    if (g.folder === 'gone') return chip(ic('x'), 'Its folder is gone', '', 'place');
    if (g.exists === false) return chip(ic('branch'), 'Branch not found', '', 'place');
    if (!g.pushed && (num(g.ahead) || num(g.dirty))) return chip(ic('laptop'), 'Only on this computer', 'warn', 'place');
    if (g.pushed) return chip(ic('cloud'), esc('On ' + host + (num(g.dirty) ? ', with changes only on this computer' : '')), num(g.dirty) ? 'warn' : 'info', 'place');
    if (g.newCommits === 0) return chip(ic('dashed'), 'No changes yet', '', 'place');
    return '';
  };
  // A pull request closed without merging has a chip of its own: the place says where the branch is.
  const closedPr = g => { const pr = g && g.pr && num(g.pr.number) ? g.pr : null; return pr && pr.state === 'CLOSED' && g.merged !== true ? chipLink(ic('pr-closed'), 'PR <span class="num">#' + pr.number + '</span> closed', 'bad', https(pr.url)) : ''; };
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
      return '<li class="w" data-id="' + esc(x.id) + '" data-status="done" data-folded><button type="button" class="w-fold" data-act="work-open" aria-expanded="false">' + glyph
        + '<span class="w-fold-l"><span class="w-fold-t"><span class="w-title">' + esc(x.title) + '</span>' + mark + '</span><span class="w-when">' + esc('Finished ' + ago(upd)) + notChecked + '</span></span>' + ICON.chev + '</button></li>';
    }
    const meta = [KIND[who.kind] ? '<span>' + ic(KIND_ICON[who.kind]) + esc(KIND[who.kind]) + '</span>' : '', x.model ? '<span>' + ic('cpu') + esc(prettyModel(x.model)) + '</span>' : ''].filter(Boolean);
    const chips = [placeOf(g), closedPr(g)];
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
      const ok = (num(ck.passed) || 0) >= ck.run;
      props.push([ok ? 'check' : 'x', 'Checks', esc(ok ? 'All ' + ck.run + ' checks passed' : (num(ck.passed) || 0) + ' of ' + ck.run + ' checks passed'), ok ? 'good' : 'bad']);
    }
    if (fd && num(fd.found)) props.push(['scan', 'Review', esc(fd.found + ' found, ' + fixed + ' fixed'), open > 0 ? 'warn' : '']);
    if (tok) props.push(['coins', 'Tokens', esc(fmtTok(tok)) + lvHtml(tokLv)]);
    if (ctx !== null && !done) props.push(['memory', 'Memory', esc(Math.round(ctx) + '% full'), ctx >= 90 ? 'bad' : ctx >= 70 ? 'warn' : '']);
    const files = ch && Array.isArray(ch.list) ? ch.list.filter(f => f && typeof f.path === 'string') : [];
    const inner = (props.length ? '<ul class="facts">' + props.map(([i, k, v, t]) => '<li' + (t ? ' data-tone="' + t + '"' : '') + '><span class="k">' + ic(i) + k + '</span><span class="v">' + v + '</span></li>').join('') + '</ul>' : '')
      + codeLinks(x.code)
      + (files.length ? '<details class="files" data-id="' + esc(x.id) + '"' + (openFiles.has(x.id) ? ' open' : '') + '><summary>' + ic('file') + '<span>' + esc(plural(num(ch.files) || files.length, 'file') + ' changed') + '</span>' + ICON.chev + '</summary><ul>'
        + files.map(f => '<li><span class="p">' + (https(f.url) ? '<a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + pathHtml(f.path) + '</a>' : pathHtml(f.path)) + '</span>'
          + '<span class="n">' + addDel(num(f.added), num(f.removed)) + '</span></li>').join('')
        + ((num(ch.files) || 0) > files.length ? '<li class="more">and ' + ((ch.files) - files.length) + ' more</li>' : '') + '</ul></details>' : '');
    const chipRow = chips.filter(Boolean);
    const body = (x.summary ? '<div class="w-sum md">' + md(x.summary) + '</div>' : '') + (x.note ? '<div class="w-note md">' + md(x.note) + '</div>' : '')
      + (x.next ? '<div class="w-next">' + ic('next') + '<div class="md">' + nextHtml(x.next) + '</div></div>' : '');
    const worked = min ? esc('Worked ' + fmtMin(min)) : '';
    return '<li class="w" data-id="' + esc(x.id) + '" data-status="' + esc(x.status) + '">'
      + '<div class="w-top">' + glyph + '<p class="w-title">' + esc(x.title) + mark + '</p>' + (upd ? '<span class="w-age"><span class="vh">Updated </span>' + esc(ago(upd)) + '</span>' : '') + '</div>'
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
    if (!items.length) html += '<p class="empty">No work logged yet. Each piece of work shows here as Claude starts it: who is on it, where it is, and what it took.</p>';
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
  const andList = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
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
    if (dec) q.push(statText('Asked again', reworkN ? rework.map(r => String(r.title || r.id || '') + ' (' + plural(num(r.rounds) || 2, 'round') + ')').join(', ') + (reworkN > rework.length ? ' and ' + (reworkN - rework.length) + ' more' : '') : 'Every decision settled in one round', String(reworkN), '', ic('repeat')));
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
      const w = [statText('Finished', '', String(count('done')), '', gl('done')), statText('In progress', count('review') ? count('review') + ' being checked' : '', String(count('working') + count('review')), '', gl('working'))];
      if (count('waiting')) w.push(statText('Waiting on you', '', String(count('waiting')), '', gl('waiting')));
      if (count('stuck')) w.push(statText('Stuck', items.filter(x => x.status === 'stuck').map(x => x.title).join(', '), String(count('stuck')), 'bad', gl('stuck')));
      if (files) w.push(statText('Files not merged yet', 'On ' + plural(open2.length, 'branch', 'branches') + ', +' + add + ' −' + del + ' lines', String(files), '', ic('branch')));
      html += section('work', 'Work', '', w, '', 'h2', 'layers');
    }
    if (rec.note) html += '<p class="note-line">' + mdLine(rec.note) + '</p>';
    views.insights.innerHTML = html || '<p class="empty">No numbers yet. They appear once Claude logs the first round.</p>';
  };

  // ---------- at a glance ----------
  // Answered: a pick, None of these, or a note. Decide later is neither answered nor waiting on the reviewer now.
  const deferred = c => (state[c.key] || {}).verdict === 'later';
  const answered = c => { const s = state[c.key]; return !!s && s.verdict !== 'later' && (s.picks.length > 0 || s.verdict === 'none' || hasNote(s)); };
  const renderSummary = () => {
    const open = DATA.cards.filter(c => c.mode !== 'none' && !answered(c) && !deferred(c)).length;
    const items = workItems(), count = k => items.filter(x => x.status === k).length;
    const wr = progressRec.weekly, resets = wr ? when(wr.resetsAt) : null;
    const wk = wr && (!resets || resets > Date.now()) ? num(wr.percent) : null, out = [];
    // Each with the glyph of its state and that state's colour, always in words too.
    // With nothing left to decide it says the review is complete (Work may still need the reviewer for something else).
    const asked = DATA.cards.some(c => c.mode !== 'none');
    out.push(open ? '<li data-tone="warn">' + gl('waiting') + '<span><b>' + open + '</b> ' + (open === 1 ? 'decision needs you' : 'decisions need you') + '</span></li>' : '<li data-tone="good">' + gl('done') + '<span>' + (asked ? 'Review complete' : 'No decisions waiting') + '</span></li>');
    if (count('stuck')) out.push('<li data-tone="bad">' + gl('stuck') + '<span><b>' + count('stuck') + '</b> stuck</span></li>');
    if (count('working') + count('review')) out.push('<li data-tone="info">' + gl('working') + '<span><b>' + (count('working') + count('review')) + '</b> in progress</span></li>');
    if (wk !== null) out.push('<li' + (wk >= 90 ? ' data-tone="bad"' : wk >= 75 ? ' data-tone="warn"' : '') + '>' + ic('gauge') + '<span><b>' + Math.round(wk) + '%</b> of this week’s limit</span></li>');
    $('#summary').innerHTML = out.join('');
    if (!views.insights.hidden) safely(renderInsights);     // its count of this round's answers follows them
    $('#n-review').textContent = open || '';
    const active = items.filter(x => x.status !== 'done').length; $('#n-work').textContent = active || '';
  };
  // The live record (supersteward.py sync puts it in db "progress", document "now"); the copy built into the page until then.
  // When the record was last brought up to date: on the header's line on a phone, beside the tabs on a wider screen.
  const renderLive = () => {
    const upd = when(progressRec.updated), text = upd ? (progressLive ? 'Live, updated ' : 'Updated ') + ago(upd) : '';
    $$('.upd').forEach(el => { el.innerHTML = (progressLive ? '<i class="dot" aria-hidden="true"></i>' : '') + esc(text); el.hidden = !text; el.toggleAttribute('data-on', progressLive); });
  };
  const rerender = () => { if (!views.work.hidden) safely(renderWork); safely(renderSummary); safely(syncFolds); renderLive(); };     // renderSummary redraws Insights when it shows
  const startProgressLive = () => store.watchProgress(v => {
    if (!Array.isArray(v.work) && !Array.isArray(v.rounds)) return;
    if (!Array.isArray(v.work)) v.work = [];
    if (!Array.isArray(v.rounds)) v.rounds = [];
    if (v.round && ROUND.id && v.round !== ROUND.id) return;                       // a record from another round
    if ((when(v.updated) || 0) <= (when(progressRec.updated) || 0)) return;         // not newer than what's shown
    progressRec = v; progressLive = true; baseline(); rerender();
  });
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
      const ta = $('textarea', box), opt = box.dataset.opt, want = opt ? (s.notes[opt] || '') : s.note;
      ta.readOnly = !ready; ta.placeholder = ready ? ta.getAttribute('aria-label') : 'Loading your answers…';
      if (want !== ta.value) {
        closeTidy(box);                            // a rewrite of the words that were there no longer fits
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
  const loadTimer = setTimeout(() => { if (!loaded) { openEditing(); toast('Your saved answers are taking a while. You can carry on; anything saved before joins what you add.'); } }, 10000);
  // A read that fails is tried again a few times (3, 6, 9, 12, 15 s); meanwhile each card reads its own saved answer
  // before it saves.
  let settledOnce = false;
  const retryLoad = n => setTimeout(() => loadAnswers().then(r => { afterLoad(r, !settledOnce); settledOnce = true; }, () => { if (n < 5) retryLoad(n + 1); }), 3000 * n);
  store.connect().then(async ok => {
    if (!ok) { loaded = true; clearTimeout(loadTimer); openEditing(); renderBar(); syncAllTools(); Object.keys(timers).forEach(k => flush(k)); return; }
    startProgressLive();                   // Work and Insights go live at once, whatever the answers take
    let r = null;
    try { r = await loadAnswers(); } catch (e) { r = null; }
    linked = true; loaded = true; clearTimeout(loadTimer);
    ready = true; redraw(); syncAllTools();
    if (r) { afterLoad(r, true); settledOnce = true; settle(); return; }
    toast('Couldn’t load your saved answers yet. Trying again; anything you add joins them before it saves.'); retryLoad(1); settle();
    Object.keys(timers).forEach(k => { if (!timers[k]) flush(k); });      // edits made before the page connected: each card reads its own first
  });
  use('dictation').then(d => { if (d) wireVoice(d); else { dictState = inRuntime ? 'browser' : 'none'; syncAllTools(); } });
  toClaude.connect().then(checkSend);
  use('sample').then(s => { if (typeof s === 'function') { sample = s; sampleState = 'on'; } else sampleState = 'none'; syncAllTools(); });
  renderBar();
}
