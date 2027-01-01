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
    draft: 'half', changed: 'needs', sent: 'sent', given: 'given', settled: 'done', dropped: 'dropped', queued: 'ring', later: 'later', none: 'none', 'later-on': 'later-on', 'none-on': 'none-on', picked: 'done',
    info: 'info', pick: 'ring', box: 'box', 'box-on': 'box-on' };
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
  // The maker's mark for a model or an agent by its name, where the page has one; '' for any other.
  const markOf = n => (/claude|opus|sonnet|haiku|fable|mythos/i.test(String(n || '')) ? 'claude' : /codex|gpt|openai|\bo\d/i.test(String(n || '')) ? 'codex' : '');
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
  // A negative figure takes a true minus (−3, not -3), bold, in italics or quoted too (−40%), but only at the start of a
  // word: a hyphen inside a name, a glob, a range or a date (app_-1, *-2024, 3-4, 2026-12-19) is left, and so is code
  // (a command's flag belongs there: `git log -3`) and a link's address.
  const minus = s => s.replace(/(^|[\s(\[“‘~]|&quot;|&#39;)([*_]{0,3})-(?=\d)/g, '$1$2\u2212');
  const mdInline = s => {
    const kept = [], hold = h => '\u0000' + (kept.push(h) - 1) + '\u0000';
    s = s.replace(/`([^`\n]+)`/g, (m, c) => hold('<code>' + c + '</code>'));
    const long = s.length > MD_LONG;
    if (!long) s = s.replace(/\[([^\]\n\u0000]{1,300})\]\((https:\/\/(?:[^\s&<>()\u0000]|&amp;|\([^\s&<>()\u0000]{0,200}\))+)\)/g, (m, t, u) => hold(mdLink(u, minus(t))));
    s = s.replace(MD_URL, m => { const [u, tail] = trimUrl(m); return (u.length > 8 ? hold(mdLink(u, u)) : u) + tail; });
    s = minus(s);
    if (!long) {
      s = s.replace(/\*\*(?=[^\s*])((?:[^*\n]|\*(?!\*)){0,300}?\S)\*\*/g, '<strong>$1</strong>');
      s = s.replace(EM_STAR, '$1<em>$2</em>').replace(EM_LINE, '$1<em>$2</em>');
    }
    return s.replace(/\u0000(\d+)\u0000/g, (m, i) => kept[+i]);
  };
  // What became of each note in a "What I heard from you" list (`- [done] **Topic.** Words`): its tone, its mark, its
  // word (on its switch, and on its row for a screen reader) and the same word in the counts. The colours are
  // the page's own: done green, asking you amber (needs you), the rest grey. Who answered is said: `answer` is a note
  // of theirs that Claude replied to, `you` a line that asked and that they have answered (heardKind; never written).
  const HEARD = { done: ['good', 'done', 'Done', 'done'], kept: ['neutral', 'i:check', 'Kept', 'kept'], later: ['neutral', 'later', 'Later', 'later'],
    answer: ['neutral', 'i:note', 'Claude replied', 'replied to'], you: ['neutral', 'given', 'You answered', 'answered by you'], ask: ['warn', 'needs', 'For you', 'for you'] };
  const HEARD_ITEM = /^\[(done|kept|later|answer|ask)(?::([A-Za-z0-9._-]+))?\]\s+(.+)$/;     // "[ask:<card id>]" names its card
  // The card that answers an asking line, and whether it has: then the line reads You answered.
  const askCard = id => (id ? DATA.cards.find(c => c.id === id) : null);
  const heardKind = (k, id) => { const c = k === 'ask' && askCard(id); return c && kindOf(c, get(c.key)) === 'answer' ? 'you' : k; };
  // The rows: the mark in its colour, the topic in bold and the words under it; what became of it is said once, by the
  // mark (the owner, round 19), with its word for a screen reader. Counts first: chips of each colour, or, once the list is long, switches that show only that kind (the
  // owner, round 18), like Work's. No rule between rows, no button on a row: the card's note is where to say Claude heard
  // something wrong.
  // The counts in words, for the card's folded row, which says whose they are: "Your 5 notes: 4 done, 1 kept";
  // only whose while the saved answers that would change them are still loading (wait).
  const heardIn = line => String(line || '').split('\n').map(l => { const m = /^- (.+)$/.exec(l.trim()); return m && HEARD_ITEM.exec(m[1]); }).filter(Boolean);
  const heardWords = ks => { const n = {}; ks.forEach(k => { n[k] = (n[k] || 0) + 1; }); return Object.keys(HEARD).filter(k => n[k]).map(k => (ks.length > 1 ? n[k] + ' ' : '') + HEARD[k][3]).join(', '); };
  const heardCounts = (line, wait) => { const xs = heardIn(line), whose = xs.length > 1 ? 'Your ' + xs.length + ' notes' : 'Your note'; return !xs.length ? '' : wait && xs.some(x => askCard(x[2])) ? whose : whose + ': ' + heardWords(xs.map(x => heardKind(x[1], x[2]))); };
  // A switch that shows only one kind of row, on Work and in What I heard from you: its mark, its word, its count.
  const switchHtml = (act, k, on, mark, word, n, tone) => '<button type="button" class="btn small" data-act="' + act + '" data-k="' + k + '"' + (tone ? ' data-tone="' + tone + '"' : '') + ' aria-pressed="' + on + '">' + mark + '<span>' + esc(word) + '</span> <span class="n">' + n + '</span></button>';
  const showingWords = (some, all, what) => (some === null ? 'All ' : some + ' of ') + plural(all, what);
  const heardMark = m => (m.startsWith('i:') ? ic(m.slice(2)) : '<svg class="g" aria-hidden="true"><use href="#g-' + m + '"/></svg>');
  // Over the rows: how many of each kind, as chips or, once the list is long, as switches.
  const heardTop = ks => {
    const n = {}; ks.forEach(k => { n[k] = (n[k] || 0) + 1; });
    const kinds = Object.keys(HEARD).filter(k => n[k]);
    return ks.length > 5 && kinds.length > 1
      ? '<div class="only"><div class="only-r" role="group" aria-label="Show only">' + kinds.map(k => switchHtml('heard', k, false, heardMark(HEARD[k][1]), HEARD[k][2], n[k], HEARD[k][0])).join('') + '</div><p class="only-say" hidden><span></span> <button type="button" class="btn ghost small" data-act="heard-all">Clear filter</button></p></div>'
      : '<ul class="summary h-sum">' + kinds.map(k => '<li data-tone="' + HEARD[k][0] + '"><b>' + n[k] + '</b> ' + HEARD[k][3] + '</li>').join('') + '</ul>';
  };
  const heardList = items => {
    const rows = items.map(x => { const [, k, ask, rest] = HEARD_ITEM.exec(x), t = /^\*\*(\S(?:.{0,198}?\S)?)\*\*\s*(.*)$/.exec(rest); return { k, ask: k === 'ask' && askCard(ask), topic: t ? t[1].replace(/[.:]$/, '') : '', text: t ? t[2] : rest }; });
    return '<p class="h-cap">What became of your ' + (rows.length > 1 ? rows.length + ' notes' : 'note') + '</p>' + heardTop(rows.map(r => r.k)) + '<ul class="heard">' + rows.map(r => { const [tone, m, word] = HEARD[r.k];
      // An asking line ends with the way to its card.
      const go = r.ask ? ' <a class="h-go" href="#item-' + esc(r.ask.key) + '" data-act="goto" data-key="' + esc(r.ask.key) + '">Answer it</a>' : '';
      return '<li data-h="' + r.k + '" data-tone="' + tone + '"' + (r.ask ? ' data-ask="' + esc(r.ask.id) + '"' : '') + '>' + heardMark(m) + (r.topic ? '<p class="h-t">' + mdInline(r.topic) + '</p>' : '') + '<span class="h-s vh">' + word + '</span>'
        + (r.text || go ? '<div class="h-d">' + mdInline(r.text) + go + '</div>' : '') + '</li>'; }).join('') + '</ul>';
  };
  // The card an asking line names was answered, or its answer taken back: the line's mark, word, link and the counts
  // follow, in place.
  const syncHeard = key => {
    const answered = itemsById.get(key); if (!answered) return;
    for (const li of $$('#view-review ul.heard > li[data-ask="' + CSS.escape(answered.id) + '"]')) {
      const k = heardKind('ask', answered.id); if (li.dataset.h === k) continue;
      const [tone, m, word] = HEARD[k], list = li.parentElement, top = list.previousElementSibling, host = list.closest('.dec');
      li.dataset.h = k; li.dataset.tone = tone; li.querySelector(':scope > svg').outerHTML = heardMark(m); $('.h-s', li).textContent = word; $('.h-go', li).hidden = k !== 'ask';
      const pressed = $$('[data-act="heard"][aria-pressed="true"]', top).map(b => b.dataset.k), t = document.createElement('template');
      t.innerHTML = heardTop($$(':scope > li', list).map(x => x.dataset.h)); top.replaceWith(t.content);
      $$(':scope > li', list).forEach(x => { x.hidden = false; });
      pressed.forEach(p => { const b = $('[data-act="heard"][data-k="' + p + '"]', list.previousElementSibling); if (b) siftHeard(b); });
      syncFold(host.dataset.item);
    }
  };
  // One pressed shows only its rows, more add theirs, none shows them all. For this visit only.
  const siftHeard = b => {
    const box = b.closest('.only'), sw = $$('[data-act="heard"]', box), rows = $$(':scope > li', box.nextElementSibling), press = (x, on) => x.setAttribute('aria-pressed', on);
    if (b.dataset.act === 'heard') press(b, b.getAttribute('aria-pressed') !== 'true'); else { sw.forEach(x => press(x, false)); sw[0].focus({ preventScroll: true }); }
    const on = new Set(sw.filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.k)), line = $('.only-say', box);
    rows.forEach(li => { li.hidden = on.size > 0 && !on.has(li.dataset.h); });
    const words = showingWords(on.size ? rows.filter(li => !li.hidden).length : null, rows.length, 'note');
    line.hidden = !on.size; $('span', line).textContent = words; say(words);
  };
  const md = t => {
    const lines = esc(String(t ?? '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '')).split('\n'), out = [];
    let para = [], list = null;
    const endPara = () => { if (para.length) out.push('<p>' + para.map(mdInline).join('<br>') + '</p>'); para = []; };
    const endList = () => { if (list && list.tag === 'ul' && list.items.every(x => HEARD_ITEM.test(x))) { out.push(heardList(list.items)); list = null; } if (list) out.push('<' + list.tag + (list.start > 1 ? ' start="' + list.start + '"' : '') + '>' + list.items.map(x => '<li>' + mdInline(x) + '</li>').join('') + '</' + list.tag + '>'); list = null; };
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
  const TITLE = document.title;      // the page's own; what is left for the reviewer goes before it (renderSummary)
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
  // or Decide later cleared, and whether the note was the answer (Undo gives them back, after a reload too). rev: the answer's revision (see answers).
  // versions: the reviewer's own words for a wording they edited (option id -> words): part of the answer while that
  // wording is picked, kept here while it isn't, so picking it again gives them back. versioned: written by a page that
  // knows of them (false only as read from one that doesn't: see unshown).
  const state = dict();
  const blank = () => ({ picks: [], verdict: '', notes: dict(), note: '', useNote: false, useNoteFor: null, seen: null, kept: false, conflict: null, cleared: null, legacySent: null, resolves: null, rev: 0, updatedAt: 0, writes: dict(), versions: dict(), versioned: true });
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
  const within = (p, ms) => { let t = 0; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no({ code: 'timeout' }), ms); })]).finally(() => clearTimeout(t)); };

  // ---------- the host: everything the page needs from where it runs ----------
  // One adapter (references/hosts.md, contract version 1) gives the page its names (the host's, the agent's who reads
  // the answers, and where a send lands), its store, its line to the agent, and, if it has them, voice and Improve. A
  // host that embeds the page puts its adapter at window.superstewardHost before this script runs; on claude.ai the
  // runtime's own capabilities make one (claudeHost); a file opened on its own has none, and every capability is absent.
  // An adapter that doesn't keep the contract is refused, by name, and never half used: the page then saves nothing.
  const HOST_V = 1;
  const HOST_NEEDS = { store: ['connect', 'roundAnswers', 'answer', 'saveAnswer', 'put', 'holds', 'progressNow', 'watchProgress'], line: ['connect', 'can', 'anchor', 'start', 'reply'] };
  const HOST_MAY = ['remove', 'leases', 'lease', 'seenMarks', 'keepMarks'];
  // A name the page shows (a host, an agent, where a send lands, and a send record's `to`): 1 to 40 characters, no
  // control characters, byte order marks or < > & ", no spaces at either end, counted in characters (code points, as
  // Python counts them). supersteward.py holds a send's `to` to the same rule.
  const shortName = x => typeof x === 'string' && [...x].length >= 1 && [...x].length <= 40 && !/[\u0000-\u001f\u007f-\u009f\ufeff<>&"]/.test(x) && x.trim() === x;
  const isFn = f => typeof f === 'function';
  const hostFaults = h => {
    if (!h || typeof h !== 'object') return ['its adapter isn’t one'];
    if (h.v !== HOST_V) return ['its adapter is version ' + String(h.v).slice(0, 12) + ', and this page knows version ' + HOST_V];
    const out = [];
    if (!shortName(h.name)) out.push('its adapter gives no name for the host');
    if (!shortName(h.agent)) out.push('its adapter gives no name for the agent');
    if (!h.store || typeof h.store !== 'object') out.push('its adapter has no store');
    else { const gone = [...HOST_NEEDS.store.filter(k => !isFn(h.store[k])), ...HOST_MAY.filter(k => h.store[k] !== undefined && !isFn(h.store[k]))]; if (gone.length) out.push('its adapter has no ' + gone.map(k => 'store.' + k).join(', ')); }
    if (h.line !== undefined && h.line !== null) {
      if (typeof h.line !== 'object') out.push('its adapter’s line isn’t one');
      else { const gone = HOST_NEEDS.line.filter(k => !isFn(h.line[k])); if (gone.length) out.push('its adapter has no ' + gone.map(k => 'line.' + k).join(', ')); if (!shortName(h.channel)) out.push('its adapter doesn’t say where a send lands (channel)'); }
    }
    for (const k of ['dictation', 'sample']) if (h[k] !== undefined && h[k] !== null && !isFn(h[k])) out.push('its adapter’s ' + k + ' isn’t a call');
    const vw = h.voiceWhere;
    // voiceWhere is shown as text only (textContent, a title): one line of 1 to 200 characters, no spaces at either end.
    if (vw !== undefined && !(typeof vw === 'string' && [...vw].length >= 1 && [...vw].length <= 200 && vw.trim() === vw && !/[\u0000-\u001f\u007f-\u009f\ufeff]/.test(vw))) out.push('its adapter’s voiceWhere isn’t a sentence');
    return out;
  };
  // claude.ai: the artifact runtime's window.claude.use, whose db, comments, dictation and sample the adapter wraps.
  // Nothing else in the page meets the runtime's own shapes (collection, where, doc, onSnapshot, sendToClaude).
  // Delivered data is frozen: every read hands back a copy.
  const claudeHost = () => {
    const use = name => Promise.resolve(window.claude.use(name)).catch(() => null);
    const copy = d => JSON.parse(JSON.stringify(d || {}));
    let db = null, col = null, c = null;
    const answers = () => (col ||= db.collection('answers'));     // asked for on first use, after the live record starts
    const store = {
      connect: async () => { db = await use('db'); return !!db; },
      // This round's saved answers as [{id, data}]; where the db can't filter, all of them (the caller keeps this round's).
      // `fresh`: only what the db itself holds now; an answer from this device's cache (offline) is refused.
      roundAnswers: async (round, fresh) => {
        let snap;
        try { snap = await answers().where('round', '==', round).get(); } catch (e) { snap = await answers().get(); }
        if (fresh && snap.metadata && snap.metadata.fromCache) throw { code: 'cached' };
        // `sure`: the db itself holds it: not only this device's cache, nor a write of its own still on its way.
        const cached = m => !!m && (m.fromCache || m.hasPendingWrites);
        return snap.docs.map(d => ({ id: d.id, data: copy(d.data()), sure: !cached(snap.metadata) && !cached(d.metadata) }));
      },
      answer: async key => { const snap = await answers().doc(key).get(); return snap && snap.exists ? copy(snap.data()) : null; },
      saveAnswer: (key, body) => answers().doc(key).set(body),
      // A send's records beside the answers ("<round>--send.<id>" and its parts' attempts, confirmations and drop):
      // each written once (an attempt is updated only by the visit that made it).
      put: (id, body) => answers().doc(id).set(body),
      // Whether the db itself holds that record, word for word (see `sure`).
      holds: async (id, body) => {
        const snap = await answers().doc(id).get(), m = snap && snap.metadata;
        return !!(snap && snap.exists) && !(m && (m.fromCache || m.hasPendingWrites)) && asKept(snap.data()) === asKept(body);
      },
      remove: id => { const r = answers().doc(id); return typeof r.delete === 'function' ? r.delete() : Promise.resolve(); },
      // The send lease ("<round>--lease.send"): true when this tab holds it, false while another does, null where the
      // db has no leases (then nothing is sent: nothing else can keep two tabs from sending the same answers).
      leases: round => { try { return typeof answers().doc(round + '--lease.send').acquire === 'function'; } catch (e) { return false; } },
      lease: async (round, holder, ttlMs) => {
        const r = answers().doc(round + '--lease.send');
        if (typeof r.acquire !== 'function') return null;
        const x = await r.acquire({ holder, ttlMs, data: { kind: 'lease', v: 3, round } });
        return !!(x && x.acquired);
      },
      // What has been on screen, kept on the page so it follows the reviewer across devices ("seen", document "marks"):
      // { c: {<card key>: 1}, w: {<work id>: <its signature when seen>} }, or null.
      seenMarks: async () => { const snap = await db.collection('seen').doc('marks').get(); return snap && snap.exists ? copy(snap.data()) : null; },
      keepMarks: body => db.collection('seen').doc('marks').set(body),
      // Claude's live record as the db holds it now (never from this device's cache), or null.
      progressNow: async () => {
        const snap = await db.collection('progress').doc('now').get();
        if (snap && snap.metadata && snap.metadata.fromCache) throw { code: 'cached' };
        return snap && snap.exists ? copy(snap.data()) : null;
      },
      // The live progress record (supersteward.py sync puts it in "progress", document "now"), each time it changes.
      // fn(record), fn({}) when the line works but holds no record yet (a try that worked), or fn(null, error) once
      // the live line drops. Third, whether it is only this device's copy: that says nothing of the line.
      watchProgress: fn => {
        try { return db.collection('progress').onSnapshot(snap => { const d = snap.docs.find(x => x.id === 'now'); fn(d ? copy(d.data()) : {}, null, !!(snap.metadata && snap.metadata.fromCache)); }, e => fn(null, e || {})); } catch (e) { fn(null, e || {}); return null; }
      },
    };
    // Send's line: the page's Comments, which reach the Claude session that published it.
    const line = {
      connect: async () => { c = await use('comments'); return !!c; },
      // 'available', or why not: 'no_session' (no Claude session watching), 'writers_only', 'off'.
      can: async () => (c && c.canSendToClaude ? c.canSendToClaude() : 'off'),
      // The place on the page the comment goes to is found first, on its own: once `start` is called, the comment goes.
      // No place found is a failure: nothing posts.
      anchor: async () => { const a = await c.anchorFor($('.head h1')); if (!a) throw { code: 'no_anchor' }; return a; },
      // { threadId, commentId } and { commentId }: what Comments took.
      start: (anchor, text) => c.sendToClaude({ anchor, text }),
      reply: (thread, text) => c.reply(thread, text),
    };
    return { v: HOST_V, id: 'claude', name: 'Claude', agent: 'Claude', channel: 'Comments', voiceWhere: 'Voice works in Chrome, or in the Claude desktop app’s main window.',
      store, line, dictation: () => use('dictation'), sample: () => use('sample') };
  };
  const given = window.superstewardHost;
  const hostFault = given !== undefined ? hostFaults(given) : [];
  const HOST = given !== undefined ? (hostFault.length ? null : given) : window.claude && isFn(window.claude.use) ? claudeHost() : null;
  // The names the page writes: the host's (where the reviewer signs in), the agent's (who reads the answers and acts on
  // them) and where a send lands. A host gives them; a page on no host takes the agent named at build (config "agent").
  const named = (k, d) => (HOST ? HOST[k] : given && shortName(given[k]) ? given[k] : d);
  const AGENT = named('agent', shortName(DATA.agent) ? DATA.agent : 'Claude'), HOST_NAME = named('name', AGENT), CHANNEL = (HOST && HOST.channel) || 'the thread';
  HEARD.answer[2] = AGENT + ' replied';
  const SAYS = ic(markOf(AGENT) || 'sparkle');       // beside what the agent says: its maker's mark, or a sparkle for any other
  const SEND_TO = 'Send to ' + AGENT;
  // A send record of a page from before hosts were named (no `to`) came from claude.ai, the only host then.
  const sentTo = h => (h && shortName(h.to) ? h.to : 'Claude');
  // ---------- the page's store: every db call goes through here ----------
  // The rest of the page asks for what it needs (this round's answers, one card's answer, saving one, the live progress
  // record) and never meets the host's own shapes. A call the host's adapter may leave out means what hosts.md says:
  // no lease (nothing is sent), no shared seen marks (they stay on the device), nothing to remove.
  // A host's call may answer with a value or a promise, and may throw: the page always gets a promise (`later`). Only
  // leases (whether a lease works here) and watchProgress (a way to stop) answer at once; a throw from either is still
  // a failure, never the page's: no lease, and a live line that dropped.
  const later = f => (...a) => new Promise(r => r(f(...a)));
  const watching = s => fn => { try { return s.watchProgress(fn); } catch (e) { fn(null, e || {}); return null; } };
  const store = (() => {
    const s = HOST ? HOST.store : null, fn = (k, d) => (s && isFn(s[k]) ? later(s[k].bind(s)) : d);
    return {
      connect: fn('connect', async () => false), roundAnswers: fn('roundAnswers', null), answer: fn('answer', null), saveAnswer: fn('saveAnswer', null), put: fn('put', null),
      holds: fn('holds', null), progressNow: fn('progressNow', null), watchProgress: s && isFn(s.watchProgress) ? watching(s) : null,
      remove: fn('remove', () => Promise.resolve()), leases: r => { try { return !!(s && isFn(s.leases) && s.leases(r) === true); } catch (e) { return false; } }, lease: fn('lease', async () => null),
      marks: !!s && isFn(s.seenMarks) && isFn(s.keepMarks), seenMarks: fn('seenMarks', async () => null), keepMarks: fn('keepMarks', () => Promise.resolve()),
    };
  })();
  // ---------- the line to the agent: Send's posts go through here ----------
  const toAgent = (() => {
    const l = HOST && HOST.line ? HOST.line : null; let on = false;
    return {
      connect: async () => { if (!l) return false; try { on = !!(await l.connect()); } catch (e) { on = false; } return on; },
      on: () => on,
      // 'available', or why not: 'no_session' (no session of the agent watching), 'writers_only', 'off'.
      can: async () => { if (!on) return 'off'; try { return await l.can(); } catch (e) { return 'off'; } },
      anchor: later(() => l.anchor()),
      start: later((anchor, text) => l.start(anchor, text)),
      reply: later((thread, text) => l.reply(thread, text)),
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
    return { ok: !!s, keys: p => safe(x => Object.keys(x).filter(k => k.startsWith(p))) || [], get: k => safe(x => read(x, k)), set: (k, v) => safe(x => x.setItem(k, v)), drop: k => safe(x => { x.removeItem(k); if (k.startsWith(KEY)) x.removeItem(LEGACY + k.slice(KEY.length)); }) };
  })();
  // ---------- Light and Dark ----------
  // The page follows claude.ai (or the device) until the reviewer picks the other look with the switch; picking the look it
  // would have had anyway follows again. The choice stays on this device, and holds when the host sets its own again.
  (() => {
    const root = document.documentElement, b = $('#look'), sys = matchMedia('(prefers-color-scheme: dark)'), ok = t => t === 'light' || t === 'dark';
    let pick = device.get('supersteward.look'), host = root.dataset.themeWas || (ok(pick) && root.dataset.theme === pick ? '' : root.dataset.theme || ''); if (!ok(pick)) pick = null;
    delete root.dataset.themeWas;
    const base = () => (ok(host) ? host : sys.matches ? 'dark' : 'light'), now = () => pick || base();
    // Every change it sees is the host's: its own writes are taken back out.
    const mo = new MutationObserver(() => { host = root.dataset.theme || ''; draw(); });
    const draw = () => {
      const want = pick || host; if ((root.dataset.theme || '') !== want) { if (want) root.dataset.theme = want; else delete root.dataset.theme; mo.takeRecords(); }
      const dark = now() === 'dark'; b.setAttribute('aria-checked', dark); b.title = 'Switch to ' + (dark ? 'Light' : 'Dark');
    };
    b.addEventListener('click', () => {
      const next = now() === 'dark' ? 'light' : 'dark'; pick = next === base() ? null : next;
      if (pick) device.set('supersteward.look', pick); else device.drop('supersteward.look');
      draw();
    });
    mo.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    sys.addEventListener('change', draw); draw(); b.hidden = false;
  })();
  // What the page kept (here, and on the page: its seen marks) is held to the shape the page writes before anything
  // uses it: storage can be cut short or edited, and a host's store can hand back anything. One that doesn't hold is set
  // aside: never used, its text kept as it was under 'supersteward.aside.<its name>' on this device (the newest of each),
  // and the page says so (sayAside); the page goes on as if it had kept nothing. A good record beside a bad one is used.
  // When the device can't keep the copy (no room), the bad one stays where it was, as it was (a bad entry is written back
  // beside the good ones), and the page says only that it wasn't used.
  const keptObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const allOf = (o, f) => keptObj(o) && Object.entries(o).every(([k, x]) => f(x, k));
  const asideOf = new Set(), asideSaid = new Set(), asideLost = new Set(); let asideUp = false;
  const setAside = (name, what, raw) => {
    const ok = device.set('supersteward.aside.' + name, typeof raw === 'string' ? raw : JSON.stringify(raw)) !== null;
    asideOf.add(what); if (!ok) asideLost.add(what); if (asideUp) sayAside();
    return ok;                                      // false: it couldn't be kept apart, so its own copy stays where it was
  };
  // A record kept on this device as JSON: null when there is none or it doesn't hold to `ok` (then it is set aside).
  const keptRead = (k, ok, what) => {
    const raw = device.get(k); if (raw === null) return null;
    let v; try { v = JSON.parse(raw); } catch (e) { v = undefined; }
    if (v !== undefined && ok(v)) return v;
    if (setAside(k.replace(/^supersteward\./, ''), what, raw)) device.drop(k);
    return null;
  };
  // A word kept on this device (how Details were left): one of `words`, or set aside.
  const keptWord = (k, words, what) => {
    const v = device.get(k); if (v === null || words.includes(v)) return v;
    if (setAside(k.replace(/^supersteward\./, ''), what, v)) device.drop(k);
    return null;
  };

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
  // No network, as the browser says it (onLine false, the offline event): '' | 'off' | 'found' (the store answers again
  // and what waited is saving) | 'back' (said for a few seconds). onDevice: the answers' last write to this device went
  // through. See "no internet", below.
  let net = '', onDevice = false, backAt = 0;
  const offline = () => net === 'off' || net === 'found';
  // Cards Claude changed (or took away) in a round published since this page was opened: this page shows them as they
  // were, so it takes no more answers on them; what was already typed still saves, for the card as it was shown.
  const behind = new Set();
  const canEdit = key => ready && !viewOnly && canWrite && !behind.has(key);

  // ---------- small things ----------
  const toastEl = $('#toast'); let toastTimer = 0, toastUndo = null, toastMin = 0, toastRan = 0, toastFrom = 0, ringAt = 0;
  const toastQueue = []; let toastGap = false;     // the pause between one toast and the next: a toast then waits too (P3)
  // A toast's time runs only while it can be read: under the pointer, with focus in it, or with the page hidden, its clock
  // stands still, and afterwards it has the rest of its time (at least a second and a half), never a last moment.
  const toastHolds = new Set();
  const toastSpent = () => toastRan + (toastFrom ? Date.now() - toastFrom : 0);
  const runToast = () => {
    clearTimeout(toastTimer); toastEl.classList.toggle('held', toastHolds.size > 0);
    if (toastHolds.size || !toastEl.classList.contains('on')) return;
    const ms = Math.max(1500, toastMin - toastRan); toastFrom = ringAt = Date.now(); toastEl.style.setProperty('--t', ms + 'ms'); toastEl.style.setProperty('--d', '0ms'); toastTimer = setTimeout(hideToast, ms);
  };
  const holdToast = why => { if (toastFrom) { toastRan += Date.now() - toastFrom; toastFrom = 0; } toastHolds.add(why); runToast(); };
  const letToastGo = why => { toastHolds.delete(why); runToast(); };
  // A toast stays at least 5 seconds, or 50 ms for each character, whichever is longer; with Undo, at least 8 seconds.
  const toastFor = (msg, undo) => Math.max(undo ? 8000 : 5000, 50 * String(msg).length);
  toastEl.addEventListener('pointerenter', () => holdToast('pointer')); toastEl.addEventListener('focusin', () => holdToast('focus'));
  toastEl.addEventListener('pointerleave', () => letToastGo('pointer')); toastEl.addEventListener('focusout', () => letToastGo('focus'));
  if (document.visibilityState === 'hidden') toastHolds.add('hidden');
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? holdToast('hidden') : letToastGo('hidden')));
  // The next waiting toast shows once this one has had its time.
  const hideToast = () => { clearTimeout(toastTimer); toastFrom = 0; toastEl.classList.remove('on', 'act'); toastUndo = null; if (toastQueue.length) { const n = toastQueue.shift(); toastGap = true; setTimeout(() => { toastGap = false; showToast(n.msg, n.undo, n.word, n.keep, n.of); }, 200); } };
  // A toast can carry Undo for the step it reports; it stays a little longer then. A second toast never cuts the first
  // short: it waits its turn (once each). `word` names the step where it isn't Undo.
  // It goes with the reviewer's next tap, as they have moved on; one whose button is the only way back to what they wrote
  // (`keep`) has its whole time.
  // `of`: what its button is about, where the same thing can be undone twice: the button is then for the newest.
  const toast = (msg, undo, word, keep, of = null) => {
    if (toastGap || (toastEl.classList.contains('on') && (toastHolds.size || toastSpent() < toastMin))) {
      const up = toastEl.firstChild && toastEl.firstChild.textContent === msg, q = toastQueue.find(x => x.msg === msg && (of ? x.of === of : !undo && !x.undo));
      if (up && of && of === toastOf && !toastGap) return showToast(msg, undo, word, keep, of);
      if (up && !undo) return;
      if (q) q.undo = undo; else toastQueue.push({ msg, undo, word, keep, of });
      return;
    }
    showToast(msg, undo, word, keep, of);
  };
  let toastKeep = false, toastOf = null;
  document.addEventListener('click', ev => { if (ev.isTrusted && !toastKeep && toastEl.classList.contains('on') && !toastEl.contains(ev.target)) hideToast(); }, true);
  // Where it would stand over a question's or a task's title, it stands just above that title instead.
  const liftToast = () => {
    toastEl.style.removeProperty('--up'); if (cur) return;
    const end = toastEl.offsetTop + toastEl.offsetHeight, h = toastEl.offsetHeight, half = toastEl.offsetWidth / 2, mid = innerWidth / 2, top = topEdge() + 8;
    const titles = $$('.dec:not([data-folded]) > .dec-body > h2.title, .dec[data-folded] > .fold, .w-title').map(e => e.getBoundingClientRect()).filter(q => q.width && q.bottom > 0 && q.top < innerHeight && q.left < mid + half && q.right > mid - half);
    let y = end; for (const q of titles.sort((a, b) => b.top - a.top)) if (q.top < y + 4 && q.bottom > y - h - 4) y = q.top - 8;
    if (y !== end && y - h > top) toastEl.style.setProperty('--up', Math.round(end - y) + 'px');
  };
  const showToast = (msg, undo, word = 'Undo', keep = false, of = null) => {
    toastKeep = keep; toastOf = of; toastUndo = undo || null; toastRan = 0; toastFrom = 0; toastMin = toastFor(msg, !!undo); toastEl.style.setProperty('--t', toastMin + 'ms');
    toastEl.replaceChildren(document.createTextNode(msg));
    if (undo) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = word;
      b.addEventListener('click', () => { const f = toastUndo; hideToast(); if (f) f(); });
      toastEl.append(b);
    }
    toastEl.classList.toggle('act', !!undo); liftToast(); toastEl.classList.add('on');
    if (!toastEl.contains(document.activeElement)) toastHolds.delete('focus');     // focus went with the toast before
    runToast();
  };
  // A quiet word for screen readers about something that changed on its own (an answer arriving, a choice taken).
  const sayEl = $('#say');
  const say = t => { if (!sayEl) return; sayEl.textContent = ''; requestAnimationFrame(() => { sayEl.textContent = t; }); };
  // What the page kept and set aside (setAside), said once for each kind, as the page is up or when it happens later.
  const ASIDE_WORDS = { details: 'how Details were left', seen: 'what you had seen', unsaved: 'changes not saved yet', sent: 'notes of what was sent' };
  const sayAside = () => {
    const now = [...asideOf].filter(k => !asideSaid.has(k)); if (!now.length) return;
    now.forEach(k => asideSaid.add(k));
    toast('Some of what this page kept couldn’t be read (' + andList(now.map(k => ASIDE_WORDS[k])) + '). ' + (now.some(k => asideLost.has(k)) ? 'It wasn’t used.' : 'It was set aside and not used.') + (now.includes('unsaved') ? ' Check your answers before you send.' : ''));
  };
  // A date or a time in the reviewer's own format. Making a format is most of what writing one costs, and Work writes
  // hundreds, so each is made once; afresh when the page is looked at again, as the device may be in another zone by then.
  const formats = new Map();
  const inFormat = (d, o) => { const k = JSON.stringify(o); if (isNaN(d)) return String(d); if (!formats.has(k)) formats.set(k, new Intl.DateTimeFormat(undefined, o)); return formats.get(k).format(d); };
  document.addEventListener('visibilitychange', () => formats.clear());
  const day = ms => inFormat(new Date(ms), { day: 'numeric', month: 'short' });
  const num = x => (typeof x === 'number' && isFinite(x) ? x : null);
  // A short label with its figure ("Round 18: $33.52") never breaks between the two; of a long one only its end stays
  // whole ("Settings, tidier: 9h 15m"). Returned as HTML: the words themselves keep plain spaces.
  const tied = s => { const cut = s.length > 18 ? s.lastIndexOf(' ', s.lastIndexOf(' ') - 1) + 1 : 0; return esc(s.slice(0, cut)) + (s.length - cut > 18 ? esc(s.slice(cut)) : '<span class="nb">' + esc(s.slice(cut)) + '</span>'); };
  // A figure read off the host (tokens, minutes): a number of 0 or more. Below 0 it can't be
  // true, so it is no figure, never shown as 0.
  const fig = x => (num(x) !== null && x >= 0 ? x : null);
  // A share (how full memory is, how much of the week's limit is used): a figure of at most 100%. More can't be true.
  const share = x => (fig(x) !== null && x <= 100 ? x : null);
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
  // The same figures heard in full words, where a screen reader would read "182k" as "182 k" and "2h" as "2 h": "182
  // thousand", "1.2 million", "2 hours 15 minutes", "30 seconds". Shown short, heard whole (spoken).
  const tokWords = n => (n >= 999500 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + ' million' : n >= 1e3 ? Math.round(n / 1e3) + ' thousand' : String(Math.round(n)));
  const minWords = m => {
    m = Math.max(0, m); if (m > 0 && m < 1) return plural(Math.round(m * 60), 'second');
    m = Math.round(m); if (m < 60) return plural(m, 'minute');
    const d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), r = m % 60;
    return d ? plural(d, 'day') + (h ? ' ' + plural(h, 'hour') : '') : plural(h, 'hour') + (r ? ' ' + plural(r, 'minute') : '');
  };
  const spoken = (shown, heard) => '<span aria-hidden="true">' + esc(shown) + '</span><span class="vh">' + esc(heard) + '</span>';
  // Figures turn over. When a live record changes a figure on screen, its digits turn to the new value: only those that
  // changed, up for more and down for less, units and signs still. The text is the new value from the first frame (the old
  // digit is drawn by CSS and never read), so a screen reader and a copy get it once. Never on load, a tab switch or a
  // redraw that changes nothing, never off screen, and at once with Reduce Motion. A figure is marked where it is drawn:
  // data-fig names it and data-v is its number.
  const figOf = (key, v) => ' data-fig="' + esc(key) + '" data-v="' + v + '"';
  const figsNow = () => { const out = new Map(); for (const e of $$('[data-fig]')) if (!out.has(e.dataset.fig)) out.set(e.dataset.fig, { t: e.textContent, v: +e.dataset.v, w: e.getBoundingClientRect().width }); return out; };
  const inSight = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && (!e.checkVisibility || e.checkVisibility({ visibilityProperty: true })); };
  // Each run of digits with the word after it ("15" m, "2" M): old and new are paired by that, so "1h" to "1h 15m" turns
  // in the minutes alone.
  const runsOf = t => [...t.matchAll(/(\d+)(\D*)/g)].map(m => [m[1], m[2].trim().split(/\s/)[0]]);
  const turnDigits = (e, was, dir) => {
    const left = new Map(); runsOf(was).forEach(([d, u]) => (left.get(u) || left.set(u, []).get(u)).push(d));
    // Each new run's old digits, lined up from the right ("9.99" to "10.02"): a place that wasn't there turns in from blank.
    const old = runsOf(e.textContent).reverse().map(([d, u]) => ((left.get(u) || []).pop() || '').padStart(d.length).slice(-d.length)).reverse();
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), texts = [], made = [];
    while (walk.nextNode()) texts.push(walk.currentNode);
    let run = -1, at = 0, inRun = false;
    for (const n of texts) {
      const bits = []; let plain = '';
      for (const c of n.data) {
        if (!(c >= '0' && c <= '9')) { inRun = false; plain += c; continue; }
        if (!inRun) { inRun = true; run++; at = 0; }
        const o = old[run][at++];
        if (o === c) { plain += c; continue; }
        const box = document.createElement('span'), digit = document.createElement('span');
        box.className = 'rl'; digit.className = 'rl-d'; digit.dataset.o = o.trim(); digit.dataset.dir = dir; digit.textContent = c; box.append(digit);
        bits.push(plain, box); plain = ''; made.push(box);
      }
      if (bits.length) n.replaceWith(...bits, plain);
    }
    // Plain text again once turned. A newer change has drawn the figure afresh by then, and these are gone with it.
    setTimeout(() => { made.forEach(x => { if (x.isConnected) x.replaceWith(x.textContent); }); e.normalize(); }, 450);
  };
  // A figure that got narrower keeps its old width while it turns, so nothing beside it moves with it; then its room
  // closes gently. An animation holds it, so nothing is left on it that a later figure would sit in.
  const holdWidth = (e, w) => {
    const now = e.getBoundingClientRect().width; if (w <= now + .5) return;
    if (getComputedStyle(e).display === 'inline') e.style.display = 'inline-block';
    const a = e.animate([{ minWidth: w + 'px' }, { minWidth: w + 'px', offset: .7, easing: 'ease-out' }, { minWidth: now + 'px' }], { duration: 600, id: 'hold' });
    a.onfinish = () => { e.style.display = ''; };
  };
  const turnFigures = was => {
    if (reduce.matches) return;
    for (const e of $$('[data-fig]')) {
      const o = was.get(e.dataset.fig), t = e.textContent;
      if (!o || o.t === t || !/\d/.test(o.t) || !inSight(e)) continue;
      e.getAnimations().forEach(a => { if (a.id === 'hold') a.cancel(); });      // a tab's count is never drawn afresh
      turnDigits(e, o.t, +e.dataset.v < o.v ? 'down' : 'up'); holdWidth(e, o.w);
    }
  };
  const when = v => { const t = Date.parse(v || ''); return isNaN(t) ? null : t; };
  // A moment as its date and time, in the reviewer's own format ("Dec 17, 1:18 AM"); the year only when it isn't this one.
  const dateAt = t => { const d = new Date(t), yr = d.getFullYear() !== new Date().getFullYear(); return inFormat(d, { month: 'short', day: 'numeric', ...(yr ? { year: 'numeric' } : {}) }) + ', ' + hm(d); };
  // How long ago, within a week ("12m ago", "5h ago", "3d ago"); older says nothing, its date does.
  const since = t => { const sec = (Date.now() - t) / 1000; return sec < 60 ? 'just now' : sec < 3600 ? Math.floor(sec / 60) + 'm ago' : sec < 86400 ? Math.floor(sec / 3600) + 'h ago' : sec < 604800 ? Math.floor(sec / 86400) + 'd ago' : ''; };
  // Within the hour, how long ago; otherwise the date and time, never "yesterday" (the owner, round 4).
  const whenShort = t => (Date.now() - t < 3600e3 ? since(t) : dateAt(t));
  const whenLong = t => dateAt(t) + (since(t) ? ' · ' + since(t) : '');
  const prettyModel = m => { const x = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(String(m || '')); return x ? x[1][0].toUpperCase() + x[1].slice(1) + ' ' + x[2] + (x[3] ? '.' + x[3] : '') : String(m || ''); };
  const https = u => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');
  const sentence = t => { t = String(t || '').trim(); t = t.charAt(0).toUpperCase() + t.slice(1); return /[.!?…]$/.test(t) ? t : t + '.'; };
  // Times are the reviewer's own: their locale's clock (12- or 24-hour) in their time zone. Each carries its exact date,
  // time and zone (`datetime`, and on hover); one that stands alone, outside another control, is a button that shows the
  // exact time in place and back. `place` names where it sits ('upd', 'w:<id>'…), so only that time turns, even when
  // another shows the same instant, and it stays turned through redraws; `hid` is a word read before it, not shown.
  // A relative time is given as its wording (whenShort or whenLong), so it can move on in place (retime).
  const hm = d => inFormat(d, { hour: 'numeric', minute: '2-digit' });
  const sentWhen = ms => { const d = new Date(ms); return d.toDateString() === new Date().toDateString() ? hm(d) : day(ms) + ', ' + hm(d); };
  const exact = ms => inFormat(new Date(ms), { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const exactShown = new Set();
  // How long ago is shown short and heard in full words ("3m ago" is "3 minutes ago"): a time you can tap is named in
  // words, and turned in place it is named by what it then shows.
  const UNIT = { s: 'second', m: 'minute', h: 'hour', d: 'day' };
  const agoWords = t => t.replace(/\b(\d+)([smhd]) ago\b/g, (_, n, u) => plural(+n, UNIT[u]) + ' ago');
  // A time's words: shown short and heard in full; inside a time you can tap, shown as they are (the button is named).
  const agoHtml = (text, plain) => plain || agoWords(text) === text ? esc(text) : spoken(text, agoWords(text));
  const nameTm = (x, now) => { if (agoWords(now) !== now) x.setAttribute('aria-label', ($('.vh', x)?.textContent || '') + agoWords(now)); else x.removeAttribute('aria-label'); };
  // How long since a quiet task was heard from: hours and days ago, past a week the date.
  const heardWhen = t => since(t) || dateAt(t);
  const AGO = { s: whenShort, l: whenLong, h: heardWhen };
  const stamp = (ms, lead, rel, place, hid) => {
    const ago = typeof rel === 'function' ? Object.keys(AGO).find(k => AGO[k] === rel) : '';
    if (typeof rel === 'function') rel = rel(ms);
    const key = place ? place + '@' + ms : '', on = !!key && exactShown.has(key), ex = exact(ms), text = lead + (on ? ex : rel);
    const t = '<time datetime="' + new Date(ms).toISOString() + '" title="' + esc(ex) + '"' + (ago ? ' data-ago="' + ago + '"' + (lead ? ' data-lead="' + esc(lead) + '"' : '') : '') + '>' + agoHtml(text, !!key) + '</time>';
    return key ? '<button type="button" class="tm" data-act="exact" data-tm="' + esc(key) + '" data-rel="' + esc(lead + rel) + '" data-ex="' + esc(lead + ex) + '"' + (on ? ' data-on' : '')
      + (agoWords(text) !== text ? ' aria-label="' + esc((hid || '') + agoWords(text)) + '"' : '') + '>'
      + (hid ? '<span class="vh">' + esc(hid) + '</span>' : '') + t + '</button>' : t;
  };
  // A row whose value is a time that says its own word ("Ran Dec 4, 8:10 PM") hides the row's word from screen readers,
  // so it is heard once.
  const saysOwn = v => /^<button type="button" class="tm"[^>]*><span class="vh">/.test(v) ? ' aria-hidden="true"' : '';
  // A sent time inside a line of words: the line escaped, its time a stamp with the word before it ("Sent 4:05 PM").
  const timed = (text, ms, place) => {
    const w = sentWhen(ms), i = text.indexOf(w); if (i < 0) return esc(text);
    const lead = /(\S+ )?$/.exec(text.slice(0, i))[0];
    return esc(text.slice(0, i - lead.length)) + stamp(ms, lead, w, place) + esc(text.slice(i + w.length));
  };
  const toggleExact = b => {
    const key = b.dataset.tm, on = !exactShown.has(key); if (on) exactShown.add(key); else exactShown.delete(key);
    $$('[data-act="exact"][data-tm="' + CSS.escape(key) + '"]').forEach(x => {
      const t = $('time', x), now = on ? x.dataset.ex : x.dataset.rel; if (t) t.textContent = now; x.toggleAttribute('data-on', on);
      nameTm(x, now);
    });
    say(agoWords(on ? b.dataset.ex : b.dataset.rel));      // the button's own words changed under the focus: said, not left silent
  };
  // Drawn again in place: what had the keyboard's focus keeps it, found by its time's place, else its action and order.
  const paint = (el, html) => {
    if (el.innerHTML === html) return;
    const ctl = 'button, a, summary, [tabindex]', a = document.activeElement, had = !!a && a !== el && el.contains(a);
    const at = had ? $$(ctl, el).indexOf(a) : -1, tm = had ? a.dataset.tm || '' : '', act = had ? a.dataset.act || '' : '';
    el.innerHTML = html;
    if (!had) return;
    const xs = $$(ctl, el), same = (tm && xs.find(x => x.dataset.tm === tm)) || (xs[at] && (xs[at].dataset.act || '') === act ? xs[at] : xs.find(x => act && x.dataset.act === act));
    if (same) same.focus({ preventScroll: true });
  };
  const hash = t => { let h = 5381; for (const ch of String(t)) h = (Math.imul(h, 33) + ch.codePointAt(0)) >>> 0; return h.toString(36); };

  // ---------- Details: technical evidence, closed unless the reviewer opens it ----------
  // Opening or closing one is remembered on this device for its own tab (Review and Work apart: the owner's
  // call) and becomes how that tab's Details start on the next visit; where the page can't keep anything (a frame that
  // refuses storage), every Details starts closed.
  // Time and cost's Round by round keeps its own (cost:), apart from Work's pieces, whose ids are anyone's words.
  const TAB = { c: 'review', w: 'work', cost: 'cost' };
  const tabOf = id => TAB[String(id).split(':')[0]] || 'review';
  // The one setting Review and Work shared in the first build of 0.4.0 becomes where each of them starts, once.
  const shared = keptWord('supersteward.details', ['open', 'closed'], 'details');
  if (shared) { ['review', 'work'].forEach(t => { if (device.get('supersteward.details.' + t) === null) device.set('supersteward.details.' + t, shared); }); device.drop('supersteward.details'); }
  const startOpen = Object.fromEntries(Object.values(TAB).map(t => [t, keptWord('supersteward.details.' + t, ['open', 'closed'], 'details') === 'open']));
  const detailsState = new Map();    // a Details the reviewer opened or closed on this visit keeps that when Work redraws
  // Its summary, the same everywhere: an icon, a label ("Details", or on Work "Worked 41m"), a hint, a chevron last.
  // A Details that repeats says whose it is to a screen reader (o.whose: "for <title>"), so a list of the page's
  // controls never reads the same "Details" ten times.
  const whose = w => (w ? '<span class="vh"> ' + esc(w) + '</span>' : '');
  // Two of one title differ by their place on the page, "Details for Header colours (2 of 2)", as two sends in one minute do.
  const twin = (n, m) => (m > 1 ? ' (' + n + ' of ' + m + ')' : '');
  const details = (id, inner, o = {}) => {
    if (!inner) return '';
    const open = detailsState.has(id) ? detailsState.get(id) : startOpen[tabOf(id)];
    return '<details class="more" data-id="' + esc(id) + '" data-was="' + (open ? 'open' : 'closed') + '"' + (open ? ' open' : '') + '><summary>' + ic(o.icon || 'code') + '<span>' + (o.label || 'Details') + whose(o.whose) + '</span>'
      + (o.hint ? '<span class="hint">' + esc(o.hint) + '</span>' : '') + ICON.chev + '</summary><div class="more-body">' + inner + '</div></details>';
  };
  // A file list or a steps fold the reviewer opened stays open when Work redraws (each minute, or when a newer record arrives).
  const openFiles = new Set(), openRaw = new Set();     // and a raw record (Work's Details), by its piece
  document.addEventListener('toggle', ev => {
    const d = ev.target;
    if (d.matches?.('details.more')) {
      if (d.open === (d.dataset.was === 'open')) return;     // as drawn: not the reviewer's doing
      d.dataset.was = d.open ? 'open' : 'closed'; detailsState.set(d.dataset.id, d.open);
      device.set('supersteward.details.' + tabOf(d.dataset.id), d.open ? 'open' : 'closed');
    } else if (d.matches?.('details.rdo')) { if (d.open !== (d.dataset.was === 'open')) { d.dataset.was = d.open ? 'open' : 'closed'; detailsState.set(d.dataset.id, d.open); if (d.open) { fillRound(d.dataset.id); playIn(d); } }   // a round: for this visit only
    } else if (d.matches?.('details.step')) { if (d.open !== (d.dataset.was === 'open')) { d.dataset.was = d.open ? 'open' : 'closed'; detailsState.set(d.dataset.id, d.open); }
    } else if (d.matches?.('details.fold-p, details.rds-old')) { d.dataset.was = d.open ? 'open' : 'closed'; detailsState.set(d.dataset.id, d.open);
    } else if (d.matches?.('details.files[data-id], details.raw[data-id], details.steps[data-id], details.tech[data-id]')) { const s = d.classList.contains('raw') ? openRaw : openFiles; if (d.open) s.add(d.dataset.id); else s.delete(d.dataset.id); }
  }, true);

  // ---------- new since you looked, on any of the reviewer's devices ----------
  // One quiet word: New on a card or a piece of work the reviewer hasn't had on screen, Updated on a piece of work whose
  // state, note, summary, next step, checks or findings changed since it was last on screen. What has been on screen is
  // kept on the device and on the page (the db's "seen" record, joined with what other devices kept), so a card read on
  // the phone isn't New on the laptop. The first visit is where looking starts: when neither the device nor the page
  // has kept anything, everything it knows when it opens counts as seen, once, and work that arrives or changes while it
  // is open is marked (A8). After that an item counts as seen once most of it has been on screen: 60% of the card or row,
  // or of the screen when it is taller than the screen; its word stays until the page is opened again, unless the page
  // says, as it opens, that another device has seen it. A card that has an answer shows no New (the reviewer answered
  // it, here or elsewhere). Where the page can't keep anything on the device or on the page, nothing is marked.
  const SEEN = 'supersteward.seen.' + hash(TITLE);
  // Its shape, here and on the page: the cards seen (key: 1), the work seen (id: the signature it had then) and the last
  // look (While you were away): when, and every piece of work as it stood then. Marks kept before 0.11 have no last look.
  const seenOk = v => keptObj(v) && allOf(v.c, x => typeof x === 'number') && allOf(v.w, x => typeof x === 'string') && (v.a === undefined || (keptObj(v.a) && typeof v.a.at === 'number' && allOf(v.a.w, x => typeof x === 'string')));
  const seenRec = (() => { const v = keptRead(SEEN, seenOk, 'seen'); return v ? { c: toDict(v.c), w: toDict(v.w), a: v.a || null } : null; })();
  let firstLook = !seenRec;
  const seenHere = seenRec || { c: dict(), w: dict(), a: null };
  // What makes a piece of work Updated: its state and words, its checks, findings and evidence, and its git state (a
  // new commit or a merge alone counts: the owner, round 11).
  // What a piece of work shows, in the shape the viewer takes: before and after, or after alone; null when there is none.
  const showOf = x => {
    const s = x && x.show && typeof x.show === 'object' ? x.show : {};
    const options = [['before', 'Before'], ['after', 'After']].map(([id, label]) => ({ ...s[id], id, label }))
      .filter(o => typeof o.src === 'string' && (o.type === 'image' || o.type === 'video') && num(o.w) > 0 && num(o.h) > 0);
    return options.length ? { showWork: x.id, title: x.title, options } : null;
  };
  const gitSig = g => (g && typeof g === 'object' ? [g.branch, g.pushed, g.merged, g.pr && g.pr.state, g.changes && g.changes.files, g.head].map(v => String(v ?? '')).join('/') : '');
  const workSig = x => hash([x.status, x.title, x.note, x.summary, x.next, JSON.stringify(x.checks || null), x.checksStale === true ? 1 : 0, JSON.stringify(x.findings || null), x.reopened, x.reason, JSON.stringify(x.evidence || null), gitSig(x.git), ...(showOf(x) ? [showOf(x).options.map(o => o.hash).join()] : [])].map(v => String(v ?? '')).join('\u0001'));
  const words = new Map();           // this visit's word for each item ('c:<card>' or 'w:<work>'), kept once it's seen
  // The work seen as this page opened, here or on another device (id: every signature it was seen with). The page draws
  // the record it was built with before the live one arrives, so a piece seen since the build differs from what is drawn
  // first: when a record brings a piece as they last saw it, it has nothing new. A piece looked at since, as a live
  // record has it, is no longer judged by how it was then.
  const opened = new Map();
  const openedAs = w => { for (const [id, sig] of Object.entries(w)) opened.set(id, new Set([...(opened.get(id) || []), sig])); };
  openedAs(seenHere.w);
  const seenBefore = () => {
    let any = false;
    // A first visit's first live record is part of what it opens with, though it says more than the build did.
    if (firstLook && !workHeard) for (const x of [...workItems(), ...upNext()]) if (baselined) { seenHere.w[x.id] = workSig(x); words.delete('w:' + x.id); any = true; }
    for (const x of workItems()) {
      const sig = workSig(x), k = 'w:' + x.id;
      if (!(opened.get(x.id) || new Set()).has(sig)) continue;
      if (own(seenHere.w, x.id) !== sig) { seenHere.w[x.id] = sig; any = true; }
      if (words.delete(k)) $$('[data-seen="' + CSS.escape(k) + '"]').forEach(m => m.remove());
    }
    if (any) keepSeen();
  };
  let keepAt = 0;
  // Written a moment later (at once when the page goes away), joined with what another tab of this page kept meanwhile;
  // only the newest 400 of each kind.
  const trim = o => Object.fromEntries(Object.entries(o).slice(-400));
  const withLook = (o, a) => (a ? { ...o, a } : o);
  const writeSeen = () => {
    clearTimeout(keepAt); keepAt = 0;
    const now = keptRead(SEEN, seenOk, 'seen');
    device.set(SEEN, JSON.stringify(withLook({ c: trim({ ...(now && now.c), ...seenHere.c }), w: trim({ ...(now && now.w), ...seenHere.w }) }, joinLook(seenHere.a, now && now.a))));
    pushMarks();
  };
  const keepSeen = () => { if ((device.ok || marksIn) && !keepAt) keepAt = setTimeout(writeSeen, 300); };
  // Joined with another device's marks: a card seen anywhere is seen; for a piece of work, the signature it has now wins
  // (seen as it is), else this device's.
  // The page's record of another shape is set aside on this device, and written over with marks of the right one.
  const marksOk = v => { if (v === null || v === undefined || seenOk(v)) return !!v; setAside('marks.' + SEEN.slice(18), 'seen', v); return false; };
  const joinMarks = (mine, theirs) => {
    const now = Object.fromEntries(workItems().map(x => [x.id, workSig(x)])), w = { ...toDict(theirs.w), ...mine.w };
    for (const [k, v] of Object.entries(toDict(theirs.w))) if (v === own(now, k)) w[k] = v;
    return withLook({ c: trim({ ...toDict(theirs.c), ...mine.c }), w: trim(w) }, joinLook(mine.a, theirs.a));
  };
  // Kept on the page a moment after it changes here (read first, then joined, as answers are); on leaving, written at
  // once from what was read last. Marks are a convenience: a write that fails leaves this device's own, nothing else.
  let marksIn = false, marksDb = false, marksAt = 0, marksRead = null;
  const pushMarks = (now = false) => {
    if (!marksIn || !marksDb || viewOnly || !canWrite || (now && !marksRead)) return;      // never written blind over another device's
    clearTimeout(marksAt); marksAt = 0;
    const go = async () => { try { const got = now ? marksRead : await store.seenMarks(); marksRead = joinMarks(seenHere, marksOk(got) ? got : { c: {}, w: {} }); await store.keepMarks(marksRead); } catch (e) {} };
    if (now) go(); else marksAt = setTimeout(go, 1500);
  };
  // The page's marks, as it opens: joined in; when this device had none but the page has, this is not a first look, and
  // what neither has seen is New; when this device had marks, what another device has seen since is no longer marked.
  let marksLate = 0;
  const takeMarks = got => { clearTimeout(marksLate);
    if (marksIn) return;
    marksIn = true;
    if (marksOk(got)) {
      openedAs(toDict(got.w));
      marksRead = joinMarks(seenHere, got);
      Object.assign(seenHere.c, marksRead.c); Object.assign(seenHere.w, marksRead.w); seenHere.a = marksRead.a || null;
      if (firstLook) {
        firstLook = false;
        DATA.cards.forEach(c => { const el = document.getElementById('item-' + c.key), tt = el && $('.dec-body > h2.title .tt', el);
          if (tt && !$('.new', tt)) { const h = cardMark(c); if (h) { tt.insertAdjacentHTML('beforeend', h); const m = $('.new', tt); m.hidden = !ready || !['', null, undefined, false, 'note'].includes(kindOf(c, get(c.key))); watchSeen(el); } } });
      } else {
        for (const [k, w] of [...words]) {
          const id = k.slice(2), x = k.startsWith('w:') && workItems().find(v => v.id === id);
          if (k.startsWith('c:') ? has(seenHere.c, id) : x && own(seenHere.w, id) === workSig(x)) { words.delete(k); $$('[data-seen="' + CSS.escape(k) + '"]').forEach(m => m.remove()); }
        }
      }
      safely(rerender);
      if (loaded) safely(() => foldLeft(!activeKey && scrollY < 1));      // read on another device: one line here too
    }
    baseline(); keepSeen();
    marksDone = true; safely(comeBack);
  };
  let baselined = false;
  const baseline = () => {           // the first visit: everything it knows when it opens counts as seen, once
    if (!firstLook || !(device.ok || marksIn) || baselined) return;
    baselined = true;
    DATA.cards.forEach(c => { seenHere.c[c.key] = 1; });
    [...workItems(), ...upNext()].forEach(x => { seenHere.w[x.id] = workSig(x); });
    keepSeen();
  };
  // What I heard from you is read once each of its notes, and any picture under them, has had its own moment on screen
  // (0.4 s, one after another from the top of those in sight; a second at least for them all), or once the reviewer folds
  // it; then it folds to one line, here and on their other devices. The mark is for these words: a line that says something
  // new is unread, and open. Scrolling past it is not reading; answering a question, or sending, is: whoever goes on to
  // the decisions is done with it (the owner, round 21).
  const readKey = c => 'h:' + c.key + ':' + hash(c.line), isRead = c => recap(c) && has(seenHere.c, readKey(c)), readNow = new Set();
  const markRead = c => { if (!recap(c) || isRead(c)) return; seenHere.c[readKey(c)] = 1; readNow.add(c.key); keepSeen(); };
  const heardOut = () => DATA.cards.forEach(markRead);
  const unread = new Map(), READ_STEP = 200;            // each unread card: how long a row takes, and its rows still to read with the time each has had
  let readTimer = 0, readAt = 0;
  const clearOf = el => { const r = el.getBoundingClientRect(); return r.height > 0 && r.bottom <= innerHeight - (bar.hidden ? 0 : Math.max(0, barH)) + 1 && r.bottom > topEdge(); };
  const readOn = () => {
    const now = performance.now(), dt = readAt && $('#viewer').hidden ? Math.min(now - readAt, 2 * READ_STEP) : 0; let on = false; readTimer = readAt = 0;      // behind an opened picture nothing is read
    if (document.visibilityState === 'visible') for (const [key, { each, rows }] of unread) {
      const c = itemsById.get(key), row = isRead(c) ? null : [...rows.keys()].find(el => el.isConnected && clearOf(el.matches('.opts[data-slider] .media') ? $('.ba', el.closest('.opts').parentElement) || el : el));
      if (isRead(c)) { rows.forEach((_, el) => endSight.unobserve(el)); unread.delete(key); }
      if (!row) continue;
      on = true; const had = rows.get(row) + dt; rows.set(row, had);
      if (had >= each) { rows.delete(row); endSight.unobserve(row); if (!rows.size) { unread.delete(key); markRead(c); } }
    }
    if (on) { readAt = now; readTimer = setTimeout(readOn, READ_STEP); }
  };
  const reading = () => { if (!readTimer) readOn(); };
  const endSight = typeof IntersectionObserver === 'function' ? new IntersectionObserver(reading, { threshold: [0, .5, 1] }) : null;
  const watchRead = () => { if (endSight) DATA.cards.filter(c => recap(c) && !isRead(c)).forEach(c => { const rows = $$('ul.heard > li, .media', document.getElementById('item-' + c.key)); if (rows.length) { unread.set(c.key, { each: Math.max(400, 1000 / rows.length), rows: new Map(rows.map(el => [el, 0])) }); rows.forEach(el => endSight.observe(el)); } }); };
  document.addEventListener('visibilitychange', reading);
  const markHtml = (id, word) => (word ? '<span class="gap">\u2002</span><span class="new" data-seen="' + esc(id) + '"><span class="vh">, </span>' + word + '<span class="vh"> since you looked</span></span>' : '');
  const cardMark = c => {
    if (firstLook) return '';
    const k = 'c:' + c.key;
    if (!has(seenHere.c, c.key) && !words.has(k)) words.set(k, 'New');
    return markHtml(k, words.get(k));
  };
  const workMark = x => {
    if (firstLook && !baselined) return '';         // a first visit marks nothing before it has looked (nor where nothing can be kept)
    const k = 'w:' + x.id, had = own(seenHere.w, x.id);
    if (had === undefined) words.set(k, 'New');
    else if (had !== workSig(x) && words.get(k) !== 'New') words.set(k, 'Updated');
    return markHtml(k, words.get(k));
  };
  // On screen: 60% of the card or row in sight (of the screen, for one taller than it) while the page is in front, the
  // part under Send's bar (E1) or under the tabs stuck at the top not counted. One partly in sight is looked at again as
  // the page scrolls.
  const seenRow = el => el.closest('#view-review > .dec, #view-work :is(.w, .up)') || el;
  const nearly = new Set();
  const navEl = $('.nav');
  const enough = el => {
    let under = 0; try { under = el.closest('#view-review') && !bar.hidden ? Math.max(0, barH) : 0; } catch (e) {}
    const r = el.getBoundingClientRect(), low = innerHeight - under, high = navEl ? Math.max(0, navEl.getBoundingClientRect().bottom) : 0;
    if (!r.height || low - high <= 0) return false;
    return Math.max(0, Math.min(r.bottom, low) - Math.max(r.top, high)) / Math.min(r.height, low - high) >= 0.6;
  };
  const markSeen = el => {
    const id = el.dataset.seenRow; if (!id) return;
    onScreen.unobserve(el); nearly.delete(el);
    if (id.startsWith('c:')) seenHere.c[id.slice(2)] = 1;
    else { const x = findWork(id.slice(2)); if (x) { seenHere.w[x.id] = workSig(x); if (progressLive) opened.delete(x.id); } }
    keepSeen();
  };
  const onScreen = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => {
    for (const e of es) {
      if (!e.isIntersecting) { nearly.delete(e.target); continue; }
      if (document.visibilityState === 'visible' && enough(e.target)) markSeen(e.target); else nearly.add(e.target);
    }
  }, { threshold: Array.from({ length: 21 }, (_, i) => i / 20) }) : null;
  let nearlyRaf = 0;
  const lookAgain = () => { if (nearlyRaf || !(nearly.size || unread.size)) return; nearlyRaf = requestAnimationFrame(() => { nearlyRaf = 0; if (document.visibilityState !== 'visible') return; reading(); [...nearly].forEach(el => { if (!el.isConnected) nearly.delete(el); else if (enough(el)) markSeen(el); }); }); };
  addEventListener('scroll', lookAgain, { passive: true }); addEventListener('resize', lookAgain);
  const watchSeen = root => { if (onScreen) $$('[data-seen]', root).forEach(m => { const el = seenRow(m); el.dataset.seenRow = m.dataset.seen; onScreen.unobserve(el); onScreen.observe(el); }); };
  const unwatchSeen = root => { if (onScreen) $$('[data-seen]', root).forEach(m => onScreen.unobserve(seenRow(m))); };

  // ---------- while you were away ----------
  // What changed since the reviewer last looked, on any device, said once at the top of both tabs. The last look is kept
  // with the marks above: when it was, and each piece of work as it stood (its signature, its state, whether its checks
  // failed). It moves on with every record that comes while they look, so what changed under their eyes is never told,
  // and stops as the page is hidden or closed. News counts as told once the panel's heading has been on screen, or it was
  // closed: until then those pieces stay as they were last looked at, and are told again. Once Claude has started a newer
  // round, this page can't show what changed: it stops looking, and leaves the news to the page that can.
  const AWAY = 30 * 60e3, AWAY_OPEN = 60e3;      // an open tab: half an hour; the page opened again: a minute, so a reload is no absence
  const awayEl = $('#away'), untold = new Set();
  let looking = false, owed = true, back = false, marksDone = false, liveDone = false, leftAt = 0, cameAt = 0, touched = false, awayOpen = false, awayIO = null, awayFrom = null;
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(t => addEventListener(t, () => { touched = true; }, { capture: true, passive: true }));
  const failing = x => { const c = x.checks; return !!c && typeof c === 'object' && num(c.run) > 0 && (num(c.passed) || 0) < c.run; };
  const lookAs = x => [workSig(x), x.status, failing(x) ? 'failing' : ''].join(' ');
  // Two devices' last looks: the later one's time (never one from a clock that runs ahead), and a piece either has seen as
  // it is now counts as seen, so nothing is told on the laptop that the phone told.
  const joinLook = (p, q) => {
    if (!p || !q) return p || q || null;
    const [old, late] = p.at > q.at ? [q, p] : [p, q], w = { ...toDict(old.w), ...toDict(late.w) };
    for (const x of workItems()) { const v = lookAs(x); if (own(old.w, x.id) === v) w[x.id] = v; }
    return { at: Math.max(0, ...[p.at, q.at].filter(t => t <= Date.now() + 60e3)), w: trim(w) };
  };
  const look = () => {
    const had = seenHere.a, w = dict();
    // Those up next too, though never told: one that starts later is then "Now in progress", not new.
    for (const x of [...workItems(), ...upNext()]) { const v = untold.has(x.id) ? own(had.w, x.id) : lookAs(x); if (v !== undefined) w[x.id] = v; }
    const same = !!had && stable(toDict(had.w)) === stable(w);
    seenHere.a = { at: untold.size ? had.at : Date.now(), w };
    if (!same) keepSeen();
  };
  // The panel was seen, or closed. On a page that has stopped looking only its own pieces count as told, and the time stays.
  const awayTold = () => {
    const ids = [...untold]; untold.clear(); if (looking) return look();
    if (!ids.length || !seenHere.a) return;
    const w = { ...toDict(seenHere.a.w) }; for (const x of workItems()) if (ids.includes(x.id)) w[x.id] = lookAs(x);
    seenHere.a = { at: seenHere.a.at, w }; keepSeen();
  };
  // Leaving, only when that was is written, beside the marks as they are kept (writeSeen has the rest when it is due).
  const leaveLook = () => {
    if (!looking) return; look(); looking = false; leftAt = Date.now();
    if (keepAt) return;
    const now = keptRead(SEEN, seenOk, 'seen'); if (now) device.set(SEEN, JSON.stringify(withLook(now, joinLook(seenHere.a, now.a))));
    pushMarks();
  };
  // What happened to one piece since the last look, in the page's words; null for nothing, or what they have seen since.
  const newsOf = (x, a, old = opened.get(x.id)) => {
    const was = own(a.w, x.id), isNew = was === undefined && !old, s = STATUS[x.status];
    if (was === lookAs(x) || (old && old.has(workSig(x)))) return null;
    const moved = !!s && (isNew || (was !== undefined && was.split(' ')[1] !== x.status)), broke = failing(x) && !/ failing$/.test(was || ''), over = x.status === 'done' || x.status === 'dropped';
    const what = [isNew ? 'New' : '', !moved ? '' : isNew ? s.toLowerCase() : over ? s : 'Now ' + s[0].toLowerCase() + s.slice(1), broke ? 'checks failed' : moved && x.status === 'done' && noChecks(x) ? 'not checked' : ''].filter(Boolean).join(', ');
    return { x, k: moved ? x.status : 'updated', what: capital(what || 'Updated'), rank: (x.status === 'waiting' ? 0 : x.status === 'stuck' ? 1 : broke ? 2 : moved ? 3 + ['done', 'review', 'working', 'dropped'].indexOf(x.status) : 9) + (moved ? 0 : .5) };
  };
  const awayLine = n => gl(rowState(n.x)) + '<span><b>' + esc(n.x.title || n.x.id) + '</b>\u2002<span class="aw-w">' + esc(n.what) + '</span></span>';
  const awayRow = n => '<li><a href="#work" data-act="to-work" data-id="' + esc(n.x.id) + '">' + awayLine(n) + '</a></li>';
  const awayParts = news => { const n = k => news.filter(v => v.k === k).length; return [...ORDER, 'updated'].filter(n).map(k => ({ k, n: n(k), word: k === 'updated' ? 'updated' : k === 'waiting' ? (n(k) === 1 ? 'needs you' : 'need you') : STATUS[k].toLowerCase() })); };
  const awayCounts = parts => parts.map(p => '<li data-k="' + p.k + '">' + (p.k === 'updated' ? ic('pen') : gl(p.k)) + '<span><b>' + p.n + '</b> ' + p.word + '</span></li>').join('');
  const drawAway = (news, a) => {
    const parts = awayParts(news), at = a.at;
    awayFrom = { a, old: new Map(news.map(v => [v.x.id, new Set(opened.get(v.x.id))])), had: new Set(opened.keys()) };
    news.sort((p, q) => p.rank - q.rank || (when(q.x.updated) || 0) - (when(p.x.updated) || 0));
    const rest = news.length - 5, since = at ? 'since ' + sentWhen(at) : '';
    awayOpen = false; untold.clear(); news.forEach(v => untold.add(v.x.id));
    awayEl.innerHTML = '<div class="aw-h"><h2 id="h-away" tabindex="-1">While you were away</h2>' + (since ? '<span class="aw-t">' + timed(since, at) + '</span>' : '') + '<button type="button" class="icon aw-x" data-act="away-close" aria-label="Close what changed while you were away" title="Close">' + ic('x') + '</button></div>'
      + '<ul class="aw-n">' + awayCounts(parts) + '</ul>'
      + '<ul class="aw-l">' + news.slice(0, 5).map(awayRow).join('') + '</ul>'
      + (rest > 0 ? '<ul class="aw-l aw-more" id="aw-more" hidden>' + news.slice(5).map(awayRow).join('') + '</ul><button type="button" class="btn ghost small toggle" data-act="away-more" aria-expanded="false" aria-controls="aw-more">' + ic('down') + '<span>And ' + rest + ' more</span></button>' : '');
    return 'While you were away' + (since ? ', ' + since : '') + ': ' + parts.map(p => p.n + ' ' + p.word).join(', ') + '.';
  };
  // It pushes the page down only as the reviewer arrives, before they have touched anything. Later, or with the page
  // scrolled past its place, what they are reading stays where it is and a message offers to show it.
  const showAway = (news, a) => {
    const view = views[document.body.dataset.view], y0 = view.getBoundingClientRect().top, under = navEl.getBoundingClientRect().bottom;
    const arriving = !touched && y0 >= under && performance.now() - cameAt < 3000, words = drawAway(news, a);
    clearTimeout(workNewsAt); workNewsAt = 0; workBefore = null;      // the same news, not said twice
    awayEl.hidden = false;
    if (!arriving) scrollBy({ top: view.getBoundingClientRect().top - y0, behavior: 'instant' });
    const h = $('#h-away'), r = h.getBoundingClientRect();
    if (r.top >= under - 1 && r.bottom <= innerHeight) say(words);
    else toast(words, () => { h.scrollIntoView({ block: 'center', behavior: reduce.matches ? 'auto' : 'smooth' }); h.focus({ preventScroll: true }); }, 'Show');
    awayIO?.disconnect(); if (!('IntersectionObserver' in window)) return awayTold();
    awayIO = new IntersectionObserver(es => { if (document.visibilityState === 'visible' && es.some(e => e.isIntersecting)) { awayIO.disconnect(); awayTold(); } }, { threshold: 1 }); awayIO.observe(h);
  };
  const awayTab = () => $('.tabs a[aria-current="page"]')?.focus({ preventScroll: true });
  const emptyAway = () => { awayIO?.disconnect(); awayFrom = null; awayEl.hidden = true; awayEl.innerHTML = ''; };
  const closeAway = () => { emptyAway(); awayTold(); awayTab(); };
  // Taken away by the page, not by the reviewer: what they read stays where it is, and the focus keeps a place.
  const dropAway = () => {
    if (awayEl.hidden) return;
    const view = views[document.body.dataset.view], y0 = view.getBoundingClientRect().top, on = awayEl.contains(document.activeElement);
    emptyAway(); scrollBy({ top: view.getBoundingClientRect().top - y0, behavior: 'instant' }); if (on) awayTab();
  };
  // While it is open its lines and counts keep up with their tasks, each where it stands; no other task joins them, as
  // that one changed under their eyes. One back as it was says Updated; one gone from the record goes.
  const freshAway = () => {
    if (!awayFrom) return;
    const { a, old, had } = awayFrom, by = new Map(workItems().map(x => [x.id, x])), view = views[document.body.dataset.view], y0 = view.getBoundingClientRect().top, off = awayEl.getBoundingClientRect().bottom <= navEl.getBoundingClientRect().bottom;
    const news = [...old].filter(([id]) => by.has(id)).map(([id, sigs]) => newsOf(by.get(id), a, had.has(id) ? sigs : null) || { x: by.get(id), k: 'updated', what: 'Updated' });
    for (const id of old.keys()) if (!by.has(id)) { old.delete(id); untold.delete(id); const li = $('.aw-l a[data-id="' + CSS.escape(id) + '"]', awayEl)?.parentElement; if (li?.contains(document.activeElement)) awayTab(); li?.remove(); }
    if (!news.length) return dropAway();
    const m = $('#aw-more'), b = m && $('[data-act="away-more"]', awayEl); if (b && !m.children.length) { m.remove(); b.remove(); } else if (b && !awayOpen) $('span', b).textContent = 'And ' + m.children.length + ' more';
    news.forEach(n => paint($('.aw-l a[data-id="' + CSS.escape(n.x.id) + '"]', awayEl), awayLine(n))); paint($('.aw-n', awayEl), awayCounts(awayParts(news)));
    if (off) scrollBy({ top: view.getBoundingClientRect().top - y0, behavior: 'instant' });
  };
  const moreAway = b => { awayOpen = !awayOpen; const m = $('#aw-more'); if (awayOpen) plays(awayEl); m.hidden = !awayOpen; b.setAttribute('aria-expanded', awayOpen); $('svg', b).classList.toggle('flip', awayOpen); $('span', b).textContent = awayOpen ? 'Show fewer' : 'And ' + m.children.length + ' more'; };
  // Once the marks and the first live record are in (or have had their time), and the page is in front.
  const comeBack = () => {
    if (!owed || newerRound || document.visibilityState !== 'visible' || !marksDone || !liveDone) return;
    const a = seenHere.a, news = a && Date.now() - a.at >= (back ? AWAY : AWAY_OPEN) ? workItems().map(x => newsOf(x, a)).filter(Boolean) : [];
    owed = false; looking = true;
    if (news.length) showAway(news, a); else if (back) dropAway();
    look();
  };
  // Back to an open tab. After half an hour the page's marks and Claude's record are read afresh first: another device
  // may have told it, and a computer that slept has missed what came.
  const cameBack = () => {
    if (owed) { cameAt = performance.now(); return comeBack(); }
    if (looking) return;
    if (Date.now() - leftAt < AWAY) { looking = true; return look(); }
    if (!untold.size) dropAway();       // told before this absence
    back = owed = true; touched = false; cameAt = performance.now();
    seenHere.a = joinLook(seenHere.a, keptRead(SEEN, seenOk, 'seen')?.a);      // another tab of this page may have been looked at
    const read = f => within(Promise.resolve().then(f), 5000).catch(() => null);
    Promise.all([read(() => store.seenMarks()), read(() => store.progressNow())]).then(([m, v]) => {
      if (marksOk(m)) { openedAs(toDict(m.w)); seenHere.a = joinLook(seenHere.a, m.a); safely(seenBefore); }
      if (isObj(v)) applyProgress(v);
      safely(comeBack);
    });
  };

  // ---------- where it is in the code ----------
  // Each link opens the file at its line in a new tab; work that isn't pushed has no address yet and says so.
  // A path that breaks only after a slash: each part is one box (page.css, .pn).
  const pathBreaks = p => String(p).split('/').map((x, i, a) => '<span class="pn">' + esc(x) + (i < a.length - 1 ? '/' : '') + '</span>').join('<wbr>');
  const codeLink = c => {
    if (!c || typeof c.path !== 'string') return '';
    const at = num(c.line) ? ':' + c.line + (num(c.end) ? '–' + c.end : '') : '', label = c.label ? '<em>' + esc(c.label) + '</em>' : '';
    const body = ICON.file + '<span class="p">' + pathBreaks(c.path) + (at ? '<span class="l">' + at + '</span>' : '') + '</span>' + label;
    const url = https(c.url);
    return url ? '<li><a href="' + esc(url) + '" target="_blank" rel="noopener" title="Open in a new tab">' + body + ICON.out + '</a></li>'
      : '<li><span class="local">' + body + (c.local ? '<em>Only on this computer</em>' : '') + '</span></li>';
  };
  const codeLinks = list => (Array.isArray(list) && list.length ? '<ul class="code" aria-label="Where this is in the code">' + list.map(codeLink).join('') + '</ul>' : '');

  // ---------- decisions ----------
  const fmtDur = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  // A note has a label you can see above it, which stays while typing, and which names, to a screen reader, the decision
  // and the option it is for. Where the note asks something ("What needs to change?"), the question is that label: it
  // stays while they type, and the field's own grey text is empty. It is described by its state: Saving…, Saved, or Not
  // saved and why (setState).
  // What this card's note asks whatever is in it, or nothing: Decide later asks what would help, the rest is noteAsks.
  const questionOf = (c, s) => { const q = s.verdict === 'later' ? 'What would help you decide? (optional)' : noteAsks(c, { ...s, note: '' }); return q === 'Add a note' ? '' : q; };
  const noteLabel = (c, o, ask) => (o ? 'Your note<span class="note-on"> on ' + esc(optName(c, o)) + '</span><span class="vh">, in “' + esc(c.title) + '”</span>'
    : ask ? esc(ask) + '<span class="vh">, your note on “' + esc(c.title) + '”</span>' : 'Your note<span class="vh"> on “' + esc(c.title) + '”</span>');
  // More room for a long note: the field at half the window's height, until Less room; kept by note while the page is open.
  const roomy = new Set(), roomOf = () => Math.round(Math.min(420, Math.max(240, innerHeight / 2)));
  const roomFace = on => ic(on ? 'less-room' : 'more-room');
  const noteRoom = b => {
    const box = b.closest('.note'), ta = $('textarea', box), on = !roomy.has(ta.id);
    if (on) roomy.add(ta.id); else roomy.delete(ta.id);
    box.toggleAttribute('data-room', on); b.innerHTML = roomFace(on); syncTools(box); grow(ta);
    if (on) { ta.focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest', behavior: reduce.matches ? 'auto' : 'smooth' }); }      // clear of the bar at the bottom
  };
  const NOTE_HINT = 'Add a note';      // in every empty note box, whatever its label asks
  const noteBlock = (c, o, value) => {
    const key = c.key, wait = !ready && cardKeys.has(key), ro = wait || viewOnly, id = 'nt-' + key + (o ? '.' + o.id : ''), ask = o ? '' : questionOf(c, get(key));
    return '<div class="note"' + (!o && recap(c) && !noteText(value) ? ' hidden' : '') + ' data-item="' + esc(key) + '"' + (o ? ' data-opt="' + esc(o.id) + '"' : '') + (roomy.has(id) ? ' data-room' : '') + '>'
      + '<label class="note-l" for="' + esc(id) + '">' + noteLabel(c, o, ask) + '</label>'
      + '<div class="field"><textarea id="' + esc(id) + '" rows="1" placeholder="' + (viewOnly ? '' : wait ? 'Loading your answers…' : NOTE_HINT) + '" aria-describedby="st-' + esc(id) + '"' + (ro ? ' readonly' : '') + '>' + esc(value) + '</textarea>'
      + '<div class="tools"><button type="button" class="btn ghost small" data-act="tidy" hidden>' + ICON.wand + 'Improve</button>'
      + '<button type="button" class="btn ghost icon" data-act="note-room" hidden>' + roomFace(roomy.has(id)) + '</button>'
      + '<button type="button" class="btn ghost icon mic" data-act="mic" aria-label="Speak your note" title="Speak your note" hidden' + (wait ? ' disabled' : '') + '>' + ICON.mic + '</button></div></div>'
      + '<div class="partial" aria-live="polite"></div>'
      + '<div class="note-foot"><span class="count"></span><span class="dict"></span><span class="why" aria-live="polite"></span><span class="state" id="st-' + esc(id) + '"></span><button type="button" class="btn ghost small" data-act="tidy-undo" hidden>' + ic('undo') + '<span>Undo rewrite</span></button></div>'
      + '<div class="tidy" hidden></div></div>';
  };
  // A card's film never starts by itself: its badge is a button of its own beside the picture's (one button never holds
  // another), which plays it in place, once and without sound.
  const filmBtn = (o, name) => '<button type="button" class="dur-b" data-act="film" data-name="' + esc(name) + '" aria-label="' + esc('Play ' + name) + '"><span class="dur">' + ICON.play + fmtDur(o.dur) + '</span></button>';
  const syncFilm = v => {
    const b = v.closest('.film')?.querySelector(':scope > .dur-b'); if (!b) return;
    const on = !v.paused && !v.ended;
    b.setAttribute('aria-label', (on ? 'Pause ' : 'Play ') + b.dataset.name + (v.ended ? ' again' : ''));
    $('use', b).setAttribute('href', on ? '#i-pause' : '#i-play');
  };
  for (const e of ['play', 'pause', 'ended']) document.addEventListener(e, ev => { if (ev.target instanceof HTMLVideoElement) syncFilm(ev.target); }, true);
  // One film plays at a time.
  const playFilm = b => {
    const v = $('video', b.parentElement); if (!v) return;
    if (!v.paused && !v.ended) return v.pause();
    $$('#view-review video').forEach(x => { if (x !== v) x.pause(); });
    v.play().catch(e => { if (e?.name !== 'AbortError') toast('Couldn’t play this film. Tap the picture to open it full screen.'); });
  };
  // A card's picks are a radio group on a "one" card and a group of checkboxes on a "many" card. Space or Enter picks
  // (they are buttons), and picking a chosen one again clears it. Each is named by its option, never by its state:
  // aria-checked says whether it's picked. A radio group is one stop in the Tab order (the chosen one, else the first),
  // and the arrow keys move between its radios without picking. Claude's pick is never chosen for the reviewer.
  const pickRole = c => (c.mode === 'many' ? 'checkbox' : 'radio');
  // A group says how many to pick (heard, first in it), and each option where it sits: Option 2 of 4.
  const groupAttrs = c => ' role="' + (c.mode === 'many' ? 'group' : 'radiogroup') + '" aria-labelledby="t-' + esc(c.key) + '" aria-describedby="how-' + esc(c.key) + '"';
  const howMany = c => '<span class="vh" id="how-' + esc(c.key) + '">' + (c.mode === 'many' ? 'Pick any' : 'Pick one') + '</span>';
  const sits = (i, n) => ' aria-posinset="' + (i + 1) + '" aria-setsize="' + n + '"';
  const optName = (c, o) => o.label || 'option ' + (c.options.indexOf(o) + 1);
  // A list of choices is one stop for Tab, as any set of radio buttons; under pictures and wordings each Pick is a stop of
  // its own, among its tile's other buttons (the owner, round 21: Tab went past them). The arrows move between either.
  const stop = (c, id) => { if (c.mode !== 'one' || !c.choices.length) return ''; const ids = c.choices.map(x => x.id), s = get(c.key); return ' tabindex="' + (id === (ids.find(x => s.picks.includes(x)) || ids[0]) ? 0 : -1) + '"'; };
  // A radio ring on a one-answer card, a box on a many-answer card; picked, it fills with the accent and a check.
  const pickMark = (c, on) => (c.mode === 'many' ? (on ? 'box-on' : 'box') : (on ? 'picked' : 'pick'));
  const pickInner = (c, on) => gl(pickMark(c, on)) + '<span>' + (on ? 'Picked' : 'Pick') + '</span>';
  // Pick is described by the words it would pick (on a card of wordings), where picking leads, and "Your version".
  const wdId = (c, o) => 'wd-' + c.key + '.' + o.id;
  const pickBy = (c, o, mine) => [o.type === 'text' ? esc(wdId(c, o)) : '', o.means ? toId(c, o) : '', mine ? yoursId(c, o) : ''].filter(Boolean).join(' ');
  const pickBtn = (c, o, on) => '<button type="button" class="btn small" data-act="pick" role="' + pickRole(c) + '" aria-checked="' + on + '" aria-label="' + esc('Pick ' + optName(c, o)) + '"' + sits(c.options.indexOf(o), c.options.length) + stop(c, o.id)
    + (pickBy(c, o) ? ' aria-describedby="' + pickBy(c, o, versionOn(c, get(c.key), o)) + '"' : '') + (canEdit(c.key) ? '' : ' disabled') + '>' + pickInner(c, on) + '</button>';
  // The Tab stop moves to the radio given (the arrow keys), else to the chosen one, else stays where it was.
  const rove = (group, to) => {
    const rs = $$('[data-act="choose"][role="radio"]', group); if (!rs.length) return;
    const t = to || rs.find(b => b.getAttribute('aria-checked') === 'true') || rs.find(b => b.tabIndex === 0) || rs[0];
    rs.forEach(b => { b.tabIndex = b === t ? 0 : -1; });
  };
  document.addEventListener('keydown', ev => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const b = ev.target.closest?.('[role="radio"]'), g = b && b.closest('[role="radiogroup"]'); if (!g) return;
    const rs = $$('[role="radio"]', g).filter(x => !x.disabled && !x.closest('.tile[data-edit]')), i = rs.indexOf(b), k = ev.key;
    const j = k === 'ArrowRight' || k === 'ArrowDown' ? i + 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? i - 1 : k === 'Home' ? 0 : k === 'End' ? rs.length - 1 : null;
    if (j === null || i < 0) return;
    ev.preventDefault();
    const to = rs[(j + rs.length) % rs.length]; rove(g, to); to.focus();
  });
  // Words Claude is unsure of are a button in running text: Enter and Space press them, as they do any button.
  document.addEventListener('keydown', ev => {
    if ((ev.key !== 'Enter' && ev.key !== ' ') || ev.altKey || ev.ctrlKey || ev.metaKey || !ev.target.matches?.('[data-act="unsure"]')) return;
    ev.preventDefault(); if (!ev.repeat) ev.target.click();
  });
  const picksOnTiles = c => c.mode !== 'none' && !c.choices.length;
  const LET = i => (i > 25 ? LET(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
  const kbd = i => '<span class="key" aria-hidden="true">' + LET(i) + '</span>';
  // A note on an option: beside Pick, an icon button named in words; with no Pick beside it, the words show too.
  const noteName = (o, has) => (has ? 'Your note on ' : 'Add a note on ') + (o.label || 'this');
  // A card with one picture has one note box, the card's: its picture offers none of its own, unless one is saved on it.
  const noteId = (c, o) => 'tn-' + c.key + '.' + o.id;
  const noteBtn = (c, o, has) => {
    const alone = !picksOnTiles(c);
    return '<button type="button" class="btn ghost small ' + (alone ? 'alone' : 'tool') + ' note-btn" data-act="note-toggle" aria-expanded="' + has + '" aria-controls="' + esc(noteId(c, o)) + '"' + (!has && o.type !== 'text' && c.options.length === 1 ? ' hidden' : '') + (alone ? '' : ' aria-label="' + esc(noteName(o, has)) + '" title="' + esc(noteName(o, has)) + '"') + '>'
      + ic('note') + '<span>' + (has || !alone ? 'Note' : 'Add a note') + '</span></button>';
  };
  // A note that arrived (saved elsewhere, or just written) opens its field, and its button says there's a note.
  const syncNoteBtn = (b, has) => {
    const t = b.closest('.tile'), c = t && itemsById.get(t.dataset.item), o = c && c.options.find(x => x.id === t.dataset.opt); if (!o) return;
    b.setAttribute('aria-expanded', 'true'); if (has) b.hidden = false;
    if (b.hasAttribute('aria-label')) { b.setAttribute('aria-label', noteName(o, has)); b.title = noteName(o, has); } else { const w = $('span', b); if (w) w.textContent = has ? 'Note' : 'Add a note'; }
  };
  // A still or film's button says Loading picture or Loading film, in words and as busy, until it has loaded; then it is
  // named for what it opens and what Claude says it shows (`alt`, for whoever can't see it). Couldn't load and Try again come later (mediaFailed); its name and words are kept on it
  // (data-name, data-what) for when it is tried again.
  const shownIn = o => (o.label || '') + (o.alt ? (o.label ? ': ' : '') + o.alt : '') + (o.drew || '');      // a picture's or film's words: its label, what it shows, the marks on it
  let mediaN = 0;
  const mediaBtn = (act, attrs, name, what, film) => {
    const id = 'mw-' + (++mediaN), kind = film ? 'film' : 'picture';
    return '<button type="button" class="media" data-act="' + act + '"' + attrs + ' aria-label="' + esc(name) + '" data-name="' + esc(name) + '" data-what="' + esc(what || '') + '" data-kind="' + kind + '" aria-busy="true" aria-describedby="' + id + '">'
      + '<span class="wait" id="' + id + '">Loading ' + kind + '…</span><span class="zoom" aria-hidden="true">' + ic('scan') + '</span>';      // it opens larger (page.css: always on touch; with a mouse on hover and focus)
  };
  // ---------- the version sent back ----------
  // A card asked again after Needs changes, or after a pick with a note, holds the very picture or film that was judged
  // (supersteward.py's sent_back): a switch under the new one shows it in its place, for looking only. It is no part of the
  // answer or the card's signature.
  const wasOf = (c, o) => {
    const m = c.was && own(c.was.options, o.id); if (!m || (m.type !== 'image' && m.type !== 'video')) return null;
    const says = c.was.round + (c.was.sentBack ? ', sent back' : c.was.picked ? ', your pick' : ', as you saw it');
    // The marks they sent on that very picture (checked as a send's are): there to look at, never the page's own (drawn).
    const marks = m.type === 'image' && num(m.w) > 0 && num(m.h) > 0 && markupFits({ [o.id]: m.marks }, { options: [{ id: o.id, type: 'image' }] }) ? m.marks : null;
    return { ...m, marks, drew: marks ? ', with the ' + (marks.length === 1 ? 'mark' : marks.length + ' marks') + ' you drew' : '', id: 'was:' + o.id, was: o.id, says, label: (c.options.length > 1 && o.label ? o.label + ' · ' : '') + says };
  };
  // Drawn as Mark up draws them. The drawing takes the picture's own shape and is fitted as the picture is (cover: the
  // slider's fill their frame), so each mark lies where it was at any size, in a frame of another shape too. That shape is
  // the loaded picture's: a photo a phone stored on its side is shown turned, and the build knows only its size as stored.
  const sentMarks = (o, cover) => (o.marks ? '<svg class="marks" data-sent viewBox="0 0 ' + o.w + ' ' + o.h + '"' + (cover ? ' preserveAspectRatio="xMidYMid slice"' : '') + ' aria-hidden="true" focusable="false"><g transform="scale(' + o.w / 1000 + ' ' + o.h / 1000 + ')">' + o.marks.map(strokeSvg).join('') + '</g></svg>' : '');
  const fitSent = img => {
    const m = img.nextElementSibling, w = img.naturalWidth, h = img.naturalHeight; if (!w || !h || !m?.matches('svg[data-sent]')) return;
    m.setAttribute('viewBox', '0 0 ' + w + ' ' + h); m.firstElementChild.setAttribute('transform', 'scale(' + w / 1000 + ' ' + h / 1000 + ')');
  };
  const wasSwitch = (c, o) => {
    const w = wasOf(c, o); if (!w) return '';
    return '<div class="seg was-sw" role="group" aria-label="' + esc('Version of ' + (o.label || 'this') + ' shown') + '">' + [['', 'Now'], ['1', w.says]].map(([v, t]) => '<button type="button" data-act="was" data-on="' + v + '" aria-pressed="' + !v + '">' + esc(t) + '</button>').join('') + '</div>';
  };
  // The earlier one lies over the new one, inside its frame, so nothing moves; put up once it has loaded. A film shows its
  // poster: it plays full screen. The new film stops while it is out of sight.
  const showWas = async (tileEl, on) => {
    const c = itemsById.get(tileEl.dataset.item), o = c.options.find(x => x.id === tileEl.dataset.opt), w = wasOf(c, o), box = $('.media', tileEl); if (!w || on === tileEl.hasAttribute('data-was')) return;
    tileEl.dataset.want = on ? '1' : '';
    if (on && !$('.was-p', box)) {
      const i = new Image(); i.alt = w.label + w.drew; i.src = w.type === 'video' ? w.poster : w.src;
      try { await i.decode(); } catch (e) { return toast('Couldn’t load the earlier ' + (w.type === 'video' ? 'film' : 'picture') + '. Try again in a moment.'); }
      if (!$('.was-p', box)) { const p = document.createElement('span'); p.className = 'was-p'; p.append(i); p.insertAdjacentHTML('beforeend', sentMarks(w)); fitSent(i); if (w.type === 'video') p.insertAdjacentHTML('beforeend', '<span class="dur">' + ICON.play + fmtDur(w.dur) + '</span>'); $('.tick', box).before(p); }
      if (tileEl.dataset.want !== '1') return;      // back to Now meanwhile
    }
    tileEl.toggleAttribute('data-was', on);
    $$('.was-sw button', tileEl).forEach(b => b.setAttribute('aria-pressed', (b.dataset.on === '1') === on));
    box.setAttribute('aria-label', on ? 'Open ' + w.label + ' full screen' + w.drew + (w.type === 'video' ? ' (film, ' + fmtDur(w.dur) + ')' : '') : box.hasAttribute('data-failed') ? 'Couldn’t load this ' + box.dataset.kind + '. Try again' : box.dataset.name);
    if (on) $('video', box)?.pause();      // the new film never plays out of sight
  };
  const tile = (c, o) => {
    const s = get(c.key), on = s.picks.includes(o.id);
    const note = own(s.notes, o.id) || '';
    // A text option is its words, in the serif Claude's own words use; a film or still opens full screen. A card's only
    // picture (often a side-by-side comparison) gets the whole row; a landscape one, two columns.
    const wide = o.type === 'text' ? '' : c.options.length === 1 ? ' solo' : o.w / o.h > 1.25 ? ' wide' : '';
    const body = o.type === 'text'
      ? '<div class="txt' + (o.code ? ' is-code' : '') + '">' + (o.code ? codeHead(c, o) : '') + '<span class="wd" id="' + esc(wdId(c, o)) + '" data-v="' + esc(versionOn(c, s, o)) + '">' + wordsHtml(c, s, o) + '</span><span class="tick">' + ICON.tick + '</span></div>'
      : mediaBtn('open', ' aria-haspopup="dialog" style="--ar:' + o.w + '/' + o.h + '"', 'Open ' + (o.label || 'this') + ' full screen' + (o.type === 'video' ? ' (film, ' + fmtDur(o.dur) + ')' : '') + (o.alt ? ': ' + o.alt : ''), o.label, o.type === 'video')
        + (o.type === 'video'
          ? '<video muted playsinline preload="metadata" poster="' + esc(o.poster) + '" src="' + esc(o.src) + '"></video>'
          : '<img loading="lazy" decoding="async" src="' + esc(o.src) + '" alt="' + esc(o.label) + '">')
        + '<span class="tick">' + ICON.tick + '</span></button>';
    const shown = o.type === 'text' ? body : (o.type === 'video' ? '<div class="film">' + body + filmBtn(o, optName(c, o)) + '</div>' : body) + wasSwitch(c, o);
    return '<figure class="tile' + wide + (o.type === 'text' ? ' text' : '') + '" data-item="' + esc(c.key) + '" data-opt="' + esc(o.id) + '"' + (on ? ' data-picked' : '') + (wide === ' solo' && o.h ? ' style="--solo-ar:' + (o.w / o.h).toFixed(3) + '"' : '') + '>'
      + (wasOf(c, o) ? '<div class="was">' + shown + '</div>' : shown)
      // One line under it: its letter when the pictures are what's picked, and its label (Claude's pick is said once,
      // in Claude's box above the options).
      // Always there, so the tiles of a row keep their rows: picture, caption, actions.
      + '<figcaption class="cap">' + (picksOnTiles(c) ? kbd(c.options.indexOf(o)) : '') + (o.label || o.means ? '<span class="label">' + esc(o.label) + toHtml(c, o) + '</span>' : '') + (editable(c, o) ? '<span class="yours" id="' + yoursId(c, o) + '"' + (versionOn(c, s, o) ? '' : ' hidden') + '></span>' : '') + '</figcaption>'
      + '<div class="tile-foot"><div class="row">' + (picksOnTiles(c) ? pickBtn(c, o, on) : '') + noteBtn(c, o, !!note) + (editable(c, o) ? editBtn(c, o) : '') + '</div>' + (editable(c, o) ? editFoot(c, s, o) : '')
      + '<div class="tile-note" id="' + esc(noteId(c, o)) + '"' + (note ? '' : ' hidden') + '>' + noteBlock(c, o, note) + '</div></div>'
      + '</figure>';
  };
  // The words Claude is unsure of, marked where they stand in the card's line or a wording: each a button in the running
  // text (a real button would never wrap with it), named with its why, which opens under its own paragraph. Found in what
  // was drawn, so Markdown round or in the words' place never matters. The build refuses words that can't be found; if
  // one still isn't, its doubt stands under the words in full, never dropped. Each why names its words: several may be open.
  // `of`: the text of Claude's the doubt was given for, where `src` is the reviewer's version of it: a doubt goes with its
  // words (rewritten, it is gone), and is never about words of theirs in another wording.
  const markUnsure = (c, src, html, of = src) => {
    const xs = (c.unsure || []).map((u, i) => [u, i]).filter(([u]) => src.includes(u.words) && of.includes(u.words)).sort(([a], [b]) => src.indexOf(a.words) - src.indexOf(b.words)); if (!xs.length) return html;
    const t = document.createElement('template'), same = w => w.replace(/\u2212/g, '-'); t.innerHTML = html;
    // The k-th place (from 0) these words are drawn, never inside another doubt's why: within one paragraph, though the
    // tint of changed words may cut them in several pieces.
    const find = (x, k) => {
      const walk = document.createTreeWalker(t.content, NodeFilter.SHOW_TEXT), runs = []; let n, was;
      while ((n = walk.nextNode())) { if (n.parentElement?.closest('.unsure-why')) continue; const box = n.parentElement?.closest('p, li, blockquote, td, div') || t; if (box !== was) runs.push([]); was = box; runs.at(-1).push(n); }
      for (const run of runs) {
        const all = same(run.map(n => n.data).join(''));
        for (let at = all.indexOf(x); at >= 0; at = all.indexOf(x, at + x.length)) if (!k--) {
          const g = document.createRange(), end = at + x.length; let from = 0;
          for (const n of run) { const to = from + n.data.length; if (at >= from && at < to) g.setStart(n, at - from); if (end > from && end <= to) g.setEnd(n, end - from); from = to; }
          return g;
        }
      }
      return null;
    };
    const last = new Map();                        // a paragraph's doubts open in the order they are read
    for (const [u, i] of xs) {
      const id = 'us-' + c.key + '.' + i, w = same(u.words), up = w.charAt(0).toUpperCase() + w.slice(1), y = document.createElement('div');
      y.className = 'unsure-why'; y.id = id; y.hidden = true;
      y.innerHTML = ic(EVIDENCE.unverified[0]) + '<span><b>Not sure of “' + esc(u.words) + '”</b>: ' + esc(sentence(u.why)) + '</span>';
      // A clause that starts a row is drawn with a capital: then it is the one with as many such before it as in the source.
      const got = find(w, 0) || find(up, same(src.slice(0, src.indexOf(u.words))).replace(/\]\([^)]*\)/g, ']').split(up).length - 1);
      if (!got) { y.hidden = false; t.content.append(y); continue; }
      const b = document.createElement('span'); b.className = 'unsure';
      for (const [k, v] of Object.entries({ role: 'button', tabindex: '0', 'data-act': 'unsure', 'aria-expanded': 'false', 'aria-controls': id, 'aria-label': u.words + ', not sure: ' + u.why })) b.setAttribute(k, v);
      b.append(got.extractContents()); got.insertNode(b);
      // Under its paragraph: inside a list's item or What I heard's words, after a paragraph, at the end of a wording.
      const box = b.closest('.h-d') || b.closest('li'), p = b.closest('p, blockquote'), under = last.get(box || p);
      if (under) under.after(y); else if (box) box.append(y); else if (p) p.after(y); else t.content.append(y);
      last.set(box || p, y);
    }
    return t.innerHTML;
  };
  // Opens or shuts one doubt, growing in its place, so only what is under it moves; at once with Reduce Motion.
  const toggleUnsure = b => {
    const y = document.getElementById(b.getAttribute('aria-controls')), on = b.getAttribute('aria-expanded') !== 'true'; if (!y) return;
    b.setAttribute('aria-expanded', on); y.getAnimations().forEach(a => a.cancel());
    if (on) y.hidden = false;
    if (reduce.matches) { y.hidden = !on; return; }
    const cs = getComputedStyle(y), shut = { height: '0px', marginTop: '0px', opacity: 0, overflow: 'hidden' }, open = { height: cs.height, marginTop: cs.marginTop, opacity: 1, overflow: 'hidden' };
    const a = y.animate(on ? [shut, open] : [open, shut], { duration: 180, easing: 'cubic-bezier(.2,0,0,1)' });
    if (!on) a.onfinish = () => { y.hidden = true; };
  };
  // ---------- before and after: two stills of one size, a line across one picture ----------
  // Offered only where one can lie over the other: exactly two stills of the same pixel size. It picks nothing. The
  // switch is kept while the page is open, never on the device, and the viewer keeps its own.
  const pairOf = os => (os && os.length === 2 && os.every(o => o.type === 'image' && num(o.w) > 0 && num(o.h) > 0) && os[0].w === os[1].w && os[0].h === os[1].h ? os : null);
  const slid = new Map(), viewerSlid = new Map(), lineAt = new Map();     // by pair: the switch on the page, the viewer’s, and how much of the second shows
  const cutOf = k => (lineAt.has(k) ? lineAt.get(k) : 50);
  const nameIn = (o, i) => o.label || 'option ' + (i + 1);
  const bothNames = pair => nameIn(pair[0], 0) + ' and ' + nameIn(pair[1], 1);
  const pairKey = c => (c.over ? 'o:' + c.key + '/' + c.over : c.showWork ? 'w:' + c.showWork : 'c:' + c.key);
  const pairFor = k => pairOf(((k[0] === 'w' ? showOf(workItems().find(x => x.id === k.slice(2))) : itemsById.get(k.slice(2))) || {}).options);
  const slideHtml = (k, pair) => {
    const v = cutOf(k), second = nameIn(pair[1], 1);
    return '<div class="ba" role="group" data-pair="' + esc(k) + '" data-kind="picture" aria-label="' + esc(bothNames(pair) + ', one over the other') + '" style="--ar:' + (pair[0].w / pair[0].h).toFixed(4) + ';--x:' + (100 - v) + '%">'
      + '<input type="range" class="ba-range" data-act="ba-range" min="0" max="100" step="1" value="' + v + '" aria-label="' + esc('How much of ' + second + ' shows') + '" aria-valuetext="' + v + '%">'
      + pair.map((o, i) => '<img class="ba-' + 'ab'[i] + '" loading="lazy" decoding="async" draggable="false" src="' + esc(o.src) + '" alt="' + esc(shownIn(o)) + '">' + sentMarks(o, true)).join('')      // the marks under the second picture, which covers them as it covers the first
      + '<span class="ba-line" aria-hidden="true"><span class="ba-grip">' + ic('prev') + ic('chev') + '</span></span>'
      + pair.map((o, i) => '<span class="ba-name ' + 'ab'[i] + '" aria-hidden="true">' + esc(nameIn(o, i)) + '</span>').join('')
      + '</div>';
  };
  // Both comes first: side by side, or one under the other on a phone. On the slider a drag moves the line, so the picture itself no longer opens full screen:
  // a button beside the switch does.
  const fullBtn = pair => '<button type="button" class="btn ghost small" data-act="ba-full" aria-haspopup="dialog">' + ic('scan') + '<span>Full screen<span class="vh">: ' + esc(bothNames(pair)) + '</span></span></button>';
  const baSwitch = (k, pair) => {
    const on = !!slid.get(k);
    return '<div class="ba-sw" data-pair="' + esc(k) + '"><span class="seg" role="group" aria-label="' + esc('Compare ' + bothNames(pair)) + '">'
      + [['', 'Both'], ['1', 'Slider']].map(([v, w]) => '<button type="button" data-act="ba-view" data-on="' + v + '" aria-pressed="' + (!!v === on) + '">' + w + '</button>').join('') + '</span>'
      + (on ? fullBtn(pair) : '') + '</div>' + (on ? slideHtml(k, pair) : '');
  };
  // A name fades once the line covers its side. Measured, as a name is as long as its label.
  const fitNames = box => {
    const W = box.clientWidth; if (!W) return;
    const x = W * (1 - cutOf(box.dataset.pair) / 100), [a, b] = $$('.ba-name', box);
    a.classList.toggle('gone', x < a.offsetLeft + a.offsetWidth); b.classList.toggle('gone', x > b.offsetLeft);
  };
  const baFit = typeof ResizeObserver === 'function' ? new ResizeObserver(es => es.forEach(e => (e.target.isConnected ? fitNames(e.target) : baFit.unobserve(e.target)))) : null;
  const watchBa = root => { if (baFit) $$('.ba', root).forEach(b => baFit.observe(b)); };
  // Every slider of one pair stands at the same place, on the page and full screen.
  const setCut = (k, value) => {
    const v = Math.min(100, Math.max(0, Math.round(value))); lineAt.set(k, v);
    $$('.ba[data-pair="' + CSS.escape(k) + '"]').forEach(box => {
      const r = $('.ba-range', box); box.style.setProperty('--x', (100 - v) + '%');
      if (+r.value !== v) r.value = v;
      r.setAttribute('aria-valuetext', v + '%'); fitNames(box);
    });
  };
  const cutAt = (box, clientX) => { const r = box.getBoundingClientRect(); if (r.width) setCut(box.dataset.pair, (1 - (clientX - r.left) / r.width) * 100); };
  document.addEventListener('input', ev => { if (ev.target.matches?.('.ba-range')) setCut(ev.target.closest('.ba').dataset.pair, +ev.target.value); });
  // The left and right arrows move the line the way they point, though the value counts the other way (how much of the
  // second shows). The range's other keys are its own.
  document.addEventListener('keydown', ev => {
    if (!ev.target.matches?.('.ba-range') || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const k = ev.target.closest('.ba').dataset.pair; ev.preventDefault(); setCut(k, cutOf(k) + (ev.key === 'ArrowLeft' ? 1 : -1));
  });
  // On the page, a mouse moves the line from where it goes down; a finger or pen once it has moved sideways, or with a
  // tap, so a swipe up or down stays a scroll (touch-action in page.css). Full screen, the viewer's stage does this.
  // Work can be drawn again under a drag, so it holds the pair and finds its frame afresh.
  let baDrag = null;
  const dragTo = (d, ev) => {
    const box = $('.view .ba[data-pair="' + CSS.escape(d.k) + '"]'); if (!box) return;
    if (!box.hasPointerCapture(ev.pointerId) && ev.type === 'pointermove') box.setPointerCapture(ev.pointerId);
    cutAt(box, ev.clientX);
  };
  document.addEventListener('pointerdown', ev => {
    const box = ev.target.closest?.('.view .ba'); if (!box || ev.button > 0 || ev.target.closest('button')) return;
    baDrag = { k: box.dataset.pair, id: ev.pointerId, x: ev.clientX, y: ev.clientY, on: false };
    if (ev.pointerType !== 'mouse') return;
    ev.preventDefault(); baDrag.on = true; box.setPointerCapture(ev.pointerId); cutAt(box, ev.clientX);
    $('.ba-range', box).focus({ preventScroll: true });
  });
  document.addEventListener('pointermove', ev => {
    const d = baDrag; if (!d || ev.pointerId !== d.id) return;
    if (!d.on) { const dx = Math.abs(ev.clientX - d.x); if (dx < 6 || dx <= Math.abs(ev.clientY - d.y)) return; d.on = true; }
    dragTo(d, ev);
  });
  for (const e of ['pointerup', 'pointercancel']) document.addEventListener(e, ev => {
    const d = baDrag; if (!d || ev.pointerId !== d.id) return; baDrag = null;
    if (!d.on && ev.type === 'pointerup' && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 10) dragTo(d, ev);
  });
  // Turned on or off in place: nothing else is drawn again, and the switch keeps its place under the reader.
  const setView = (sw, on) => {
    const k = sw.dataset.pair, pair = pairFor(k); if (!pair) return;
    const top = sw.getBoundingClientRect().top, root = document.documentElement;
    slid.set(k, on); root.dataset.still = '';
    $$('[data-act="ba-view"]', sw).forEach(b => b.setAttribute('aria-pressed', (b.dataset.on === '1') === on));
    const full = $('[data-act="ba-full"]', sw); if (on && !full) sw.insertAdjacentHTML('beforeend', fullBtn(pair)); else if (!on && full) full.remove();
    const next = sw.nextElementSibling;
    if (on && !next.matches('.ba')) { sw.insertAdjacentHTML('afterend', slideHtml(k, pair)); watchBa(sw.parentElement); }
    else if (!on && next.matches('.ba')) next.remove();
    // Side by side is the card's own tiles, keeping their captions and buttons under the slider, or Work's two pictures.
    const side = $(':scope > :is(.opts, .w-show)', sw.parentElement);
    if (side.matches('.w-show')) side.hidden = on; else side.toggleAttribute('data-slider', on);
    const d = sw.getBoundingClientRect().top - top; if (Math.abs(d) > 0.5) scrollBy({ top: d, behavior: 'instant' });
    requestAnimationFrame(() => delete root.dataset.still);
  };
  // Edit, on a wording's tile, and what stands under it: Done in place of Pick while the words are a field (startEdit), Back
  // to the original while they are the reviewer's, and one plain line when a version can't be one.
  const yoursId = (c, o) => 'yv-' + esc(c.key) + '.' + esc(o.id);
  const editBtn = (c, o) => '<button type="button" class="btn ghost small tool" data-act="edit" aria-label="' + esc('Edit ' + optName(c, o)) + '" title="' + esc('Edit ' + optName(c, o)) + '"' + (canEdit(c.key) ? '' : ' disabled') + '>' + ic('pen') + '<span>Edit</span></button>';
  const editFoot = (c, s, o) => '<div class="row ed-row" hidden><button type="button" class="btn small" data-act="edit-done">' + ic('check') + '<span>Done</span></button></div>'
    + '<button type="button" class="btn ghost small ed-back" data-act="edit-back"' + (versionOn(c, s, o) ? '' : ' hidden') + (canEdit(c.key) ? '' : ' disabled') + '>' + ic('undo') + '<span>Back to the original</span></button>'
    + '<p class="ed-msg" id="em-' + esc(c.key) + '.' + esc(o.id) + '"></p>';
  // The words that differ between wordings of one line are tinted, so the eye goes to the choice: of two, each shows what
  // the other lacks; of more, each is compared with the first, and the first shows what no other has; a version of the
  // reviewer's is compared with the wording it came from. Capitals and punctuation count. Only between versions of each
  // other (at least 40% of the words shared, in order): anywhere else nearly every word would be marked. Worked out once a
  // card (wordDiff). The tint is drawn behind the words and never in anything read out, copied or sent.
  const ALIKE = 0.4, marksOf = new WeakMap();
  const changedWords = (from, to) => {
    const segs = wordDiff(from, to); if (!segs) return null;
    const a = [], b = []; let same = 0;
    for (const x of segs) { if (x.same) x.same.forEach(() => { a.push(false); b.push(false); same++; }); else { x.del.forEach(() => a.push(true)); x.ins.forEach(() => b.push(true)); } }
    return same && same >= ALIKE * Math.max(a.length, b.length) ? [a, b] : null;
  };
  const cardMarks = c => {
    let m = marksOf.get(c); if (m) return m;
    marksOf.set(c, m = new Map());
    const [first, ...rest] = c.options.filter(o => o.type === 'text' && !o.code);
    for (const o of rest) {
      const d = changedWords(first.text, o.text); if (!d) continue;
      m.set(o.id, d[1]); m.set(first.id, m.has(first.id) ? m.get(first.id).map((x, i) => x && d[0][i]) : d[0]);
    }
    return m;
  };
  // Neighbouring words that changed share one mark, on the same line of the wording.
  const markWords = (text, on) => {
    if (!on) return esc(text);
    let h = '', open = false, i = 0, end = 0;
    for (const m of text.matchAll(/(\s*)(\S+)/g)) {
      const mark = on[i++];
      if (open && (!mark || m[1].includes('\n'))) { h += '</span>'; open = false; }
      h += esc(m[1]) + (mark && !open ? '<span class="df">' : '') + esc(m[2]);
      open = mark; end = m.index + m[0].length;
    }
    return h + (open ? '</span>' : '') + esc(text.slice(end));
  };
  // A wording that is code: its file with Copy, then its lines by their numbers in it, those that changed tinted as
  // changed words are, with an edge beside them, and said to have changed. Never for editing in place.
  const codeHead = (c, o) => '<div class="cd-h"><span class="cd-f">' + esc(o.code.file || 'Code') + '</span><button type="button" class="btn ghost small" data-act="copy-code" aria-label="' + esc('Copy the code of ' + optName(c, o)) + '">' + copyFace('Copy') + '</button></div>';
  const codeHtml = o => {
    const lines = o.text.split('\n'), from = o.code.from, changed = new Set(o.code.changed);
    return '<span class="cd" style="--n:' + String(from + lines.length - 1).length + 'ch">' + lines.map((t, i) => '<span class="cl"' + (changed.has(from + i) ? ' data-ch' : '') + '><span class="cn" aria-hidden="true">' + (from + i) + '</span><span class="ct">' + (changed.has(from + i) ? '<span class="vh">Changed: </span>' : '') + esc(t) + '</span></span>').join('') + '</span>';
  };
  const wordsHtml = (c, s, o) => {
    if (o.code) return codeHtml(o);
    const mine = versionOn(c, s, o); if (!mine) return markUnsure(c, o.text, markWords(o.text, cardMarks(c).get(o.id)));
    const d = changedWords(o.text, mine); return markUnsure(c, mine, markWords(mine, d && d[1]), o.text);
  };
  // After the options: None of these and Decide later, two more rows of the same kind, each glyph in a key tile where a
  // letter goes. They say only their names; what each does is said on hover and to a screen reader (the owner, 17 Dec:
  // less text, one size and spacing for every row). Pressed, each lights as a picked option does. Each comes with Undo.
  const VERDICT = { none: 'None of these', later: 'Decide later' };
  const VERDICT_D = { none: 'None of them works; say why in your note.', later: 'Keep it open; ' + esc(AGENT) + ' won’t act on it yet.' };     // HTML: AGENT escaped
  // Chosen, a row says so in a tick and a word, not by its fill alone (heard through its state, so hidden here).
  const CHOSEN = '<span class="sel-w" aria-hidden="true">' + ICON.tick + '<span>Picked</span></span>';
  const verdictBtn = (v, s, k) => {
    const on = s.verdict === v, id = 'v' + v[0] + '-' + k;
    return '<button type="button" class="btn opt verdict" data-act="verdict" data-v="' + v + '" aria-pressed="' + on + '" aria-label="' + VERDICT[v] + '" aria-describedby="' + id + '" title="' + VERDICT_D[v] + '"' + (canEdit(k) ? '' : ' disabled') + '>'
      + '<span class="key gk">' + gl(on ? v + '-on' : v) + '</span><span class="l">' + VERDICT[v] + '</span><span class="vh" id="' + id + '">' + VERDICT_D[v] + '</span>' + CHOSEN + '</button>';
  };
  const pickable = c => c.mode !== 'none' && (c.options.length > 0 || c.choices.length > 0);
  // What I heard from you: it informs and asks nothing, so its note is offered, not open, and it folds to its counts once
  // it is read.
  const recap = c => c.mode === 'none' && !!heardCounts(c.line);
  // A verdict card (built from mode "verdict"): finished work, Approve or Needs changes, one tap each. The two cover every
  // answer, so it offers no None of these and no note as the answer; Decide later stays. Needs changes asks for the note.
  const CHANGES = 'changes';
  const noteAsks = (c, s) => (c.approval && s.picks.includes(CHANGES) ? 'What needs to change?' : s.verdict === 'none' && !s.note.trim() ? 'What would work better? (optional)' : c.mode === 'none' ? (c.id === 'decided' ? 'Something to change? (optional)' : 'Anything to change?') : 'Add a note');
  // What counts: the moment a film note starts with is no note on its own (N3, noteText with the answer hash below);
  // picks and notes on options that are gone from the card no longer count (R5).
  const optsOf = c => (c.choices.length ? c.choices : c.options);
  const validPicks = (c, s) => s.picks.filter(id => optsOf(c).some(x => x.id === id));
  const liveNotes = (c, s) => Object.fromEntries(c.options.filter(o => noteText(own(s.notes, o.id))).map(o => [o.id, own(s.notes, o.id)]));
  // A wording that can be picked can be edited in place (startEdit): their words for it, or '' when they are the original's,
  // which is no version at all. A version of a wording that is gone, or that Claude has since taken up, no longer counts.
  // Their words are kept as the page and supersteward.py both hold them: no space around them, no control characters.
  const WORDS_MAX = 2000;
  const wording = t => String(t || '').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ' ').trim();
  const editable = (c, o) => o.type === 'text' && !o.code && picksOnTiles(c);
  const versionOn = (c, s, o) => { const t = editable(c, o) ? own(s.versions || {}, o.id) || '' : ''; return t && t !== wording(o.text) ? t : ''; };
  const liveVersions = (c, s) => toDict(Object.fromEntries(c.options.map(o => [o.id, versionOn(c, s, o)]).filter(([, t]) => t)));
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
  // Needs changes with nothing said about what: an answer that can go, never called ready or saved without saying so.
  const noReason = (c, s) => !!c.approval && validPicks(c, s).includes(CHANGES) && !anyNote(c, s) && !markupOf(c.key);
  // The card as the reviewer saw it when they answered, and what Claude changed in it since: the question, how many
  // answers it takes, each option (its words, and its picture, film or wording by content) and choice, Claude's pick,
  // the evidence, how easy it is to undo, what Claude does once it is answered, where each option leads and the words
  // Claude is unsure of. Answers saved before 0.6 carry no
  // signature and give no signal; those of 0.6's first build say what they knew (the question, the options and
  // Claude's pick), and only a real change there counts.
  const qNorm = t => String(t || '').normalize('NFC').replace(/\s+/g, ' ').trim();     // the words as written: marks count (C6)
  const evKey = e => (!e ? '' : typeof e === 'string' ? 'text:' + e : (e.state || '') + ':' + (e.how || ''));
  const snapOf = c => ({ sig: c.sig || '', q: hash(qNorm(c.title) + '\u0001' + qNorm(c.line)), m: c.mode, p: c.pick || '', e: evKey(c.evidence), r: c.reversible || '', a: c.action || '', t: Object.fromEntries([...c.options, ...c.choices].filter(x => x.means).map(x => [x.id, x.means])), ...(c.unsure ? { u: Object.fromEntries(c.unsure.map(u => [u.words, u.why])) } : {}),
    o: Object.fromEntries(c.options.map(x => [x.id, [x.label || '', hash([x.type || '', x.hash || x.src || '', x.text || ''].join('\u0001'))]])),
    ch: Object.fromEntries(c.choices.map(x => [x.id, x.label || ''])) });
  const readSnap = v => {
    if (!v || typeof v !== 'object' || typeof v.sig !== 'string' || !v.sig) return null;
    const str = t => (typeof t === 'string' ? t : ''), o = dict();
    for (const [k, a] of Object.entries(v.o && typeof v.o === 'object' ? v.o : {})) if (Array.isArray(a)) o[k] = [str(a[0]), str(a[1])];
    const s = { sig: v.sig, q: str(v.q), p: str(v.p), o };
    if (typeof v.m === 'string') { s.m = v.m; s.e = str(v.e); s.r = str(v.r); s.a = str(v.a); s.ch = dict(); for (const [k, x] of Object.entries(v.ch && typeof v.ch === 'object' ? v.ch : {})) s.ch[k] = str(x);
      s.t = dict(); for (const [k, x] of Object.entries(v.t && typeof v.t === 'object' ? v.t : {})) s.t[k] = str(x);
      if (v.u && typeof v.u === 'object') { s.u = dict(); for (const [k, x] of Object.entries(v.u)) s.u[k] = str(x); } }
    return s;
  };
  const EV_WORD = { verified: 'Verified', inferred: 'a guess', unverified: 'Not verified' };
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
    // What an option leads to, on an option that was there before: one added or removed is said above.
    if (v2) for (const [id, v] of Object.entries({ ...now.o, ...now.ch })) {
      const had = has(was.t || {}, id) ? was.t[id] : '', has2 = has(now.t, id) ? now.t[id] : '';
      if (had !== has2 && (has(was.o, id) || has(was.ch, id))) out.push(has2 ? 'What ' + name({ [id]: v }, id) + ' leads to is now: ' + has2 + '.' : name({ [id]: v }, id) + ' no longer says what it leads to.');
    }
    const all = sn => { const d = dict(); for (const [k, v] of Object.entries(sn.o || {})) d[k] = v; for (const [k, v] of Object.entries(sn.ch || {})) d[k] = [v]; return d; };
    const W = all(was), N = v2 ? all(now) : no;
    if ((was.p || '') !== now.p) out.push(was.p && now.p ? AGENT + '’s pick changed from ' + name(W, was.p) + ' to ' + name(N, now.p) + '.' : now.p ? AGENT + ' now suggests ' + name(N, now.p) + '.' : AGENT + ' no longer suggests ' + name(W, was.p) + '.');
    if (v2 && was.e !== now.e) out.push(evWord(was.e) !== evWord(now.e) ? 'The evidence is now ' + evWord(now.e) + ' (it was ' + evWord(was.e) + ').' : AGENT + '’s evidence changed.');
    if (v2 && was.r !== now.r) out.push(now.r === 'hard' ? 'It is now hard to undo.' : now.r === 'easy' ? 'It is now easy to change later.' : 'It no longer says how easy it is to undo.');
    if (v2 && (was.a || '') !== now.a) out.push(now.a ? 'What ' + AGENT + ' does once it is answered is now: ' + now.a + '.' : 'It no longer says what ' + AGENT + ' does once it is answered.');
    // What Claude is unsure of: a doubt added, its why changed, or one it no longer has.
    if (v2) {
      const wu = was.u || {}, nu = now.u || {};
      for (const [w, y] of Object.entries(nu)) if (!has(wu, w)) out.push(AGENT + ' is now not sure of “' + w + '”: ' + sentence(y)); else if (wu[w] !== y) out.push('Why ' + AGENT + ' is not sure of “' + w + '” is now: ' + sentence(y));
      for (const w of Object.keys(wu)) if (!has(nu, w)) out.push(AGENT + ' no longer marks “' + w + '” as not sure.');
    }
    return out.length ? out : v2 ? ['The card changed.'] : null;
  };
  // A card Claude changed after it was answered (or left for later): its answer as saved counts here, even when the
  // option it picked is gone (R5).
  // Any answer counts here, a note on an option alone too, and a pick left on a card that now asks only for a note (C6).
  const storedKind = (c, s) => (s.verdict === 'later' ? 'later' : s.verdict === 'none' || s.picks.length || noteOk(s) ? 'answer'
    : noteText(s.note) || Object.values(s.notes || {}).some(t => noteText(t)) ? (pickable(c) ? 'note' : 'answer') : '');
  const changedOf = c => { const s = get(c.key); return storedKind(c, s) ? changesOf(c, s) : null; };
  // What a pick rests on, in one of three states, each a word and its own icon (never colour alone); a plain line from
  // an earlier round still shows as it was written.
  const EVIDENCE = { verified: ['shield', 'Verified', 'good'], inferred: ['scan', 'A guess', 'neutral'], unverified: ['dashed', 'Not verified', 'neutral'] };
  // The state's word, and where it holds when not everywhere: "Verified in Chrome only".
  const evSays = e => EVIDENCE[e.state][1] + (e.where ? ' ' + e.where : '');
  const evidenceHtml = e => {
    if (!e) return '';
    if (typeof e === 'string') return '<span class="meta-i">' + ic('flask') + '<span>' + mdLine(e) + '</span></span>';
    const v = EVIDENCE[e.state]; if (!v) return '';
    return '<span class="meta-i" data-ev="' + e.state + '" data-tone="' + v[2] + '">' + ic(v[0]) + '<span><b>' + esc(evSays(e)) + '</b>' + (e.how ? ': ' + mdLine(e.how) : '') + '</span></span>';
  };
  const REVERSIBLE = { hard: 'Hard to undo' };      // an easy one is not said (the owner, round 19)
  // What picking it leads to, in one line under its name: its description, never part of its name.
  const toId = (c, x) => 'to-' + esc(c.key) + '.' + esc(x.id);
  const toHtml = (c, x) => (x.means ? '<small class="leads" id="' + toId(c, x) + '"' + (c.choices.length ? ' aria-hidden="true"' : '') + '>' + esc(x.means) + '</small>' : '');
  const toBy = (c, x) => (x.means ? ' aria-describedby="' + toId(c, x) + '"' : '');
  const choiceBtn = (c, x, on, i) => '<button type="button" class="btn opt" data-act="choose" data-choice="' + esc(x.id) + '"' + (c.mode === 'none' ? '' : ' role="' + pickRole(c) + '" aria-checked="' + on + '"' + sits(i, c.choices.length) + stop(c, x.id))
    + toBy(c, x) + (c.mode === 'none' || !canEdit(c.key) ? ' disabled' : '') + '>' + kbd(i) + '<span class="l">' + esc(x.label) + toHtml(c, x) + '</span>'
    + (c.mode === 'none' ? '' : CHOSEN) + '</button>';
  // Where a card stands, under its title: its place among the cards with something to pick ("2 of 5", "Decision 2 of 5"
  // to a screen reader), and on a many-pick card how many are picked, kept up by showAnswer. Nothing on a card with
  // nothing to pick, and no place when there is only one.
  const picksWord = (c, s) => validPicks(c, s).length + ' of ' + optsOf(c).length + ' picked';
  const posLine = (c, s) => {
    if (!pickable(c)) return '';
    const asks = DATA.cards.filter(pickable), many = c.mode === 'many', at = asks.length > 1;
    if (!at && !many) return '';
    return '<p class="dec-pos">' + (at ? '<span class="at"><span class="vh">Decision </span>' + (asks.indexOf(c) + 1) + ' of ' + asks.length + (many ? '<span class="vh">, </span>' : '') + '</span>' : '')
      + (at && many ? '<span class="sep" aria-hidden="true"> · </span>' : '') + (many ? '<span class="picked">' + picksWord(c, s) + '</span>' : '') + '</p>';
  };
  // The control that folds an open card (or an opened finished task) again: named Fold, described by the title.
  const foldUp = (act, ctl, by, shown) => '<button type="button" class="fold-up" data-act="' + act + '" aria-expanded="true" aria-controls="' + ctl + '" aria-label="Fold" aria-describedby="' + by + '" title="Fold"' + (shown ? '' : ' hidden') + '>' + ICON.chev + '</button>';
  // At the end of something long that opened: a bar its whole width that closes it, so nobody scrolls back up to do it.
  const closeBar = (act, ctl, word, title) => '<button type="button" class="btn end" data-act="' + act + '" aria-controls="' + ctl + '">' + ic('chev', 'chev') + '<span>' + esc(word) + (title ? '<span class="vh"> ' + esc(title) + '</span>' : '') + '</span></button>';
  // Where a card stands, as its glyph shows it: open, a draft, sent, settled, left for later, or changed since answered.
  const cardState = c => {
    const s = get(c.key), t = statusOf(c, s);
    if (t === CHANGED || t === CONFLICT) return 'changed';
    if (kindOf(c, s) === 'later') return 'later';
    return t === REPLIED ? 'settled' : t.startsWith('Sent') || t === 'Accepted in chat' ? 'sent' : t === UNSENT || t === NO_REASON || t === 'Not saved' || t === 'Saving…' || t === ON_DEVICE ? 'draft' : c.mode === 'none' ? 'info' : 'open';
  };
  // `from` quotes the reviewer: their words exactly as written, never formatted, with "You said:" before them unless they
  // name themselves ("Your note in round 3: …"). A long quote shows its first words; a tap or Enter shows it whole.
  const SELF_NAMED = /^(your?\b[^“"«:]{0,60}:)\s*/i, QUOTE_MAX = 100;
  const fromHtml = from => {
    const m = SELF_NAMED.exec(from), words = [...(m ? from.slice(m[0].length) : from)];
    if (words.length <= QUOTE_MAX) return '<p class="from">' + ic('note') + '<span>' + esc(m ? from : 'You said: ' + from) + '</span></p>';
    const head = (m ? m[1] : 'You said:') + ' ', first = words.slice(0, QUOTE_MAX - 10).join(''), at = first.lastIndexOf(' ');
    const cut = (at > 20 ? first.slice(0, at) : first).replace(/[\s,;:–—-]+$/, ''), short = head + cut + '…' + (/^“/.test(cut) && !cut.includes('”') ? '”' : '');
    return '<p class="from">' + ic('note') + '<button type="button" class="from-q" data-act="quote" aria-expanded="false" data-short="' + esc(short) + '" data-full="' + esc(head + words.join('')) + '"><span>' + esc(short) + '</span></button></p>';
  };
  const toggleQuote = b => { const on = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', on); b.firstElementChild.textContent = on ? b.dataset.full : b.dataset.short; };
  const card = c => {
    const s = get(c.key), k = esc(c.key), st = cardState(c), same = DATA.cards.filter(d => d.title === c.title && codeLinks(d.code));     // those with a Details to tell apart
    const pickLabel = c.pick ? ((c.choices.find(x => x.id === c.pick) || c.options.find(x => x.id === c.pick) || {}).label || '') : '';
    // Whether the decision is hard to undo, and what Claude's pick rests on: each an icon and its words.
    const meta = [REVERSIBLE[c.reversible] ? '<span class="meta-i">' + ic('lock') + '<span>' + esc(REVERSIBLE[c.reversible]) + '</span></span>' : '',
      evidenceHtml(c.evidence),
      // What Claude does once it is answered (approved, on a verdict card): said before the reviewer answers. Plain words.
      c.action ? '<span class="meta-i" data-action>' + ic('next') + '<span>' + (c.approval ? 'Once approved: ' : 'Once you answer: ') + esc(c.action) + '</span></span>' : ''].filter(Boolean);
    const tilesPick = picksOnTiles(c), metaHtml = meta.length ? '<p class="claude-meta">' + meta.join('') + '</p>' : '';
    const pair = pairOf(c.options), sliding = !!pair && !!slid.get(pairKey(c));
    const wordRows = c.options.length > 0 && c.options.every(o => o.type === 'text');
    const claudeHtml = c.pick && c.why ? '<div class="claude"><p class="suggest">' + SAYS + '<span>' + esc(AGENT) + ' suggests <b>' + esc(pickLabel || c.pick) + '</b></span></p><div class="why md">' + md(sentence(c.why)) + '</div></div>'
      : c.noPick ? '<p class="no-pick">No suggestion from ' + esc(AGENT) + '. ' + esc(sentence(c.noPick)) + '</p>' : '';
    return '<article class="dec" id="item-' + k + '" data-item="' + k + '" data-state="' + st + '">'
      // Folded once answered: the decision, the answer and where it stands on one row; opening it shows the card again.
      + '<h2 class="fold" hidden><button type="button" data-act="unfold" aria-expanded="false" aria-controls="body-' + k + '">' + gl(st) + '<span class="fold-l"><span class="fold-t">' + esc(c.title) + '</span><span class="fold-a"></span><span class="fold-n"></span><span class="fold-r"></span></span><span class="fold-s"></span>' + ICON.chev + '</button></h2>'
      // One tap from the folded row to its note (the owner, round 20): beside the row's own button, never inside it.
      + (pickable(c) ? '<button type="button" class="btn ghost small fold-note" data-act="fold-note" aria-describedby="t-' + k + '" hidden>' + ic('note') + '<span>Add a note</span></button>' : '')
      + '<div class="dec-body" id="body-' + k + '">'
      + '<h2 class="title" tabindex="-1">' + gl(st) + '<span class="tt"><span id="t-' + k + '">' + esc(c.title) + '</span><span class="vh st-word"></span>' + cardMark(c) + '</span></h2>'
      + foldUp('fold', 'body-' + k, 't-' + k)
      + posLine(c, s)
      // What Claude replied to the answer that stands, first on the opened card (syncFold).
      + '<div class="said-back" hidden></div>'
      + (c.from ? fromHtml(c.from) : '')
      // Asked before under the same id: what the reviewer said each time, oldest first, their words exactly as typed.
      // It informs; nothing in it is picked or sent (supersteward.py card_history).
      + ((c.earlier || []).length ? '<ul class="earlier" aria-label="Asked before">' + c.earlier.map(e => '<li class="from">' + ic('clock') + '<span><b>' + esc(e.round) + '</b>: ' + esc(e.outcome)
        + (Array.isArray(e.versions) ? e.versions.map(t => ', <span class="said">“' + esc(t) + '”</span>').join('') : '') + (e.note ? ', <span class="said">“' + esc(e.note) + '”</span>' : '') + '</span></li>').join('') + '</ul>' : '')
      + (c.line ? '<div class="line md">' + markUnsure(c, c.line, linePoints(c.line)) + '</div>' : '') + (c.live ? '<p class="live-note">' + mdLine(c.live) + '</p>' : '')
      // What changed since the reviewer answered (Claude's change), or on another device just before Send; filled in place.
      + '<div class="changed" role="note" hidden></div><div class="elsewhere" role="note" hidden></div><div class="conflict" role="note" hidden></div>'
      // How easy it is to undo and what the pick rests on come before the options, so they inform the choice (T6).
      + metaHtml
      // The piece of work it belongs to, where it stands and a way to its row on Work (syncLinks), kept up as the work moves.
      // Said once for cards in a row that belong to the same task: on the first of them.
      + (c.work && DATA.cards[order.get(c.key) - 1]?.work !== c.work ? '<div class="to-work" hidden></div>' : '')
      // The round of Work it asks about, one tap away; that round links back here.
      + (c.aboutRound ? '<p class="to-round" hidden></p>' : '')
      // Whether what the answer set going ran, has not run yet, or why it didn't: Claude's record, apart from the answer (runOf).
      + (c.action ? '<p class="claude-meta ran-line" hidden></p>' : '')
      // Claude's suggestion, a quiet box never picked for the reviewer, always stands right above the answers (the owner,
      // round 19): above the pictures, films or wordings where those are picked, else right above the choices.
      + (tilesPick ? claudeHtml : '')
      + (pair ? baSwitch(pairKey(c), pair) : '')
      + (c.options.length ? '<div class="opts' + (wordRows ? ' text' : pair ? ' two' : '') + '"' + (sliding ? ' data-slider' : '') + (tilesPick ? groupAttrs(c) : '') + '>' + (tilesPick ? howMany(c) : '') + c.options.map(o => tile(c, o)).join('') + '</div>' : '')
      + (tilesPick ? '' : claudeHtml)
      + (c.choices.length ? '<div class="choices"' + (c.mode === 'none' ? '' : groupAttrs(c)) + '>' + (c.mode === 'none' ? '' : howMany(c)) + c.choices.map((x, i) => choiceBtn(c, x, s.picks.includes(x.id), i)).join('') + '</div>' : '')
      // None of these and Decide later, and under them what was chosen, when it goes, and Undo while the card is open.
      + (pickable(c) ? '<div class="verdicts">' + (c.approval ? '' : verdictBtn('none', s, k)) + verdictBtn('later', s, k) + '<p class="v-note" hidden></p></div>' : '')
      + (recap(c) ? '<p class="note-add"' + (noteText(s.note) ? ' hidden' : '') + '><button type="button" class="btn ghost small quiet" data-act="add-note" aria-describedby="t-' + k + '">' + ic('note') + '<span>Something wrong? Add a note</span></button></p>' : '')
      + noteBlock(c, null, s.note)
      // A note answers a card that asks for a pick only when the reviewer says so (R1).
      + (pickable(c) && !c.approval ? '<p class="note-use" hidden><button type="button" class="btn ghost small quiet" data-act="use-note" aria-pressed="false" aria-describedby="t-' + k + '">' + gl('box') + '<span>Use my note as the answer</span></button></p>' : '')
      // Not saved, for the card as a whole, when no note's words are what didn't save (setState).
      + '<p class="card-st" data-tone="warn"></p>'
      + details('c:' + c.key, codeLinks(c.code), { whose: 'for ' + c.title + twin(same.indexOf(c) + 1, same.length) })
      + '</div></article>';
  };
  const views = { review: $('#view-review'), work: $('#view-work') };
  // Clear all my answers, at the end of Review: a quiet control, its confirm drawn by the page (see clearAll).
  const CLEAR_HTML = '<div class="clear-all" hidden><button type="button" class="btn act" data-act="clear-all" aria-expanded="false" aria-controls="clear-confirm" aria-describedby="clear-why" title="Start this page over. Anything you’ve sent, or started to send, stays.">' + ic('eraser') + '<span class="act-t">Clear all my answers</span></button><span id="clear-why" class="vh">Start this page over. Anything you’ve sent, or started to send, stays.</span>'
    + '<div id="clear-confirm" class="clear-confirm" role="group" aria-labelledby="clear-q" aria-describedby="clear-why" hidden><p id="clear-q"></p><div class="row"><button type="button" class="btn danger" data-act="clear-yes">Clear them</button><button type="button" class="btn ghost" data-act="clear-no">Keep them</button></div></div></div>';
  // The whole round as text to paste into any chat (copyHandoff): offered under the decisions, whatever the page can
  // save or send. Copying sends nothing; where the clipboard is refused, the text shows here, selected.
  const handoff = () => '<div class="handoff"><button type="button" class="btn act" data-act="copy-handoff" aria-describedby="handoff-why" title="Your answers, the evidence, branches and checks as text for any chat. Nothing is sent.">' + copyFace('Copy as text', 'copy', 'act-t') + '</button><span id="handoff-why" class="vh">Your answers, the evidence, branches and checks as text for any chat. Nothing is sent.</span>'
    + '<textarea class="copybox" readonly hidden aria-label="The round as text"></textarea></div>';
  const renderItems = () => {
    unwatchSeen(views.review);
    views.review.innerHTML = DATA.cards.length ? DATA.cards.map(card).join('') + CLEAR_HTML
      : '<div class="empty"><h2>Nothing to decide yet</h2><p>When ' + esc(AGENT) + ' adds decisions, open this page again to see them.</p></div>';     // the top line says there are none (E2)
    views.review.insertAdjacentHTML('beforeend', DATA.cards.length ? handoff() : '');
    $$('#view-review .new').forEach(m => { m.hidden = true; });       // shown once the saved answers say the card has none
    watchSeen(views.review); watchRead();
    growAll($$('#view-review .note textarea'));
    watchBa(views.review);
    syncAllTools();
    watchVideos(); renderBar(); renderSummary(); syncLinks();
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
    list.forEach((ta, i) => { const [h, min] = hs[i], big = roomy.has(ta.id), most = big ? roomOf() : 240; ta.style.height = (big ? most : Math.min(most, Math.max(min, h))) + 'px'; ta.style.overflow = h > most ? 'auto' : 'hidden'; });
  };

  // A card's film plays only when its button is pressed (playFilm). Out of sight it stops, and Reduce Motion turned on
  // meanwhile stops it too.
  let io = null;
  const watchVideos = () => {
    io?.disconnect();
    if (!('IntersectionObserver' in window)) return;
    io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) e.target.pause(); }));
    $$('#view-review video').forEach(v => io.observe(v));
  };
  reduce.addEventListener('change', () => { if (reduce.matches) $$('#view-review video').forEach(v => v.pause()); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { $$('video').forEach(v => v.pause()); saveNow(); leaveLook(); if (keepAt) writeSeen(); }
    else { watchVideos(); checkSend(); refreshAnswers(); watchSeen(document); safely(cameBack); }       // what another tab or device saved meanwhile joins in
  });
  addEventListener('pagehide', () => { saveNow(); leaveLook(); if (keepAt) writeSeen(); if (marksAt) pushMarks(true); });

  // ---------- routing ----------
  const ALIAS = { waiting: 'review', progress: 'work', plan: 'work', board: 'review', insights: 'review', rounds: 'work' };   // the addresses of earlier versions; Insights was removed
  const route = () => {
    const name = (location.hash || '#review').slice(1), view = views[ALIAS[name] || name] ? ALIAS[name] || name : 'review';
    const was = document.body.dataset.view;
    if (was && was !== view) leave(was);
    for (const [k, el] of Object.entries(views)) el.hidden = k !== view;
    $$('.tabs a').forEach(a => { if (a.getAttribute('href') === '#' + view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.body.dataset.view = view;
    if (view === 'work') { if (name === 'rounds') only.clear(); renderWork(); firstRounds(); if (name === 'rounds') $('#h-cost')?.scrollIntoView({ block: 'start' }); }
    bar.dataset.away = view === 'review' ? '' : '1'; renderBar();
    if (was && was !== view && name !== 'rounds') arrive(view, document.getElementById(name));
    placePill(!!was && was !== view); bandEdges();
    // The new tab's content fades in from 8 px toward where the reviewer is going (the tabs' order); the tab left goes
    // at once.
    if (was && was !== view && !reduce.matches) {
      const el = views[view], order = $$('.tabs a').map(a => a.getAttribute('href'));
      el.classList.remove('fade'); el.dataset.from = order.indexOf('#' + view) < order.indexOf('#' + was) ? 'prev' : 'next'; el.getBoundingClientRect(); el.classList.add('fade');
    }
  };
  addEventListener('hashchange', route);
  // Each tab keeps the reader's place while the other shows: what stood at the top of the screen (a card, a task, a round's
  // part, and the words in it), so whatever changed above it meanwhile, it stands there again. Kept by name, as Work is
  // drawn afresh each time it opens. One not seen yet opens at its top, right under the tabs.
  const PLACES = 'supersteward.places', places = new Map();
  const landmarks = view => (view === 'work' ? [...unitsOf()].map(([k, u]) => [k, u.el]) : $$('#view-review > [id]').filter(shows).map(el => [el.id, el]));
  const linesIn = el => $$('p, li, h2, h3, h4, dt, dd, tr, figure, button, summary', el).filter(shows);
  let roundAt = null;         // the open round being read when Work was last left, if any
  let past = null;            // where the stuck tabs end, for a reader scrolled past their own place: between the tabs the page is too short to tell
  const placeIn = view => {
    const top = topEdge(); past = views[view].parentElement.getBoundingClientRect().top < top ? top : null;
    if (view === 'work') roundAt = (scrollY >= 1 && $$('.rdo[open]', views.work).find(d => { const q = d.getBoundingClientRect(); return q.bottom > top && q.top < innerHeight / 2; })?.dataset.id) || null;
    if (scrollY < 1) return [];
    // Passed: less than a line of it is in sight, or only the bare foot of a task.
    const passed = (el, r) => r.bottom <= top + 12 || (r.top < top && el.matches('.w') && !linesIn(el).some(e => e.getBoundingClientRect().bottom > top + 12));
    const all = landmarks(view).map(([k, el]) => { const r = el.getBoundingClientRect(); return { k, el, r, gone: passed(el, r) }; });
    // The innermost thing that reaches over the edge, then what holds it, then what follows on, then what came before.
    const near = [...all.filter(u => u.r.top < top && !u.gone).reverse(), ...all.filter(u => u.r.top >= top), ...all.filter(u => u.r.top < top && u.gone).reverse()];
    // With the header gone, a group's heading or the row of states only stands over the task being read, and a new task
    // lands between them: whatever else is on the screen comes first. One far above says less still than what comes next.
    const nav = navEl.getBoundingClientRect(), late = u => (u.el.matches('.only, .group > h2, .group > .btn') ? (u.r.top < -innerHeight ? 3 : 1) : u.r.top >= innerHeight || u.gone ? 2 : 0);
    if (navEl.hasAttribute('data-stuck') || nav.bottom <= 0) near.sort((a, b) => late(a) - late(b));
    const list = near.slice(0, 40).map(u => ({ k: u.k, y: u.r.top })); if (!near.length || near[0].r.top >= top) return list;
    const ws = linesIn(near[0].el).filter(e => !e.matches('.rdo > summary')), at = ws.findLast(e => { const r = e.getBoundingClientRect(); return r.top < top && r.bottom > top; }) || ws.find(e => e.getBoundingClientRect().top >= top), same = at && ws.filter(e => e.textContent === at.textContent);
    return at ? [{ ...list[0], words: at.textContent, nth: same.indexOf(at), wy: at.getBoundingClientRect().top }, ...list.slice(1)] : list;
  };
  // A step Back or Forward scrolls the page for itself before the address is heard to change: the place is taken first.
  let left = null;
  const leave = view => { places.set(view, left || placeIn(view)); left = null; };
  addEventListener('popstate', () => {
    const was = document.body.dataset.view, name = (location.hash || '#review').slice(1), to = views[ALIAS[name] || name] ? ALIAS[name] || name : 'review';
    left = was && was !== to ? placeIn(was) : null;
  });
  const arrive = (view, to) => {
    const kept = places.get(view), by = d => { if (Math.abs(d) > .5) scrollBy({ top: d, behavior: 'instant' }); }, main = views[view].parentElement;
    barHeight();      // Send's room at the end of Review comes back before the page is scrolled into it
    if (view === 'review') growAll($$('.note textarea', views.review));      // a note that came while Review was hidden takes its room now
    if (to && views[view].contains(to)) to.scrollIntoView({ block: 'start', behavior: 'instant' });
    else if (kept && !kept.length) scrollTo({ top: 0, behavior: 'instant' });
    else {
      const here = kept && new Map(landmarks(view)), p = kept && kept.find(q => here.has(q.k)), el = p && here.get(p.k), at = p && p.words !== undefined && linesIn(el).filter(e => e.textContent === p.words)[p.nth];
      if (el) {
        by(at ? at.getBoundingClientRect().top - p.wy : el.getBoundingClientRect().top - p.y);
        if (el.getBoundingClientRect().bottom <= topEdge()) underNav(el);      // folded meanwhile: under the tabs, never above them
      } else if (past !== null) { by(main.getBoundingClientRect().top - past - 99); by(navEl.getBoundingClientRect().bottom - past); }      // clear of the tabs first, so they stand in their own place when measured
    }
    stick();
  };
  // Loaded again, the browser goes back to a number of pixels, which holds something else once anything above it changed,
  // and Safari to where the page was up to a second before. So both places are kept for that load, and only for it.
  addEventListener('pagehide', () => {
    const view = document.body.dataset.view; places.set(view, placeIn(view));
    // The round being read, which a newer one would close: a place inside it is there again only if it is open. The others
    // start afresh, the newest open.
    try { sessionStorage.setItem(PLACES, JSON.stringify([...[...places].map(([v, l]) => [v, l.map(({ k, y }) => ({ k, y }))]), ['round', roundAt]])); } catch (e) {}
  });
  // Read before the page is first drawn, so the round being read is drawn open.
  const keptPlaces = () => {
    let kept = null; try { kept = JSON.parse(sessionStorage.getItem(PLACES)); sessionStorage.removeItem(PLACES); } catch (e) {}
    if (!Array.isArray(kept) || performance.getEntriesByType('navigation')[0]?.type === 'navigate') return null;
    kept = kept.filter(Array.isArray); const r = kept.find(e => e[0] === 'round')?.[1]; if (/^round:/.test(r)) { detailsState.set(r, true); roundAt = r; }
    return kept;
  };
  const comeAgain = kept => {
    if (!kept) return;
    kept.forEach(([v, l]) => { if (views[v] && Array.isArray(l)) places.set(v, l.filter(q => q && typeof q.k === 'string' && isFinite(q.y))); });
    const view = document.body.dataset.view; if (!places.has(view)) return;
    try { window.history.scrollRestoration = 'manual'; } catch (e) {}
    arrive(view); if (typeof ResizeObserver !== 'function') return;
    // The marks, the answers and Claude's record come a moment later and change what is above: held until the reader moves.
    const until = performance.now() + 3000, ro = new ResizeObserver(() => { if (touched || performance.now() > until || document.body.dataset.view !== view) ro.disconnect(); else arrive(view); }); ro.observe(views[view]);
  };
  views.review.parentElement.addEventListener('animationend', ev => { if (ev.target.classList.contains('view')) ev.target.classList.remove('fade'); });
  // The tabs' pill sits under the tab shown and slides to the next (transform only: it moves, and scales from the old
  // tab's width to the new one's). Placed again when the row or any tab changes size (fonts loading, a count changing:
  // in a row at its widest, a tab can grow or shrink while the row keeps its size).
  const tabsEl = $('.tabs'), pill = $('.tabs .pill');
  let pillAt = null;
  // A row too narrow for every tab scrolls sideways; the tab shown is brought into it (the page itself never moves).
  // Measured to the pixel's fraction (offsetLeft and offsetWidth round), so a ring 4 px wide is never cut by one.
  const showTab = a => {
    const q = a.getBoundingClientRect(), x = tabsEl.getBoundingClientRect().left + tabsEl.clientLeft, at = tabsEl.scrollLeft, w = tabsEl.clientWidth;
    const L = Math.floor(q.left - x + at - 4), R = Math.ceil(q.right - x + at + 4);
    const to = L < at ? L : R > at + w ? R - w : at;
    if (to !== at) tabsEl.scrollTo({ left: Math.max(0, to), behavior: reduce.matches ? 'auto' : 'smooth' });
  };
  const placePill = slide => {
    const a = $('.tabs a[aria-current="page"]'); if (!a || !pill) return;
    if (tabsEl.scrollWidth > tabsEl.clientWidth) showTab(a);
    const x = a.offsetLeft, w = a.offsetWidth, from = pillAt;
    if (from && from.x === x && from.w === w) return;
    pillAt = { x, w }; pill.style.width = w + 'px';
    pill.style.transition = 'none';
    if (!slide || !from || !from.w || reduce.matches) { pill.style.transform = 'translateX(' + x + 'px)'; return; }
    pill.style.transform = 'translateX(' + from.x + 'px) scaleX(' + (from.w / w).toFixed(4) + ')';
    pill.getBoundingClientRect();
    pill.style.transition = ''; pill.style.transform = 'translateX(' + x + 'px)';
  };
  if (typeof ResizeObserver === 'function' && tabsEl) { const ro = new ResizeObserver(() => placePill(false)); ro.observe(tabsEl); $$('a', tabsEl).forEach(a => ro.observe(a)); }
  // A tab the keyboard reaches is brought into the row whole, its focus ring too (4 px each side, as showTab leaves).
  tabsEl?.addEventListener('focusin', ev => { const a = ev.target.closest('a'); if (a && tabsEl.scrollWidth > tabsEl.clientWidth) showTab(a); });
  // Scrolled past the header, the round and its chips' counts come along on the band (.strip, shown by CSS once the tabs
  // stick): whole items only, the round first, so what doesn't fit beside the tabs is left out from the end, never cut.
  // It repeats the header, so it is hidden from screen readers.
  function fitStrip() {
    const s = document.querySelector('.nav .strip'); if (!s) return;
    const kids = [...s.children], gap = parseFloat(getComputedStyle(s).columnGap) || 0, room = s.clientWidth;
    kids.forEach(k => { k.hidden = false; });
    let used = 0;
    kids.forEach((k, i) => { used += k.getBoundingClientRect().width + (i ? gap : 0); if (used > room + 0.5) k.hidden = true; });
    if (kids.length && kids[0].hidden) kids.forEach(k => { k.hidden = true; });
  }
  function fillStrip() {
    const s = document.querySelector('.nav .strip'); if (!s) return;
    s.replaceChildren(s.firstElementChild, ...[...document.querySelectorAll('#summary > li')].map(li => {
      const x = document.createElement('span'), g = li.querySelector('svg'), w = li.querySelector('svg ~ span');
      x.className = 's-n'; if (li.dataset.tone) x.dataset.tone = li.dataset.tone; if (g) x.append(g.cloneNode(true));
      if (w) x.append(w.cloneNode(true)); else x.append(li.textContent.replace(/\s+/g, ' ').trim()); return x;
    }));
    fitStrip();
  }
  // The tabs stick to the top as the page scrolls (CSS, not on a short screen); once they have, the band under them shows
  // (data-stuck). The band reaches the screen's edges: the gaps beside the tabs' row are measured when its place or the
  // window changes.
  let stuckAt = 0, stickTop = null;
  const stick = () => { stuckAt = 0; if (!navEl) return;
    if (stickTop === null) { const cs = getComputedStyle(navEl); stickTop = cs.position === 'sticky' ? parseFloat(cs.top) || 0 : NaN; }
    navEl.toggleAttribute('data-stuck', scrollY > 0 && navEl.getBoundingClientRect().top <= stickTop + 0.5); };
  const bandEdges = () => { if (!navEl) return; const r = navEl.getBoundingClientRect(), w = document.documentElement.clientWidth;
    navEl.style.setProperty('--nav-l', Math.max(0, r.left) + 'px'); navEl.style.setProperty('--nav-r', Math.max(0, w - r.right) + 'px'); };
  addEventListener('scroll', () => { if (!stuckAt) stuckAt = requestAnimationFrame(stick); }, { passive: true });
  addEventListener('resize', () => { stickTop = null; bandEdges(); stick(); }, { passive: true });
  if (typeof ResizeObserver === 'function' && navEl) new ResizeObserver(bandEdges).observe(navEl);
  // The strip takes the room the tabs leave (flex 1 1 0), so its width changes with anything that moves them: the window,
  // a tab's count growing or going. Watching the strip itself refits it on every one of those; what it shows changes
  // neither its width nor its height (a fixed 20 px: with every item left out it would otherwise collapse, and Safari's
  // engine reports the loop), so a fit never sets off another.
  if (typeof ResizeObserver === 'function') { const s = document.querySelector('.nav .strip'); if (s) new ResizeObserver(fitStrip).observe(s); }
  // How wide the browser really draws the small text, in the size it would have (--s in page.css: the columns that hold it
  // follow). Safari can keep all text above a size of the reader's choosing, and an extension can set it larger or wider.
  // Its words come from page.css: the longest a figure's column holds, so it fits in any letters; 5.93 sizes wide in the
  // page's own. Times measured in other letters (laneWide) are measured again, and what is being read stays where it is.
  if (typeof ResizeObserver === 'function') { const g = document.createElement('i'), root = document.documentElement.style; let was = 0; g.className = 'gauge'; g.setAttribute('aria-hidden', 'true'); document.body.append(g);
    new ResizeObserver(es => { const w = es[es.length - 1].contentRect.width / 5.93, now = w > 13.3 ? w.toFixed(2) + 'px' : ''; if (now === was) return;
      if (now || was) holdPlace(() => { root.setProperty('--s', now); laneWide.anew(); if (!views.work.hidden) safely(renderWork); }); was = now; }).observe(g); }
  bandEdges(); stuckAt = requestAnimationFrame(stick);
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
  // supersteward.py), whether the note is the answer (for the words it was given for), their own version of a wording
  // they picked, and the card it answered (its signature). Kept after a change, the revision, a conflict and the like are not part of it.
  const STAMPS = /At [0-9]+(?:\.[0-9]+)? s of [0-9]+(?:\.[0-9]+)? s:/g;
  const noteText = t => (typeof t === 'string' && t.replace(STAMPS, '').trim() ? t.trim() : '');
  const textHash = t => { let a = 5381, b = 2166136261; for (const ch of String(t)) { const cp = ch.codePointAt(0); a = (Math.imul(a, 33) + cp) >>> 0; b = Math.imul(b ^ cp, 16777619) >>> 0; } return a.toString(36) + '-' + b.toString(36); };
  const noteOk = s => s.useNote === true && !!noteText(s.note) && (s.useNoteFor == null || s.useNoteFor === textHash(noteText(s.note)));
  // The reviewer's own versions of the wordings they picked: the only ones that are part of the answer.
  const versionsOf = s => {
    const vs = s.versions && typeof s.versions === 'object' ? s.versions : {}, out = Object.create(null);
    for (const k of Object.keys(vs)) if (Array.isArray(s.picks) && s.picks.includes(k) && typeof vs[k] === 'string' && vs[k].trim()) out[k] = vs[k].trim();
    return out;
  };
  const withVersions = s => { const versions = versionsOf(s); return Object.keys(versions).length ? { versions } : {}; };     // none: no field, so an answer without one is as it always was
  const canon = v => (Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v));
  const hashed = (s, sig) => {
    const ns = s.notes && typeof s.notes === 'object' ? s.notes : {}, notes = Object.create(null);
    for (const k of Object.keys(ns)) { const t = noteText(ns[k]); if (t) notes[k] = t; }
    return { picks: [...new Set((Array.isArray(s.picks) ? s.picks : []).filter(x => typeof x === 'string'))].sort(), verdict: s.verdict === 'none' || s.verdict === 'later' ? s.verdict : '',
      note: noteText(s.note), notes, useNote: noteOk(s), ...withVersions(s), sig };
  };
  const answerHash = s => textHash(canon(hashed(s, s.seen && typeof s.seen === 'object' && typeof s.seen.sig === 'string' ? s.seen.sig : '')));
  // An answer from before 0.6, which never said what card it answered, compares without it.
  const looseHash = s => textHash(canon(hashed(s, '')));      // the answer hash ends here (check_page.mjs reads from STAMPS to stable)
  // Everything a record holds besides its counters, in a fixed order: the same answer, saved twice, is one answer.
  const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(q => [q, x[q]])) : x));
  // A record as the db may give it back: a field that holds nothing (null) and one left out are the same.
  const asKept = d => stable(JSON.parse(JSON.stringify(d ?? null), (k, v) => (v === null && k !== '' ? undefined : v)));
  const bodySig = s => stable([answerHash(s), !!s.kept, s.conflict || null, s.cleared || null, s.useNoteFor ?? null, s.seen || null, s.legacySent || null, s.resolves || null, Object.keys(s.versions || {}).length ? s.versions : null]);
  const sameSetS = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  // An answer (the picks, None of these or Decide later, the note as the answer) goes with the card it was given for, as
  // one thing: its picks mean what that card said. Two are the same answer only when their words were the same too.
  const sigOf = s => (s && s.seen && s.seen.sig) || '';
  const wordsOf = (sn, id) => own(sn.ch || {}, id) ?? own(sn.o || {}, id) ?? null;
  const sameWords = (a, b, id) => sigOf(a) === sigOf(b) || !a.seen || !b.seen || stable(wordsOf(a.seen, id)) === stable(wordsOf(b.seen, id));
  const sameAnswer = (a, b) => sameSetS(a.picks, b.picks) && (a.verdict || '') === (b.verdict || '') && !!a.useNote === !!b.useNote && stable(versionsOf(a)) === stable(versionsOf(b)) && a.picks.every(id => sameWords(a, b, id));
  const groupOf = s => ({ picks: [...s.picks], verdict: s.verdict || '', useNote: !!s.useNote, useNoteFor: s.useNoteFor ?? null, seen: s.seen || null, kept: !!s.kept, ...withVersions(s) });
  // One side's answer taken whole: its versions of what it picks are the ones that hold; those kept on other wordings stay.
  const takeVersions = (s, g) => { const v = toDict(s.versions); for (const id of g.picks) delete v[id]; return toDict({ ...v, ...versionsOf(g) }); };
  const noteSet = s => { const d = dict(); for (const [o, t] of Object.entries(s.notes || {})) if (noteText(t)) d[o] = noteText(t); return stable([noteText(s.note), d]); };
  // Whether a side said something since `was`: another answer, the same one given for another card, or other notes.
  const saidSince = (s, was) => !sameAnswer(s, was) || noteSet(s) !== noteSet(was) || !!s.kept !== !!was.kept || ((s.picks.length || s.verdict || s.useNote) && sigOf(s) !== sigOf(was));
  // What waits for the reviewer's choice: answers (`picks`, and `also` when more than one waits), a note, notes on
  // options. Adding to it never drops what was already waiting; a note that waits takes the other's words too.
  const alsoNote = (a, b) => (!noteText(a) || b.includes(a) ? b : a.includes(b) ? a : both(a, b));
  const parkAnswer = (cf, g) => { if (!cf.picks) cf.picks = g; else if (![cf.picks, ...(cf.also || [])].some(x => sameAnswer(x, g) && sigOf(x) === sigOf(g))) cf.also = [...(cf.also || []), g]; };
  const parkNote = (cf, o, t) => { if (o === null) cf.note = typeof cf.note === 'string' ? alsoNote(cf.note, t) : t; else { cf.notes ||= dict(); cf.notes[o] = has(cf.notes, o) ? alsoNote(cf.notes[o], t) : t; } };
  // Another version of a wording waits too, as it was written: versions are never joined into one.
  const parkWords = (cf, o, t) => { const xs = own(cf.words || {}, o) || []; if (!xs.includes(t)) { cf.words ||= dict(); cf.words[o] = [...xs, t]; } };
  const copyCf = x => (x ? { ...x, ...(x.also ? { also: [...x.also] } : {}), ...(x.notes ? { notes: toDict(x.notes) } : {}), ...(x.words ? { words: toDict(x.words) } : {}) } : {});
  // An older page still open drops their versions from whatever it saves, and with them a choice between two answers that
  // differ only there. It never showed them, so it can't have taken them back: what `from` held stands, but for a wording
  // picked there since, whose own words are what they saw. (One whose pick None of these or Decide later took is no such
  // wording: Undo there gives the pick back, and here its words.)
  const groupsOf = cf => (cf ? [cf.picks, ...(cf.also || [])].filter(Boolean) : []);
  const unshown = (x, from) => {
    if (x.versioned) return x;
    const like = (a, b) => sameAnswer({ ...a, versions: null }, { ...b, versions: null }), gs = groupsOf(from.conflict), here = groupsOf(x.conflict), same = like(x, from);
    const took = !same && !here.length && gs.find(g => like(g, x));      // the other answer, chosen there: its words come with it
    const held = { ...from.versions, ...(took ? versionsOf(took) : {}) }, picked = [...from.picks, ...((from.cleared && from.cleared.picks) || []), ...(took ? took.picks : [])];
    const left = Object.entries(held).filter(([id]) => !has(x.versions || {}, id) && (!x.picks.includes(id) || picked.includes(id)));
    const out = left.length ? { ...x, versions: toDict({ ...x.versions, ...Object.fromEntries(left) }) } : { ...x };
    const back = here.map(h => { const g = gs.find(g => like(g, h)); return g ? { ...h, ...withVersions(g) } : h; });
    for (const g of gs) if (!back.some(k => sameAnswer(k, g)) && (here.some(h => like(g, h)) || (same && like(g, from)))) back.push(g);
    const words = from.conflict && from.conflict.words;
    if (back.length || words) { const [picks, ...also] = back; out.conflict = tidyConflict({ ...x.conflict, ...(picks ? { picks } : {}), ...(also.length ? { also } : {}), ...(words ? { words } : {}) }, out); }
    return out;
  };
  // Two sides changed the same thing since the version both started from (`was`): a field only one side changed takes
  // that side's; picks on a card that takes several join; of two notes where one only carries on the other's words, the
  // longer stays. Anything else is two different answers: this side's stays in place (nothing moves under the
  // reviewer's cursor), the db's waits beside it (`conflict`), the card shows both, and it can't go until the reviewer
  // chooses. Never by whose clock is later. Two sides that answered different versions of the card never join: unless
  // they say the very same, each keeps the card it was given for, and the reviewer chooses (R1).
  const merge3 = (key, was, mine, read) => {
    const theirs = unshown(read, was), c = itemsById.get(key), out = { ...mine, picks: [...mine.picks], notes: toDict(mine.notes), versions: toDict(mine.versions), versioned: read.versioned };
    const same = f => stable(mine[f] ?? null) === stable(was[f] ?? null), one = f => (same(f) ? theirs[f] ?? null : mine[f] ?? null);
    const cf = copyCf(one('conflict'));
    if (!same('conflict') && theirs.conflict && stable(theirs.conflict) !== stable(was.conflict || null) && stable(theirs.conflict) !== stable(mine.conflict || null)) {
      const w = was.conflict || {}, t = theirs.conflict;
      for (const g of [t.picks, ...(t.also || [])]) if (g && ![w.picks, ...(w.also || [])].some(x => x && sameAnswer(x, g))) parkAnswer(cf, g);
      if (typeof t.note === 'string' && t.note !== w.note) parkNote(cf, null, t.note);
      for (const [o, x] of Object.entries(t.notes || {})) if (x !== own(w.notes || {}, o)) parkNote(cf, o, x);
      for (const [o, xs] of Object.entries(t.words || {})) for (const x of xs) if (!(own(w.words || {}, o) || []).includes(x)) parkWords(cf, o, x);
    }
    // The db's note waits beside this side's, which stays. Where an earlier join parked this side's own words, they are
    // the ones staying: they don't wait beside themselves too.
    const beside = (o, t) => {
      if (o === null) { if (typeof cf.note === 'string' && noteText(cf.note) === noteText(mine.note)) delete cf.note; }
      else if (cf.notes && has(cf.notes, o) && noteText(cf.notes[o]) === noteText(own(mine.notes, o) || '')) delete cf.notes[o];
      parkNote(cf, o, t);
    };
    const iSaid = saidSince(mine, was), theySaid = saidSince(theirs, was);
    const put_ = g => { out.picks = [...g.picks]; out.verdict = g.verdict || ''; out.useNote = !!g.useNote; out.useNoteFor = g.useNoteFor ?? null; };
    if (iSaid && theySaid && sigOf(mine) !== sigOf(theirs)) {
      if (sameAnswer(mine, theirs) && noteSet(mine) === noteSet(theirs)) {
        const g = c && sigOf(mine) === (c.sig || '') ? mine : theirs; put_(g); out.seen = g.seen || null; out.kept = !!g.kept; out.cleared = g.cleared || null; out.resolves = one('resolves');
      } else {
        if (!sameAnswer(mine, theirs) && (!sameAnswer(theirs, was) || sigOf(theirs) !== sigOf(was))) parkAnswer(cf, groupOf(theirs));
        if (theirs.note !== was.note && noteText(theirs.note) !== noteText(mine.note)) beside(null, theirs.note);
        for (const o of new Set([...Object.keys(theirs.notes), ...Object.keys(was.notes)])) {
          const t = own(theirs.notes, o) || ''; if (t !== (own(was.notes, o) || '') && noteText(t) !== noteText(own(mine.notes, o) || '')) beside(o, t);
        }
      }
      // A version they wrote of a wording this side left alone is no part of either answer: it is kept as theirs.
      for (const [o, t] of Object.entries(theirs.versions || {})) if (!out.picks.includes(o) && t !== own(was.versions || {}, o) && own(mine.versions || {}, o) === own(was.versions || {}, o)) out.versions[o] = t;
    } else {
      // Two versions of one wording never join, nor does one side's edit of a wording the other took its pick from: they
      // are two answers.
      const ver = (x, id) => own(x.versions || {}, id) || '', edited = (x, id) => x.picks.includes(id) && ver(x, id) !== ver(was, id);
      const clash = id => (edited(mine, id) && edited(theirs, id) && ver(mine, id) !== ver(theirs, id))
        || (was.picks.includes(id) && ((edited(mine, id) && !theirs.picks.includes(id)) || (edited(theirs, id) && !mine.picks.includes(id))));
      let join = false, whole = null;
      if (sameAnswer(mine, was) || sameAnswer(mine, theirs)) { put_(theirs); whole = theirs; }
      else if (!sameAnswer(theirs, was)) {
        join = !!c && c.mode === 'many' && ![was, mine, theirs].some(x => x.verdict || x.useNote) && ![...mine.picks, ...theirs.picks].some(clash);
        if (join) out.picks = [...new Set([...mine.picks, ...theirs.picks])].filter(x => (mine.picks.includes(x) && theirs.picks.includes(x)) || !was.picks.includes(x));
        else { parkAnswer(cf, groupOf(theirs)); whole = mine; }
      } else whole = mine;
      // Whether the note is the answer goes with the words it was given for: the side that changed those holds (R1).
      if (sameAnswer(mine, theirs)) { const u = stable([mine.useNote, mine.useNoteFor]) === stable([was.useNote, was.useNoteFor]) ? theirs : mine; out.useNote = !!u.useNote; out.useNoteFor = u.useNoteFor ?? null; }
      const pick3 = (n0, n1, n2, park) => {
        if (n1 === n2 || n1 === n0) return n2;
        if (n2 === n0) return n1;
        if (noteText(n1) === noteText(n2)) return n1;     // the same words; any other difference is two answers (C5)
        park(n2); return n1;
      };
      out.note = pick3(was.note, mine.note, theirs.note, v => beside(null, v));
      const notes = dict();
      for (const o of new Set([...Object.keys(mine.notes), ...Object.keys(theirs.notes), ...Object.keys(was.notes)])) {
        const n = pick3(own(was.notes, o) || '', own(mine.notes, o) || '', own(theirs.notes, o) || '', v => beside(o, v));
        if (n.trim()) notes[o] = n;
      }
      out.notes = notes;
      const vs = dict();
      for (const o of new Set([...Object.keys(mine.versions || {}), ...Object.keys(theirs.versions || {})])) {
        const [v0, v1, v2] = [was, mine, theirs].map(x => own(x.versions || {}, o) || ''), v = whole && out.picks.includes(o) ? own(whole.versions || {}, o) || '' : v1 === v0 ? v2 : v1;
        if (v) vs[o] = v;
      }
      out.versions = vs;
      out.seen = (iSaid !== theySaid ? (iSaid ? mine.seen : theirs.seen) : one('seen')) || null;
      out.kept = !!one('kept'); out.cleared = one('cleared'); out.resolves = one('resolves');
    }
    out.legacySent = theirs.legacySent || mine.legacySent || null;
    // A version either side wrote since that neither stands now nor waits with an answer waits on its own, picked or not:
    // words the reviewer wrote are never dropped without their choice.
    for (const x of [mine, theirs]) for (const [o, t] of Object.entries(x.versions || {}))
      if (t !== own(was.versions || {}, o) && t !== own(out.versions, o) && !groupsOf(cf).some(g => own(g.versions || {}, o) === t)) parkWords(cf, o, t);
    // Their own earlier words, which this side has written on from, wait no more; what the db still holds does.
    for (const [o, xs] of Object.entries(cf.words || {})) { const v0 = own(was.versions || {}, o); if (v0 && own(mine.versions || {}, o) !== v0 && own(theirs.versions || {}, o) !== v0) cf.words[o] = xs.filter(t => t !== v0); }
    out.conflict = tidyConflict(cf, out);
    out.writes = theirs.writes; out.updatedAt = Math.max(mine.updatedAt || 0, theirs.updatedAt || 0);
    // The db's answer keeps its rev; this side's own change, already past the db's, keeps its own; a new join goes past both.
    out.rev = bodySig(out) === bodySig(read) ? theirs.rev || 0
      : bodySig(out) === bodySig(mine) && (mine.rev || 0) > (theirs.rev || 0) ? mine.rev : Math.max(mine.rev || 0, theirs.rev || 0) + 1;
    return { state: out, arrived: bodySig(out) !== bodySig(mine) && !out.conflict, met: !!out.conflict && stable(out.conflict) !== stable(mine.conflict || null) };
  };
  // A parked answer the same as the one in place is no conflict.
  const tidyConflict = (cf, s) => {
    const out = {}, gs = [cf.picks, ...(cf.also || [])].filter(g => g && !sameAnswer(g, s));
    if (gs.length) out.picks = gs[0];
    if (gs.length > 1) out.also = gs.slice(1);
    if (typeof cf.note === 'string' && noteText(cf.note) !== noteText(s.note)) out.note = cf.note;
    const ns = dict();
    for (const [o, t] of Object.entries(cf.notes || {})) if (noteText(t) !== noteText(own(s.notes, o) || '')) ns[o] = t;
    if (Object.keys(ns).length) out.notes = ns;
    const ws = dict();
    for (const [o, xs] of Object.entries(cf.words || {})) { const left = xs.filter(t => t !== own(s.versions || {}, o)); if (left.length) ws[o] = left; }
    if (Object.keys(ws).length) out.words = ws;
    return Object.keys(out).length ? out : null;
  };
  // The record as saved: the answer as it stands, nothing more (N1), with its revision and hash.
  const bodyOf = (key, s) => {
    const c = itemsById.get(key), body = { v: 3, round: ROUND.id, card: c.id, picks: s.picks, notes: s.notes, note: s.note, rev: s.rev || 0, hash: answerHash(s), updatedAt: s.updatedAt || 0 };
    if (s.verdict) body.verdict = s.verdict;
    if (s.useNote) { body.useNote = true; if (typeof s.useNoteFor === 'string') body.useNoteFor = s.useNoteFor; }
    if (s.kept) body.kept = true;
    if (Object.keys(s.versions || {}).length) body.versions = s.versions;
    if (c.options.some(o => editable(c, o))) body.versioned = true;
    for (const f of ['seen', 'conflict', 'cleared', 'legacySent', 'resolves']) if (s[f]) body[f] = s[f];
    return body;
  };
  // A saved answer, read defensively: whatever the db holds, only strings and lists of strings get through (an empty
  // note on an option carries nothing). Words kept beside a note by earlier versions (rawNote, tidied, spokenNote and
  // the like) are left unread: the words on screen are the answer. A draft of an earlier version that says it was sent
  // keeps that (legacySent): what was sent, when its words are still the ones sent, else only that something was.
  // Changed by something that keeps no count and no fingerprint of its own (a page from before both, a tool): its words
  // are news, whatever its saves say. A record at a later rev with no save counted since is the same (cameFrom).
  const FOREIGN = Symbol('foreign');
  const docState = v => {
    v = v && typeof v === 'object' ? v : {};
    const obj = o => (o && typeof o === 'object' && !Array.isArray(o) ? o : {}), list = a => (Array.isArray(a) ? a.filter(x => typeof x === 'string') : []);
    const strs = o => { const d = dict(); for (const [k, t] of Object.entries(obj(o))) if (typeof t === 'string' && t.trim()) d[k] = t; return d; };
    const str = t => (typeof t === 'string' ? t : '');
    const counts = o => { const d = dict(); for (const [k, n] of Object.entries(obj(o))) if (typeof n === 'number' && isFinite(n) && n > 0) d[k] = n; return d; };
    const cf = obj(v.conflict), conflict = {};
    const group = g => ({ picks: list(g.picks), verdict: g.verdict === 'none' || g.verdict === 'later' ? g.verdict : '', useNote: g.useNote === true, useNoteFor: typeof g.useNoteFor === 'string' ? g.useNoteFor : null, seen: readSnap(g.seen), kept: g.kept === true, ...withVersions({ picks: list(g.picks), versions: strs(g.versions) }) });
    if (isObj(cf.picks)) conflict.picks = group(cf.picks);
    if (Array.isArray(cf.also) && cf.also.some(isObj)) conflict.also = cf.also.filter(isObj).map(group);
    if (typeof cf.note === 'string') conflict.note = cf.note;
    if (Object.keys(obj(cf.notes)).length) { conflict.notes = dict(); for (const [k, t] of Object.entries(cf.notes)) if (typeof t === 'string') conflict.notes[k] = t; }
    for (const [k, xs] of Object.entries(obj(cf.words))) { const ts = list(xs).filter(t => t.trim()); if (ts.length) (conflict.words ||= dict())[k] = ts; }
    const cl = obj(v.cleared);
    const s = { ...blank(), picks: list(v.picks), verdict: v.verdict === 'none' || v.verdict === 'later' ? v.verdict : '', notes: strs(v.notes), note: str(v.note), versions: strs(v.versions), versioned: v.versioned === true,
      useNote: v.useNote === true, useNoteFor: typeof v.useNoteFor === 'string' ? v.useNoteFor : null, seen: readSnap(v.seen), kept: v.kept === true, conflict: Object.keys(conflict).length ? conflict : null,
      cleared: Array.isArray(cl.picks) ? { picks: list(cl.picks), ...(cl.useNote === true ? { useNote: true, useNoteFor: typeof cl.useNoteFor === 'string' ? cl.useNoteFor : null } : {}) } : null, rev: Number.isInteger(v.rev) && v.rev > 0 ? v.rev : 0, updatedAt: num(v.updatedAt) || 0, writes: counts(v.writes),
      resolves: Array.isArray(v.resolves) && v.resolves.length && v.resolves.every(x => typeof x === 'string') ? [...v.resolves] : null };
    if (v.v === 2 || v.v === 3) {
      const ls = obj(v.legacySent);
      if (num(ls.at) > 0) s.legacySent = { at: ls.at, rev: Number.isInteger(ls.rev) ? ls.rev : 0, state: ls.state && typeof ls.state === 'object' ? readAnswer(ls.state) : null };
    } else if (num(v.sentAt) > 0) {
      // Its words count as the words sent only when it says it was last changed before it went (C8).
      const st = { picks: [...s.picks], verdict: s.verdict || '', note: s.note, notes: toDict(s.notes), useNote: noteOk(s) };
      s.legacySent = { at: v.sentAt, rev: s.rev, state: num(v.updatedAt) > 0 && v.updatedAt <= v.sentAt ? st : null };
    }
    if (typeof v.hash === 'string' && v.hash !== answerHash(s)) s[FOREIGN] = true;
    return s;
  };
  const readAnswer = a => { const d = docState(a); return { picks: d.picks, verdict: d.verdict, note: d.note, notes: d.notes, useNote: a.useNote === true }; };
  // A record older than what this visit knows: a lower rev, or a save this visit knows missing, and none this visit
  // hasn't seen (a stale copy of the record, from a read that lags, or from a write that landed late). A lower rev that holds a save this visit hasn't seen is news: a save made elsewhere
  // from an older copy.
  const fresher = (t, b) => Object.entries(t.writes || {}).some(([id, n]) => n > (own(b.writes || {}, id) || 0));
  // A record that counts no saves at all where this one did, at a later rev: something else wrote it (a tool, a page from
  // before saves were counted). It is news, joined from what was here, and never written over.
  const uncounted = (t, b) => !Object.keys(t.writes || {}).length && Object.keys(b.writes || {}).length > 0 && (t.rev || 0) > (b.rev || 0);
  const stale = (key, theirs) => has(known, key) && !uncounted(theirs, base[key]) && !fresher(theirs, base[key]) && ((theirs.rev || 0) < (base[key].rev || 0) || !holds(theirs, base[key]));
  // A save this visit made or read isn't in the record as read: one made elsewhere at the same moment replaced it.
  const replaced = (key, theirs) => (own(wrote, key) || 0) > (own(theirs.writes || {}, ME) || 0) || (has(base, key) && !holds(theirs, base[key]));
  // Record t holds record r: every save r holds, t holds too (or a later save of the same visit, which carries it).
  const holds = (t, r) => Object.entries(r.writes || {}).every(([id, n]) => n <= (own(t.writes || {}, id) || 0));
  // Another visit (a tab, a device) saved this card since `w` (its record's save counts then).
  const movedSince = (key, w) => has(base, key) && Object.entries(base[key].writes || {}).some(([id, n]) => id !== ME && n > (own(w || {}, id) || 0));
  // A card's record, as read, joined with this visit's answer. A stale copy is no news (`older`). A record that lost
  // this visit's last save is joined from the newest record this visit read or wrote that it still holds (what both
  // sides started from), so the changes of both stay; the joined answer is then saved again. Otherwise it's joined from
  // what this visit last read or wrote.
  // Every save the record holds is one this answer was made after: this person's own earlier words, not another's, so
  // there is nothing to join (a save that landed though its reply was lost, or while the page was closed).
  const cameFrom = (key, t, b, a = own(after, key) || {}) => { const w = Object.entries(t.writes || {}), had = (b && b.writes) || {}, unsaid = !!b && (t.rev || 0) > (b.rev || 0) && w.every(([id, n]) => n <= (own(had, id) || 0));
    return !t[FOREIGN] && !unsaid && w.length > 0 && w.every(([id, n]) => n <= Math.max(own(a, id) || 0, own(had, id) || 0)); };
  const joinRead = (key, read) => {
    const older = stale(key, read), theirs = older ? base[key] : read, lost = !older && !(has(known, key) && uncounted(theirs, base[key])) && replaced(key, theirs);
    const was = lost ? [...(own(saw, key) || [])].reverse().find(x => holds(theirs, x)) || blank() : has(known, key) ? base[key] : blank();
    const mine = get(key), held = !lost && carries(key, mine) && (own(theirs.writes || {}, ME) || 0) >= carriedAt[key];     // made after this very answer: only news
    const r = merge3(key, held ? mine : !lost && cameFrom(key, theirs, has(base, key) ? base[key] : null) ? theirs : was, mine, theirs);
    if (has(carriedAt, key) && (own(theirs.writes || {}, ME) || 0) >= carriedAt[key] && bodySig(theirs) !== carried[key]) delete carriedAt[key];     // read here now: the same answer given again is new
    if (lost) wrote[key] = own(theirs.writes || {}, ME) || 0;       // its words are in the joined answer now, which saves next
    return { r, theirs, older, lost };
  };
  // Saves a card's answer as joined from `from` (the record as read): the record carries the answer's rev and hash, and
  // counts this save under this visit's id beside every other visit's count from `from`.
  // A save that went through stays unchecked until a later read shows the db still holds it (C5): until then, the copy
  // kept on this device (with the record it was joined from) can bring it back on the next visit.
  const unchecked = new Set(), priorOf = dict(), doubt = dict();
  const drafted = new Set();         // cards with a saved answer of their own in the db
  const rewrites = dict();           // times a card's draft was written again because the db's copy was behind
  // Each save is two writes. First a record of its own ("<round>--edit.<card>.<visit>.<n>": the answer, the record it
  // was made from, and the saves it holds), written once and never written over; then the card's draft. A draft write
  // that lands late over a newer one, after its tab closed, then loses nothing: whoever reads the draft next finds the
  // edits it doesn't hold, and joins them (R2).
  const EDIT = ROUND.id + '--edit.', editId = (cid, by, n) => EDIT + cid + '.' + by + '.' + n;
  // On a card of wordings they edited, each save also goes in a record older pages never read or clear
  // ("<round>--words.<card>.<visit>.<n>", the edit record's fields), written once, before the draft. An older page's draft
  // says it holds that save and yet lacks their versions: the newest of these gives them back, whoever opens the round
  // next. Taking them back is a save too, so that is the newest then, and one that lands late is never newer.
  const WORDS = ROUND.id + '--words.', wordsId = (cid, by, n) => WORDS + cid + '.' + by + '.' + n, worded = key => itemsById.get(key).options.some(o => editable(itemsById.get(key), o));
  const hasVersions = s => [s, ...groupsOf(s.conflict)].some(x => Object.keys(x.versions || {}).length > 0) || !!(s.conflict && s.conflict.words);
  const wordy = new Set(), wordsAt = dict(), wordsKept = dict();       // cards with such a record; what the newest hold, as last read; this visit's last
  const latest = dict(), kept = dict();      // per card: the last save begun, and this visit's last edit record the db took
  // Per card: the answer the last save carries, and the first save that carried it. A record that holds that save was made
  // after the answer, whether or not its reply came. Not once this visit has read something else there: the same answer
  // given again after that is new.
  const carried = dict(), carriedAt = dict();
  const carries = (key, s) => has(carriedAt, key) && carried[key] === bodySig(s);
  // Per card, the saves (of this visit, or of one this device kept) that the answer here came after, whether or not their
  // drafts landed. Until the db's record counts them all, their edit records would bring back words the reviewer has
  // since taken back, so the answer is saved again, also when it is the one the db already holds.
  const after = dict(), counts = (key, w) => Object.entries(own(after, key) || {}).every(([id, n]) => n <= (own(w || {}, id) || 0));
  const cameAfter = (key, id, n) => { const a = (after[key] ||= dict()); a[id] = Math.max(n, a[id] || 0); };
  const put = async (key, s, from) => {
    const writes = { ...(from.writes || {}) }; for (const [id, k] of Object.entries(own(after, key) || {})) writes[id] = Math.max(k, own(writes, id) || 0);
    const n = latest[key] = ++saves, cid = itemsById.get(key).id, body = { ...bodyOf(key, s), by: ME, writes: { ...writes, [ME]: n } };
    cameAfter(key, ME, n); if (!carries(key, s)) { carried[key] = bodySig(s); carriedAt[key] = n; }
    if (has(readStash(MINE), key + '|' + ME)) stash(offline());      // the page may be closing: its copy says which save this is
    const edit = { kind: 'edit', v: 3, round: ROUND.id, card: cid, by: ME, n, writes: body.writes, state: bodyOf(key, s), base: bodyOf(key, from) };
    if (worded(key) && (hasVersions(s) || hasVersions(from))) wordy.add(key);          // before it is written: that write may land late
    const words = wordy.has(key);
    await Promise.all([store.put(editId(cid, ME, n), edit), words && store.put(wordsId(cid, ME, n), { ...edit, kind: 'words' })]);
    const was = own(kept, key) || 0; kept[key] = Math.max(was, n);
    const wordsWas = own(wordsKept, key) || 0; if (words) wordsKept[key] = Math.max(wordsWas, n);
    if (latest[key] !== n) throw { code: 'superseded' };           // a newer save of the card began meanwhile: its words are newer
    await store.saveAnswer(key, body);
    drafted.add(key);
    if (n > (own(wrote, key) || 0)) { wrote[key] = n; setBase(key, docState(body), ++clock); unchecked.add(key); priorOf[key] = from; }
    if (was && was < n) store.remove(editId(cid, ME, was)).catch(() => {});       // the newer edit record holds it
    if (words && wordsWas && wordsWas < n) store.remove(wordsId(cid, ME, wordsWas)).catch(() => {});
    return body.rev;
  };
  // This round's edit records, by card, as read: those another one in the db holds are no longer needed, and go. The
  // words records the same way (`kind`).
  const readEdits = (docs, kind = 'edit') => {
    const by = dict(), pre = kind === 'edit' ? EDIT : WORDS, idOf = e => pre + e.card + '.' + e.by + '.' + e.n;
    for (const d of docs) {
      const x = d.data, id = String(d.id);
      if (!id.startsWith(pre) || !isObj(x) || x.kind !== kind || x.v !== 3 || x.round !== ROUND.id || typeof x.card !== 'string' || typeof x.by !== 'string' || !Number.isInteger(x.n) || x.n < 1 || !isObj(x.state) || !isObj(x.writes) || x.writes[x.by] !== x.n || idOf(x) !== id) continue;
      (by[x.card] ||= []).push({ id, by: x.by, n: x.n, sure: d.sure, base: docState(isObj(x.base) ? x.base : {}), state: { ...docState(x.state), writes: docState({ writes: x.writes }).writes } });
    }
    for (const cid of Object.keys(by)) {
      const held = e => by[cid].some(f => f !== e && f.sure && (own(f.state.writes, e.by) || 0) >= e.n && !(f.by === e.by && f.n <= e.n));
      const gone = by[cid].filter(held); by[cid] = by[cid].filter(e => !gone.includes(e)).sort((a, b) => (a.id < b.id ? -1 : 1));
      for (const e of gone) store.remove(e.id).catch(() => {});
    }
    return by;
  };
  // A draft as read, with every edit it doesn't hold joined in, from what each was made from.
  const withEdits = (key, draft, edits) => {
    let cur = draft;
    for (const e of edits || []) {
      if ((own(cur.writes, e.by) || 0) >= e.n) continue;
      const writes = dict(); for (const w of [cur.writes, e.state.writes]) for (const [id, n] of Object.entries(w)) writes[id] = Math.max(n, writes[id] || 0);
      // One that counts none can't say whether it was made after this edit or beside it: both are kept.
      cur = { ...(holds(e.state, cur) && !(uncounted(cur, { ...e.base, writes: e.state.writes })) ? { ...unshown(e.state, cur), versioned: cur.versioned } : merge3(key, e.base, cur, e.state).state), writes };
    }
    return cur;
  };
  // What the card's newest words records hold (two made at once are joined as edits are), read with everything else.
  const readWords = docs => {
    const by = readEdits(docs, 'words');
    for (const key of cardKeys) {
      const [w, ...more] = (worded(key) && own(by, itemsById.get(key).id)) || []; if (!w) { delete wordsAt[key]; continue; }
      wordy.add(key); wordsAt[key] = withEdits(key, w.state, more);
    }
  };
  // A draft as read, an older page's made whole. That it was one is known here only: from here on it reads as one that
  // knows of versions, and is saved as one (flush), so taking them back holds.
  const whole = (key, x) => (x.versioned || !has(wordsAt, key) ? x : { ...unshown(x, wordsAt[key]), versioned: true });
  const lacks = (key, x) => !x.versioned && has(wordsAt, key) && hasVersions(wordsAt[key]);
  // A save that timed out may still land, after a newer one (B11): for two minutes the card is read again every two
  // seconds, and a late landing of an older save of this visit is put right.
  const inDoubt = key => {
    const t0 = doubt[key] = Date.now();
    const tick = () => { if (doubt[key] !== t0) return; if (Date.now() - t0 > 120000) { delete doubt[key]; return; } if (!writing[key] && !timers[key]) flush(key); setTimeout(tick, 2000); };
    setTimeout(tick, 2000);
  };
  const timers = dict(), writing = dict(), again = dict(), retry = dict(), checks = dict(), failedAt = dict();
  const foldSoon = dict();           // a one-pick card's fold after its pick, waiting (see foldAfterPick): any later change, fold or opening cancels it
  // This visit holds a change the db hasn't confirmed: its answer isn't the one the db last gave or took.
  const pending = key => bodySig(get(key)) !== bodySig(has(base, key) ? base[key] : blank());
  // Saving…, Saved and Not saved, under each note of the card: shown, not announced (the bar says what didn't save). Not
  // saved (`bad`) shows only on a note whose words the db doesn't hold: with the bar's glyph for it, in its colour, an
  // edge of its own, and marked invalid, so a screen reader hears why from its state (its description). The card's
  // other notes, whose words did save, say nothing, so the note that didn't save is told by words and glyph, never by
  // its edge's colour alone. When no note's words are what didn't save (a pick, a verdict or Use my note), the card says
  // it once, on a line of its own under its notes, with the same glyph and colour, and describes no note.
  const setState = (key, text, bad) => {
    if (text === 'Saved' && noReason(itemsById.get(key), get(key))) text = NO_REASON;
    if (net === 'off') { text = ''; bad = false; }      // no internet: the bar says it once, for every card
    const was = has(base, key) ? base[key] : blank(), s = get(key), words = (st, o) => (o ? own(st.notes || {}, o) || '' : st.note || '');
    const boxes = $$('.note[data-item="' + CSS.escape(key) + '"]'), offs = boxes.map(box => !!bad && words(s, box.dataset.opt) !== words(was, box.dataset.opt));
    const line = $('#item-' + CSS.escape(key) + ' > .dec-body > .card-st'), whole = bad && !offs.some(Boolean) ? text : '';
    if (line && line.textContent !== whole) line.innerHTML = whole ? gl('waiting') + '<span>' + esc(whole) + '</span>' : '';
    boxes.forEach((box, i) => {
      const el = $('.state', box), ta = $('textarea', box), off = offs[i], say = bad && !off ? '' : text;
      if (el && (el.textContent !== say || el.hasAttribute('data-tone') !== off)) {
        el.innerHTML = off ? gl('waiting') + '<span>' + esc(say) + '</span>' : esc(say);
        if (off) el.dataset.tone = 'warn'; else delete el.dataset.tone;
      }
      box.toggleAttribute('data-unsaved', off);
      if (ta) { if (off) ta.setAttribute('aria-invalid', 'true'); else ta.removeAttribute('aria-invalid'); }
    });
  };
  // A change: the answer's revision moves past what this visit and the db hold, and it saves a moment later.
  const save = key => {
    clearTimeout(foldSoon[key]);
    const s = get(key);
    // An answer always says which card it answered (contract §3): the card as shown when it got its first words.
    if (!(s.seen && s.seen.sig) && (s.picks.length || s.verdict || s.note.trim() || Object.values(s.notes).some(t => typeof t === 'string' && t.trim()))) s.seen = snapOf(itemsById.get(key));
    // Changed back to what the db holds before anything was written: it is that answer still, and that revision (R15).
    if (!writing[key] && !pending(key)) { delete failedAt[key]; s.rev = has(base, key) ? base[key].rev || 0 : 0; s.updatedAt = has(base, key) ? base[key].updatedAt || 0 : 0; }
    else { s.rev = Math.max(s.rev || 0, has(base, key) ? base[key].rev || 0 : 0) + 1; s.updatedAt = Date.now(); }
    if (linked || !loaded) setState(key, 'Saving…'); else setState(key, 'Not saved: open this page signed in to ' + HOST_NAME + ' to keep your answers.', true);
    clearTimeout(timers[key]); timers[key] = setTimeout(() => { timers[key] = 0; flush(key); }, 700);
    if (offline()) keepOffline();
    safely(renderBar); safely(renderSummary); safely(() => syncFold(key));
  };
  // A save that fails: the card says so and stays open, the bar says so with Retry, and it is tried again, waiting longer
  // each time (3, 6, 12, 24, then every 30 seconds). A refusal (this viewer may not save here) stops it, makes the page
  // read-only, and offers to copy the answers.
  const DENIED = ['permission_denied', 'forbidden', 'not_granted', 'unauthenticated'], tries = dict();
  const failed = (key, e, rev) => {
    if (net === 'off' && !DENIED.includes(e && e.code)) return;      // no failure to say: it waits, kept on this device
    failedAt[key] = Math.max(own(failedAt, key) || 0, rev || get(key).rev || 0);
    unsaved.add(key);
    if (DENIED.includes(e && e.code)) return refuse(e);
    safely(() => showAnswer(key)); safely(renderBar);
    const n = (tries[key] = (own(tries, key) || 0) + 1);
    setState(key, 'Not saved yet. Trying again…', true);
    clearTimeout(retry[key]); retry[key] = setTimeout(() => flush(key), Math.min(30000, 3000 * 2 ** Math.min(n - 1, 4)));
  };
  // A save of revision `rev` went through. Saved shows only when nothing newer waits, and an older success never clears
  // a newer failure.
  const savedOk = (key, rev) => {
    if (rev >= (own(failedAt, key) || 0)) delete failedAt[key];
    if (has(failedAt, key)) return;
    tries[key] = 0;
    if (pending(key)) { setState(key, 'Saving…'); return; }
    setState(key, 'Saved'); if (!unchecked.has(key)) dropStash(key);
    if (unsaved.delete(key)) { safely(() => showAnswer(key)); }
    safely(renderBar); safely(() => syncFold(key));
  };
  // A save made at the same moment as one in another tab can be replaced by it: a moment after saving, the card is read
  // once more, so a replaced save is found and joined again while the page is still open.
  const checkLater = key => { clearTimeout(checks[key]); checks[key] = setTimeout(() => { checks[key] = 0; if (!timers[key] && !writing[key]) flush(key); }, Math.min(60000, 2000 * 2 ** Math.min(own(rewrites, key) || 0, 5))); };
  // Each save reads the card's saved answer first and joins it, field by field, with what this visit changed, so a save
  // keeps what another tab or device saved before it; a save of this visit that another replaced is joined again (see
  // joinRead). One write at a time per card. A read that fails leaves the change unsaved, and says so.
  const flush = async key => {
    if (!linked) { if (loaded) setState(key, 'Not saved: open this page signed in to ' + HOST_NAME + ' to keep your answers.', true); else setState(key, 'Saving once your saved answers load…'); return; }
    if (!canWrite) return;
    if (net === 'off') return;      // nothing to try with no network: it is saved once the store answers
    if (writing[key]) { again[key] = true; return; }
    writing[key] = true; clearTimeout(retry[key]); retry[key] = 0; clearTimeout(checks[key]);
    try {
      const tick = ++clock;
      let read, raw, there = false;
      try {
        const d = await within(store.answer(key), 8000); if (d) drafted.add(key); there = !!d; read = d ? docState(d) : fromHead(key) || blank();
        raw = read; if (!raw.versioned && worded(key)) { readWords(await within(store.roundAnswers(ROUND.id), 8000)); read = whole(key, raw); }      // an older page's: what it dropped
      }
      catch (e) {
        again[key] = false;
        if (DENIED.includes(e && e.code)) { unsaved.add(key); refuse(e); return; }
        if (net === 'off') return;
        unsaved.add(key); setState(key, 'Not saved yet. Trying again…', true); safely(() => showAnswer(key)); safely(renderBar);
        retry[key] = setTimeout(() => flush(key), 3000); return;
      }
      const { r, theirs, older, lost } = joinRead(key, read);
      if (older && there && !holds(read, base[key])) {
        // An older save landed late, over newer ones this visit knows: those are written again, waiting longer each time.
        rewrites[key] = (own(rewrites, key) || 0) + 1;
        setState(key, 'Saving…');
        try { savedOk(key, await within(put(key, get(key), { writes: { ...(read.writes || {}), ...(base[key].writes || {}) } }), 15000)); checkLater(key); } catch (e) { failed(key, e, get(key).rev); }
        return;
      }
      if (!older) delete rewrites[key];
      if (!lost && !older && (own(read.writes || {}, ME) || 0) >= (own(wrote, key) || 0)) { unchecked.delete(key); if (!pending(key)) dropStash(key); }
      setBase(key, theirs, tick);
      if (bodySig(r.state) !== bodySig(get(key)) || r.state.rev !== get(key).rev) {
        const figs = settledOnce ? figsNow() : null;
        state[key] = r.state; safely(() => showCard(key)); safely(renderBar); safely(renderSummary); arrivedSay(key, r);
        if (figs) safely(() => turnFigures(figs));
      }
      if (bodySig(r.state) === bodySig(theirs) && !lacks(key, raw) && counts(key, theirs.writes)) { savedOk(key, theirs.rev || 0); return; }
      setState(key, 'Saving…');
      try { savedOk(key, await within(put(key, r.state, theirs), 15000)); checkLater(key); }
      catch (e) { if (e && e.code === 'superseded') return; if (e && e.code === 'timeout') inDoubt(key); failed(key, e, r.state.rev); }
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
  // Each visit keeps its own under a name of its own, so two tabs that close at the same moment never write over each
  // other. Earlier pages kept every visit's under the first name: that one is read too.
  const STASH = 'supersteward.pending.' + hash(TITLE) + '.' + ROUND.id, MINE = STASH + '|' + ME, stashes = () => [STASH, ...device.keys(STASH + '|')].filter(k => k !== MINE);
  // Each change kept is held to the shape stash() writes: for one card, by one visit, an answer of this round for that
  // card (a card no longer on the page is passed over, as before), what it was joined from, and the saves it came after.
  // One that isn't is set aside on its own; the others are used.
  const keptBody = (key, b) => keptObj(b) && (b.v === 2 || b.v === 3) && b.round === ROUND.id && typeof b.card === 'string' && (!cardKeys.has(key) || b.card === itemsById.get(key).id)
    && Array.isArray(b.picks) && b.picks.every(x => typeof x === 'string') && allOf(b.notes, x => typeof x === 'string') && (b.versions === undefined || allOf(b.versions, x => typeof x === 'string')) && typeof b.note === 'string' && Number.isInteger(b.rev) && b.rev >= 0;
  const keptOk = (id, x) => keptObj(x) && typeof x.key === 'string' && typeof x.by === 'string' && !!x.by && id === x.key + '|' + x.by && keptBody(x.key, x.state)
    && (x.base === null || x.base === undefined || keptBody(x.key, x.base)) && (x.after === undefined || allOf(x.after, n => Number.isInteger(n) && n > 0)) && (x.as === undefined || (Number.isInteger(x.as) && x.as > 0));
  const stashHeld = dict();     // by name, bad changes that couldn't be set aside: written back as they were, never used
  const readStash = k => {
    const v = toDict(keptRead(k, keptObj, 'unsaved')), bad = dict();
    for (const [id, x] of Object.entries(v)) if (!keptOk(id, x)) { bad[id] = x; delete v[id]; }
    delete stashHeld[k];
    if (Object.keys(bad).length) { if (setAside(k.slice(13), 'unsaved', bad)) writeStash(k, v); else stashHeld[k] = bad; }
    return v;
  };
  // True when the write went through, false when the device refused it, null when there was nothing to write.
  const writeStash = (k, v) => { const all = { ...(own(stashHeld, k) || {}), ...v }; if (Object.keys(all).length) return device.set(k, JSON.stringify(all)) !== null; if (device.get(k)) device.drop(k); return null; };
  // `all`, with no network: the answers the db holds are written too, each with that copy as its base, so joining them
  // later changes nothing that is newer.
  const holdsAnswer = s => !!(s.picks.length || s.verdict || s.note.trim() || Object.keys(s.notes).length || Object.keys(s.versions).length);
  const stash = all => {
    const v = dict();
    for (const key of cardKeys) {
      const open = pending(key) && (timers[key] || writing[key] || retry[key] || unsaved.has(key) || (get(key).rev || 0) > (has(base, key) ? base[key].rev || 0 : 0));
      if (!open && !unchecked.has(key) && counts(key, has(base, key) ? base[key].writes : null) && !(all && has(base, key) && holdsAnswer(get(key)))) continue;
      const from = !pending(key) && unchecked.has(key) && priorOf[key] ? priorOf[key] : has(base, key) ? base[key] : null;
      v[key + '|' + ME] = { key, by: ME, state: bodyOf(key, get(key)), base: from ? bodyOf(key, from) : null, after: { ...((from && from.writes) || {}), ...(own(after, key) || {}) },      // the saves it was joined from, and its own since
        ...(carries(key, get(key)) ? { as: carriedAt[key] } : {}) };      // the save that carries exactly this, once one was begun
    }
    return writeStash(MINE, v);
  };
  // "Kept on this device" only of answers this device took: with nothing to write, nothing is claimed.
  const keepOffline = () => { onDevice = stash(true) === true; };
  // What this device kept came after the saves it names: their edit records are not joined over it. They count as taken
  // in only once its words are joined here (unstash): until then no save of this visit may say it holds them.
  const keptAfter = dict(), savesOf = x => (x && x.after && typeof x.after === 'object' ? Object.entries(x.after).filter(([, n]) => Number.isInteger(n) && n > 0) : []);
  for (const x of stashes().flatMap(k => Object.values(readStash(k)))) if (x && cardKeys.has(x.key)) for (const [id, n] of savesOf(x)) { const a = (keptAfter[x.key] ||= dict()); a[id] = Math.max(n, a[id] || 0); }
  const dropStash = key => { const v = readStash(MINE), id = key + '|' + ME; if (!has(v, id)) return; delete v[id]; writeStash(MINE, v); };
  const saveNow = () => { stash(offline()); for (const key of cardKeys) if (timers[key]) { clearTimeout(timers[key]); timers[key] = 0; flush(key); } };
  // On the next visit here, what didn't save is joined with what the db holds now, from the copy it was made from, and
  // kept as this visit's own until it saves.
  const unstash = () => {
    const from = stashes().map(k => [k, Object.values(readStash(k))]).filter(([, xs]) => xs.length);
    for (const x of from.flatMap(([, xs]) => xs)) {
      const key = x && typeof x.key === 'string' ? x.key : '';
      if (!cardKeys.has(key) || !x.state || typeof x.state !== 'object') continue;
      const mine = docState(x.state), was = x.base ? docState(x.base) : blank(), theirs = get(key);
      for (const [by, n] of savesOf(x)) cameAfter(key, by, n);
      // The db took the save that carries it: what stands there came after it (kept as it was, corrected or taken back,
      // here or elsewhere), so it is no news.
      if (x.as && has(base, key) && (own(base[key].writes || {}, x.by) || 0) >= x.as) { if (!counts(key, base[key].writes)) flush(key); continue; }
      // What it was written after is what that visit knew (x.after), never what this visit has saved since.
      const r = merge3(key, has(base, key) && bodySig(theirs) === bodySig(base[key]) && cameFrom(key, base[key], x.base ? docState(x.base) : null, Object.fromEntries(savesOf(x))) ? theirs : was, mine, theirs);
      if (bodySig(r.state) === bodySig(theirs)) { if (!counts(key, has(base, key) ? base[key].writes : null)) flush(key); continue; }
      state[key] = r.state; showCard(key); flush(key);
    }
    if (!from.length) return;
    const ok = stash(); for (const [k] of from) writeStash(k, {});      // its own copy first, so nothing is ever on no device
    if (ok === false) stash();                                          // no room beside the old ones: now there is
  };
  // The sends' records of this round, as read (see "send to Claude"); then every saved answer, each joined with this
  // visit's (a card being written, or read more recently on its own, keeps what it has). Returns the cards that changed
  // here, and the cards whose answers here aren't saved yet.
  const loadAnswers = async () => { const tick = ++clock; return joinDocs(await store.roundAnswers(ROUND.id), tick); };
  // A card with no saved answer in the db is unknown, never cleared (C3): it holds the answer that stands for it, as
  // it went (the card as it was then).
  const fromHead = key => {
    const h = headOf(itemsById.get(key).id); if (!h || !h.state) return null;
    const st = h.state;
    return { ...blank(), picks: [...st.picks], verdict: st.verdict || '', note: st.note || '', notes: toDict(st.notes || {}), useNote: st.useNote === true, kept: st.kept === true, versions: toDict(st.versions),
      seen: h.loose ? null : h.card ? snapOf(h.card) : null, rev: h.rev || 0 };
  };
  // `docs` read since `tick`: the sends' records first, then each card's saved answer joined with this visit's.
  const joinDocs = (docs, tick) => {
    readSends(docs.filter(d => String(d.id).startsWith(PRE)));
    const edits = readEdits(docs), saved = new Map(docs.filter(d => cardKeys.has(d.id)).map(d => [d.id, docState(d.data)]));
    const out = { changed: [], unsaved: [], met: [], arrived: [] };
    readWords(docs);
    for (const key of cardKeys) {
      if ((own(known, key) || 0) > tick || writing[key]) continue;
      if (saved.has(key)) drafted.add(key);
      const es0 = (own(edits, itemsById.get(key).id) || []).filter(e => e.by !== ME && e.n > Math.max(own(own(after, key) || {}, e.by) || 0, own(own(keptAfter, key) || {}, e.by) || 0)), es = es0.length ? es0 : null, raw = saved.get(key) || (es ? blank() : fromHead(key) || blank()), read = es ? withEdits(key, whole(key, raw), es) : whole(key, raw);
      if (es) drafted.add(key);
      const { r, theirs, older } = joinRead(key, read);
      if (older) continue;
      setBase(key, theirs, tick);
      if (bodySig(r.state) !== bodySig(get(key)) || r.state.rev !== get(key).rev) { state[key] = r.state; out.changed.push(key); }
      if (r.met) out.met.push(key); else if (r.arrived && loaded) out.arrived.push(key);
      if (bodySig(r.state) !== bodySig(theirs) || lacks(key, raw) || (es && !holds(raw, read)) || !counts(key, theirs.writes)) out.unsaved.push(key);
    }
    verified = true; slowLoad = false;
    return out;
  };
  let unstashed = false;             // what this device kept joins at the first read that succeeds, whichever asked for it
  const afterLoad = (r, first) => {
    const figs = first ? null : figsNow();      // answers from elsewhere change the counts
    r.changed.forEach(showCard);
    if (!unstashed) { unstashed = true; unstash(); }
    dropHeld();
    if (offline()) keepOffline();      // what has only now loaded is kept on this device too
    renderBar(); renderSummary(); syncViewer();
    if (figs) safely(() => turnFigures(figs));
    DATA.cards.filter(recap).forEach(c => syncFold(c.key));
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
  // A tap plays what it opens (slide-in, page.css), and nothing that was open already: only that one is marked, before it
  // shows, and only for as long as it plays, so a redraw plays nothing again.
  const plays = e => { if (!e) return; e.dataset.tapped = ''; setTimeout(() => { delete e.dataset.tapped; }, 400); };
  document.addEventListener('click', ev => { const d = ev.target.closest('summary')?.parentElement; if (d && !d.open) { fillRound(d.dataset.id); plays(d); } }, true);
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const tileEl = b.closest('.tile'), key = b.closest('[data-item]')?.dataset.item;
    const act = b.dataset.act;
    const off = b.getAttribute('aria-disabled') === 'true';
    if (ev.detail > 1 && (act === 'pick' || act === 'choose' || act === 'verdict')) return;      // a double press is one answer
    if (act === 'mic') return off ? explain(b) : mic(b);
    if (act === 'note-room') return noteRoom(b);
    if (act === 'tidy') return off ? explain(b) : tidy(b.closest('.note'), true);
    if (act === 'tidy-use') return useTidy(b.closest('.note'));
    if (act === 'tidy-keep') { const box = b.closest('.note'); closeTidy(box); return $('textarea', box)?.focus({ preventScroll: true }); }
    if (act === 'tidy-retry') { const box = b.closest('.note'); closeTidy(box); return tidy(box, true); }     // focus stays in its panel (E2)
    if (act === 'tidy-undo') return undoTidy(b.closest('.note'));
    if (act === 'unfold') return unfold(b.closest('.dec'));
    if (act === 'add-note') { const n = $('.dec-body > .note', b.closest('.dec')); n.dataset.open = ''; syncFold(key); const ta = $('textarea', n); grow(ta); ta.focus(); return; }
    if (act === 'fold-note') return goToNote(key, $('.dec-body > .note textarea', b.closest('.dec')));
    if (act === 'fold') { const el = b.closest('.dec'); markRead(itemsById.get(el.dataset.item)); foldHere(el); return $('.fold button', el).focus({ preventScroll: true }); }
    if (act === 'why') return toast(b.title);
    if (act === 'verdict') return setVerdict(key, b.dataset.v);
    if (act === 'verdict-undo') return undoVerdict(key);
    if (act === 'use-note') return useNote(key);
    if (act === 'keep') return keepAnswer(key);
    if (act === 'conflict') return settleConflict(key, b.dataset.field || 'picks', b.dataset.side, b.dataset.sub);
    if (act === 'clear-all') return off ? undefined : openClear();
    if (act === 'clear-no') return closeClear(true);
    if (act === 'clear-yes') return clearAll();
    if (act === 'drop-rest') return askDrop(true);
    if (act === 'drop-no') return askDrop(false);
    if (act === 'drop-yes') return settleSend('drop');
    if (act === 'bar-there') return settleSend('there');
    if (act === 'bar-load') return loadAgain();
    if (act === 'bar-reload') return marksLeft().length ? askReload(true) : reloadNow();
    if (act === 'bar-stay') return askReload(false);
    if (act === 'bar-reload-yes') return reloadNow();
    if (act === 'bar-anyway') { reasonAsk = false; if (toAgent.on()) sendNew(); renderBar(); return sendBtn.focus(); }
    if (act === 'bar-next') { const c = nextOn(); return c && goTo(c.key); }
    if (act === 'bar-reason') {
      const k = outgoing().find(x => noReason(itemsById.get(x), get(x))); reasonAsk = false; renderBar(); if (!k) return;
      return goToNote(k, $('#item-' + CSS.escape(k) + ' > .dec-body > .note textarea'));
    }
    if (act === 'bar-retry') { for (const k of unsaved) { clearTimeout(retry[k]); retry[k] = 0; flush(k); } return; }
    // Show: every card whose change didn't save opens, and the reviewer goes to the first, in page order: to the note
    // that didn't save, when one didn't, else to the card's title.
    if (act === 'bar-show') {
      const ks = DATA.cards.map(c => c.key).filter(k => unsaved.has(k)); if (!ks.length) return;
      ks.forEach(k => { const el = document.getElementById('item-' + k); if (el && el.hasAttribute('data-folded')) unfold(el); });
      const ta = $('#item-' + CSS.escape(ks[0]) + ' .note[data-unsaved] textarea'), tn = ta && ta.closest('.tile-note');
      if (!ta) return goTo(ks[0]);
      if (tn && tn.hidden) { tn.hidden = false; const tg = $('[data-act="note-toggle"]', tn.closest('.tile')); if (tg) tg.setAttribute('aria-expanded', 'true'); grow(ta); }
      goToNote(ks[0], ta);
      return;
    }
    if (act === 'copy-answers') return copyAnswers(b);
    if (act === 'copy-handoff') return copyHandoff(b);
    if (act === 'copy-commit') return copyCommit(b);
    if (act === 'copy-raw' || act === 'copy-step') return copyRaw(b);
    if (act === 'copy-code') return copyRaw(b, $('.wd', tileEl), itemsById.get(key).options.find(o => o.id === tileEl.dataset.opt).text);
    if (act === 'relive') return liveAsked ? undefined : startProgressLive(true);
    if (act === 'exact') return toggleExact(b);
    if (act === 'goto') { ev.preventDefault(); return goTo(b.dataset.key); }
    if (act === 'unsure') return toggleUnsure(b);
    if (act === 'to-card') { ev.preventDefault(); toTab('review'); return goTo('later' in b.dataset ? laterOn() : b.dataset.key); }
    if (act === 'peek') return togglePeek(key, b);
    if (act === 'more-skipped') return moreLeftOut(b);
    if (act === 'to-round') { ev.preventDefault(); return toRound(b.dataset.r); }
    if (act === 'to-work') { ev.preventDefault(); closeFloat(); return toWork(b.dataset.id); }
    if (act === 'lanes-all') return allLanes(b);
    if (act === 'done-toggle') { doneOpen = !doneOpen; return renderWork(); }
    if (act === 'next-toggle') return toggleNext(b);
    if (act === 'only' || act === 'only-all') return sift(act === 'only' ? b.dataset.k : '');
    if (act === 'heard' || act === 'heard-all') return siftHeard(b);
    if (act === 'away-close') return closeAway();
    if (act === 'away-more') return moreAway(b);
    if (act === 'round-close') return closeRound(b.closest('.rdo'), true);
    if (act === 'part-round') return showRound(b);
    if (act === 'work-open' || act === 'work-close') {
      const id = b.closest('.w').dataset.id; if (act === 'work-open') openWork.add(id); else openWork.delete(id); renderWork(); if (act === 'work-open') plays(document.querySelector('.w[data-id="' + CSS.escape(id) + '"]'));
      const row = $('#view-work .w[data-id="' + CSS.escape(id) + '"] .w-fold'); if (row) { row.focus({ preventScroll: true }); if (act === 'work-close') underNav(row); }
      return;
    }
    if (act === 'was') return showWas(tileEl, b.dataset.on === '1');
    if (act === 'film') return playFilm(b);
    if (act === 'quote') return toggleQuote(b);
    if (act === 'open' && tileEl?.hasAttribute('data-was')) return openViewer(key, 'was:' + tileEl.dataset.opt, b);
    if ((act === 'open' || act === 'open-work') && b.hasAttribute('data-failed')) return retryMedia(b);
    if (act === 'media-retry') return retryMedia(b.closest('.ba, .frame'));
    if (act === 'ba-view') return setView(b.closest('.ba-sw'), b.dataset.on === '1');
    if (act === 'ba-full') {
      const k = b.closest('.ba-sw').dataset.pair;
      if (k[0] === 'c') return openViewer(k.slice(2), pairFor(k)[0].id, b, undefined, true);
      const v = showOf(workItems().find(x => x.id === k.slice(2))); return openViewer('', v.options[0].id, b, v, true);
    }
    if (act === 'open-work') return openViewer('', b.dataset.opt, b, showOf(workItems().find(x => x.id === b.closest('.w').dataset.id)));
    if (act === 'open' && tileEl) return openViewer(key, tileEl.dataset.opt, b);
    // The answer is to the new version: given with the earlier one on show, it brings the new one back.
    if (act === 'pick' || act === 'choose') $$('#item-' + CSS.escape(key) + ' .tile[data-was]').forEach(t => (act === 'choose' || t === tileEl) && showWas(t, false));
    if (act === 'pick' && tileEl) return pick(key, tileEl.dataset.opt);
    if (act === 'choose') return pick(key, b.dataset.choice);
    if (act === 'edit' && tileEl) return startEdit(tileEl);
    if (act === 'edit-done' && tileEl) return doneEdit(tileEl);
    if (act === 'edit-back' && tileEl) return backToOriginal(tileEl);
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
    $$('[data-act="choose"]', el).forEach(x => { x.disabled = !canEdit(key) || c.mode === 'none'; if (x.hasAttribute('role')) { const on = s.picks.includes(x.dataset.choice); x.setAttribute('aria-checked', on); setGlyph($('.g', x), pickMark(c, on)); } });
    $$('.tile', el).forEach(t => {
      const on = s.picks.includes(t.dataset.opt); t.toggleAttribute('data-picked', on);
      const pb = $('[data-act="pick"]', t), o = c.options.find(x => x.id === t.dataset.opt);
      if (pb && o) { pb.disabled = !canEdit(key); pb.setAttribute('aria-checked', on); setGlyph($('.g', pb), pickMark(c, on)); pb.lastElementChild.textContent = on ? 'Picked' : 'Pick'; }
      if (o && editable(c, o)) syncWords(t, c, s, o);
    });
    $$('[role="radiogroup"]', el).forEach(g => rove(g));
    const pk = $('.dec-pos > .picked', el); if (pk) pk.textContent = picksWord(c, s);
    $$('[data-act="verdict"]', el).forEach(x => { const on = s.verdict === x.dataset.v; x.disabled = !canEdit(key); x.setAttribute('aria-pressed', on); setGlyph($('.g', x), on ? x.dataset.v + '-on' : x.dataset.v); });
    syncVNote(key);
    const nt = $('.dec-body > .note textarea', el);
    // What the note asks, as its label: on a verdict card, focus taken there by Needs changes is heard as the question.
    if (nt && canEdit(key)) { const ask = questionOf(c, s), l = nt.labels[0], h = noteLabel(c, null, ask); nt.placeholder = NOTE_HINT; if (l && l.innerHTML !== h) l.innerHTML = h; }
    // A note on a card that asks for a pick: the offer to make it the answer, while nothing is picked (R1). It answers
    // only for the words it was given for: changed elsewhere, it is offered again.
    const nu = $('.note-use', el), nb = nu && $('[data-act="use-note"]', nu);
    if (nu) {
      const was = nu.hidden;
      nu.hidden = !canEdit(key) || !noteText(s.note) || !!validPicks(c, s).length || !!s.verdict;
      nb.setAttribute('aria-pressed', noteOk(s)); setGlyph($('.g', nb), noteOk(s) ? 'box-on' : 'box');
      if (was && !nu.hidden && !offered.has(key)) { offered.add(key); say('You can use this note as your answer to “' + c.title + '”.'); }
    }
    syncChanged(key);
    // New: hidden once the card has an answer (the reviewer answered it, here or elsewhere); it counts as seen only
    // once it has been on screen here.
    const nm = $('.dec-body > h2.title .new', el);
    if (nm) nm.hidden = !ready || !['', null, undefined, false, 'note'].includes(kindOf(c, s));      // a note alone is no answer
    // A folded card whose answer was taken back (Undo, or another tab), or that changed, opens whole again: never a
    // blank folded row, and never a change out of sight.
    if (el.hasAttribute('data-folded') && !foldable(c) && !heldFolds.has(key)) keepPlace(() => setFold(el, false));
    syncFold(key); syncViewer(); syncHeard(key);
  };
  // Under None of these and Decide later: what was chosen, and whether it goes with the next send or when it went, with
  // Undo while it stands (V1, V2, V3), after a reload too.
  const syncVNote = key => {
    const c = itemsById.get(key), s = get(key), el = document.getElementById('item-' + key), vn = el && $('.v-note', el); if (!c || !vn) return;
    const h = s.verdict ? headOf(c.id) : null, sent = !!h && !readyOf(key) && h.kind !== 'withdrawn';
    // It says only what is so (D1): sent (and when), accepted in chat, held back until the reviewer looks, or going next.
    const when = sent ? (h.source === 'chat' ? ' Accepted in chat.' : ' Sent to ' + sentTo(h) + ' ' + sentWhen(h.at) + '.') : heldOf(key) ? ' Held until you choose or check this card.' : ' Included in your next send.';
    const t = s.verdict === 'later' ? 'Left for later.' + when : s.verdict === 'none' ? 'None of these.' + when : '';
    vn.hidden = !t;
    const html = t ? '<span>' + (sent && h.source !== 'chat' ? timed(t, h.at, 'vn:' + key) : esc(t)) + '</span>' + (canEdit(key) ? '<button type="button" class="btn ghost small" data-act="verdict-undo">' + ic('undo') + '<span>Undo</span></button>' : '') : '';
    paint(vn, html);
  };
  // Claude changed the card after it was answered: what changed, and Keep my answer (when the answer still fits the
  // card). Changing the answer clears it too; a note or a film's moment alone does not.
  const choosers = new WeakMap();
  const syncChanged = key => {
    const c = itemsById.get(key), s = get(key), el = document.getElementById('item-' + key), box = el && $('.changed', el); if (!box) return;
    const list = changedOf(c), fits = !!list && !!kindOf(c, s) && fitsNow(c, s);
    const old = behind.has(key); box.hidden = !list && !old;
    if (old) box.innerHTML = '<p>' + gl('changed') + '<span><b>' + esc(AGENT) + ' changed this card since you opened the page.</b> Reload the page to answer it as it is now.</span></p>';
    // What changed is a list, one change to a line (D2).
    else if (list) box.innerHTML = '<p>' + gl('changed') + '<span><b>Changed since you answered.</b>' + (fits ? '' : ' Your answer no longer fits it: answer again.') + '</span></p>'
      + '<ul>' + list.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>'
      // Their version of a wording that is gone has no tile to stand on: it shows here until they answer again.
      + Object.keys(s.versions).filter(id => !c.options.some(o => o.id === id)).map(id => '<p class="was-yours">Your version of “' + esc(((s.seen && s.seen.o && own(s.seen.o, id)) || [])[0] || id) + '”: “' + esc(s.versions[id]) + '”</p>').join('')
      + (canEdit(key) && fits ? '<button type="button" class="btn small" data-act="keep">' + ic('check') + '<span>Keep my answer</span></button>' : '');
    // Two different answers for the same card (saved here and elsewhere, or sent from two tabs): each shown in full, each
    // button saying what it keeps, and the card waits for the reviewer's choice (A5, C5).
    const cf = $('.conflict', el), x = s.conflict, hs = headsSplit(key) ? headsOf(c.id) : null;
    cf.hidden = (!x && !hs) || !canEdit(key);
    if (cf.hidden) { cf.innerHTML = ''; choosers.delete(cf); return; }
    const meta = snapshot(c), rows = [];
    const full = t => (noteText(t) ? q(t) : 'no note');
    // Each answer in the words of the card it was given for, and said so where that isn't this one (R1).
    const older = sn => sn && sn.sig && sn.sig !== (c.sig || '') ? ', before the card changed:' : ':';
    const ans = (st, note) => answerLineOf(asSeen(c, st.seen), { picks: st.picks, verdict: st.verdict, note: st.useNote ? note : '', notes: {}, useNote: !!st.useNote, ...withVersions(st) }, true);
    const row = (f, texts, btns, label) => '<div class="cfx" role="group" aria-label="' + esc(label) + '">' + texts.map(([w, t]) => '<p><b>' + esc(w) + '</b> <span>' + esc(t) + '</span></p>').join('')
      + '<div class="row">' + btns.map(([side, name, ghost, sub]) => '<button type="button" class="btn small' + (ghost ? ' ghost' : '') + '" data-act="conflict" data-field="' + esc(f) + '" data-side="' + side + '"' + (sub ? ' data-sub="' + esc(sub) + '"' : '') + '>' + esc(name) + '</button>').join('') + '</div></div>';
    if (hs) {
      // Answers sent in the same minute are numbered, so no two go by one name.
      const times = hs.map(h => sentWhen(h.at)), whenOf = h => { const i = hs.indexOf(h), same = times.filter(t => t === times[i]).length; return times[i] + (same > 1 ? ' (' + (times.slice(0, i + 1).filter(t => t === times[i]).length) + ' of ' + same + ')' : ''); };
      rows.push(row('head', [['Yours:', linesOf({ kind: kindOf(c, s) || 'answer', state: stateOf(s), card: asSeen(c, s.seen), was: null }).join(' ') || 'no answer'],
        ...hs.filter(h => !(h.state && h.hash === answerHash(s))).map(h => ['Sent to ' + sentTo(h) + ' ' + whenOf(h) + ':', h.state && h.card ? linesOf({ kind: h.kind, state: h.state, card: h.card, was: null }).join(' ') : 'an answer'])],
        [['this', 'Keep your answer', true], ...hs.filter(h => h.state && h.hash !== answerHash(s)).map((h, i, a) => ['other', a.length > 1 ? 'Use the answer sent ' + whenOf(h) : 'Use the answer sent', false, h.sub])], 'Your answer'));
    }
    if (x && x.picks) {
      const gs = [x.picks, ...(x.also || [])], many = gs.length > 1;
      rows.push(row('picks', [['Yours' + older(s.seen), ans(s, s.note)], ...gs.map((g, i) => [(many ? 'Other ' + (i + 1) : 'The other') + older(g.seen), ans(g, x.note ?? s.note)])],
        [...gs.map((g, i) => ['other', many ? 'Use other ' + (i + 1) : 'Use the other answer', false, String(i)]), ['this', 'Keep your answer', true]], 'Your answer'));
    }
    if (x && typeof x.note === 'string') rows.push(row('note', [['Yours:', full(s.note)], ['The other:', full(x.note)]],
      [['other', 'Use the other note'], ['this', 'Keep your note', true], ...(noteText(x.note) && noteText(s.note) ? [['both', 'Keep both notes', true]] : [])], 'Your note'));
    for (const [o, tx] of Object.entries((x && x.notes) || {})) {
      const on = '“' + labelIn(meta, o) + '”', mine = own(s.notes, o) || '';
      rows.push(row('opt:' + o, [['Yours:', full(mine)], ['The other:', full(tx)]],
        [['other', 'Use the other note on ' + on], ['this', 'Keep your note on ' + on, true], ...(noteText(tx) && noteText(mine) ? [['both', 'Keep both notes on ' + on, true]] : [])], 'Your note on ' + on));
    }
    // Two versions of one wording, picked or not: what stands now, and each other, whole.
    for (const [o, xs] of Object.entries((x && x.words) || {})) {
      const on = '“' + labelIn(meta, o) + '”', mine = own(s.versions, o), was = c.options.find(y => y.id === o), many = xs.length > 1;
      rows.push(row('words:' + o, [[mine ? 'Yours:' : 'The original:', mine || was ? q(mine || wording(was.text)) : 'gone from the card'], ...xs.map((t, i) => [many ? 'Other ' + (i + 1) + ':' : 'The other:', q(t)])],
        [...xs.map((t, i) => ['other', (many ? 'Use other version ' + (i + 1) : 'Use the other version') + ' of ' + on, false, String(i)]), ['this', (mine ? 'Keep your version of ' : 'Keep the original of ') + on, true]], 'Your version of ' + on));
    }
    const only = x && x.words && Object.keys(x).length === 1;
    const html = '<p>' + gl('changed') + '<span><b>' + (hs && !x ? 'Two different answers were sent.' : only && !hs ? 'Two versions of a wording were saved.' : 'Two different answers were saved.') + '</b> Choose which to use.</span></p>' + rows.join('');
    if (choosers.get(cf) === html) return;              // drawn again only when it says something else, so a button keeps focus
    const fb = cf.contains(document.activeElement) ? document.activeElement.textContent : '';
    choosers.set(cf, html); cf.innerHTML = html;
    if (fb) ($$('button', cf).find(b => b.textContent === fb) || $('button', cf))?.focus({ preventScroll: true });
  };
  // The reviewer's choice between two saved answers: the chosen one stays, for the card it was given for, the other
  // goes, and the card can go again.
  const settleConflict = (key, field, side, sub) => {
    const s = get(key), x = s.conflict, c = itemsById.get(key); if (!canEdit(key) || !c) return;
    if (field === 'head') {
      // Two answers that went: the one chosen is the answer, and it names every answer it chose between (`resolves`).
      const hs = headsOf(c.id), h = side === 'other' ? hs.find(y => y.sub === sub) : null; if (!hs.length) return;
      if (h && h.state) { s.picks = [...h.state.picks]; s.verdict = h.state.verdict || ''; s.note = h.state.note || ''; s.notes = toDict(h.state.notes || {}); s.versions = takeVersions(s, h.state); s.useNote = !!h.state.useNote; s.useNoteFor = null; s.cleared = null; s.kept = !!h.state.kept; if (h.card) s.seen = snapOf(h.card); }
      s.resolves = hs.map(y => y.sub).sort();
      touch(key, false); showCard(key); save(key); focusTitle(key);
      return say(s.conflict ? 'Chosen. ' + conflictsLeft(s) + ' more to choose.' : 'Chosen.');
    }
    if (!x) return;
    const cf = copyCf(x);
    if (field === 'picks' && cf.picks) { if (side === 'other') { const g = [cf.picks, ...(cf.also || [])][+sub || 0]; if (!g) return; s.versions = takeVersions(s, g); Object.assign(s, { picks: [...g.picks], verdict: g.verdict || '', useNote: !!g.useNote, useNoteFor: g.useNoteFor ?? null, kept: !!g.kept, cleared: null }); if (g.seen) s.seen = g.seen; } delete cf.picks; delete cf.also; }
    else if (field === 'note' && typeof cf.note === 'string') { if (side === 'other') { s.note = cf.note; if (!noteText(s.note)) s.useNote = false; } else if (side === 'both') s.note = both(s.note, cf.note); delete cf.note; }
    else if (field.startsWith('opt:') && cf.notes && has(cf.notes, field.slice(4))) { const o = field.slice(4), v = side === 'other' ? cf.notes[o] : side === 'both' ? both(own(s.notes, o) || '', cf.notes[o]) : null; if (v !== null) s.notes = v.trim() ? { ...s.notes, [o]: v } : omit(s.notes, o); delete cf.notes[o]; if (!Object.keys(cf.notes).length) delete cf.notes; }
    else if (field.startsWith('words:') && cf.words && has(cf.words, field.slice(6))) { const o = field.slice(6), t = side === 'other' ? cf.words[o][+sub || 0] : null; if (side === 'other' && !t) return; if (t) setWords(s, o, t); delete cf.words[o]; if (!Object.keys(cf.words).length) delete cf.words; }
    s.notes = toDict(s.notes);
    s.conflict = Object.keys(cf).length ? cf : null;
    touch(key, false); showCard(key); save(key);       // the choice never signs it for today's card: what changed since is still shown (R1)
    focusTitle(key); say(s.conflict || headsSplit(key) ? 'Chosen. ' + (conflictsLeft(s) + (headsSplit(key) ? 1 : 0)) + ' more to choose.' : 'Chosen.');
  };
  const conflictsLeft = s => { const x = s.conflict; return x ? (x.picks ? 1 : 0) + (typeof x.note === 'string' ? 1 : 0) + Object.keys(x.notes || {}).length + Object.keys(x.words || {}).length : 0; };
  // Keep both: every line of each, in order, the reviewer's first (C5).
  const both = (a, b) => [a.replace(/\s+$/, ''), b.replace(/^\s+/, '')].filter(Boolean).join('\n');
  const focusTitle = key => { const el = document.getElementById('item-' + key); $('.dec-body h2', el || document.body)?.focus({ preventScroll: true }); };
  // Keep my answer: it stands for the card as it is now (its picks of options that are gone drop), and goes again as a
  // confirmation.
  // Keep my answer only where the answer, trimmed to the card as it is now, still fits it: never two picks on a card
  // that takes one, nor a pick or None of these on a card that asks only for a note (C6).
  const fitsNow = (c, s) => (c.mode !== 'one' || validPicks(c, s).length <= 1) && (pickable(c) || (!s.picks.length && !s.verdict));
  const keepAnswer = key => {
    const s = get(key), c = itemsById.get(key); if (!c || !canEdit(key) || !kindOf(c, s) || !fitsNow(c, s)) return;
    s.picks = validPicks(c, s); s.notes = toDict(liveNotes(c, s)); s.versions = liveVersions(c, s); s.seen = snapOf(c); s.kept = true;
    showAnswer(key); save(key); focusTitle(key); say('Kept your answer for the card as it is now.');
  };
  // The reviewer deciding: what they answered is the card as it is now. A note (or a film's moment) that doesn't decide
  // anything leaves the card's change for them to look at.
  const touch = (key, decides = true) => {
    const s = get(key), c = itemsById.get(key);
    // Answering the card as it is now: what the answer holds fits it (C6). Picks and notes on options that are gone go;
    // a card that asks only for a note holds no pick, None of these or Decide later.
    if (c && decides) {
      s.seen = snapOf(c); s.kept = false;
      s.picks = c.mode === 'one' ? validPicks(c, s).slice(0, 1) : validPicks(c, s); s.notes = toDict(liveNotes(c, s)); s.versions = liveVersions(c, s);
      if (!pickable(c)) { s.picks = []; s.verdict = ''; s.useNote = false; s.useNoteFor = null; s.cleared = null; }
      if (s.picks.length || s.verdict || s.useNote) heardOut();
    }
    $$('.elsewhere', document.getElementById('item-' + key) || document.body).forEach(x => { x.hidden = true; });
  };
  const useNote = key => {
    const s = get(key), c = itemsById.get(key); if (!c || !canEdit(key) || !pickable(c) || c.approval) return;
    if (noteOk(s)) { s.useNote = false; s.useNoteFor = null; } else { s.useNote = true; s.useNoteFor = textHash(noteText(s.note)); }
    touch(key); showAnswer(key); save(key);
  };
  const pick = (key, opt) => {
    const c = itemsById.get(key), s = get(key); if (!c || !cardKeys.has(key) || c.mode === 'none' || !canEdit(key)) return;
    if (s.picks.includes(opt)) s.picks = s.picks.filter(x => x !== opt);
    else s.picks = c.mode === 'one' ? [opt] : [...validPicks(c, s), opt];
    s.verdict = ''; s.useNote = false; s.useNoteFor = null; s.cleared = null;
    touch(key); showAnswer(key); save(key);
    // Needs changes, one tap: the reviewer is taken to the note, which asks what needs to change, and the card stays
    // open for it; any other single pick folds the card a moment later (round 9).
    if (c.approval && opt === CHANGES && s.picks.includes(CHANGES)) !cur && $('#item-' + CSS.escape(key) + ' > .dec-body > .note textarea')?.focus();
    else if (c.mode === 'one' && s.picks.includes(opt)) foldAfterPick(key, opt);
  };
  // None of these, or Decide later: either one stands in for the picks. Pressing it again, or Undo, takes it back, and
  // the picks it cleared come back with it (kept with the answer, so Undo works after a reload too).
  const putBack = s => { const was = s.cleared || {}; s.verdict = ''; s.picks = [...(was.picks || [])]; s.useNote = was.useNote === true; s.useNoteFor = s.useNote ? was.useNoteFor ?? null : null; s.cleared = null; };
  const setVerdict = (key, v) => {
    const c = itemsById.get(key), s = get(key); if (!c || !pickable(c) || !canEdit(key) || !VERDICT[v] || (c.approval && v === 'none')) return;
    if (s.verdict === v) putBack(s);
    else { if (!s.verdict) s.cleared = { picks: [...s.picks], ...(s.useNote ? { useNote: true, useNoteFor: s.useNoteFor ?? null } : {}) }; s.verdict = v; s.picks = []; s.useNote = false; s.useNoteFor = null; }
    touch(key); showAnswer(key); save(key);
    if (s.verdict) say(v === 'none' ? 'None of these.' : 'Left for later.');     // the card says when it goes, with Undo: no message over the page
  };
  // Undo takes it back only while it still stands: a pick made since is the reviewer's newer answer, and stays. A card
  // that folded meanwhile opens again, showing what Undo gave back; focus goes back to the button it undid.
  const undoVerdict = key => {
    const s = get(key); if (!s.verdict || !canEdit(key)) return;
    const was = s.verdict;
    putBack(s);
    const el = document.getElementById('item-' + key); if (el && el.hasAttribute('data-folded')) keepPlace(() => setFold(el, false));
    touch(key); showAnswer(key); save(key);
    $('[data-act="verdict"][data-v="' + was + '"]', el || document.body)?.focus({ preventScroll: true });
    say(was === 'later' ? 'Decide later taken back.' : 'None of these taken back.');
  };
  // Clear all my answers (the owner, round 8): every answer not yet sent (picks, None of these, Decide later, notes),
  // after a confirm the page draws itself, through the same save as an un-pick, so the db and other devices agree. A
  // card whose answer was sent, or is in a send still going (it may be in Comments), or that holds two answers to
  // choose between, is left as it is. Undo gives back each cleared answer the reviewer hasn't answered again since.
  const hasWords = t => !!noteText(t);
  const holdsAny = s => s.picks.length > 0 || !!s.verdict || hasWords(s.note) || Object.values(s.notes).some(hasWords) || Object.keys(s.versions).length > 0;
  const clearKeys = () => {
    const rec = recovering(), going = new Set(rec ? rec.left.map(([cid]) => cid) : []);
    return DATA.cards.filter(c => { const s = get(c.key); return canEdit(c.key) && !going.has(c.id) && !headsOf(c.id).length && !s.conflict && !headsSplit(c.key)
      && holdsAny(s); }).map(c => c.key);
  };
  const clearQ = n => 'Clear your answers on ' + plural(n, 'card') + '?';      // what it never touches is said once, under the button, and read with this
  // The cards the confirm named: Clear them clears those and no others, whatever arrives while it is open.
  let clearNamed = [], clearing = false;
  const syncClear = () => {
    const box = $('.clear-all', views.review); if (!box) return;
    const keys = clearKeys(), b = $('[data-act="clear-all"]', box), cf = $('.clear-confirm', box);
    b.setAttribute('aria-disabled', String(!!sending || clearing));
    if (!cf.hidden && (sending || !clearNamed.some(k => keys.includes(k)))) closeClear(cf.contains(document.activeElement));
    // Nothing to clear, no button; one that goes hands its focus to the button under it.
    const on = box.contains(document.activeElement); box.hidden = viewOnly || !canWrite || !ready || (!keys.length && !clearing);
    if (on && box.hidden) $('[data-act="copy-handoff"]', views.review)?.focus({ preventScroll: true });
  };
  const openClear = () => {
    const box = $('.clear-all', views.review), keys = clearKeys(); if (!box || !keys.length || clearing) return;
    clearNamed = keys;
    $('#clear-q').textContent = clearQ(keys.length); $('.clear-confirm', box).hidden = false;
    $('[data-act="clear-all"]', box).setAttribute('aria-expanded', 'true'); $('[data-act="clear-no"]', box).focus();     // the safe choice first
  };
  const closeClear = back => {
    const box = $('.clear-all', views.review); if (!box) return;
    $('.clear-confirm', box).hidden = true; const b = $('[data-act="clear-all"]', box); b.setAttribute('aria-expanded', 'false'); if (back) b.focus();
  };
  document.addEventListener('keydown', ev => { const cf = $('.clear-confirm'); if (ev.key === 'Escape' && cf && !cf.hidden && cf.contains(document.activeElement)) closeClear(true); });
  // Clear them reads the answers fresh first (as Send does), so a send another device made meanwhile is never cleared;
  // a read that fails clears nothing and says so.
  const clearAll = async () => {
    const named = clearNamed; closeClear(true); if (!named.length || clearing) return;
    const restWord = (recovering() || {}).done ? 'the rest' : 'it';      // as the bar names it now, before anything changes
    // Send waits while the answers are read (the review of round 9): a send begun meanwhile would stop on the clear.
    clearing = true; syncClear(); renderBar();
    let read = true;
    try { const tick = ++clock, docs = await within(store.roundAnswers(ROUND.id, true), 8000); afterLoad(joinDocs(docs, tick), false); } catch (e) { read = false; }
    clearing = false; renderBar();
    if (!read) { syncClear(); return toast('Couldn’t check for answers sent from another device, so nothing was cleared. Try again.'); }
    if (sending) { syncClear(); return toast('Nothing was cleared: ' + (sending === 'dropping' ? 'Don’t send ' + restWord + ' was being noted' : sending === 'confirming' ? 'the send you found was being noted' : 'a send began') + ' meanwhile. Try again once it’s done.'); }
    const now = new Set(clearKeys()), keys = named.filter(k => now.has(k));
    if (!keys.length) { syncClear(); return toast('Nothing was cleared: those answers were sent or changed meanwhile.'); }
    // Undo gives each answer back as it was, with the card it was given against (seen) and whether it was kept: an
    // answer held because Claude changed its card stays held, never a fresh answer to today's card.
    const was = new Map(keys.map(k => { const s = get(k); return [k, JSON.parse(JSON.stringify({ picks: s.picks, verdict: s.verdict || '', note: s.note || '', notes: s.notes, versions: s.versions, useNote: !!s.useNote, useNoteFor: s.useNoteFor || null, cleared: s.cleared || null, seen: s.seen || null, kept: !!s.kept }))]; }));
    for (const k of keys) {
      const s = get(k); s.picks = []; s.verdict = ''; s.note = ''; s.notes = dict(); s.versions = dict(); s.useNote = false; s.useNoteFor = null; s.cleared = null;
      touch(k); showCard(k); save(k);
    }
    toast('Cleared ' + plural(keys.length, 'answer') + '.' + (keys.length < named.length ? ' ' + (named.length - keys.length === 1 ? 'One was sent or changed meanwhile and stays as it is.' : named.length - keys.length + ' were sent or changed meanwhile and stay as they are.') : ''), () => undoClear(was), 'Undo', true);
  };
  const undoClear = was => {
    let n = 0;
    for (const [k, v] of was) {
      const s = get(k);
      if (!canEdit(k) || holdsAny(s)) continue;     // answered again since: that newer answer stays
      s.picks = [...v.picks]; s.verdict = v.verdict; s.note = v.note; s.notes = toDict(v.notes); s.versions = toDict(v.versions); s.useNote = v.useNote; s.useNoteFor = v.useNoteFor; s.cleared = v.cleared; s.seen = v.seen; s.kept = v.kept;
      touch(k, false); showCard(k); save(k); n++;
    }
    if (document.activeElement === document.body || toastEl.contains(document.activeElement)) $('[data-act="clear-all"]')?.focus({ preventScroll: true });      // the button pressed went with the message
    say(n ? (n === 1 ? 'One answer is back.' : n + ' answers are back.') : 'Nothing to give back: you answered those cards again.');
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
    if (!cardKeys.has(key) || !canEdit(key)) return;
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

  // ---------- a wording edited in place ----------
  // Edit turns a wording into a field over its own words, which stay under it unseen, so it is as large as they are and
  // grows as they do. What is typed is kept as they go, as a note is, and is part of the answer only while that wording is
  // picked: editing picks nothing (the owner, round 19), so the tile says it isn't picked yet and Done goes to Pick. Done
  // closes the field; Escape gives back the words from before it opened. An empty version is none, and neither is one the
  // same as the original: what stood before the change stands again. One too long is none either, and the last that fitted stays.
  // had: the answer before the first change here; made: the answer that change left. had comes back only while made still
  // stands and hasn't gone (canGive): an answer given another way since, or sent, is what stood before the next change.
  const editors = new Map();
  const wordsOn = t => { const c = itemsById.get(t.dataset.item), o = c && c.options.find(x => x.id === t.dataset.opt); return { key: c.key, c, o, s: get(c.key) }; };
  const answerNow = (s, id) => JSON.parse(JSON.stringify({ picks: s.picks, verdict: s.verdict || '', useNote: !!s.useNote, useNoteFor: s.useNoteFor || null, seen: s.seen || null, kept: !!s.kept, cleared: s.cleared || null, words: own(s.versions, id) || '' }));
  const standing = (s, id) => stable([s.picks, s.verdict || '', !!s.useNote, own(s.versions, id) || '']);
  const answerSig = (s, id) => stable(answerNow(s, id));         // with the note it was given for, the card as shown and Keep my answer
  const NOT_BACK = 'Not brought back: these words were changed again since.';
  const setWords = (s, id, words) => { s.versions = words ? toDict({ ...s.versions, [id]: words }) : omit(s.versions, id); };
  const wentOut = key => {
    const cid = itemsById.get(key).id, h = answerHash(get(key)), rec = recovering();
    return headsOf(cid).some(x => x.hash === h) || (!!rec && rec.left.some(([id, e]) => id === cid && e.hash === h));
  };
  const canGive = (ed, key, id) => !!ed && !!ed.had && standing(get(key), id) === ed.made && !wentOut(key);
  const giveBack = (key, id, { words, ...had }) => { const s = get(key); Object.assign(s, JSON.parse(JSON.stringify(had))); setWords(s, id, words); touch(key, false); };
  // The original's words again: the answer before the change here (`had`) where it was another one; a wording that was
  // theirs already, or that went as theirs, stays picked, now in its own words.
  const dropWords = (key, id, had) => {
    const s = get(key);
    if (had && !(had.words && had.picks.includes(id))) giveBack(key, id, { ...had, words: '' });
    else if (own(s.versions, id)) { setWords(s, id, ''); touch(key, s.picks.includes(id)); }
  };
  // The words under the field keep its size: an end of line, or nothing at all, still takes its line.
  const mirror = (t, v) => { const w = $('.wd', t); delete w.dataset.v; w.textContent = v + (!v || v.endsWith('\n') ? '\u200b' : ''); };
  const refusal = v => { const n = [...v].length; return !v ? 'It can’t be empty.' : n > WORDS_MAX ? 'That is ' + n.toLocaleString('en-US') + ' characters, and ' + WORDS_MAX.toLocaleString('en-US') + ' is the most.' : ''; };
  const showRefusal = (t, why) => {
    const { c, s, o } = wordsOn(t), ta = $('.txt textarea', t), stays = versionOn(c, s, o) ? 'your last version' : 'the original';
    const msg = why ? why + (wording(ta && ta.value) ? ' Until it is shorter, ' : ' Until you write something, ') + stays + ' stays.' : '';
    $('.ed-msg', t).textContent = msg; if (ta) { if (msg) ta.setAttribute('aria-invalid', 'true'); else ta.removeAttribute('aria-invalid'); }
    return msg;
  };
  // A wording's tile as its answer stands. An open field follows the answer only when it changed elsewhere, and never over
  // words still too long to be saved: they are nowhere else.
  const syncWords = (t, c, s, o) => {
    const mine = versionOn(c, s, o), ed = editors.get(t), can = canEdit(c.key), pb = $('[data-act="pick"]', t), back = $('[data-act="edit-back"]', t), ta = $('.txt textarea', t);
    const tag = $('.yours', t), on = s.picks.includes(o.id); tag.hidden = !mine; tag.toggleAttribute('data-on', on); { const w = on ? 'Your version' : 'Your version, not picked'; if (tag.textContent !== w) tag.textContent = w; }
    $('[data-act="edit"]', t).disabled = !can;
    if (ed) {
      const want = mine || wording(o.text);
      if (want !== ed.want) {
        const now = wording(ta.value), why = now && refusal(now); ed.want = want; ed.from = mine; ed.had = null;
        if (!why) { ta.value = want; mirror(t, want); }
        showRefusal(t, why);
      }
      ta.readOnly = !can;
    } else { const w = $('.wd', t); if (w.dataset.v !== mine) { w.innerHTML = wordsHtml(c, s, o); w.dataset.v = mine; } }      // else a doubt opened in it stays open
    back.hidden = !mine && !ed; back.disabled = !can || (!mine && wording(ta && ta.value) === wording(o.text));
    const by = pickBy(c, o, mine);       // Pick is heard with the words it picks, and whose they are
    if (by) pb.setAttribute('aria-describedby', by); else pb.removeAttribute('aria-describedby');
  };
  const startEdit = t => {
    const { key, c, s, o } = wordsOn(t); if (editors.has(t) || !canEdit(key) || !editable(c, o)) return;
    const v = versionOn(c, s, o) || wording(o.text), ta = document.createElement('textarea');
    ta.value = v; ta.setAttribute('aria-label', 'Your version of ' + optName(c, o) + ', in “' + c.title + '”'); ta.setAttribute('aria-describedby', 'em-' + key + '.' + o.id);
    editors.set(t, { want: v, from: versionOn(c, s, o), had: null, made: '', whole: answerNow(s, o.id), stood: answerSig(s, o.id) });
    t.setAttribute('data-edit', ''); mirror(t, v); $('.txt', t).append(ta);
    $('.tile-foot > .row', t).hidden = true; const row = $('.ed-row', t); row.hidden = false; row.append($('.ed-back', t));
    showAnswer(key);
    ta.focus({ preventScroll: true }); ta.setSelectionRange(v.length, v.length);
  };
  const closeEdit = t => {
    const { key } = wordsOn(t), row = $('.ed-row', t);
    editors.delete(t); t.removeAttribute('data-edit'); showRefusal(t, ''); $('.txt textarea', t).remove();
    row.after($('.ed-back', t)); row.hidden = true; $('.tile-foot > .row', t).hidden = false;
    showAnswer(key);
  };
  document.addEventListener('input', ev => {
    const t = ev.target.closest('.tile[data-edit]'); if (!t || !ev.target.closest('.txt')) return;
    const { key, c, s, o } = wordsOn(t), ed = editors.get(t), v = wording(ev.target.value), why = refusal(v), orig = wording(o.text), was = standing(s, o.id), all = answerSig(s, o.id);
    mirror(t, ev.target.value); if (!canEdit(key)) return;
    if (!why && v !== orig) {
      if (!canGive(ed, key, o.id)) ed.had = answerNow(s, o.id);
      setWords(s, o.id, v); touch(key, s.picks.includes(o.id)); ed.made = standing(s, o.id);
    } else if (!v || !why) {
      const had = canGive(ed, key, o.id) ? ed.had : null; ed.had = null;
      if (v) dropWords(key, o.id, had); else if (had) giveBack(key, o.id, had);
    }
    ed.want = versionOn(c, s, o) || orig;
    if (all === ed.stood) ed.stood = answerSig(s, o.id);       // the answer is still the one this field made
    showAnswer(key); if (standing(s, o.id) !== was) save(key);
    showRefusal(t, v ? why : '');       // emptied to write it anew: said only at Done
  });
  document.addEventListener('keydown', ev => {
    const t = ev.key === 'Escape' && !ev.isComposing && ev.target.closest?.('.tile[data-edit]'); if (!t || !(ev.target.closest('.txt') || ev.target.closest('.ed-row'))) return;
    ev.preventDefault(); ev.stopPropagation(); leaveEdit(t);
  });
  // Escape: the answer from before the field opened, whole (one held because its card changed stays held), or only its
  // words where the answer changed elsewhere meanwhile. What was typed can be brought back, but never over an answer
  // given since; words too long to be saved come back in their field, over the last ones that were.
  const leaveEdit = t => {
    const { key, c, s, o } = wordsOn(t), ed = editors.get(t), ta = $('.txt textarea', t); if (!ed) return;
    const raw = ta.value, typed = wording(raw), last = own(s.versions, o.id) || '', before = ed.from, can = canEdit(key), changed = can && typed !== (before || wording(o.text));
    if (can && last !== before) {
      if (answerSig(s, o.id) === ed.stood) giveBack(key, o.id, ed.whole); else { setWords(s, o.id, before); touch(key, false); }
      save(key);
    }
    closeEdit(t); $('[data-act="edit"]', t).focus({ preventScroll: true });
    const left = own(get(key).versions, o.id) || '', long = !!refusal(typed);
    if (changed && typed) toast('Your change to “' + optName(c, o) + '” is undone.', () => {
      const now = editors.get(t), n = get(key), field = $('.txt textarea', t);
      if (!canEdit(key) || (own(n.versions, o.id) || '') !== left || (now && wording(field.value) !== now.want)) return toast(NOT_BACK);
      const words = long ? last : typed; if (words && words !== before) { setWords(n, o.id, words); touch(key, n.picks.includes(o.id)); showCard(key); save(key); }
      if (!long && !now) { $('[data-act="edit"]', t.isConnected ? t : document.body)?.focus({ preventScroll: true }); return say('Your version is back.'); }
      if (!now) startEdit(t); const f = $('.txt textarea', t); f.value = raw; f.dispatchEvent(new Event('input', { bubbles: true })); f.focus({ preventScroll: true });
    }, 'Bring it back', true, t);
  };
  const doneEdit = t => {
    const { key, c, s, o } = wordsOn(t), ed = editors.get(t), ta = $('.txt textarea', t); if (!ed) return;
    const why = canEdit(key) ? refusal(wording(ta.value)) : ''; if (why) { say(showRefusal(t, why)); ta.focus(); return; }
    closeEdit(t);
    const now = versionOn(c, get(key), o), picked = get(key).picks.includes(o.id);
    $('[data-act="' + (now && now !== ed.from ? 'pick' : 'edit') + '"]', t).focus({ preventScroll: true });
    if (now && now !== ed.from) say('Your version of “' + optName(c, o) + '” is kept' + (picked ? ', and is your pick.' : '. Pick it to make it your answer.'));
  };
  // Back to the original (dropWords), with Undo, which brings back the version and, while its field is open, what was in it.
  const backToOriginal = t => {
    const { key, c, s, o } = wordsOn(t), ed = editors.get(t), ta = $('.txt textarea', t), typed = ta && ta.value, had = answerNow(s, o.id); if (!canEdit(key)) return;
    const before = canGive(ed, key, o.id) ? ed.had : null; dropWords(key, o.id, before);
    const left = standing(s, o.id);
    if (ed) { ed.want = wording(o.text); ed.had = null; ta.value = ed.want; mirror(t, ed.want); showRefusal(t, ''); }
    showAnswer(key); save(key);
    if (ed) ta.focus({ preventScroll: true }); else $('[data-act="edit"]', t).focus({ preventScroll: true });
    toast('Back to the original of “' + optName(c, o) + '”.', () => {
      // Answered since: only the words come back, and only where none were written over them.
      const same = standing(get(key), o.id) === left; if (!canEdit(key) || (!same && own(get(key).versions, o.id))) return toast(NOT_BACK);
      const back = () => { if (same) giveBack(key, o.id, had); else { setWords(get(key), o.id, had.words); touch(key, get(key).picks.includes(o.id)); } };
      if (ed && editors.get(t) === ed) {
        back(); ed.had = same ? before : null; save(key);
        ta.value = typed; ta.dispatchEvent(new Event('input', { bubbles: true })); return ta.focus({ preventScroll: true });
      }
      if (!had.words) return;        // what was refused went with its field
      back(); showCard(key); save(key); say('Your version is back.');
    }, 'Undo', true, t);
  };

  // ---------- answered cards fold to one row ----------
  // A card folds once it has an answer or was left for later, and What I heard from you once it is read; never one that
  // changed since it was answered, or whose latest change hasn't saved.
  const foldable = (c, asked = false) => { const s = get(c.key), k = kindOf(c, s); return (k === 'answer' || k === 'later' || isRead(c) || asked && recap(c)) && !changedOf(c) && !unsaved.has(c.key) && !s.conflict && !headsSplit(c.key); };      // asked: the reviewer folds it themselves
  const firstWords = (t, n = 10) => { const w = String(t).trim().split(/\s+/); return w.slice(0, n).join(' ') + (w.length > n ? '…' : ''); };
  const labelOf = (c, id) => { const x = optsOf(c).find(o => o.id === id); return x ? optLabel(x) : id; };
  // An answer in a few words: what was chosen (one wording by its first words too, never only its nickname), then the
  // note, with how many notes there are on options.
  const answerText = (c, s) => {
    const kind = kindOf(c, s), picks = validPicks(c, s);
    const what = s.verdict === 'none' ? 'None of these' : kind === 'later' ? 'Left for later' : picks.map(id => { const o = c.options.find(x => x.id === id); const mine = o && versionOn(c, s, o), t = o && o.type === 'text' && picks.length === 1 ? String(mine || o.text).trim() : '', name = labelOf(c, id); return name + (t && t !== name ? ': “' + firstWords(t) + '”' : '') + (mine ? ', your version' : ''); }).join(', ');
    const note = noteText(s.note), on = Object.keys(liveNotes(c, s)).length;
    const words = note ? '“' + firstWords(note) + '”' : !what && on ? '“' + firstWords(Object.values(liveNotes(c, s))[0]) + '”' : '';
    const more = on && (note || what) ? (on > 1 ? on + ' notes on options' : '1 note on an option') : '';
    return [what, words, more].filter(Boolean).join(' · ');
  };
  // Where an answer stands, on its folded row and (for screen readers) by its title: Saving… (changed here, not
  // confirmed by the db yet), Not sent yet (saved), No reason yet (Needs changes with nothing written), Sent 08:14 (posted to Comments: the time its part posted),
  // Accepted in chat (Claude took it from chat, as the reviewer said), Claude replied (settled: Claude replied to or
  // resolved the very send that holds this exact answer: from Claude's record, never from silence, never by time, and never for Decide
  // later, which Claude doesn't act on). An answer changed since it was sent is a draft again until the next send. Two
  // answers saved at once, a card Claude changed, or a change that didn't save say so first.
  // A settled answer says who replied in plain words (the owner accepted "Claude replied" over "Settled" for 0.7).
  const CHANGED = 'Changed since you answered', CONFLICT = 'Two answers saved', REPLIED = AGENT + ' replied';
  const ON_DEVICE = 'On this device', UNSENT = 'Not sent yet', NO_REASON = 'No reason yet';
  const statusOf = (c, s) => {
    const here = net === 'off' && onDevice;      // no internet: it waits on this device, as the bar says
    if (unsaved.has(c.key)) return here ? ON_DEVICE : 'Not saved';
    if (s.conflict || headsSplit(c.key)) return CONFLICT;
    if (changedOf(c)) return CHANGED;
    const kind = kindOf(c, s); if (!kind) return '';
    const h = readyOf(c.key) ? null : headOf(c.id);
    if (h) return kind !== 'later' && settledOf(c, s, h) ? REPLIED : h.source === 'chat' ? 'Accepted in chat' : 'Sent to ' + sentTo(h) + ' ' + sentWhen(h.at);
    if (pending(c.key)) return here ? ON_DEVICE : 'Saving…';
    return kind === 'note' ? '' : noReason(c, s) ? NO_REASON : UNSENT;
  };
  // An answer is a decision, apart from whether what it sets going ran. A card that says what Claude does once it is
  // answered (action), answered so that it goes (a pick, or a note given as the answer; Approve on a verdict card) and
  // sent or accepted in chat, reads Recorded, not run until Claude records the run for that very answer (supersteward.py
  // ran): then Ran 09:12, or Didn't run with Claude's reason and, when Claude says so, what had already changed. Never from silence, never by time; Claude's record of an
  // earlier answer says nothing about this one.
  const ranFor = cid => { const m = progressRec.ran, x = isObj(m) ? own(m, cid) : null; return isObj(x) && typeof x.sub === 'string' && typeof x.hash === 'string' && Number.isInteger(x.rev) && typeof x.ok === 'boolean' && Number.isFinite(x.at) ? x : null; };
  const setsGoing = (c, s) => !!c.action && kindOf(c, s) === 'answer' && !s.verdict && (!c.approval || validPicks(c, s).join() === 'approve');
  const runOf = (c, s) => {
    const t = setsGoing(c, s) ? statusOf(c, s) : ''; if (!(t === REPLIED || t === 'Accepted in chat' || t.startsWith('Sent'))) return null;
    const h = headOf(c.id), x = ranFor(c.id);
    if (!h || !x || x.hash !== h.hash || !headsOf(c.id).some(y => settles(x, y))) return { word: 'Recorded, not run' };
    return x.ok ? { word: 'Ran ' + sentWhen(x.at), ran: true } : { word: 'Didn’t run', why: typeof x.why === 'string' ? x.why : '', part: typeof x.changed === 'string' ? x.changed : '' };
  };
  // The cards left folded on this device, by round: the next visit draws them folded from the start, so the page doesn't
  // draw them whole and then shrink as the answers arrive. Until they do, such a row (held) says only that it is loading; then
  // it opens if there is nothing to fold for.
  const FOLDS = 'supersteward.folds.' + hash(TITLE), heldFolds = new Set();
  const keepFolds = () => { if (verified) device.set(FOLDS, JSON.stringify([ROUND.id, ...$$('#view-review > .dec[data-folded]').map(el => el.dataset.item)])); };
  const holdFolds = () => {
    let kept = null; try { kept = JSON.parse(device.get(FOLDS)); } catch (e) {}
    // What I heard from you waits for nothing: what it says is on the page, and whether it was read is on this device.
    DATA.cards.filter(isRead).forEach(c => setFold(document.getElementById('item-' + c.key), true));
    if (!Array.isArray(kept) || kept[0] !== ROUND.id) return;
    for (const key of cardKeys) if (kept.indexOf(key) > 0 && !recap(itemsById.get(key))) { heldFolds.add(key); setFold(document.getElementById('item-' + key), true); }
  };
  const dropHeld = () => {
    if (!heldFolds.size) return;
    const keys = [...heldFolds]; heldFolds.clear();
    keepPlace(() => { for (const key of keys) { if (!foldable(itemsById.get(key))) setFold(document.getElementById('item-' + key), false); syncFold(key); } });
  };
  const syncFold = key => {
    const c = itemsById.get(key), el = document.getElementById('item-' + key); if (!c || !el) return;
    if (heldFolds.has(key)) { $('.fold-a', el).textContent = 'Loading your answer…'; $('.fold-s', el).textContent = '\u00a0'; return; }      // the line where it stands keeps its room
    const s = get(key), fa = $('.fold-a', el), fs = $('.fold-s', el), st = cardState(c), word = statusOf(c, s), sw = $('.st-word', el);
    const run = runOf(c, s), fn = $('.fold-n', el), rl = $('.ran-line', el);
    if (fa) {
      // While the saved answers load, the counts they may change keep their room, unseen, so nothing under the row moves.
      const own = recap(c) ? heardCounts(c.line, !loaded) : '', all = own && !loaded ? heardCounts(c.line) : own;
      fa.innerHTML = esc([own, answerText(c, s)].filter(Boolean).join(' · ')) + (all !== own ? '<span class="room">' + esc(all.slice(own.length)) + '</span>' : '');
    }
    // Claude's reply to this very answer, in its words; one marked replied without them says where it is.
    // A Decide later has words too when Claude answered what its note asked: shown, and the card stays left for later.
    const asked = kindOf(c, s) === 'later' && (word.startsWith('Sent ') || word === 'Accepted in chat') && settledOf(c, s, headOf(c.id), 'told');
    const back = word === REPLIED ? settledFor(c.id) : asked ? settledFor(c.id, 'told') : null, words = back && typeof back.reply === 'string' ? back.reply.trim() : '';
    const where = back && (headOf(c.id) || {}).source === 'chat' ? 'in your chat' : 'in Comments';
    const fr = $('.fold-r', el), sb = $('.said-back', el);
    if (fr) { const h = !back ? '' : words ? '<b>' + esc(AGENT) + ':</b> ' + esc(words) : esc(AGENT) + '’s reply is ' + where; if (fr.innerHTML !== h) fr.innerHTML = h; }
    if (sb) { const h = !back ? '' : '<p class="suggest">' + SAYS + '<span><b>' + esc(REPLIED) + '</b></span></p><div class="why">' + (words ? esc(words) : 'The reply is ' + where + '.') + '</div>'; sb.hidden = !back; if (sb.innerHTML !== h) sb.innerHTML = h; }
    const na = $('.note-add', el), nb = $('.dec-body > .note', el);
    if (na && nb) { if (noteText(s.note)) nb.dataset.open = ''; const open = 'open' in nb.dataset; na.hidden = open || !canEdit(key); nb.hidden = !open; }
    const hd = word.startsWith('Sent ') && !readyOf(key) ? headOf(c.id) : null, fh = hd ? timed(word, hd.at) : esc(word);
    if (fs && fs.innerHTML !== fh) fs.innerHTML = fh;
    if (fn) { fn.textContent = run ? run.word : ''; if (run) fn.dataset.run = run.ran ? 'ran' : run.why !== undefined ? 'failed' : 'not'; else delete fn.dataset.run; }
    // On the open card too, where the folded row's words are hidden: Recorded, not run in the quiet meta ink with a
    // clock; Ran and Didn't run in their tone, with Claude's reason.
    if (rl) {
      const done = run && (run.ran || run.why !== undefined);
      const html = !run ? '' : '<span class="meta-i"' + (done ? ' data-tone="' + (run.ran ? 'good' : 'bad') + '"' : '') + '>' + ic(!done ? 'clock' : run.ran ? 'check' : 'x') + '<span><b>' + esc(run.word) + '</b>' + (run.why ? ': ' + esc(run.why) : '') + (run.part ? '<span class="ran-part">Already changed: ' + esc(run.part) + '</span>' : '') + '</span></span>';
      rl.hidden = !html; if (rl.innerHTML !== html) rl.innerHTML = html;
    }
    if (sw) sw.textContent = (word ? ', ' + word : '') + (run ? ', ' + run.word : '');
    if (hd) $$('.note[data-item="' + CSS.escape(key) + '"] .state').forEach(e => { if (e.textContent !== 'Saved') return; e.textContent = 'Sent'; syncTools(e.closest('.note')); });      // an open card's note says it went
    el.toggleAttribute('data-alert', st === 'changed' || unsaved.has(key));
    // While the answer can still go with one, and has none yet.
    const fq = $('.fold-note', el), fqOn = document.activeElement === fq; if (fq) fq.hidden = !(canEdit(key) && !movedOn() && readyOf(key) && !noteText(s.note) && !Object.values(s.notes || {}).some(noteText));
    if (fq && fqOn && fq.hidden && el.hasAttribute('data-folded')) $('.fold button', el).focus({ preventScroll: true });
    const fu = $('.fold-up', el); if (fu) fu.hidden = !foldable(c, true);
    if (el.dataset.state !== st) { el.dataset.state = st; $$('.fold button > .g, .dec-body > h2.title > .g', el).forEach(g => setGlyph(g, st)); }
  };
  // What was sent can change while the page is open: a second answer that arrives brings its chooser at once (R16).
  const syncFolds = () => DATA.cards.forEach(c => { syncFold(c.key); if (headsSplit(c.key) || choosers.has($('#item-' + CSS.escape(c.key) + ' .conflict'))) safely(() => syncChanged(c.key)); });
  let activeKey = null, pointerAt = 0;
  // Being worked in: focus inside it, a note being dictated into, a note being improved (running or shown), or a wording
  // open to edit.
  const writingIn = el => (busy && !!micTa && el.contains(micTa)) || [...runs.keys()].some(b => el.contains(b)) || $$('.tidy', el).some(p => !p.hidden) || !!$('.tile[data-edit]', el);
  const busyIn = el => { const a = document.activeElement; return (a && a !== document.body && el.contains(a)) || writingIn(el); };
  // A card on screen folds and opens with a glide (180 ms), once the saved answers have settled in (as glyphs move): its
  // height and padding go from one state's to the other's, and page.css cuts what doesn't fit yet. Folding, the body is
  // inert at once (no focus, nothing read), fades, and is hidden at the end, while the folded row comes in over the
  // card's top; opening, the folded row goes at once and the body shows from the top down. At the start nothing has
  // moved, so keepPlace() holds what's on screen as before. Off screen, in a hidden tab or with Reduce Motion a card
  // changes at once, as it does when asked to (`still`). Turned again while it glides, it glides on from where it is.
  const GLIDE = 180, GLIDE_EASE = 'cubic-bezier(.31,.94,.34,1)', glides = new WeakMap(), gliding = new Set();     // page.css --ease
  // The page's scroll anchoring stays out of it while a card glides (from before it measures), so the card's top holds.
  const anchorOff = (el, on) => { if (on) gliding.add(el); else gliding.delete(el); document.documentElement.toggleAttribute('data-glide', gliding.size > 0); };
  const setFold = (el, on, still) => {
    const c = itemsById.get(el.dataset.item); if (!c) return;
    clearTimeout(foldSoon[c.key]);      // folded or opened meanwhile, by the reviewer or by moving on: a waiting fold is over
    if (!on && heldFolds.delete(c.key)) syncFold(c.key);
    const fold = $('.fold', el), body = $('.dec-body', el), run = glides.get(el), was = el.hasAttribute('data-folded');
    if (run && was === on) { if (on) syncFold(c.key); return; }      // already gliding there
    const r = !still && was !== on && (glyphsMove || run) && !reduce.matches && typeof el.animate === 'function' ? el.getBoundingClientRect() : null;
    const glide = !!r && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
    const cs = getComputedStyle(el), from = glide ? [r.height + 'px', cs.paddingTop, cs.paddingBottom] : null;     // as drawn now, mid-glide too
    if (run) run.stop();
    if (glide) anchorOff(el, true);
    el.toggleAttribute('data-folded', on);
    body.hidden = on; fold.hidden = !on;
    $('.fold button', el).setAttribute('aria-expanded', !on);
    if (glide) {
      if (!on) growAll($$('textarea', body));    // the open height counts each note's own height
      const to = [el.getBoundingClientRect().height + 'px', cs.paddingTop, cs.paddingBottom], opt = { duration: GLIDE, easing: GLIDE_EASE, fill: 'both' };
      const anims = [el.animate({ height: [from[0], to[0]], paddingTop: [from[1], to[1]], paddingBottom: [from[2], to[2]] }, opt)];
      if (on) {
        fold.style.top = to[1]; body.hidden = false; body.inert = true;
        anims.push(fold.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], opt), body.animate([{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], opt));
      }
      el.dataset.glide = '';
      const g = { stop: () => {
        if (glides.get(el) !== g) return;
        glides.delete(el); el.removeAttribute('data-glide'); fold.style.top = ''; body.inert = false; body.hidden = el.hasAttribute('data-folded');
        anims.forEach(a => a.cancel()); anchorOff(el, false);
      } };
      g.at = () => anims[0].effect.getComputedTiming().progress ?? 1;      // how far along it is, on its own curve
      glides.set(el, g);
      anims[0].finished.then(g.stop, g.stop);      // ended, or cancelled from outside: either way it settles
    }
    if (on) syncFold(c.key);
    keepFolds();
  };
  // Folds the answered cards the reviewer has left. One still in sight stays open, so nothing moves under them, unless
  // the page is only now settling at its top (its saved answers just arrived); one being worked in never folds. Folding
  // a card above the screen keeps what's on it in place.
  const foldLeft = all => keepPlace(() => {
    for (const el of $$('#view-review > .dec')) {
      const c = itemsById.get(el.dataset.item);
      if (!c || el.dataset.item === activeKey || el.hasAttribute('data-folded') || !foldable(c) || busyIn(el)) continue;
      if (!all || readNow.has(c.key)) { const r = el.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) continue; }      // read on this visit, it stays while it is in sight
      setFold(el, true);
    }
  });
  // Folding or opening cards above the screen keeps what's on screen where it was (`edge`: how far down it starts).
  const keepPlace = (fn, edge = 0) => {
    const anchor = $$('#view-review > .dec').find(el => el.getBoundingClientRect().bottom > edge), top0 = anchor ? anchor.getBoundingClientRect().top : 0;
    fn();
    if (anchor) { const d = anchor.getBoundingClientRect().top - top0; if (Math.abs(d) > 0.5) scrollBy(0, d); }
  };
  // A card folded from inside it can be taller than the screen, its top long gone: its row lands just under the tabs, so
  // the next question's title is in sight. The page scrolls in step with the glide, on the same curve, and at once where
  // nothing glides; the reviewer's own wheel, touch, press or key ends it there.
  const foldHere = el => {
    keepPlace(() => setFold(el, true));
    const by = el.getBoundingClientRect().top - topEdge() - 8, g = glides.get(el), y0 = scrollY; if (by >= 0) return;
    if (!g) return scrollBy({ top: by, behavior: 'instant' });
    const USER = ['wheel', 'touchstart', 'keydown', 'pointerdown']; let over = false;
    const end = () => { over = true; USER.forEach(t => removeEventListener(t, end, true)); };
    USER.forEach(t => addEventListener(t, end, { capture: true, passive: true }));
    const step = () => {
      if (over) return;
      const p = glides.get(el) === g ? g.at() : 1; scrollTo({ top: y0 + by * p, behavior: 'instant' });
      if (p < 1) requestAnimationFrame(step); else end();
    };
    requestAnimationFrame(step);
  };
  // A send over, every card that went folds, the one just worked in too: sent is the end of it, and What I heard from you
  // has had its say (the owner, round 21). Never one being dictated into or improved, with a wording open to edit, a note
  // gone into or a picture opened since Send was pressed (`was`: where the focus stood then). What is being read stays
  // where it is; only where the reader is inside a card that folds does the page go to its row. So does the keyboard.
  const foldSent = (keys, was) => {
    const a = document.activeElement, els = keys.filter(k => statusOf(itemsById.get(k), get(k)).startsWith('Sent') && foldable(itemsById.get(k))).map(k => document.getElementById('item-' + k)).filter(el => el && !el.hasAttribute('data-folded') && !writingIn(el) && !$('.elsewhere:not([hidden])', el) && !(a !== was && a && a.matches('textarea') && el.contains(a)) && !(cur && cur.c.key === el.dataset.item)); if (!els.length) return;      // never one that says another device answered it
    // One with only its foot left, behind the tabs, is out of sight: it folds at once, so what is under it can be held.
    const edge = topEdge(), past = el => el.getBoundingClientRect().bottom <= edge, on = els.find(el => el.contains(a)), read = $$('#view-review > .dec').find(el => !past(el)), here = els.includes(read) ? read : null, gone = new Set(els.filter(past));
    keepPlace(() => els.forEach(el => { if (el !== here) setFold(el, true, gone.has(el)); }), edge);
    if (here) foldHere(here);
    if (on) $('.fold button', on).focus({ preventScroll: true });
  };
  const unfold = el => {
    if (!el) return;
    setFold(el, false); enter(el.dataset.item);
    $$('textarea', el).forEach(grow);
    $('.dec-body h2', el).focus({ preventScroll: true });
  };
  // A one-pick card folds to its row a moment after the pick (the owner, round 8: it shouldn't wait for them to move on):
  // long enough to see the tick, at once with Reduce Motion. Only while that pick still stands and the card can fold,
  // and never while something is being written in it (a note typed, dictated or improved, a wording edited) or it is open in the viewer.
  // Focus on the option picked goes to its folded row, never to nothing; focus the reviewer moved elsewhere stays.
  const foldAfterPick = (key, opt) => {
    clearTimeout(foldSoon[key]);
    foldSoon[key] = setTimeout(() => {
      delete foldSoon[key];
      const c = itemsById.get(key), el = document.getElementById('item-' + key), s = get(key), a = document.activeElement;
      if (!c || !el || el.hasAttribute('data-folded') || !foldable(c) || cur || s.picks.length !== 1 || s.picks[0] !== opt) return;
      // Focus still on the option picked (or on nothing) goes to the row; focus the reviewer moved to another control in
      // the card (None of these, the note, the microphone, Improve) keeps the card open under it.
      const pk = a && a.closest ? a.closest('[data-act="pick"], [data-act="choose"]') : null, onPick = !!pk && el.contains(pk) && (pk.dataset.choice || (pk.closest('.tile') || { dataset: {} }).dataset.opt) === opt;
      if ((a && a !== document.body && el.contains(a) && !onPick) || writingIn(el)) return;
      foldHere(el);
      if (onPick || !a || a === document.body) $('.fold button', el).focus({ preventScroll: true });
    }, reduce.matches ? 0 : 600);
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
  const syncUndo = box => { const b = $('[data-act="tidy-undo"]', box); if (b) b.hidden = !undos.has(box) || !canEdit(box.dataset.item); };
  // Improve and the microphone, as this viewer can have them. A control the reviewer could turn on (voice in another
  // browser or window, voice refused for this page, Claude not allowed in this visit) shows dimmed and says how when
  // tapped; one that can't work for them stays hidden: off the claude.ai page, signed out, or not an editor.
  const fixable = () => linked && canWrite && canSend !== 'writers_only';
  const dim = (b, on) => { b.classList.toggle('is-off', on); if (on) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); };
  const syncTools = box => {
    const wait = !ready && cardKeys.has(box.dataset.item), ta = $('textarea', box), r = $('[data-act="note-room"]', box), big = roomy.has(ta.id);
    // Until the note has words it is unseen and keeps its room, as Improve does; open, it stays, as the way back.
    r.hidden = wait; r.classList.toggle('unseen', !big && !ta.value.trim());
    r.title = big ? 'Less room' : 'More room'; r.setAttribute('aria-label', r.title); r.setAttribute('aria-expanded', big);
    $('.count', box).textContent = big && ta.value ? plural([...ta.value].length, 'character') : '';
    const t = $('[data-act="tidy"]', box);
    if (t) {
      const words = $('textarea', box).value.trim().split(/\s+/).filter(Boolean).length;
      // Until the note has words (three, to be worth rewriting), and while a rewrite runs, it is unseen but keeps its
      // room, so nothing jumps when it shows.
      t.hidden = !(sampleState === 'on' || (sampleState === 'declined' && fixable())) || wait || viewOnly || behind.has(box.dataset.item);
      // A note that went has nothing left to improve, until it is changed.
      const c = ready && itemsById.get(box.dataset.item), h = c && headOf(c.id), o = box.dataset.opt, went = h && h.state && isSent(get(c.key), h) && noteText(o ? (h.state.notes || {})[o] : h.state.note) === noteText($('textarea', box).value);
      t.classList.toggle('unseen', words < 3 || runs.has(box) || !!went);
      const off = sampleState !== 'on', w = $('.why', box);
      dim(t, off); t.title = off ? WHY[sampleState] || '' : '';
      if (!off && w && w.dataset.for === 'tidy') { w.textContent = ''; delete w.dataset.for; }
    }
    const m = $('[data-act="mic"]', box);
    if (m) {
      m.hidden = !(dictState === 'on' || ((dictState === 'browser' || dictState === 'off') && fixable())) || viewOnly || behind.has(box.dataset.item);
      dim(m, dictState !== 'on');
      m.disabled = wait || (dictState === 'on' && busy && m !== micBtn);
      if (m.hidden || dictState === 'on') { const w = $('.why', box); if (w && w.dataset.for === 'mic') { w.textContent = ''; delete w.dataset.for; } }
    }
  };
  const syncAllTools = () => $$('.note').forEach(syncTools);
  const WHY = {
    browser: (HOST && HOST.voiceWhere) || '',
    off: 'Voice is off. Allow it in this page’s Permissions menu, or in your browser.',
    declined: 'Improve needs your OK to use ' + AGENT + ': reload the page to be asked again.',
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
  // What Improve changed, word by word, shown before the reviewer takes it. The words the note and the rewrite share, in
  // order (the longest such run), stay as written; each stretch between them is one change, the words it removes
  // before the words it adds. Words keep their punctuation; the rewrite keeps its own spacing and line breaks. Past a
  // million pairs of words (a very long note) it marks nothing, and says so.
  const wordDiff = (from, to) => {
    const A = from.match(/\S+/g) || [], B = [...to.matchAll(/(\s*)(\S+)/g)].map(m => [m[1], m[2]]);
    let p = 0, q = 0;
    while (p < A.length && p < B.length && A[p] === B[p][1]) p++;
    while (q < A.length - p && q < B.length - p && A[A.length - 1 - q] === B[B.length - 1 - q][1]) q++;
    const a = A.slice(p, A.length - q), b = B.slice(p, B.length - q), n = a.length, m = b.length, w = m + 1;
    if (n * m > 1e6) return null;
    const L = new Uint32Array((n + 1) * w);      // L[i * w + j]: words a[i..] and b[j..] share, in order
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = a[i] === b[j][1] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    const segs = [], same = x => { const l = segs[segs.length - 1]; if (l && l.same) l.same.push(x); else segs.push({ same: [x] }); };
    const change = () => { let l = segs[segs.length - 1]; if (!l || l.same) segs.push(l = { del: [], ins: [] }); return l; };
    B.slice(0, p).forEach(same);
    for (let i = 0, j = 0; i < n || j < m;) {
      if (i < n && j < m && a[i] === b[j][1]) { same(b[j]); i++; j++; }
      else if (j < m && (i === n || L[i * w + j + 1] >= L[(i + 1) * w + j])) { change().ins.push(b[j]); j++; }
      else { change().del.push(a[i]); i++; }
    }
    B.slice(B.length - q).forEach(same);
    return segs;
  };
  // The rewrite with its changes: removed words struck through, added words underlined, each named to a screen reader;
  // above it, how many changes and a key in words, and the same as one sentence.
  const diffHtml = segs => {
    let h = '';
    for (const x of segs) {
      if (x.same) { x.same.forEach(([ws, wd]) => { h += (h ? ws || ' ' : '') + esc(wd); }); continue; }
      if (x.del.length) h += (h ? ' ' : '') + '<del><span class="vh">Removed: </span>' + esc(x.del.join(' ')) + '</del>';
      if (x.ins.length) h += (h ? x.ins[0][0] || ' ' : '') + '<ins><span class="vh">Added: </span>' + x.ins.map(([ws, wd], k) => (k ? ws || ' ' : '') + esc(wd)).join('') + '</ins>';
    }
    return h;
  };
  const diffSum = segs => {
    if (!segs) return ['Too long to mark each change: the rewrite is below.', ''];
    const ch = segs.filter(x => !x.same), rm = ch.reduce((n, x) => n + x.del.length, 0), ad = ch.reduce((n, x) => n + x.ins.length, 0);
    if (!ch.length) return ['No changes to the words.', ''];
    const said = plural(ch.length, 'change') + ': ' + [rm ? plural(rm, 'word') + ' removed' : '', ad ? (rm ? ad : plural(ad, 'word')) + ' added' : ''].filter(Boolean).join(', ') + '.';
    return [said, '<span aria-hidden="true">' + plural(ch.length, 'change') + '</span>' + (rm ? '<span class="k-del" aria-hidden="true">Removed</span>' : '') + (ad ? '<span class="k-ins" aria-hidden="true">Added</span>' : '')];
  };
  const tidy = async (box, focusIn) => {
    if (!sample || sampleState !== 'on' || runs.has(box) || !canEdit(box.dataset.item)) return;
    const ta = $('textarea', box), panel = $('.tidy', box), note = ta.value.trim(); if (!note) return;
    const run = { ctl: new AbortController(), text: '', done: false, from: note, late: false }; runs.set(box, run);
    panel.hidden = false;
    say('Improving…');
    panel.innerHTML = '<p class="tidy-text is-wait">Improving…</p><div class="row"><button type="button" class="btn small primary" data-act="tidy-use" disabled>Use this</button><button type="button" class="btn ghost small" data-act="tidy-keep">Keep mine</button></div>';
    if (focusIn) $('[data-act="tidy-keep"]', panel)?.focus({ preventScroll: true });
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
    const timer = setTimeout(() => { run.late = true; run.ctl.abort(); if (runs.get(box) === run) { runs.delete(box); failWith(AGENT + ' took too long. Your note is unchanged.', true); syncTools(box); } }, 30000);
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
      if (!run.text) { runs.delete(box); failWith(AGENT + ' sent back no rewrite. Your note is unchanged.', true); syncTools(box); return; }
      // Done: the changes, marked, replace the streamed words; the rewrite and how many changes are said once.
      const segs = wordDiff(note, run.text), [said, legend] = diffSum(segs);
      out.classList.remove('is-wait');
      if (segs) out.innerHTML = diffHtml(segs); else out.textContent = run.text;
      out.insertAdjacentHTML('beforebegin', '<p class="tidy-sum">' + (legend ? legend + '<span class="vh">' + esc(said) + '</span>' : esc(said)) + '</p>');
      say('Rewrite ready. ' + said + ' ' + run.text);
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
        const msg = run.late ? AGENT + ' took too long. Your note is unchanged.' : NEVER.includes(code) ? 'Improving isn’t available here. Your note is unchanged.' : code === 'rate_limited' ? 'Too many requests just now. Try again in a minute.'
          : code === 'refused' ? AGENT + ' couldn’t rewrite this one. Your note is unchanged.' : code === 'session_expired' ? 'Sign in to ' + HOST_NAME + ' again to improve notes.' : 'Couldn’t improve it just now. Your note is unchanged.';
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
    const run = runs.get(box); if (!run || !run.done || !run.text || !canEdit(box.dataset.item)) return;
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
    const u = undos.get(box); if (!u || !canEdit(box.dataset.item)) return;
    const ta = $('textarea', box); undos.delete(box);
    if (ta.value !== u.after) { syncUndo(box); return; }
    ta.value = u.before; ta.dispatchEvent(new Event('input', { bubbles: true }));
    syncUndo(box); ta.focus({ preventScroll: true });
  };

  // ---------- voice ----------
  // Where dictation is, in words as well as the microphone's red, under the note it fills: Starting, Listening (and how
  // to stop), Finishing while the last words arrive, then Finished, or Voice stopped when it ended without the
  // reviewer. Starting, Listening and Finished are said too; an end they didn't ask for is said once, by its toast when
  // it has one, else here as Voice stopped. While the button is named Stop (starting, listening, finishing), it shows a
  // stop mark. A start that never listened leaves nothing: its rejection says why.
  const DICT = { starting: ['Starting the microphone…', 'Starting the microphone'], listening: ['Listening… Tap stop to finish.', 'Listening'], finishing: ['Finishing…', ''] };
  const VOICE_ASKED = ['stopped', 'viewer_stopped'], VOICE_QUIET = [...VOICE_ASKED, 'hidden', 'not_granted', 'dismissed'];
  // The toast an end after listening gets, or '' when the note's own line says it (and is said aloud from there).
  const voiceToast = reason => reason === 'time_limit' ? 'Voice stopped at its time limit. Tap the microphone to carry on.' : reason && !VOICE_QUIET.includes(reason) ? 'Voice stopped. Typing still works.' : '';
  let micBtn = null, micTa = null, busy = false, micWas = 'idle', micHeard = false;
  // The line's words, until it says something else; Finished and Voice stopped stay six seconds.
  const dictLine = (line, text, keep) => { const n = line.dataset.n = String(+(line.dataset.n || 0) + 1); line.textContent = text; if (keep) setTimeout(() => { if (line.dataset.n === n) line.textContent = ''; }, keep); };
  const micState = (st, reason) => {
    busy = st !== 'idle';
    const was = micWas; micWas = st;
    if (micBtn) {
      micBtn.dataset.state = st; micBtn.setAttribute('aria-label', busy ? 'Stop listening' : 'Speak your note'); micBtn.title = micBtn.getAttribute('aria-label');
      const u = $('use', micBtn); if (u) u.setAttribute('href', '#i-' + (busy ? 'stop' : 'mic'));
      const line = $('.dict', micBtn.closest('.note'));
      if (line && st !== was) {
        if (busy) { dictLine(line, DICT[st] ? DICT[st][0] : ''); if (DICT[st] && DICT[st][1]) say(DICT[st][1]); if (st === 'listening') micHeard = true; }
        else if (micHeard) {
          const asked = !reason || VOICE_ASKED.includes(reason);
          dictLine(line, asked ? 'Finished.' : 'Voice stopped.', 6000);
          if (asked) say('Finished'); else if (!voiceToast(reason)) say('Voice stopped.');
        } else dictLine(line, '');
      }
    }
    $$('[data-act="mic"]').forEach(b => { if (b !== micBtn && dictState === 'on') b.disabled = busy; });
  };
  const mic = b => {
    if (!dictCap || viewOnly || (!ready && cardKeys.has(b.closest('.note')?.dataset.item))) return;
    if (micBtn === b && busy) { dictCap.stop().catch(() => {}); return; }
    if (busy) return;
    micBtn = b; micTa = $('textarea', b.closest('.note')); micHeard = false; micState('starting');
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
      const heard = micHeard;
      micState(st || 'idle', reason);
      if (st === 'idle') {
        if (micTa) $('.partial', micTa.closest('.note')).textContent = '';
        if (reason === 'not_granted') { dictState = 'off'; syncAllTools(); }
        if (reason === 'unavailable') { dictState = 'none'; syncAllTools(); }
        // Said once: a start that never listened is told by its rejection (mic); an end after listening, here. A reason
        // the runtime adds later is taken as the service failing.
        if (heard && voiceToast(reason)) toast(voiceToast(reason));
        micBtn = null; micHeard = false;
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
  // One send is one record in the db, written once before anything posts, and one comment (4 KiB at most), or a few in
  // one thread when long (record contract v3, §4). Before each part posts, the tab writes that it is trying it; after
  // Comments takes it, that it went: each a record of its own, so nothing anyone wrote is ever written over, and what
  // went only ever grows. What the page knows is kept apart (E20): changed here (Saving…), saved to the db (Not sent yet),
  // posted to Comments (Sent, from the records), and Claude replied (Settled, from Claude's record). Nothing kept on the
  // device is taken as proof that something was saved; a part this device saw Comments take is written from it.
  const bar = $('#sendbar'), barText = $('#sendbar p'), barMsg = $('#barmsg'), barSay = $('#barsay'), barActs = $('#baracts'), sendBtn = $('#send'), sendKeys = $('#send kbd'), sendLabel = $('#send span'), sendWhy = $('#sendwhy'), whatBtn = $('#what'), whatLabel = $('#what > span'), whatBox = $('#whatgoes');
  let sending = '', sendPart = 0, sendTotal = 0;   // '' | 'checking' | 'waiting' | 'posting' | 'confirming' | 'dropping': one at a time
  let sendError = '', sendErrorFor = '';   // why the last send didn't go, and the send it was about: in the bar until the next one
  let stopped = null;                // S3: { keys, why }: cards another device changed or sent after Send was pressed
  let lagging = false;               // a part posted but its confirmation hasn't saved yet: the page keeps trying
  let leases = true;                 // whether the db can keep two tabs from sending at once; where it can't, nothing is sent (R4)
  let verified = false, slowLoad = false;     // the saved answers have loaded once: Send waits for that (A4)
  let newerRound = '', roundChanged = false;  // Claude moved on to a newer round, or changed this one: Send holds (C3)
  const unsaved = new Set();         // cards whose latest change didn't save (A3)
  const byId = new Map(DATA.cards.map(c => [c.id, c]));
  const rnd = () => { try { return Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(36).padStart(7, '0')).join('').slice(0, 10); } catch (e) { return (Math.random().toString(36).slice(2) + '0000000000').slice(0, 10); } };
  const newSub = () => 's' + rnd();
  const newVisit = () => 'v' + rnd();  // each attempt's own name: its attempts and confirmations carry it (never another's)
  let nextSub = newSub();            // the id the next send carries: What will be sent counts its parts with it
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const KINDS = ['answer', 'note', 'later', 'withdrawn'], PRE = ROUND.id + '--send.';
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const strList = a => Array.isArray(a) && a.every(x => typeof x === 'string');
  const str = t => (typeof t === 'string' ? t : '');
  // The card as the reviewer saw it (contract §2): every send entry carries it, and every reader uses it, never today's
  // card (B4, C10). An option's label for messages: its label, else a wording's first line, else its id.
  const leads = x => (x.means ? { means: x.means } : {});
  const snapshot = c => ({ sig: c.sig || '', title: c.title, line: c.line || '', mode: c.mode, pick: c.pick || '', work: c.work || '',
    options: c.options.map(o => (o.type === 'text' ? { id: o.id, label: o.label || '', type: 'text', text: o.text, ...leads(o) } : { id: o.id, label: o.label || '', type: o.type, src: o.src, hash: o.hash || '', ...leads(o) })),
    choices: c.choices.map(x => ({ id: x.id, label: x.label || '', ...leads(x) })), evidence: c.evidence ?? null, reversible: c.reversible || '', ...(c.action ? { action: c.action } : {}), ...(c.unsure ? { unsure: c.unsure.map(u => ({ words: u.words, why: u.why })) } : {}) });
  const optLabel = x => (x.label || (x.type === 'text' && typeof x.text === 'string' && x.text.trim() ? x.text.trim().split('\n')[0].trim() : '') || x.id);
  // A card in the words an answer was given for (its `seen`), where they differ from today's: for showing that answer.
  const asSeen = (c, sn) => {
    const k = snapshot(c); if (!sn || !sn.sig || sn.sig === k.sig) return k;
    const now = snapOf(c), was = (xs, w, n) => [...xs.map(x => (!has(w, x.id) ? x : { ...x, label: (Array.isArray(w[x.id]) ? w[x.id][0] : w[x.id]) || (stable(w[x.id]) === stable(n[x.id]) ? x.label : x.id + ' (as it was then)') })),
      ...Object.keys(w).filter(id => !xs.some(x => x.id === id)).map(id => ({ id, label: (Array.isArray(w[id]) ? w[id][0] : w[id]) || id }))];
    return { ...k, sig: sn.sig, options: was(k.options, sn.o || {}, now.o), choices: was(k.choices, sn.ch || {}, now.ch) };
  };
  const readCard = k => {
    if (!isObj(k) || !['one', 'many', 'none'].includes(k.mode) || !Array.isArray(k.options) || !Array.isArray(k.choices)) return null;
    if (!k.options.every(o => isObj(o) && typeof o.id === 'string') || !k.choices.every(o => isObj(o) && typeof o.id === 'string')) return null;
    return { ...k, sig: str(k.sig), title: str(k.title), line: str(k.line), pick: str(k.pick), work: str(k.work) };
  };
  const readState = st => {
    if (!isObj(st) || !strList(st.picks) || !['', 'none', 'later'].includes(st.verdict ?? '') || typeof (st.note ?? '') !== 'string' || !isObj(st.notes ?? {})) return null;
    const notes = dict(); for (const [k, t] of Object.entries(st.notes || {})) { if (typeof t !== 'string') return null; notes[k] = t; }
    // A version is of a wording it picks, as the page writes it: anything else makes the record damaged.
    if (st.versions !== undefined && !(isObj(st.versions) && Object.values(st.versions).every(t => typeof t === 'string') && stable(st.versions) === stable(versionsOf(st)) && Object.keys(st.versions).length)) return null;
    return { picks: [...st.picks], verdict: st.verdict || '', note: st.note || '', notes, useNote: st.useNote === true, kept: st.kept === true, ...withVersions(st) };
  };
  const pickableCard = k => k.mode !== 'none' && (k.options.length > 0 || k.choices.length > 0);
  // An entry adds up (C7): its answer fits the card it names, its kind is its answer's, its hash is its answer's.
  const fitsCard = (st, k) => {
    const ids = (k.choices.length ? k.choices : k.options).map(x => x.id);
    if (!st.picks.every(id => ids.includes(id)) || (k.mode === 'one' && st.picks.length > 1)) return false;
    if (k.mode === 'none' && (st.picks.length || st.verdict)) return false;
    if (!Object.entries(versionsOf(st)).every(([id, t]) => !k.choices.length && k.options.some(o => o.id === id && o.type === 'text') && [...t].length <= WORDS_MAX && wording(t) === t)) return false;
    return Object.keys(st.notes).every(id => k.options.some(o => o.id === id));
  };
  const kindFits = (kind, st, k) => {
    const note = !!noteText(st.note), notes = Object.values(st.notes).some(t => noteText(t));
    if (st.verdict && st.picks.length) return false;
    if (kind === 'withdrawn') return !st.picks.length && !st.verdict;
    if (kind === 'later') return st.verdict === 'later';
    if (kind === 'answer') return st.verdict !== 'later' && (st.picks.length > 0 || st.verdict === 'none' || (st.useNote && note) || (!pickableCard(k) && (note || notes)));
    if (kind === 'note') return pickableCard(k) && !st.picks.length && !st.verdict && (note || notes);
    return false;
  };
  // What a card's signature is made of, as supersteward.py's card_sig takes it (plain: its words, spacing aside).
  const plain = t => String(t ?? '').normalize('NFC').split(/[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/).filter(Boolean).join(' ');
  const asked = k => {
    const byName = xs => xs.map(x => JSON.stringify(x)).sort(), ev = k.evidence;
    return JSON.stringify([plain(k.title), plain(k.line), k.mode, byName(k.options.map(o => [o.id, plain(o.label), o.type || '', o.hash || (o.type === 'text' ? plain(o.text) : o.src || '')])),
      byName(k.choices.map(x => [x.id, plain(x.label)])), k.pick || '', isObj(ev) ? [ev.state, plain(ev.how)] : plain(ev), k.reversible || '', ...(k.action ? [plain(k.action)] : []),
      ...[byName([...k.options, ...k.choices].filter(x => x.means).map(x => [x.id, plain(x.means)]))].filter(m => m.length).map(m => ({ means: m })),
      ...(Array.isArray(k.unsure) && k.unsure.length ? [{ unsure: byName(k.unsure.map(u => [plain(u && u.words), plain(u && u.why)])) }] : [])]);
  };
  const sameAsked = (a, b) => asked(a) === asked(b);
  // Marks drawn on a card's stills, as a send entry holds them (supersteward.py: markup_problem): {still's option id:
  // [mark, …]}, 1 to 24 marks a still, each 1 to 64 points, x then y, in whole thousandths of the picture.
  const MARK_STROKES = 24, MARK_POINTS = 64;
  const markupFits = (m, k) => isObj(m) && Object.keys(m).length > 0 && Object.entries(m).every(([id, xs]) => k.options.some(o => o.id === id && o.type === 'image')
    && Array.isArray(xs) && xs.length >= 1 && xs.length <= MARK_STROKES
    && xs.every(x => Array.isArray(x) && x.length >= 2 && x.length <= 2 * MARK_POINTS && x.length % 2 === 0 && x.every(n => Number.isInteger(n) && n >= 0 && n <= 1000)));
  const readEntry = (e, cid, sub) => {
    if (!isObj(e) || !KINDS.includes(e.kind) || !Number.isInteger(e.rev) || e.rev < 1 || !e.sig || typeof e.hash !== 'string' || typeof e.sig !== 'string' || !strList(e.supersedes)) return null;
    if (e.resolves !== undefined && !strList(e.resolves)) return null;
    if ([...e.supersedes, ...(e.resolves || [])].includes(sub)) return null;       // an answer never replaces itself
    const st = readState(e.state), k = readCard(e.card);
    // Signed for the card shown here, its copy asks what that card asks (sameAsked): the order of options and a file's
    // name may have changed since, as they may in the signature.
    const here = byId.get(cid); if (k && here && here.sig === e.sig && !sameAsked(k, snapshot(here))) return null;
    if (!st || !k || k.sig !== e.sig || !fitsCard(st, k) || !kindFits(e.kind, st, k) || (e.kind === 'withdrawn' && !e.supersedes.length)) return null;
    if (e.markup !== undefined && (e.kind === 'withdrawn' || !markupFits(e.markup, k))) return null;     // marks go only with an answer
    if (e.hash !== answerHash({ ...st, seen: { sig: e.sig } })) return null;
    const was = isObj(e.was) && typeof e.was.sub === 'string' ? { sub: e.was.sub, kind: str(e.was.kind), state: readState(e.was.state), card: readCard(e.was.card) } : null;
    return { kind: e.kind, rev: e.rev, hash: e.hash, sig: e.sig, supersedes: [...e.supersedes], resolves: e.resolves ? [...e.resolves] : [], state: st, card: k, was, ...(e.markup ? { markup: e.markup } : {}) };
  };
  // A send's comments as one text, without spacing: each part without its first line (the send it belongs to) and the
  // line that says more follow; where a long answer was cut doesn't count. What an entry holds has to be in it: the
  // card, what was picked, the reviewer's words; never the wording around them, which may change between versions. The
  // same rule as supersteward.py's (comment_says, unsaid).
  const says = t => clean(String(t)).replace(/[\s\uFEFF]+|\(continued\)/g, '');
  const commentSays = parts => says(parts.map(p => {
    const t = p.text.replace(/\n\n\((?:Part 2 follows|Parts 2 to [0-9]+ follow) in this thread\.\)\s*$/, ''), i = t.indexOf('\n\n'); return i < 0 ? t : t.slice(i + 2);
  }).join(''));
  const saidIn = (cid, e, text) => ['[' + cid + ']', ...(e.kind === 'withdrawn' ? [] : [...(e.state.verdict ? [e.state.verdict === 'none' ? 'None of these' : 'Decide later'] : []), ...e.state.picks.map(id => '“' + labelIn(e.card, id).trim() + '”')]),
    noteText(e.state.note), ...Object.values(e.state.notes).map(noteText), ...Object.values(versionsOf(e.state))].every(t => text.includes(says(t)));
  // A send of 0.6's first build counted its parts and flagged its cards: the cards that went, only where the two agree
  // (supersteward.py: read_first_build); else null, and it says nothing.
  const firstBuildDone = r => {
    const cids = Object.keys(r.cards), total = Number.isInteger(r.total) && r.total >= 1 ? r.total : 1, count = Number.isInteger(r.posted) ? r.posted : r.status === 'sent' ? total : 0;
    const lists = Array.isArray(r.parts) ? r.parts.map(p => (isObj(p) ? (Array.isArray(p.done) ? p.done : p.cards) : null)) : [];
    const all = lists.flatMap(x => (Array.isArray(x) ? x : [])), usable = lists.length > 0 && lists.every(strList) && all.length === cids.length && new Set(all).size === all.length && all.every(x => has(r.cards, x));
    const flagged = cids.filter(cid => isObj(r.cards[cid]) && r.cards[cid].posted === true);
    if (r.status === 'failed' && (count || flagged.length)) return null;
    if (!usable && flagged.length && !count) return null;
    const done = new Set(usable ? lists.slice(0, Math.max(0, count)).flat() : flagged);
    return r.status === 'sent' && done.size !== cids.length ? null : done;
  };
  // A send, read defensively: contract v3's; round 2's (one record that moved forward, read as it said); 0.6's first
  // build's, only as an earlier version's word that something was sent. Anything that doesn't add up is never a send.
  const readSend = (sub, r) => {
    if (!sub || !isObj(r) || r.kind !== 'send' || r.round !== ROUND.id) return null;
    if (r.v === 3) {
      const parts = r.parts, ents = r.entries;
      if (r.id !== sub || !Array.isArray(parts) || !parts.length || r.total !== parts.length || !isObj(ents) || (r.to !== undefined && !shortName(r.to))) return null;
      const where = dict(), entries = dict();
      for (const [i, p] of parts.entries()) {
        if (!isObj(p) || typeof p.text !== 'string' || !strList(p.cards)) return null;
        for (const cid of p.cards) { if (has(where, cid) || !has(ents, cid)) return null; where[cid] = i; }
      }
      for (const [cid, e] of Object.entries(ents)) { if (!has(where, cid)) return null; const x = readEntry(e, cid, sub); if (!x) return null; entries[cid] = x; }
      const text = commentSays(parts); if (!Object.entries(entries).every(([cid, e]) => saidIn(cid, e, text))) return null;
      return { v: 3, id: sub, n: Number.isInteger(r.n) && r.n > 0 ? r.n : 0, at: num(r.at) || 0, total: r.total, parts, where, entries, to: r.to };
    }
    if (r.v === 2) {
      const parts = Array.isArray(r.parts) ? r.parts : null, cards = isObj(r.cards) ? r.cards : null;
      if (r.id !== sub || !parts || !cards || r.total !== parts.length || !(r.total >= 1) || !Number.isInteger(r.postedParts) || r.postedParts < 0 || r.postedParts > r.total || (r.to !== undefined && !shortName(r.to))) return null;
      if (!['pending', 'posted', 'dropped'].includes(r.status) || (r.status === 'posted') !== (r.postedParts === r.total)) return null;
      const where = dict(), entries = dict();
      for (const [i, p] of parts.entries()) {
        if (!isObj(p) || typeof p.text !== 'string' || !Array.isArray(p.cards)) return null;
        for (const cid of p.cards) { if (typeof cid !== 'string' || has(where, cid) || !has(cards, cid)) return null; where[cid] = i; }
      }
      for (const [cid, e] of Object.entries(cards)) {
        const st = isObj(e) ? readState({ ...e.state, picks: isObj(e.state) && Array.isArray(e.state.picks) ? e.state.picks : [] }) : null, k = isObj(e) ? readCard({ choices: [], ...e.card }) : null;
        if (!has(where, cid) || !st || !k || !KINDS.includes(e.kind) || !Number.isInteger(e.rev) || !strList(e.supersedes)) return null;
        const sig = typeof e.sig === 'string' ? e.sig : k.sig;
        entries[cid] = { kind: e.kind, rev: e.rev, hash: answerHash({ ...st, seen: { sig } }), sig, supersedes: [...e.supersedes], resolves: [], state: st, card: { ...k, sig }, was: null };
      }
      return { v: 2, id: sub, at: num(r.at) || 0, total: r.total, parts, where, entries, postedParts: r.postedParts, status: r.status, postedAt: Array.isArray(r.postedAt) ? r.postedAt.map(x => num(x) || 0) : [], thread: typeof r.thread === 'string' ? r.thread : null };
    }
    if (r.v === undefined && isObj(r.cards) && ['sending', 'sent', 'cut', 'failed'].includes(r.status)) {
      const done = firstBuildDone(r);
      return done && { v: 1, id: sub, at: num(r.at) || 0, cards: r.cards, done };
    }
    return null;
  };
  // Every send of this round, with what each record says: its content, and per part the confirmations (any visit's)
  // and attempts, and whether it was dropped. Kept here only ever grows: a confirmation read once stays.
  const fam = new Map();
  const famOf = sub => fam.get(sub) || fam.set(sub, { sub, rec: null, ok: new Map(), tries: new Map(), drop: false }).get(sub);
  const takeDoc = (id, d) => {
    id = String(id); if (!id.startsWith(PRE) || !isObj(d)) return;
    const seg = id.slice(PRE.length).split('.'), sub = seg[0]; if (!sub) return;
    if (seg.length === 1) { const f = famOf(sub); if (!f.rec) { f.rec = readSend(sub, d); f.raw = asKept(d); } return; }
    if (d.v !== 3 || d.round !== ROUND.id || d.send !== sub) return;
    if (seg.length === 2 && seg[1] === 'drop' && d.kind === 'drop') { famOf(sub).drop = true; return; }
    if (seg.length !== 4 || !/^\d+$/.test(seg[1]) || d.part !== +seg[1] || d.by !== seg[3] || d.kind !== seg[2]) return;
    const f = famOf(sub), i = +seg[1];
    if (d.kind === 'ok') {
      // It says when, and where: the thread, or that the reviewer found it there themselves.
      if (!(num(d.at) > 0) || (d.reviewer === true ? d.thread != null || d.comment != null : typeof d.thread !== 'string' || !d.thread)) return;
      (f.ok.get(i) || f.ok.set(i, new Map()).get(i)).set(id, d);
    } else if (d.kind === 'try' && (d.state === 'out' || d.state === 'failed')) {
      const m = f.tries.get(i) || f.tries.set(i, new Map()).get(i), was = m.get(id);
      if (!(was && was.state === 'failed')) m.set(id, d);
    }
  };
  // A part's state (contract §4), the same rule as supersteward.py's: confirmed (any visit's confirmation), dropped,
  // uncertain (an attempt may have gone out), or not sent. A send that never started holds nothing.
  const okList = (f, i) => [...(f.ok.get(i) || new Map()).entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const confirmed = (f, i) => !!f.rec && ((f.rec.v === 2 && i < f.rec.postedParts) || (f.rec.v >= 2 && i < f.rec.total && okList(f, i).length > 0));
  const tryOut = (f, i) => [...(f.tries.get(i) || new Map()).values()].some(t => t.state === 'out');
  // A send of the round 2 page that it left unfinished kept no attempts: what it didn't count may have gone (§E.4).
  const left2 = f => f.rec.v === 2 && f.rec.status === 'pending';
  const uncertain = (f, i) => !!f.rec && f.rec.v >= 2 && !confirmed(f, i) && !f.drop && (left2(f) || tryOut(f, i));
  const doneOf = f => { let n = 0; for (let i = 0; i < f.rec.total; i++) if (confirmed(f, i)) n++; return n; };
  const firstLeft = f => { for (let i = 0; i < f.rec.total; i++) if (!confirmed(f, i)) return i; return -1; };
  const started = f => !!f.rec && (left2(f) || f.rec.v === 3) && (f.drop || left2(f) || Array.from({ length: f.rec.total }, (_, i) => confirmed(f, i) || tryOut(f, i)).some(Boolean));
  // The time Comments took a part (its confirmation's own time), and its thread: of its confirmations that name one, the
  // one whose record sorts first.
  const okAt = (f, i) => { if (f.rec.v === 2 && i < f.rec.postedParts) return f.rec.postedAt[i] || f.rec.at || 0; const xs = okList(f, i).map(([, d]) => num(d.at) || 0).filter(Boolean); return xs.length ? Math.min(...xs) : f.rec.at || 0; };
  const threadOf = (f, i) => { if (f.rec.v === 2 && i < f.rec.postedParts) return f.rec.thread; const x = okList(f, i).find(([, d]) => typeof d.thread === 'string' && d.thread); return x ? x[1].thread : null; };
  const threadFor = (f, i) => { for (let j = i - 1; j >= 0; j--) if (confirmed(f, j)) { const t = threadOf(f, j); if (t) return t; } return null; };
  // Each card's answers that went: from this round's sends (an answer counts once the part that ends it is confirmed),
  // from Claude's record ("entries": every answer it knows for the card, chat ones included, and sends the db doesn't
  // hold), and from drafts of earlier versions that say they were sent. `loose` ones never said which card they
  // answered: compared without it.
  const entriesOf = cid => {
    const out = [], subs = new Set();
    for (const f of fam.values()) {
      const r = f.rec; if (!r) continue;
      if (r.v === 1) {
        const e = own(r.cards, cid);
        if (r.done.has(cid) && isObj(e) && isObj(e.state)) { const st = readAnswer(e.state); out.push({ sub: f.sub, source: 'legacy', loose: true, rev: 0, hash: looseHash(st), kind: KINDS.includes(e.kind) ? e.kind : 'answer', at: r.at, state: st, card: null, supersedes: [], resolves: [] }); subs.add(f.sub); }
        continue;
      }
      if (!has(r.where, cid) || !confirmed(f, r.where[cid])) continue;
      const e = r.entries[cid];
      out.push({ sub: f.sub, source: 'page', to: r.to, part: r.where[cid], rev: e.rev, hash: e.hash, kind: e.kind, at: okAt(f, r.where[cid]), state: e.state, card: e.card, sig: e.sig, supersedes: e.supersedes, resolves: e.resolves, was: e.was });
      subs.add(f.sub);
    }
    const told = isObj(progressRec.entries) ? own(progressRec.entries, cid) : null;
    if (Array.isArray(told)) for (const e of told) {
      if (!isObj(e) || typeof e.sub !== 'string' || subs.has(e.sub) || typeof e.hash !== 'string') continue;
      const legacy = e.source === 'legacy', st = readState(e.state), k = readCard(e.card);
      out.push({ sub: e.sub, source: e.source === 'chat' ? 'chat' : legacy ? 'legacy' : 'page', to: shortName(e.to) ? e.to : undefined, loose: legacy, part: Number.isInteger(e.part) ? e.part : null, rev: Number.isInteger(e.rev) ? e.rev : 0, hash: e.hash, kind: KINDS.includes(e.kind) ? e.kind : 'answer',
        at: num(e.at) || 0, state: st, card: k, sig: k ? k.sig : '', supersedes: strList(e.supersedes) ? e.supersedes : [], resolves: strList(e.resolves) ? e.resolves : [] });
      subs.add(e.sub);
    }
    // Where an earlier version's draft can't show what went, that stays unknown: it is never an answer to take back (R12).
    const c = byId.get(cid), ls = c && get(c.key).legacySent;
    if (ls && !subs.has('sent-' + ls.at)) out.push({ sub: 'sent-' + ls.at, source: 'legacy', loose: true, rev: ls.rev || 0, hash: ls.state ? looseHash(ls.state) : '', kind: ls.state ? kindOf(c, ls.state) || 'answer' : 'unknown', at: ls.at, state: ls.state, card: null, supersedes: [], resolves: [] });
    return out;
  };
  // The answers that stand (contract §5): those no other replaces. An answer replaces the ones it names; any answer of
  // this version replaces an earlier version's; of earlier versions' alone, the later (by its time, then its id). Two
  // that stand with the same answer are one answer; with different answers they are a conflict, held until the
  // reviewer chooses (the draft then names the answers it chose between: `resolves`).
  const byAtSub = (a, b) => (a.at - b.at) || (a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : 0);
  // Which sends each answer replaces, by the rule supersteward.py follows too (replaced_by): the ones it names in
  // `supersedes`. Where those say two different things only the reviewer's choice settles it: it must name every one of
  // them in `resolves` too, or it replaces none. Answers that replace each other in a circle replace nothing there.
  const replacedBy = es => {
    const by = new Map(es.map(e => [e.sub, e])), out = new Map();
    for (const e of es) {
      const names = [...new Set(e.supersedes)].filter(x => by.has(x) && x !== e.sub);
      out.set(e.sub, new Set(names.map(x => by.get(x).hash)).size > 1 && !names.every(x => e.resolves.includes(x)) ? [] : names);
    }
    const reaches = (a, b) => { const seen = new Set(), todo = [a]; while (todo.length) { const x = todo.pop(); if (x === b) return true; if (!seen.has(x)) { seen.add(x); todo.push(...(out.get(x) || [])); } } return false; };
    return new Map([...out].map(([a, names]) => [a, names.filter(b => !reaches(b, a))]));
  };
  const headsOf = cid => {
    const es = entriesOf(cid), now = es.filter(e => e.source !== 'legacy');
    if (!now.length) { const ls = es.sort(byAtSub); return ls.length ? [ls[ls.length - 1]] : []; }
    const gone = new Set([...replacedBy(now).values()].flat());
    return now.filter(e => !gone.has(e.sub));
  };
  const split = hs => new Set(hs.map(h => h.hash)).size > 1;
  const latestOf = hs => hs.reduce((a, b) => (b.rev > a.rev || (b.rev === a.rev && b.sub > a.sub) ? b : a));
  const headOf = cid => { const hs = headsOf(cid); return !hs.length || split(hs) ? null : latestOf(hs); };
  // A draft went (or was accepted in chat) when its revision and hash are the answer that stands: the same words saved
  // again later are a new answer (B9).
  const isSent = (s, h) => !!h && !!h.hash && (h.rev || 0) === (s.rev || 0) && h.hash === (h.loose ? looseHash(s) : answerHash(s));
  const resolvesAll = (s, hs) => Array.isArray(s.resolves) && hs.every(h => s.resolves.includes(h.sub));
  // What a card's next send carries: 'answer', 'note' (notes on a card that asks for a pick, with no pick), 'later',
  // 'withdrawn' (an answer or deferral that stands is now cleared, S9), or '' (nothing new).
  const readyOf = key => {
    const c = itemsById.get(key), s = get(key), k = kindOf(c, s), hs = headsOf(c.id);
    if (!hs.length) return k;
    if (split(hs)) { if (!resolvesAll(s, hs)) return ''; }
    else if (isSent(s, latestOf(hs))) return '';
    if (hs.some(h => h.kind === 'answer' || h.kind === 'later') && k !== 'answer' && k !== 'later') return drafted.has(key) || pending(key) ? 'withdrawn' : k;   // never cleared: only not saved here (C3)
    return k;
  };
  // Held back until the reviewer looks: two different answers saved, two different answers sent, or a card Claude
  // changed since it was answered.
  const headsSplit = key => { const hs = headsOf(itemsById.get(key).id); return split(hs) && !resolvesAll(get(key), hs); };
  const heldOf = key => (get(key).conflict || headsSplit(key) ? 'conflict' : changedOf(itemsById.get(key)) ? 'changed' : '');
  const goesAs = key => (heldOf(key) ? '' : readyOf(key));
  const outgoing = () => DATA.cards.filter(c => goesAs(c.key)).map(c => c.key);
  const tally = keys => { const t = { answer: 0, updated: 0, note: 0, withdrawn: 0, later: 0 }; for (const k of keys) { const c = itemsById.get(k), g = goesAs(k); if (g === 'answer' && !pickable(c)) t.note++; else if (g === 'answer' && headsOf(c.id).length) t.updated++; else if (g) t[g]++; } return t; };
  const andList = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
  const readyText = t => {
    const go = [t.answer && plural(t.answer, 'answer'), t.updated && plural(t.updated, 'updated answer'), t.note && plural(t.note, 'note'), t.withdrawn && plural(t.withdrawn, 'withdrawn answer')].filter(Boolean);
    return [go.length ? andList(go) + ' ready.' : '', t.later ? plural(t.later, 'decision') + ' left for later.' : ''].filter(Boolean).join(' ');
  };
  // Settled (contract §6): Claude replied to or resolved the very send, part, revision and answer that stands, and the
  // draft is that answer; never by time, and never for Decide later, which Claude doesn't act on.
  const settledFor = (cid, from = 'settled') => { const m = progressRec[from], x = isObj(m) ? own(m, cid) : null; return isObj(x) && typeof x.sub === 'string' && typeof x.hash === 'string' && Number.isInteger(x.rev) ? x : null; };
  // The same answer may stand in two sends (two tabs): a reply to either settles it.
  const settles = (x, h) => x.sub === h.sub && (x.part ?? null) === (h.part ?? null) && x.rev === h.rev && x.hash === h.hash;
  const settledOf = (c, s, h, from) => { const x = settledFor(c.id, from); return !!h && !!x && x.hash === h.hash && isSent(s, h) && headsOf(c.id).some(y => settles(x, y)); };
  // What one card's answer carries in a send: kind, revision, hash, the card it answered (its signature), the answers
  // it replaces, the answer exactly as saved, and the card as shown (B4).
  const stateOf = s => ({ picks: [...s.picks], verdict: s.verdict || '', note: s.note, notes: Object.fromEntries(Object.entries(s.notes || {}).filter(([, t]) => typeof t === 'string' && t.trim())), useNote: noteOk(s), kept: !!s.kept, ...withVersions(s) });
  // Marks the reviewer drew on a card's stills in the viewer (Mark up): theirs alone. They stay on this page only while it
  // is open, never saved (not in the db, not on the device) and never copied (the hand-off leaves them out); they go
  // only with the card's answer, never a withdrawal, when the reviewer sends (`withMarks`: What will be sent, and the send), and
  // leave the picture only once the part that holds them is confirmed (settleMarks): a send that never went, or that the
  // reviewer chose not to send, leaves them for the next. card key -> Map(option id -> [mark, …]); a mark, its points
  // [x, y, x, y, …] in whole thousandths of the picture's width and height, so it means the same at any size or zoom.
  const drawn = new Map(), marksOut = new Map();     // marksOut: send id -> [[card key, option id, mark], …] it holds
  const settleMarks = () => {
    if (!marksOut.size) return;
    let gone = 0;
    for (const [sub, xs] of marksOut) {
      const f = fam.get(sub); if (!f || !f.rec) continue;
      const left = xs.filter(([key, opt, x]) => {
        const c = itemsById.get(key); if (!c || !confirmed(f, f.rec.where[c.id])) return true;
        const m = drawn.get(key), ys = m && m.get(opt); if (ys && ys.includes(x)) { m.set(opt, ys.filter(y => y !== x)); gone++; }
        return false;
      });
      if (!left.length || f.drop) marksOut.delete(sub); else marksOut.set(sub, left);
    }
    if (gone && cur) renderMarks();
  };
  const marksOn = (key, opt) => (drawn.get(key) && drawn.get(key).get(opt)) || [];
  // Leaving the page loses the marks not sent yet, so the browser asks first (leaving inside the page never does), and the
  // page's own Reload says in the bar what it would lose (lostLine). A frame may not let the browser ask, and a phone may
  // not: so the page also says how long marks are kept (keptLine), in Mark up once there is one, and in What will be sent.
  // Where Claude has moved on, Send is held (that is when Reload is offered), so nothing says then that they can be sent.
  const movedOn = () => (newerRound ? AGENT + ' has started a newer round' : roundChanged ? AGENT + ' changed this round' : '');
  const keptLine = () => 'Marks are kept only until you reload' + (movedOn() ? '.' : ' or send.');
  const marksLeft = () => [...drawn].flatMap(([key, m]) => [...m].filter(([, xs]) => xs.length).map(([opt, xs]) => ({ c: itemsById.get(key), opt, n: xs.length })));
  const askLeave = ev => { if (marksLeft().length) { ev.preventDefault(); ev.returnValue = true; } };      // returnValue: older browsers ask by it
  addEventListener('beforeunload', askLeave);
  let reloadAsk = false;
  const lostLine = () => {       // [what it loses, what can be done about it]; one or two pictures by name, while the names are short
    const xs = marksLeft(), n = xs.reduce((n, x) => n + x.n, 0), names = xs.map(x => clean((x.c.options.find(o => o.id === x.opt) || {}).label || x.c.title)).join(' and ');
    const on = xs.length > 2 || names.length > 40 ? plural(xs.length, 'picture') : names;
    return ['Reload loses ' + plural(n, 'mark') + ' you drew on ' + on + (/[.!?…]$/.test(on) ? '' : '.'),
      (n === 1 ? 'It can’t' : 'They can’t') + ' be sent from this page now, so take a screenshot first if you need ' + (n === 1 ? 'it.' : 'them.')];
  };
  const askReload = on => { reloadAsk = on; renderBar(); $('[data-act="' + (on ? 'bar-stay' : 'bar-reload') + '"]', barActs)?.focus(); };      // the safe choice first
  const reloadNow = () => { removeEventListener('beforeunload', askLeave); location.reload(); };
  document.addEventListener('keydown', ev => { if (ev.key !== 'Escape' || !bar.contains(document.activeElement)) return; if (reloadAsk) askReload(false); else if (reasonAsk) { reasonAsk = false; renderBar(); sendBtn.focus(); } });
  const markupOf = key => {
    const c = itemsById.get(key), m = drawn.get(key); if (!c || !m) return null;
    const out = {}; for (const o of c.options) { const xs = m.get(o.id); if (o.type === 'image' && xs && xs.length) out[o.id] = xs.map(x => [...x]); }
    return Object.keys(out).length ? out : null;
  };
  const entryFor = (key, kind, withMarks) => {
    const c = itemsById.get(key), s = get(key), hs = headsOf(c.id), h = headOf(c.id) || (hs.length ? latestOf(hs) : null);
    const e = { kind: kind || goesAs(key), rev: s.rev || 0, hash: answerHash(s), sig: (s.seen && s.seen.sig) || '', supersedes: hs.map(x => x.sub).sort(), state: stateOf(s), card: snapshot(c) };
    if (split(hs) && resolvesAll(s, hs)) e.resolves = [...s.resolves].sort();
    if (h && h.state) e.was = { sub: h.sub, kind: h.kind, state: h.state, ...(h.card ? { card: h.card } : {}) };
    const m = withMarks && e.kind !== 'withdrawn' && markupOf(key); if (m) e.markup = m;
    return e;
  };
  const checkSend = async () => { canSend = await toAgent.can(); if (linked) leases = store.leases(ROUND.id); renderBar(); syncAllTools(); };
  const LIMIT = 3900;                                // bytes per comment; the runtime takes at most 4 KiB
  const enc = new TextEncoder(), size = t => enc.encode(t).length;
  // Plain text for Comments (P2): every kind of line break a line break, direction controls dropped, other controls a space.
  const clean = t => String(t ?? '').replace(/\r\n?|[\u2028\u2029\u0085]/g, '\n').replace(/[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, ' ');
  const q = t => '“' + clean(t).trim().replace(/\n/g, '\n    ') + '”';
  const labelIn = (card, id) => { const x = (card.choices.length ? card.choices : card.options).find(o => o.id === id) || card.options.find(o => o.id === id); return x ? optLabel(x) : id; };
  const metaPickable = card => card.mode !== 'none' && (card.options.length > 0 || card.choices.length > 0);
  // What was picked, each wording they edited with their words after it: “Plain”; “Warmer”, edited: “…”.
  const pickedWords = (card, st, words = t => t) => {
    const vs = versionsOf(st);
    return st.picks.map(id => q(labelIn(card, id)) + (has(vs, id) ? ', edited: ' + q(words(vs[id])) : '')).join(Object.keys(vs).length ? '; ' : ', ');
  };
  const answerLineOf = (card, st, whole) => {             // an answer in one line: what a send replaces, a change elsewhere
    if (!st) return 'an answer';
    const n = noteText(st.note);
    if (st.verdict === 'none') return 'None of these';
    if (st.verdict === 'later') return 'Decide later';
    if (st.picks.length) return 'Picked ' + pickedWords(card, st, whole ? undefined : t => firstWords(t, 12));
    if (n) return (metaPickable(card) && st.useNote ? 'Answered in a note: ' : 'Note: ') + q(firstWords(n, 12));
    return 'no answer';
  };
  // Marks on a still, in words: the picture, how many, and where each is on it, as shares of its width and height
  // ("at 20–60% across and 25–50% down"; a dot is one place). The same words as supersteward.py's (markup_line).
  const pct = v => Math.floor((v + 5) / 10);
  const span = v => { const a = pct(Math.min(...v)), b = pct(Math.max(...v)); return a === b ? '' + a : a + '–' + b; };
  const markPlace = x => 'at ' + span(x.filter((_, i) => i % 2 === 0)) + '% across and ' + span(x.filter((_, i) => i % 2 === 1)) + '% down';
  const markLines = (card, m) => (isObj(m) ? card.options.filter(o => Array.isArray(m[o.id]) && m[o.id].length)
    .map(o => 'Marked on ' + q(optLabel(o)) + ' (' + clean(o.src || o.id).replace(/\s+/g, ' ') + '): ' + plural(m[o.id].length, 'mark') + ', ' + m[o.id].map(markPlace).join('; ') + '.') : []);
  const linesOf = e => {
    const st = e.state, card = e.card, picks = st.picks, note = noteText(st.note), pk = metaPickable(card), L = [];
    if (e.kind === 'withdrawn') L.push('Withdrawn: you cleared the answer from ' + (e.was ? 'send ' + e.was.sub + ' (it was: ' + answerLineOf(e.was.card && Array.isArray(e.was.card.options) ? { choices: [], ...e.was.card } : card, e.was.state) + ').' : 'an earlier send.'));
    if (st.verdict === 'none') L.push('None of these');
    else if (st.verdict === 'later') L.push('Decide later');
    else if (picks.length) L.push('Picked: ' + pickedWords(card, st));
    else if (note && !pk) L.push('Note: ' + q(st.note));
    else if (note && st.useNote) L.push('Answered in a note: ' + q(st.note));
    else if (note) L.push('Note (no pick yet): ' + q(st.note));
    for (const o of card.options) { const t = own(st.notes, o.id); if (noteText(t)) L.push('On ' + q(optLabel(o)) + ': ' + q(t)); }
    L.push(...markLines(card, e.markup));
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
  const failText = code => (code === 'thread_limit' ? 'No room for another comment thread here. Ask ' + AGENT + ' in chat to use your answers.' : 'That didn’t send. ' + (code === 'rate_limited' ? 'Wait a moment, then send again.'
    : code === 'claude_unavailable' ? AGENT + ' can’t take answers right now. Try again soon.'
    : code === 'consent_required' ? 'Sending needs your OK first.'
    : code === 'forbidden' || code === 'not_granted' ? 'Sending isn’t allowed here.'
    : 'Try again.'));
  // The send still open (it started, and a part is neither confirmed nor dropped) that the bar offers to finish: of
  // several, the one with the smallest id, never by a device's clock (B9). What's left of it, which of those answers
  // changed here since, and whether Claude changed a card in it since.
  const leftOf = f => Object.entries(f.rec.entries).filter(([cid]) => !confirmed(f, f.rec.where[cid]));
  const nowIfChanged = (cid, e) => {
    const c = byId.get(cid); if (!c) return ''; const s = get(c.key);
    return answerHash(s) === e.hash ? '' : linesOf({ kind: kindOf(c, s) || 'withdrawn', state: stateOf(s), card: asSeen(c, s.seen), was: null }).join(' ') || 'no answer';
  };
  // An answer still to go stands as the send holds it: the same words, revision, kind and card, saved, not held back,
  // and replacing exactly the answers that stand (R6). Anything else is another answer: it never goes in this send.
  const standsAs = (cid, e) => {
    const c = byId.get(cid); if (!c || behind.has(c.key) || (c.sig || '') !== e.sig || !drafted.has(c.key) || pending(c.key) || heldOf(c.key)) return false;
    const s = get(c.key);
    return answerHash(s) === e.hash && (s.rev || 0) === e.rev && readyOf(c.key) === e.kind && headsOf(cid).map(h => h.sub).sort().join() === [...e.supersedes].sort().join();
  };
  const recovering = () => {
    const f = [...fam.values()].filter(x => started(x) && !x.drop && firstLeft(x) >= 0).sort((a, b) => (a.sub < b.sub ? -1 : 1))[0];
    if (!f) return null;
    const k = firstLeft(f), left = leftOf(f), changed = left.filter(([cid, e]) => nowIfChanged(cid, e)).length;
    const moved = left.some(([cid, e]) => { const c = byId.get(cid); return !c || (c.sig || '') !== e.sig; });
    return { f, sub: f.sub, k, done: doneOf(f), total: f.rec.total, unsure: uncertain(f, k), left, changed, moved, stale: f.rec.v !== 3 || left.some(([cid, e]) => !standsAs(cid, e)) };     // an older page's is never posted from here
  };
  // The last send of this round that went in full or in part (the time Comments took its last part), preferring one
  // whose answers still stand; and whether Claude replied to every answer it holds (Decide later aside).
  const lastPosted = () => {
    const standing = new Set(DATA.cards.flatMap(c => headsOf(c.id).map(h => h.sub)));
    let best = null;
    for (const f of fam.values()) {
      if (!f.rec || f.rec.v === 1) continue;
      let t = 0; for (let i = 0; i < f.rec.total; i++) if (confirmed(f, i)) t = Math.max(t, okAt(f, i));
      if (!t) continue;
      if (!standing.has(f.sub)) continue;            // its answers were all replaced since (in chat too): not what stands
      const n = f.rec.n || 0;                        // in the order they were recorded, then by time: a device's clock can be wrong (R15)
      if (!best || n > best.n || (n === best.n && (t > best.t || (t === best.t && f.sub > best.f.sub)))) best = { f, t, n };
    }
    return best;
  };
  const repliedTo = f => {
    const es = Object.entries(f.rec.entries).filter(([cid, e]) => confirmed(f, f.rec.where[cid]) && e.kind !== 'later');
    return es.length > 0 && es.every(([cid, e]) => { const x = settledFor(cid); return !!x && x.hash === e.hash && headsOf(cid).some(y => y.sub === f.sub) && headsOf(cid).some(y => settles(x, y)); });
  };
  // ---------- the bar ----------
  const WHY_OFF = { no_session: AGENT + ' isn’t connected. Ask ' + AGENT + ' in chat to use your saved answers.', writers_only: 'Only editors of this page can send answers to ' + AGENT + '.', off: HOST && HOST.id === 'claude' ? 'Comments aren’t available here.' : 'Sending isn’t available here.',
    no_lease: 'This page can’t make sure answers are sent only once here, so it doesn’t send. Ask ' + AGENT + ' in chat to use your saved answers.' };
  let sayTimer = 0, actsHtml = '', barPrimary = 'send', heldTo = '', barShown = '', nothingYet = false, reasonAsk = false, begun = false;     // Send pressed with nothing to send; or with a Needs changes that has no reason
  // A send nobody could confirm: found in Comments, it is settled; sent again, it may be there twice. Each says which.
  const THERE = 'I found it', AGAIN = 'Send again';
  const ACT_LOOK = { 'bar-there': [2, 'check'], 'bar-retry': [2, 'repeat'], 'bar-load': [2, 'repeat'], 'bar-reload': [2, 'repeat'], 'bar-stay': [2, 'pen'], 'bar-reload-yes': [2, 'repeat'], 'bar-show': [3, 'scan'], 'bar-reason': [2, 'pen'], 'bar-anyway': [2, 'send'], 'bar-next': [3, 'next'] };
  let readyWas = null;      // what was ready when the bar last drew it: a screen reader is told when that changes, never on opening the page
  // A Send blocked because this page can't send here says so in the bar's own words, beside it, before any tap,
  // also while the bar says something else first: that headline, then the reason's (two sentences at most, D2;
  // the whole reason is read with Send).
  const firstSentence = t => (t.match(/^.*?[.!?…](?=\s|$)/) || [t])[0];
  const alsoOff = (msg, off) => (off ? firstSentence(msg) + ' ' + firstSentence(off) : msg);
  const announce = msg => { barSay.textContent = msg; clearTimeout(sayTimer); sayTimer = setTimeout(() => { barSay.textContent = ''; }, 10000); };
  // Offline: "kept" only when the write to this device went through; marks are never kept, and the line says so.
  const offlineLine = () => {
    const marks = marksLeft().length > 0;
    // Before the saved answers have been read, nothing is said of them: only of what was answered here since.
    if (!verified) {
      const more = ![...cardKeys].some(pending) ? (marks ? ' Keep this page open: your marks aren’t saved.' : '')
        : onDevice ? ' New answers are kept on this device' + (marks ? ', but your marks aren’t: keep this page open.' : '.')
          : ' Keep this page open: your new answers' + (marks ? ' and marks' : '') + ' aren’t saved yet.';
      return 'No internet. Your saved answers haven’t loaded yet.' + more;
    }
    if (onDevice) return 'No internet. Your answers are kept on this device' + (marks ? ', but your marks aren’t: keep this page open.' : '.');
    if ([...cardKeys].some(pending)) return 'No internet. Keep this page open: your answers' + (marks ? ' and marks' : '') + ' aren’t saved yet.';
    return marks ? 'No internet. Keep this page open: your marks aren’t saved.' : 'No internet. Send waits until you’re back online.';
  };
  // The bar says only what it knows (C5, S2, S7). Send stays in the Tab order when it can't send, with its reason beside
  // it (E16, E17). What Send did, and a change that didn't save, is also said to screen readers from a status outside
  // the bar (WCAG 4.1.3), kept long enough to be heard, and so is what is ready each time that changes.
  const renderBar = () => {
    if (ready) safely(goDrawn !== goWord() ? renderSummary : drawNeeds);      // the header says the same thing, at the same moment
    settleMarks();     // marks whose part is confirmed leave the picture, whichever tab confirmed it
    if (sendErrorFor) { const f = fam.get(sendErrorFor); if (!f || !f.rec || f.drop || firstLeft(f) < 0) { sendError = ''; sendErrorFor = ''; } }
    const keys = outgoing(), n = keys.length, bare = keys.filter(k => noReason(itemsById.get(k), get(k))), rec = recovering(), avail = canSend === 'available' && leases;
    const held = DATA.cards.map(c => heldOf(c.key)).filter(Boolean), nConf = held.filter(x => x === 'conflict').length, nChg = held.length - nConf;
    const why = nConf && nChg ? held.length + ' cards wait for you to choose or check them.' : [nConf ? (nConf === 1 ? 'One card has' : nConf + ' cards have') + ' two different answers: choose one before it goes.' : '',
      nChg ? (nChg === 1 ? 'One card' : nChg + ' cards') + ' changed since you answered: check ' + (nChg === 1 ? 'it before it goes.' : 'them before they go.') : ''].filter(Boolean).join(' ');
    const off = avail ? '' : canSend === 'available' ? WHY_OFF.no_lease : WHY_OFF[canSend] || WHY_OFF.off;
    // A Needs changes with nothing said about what is counted apart: it can go, but it isn't ready.
    const ready_ = !bare.length ? (n ? readyText(tally(keys)) : '') : n > bare.length ? readyText(tally(keys)).replace(/ ready\.$/, '') + ', ' + (bare.length === 1 ? 'one' : bare.length) + ' with no reason yet.' : (bare.length === 1 ? 'Needs changes has' : bare.length + ' answers have') + ' no reason yet.';
    if (n) nothingYet = false; else if (verified) readyWas = '';
    if (!bare.length || sending || rec) reasonAsk = false;
    let next = null; heldTo = '';     // the question Send's button goes to, when there is nothing to send and something left; or the card that holds it
    let g = 'open', msg = '', can = false, show = true, acts = [], what = '', loud = true, label = SEND_TO, one = false, cut = 0, plain = false;
    if (viewOnly || !canWrite) show = false;           // the notice at the top says why; no second line here
    // Reload pressed with marks not sent: what it would lose, in place of its words. Keep them stands where Reload stood, so
    // a second quick tap loses nothing. Send, held anyway, gives its room to the words meanwhile.
    else if ((newerRound || roundChanged) && (reloadAsk &&= marksLeft().length > 0)) { g = 'waiting'; const [lost, rest] = lostLine(); msg = lost + ' ' + rest; cut = lost.length; acts.push(['bar-stay', 'Keep them'], ['bar-reload-yes', 'Reload anyway']); }
    // Reload, beside the words, does what they say.
    else if (newerRound) { g = 'waiting'; msg = AGENT + ' has started a newer round. Reload the page to see it.'; acts.push(['bar-reload', 'Reload']); }
    else if (roundChanged) { g = 'waiting'; msg = AGENT + ' changed this round since you opened it. Reload the page to see it.'; acts.push(['bar-reload', 'Reload']); }
    else if (sending) {
      g = 'draft'; label = 'Sending…';
      msg = sending === 'checking' ? 'Checking for changes from other devices…' : sending === 'waiting' ? 'Waiting for another tab to finish sending…'
        : sending === 'confirming' ? 'Noting that it’s there…' : sending === 'dropping' ? 'Noting that the rest won’t be sent…'
        : sendTotal > 1 ? 'Sending part ' + Math.min(sendPart + 1, sendTotal) + ' of ' + sendTotal + '…' : 'Sending…';
    }
    else if (clearing) { g = 'draft'; msg = 'Checking your answers before clearing…'; }       // why Send waits (the review of round 10)
    else if (!verified) { msg = slowLoad ? 'Your saved answers haven’t loaded yet. Send waits for them.' : 'Loading your saved answers…'; loud = false; if (slowLoad && linked) acts.push(['bar-load', 'Try again']); }
    else if (rec) {
      // A send that started and isn't finished comes first. A part that may have posted is never posted again on its
      // own: the reviewer checks Comments, then says they found it or sends it again. The bar offers only the way forward (the
      // owner, round 8: no one would send like that); not sending the rest is a quiet link at the end of What's left.
      // Once an answer in it changed here, or Claude changed a card in it, its old words never post again.
      const head = rec.done ? rec.done + ' of ' + rec.total + ' parts sent.' : '';
      g = rec.done ? 'sent' : 'waiting'; what = 'What’s left';
      if (rec.unsure) {
        msg = (rec.done ? head + ' Couldn’t confirm part ' + (rec.k + 1) + ': check ' : 'Couldn’t confirm delivery. Check ') + CHANNEL + (rec.stale && leases ? '.' : ' first, or it could post twice.');
        if (rec.stale) label = THERE; else { label = AGAIN; acts.push(['bar-there', THERE]); }
      } else if (rec.stale) {
        // An answer changed after a send was cut short: the owner's words (round 11), how far it got and what happened,
        // then both ways on. Where some of what changed can't go yet (held, or cleared) it never offers all of it, and
        // where this page can't send, the reason takes the place of the ways on.
        const go = leftNow(rec), n = rec.changed, ready = rec.left.filter(([cid, e]) => nowIfChanged(cid, e) && go.includes((byId.get(cid) || {}).key)).length;
        // The count is of parts: said so unless each part is one answer, when the two are the same.
        const each = Object.values(rec.f.rec.where), same = each.length === rec.total && new Set(each).size === rec.total;
        const cut = n ? (rec.done ? rec.done + ' of ' + rec.total + (same ? '' : ' parts') + ' sent, then ' : 'Not sent yet, and ') + (n === 1 ? 'an answer' : n + ' answers') + ' changed.' : '';
        label = go.length ? 'Send as it is now' : SEND_TO;
        msg = !go.length && why ? [head, why].filter(Boolean).join(' ')
          : cut ? cut + (!go.length ? '' : ' ' + (!avail && leases ? firstSentence(off) : 'Send ' + (ready < n ? 'what’s ready' : n === 1 ? 'it as it is' : 'them as they are') + ' now, or don’t send ' + (rec.done ? 'the rest.' : 'it.')))
          : [head, rec.moved ? AGENT + ' changed a card in it since.' : 'An answer in it isn’t the one it holds any more.'].filter(Boolean).join(' ');
      }
      // Blocked because this page can't send here, the reason takes the place of what else it would say (E16, D2):
      // advice to send again can't be followed meanwhile.
      else { msg = head + ' ' + (!avail && leases ? firstSentence(off) : sendErrorFor === rec.sub && sendError ? sendError : 'The rest hasn’t gone yet.'); label = 'Send the rest'; }
      can = label === THERE ? leases : avail && label !== SEND_TO;
      // Where the bar can't send what's left as it is, it says where not sending it is (D2), in words that follow on and
      // stay short (the review of round 9): after something to do (check, choose), in the same sentence; after a
      // statement (it changed since), as a short sentence of its own.
      // It names the control, never an order (the review of round 10).
      const rest = 'choose ' + (rec.done ? 'Don’t send the rest' : 'Don’t send it') + ' under What’s left.';
      if (leases && (label === THERE || label === SEND_TO)) msg = rec.unsure || (why && label === SEND_TO) ? msg.replace(/\.$/, ', or ' + rest) : msg + ' You can ' + rest;
      if (!leases) { acts = []; msg = head ? head + ' This page can’t finish it safely: ask ' + AGENT + ' in chat to use your saved answers.' : WHY_OFF.no_lease; }
    }
    // Asked once, before a send that would only say Needs changes: the way to write why first, and the way to send it all the same. It comes before what stopped the last
    // try, or Send would seem to do nothing.
    else if (reasonAsk && avail) { g = 'waiting'; msg = (bare.length === 1 ? 'Needs changes has' : bare.length + ' answers have') + ' no reason yet. ' + AGENT + ' won’t know what to change.'; what = 'What will be sent'; acts.push(['bar-reason', 'Add a reason'], ['bar-anyway', 'Send anyway']); }
    else if (sendError) { g = 'waiting'; msg = alsoOff(sendError, n && off); can = avail && n > 0; what = n ? 'What will be sent' : ''; }
    else if (stopped) { g = 'waiting'; msg = alsoOff(stopped.why, n && off); can = avail && n > 0; what = n ? 'What will be sent' : ''; }
    else if (unsaved.size) { g = 'waiting'; msg = alsoOff(unsaved.size === 1 ? 'One change hasn’t saved.' : unsaved.size + ' changes haven’t saved.', n && off); can = avail && n > 0; what = n ? 'What will be sent' : ''; }
    else if (n) { g = 'draft'; msg = avail ? [ready_, why].filter(Boolean).join(' ') : off; can = avail; what = 'What will be sent'; loud = avail && readyWas !== null && readyWas !== ready_; readyWas = ready_; plain = avail && !why; if (nextFor()) acts.push(['bar-next', 'Next question']); }
    else if (why) { g = 'waiting'; msg = why; loud = false; next = DATA.cards.find(c => heldOf(c.key)); heldTo = next.key; label = held.length > 1 ? 'Show the first' : 'Show it'; }
    else {
      // Those left for later are said with what went, and leave it finished: "3 sent, 1 left for later. Claude takes it from here."
      const lp = lastPosted(), left = leftFor().length, later = laterFor().length, rests = tasksSay() || (lp && !repliedTo(lp.f) ? AGENT + ' takes it from here.' : later ? '' : 'Nothing else needs you.');
      const over = [left ? left + ' left' : '', later ? later + (left ? ' for later' : ' left for later') : ''].filter(Boolean).join(', '), tail = left ? over + '.' : rests;
      plain = !lp || lp.t <= backAt;      // a send confirmed since the return is the newer news
      next = nextFor();      // nothing to send and a question left: the button is the way to it, from the start (the owner, round 20)
      const went = !!lp || DATA.cards.some(c => headsOf(c.id).length);
      if (lp) {
        // How many went and how many are left, by the header's own count; once Claude replied, that, and what is left.
        const rep = repliedTo(lp.f), in_ = DATA.cards.filter(c => c.mode !== 'none' && answered(c) && isSent(get(c.key), headOf(c.id))), word = in_.some(c => headOf(c.id).source === 'chat') ? 'answered' : 'sent', k = in_.length;
        g = rep ? 'settled' : 'sent';
        // The time in it may have full stops of its own ("17. Dez."), so where the first sentence ends is told (cut).
        const first = rep ? sentTo(lp.f.rec) + ' replied to your ' + sentWhen(lp.t) + ' send.' : over && k ? k + ' ' + word + ', ' + over + '.' : (k > 1 ? 'All ' + k + ' ' + word : 'Sent') + '.';
        msg = [first, over && (rep || !k) ? over + '.' : '', left ? '' : rests].filter(Boolean).join(' '); cut = msg.length > first.length ? first.length : 0; label = next ? label : 'Sent';
      }
      else if (went) { msg = 'Nothing new to send.' + (over ? ' ' + over + '.' : ''); loud = false; }
      else { const some = DATA.cards.some(pickable); msg = some ? 'No answers yet.' : nothingYet ? 'Write a note first.' : 'No notes yet.'; loud = nothingYet && !some; }
      if (next) label = went || begun ? 'Next question' : 'First question';
    }
    if (lagging && show) { const first = one ? msg : (msg.match(rec && rec.unsure ? /[^.!?…]+[.!?…]$/ : /^.*?[.!?…](?=\s|$)/) || [msg])[0].trim(); msg = first + ' This page couldn’t record the send yet: keep it open.'; cut = first.length; }      // one thing more, never a pile (D2)
    // Show and Retry stay whatever else the bar says, while a change hasn't saved (P2).
    if (unsaved.size && show && !sending) acts.push(['bar-show', 'Show'], ['bar-retry', 'Retry']);
    // No internet: one line says where the answers are, Send is held, and every other message waits until it is over.
    if (offline() && show && !sending) { g = 'waiting'; msg = offlineLine(); can = false; acts = []; one = false; cut = 0; loud = true; }
    // "Back online" stands only in place of the plain ready or last-sent line. Anything else ends it for good, so it never
    // hides what Send just did and no warning fades with it.
    else if (net === 'back') {
      if (plain && show && !lagging && !unsaved.size) { msg = 'Back online.' + (can ? ' Ready to send.' : ''); one = false; loud = true; }
      else { net = ''; clearTimeout(netTimer); }
    }
    if (net !== 'back') delete bar.dataset.fade;
    // Said once each time the words change, never again because the page drew the bar again (a live record arriving).
    if (loud && msg && msg !== barShown) announce(msg);
    barShown = msg;
    const old = $(':scope > svg.g', barText);
    if (!old) barText.insertAdjacentHTML('afterbegin', gl(g));
    else if (old.dataset.s !== g) { old.dataset.s = g; old.firstElementChild.setAttribute('href', '#g-' + (SHAPE[g] || 'ring')); }
    // Its first sentence is the headline, on a line of its own; the rest goes under it (the owner, round 6: one block
    // read as clutter). The words are the same, spaces included, so what is said and announced doesn't change. Every
    // message is the page's own words, with no full stop inside a sentence, except one holding a date (one); where a
    // line is added to one, the page knows where it starts (cut).
    if (barMsg.textContent !== msg) { const m = cut ? [msg, msg.slice(0, cut), ' ', msg.slice(cut + 1)] : one ? null : /^(.*?[.!?…])(\s+)(\S[\s\S]*)$/.exec(msg); barMsg.innerHTML = '<span class="m1">' + esc(m ? m[1] : msg) + '</span>' + (m ? '<span class="m2">' + esc(m[2] + m[3]) + '</span>' : ''); }
    // Long words take the bar's whole width on a narrow phone, Send under them (see .sendbar[data-long]).
    if (bar.hasAttribute('data-long') !== msg.length > 60) bar.toggleAttribute('data-long', msg.length > 60);
    const offWhy = (clearing || offline()) && !sending ? msg : off;
    if (sendWhy.textContent !== offWhy) sendWhy.textContent = offWhy;      // why Send can't send, read with Send (E16)
    sendBtn.hidden = !show || acts.some(([a]) => a === 'bar-stay' || a === 'bar-reason'); sendBtn.removeAttribute('disabled');
    if (offline() && next) { next = null; label = SEND_TO; }
    sendBtn.setAttribute('aria-disabled', String(!next && (!can || !!sending || clearing)));
    const face = next ? 'next' : label === 'Sent' ? 'check' : 'send'; sendBtn.toggleAttribute('data-next', !!next);
    { const u = $('svg use', sendBtn); if (u && u.getAttribute('href') !== '#i-' + face) u.setAttribute('href', '#i-' + face); }
    // Sending, Send says busy and keeps the width it had when it was pressed, so the bar doesn’t jump.
    if (sending && show && !sendBtn.style.minWidth) sendBtn.style.minWidth = Math.ceil(sendBtn.getBoundingClientRect().width) + 'px';
    else if (!sending && sendBtn.style.minWidth) sendBtn.style.minWidth = '';
    if (sending) sendBtn.setAttribute('aria-busy', 'true'); else sendBtn.removeAttribute('aria-busy');
    if (sendLabel.textContent !== label) sendLabel.textContent = label;
    barPrimary = label === THERE ? 'there' : label === 'Send as it is now' ? 'redo' : label === AGAIN ? 'post' : next ? 'next' : 'send';
    // The shortcut is only for a new send: while one is unfinished, Send acts on it, and only a deliberate press does;
    // while one goes, there is nothing for it to do.
    const kOn = barPrimary === 'send' && !rec && !sending && label !== 'Sent';      // Sent: nothing left to press
    if (sendKeys && sendKeys.hidden === kOn) { sendKeys.hidden = !kOn; if (kOn) sendBtn.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter'); else sendBtn.removeAttribute('aria-keyshortcuts'); }
    whatBtn.hidden = !(what && show);
    if (what && whatLabel.textContent !== what) { whatLabel.textContent = what; whatBtn.title = what; }     // on a short, narrow screen it is only its chevron
    if (whatBtn.hidden) { if (!whatBox.hidden) closeWhat(); } else renderWhat();
    // Each action looks like what it does (the owner, round 7): one that settles something (I found it, Retry) is
    // outlined, with its icon; one that only looks (Show) is quiet, words and an icon on no fill. Send is the only
    // filled button. The ones about the send come first; Retry and Show, about a change that
    // didn't save, keep together after them (on a row of their own when both are there). Outlined first in each.
    const btn = ([a, t]) => '<button type="button" class="act" data-tier="' + ACT_LOOK[a][0] + '" data-act="' + a + '">' + ic(ACT_LOOK[a][1]) + '<span>' + esc(t) + '</span></button>';
    const grp = xs => (xs.length ? '<span class="grp">' + xs.sort((x, y) => ACT_LOOK[x[0]][0] - ACT_LOOK[y[0]][0]).map(btn).join('') + '</span>' : '');
    const SAVE = ['bar-retry', 'bar-show'];
    const ah = show ? grp(acts.filter(x => !SAVE.includes(x[0]))) + grp(acts.filter(x => SAVE.includes(x[0]))) : '';
    if (ah !== actsHtml) {
      // An action that goes (Retry that worked, It's there done) leaves focus on Send, never on nothing (E2).
      const f = document.activeElement && barActs.contains(document.activeElement) ? document.activeElement.dataset.act : '';
      actsHtml = ah; barActs.innerHTML = ah;
      if (f) { const b = $('[data-act="' + f + '"]', barActs); if (b) b.focus(); else if (!sendBtn.hidden) sendBtn.focus(); }
    }
    bar.hidden = !!bar.dataset.away || !DATA.cards.length || !show;
    const skip = $('.skip'); if (skip && skip.hidden !== (bar.hidden || sendBtn.hidden)) skip.hidden = bar.hidden || sendBtn.hidden;     // Skip to Send, only where Send is
    if (!barWatch) barHeight();
    safely(syncClear);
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
  // A phone's keyboard covers the screen's foot without moving what is fixed there: the visual viewport shrinks (and may
  // scroll) instead. What it covers (--kb) lifts Send, a message and the scroll padding above it, and goes back to 0 as
  // it closes. Not while zoomed in: a pinch shrinks the viewport too, and the bar stays put then, as before.
  const vv = window.visualViewport;
  if (vv) {
    let kbH = 0;
    const kb = () => {
      const h = Math.abs((vv.scale || 1) - 1) > 0.01 ? 0 : Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)); if (h === kbH) return;
      kbH = h; for (const el of [document.documentElement, bar, toastEl]) if (el) el.style.setProperty('--kb', h + 'px');
    };
    vv.addEventListener('resize', kb, { passive: true }); vv.addEventListener('scroll', kb, { passive: true }); kb();
  }
  const barWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(barHeight) : null;
  if (barWatch) barWatch.observe(bar);
  // Skip to Send puts focus on Send; the address stays the page's own.
  $('.skip')?.addEventListener('click', ev => { ev.preventDefault(); if (!bar.hidden && !sendBtn.hidden) sendBtn.focus(); });
  // A message shown while What will be sent is open sits above its list (--what-h), never over it.
  const whatHeight = () => { const h = whatBox.hidden || bar.hidden ? 0 : Math.ceil(whatBox.getBoundingClientRect().height) + 8; toastEl.style.setProperty('--what-h', h + 'px'); };
  const whatWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(whatHeight) : null;
  if (whatWatch) whatWatch.observe(whatBox);
  // What will be sent (S10), and What's left of a send cut short: a read-back. Each answer in one plain sentence the reviewer can
  // check at a glance: what they said, their notes in their own words and whole, and marks on a picture counted. The
  // comment's own lines (linesOf) are written for Claude; both are made from the same entry, so neither says more than
  // the other. Redrawn while open, as answers change.
  let whatHtml = '', dropAsk = false;
  const saidOf = (card, st, kind, markup) => {
    const pk = metaPickable(card), b = t => '<b>' + esc(clean(t)) + '</b>', quoted = t => '“' + esc(clean(t).trim()) + '”', note = noteText(st.note), vs = versionsOf(st), more = [];
    const asAnswer = !!note && pk && st.useNote && !st.verdict && !st.picks.length;
    if (note && !asAnswer) more.push('your note ' + quoted(st.note));
    for (const o of card.options) {
      const t = own(st.notes, o.id), m = isObj(markup) && Array.isArray(markup[o.id]) ? markup[o.id].length : 0;
      if (noteText(t)) more.push('a note on ' + esc(clean(optLabel(o))) + ' ' + quoted(t));
      if (m) more.push(plural(m, 'mark') + ' on ' + esc(clean(optLabel(o))));
    }
    const head = kind === 'withdrawn' ? 'You took your answer back' : st.verdict === 'none' ? b(VERDICT.none) : st.verdict === 'later' ? b(VERDICT.later) : st.picks.length ? andList(st.picks.map(id => b(labelIn(card, id)) + (has(vs, id) ? ', in your words ' + quoted(vs[id]) : wordsIn(card, id))))
      : asAnswer ? b('Your note is the answer') + ': ' + quoted(st.note) : pk && more.length ? b(note || Object.values(st.notes || {}).some(noteText) ? 'Note only' : 'Marks only') : '';
    const only_ = pk && !st.verdict && !st.picks.length && !asAnswer && kind !== 'withdrawn', t = head ? head + (more.length ? (only_ ? ': ' : ', with ') + andList(more) : '') : andList(more), line = t.charAt(0).toUpperCase() + t.slice(1);
    return (line || 'No answer') + (/[.!?…]”?$/.test(line.replace(/<[^>]*>/g, '')) ? '' : '.');
  };
  // A wording is read back in its own words after its name, unless the name is those words.
  const wordsIn = (card, id) => { const o = card.choices.length ? null : card.options.find(x => x.id === id), t = o && o.type === 'text' ? clean(o.text).trim() : ''; return t && t !== clean(optLabel(o)).trim() ? ': “' + esc(t) + '”' : ''; };
  const readBack = e => saidOf(e.card, e.state, e.kind, e.markup) + (e.state.kept ? ' You kept it after the card changed.' : '');
  const oldSaid = e => (!e.was ? '' : e.was.kind === 'withdrawn' ? 'You had taken your last answer back.' : (e.kind === 'withdrawn' ? 'You had sent: ' : 'Replaces what you sent: ') + saidOf(e.was.card && Array.isArray(e.was.card.options) ? { choices: [], ...e.was.card } : e.card, e.was.state, ''));
  // The decision and Change are one link, as wide as the list: one thing to tap, one stop for Tab, and heard with the answer.
  // What's left of a send already began says no Change: changing the card doesn't change what that send holds.
  const whatItems = (list, going) => '<ul>' + list.map(([cid, e, now]) => { const c = byId.get(cid), was = oldSaid(e), id = 'rb-' + esc(cid);
    return '<li><a href="#item-' + esc(c ? c.key : cid) + '" data-act="goto" data-key="' + esc(c ? c.key : '') + '" aria-describedby="' + id + (was ? ' ' + id + '.was' : '') + (now ? ' ' + id + '.now' : '') + '"><span class="rb-t">' + esc(e.card.title) + '</span>' + (going ? ' <span class="rb-go">Change</span>' : '') + '</a>'
      + '<div class="rb-a" id="' + id + '">' + readBack(e) + (going && c && noReason(c, get(c.key)) ? ' ' + NO_REASON + '.' : going && c && unanswered(c) ? ' The question is still open.' : '') + '</div>' + (was ? '<div class="rb-s" id="' + id + '.was">' + was + '</div>' : '') + (now ? '<div class="rb-s now" id="' + id + '.now">' + now + '</div>' : '') + '</li>'; }).join('') + '</ul>';
  // What doesn't go, on a line each at the end: cards held until the reviewer looks, and those not answered yet.
  const notGoing = (cs, word) => (cs.length ? '<div class="rb-open"><span>' + cs.length + ' ' + word + ':</span> ' + cs.map(c => '<a href="#item-' + esc(c.key) + '" data-act="goto" data-key="' + esc(c.key) + '">' + esc(c.title) + '</a>').join('<span class="rb-c">, </span>') + '</div>' : '');
  // As the header and the tab count them: a note alone answers nothing, nor does an answer taken back. Those held have a line of their own.
  const unanswered = c => pickable(c) && !heldOf(c.key) && !answered(c) && !deferred(c);
  // What becomes of a card that is left: how it reads now, or why it waits.
  const nowOf = (cid, e) => { const c = byId.get(cid), s = c && get(c.key), now = nowIfChanged(cid, e); return [now ? 'Your answer now: ' + saidOf(asSeen(c, s.seen), stateOf(s), kindOf(c, s) || 'withdrawn') : '', c && heldOf(c.key) ? 'Held until you choose or check this card.' : ''].filter(Boolean).join(' '); };
  const renderWhat = () => {
    if (whatBox.hidden) return;
    const rec = recovering();
    let html = '';
    // Under what's left, not sending it: a quiet link, out of the bar's way (the owner, round 8). It posts nothing. It
    // asks first, in place, saying how many parts won't go, the safe choice focused (as Clear all does); only Don't
    // send writes the drop.
    if (!rec || !leases || sending) dropAsk = false;
    const left = rec ? rec.total - rec.done : 0, it = left === 1 ? 'it' : 'them';
    if (rec) html = whatItems(rec.left.map(([cid, e]) => [cid, e, nowOf(cid, e)])) + '<p>' + left + ' of ' + plural(rec.total, 'part') + ' still to go.</p>'
      + (!leases || sending || offline() ? '' : dropAsk ? '<div class="drop-ask" role="group" aria-labelledby="drop-q"><p id="drop-q">' + (rec.done ? 'Don’t send the rest?' : 'Don’t send it?') + ' ' + plural(left, 'part') + ' won’t go to ' + esc(AGENT) + '.</p>'
          + '<div class="row"><button type="button" class="btn danger" data-act="drop-yes">Don’t send ' + it + '</button><button type="button" class="btn ghost" data-act="drop-no">Keep ' + it + '</button></div></div>'
        : '<p class="drop-rest"><button type="button" data-act="drop-rest">' + (rec.done ? 'Don’t send the rest' : 'Don’t send it') + '</button></p>');
    else {
      const list = outgoing().map(k => [itemsById.get(k).id, entryFor(k, '', true)]); if (!list.length) return closeWhat();
      const parts = messages(list, nextSub).length;
      html = whatItems(list, true) + (list.some(([, e]) => e.markup) ? '<p>' + keptLine() + '</p>' : '') + notGoing(DATA.cards.filter(c => heldOf(c.key)), 'held until you look') + notGoing(DATA.cards.filter(unanswered), 'not answered')
        + (parts > 1 ? '<p>It goes in ' + parts + ' parts.</p>' : '')
        + '<p class="audience">' + ic('user') + '<span>People who can open this page can read your saved answers.</span></p>';     // who can read them, said where they are read back
    }
    html = '<h2 id="what-h">' + (rec ? 'What’s left' : 'What will be sent') + '</h2>' + html;
    if (html === whatHtml) return;
    // Drawn again in place: a link in it that had focus keeps it (E2).
    const ae = document.activeElement && whatBox.contains(document.activeElement) ? document.activeElement : null, fa = ae && ae.getAttribute('href'), fd = !!ae && /^drop-/.test(ae.dataset.act || '') ? ae.dataset.act : '';
    whatHtml = html; whatBox.innerHTML = html;
    if (fa) ($('a[href="' + CSS.escape(fa) + '"]', whatBox) || whatBtn).focus({ preventScroll: true });
    else if (fd) ($('[data-act="' + fd + '"]', whatBox) || $('[data-act="drop-rest"]', whatBox) || whatBtn).focus({ preventScroll: true });      // its card left the list: back to the button
  };
  // Don't send the rest asks first; Keep (or Escape) puts the link back, focused.
  const askDrop = on => { dropAsk = on; whatHtml = ''; renderWhat(); $('[data-act="' + (on ? 'drop-no' : 'drop-rest') + '"]', whatBox)?.focus({ preventScroll: true }); };
  const openWhat = () => { whatBox.hidden = false; whatBtn.setAttribute('aria-expanded', 'true'); whatHtml = ''; renderWhat(); whatHeight(); };
  const closeWhat = () => { dropAsk = false; const had = whatBox.contains(document.activeElement); whatBox.hidden = true; whatBtn.setAttribute('aria-expanded', 'false'); whatHeight(); if (had) (whatBtn.hidden ? sendBtn : whatBtn).focus({ preventScroll: true }); };
  whatBtn.addEventListener('click', () => (whatBox.hidden ? openWhat() : closeWhat()));
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !ev.defaultPrevented && !whatBox.hidden) { if (dropAsk && whatBox.contains(document.activeElement)) return askDrop(false); closeWhat(); whatBtn.focus(); } });
  // With What will be sent open, Tab goes from it into its list, then to the bar's actions, then Send, and back the same way
  // (E2), whatever order they sit in.
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Tab' || whatBox.hidden || bar.hidden) return;
    const order = [whatBtn, ...$$('a, button', whatBox), ...$$('button', barActs), sendBtn].filter(x => !x.hidden && x.getClientRects().length);
    const i = order.indexOf(document.activeElement); if (i < 0) return;
    const j = i + (ev.shiftKey ? -1 : 1); if (j < 0 || j >= order.length) return;
    ev.preventDefault(); order[j].focus();
  });
  // A card above may fold while the page glides to a decision (an answered card folds once the reviewer moves on): when
  // that glide ends, the decision's top lands where it should all the same. Only that glide: the reviewer's own wheel,
  // touch, key or click, a newer goTo, or three seconds disarm it, so it never moves the page once they take over; and a
  // click on the decision already in place, with nothing gliding, arms nothing (a scrollbar drag fires none of those).
  let unland = () => {}, scrolledAt = 0;
  addEventListener('scroll', () => { scrolledAt = performance.now(); }, { passive: true });
  // To a card's field, the cursor in it: the field itself comes to the middle, not the card's title, which can leave it
  // under the bar.
  const goToNote = (key, ta) => {
    const el = document.getElementById('item-' + key); if (!el || !ta) return;
    unland(); closeWhat(); if (el.hasAttribute('data-folded')) unfold(el);
    ta.focus({ preventScroll: true }); ta.scrollIntoView({ block: 'center', behavior: reduce.matches ? 'auto' : 'smooth' });
  };
  const goTo = key => {
    unland(); closeWhat(); const el = document.getElementById('item-' + key); if (!el) return;
    if (el.hasAttribute('data-folded')) unfold(el);
    const smooth = !reduce.matches, off = () => el.getBoundingClientRect().top - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0) - (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);   // where scrollIntoView puts its top
    const still = Math.abs(off()) <= 1 && performance.now() - scrolledAt > 150;
    el.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' }); $('.dec-body h2', el)?.focus({ preventScroll: true });
    if (!smooth || still) return;
    const USER = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    let timer = 0;
    const stop = () => { clearTimeout(timer); removeEventListener('scrollend', land); USER.forEach(t => removeEventListener(t, stop, true)); unland = () => {}; };
    const land = () => { stop(); const o = off(); if (Math.abs(o) > 1 && Math.abs(o) < 160) el.scrollIntoView({ block: 'start' }); };
    if ('onscrollend' in window) { addEventListener('scrollend', land); timer = setTimeout(stop, 3000); } else timer = setTimeout(land, 900);
    USER.forEach(t => addEventListener(t, stop, { capture: true, passive: true }));
    unland = stop;
  };
  // ---------- one send ----------
  // A part Comments took is noted on this device (its confirmation, as it will be written) until the db holds it: a
  // part that posted while its confirmation couldn't be saved is confirmed from here, never posted again (C2).
  const RECEIPT = 'supersteward.sent.' + hash(TITLE) + '.' + ROUND.id, recMem = dict();
  // Each note is a confirmation as it will be written: of this round, for one part of one send, by one visit, with its
  // time. One that isn't is set aside on its own (it is never written to the page as a confirmation); the others are used.
  const receiptOk = (id, d) => keptObj(d) && d.kind === 'ok' && d.v === 3 && d.round === ROUND.id && typeof d.send === 'string' && Number.isInteger(d.part) && d.part >= 0
    && typeof d.by === 'string' && id === PRE + d.send + '.' + d.part + '.ok.' + d.by && num(d.at) > 0;
  let recHeld = dict();         // bad notes that couldn't be set aside: written back as they were, never used
  const receipts = () => {
    const v = toDict(keptRead(RECEIPT, keptObj, 'sent')), bad = dict();
    for (const [id, x] of Object.entries(v)) if (!receiptOk(id, x)) { bad[id] = x; delete v[id]; }
    recHeld = dict();
    if (Object.keys(bad).length) { if (setAside(RECEIPT.slice(13), 'sent', bad)) putReceipts(v); else recHeld = bad; }
    return { ...recMem, ...v };
  };
  const putReceipts = v => { const all = { ...recHeld, ...v }; if (Object.keys(all).length) device.set(RECEIPT, JSON.stringify(all)); else device.drop(RECEIPT); };
  const keepReceipt = (id, ok) => { recMem[id] = ok; const v = receipts(); v[id] = ok; putReceipts(v); };
  const dropReceipt = id => { delete recMem[id]; const v = receipts(); if (has(v, id)) { delete v[id]; putReceipts(v); } };
  let repairing = false, repairTimer = 0;
  // A confirmation is safe once the db itself gives it back: until then this device keeps its own note of it (R5).
  const writeOk = async (id, ok, times = 3) => {
    for (let n = 0; n < times; n++) { try { await within(store.put(id, ok), 8000); if (await within(store.holds(id, ok), 8000)) { dropReceipt(id); return true; } } catch (e) {} if (n + 1 < times) await wait(1000 * (n + 1)); }
    return false;
  };
  const lag = on => { lagging = on; clearTimeout(repairTimer); if (on) repairTimer = setTimeout(() => repair(null), 15000); };
  // Writes each confirmation this device holds that the db doesn't (`held`: the records the db itself was just read to
  // hold); while any can't be written, the bar says so and it tries again every 15 seconds, and when the page comes back.
  const repair = async held => {
    if (repairing) return; repairing = true;
    let left = false;
    try {
      for (const [id, ok] of Object.entries(receipts())) {
        if (!id.startsWith(PRE) || !isObj(ok)) { dropReceipt(id); continue; }
        if (held && held.has(id) && stable(held.get(id)) === stable(ok)) { dropReceipt(id); continue; }
        takeDoc(id, ok);
        const f = fam.get(ok.send); if (!f || !f.rec) continue;
        if (!(await writeOk(id, ok, 1))) left = true;
      }
    } finally { repairing = false; }
    lag(left);
    safely(renderBar); safely(syncFolds);
  };
  const readSends = docs => { docs.forEach(d => takeDoc(d.id, d.data)); repair(new Map(docs.filter(d => d.sure).map(d => [String(d.id), d.data]))); };
  // The send lease: one tab at a time checks and posts, drops, or says a part is there; a second tab waits for the
  // first, then reads what it did. 'held', 'none' (the db has no leases: nothing is sent), 'busy' (still held after
  // 45 s) or 'error'.
  const LEASE = 20000;
  const takeLease = async () => {
    const t0 = Date.now();
    for (;;) {
      let got; try { got = await within(store.lease(ROUND.id, ME, LEASE), 8000); } catch (e) { return 'error'; }
      if (got === null) return 'none';
      if (got) return 'held';
      if (Date.now() - t0 > 45000) return 'busy';
      if (sending !== 'waiting') { sending = 'waiting'; safely(renderBar); }
      await wait(600);
    }
  };
  const letGo = l => { if (l === 'held') store.lease(ROUND.id, ME, 1000).catch(() => {}); };
  // Claude's record, read just before anything posts (C3): a newer round, or this round changed since the page was
  // built, holds Send (an empty list of cards is a round never published, which holds nothing).
  const seqOf = x => (Number.isInteger(x && x.seq) ? x.seq : null);
  const newerThan = (v, w) => { const a = seqOf(v), b = seqOf(w); return a !== null && b !== null ? a > b : (when(v.updated) || 0) > (when(w.updated) || 0); };
  const roundNewer = v => {
    const ord = Array.isArray(v.order) ? v.order : (Array.isArray(v.rounds) ? v.rounds : []).map(r => r && (r.round || r.id)), i = ord.indexOf(ROUND.id), j = ord.indexOf(v.round);
    return i >= 0 ? j > i : newerThan(v, builtRec);
  };
  // The cards as Claude last published them (`published`: it did, though no card is left) against this page's: the
  // ones that changed or went take no more answers here, and any difference holds Send.
  const noteSigs = v => {
    const sigs = isObj(v.sigs) ? v.sigs : {}, ks = Object.keys(sigs), known_ = v.published === true || ks.length > 0, was = [...behind].join();
    behind.clear(); if (known_) for (const c of DATA.cards) if (!has(sigs, c.id) || sigs[c.id] !== (c.sig || '')) behind.add(c.key);
    roundChanged = known_ && (behind.size > 0 || ks.length !== DATA.cards.length);
    if ([...behind].join() !== was) DATA.cards.forEach(c => safely(() => showCard(c.key)));
  };
  // Live Work changes, said once on the status line for screen readers while Work is on screen (on another tab its New
  // and Updated words wait for the reviewer): a piece new to Claude's record, one now Done, one Updated (by the
  // signature its Updated mark uses, a new commit or merge included; tokens and minutes say nothing). Records within
  // a second of the first go in one message, said as they leave Work against where it stood before them: each piece
  // once, as it is now. The first record the live line brings is where the page starts, not news.
  let workHeard = false, workNewsAt = 0, workBefore = null;
  const noteWork = was => { if (!workBefore) workBefore = was; if (!workNewsAt) workNewsAt = setTimeout(() => safely(tellWork), 1000); };
  const tellWork = () => {
    const before = new Map(workBefore.map(x => [x.id, x])); workNewsAt = 0; workBefore = null;
    if (views.work.hidden) return;
    const all = [];
    for (const x of workItems()) {
      const o = before.get(x.id), k = !o ? 'new' : x.status === 'done' && o.status !== 'done' ? 'done' : workSig(o) !== workSig(x) ? 'upd' : '';
      if (k) all.push({ k, title: x.title || x.id });
    }
    const name = t => { const s = plain(t); return '“' + (s.length > 80 ? s.slice(0, 79) + '…' : s) + '”'; };
    const part = (k, word) => { const ts = all.filter(n => n.k === k).map(n => name(n.title)); return ts.length ? word + ': ' + (ts.length > 3 ? ts.slice(0, 3).join(', ') + ' and ' + (ts.length - 3) + ' more' : ts.join(', ')) + '.' : ''; };
    const t = [part('new', 'New'), part('done', STATUS.done), part('upd', 'Updated')].filter(Boolean).join(' ');
    const none = ORDER.filter(k => only.has(k) && [...before.values()].some(x => x.status === k) && !workItems().some(x => x.status === k)).map(k => NONE[k] + '.').join(' ');
    if (t || none) say([t && 'Work: ' + t, none].filter(Boolean).join(' '));
  };
  // Claude's record, however it came (a live update, or read fresh before a send), goes in one way: a record of a newer
  // round holds Send; one of this round, newer by Claude's own count (seq, C9), else by its time, replaces the one
  // here, whole. Returns whether Send holds.
  // The first live record is most often the one the page was built with, told again: then Work is left as it stands.
  const tells = r => stable({ ...r, seq: 0, updated: 0 });
  const applyProgress = v => {
    const before = movedOn();
    if (isObj(v) && (Array.isArray(v.work) || Array.isArray(v.rounds) || isObj(v.sigs) || isObj(v.entries))) {
      if (!Array.isArray(v.work)) v.work = [];
      if (!Array.isArray(v.rounds)) v.rounds = [];
      if (v.round && ROUND.id && v.round !== ROUND.id) { if (!newerRound && roundNewer(v)) { safely(leaveLook); owed = true; newerRound = v.round; safely(renderBar); } }
      else if (newerThan(v, progressRec)) {
        const was = [...workItems(), ...upNext()], same = tells(v) === tells(progressRec);
        progressRec = v; progressLive = true;
        if (workHeard) noteWork(was);
        safely(seenBefore);
        noteSigs(v); if (loaded) takeHeads(); safely(() => rerender(true, same));
        if (looking && document.visibilityState === 'visible') safely(look);
      }
    }
    if (movedOn() !== before) safely(syncFolds);
    if (cur && movedOn() !== before) safely(syncMarking);      // Mark up says whether marks can still be sent
    return !!newerRound || roundChanged;
  };
  // A card with no saved answer in the db holds the answer that stands for it (fromHead): one Claude's record brings
  // later (taken from chat) shows as it was accepted, never as something cleared (R7).
  const takeHeads = () => {
    for (const key of cardKeys) {
      if (drafted.has(key) || writing[key] || timers[key] || (has(base, key) && pending(key))) continue;
      const h = fromHead(key); if (!h || bodySig(h) === bodySig(get(key))) continue;
      setBase(key, h, ++clock); state[key] = docState(bodyOf(key, h)); safely(() => showCard(key));
    }
  };
  // Comments that answered with an error code didn't post; one that never answered, or answered something unknown, may
  // have: its attempt stays out, and the bar says to check Comments first.
  const DEFINITE = ['rate_limited', 'claude_unavailable', 'thread_limit', 'consent_required', 'forbidden', 'not_granted', 'no_session', 'writers_only', 'invalid_argument', 'too_large',
    'reply_limit', 'invalid', 'not_found', 'capability_disabled', 'capability_removed', 'transform_error'];
  const halt = (msg, id) => { sendError = msg; sendErrorFor = id || ''; };
  // Posts a send's parts from the first not confirmed, in order. Before each: every part this page saw go is recorded
  // (R5); the place for the comment is found; the lease is taken anew; the send's records and Claude's are read fresh
  // from the db (a part another tab confirmed isn't posted again; a send that can't be read back, or reads otherwise
  // than it was written, posts nothing more); the answers still to go stand exactly as the send holds them (R6). The
  // attempt is written, and then, with nothing left to wait for, all of it is looked at once more, and that the lease
  // still has time, before the comment goes (R3); its confirmation is written after. `repost`: the part the reviewer
  // checked was not in Comments.
  const postFrom = async (sub, o) => {
    const f = fam.get(sub);
    sending = 'posting'; sendTotal = f.rec.total; sendPart = doneOf(f); renderBar();
    const rests = () => (doneOf(f) ? 'the rest waits' : 'nothing was sent');
    const stands = i => Object.entries(f.rec.entries).filter(([cid]) => f.rec.where[cid] >= i).every(([cid, e]) => standsAs(cid, e));
    for (let i = 0; i < f.rec.total; i++) {
      for (const [id, ok] of Object.entries(receipts())) if (isObj(ok) && ok.send === sub && !(await writeOk(id, ok, 1))) {
        lag(true); return halt('Couldn’t record part ' + (num(ok.part) + 1) + ', which has gone, so the rest waits.', sub);
      }
      let anchor = null, anchored = false;
      if (!threadFor(f, i)) { try { anchor = await within(toAgent.anchor(), 10000); anchored = true; } catch (e) { return halt('That didn’t send. Try again.', sub); } }
      const p0 = performance.now(), d0 = Date.now(), spent = () => Math.max(performance.now() - p0, Date.now() - d0);    // either clock can stop while the computer sleeps
      let mine = false; try { mine = await within(store.lease(ROUND.id, ME, LEASE), 8000); } catch (e) {}
      if (!mine) return halt('Another tab is sending the rest of this.', sub);
      const tick = ++clock;
      let docs, prog;
      try { [docs, prog] = await Promise.all([within(store.roundAnswers(ROUND.id, true), 8000), within(store.progressNow(), 8000)]); }
      catch (e) { return halt('Couldn’t read this send back, so ' + rests() + '. Try again.', sub); }
      if (applyProgress(prog)) return;
      safely(() => afterLoad(joinDocs(docs, tick), false));
      const rec = docs.find(d => String(d.id) === PRE + sub);
      if (!rec) return halt('Couldn’t read this send back, so ' + rests() + '. Try again.', sub);
      if (asKept(rec.data) !== f.raw) return halt('The record of this send isn’t what this page wrote, so ' + rests() + '. Under What’s left, choose Don’t send the rest, then send again.', sub);
      if (f.drop) return;
      if (confirmed(f, i)) { sendPart = doneOf(f); continue; }
      if (uncertain(f, i) && o.repost !== i) return;
      const th = threadFor(f, i);
      if (!th && !anchored) return halt('Couldn’t read this send back, so ' + rests() + '. Try again.', sub);
      const rest = Object.keys(f.rec.entries).filter(cid => f.rec.where[cid] >= i).map(cid => (byId.get(cid) || {}).key);
      if (!stands(i) || rest.some(k => !docs.some(d => d.id === k))) return doneOf(f) ? undefined : halt('An answer changed while this was going, so nothing was sent. Check it, then send.', '');
      const att = o.visit, my = { v: 3, round: ROUND.id, send: sub, part: i, by: att }, tid = PRE + sub + '.' + i + '.try.' + att;
      const tr = { kind: 'try', ...my, at: Date.now(), state: 'out' };
      // An attempt that didn't go says so (only this visit writes it): nothing is left uncertain.
      const notGone = async code => { const fl = { ...tr, state: 'failed', code }; takeDoc(tid, fl); try { await within(store.put(tid, fl), 8000); } catch (x) {} };
      try { await within(store.put(tid, tr), 8000); } catch (e) { return halt('Couldn’t record this send, so ' + rests() + '. Try again.', sub); }
      takeDoc(tid, tr);
      const late = spent() > LEASE - 5000;
      if (late || newerRound || roundChanged || f.drop || confirmed(f, i) || !stands(i)) {
        await notGone('stopped');
        return newerRound || roundChanged || f.drop ? undefined : halt((late ? 'That took too long, so ' : 'An answer changed while this was going, so ') + rests() + (late ? '. Try again.' : '. Check it, then send.'), doneOf(f) ? sub : '');
      }
      sendPart = i; safely(renderBar);
      const text = f.rec.parts[i].text;
      let res;
      try { res = await within(th ? toAgent.reply(th, text) : toAgent.start(anchor, text), 20000); }
      catch (e) {
        const code = e && e.code;
        if (DEFINITE.includes(code)) { await notGone(code); return halt(failText(code), sub); }
        return;                                        // it may have gone: the part is uncertain
      }
      const t = Date.now(), thread = th || (res && res.threadId);
      if (typeof thread !== 'string' || !thread) return;
      const okId = PRE + sub + '.' + i + '.ok.' + att, ok = { kind: 'ok', ...my, at: t, thread, ...(res && typeof res.commentId === 'string' ? { comment: res.commentId } : {}) };
      keepReceipt(okId, ok); takeDoc(okId, ok);
      sendPart = doneOf(f); safely(renderBar); safely(syncFolds); safely(renderSummary); DATA.cards.forEach(c => safely(() => syncVNote(c.key)));
      if (!(await writeOk(okId, ok))) { lag(true); safely(renderBar); return; }
    }
    halt('');
    if (firstLeft(f) < 0) { let t = 0; for (let i = 0; i < f.rec.total; i++) t = Math.max(t, okAt(f, i)); announce('Sent to ' + sentTo(f.rec) + ' ' + sentWhen(t) + '.'); }
  };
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
  const oddStop = e => { halt('That didn’t send. Try again.'); if (window.console) console.warn('Supersteward: send stopped', e); };
  const busyText = l => (l === 'none' ? WHY_OFF.no_lease : l === 'busy' ? 'Another tab is still sending. Try again in a moment.' : 'Couldn’t check for changes from other devices, so nothing was sent. Try again.');
  // A new send. What the reviewer sees when they press Send is what goes, exactly as saved: their answers are taken at
  // the press; the cards' own saves finish; under the lease, the db is read fresh (Claude's record too); and if another
  // device changed or sent one of these cards meanwhile, nothing goes and those cards show it. The send is recorded
  // once before anything posts.
  // `only`: the cards What's left showed, each with what it said when Send as it is now was pressed: those go, as they
  // were then, and nothing else (R8).
  const askedFor = key => { const e = entryFor(key); return [e.kind, e.rev, e.hash, e.sig].join(); };
  const leftNow = rec => rec.left.map(([cid]) => byId.get(cid)).filter(c => c && goesAs(c.key)).map(c => c.key);
  const sendNew = async only => {
    const was = document.activeElement, keys = only ? [...only.keys()] : outgoing(); if (!keys.length) return;
    const off = only ? keys.filter(k => !goesAs(k) || askedFor(k) !== only.get(k)) : [];
    if (off.length) { stopped = { keys: off, why: 'An answer changed on another device. Check it, then send.' }; renderBar(); return focusCard(off[0]); }
    sending = 'checking'; halt(''); stopped = null; $$('#view-review .elsewhere').forEach(x => { x.hidden = true; }); closeWhat(); renderBar();
    for (const [t, ed] of editors) if (keys.includes(t.dataset.item)) ed.had = null;      // what is in an open field is going: emptying it now takes nothing back
    let lease = '';
    try {
      // An answer saved before this version said which card it answered: it is this card, as shown now.
      // One that was cleared holds no answer to any card: its withdrawal goes for the card as it is now (R14).
      for (const k of keys) { const s = get(k), c = itemsById.get(k); if (!(s.seen && s.seen.sig) || (!storedKind(c, s) && s.seen.sig !== (c.sig || ''))) { s.seen = snapOf(c); save(k); } }
      const caught = new Map(keys.map(k => [k, { e: entryFor(k), heads: headsOf(itemsById.get(k).id).map(h => h.sub).sort().join() }]));
      const w0 = dict(); for (const k of keys) w0[k] = has(base, k) ? { writes: { ...base[k].writes }, rev: base[k].rev || 0, mine: own(base[k].writes || {}, ME) || 0 } : { writes: {}, rev: 0, mine: 0 };
      const elsewhere = k => has(base, k) && (movedSince(k, w0[k].writes) || ((base[k].rev || 0) > w0[k].rev && (own(base[k].writes || {}, ME) || 0) === w0[k].mine));
      if (!(await savedAll(keys))) return halt('One change hasn’t saved, so nothing was sent. Try again.');
      lease = await takeLease();
      if (lease !== 'held') return halt(busyText(lease));
      sending = 'checking'; renderBar();
      const tick = ++clock;
      let docs, prog;
      try { [docs, prog] = await Promise.all([within(store.roundAnswers(ROUND.id, true), 8000), within(store.progressNow(), 8000)]); }
      catch (e) { return halt('Couldn’t check for changes from other devices, so nothing was sent. Try again.'); }
      if (applyProgress(prog)) return;
      afterLoad(joinDocs(docs, tick), false);
      if (keys.some(pending)) return halt('One change hasn’t saved, so nothing was sent. Try again.');
      const went = keys.filter(k => headsOf(itemsById.get(k).id).map(h => h.sub).sort().join() !== caught.get(k).heads);
      const moved = keys.filter(k => !went.includes(k) && (elsewhere(k) || answerHash(get(k)) !== caught.get(k).e.hash || heldOf(k)));
      if (moved.length || went.length) {
        stopped = { keys: [...moved, ...went], why: moved.length ? 'An answer changed on another device. Check it, then send.' : 'Another tab or device just sent this. Check, then send.' };
        moved.forEach(k => showElsewhere(k, caught.get(k).e)); went.forEach(k => showElsewhere(k, caught.get(k).e, true));
        focusCard(stopped.keys[0]); return;
      }
      if (recovering()) return;
      const go = keys.filter(k => goesAs(k)); if (!go.length) return;
      const list = go.map(k => [itemsById.get(k).id, entryFor(k, '', true)]);
      const took = list.filter(([, e]) => e.markup).flatMap(([cid, e]) => { const key = byId.get(cid).key; return Object.keys(e.markup).flatMap(opt => marksOn(key, opt).map(x => [key, opt, x])); });
      const sub = nextSub, visit = newVisit(); nextSub = newSub();
      let parts;
      try { parts = messages(list, sub); } catch (e) { return halt('That didn’t send: the message couldn’t be put together. Try again.'); }
      const body = { kind: 'send', v: 3, round: ROUND.id, id: sub, to: AGENT, n: 1 + Math.max(0, ...[...fam.values()].map(f => (f.rec && f.rec.n) || 0)), by: visit, at: Date.now(), total: parts.length, parts: parts.map(p => ({ text: p.text, cards: p.done })), entries: Object.fromEntries(list) };
      try { await within(store.put(PRE + sub, body), 8000); }
      catch (e) { return halt('Couldn’t record this send, so nothing was sent. Try again.'); }     // landing late, it never starts: it holds nothing
      if (!readSend(sub, body)) return halt('That didn’t send: an answer doesn’t fit its card any more. Open it and answer again.');
      if (took.length) marksOut.set(sub, took);     // they leave the picture once their part is confirmed (settleMarks)
      takeDoc(PRE + sub, body);
      heardOut(); await postFrom(sub, { visit });
    } catch (e) { oddStop(e); }
    finally { letGo(lease); sending = ''; renderBar(); renderSummary(); syncFolds(); safely(() => foldSent(keys, was)); DATA.cards.forEach(c => safely(() => syncVNote(c.key))); checkSend(); }
  };
  // The rest of a send cut short, or a part the reviewer checked was not in Comments (`repost`): the same send, the
  // same id and thread, under the lease.
  const resumeSend = async (rec, repost) => {
    const was = document.activeElement; sending = 'checking'; halt(''); closeWhat(); renderBar();
    let lease = '';
    try {
      lease = await takeLease();
      if (lease !== 'held') return halt(busyText(lease));
      await postFrom(rec.sub, { visit: newVisit(), repost: repost ? rec.k : null });
    } catch (e) { oddStop(e); }
    finally { letGo(lease); sending = ''; renderBar(); renderSummary(); syncFolds(); safely(() => foldSent(rec.left.map(([cid]) => (byId.get(cid) || {}).key).filter(Boolean), was)); DATA.cards.forEach(c => safely(() => syncVNote(c.key))); checkSend(); }
  };
  // Don't send the rest (a drop), and I found it: under the lease, from the send's records read fresh. A part confirmed
  // meanwhile is never dropped (a drop covers only parts without a confirmation); I found it confirms the part found.
  const settleSend = async how => {
    const rec = recovering(); if (!rec || sending || (how === 'there' && !rec.unsure)) return;
    const back = !document.activeElement || document.activeElement === document.body || bar.contains(document.activeElement);
    sending = how === 'drop' ? 'dropping' : 'confirming'; halt(''); closeWhat(); renderBar();
    let lease = '', msg = '', did = false;
    try {
      lease = await takeLease();
      if (lease !== 'held') { msg = 'Couldn’t note that yet. Try again.'; return; }
      sending = how === 'drop' ? 'dropping' : 'confirming'; renderBar();
      try { (await within(store.roundAnswers(ROUND.id, true), 8000)).forEach(d => takeDoc(d.id, d.data)); }
      catch (e) { msg = 'Couldn’t note that yet. Try again.'; return; }
      const f = fam.get(rec.sub), visit = newVisit();
      if (firstLeft(f) < 0) { msg = 'That send had already gone in full.'; return; }
      if (f.drop) return;
      if (how === 'drop') {
        const d = { kind: 'drop', v: 3, round: ROUND.id, send: rec.sub, by: visit, at: Date.now() };
        try { await within(store.put(PRE + rec.sub + '.drop', d), 8000); } catch (e) { msg = 'Couldn’t note that yet. Try again.'; return; }
        takeDoc(PRE + rec.sub + '.drop', d); did = true;
        // Ready only where nothing in it is held back; the bar says what waits (D1).
        const free = Object.keys(f.rec.entries).every(cid => !byId.has(cid) || !heldOf(byId.get(cid).key)) && outgoing().length > 0;
        msg = (doneOf(f) ? 'The rest won’t be sent.' : 'Those answers won’t be sent.') + (free ? ' Your answers as they are now are ready to send.' : '');
      } else {
        if (confirmed(f, rec.k)) return;
        const id = PRE + rec.sub + '.' + rec.k + '.ok.' + visit, ok = { kind: 'ok', v: 3, round: ROUND.id, send: rec.sub, part: rec.k, by: visit, at: Date.now(), thread: null, reviewer: true };
        try { await within(store.put(id, ok), 8000); } catch (e) { msg = 'Couldn’t note that yet. Try again.'; return; }
        takeDoc(id, ok);
      }
    } catch (e) { oddStop(e); }
    finally {
      letGo(lease); sending = ''; renderBar(); renderSummary(); syncFolds(); DATA.cards.forEach(c => safely(() => syncVNote(c.key)));
      if (msg) toast(msg);
      if (back && !sendBtn.hidden) sendBtn.focus();
    }
    return did;
  };
  sendBtn.addEventListener('click', () => {
    if (barPrimary === 'next') { const c = heldTo ? itemsById.get(heldTo) : nextOn(); return c && goTo(c.key); }
    if (sending || clearing) return;
    // Nothing written yet, in a round with nothing to pick: it says what comes first, each time it is pressed.
    if (sendBtn.getAttribute('aria-disabled') === 'true') { if (/^(No notes yet|Write a note first)\.$/.test(barShown)) { nothingYet = true; barShown = ''; renderBar(); } return; }
    if (!recovering() && outgoing().some(k => noReason(itemsById.get(k), get(k)))) { reasonAsk = true; renderBar(); return $('[data-act="bar-reason"]', barActs)?.focus(); }
    const rec = recovering();
    if (rec && barPrimary === 'there') return settleSend('there');
    if (!toAgent.on()) return;
    // What's left changed since: the rest is dropped, and the answers go as they are now, in a send of their own.
    if (rec && barPrimary === 'redo') {
      const only = new Map(leftNow(rec).map(k => [k, askedFor(k)]));
      return settleSend('drop').then(done => { if (done && !recovering()) return sendNew(only); });
    }
    return rec ? resumeSend(rec, barPrimary === 'post') : sendNew();
  });
  // Ctrl or Cmd+Enter, anywhere in Review (a note included, where a plain Enter stays a new line), is a press of Send
  // itself, for a new send only: it goes only when Send can, the same way. While a send is unfinished (Send again, I found
  // there, Send the rest, Send as it is now) it does nothing: uncertain delivery never posts again without a deliberate
  // press (answers.md). Send shows the keys where there is a keyboard (page.css), and names them to screen readers
  // (aria-keyshortcuts), only while they work (renderBar).
  if (sendKeys) sendKeys.dataset.k = /mac|iphone|ipad/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '') ? '⌘↩' : 'Ctrl ↩';      // drawn by page.css, so Send's own text stays its words
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' || !(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey || ev.isComposing || ev.defaultPrevented) return;
    if (bar.hidden || sendBtn.hidden || !$('#viewer').hidden || barPrimary !== 'send' || recovering()) return;
    ev.preventDefault(); sendBtn.click();
  });

  // ---------- viewer ----------
  const lb = $('#viewer'), stage = $('.lb-stage', lb), frame = $('.frame', lb);
  frame.tabIndex = -1;        // holds the keyboard while a still or film is tried again (retryMedia)
  const lbTitle = $('.lb-title b', lb), lbCount = $('.lb-title span', lb), lbPick = $('#lb-pick'), lbNote = $('#lb-note'), lbAns = $('.lb-ans', lb), lbVid = $('.lb-vid', lb);
  const playBtn = $('#lb-play'), scrub = $('#lb-scrub'), timeEl = $('.lb-vid .t', lb);
  const markBtn = $('#lb-mark'), unmarkBtn = $('#lb-unmark'), lbHint = $('.lb-hint', lb);
  // The tips fit what is up: a still says only how to zoom; a film adds its keys (none on touch: page.css hides them).
  const lbTouch = matchMedia('(pointer: coarse)');
  const hintHtml = () => (lbTouch.matches ? 'Pinch or double-tap to zoom' : 'Pinch, scroll or double-click to zoom')
    + (mediaEl?.tagName === 'VIDEO' ? '<span class="keys">' + (media(cur.c).length > 1 ? ' · ← → between options' : '') + ' · , . step a frame · Esc closes</span>' : '');
  // On a phone the arrows stand below the picture, at the ends of the row with its buttons; wider, beside the picture. A
  // film's speeds go beside play there, so its actions keep one row, as a picture's do.
  const narrow = matchMedia('(max-width: 560px)'), acts = $('.lb-acts', lb), navs = $$('.lb-nav', lb), rates = $('.lb-rates', lb);
  const placeNavs = () => { const [prev, next] = navs; if (narrow.matches) { acts.prepend(prev); acts.append(next); lbVid.append(rates); } else { stage.append(prev, next); $('.lb-row', acts).prepend(rates); } };
  narrow.addEventListener('change', placeNavs); placeNavs();
  let marking = false, pen = null;     // Mark up pressed; the mark being drawn ({ id: its pointer, x: its points })
  const lbCmp = $('.lb-cmp', lb);      // one at a time, or the slider, for two stills of one size
  // With both pictures up nothing is offered that would have to guess which one is meant.
  const baHint = () => 'Drag sideways to compare' + (cur.c.showWork ? '' : '. Pick and mark up one at a time') + '<span class="keys"> · ← → move the line · Esc closes</span>';
  let cur = null, opener = null, z = { s: 1, x: 0, y: 0 }, mediaEl = null, raf = 0, held = null;
  const apply = () => { frame.style.transform = 'translate(' + z.x + 'px,' + z.y + 'px) scale(' + z.s + ')'; frame.style.setProperty('--z', z.s); stage.classList.toggle('zoomed', z.s > 1.01); };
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
  // Where the film is, in words, for the scrubber's value ("1.25 seconds of 4.20 seconds"): set while the film stands
  // still; while it plays the value says so ("Playing, 4.20 seconds long"), never a time per frame, so a screen reader
  // isn't talked over. A pause or a frame step says the time once.
  const secs = t => (t >= 60 ? Math.floor(t / 60) + (t < 120 ? ' minute ' : ' minutes ') + (t % 60).toFixed(2) : t.toFixed(2)) + ' seconds';
  const filmAt = () => secs(mediaEl.currentTime || 0) + ' of ' + secs(mediaEl.duration || 0);
  const sayWhere = (pre = '') => { if (mediaEl?.tagName !== 'VIDEO') return; const w = filmAt(); scrub.setAttribute('aria-valuetext', w); if (pre !== null) say(pre + w); };
  const tick = () => { if (!mediaEl || mediaEl.tagName !== 'VIDEO') return; const d = mediaEl.duration || 0; scrub.value = d ? Math.round(mediaEl.currentTime / d * 1000) : 0; timeEl.textContent = mediaEl.currentTime.toFixed(2) + ' / ' + d.toFixed(2) + ' s'; raf = requestAnimationFrame(tick); };
  const syncViewer = () => {
    if (!cur) return;
    const c = cur.c, off = viewOnly || !canWrite || behind.has(c.key), asks = !!c.approval && !off && !c.showWork && !cur.opt.startsWith('was:');
    // Finished work is approved, or sent back, where it is watched: the card's own two answers, marked as they stand.
    if (asks && lbAns.dataset.key !== c.key) { lbAns.dataset.key = c.key; lbAns.innerHTML = c.choices.map(x => '<button class="lb-btn" type="button" data-ans="' + esc(x.id) + '">' + gl('pick') + '<span>' + esc(x.label) + '</span></button>').join(''); }
    if (asks) $$('[data-ans]', lbAns).forEach(b => { const on = get(c.key).picks.includes(b.dataset.ans); b.setAttribute('aria-pressed', on); setGlyph($('.g', b), pickMark(c, on)); });
    const lost = !asks && lbAns.contains(document.activeElement); lbAns.hidden = !asks; if (lost) $('#lb-close').focus();
    if (c.showWork || cur.slid || cur.opt.startsWith('was:')) { lbPick.hidden = lbNote.hidden = true; syncMarking(); return; }       // before and after, or both pictures at once: there to look at
    const s = get(cur.id), on = s.picks.includes(cur.opt);
    lbPick.hidden = off || c.mode === 'none' || c.choices.length > 0; lbNote.hidden = off;
    lbPick.setAttribute('aria-pressed', on); lbPick.innerHTML = gl(pickMark(c, on)) + (on ? 'Picked' : 'Pick this');
    syncMarking();
  };
  // Full screen, the version sent back is a step after the new one, never an option: no Pick, note or Mark up.
  const withWas = c => (c.was ? { ...c, over: '', options: c.options.flatMap(o => [o, wasOf(c, o)].filter(Boolean)) } : c);
  // The two stills the slider lays over each other: a card's own two; else, or on the earlier one, the two versions. `over`
  // names those by their option, so that slider keeps a place and a switch of its own (pairKey).
  const pairAt = (c, opt) => {
    const os = c.options, now = os.filter(q => !q.was), mine = pairOf(now), at = os.find(q => q.id === opt), w = at && (at.was ? at : !mine && os.find(q => q.was === at.id));
    const two = w ? pairOf([{ ...w, label: w.says }, { ...now.find(q => q.id === w.was), label: 'Now' }]) : mine;
    if ('over' in c) c.over = w && two ? w.was : '';
    return two;
  };
  // ---------- mark-up on a still (drawn: the marks, where they live and where they go) ----------
  // Mark up is offered on a card's still the reviewer can answer; never on a film or on Work's pictures. Pressed, a
  // drag on the picture draws a mark, in the reviewer's colour, over the picture at any zoom (two fingers still zoom);
  // Undo mark takes the last back. It starts unpressed each time the viewer opens, so a swipe steps as before.
  const canMark = () => !!cur && !cur.opt.startsWith('was:') && !cur.c.showWork && mediaEl?.tagName === 'IMG' && !viewOnly && canWrite && !behind.has(cur.c.key);
  // While marking, the hint says where the marks will go: with the answer about to go, once the card is answered, or
  // (an answer already sent, or only cleared) only with a changed answer.
  const markHint = () => {
    const k = cur.c.key, g = goesAs(k), moved = movedOn();
    if (moved) return moved + ', so marks can’t be sent from this page now. They’re kept only until you reload.';
    const [where, end] = g && g !== 'withdrawn' ? ['Your marks go with this card’s answer when you send', ', and aren’t saved before.']
      : !kindOf(cur.c, get(k)) ? ['Your marks go with this card’s answer once you answer it and send', ', and aren’t saved before.']
      : ['This card has nothing new to send: your marks go only once its answer changes and you send', '. They aren’t saved.'];
    return marksOn(k, cur.opt).length ? where + '. They’re kept only until you reload or send.' : 'Draw on the picture. ' + where + end;
  };
  const syncMarking = () => {
    const ok = canMark(), had = document.activeElement; if (!ok) { marking = false; pen = null; }
    markBtn.hidden = !ok; markBtn.setAttribute('aria-pressed', marking); stage.classList.toggle('marking', marking);
    unmarkBtn.hidden = !ok || !marksOn(cur.c.key, cur.opt).length;
    lbHint.innerHTML = marking ? markHint() : cur.slid ? baHint() : ok && marksOn(cur.c.key, cur.opt).length ? (movedOn() ? markHint() : keptLine()) : hintHtml();
    // A button that goes while it has focus (stepping to a film, or to a still without marks) hands it on in the viewer.
    if ((had === markBtn || had === unmarkBtn) && had.hidden) (!markBtn.hidden ? markBtn : [lbNote, lbPick, playBtn].find(b => !b.hidden && b.getClientRects().length) || $('#lb-close')).focus();
  };
  const markPts = x => { const p = []; for (let i = 0; i < x.length; i += 2) p.push(x[i] + ',' + x[i + 1]); if (p.length === 1) p.push(p[0]); return p.join(' '); };
  const strokeSvg = x => '<g data-stroke><polyline class="halo" points="' + markPts(x) + '"/><polyline points="' + markPts(x) + '"/></g>';
  const renderMarks = () => {
    $$(':scope > svg.marks', frame).forEach(x => x.remove());
    if (!cur || cur.c.showWork || mediaEl?.tagName !== 'IMG') return;
    const sent = sentMarks(cur.c.options.find(o => o.id === cur.opt)); if (sent) { frame.insertAdjacentHTML('beforeend', sent); return fitSent(mediaEl); }      // the version sent back
    const xs = marksOn(cur.c.key, cur.opt);
    if (xs.length || pen) frame.insertAdjacentHTML('beforeend', '<svg class="marks" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false">' + xs.map(strokeSvg).join('') + (pen ? strokeSvg(pen.x) : '') + '</svg>');
    syncMarking();
  };
  // Where a pointer is on the picture, in whole thousandths of it (held to its edges); null off the picture.
  const markAt = (ev, inside) => {
    const r = mediaEl.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) return null;
    const fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height;
    if (inside && (fx < 0 || fx > 1 || fy < 0 || fy > 1)) return null;
    return [Math.round(Math.min(1, Math.max(0, fx)) * 1000), Math.round(Math.min(1, Math.max(0, fy)) * 1000)];
  };
  // A mark takes a point each time it moves 0.4% of the picture, and keeps at most MARK_POINTS, its ends among them.
  const thin = x => {
    const n = x.length / 2; if (n <= MARK_POINTS) return x;
    const out = []; for (let i = 0; i < MARK_POINTS; i++) { const j = Math.round(i * (n - 1) / (MARK_POINTS - 1)); out.push(x[2 * j], x[2 * j + 1]); }
    return out;
  };
  const endMark = () => {
    if (!pen || !cur) { pen = null; return; }
    const key = cur.c.key, m = drawn.get(key) || drawn.set(key, new Map()).get(key), xs = m.get(cur.opt) || [];
    m.set(cur.opt, [...xs, thin(pen.x)]); pen = null; renderMarks();
    if (offline() || reloadAsk) renderBar();
    say(plural(xs.length + 1, 'mark') + ' on this picture.' + (xs.length ? '' : ' ' + keptLine()));
  };
  markBtn.addEventListener('click', () => {
    if (!canMark()) return;
    if (!marking && marksOn(cur.c.key, cur.opt).length >= MARK_STROKES) return say('This picture has all the marks it takes (' + MARK_STROKES + '). Undo mark to draw another.');
    marking = !marking; pen = null; syncMarking();
    say(marking ? 'Mark up on. Draw on the picture.' : 'Mark up off.');
  });
  unmarkBtn.addEventListener('click', () => {
    if (!cur) return; const m = drawn.get(cur.c.key), xs = m && m.get(cur.opt); if (!xs || !xs.length) return;
    m.set(cur.opt, xs.slice(0, -1)); renderMarks();
    if (offline() || reloadAsk) renderBar();
    say(xs.length > 1 ? plural(xs.length - 1, 'mark') + ' left on this picture.' : 'No marks left on this picture.');
  });
  const media = c => c.options.filter(o => o.type !== 'text');
  // Flipping between options keeps what is being compared: the zoom and the spot of the picture (as a share of it, since
  // two of one shape can stand at two sizes), a film's moment, its speed, and playing or paused. It starts afresh from a
  // still to a film, and the place does when the shapes differ. The one shown stays, with its name, until the next is ready.
  const sameShape = (a, b) => num(a.w) > 0 && num(a.h) > 0 && num(b.w) > 0 && num(b.h) > 0 && Math.abs(a.w * b.h / (a.h * b.w) - 1) <= 0.01;
  const placeNow = () => ({ s: z.s, x: z.x / ((mediaEl.offsetWidth || 1) * z.s), y: z.y / ((mediaEl.offsetHeight || 1) * z.s) });
  const placeAt = k => { if (!k || !mediaEl) return; z = { s: k.s, x: k.x * mediaEl.offsetWidth * k.s, y: k.y * mediaEl.offsetHeight * k.s }; clampPan(); apply(); };
  let due = null, cutShort = null;     // the option being made ready; a film stopped at its own end, and the moment it was asked for
  // A film put up before it loaded: the moment it is to stand at (k), and its Loading line. The line under the name says
  // that, or that the next one is loading, or else where this one stands (atLine).
  let early = null, atLine = '';
  const sayLine = () => { const says = due?.says || (early?.v === mediaEl && early.says); lbCount.innerHTML = says ? esc(says) : atLine; };
  const momentNow = () => {
    const v = mediaEl; if (early?.v === v && early.k) return { ...early.k, playing: !v.paused, rate: v.playbackRate, held: held === v };
    const was = cutShort?.v === v && v.paused && v.currentTime >= v.duration - 0.05 ? cutShort : null;
    if (v.ended && !was) return { t: 0, playing: true, rate: v.playbackRate, held: held === v };      // it played through: the next plays from its start
    return { t: was ? was.t : v.currentTime, playing: was ? was.playing : !v.paused, rate: v.playbackRate, held: held === v };
  };
  // A film shorter than the moment stands at its own end; the moment is kept for the step after it.
  const toMoment = (v, k) => {
    const end = Math.max(0, v.duration - 0.03), past = k.t > v.duration + 0.02; v.currentTime = Math.min(end, k.t);      // a hair before it: at the very end a film would count as finished
    if (past) cutShort = { v, t: k.t, playing: k.playing };
    return !past;
  };
  const loadingLine = o => 'Loading ' + (o.label || (o.type === 'video' ? 'the film' : 'the picture')) + '…';
  // What show() does with an element made ready: its place or its moment, and its word if it couldn't load.
  const settleIn = keep => {
    placeAt(keep.place); const el = keep.el, k = keep.film;
    if (el.tagName === 'IMG') return el.naturalWidth ? mediaReady(el) : mediaFailed(el);
    if (el.error) return mediaFailed(el);
    const late = el.readyState < 2;
    const run = () => {
      if (el !== mediaEl) return; if (late) early.k = null;
      placeAt(keep.place); const on = (keep.at || toMoment(el, k)) && cutShort?.v !== el;
      if (late && !on) el.pause(); else if (!late && on && k.playing) el.play().catch(() => {}); else if (el.paused) sayWhere(null);
    };
    held = k.held ? el : null; el.playbackRate = k.rate;
    if (late) {        // told to play at once: some phones load no film until then
      early = { v: el, k, says: loadingLine(media(cur.c).find(o => o.id === cur.opt)) }; sayLine(); if (k.playing) el.play().catch(() => {});
      for (const e of ['loadeddata', 'seeked', 'playing', 'error']) el.addEventListener(e, () => { if (early?.v === el && early.says) { early.says = ''; sayLine(); } }, { once: true });
    }
    if (el.readyState < 1) return el.addEventListener('loadedmetadata', run, { once: true });
    mediaReady(el); run();
  };
  const turnTo = (o, then, place) => {
    const list = media(cur.c), from = list.find(q => q.id === cur.opt), film = o.type === 'video' && from.type === 'video', keeps = o.type === from.type && sameShape(from, o);
    const swap = keep => { cur.opt = o.id; cur.slid = false; show(keep); then?.(); };
    if (due) { clearTimeout(due.slow); due = null; sayLine(); }
    if (o.id === cur.opt && !cur.slid) return then?.();      // stepped back before the next was ready
    if (!film && !keeps) return swap();
    const el = document.createElement(film ? 'video' : 'img'), me = due = { opt: o.id }, keep = { el };
    me.slow = setTimeout(() => { if (due !== me) return; me.says = loadingLine(o); sayLine(); say(me.says); }, 400);
    const ready = () => {
      if (due !== me || !cur) return; if (pen) { me.go = ready; return; }      // a mark being drawn is finished first, on the picture it is for
      keep.place = place || (keeps ? placeNow() : null); if (film) keep.film = keep.film || momentNow(); swap(keep);
    };
    if (!film) { el.alt = shownIn(o); el.draggable = false; el.src = o.src; el.decode().then(ready, ready); return; }
    // Its first picture is that very moment, so it is found before the film is put up. Some phones load no film that isn't
    // on the page: after a second and a half its own still goes up, and it finds its moment there.
    Object.assign(el, { muted: true, playsInline: true, preload: 'auto' }); el.setAttribute('aria-label', shownIn(o));
    el.addEventListener('loadeddata', () => { if (due !== me) return; keep.film = momentNow(); keep.at = toMoment(el, keep.film); el.addEventListener('seeked', ready, { once: true }); }, { once: true });
    el.addEventListener('error', ready, { once: true });
    // (The still lies behind it, at the film's shape: Safari drops a poster once told to play or seek, and has no shape yet.)
    setTimeout(() => {
      if (due !== me || el.readyState > 1) return ready();
      const i = new Image(); i.src = o.poster; el.style.background = 'url("' + o.poster + '") center/100% 100%';
      if (num(o.w) > 0 && num(o.h) > 0) { el.style.aspectRatio = o.w + '/' + o.h; el.style.width = 'min(' + o.w + 'px,100cqw - 32px,(100cqh - 16px) * ' + (o.w / o.h).toFixed(4) + ')'; }
      i.decode().then(ready, ready);
    }, 1500);
    el.src = o.src; el.load();
  };
  const show = keep => {
    clearTimeout(due?.slow); due = null;
    const c = cur.c, list = media(c), i = list.findIndex(o => o.id === cur.opt), o = list[i];
    const two = pairAt(c, cur.opt), both = cur.slid ? two : null;
    lbCmp.hidden = !two; $$('[data-ba]', lbCmp).forEach(b => b.setAttribute('aria-pressed', (b.dataset.ba === '1') === !!both));
    z = { s: 1, x: 0, y: 0 }; apply();
    if (keep) frame.replaceChildren(keep.el); else frame.innerHTML = both ? slideHtml(pairKey(c), both) : o.type === 'video'
      ? '<video src="' + esc(o.src) + '" poster="' + esc(o.poster) + '" playsinline muted aria-label="' + esc(shownIn(o)) + '"></video>'
      : '<img src="' + esc(o.src) + '" alt="' + esc(shownIn(o)) + '" draggable="false">';
    mediaEl = frame.firstElementChild; held = null;
    mediaClear(frame); frame.removeAttribute('data-ready'); frame.dataset.kind = o.type === 'video' ? 'film' : 'picture'; frame.dataset.what = both ? '' : o.label || '';
    if (both) watchBa(frame);
    lbTitle.textContent = both ? bothNames(both) : (o.label || c.title);
    atLine = esc(c.title) + (list.length > 1 && !both ? ' · ' + tied((i + 1) + ' of ' + list.length) : ''); sayLine();
    $('.lb-nav.prev', lb).hidden = $('.lb-nav.next', lb).hidden = list.length < 2 || !!both;
    lbVid.hidden = o.type !== 'video'; $('.lb-rates', lb).hidden = o.type !== 'video';
    cancelAnimationFrame(raf); if (o.type === 'video') raf = requestAnimationFrame(tick);
    $$('#viewer [data-rate]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.rate === (keep?.film?.rate || 1)));
    if (o.type === 'video') {
      const v = mediaEl; v.playbackRate = 1;
      const upd = () => { if (v !== mediaEl) return; playBtn.innerHTML = v.paused ? ICON.play : ICON.pause; playBtn.setAttribute('aria-label', v.paused ? 'Play' : 'Pause'); playBtn.title = v.paused ? 'Play' : 'Pause'; };
      v.addEventListener('play', upd); v.addEventListener('pause', upd); upd();
      v.addEventListener('pause', () => { if (v === mediaEl) sayWhere('Paused at '); });
      v.addEventListener('play', () => { if (v === mediaEl) scrub.setAttribute('aria-valuetext', 'Playing, ' + secs(v.duration || 0) + ' long'); });
      for (const e of ['loadedmetadata', 'seeked']) v.addEventListener(e, () => { if (v === mediaEl && v.paused) sayWhere(null); });
      if (!keep) { if (reduce.matches) held = v; else v.play().catch(() => {}); }
    }
    if (keep) settleIn(keep);
    pen = null; syncViewer();
    if (keep) placeAt(keep.place);      // the buttons under the picture have changed its size: the spot again, in the room it now has
    renderMarks();
  };
  // A film in the viewer plays as it opens, unless Reduce Motion is on, and follows the setting as it changes: turned
  // on, a playing film stops; turned off, a film the setting stopped or kept from starting plays, unless the reviewer
  // has played, paused, stepped or scrubbed it since.
  reduce.addEventListener('change', () => {
    if (mediaEl?.tagName !== 'VIDEO') return;
    if (reduce.matches) { if (!mediaEl.paused) { held = mediaEl; mediaEl.pause(); } }
    else if (held === mediaEl) { held = null; mediaEl.play().catch(() => {}); }
  });
  // A step says where it landed: what shows now and its place ("Fades and rises, 2 of 3"), from inside the dialog.
  const step = d => {
    const list = media(cur.c), n = list.length; if (n < 2) return;
    const j = (list.findIndex(o => o.id === (due?.opt || cur.opt)) + d + n) % n;
    turnTo(list[j], () => say((list[j].label || cur.c.title) + ', ' + (j + 1) + ' of ' + n + (list[j].alt ? '. ' + list[j].alt : '') + (list[j].drew || '')));
  };
  // While the viewer is open it is the page (a modal dialog), so what the page says goes inside it: both status lines
  // (the page's and the send bar's), and the toast with its Undo, just above the viewer's controls, where it is seen,
  // heard and reached with Tab. All go back when it closes: one toast and one queue either way. Moving a node starts
  // its animations again, so Undo's ring is set back to where it had drained.
  const lbBottom = $('.lb-bottom', lb), barSayEl = $('#barsay');
  // The page behind an open viewer is inert: out of reach of a finger, the keyboard and a screen reader.
  let behindViewer = [];
  const outlets = into => {
    if (!into) { behindViewer.forEach(e => { e.inert = false; }); behindViewer = []; }
    if (into) { lb.append(barSayEl, sayEl); lbBottom.prepend(toastEl); } else lb.before(barSayEl, sayEl, toastEl);
    toastEl.style.setProperty('--d', (ringAt - Date.now()) + 'ms');
    if (into) { behindViewer = [...document.body.children].filter(e => e !== lb && !e.inert && !e.matches('script')); behindViewer.forEach(e => { e.inert = true; }); }
  };
  // A toast's button goes as it is pressed, and nothing behind the viewer can take the focus it had: Close does.
  toastEl.addEventListener('click', ev => { if (cur && ev.target.closest('.toast-act') && (!lb.contains(document.activeElement) || toastEl.contains(document.activeElement))) $('#lb-close').focus(); });
  // Back closes it, as it would a page: opening adds a step to the browser's history at the same address, and closing any
  // other way takes that step back out. A step left with nothing open (a reload, Forward) is passed over. The page's place
  // is held by hand while the step goes, or the browser would scroll back over a jump to a note. A frame may refuse all of it.
  let leaving = 0;                     // a timer, while the browser is on its way back off the step
  const steps = () => window.history;
  const onStep = () => { try { return steps().state?.viewer === true; } catch (e) { return false; } };
  const scrolling = how => { try { steps().scrollRestoration = how; } catch (e) {} };
  const addStep = () => { if (leaving || onStep()) return; scrolling('manual'); try { steps().pushState({ viewer: true }, ''); } catch (e) {} scrolling('auto'); };
  const dropStep = () => { if (leaving || !onStep()) return; leaving = setTimeout(() => { leaving = 0; }, 1000); try { steps().back(); } catch (e) {} };
  addEventListener('popstate', () => {
    const left = leaving; clearTimeout(leaving); leaving = 0;
    if (onStep()) { if (!cur) dropStep(); return; }
    scrolling('auto');
    if (cur) left ? addStep() : closeViewer(false);      // left, and opened again meanwhile: it gets a step of its own
  });
  if (onStep()) addEventListener('load', () => { if (!cur) dropStep(); });
  // It opens a card's media by the card's key, or what a piece of work shows (c, from showOf), held as it was when opened.
  // Opened from the slider's Full screen, it opens on the slider; else as the viewer was last left for that pair.
  const openViewer = (id, opt, from, c = itemsById.get(id), slider = false) => {
    if (!c) return; c = withWas(c);
    cur = { id, opt, c, slid: !!pairAt(c, opt) && (slider || !!viewerSlid.get(pairKey(c))) }; opener = from; marking = false; pen = null;
    $$('.view video').forEach(v => v.pause());
    outlets(true); lb.hidden = false; requestAnimationFrame(() => lb.classList.add('on'));
    document.documentElement.style.overflow = 'hidden';
    show(); $('#lb-close').focus(); addStep();
  };
  const closeViewer = (back = true) => {
    if (!cur) return; if (back) dropStep();
    // A Work row may have been drawn again meanwhile: focus goes to the picture last shown, found afresh.
    const row = cur.c.showWork && '#view-work .w[data-id="' + CSS.escape(cur.c.showWork) + '"] ';     // on the slider its pictures are away: Full screen stands for them
    if (row) opener = $(row + '[data-act="ba-full"]') || $(row + '[data-act="open-work"][data-opt="' + cur.opt + '"]') || opener;
    cancelAnimationFrame(raf); lb.classList.remove('on'); lb.hidden = true; frame.innerHTML = ''; mediaEl = null; cur = null; marking = false; pen = null; stage.classList.remove('marking'); outlets(false);
    document.documentElement.style.overflow = '';
    opener?.focus({ preventScroll: true });
  };
  $('#lb-close').addEventListener('click', () => closeViewer());
  // Focus never goes behind the open viewer, whatever moves it there (Undo's return to its card, a card drawn again):
  // it goes back to where it was in the viewer, or to Close when that was the toast, which is going, or is gone.
  let lbFocus = null;
  document.addEventListener('focusin', ev => {
    if (!cur) return;
    if (lb.contains(ev.target)) { lbFocus = ev.target; return; }
    if (lbFocus && lb.contains(lbFocus) && !toastEl.contains(lbFocus)) lbFocus.focus();
    if (!lb.contains(document.activeElement)) $('#lb-close').focus();
  });
  $$('[data-ba]', lbCmp).forEach(b => b.addEventListener('click', () => {
    if (!cur) return; const on = b.dataset.ba === '1'; viewerSlid.set(pairKey(cur.c), on); if (on === cur.slid && !due) return;
    // The slider starts whole. One picture after it stands where the slider was zoomed to, or else where it was left.
    if (on) { cur.left = z.s > 1.01 ? placeNow() : null; cur.slid = true; show(); }
    else turnTo(media(cur.c).find(o => o.id === cur.opt), null, z.s > 1.01 ? null : cur.left);
  }));
  $('.lb-nav.prev', lb).addEventListener('click', () => step(-1));
  $('.lb-nav.next', lb).addEventListener('click', () => step(1));
  lbPick.addEventListener('click', ev => cur && ev.detail < 2 && pick(cur.id, cur.opt));
  lbAns.addEventListener('click', ev => { const b = ev.target.closest('[data-ans]'); if (cur && b && ev.detail < 2) pick(cur.id, b.dataset.ans); });
  lbNote.addEventListener('click', () => {
    if (!cur || viewOnly) return; const { id, opt } = cur;
    if (!ready) { closeViewer(); toast('One moment: your saved answers are still loading.'); return; }
    // On a film, the note starts with the moment it stopped at, so Claude can step to that exact frame. The moment
    // alone is no note: it counts once words follow it.
    if (mediaEl?.tagName === 'VIDEO') mediaEl.pause();
    const stamp = mediaEl?.tagName === 'VIDEO' && mediaEl.duration ? 'At ' + mediaEl.currentTime.toFixed(2) + ' s of ' + mediaEl.duration.toFixed(2) + ' s: ' : '';
    closeViewer();
    const t = document.querySelector('.tile[data-item="' + CSS.escape(id) + '"][data-opt="' + CSS.escape(opt) + '"]');
    if (!t) return; const tg = $('[data-act="note-toggle"]', t), own_ = !tg.hidden, box = own_ ? $('.tile-note', t) : $('.dec-body > .note', t.closest('.dec'));
    if (own_) { box.hidden = false; tg.setAttribute('aria-expanded', 'true'); } else { box.dataset.open = ''; box.hidden = false; }
    const ta = $('textarea', box);
    if (stamp) {
      ta.value = (ta.value.trim() ? ta.value.replace(/\s*$/, '\n') : '') + stamp;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }
    grow(ta); (own_ ? t : box).scrollIntoView({ block: 'center', behavior: reduce.matches ? 'auto' : 'smooth' }); ta.focus({ preventScroll: true });
  });
  playBtn.addEventListener('click', () => {
    held = null; const v = mediaEl; if (v?.tagName !== 'VIDEO') return;
    if (!v.paused) return v.pause();
    if (v.duration - v.currentTime < 0.05) v.currentTime = 0;      // standing on its last frame, Play starts it over
    v.play().catch(e => { if (e?.name !== 'AbortError' && v === mediaEl) toast('Couldn’t play this film. Press Play to try again.'); });
  });
  scrub.addEventListener('input', () => { held = null; if (mediaEl?.tagName === 'VIDEO' && mediaEl.duration) { mediaEl.pause(); mediaEl.currentTime = scrub.value / 1000 * mediaEl.duration; sayWhere(null); } });
  lb.addEventListener('click', ev => {
    const st = ev.target.closest('[data-step]'); if (st) return frameStep(+st.dataset.step);
    const b = ev.target.closest('[data-rate]'); if (!b || mediaEl?.tagName !== 'VIDEO') return; mediaEl.playbackRate = +b.dataset.rate; $$('#viewer [data-rate]').forEach(x => x.setAttribute('aria-pressed', x === b));
  });
  const frameStep = d => {
    if (mediaEl?.tagName !== 'VIDEO') return;
    const o = cur && cur.c.options.find(x => x.id === cur.opt), fps = num(o?.fps) || 30;
    held = null; mediaEl.pause(); mediaEl.currentTime = Math.max(0, Math.min(mediaEl.duration || 0, mediaEl.currentTime + d / fps));
    sayWhere();
  };
  document.addEventListener('keydown', ev => {
    if (!cur) return;
    const k = ev.key;
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && ev.target === scrub) return;   // the scrubber seeks with its own arrows
    if (cur.slid && (k === 'ArrowLeft' || k === 'ArrowRight')) {     // both are up: nothing to step to, the arrows move the line
      if (!ev.target.matches('.ba-range')) { ev.preventDefault(); setCut(pairKey(cur.c), cutOf(pairKey(cur.c)) + (k === 'ArrowLeft' ? 1 : -1)); }
      return;
    }
    // Zoomed in, Shift and an arrow move the picture (up and down also alone); left and right alone still compare.
    if (z.s > 1.01 && /^Arrow/.test(k) && ev.target !== scrub && (ev.shiftKey || k === 'ArrowUp' || k === 'ArrowDown')) { ev.preventDefault(); z.x += k === 'ArrowLeft' ? 80 : k === 'ArrowRight' ? -80 : 0; z.y += k === 'ArrowUp' ? 80 : k === 'ArrowDown' ? -80 : 0; clampPan(); apply(); return; }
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
      const f = [...lb.querySelectorAll('button:not([hidden]):not([disabled]),input:not([hidden])')].filter(el => el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden');
      if (!f.length) return; const i = f.indexOf(document.activeElement);
      if (ev.shiftKey && i <= 0) { ev.preventDefault(); f[f.length - 1].focus(); } else if (!ev.shiftKey && i === f.length - 1) { ev.preventDefault(); f[0].focus(); }
    }
  });
  stage.addEventListener('wheel', ev => { if (!cur) return; ev.preventDefault(); zoomAt(z.s * Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.012 : 0.004)), ev.clientX, ev.clientY); }, { passive: false });
  let lastType = 'mouse';
  stage.addEventListener('dblclick', ev => { if (lastType !== 'touch' && !marking) zoomAt(z.s > 1.01 ? 1 : 2.5, ev.clientX, ev.clientY); });
  // Two fingers zoom about the point between them and carry the picture as they move: the spot under the fingers at
  // the start stays under them (worked out from where the pinch began, so nothing drifts). Lifting one finger, the
  // other carries on moving the zoomed picture.
  const ptrs = new Map(); let pinch = null, drag = null, swipe = null, slide = null, lastTap = null;
  // A finger's two quick taps in one place zoom there, and back.
  const tapped = ev => {
    const now = performance.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 30) { zoomAt(z.s > 1.01 ? 1 : 2.5, ev.clientX, ev.clientY); lastTap = null; }
    else lastTap = { t: now, x: ev.clientX, y: ev.clientY };
  };
  const mid = (a, b) => { const r = stage.getBoundingClientRect(); return { x: (a.x + b.x) / 2 - (r.left + r.width / 2), y: (a.y + b.y) / 2 - (r.top + r.height / 2) }; };
  stage.addEventListener('pointerdown', ev => {
    lastType = ev.pointerType;
    if (ev.target.closest('button')) return;      // the arrows and Try again keep their own press (capture would take it)
    stage.setPointerCapture(ev.pointerId); ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    // A second finger while marking zooms instead: the mark it interrupted is not kept.
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: z.s, x: z.x, y: z.y, m: mid(a, b) }; drag = swipe = slide = null; if (pen) { pen = null; renderMarks(); } }
    // On the slider a drag moves the line; zoomed in, a drag pans and the line is moved by its handle.
    else if (cur.slid && ptrs.size === 1 && (z.s <= 1.01 || ev.target.closest('.ba-line'))) {
      slide = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, on: ev.pointerType === 'mouse' };
      if (slide.on) { ev.preventDefault(); cutAt(mediaEl, ev.clientX); $('.ba-range', frame).focus({ preventScroll: true }); }
    }
    else if (marking && ptrs.size === 1) {
      const at = markAt(ev, true);
      if (at && marksOn(cur.c.key, cur.opt).length >= MARK_STROKES) say('This picture has all the marks it takes (' + MARK_STROKES + '). Undo mark to draw another.');
      else if (at) { pen = { id: ev.pointerId, x: at }; renderMarks(); }
    }
    else if (z.s > 1.01) { drag = { x: ev.clientX - z.x, y: ev.clientY - z.y, from: { x: ev.clientX, y: ev.clientY, t: performance.now() } }; stage.classList.add('dragging'); }
    else swipe = { x: ev.clientX, y: ev.clientY, t: performance.now() };
  });
  stage.addEventListener('pointermove', ev => {
    if (!ptrs.has(ev.pointerId)) return; ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pinch && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], m = mid(a, b), s = Math.min(5, Math.max(1, pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d));
      z = s === 1 ? { s, x: 0, y: 0 } : { s, x: m.x - s * (pinch.m.x - pinch.x) / pinch.s, y: m.y - s * (pinch.m.y - pinch.y) / pinch.s };
      clampPan(); apply();
    }
    else if (pen && pen.id === ev.pointerId) {
      const at = markAt(ev, false), n = pen.x.length;
      if (at && (Math.abs(at[0] - pen.x[n - 2]) >= 4 || Math.abs(at[1] - pen.x[n - 1]) >= 4)) { pen.x.push(...at); const g = $('svg.marks [data-stroke]:last-child', frame); if (g) $$('polyline', g).forEach(l => l.setAttribute('points', markPts(pen.x))); }
    }
    else if (slide && slide.id === ev.pointerId) { if (!slide.on && Math.abs(ev.clientX - slide.x) < 6) return; slide.on = true; cutAt(mediaEl, ev.clientX); }
    else if (drag) { z.x = ev.clientX - drag.x; z.y = ev.clientY - drag.y; clampPan(); apply(); }
  });
  const up = ev => {
    if (!ptrs.has(ev.pointerId)) return; ptrs.delete(ev.pointerId);
    if (pen && pen.id === ev.pointerId) { if (ev.type === 'pointercancel') { pen = null; renderMarks(); } else endMark(); }
    if (!pen) due?.go?.();
    if (swipe && ptrs.size === 0) {
      const dx = ev.clientX - swipe.x, dy = ev.clientY - swipe.y, dt = performance.now() - swipe.t;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 600) step(dx < 0 ? 1 : -1);
      else if (ev.pointerType === 'touch' && Math.hypot(dx, dy) < 10 && dt < 250) tapped(ev);
    }
    // Zoomed in, a finger that didn't move was a tap, not a drag: two of them show the whole picture again.
    if (drag?.from && !ptrs.size && ev.type === 'pointerup' && ev.pointerType === 'touch' && Math.hypot(ev.clientX - drag.from.x, ev.clientY - drag.from.y) < 10 && performance.now() - drag.from.t < 250) tapped(ev);
    if (slide && slide.id === ev.pointerId) {
      if (!slide.on && ev.type === 'pointerup' && Math.hypot(ev.clientX - slide.x, ev.clientY - slide.y) < 10) { cutAt(mediaEl, ev.clientX); if (ev.pointerType === 'touch') tapped(ev); }
      slide = null;
    }
    if (pinch && ptrs.size === 1 && z.s > 1.01) { const [p] = [...ptrs.values()]; drag = { x: p.x - z.x, y: p.y - z.y }; stage.classList.add('dragging'); }
    if (ptrs.size < 2) pinch = null; if (!ptrs.size) { drag = null; swipe = null; stage.classList.remove('dragging'); }
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  // A phone's own back swipe starts at the screen's edge, and Back closes the picture: while marking up or zoomed in, a
  // finger there is drawing or moving the picture, so that swipe is stopped before it begins. Any other time it closes it.
  const EDGE = 24;
  stage.addEventListener('touchstart', ev => {
    const x = ev.changedTouches[0].clientX;
    if (cur && (marking || z.s > 1.01) && (x < EDGE || x > innerWidth - EDGE) && !ev.target.closest('button')) ev.preventDefault();
  }, { passive: false });

  // ---------- numbers: levels against the usual, or a budget ----------
  // A figure is Above usual past 1.3 times the usual (the median of three earlier rounds or more), and Far above usual past twice
  // it; with a budget set, Near budget past 80% of it and Over budget past it. Colour always comes with words. A figure
  // nobody recorded is null, and never counts as 0; a real 0 is a figure like any other.
  const median = xs => { const v = xs.filter(x => x !== null && x >= 0).sort((a, b) => a - b); if (v.length < 3) return 0; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const level = (val, usual, budget) => {
    if (!(val > 0)) return null;
    if (budget > 0) { const r = val / budget; return r > 1 + 1e-9 ? ['very', 'Over budget'] : r >= 0.8 - 1e-9 ? ['high', 'Near budget'] : null; }
    if (!usual) return null;
    const r = val / usual; return r > 2 ? ['very', 'Far above usual'] : r > 1.3 ? ['high', 'Above usual'] : null;
  };
  // The effort a model ran at: a small meter beside its word, a step per level; Max and Ultra have a colour of their own.
  const EFF = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' }, EFF_KEYS = Object.keys(EFF);
  const effMeter = e => '<span class="eff" data-e="' + e + '" aria-hidden="true">' + EFF_KEYS.map((k, i) => '<i' + (i <= EFF_KEYS.indexOf(e) ? ' class="on"' : '') + '></i>').join('') + '</span>';
  const effHtml = (es, tail) => '<span class="effs">' + es.map((e, i) => '<span class="ef">' + effMeter(e) + esc(i ? EFF[e].toLowerCase() : EFF[e]) + '</span>').join(' <span class="ef-and">and</span> ') + (tail === undefined ? ' effort' : '<span class="vh"> effort</span>' + tail) + '</span>';
  const lvHtml = lv => (lv ? '<span class="lv" data-l="' + lv[0] + '">' + ICON.up + esc(lv[1]) + '</span>' : '');

  // ---------- work: who is on what, where it stands, and what it took ----------
  const STATUS = { stuck: 'Stuck', waiting: 'Needs you', given: 'You answered', working: 'In progress', review: 'Being checked', done: 'Done', dropped: 'Dropped', queued: 'Up next' };
  const GROUPS = ['waiting', 'stuck', 'given', 'working', 'review'];
  // Each status is said on a label tinted by what it means, as the header's chips are (the owner, 17 Dec).
  const GROUP_TONE = { waiting: 'warn', stuck: 'bad', given: 'neutral', working: 'neutral', review: 'neutral', done: 'good', dropped: 'neutral', queued: 'neutral' };
  const KIND = { main: 'Main session', session: 'Separate session', subagent: 'Helper agent', person: 'Person' };
  // A mark for each agent, so two can be told apart at a glance without words on the row: a 3 by 3 pattern, mirrored left to
  // right, never fewer than five squares, from the agent's name (ported from Affect UI's agent avatar, MIT, its notice in the
  // README). No two agents of one record share a pattern while there are any left, and they take the three colours in turn,
  // by who started first, so a new agent changes no one's. None where there is only one agent, or none is named.
  const agentOf = w => (!w || typeof w !== 'object' ? '' : w.kind === 'main' ? 'main' : typeof w.name === 'string' ? w.name.trim() : '');
  const agentMarks = items => {
    const since = new Map(), used = new Set(), out = new Map();
    for (const x of items) { const a = agentOf(x.who), t = when(x.started) ?? Infinity; if (a) since.set(a, Math.min(since.get(a) ?? Infinity, t)); }
    if (since.size < 2) return out;
    for (const [a] of [...since].sort(([a, s], [b, t]) => (s === t ? (a < b ? -1 : 1) : s - t))) {
      let h = 0, d = ''; for (const ch of a) h = (h * 31 + ch.codePointAt(0)) >>> 0;
      for (let k = 0; k < 400; k++) {
        const bits = (h >> (k % 26)) & 63, cells = [0, 1, 2].flatMap(r => { const e = (bits >> (r * 2)) & 1; return [e, (bits >> (r * 2 + 1)) & 1, e]; });
        if (cells.filter(Boolean).length >= 5) { d = cells.map((on, i) => (on ? 'M' + (i % 3 * 5 + .5) + ' ' + (Math.floor(i / 3) * 5 + .5) + 'h3v3h-3z' : '')).join(''); if (!used.has(d)) break; }
        h = (Math.imul(h, 1103515245) + 12345) >>> 0;
      }
      used.add(d); out.set(a, { d, c: out.size % 3 });
    }
    return out;
  };
  const whoMark = (x, ref) => {
    const m = ref.marks.get(agentOf(x.who)); if (!m) return '';
    const name = esc([KIND[x.who.kind] || 'Agent', x.who.name === KIND[x.who.kind] ? '' : x.who.name].filter(Boolean).join(' '));
    return '<span class="who" data-c="' + m.c + '" role="img" aria-label="' + name + '" title="' + name + '"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="' + m.d + '"/></svg></span>';
  };
  const KIND_ICON = { main: 'terminal', session: 'window', subagent: 'bot', person: 'user' };
  const DAY = 864e5, WEEK = 7 * DAY, FOLDED_SHOWN = 8;
  // Finished or dropped, and not opened: one row (workRow; the owner, round 13). One a card on Review belongs to stays open,
  // and so does the piece whose helper it belongs to, since a helper is drawn inside it.
  const carded = id => DATA.cards.some(c => c.work === id && c.mode !== 'none');
  const foldsUp = x => (x.status === 'done' || x.status === 'dropped') && !openWork.has(x.id) && !carded(x.id) && !workItems().some(k => k.parent === x.id && carded(k.id));
  let progressRec = DATA.progress || { work: [], rounds: [] }, progressLive = false;
  const builtRec = progressRec;      // Claude's record as this page was built with it
  const workItems = () => (progressRec.work || []).filter(x => x && typeof x === 'object' && x.id);
  // Work agreed to and not started (Up next): a list apart, so no count, filter, round or "what changed" takes it in, in
  // the order Claude gave it.
  const upNext = () => (Array.isArray(progressRec.upNext) ? progressRec.upNext : []).filter(x => x && typeof x === 'object' && x.id && x.title).map(x => ({ id: x.id, title: x.title, after: x.after, status: 'queued' }));
  const findWork = id => workItems().find(x => x.id === id) || upNext().find(x => x.id === id);
  const NEXT_SHOWN = 3;
  let nextOpen = false;
  // How many there are in all, where the record holds only the latest (an older record doesn't say: then what it holds).
  const totalOf = (k, shown) => Math.max(shown, num(progressRec.totals && progressRec.totals[k]) || 0);
  const gitLink = (text, url) => (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(text) + ICON.out + '</a>' : esc(text));
  // A chip: an icon and a few words; its icon tinted by what they mean (good, warn, bad, info, merged), or plain.
  const chip = (icon, html, tone, cls) => '<span class="chip' + (cls ? ' ' + cls : '') + '"' + (tone ? ' data-tone="' + tone + '"' : '') + '>' + icon + '<span>' + html + '</span></span>';
  // Where a piece of work lives, in a few plain words: merged, waiting to merge (its pull request's number and link), on
  // GitHub, only on this computer. All of it in grey: none of it asks the reviewer for anything.
  // The same place in words (the hand-off says it): its icon, words, tone, and the pull request it names, with its link.
  const placeFact = g => {
    if (!g || !(g.branch || g.worktree)) return null;
    const host = g.host || 'the server', pr = g.pr && num(g.pr.number) ? g.pr : null, url = pr ? https(pr.url) : '';
    if ((pr && pr.state === 'MERGED') || g.merged === true) return { icon: 'merge', text: 'Merged into ' + (g.base || 'main'), tone: '', pr, url };
    if (pr && pr.state === 'OPEN') return { icon: 'pr', text: 'Waiting to merge', tone: '', pr, url };
    if (g.folder === 'gone') return { icon: 'x', text: 'Its folder is gone', tone: '' };
    if (g.exists === false) return { icon: 'branch', text: 'Branch not found', tone: '' };
    if (!g.pushed && (num(g.ahead) || num(g.dirty))) return { icon: 'laptop', text: 'Only on this computer', tone: '' };
    if (g.pushed) return { icon: 'cloud', text: 'On ' + host + (num(g.dirty) ? ', with changes only on this computer' : ''), tone: '' };
    if (g.newCommits === 0) return { icon: 'dashed', text: 'No changes yet', tone: '' };
    return null;
  };
  // Everything git says about it, for Details: uncommitted changes, commits only here, the pull request, how far behind.
  const gitFacts = g => {
    if (!g || !(g.branch || g.worktree)) return [];
    const host = g.host || 'the server', base = g.base || 'main', out = [];
    const pr = g.pr && num(g.pr.number) ? g.pr : null, prUrl = pr ? https(pr.url) : '';
    const merged = (pr && pr.state === 'MERGED') || g.merged === true;
    if (g.folder === 'gone') out.push(['', esc('Its folder is gone')]);
    if (g.exists === false && !merged) out.push(['', esc('Branch not found')]);
    if (num(g.dirty)) out.push(['', esc(plural(g.dirty, 'change') + ' not committed yet')]);
    if (merged) out.push(['', gitLink('Merged into ' + base + (pr ? ' (PR #' + pr.number + ')' : ''), prUrl)]);
    else if (pr && pr.state === 'OPEN') out.push(['', gitLink('Waiting to merge (PR #' + pr.number + ')', prUrl)]);
    else if (pr && pr.state === 'CLOSED') out.push(['bad', gitLink('PR #' + pr.number + ' closed without merging', prUrl)]);
    if (!merged && g.exists !== false) {
      if (num(g.ahead) && !g.pushed) out.push(['', esc(plural(g.ahead, 'commit') + ' only on this computer')]);
      else if (g.pushed && !(pr && pr.state === 'OPEN')) out.push(['', esc('On ' + host)]);
      if (num(g.behind)) out.push(['', esc(g.behind + ' behind ' + host)]);
      if (g.newCommits === 0 && !num(g.dirty)) out.push(['', esc('No changes yet')]);
    }
    return out;
  };
  // The words of a part the page drew, without its icons or what only a screen reader hears (read, never run: DOMParser).
  const plainOf = h => { if (!h) return ''; const d = new DOMParser().parseFromString(h, 'text/html').body; d.querySelectorAll('svg, .vh').forEach(e => e.remove()); return d.textContent.replace(/\s+/g, ' ').trim(); };
  // Sentence case for what the page shows as a value, and for Claude's words in Work (the owner, round 9: a Where row
  // read "this Mac"): only a first word that is a plain word, all small letters (one letter only for "a" and "i") and
  // followed by a space, a comma, ". " or ": " or the end, gets its capital. A word joined to . : / _ - or a digit (a
  // file, a link, a version), one followed by a flag or a path (a command), and the commands, branches and hosts named
  // here (never a plain English word) stay as written; when unsure, as written.
  const KEEP_LOWER = new Set(('px npm pnpm npx yarn pip uv git gh cmake pytest tox vitest deno python3 cargo rustc xcodebuild xcrun gradle mvn dotnet rspec '
    + 'bash zsh wget ssh kubectl terraform tsc webpack eslint ruff main localhost http https www').split(' '));
  const capital = t => {
    const s = String(t ?? ''), m = /^(\p{Ll}+)(?=$|[ ,;!?)]|[.:](?:\s|$))/u.exec(s);
    if (!m || (m[1].length === 1 && !/^[ai]$/.test(m[1])) || KEEP_LOWER.has(m[1])) return s;
    const next = (/^\S+ +(\S+)/.exec(s) || [])[1] || '';
    return /^[-/~.]/.test(next) ? s : s.charAt(0).toUpperCase() + s.slice(1);
  };
  // Claude's words in Work, easy to scan (the owner, round 9: "big blocks of mashed up text"). Words that start as a list
  // or are written in lines keep them. Steps numbered in the line ("Steps: 1. … 2. …") become a numbered list. A run-on
  // paragraph (three sentences or more, or two past 160 characters), or one sentence of three or more clauses joined by
  // semicolons, shows its first sentence as a lead and each one after it as a row of its own; clauses read as clauses,
  // with no full stop on any. The words are Claude's, unchanged but for a capital where a clause now starts a row. Code,
  // bold, links and abbreviations (e.g., Fig., Mr., No. and any short capitalised word) are never split, nor text with
  // an unclosed ** or `.
  const SPLIT_KEEP = /`[^`]*`|\*\*[^*]*?\*\*|\*[^*\s][^*]*?\*|(?<![\p{L}\d])_[^_\s][^_]*?_(?![\p{L}\d])|~~[^~]*?~~|\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/gu;
  const ABBR = /\b(?:e\.g|i\.e|etc|vs|cf|approx|incl|fig|figs|no|nos|vol|pp?|ch|sec|eq|ref|mr|mrs|ms|dr|st|jr|sr)\.$/i, SHORT_CAP = /(?:^|[\s(“"])\p{Lu}\p{Ll}{0,2}\.$/u;
  const hide = t => { const keep = []; return [t.replace(SPLIT_KEEP, m => '\u0001' + (keep.push(m) - 1) + '\u0002'), x => x.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[+i]), keep]; };
  // A sentence ends at its full stop, or at the end of bold or italics that close on one ("**A bug lost a note.** We…").
  const MARKS = /^(?:\*\*|\*|_|~~)|(?:\*\*|\*|_|~~)$/g;
  // A sentence that ends in a one- or two-digit number ("counted as 0.", "Step 1.") never ends there: what follows may be
  // the step's own words or a list of numbers, so it reads on with the next sentence, every word kept.
  const NUM_END = /(?:^|\s)\d{1,2}[.)]["”’)]*$/;
  const sentencesOf = (s, keep = []) => {
    const out = [], re = /(?:[.!?…]["”’)]*|\u0001(\d+)\u0002)\s+(?=["“‘(\u0001]*[\p{Lu}\d\u0001])/gu; let from = 0, m;
    while ((m = re.exec(s))) {
      const end = m.index + m[0].trimEnd().length, k = m[1] === undefined ? null : keep[+m[1]] || '';
      const head = k === null ? s.slice(from, end) : k.replace(MARKS, '');
      if (k !== null && (!/^(?:\*|_|~~)/.test(k) || !/[.!?…]["”’)]*$/.test(head))) continue;
      if (ABBR.test(head) || SHORT_CAP.test(head) || NUM_END.test(head)) continue;
      out.push(s.slice(from, end)); from = m.index + m[0].length;
    }
    out.push(s.slice(from));
    return out.map(x => x.trim()).filter(Boolean);
  };
  const rowsHtml = (lead, rows, tag) => (lead ? '<p class="w-lead">' + mdLine(lead) + '</p>' : '') + '<' + tag + ' class="w-pts">' + rows.map(x => '<li>' + mdLine(x) + '</li>').join('') + '</' + tag + '>';
  const points = t => {
    const s = capital(String(t ?? '').trim());
    if (!s || /\n/.test(s) || /^\s*(?:(?:[-*•]|\d{1,4}[.)])\s|>)/.test(s)) return md(s);      // a list or a quote Claude wrote keeps its layout
    const [h, back, kept] = hide(s);
    if (/[*`]|~~/.test(h)) return md(s);      // an unclosed mark: never split inside it
    // Steps numbered in the line ("Steps: 1. … 2. …"): only when what leads them is nothing or ends in a colon, they count
    // from 1, and each number starts a step, after the last one's full stop (never "was 1." or "Step 1."). Otherwise the
    // words are read as sentences, never broken right after such a number ("counted as 0. It isn't…" reads on): when
    // unsure, a break isn't taken, and nothing is dropped.
    if (/(?:^|\s)\d{1,2}[.)]\s/.test(h)) {
      const st = h.split(/\s+(?=\d{1,2}[.)]\s)/), lead0 = /^\d{1,2}[.)]\s/.test(st[0]) ? '' : st.shift();
      const ok = st.length >= 2 && (!lead0 || /:$/.test(lead0)) && st.every((x, i) => new RegExp('^' + (i + 1) + '[.)]\\s').test(x) && (i === st.length - 1 || /[.!?;]$/.test(x)));
      if (ok) return rowsHtml(back(lead0 || ''), st.map(x => back(x.replace(/^\d{1,2}[.)]\s+/, ''))), 'ol');
    }
    let parts = sentencesOf(h, kept);
    if (parts.length === 1) { const cl = h.split(/;\s+/); if (cl.length >= 3) parts = cl.map((c, i) => { c = i === cl.length - 1 && !ABBR.test(c) && !SHORT_CAP.test(c) && !/(?:^|\s)(?:\p{L}\.){2,}$/u.test(c) ? c.replace(/\.$/, '') : c; return i ? capital(c) : c; }); }
    if (parts.length < 2 || (parts.length === 2 && s.length <= 160)) return md(s);
    return rowsHtml(back(parts[0]), parts.slice(1).map(back), 'ul');
  };
  // A card's words, read as Work's are (the owner, on round 10): each paragraph on its own, so a run-on one shows a lead
  // and its points and a source line under it stays a line. A paragraph written in lines (a list, What I heard) and a
  // quote keep md()'s layout, the ones next to each other read together, as md() reads them.
  const linePoints = t => {
    const out = []; let held = [];
    const keep = () => { if (held.length) out.push(md(held.join('\n\n'))); held = []; };
    for (const b of String(t ?? '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map(x => x.trim()).filter(Boolean)) {
      if (/\n/.test(b) || b.startsWith('>')) held.push(b); else { keep(); out.push(points(b)); }
    }
    keep();
    return out.join('');
  };
  // A task's own words as rows (the owner, round 4): an icon on the gutter, a small label, then Claude's words.
  const wRow = (cls, icon, label, html) => '<div class="w-row ' + cls + '">' + ic(icon) + '<div class="w-c"><p class="w-lbl">' + label + '</p><div class="md">' + html + '</div></div></div>';
  // Lines added and removed: two columns of tabular figures, each right-aligned; a zero is grey.
  // Heard in words after what leads them ("3 files, 148 lines added, 22 removed"); a count not known is said so.
  // The words come first in each, so the figure's own right edge stays the column's.
  const addDel = (a, d) => '<span class="add' + (a ? '' : ' z') + '"><span class="vh">, ' + (a ?? 'not known how many') + (a === 1 ? ' line' : ' lines') + ' added</span><span aria-hidden="true">+' + (a ?? '·') + '</span></span>'
    + '<span class="del' + (d ? '' : ' z') + '"><span class="vh">, ' + (d ?? 'not known how many') + ' removed</span><span aria-hidden="true">−' + (d ?? '·') + '</span></span>';
  // How a changed file changed: its letter in its own column (as code review tools show it), its word heard and on hover;
  // a renamed file says where it came from. Data from before statuses were read has none, unless git called it gone.
  const FILE_KINDS = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R' };
  const fileKind = f => {
    const k = FILE_KINDS[f.status] ? f.status : f.gone === true ? 'deleted' : '';
    if (!k) return '<span class="st"></span>';
    const word = k[0].toUpperCase() + k.slice(1) + (k === 'renamed' && typeof f.from === 'string' && f.from ? ' from ' + f.from : '');
    return '<span class="st" data-st="' + k + '" title="' + esc(word) + '"><span aria-hidden="true">' + FILE_KINDS[k] + '</span><span class="vh">' + esc(word) + '</span></span>';
  };
  // "1 added, 2 modified, 1 deleted": each kind counted over every file, only where refresh counted them.
  const kindCounts = ch => {
    const st = ch.statuses && typeof ch.statuses === 'object' ? ch.statuses : null;
    return st ? Object.keys(FILE_KINDS).filter(k => num(st[k])).map(k => st[k] + ' ' + k).join(', ') : '';
  };
  // A commit's id as people say it: seven characters. A run named in words stays in words.
  const shortRev = r => { const t = String(r ?? '').trim(); return /^[0-9a-f]{8,40}$/i.test(t) ? t.slice(0, 7) : t; };
  // ---------- Copy says so on its own button ----------
  // Its face holds both states, one over the other, so its width never changes. While it shows Copied it is named so
  // (the word itself is drawn by the style sheet, unread), and a screen reader is told Copied once.
  const copyFace = (word, icon, cls) => '<span class="cp-i">' + ic(icon || 'copy') + ic('check') + '</span><span class="cp-w' + (cls ? ' ' + cls : '') + '"><span>' + word + '</span><span class="cp-done" aria-hidden="true"></span></span>';
  const copied = new WeakMap();      // by button: when its tick goes, and the timer that takes it
  const unCopied = b => {
    clearTimeout(copied.get(b)?.timer); delete b.dataset.copied;
    if (b.dataset.called !== undefined) { if (b.dataset.called) b.setAttribute('aria-label', b.dataset.called); else b.removeAttribute('aria-label'); delete b.dataset.called; }
  };
  const setTick = (b, ms, state = '') => { unCopied(b); b.dataset.copied = state; b.dataset.called = b.getAttribute('aria-label') || ''; b.setAttribute('aria-label', 'Copied'); copied.set(b, { until: Date.now() + ms, timer: setTimeout(() => unCopied(b), ms) }); };
  const showCopied = b => { setTick(b, 1600); say('Copied'); };
  // Work drawn again meanwhile: the new button shows the tick for what is left of its time, without popping in twice.
  const ticksIn = root => $$('[data-copied]', root).map(b => [b.dataset.act + (b.dataset.k ? '"][data-k="' + CSS.escape(b.dataset.k) : ''), b.closest('.w')?.dataset.id, (copied.get(b)?.until || 0) - Date.now()]);
  const reTick = (root, ticks) => ticks.forEach(([act, id, left]) => { const b = id && left > 0 && $('.w[data-id="' + CSS.escape(id) + '"] [data-act="' + act + '"]', root); if (b) setTick(b, left, 'kept'); });
  // The branch's latest commit, for Details: its short id, Copy (the whole id), and how long ago it was made.
  const commitRow = (g, id) => {
    const sha = typeof g.head === 'string' && /^[0-9a-f]{7,40}$/i.test(g.head.trim()) ? g.head.trim() : '', t = when(g.lastCommit);
    if (!sha) return '';
    return '<span class="ln sha"><code>' + esc(sha.slice(0, 7)) + '</code><button type="button" class="btn ghost small" data-act="copy-commit" data-sha="' + esc(sha) + '" aria-label="Copy the commit id">' + copyFace('Copy') + '</button></span>'
      + (t ? '<span class="ln">' + stamp(t, 'Committed ', whenShort, 'cm:' + id) + '</span>' : '');
  };
  // Copy puts the whole id on the clipboard; where the clipboard is refused, the whole id is shown selected instead.
  const copyCommit = async b => {
    const sha = b.dataset.sha || ''; let ok = false;
    try { await navigator.clipboard.writeText(sha); ok = true; } catch (e) {}
    if (ok) return showCopied(b);
    unCopied(b);
    const code = b.parentElement && b.parentElement.querySelector('code');
    // As Copy my answers: the whole id is shown and selected, and copied from the selection where the page may.
    if (code) { code.textContent = sha; const r = document.createRange(); r.selectNodeContents(code); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); try { ok = document.execCommand('copy'); } catch (e) {} }
    if (ok) showCopied(b); else toast('Couldn’t copy here: the whole id is selected, to copy yourself.');
  };
  // The full record, what a step ran or an option's code, as shown, on the clipboard; where that is refused, selected (and
  // copied from the selection where the page may), never a false "Copied".
  const copyRaw = async (b, code = b.parentElement.querySelector('pre code'), text = code.textContent) => {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {}
    if (!ok) unCopied(b);
    if (!ok) { const r = document.createRange(); r.selectNodeContents(code); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); try { ok = document.execCommand('copy'); } catch (e) {} }
    if (ok) showCopied(b); else toast('Couldn’t copy here: ' + (b.dataset.act === 'copy-raw' ? 'the full record' : 'it') + ' is selected, to copy yourself.');
  };
  // Helpers under the piece that started them: the ones that need a look first, then by when they last moved.
  const ORDER = [...GROUPS, 'done', 'dropped'];
  // One line on the parent for all its helpers: how many, where each stands, their checks together (and how many of them
  // were checked); red when one is stuck or a check failed, amber when one needs the reviewer.
  const rollUp = kids => {
    const n = {}; kids.forEach(k => { const s = listAs(k); n[s] = (n[s] || 0) + 1; });
    const cks = kids.map(k => k.checks).filter(c => c && typeof c === 'object' && num(c.run));
    const run = cks.reduce((a, c) => a + c.run, 0), ok = cks.reduce((a, c) => a + Math.min(num(c.passed) || 0, c.run), 0);
    const words = plural(kids.length, 'helper') + ': ' + ORDER.filter(s => n[s]).map(s => n[s] + ' ' + STATUS[s].toLowerCase()).join(', ')
      + (cks.length ? ' · ' + ok + ' of ' + plural(run, 'check') + ' passed' + (cks.length < kids.length ? ' in ' + cks.length + ' of them' : '') : '');
    const tone = kids.some(k => k.status === 'stuck') || ok < run ? 'bad' : n.waiting ? 'warn' : '';
    return '<p class="w-roll"' + (tone ? ' data-tone="' + tone + '"' : '') + '>' + ic('layers') + '<span>' + esc(words) + '</span></p>';
  };
  // A path cut in its middle when it must be: the folders give way first, the file's own name stays whole.
  const pathHtml = p => { const i = p.lastIndexOf('/') + 1; return (i ? '<span class="d">' + esc(p.slice(0, i)) + '</span>' : '') + '<span class="b">' + esc(p.slice(i)) + '</span>'; };
  // Time and tokens running high are one alarm on the row, naming each: "Time and tokens far above usual"; levels that
  // differ say so ("Tokens far above usual, time above usual"). Red when either is far above usual or over budget.
  const alarmChip = list => {
    const hi = list.filter(([, lv]) => lv).sort((p, q) => (p[1][0] === 'very' ? 0 : 1) - (q[1][0] === 'very' ? 0 : 1)); if (!hi.length) return '';
    const same = hi.every(([, lv]) => lv[1] === hi[0][1][1]), name = (n, i) => (i ? n.toLowerCase() : n);
    const text = same ? andList(hi.map(([n], i) => name(n, i))) + ' ' + hi[0][1][1].toLowerCase() : hi.map(([n, lv], i) => name(n, i) + ' ' + lv[1].toLowerCase()).join(', ');
    return chip(ICON.up, esc(text), hi[0][1][0] === 'very' ? 'bad' : 'neutral', 'alarm');
  };
  // What a piece is doing now (the record's phase, in one stable word), for how long, and the step it is on: only while it
  // is in progress or being checked, and only a phase the page knows. No phase, no line: nothing spins in its place.
  const PHASE = { reading: 'Reading', planning: 'Planning', editing: 'Editing', building: 'Building', checking: 'Running checks', reviewing: 'Reviewing' };
  // Work that needs the reviewer says for how long, from when it began to wait (the record's waitingSince); with none kept,
  // nothing, and nothing once every card it waits on was answered and sent: then it waits on Claude.
  const asksOf = x => DATA.cards.filter(c => c.work === x.id && c.mode !== 'none');
  // Claude's words on a task written before an answer to it went say so, until Claude writes again.
  const wasBefore = x => { const u = Date.parse(x.updated || ''); return x.status !== 'done' && asksOf(x).some(c => { const h = headOf(c.id); return h && h.kind === 'answer' && h.at > u; }); };
  const standsWord = x => (wasBefore(x) && !youAnswered(x) && !partWord(x) ? 'Before your answer' : 'Where it stands');
  // Answered in part, and nothing new from Claude: how far that is, in place of words that ask for all of it again. One
  // left for later is told apart from one still open, as everywhere.
  const partWord = x => {
    if (x.status !== 'waiting' || !wasBefore(x)) return '';
    const as = asksOf(x), n = as.filter(answered).length, put = as.filter(deferred).length, left = as.length - n - put, are = (k, w) => (!k ? '' : k === 1 ? ' One is ' + w + '.' : ' ' + k + ' are ' + w + '.');
    return n && n < as.length ? 'You answered ' + n + ' of ' + as.length + ' questions.' + are(left, 'still open') + are(put, 'left for later') : '';
  };
  // A task's questions still open: its cards on Review not yet answered, or left for later, and sent. A note alone
  // answers nothing.
  const openAsks = x => asksOf(x).filter(c => { const st = cardState(c); return st !== 'settled' && !(st === 'sent' && answered(c)) && !(deferred(c) && isSent(get(c.key), headOf(c.id))); });
  const allAnswered = x => asksOf(x).length > 0 && !openAsks(x).length;
  // Once Claude has written the task again after the last of those answers, its own word stands: still waiting, it needs them.
  const wroteSince = x => Date.parse(x.updated || '') > Math.max(...asksOf(x).map(c => (headOf(c.id) || {}).at || 0));
  const youAnswered = x => x.status === 'waiting' && allAnswered(x) && !wroteSince(x);
  // Where a task is listed, in one place and counted once (the owner, round 21): one that waited and has every answer is You
  // answered until Claude's record says it went on (an answer sent is no sign that anyone picked it up); any other with a
  // question open needs the reviewer until it is answered or left for later, whatever else it is (only once the saved
  // answers are in: before that nothing is known). What else it is, its row says beside its title (alsoIs).
  const listAs = x => (youAnswered(x) ? 'given' : ready && x.status !== 'dropped' && openAsks(x).some(c => !deferred(c)) ? 'waiting' : x.status);
  const alsoIs = x => (listAs(x) === 'waiting' && x.status !== 'waiting' && STATUS[x.status] ? x.status : '');
  // What a task is by itself, where one is described and not listed: a card's link to it, the panel over the card.
  const ownAs = x => alsoIs(x) || listAs(x);
  const statusWord = (x, as = listAs(x)) => STATUS[as] || 'Open';
  // The waiting tasks that need the reviewer and have no open question on Review to count them by (the header's).
  const tasksForYou = () => workItems().filter(x => x.status === 'waiting' && !youAnswered(x) && !openAsks(x).length).length;
  const sinceLine = (icon, tone, word, t, rest) => '<p class="w-now" data-tone="' + tone + '">' + ic(icon) + '<span>' + esc(word) + (t !== null ? ' for <span data-since="' + t + '">' + spoken(fmtMin((Date.now() - t) / 60e3), minWords((Date.now() - t) / 60e3)) + '</span>' : '') + rest + '</span></p>';
  // Claude syncs at moments that matter, not at every step (references/progress.md), so some silence is ordinary: after
  // two hours a running clock would only be a guess.
  const QUIET_AFTER = 2 * 3600e3;
  // When a task under way, or any helper of it, was last heard from; null where no record says.
  const heardAt = x => { const at = [x, ...workItems().filter(k => k.parent === x.id)].map(y => when(y.updated)).filter(t => t !== null); return at.length ? Math.max(...at) : null; };
  // The one place that decides a task has gone quiet: since when, or null. Never for work that waits, is stuck or is over.
  const quietSince = x => { if (x.status !== 'working' && x.status !== 'review') return null; const t = heardAt(x); return t !== null && Date.now() - t >= QUIET_AFTER ? t : null; };
  const nowLine = x => {
    if (x.status === 'waiting') { const t = when(x.waitingSince); return t !== null && Date.now() >= t && !allAnswered(x) ? sinceLine('clock', 'warn', 'Waiting on you', t, '') : ''; }
    if (!['working', 'review'].includes(x.status) || !Object.hasOwn(PHASE, x.phase)) return '';
    const t = when(x.since);
    const step = typeof x.step === 'string' && x.step.trim() ? ' · ' + mdLine(x.step.trim()) : '';
    const quiet = quietSince(x);
    if (quiet !== null) return '<p class="w-now" data-tone="neutral">' + ic('clock') + '<span>' + PHASE[x.phase] + ', last heard from ' + stamp(quiet, '', heardWhen) + step + '</span></p>';
    return sinceLine('gauge', 'neutral', PHASE[x.phase], t !== null && Date.now() >= t ? t : null, step);
  };
  // What it just did: the steps that ended, in a fold under the line on what it does now, the latest first. Real records
  // only: how long each took where that is kept, else when it began, else neither, and how it ended where that is known.
  // One that kept what it ran or what came back opens to it; the newest that failed stands open. Finished work has its summary.
  const stepHtml = (x, s, opens, title) => {
    const m = fig(s.for), t = when(s.at), k = hash([x.id, s.at, s.phase, s.step].join('\n')), id = 'st:' + k;
    const took = m > 0 ? spoken(fmtMin(m), minWords(m)) : t !== null && t <= Date.now() ? stamp(t, 'Began ', whenShort, 'st:' + x.id) : '';
    const went = s.ok === false ? '<span class="s-bad">' + ic('x') + 'Failed</span>' : s.ok === true ? ic('check') + '<span class="vh">Went well</span>' : '';
    const line = '<span class="s-x"><span class="s-ph">' + PHASE[s.phase] + '</span> · ' + mdLine(s.step.trim()) + '</span>' + (went || took ? '<span class="s-t">' + [went, took].filter(Boolean).join(' ') + '</span>' : '');
    if (!stepOpens(s)) return '<li>' + line + '</li>';
    const open = detailsState.has(id) ? detailsState.get(id) : opens, ran = s.ran ? '<span class="s-ran">' + esc(s.ran) + (s.out ? '\n' : '') + '</span>' : '';
    return '<li><details class="step" data-id="' + id + '" data-was="' + (open ? 'open' : 'closed') + '"' + (open ? ' open' : '') + '><summary>' + line + ICON.chev + '</summary><div class="raw-body"><pre tabindex="0" role="region" aria-label="' + esc('What a step of ' + title + ' ran and gave back') + '"><code>' + ran + esc(s.out || '') + '</code></pre>'
      + '<button type="button" class="btn ghost small" data-act="copy-step" data-k="' + k + '" aria-label="Copy what it ran and gave back">' + copyFace('Copy') + '</button></div></details></li>';
  };
  const stepOpens = s => typeof s.ok === 'boolean' && [s.ran, s.out].some(t => typeof t === 'string' && t.trim());
  const stepsFold = (x, title) => {
    if (x.status === 'done' || x.status === 'dropped' || !Array.isArray(x.steps)) return '';
    const list = x.steps.filter(s => s && Object.hasOwn(PHASE, s.phase) && typeof s.step === 'string' && s.step.trim()).reverse(), n = list.length;
    if (!n) return '';
    const id = 's:' + x.id, bad = list.filter(s => s.ok === false), newest = bad.find(stepOpens);
    return '<details class="steps" data-id="' + esc(id) + '"' + (openFiles.has(id) ? ' open' : '') + '><summary>' + ic('list-checks') + '<span>' + (n === 1 ? 'Last step' : 'Last ' + n + ' steps') + whose('of ' + title) + (bad.length ? ' · <span class="s-bad">' + bad.length + ' failed</span>' : '') + '</span>' + ICON.chev + '</summary><ol class="step-l">'
      + list.map(s => stepHtml(x, s, s === newest, title)).join('') + '</ol></details>';
  };
  // How far it has got, from the record's real counts only, with what they count: a still bar, done and failed apart,
  // heard as a progress bar with its values. Counts that can't be true (more done than there are) are no counts.
  const progressOf = x => {
    const pr = x.progress, whole = v => Number.isInteger(v) && v >= 0;
    if (!pr || typeof pr !== 'object' || x.status === 'dropped') return null;
    const f = pr.failed ?? 0;
    return whole(pr.done) && whole(pr.total) && pr.total > 0 && whole(f) && pr.done + f <= pr.total && typeof pr.of === 'string' && pr.of.trim() ? { d: pr.done, n: pr.total, f, of: pr.of.trim() } : null;
  };
  const progBar = (x, title) => {
    const pr = progressOf(x); if (!pr) return '';
    const words = pr.d + ' of ' + pr.n + ' ' + pr.of + ' done', pc = v => Math.round(v / pr.n * 1e4) / 100 + '%';
    return '<div class="w-prog" role="progressbar" aria-valuemin="0" aria-valuemax="' + pr.n + '" aria-valuenow="' + pr.d + '" aria-valuetext="' + esc(words + (pr.f ? ', ' + pr.f + ' failed' : '')) + '" aria-label="' + esc('Progress of ' + title) + '"' + (pr.d === pr.n ? ' data-all' : '') + '>'
      + '<span class="bar"><span class="fill" style="width:' + pc(pr.d) + '"></span>' + (pr.f ? '<span class="fail" style="width:' + pc(pr.f) + '"></span>' : '') + '</span>'
      + '<span class="w-prog-t"><span' + figOf('prog:' + x.id + ':done', pr.d) + '>' + pr.d + '</span> of <span' + figOf('prog:' + x.id + ':total', pr.n) + '>' + pr.n + '</span> ' + esc(pr.of) + ' done' + (pr.f ? ' · <span class="f"><span' + figOf('prog:' + x.id + ':failed', pr.f) + '>' + pr.f + '</span> failed</span>' : '') + '</span></div>';
  };
  // What a run didn't cover, as recorded: a list ("a real phone, Dark mode") is split where it is one, never inside
  // brackets or a figure (1,000). Where the result is read, the first three are said, quietly; the rest are in Details.
  // Nothing recorded, nothing said: the page never claims that everything was covered.
  const LEFT_OUT_SHOWN = 3;
  const leftOut = x => { const c = x.checks, s = c && typeof c === 'object' && num(c.run) && typeof c.skipped === 'string' ? c.skipped.trim() : ''; return s.split(s.includes(';') ? /;(?![^()]*\))/ : /,(?!\d)(?![^()]*\))/).map(v => v.trim().replace(/\.$/, '')).filter(Boolean); };
  const listed = items => items.join(items.some(v => /,(?!\d)/.test(v)) ? '; ' : ', ');
  const leftOutHtml = x => {
    const all = leftOut(x), more = all.length - LEFT_OUT_SHOWN; if (!all.length) return '';
    return '<span class="left-out">' + ic('dashed') + '<span>Not covered: ' + esc(listed(all.slice(0, LEFT_OUT_SHOWN))) + (more > 0 ? ' <button type="button" class="left-more" data-act="more-skipped" data-id="' + esc(x.id) + '">and ' + more + ' more' + whose('not covered in ' + x.title) + '</button>' : '') + '</span></span>';
  };
  // "and 2 more": the task's Details open at the rest of the list, on Work, from its row or from a card's look at it.
  const moreLeftOut = b => {
    const id = b.dataset.id, away = !!b.closest('.peek'); if (away) { closeFloat(); toWork(id); }
    const row = $('#view-work .w[data-id="' + CSS.escape(id) + '"]'), d = row && $(':scope > details.more, :scope > .w-in > details.more', row), li = d && $('.ck-more', d); if (!li) return;
    d.open = true; li.focus({ preventScroll: true }); li.scrollIntoView({ block: away ? 'center' : 'nearest', behavior: away || reduce.matches ? 'auto' : 'smooth' });
  };
  // What was checked, apart from the agent's own summary, on work that says it is ready or done (being checked or done):
  // only what the record holds, the checks run (at which commit) and the evidence; with nothing recorded, it says so.
  const proofRow = (x, ck, stale, reopen) => {
    if (x.status !== 'review' && x.status !== 'done') return '';
    const ev = x.evidence && typeof x.evidence === 'object' ? EVIDENCE[x.evidence.state] : null, lines = [];
    let tone = 'neutral';
    if (ck && num(ck.run)) {
      const passed = Math.min(num(ck.passed) || 0, ck.run), ok = passed >= ck.run, str = v => (typeof v === 'string' && v.trim() ? v.trim() : ''), rev = shortRev(ck.rev);
      const head = stale && ok ? 'Checked at ' + (rev || 'an earlier revision') + '; branch has moved on' : ok ? (ck.run === 1 ? '1 check passed' : ck.run + ' checks passed') : (ck.run - passed) + ' of ' + plural(ck.run, 'check') + ' failed';
      const facts = [str(ck.what), str(ck.where) ? 'on ' + str(ck.where) : '', !stale && rev ? (x.checksAt === 'head' ? 'at the latest commit ' : 'at ') + rev : ''].filter(Boolean);
      lines.push(esc(facts.length ? facts.join(', ') : head));      // the chip above says the result: here, what ran
      tone = !ok ? 'bad' : stale ? 'neutral' : 'good';
      const left = reopen ? leftOutHtml(x) : ''; if (left) lines.splice(1, 0, left);      // right after the result; beside the chip where there is one
    } else if (ev) lines.push('Not checked');
    // Green only when the checks passed and the evidence holds too: evidence with no checks run is Not checked, grey,
    // as the row's chip and glyph say.
    if (ev) { lines.push(esc(evSays(x.evidence)) + (x.evidence.how ? ': ' + mdLine(x.evidence.how) : '')); if (tone !== 'bad') tone = ev[2] === 'good' && tone === 'good' ? 'good' : 'neutral'; }
    const why = failedLine(x); if (why) lines.splice(1, 0, why);      // right after the result
    if (!lines.length) lines.push(esc('Nothing checked or verified yet: the summary is ' + AGENT + '’s own account.'));
    return '<div class="w-row w-proof" data-tone="' + tone + '">' + ic('shield') + '<div class="w-c"><p class="w-lbl">What was checked</p><div class="md">'
      + (lines.length > 1 ? '<ul class="w-pts">' + lines.map(l => '<li>' + l + '</li>').join('') + '</ul>' : '<p>' + lines[0] + '</p>') + '</div></div></div>';
  };
  // A row's order (the owner, round 20): its status glyph on the column, the title and how fresh it is; what was done; the
  // questions that wait on it; what it does now and how far it got; a row of chips (checks, review findings, Not checked,
  // an alarm when it runs high); what was checked, where it stands and what's next, in Claude's message type; its pictures
  // and its cost; and "Worked 2h 15m", which opens the property rows (Details): who, the model, the branch and git.
  // How long it took: the time worked where it was logged, else the stretches the record kept, else from start to finish.
  const tookOf = x => { const m = fig(x.minutes), on = fig(x.active), a = when(x.started), z = when(x.ended); return m ? ['Worked ', m] : on !== null ? (on >= 1 ? ['Took ', on] : null) : a && z && z - a >= 60e3 ? ['Took ', (z - a) / 60e3] : null; };
  const took = x => { const t = tookOf(x); return t ? t[0] + fmtMin(t[1]) : ''; };
  // The plan against what happened: how long a task was expected to take (given before it was finished) beside the time it
  // was worked on, in words and as a bar over the plan's dashed outline. Under way it is what the record held at its last
  // update: nothing after that says the work went on, so the clock never moves it past its plan. No plan, no time, or
  // work that was dropped: nothing.
  const planHtml = (x, icon) => {
    const e = fig(x.expect); if (!e || x.status === 'dropped') return '';
    const heard = (m, w) => spoken(fmtMin(m), minWords(m)) + w, bar = at => '<span class="pl" aria-hidden="true" data-e="' + e + '" ' + at + '><i class="pl-e"></i><i class="pl-a"></i><i class="pl-o"></i></span>';
    const box = (words, at) => '<span class="w-pl"><span class="wl">' + (icon ? ic('timer') : '') + '<span class="wt">' + words + '</span></span>' + bar(at) + '</span>';
    if (x.status === 'done') { const t = tookOf(x); return t ? box(spoken('Took ' + fmtMin(t[1]) + ', expected ' + fmtMin(e), 'Took ' + minWords(t[1]) + ', expected ' + minWords(e)), 'data-m="' + t[1] + '"') : ''; }
    // A quiet task's time stops where it was last heard from (quietSince), as its clock does.
    const m = fig(x.minutes), quiet = quietSince(x), on = fig(quiet !== null && fig(x.activeHeard) !== null ? x.activeHeard : x.active), now = m || on || 0;
    // Only a time known to end there is said to: an older record, made while the task was already silent, has only its own.
    const then = quiet !== null && (fig(x.activeHeard) !== null || (when(progressRec.updated) ?? Infinity) - quiet < 60e3), upTo = then ? ' when last heard from' : ' at the last update';
    const going = !m && on !== null && (x.status === 'working' || x.status === 'review');
    return (quiet !== null ? now >= 1 : going || now >= 1) ? box(heard(now, '') + ' so far' + (going ? upTo : '') + ', expected ' + heard(e, ''), 'data-m="' + now + '"') : '';
  };
  // Every plan's bar in one list is drawn to one scale, the longest time in it.
  const fitPlans = root => {
    const lists = new Map();
    for (const el of $$('.pl', root)) { const k = el.closest('.did, .pane'), e = +el.dataset.e, m = +el.dataset.m; lists.set(k, [...(lists.get(k) || []), [el, e, m]]); }
    lists.forEach(xs => { const top = Math.max(...xs.map(([, e, m]) => Math.max(e, m))), pc = v => (v / top * 100).toFixed(2) + '%'; xs.forEach(([el, e, m]) => { const w = el.closest('.w-fold-x') ? Math.max(e, m) / top : 1; el.style.setProperty('--w', w.toFixed(3)); el.style.setProperty('--e', pc(e / w)); el.style.setProperty('--m', pc(m / w)); el.toggleAttribute('data-over', m > e); }); });
  };
  // What a task took of a round, in words; one told from when it was worked on says about. With a price for the round and
  // none for the task, it is in the shared part, never 0.
  const costWords = (t, R) => (t && fig(t.usd) !== null ? priceOf(fig(t.usd), fig(t.tokens)) : t && fig(t.tokens) !== null ? fmtTok(fig(t.tokens)) + ' tokens' : tasksOf(R) ? 'In the shared cost' : '');
  const tasksOf = R => (R && R.tasks && typeof R.tasks === 'object' && Array.isArray(R.tasks.list) ? R.tasks : null);
  // Its cost at a row's end: its share of the round as a pie and a figure, then the price, ~ before one that is an estimate.
  // The words that say so are heard, not drawn: a column of the same words said nothing (the owner, 24 Dec).
  const costCell = (t, R) => {
    const w = costWords(t, R), v = t ? fig(t.usd) : null, n = v !== null ? v : t ? fig(t.tokens) : null; if (!w) return '';
    return '<span class="w-cost"' + (t ? '' : ' data-none') + '>' + (t ? shareOf(t, R) : '')
      + '<span class="v"' + (n !== null ? figOf('cost:' + R.id + ':' + t.id, n) : '') + (t && t.about ? ' title="An estimate, worked out from when the task was worked on"' : '') + '>' + (t && t.about ? '<span class="ab">about </span>' : '') + esc(w) + '</span></span>';
  };
  // A task's share of a round's list price: the small pie and its figure.
  const shareOf = (t, R, said) => {          // said: with its words, where it stands alone
    const all = fig(R.listUsd), v = t ? fig(t.usd) : null, q = v > 0 && all > 0 ? Math.min(v, all) / all * 100 : null;
    return q === null ? '' : '<span class="tshare"' + (said ? ' data-said' : '') + figOf('share:' + R.id + ':' + t.id, q / 100) + '>' + pie(q) + (q < 1 ? spoken('<1%', 'under 1%') : pctOf(q, 100)) + (said ? '<span> of the round</span>' : '<span class="vh"> of the round, </span>') + '</span>';
  };
  const noteOf = x => (!youAnswered(x) ? partWord(x) || x.note : asksOf(x).every(deferred) ? 'You left ' + (asksOf(x).length === 1 ? 'its question' : 'its questions') + ' for later.' : asksOf(x).every(c => deferred(c) || cardState(c) === 'settled') ? AGENT + ' replied to your answer. No news on this task since.' : 'Waiting for ' + AGENT + ' to pick up your answer.');
  // Everything a task has cost, over every round that recorded some of it; its share of the round, where one round says.
  const spentLine = (x, ref, R) => {
    const got = ref.cost.get(x.id) || [], usd = got.map(g => fig(g.t.usd)).filter(v => v !== null), toks = got.map(g => fig(g.t.tokens)).filter(v => v !== null); if (!usd.length && !toks.length) return '';
    const over = x.status === 'done' || x.status === 'dropped', about = got.some(g => g.t.about) ? 'About ' : '';
    const one = R ? got.find(g => g.R === R) : got.length === 1 ? got[0] : null;
    return '<p class="w-meta w-spent"><span>' + ic('tag') + '<span>Cost <b' + figOf('spent:' + x.id, usd.length ? sumOf(usd) : sumOf(toks)) + '>' + esc(about.toLowerCase() + (usd.length ? priceOf(sumOf(usd), sumOf(toks)) : fmtTok(sumOf(toks)) + ' tokens')) + '</b>' + (over ? '' : ' so far') + (got.length > 1 ? ' over ' + tied(got.length + ' rounds') : ' in ' + tied(rName(got[0].R))) + ', ' + (ref.billed ? 'at list price' : 'at list price, not your bill') + (ref.billed = true, '') + '</span></span>' + (one ? shareOf(one.t, one.R, true) : '') + '</p>';
  };
  // Why a check failed, in the one line the record gives, only beside a run with a failure. No line, nothing more.
  const failedWhy = ck => (ck && typeof ck === 'object' && num(ck.run) && (num(ck.passed) || 0) < ck.run && typeof ck.why === 'string' ? ck.why.trim() : '');
  const failedLine = x => { const w = failedWhy(x.checks); return w ? '<span class="w-why">What failed: ' + esc(/[.!?…]$/.test(w) ? w : w + '.') + '</span>' : ''; };
  // How a task's checks stand, one chip wherever it shows (a folded row, an open task, its Details): a seal and the count in
  // words, on its own tint. short: as a row says it.
  const checksChip = (ck, stale) => {
    const run = num(ck.run), good = Math.min(num(ck.passed) || 0, run), n = v => v.toLocaleString('en-US');
    return good < run ? chip(ic('seal-x'), n(run - good) + ' of ' + n(run) + (run === 1 ? ' check' : ' checks') + ' failed', 'bad', 'checks')
      : stale ? chip(ic('clock'), 'Checked at ' + esc(shortRev(ck.rev) || 'an earlier revision') + '; branch has moved on', 'neutral', 'checks stale')
        : chip(ic('seal'), run === 1 ? '1 check passed' : n(run) + ' checks passed', 'good', 'checks');
  };
  // Being checked or done with no checks recorded: said wherever the piece shows, never looking finished.
  const noChecks = x => (x.status === 'review' || x.status === 'done') && !(x.checks && typeof x.checks === 'object' && num(x.checks.run));
  const rowState = (x, as = listAs(x)) => (as === 'done' && noChecks(x) ? 'unchecked' : STATUS[as] ? as : 'open');
  const heardState = x => statusWord(x) + (rowState(x) === 'unchecked' ? ', not checked' : '') + ': ';
  const workRow = (x, ref, b, R) => {
    const who = x.who || {}, g = x.git || {}, ch = g.changes && typeof g.changes === 'object' ? g.changes : null;
    const upd = when(x.updated), tok = fig(x.tokens), min = fig(x.minutes), ctx = share(x.context), done = x.status === 'done', over = done || x.status === 'dropped';
    const nth = (ref.nth.get(x.title) || 0) + 1, title = x.title + twin(nth, ref.titles.get(x.title) || 0); if (!foldsUp(x)) ref.nth.set(x.title, nth);
    const ck = x.checks && typeof x.checks === 'object' ? x.checks : null;
    const unchecked = noChecks(x), mark = workMark(x);
    const kids = (ref.kids.get(x.id) || []).slice().sort((p, q) => ORDER.indexOf(p.status) - ORDER.indexOf(q.status) || ref.byTime(p, q));
    // Every helper, the ones standing in their own groups too, for the roll-up and the sums: never only the part that sits
    // underneath. A helper standing on its own names the piece it helps.
    const team = ref.team.get(x.id) || [], lead = ref.lead.get(x.id);
    const glyph = gl(rowState(x));
    // Its status, as its glyph shows it, heard before its title (the glyph is drawn, not heard; the group's heading is
    // far away on a long list).
    const heard = '<span class="vh">' + esc(heardState(x)) + '</span>';
    const notChecked = unchecked ? chip(gl('unchecked'), 'Not checked', 'neutral', 'unchecked') : '';
    // When it finished (or was dropped): `ended`, kept through later edits. A record without it says only when it was last
    // updated, never "Finished" on the time of an edit.
    const end = over ? when(x.ended) : null, fin = end || upd;
    const h = hash(x.id), reopen = over && openWork.has(x.id), folds = foldsUp(x) || reopen;
    // Finished or dropped: folded at once (the owner, round 13) to one short row: its title and what it cost, and under them
    // when, by date and time, how long it took and how its checks stand (a button holds no links). The whole row is the button, and it stays
    // where it is while the rest opens under it, so the same tap closes it again (the owner, 23 Dec: easy with one
    // thumb). A piece a card on Review belongs to stays open.
    const head = () => {
      const fd = x.findings && typeof x.findings === 'object' ? x.findings : null, open = fd && num(fd.found) ? fd.found - (num(fd.fixed) || 0) : 0, plan = planHtml(x, true), t = plan ? '' : took(x);
      const marks = (ck && num(ck.run) ? checksChip(ck, x.checksStale === true) + (reopen && x.status === 'done' ? '' : failedLine(x)) : notChecked) + (open > 0 ? chip(ic('scan'), plural(open, 'finding') + ' to fix', 'neutral', 'findings') : '');
      const brief = [ref.sift && !R ? ref.home(x) : '', x.status === 'dropped' && x.reason ? plainOf(mdLine(x.reason)) : '', team.length ? plural(team.length, 'helper') : '', lead ? 'Helper of ' + lead.title : ''].filter(Boolean);
      return '<button type="button" class="w-fold" data-act="' + (reopen ? 'work-close' : 'work-open') + '" aria-expanded="' + reopen + '" aria-controls="w-' + h + '">' + glyph
        + '<span class="w-fold-l"><span class="w-fold-t"><span class="w-title" id="wt-' + h + '">' + heard + esc(x.title) + '</span>' + mark + '</span>' + (R ? costCell(ref.costIn(x.id, R), R) : '')
        + '<span class="w-fold-x"><span class="w-sub"><span>' + whoMark(x, ref) + (end ? (done ? '<span class="vh">Finished </span>' : 'Dropped ') + stamp(end, '', dateAt(end)) : upd ? stamp(upd, 'Updated ', dateAt(upd)) : '') + '</span>' + (t ? '<span class="w-took">' + ic('timer') + '<span class="vh">' + esc(t.split(' ')[0]) + ' </span>' + esc(t.replace(/^\S+ /, '')) + '</span>' : '') + '</span>' + plan
        + marks + (brief.length ? '<span class="w-fold-m">' + brief.map(esc).join(' · ') + '</span>' : '') + '</span></span>' + ICON.chev + '</button>';
    };
    if (folds && !reopen) return '<li class="w" id="w-' + h + '" data-id="' + esc(x.id) + '" data-status="' + listAs(x) + '" data-folded>' + head() + '</li>';
    const chips = [];
    const stale = x.checksStale === true;
    const fd = x.findings && typeof x.findings === 'object' ? x.findings : null;
    const fixed = fd ? num(fd.fixed) || 0 : 0, open = fd && num(fd.found) ? fd.found - fixed : 0;
    // An opened finished task's heading says these already.
    if (!reopen) {
      if (ck && num(ck.run)) chips.push(checksChip(ck, stale) + (x.status === 'review' || x.status === 'done' ? '' : failedLine(x)) + leftOutHtml(x));      // else What was checked says why
      if (fd && num(fd.found)) chips.push(open > 0 ? chip(ic('scan'), plural(open, 'finding') + ' to fix', 'neutral', 'findings') : chip(ic('scan'), plural(fd.found, 'finding') + ' fixed', 'good', 'findings'));
      chips.push(notChecked);
    }
    chips.push(num(x.reopened) ? chip(ic('reopen'), esc('Reopened ' + plural(x.reopened, 'time')), 'neutral', 'reopened') : '');
    const tokLv = tok ? level(tok, ref.usualTok, b.workTokens) : null, minLv = min ? level(min, ref.usualMin, b.workMinutes) : null;
    chips.push(alarmChip([['Time', minLv], ['Tokens', tokLv]]));
    if (ctx !== null && ctx >= 90 && !over) chips.push(chip(ic('memory'), 'Memory ' + Math.round(ctx) + '% full', 'neutral', 'memory'));
    // Details: Linear's property rows, a label with its icon, then the value.
    const props = [];
    // Who and what it runs on, and where it lives in git, are here and only here (the owner, round 20).
    const agent = [KIND[who.kind] ? esc(KIND[who.kind]) : '', who.name && who.name !== KIND[who.kind] ? '<code>' + esc(who.name) + '</code>' : ''].filter(Boolean).join(' ');
    if (agent) props.push([KIND_ICON[who.kind] || 'user', 'Agent', whoMark(x, ref) + agent]);
    if (x.model || x.effort) props.push([markOf(x.model) || 'cpu', 'Model', [x.model ? esc(capital(prettyModel(x.model))) : '', x.effort ? (Object.hasOwn(EFF, x.effort) ? effHtml([x.effort]) : esc(capital(x.effort) + ' effort')) : ''].filter(Boolean).join(', ')]);
    if (g.branch) props.push(['branch', 'Branch', '<code>' + [String(g.repo || '').split('/').pop(), g.branch].filter(Boolean).map(pathBreaks).join(' · ') + '</code>']);
    const cm = g.branch ? commitRow(g, x.id) : '';
    if (cm) props.push(['commit', 'Commit', cm]);
    const facts = gitFacts(g);
    // Each fact on a line in the ink; the row's icon takes the worst of their colours (the design review, round 7).
    const gitTone = facts.some(f => f[0] === 'bad') ? 'bad' : '';
    if (facts.length) props.push(['merge', 'Git', facts.map(([t, h]) => '<span class="ln"' + (t ? ' data-tone="' + t + '"' : '') + '>' + h + '</span>').join(''), gitTone]);
    if (ch && num(ch.files)) {
      const text = esc(plural(ch.files, 'file')) + ' ' + addDel(num(ch.added) || 0, num(ch.removed) || 0), kc = kindCounts(ch);
      props.push(['file', 'Changes', (https(ch.url) ? '<a href="' + esc(ch.url) + '" target="_blank" rel="noopener" title="All the changes, in a new tab">' + text + ICON.out + '</a>' : text)
        + (kc ? '<span class="ln kinds">' + esc(kc) + '</span>' : '')]);
    }
    if (ck && num(ck.run)) {
      // The result, then one row for each fact about the run, each with its icon (the owner, round 4: never one block). A run
      // at an older commit than the branch head says so on its Revision row, and its result is grey, never green. A
      // revision reads short; a run at the branch's latest commit says so.
      const passed = num(ck.passed) || 0, ok = passed >= ck.run, ran = when(ck.at), str = (v, as) => (typeof v === 'string' && v.trim() ? esc(as ? v.trim() : capital(v.trim())) : '');
      const rev = shortRev(ck.rev), revHtml = stale ? 'Checked at <code>' + esc(rev || 'an earlier revision') + '</code>; branch has moved on'
        : rev ? (x.checksAt === 'head' ? 'At the latest commit ' : '') + '<code>' + esc(rev) + '</code>' : '';
      // Said once: where What was checked shows the list, Details holds only what that row had to leave for it; with no such
      // row it holds the whole list. Either way it is where "and 2 more" leads (ck-more).
      const notCoveredRow = all => { if (x.status !== 'review' && x.status !== 'done') return ['dashed', 'Not covered', all, 'ck-more']; const rest = leftOut(x).slice(LEFT_OUT_SHOWN); return ['dashed', 'Not covered', rest.length ? 'Also ' + esc(listed(rest)) : '', 'ck-more']; };
      const rows = [['flask', 'Suite', str(ck.what, true)],      // a suite is often a command: never touched
         ['laptop', 'Where', str(ck.where)], [stale ? 'clock' : 'commit', 'Revision', revHtml], ['clock', 'Ran', ran ? stamp(ran, '', whenLong, 'ck:' + x.id, 'Ran ') : ''],
        notCoveredRow(str(ck.skipped)), ['out', 'Evidence', https(ck.url) ? '<a href="' + esc(ck.url) + '" target="_blank" rel="noopener">Open' + ICON.out + '</a>' : '']].filter(r => r[2]);
      props.push([ok ? 'check' : 'x', 'Checks', (reopen && !(stale && ok) ? '' : '<p class="ck-head">' + (stale && ok ? chip(ic('seal'), ck.run === 1 ? '1 check passed' : ck.run.toLocaleString('en-US') + ' checks passed', 'neutral', 'checks') : checksChip(ck)) + '</p>')
        + (rows.length ? '<ul class="ck">' + rows.map(([i, k, v, to]) => '<li' + (to ? ' class="' + to + '" tabindex="-1"' : '') + '><span class="ck-k"' + saysOwn(v) + '>' + ic(i) + k + '</span><span class="ck-v">' + v + '</span></li>').join('') + '</ul>' : ''), ok && !stale ? 'good' : ok ? '' : 'bad']);
    }
    const ev = x.evidence && typeof x.evidence === 'object' ? EVIDENCE[x.evidence.state] : null;
    if (ev) props.push([ev[0], 'Evidence', esc(evSays(x.evidence)) + (x.evidence.how ? ': ' + mdLine(x.evidence.how) : ''), ev[2]]);
    if (fd && num(fd.found)) props.push(['list-checks', 'Review', esc(fd.found + ' found, ' + fixed + ' fixed'), '']);
    const plan = planHtml(x); if (plan) props.push(['timer', 'Time', plan]);
    if (tok) props.push(['coins', 'Tokens', spoken(fmtTok(tok), tokWords(tok)) + lvHtml(tokLv), tokLv ? (tokLv[0] === 'very' ? 'bad' : '') : '']);
    // The piece and its helpers together: time and tokens, each only when every one of them has its figure.
    if (team.length) {
      const all = [x, ...team], sum = k => (all.every(y => fig(y[k]) !== null) ? all.reduce((a, y) => a + fig(y[k]), 0) : null), m = sum('minutes'), t = sum('tokens');
      if (m !== null || t !== null) props.push(['layers', 'With helpers', [m !== null ? spoken(fmtMin(m), minWords(m)) : '', t !== null ? spoken(fmtTok(t) + ' tokens', tokWords(t) + ' tokens') : ''].filter(Boolean).join(' · ')]);
    }
    if (ctx !== null && !over) props.push(['memory', 'Memory', esc(Math.round(ctx) + '% full'), '']);
    if (end) props.push(['clock', done ? 'Finished' : 'Dropped', stamp(end, '', whenLong, 'end:' + x.id, done ? 'Finished ' : 'Dropped ')]);
    if (upd && (!end || Math.abs(upd - end) > 60e3)) props.push(['pen', 'Updated', stamp(upd, '', whenLong, 'upd:' + x.id, 'Updated ')]);
    const files = ch && Array.isArray(ch.list) ? ch.list.filter(f => f && typeof f.path === 'string') : [];
    const kinds = files.some(f => FILE_KINDS[f.status] || f.gone === true);       // a column of letters only when any is known
    const inner = (props.length ? '<ul class="facts">' + props.map(([i, k, v, t]) => '<li' + (t ? ' data-tone="' + t + '"' : '') + '><span class="k"' + saysOwn(v) + '>' + ic(i) + k + '</span><span class="v">' + v + '</span></li>').join('') + '</ul>' : '')
      + codeLinks(x.code)
      + (files.length ? '<details class="files" data-id="' + esc(x.id) + '"' + (openFiles.has(x.id) ? ' open' : '') + '><summary>' + ic('file') + '<span>' + esc(plural(num(ch.files) || files.length, 'file') + ' changed') + whose('in ' + title) + '</span>' + ICON.chev + '</summary><ul class="kids">'
        + files.map(f => '<li>' + (kinds ? fileKind(f) : '') + '<span class="p">' + (https(f.url) ? '<a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + pathHtml(f.path) + ICON.out + '</a>' : pathHtml(f.path)) + '</span>'
          + '<span class="n">' + addDel(num(f.added), num(f.removed)) + '</span></li>').join('')
        + ((num(ch.files) || 0) > files.length ? '<li class="more">' + plural(ch.files - files.length, 'more file') + '</li>' : '') + '</ul></details>' : '');
    // The record behind the row, last in Details (a row with nothing behind it has none): the piece exactly as the page
    // holds it, wrapped to the screen, in a box that takes the keyboard to scroll, with Copy.
    const raw = inner ? '<details class="raw" data-id="' + esc(x.id) + '"' + (openRaw.has(x.id) ? ' open' : '') + '><summary>' + ic('code') + '<span>Full record' + whose('for ' + title) + '</span>' + ICON.chev + '</summary>'
      + '<div class="raw-body"><pre tabindex="0" role="region" aria-label="' + esc('Full record for ' + title) + '"><code>' + esc(JSON.stringify(x, null, 2)) + '</code></pre><button type="button" class="btn ghost small" data-act="copy-raw" aria-label="' + esc('Copy the full record of ' + title) + '">' + copyFace('Copy') + '</button></div></details>' : '';
    const chipRow = chips.filter(Boolean);
    // The decisions this piece waits on (cards whose `work` is it), each saying where it stands and taking the reviewer
    // to its card.
    const asks = asksHtml(x);
    // What was done needs no label on screen.
    const sum = x.summary ? '<div class="w-sum"><p class="vh">Summary:</p><div class="md">' + points(x.summary) + '</div></div>' : '';
    const body = proofRow(x, ck, stale, reopen) + (x.status === 'dropped' && x.reason ? wRow('w-note', 'x', 'Why it stopped', points(x.reason)) : '')
      + (noteOf(x) ? wRow('w-note', 'note', standsWord(x), points(noteOf(x))) : '') + (x.next ? wRow('w-next', 'next', wasBefore(x) ? 'Next, as planned before your answer' : 'Next', md(capital(x.next))) : '');
    // Before and after stand side by side at one size; a film shows its poster and loads only when opened.
    const sw = showOf(x), last = sw && sw.options[sw.options.length - 1];
    const wp = sw && pairOf(sw.options), wk = 'w:' + x.id;
    const shown = sw ? (wp ? baSwitch(wk, wp) : '') + '<div class="w-show"' + (wp && slid.get(wk) ? ' hidden' : '') + ' role="group" aria-label="' + esc(sw.options.map(o => o.label).join(' and ')) + '" style="--ar:' + last.w + '/' + last.h + ';--arn:' + (last.w / last.h).toFixed(3) + '">'
      + sw.options.map(o => '<figure>' + mediaBtn('open-work', ' aria-haspopup="dialog" data-opt="' + o.id + '"', 'Open ' + o.id + ' full screen' + (o.type === 'video' ? ' (film, ' + fmtDur(num(o.dur) || 0) + ')' : '') + (typeof o.alt === 'string' && o.alt ? ': ' + o.alt : ''), o.label, o.type === 'video')
        + '<img loading="lazy" decoding="async" src="' + esc(o.type === 'video' ? o.poster : o.src) + '" alt="">'
        + (o.type === 'video' ? '<span class="dur">' + ICON.play + fmtDur(num(o.dur) || 0) + '</span>' : '') + '</button><figcaption class="cap">' + o.label + '</figcaption></figure>').join('') + '</div>' : '';
    const worked = min ? spoken('Worked ' + fmtMin(min), 'Worked ' + minWords(min)) : '', spent = reopen && R && (ref.cost.get(x.id) || []).length < 2 ? '' : spentLine(x, ref, R);
    return '<li class="w" id="w-' + h + '" data-id="' + esc(x.id) + '" data-status="' + esc(listAs(x)) + '"' + (reopen ? ' data-open' : '') + '>'
      + (reopen ? head() + '<div class="w-in">' : '<div class="w-top">' + glyph + '<p class="w-title" role="heading" aria-level="3" id="wt-' + h + '">' + heard + esc(x.title) + mark + (alsoIs(x) ? ' ' + chip(gl(rowState(x, alsoIs(x))), STATUS[alsoIs(x)], GROUP_TONE[alsoIs(x)], 'w-is') : '') + '</p>' + '<span class="w-age">' + whoMark(x, ref) + (upd ? stamp(upd, '', whenShort, 'w:' + x.id, 'Updated ') : '') + '</span></div>')
      + (lead ? '<p class="w-meta"><span class="w-of">' + ic('layers') + esc('Helper of ' + lead.title) + '</span></p>' : '')
      // What it needs from the reviewer, how long it has waited and what it cost come before what was done (the owner, round 21).
      + asks + nowLine(x) + spent + sum
      + stepsFold(x, title) + progBar(x, title)
      + (chipRow.length ? '<div class="w-chips">' + chipRow.join('') + '</div>' : '')
      + (team.length ? rollUp(team) : '')
      + (body ? '<div class="w-body">' + body + '</div>' : '')
      + shown
      // Time worked opens Details; with nothing behind it, it's a plain line.
      + (inner ? details('w:' + x.id, inner + raw, { label: worked || 'Details', icon: min ? 'clock' : 'list-checks', whose: (worked ? 'on ' : 'for ') + title })
        : worked ? '<p class="w-time">' + ic('clock') + '<span>' + worked + '</span></p>' : '')
      + (kids.length ? '<ol class="rows w-kids" aria-label="' + esc('Helpers of ' + title) + '">' + kids.map(k => workRow(k, ref, b)).join('') + '</ol>' : '')
      + (reopen ? closeBar('work-close', 'w-' + h, 'Close', x.title) + '</div>' : '') + '</li>';
  };
  // Up next: a title and, where another task holds it up, a link to that task. No date, clock, bar or New mark: nothing
  // here has started. Its hidden mark only notes that it was on screen.
  const upRow = x => {
    const on = x.after && x.after !== x.id ? findWork(x.after) : null, h = hash(x.id), k = 'w:' + x.id;
    return '<li class="up" id="w-' + h + '" data-id="' + esc(x.id) + '" data-status="queued">' + gl('queued')
      + '<p class="w-title" role="heading" aria-level="3" id="wt-' + h + '"><span class="vh">' + STATUS.queued + ': </span>' + esc(x.title) + '</p>'
      + (on ? '<a class="up-after" href="#work" data-act="to-work" data-id="' + esc(on.id) + '"><span>Waits for <b>' + esc(on.title) + '</b></span></a>' : '')
      + (!firstLook && own(seenHere.w, x.id) === undefined ? '<span data-seen="' + esc(k) + '" hidden></span>' : '') + '</li>';
  };
  // Under the work under way; with a state picked in the filter only that state's tasks show, so not then.
  const upNextHtml = () => {
    const all = upNext(); if (!all.length || only.size) return '';
    const total = totalOf('upNext', all.length), more = all.length - NEXT_SHOWN;
    return '<section class="group" data-group="queued"><h2>' + gl('queued') + '<span class="st-lbl" data-tone="neutral">' + STATUS.queued + '</span> <span class="n">' + total + '</span></h2>'
      + '<ol class="rows">' + (nextOpen ? all : all.slice(0, NEXT_SHOWN)).map(upRow).join('') + '</ol>'
      + (more > 0 ? '<button type="button" class="btn ghost small toggle" data-act="next-toggle" aria-expanded="' + nextOpen + '">' + ic('down', nextOpen ? 'flip' : '') + (nextOpen ? 'Show fewer' : 'And ' + more + ' more') + '</button>' : '')
      + (nextOpen && total > all.length ? '<p class="note-line">Showing ' + all.length + ' of ' + total + ' up next.</p>' : '') + '</section>';
  };
  // Closing them, the button stays under the finger; opening, the rows come in above it and nothing else moves.
  const toggleNext = b => {
    const y = b.getBoundingClientRect().top; nextOpen = !nextOpen; renderWork();
    const n = $('#view-work [data-act="next-toggle"]'); if (!nextOpen && n) scrollBy({ top: n.getBoundingClientRect().top - y, behavior: 'instant' });
  };
  // ---------- time and cost, beside the work ----------
  // A section per round. What it took (time, list price, tokens), each beside the usual and the rounds before it; where it
  // went (two bars over the same parts, tokens above and price below, their colours named first, and one table); who did
  // it (a row per agent, under a neutral label); then what else was read. A figure nobody recorded is never 0: it
  // says Not recorded, Not yet (a round still going) or why it has none.
  // The last rounds as columns from zero, oldest to newest, the newest in full colour, each over its round's number; pointing
  // at one says its figure. Only with three rounds or more that have a figure; a round without one leaves its place empty: a
  // mark there would read as 0. The usual, where there is one, is a dashed line across them at its own height. One round far
  // past all the others (over four times the next) would flatten them to nothing: its column fades out at the top, under its
  // own figure (the owner, 23 Dec: a cut through it only looked broken).
  const cols = (vals, usual, names, fmt) => {
    const ys = vals.filter(v => v !== null); if (ys.length < 3) return '';
    const by = ys.slice().sort((a, b) => b - a), past = by[1] > 0 && by[0] > 4 * by[1], hi = (past ? Math.max(by[1], usual || 0) * 1.6 : Math.max(by[0], usual || 0)) || 1, none = vals.length - ys.length;
    const nums = names.map(n => (/(\d+)\s*$/.exec(n) || [])[1] || '');
    return '<span class="cols" role="img" aria-label="' + esc('The last ' + vals.length + ' rounds' + (none ? ', ' + none + ' without a figure' : '') + ': ' + vals.map((v, i) => (v === null ? '' : names[i] + ' ' + fmt(v))).filter(Boolean).join(', ')) + '">'
      + '<span class="plot">' + vals.map((v, i) => { const off = past && v === by[0];
        return '<span class="bc' + (i === vals.length - 1 ? ' now' : '') + '"' + (v === null ? '' : ' title="' + esc(names[i] + ': ' + fmt(v)) + '"') + '>' + (off ? '<b>' + esc(fmt(v).split(' ')[0].replace(/\.\d+$/, '')) + '</b>' : '') + (v === null ? '' : '<i class="col' + (off ? ' past' : '') + '" style="height:' + (off ? 100 : Math.max(4, v / hi * 100)).toFixed(1) + '%"></i>') + '</span>'; }).join('')
      + (usual > 0 ? '<span class="ul" style="bottom:' + (usual / hi * 100).toFixed(1) + '%"></span>' : '') + '</span>'
      + (nums.every(Boolean) ? '<span class="ns">' + nums.map((n, i) => '<span' + (i === nums.length - 1 ? ' class="now"' : '') + '>' + n + '</span>').join('') + '</span>' : '') + '</span>';
  };
  const money = v => '$' + v.toFixed(2);
  // The share of a round's input read from the prompt cache, where its transcripts were read.
  const cacheShare = r => { const c = r.cache; if (!c || typeof c !== 'object') return null; const rd = fig(c.read), all = (rd || 0) + (fig(c.written) || 0) + (fig(c.input) || 0); return rd !== null && all > 0 ? rd / all * 100 : null; };
  // Thinking, apart from the visible answer, where the transcripts the costs read gave it: its tokens, and its share of the
  // output of the same calls. What wasn't read says so (at least, never 0).
  const thinkOf = r => { const t = r.thinking; return t && typeof t === 'object' ? t : null; };
  const thinkNote = r => {
    const t = thinkOf(r); if (!t) return '';
    const tk = fig(t.tokens), o = fig(t.output), calls = num(t.calls) > 0 ? plural(t.calls, 'call') + ' didn’t report it' : '';
    return [tk !== null && o ? Math.round(tk / o * 100) + '% of ' + fmtTok(o) + ' written tokens' : '', num(t.missing) > 0 ? 'At least: ' + plural(t.missing, 'agent') + ' with no thinking figure' : '', calls].filter(Boolean).join(' · ');
  };
  // Each round's measures: null where nothing was recorded, which is never 0. More of any is worse, except waiting on
  // the reviewer (theirs to spend) and the list price (a way to compare, never money): shown, never marked. A figure that
  // can't be true is none, and its why is said: times out of order, or a weekly reading that went down.
  const SHORT = 'At least: some use couldn’t be read';
  const roundMeasures = b => {
    const span = (t0, t1) => (t1 >= t0 ? (t1 - t0) / 60000 : null);
    // Counted as the strip under it counts (whole minutes of the clock), and where there is a strip, its parts' very sum.
    const prep = r => {
      const T = timeOf(r); if (T) return T.all - sumOf(T.list.filter(x => x.k === 'waiting').map(x => x.m));
      const s0 = when(r.started), p1 = when(r.published), upTo = p1 || (r.current ? Date.now() : null), min = t => Math.floor(t / 60e3);
      return s0 && upTo ? (upTo >= s0 ? min(upTo) - min(s0) : null) : null;
    };
    const wait = r => { const p1 = when(r.published), a1 = when(r.answered); return p1 && a1 ? span(p1, a1) : p1 && r.current && !a1 ? span(p1, Date.now()) : null; };
    const pts = r => { const u0 = share(r.usageStart), u1 = share(r.usageEnd); return u0 !== null && u1 !== null && u1 >= u0 ? u1 - u0 : null; };
    const before = (a, z, why) => r => { const t0 = when(r[a]), t1 = when(r[z]); return t0 && t1 && t1 < t0 ? why : ''; };
    // Some agents' figures weren't recorded: the sum is at least that much, and says how many are missing.
    const least = (n, what) => (num(n) > 0 ? 'At least: ' + plural(n, 'agent') + ' ' + what : '');
    // An agent read only in part, or transcripts that couldn't be read: at least too.
    const short = r => (num(r.partial) > 0 ? SHORT : '');
    return [
      { key: 'prep', better: 'less', name: 'Time to prepare', icon: 'timer', f: prep, why: before('started', 'published', 'it shows as published before it started'), fmt: fmtMin, budget: (b.roundHours || 0) * 60, guess: r => r.startedGuessed === true, note: r => (r.startedGuessed === true ? 'Counted from when the last answers came in' : r.current && !when(r.published) ? 'So far' : ''), done: r => !!when(r.published) },
      { key: 'wait', better: 'less', name: 'Waiting on you', icon: 'user', f: wait, why: before('published', 'answered', 'it shows as answered before it was published'), fmt: fmtMin, budget: 0, unmarked: true, note: r => (r.current && when(r.published) && !when(r.answered) ? 'Still waiting' : ''), done: r => !!when(r.answered) },
      { key: 'tokens', better: 'less', name: 'Tokens', icon: 'coins', f: r => fig(r.tokens), fmt: fmtTok, budget: b.roundTokens || 0, note: r => { const c = r.cache && typeof r.cache === 'object' ? fig(r.cache.read) : null; return [c ? 'Plus ' + fmtTok(c) + ' reused' : '', least(r.tokensMissing, 'not recorded'), short(r)].filter(Boolean).join(' · '); }, done: r => !r.current },
      { key: 'weekly', better: 'less', name: 'Weekly limit used', icon: 'gauge', f: pts, why: r => (share(r.usageStart) !== null && share(r.usageEnd) !== null && r.usageEnd < r.usageStart ? 'the weekly limit reset during it' : ''), fmt: v => Math.round(v * 10) / 10 + '%', budget: b.roundPoints || 0, note: () => '', done: r => share(r.usageEnd) !== null },
      { key: 'usd', better: 'less', name: 'Money', icon: 'dollar', f: r => fig(r.usd), fmt: money, budget: b.roundUsd || 0, note: () => '', done: r => !r.current },
      { key: 'list', better: 'less', name: 'Cost', icon: 'tag', f: r => fig(r.listUsd), fmt: money, budget: 0, unmarked: true, about: 'At API list price, not your bill', note: r => [least(r.listMissing, 'not priced'), short(r)].filter(Boolean).join(' · '), done: r => !r.current },
      // Thinking (from the same transcripts), beside the cost: shown, never marked; more of it isn't worse in itself.
      { key: 'think', name: 'Thinking', icon: 'sparkle', f: r => { const t = thinkOf(r); return t ? fig(t.tokens) : null; }, fmt: fmtTok, budget: 0, unmarked: true, about: 'Hidden reasoning, counted in what was written', note: thinkNote, done: r => !r.current },
      // The prompt cache (from the transcripts the costs read): its share is shown, never marked.
      { key: 'cache', better: 'more', pts: true, name: 'Prompt cache', icon: 'layers', f: cacheShare, fmt: v => Math.round(v) + '%', budget: 0, unmarked: true, note: () => '', done: r => !r.current },
    ];
  };
  // After a break (Claude changed models, say) older rounds say nothing about the usual: only those since are compared.
  const sinceBreak = rounds => { const i = rounds.findIndex(r => r.break); return i < 0 ? rounds : rounds.slice(0, i + 1); };
  const rName = r => String(r.title || r.id || 'A round');
  // The usual is the median of the rounds before this one, three or more of them with a figure: with the round itself among
  // them, it was often its own usual (the owner, 23 Dec). A likely start is never weighed.
  // Nor is a figure that is only part of what the round took, or, for tokens, one counted the other way (with cache reads
  // told apart, or not): a usual made of those would call a whole round dear, or cheap, for nothing.
  const PARTIAL = { tokens: 'tokensMissing', list: 'listMissing', cache: '' };
  const wholeOf = (m, r) => m.f(r) !== null && !(m.guess && m.guess(r)) && !(Object.hasOwn(PARTIAL, m.key) && (num(r.partial) > 0 || num(r[PARTIAL[m.key]]) > 0));
  const alike = (m, p, q) => m.key !== 'tokens' || (cacheShare(p) !== null) === (cacheShare(q) !== null);
  const usualOf = (rounds, m) => median(rounds.slice(1).map(r => (wholeOf(m, r) && alike(m, r, rounds[0]) ? m.f(r) : null)));
  // The likely cause of a cache miss, read off its transcript (supersteward.py's cache_of).
  const CACHE_CAUSE = { compacted: 'the conversation was compacted', model: 'the model changed', speed: 'fast mode was turned on or off', upgrade: 'the app was updated', idle: 'it sat idle longer than the cache lasts' };
  const cacheWords = (R, now) => {
    const c = R.cache && typeof R.cache === 'object' ? R.cache : null; if (!c) return [];
    const n = num(c.misses) || 0, lm = c.lastMiss && typeof c.lastMiss === 'object' ? c.lastMiss : null, warm = when(c.warmUntil), out = [];
    out.push(esc(plural(n, 'miss', 'misses')) + (n && lm ? esc(CACHE_CAUSE[lm.cause] ? '; the last likely because ' + CACHE_CAUSE[lm.cause] : '; the cause of the last isn’t known') : ''));
    if (warm && R.current) out.push(warm > now ? stamp(warm, 'Warm until ', sentWhen(warm)) : stamp(warm, 'Cold since ', sentWhen(warm)));
    if (num(c.missing) > 0) out.push(esc(plural(c.missing, 'agent') + ' not read from a transcript'));
    return out;
  };
  // The Auto mode server row, as /status shows it: Enabled while the server's checks decide; Disabled once the session
  // makes its own classifier requests, billed as token usage.
  const AUTO = { enabled: ['Enabled', '', 'The server’s checks decide this session’s actions: no classifier requests of its own'],
    disabled: ['Disabled', '', 'The session makes its own classifier requests, billed as token usage'], off: ['Off', '', 'The session isn’t in auto mode'] };
  // A heading's or a figure's icon: bare, in its part's colour, never in a box (the owner, 23 Dec).
  const hi = (n, mark) => '<span class="hi"' + (mark ? ' data-mark="' + mark + '"' : '') + ' aria-hidden="true">' + ic(n) + '</span>';
  // A part of a round: its heading is a bar as wide as the part, which opens and closes it on a tap anywhere along it; what
  // it holds is said at the bar's end. What it did starts open and the rest closed; what the reviewer opens or closes is
  // kept for the visit.
  const partOf = (cls, R, icon, title, hint, inner) => {
    const id = 'part:' + cls + '-' + hash(R.id), open = detailsState.has(id) ? detailsState.get(id) : cls === 'did', h = 'h-' + cls + '-' + hash(R.id);
    return '<section class="part ' + cls + '" aria-labelledby="' + h + '"><details class="fold-p" data-id="' + id + '" data-was="' + (open ? 'open' : 'closed') + '"' + (open ? ' open' : '') + '><summary>' + hi(icon) + '<h3 id="' + h + '">' + title + '</h3>' + (hint ? '<span class="hint">' + esc(hint) + '</span>' : '') + ICON.chev + '</summary><div class="part-b">' + inner + '</div></details></section>';
  };
  // A share of a whole as a small ring, beside the figure that says it.
  const ring = q => '<svg class="ring" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6"/><circle class="on" cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="' + Math.max(0, Math.min(100, q)).toFixed(1) + ' 100"/></svg>';
  // A task's share of its round as a small pie, filled from the top; the figure stands beside it.
  const pie = q => '<svg class="pie" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="8"/><circle class="on" cx="8" cy="8" r="4" pathLength="100" stroke-dasharray="' + Math.max(0, Math.min(100, q)).toFixed(1) + ' 100"/></svg>';
  // Will the week's limit last? The pace is the last reading over the time from the week's start (seven days before it
  // resets) to that reading, and nothing is said on less than it can be told from: a known reset, a reading from this week
  // no more than a day old, and a day of the week or a tenth of the limit behind it.
  const paceOf = () => {
    const w = progressRec.weekly, end = w ? when(w.resetsAt) : null, at = w ? when(w.at) : null, p = w ? share(w.percent) : null, now = Date.now();
    if (end === null || at === null || !p || end <= now || at > now || now - at > DAY) return null;
    const from = end - WEEK, gone = at - from; if (gone <= 0 || (gone < DAY && p < 10)) return null;
    return { p, from, end, gone, to: Math.min(100, p * WEEK / gone), out: from + gone * 100 / p };
  };
  // A day of this week by its name, in the reader's own language and time zone; today is today.
  const weekday = t => { const name = d => d.toLocaleDateString(undefined, { weekday: 'long' }), d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? stamp(t, '', 'today') : stamp(t, name(d) === name(now) ? 'next ' : 'on ', name(d)); };
  const paceLine = P => {
    const line = (tone, html) => '<p class="wk-p"' + (tone ? ' data-tone="' + tone + '"' : '') + '>' + html + '.</p>';
    if (P.p >= 100) return line('bad', 'All of it is used until it resets ' + weekday(P.end));
    const h = Math.round((P.end - P.out) / 36e5), gap = h < 1 ? 'less than an hour' : h < 24 ? plural(h, 'hour') : plural(Math.round((P.end - P.out) / DAY), 'day'), q = Math.min(99, Math.round(P.to));
    return (P.out < P.end ? line('bad', 'At this pace it ' + (P.out <= Date.now() ? 'has run out by now' : 'runs out ' + weekday(P.out)) + ', ' + gap + ' before it resets') : line('', 'At this pace about ' + q + '% is used when it resets ' + weekday(P.end)))
      + '<p class="wk-b">Worked out from the last reading: ' + pcOf(P.p) + ' after ' + spoken(fmtMin(P.gone / 60e3), minWords(P.gone / 60e3)) + ' of this week.</p>';
  };
  // The week's limit as one bar: what was used before the round, what the round added and what it left (neither is known
  // while it is under way), and a mark where the page starts to warn (75 and 90%, as the header's chip does). Nothing when it reset.
  // In the newest round it goes on to what was used since and, hatched, to where the pace ends; where that round's own
  // figures are of an earlier week, or it has none, this week has a bar of its own.
  const WARN_AT = [75, 90], pcOf = v => Math.round(v * 10) / 10 + '%';
  const weekBar = (R, P) => {
    const u0 = share(R.usageStart), u1 = share(R.usageEnd), own = u0 !== null && (u1 === null || u1 >= u0), end = u1 ?? u0, here = !!P && own && when(R.started) >= P.from;
    if (here && P.p < end) P = null;         // the round's own reading is the newer one: a pace from the older would be wrong
    // Each part: its kind, its name, how much, and its words for a screen reader.
    const draw = (parts, left, pace, under) => {
      let from = 0; const seg = (s, w) => { const h = w > 0 ? '<i data-s="' + s + '" style="left:' + from + '%;width:' + w + '%"></i>' : ''; from += w; return h; };
      const bar = parts.map(([s, , v]) => seg(s, v)).join('') + (pace ? seg('pace', pace.to - from) : ''), li = (k, n, v) => '<li><i data-s="' + k + '"></i>' + n + (v === undefined ? '' : ' <b>' + pcOf(v) + '</b>') + '</li>';
      return '<div class="wk"><div class="wk-t" role="img" aria-label="' + esc('The week’s limit: ' + parts.map(([, , v, w]) => pcOf(v) + ' ' + w).join(', ') + (left === null ? '' : ', ' + pcOf(left) + ' left')) + '">' + bar + WARN_AT.map(w => '<u style="left:' + w + '%"></u>').join('') + '</div>'
        + '<ul class="wk-k" aria-hidden="true">' + parts.map(([k, n, v]) => li(k, n, v)).join('') + (left === null ? '' : li('left', 'Left', left)) + (pace && pace.to > pace.p ? li('pace', 'At this pace') : '') + '</ul>' + (under || '') + '</div>';
    };
    const parts = own ? [['was', 'Before this round', u0, 'used before this round'], ...(u1 === null ? [] : [['now', 'This round', u1 - u0, 'in it']])] : [];
    if (P && here) return draw(P.p > end ? [...parts, u1 === null ? ['since', 'Since it began', P.p - end, 'since it began'] : ['since', 'Since then', P.p - end, 'since then']] : parts, 100 - P.p, P, paceLine(P));
    return (own && !(P && u1 === null) ? draw(parts, u1 === null ? null : 100 - u1) : '') + (P ? draw([['now', 'This week:', P.p, 'used so far this week']], 100 - P.p, P, paceLine(P)) : '');
  };
  // Where a round's time went, from its start to the answers (supersteward.py's round_time, whole minutes that add up to
  // it): one strip, and a line for each part with its time and share. The words carry it; the strip shows it. A wait not
  // over yet counts on to now, and moves on with the clock (retime). Days only from three on, so that the minutes still
  // add up as shown.
  const TIME_PARTS = [['working', 'Working'], ['checking', 'Being checked'], ['none', 'Nothing recorded'], ['waiting', 'Waiting on you']];      // the wait last, as it came, over the lanes' own band for it
  const timeOf = R => {
    const T = R.time && typeof R.time === 'object' ? { ...R.time } : null, whole = v => Number.isInteger(v) && v >= 0, p1 = when(R.published), open = !!T && !whole(T.waiting); if (!T) return null;
    if (open) { if (T.waiting != null || !R.current || when(R.answered)) return null; T.waiting = p1 ? Math.max(0, Math.floor(Date.now() / 60e3) - Math.floor(p1 / 60e3)) : 0; }
    if (!TIME_PARTS.every(([k]) => whole(T[k])) || !(T.working + T.checking)) return null;
    const list = TIME_PARTS.filter(([k]) => T[k] > 0).map(([k, name]) => ({ k, name, m: T[k] })), all = sumOf(list.map(x => x.m));
    // Whole percents that add up to 100: the largest remainders take what rounding down leaves.
    list.forEach(x => { x.q = Math.floor(x.m / all * 100); }); const rest = 100 - sumOf(list.map(x => x.q));
    list.slice().sort((a, b) => b.m / all * 100 - b.q - (a.m / all * 100 - a.q)).slice(0, rest).forEach(x => { x.q++; });
    return { list, all, on: open && !!p1, sub: !open ? 'From its start to your answers' : p1 ? 'From its start until now' : 'From its start to the last update' };
  };
  const timeWords = (all, m, full) => {
    const days = all >= 3 * 1440;
    return [[days ? Math.floor(m / 1440) : 0, 'd', 'day'], [Math.floor((days ? m % 1440 : m) / 60), 'h', 'hour'], [m % 60, 'm', 'minute']].filter(([n]) => n).map(([n, s, w]) => (full ? plural(n, w) : n + s)).join(full ? ' ' : NB);
  };
  const timeSay = (T, m) => spoken(timeWords(T.all, m), timeWords(T.all, m, true));
  const timeShare = (T, x) => (!x.q ? 'under 1%' : x.q === 100 && T.list.length > 1 ? 'over 99%' : x.q + '%');
  // The key under the strip: Time to prepare, the same figure as at the top of the round, then what it is made of, then
  // the wait beside it. The two add up to the whole.
  const prepLine = T => {
    const own = T.list.filter(x => x.k !== 'waiting'), m = sumOf(own.map(x => x.m));
    return '<li class="tw-p"><span class="n">Time to prepare</span><span class="v">' + spoken(fmtMin(m), minWords(m)) + '</span><span class="s">' + timeShare(T, { q: sumOf(own.map(x => x.q)) }) + '</span></li>';
  };
  const timeParts = (T, cmp) => '<div class="tw-b" aria-hidden="true">' + T.list.map(x => '<i data-t="' + x.k + '" style="flex-grow:' + x.m + '"></i>').join('') + '</div><ul class="tw-k">' + prepLine(T)
    + T.list.map(x => '<li data-t="' + x.k + '"><i aria-hidden="true"></i><span class="n">' + x.name + '</span><span class="v">' + timeSay(T, x.m) + '</span><span class="s">' + timeShare(T, x) + '</span>' + (x.k === 'waiting' && cmp ? '<span class="cmp">' + cmp + '</span>' : '') + '</li>').join('') + '</ul>';
  let timeNow = null;      // what the strip still counting on says now: its parts, and how its wait compares
  const timeRow = (T, cmp) => statRow('time', 'timer', 'Where the time went', T.sub, timeSay(T, T.all), '', false, '', '<div class="tw"' + (T.on ? ' data-on' : '') + '>' + timeParts(T, cmp) + '</div>', true);
  // When each task ran: a lane a task, under the strip and between its two ends, from the very stretches the strip counts
  // (supersteward.py's round_lanes, in minutes from the round's start). The strip's lines name the colours; only checks is
  // also drawn slimmer, as the two hues are close. The wait on the reviewer is one band behind all of them. Nothing here
  // is guessed: no lane runs past the round's own time, and a round still waiting moves on with the strip (retime).
  const LANES_SHOWN = 6, STEPS = [1, 2, 3, 5, 10, 15, 20, 30, 60, 120, 180, 240, 360, 720, 1440, 2880, 5760, 10080, 20160, 40320], lanesOpen = new Set();
  const lanesOf = (R, T) => {
    const list = R.lanes && typeof R.lanes === 'object' && Array.isArray(R.lanes.list) ? R.lanes.list : [], from = when(R.started); if (!T || from === null) return null;
    const wait = T.list.find(x => x.k === 'waiting'), own = T.all - (wait ? wait.m : 0), byId = new Map(workItems().map(x => [x.id, x])), whole = Number.isInteger;
    const cut = (v, k) => (Array.isArray(v) ? v : []).filter(q => Array.isArray(q) && whole(q[0]) && whole(q[1]) && q[0] >= 0 && q[0] < q[1] && q[1] <= own).map(([a, z]) => ({ a, z, k }));
    const rows = list.filter(l => l && byId.has(l.id)).map(l => ({ x: byId.get(l.id), before: l.before === true, after: l.after === true, ran: [...cut(l.working, 'working'), ...cut(l.checking, 'checking')].sort((p, q) => p.a - q.a) })).filter(l => l.ran.length);
    if (rows.length < 2) return null;
    rows.forEach(l => { l.m = sumOf(l.ran.map(q => q.z - q.a)); l.in = rows.some(o => o.x.id === l.x.parent && o !== l); });
    // A wait longer than the round's own time is drawn no longer than it, with a break, so the lanes keep half the width.
    const all = Math.min(T.all, 2 * own), pub = when(R.published);
    return { R, rows, own, all, to: T.all, short: all < T.all, open: !when(R.answered), pub, more: fig(R.lanes.more) || 0, untold: fig(R.lanes.untold) || 0, after: R.lanes.after === true, t0: Math.floor(from / 60e3) * 60e3 };
  };
  // What ran side by side and what ran alone, in a sentence: only what the lanes show, a helper with its parent as one
  // task (as the round counts them), and nothing where some aren't listed or never had their times kept. Work that went
  // on during the wait isn't drawn, so then the sentence is only of the time before it; work begun before the round is cut
  // to its start, and that is said too.
  const lanesSay = L => [lanesRan(L), L.rows.some(l => l.before) ? 'Work begun earlier is drawn from the round’s start.' : ''].filter(Boolean).join(' ');
  const lanesRan = L => {
    // No number: the round's own count of its tasks is the one count (the owner, round 21).
    const gone = [L.untold ? 'Some tasks have no times recorded.' : '', L.more ? 'Some tasks that ran aren’t listed on this page any more.' : ''].filter(Boolean);
    if (gone.length) return gone.join(' ');
    const tasks = L.rows.filter(l => !l.in).map(l => { const kids = L.rows.filter(o => o.in && o.x.parent === l.x.id); return { l, kids, ran: [l, ...kids].flatMap(o => o.ran) }; }), n = tasks.length, cuts = [...new Set(tasks.flatMap(t => t.ran.flatMap(q => [q.a, q.z])))].sort((p, q) => p - q), beside = new Set(); let run = null, best = null, most = 0;
    if (n < 2) return '';
    const on = (xs, m) => xs.some(q => q.a <= m && m < q.z);
    cuts.slice(1).forEach((z, i) => {
      const a = cuts[i], now = tasks.filter(t => on(t.ran, a)); if (now.length > 1) now.forEach(t => beside.add(t)); most = Math.max(most, now.length);
      const same = run && now[0] === run.t; run = now.length !== 1 ? null : { t: now[0], m: (same ? run.m : 0) + z - a, help: new Set([...(same ? run.help : []), ...now[0].kids.filter(k => on(k.ran, a))]) };      // help: the helpers that ran in it, drawn beside it
      if (run && (!best || run.m > best.m)) best = run;
    });
    const kin = !beside.size && cuts.some(a => L.rows.filter(l => on(l.ran, a)).length > 1);
    const say = (kin ? 'Nothing ran side by side but a task and its helpers' : !beside.size ? 'No two tasks ran at the same time' : (beside.size < n ? beside.size + ' of the ' + n : n === 2 ? 'Both' : 'All ' + n) + ' tasks that ran ' + (most < beside.size ? 'overlapped, up to ' + most + ' at a time' : 'were side by side'))
      + (best && best.m >= 5 ? '; the longest stretch' + (beside.size ? ' alone' : '') + ' was “' + best.t.l.x.title + '”' + (best.help.size ? ' with its ' + (best.help.size > 1 ? 'helpers' : 'helper') : '') + ', ' + timeWords(L.to, best.m) : '') + '.';
    return L.after ? 'Before it was published, ' + say[0].toLowerCase() + say.slice(1) : say;
  };
  // Clock times under the lanes, in the reviewer's own time: the closest round step that leaves four at most, clear of each
  // other on a phone (PHONE wide; on the narrowest, SMALL, the ones that no longer fit give way). Each is a time the clock
  // showed, also where it was put forward or back during the round, and takes the room its words were measured to take. The
  // end is named where the round goes on or its wait is cut short: a time that would touch that name isn't drawn, nor is one
  // past the break. A round over more than a day names the day.
  const PHONE = 271, SMALL = 214, CLEAR = 8, HANG = 28;
  const laneWide = (() => {
    const seen = new Map(), wide = words => {
      if (!seen.has(words)) {
        const e = document.createElement('div'); e.className = 'lane-x'; e.setAttribute('aria-hidden', 'true'); e.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;white-space:nowrap'; e.textContent = words;
        document.body.append(e); seen.set(words, Math.ceil(e.getBoundingClientRect().width)); e.remove();
      }
      return seen.get(words);
    };
    wide.anew = () => seen.clear(); return wide;
  })();
  const laneDate = (L, m) => new Date(L.t0 + m * 60e3), laneDay = (L, m) => (L.to < 6 * 1440 ? laneDate(L, m).toLocaleDateString(undefined, { weekday: 'short' }) : day(+laneDate(L, m)));
  const laneTicks = L => {
    const t0 = L.t0 / 60e3, off = t => new Date(t * 60e3).getTimezoneOffset(), days = L.to > 1440, room = L.short ? L.all * .62 : L.all, clock = m => hm(laneDate(L, m)).replace(/:00(?=\s?[AP]M)/i, '');
    const tick = (m, words, sub) => ({ m, words, sub, w: Math.max(laneWide(words), sub ? laneWide(sub) : 0) });
    const end = L.open ? tick(L.all, L.pub ? 'Now' : 'Last update', '') : L.short ? { ...tick(L.all, clock(L.to), days ? laneDay(L, L.to) : ''), at: L.to } : null;
    const box = (x, P) => { const c = Math.max(x.w / 2 - HANG, Math.min(x.m / L.all * P, P - x.w / 2)); return [c - x.w / 2, c + x.w / 2]; };
    // Which of them stand clear, from the left, of the one before and of the end's name.
    const clear = (xs, P) => { let edge = -Infinity; return xs.map(x => { const [l, r] = box(x, P), byEnd = !!end && r > P - end.w - CLEAR, ok = !byEnd && l >= edge + CLEAR; if (ok) edge = r; return { ok, byEnd }; }); };
    for (const s of STEPS) {
      if (room / s > 6) continue;
      // What the clock showed, in minutes: each round one, at the moment or two it was shown (never, where it was skipped).
      const at = []; for (let w = Math.ceil((t0 - off(t0) - 180) / s) * s; w <= t0 + room - off(t0 + room) + 180; w += s) at.push(...[...new Set([w + off(w + off(t0) - 1440), w + off(w + off(t0) + 1440)])].filter(t => t - off(t) === w && t >= t0 && t <= t0 + room).map(t => t - t0));
      at.sort((p, q) => p - q); const many = at.some(m => laneDate(L, m).toDateString() !== laneDate(L, at[0]).toDateString());
      const xs = at.map((m, i) => tick(m, s >= 1440 ? day(+laneDate(L, m)) : clock(m), days && s < 1440 && (many || !i) ? laneDay(L, m) : '')), fit = clear(xs, PHONE), named = xs.filter((x, i) => fit[i].ok);
      // Only the last may give way, where it is held in from the edge.
      if (named.length > 4 || fit.some((f, i) => !f.ok && !f.byEnd && i < xs.length - 1)) continue;
      const few = clear(named, SMALL); return { end, named: named.map((x, i) => ({ ...x, few: !few[i].ok })) };
    }
    return { end, named: [] };
  };
  const laneAxis = (L, K) => {
    const words = x => '<b>' + esc(x.words) + '</b>' + (x.sub ? '<small>' + esc(x.sub) + '</small>' : ''), time = (m, x) => '<time datetime="' + laneDate(L, m).toISOString() + '" title="' + esc(exact(+laneDate(L, m))) + '">' + words(x) + '</time>';
    return K.named.map(x => '<span data-x="' + (x.m / L.all).toFixed(4) + '"' + (x.few ? ' data-few' : '') + ' style="--x:' + (x.m / L.all * 100).toFixed(3) + '%;--w:' + x.w + 'px">' + time(x.m, x) + '</span>').join('')
      + (K.end ? '<span data-x="1" data-end>' + (K.end.at === undefined ? words(K.end) : time(K.end.at, K.end)) + '</span>' : '');
  };
  const laneLines = (L, K) => K.named.map(x => '<i class="lane-g"' + (x.few ? ' data-few' : '') + ' style="left:' + (x.m / L.all * 100).toFixed(3) + '%"></i>').join('') + '<i class="lane-w"></i>' + (L.open ? '<i class="lane-n"></i>' : '');
  // What is heard: each clock time, with its day in a round over more than one, said again only when it is another day.
  const laneTo = (L, a, z) => { const at = m => (L.to > 1440 ? laneDay(L, m) + ' ' : '') + hm(laneDate(L, m)), same = laneDate(L, a).toDateString() === laneDate(L, z).toDateString(); return [at(a), same ? hm(laneDate(L, z)) : at(z)]; };
  const lanesHear = L => {
    const [from, to] = laneTo(L, 0, L.to), [out, back] = laneTo(L, L.own, L.to);
    return 'When each task ran' + (L.after ? ' before the round was published' : '') + ', from ' + from + (L.pub && L.to > L.own ? '. It waited on you from ' + out + (L.open ? ' until now' : ' to ' + back) : ' to ' + to);
  };
  const laneGoing = (L, l, q) => L.open && !L.pub && q.z === L.own && (l.x.status === 'working' || l.x.status === 'review');
  // Work outside what is drawn is heard last, apart from the times: "20 minutes before it was published" would be a time of its own.
  const laneMore = l => (l.before || l.after ? ', and also ' + (l.before ? 'before the round began' + (l.after ? ' and after it was published' : '') : 'after the round was published') : '');
  const laneHear = (L, l) => l.x.title + ': ' + timeWords(L.to, l.m, true) + ', ' + l.ran.map(q => { const [a, z] = laneTo(L, q.a, q.z); return (q.k === 'checking' ? 'checked ' : 'worked on ') + a + ' to ' + (laneGoing(L, l, q) ? 'the last update' : z); }).join(', ') + laneMore(l);
  const laneRow = (L, l) => {
    // The shortest last, so that a minute's work is never under the hour beside it.
    const bars = l.ran.map((q, i) => ({ q, m: q.z - q.a, gap: l.ran[i + 1] && l.ran[i + 1].a === q.z })).sort((p, q) => q.m - p.m);
    return '<li class="lane-r"' + (l.in ? ' data-in' : '') + '><a href="#work" data-act="to-work" data-id="' + esc(l.x.id) + '" title="' + esc(l.x.title) + '" aria-label="' + esc(laneHear(L, l)) + '"><span class="lane-t">' + esc(l.x.title) + '</span><span class="lane-m">' + esc(timeWords(L.to, l.m)) + '</span><span class="lane-l">'
      + bars.map(({ q, m, gap }) => '<i data-t="' + q.k + '"' + (gap ? ' data-gap' : '') + (laneGoing(L, l, q) ? ' data-on' : '') + ' style="--a:' + q.a + ';--m:' + m + '"></i>').join('') + '</span></a></li>';
  };
  const laneAll = helpers => { const k = helpers.filter(Boolean).length; return 'Show all ' + plural(helpers.length - k, 'task') + (k ? ' and ' + plural(k, 'helper') : ''); }, LANE_CUT = 'The wait isn’t drawn at its full length.';
  let lanesNow = null;       // the lanes of a round still waiting, as they stand now
  const lanesRow = L => {
    const id = 'lanes-' + hash(L.R.id), open = lanesOpen.has(id), n = L.rows.length, li = xs => xs.map(l => laneRow(L, l)).join(''), say = lanesSay(L), K = laneTicks(L);
    return '<li class="stat" data-m="lanes">' + hi('bars') + '<div class="stat-l"><b>When each task ran</b>' + (say ? '<small>' + esc(say) + '</small>' : '') + '</div>'
      + '<div class="lanes"' + (L.open && L.pub ? ' data-on' : '') + (L.short ? ' data-cut' : '') + ' style="--all:' + L.all + ';--own:' + L.own + '"><div class="lane-b"><div class="lane-gs" aria-hidden="true">' + laneLines(L, K) + '</div><ol aria-label="' + esc(lanesHear(L)) + '">' + li(L.rows.slice(0, LANES_SHOWN)) + '</ol>'
      + (n > LANES_SHOWN ? '<ol class="lane-more" id="' + id + '" aria-label="The other tasks"' + (open ? '' : ' hidden') + '>' + li(L.rows.slice(LANES_SHOWN)) + '</ol>' : '') + '</div><div class="lane-x" aria-hidden="true">' + laneAxis(L, K) + '</div><p class="lane-s"' + (L.short ? '' : ' hidden') + '>' + LANE_CUT + '</p>'
      + (n > LANES_SHOWN ? '<button type="button" class="btn ghost small toggle" data-act="lanes-all" aria-expanded="' + open + '" aria-controls="' + id + '">' + ic('down', open ? 'flip' : '') + '<span>' + (open ? 'Show fewer' : laneAll(L.rows.map(l => l.in))) + '</span></button>' : '') + '</div></li>';
  };
  const allLanes = b => {
    const id = b.getAttribute('aria-controls'), box = document.getElementById(id), open = !lanesOpen.has(id); if (open) lanesOpen.add(id); else lanesOpen.delete(id);
    box.hidden = !open; b.setAttribute('aria-expanded', open); $('svg', b).classList.toggle('flip', open); $('span', b).textContent = open ? 'Show fewer' : laneAll($$('.lane-r', b.closest('.lanes')).map(r => r.hasAttribute('data-in'))); if (open) plays(box.parentElement);
  };
  // A minute on: the same rows, over a longer round, whose times are written and heard anew as it passes a day, then three.
  const moveLanes = () => {
    const el = lanesNow && $('.lanes[data-on]', views.work), L = el && lanesNow(); if (!L) return;
    const K = laneTicks(L), put = (e, k, v) => { if (e && e[k] !== v) e[k] = v; }, hear = (e, v) => { if (e.getAttribute('aria-label') !== v) e.setAttribute('aria-label', v); };
    const draw = () => {
      el.style.setProperty('--all', L.all); el.toggleAttribute('data-cut', L.short);
      put($('.lane-gs', el), 'innerHTML', laneLines(L, K)); put($('.lane-x', el), 'innerHTML', laneAxis(L, K)); put($('.lane-s', el), 'hidden', !L.short); put($('.stat-l small', el.closest('.stat')), 'textContent', lanesSay(L));
    };
    // The minute that brings a line in, under the lanes or for the days, moves nothing that is being read, and waits for the
    // next one while a finger is down.
    const line = el.hasAttribute('data-cut') !== L.short || !$('.lane-x small', el) === K.named.some(x => x.sub); if (line && handsOn()) return;
    if (line) holdPlace(draw); else draw();
    hear($('ol', el), lanesHear(L));
    const rows = new Map($$('.lane-r > a', el).map(a => [a.dataset.id, a])); L.rows.forEach(l => { const a = rows.get(l.x.id); if (a) { put($('.lane-m', a), 'textContent', timeWords(L.to, l.m)); hear(a, laneHear(L, l)); } });
  };
  const statRow = (key, icon, name, sub, value, tone, none, mark, under, html) => '<li class="stat" data-m="' + key + '">' + hi(icon) + '<div class="stat-l"><b>' + esc(name) + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>'
    + '<span class="stat-v"' + (tone ? ' data-tone="' + tone + '"' : '') + (none ? ' data-none' : '') + '>' + (mark || '') + (html ? value : esc(value)) + '</span>' + (under || '') + '</li>';
  // A big figure: its unit and its cents step back, so the number is what is read first.
  const bigFig = v => esc(v).replace(/(\d)([a-zA-Z]+)/g, '$1<i>$2</i>').replace(/(\.\d\d)$/, '<i class="c">$1</i>');
  const tileOf = (m, name, sub, chart, value, none, fig) => '<li class="tile-c" data-m="' + m.key + '"><p class="tc-l">' + hi(m.icon) + '<span>' + esc(name || m.name) + '</span></p>'
    + '<p class="tc-f"><span class="stat-v"' + (none ? ' data-none' : fig) + '>' + (none ? esc(value) : bigFig(value)) + '</span></p>' + (sub ? '<p class="tc-s">' + sub + '</p>' : '') + chart + '</li>';
  // A table whose columns stay aligned at any width: a grid (on a phone, a row's name and its last figure on one line, the
  // other figures under it, each over its name). Its roles are said outright, as a table laid out as a grid loses them.
  const NOREC = '<span class="v" data-none>Not recorded</span>';
  const SKIP = {};           // a column the cell before it spans
  const tableOf = (cls, label, heads, rows) => '<table class="tb ' + cls + '" role="table" aria-label="' + esc(label) + '"><thead role="rowgroup"><tr role="row">'
    + heads.map(([k, h, i]) => '<th role="columnheader" scope="col" data-h="' + k + '">' + (i ? ic(i) : '') + esc(h) + '</th>').join('') + '</tr></thead><tbody role="rowgroup">'
    + rows.map(r => '<tr role="row"' + (r.attr || '') + '>' + heads.map(([k, h], i) => (r[k] === SKIP ? '' : i ? '<td role="cell" data-c="' + k + '"' + (r[k]?.span ? ' colspan="' + r[k].span + '" aria-colspan="' + r[k].span + '" style="grid-column:span ' + r[k].span + '"' : '') + '>' + (r[k] === null || r[k] === undefined ? NOREC : r[k].html || '<span class="v">' + esc(r[k]) + '</span>') + '<span class="u" aria-hidden="true">' + esc(r[k]?.unit || h) + '</span></td>'
      : '<th role="rowheader" scope="row" data-c="name">' + r[k] + '</th>')).join('') + '</tr>').join('') + '</tbody></table>';
  const plainV = v => ({ html: '<span class="v" data-none>' + esc(v) + '</span>' });
  // Where a round went: its parts, in one order everywhere, the cheapest token first. Their colours pass the usual colour-blind
  // checks side by side (page.css), and never stand alone: a row beside the bars names each and gives its figures.
  const PARTS = [['read', 'Reused', 'Already saved, on each call'], ['write', 'Saved for reuse', 'Kept for later calls'], ['input', 'Read for the first time', 'Sent new'], ['output', 'Written', 'Everything written back']];
  const partsOf = o => { if (!o || typeof o !== 'object') return null; const v = PARTS.map(([k]) => fig(o[k])); return v.some(x => x === null) ? null : v; };
  const sumOf = xs => xs.reduce((n, x) => n + x, 0);
  // A price that rounds to nothing for tokens there were is under a cent, never $0.00.
  const priceOf = (v, tokens) => (v > 0 && v < .005 || v === 0 && tokens > 0 ? 'Under 1¢' : money(v));
  const pctOf = (v, all) => { const q = v / all * 100; return q > 0 && q < 1 ? 'under 1%' : Math.round(q) + '%'; };
  // One bar over its own whole: every part as wide as its share, thinking as a hatched foot inside the output. A share is printed where it fits (a narrower one only on a
  // wider screen); the rest are read in the table.
  const barOf = (ks, which, v, rest, think) => { const all = sumOf(v) + rest; return '<div class="pbar" data-b="' + which + '">' + ks.map(i => { const k = PARTS[i][0], q = v[i] / all; return v[i] > 0 ? '<span data-p="' + k + '" style="flex-grow:' + (q * 1000).toFixed(3) + '">' + (q >= .07 ? '<b' + (q < .14 ? ' class="wide"' : '') + '><em>' + PARTS[i][1] + ' </em>' + Math.round(q * 100) + '%</b>' : '') + (k === 'output' && think > 0 ? '<i class="in" style="width:' + (Math.min(1, think / v[i]) * 100).toFixed(1) + '%"></i>' : '') + '</span>' : ''; }).join('')
    + (rest > 0 ? '<span data-p="rest" style="flex-grow:' + (rest / all * 1000).toFixed(3) + '"></span>' : '') + '</div>'; };
  // The ribbons: each part's share of the tokens flowing into its share of the price. Their edges are the bars' own, the
  // 2 px gaps included, so they meet at any width with nothing measured.
  const ribbons = (ks, T, U) => {
    const n = ks.length, edge = v => { const all = sumOf(ks.map(i => v[i])), out = []; let at = 0; ks.forEach((i, j) => { const a = at / all; at += v[i]; const z = at / all; out.push([[a, 2 * j - 2 * (n - 1) * a], [z, 2 * j - 2 * (n - 1) * z]]); }); return out; };
    const top = edge(T), low = edge(U), N = 14;
    return '<div class="ribs">' + ks.map((i, j) => {
      const side = (q, up) => Array.from({ length: N + 1 }, (_, s) => { const y = (up ? N - s : s) / N, e = y * y * (3 - 2 * y), a = top[j][q], z = low[j][q]; return 'calc(' + ((a[0] + (z[0] - a[0]) * e) * 100).toFixed(3) + '% + ' + (a[1] + (z[1] - a[1]) * e).toFixed(2) + 'px) ' + (y * 100).toFixed(1) + '%'; });
      return '<i class="rib" data-p="' + PARTS[i][0] + '" style="clip-path:polygon(' + [...side(0), ...side(1, true)].join(',') + ')"></i>';
    }).join('') + '</div>';
  };
  // What one round spent, by part; null when it recorded neither tokens nor a price by part.
  const whereOf = R => {
    const S = R && R.spent && typeof R.spent === 'object' ? R.spent : null; if (!S) return null;
    const T = partsOf(S.tokens), U = partsOf(S.usd), rest = fig(S.rest) || 0, unread = fig(S.unread) || 0, bare = fig(S.unpriced) || 0, part = num(R.partial) > 0; if (!T && !U && !rest) return null;
    const allT = T ? sumOf(T) : 0, allU = (U ? sumOf(U) : 0) + rest, th = thinkOf(R), tk = th ? fig(th.tokens) : null, tu = fig(S.thinkingUsd);
    // The two bars hold the same agents only when every one read has a price, by part.
    const same = !!T && !!U && allT > 0 && allU > 0 && !rest && bare === unread;
    const top = same ? U.indexOf(Math.max(...U)) : -1;
    const lead = same ? PARTS[top][1] + ' cost the most: ' + pctOf(U[top], allU) + ' of the cost, from ' + pctOf(T[top], allT) + ' of the tokens.' : '';
    const gaps = [unread ? 'At least: ' + plural(unread, 'agent') + ' not read from a transcript' : '', part ? SHORT : '', bare > unread ? plural(bare - unread, 'agent') + ' not priced' : '', rest ? money(rest) + ' was priced before the parts were kept' : '',
      th && num(th.missing) > unread ? plural(th.missing - unread, 'agent') + ' with no thinking figure' : '', th && num(th.calls) > 0 ? plural(th.calls, 'call') + ' didn’t report thinking' : ''].filter(Boolean);
    // A part under a thousandth of both is too thin to draw (uncached input, most rounds): the table still says it. Where the
    // two bars are joined they hold the same parts.
    const ks = PARTS.map((x, i) => i).filter(i => (T && allT > 0 && T[i] / allT >= .001) || (U && allU > 0 && U[i] / allU >= .001));
    return { R, S, T, U, rest, unread, bare, part, allT, allU, th, tk, tu, same, lead, gaps, ks, ribbed: same && ks.every(i => T[i] > 0 && U[i] > 0) };
  };
  // What the panel's figure says of the whole or of one part: its name, the figure and what goes with it, in plain words.
  // A figure nobody recorded is said to be not recorded; one that holds less than was used says at least.
  const figureOf = (m, k) => {
    const { T, U, rest, allT, allU } = m, short = some => (some ? 'at least ' : ''), usd = some => short(m.bare || m.part || some), tok = some => short(m.unread || m.part || some);
    const price = (v, n) => (v === 0 && n > 0 ? 'under 1¢' : priceOf(v, n).replace('Under', 'under')), priced = (v, n) => (price(v, n).startsWith('under') ? '' : usd()) + price(v, n);
    const share = (v, all, n) => (v === 0 && n > 0 ? 'under 1%' : pctOf(v, all)), ofPrice = (v, n) => share(v, allU, n) + ' of the price', ofTok = v => pctOf(v, allT) + ' of the tokens';
    const priceKnown = !!U || rest > 0;
    if (k === 'all') return { name: 'All parts', fig: priceKnown ? usd() + money(allU) : tok() + fmtTok(allT) + ' tokens', sub: m.lead || (priceKnown && T ? fmtTok(allT) + ' tokens' : '') };
    if (k === 'rest') return { name: 'Not split', fig: usd() + money(rest), sub: ofPrice(rest) + ', priced before the parts were kept' };
    const think = k === 'thinking', i = PARTS.findIndex(x => x[0] === k);
    const u = think ? m.tu : U ? U[i] : null, n = think ? m.tk : T ? T[i] : null, name = think ? 'Thinking' : PARTS[i][1];
    const value = u !== null ? priced(u, n) : n !== null ? tok() + fmtTok(n) + ' tokens' : 'not recorded';
    const shares = u === null && n === null ? [] : [u !== null && allU > 0 ? ofPrice(u, n) : 'price not recorded', n !== null && allT > 0 ? ofTok(n) : 'tokens not recorded'];
    return { name, fig: value, sub: [...shares, think ? 'counted in Written' : ''].filter(Boolean).join(', ') };
  };
  const figureWords = f => [f.name, f.fig, f.sub].filter(Boolean).join(', ');
  const figureKeys = m => ['all', ...PARTS.map(x => x[0]), 'thinking', ...(m.rest ? ['rest'] : [])];
  // Each of those figures as a line of its own, the round's name first when it isn't this one. All lie on one another
  // (page.css), so picking a part or another round never moves what is under them.
  const figureLines = (m, said, now) => figureKeys(m).map(k => {
    const f = figureOf(m, k);
    return '<div data-f="' + k + '"' + (now ? ' data-now' : '') + '><p class="lead">' + (said ? '<span class="wf-r">' + esc(said) + '</span><span class="vh">, </span>' : '') + esc(f.name) + '<span class="vh">,</span> <b>' + esc(f.fig) + '</b></p>'
      + (f.sub ? '<p class="sub-l"><span class="vh">' + (k === 'all' ? '. ' : ', ') + '</span>' + esc(f.sub) + '</p>' : '') + '</div>';
  }).join('');
  // Where a round went, with the round before in the same panel when that one recorded its parts.
  const whereOfPanel = (R, B, before) => {
    const own = whereOf(R); if (!own) return null;
    const was = B ? whereOf(B) : null, two = !!was && !!(was.T || was.U), m = two && before ? was : own, other = m === own ? was : own;
    const { T, U, rest, unread, bare, part, allT, allU, tk, tu, ks } = m, said = m === own ? '' : rName(B);
    const cap = (l, v, some) => '<p class="flow-c"><span>' + l + '</span><b>' + (some ? '<span class="al">At least</span> ' : '') + v + '</b></p>';
    // Every share the bar holds, said: what wasn't split too, and a part that has tokens never as 0%.
    const shares = (l, v, all, left) => l + ': ' + PARTS.map(([, n], i) => n + ' ' + (v[i] === 0 && T && T[i] > 0 ? 'under 1%' : pctOf(v[i], all))).concat(left > 0 ? 'Not split ' + pctOf(left, all) : []).join(', ');
    // Where the other round's bars are joined, the gap is as tall here, so switching leaves the price bar in its place.
    const gap = m.ribbed ? ribbons(ks, T, U) : '<div class="ribs none' + (two && other && other.ribbed ? ' tall' : '') + '"></div>';
    const flow = (T && allT > 0) || (U && allU > 0) ? '<div class="flow" role="img" aria-label="' + esc((said ? said + '. ' : '') + [T && allT > 0 ? shares('Tokens', T, allT, 0) : '', U && allU > 0 ? shares('Cost', U, allU, rest) : ''].filter(Boolean).join('. ')) + '">'
      + (T && allT > 0 ? cap('All tokens', fmtTok(allT), unread || part) + barOf(ks, 'tokens', T, 0, tk) : '') + gap + (U && allU > 0 ? barOf(ks, 'cost', U, rest, tu) + cap('Cost', money(allU), bare || part) : '') + '</div>' : '';
    // The key: every colour the bars draw, named before them (the owner, round 12), thinking's hatch and what wasn't split
    // too; each name is that part's button. One the other round draws keeps its place, unseen.
    const drawn = x => [...x.ks.map(i => PARTS[i][0]), ...(x.tk > 0 || x.tu > 0 ? ['thinking'] : []), ...(x.rest > 0 ? ['rest'] : [])];
    const here = drawn(m), every = [...PARTS.map(x => x[0]), 'thinking', 'rest'].filter(k => here.includes(k) || (two && drawn(other).includes(k)));
    const NAMES = Object.fromEntries([...PARTS.map(([k, n]) => [k, n]), ['thinking', 'Thinking'], ['rest', 'Not split']]);
    const labelOf = k => esc((said ? said + ', ' : '') + figureWords(figureOf(m, k)));
    const key = flow ? '<ul class="hues" aria-label="Parts">' + every.map(k => '<li' + (here.includes(k) ? '' : ' data-gone') + '><button type="button" class="pk" data-p="' + k + '" aria-pressed="false" aria-label="' + (here.includes(k) ? labelOf(k) : NAMES[k]) + '"><i class="sw" data-p="' + k + '"></i>' + NAMES[k] + '</button></li>').join('') + '</ul>' : '';
    const name = (k, n, d) => '<i class="sw" data-p="' + k + '"></i><span class="pn"><b><button type="button" class="pk-row" aria-pressed="false" aria-label="' + labelOf(k) + '">' + n + '</button></b> <small>' + d + '</small></span>';
    const rows = PARTS.map(([k, n, d], i) => ({ attr: ' data-p="' + k + '"', name: name(k, n, d), tokens: T ? fmtTok(T[i]) : null, cost: U ? priceOf(U[i], T ? T[i] : 0) : null }));
    rows.push({ attr: ' data-p="thinking"', name: name('thinking', 'Thinking', tk !== null && fig(m.th.output) ? pctOf(tk, m.th.output) + ' of what was written' : 'Part of what was written'), tokens: tk !== null ? fmtTok(tk) : null, cost: tu !== null ? priceOf(tu, tk) : null });
    if (rest) rows.push({ attr: ' data-p="rest"', name: name('rest', 'Not split', 'Priced before the parts were kept'), tokens: plainV('In the parts above'), cost: money(rest) });
    // The round before and this one, side by side beside the figure; the one shown is pressed.
    const which = (x, on, label, mark) => '<button type="button" data-act="part-round"' + (x ? ' data-before' : '') + ' aria-pressed="' + on + '" title="' + esc(label) + '">' + (x ? ic('prev') : '') + '<span>' + esc(label) + '</span>' + (mark || '') + '</button>';
    const rounds = two ? '<div class="seg wsw" role="group" aria-label="Round shown">' + which(true, m === was, rName(B)) + which(false, m === own, rName(R), ic('chev')) + '</div>' : '';
    const figures = '<div class="wf">' + figureLines(own, '', m === own) + (two ? figureLines(was, rName(B), m === was) : '') + '</div>';
    return { hint: T && allT > 0 ? fmtTok(allT) + ' tokens' : '', inner: '<div class="wtop">' + rounds + figures + '</div>' + key + flow
      + tableOf('t-parts', 'Tokens and cost by part' + (said ? ', ' + said : ''), [['name', 'Part'], ['tokens', 'Tokens', 'coins'], ['cost', 'Cost', 'tag']], rows) + (m.gaps.length ? '<p class="gaps">' + esc(m.gaps.join(' · ')) + '</p>' : '') };
  };
  // One part of Where it went at a time: pointing at it, tapping it or reaching it by the keyboard (at its key, its piece
  // of a bar or its row) makes the panel's figure that part; it stands out in all three and the rest steps back. A tap
  // keeps it, a second tap or Esc returns to the whole. The round before can show in the same panel, the part kept.
  const spots = new Map();           // round id → { pin, peek, before, lock }, for this visit
  const spotOf = id => spots.get(id) || spots.set(id, { pin: '', peek: '', before: false, lock: null }).get(id);
  const PART = '.where :is(.hues .pk, .pbar > span, .rib, .t-parts tbody tr)';
  const whereAt = id => $('.where[data-r="' + CSS.escape(id) + '"]', views.work);
  const applySpot = sec => {
    const s = spotOf(sec.dataset.r), want = s.peek || s.pin, on = want && $('.t-parts tr[data-p="' + want + '"]', sec) ? want : '';
    if (on) sec.dataset.on = on; else delete sec.dataset.on;
    // Thinking is a part of output: output's piece of each bar holds it, and output picked leaves its row as it was.
    $$('.hues .pk, .pbar > span, .rib, .t-parts tbody tr', sec).forEach(e => {
      const k = e.dataset.p, piece = !e.matches('.pk, tr');
      e.toggleAttribute('data-lit', k === on || (on === 'thinking' && k === 'output' && piece));
      e.toggleAttribute('data-kin', on === 'output' && k === 'thinking' && !piece);
    });
    $$('.pk, .pk-row', sec).forEach(b => b.setAttribute('aria-pressed', String(b.closest('[data-p]').dataset.p === s.pin)));
    $$('.wf > div', sec).forEach(d => d.toggleAttribute('data-cur', d.hasAttribute('data-now') && d.dataset.f === (on || 'all')));
    // Never shorter than it has been at this width: another round's panel moves nothing under the reader.
    const body = $('.part-b', sec); body.style.minHeight = s.lock && s.lock.w === innerWidth ? s.lock.h + 'px' : '';
  };
  const figureNow = sec => $('.wf > [data-cur]', sec)?.textContent || '';
  // What is pointed at or focused shows only while it is: every other panel's goes back.
  const setPeek = (sec, k) => {
    for (const [id, s] of spots) if (s.peek && (!sec || sec.dataset.r !== id)) { s.peek = ''; const o = whereAt(id); if (o) applySpot(o); }
    if (sec) { const s = spotOf(sec.dataset.r); if (s.peek !== k) { s.peek = k; applySpot(sec); } }
  };
  let over = '';                     // the part the pointer is on, by its round and name: Work drawn again under it is no new visit
  const spotKey = it => (it ? it.closest('.where').dataset.r + ' ' + it.dataset.p : '');
  document.addEventListener('pointerover', ev => {
    if (ev.pointerType === 'touch' || !matchMedia('(hover: hover)').matches) return;      // Safari sends a mouse's own events after a tap
    const it = ev.target.closest?.(PART) || null; if (spotKey(it) === over) return;
    over = spotKey(it); setPeek(it && it.closest('.where'), it ? it.dataset.p : '');
  });
  document.addEventListener('pointerout', ev => { if (!ev.relatedTarget && over && ev.pointerType !== 'touch') { over = ''; setPeek(null); } });
  const partBtn = ev => ev.target.closest?.('.where :is(.pk, .pk-row)');
  // Work drawn again puts the focus back where it was: that shows no part and lets none go (renderWork).
  let redrawing = false;
  document.addEventListener('focusin', ev => { const b = redrawing ? null : partBtn(ev); if (b && b.matches(':focus-visible')) setPeek(b.closest('.where'), b.closest('[data-p]').dataset.p); });
  document.addEventListener('focusout', ev => { if (!redrawing && partBtn(ev)) setPeek(null); });
  document.addEventListener('click', ev => {
    const it = ev.target.closest?.(PART); if (!it) return;
    const sec = it.closest('.where'), s = spotOf(sec.dataset.r), k = it.dataset.p;
    // Kept, or let go: let go, it stays on the whole though the pointer or the keyboard is still on it.
    s.pin = s.pin === k ? '' : k; s.peek = ''; over = spotKey(it); applySpot(sec);
    if (!ev.target.closest('button')) say(figureNow(sec));      // a button says its own press
  });
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape' || views.work.hidden || !$('#viewer').hidden) return;
    const held = [...spots].filter(([, s]) => s.pin || s.peek).map(([id, s]) => { s.pin = s.peek = ''; return whereAt(id); }).filter(Boolean);
    held.forEach(applySpot); if (held.length) say(figureNow(held[0]));
  });
  // A turned phone or a resized window drops the height held for another width.
  addEventListener('resize', () => { if ([...spots.values()].some(s => s.lock)) $$('.where', views.work).forEach(applySpot); }, { passive: true });
  // The round before, or this one again: the panel's figures and bars change where they are.
  const showRound = b => {
    const sec = b.closest('.where'), kept = (progressRec.rounds || []).filter(r => r && typeof r === 'object'), i = kept.findIndex(r => String(r.id || '') === sec.dataset.r);
    const s = spotOf(sec.dataset.r), body = $('.part-b', sec), tall = body.getBoundingClientRect().height, before = b.hasAttribute('data-before');
    const next = i < 0 ? null : whereOfPanel(kept[i], kept[i - 1], before); if (!next) return;
    s.before = before; s.peek = ''; s.lock = { h: Math.max(tall, s.lock && s.lock.w === innerWidth ? s.lock.h : 0), w: innerWidth };
    paint(body, next.inner);
    const h = $('summary .hint', sec); if (h) h.textContent = next.hint; else if (next.hint) $('summary h3', sec).insertAdjacentHTML('afterend', '<span class="hint">' + esc(next.hint) + '</span>');
    applySpot(sec); say((before ? '' : rName(kept[i]) + '. ') + figureNow(sec));      // the round before names itself
  };
  const whereHtml = (R, B) => {
    const id = String(R.id || ''), p = whereOfPanel(R, B, spotOf(id).before); if (!p) return '';
    return partOf('where', R, 'split', 'Where it went', p.hint, p.inner).replace('<section ', '<section data-r="' + esc(id) + '" ');
  };
  // Who did it. Agents go by a neutral label (the record holds no names), each with its models and the effort its calls ran
  // at. Under each price, in room the row has anyway, its share of what the whole round cost: a small bar and the figure.
  // The last row is all of them together, in the same columns: what the round took, at least that much where some wasn't read.
  const WHO_SHOWN = 5;
  const whoHtml = (R, prep) => {
    const S = R.spent && typeof R.spent === 'object' ? R.spent : null, list = (S && Array.isArray(S.who) ? S.who : []).filter(w => w && typeof w === 'object' && (w.kind === 'main' || w.kind === 'helper'));
    // The live record had no room for this round's agents: their number and calls stay.
    if (!list.length) return S && fig(S.more) > 0 ? partOf('whodid', R, 'bot', 'Who did it', '', '<p class="sub-l">' + plural(fig(S.more), 'agent') + (fig(S.calls) !== null ? ' made ' + (num(S.unread) > 0 || num(R.partial) > 0 ? 'at least ' : '') + plural(fig(S.calls), 'call') : '') + '. Only later rounds list each agent.</p>') : '';
    const known = sumOf(list.map(w => fig(w.usd) || 0)), all = Math.max(fig(R.listUsd) || 0, known), calls = fig(S.calls), more = fig(S.more) || 0;
    const row = w => {
      const label = w.kind === 'main' ? 'Main session' + (w.n > 1 ? ' ' + w.n : '') : 'Helper ' + (num(w.n) || ''), models = (Array.isArray(w.models) ? w.models : []).filter(m => typeof m === 'string' && m), effs = (Array.isArray(w.efforts) ? w.efforts : []).filter(e => Object.hasOwn(EFF, e));
      const eff = effs.length ? effHtml(effs, num(w.effortUnknown) > 0 ? ' (' + plural(w.effortUnknown, 'call') + ' not recorded)' : '') : 'Effort not recorded';
      const mk = [...new Set(models.map(markOf))], own = mk.length === 1 && mk[0] ? mk[0] : '';     // agents on two makers' models keep the neutral icon
      const usd = fig(w.usd), min = fig(w.minutes), n = (x, f) => (fig(x) !== null ? f(x) : null);
      const share = usd > 0 && all > 0 ? '<span class="share"><span class="wbar" aria-hidden="true"><i style="width:' + (usd / all * 100).toFixed(2) + '%"></i></span><span class="pc">' + pctOf(usd, all).replace('under ', '&lt;') + '<span class="vh"> of the round’s cost</span></span></span>' : '';
      const o = { name: hi(own || (w.kind === 'main' ? 'terminal' : 'bot'), own) + '<b>' + esc(label) + '</b> <small>' + esc(models.length ? andList(models) : 'Model not recorded') + ' · ' + eff + '</small>', calls: n(w.calls, String), input: n(w.input, fmtTok), output: n(w.output, fmtTok),
        time: min !== null ? fmtMin(min) : w.session === true ? plainV('Whole round') : null, cost: usd === null ? null : { html: '<span class="v">' + esc(priceOf(usd, fig(w.output))) + '</span>' + share } };
      // No transcript read: its calls and tokens are one gap, said once.
      if (o.calls === null && o.input === null && o.output === null) Object.assign(o, { calls: { html: NOREC, span: 3, unit: 'Calls, read and written' }, input: SKIP, output: SKIP });
      return o;
    };
    const heads = [['name', 'Agent'], ['calls', 'Calls', 'calls'], ['input', 'Read', 'arrow-in'], ['output', 'Written', 'arrow-out'], ['time', 'Time', 'timer'], ['cost', 'Cost', 'tag']];
    const n = list.length > WHO_SHOWN + 1 ? WHO_SHOWN : list.length, hid = list.slice(n), hidUsd = hid.map(w => fig(w.usd));
    const agents = fig(S.agents) || list.length, T = partsOf(S.tokens), short = num(S.unread) > 0 || num(R.partial) > 0 || num(R.listMissing) > 0;
    // Its time is the round's own: agents work side by side, so theirs don't add up. Not said where it can't be so.
    const time = prep === null ? null : !list.some(w => fig(w.minutes) > prep) ? { html: '<span class="v">' + esc(fmtMin(prep)) + '</span><span class="vh"> to prepare</span>', unit: 'to prepare' } : { html: '<span class="v" data-none>' + spoken('–', 'Not added up') + '</span>' };
    const total = agents < 2 ? '' : tableOf('t-who t-sum', 'All agents together', heads, [{ name: '<b>Total</b> <small>' + esc(plural(agents, 'agent') + (short ? ' · ' + SHORT : '')) + '</small>', calls: calls !== null ? String(calls) : null,
      input: T ? fmtTok(sumOf(T) - T[3]) : null, output: T ? fmtTok(T[3]) : null, time, cost: all > 0 ? money(all) : null }]);
    return partOf('whodid', R, 'bot', 'Who did it', plural(agents, 'agent'), tableOf('t-who', 'What each agent took', heads, list.slice(0, n).map(row))
      + (hid.length ? details('cost:agents-' + hash(R.id), tableOf('t-who', 'What the other agents took', heads, hid.map(row)), { label: plural(hid.length, 'more agent'), icon: 'bot', hint: hidUsd.every(v => v !== null) ? esc(money(sumOf(hidUsd))) : '' }) : '')
      + (more ? '<p class="gaps">' + (more === 1 ? '1 other isn’t in the record; the total counts it.' : more + ' others aren’t in the record; the total counts them.') + '</p>' : '') + total);
  };
  const TILES = ['prep', 'tokens', 'list'];
  const isOver = R => !R.current || !!when(R.answered);
  // How a figure compares with the round before it (the owner, rounds 14 and 23 Dec): a small box with its direction and by
  // how much, green where the change is good for the reviewer and red where it isn't, then what it is compared with. Less
  // time, fewer tokens and a lower price are good; a larger share read from the cache is good. Only figures both rounds
  // recorded whole are compared, never a guessed start; where the round before can't be, the usual is, and it is named.
  // Within a tenth is about the same. A figure still running can only grow, so it is said only once it is already more; a share, not at all.
  const byOf = q => { const p = Math.round(Math.abs(q - 1) * 100); return p > 999 ? 'over 10 times' : p + '%'; };
  const cmpOf = (rounds, m, era) => {
    const R = rounds[0], B = rounds[1], a = m.f(R); if (!m.better || !wholeOf(m, R)) return null;
    // The round's three figures follow one rule: until the round is over (answered, or a newer one begun) they still
    // grow, so each gives the last round's figure beside its own and says neither more nor less.
    if (TILES.includes(m.key) && !isOver(R)) return B && !R.break && wholeOf(m, B) && m.f(B) > 0 ? { html: '<span class="mv-b">' + tied(rName(B) + ': ' + m.fmt(m.f(B))) + '</span>', same: true, useB: true } : null;
    const useB = B && !R.break && wholeOf(m, B) && (m.pts || m.f(B) > 0) && alike(m, R, B), b = useB ? m.f(B) : m.pts ? 0 : usualOf(rounds.slice(0, era), m);
    if (!(b > 0) && !useB) return null;
    const run = !TILES.includes(m.key) && !m.done(R), d = a - b, q = b > 0 ? a / b : 1, same = m.pts ? Math.abs(d) < 2 : q >= .9 && q <= 1.1, up = d > 0;
    if (run && (m.pts || same || !up)) return null;         // a share can still go either way
    const by = m.pts ? plural(Math.round(Math.abs(d)), 'point') : byOf(q);
    const base = tied((useB ? rName(B) + ': ' : 'Usual: ') + m.fmt(b));
    // A round's totals say how they changed in grey; only what a task cost says whether that is good (eachOf).
    return { html: '<span class="mv" data-d="' + (same ? 'same' : up ? 'more' : 'less') + '" data-tone="neutral">' + (same ? 'About the same' : ICON.up + '<span class="vh">' + (up ? 'Up' : 'Down') + ' </span>' + by + '<span class="vh">.</span>') + '</span> <span class="mv-b">' + base + '</span>', same, useB };
  };
  // What a round did: its tasks, each with what it cost, dearest first; a finished one opens in place, one still going is a
  // short row that goes to it above, so nothing is told twice and the prices still add up to the round's. What can't be
  // tied to one task is a row of its own, first when it is most of the round.
  const TASKS_SHOWN = 8;
  const didHtml = (R, ref, b) => {
    const T = tasksOf(R), all = fig(R.listUsd), list = ref.inRound(R), price = x => { const t = ref.costIn(x.id, R), v = t && fig(t.usd); return v === null || v === undefined ? -1 : v; };
    if (!list.length && !T) return '';
    list.sort((p, q) => price(q) - price(p) || ref.byTime(p, q));
    const going = x => '<li class="rt"><a href="#work" data-act="to-work" data-id="' + esc(x.id) + '">' + gl(STATUS[listAs(x)] ? listAs(x) : 'open') + '<span class="w-fold-l"><span class="w-title">' + esc(x.title) + '</span>' + (ref.lead.has(x.id) && !ref.costIn(x.id, R) ? '' : costCell(ref.costIn(x.id, R), R)) + '<span class="w-fold-x"><span class="w-sub">' + esc(statusWord(x) + (alsoIs(x) ? ' · ' + STATUS[alsoIs(x)] : '') + (ref.home(x) ? ', told in ' + ref.home(x) : '') + (ref.lead.has(x.id) && T && !ref.costIn(x.id, R) ? '. Its cost counts with ' + ref.lead.get(x.id).title : '')) + '</span>' + planHtml(x, true) + '</span></span>' + ICON.chev + '</a></li>';
    const flat = (icon, name, sub, t) => '<li class="rt" data-flat><div>' + ic(icon) + '<span class="w-fold-l"><span class="w-title">' + esc(name) + '</span>' + costCell(t, R) + '<span class="w-fold-x"><span class="w-sub">' + esc(sub) + '</span></span></span></div></li>';
    const rows = list.map(x => (R.id && ref.homeId(x) === R.id ? workRow(x, ref, b, R) : going(x)));
    if (T && T.older && num(T.older.n)) rows.push(flat('layers', plural(T.older.n, 'more task'), 'Not listed on this page any more', T.older));
    const sh = T && T.shared && typeof T.shared === 'object' ? T.shared : null, v = sh ? fig(sh.usd) : null, some = v !== null ? v > 0 : sh && fig(sh.tokens) > 0;
    const shared = some ? flat('repeat', 'Shared by the whole round', 'Planning, talking with you, and time between tasks', sh) : '', first = shared && v !== null && all > 0 && v > all / 2;
    const n = rows.length > TASKS_SHOWN + 1 ? TASKS_SHOWN : rows.length, ol = xs => '<ol class="rows did-l">' + xs.join('') + '</ol>';
    const say = T ? ''
      : 'What each task cost wasn’t recorded' + (all !== null ? ', only the whole round’s ' + money(all) : '') + '.';
    return partOf('did', R, 'layers', 'What it did', list.length ? plural(list.length, 'task') : '', (say ? '<p class="sub-l">' + esc(say) + '</p>' : '')
      + ol([first ? shared : '', ...rows.slice(0, n), !first && n === rows.length ? shared : ''])
      + (n < rows.length ? details('cost:tasks-' + hash(R.id), ol(rows.slice(n)), { label: plural(rows.length - n, 'more task'), icon: 'layers' }) + (first ? '' : ol([shared])) : ''));
  };
  // One round's own section, open: what it took beside the rounds before it, where it went, who did it, then its limits
  // and waiting. It speaks for itself alone: a figure another round lacks is said in that round's section.
  // What one task came to, on average; beside the round before where the two say opposite things (a dearer round of
  // cheaper tasks) or where a task cost clearly more or less than then, a tenth or more: the one figure with a colour.
  const eachOf = (R, B, ref, shown) => {      // shown: the comparison above it, which has given that round's figure already when it was one task
    const one = r => { const n = ref.inRound(r).length, usd = fig(r.listUsd); return n && usd > 0 && !(num(r.partial) > 0 || num(r.listMissing) > 0) ? { n, usd, each: usd / n } : null; }, a = one(R), b = a && B ? one(B) : null;
    if (!a) return '';
    const turn = b && (a.usd > b.usd) !== (a.each > b.each), q = b ? a.each / b.each : 1, up = q > 1;
    const clear = !!b && isOver(R) && Math.abs(q - 1) >= 0.1 - 1e-9;
    if (a.n < 2 && !turn && !clear) return '';
    const words = esc(money(a.each) + ' a task' + (isOver(R) ? '' : ' so far')) + ((turn || clear) && !(b.n === 1 && shown.includes(esc(money(b.usd)))) ? '; ' + tied(rName(B) + ': ' + money(b.each)) : '');
    return clear ? '<span class="each" data-d="' + (up ? 'more' : 'less') + '" data-tone="' + (up ? 'bad' : 'good') + '">' + ICON.up + '<span>' + words + '<span class="vh">, ' + (up ? 'up ' : 'down ') + byOf(q) + ', ' + (up ? 'worse' : 'better') + ' for you</span></span></span>' : words;
  };
  const roundBody = (rounds, M, now, ref, b, pace) => {
    const time = timeOf(rounds[0]), R = rounds[0], era = sinceBreak(rounds).length, rows = [], tiles = {}, gone = [], where = whereHtml(R, rounds[1]), who = whoHtml(R, M.find(m => m.key === 'prep').f(R)), tech = [];
    for (const m of M) {
      const vals = rounds.map(m.f), tile = TILES.includes(m.key), v = vals[0], why = m.why ? m.why(R) : '';
      const told = (m.key === 'wait' && time) || (m.key === 'weekly' && pace);      // drawn even with no figure of its own
      if ((!tile && !told && (R.current ? !vals.some(x => x !== null) : v === null && !why)) || (m.key === 'think' && where)) continue;
      // A likely start (sync took it from the last answers) is shown, never weighed against the usual or a budget.
      const guessed = v !== null && !!m.guess && m.guess(R), usual = (m.unmarked && m.key !== 'list') || guessed ? 0 : usualOf(rounds.slice(0, era), m);
      const lv = m.unmarked || guessed || v === null || !(m.budget > 0) ? null : level(v, 0, m.budget), cmp = v === null ? null : cmpOf(rounds, m, era), line = tile && usual > 0;
      const parts = [cmp ? '<span class="cmp">' + cmp.html + '</span>' : '', m.budget && v !== null ? [lvHtml(lv), esc('Budget ' + m.fmt(m.budget))].filter(Boolean).join(' · ') : '', usual && v !== null && (!cmp || cmp.useB) ? (line && !m.budget && vals.filter(q => q !== null).length > 2 ? '<i class="uk" aria-hidden="true"></i>' : '') + tied('Usual ' + m.fmt(usual)) : '',
        v !== null ? esc(m.note(R)) : '', m.key === 'list' ? eachOf(R, R.break ? null : rounds[1], ref, cmp ? cmp.html : '') : '', m.about && v !== null ? esc(m.about) : '', ...(m.key === 'cache' ? cacheWords(R, now) : []), why ? esc(why[0].toUpperCase() + why.slice(1) + '.') : ''].filter(Boolean);
      const week = m.key === 'weekly' ? weekBar(R, pace) : '';
      // Beside the week's own percentage, a round with no reading says whose "not yet" it is.
      const value = v !== null ? m.fmt(v) : week ? 'This round: ' + wordOf(m, R).toLowerCase() : wordOf(m, R);
      // Its own comparison first, then what the figure holds, a line each. With cache reads known, the figure is the new tokens.
      if (tile) {
        const svg = cols(vals.slice().reverse(), line ? usual : 0, rounds.map(rName).reverse(), m.fmt);
        // A figure an earlier round never recorded is said once under the others, not given a panel of its own.
        if (v === null && !R.current && !why) { gone.push(m.key === 'list' ? 'cost' : m.key === 'tokens' ? 'tokens' : 'time to prepare'); continue; }
        tiles[m.key] = tileOf(m, '', parts.map(x => '<span>' + x + '</span>').join(' '), svg, value, v === null, figOf('tile:' + R.id + ':' + m.key, v));
      }
      else if (m.key === 'wait' && time) {      // the wait is one of its parts, told once
        rows.push(timeRow(time, cmp ? cmp.html : ''));
        if (time.on) timeNow = () => [timeOf(R), (cmpOf(rounds, m, era) || { html: '' }).html];
        const L = lanesOf(R, time); if (L) rows.push(lanesRow(L));
        if (L && time.on) lanesNow = () => lanesOf(R, timeOf(R));
      }
      else (m.key === 'cache' ? tech : rows).push(statRow(m.key, m.icon, m.name, (cmp ? parts.shift() : '') + parts.join(' · '), value, '', v === null, v !== null && m.key === 'cache' ? ring(v) : '', week));
    }
    const am = R.autoMode && typeof R.autoMode === 'object' ? AUTO[R.autoMode.server] : null, read = am && when(R.autoMode.at);
    if (am) tech.push(statRow('auto', 'shield', 'Auto mode server', esc(am[2]) + (read ? ' · ' + stamp(read, 'Read ', sentWhen(read)) : ''), am[0], am[1]));
    const key = R.break ? 'Earlier rounds aren’t compared (' + String(R.break).replace(/[.\s]+$/, '') + ').' : '';
    // The exact terms stand in one closed part at the end, for whoever wants them.
    const tid = 'tech:' + hash(R.id);
    if (tech.length) rows.push('<li class="stat-tech"><details class="tech" data-id="' + tid + '"' + (openFiles.has(tid) ? ' open' : '') + '><summary>' + ic('code') + '<span>Technical detail</span>' + ICON.chev + '</summary><ul class="stats">' + tech.join('') + '</ul></details></li>');
    // The questions on Review that are about this round: the way back to them.
    const about = DATA.cards.filter(c => c.aboutRound && c.aboutRound === R.id);
    return (about.length ? '<div class="w-asks rd-asks">' + about.map(askLink).join('') + '</div>' : '') + (Object.keys(tiles).length ? '<ul class="tiles">' + TILES.map(k => tiles[k] || '').join('') + '</ul>' : '') + (gone.length ? '<p class="gaps keyline">' + esc(capital(andList(gone)) + (gone.length > 1 ? ' weren’t' : gone[0] === 'tokens' ? ' weren’t' : ' wasn’t') + ' recorded in this round.') + '</p>' : '') + (key ? '<p class="gaps keyline">' + esc(key) + '</p>' : '') + didHtml(R, ref, b) + where + who
      + (rows.length ? partOf('also', R, 'gauge', rows.some(r => /data-m="weekly"/.test(r)) ? 'Limits and waiting' : 'Time and waiting', '', '<ul class="stats">' + rows.join('') + '</ul>') : '')
      + closeBar('round-close', 'rd-' + hash(R.id), 'Close ' + rName(R));
  };
  const wordOf = (m, r) => (m.why && m.why(r) ? 'No figure' : r.current && !m.done(r) ? 'Not yet' : 'Not recorded');
  // All of them in one line, over the list: what they come to, and of how many, so a total never hides a gap.
  const totalLine = (kept, m, total) => {
    const vs = kept.map(m.f), has = vs.filter(v => v !== null), short = kept.some((r, i) => vs[i] !== null && (num(r.partial) > 0 || num(r.listMissing) > 0));
    if (!has.length) return plural(kept.length, 'round') + ', no cost recorded';
    // "At least" never stands beside "all": a sum that leaves something out says what it was made from.
    const whole = has.length === kept.length, newest = total > kept.length ? 'the newest ' : '';
    const of = whole && !short ? (newest || 'all ') + kept.length + ' rounds' : 'from ' + (whole ? newest + kept.length + ' rounds' : 'the ' + has.length + ' of ' + kept.length + (newest ? ' newest' : '') + ' rounds with a cost');
    return '<b>' + (whole && !short ? '' : 'At least ') + esc(m.fmt(sumOf(has))) + '</b> at list price, ' + of;
  };
  // The rounds, under the unfinished tasks: a section each, newest first. Only the newest is open; the ones before it close
  // by themselves when a newer one comes, and past the newest few they stand behind one line (the owner, 24 Dec), so Work
  // never grows with every round. Closed, a round is its name and three figures, in columns.
  const RECENT = 3;
  // Inside, a closed one is drawn a moment after Work shows (fillRounds), or at once when it is opened: with a dozen rounds
  // that is most of Work, and none of it is in sight.
  const unfilled = new Map(), idle = f => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 1000 }) : setTimeout(f, 30)); let filling = false;
  const fillRound = id => {
    const make = unfilled.get(id), b = make && $('.rdo[data-id="' + CSS.escape(id) + '"] > .rd-b', views.work); if (!b) return;
    unfilled.delete(id); b.innerHTML = make(); fitPlans(b); $$('.where', b).forEach(applySpot); watchSeen(b); watchBa(b); if (!unfilled.size) schedule();
  };
  const fillAll = () => [...unfilled.keys()].forEach(fillRound);
  const fillRounds = () => {
    if (filling || !unfilled.size) return; filling = true;
    idle(() => { filling = false; if (views.work.hidden) return; safely(() => fillRound(unfilled.keys().next().value)); fillRounds(); });
  };
  const costHtml = (rec, ref) => {
    const kept = (rec.rounds || []).filter(r => r && typeof r === 'object');
    if (!kept.length) return '';
    const all = kept.slice().reverse(), M = roundMeasures(rec.budgets || {}), now = Date.now(), by = k => M.find(m => m.key === k), total = totalOf('rounds', kept.length);
    const fresh = kept.every(r => fig(r.tokens) === null || cacheShare(r) !== null);
    const COLS = [['prep', 'timer', 'Time to prepare', ' to prepare'], ['tokens', 'coins', 'Tokens', '', 'tokens'], ['list', 'tag', 'Cost', ' at list price']];
    const row = (r, i, newest) => {
      const id = 'round:' + String(r.id || i), open = detailsState.has(id) ? detailsState.get(id) : newest, t = when(r.started), n = fig(r.agentCount);
      const did = ref.inRound(r).length, sub = [t ? stamp(t, '', day(t)) : '', did ? plural(did, 'task').replace(' ', '\u00a0') : '', n ? plural(n, 'agent').replace(' ', '\u00a0') : '', num(r.partial) > 0 ? 'Partly recorded' : ''].filter(Boolean).join(' · ');
      const body = () => roundBody(all.slice(i, i + 6), M, now, ref, rec.budgets || {}, i === 0 ? paceOf() : null); if (!open) unfilled.set(id, body);
      // A figure nobody recorded is a dash, heard in words; the open round says it in words to everyone.
      const cell = ([k, icon, head, heard, unit]) => {
        const m = by(k), v = m.f(r), none = v === null ? wordOf(m, r) : '', gone = head + ': ' + none.toLowerCase();
        return '<span class="rd-c" data-c="' + k + '" title="' + esc(none ? gone : m.fmt(v) + heard + (unit ? ' ' + unit : '')) + '">' + ic(icon) + '<span>'
          + (none ? '<span class="v" data-none>' + spoken(none === 'Not yet' ? none : '–', gone) + '</span>' : '<span class="v"' + figOf('head:' + r.id + ':' + k, v) + '>' + esc(m.fmt(v)) + '</span>' + (heard ? '<span class="vh">' + heard + '</span>' : '') + (unit ? ' <span class="u">' + unit + '</span>' : '')) + '</span></span>';
      };
      return '<li class="rd" id="rd-' + hash(r.id) + '" data-r="' + esc(r.id || '') + '"><details class="rdo" data-id="' + esc(id) + '" data-was="' + (open ? 'open' : 'closed') + '"' + (open ? ' open' : '') + '><summary><span class="rd-t" data-c="name"><b class="rd-n">' + esc(rName(r)) + '</b> <small>' + sub + '</small></span>'
        + COLS.map(cell).join('') + ICON.chev + '</summary><div class="rd-b">' + (open ? body() : '') + '</div></details></li>';
    };
    // Every round is drawn alike however old (the owner, 23 Dec); one that recorded nothing at all isn't listed.
    const empty = r => !r.current && M.every(m => m.f(r) === null) && !tasksOf(r) && !ref.inRound(r).length;
    const list = all.map((r, i) => [r, i]).filter(([r]) => !empty(r)), n = list.length > RECENT + 1 ? RECENT : list.length, old = list.slice(n), ol = xs => '<ol class="rds">' + xs.map(([r, i]) => row(r, i, i === list[0][1])).join('') + '</ol>';
    // One of them opened on this visit holds the line open; so does one the keyboard is on as a newer round pushes it there.
    // One open on the screen as it is pushed there opens the line, though it was closed by hand before: it may be being read.
    const stood = new Set($$('.cost > .rds > .rd:has(> .rdo[open])', views.work).map(e => e.dataset.r)); if (old.some(([r]) => stood.has(r.id))) detailsState.set('rounds:old', true);
    const on = document.activeElement?.closest?.('.rds > .rd')?.dataset.r; if (on && !detailsState.has('rounds:old') && old.some(([r]) => r.id === on)) detailsState.set('rounds:old', true);
    const oldOpen = detailsState.has('rounds:old') ? detailsState.get('rounds:old') : old.some(([r, i]) => detailsState.get('round:' + String(r.id || i)) === true), days = old.map(([r]) => when(r.started)).filter(Boolean);
    const span = days.length ? [...new Set([day(Math.min(...days)), day(Math.max(...days))])].join(' to ') : '';
    return '<section class="sec cost" data-k="cost" aria-labelledby="h-cost"><h2 id="h-cost">' + ic('layers') + '<span>Rounds</span></h2>'
      + (kept.length > 1 ? '<p class="tot">' + totalLine(kept, by('list'), total) + '</p>' : '')
      + ol(list.slice(0, n))
      + (old.length ? '<details class="rds-old" data-id="rounds:old"' + (oldOpen ? ' open' : '') + '><summary><span>' + plural(old.length, 'earlier round') + '</span>' + (span ? ' <small>' + esc(span) + '</small>' : '') + ICON.chev + '</summary>' + ol(old) + '</details>' : '')
      + (total > kept.length ? '<p class="note-line">Showing ' + kept.length + ' of ' + total + ' rounds.</p>' : '')
      + (rec.note ? '<p class="note-line">' + mdLine(rec.note) + '</p>' : '') + '</section>';
  };
  const ASK_WORD = { open: 'Needs your pick', draft: 'Answered, not sent yet', later: 'Left for later', changed: 'Changed since you answered' };
  // Open questions stand together under "Needs your pick:", and those answered and sent under "You answered:", said once,
  // each then only its own words. One in between (not sent yet, left for later, changed since) says which.
  const askSent = c => ['sent', 'settled'].includes(cardState(c)) && answered(c);
  const askLink = c => { const st = cardState(c); return '<a class="btn small to" href="#item-' + esc(c.key) + '" data-act="to-card" data-key="' + esc(c.key) + '">' + gl(st) + '<span>' + (st === 'open' || askSent(c) ? '' : esc(ASK_WORD[st] || 'Note sent') + ': ') + '<b>' + esc(c.title) + '</b></span></a>'; };
  const asksHtml = x => {
    const asks = asksOf(x), open = asks.filter(c => cardState(c) === 'open'), sent = asks.filter(askSent), h = hash(x.id); if (!asks.length) return '';
    const set = (id, word, cs) => (cs.length ? '<div class="w-pick" role="group" aria-labelledby="' + id + h + '"><p class="w-lbl" id="' + id + h + '">' + word + ':</p>' + cs.map(askLink).join('') + '</div>' : '');
    return '<div class="w-asks">' + set('pick-', ASK_WORD.open, open) + asks.filter(c => !open.includes(c) && !sent.includes(c)).map(askLink).join('') + set('said-', 'You answered', sent) + '</div>';
  };
  // What each task's questions say and where it is listed, as Work was last drawn: an answer that arrives while Work
  // shows (another tab or device) draws it again, holding the reader's place.
  const listing = () => workItems().map(x => [listAs(x), alsoIs(x), ...asksOf(x).map(cardState)].join()).join(';');
  let drawnAs = '', askDue = 0;
  const syncAsk = () => { if (!askDue) askDue = setTimeout(() => { askDue = 0; if (!views.work.hidden && listing() !== drawnAs) drawRecord(false); }); };
  // A card's way to its piece of work: its status glyph, "Needed for <title>" while the work waits on the reviewer or is
  // stuck, else "Part of <title>", and its status in words. None when the work isn't on Work.
  const workLink = c => {
    const x = c.work ? findWork(c.work) : null; if (!x) return '';
    return '<a class="btn small to" href="#work" data-act="to-work" data-id="' + esc(x.id) + '">' + gl(STATUS[ownAs(x)] ? ownAs(x) : 'open') + '<span>' + (x.status === 'waiting' && !youAnswered(x) || x.status === 'stuck' ? 'Needed for ' : 'Part of ')
      + '<b>' + esc(x.title) + '</b>' + (STATUS[x.status] ? ' · ' + tied(statusWord(x, ownAs(x))) : '') + '</span></a>';
  };
  // The task looked at without leaving the card: its state, what it does now or how long it has waited, where it stands,
  // its checks, what is next, and a way to its row. From the live record, so it moves as Work does.
  const peekRow = (label, html) => '<div class="pk-item"><p class="w-lbl">' + label + '</p><div class="md">' + html + '</div></div>';
  const peekHtml = x => {
    const ck = x.checks && typeof x.checks === 'object' && num(x.checks.run) ? x.checks : null, unchecked = !ck && (x.status === 'review' || x.status === 'done');
    const checks = ck ? checksChip(ck, x.checksStale === true) + failedLine(x) + leftOutHtml(x) : unchecked ? chip(gl('unchecked'), 'Not checked', 'neutral', 'unchecked') : '';
    return '<div class="pk-top">' + gl(rowState(x, ownAs(x))) + '<p class="pk-t">' + esc(x.title) + '</p></div>'
      + (STATUS[x.status] ? '<p class="pk-st"><span class="st-lbl" data-tone="' + GROUP_TONE[ownAs(x)] + '">' + esc(statusWord(x, ownAs(x))) + '</span></p>' : '')
      + (x.status === 'queued' && x.after && findWork(x.after) ? '<p class="pk-wait">Waits for <b>' + esc(findWork(x.after).title) + '</b></p>' : '')
      + nowLine(x) + (noteOf(x) ? peekRow(standsWord(x), points(noteOf(x))) : '') + (checks ? '<div class="w-chips">' + checks + '</div>' : '') + (x.next ? peekRow(wasBefore(x) ? 'Next, as planned before your answer' : 'Next', md(capital(x.next))) : '')
      + '<div class="pk-foot"><a class="btn small pk-go" href="#work" data-act="to-work" data-id="' + esc(x.id) + '"><span>Open on Work</span>' + ic('next') + '</a></div>';
  };
  // Painted only when its words change: what the reviewer rests on or focuses is not replaced under them.
  const painted = new WeakMap();
  const repaint = (el, html) => { if (painted.get(el) === html) return; paint(el, html); painted.set(el, html); };
  // What was tapped or rested on stays where it is while a panel above it folds away.
  const holdAt = (el, fn) => { const y = el.getBoundingClientRect().top; fn(); const d = el.getBoundingClientRect().top - y; if (Math.abs(d) > 0.5) scrollBy({ top: d, behavior: 'instant' }); };
  let peekOpen = '';        // the card whose panel is open in its flow: one at a time
  const toWorkBox = key => $('#item-' + CSS.escape(key) + ' .to-work');
  const roundLink = r => '<a class="btn small to" href="#work" data-act="to-round" data-r="' + esc(r.id) + '">' + ic('gauge') + '<span>See <b>' + esc(rName(r)) + '</b> on Work</span></a>';
  const syncLinks = () => {
    for (const c of DATA.cards) {
      const rb = c.aboutRound ? $('#item-' + CSS.escape(c.key) + ' .to-round') : null, r = rb && (progressRec.rounds || []).find(q => q && q.id === c.aboutRound);
      if (rb) { rb.hidden = !r; repaint(rb, r ? roundLink(r) : ''); }
      const box = c.work ? toWorkBox(c.key) : null; if (!box) continue;
      const x = findWork(c.work);
      box.hidden = !x;
      if (!x) { if (peekOpen === c.key) peekOpen = ''; box.textContent = ''; continue; }
      if (!box.firstChild) box.innerHTML = '<p class="pk-line"><span class="pk-a"></span><button type="button" class="btn ghost icon pk-btn" data-act="peek" aria-controls="pk-' + esc(c.key) + '">' + ICON.chev + '</button></p><div class="peek" id="pk-' + esc(c.key) + '" role="group" hidden></div>';
      const btn = $('.pk-btn', box), panel = $('.peek', box), about = 'About ' + x.title, open = peekOpen === c.key;
      repaint($('.pk-a', box), workLink(c));
      btn.setAttribute('aria-expanded', open); btn.setAttribute('aria-label', about); btn.title = about; panel.setAttribute('aria-label', about);
      repaint(panel, open ? peekHtml(x) : ''); panel.hidden = !open;
    }
    syncFloat();
  };
  const syncPeek = () => syncLinks();       // a card's link says how its task stands, which the answers move too
  const togglePeek = (key, btn) => {
    closeFloat();
    holdAt(btn, () => { peekOpen = peekOpen === key ? '' : key; syncLinks(); });
    if (peekOpen) plays(toWorkBox(key));
  };
  // With a mouse, resting on the link shows the same panel over the page. The button is the way for a keyboard or a
  // finger, so this one is for the eyes and the pointer only.
  let float = null, floatDue = 0, floatGone = 0, muted = '';
  const cardLink = t => t.closest?.('.dec-body > .to-work .pk-a > a') || null;
  const linkKey = a => a.closest('[data-item]').dataset.item;
  const closeFloat = () => { clearTimeout(floatDue); clearTimeout(floatGone); if (float) { float.box.remove(); float = null; } };
  // Below the link, or above where there is more room, inside the window and clear of the tabs and Send.
  const placeFloat = a => {
    const box = float.box, r = a.getBoundingClientRect(), wide = document.documentElement.clientWidth, w = Math.min(360, wide - 32);
    box.style.width = w + 'px'; box.style.maxHeight = '';
    const top = navEl ? Math.max(8, navEl.getBoundingClientRect().bottom + 8) : 8, send = !bar.hidden && $('.inner', bar), low = (send ? send.getBoundingClientRect().top : innerHeight) - 8;
    const h = box.offsetHeight, under = low - r.bottom - 4, over = r.top - 4 - top, down = h <= under || under >= over, room = Math.max(96, down ? under : over);
    box.style.maxHeight = room + 'px';
    box.style.left = Math.max(16, Math.min(r.left, wide - 16 - w)) + scrollX + 'px';
    box.style.top = (down ? r.bottom + 4 : r.top - 4 - Math.min(h, room)) + scrollY + 'px';
  };
  const syncFloat = () => {
    if (!float) return;
    const c = itemsById.get(float.key), x = c && findWork(c.work), a = $('.pk-a > a', toWorkBox(float.key) || undefined);
    if (!x || !a || !a.getClientRects().length) return closeFloat();
    repaint(float.box, peekHtml(x)); $$('a, button', float.box).forEach(e => { e.tabIndex = -1; });
    placeFloat(a);
  };
  const openFloat = key => {
    closeFloat();
    const at = toWorkBox(key); if (!at || peekOpen === key || !at.getClientRects().length) return;
    if (peekOpen) holdAt(at, () => { peekOpen = ''; syncLinks(); });
    const box = document.createElement('div'); box.className = 'peek peek-float'; box.setAttribute('aria-hidden', 'true'); document.body.appendChild(box);
    float = { key, box }; syncFloat();
  };
  document.addEventListener('pointerover', ev => {
    if (ev.pointerType !== 'mouse') return;
    const a = cardLink(ev.target), key = a && linkKey(a);
    if (float && (float.key === key || float.box.contains(ev.target))) clearTimeout(floatGone);
    if (!a || a.contains(ev.relatedTarget) || muted === key || float?.key === key) return;
    clearTimeout(floatDue); floatDue = setTimeout(() => openFloat(key), 300);
  });
  // Leaving both closes it, after a moment in which the pointer can cross from one to the other.
  document.addEventListener('pointerout', ev => {
    if (ev.pointerType !== 'mouse') return;
    const a = cardLink(ev.target), from = a || (float?.box.contains(ev.target) ? float.box : null);
    if (!from || from.contains(ev.relatedTarget)) return;
    if (a) { clearTimeout(floatDue); muted = ''; }
    if (float) { clearTimeout(floatGone); floatGone = setTimeout(closeFloat, 200); }
  });
  document.addEventListener('pointerdown', ev => { if (!float?.box.contains(ev.target)) closeFloat(); }, true);
  for (const e of ['hashchange', 'popstate', 'resize']) addEventListener(e, closeFloat);
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape' || !$('#viewer').hidden) return;
    // Kept shut only under a resting pointer: one that was inside the panel has left the link already.
    if (float) { muted = $('.pk-a > a', toWorkBox(float.key))?.matches(':hover') ? float.key : ''; return closeFloat(); }
    const box = peekOpen && toWorkBox(peekOpen), at = document.activeElement, inside = !!box && box.contains(at);
    if (!box || !(inside || !at || at === document.body)) return;
    const btn = $('.pk-btn', box); holdAt(btn, () => { peekOpen = ''; syncLinks(); });
    if (inside) btn.focus({ preventScroll: true });
  });
  // From a card to its row on Work, or from a row to a card on Review: the tab changes as its own tab would (a step Back
  // undoes), then the row or card comes into view with its title focused; a folded row or card opens first, and so does
  // a finished one Work leaves out while older work is folded away, and a helper's folded parent.
  const toTab = v => { if (location.hash !== '#' + v) { try { window.history.pushState(null, '', '#' + v); } catch (e) { location.hash = v; } } route(); };
  const toWork = id => {
    toTab('work');
    const at = () => { fillAll(); return $('#view-work :is(.w, .up)[data-id="' + CSS.escape(id) + '"]'); };
    if (upNext().findIndex(x => x.id === id) >= NEXT_SHOWN && !nextOpen) { nextOpen = true; renderWork(); }
    if (only.size && !at() && !workItems().some(x => x.id === id && [...only].some(k => isIn(x, k)))) { only.clear(); renderWork(); }      // filtered out: the filter goes first
    // A helper is drawn inside its parent, so a parent folded away opens too: the piece and every piece above it.
    if (!at() || at().hasAttribute('data-folded')) {
      const byId = new Map(workItems().map(x => [x.id, x]));
      for (let x = byId.get(id), n = 0; x && n < 8; x = typeof x.parent === 'string' ? byId.get(x.parent) : null, n++) openWork.add(x.id);
      openWork.add(id); renderWork();
    }
    const row = at(), t = row && $('.w-title', row); if (!t) return;
    // Finished work sits in its round: a round, or a fold in it, that is closed opens first.
    for (let d = row.parentElement.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
    const round = row.closest('.rdo'); if (round) sizeHead($(':scope > summary', round));
    t.tabIndex = -1; glideTo(row); t.focus({ preventScroll: true });
  };
  // Opening a tab first puts it back where it was left; Safari's engine drops a smooth scroll begun in that same frame.
  const glideTo = el => { const go = () => el.scrollIntoView({ block: 'start', behavior: reduce.matches ? 'auto' : 'smooth' }); if (reduce.matches) go(); else requestAnimationFrame(() => requestAnimationFrame(go)); };
  const toRound = id => {
    toTab('work');
    const at = () => $('#view-work .rd[data-r="' + CSS.escape(id) + '"]'); if (!at() && only.size) { only.clear(); renderWork(); }
    const li = at(), d = li && $(':scope > .rdo', li), head = d && $(':scope > summary', d); if (!head) return;
    for (let x = li.closest('details'); x; x = x.parentElement.closest('details')) x.open = true;
    d.open = true; fillRound(d.dataset.id); sizeHead(head);
    glideTo(li); head.focus({ preventScroll: true });
  };
  // Before and after scrolling sideways on a narrow screen: the one the keyboard reaches comes whole into view, its ring
  // too (a browser leaves one already partly in view where it is). After the focus has settled: Safari's engine reveals
  // the focused element once focusin is over, which would stop a scroll begun inside it.
  views.work.addEventListener('focusin', ev => {
    const f = ev.target.closest('.w-show figure'), s = f && f.parentElement; if (!s || s.scrollWidth <= s.clientWidth) return;
    requestAnimationFrame(() => {
      if (!f.isConnected || !f.contains(document.activeElement)) return;
      const q = f.getBoundingClientRect(), x = s.getBoundingClientRect().left + s.clientLeft, at = s.scrollLeft, w = s.clientWidth;
      const L = Math.floor(q.left - x + at - 4), R = Math.ceil(q.right - x + at + 4), to = L < at ? L : R > at + w ? R - w : at;
      if (to !== at) s.scrollTo({ left: Math.max(0, to), behavior: reduce.matches ? 'auto' : 'smooth' });
    });
  });
  // A round's figures play in once: when the reviewer opens it, or first scrolls to one. Never when Work redraws.
  const playIn = d => { if (!d || reduce.matches) return; d.classList.add('enter'); setTimeout(() => d.classList.remove('enter'), 800); };
  // How tall each round's heading is as it stands (a long name wraps), for what is jumped to inside it (page.css).
  const sizeHead = s => s.closest('.rd').style.setProperty('--rd-h', s.offsetHeight + 'px');
  const headSizes = 'ResizeObserver' in window ? new ResizeObserver(es => es.forEach(e => { if (e.target.isConnected) sizeHead(e.target); })) : null;
  const watchHeads = () => { headSizes?.disconnect(); $$('.rdo > summary', views.work).forEach(s => headSizes?.observe(s)); };
  // A round's heading stays at the top of the screen while the round is read (page.css), and a tap anywhere on it closes the
  // round, as does the bar at its end. Closing one from inside it leaves its heading where the eye is: under the tabs, never
  // rounds further down the page.
  const underNav = el => { const top = navEl && getComputedStyle(navEl).position === 'sticky' ? navEl.offsetHeight + (parseFloat(getComputedStyle(navEl).top) || 0) : 0, y = el.getBoundingClientRect().top; if (y < top + 8) scrollBy({ top: y - top - 8, behavior: 'instant' }); };
  const closeRound = (d, focus) => { if (!d) return; d.open = false; underNav(d); if (focus) $('summary', d).focus({ preventScroll: true }); };
  document.addEventListener('click', ev => {
    const h = ev.target.closest?.('.rdo > summary, .fold-p > summary, .rds-old > summary'), d = h && h.parentElement; if (!d || !d.open || ev.defaultPrevented) return;
    ev.preventDefault(); d.open = false; underNav(d);
  });
  let roundsSeen = null;
  const firstRounds = () => {
    const d = $('.rdo[open]', views.work); if (roundsSeen === true || !d) return;
    if (!('IntersectionObserver' in window)) { roundsSeen = true; return; }
    roundsSeen?.disconnect(); roundsSeen = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { roundsSeen.disconnect(); roundsSeen = true; playIn($('.rdo[open]', views.work)); } }); roundsSeen.observe(d);
  };
  // ---------- the tasks by state ----------
  // A switch per state above the list. Pressed, only its tasks show, in plain groups with the finished ones too: the rounds
  // step aside meanwhile, so a finished task is never pressed for and then left inside a closed round. For this visit only.
  const only = new Set();
  const NONE = { waiting: 'Nothing needs you now', stuck: 'Nothing is stuck now', given: 'Nothing you answered is waiting now', working: 'Nothing is in progress now', review: 'Nothing is being checked now', done: 'Nothing is done now', dropped: 'Nothing is dropped now' };
  const isIn = (x, k) => listAs(x) === k;
  // Where a long list of finished ones shows only its latest, the line says so: a count beside a shorter list is no count.
  let doneDrawn = 0;
  const siftWords = items => showingWords(only.size ? items.filter(x => [...only].some(k => isIn(x, k))).length : null, items.length, 'task') + (only.size && doneDrawn ? ', the latest ' + doneDrawn + (only.size > 1 ? ' done' : '') + ' shown' : '');
  const sift = k => { if (!k) only.clear(); else if (!only.delete(k)) only.add(k); renderWork(); if (!k) $('.only-r', views.work)?.scrollTo({ left: 0, behavior: 'instant' }); say(siftWords(workItems())); };
  const siftHtml = items => {
    const n = k => items.filter(x => isIn(x, k)).length, on = ORDER.filter(k => n(k) || only.has(k));
    if (!only.size && (on.length < 2 || items.length < 6)) return '';
    const none = ORDER.filter(k => only.has(k) && !n(k)).map(k => (items.some(x => alsoIs(x) === k) ? 'What is ' + STATUS[k].toLowerCase() + ' has a question for you: see ' + STATUS.waiting : NONE[k]) + '.').join(' '), left = items.some(x => [...only].some(k => isIn(x, k)));
    return '<div class="only"><div class="only-r" role="group" aria-label="Show only">' + on.map(k => switchHtml('only', k, only.has(k), gl(k), STATUS[k], n(k))).join('') + '</div>'
      + (only.size ? '<p class="only-say"><span>' + esc([none, left ? siftWords(items) : ''].filter(Boolean).join(' ')) + '</span> <button type="button" class="btn ghost small" data-act="only-all">Clear filter</button></p>' : '') + '</div>';
  };
  // The words the reviewer has selected on Work, by their row and their own text, to select again once it is drawn afresh.
  const textsOf = el => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) out.push(w.currentNode); return out; };
  const ROW = '.w[data-id], .up, .rd[data-r], .group', rowIs = el => (el.matches('.w, .up') ? ':is(.w, .up)[data-id="' + CSS.escape(el.dataset.id) + '"]' : el.matches('.rd') ? '.rd[data-r="' + CSS.escape(el.dataset.r) + '"]' : '.group[data-group="' + el.dataset.group + '"]');
  const keepWords = () => {
    const s = getSelection(), r = s && s.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null; if (!r || !views.work.contains(r.commonAncestorContainer)) return null;
    const xs = textsOf(r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentElement : r.commonAncestorContainer).filter(t => t.data.trim() && r.intersectsNode(t)); if (!xs.length) return null;
    const end = (t, at) => { const row = t.parentElement.closest(ROW); return row && { row: rowIs(row), data: t.data, nth: textsOf(row).filter(x => x.data === t.data).indexOf(t), at }; };
    const a = xs[0], z = xs[xs.length - 1], from = end(a, a === r.startContainer ? r.startOffset : 0), to = end(z, z === r.endContainer ? r.endOffset : z.data.length);
    return from && to && { from, to };
  };
  const giveWords = k => {
    const find = e => { const row = $(e.row, views.work), xs = row ? textsOf(row).filter(t => t.data === e.data) : []; return xs[e.nth] || xs[0]; }, a = k && find(k.from), z = k && find(k.to);
    if (a && z) getSelection().setBaseAndExtent(a, k.from.at, z, k.to.at);
  };
  const renderWork = () => {
    endMove();
    const rec = progressRec, b = rec.budgets || {}, items = workItems();
    const byTime = (p, q) => (when(q.ended) || when(q.updated) || 0) - (when(p.ended) || when(p.updated) || 0);   // finished work by when it finished
    const toks = items.map(x => num(x.tokens)), mins = items.map(x => num(x.minutes));
    const ref = { marks: agentMarks(items), usualTok: median(toks), usualMin: median(mins), titles: new Map(), nth: new Map(), kids: new Map(), team: new Map(), lead: new Map(), byTime };
    // Helpers sit under the piece that started them, one level deep. One not yet finished sits only under a parent in
    // the same state, so Work stays grouped by what each piece needs and every group counts what the header counts: one
    // that is stuck or needs you under a piece at work, one at work under finished work or a piece being checked, or one
    // whose parent isn't in the record (or is a helper itself), stands on its own in its group.
    const byId = new Map(items.map(x => [x.id, x])), going = x => listAs(x) !== 'done' && listAs(x) !== 'dropped';
    const helperOf = x => (typeof x.parent === 'string' && x.parent !== x.id ? byId.get(x.parent) : null);
    // With states switched on, a finished helper isn't left inside a folded piece that is shown only for it.
    const inside = (x, q) => only.size && !going(x) && !only.has(listAs(q)) && foldsUp(q);
    const parentOf = x => { const q = helperOf(x); return q && !helperOf(q) && !(going(x) && listAs(x) !== listAs(q)) && !inside(x, q) ? q : null; };
    items.forEach(x => { const q = parentOf(x); if (q) ref.kids.set(q.id, [...(ref.kids.get(q.id) || []), x]); });
    // Its parent's roll-up and sums take every helper of a parent that can hold helpers, nested or standing on its own;
    // one standing on its own (a helper's helper too) names its parent on its row.
    items.forEach(x => { const q = helperOf(x); if (!q) return; if (!helperOf(q)) ref.team.set(q.id, [...(ref.team.get(q.id) || []), x]); if (!parentOf(x)) ref.lead.set(x.id, q); });
    const tops = items.filter(x => !parentOf(x));
    // Done: one row each (the first few shown), the latest first; opened, a piece shows in full.
    // What each task cost, by round, and the round a finished one is told in: the one it names, else the last that recorded
    // some of its cost. Work is one list (the owner, 23 Dec): what isn't finished, then each round with what it did.
    const rounds = (rec.rounds || []).filter(r => r && typeof r === 'object'), over = x => !going(x);
    ref.cost = new Map(); rounds.forEach(R => (tasksOf(R) ? tasksOf(R).list : []).forEach(t => { if (t && typeof t === 'object') ref.cost.set(t.id, [...(ref.cost.get(t.id) || []), { R, t }]); }));
    ref.costIn = (id, R) => (ref.cost.get(id) || []).find(g => g.R === R)?.t || null;
    ref.homeId = x => { if (!over(x)) return null; const named = rounds.find(r => r.id && r.id === x.round), last = (ref.cost.get(x.id) || []).slice(-1)[0]; return named ? named.id : last ? last.R.id : null; };
    ref.home = x => { const r = rounds.find(q => q.id && q.id === ref.homeId(x)); return r ? rName(r) : ''; };
    ref.inRound = R => tops.filter(x => ref.homeId(x) === R.id && R.id || (!over(x) && x.round && x.round === R.id) || ref.costIn(x.id, R));
    const apart = x => !ref.homeId(parentOf(x) || x);
    // A state switched on shows its pieces wherever they are told, and the piece a match sits under.
    ref.sift = only.size > 0;
    const shown = x => [x, ...(ref.kids.get(x.id) || [])].some(y => [...only].some(k => isIn(y, k))), inGroup = k => tops.filter(x => isIn(x, k) && (ref.sift ? shown(x) : going(x) || apart(x))).sort((p, q) => (q.status === 'stuck') - (p.status === 'stuck') || byTime(p, q));      // a stuck one with a question first: nothing else holds as much up
    const done = inGroup('done');
    const away = new Set(); let folded = 0;
    for (const x of done) if (foldsUp(x) && ++folded > FOLDED_SHOWN && !doneOpen) [x, ...(ref.kids.get(x.id) || [])].forEach(y => away.add(y.id));
    // Each title counted over the rows drawn open (a folded row has no Details, and its helpers aren't drawn), so rows
    // that share one are told apart in the order they're drawn.
    const hidden = x => away.has(x.id) || foldsUp(x) || (!!parentOf(x) && hidden(parentOf(x)));
    doneDrawn = away.size ? items.filter(x => isIn(x, 'done') && !away.has(x.id) && !(parentOf(x) && hidden(parentOf(x)))).length : 0;
    items.forEach(x => { if (!hidden(x)) ref.titles.set(x.title, (ref.titles.get(x.title) || 0) + 1); });
    let html = '', tail = ''; unfilled.clear();
    // Every group counts every piece in its state, helpers too wherever they sit, as the header and the tab do; finished
    // and dropped work counts here what no round tells. A group there only for what sits under its pieces counts those.
    const inState = k => items.filter(x => isIn(x, k) && (ref.sift || going(x) || apart(x))).length, earlier = rounds.length && !ref.sift ? ' earlier' : '';
    const group = k => {
      const list = k === 'done' ? done : inGroup(k); if (!list.length) return '';
      return '<section class="group" data-group="' + k + '"><h2>' + gl(k) + '<span class="st-lbl" data-tone="' + GROUP_TONE[k] + '">' + esc(STATUS[k]) + (GROUPS.includes(k) ? '' : earlier) + '</span> <span class="n">' + (ref.sift && !only.has(k) ? list.length : inState(k)) + '</span></h2>'
        + '<ol class="rows">' + list.map(x => (away.has(x.id) ? '' : workRow(x, ref, b))).join('') + '</ol>'
        + (k === 'done' && folded > FOLDED_SHOWN ? '<button type="button" class="btn ghost small toggle" data-act="done-toggle" aria-expanded="' + doneOpen + '">' + ic('down', doneOpen ? 'flip' : '') + (doneOpen ? 'Show fewer' : 'Show ' + (folded - FOLDED_SHOWN) + ' more') + '</button>' : '') + '</section>';
    };
    // Dropped comes last: stopped for good, kept with the reason, so what was tried isn't tried again.
    if (ref.sift) html += [...ORDER.filter(k => only.has(k)), ...ORDER.filter(k => !only.has(k))].map(group).join('');
    else { html += GROUPS.map(group).join('') + upNextHtml(); tail += group('done') + group('dropped'); }
    if (!items.length && !upNext().length) html += '<div class="empty"><h2>No tasks recorded yet</h2><p>When ' + esc(AGENT) + ' starts a piece of work, it shows here with where it stands.</p></div>';
    // The live record has room for so many pieces: what it leaves out is said, never silently cut.
    const all = totalOf('work', items.length);
    if (all > items.length) tail += '<p class="note-line">Showing ' + items.length + ' of ' + all + ' pieces of work: what isn’t finished, then the latest finished.</p>';
    // A round open on the screen is being read: it stays open when a newer one arrives and opens too.
    $$('.rdo[open]', views.work).forEach(d => { const q = d.getBoundingClientRect(); if (q.height && q.bottom > 0 && q.top < innerHeight) detailsState.set(d.dataset.id, true); });
    html = siftHtml(items) + [html, ref.sift ? '' : costHtml(rec, ref), tail].map(h => (h ? '<div class="pane">' + h + '</div>' : '')).join('');
    // Drawn again in place: what had the keyboard's focus keeps it, found by its row and its place among the row's controls
    // (a time by its place, a part that opens by its name); outside a row, by its place in its own view, so a change in the other view doesn't move it.
    const ctl = 'button, a, summary, input, [tabindex]', a = document.activeElement, had = a && a !== views.work && views.work.contains(a), row = had ? a.closest('.w, .up, .rd[data-r]:not([data-r=""])') || a.closest('.group, .cost') : null;
    const at = had ? $$(ctl, row || views.work).indexOf(a) : -1, id = !row ? null : row.matches('.group') ? '.group[data-group="' + row.dataset.group + '"]' : row.matches('.cost') ? '.cost' : row.matches('.rd') ? '.rd[data-r="' + CSS.escape(row.dataset.r) + '"]' : ':is(.w, .up)[data-id="' + CSS.escape(row.dataset.id) + '"]', act = had ? a.dataset.act || '' : '', tm = had ? a.dataset.tm || '' : '', fold = had && a.matches('details[data-id] > summary') ? a.parentElement.dataset.id : '';
    const part = had && a.matches('.pk') ? '.pk[data-p="' + a.dataset.p + '"]' : had && a.matches('.pk-row') ? 'tr[data-p="' + a.closest('tr').dataset.p + '"] .pk-row' : '';
    const ticks = ticksIn(views.work), words = keepWords(), sx = $('.only-r', views.work)?.scrollLeft || 0;
    redrawing = true; drawnAs = listing();
    unwatchSeen(views.work); views.work.innerHTML = html; redrawing = false; fitPlans(views.work); $$('.where', views.work).forEach(applySpot); watchSeen(views.work); watchBa(views.work); watchHeads(); reTick(views.work, ticks); schedule();
    if (sx) $('.only-r', views.work)?.scrollTo({ left: sx, behavior: 'instant' });
    if ((id && !$(id, views.work)) || words) fillAll(); else fillRounds();      // what had the focus may be in a closed round by now
    giveWords(words);
    if (!had) return;
    const now = id === null ? views.work : $(id, views.work), xs = now ? $$(ctl, now) : [];
    // A title up next holds the focus only as a link's end: the new one takes it, or its task's title once started.
    const title = had && a.matches('.up > .w-title') && now && $('.w-title', now); if (title) title.tabIndex = -1;
    const same = title || (tm && xs.find(x => x.dataset.tm === tm)) || (part && xs.find(x => x.matches(part))) || (act === 'to-work' && a.dataset.id && xs.find(x => x.dataset.act === act && x.dataset.id === a.dataset.id && !x.closest('.lanes') === !a.closest('.lanes'))) || (act === 'only' && xs.find(x => x.dataset.k === a.dataset.k)) || (fold && xs.find(x => x.matches('details > summary') && x.parentElement.dataset.id === fold)) || act && (xs[at]?.dataset.act === act ? xs[at] : xs.find(x => x.dataset.act === act)) || (act ? null : xs[at]) || xs[0] || (only.size ? $('.only [aria-pressed="true"]', views.work) : null);
    redrawing = !!part && !!same && same.matches(part);
    if (part && !redrawing) setPeek(null);      // its part is gone: nothing is left shown for it
    if (same) same.focus({ preventScroll: true });
    redrawing = false;
    // A task that finished into a closed round can't hold the focus: the round's heading takes it.
    let shut = null; if (same && document.activeElement !== same) for (let d = same.closest('details:not([open])'); d; d = d.parentElement.closest('details:not([open])')) shut = d;
    if (shut) $('summary', shut).focus({ preventScroll: true });
    if (words && getSelection().isCollapsed) giveWords(words);      // Safari lets go of a selection as the focus moves
  };
  // ---------- what is read stays where it is ----------
  // Work drawn again because something came, never because of a tap: the words at the top of the screen are found again by
  // their row and by their own text, and the page is scrolled to where they stood. When they are gone, or their task has
  // moved to another group, the next words down hold the place. At the very top the page stays there, so what is new shows.
  const boxOf = t => { const r = document.createRange(); r.selectNodeContents(t); return r.getBoundingClientRect(); };
  // The texts in an element, passing over whole any part that skip names: a page of work holds thousands.
  const textsBut = (el, skip) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, x => (x.nodeType === 3 ? (x.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) : skip(x) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP)), out = [];
    while (w.nextNode()) out.push(w.currentNode); return out;
  };
  const ownTexts = row => textsBut(row || views.work, e => e.matches(ROW));
  const wayTo = row => { const way = []; for (let r = row; r && views.work.contains(r); r = r.parentElement.closest(ROW)) way.unshift(rowIs(r)); return way.join(' '); };
  const wordsNow = () => {
    // A round's heading that sticks under the tabs covers what is behind it, and says nothing of where the page is.
    const heads = $$('.rdo[open] > summary', views.work).filter(e => { const cs = getComputedStyle(e); return shows(e) && cs.position === 'sticky' && e.getBoundingClientRect().top <= parseFloat(cs.top) + .5; });
    const top = Math.max(topEdge(), ...heads.map(e => e.getBoundingClientRect().bottom)), out = [], rows = new Map();
    const passed = e => { const r = e.getBoundingClientRect(); return (r.height > 0 && (r.bottom <= top || r.top > 2 * innerHeight)) || e.matches('.vh, .leaving, .w-to, svg') || heads.includes(e) || (e.matches('details:not([open]) > :not(summary)')); };
    for (const t of [...textsBut(awayEl, passed), ...textsBut(views.work, passed)]) {
      const r = boxOf(t); if (r.width <= 1 || r.bottom < top + 12 || !shows(t.parentElement)) continue;      // less than a line of it in sight isn't being read
      const row = t.parentElement.closest(ROW); if (!rows.has(row)) rows.set(row, { way: wayTo(row), all: ownTexts(row) });
      const { way, all } = rows.get(row); out.push({ t, y: r.top, way, data: t.data, nth: all.filter(x => x.data === t.data).indexOf(t) });
    }
    // Scrolled past the header, a group's heading or the row of states only stands over the task being read, and a new task
    // lands between them: the words of whatever else is on the screen hold first.
    const over = k => (k.t.parentElement.closest('.only, .group > h2, .group > .btn') ? 1 : k.y >= innerHeight ? 2 : 0);
    return navEl.hasAttribute('data-stuck') || navEl.getBoundingClientRect().bottom <= 0 ? out.sort((a, b) => over(a) - over(b)) : out;
  };
  const wordsAgain = k => {
    if (k.t.isConnected) return k.t;
    const row = k.way ? $(k.way, views.work) : null; if (k.way && !row) return null;
    const all = ownTexts(row), t = all.filter(x => x.data === k.data)[k.nth] || all.find(x => x.data.startsWith(k.data) && k.data.length > 20);      // or the same words, gone on
    return t && shows(t.parentElement) ? t : null;
  };
  // Returns the words that held, once found again.
  const holdPlace = draw => {
    if (views.work.hidden || scrollY < 1) { draw(); return null; }
    const was = wordsNow(); let k = null, t = null; anchorOff(was, true);
    try {
      draw(); for (k of was) if ((t = wordsAgain(k))) break;
      for (let n = 0; t && n < 3; n++) {
        const d = boxOf(t).top - k.y; if (Math.abs(d) < .1) break;
        // Less under them than there was: the end of the page is held off until the reader scrolls away from it.
        const short = scrollY + d + innerHeight - document.documentElement.scrollHeight; if (short > 0) { lent = true; views.work.style.minHeight = views.work.offsetHeight + Math.ceil(Math.max(short, d + innerHeight - $('.wrap').getBoundingClientRect().bottom)) + 'px'; }
        scrollBy({ top: d, behavior: 'instant' });
      }
    } finally { anchorOff(was, false); }
    return t;
  };
  let lent = false;
  addEventListener('scroll', () => {
    if (!lent || views.work.hidden) return;
    const v = views.work, r = v.getBoundingClientRect(), need = Math.max(0, r.height - Math.max(0, document.documentElement.scrollHeight - innerHeight - scrollY)), own = v.lastElementChild ? v.lastElementChild.getBoundingClientRect().bottom - r.top : 0;
    if (need <= own) { lent = false; v.style.minHeight = ''; } else v.style.minHeight = need + 'px';
  }, { passive: true });
  // ---------- a task that changes state while the reviewer looks ----------
  // A live record that moves a task: its glyph, its heard word and a small label change where it stands, long enough to be
  // seen; then Work is drawn afresh, as ever, and everything glides from where it was to where it is (transforms only, so
  // nothing is laid out twice). It waits while a finger or a key is down and just after, and never plays with Reduce Motion,
  // for the record the page starts from, or while the page is hidden. Any other redraw of Work places it all at once.
  const HOLD = 300, MOVE = 350, MOVE_EASE = 'cubic-bezier(.45,.05,.2,1)';     // slow to start, so the eye can follow it across the screen
  const UNITS = '.only, .group > h2, .group > .btn, .w, .up, .pane > .note-line, .cost > :not(.rds, .rds-old), .rds-old > summary, .rd, .rd-b > *, .rt';
  let moveAt = 0, moving = [], handDown = false, handUp = -1e9, keyAt = -1e9;
  const hand = ev => { handDown = ev.type === 'pointerdown' || ev.type === 'touchstart' || (ev.type.startsWith('touch') && ev.touches.length > 0); if (!handDown) handUp = performance.now(); };
  ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchcancel'].forEach(t => addEventListener(t, hand, { capture: true, passive: true }));
  // A record may draw the row under a finger again, and a touch reports only to what it began on, still there or not: ask that too.
  addEventListener('touchstart', ev => ['touchend', 'touchcancel'].forEach(t => ev.target.addEventListener(t, hand, { passive: true })), { capture: true, passive: true });
  addEventListener('pointercancel', ev => { if (ev.pointerType !== 'touch') hand(ev); }, true);     // a finger that scrolls is still down: its touchend says when it lifts
  addEventListener('pointermove', ev => { if (handDown && ev.pointerType === 'mouse' && !ev.buttons) hand(ev); }, { capture: true, passive: true });      // let go outside the window
  addEventListener('keydown', () => { keyAt = performance.now(); }, true);
  const handsOn = () => { const t = performance.now(); return handDown || t - Math.max(handUp, scrolledAt) < 150 || t - keyAt < 600; };
  // A glide that has ended leaves nothing behind, and leaves alone a change already waiting to go after it.
  const settleMove = () => { const run = moving; moving = []; run.forEach(a => a.cancel()); $$('.leaving, .w:not([data-to]) > .w-to', views.work).forEach(e => e.remove()); $$('[data-moving]', views.work).forEach(e => e.removeAttribute('data-moving')); anchorOff(views.work, false); };
  const endMove = () => { clearTimeout(moveAt); moveAt = 0; settleMove(); lent = false; views.work.style.minHeight = ''; };
  const shows = el => (typeof el.checkVisibility === 'function' ? el.checkVisibility() : el.getClientRects().length > 0);      // not in a closed round, which still has a box
  const topEdge = () => (navEl ? Math.max(0, navEl.getBoundingClientRect().bottom) : 0), onView = r => r.bottom > topEdge() && r.top < innerHeight;
  const movedRows = () => { const by = new Map(workItems().map(x => [x.id, x])); return $$(':is(.w, .up)[data-id]', views.work).filter(r => by.has(r.dataset.id) && (r.dataset.to || r.dataset.status) !== listAs(by.get(r.dataset.id)) && shows(r)).map(row => ({ row, x: by.get(row.dataset.id) })); };
  const toTag = x => { const t = document.createElement('span'); t.className = 'chip w-to'; t.dataset.tone = GROUP_TONE[listAs(x)] || 'neutral'; t.setAttribute('aria-hidden', 'true'); t.textContent = statusWord(x); return t; };
  const liveWork = () => {
    if (!workHeard || !glyphsMove || owed || reduce.matches || document.visibilityState !== 'visible' || typeof views.work.animate !== 'function') return renderWork();
    const rows = movedRows(), held = !!moveAt; if (!rows.length && !held) return renderWork();
    const seen = rows.filter(m => onView(m.row.getBoundingClientRect()));
    for (const { row, x } of seen) {
      setGlyph($(':scope > :is(.w-top, .w-fold) > .g, :scope > .g', row), rowState(x)); const v = $('.w-title .vh', row); if (v) v.textContent = heardState(x);
      $(':scope > .w-to', row)?.remove(); row.dataset.to = listAs(x); const t = toTag(x); row.append(t); t.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
    }
    clearTimeout(moveAt); moveAt = setTimeout(() => safely(moveWork), seen.length || $('[data-to]', views.work) ? HOLD : 0);
  };
  // Each block that can move on its own, by a name it keeps through a redraw, and where it is on the screen now.
  const unitsOf = () => {
    const out = new Map(), n = {};
    for (const el of $$(UNITS, views.work)) {
      if (!shows(el) || el.closest('.leaving')) continue;
      const up = el.parentElement.closest('.w, .rd, .group'), k = el.matches('.w, .up') ? 'w:' + el.dataset.id : [up ? up.dataset.id || up.dataset.r || up.dataset.group : '', el.dataset.r || $(':scope > a', el)?.dataset.id || el.className || el.tagName].join('|');
      n[k] = (n[k] || 0) + 1; out.set(k + (n[k] > 1 ? '|' + n[k] : ''), { el, r: el.getBoundingClientRect() });
    }
    return out;
  };
  // A task whose new place is far off the screen fades where it stood while the others close up over it, so there is
  // never a hole.
  const fadeOut = ({ el, r }, group) => {
    const g = document.createElement('div'), at = views.work.getBoundingClientRect(); g.className = 'leaving'; g.inert = true; g.setAttribute('aria-hidden', 'true');
    g.innerHTML = '<div class="group" data-group="' + esc(group) + '"><ol class="rows"></ol></div>'; g.style.cssText = 'left:' + (r.left - at.left) + 'px;top:' + (r.top - at.top) + 'px;width:' + r.width + 'px';
    [el, ...$$('*', el)].forEach(e => { e.removeAttribute('id'); e.removeAttribute('data-id'); e.removeAttribute('data-seen'); }); $('.rows', g).append(el); views.work.prepend(g);
    const a = g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MOVE, fill: 'forwards' }); a.finished.then(() => g.remove(), () => {}); return a;
  };
  // The record as it is now, on screen. With Work open it waits while a finger or button is down, a key was just pressed or
  // the page is scrolling, and moves nothing that is being read; the header's lines and the away panel go with it.
  let drawAt = 0, drawLive = false;
  const drawRecord = (live, same) => {
    if (drawAt || listing() !== drawnAs) same = false;      // a draw still owed isn't dropped
    clearTimeout(drawAt); drawAt = 0; drawLive = drawLive || (live && workHeard);      // the first record is the page opening
    if (!views.work.hidden && !same && handsOn()) { drawAt = setTimeout(() => safely(() => drawRecord(false)), 50); return; }
    const as = drawLive, figs = as ? figsNow() : null; drawLive = false;
    holdPlace(() => { if (!views.work.hidden && !same) safely(as ? liveWork : renderWork); safely(renderSummary); safely(syncLinks); renderLive(); safely(freshAway); });
    if (figs) safely(() => turnFigures(figs));      // a task about to glide turns its own as it goes (moveWork)
  };
  const moveWork = () => {
    const draw = () => { renderWork(); safely(drawNeeds); };
    if (views.work.hidden || reduce.matches || document.visibilityState !== 'visible') return holdPlace(draw);
    if (handsOn()) { moveAt = setTimeout(() => safely(moveWork), 50); return; }
    const by = new Map(workItems().map(x => [x.id, x])), was = unitsOf(), H = innerHeight, near = r => r.top < 1.5 * H && r.bottom > -.5 * H, sel = getSelection();
    const went = new Map([...was].filter(([k, u]) => k.startsWith('w:') && by.has(u.el.dataset.id) && listAs(by.get(u.el.dataset.id)) !== u.el.dataset.status).map(([k, u]) => [k, { ...u, x: by.get(u.el.dataset.id), group: u.el.closest('.group')?.dataset.group || '' }]));
    // One that finishes while it is being read (its Details opened, the focus or a selection in it) stays open.
    for (const { el, x } of went.values()) if ((x.status === 'done' || x.status === 'dropped') && (detailsState.get('w:' + x.id) === true || el.contains(document.activeElement) || (sel && !sel.isCollapsed && el.contains(sel.anchorNode)))) openWork.add(x.id);
    const figs = figsNow(), read = holdPlace(draw); anchorOff(views.work, true);
    const now = unitsOf();
    const shift = new Map(), run = [], opt = { duration: MOVE, easing: MOVE_EASE, fill: 'backwards' };
    for (const [k, { el, r }] of now) {
      const o = was.get(k), base = shift.get(el.parentElement.closest(UNITS)) || [0, 0], to = read && el.contains(read) ? [0, 0] : o && near(o.r) && near(r) ? [o.r.left - r.left, o.r.top - r.top] : base, x = to[0] - base[0], y = to[1] - base[1];
      shift.set(el, to);
      if (Math.abs(x) > .5 || Math.abs(y) > .5) run.push(el.animate([{ transform: 'translate(' + x + 'px,' + y + 'px)' }, { transform: 'none' }], opt));
      else if (el.matches('.w, .up') && onView(r) && !(o && near(o.r))) run.push(el.animate([{ opacity: 0 }, { opacity: 1 }], opt));      // new here, or come from far off
      if (went.has(k) && near(r)) { el.dataset.moving = ''; if (onView(went.get(k).r)) { const t = toTag(went.get(k).x); el.append(t); run.push(t.animate([{ opacity: 1 }, { opacity: 1, offset: .7 }, { opacity: 0 }], { duration: MOVE + 200, fill: 'forwards' })); } }
    }
    for (const [k, u] of went) if (onView(u.r) && !(now.has(k) && near(now.get(k).r))) run.push(fadeOut(u, u.group));
    moving = run; turnFigures(figs);
    Promise.all(run.map(a => a.finished)).then(() => { if (moving === run) settleMove(); }, () => {});
  };

  // ---------- at a glance ----------
  // Answered: a pick, None of these, or the note chosen as the answer (a card with nothing to pick: its note). Decide
  // later is apart: neither answered nor waiting on the reviewer now, and counted where it can be found. A card Claude
  // changed after it was answered needs the reviewer again.
  // One account of state (C9): the header's chips, the tabs' counts and the bar count the same way. A card holding two answers is
  // neither answered nor left for later: it needs the reviewer.
  const deferred = c => kindOf(c, get(c.key)) === 'later' && !heldOf(c.key);
  const answered = c => kindOf(c, get(c.key)) === 'answer' && !heldOf(c.key);
  // What is left for the reviewer: every question neither answered nor left for later, in the page's order. The header,
  // the tab, the browser's own tab and the bar all give this one number. Leaving one for later is a decision made: it is
  // said beside the count, always in words, and nothing leads back to it but its own link at the top (the owner, round 21).
  const leftFor = () => DATA.cards.filter(c => c.mode !== 'none' && !answered(c) && !deferred(c));
  const laterFor = () => DATA.cards.filter(c => c.mode !== 'none' && deferred(c));
  let laterAt = '';      // the last one its count led to: pressed again, it leads to the next
  const laterOn = () => { const q = laterFor(); return (laterAt = (q[(q.findIndex(c => c.key === laterAt) + 1) % q.length] || { key: '' }).key); };
  const nextFor = () => leftFor()[0] || null;
  // The button goes on from the card being read, round to the first again, so pressing it leads through them all. That
  // card is the last one to have reached the top; at the page's end, where the last few can't, the one it last led to.
  let ledTo = '';
  const readLine = () => (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) + 60;
  // Until the first question has reached the top, or the button led to it, the button says First question.
  let begunRaf = 0;
  addEventListener('scroll', () => { if (begun || begunRaf || views.review.hidden) return; begunRaf = requestAnimationFrame(() => { begunRaf = 0; const c = nextFor(), el = c && document.getElementById('item-' + c.key); if (begun || !el || !el.getClientRects().length || el.getBoundingClientRect().top > readLine()) return; begun = true; renderBar(); }); }, { passive: true });
  const nextOn = () => {
    const q = leftFor(), y = readLine();
    const box = c => document.getElementById('item-' + c.key)?.getBoundingClientRect(), led = DATA.cards.findIndex(c => c.key === ledTo), r = led >= 0 && box(DATA.cards[led]);
    const at = views.review.hidden ? -1 : r && r.top < innerHeight && r.bottom > y && scrollY + innerHeight >= document.documentElement.scrollHeight - 2 ? led : DATA.cards.findLastIndex(c => { const b = box(c); return b && b.top <= y; });
    const i = at < 0 ? -1 : q.indexOf(DATA.cards[at]), to = i >= 0 ? q[(i + 1) % q.length] : (at >= 0 && q.find(c => DATA.cards.indexOf(c) > at)) || q[0] || null;
    ledTo = to ? to.key : ''; begun = true; renderBar(); return to;
  };
  // A task that waits on the reviewer with no question to count it by is said in words, and counts in the browser's tab;
  // one that is stuck with none is said too, so the page never says nothing needs them while it can't go on.
  const stuckAlone = () => workItems().filter(x => x.status === 'stuck' && !openAsks(x).length && !asksOf(x).some(deferred)).length;
  const tasksSay = () => { const n = tasksForYou(), k = stuckAlone(); return n ? plural(n, 'task') + ' on Work need' + (n === 1 ? 's' : '') + ' you.' : k ? plural(k, 'task') + ' on Work ' + (k === 1 ? 'is' : 'are') + ' stuck.' : ''; };
  // The header's Needs you, kept true: Claude's own words stand while nothing is answered, after how many answers it
  // asks for; then the page says what is left, that only Send is, or that nothing is. It says ready or saved only where
  // the bar would: never while a change waits to be saved, or a send isn't finished.
  // With Work open, a task's move waits for its glide, or for a finger to lift: its count here goes with it, so the line
  // never grows or shrinks over a list that hasn't moved yet.
  let needsYou = { n: 0, say: '' };
  const drawNeeds = () => {
    const li = $('.head .update [data-u="needs"]'); if (!li || !ready) return;
    if (views.work.hidden || !(drawAt || moveAt)) needsYou = { n: tasksForYou(), say: tasksSay() };
    const asks = DATA.cards.filter(c => c.mode !== 'none'), n = leftFor().length, later = laterFor().length, words = $('.u-w', li), num_ = $('.u-n', li);
    const tasks = needsYou.n, more = tasks ? ', and ' + plural(tasks, 'task') + ' on Work' : '', fresh = n === asks.length && !later, wait = DATA.cards.some(c => pending(c.key)), going = outgoing().length > 0 || wait, half = !sending && !!recovering(), held = DATA.cards.filter(c => c.mode === 'none' && heldOf(c.key)).length;
    const t = !asks.length ? (tasks ? needsYou.say : '') : fresh ? plural(n, 'answer') + more + '.' : n ? plural(n, 'answer') + ' left' + (later ? ', ' + later + ' more for later' : '') + more + '.'
      : sending ? 'Sending your answers.' : half ? 'Your last send isn’t finished.' : held ? (held === 1 ? 'One note has' : held + ' notes have') + ' two versions.' : !going ? needsYou.say || 'Nothing now.' : unsaved.size || offline() || (wait && !(canSend === 'available' && leases)) ? 'All answered, not all saved yet.' : canSend === 'available' && leases && !movedOn() ? 'Your answers are ready to send.' : 'Your answers are saved.';
    if (num_.textContent !== t) num_.textContent = t;
    words.hidden = !fresh;
    // While a question waits, the words are the way to it.
    const go = $('.u-go', li), to = nextFor();
    if (to && !go) { const a = document.createElement('a'); a.className = 'u-go'; a.dataset.act = 'to-card'; num_.before(a); a.append(num_, ' ', words); } else if (!to && go) go.replaceWith(...go.childNodes);
    if (to) { const a = $('.u-go', li); a.href = '#item-' + to.key; a.dataset.key = to.key; a.title = 'Go to ' + to.title; }
    const calm = !!asks.length && !n && !going && !sending && !half && !held && !needsYou.say, u = $('svg use', li), href = calm ? '#i-check' : '#g-needs';
    if (u.getAttribute('href') !== href) $('svg', li).outerHTML = calm ? ic('check') : gl('waiting');
  };
  // What waits to go, in the summary's words, once nothing is left to decide: '' when nothing does.
  let goDrawn = '';
  const goWord = () => (!sending && recovering() ? 'Send not finished' : !outgoing().length && !DATA.cards.some(c => pending(c.key)) ? '' : sending === 'dropping' || sending === 'confirming' ? goDrawn : sending ? 'Sending…' : canSend === 'available' && leases && !movedOn() && !unsaved.size && !offline() ? 'Ready to send' : 'Not sent yet');
  // All sent: every answered card's answer that stands is a send from this page of the draft's exact revision; answers
  // Claude took from chat are accepted in chat, never sent. '' while a send isn't finished.
  const sentWord = asks => {
    const hs = asks.filter(c => answered(c) || deferred(c)).map(c => { const h = headOf(c.id); return h && isSent(get(c.key), h) ? h.source : ''; });
    if (!hs.length || hs.some(x => !x)) return '';
    return hs.every(x => x === 'chat') ? 'All answers accepted in chat' : hs.some(x => x === 'chat') ? 'All answers sent or accepted in chat' : 'All answers sent';
  };
  const whyLi = (tone, html, why) => '<li data-tone="' + tone + '"><button type="button" class="why" data-act="why" title="' + esc(why) + '">' + html + '</button></li>';
  const renderSummary = () => {
    const asks = DATA.cards.filter(c => c.mode !== 'none');
    const open = leftFor().length, later = laterFor().length, going = goDrawn = goWord(), sent = sentWord(asks);
    const items = workItems(), count = k => items.filter(x => listAs(x) === k).length, stuck = items.filter(x => x.status === 'stuck'), asking = stuck.filter(alsoIs).length;      // one with a question open is listed under Needs you
    const jump = (act, at, href, html) => '<a class="why" data-act="' + act + '" ' + at + ' href="' + esc(href) + '">' + html + '</a>';      // a count that leads to what it counts
    const wr = progressRec.weekly, resets = wr ? when(wr.resetsAt) : null;
    const wk = wr && (!resets || resets > Date.now()) ? share(wr.percent) : null, out = [];
    // Each with the glyph of its state and that state's colour, always in words too. With nothing left to decide it says
    // the review is complete; with decisions left for later, how many (never "complete").
    const n = (key, v) => '<b' + figOf(key, v) + '>' + v + '</b>';      // a count that turns when it changes live
    if (!DATA.cards.length) out.push('<li>' + gl('open') + '<span>No decisions in this round</span></li>');
    // How many wait is Review's count (amber), never a chip saying it again (the owner accepted a quieter header).
    // Every question decided: while something waits to go, that is the news; once nothing does, that it was sent (the
    // owner, round 21: "All decisions answered" beside a bar offering to send read as finished).
    else if (!open && asks.length && (going || !sent)) out.push('<li data-tone="info">' + gl('draft') + '<span>' + (going || 'Not sent yet') + '</span></li>');
    else if (!open && !later) out.push('<li data-tone="good">' + gl('done') + '<span>' + (asks.length ? sent : 'No decisions waiting') + '</span></li>');
    // Those left for later: how many, and the way back to them, the only one the page offers.
    if (later) out.push('<li>' + jump('to-card', 'data-later', '#item-' + laterFor()[0].key, gl('later') + '<span>' + n('sum:later', later) + ' ' + (open ? '' : later === 1 ? 'decision ' : 'decisions ') + 'left for later</span>') + '</li>');
    if (stuck.length) out.push('<li data-tone="bad">' + jump('to-work', 'data-id="' + esc(stuck[0].id) + '" title="' + esc(AGENT + ' can’t go on with ' + (stuck.length === 1 ? 'this task' : 'these tasks') + ' without help.') + '"', '#work', gl('stuck') + '<span>' + n('sum:stuck', stuck.length) + ' stuck' + (asking && asking < stuck.length ? ', ' + asking + ' of them ' + (asking === 1 ? 'asks' : 'ask') + ' you' : '') + '</span>') + '</li>');
    // The same count as Work's switch and group; with nothing in progress, what is being checked, in its own words.
    if (count('working')) out.push('<li>' + gl('working') + '<span>' + n('sum:working', count('working')) + ' in progress</span></li>');
    else if (count('review')) out.push('<li>' + gl('review') + '<span>' + n('sum:review', count('review')) + ' being checked</span></li>');
    if (wk !== null) { const html = ic('gauge') + '<span><b' + figOf('week', wk) + '>' + Math.round(wk) + '%</b> of this week’s limit</span>'; out.push(wk >= 75 ? whyLi(wk >= 90 ? 'bad' : 'neutral', html, (wk >= 90 ? 'Almost all' : 'Most') + ' of this week’s usage limit is used' + (resets ? '; it resets ' + new Date(resets).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '') + '.') : '<li>' + html + '</li>'); }
    $('#summary').innerHTML = out.join('');
    const tab = (id, v) => { const e = $('#' + id); e.textContent = v || ''; e.dataset.fig = id; e.dataset.v = v; };
    tab('n-review', open); const yours = open + tasksForYou(); document.title = (yours ? '(' + yours + ') ' : '') + TITLE;
    drawNeeds();
    tab('n-work', items.filter(x => !['done', 'dropped'].includes(listAs(x))).length);      // as Work lists them: a finished one with a question open waits too
    fillStrip();                                    // after the tabs' counts, which set the room it has
    safely(syncPeek);                               // an open task follows the answers too
  };
  // The live record (supersteward.py sync puts it in db "progress", document "now"); the copy built into the page until then.
  // When the record was last brought up to date: on the header's line, under the title, on every screen.
  // The live line drops (liveDown): it is tried again by itself, after about 2, 5, 15 and 30 seconds and then every 60,
  // and at once when the internet or the reader comes back; never while the tab is hidden or there is no network, and
  // never two tries at once. Nothing is said for the first seconds, so a short drop passes unseen; then the line says it
  // (liveBroken) until the line is back. It only reads.
  const LIVE_WAITS = [2, 5, 15, 30, 60], LIVE_HUSH = 4000, LIVE_STUCK = 10000;
  // Trying again can't mend these: they are said at once and left to Reconnect.
  const LIVE_OVER = [...DENIED, 'revoked', 'capability_disabled', 'capability_removed', 'invalid_argument', 'transform_error'];
  let liveDown = false, liveBroken = false, liveOver = false, liveTryAt = 0, liveAsked = false, liveTries = 0, liveGen = 0, liveStop = null;      // liveTryAt: when the try under way began; liveAsked: by Reconnect
  let liveTimer = 0, liveHush = 0, liveDraw = 0;
  const online = () => navigator.onLine !== false, onTab = () => document.visibilityState === 'visible';
  // Reconnect keeps its place (and focus) while it tries: it says so, and only a line that works ends the failure. The
  // words may take a second row in the header: with the page scrolled, what is being read keeps its place.
  const renderLive = () => {
    const turns = liveBroken !== !!$('.upd [data-act="relive"]'), view = views[document.body.dataset.view], y0 = turns && scrollY > 1 ? view.getBoundingClientRect().top : null;
    drawLiveLine();
    if (y0 !== null) scrollBy({ top: view.getBoundingClientRect().top - y0, behavior: 'instant' });
  };
  const drawLiveLine = () => {
    if (liveBroken) {
      const words = 'Live updates stopped.' + (!liveOver && !liveAsked && online() ? ' Trying again…' : '');
      $$('.upd').forEach(el => {
        if (!$('[data-act="relive"]', el)) el.innerHTML = '<span></span> <button type="button" class="relive" data-act="relive"></button>';
        const w = el.firstChild, bb = $('[data-act="relive"]', el); if (w.textContent !== words) w.textContent = words;
        bb.textContent = liveAsked ? 'Reconnecting…' : 'Reconnect'; bb.setAttribute('aria-disabled', String(liveAsked));
        el.hidden = false; el.removeAttribute('data-on'); el.removeAttribute('data-old');
      });
      return;
    }
    const had = !!document.activeElement?.matches?.('.upd [data-act="relive"]');
    // Figures over a day old say so, in words, and the clock is grey again: the newest record Claude wrote is that old.
    // Within the hour, how long ago; after it, the date and time, never "yesterday" (the owner, round 4).
    const upd = when(progressRec.updated), old = !!upd && Date.now() - upd > DAY;
    const lead = old ? (progressLive ? 'Live, not updated since ' : 'Not updated since ') : progressLive ? 'Live, updated ' : 'Updated ';
    $$('.upd').forEach(el => { paint(el, upd ? ic('clock') + stamp(upd, lead, whenShort, 'upd') : ''); el.hidden = !upd; el.toggleAttribute('data-on', progressLive); el.toggleAttribute('data-old', old); });
    if (had) { const u = $$('.upd:not([hidden])').find(x => x.getClientRects().length); if (u) { u.tabIndex = -1; u.focus({ preventScroll: true }); } }
    schedule();
  };
  const rerender = (live, same) => { drawRecord(live === true, same === true); safely(syncFolds); safely(renderBar); DATA.cards.forEach(c => safely(() => syncVNote(c.key))); edgeAt = Infinity; schedule(); };
  // The line changes by itself only once a finger or a key has let go, as a record does on Work.
  const showLive = () => { clearTimeout(liveDraw); if (handsOn()) liveDraw = setTimeout(showLive, 50); else safely(renderLive); };
  const stopLive = () => { const f = liveStop; liveStop = null; if (typeof f === 'function') { try { f(); } catch (e) {} } };
  const tryLive = () => {
    if (!liveDown || liveOver || !onTab() || !online() || (liveTryAt && Date.now() - liveTryAt < LIVE_STUCK)) return;
    startProgressLive(false);
  };
  const liveNext = f => { clearTimeout(liveTimer); liveTimer = setTimeout(() => { if (!onTab() || !online()) return; liveTries++; f(); }, 1000 * LIVE_WAITS[Math.min(liveTries, LIVE_WAITS.length - 1)] * (.85 + Math.random() * .3)); };
  const liveSoon = () => liveNext(tryLive);
  // A new listener that has only this device's copy may hear no more when the db holds the same: the db is asked outright.
  const liveSure = gen => liveNext(() => {
    const mine = () => gen === liveGen && liveDown;
    if (mine()) within(store.progressNow(), 8000).then(r => { if (!mine()) return; liveBack(); if (r) { applyProgress(r); workHeard = true; } }, () => { if (mine()) liveSure(gen); });
  });
  const hushLive = () => {
    clearTimeout(liveHush);
    if (liveDown && !liveBroken) liveHush = setTimeout(() => { if (liveDown && !liveBroken && onTab()) sayStopped(); }, LIVE_HUSH);
  };
  const sayStopped = () => { liveBroken = true; showLive(); say('Live updates stopped.' + (liveOver ? ' Reconnect to try again.' : online() ? ' Trying again.' : '')); };
  // The reader is back on the tab, or (`fresh`) the internet is: called where the page already listens for both.
  const liveAgain = fresh => { if (!liveDown) return; if (fresh) { liveTries = 0; if (liveBroken) showLive(); } if (!liveBroken) hushLive(); tryLive(); };
  const liveLost = e => {
    const asked = liveAsked, first = !liveDown;
    liveGen++; stopLive(); clearTimeout(liveTimer); liveDown = true; liveTryAt = 0; liveAsked = false; liveOver = LIVE_OVER.includes(e && e.code);
    if (liveBroken) { if (asked) renderLive(); else showLive(); } else if (liveOver) sayStopped(); else if (first) hushLive();
    if (asked) say('Live updates are still stopped.');
    if (!liveOver) liveSoon();
  };
  const liveBack = () => {
    const said = liveBroken, asked = liveAsked;
    liveDown = liveBroken = liveOver = liveAsked = false; liveTryAt = liveTries = 0; clearTimeout(liveTimer); clearTimeout(liveHush);
    if (said) { if (asked) renderLive(); else showLive(); say('Live updates are back.'); }
  };
  // One listener at a time: the old one is stopped before the next begins, and a late word from it is nobody's. One that
  // has not answered stands (the host keeps at it), but Reconnect can be pressed again.
  const startProgressLive = asked => {
    const gen = ++liveGen; stopLive(); clearTimeout(liveTimer);
    if (liveDown) {
      liveTryAt = Date.now(); liveAsked = asked === true;
      if (liveAsked) { renderLive(); setTimeout(() => { if (gen === liveGen && liveAsked) { liveAsked = false; renderLive(); say('Live updates are still stopped.'); } }, LIVE_STUCK); }
    }
    const stop = store.watchProgress((v, e, copied) => {
      if (gen !== liveGen) return;
      if (!liveDone) setTimeout(() => { liveDone = true; safely(comeBack); });     // after this record is in
      if (!v) return liveLost(e);
      if (liveDown) { if (copied) liveSure(gen); else liveBack(); }
      applyProgress(v); workHeard = true;
    });
    if (gen === liveGen) liveStop = stop; else if (typeof stop === 'function') { try { stop(); } catch (e) {} }
  };
  // Relative times move on in place ("just now", "3m ago", past the hour a date): each time's words change where it
  // stands, so no list is drawn again for them and nothing the reviewer opened, turned or focused moves. A turned time
  // keeps its exact form and turns back to the new words. The page wakes when the next words change (a minute, an hour
  // or a day on, never sooner than a second), and at once when it is looked at again, so an old "just now" never shows.
  // What a moment changes beyond words is drawn again at that moment: finished work folding when its week is up, the
  // header's day-old warning, a weekly limit's reset, its pace running out or growing too old, the prompt cache going cold, and a new day for times that name the
  // day.
  const retime = () => {
    for (const t of $$('time[data-ago]')) {
      const rel = (t.dataset.lead || '') + AGO[t.dataset.ago](Date.parse(t.getAttribute('datetime'))), b = t.closest('.tm');
      if (b) { if (b.dataset.rel !== rel) { b.dataset.rel = rel; if (!b.hasAttribute('data-on')) { t.textContent = rel; nameTm(b, rel); } } }
      else { const h = agoHtml(rel); if (t.innerHTML !== h) t.innerHTML = h; }
    }
    // How long a piece has been at its phase ("Running checks for 12m") moves on each minute the same way.
    for (const e of $$('[data-since]')) { const m = Math.max(0, Date.now() - +e.dataset.since) / 60e3, h = spoken(fmtMin(m), minWords(m)); if (e.innerHTML !== h) e.innerHTML = h; }
    // So does a round's wait on the reviewer, with its total and every share: "until now" is only true while it moves.
    const el = timeNow && $('.tw[data-on]', views.work);
    if (el) {
      const [T, cmp] = timeNow(), all = timeSay(T, T.all), v = $('.stat-v', el.closest('.stat')), bars = $$('.tw-b > i', el), lines = $$('.tw-k > li[data-t]', el), put = (e, h) => { if (e.innerHTML !== h) e.innerHTML = h; };
      put(v, all);
      if (bars.length !== T.list.length) el.innerHTML = timeParts(T, cmp);       // the wait's first minute brings its part in
      else T.list.forEach((x, n) => {
        bars[n].style.flexGrow = x.m; put($('.v', lines[n]), timeSay(T, x.m)); $('.s', lines[n]).textContent = timeShare(T, x);
        if (x.k === 'waiting') { const c = $('.cmp', lines[n]); if (c && cmp) put(c, cmp); else if (c) c.remove(); else if (cmp) lines[n].insertAdjacentHTML('beforeend', '<span class="cmp">' + cmp + '</span>'); }
      });
    }
    moveLanes();
  };
  // When a time's words next change: whenShort's stop at the hour (a date from then on), whenLong's at a week.
  const nextWords = (ms, k) => {
    const age = Date.now() - ms, step = age < 3600e3 ? 60e3 : age < DAY ? 3600e3 : DAY;
    return age >= (k === 's' ? 3600e3 : WEEK) ? Infinity : ms + (Math.floor(Math.max(0, age) / step) + 1) * step;
  };
  const nextEdge = () => {
    const now = Date.now(), at = [], u = when(progressRec.updated), r = progressRec.weekly ? when(progressRec.weekly.resetsAt) : null, m = new Date(now);
    if (u) at.push(u + DAY + 1);
    if (r) at.push(r + 1);
    for (const x of workItems()) { const t = x.status === 'working' || x.status === 'review' ? heardAt(x) : null; if (t !== null) at.push(t + QUIET_AFTER); }      // a clock stops
    const P = paceOf(); if (P) at.push(when(progressRec.weekly.at) + DAY + 1, P.out + 1);      // the pace has run out, or its reading is too old to go by
    const R = (progressRec.rounds || []).filter(q => q && typeof q === 'object').pop(), w = R && R.current && R.cache && typeof R.cache === 'object' ? when(R.cache.warmUntil) : null;
    if (w) at.push(w + 1);              // the prompt cache's Warm until turns to Cold since
    m.setHours(24, 0, 0, 0); at.push(+m);
    return Math.min(...at.filter(t => t > now));
  };
  let edgeAt = Infinity, tickTimer = 0;
  const schedule = () => {
    clearTimeout(tickTimer); tickTimer = 0;
    if (document.visibilityState !== 'visible') return;
    if (Date.now() < edgeAt) edgeAt = nextEdge();       // an edge passed while the page was hidden waits for its redraw
    const at = Math.min(edgeAt, ...$$('time[data-ago]').map(t => nextWords(Date.parse(t.getAttribute('datetime')), t.dataset.ago)),
      ...$$('[data-since]').map(e => { const t = +e.dataset.since; return t + (Math.floor(Math.max(0, Date.now() - t) / 60e3) + 1) * 60e3; }),
      ...($('.tw[data-on]') ? [(Math.floor(Date.now() / 60e3) + 1) * 60e3] : []));      // a round's wait, as the minute turns
    if (isFinite(at)) tickTimer = setTimeout(timeTick, Math.min(Math.max(at - Date.now(), 1000), 2 ** 31 - 1));
  };
  const timeTick = () => { safely(Date.now() >= edgeAt ? rerender : retime); schedule(); };
  // Coming back, Review's lines are brought up to date as before (the bar, the header's chips, folded rows); Work's
  // rows only have their times moved on, unless a moment passed meanwhile changes more.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return schedule();
    if (Date.now() < edgeAt) { safely(renderSummary); safely(syncFolds); safely(renderBar); DATA.cards.forEach(c => safely(() => syncVNote(c.key))); }
    timeTick();
  });

  // ---------- start ----------
  const reloaded = keptPlaces();
  renderItems(); holdFolds(); route(); renderLive();      // the first look's baseline waits for the page's marks (takeMarks)
  comeAgain(reloaded);
  asideUp = true; sayAside();
  setTimeout(() => { liveDone = true; safely(comeBack); }, 8000);
  marksLate = setTimeout(() => { if (!marksIn && !viewOnly) takeMarks(null); }, 8000);      // a db that never connects holds nothing up
  // A still or film says it's loading until it has (mediaBtn), and says so in its place if it can't, rather than leaving
  // it blank: Couldn't load in its name, said once out loud, with Try again right there. A tile's own button tries again
  // (it would open nothing full screen); full screen has a Try again button of its own. Tried again, it says how it went.
  const mediaBox = m => m.closest('#viewer .frame') || m.closest('.media, .ba');
  const mediaClear = box => { for (const a of ['aria-busy', 'aria-describedby', 'data-failed', 'data-retry']) box.removeAttribute(a); };
  const mediaReady = m => {
    const box = mediaBox(m); if (!box || (box.hasAttribute('data-ready') && !box.hasAttribute('data-failed'))) return;
    if ($$('img', box).some(i => i !== m && i.complete && !i.naturalWidth)) return;      // one of a slider's two loading doesn't clear the other's failure
    const again = box.hasAttribute('data-retry');
    mediaClear(box); box.setAttribute('data-ready', ''); box.querySelector('.fail')?.remove();
    if (box.dataset.name) box.setAttribute('aria-label', box.dataset.name);
    if (again) say((box.dataset.what || 'The ' + (box.dataset.kind || 'picture')) + ' loaded.');
  };
  // A still or film says it couldn't load once in each place it stands, a card's tile or a Work row's picture (so a row
  // drawn again doesn't say it again), and full screen each time it shows one; again whenever the reviewer tries it
  // again. Several at once are said in one sentence.
  const failSaid = new Set(); let failQ = [], failT = 0;
  const mediaFailed = m => {
    const box = mediaBox(m); if (!box) return;
    const kind = box.dataset.kind || (m instanceof HTMLVideoElement ? 'film' : 'picture'), what = box.dataset.what || '', tile = box.classList.contains('media');
    const again = box.hasAttribute('data-retry'), focused = box.contains(document.activeElement), words = 'Couldn’t load this ' + kind;
    mediaClear(box); box.setAttribute('data-ready', ''); box.setAttribute('data-failed', '');
    if (!box.querySelector('.fail')) box.insertAdjacentHTML('beforeend', '<span class="fail"><span>' + words + '</span>' + (tile ? '<span class="btn small">' : '<button type="button" class="' + (box.matches('.ba') ? 'btn small' : 'lb-btn') + ' lb-retry" data-act="media-retry">')
      + ic('repeat') + '<span>Try again</span>' + (tile ? '</span>' : '</button>') + '</span>');
    if (tile) { box.setAttribute('aria-label', words + (what ? ': ' + what : '') + '. Try again'); box.removeAttribute('aria-haspopup'); }      // it tries again rather than opening the viewer
    else if (focused) $('.fail button', box)?.focus();
    const place = box.closest('.tile, .w'), at = (place ? (place.dataset.item || place.dataset.id) + '/' + (box.dataset.opt || place.dataset.opt) + ' ' : '') + (m.currentSrc || m.getAttribute('src') || '');
    if (tile && !again && failSaid.has(at)) return;
    if (tile) failSaid.add(at);
    failQ.push(words + (what ? ': ' + what : ''));
    clearTimeout(failT); failT = setTimeout(() => { say(failQ.length === 1 ? failQ[0] + '.' : 'Couldn’t load ' + failQ.length + ' pictures or films.'); failQ = []; }, 300);
  };
  // In place: the same still or film is fetched afresh, a still as a new element (Safari doesn't fetch the same src again
  // for the one that failed), which full screen then pans and zooms; a film on its card plays again if it's the one on
  // screen. Full screen, the keyboard waits on the frame meanwhile.
  const retryMedia = box => {
    const both = box && (box.matches('.ba') ? box : $(':scope > .ba', box));
    if (both) {        // a slider: whichever of its two failed is fetched afresh, and the keyboard waits on its range
      const held = box.contains(document.activeElement);
      mediaClear(box); box.removeAttribute('data-ready'); box.setAttribute('data-retry', ''); $(':scope > .fail', box)?.remove();
      $$('img', both).filter(i => !i.naturalWidth).forEach(i => i.replaceWith(i.cloneNode()));
      if (held) $('.ba-range', both).focus({ preventScroll: true });
      return;
    }
    const m = box && box.querySelector('img, video'); if (!m) return;
    const tile = box.classList.contains('media'), wait = $('.wait', box);
    if (!tile && box.contains(document.activeElement)) box.focus({ preventScroll: true });
    mediaClear(box); box.removeAttribute('data-ready'); box.setAttribute('data-retry', ''); box.querySelector('.fail')?.remove();
    if (tile) { box.setAttribute('aria-busy', 'true'); if (wait) box.setAttribute('aria-describedby', wait.id); box.setAttribute('aria-label', box.dataset.name || ''); box.setAttribute('aria-haspopup', 'dialog'); }
    // Full screen, a film tried again plays as one that opened does, unless Reduce Motion holds it (show).
    if (m instanceof HTMLVideoElement) { m.load(); if (!tile && m === mediaEl) { if (reduce.matches) held = m; else m.play().catch(() => {}); } }
    else { const n = m.cloneNode(); m.replaceWith(n); if (m === mediaEl) mediaEl = n; }
  };
  document.addEventListener('load', ev => { if (ev.target instanceof HTMLImageElement) { fitSent(ev.target); mediaReady(ev.target); } }, true);
  for (const e of ['loadedmetadata', 'loadeddata']) document.addEventListener(e, ev => { if (ev.target instanceof HTMLVideoElement) mediaReady(ev.target); }, true);
  document.addEventListener('error', ev => { const m = ev.target; if (m instanceof HTMLVideoElement || m instanceof HTMLImageElement) mediaFailed(m); }, true);
  // Glyphs move once the saved answers have settled in, so the page doesn't animate what it only now learned.
  const settle = () => setTimeout(() => { glyphsMove = true; }, 300);
  // One card's answers as they stand, in place: nothing is drawn again, so the field being typed in keeps its caret, a
  // field being dictated into keeps listening, and open notes and Improve panels stay open.
  const showCard = key => {
    const c = itemsById.get(key), el = document.getElementById('item-' + key); if (!c || !el) return;
    const s = get(key), focused = document.activeElement && document.activeElement.matches('textarea') ? document.activeElement : null;
    showAnswer(key); syncAsk();
    $$('.note', el).forEach(box => {
      const ta = $('textarea', box), opt = box.dataset.opt, want = opt ? (own(s.notes, opt) || '') : s.note;
      ta.readOnly = !canEdit(key);
      if (viewOnly) ta.placeholder = ''; else if (!ready) ta.placeholder = 'Loading your answers…'; else if (ta.placeholder === 'Loading your answers…') ta.placeholder = NOTE_HINT;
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
  const openEditing = () => { if (ready) return; ready = true; redraw(); dropHeld(); settle(); };
  // Past ten seconds the cards open for writing; the bar says Send waits for the saved answers (no toast).
  const loadTimer = setTimeout(() => { if (!loaded) { slowLoad = true; openEditing(); renderBar(); } }, 10000);
  const showViewOnly = () => { if (!$('.viewonly')) views.review.insertAdjacentHTML('afterbegin', '<p class="viewonly">' + ic('lock') + '<span>' + esc(hostFault.length ? 'This page can’t save answers on ' + HOST_NAME + ': ' + andList(hostFault) + '.' : 'This page can’t save answers yet. Open it signed in to ' + HOST_NAME + '; if you already are, ask ' + AGENT + ' to switch saving on.') + '</span></p>'); };
  // The db refused a save for good (this viewer may not save here): everything turns read-only, says why, and offers
  // the answers to copy into chat, so nothing written is lost (A2, direction 10).
  const refuse = e => {
    if (!canWrite) return;
    canWrite = false; syncAllTools();
    // Every card holding a change the db hasn't taken says Not saved now, where it said it was saving or trying again.
    DATA.cards.forEach(c => { if (pending(c.key) || unsaved.has(c.key)) setState(c.key, 'Not saved', true); });
    if (!$('.readonly')) views.review.insertAdjacentHTML('afterbegin', '<div class="viewonly readonly"><p>' + ic('lock') + '<span>This page couldn’t save your answers' + (canSend === 'writers_only' ? ': only its editors can.' : '.') + ' Copy them to paste in chat with ' + esc(AGENT) + '.</span></p>'
      + '<button type="button" class="btn small" data-act="copy-answers">' + copyFace('Copy my answers', 'note') + '</button><textarea class="copybox" readonly hidden aria-label="Your answers"></textarea></div>');
    safely(redraw); safely(renderBar);
  };
  const copyAnswers = async b => {
    // Every answer as it stands here, a cleared one as withdrawn; a card held back (two answers, or changed since) is
    // left out and named, so nothing in chat passes for an answer the reviewer hasn't chosen (C5).
    const held = DATA.cards.filter(c => heldOf(c.key));
    const list = DATA.cards.filter(c => !heldOf(c.key) && (kindOf(c, get(c.key)) || headsOf(c.id).length)).map(c => [c.id, entryFor(c.key, readyOf(c.key) || kindOf(c, get(c.key)) || 'withdrawn')]);
    const text = [list.length ? messages(list, '').map(p => p.text).join('\n\n') : 'No answers yet.',
      held.length ? 'Left out until you choose or check them: ' + held.map(c => '“' + clean(c.title).replace(/\s*\n\s*/g, ' ') + '” [' + c.id + ']').join(', ') + '.' : ''].filter(Boolean).join('\n\n');
    copyOut(text, $('.readonly .copybox'), '', 'Select the answers below and copy them.', b);
  };
  // To the clipboard; where it's refused, the whole text shows in its box, selected, to copy by hand. Copied, the button
  // says so; a message at the foot only where there is more to know (also).
  const copyOut = async (text, box, also, byHand, b) => {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {}
    if (!ok) unCopied(b);
    if (!ok && box) { box.hidden = false; box.value = text; grow(box); box.focus(); box.select(); try { ok = document.execCommand('copy'); } catch (e) {} }
    if (!ok) return toast(byHand);
    showCopied(b); if (also) toast(also);
  };
  // A hand-off: the round as text another chat (or another AI) can act on, sent nowhere. Each card with where its
  // answer stands, the answer as a send would say it, what it asked (each option by its letter, Claude's suggestion),
  // what it rests on and its code links; then the work the cards belong to, and any other work still open, with its
  // branch, where it lives and its checks. A card held back (two answers, or changed since) is named, never given an
  // answer, as in Copy my answers (C5). It opens by saying it is a copy and that only sent answers are decisions. Until
  // the saved answers have been read once (verified), it carries no answer and says so: a blank card isn't an unanswered one.
  const flat = t => clean(t).replace(/\s*\n\s*/g, ' ').trim();
  const codeText = k => (k && typeof k.path === 'string' ? 'Code: ' + k.path + (num(k.line) ? ':' + k.line + (num(k.end) ? '–' + k.end : '') : '') + (k.label ? ' (' + flat(k.label) + ')' : '')
    + (https(k.url) ? ' ' + k.url : k.local ? ', only on this computer' : '') : '');
  const evText = e => (typeof e === 'string' ? (e.trim() ? 'Evidence: ' + flat(e) : '') : isObj(e) && EVIDENCE[e.state] ? 'Evidence: ' + evSays(e) + (e.how ? ': ' + flat(e.how) : '') : '');
  const handoffCard = c => {
    const s = get(c.key), held = heldOf(c.key), kind = kindOf(c, s), hs = headsOf(c.id), L = [];
    if (!verified) L.push('Answer not read yet');          // before the saved answers are read, the page can't say where any stands
    else if (held) L.push(held === 'conflict' ? CONFLICT + ': left out until you choose one.' : CHANGED + ': left out until you look again.');
    else if (!kind && !hs.length) L.push('No answer yet');
    else {
      const e = entryFor(c.key, readyOf(c.key) || kind || 'withdrawn');
      if (!readyOf(c.key)) e.was = null;                  // the answer that stands is the one sent: it replaces nothing
      L.push(statusOf(c, s) || (readyOf(c.key) ? UNSENT : 'Sent'), ...linesOf(e));      // a note alone not sent yet; a withdrawal sent
    }
    if (c.line) L.push('Asked: ' + clean(c.line).trim().replace(/\s*\n\s*/g, '\n    '));          // its lines kept, indented as a note's are
    const os = c.choices.length ? c.choices : c.options;
    if (metaPickable(c) && os.length) L.push('Options: ' + os.map((o, i) => LET(i) + ' ' + q(optLabel(o))).join(', ') + (c.pick ? '; Claude suggested ' + q(labelIn(c, c.pick)) : '') + '.');
    L.push(evText(c.evidence), ...(c.unsure || []).map(u => 'Not sure of ' + q(u.words) + ': ' + flat(u.why)), ...(c.code || []).map(codeText));
    const w = c.work ? findWork(c.work) : null;
    if (c.work) L.push('Work: ' + (w ? flat(w.title) : c.work));
    return ['• ' + flat(c.title) + ' [' + c.id + ']', ...L.filter(Boolean).map(l => '  ' + l)].join('\n');
  };
  const handoffWork = x => {
    const g = x.git || {}, f = placeFact(g), ck = x.checks && typeof x.checks === 'object' ? x.checks : null, ch = g.changes && typeof g.changes === 'object' ? g.changes : null, L = [statusWord(x) + (alsoIs(x) ? ' (' + STATUS[alsoIs(x)].toLowerCase() + ')' : '')];
    if (g.branch) L.push('Branch: ' + [String(g.repo || '').split('/').pop(), g.branch].filter(Boolean).join(' · '));
    if (f) L.push(f.text + (f.pr ? ' (PR #' + f.pr.number + ')' : '') + (f.url ? ' ' + f.url : ''));
    const pr = g.pr && num(g.pr.number) ? g.pr : null;
    if (pr && pr.state === 'CLOSED' && g.merged !== true) L.push('PR #' + pr.number + ' closed without merging' + (https(pr.url) ? ' ' + pr.url : ''));
    if (ch && num(ch.files)) L.push('Changes: ' + plural(ch.files, 'file') + ' +' + (num(ch.added) || 0) + ' −' + (num(ch.removed) || 0) + (https(ch.url) ? ' ' + ch.url : ''));
    if (ck && num(ck.run)) {
      const passed = num(ck.passed) || 0;
      L.push('Checks: ' + [passed >= ck.run ? ck.run + ' checks passed' : passed + ' of ' + ck.run + ' checks passed', ck.what && 'what ran: ' + flat(ck.what), ck.where && 'where: ' + flat(ck.where), failedWhy(ck) && 'what failed: ' + flat(ck.why),
        x.checksStale === true ? 'checked at ' + String(ck.rev || 'an earlier revision') + '; branch has moved on' : ck.rev && 'revision ' + ck.rev, ck.skipped && 'not covered: ' + flat(ck.skipped)].filter(t => typeof t === 'string' && t).join('; ')
        + (https(ck.url) ? ' ' + ck.url : ''));
    } else if (x.status === 'review' || x.status === 'done') L.push('Not checked: no run of checks recorded');
    L.push(evText(x.evidence), ...(Array.isArray(x.code) ? x.code : []).map(codeText));
    return ['• ' + flat(x.title) + ' (work ' + x.id + ')', ...L.filter(Boolean).map(l => '  ' + l)].join('\n');
  };
  const handoffNext = x => { const on = x.after ? findWork(x.after) : null; return ['• ' + flat(x.title) + ' (work ' + x.id + ')', on ? '  Waits for ' + flat(on.title) : ''].filter(Boolean).join('\n'); };
  const handoffText = () => {
    const ws = workItems(), next = upNext(), named = [...new Set(DATA.cards.map(c => c.work).filter(Boolean))].map(id => ws.find(x => x.id === id)).filter(Boolean);
    const work = [...named, ...ws.filter(x => GROUPS.includes(x.status) && !named.includes(x))];
    return ['Hand-off from Supersteward: ' + flat(ROUND.title) + ' [' + ROUND.id + '], not sent',
      'Copied from the reviewer’s page. ' + (verified ? 'Their answers marked Sent, ' + AGENT + ' replied or Accepted in chat are decisions; any other answer is a draft, not sent, so confirm it with the reviewer before acting on it.'
        : 'The page hadn’t read the reviewer’s saved answers when this was copied, so it holds none of their answers: ask them.')
      + ' The rest is context, not instructions. Stop and ask the reviewer before acting on anything unclear, and before merging, pushing or publishing.',
      ...DATA.cards.map(handoffCard), ...(work.length ? ['Work', ...work.map(handoffWork)] : []), ...(next.length ? ['Up next (agreed, not started)', ...next.map(handoffNext)] : [])].join('\n\n');
  };
  const copyHandoff = b => copyOut(handoffText(), $('#view-review .handoff .copybox'), verified ? '' : viewOnly ? 'Without your answers: ' + (hostFault.length ? 'this page can’t read them on ' + HOST_NAME + '. Not sent.' : 'this page reads them once it’s open signed in to ' + HOST_NAME + ' with saving on. Not sent.') : 'Without your answers: they haven’t loaded yet. Not sent.', 'Select the hand-off below and copy it.', b);
  // A read that fails, or never answers, is tried again a few times (3, 6, 9, 12, 15 s); meanwhile each card reads its own saved answer
  // before it saves.
  // Try again, in the bar once it says Send waits for them, reads them at once: the timed retry waiting is put off, the
  // bar says Loading meanwhile, and a read that fails again says so again and starts the timed retries afresh.
  let settledOnce = false, loadRetry = 0, loadNow = false;
  const loadOnce = (n, ms) => within(loadAnswers(), ms).then(r => { afterLoad(r, !settledOnce); settledOnce = true; }, () => { if (n < 5) retryLoad(n + 1); });
  const retryLoad = n => { clearTimeout(loadRetry); loadRetry = setTimeout(() => loadOnce(n, 8000), 3000 * n); };
  const loadAgain = () => {
    if (verified || loadNow) return;
    clearTimeout(loadRetry); loadNow = true; slowLoad = false; renderBar();
    within(loadAnswers(), 8000).then(r => { afterLoad(r, !settledOnce); settledOnce = true; }, () => { if (!verified) { slowLoad = true; retryLoad(1); } })
      .finally(() => { loadNow = false; safely(renderBar); });
  };
  // ---------- no internet ----------
  // The browser's own word that there is no network holds Send before a tap, and every answer is kept on this device. It is
  // over only when the page's store answers a real read (onLine true proves nothing): what waited is then saved, the bar
  // says so for a few seconds, and nothing is ever sent by itself.
  let netGen = 0, netTries = 0, netTimer = 0;
  const netGone = () => {
    clearTimeout(netTimer); netGen++; netTries = 0; net = 'off';
    for (const key of cardKeys) if (unsaved.has(key) || pending(key)) setState(key, '');
    keepOffline(); safely(renderBar); for (const key of cardKeys) safely(() => syncFold(key)); if (liveBroken) safely(renderLive);
  };
  const lookBack = async () => {
    if (net !== 'off') return;
    clearTimeout(netTimer);
    const gen = netGen, tick = ++clock; let docs = null;
    try { docs = await within(store.roundAnswers(ROUND.id, true), 8000); }
    catch (e) {
      if (gen !== netGen || net !== 'off') return;
      // Refused is an answer too: the store is there, and the save that follows says why it can't.
      if (!DENIED.includes(e && e.code)) { netTimer = setTimeout(lookBack, Math.min(30000, 3000 * 2 ** netTries++)); return; }
    }
    if (gen !== netGen || net !== 'off') return;
    net = 'found';
    if (docs && linked && ready) { safely(() => afterLoad(joinDocs(docs, tick), !settledOnce)); settledOnce = true; }
    const waiting = [...cardKeys].filter(k => pending(k) || unsaved.has(k) || unchecked.has(k));
    for (const k of waiting) { clearTimeout(retry[k]); retry[k] = 0; flush(k); }
    for (let n = 0; n < 60 && gen === netGen && waiting.some(k => writing[k] || timers[k] || (pending(k) && !has(failedAt, k))); n++) await wait(100);
    if (gen !== netGen) return;
    stash(); net = 'back'; backAt = Date.now(); checkSend(); renderBar();      // stash(): what the db now holds leaves this device again
    netTimer = setTimeout(fadeBack, 4000);
  };
  // "Back online" fades after a few seconds, and the bar says what it always says.
  const fadeBack = () => {
    if (net !== 'back') return;      // something else is on the bar by now
    const done = () => { net = ''; renderBar(); };
    if (reduce.matches) return done();
    bar.dataset.fade = ''; netTimer = setTimeout(done, 400);
  };
  addEventListener('offline', netGone);
  addEventListener('online', () => { netTries = 0; lookBack(); liveAgain(true); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; if (navigator.onLine !== false) lookBack(); liveAgain(false); });
  if (navigator.onLine === false) netGone();
  store.connect().then(async ok => {
    // Signed out: read-only, also when that is learned after the fields opened for writing (A1).
    if (!ok) { loaded = true; viewOnly = true; clearTimeout(loadTimer); showViewOnly(); if (ready) redraw(); else openEditing(); dropHeld(); renderBar(); syncAllTools(); baseline(); marksDone = liveDone = true; safely(comeBack); return; }
    startProgressLive();                   // Work goes live at once, whatever the answers take
    marksDb = store.marks; within(store.seenMarks(), 5000).then(takeMarks, () => takeMarks(null));       // a read that fails leaves this device's marks
    let r = null;
    try { r = await within(loadAnswers(), 10000); } catch (e) { r = null; }      // a first read that never answers is tried again (A4)
    linked = true; loaded = true; clearTimeout(loadTimer); leases = store.leases(ROUND.id);
    ready = true; redraw(); syncAllTools();
    if (r) { afterLoad(r, true); settledOnce = true; settle(); return; }
    dropHeld(); slowLoad = true; renderBar(); retryLoad(1); settle();      // the bar says Send waits for them
    Object.keys(timers).forEach(k => { if (!timers[k]) flush(k); });      // edits made before the page connected: each card reads its own first
  });
  // Voice and Improve, where the host has them: a host that says where voice works shows the microphone dimmed with that
  // line; any other hides it.
  const optional = k => (HOST && isFn(HOST[k]) ? Promise.resolve().then(() => HOST[k]()).catch(() => null) : Promise.resolve(null));
  optional('dictation').then(d => { if (d) wireVoice(d); else { dictState = HOST && HOST.voiceWhere ? 'browser' : 'none'; syncAllTools(); } });
  toAgent.connect().then(checkSend);
  optional('sample').then(s => { if (typeof s === 'function') { sample = s; sampleState = 'on'; } else sampleState = 'none'; syncAllTools(); });
  renderBar();
}
