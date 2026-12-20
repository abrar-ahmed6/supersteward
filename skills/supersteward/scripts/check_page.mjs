// node check_page.mjs <supersteward-dir> [--out <dir>]      check the built page end to end, with screenshots
// node check_page.mjs <supersteward-dir> --serve [--port N]  serve it locally with a stand-in runtime, to look and click
//
// Serves <supersteward-dir>/out/index.html (run supersteward.py build first) with a stand-in for the claude.ai runtime: a db
// with live snapshots and frozen data, comments, dictation and sample (Claude in the page). Eleven passes: phone Light,
// phone Dark, desktop Dark, a phone with only db and comments (and a page that may not keep anything on the device), a
// phone signed out (no capability at all), two phones whose saved answers arrive late (before editing opens, and
// after), a phone whose first reads of the saved answers fail, a phone whose saved answers arrive while another tab is
// showing, a phone whose read of another device's answers answers after the page stopped waiting, and two tabs of the
// page on one db; and four flows that follow a send from start to end (a fresh round, a change from another device,
// a send cut short, a card Claude changed after it was answered). It fails on page errors, quirks mode, a film or picture the server can't give, broken pictures,
// sideways scroll, small touch targets or text, weak contrast (the semantic colours on the page and on their tints, each
// glyph's mark, the white in a filled glyph), clay anywhere but Send and Claude's mark, an icon that isn't one of the
// page's symbols, isn't hidden from screen readers or stands without words, a state shown with two glyphs or the wrong
// colour (cards through Draft, Sent, Claude replied, Later and Changed since you answered; work rows and groups; the top line), Claude's words that
// don't render as Markdown or that render anything unsafe (tags, script, a link other than https), the reviewer's notes
// formatted, a missing card, a saved note cut short, decision text cut off (titles, captions, choices, folded rows, the
// What goes, an earlier round's rows, the viewer's title: whole at any width with a word longer than the screen,
// never "…"), or a broken
// flow: picking (one, many, choices, wordings; a radio group with one Tab stop and arrow keys, or a group of
// checkboxes, by keyboard too, named by the option and never by its state, a second tap clearing it, nothing chosen
// for the reviewer and no accept-all), None of these and Decide later (with Undo, under Claude's pick, beside the
// note, giving back the picks they cleared, and Undo opening a card that folded), a note alone never answering a card
// with something to pick (R1), answered cards folding to one row that says where the answer stands (Draft, Sent at its
// time, Claude replied only from Claude's record and never for a card left for later) and never while being written,
// dictated or improved, New since you looked (nothing on a first
// visit, seen once on screen, kept on the device), saved answers coming back (nothing editable before they do, joined
// with what was written meanwhile, read again when a read fails, shown even when the read comes late), another tab's
// answers kept (each save joins what is saved, field by field; a save replaced by one made at the same moment joined
// again; the last words saved on leaving), Improve (only the final words saved, Undo rewrite on the device, a rewrite cut short
// refused), dictation (only the final words saved), a control that could work shown dimmed with the reason, Send
// to Claude (only the final words, None of these and Decide later, a withdrawal, What goes, a send record beside the
// answers, honest bar states, long answers in parts of at most 4 KiB in one thread and the rest sent after a cut, no control characters, words typed while sending kept for the next
// Send, another tab's change landing while it sends kept for the next Send, a failed part leaving its cards to send
// again, a failed build never leaving Send stuck), a note from a paused film starting at its moment, the viewer,
// Details (closed, remembered on the device for Review and Work apart, where it may be), code links (on the host, or
// marked as only on this computer), Work (every piece in its group in plain words, Not checked where nothing was
// checked, New and Updated, its numbers and files in Details, finished work folding after a week, live updates from the
// db), the old Insights address opening Review, and every db and comment call
// going through the page's store. And the geometry, measured on every tab (at 320 px too): every leading icon centred
// on the first line of its words (±0.5 px), each kind of row starting its words on one 24 px gutter, columns of numbers
// on one right edge in tabular figures and never on a chip, no value parted from its unit (2h 15m, 182k, 46%), type and
// corners only from their scales, Send never over a decision's controls, Send's height restyling only what uses it;
// Claude's Markdown edge cases and an 80 KB line
// in under 50 ms; the reviewer's quoted words never formatted; a save no redraw can stop.
// Opt-in, run only when --only names it: x-faults films the page's own transitions frame by frame and fails on a
// stutter, a settle hop, a flicker or a hole (a default run neither checks it nor waits for it).
// Needs Node 18+ and Playwright (npm i -D playwright && npx playwright install chromium), found from the current
// folder, the Supersteward folder or this script's folder; or set PLAYWRIGHT_PATH to its index.mjs.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, existsSync, statSync, writeFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize, resolve, sep, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (name, d) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const positional = argv.filter((a, i) => !a.startsWith('--') && !['--out', '--port', '--only', '--browser'].includes(argv[i - 1]));
const ONLY = opt('--only', '').split(',').filter(Boolean);       // while working on the page: only these passes and flows
const ENGINE = opt('--browser', 'chromium');     // chromium, or webkit for Safari's engine
if (!['chromium', 'webkit'].includes(ENGINE)) { console.log('--browser takes chromium or webkit'); process.exit(2); }
if (!positional.length) { console.log('usage: node check_page.mjs <review-dir> [--out <dir>] | --serve [--port N]'); process.exit(2); }
// --only names passes and flows this file defines: a name in a call (runFlow, flow, dbFlow, said), one that heads a list of
// passes or flows ([['r3-two', …]]), or ux. A name it doesn't know would check nothing and still say All passed (§D).
{
  const src = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const known = new Set(['ux', ...[...src.matchAll(/\b(?:runFlow|dbFlow|flow|said)\('([a-z0-9-]+)'/g)].map(m => m[1]), ...[...src.matchAll(/\[\s*'([a-z0-9]+(?:-[a-z0-9]+)+)'\s*,/g)].map(m => m[1])]);
  const unknown = ONLY.filter(n => !known.has(n));
  if (unknown.length) { console.log('Unknown name in --only: ' + unknown.join(', ') + '\n(a pass such as phone-light, a flow such as p1-race, or ux)'); process.exit(2); }
}
const dir = resolve(positional[0]);
const serveMode = argv.includes('--serve');
const out = resolve(opt('--out', join(dir, 'out', 'check')));
const pagePath = join(dir, 'out', 'index.html');
if (!existsSync(pagePath)) { console.log(`No page at ${pagePath}. Run: supersteward.py build ${positional[0]}`); process.exit(2); }
const html = readFileSync(pagePath, 'utf8');
const DATA = JSON.parse(html.match(/<script type="application\/json" id="rv-data">([\s\S]*?)<\/script>/)[1]);
const PROGRESS = DATA.progress || { work: [], rounds: [] };
// Claude's words as the page shows them, without their Markdown marks, to compare text with.
const plainMd = t => String(t || '').replace(/`([^`\n]+)`/g, '$1').replace(/\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/g, '$1').replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '$1')
  .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, '$1$2').replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, '$1$2');
const COSTS = (PROGRESS.rounds || []).slice(-6);
const WORK = (PROGRESS.work || []).filter(x => x && x.id);
const WORK_GIT = WORK.filter(x => x.git && (x.git.branch || x.git.worktree)).map(x => x.id);
const JPG = Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACAwMDgwOEBAQEBAQExITFBQUExMTExQUFBUVFRkZGRUVFRQUFRUYGBkZGxwbGhoZGhwcHh4eJCQiIioqKzMzPv/EAGgAAQEBAAAAAAAAAAAAAAAAAAAHBgEBAQEBAQAAAAAAAAAAAAAAAAQDBQIQAQADAQAAAAAAAAAAAAAAAAAVY+KiEQABAQUGBwEAAAAAAAAAAAAAEQMCAVETEqEhFOFiBDFBotGBUmH/wAARCABQAEADASIAAhEAAxEA/9oADAMBAAIRAxEAPwDYAp7utm1JMFVeqcvRzXHLa4ohMBTxLm9ndobUN12pMBTwzezu0FDddqTAU9MFTFtVXBETqvP0YvuWExVQp6YNRMU94ZcQzeaWbMFRZfkz2yeg6qxkacZiYp7wTFPeEOXa/N8PJTVcndE04zExT3gmKe8GXa/N8PIquTuiadMGomKe8Muu4dm8ztWoIqS/ZEzV6DyJGYAXEwAAAAAAAAAAAAAAAAAAAAAAAAAH/9k=', 'base64');

// ---------- a seed and a stand-in runtime ----------
const DAY = 864e5, T = Date.UTC(2026, 11, 1, 3, 0);
const noteCardForSeed = DATA.cards.find(c => c.mode === 'none') || null;
const shortCardForSeed = DATA.cards.find(c => c !== noteCardForSeed && c.mode !== 'none' && !c.options.length && !c.approval) || null;     // a card with a short saved note (a verdict card never takes a note as the answer)
const SEED = {
  answers: {
    'an-older-round--card': { round: 'an-older-round', card: 'card', picks: ['x'], notes: {}, note: 'From an older round; never shown here', updatedAt: T - 30 * DAY, sentAt: T - 30 * DAY },
    ...(noteCardForSeed ? { [noteCardForSeed.key]: { round: DATA.round.id, card: noteCardForSeed.id, picks: [], notes: {}, note: 'Saved on an earlier visit', rawNote: 'um saved on an earlier visit', tidied: 'Saved on an earlier visit', updatedAt: T - DAY, sentAt: 0 } } : {}),
    ...(shortCardForSeed ? { [shortCardForSeed.key]: { round: DATA.round.id, card: shortCardForSeed.id, picks: [], notes: {}, note: 'ok', updatedAt: T - DAY, sentAt: 0 } } : {}),
  },
};
const SEEDED = [noteCardForSeed, shortCardForSeed].filter(Boolean);
// The tabs pass: notes saved long enough to wrap, on a card and on one of its options, arriving while Work shows.
const longCard = DATA.cards.find(c => c.options.length) || DATA.cards[0] || null;
const LONG = 'A note saved on an **earlier** visit, long enough to wrap onto several lines in a narrow field, so a field cut to one line shows.';
const TABS_SEED = !longCard ? SEED : { ...SEED, answers: { ...SEED.answers, [longCard.key]: { round: DATA.round.id, card: longCard.id, picks: [], note: LONG, useNote: true,
  notes: longCard.options.length ? { [longCard.options[longCard.options.length - 1].id]: LONG } : {}, updatedAt: T - DAY, sentAt: 0 } } };
// A round with nothing answered yet: only an older round's answer in the db.
const FRESH_SEED = { answers: { 'an-older-round--card': SEED.answers['an-older-round--card'] } };

function runtime(seed, which, serve, opts) {
  opts = opts || {};
  const qs = new URLSearchParams(location.search);
  // ?skew=<ms>: this device's clock runs ahead (or behind, negative) of the others. Every time the page reads is off by it.
  // ?skew=<ms>: this device's clock is that far off. ?clock=1: a clock a check can move on (__jump), as a device's can.
  let skew = +(qs.get('skew') || opts.skew || 0);
  if (skew || qs.get('clock')) { const D = Date, real = D.now.bind(D); class Skewed extends D { constructor(...a) { super(...(a.length ? a : [real() + skew])); } static now() { return real() + skew; } } window.Date = Skewed; window.__jump = ms => { skew += ms; }; }
  if (which === 'none') { window.claude = Object.freeze({ use: async () => null }); return; }
  // ?plan=fail,hang,ok: the page's next reads of the answers, from its very first (see __queryPlan).
  if (qs.get('plan')) window.__queryPlan = qs.get('plan').split(',');
  // ?lateout=<ms>: signed out, learned late: every capability answers "none" only after that long.
  if (qs.get('lateout')) { const ms = +qs.get('lateout'); window.claude = Object.freeze({ use: () => new Promise(r => setTimeout(() => r(null), ms)) }); return; }
  // The bare pass's frame refuses storage, as a sandboxed frame can: the page must not break, and Details start closed.
  // ?bare=1 does the same on any page: a device that keeps nothing, with the db still working.
  if (which === 'bare' || qs.get('bare') === '1') { try { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } }); } catch (e) {} }
  const freeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
  const clone = o => JSON.parse(JSON.stringify(o));
  // The race pass has two tabs of the page on one db: kept in the origin's storage, which both tabs share, and seeded
  // once. Every other pass has a db of its own, started again from the seed at each load.
  const shared = c => {
    const pre = '__db.' + c + '.', at = id => pre + id;
    return { get: id => { const v = localStorage.getItem(at(id)); return v === null ? undefined : JSON.parse(v); }, has: id => localStorage.getItem(at(id)) !== null,
      set: (id, v) => localStorage.setItem(at(id), JSON.stringify(v)), delete: id => localStorage.removeItem(at(id)),
      entries: () => Object.keys(localStorage).filter(k => k.startsWith(pre)).map(k => [k.slice(pre.length), JSON.parse(localStorage.getItem(k))])[Symbol.iterator]() };
  };
  // opts.db: the db and the comments live in the check's server, by name: every tab and device of a flow shares them,
  // they outlive reloads, and they are apart from the device's storage (which ?bare=1 takes away). Calls are
  // synchronous to the page's own origin, so the page's async store sees them as a real db.
  // While the page is going away, both engines refuse a synchronous request (nothing lands); Safari's engine also
  // reports it as a page error, even caught. The stand-in fails the call itself then, as a real db's write may fail.
  let leaving = false; addEventListener('pagehide', () => { leaving = true; }); addEventListener('pageshow', () => { leaving = false; });
  const sx = (op, a) => { if (leaving) throw new Error('the page is going away'); const x = new XMLHttpRequest(); x.open('POST', '/__db', false); x.setRequestHeader('content-type', 'application/json'); x.send(JSON.stringify({ db: opts.db, op, ...a })); if (x.status !== 200) throw new Error('the stand-in db said ' + x.status); return JSON.parse(x.responseText).out; };
  const remote = c => ({ get: id => sx('get', { c, id }) ?? undefined, has: id => sx('has', { c, id }), set: (id, v) => sx('set', { c, id, data: v, by: opts.who || '' }), delete: id => sx('delete', { c, id }), entries: () => sx('entries', { c })[Symbol.iterator]() });
  const stores = {};
  const lasting = !!opts.db || which === 'race' || which === 'keep';      // a db that outlives a reload, as the real one does
  if (opts.db) sx('seed', { seed });
  else if (lasting) { if (!localStorage.getItem('__db.seeded')) { for (const [c, docs] of Object.entries(seed)) for (const [id, d] of Object.entries(docs)) shared(c).set(id, d); localStorage.setItem('__db.seeded', '1'); } }
  else for (const [c, docs] of Object.entries(seed)) stores[c] = new Map(Object.entries(clone(docs)));
  const log = { writes: [], uploads: [], deletes: [], samples: [], sent: [], replies: [], queries: [], docReads: [] };
  if (opts.db) Object.defineProperty(window, '__log', { configurable: true, get: () => { const s = sx('log', {}); return { ...log, writes: s.writes, sent: s.sent, replies: s.replies, posts: s.posts, leases: s.leases }; } });
  else window.__log = log;
  let release; const gate = new Promise(r => { release = r; }); window.__releaseLoad = () => release();     // the test says when saved answers arrive
  // A test can hold this tab's writes (each lands when released), make the answers query slow, or make every read hang
  // (a tab that is going away).
  let held = []; window.__releaseWrites = () => { window.__holdWrites = false; const h = held; held = []; h.forEach(r => r()); };
  const never = () => new Promise(() => {});
  const listeners = new Set(); let n = 0;
  const coll = c => (opts.db ? remote(c) : lasting ? shared(c) : (stores[c] ||= new Map()));
  // __cachedReads: the db answers from this device's cache (metadata.fromCache), as it does offline.
  const meta = () => ({ fromCache: !!window.__cachedReads, hasPendingWrites: false });
  const snap = (id, d) => ({ id, exists: true, data: () => freeze(clone(d)), metadata: meta() });
  const run = (c, q) => {
    // __cachedExtra: writes this device still holds, not in the db yet, that its cache shows beside what it has.
    let docs = [...coll(c).entries(), ...(window.__cachedReads && c === 'answers' ? window.__cachedExtra || [] : [])].filter(([, d]) => q.where.every(([f, op, v]) => op === '==' ? d[f] === v : true)).map(([id, d]) => snap(id, d));
    if (q.order) docs.sort((a, b) => ((a.data()[q.order[0]] ?? 0) - (b.data()[q.order[0]] ?? 0)) * (q.order[1] === 'desc' ? -1 : 1));
    return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: meta() };
  };
  // __muteWatch: the live progress line goes quiet without a word (a subscription that stalls): nothing reaches it.
  // __muteAnswers: the same for the answers (a tab whose view of the sends is stale until it reads them itself).
  const heard = l => !(l.c === 'progress' && window.__muteWatch) && !(l.c === 'answers' && window.__muteAnswers);
  const notify = c => listeners.forEach(l => { if (l.c === c && heard(l)) setTimeout(() => l.next(run(c, l.q)), 5); });
  // The bare pass's db has no where(), so the page's fallback (read all, keep this round's) is checked too.
  const where = which === 'bare' ? () => { throw new TypeError('where is not supported here'); } : null;
  const query = (c, q = { where: [], order: null }) => ({
    where: where || ((f, op, v) => query(c, { ...q, where: [...q.where, [f, op, v]] })), limit: () => query(c, q), orderBy: (f, dir = 'asc') => query(c, { ...q, order: [f, dir] }),
    get: async () => {
      log.queries.push({ c, where: q.where });
      if ((window.__hangQuery || window.__hangReads) && c === 'answers') return never();
      if (window.__slowQuery && c === 'answers') await wait(window.__slowQuery);
      if (window.__failQuery && c === 'answers') throw { code: 'unavailable', message: 'the db is not answering' };
      if (window.__beforeQuery && c === 'answers') { const f = window.__beforeQuery; window.__beforeQuery = null; await f(); }
      if (window.__staleQuery && c === 'answers') { const old = window.__staleQuery; window.__staleQuery = null; const r = run(c, q); return { ...r, docs: r.docs.map(d => (d.id === old.id ? snap(old.id, old.data) : d)) }; }
      // A plan for the next reads of the answers, one step each: 'fail', 'hang' (never answers) or 'ok'.
      if (c === 'answers' && Array.isArray(window.__queryPlan) && window.__queryPlan.length) { const s = window.__queryPlan.shift(); if (s === 'hang') return never(); if (s === 'fail') throw { code: 'unavailable', message: 'planned' }; }
      if ((which === 'slow' || which === 'late') && c === 'answers') await gate;
      if (which === 'flaky' && c === 'answers' && log.queries.filter(x => x.c === 'answers').length <= 2) throw { code: 'unavailable', message: 'flaky' };
      return run(c, q);
    },
    onSnapshot: (next, err) => {
      if (c === 'progress' && window.__watchFails) { setTimeout(() => err && err({ code: 'unavailable', message: 'still no connection' }), 200); return () => {}; }
      const l = { c, q, next, err }; listeners.add(l); setTimeout(() => next(run(c, q)), 20); return () => listeners.delete(l);
    },
  });
  const ref = (c, id) => ({
    id, path: c + '/' + id,
    get: async () => {
      log.docReads.push(c + '/' + id); if (window.__hangReads) return never();
      if (window.__failDocReads && c === 'answers') throw { code: 'unavailable', message: 'the db is not answering' };
      if (window.__slowRecReads && /--send\./.test(id)) await wait(window.__slowRecReads);
      const v = coll(c).get(id); return v !== undefined ? snap(id, v) : { id, exists: false, data: () => undefined, metadata: meta() };
    },
    set: async data => {
      data = clone(data);
      const rec = /--send\./.test(id);
      if (rec && window.__hangSendRec) return never();
      if (rec && window.__failSendRec) throw { code: 'unavailable', message: 'the db is not answering' };
      if (window.__denyWrites) throw { code: 'permission_denied', message: 'not allowed' };
      // A card's draft itself (not the records beside it), held until the test lets it land; an attempt or a
      // confirmation slowed or refused on its own.
      if (window.__holdDraft && c === 'answers' && !id.includes('.')) { window.__holdDraft = false; await new Promise(r => { window.__releaseDraft = r; }); }
      if (window.__slowTry && /\.try\./.test(id) && data.state === 'out') await wait(window.__slowTry);
      if (window.__failOk && /\.ok\./.test(id) && (window.__failOk === true || id.includes(window.__failOk))) throw { code: 'unavailable', message: 'the db is not answering' };
      if (window.__holdWrites) await new Promise(r => held.push(r));
      // The next write only, held until the test lets it land (__releaseNext): a write delayed on its way.
      if (window.__holdNext) { window.__holdNext = false; await new Promise(r => { window.__releaseNext = r; }); }
      // A send's record (the send itself, not its parts' records) that lands this long after it was asked for.
      if (/--send\.[^.]+$/.test(id) && window.__lateSendRec) { const ms = window.__lateSendRec; window.__lateSendRec = 0; await wait(ms); }
      if (window.__failWrites) throw { code: 'unavailable', message: 'the db is not answering' };
      if (window.__failDraft && c === 'answers' && !id.includes('.')) throw { code: 'unavailable', message: 'a card’s draft, not its edit record' };
      coll(c).set(id, data); log.writes.push({ op: 'set', c, id, data: clone(data) }); notify(c);
    },
    // The db's cooperative lease (set-if-not-busy, ttl clamped to 1-600 s, renewed by the same holder, no release),
    // held by this check's server for db flows. A tab's held writes hold its leases too: a request on its way.
    // `data` merges into the lease doc when granted, as the runtime's does.
    ...(opts.noLease ? {} : { acquire: async ({ holder, ttlMs, data } = {}) => {
      if (window.__holdWrites) await new Promise(r => held.push(r));
      if (window.__failLease) throw { code: 'unavailable', message: 'the db is not answering' };
      const ttl = Math.min(600000, Math.max(1000, +ttlMs || 30000)), more = data && typeof data === 'object' ? clone(data) : null;
      if (opts.db) return sx('acquire', { c, id, holder: String(holder), ttl, data: more });
      const L = (window.__leases ||= {}), k = c + '/' + id, now = Date.now(), l = L[k];
      (window.__leaseLog ||= []).push({ k, holder: String(holder), ttl, at: now, busy: !!(l && l.until > now && l.holder !== String(holder)) });
      if (l && l.until > now && l.holder !== String(holder)) return { acquired: false, expiresAt: new Date(l.until).toISOString() };
      L[k] = { holder: String(holder), until: now + ttl }; if (more) coll(c).set(id, { ...(coll(c).get(id) || {}), ...more });
      return { acquired: true, expiresAt: new Date(now + ttl).toISOString(), holder: String(holder) };
    } }),
    update: async data => { if (!coll(c).has(id)) throw { code: 'invalid_argument', message: 'no such doc' }; coll(c).set(id, { ...coll(c).get(id), ...clone(data) }); log.writes.push({ op: 'update', c, id, data: clone(data) }); notify(c); },
    delete: async () => { coll(c).delete(id); log.writes.push({ op: 'delete', c, id }); notify(c); },
  });
  const db = Object.freeze({
    collection: c => Object.freeze({ path: c, ...query(c), doc: id => ref(c, id || 'n' + (++n)), add: async data => { const r = ref(c, 'n' + (++n)); await r.set(data); return r; } }),
    doc: p => { const s = p.split('/'); return ref(s.slice(0, -1).join('/'), s.at(-1)); },
  });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const sample = async (input, opts = {}) => {
    log.samples.push(input);
    if (window.__denySample) throw { code: 'not_granted', message: 'the viewer said no' };
    if (window.__slowSample) await wait(500);
    // __rewrite: the words Claude sends back, in place of the note with "Tidied: " before it.
    const note = (String(input).split('<<<\n')[1] || '').split('\n>>>')[0].trim(), text = typeof window.__rewrite === 'string' ? window.__rewrite : 'Tidied: ' + note;
    for (const part of [text.slice(0, 9), text]) {
      await wait(40);
      if (opts.signal?.aborted) throw { code: 'cancelled', message: 'stopped' };
      opts.onText?.({ text: part, delta: part });
    }
    if (window.__truncSample) return { text: text.slice(0, 12), truncated: true, modelTierApplied: 'quick' };
    return { text, truncated: false, modelTierApplied: 'quick' };
  };
  sample.json = async () => ({}); sample.limits = async () => ({ maxPromptBytes: 262144 });
  const tell = (kind, text) => { if (serve) fetch('/__log', { method: 'POST', body: kind + '\n' + text }).catch(() => {}); };
  const comments = Object.freeze({
    canSendToClaude: async () => (window.__writersOnly ? 'writers_only' : window.__noSession ? 'no_session' : 'available'), anchorFor: async () => { if (window.__slowAnchor) await wait(window.__slowAnchor); return { path: 'h1', x: 0, y: 0 }; }, openComposer: async () => ({ opened: true }),
    sendToClaude: async ({ text }) => {
      if (window.__slowSend) await wait(600);
      if (window.__hangSend) return never();
      if (window.__failSend) throw { code: window.__failSend === true ? 'claude_unavailable' : window.__failSend, message: 'no' };
      let out;
      if (opts.db) out = sx('send', { text }); else { log.sent.push(text); out = { threadId: 't' + log.sent.length, commentId: 'c' + log.sent.length }; }
      tell('Sent to Claude', text);
      if (window.__afterPost) { const f = window.__afterPost; window.__afterPost = null; f(); }
      if (window.__lostSend) { window.__lostSend = false; throw { code: 'network_error', message: 'the answer was lost' }; }
      return out;
    },
    reply: async (threadId, text) => {
      if (window.__slowReply) await wait(window.__slowReply);
      if (window.__hangReply) return never();
      if (window.__failReply) throw { code: window.__failReply === true ? 'upstream_error' : window.__failReply, message: 'no' };
      let out;
      if (opts.db) out = sx('reply', { threadId, text }); else { log.replies.push({ threadId, text }); out = { commentId: 'r' + log.replies.length }; }
      tell('Reply in thread ' + threadId, text);
      if (window.__hangAfterReply) return never();      // it went, and its answer never comes back

      if (window.__afterPost) { const f = window.__afterPost; window.__afterPost = null; f(); }
      if (window.__lostReply) { window.__lostReply = false; throw { code: 'network_error', message: 'the answer was lost' }; }
      return out;
    },
  });
  // Dictation: start() listens until stop(); window.__say(text) speaks a settled phrase into it. As the runtime's, it goes
  // starting, listening, then (stopped) finishing while the last words arrive, then idle with a reason: __slowStart and
  // __slowStop hold starting and finishing that many ms; __endWith(reason) ends it as the runtime would (a time limit,
  // the service failing).
  const cbs = { state: [], partial: [], final: [] }; let on = false, going = false, gen = 0;
  const emit = (k, v) => cbs[k].forEach(f => f(v));
  const dictation = Object.freeze({
    start: async () => {
      if (window.__denyVoice) throw { code: 'not_granted', message: 'the viewer said no' };
      const t = ++gen; going = true; emit('state', { state: 'starting' });
      await wait(window.__slowStart || 5);
      if (t !== gen) throw { code: 'stopped', message: 'stopped before it was listening' };
      going = false; on = true; emit('state', { state: 'listening' });
    },
    stop: async () => {
      if (!on && !going) return;
      const was = on; on = false; going = false; gen++;
      if (was) { emit('state', { state: 'finishing' }); await wait(window.__slowStop || 5); }
      emit('state', { state: 'idle', reason: 'stopped' });
    },
    onState: f => { cbs.state.push(f); return () => {}; }, onPartial: f => { cbs.partial.push(f); return () => {}; }, onFinal: f => { cbs.final.push(f); return () => {}; },
  });
  window.__say = text => { if (!on) return false; emit('partial', { text: text.slice(0, 8) }); emit('final', { text }); return true; };
  window.__endWith = reason => { on = false; going = false; gen++; emit('state', { state: 'idle', reason }); };
  window.__write = (c, id, data) => { coll(c).set(id, clone(data)); notify(c); };     // another tab or device writing to the db
  window.__wipe = (c, id) => { coll(c).delete(id); notify(c); };                         // a doc gone from the db
  // The live progress record's connection drops: every listener on it hears an error, once.
  window.__breakWatch = () => listeners.forEach(l => { if (l.c === 'progress') { listeners.delete(l); l.err && l.err({ code: 'unavailable', message: 'the connection dropped' }); } });
  window.__doc = (c, id) => { const v = coll(c).get(id); return v !== undefined ? clone(v) : null; };
  window.__docs = c => [...coll(c).entries()].map(([id, v]) => [id, clone(v)]);
  if (opts.db) { let ver = sx('ver', {}); setInterval(() => { let v; try { v = sx('ver', {}); } catch (e) { return; } if (v !== ver) { ver = v; listeners.forEach(l => { if (heard(l)) setTimeout(() => l.next(run(l.c, l.q)), 5); }); } }, 120); }
  const caps = which === 'bare' ? { db, comments } : { db, comments, dictation, sample };
  // Each time the page asks the claude.ai runtime for a capability (__runtimeUses): on a host with its own adapter, never.
  window.__runtimeUses = 0;
  window.claude = Object.freeze({ use: async name => { window.__runtimeUses++; await wait(5); return caps[name] ?? null; } });
  // opts.host: a second host, as one that embeds the page would give it (references/hosts.md): an adapter at
  // window.superstewardHost with the page's own calls, written here over the flow's records without the runtime's shapes
  // (no collection, where, doc or onSnapshot), and found before the runtime, which stays as a decoy. Its posts are
  // logged with the rest, and each call it took is counted in __hostCalls. ?hostbroken=<call> leaves that call out of
  // its store; ?hostv=<n> says another version of the contract; ?hostvoice=<text> gives its voiceWhere; ?hostsync=1 answers every call at once, with a plain value
  // and no promise (hosts.md lets a call do either); ?hostthrow=<call> makes that call throw at once, before it answers
  // anything (a line call is named line.<call>), and __escaped counts what the page let get away from it uncaught. Its
  // writes land in the flow's db and its log, as the runtime's do.
  if (opts.host && opts.db) {
    const calls = window.__hostCalls = {}, now = qs.get('hostsync') === '1', thrown = qs.get('hostthrow');
    const escaped = window.__escaped = [];
    window.addEventListener('error', e => escaped.push(String(e.message)));
    window.addEventListener('unhandledrejection', e => escaped.push(String(e.reason && e.reason.message || e.reason)));
    const throws = (k, f) => (k === thrown ? (...a) => { calls[k] = (calls[k] || 0) + 1; throw new Error('thrown at once: ' + k); } : f);
    const took = (k, f) => throws(k, now ? (...a) => { calls[k] = (calls[k] || 0) + 1; return f(...a); } : async (...a) => { calls[k] = (calls[k] || 0) + 1; await wait(5); return f(...a); });
    const answers = () => coll('answers'), keep = d => (d === undefined || d === null ? null : clone(d));
    const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(q => [q, x[q]])) : x));
    const set = (id, body) => { answers().set(id, clone(body)); notify('answers'); };
    const store = {
      connect: took('connect', () => true),
      roundAnswers: took('roundAnswers', round => [...answers().entries()].filter(([, d]) => d && d.round === round).map(([id, d]) => ({ id, data: clone(d), sure: true }))),
      answer: took('answer', id => keep(answers().get(id))),
      saveAnswer: took('saveAnswer', set), put: took('put', set),
      holds: took('holds', (id, body) => answers().has(id) && stable(answers().get(id)) === stable(body)),
      remove: took('remove', id => { answers().delete(id); notify('answers'); return answers().has(id) === false; }),
      leases: throws('leases', () => true),
      lease: took('lease', (round, holder, ttlMs) => !!sx('acquire', { c: 'answers', id: round + '--lease.send', holder: String(holder), ttl: Math.min(600000, Math.max(1000, +ttlMs || 30000)), data: { kind: 'lease', v: 3, round } }).acquired),
      seenMarks: took('seenMarks', () => keep(coll('seen').get('marks'))),
      keepMarks: took('keepMarks', body => { coll('seen').set('marks', clone(body)); }),
      progressNow: took('progressNow', () => keep(coll('progress').get('now'))),
      watchProgress: throws('watchProgress', fn => { calls.watchProgress = (calls.watchProgress || 0) + 1; const l = { c: 'progress', q: { where: [], order: null }, next: s => { const d = s.docs.find(x => x.id === 'now'); fn(d ? clone(d.data()) : {}); }, err: e => fn(null, e || {}) }; listeners.add(l); setTimeout(() => l.next(run('progress', l.q)), 20); return () => listeners.delete(l); }),
    };
    const gone = qs.get('hostbroken'); if (gone) delete store[gone];
    const line = {
      connect: took('line.connect', () => true), can: took('can', () => 'available'), anchor: took('anchor', () => null),
      start: took('start', (anchor, text) => { const out = sx('send', { text }); tell('Sent to ' + opts.host.agent, text); return out; }),
      reply: took('reply', (thread, text) => sx('reply', { threadId: thread, text })),
    };
    const vw = qs.get('hostvoice');
    window.superstewardHost = Object.freeze({ v: qs.get('hostv') ? +qs.get('hostv') : 1, id: 'stand-in', name: opts.host.name, agent: opts.host.agent, channel: opts.host.channel, store, line, ...(vw !== null ? { voiceWhere: vw } : {}) });
  }
}
const stub = (which, serve = false, seed = SEED, opts = null) => `<script>(${runtime.toString()})(${JSON.stringify(seed)}, ${JSON.stringify(which)}, ${serve}, ${JSON.stringify(opts)});</script>`;
// The stand-in dbs held by this server, by flow: documents, a version that counts every write, the writes, and the
// comments (a thread id that only goes up, each post with the send records the db held as it posted).
const DBS = new Map();
const dbOf = name => { let d = DBS.get(name); if (!d) DBS.set(name, d = { colls: new Map(), ver: 0, writes: [], posts: [], replies: [], thread: 0, seeded: false, leases: new Map(), leaseLog: [] }); return d; };
const collOf = (d, c) => { let m = d.colls.get(c); if (!m) d.colls.set(c, m = new Map()); return m; };
const dbOp = a => {
  const d = dbOf(String(a.db)), cl = a.c != null ? collOf(d, a.c) : null;
  switch (a.op) {
    case 'seed': if (!d.seeded) { for (const [c, docs] of Object.entries(a.seed || {})) for (const [id, v] of Object.entries(docs)) collOf(d, c).set(id, v); d.seeded = true; } return true;
    case 'get': return cl.has(a.id) ? cl.get(a.id) : null;
    case 'has': return cl.has(a.id);
    case 'set': cl.set(a.id, a.data); d.ver++; d.writes.push({ op: 'set', c: a.c, id: a.id, data: a.data, by: a.by || '' }); return d.ver;
    case 'delete': cl.delete(a.id); d.ver++; d.writes.push({ op: 'delete', c: a.c, id: a.id }); return d.ver;
    case 'entries': return [...cl.entries()];
    case 'ver': return d.ver;
    // A lease: granted when free, expired, or this holder's own (a renewal); the lease doc exists from then on (empty).
    case 'acquire': {
      const k = a.c + '/' + a.id, now = Date.now(), l = d.leases.get(k);
      d.leaseLog.push({ k, holder: a.holder, ttl: a.ttl, at: now, busy: !!(l && l.until > now && l.holder !== a.holder) });
      if (l && l.until > now && l.holder !== a.holder) return { acquired: false, expiresAt: new Date(l.until).toISOString() };
      d.leases.set(k, { holder: a.holder, until: now + a.ttl }); cl.set(a.id, { ...(cl.get(a.id) || {}), ...(a.data && typeof a.data === 'object' ? a.data : {}) });
      return { acquired: true, version: ++d.ver, expiresAt: new Date(now + a.ttl).toISOString(), holder: a.holder };
    }
    // Each post keeps when it went and the send's records as they stood then (a reply's ids, and each one's state).
    case 'send': { d.thread++; const threadId = 't' + d.thread, recs = [...collOf(d, 'answers').entries()].filter(([id]) => id.includes('--send.')).map(([id, r]) => ({ id, kind: r.kind, status: r.status, postedParts: r.postedParts, state: r.state }));
      d.posts.push({ text: a.text, threadId, recs, at: Date.now() }); return { threadId, commentId: 'c' + d.posts.length }; }
    case 'reply': { const st = [...collOf(d, 'answers').entries()].filter(([id]) => id.includes('--send.'));
      d.replies.push({ threadId: a.threadId, text: a.text, recs: st.map(([id]) => id), states: Object.fromEntries(st.map(([id, r]) => [id, r && r.state])), at: Date.now() }); return { commentId: 'r' + d.replies.length }; }
    case 'log': return { writes: d.writes, sent: d.posts.map(x => x.text), replies: d.replies, posts: d.posts, leases: d.leaseLog };
    default: throw new Error('no such op');
  }
};
const themeStub = '<script>try{const t=new URLSearchParams(location.search).get("theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}</script>';

// ---------- a small static server for the review folder ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.json': 'application/json' };
let page = '';
// It answers only this machine, by its own address: a page elsewhere can't read the folder through it (a Host check
// stops DNS rebinding) or print to this terminal (POSTs must come from the page itself).
const server = createServer((req, res) => {
  const port = server.address()?.port, host = String(req.headers.host || '');
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) { res.writeHead(403); return res.end(); }
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (req.method === 'POST' && path === '/__db') {
    if (req.headers.origin && req.headers.origin !== `http://${host}`) { res.writeHead(403); return res.end(); }
    const chunks = [];
    req.on('data', d => chunks.push(d));
    req.on('end', () => {
      let out;
      try { out = dbOp(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { res.writeHead(400); return res.end(String(e && e.message || e)); }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify({ out: out === undefined ? null : out }));
    });
    return;
  }
  if (req.method === 'POST' && path === '/__log') {
    if (req.headers.origin && req.headers.origin !== `http://${host}`) { res.writeHead(403); return res.end(); }
    let body = '';
    req.on('data', d => { if (body.length < 65536) body += d; });
    req.on('end', () => {
      const [head, ...rest] = body.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, ' ').split('\n');      // no terminal escape codes
      console.log(`\n--- ${head} (${Buffer.byteLength(rest.join('\n'))} bytes) ---\n${rest.join('\n')}`); res.end();
    });
    return;
  }
  if (path === '/' || path === '/index.html') {
    if (serveMode) page = readFileSync(pagePath, 'utf8').replace('<head>', '<head>' + themeStub + stub('all', true));   // a rebuild shows on reload
    res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(page);
  }
  if (path.startsWith('/_blob/')) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(JPG); }
  const file = normalize(join(dir, path));
  if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); return res.end(); }
  const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream', size = statSync(file).size, range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
  if (range) {           // films need ranges to seek
    const start = range[1] ? +range[1] : 0, end = range[2] ? Math.min(+range[2], size - 1) : size - 1;
    res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 });
    return res.end(readFileSync(file).subarray(start, end + 1));
  }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size });
  res.end(readFileSync(file));
});

if (serveMode) {
  page = html.replace('<head>', '<head>' + themeStub + stub('all', true));
  const port = +opt('--port', 8765);
  server.listen(port, '127.0.0.1', () => console.log(`Serving ${pagePath}\nwith a stand-in runtime (nothing leaves this machine): http://127.0.0.1:${port}/\nAdd ?theme=dark or ?theme=light to force a theme. Messages the page would send to Claude print here.`));
} else {
  await check();
}

async function loadPlaywright() {
  if (process.env.PLAYWRIGHT_PATH) return import(pathToFileURL(resolve(process.env.PLAYWRIGHT_PATH)).href);
  for (const base of [join(process.cwd(), 'x.js'), join(dir, 'x.js'), fileURLToPath(import.meta.url)]) {
    try { return await import(pathToFileURL(createRequire(base).resolve('playwright')).href); } catch (e) {}
  }
  console.log('Playwright not found. In your project: npm i -D playwright && npx playwright install chromium\n(or set PLAYWRIGHT_PATH to playwright/index.mjs)');
  process.exit(2);
}

// ---------- geometry, measured on the page (0.5.1): what the eye notices first ----------
// Runs inside the page for one tab (and the header, tabs and Send around it): every leading icon against the first line
// of the words it leads; each column of numbers; values with their units; the sizes of type and corners in use; and,
// per kind of row, where its words start.
function measure({ tab, scale, radii, phone }) {
  const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const root = document.querySelector('#view-' + tab);
  const scope = [document.querySelector('.head'), document.querySelector('.nav'), root, document.querySelector('#sendbar')].filter(Boolean);
  const inScope = el => scope.some(x => x.contains(el));
  const name = el => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/)[0] : '');
  const rects = range => [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0);
  const charAt = (n, i) => { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); return rects(r)[0] || null; };
  // The first character shown inside el (after `after`, an element inside it, when given): its box is the first line's.
  const firstChar = (el, after) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) {
      if (after && !(after.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      if (n.parentElement.closest('.vh, svg')) continue;
      const i = n.textContent.search(/\S/); if (i < 0) continue;
      const r = charAt(n, i); if (r) return r;
    }
    return null;
  };
  // Lines a stretch of text takes: two boxes that don't overlap from top to bottom sit on different lines.
  const lines = rs => (rs.some(a => rs.some(b => b.top >= a.bottom - 0.5)) ? 2 : 1);
  const out = { icons: { n: 0, bad: [] }, numbers: [], split: [], spaced: [], sizes: {}, radii: {}, edges: {} };
  // 1. A leading icon (the first element of its parent, with words after it) is centred on their first line.
  for (const svg of document.querySelectorAll('svg.i, svg.g')) {
    if (!inScope(svg) || !vis(svg) || svg.parentElement.firstElementChild !== svg) continue;
    const t = firstChar(svg.parentElement, svg); if (!t) continue;
    const r = svg.getBoundingClientRect(), d = (r.top + r.bottom) / 2 - (t.top + t.bottom) / 2;
    out.icons.n++;
    if (Math.abs(d) > 0.5) out.icons.bad.push({ where: name(svg.parentElement), d: Math.round(d * 100) / 100 });
  }
  // 2. Columns of numbers: one right edge, tabular figures, never on a chip, no space before %.
  const column = (where, els) => {
    els = els.filter(vis); if (!els.length) return;
    const ends = els.map(v => { const r = document.createRange(); r.selectNodeContents(v); const rs = rects(r); return rs.length ? Math.max(...rs.map(x => x.right)) : v.getBoundingClientRect().right; });
    const cs = els.map(v => getComputedStyle(v));
    out.numbers.push({ where, n: els.length, spread: Math.round((Math.max(...ends) - Math.min(...ends)) * 100) / 100, tabular: cs.every(c => c.fontVariantNumeric.includes('tabular-nums')),
      chip: cs.some(c => c.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(c.paddingRight) > 0 || parseFloat(c.borderRightWidth) > 0), space: els.some(v => /\d\s%/.test(v.textContent)) });
  };
  if (root) {
    for (const ul of root.querySelectorAll('.files ul')) for (const k of ['add', 'del']) column('changed files, ' + (k === 'add' ? 'added' : 'removed'), [...ul.querySelectorAll('li .' + k)]);
  }
  // 3. A value and its unit (2h 15m, 182k, 46%, 64/64, #12) never part across lines; figures are written so.
  const UNIT = /\$?\d[\d,.]*(?:[dhms](?: \d+[hms])?|[kM]|%|×)(?![\p{L}\p{N}])|\d+\/\d+|#\d+/gu, OLD = /\b\d+(?:\.\d+)?[  ](?:h|min|mins|k|M)\b/;
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let tn;
  while ((tn = tw.nextNode())) {
    const el = tn.parentElement;
    if (!el || !inScope(el) || el.closest('.vh, textarea, .md, .fold-a, .txt, .from, code, .lb, svg') || !vis(el)) continue;
    for (const m of tn.textContent.matchAll(UNIT)) { const r = document.createRange(); r.setStart(tn, m.index); r.setEnd(tn, m.index + m[0].length); const rs = rects(r); if (rs.length && lines(rs) > 1) out.split.push(m[0]); }
    if (OLD.test(tn.textContent)) out.spaced.push(tn.textContent.trim().slice(0, 40));
  }
  for (const el of document.querySelectorAll('.mv-v, .mv-d, .stat-v, .w-age, .fold-s, .w-when, .chip, .tabs .n, .summary li, .lv, .dur')) {
    if (!inScope(el) || !vis(el)) continue;
    const rs = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) { if (!n.textContent.trim() || n.parentElement.closest('.vh')) continue; const r = document.createRange(); r.selectNodeContents(n); rs.push(...rects(r)); }
    if (rs.length && lines(rs) > 1) out.split.push(el.textContent.trim().slice(0, 30));
  }
  // 4 and 5. Type and corners from their scales only.
  for (const el of document.querySelectorAll('body *')) {
    if (!inScope(el) || el.closest('svg') || !vis(el)) continue;
    const cs = getComputedStyle(el), pseudo = ['::before', '::after'].map(ps => getComputedStyle(el, ps)).filter(x => x.content && x.content !== 'none' && x.content !== 'normal');
    const text = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || el.matches('textarea, input') || pseudo.some(x => x.content.replace(/["']/g, '').trim());
    if (text && !scale.includes(cs.fontSize)) out.sizes[name(el)] = cs.fontSize;
    for (const c of [cs, ...pseudo]) for (const k of ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']) if (!radii.includes(c[k])) out.radii[name(el) + (c === cs ? '' : '::pseudo')] = c[k];
  }
  // 6. Per kind of row, where its words start, from the row's own left edge: one place each ('t' the first character,
  // 'ti' the first character after its icon, 'i' the first thing drawn, an icon or a character, 'b' the block's own
  // edge). In a decision and a piece of work that place is the title's words: only the status glyph hangs left of it.
  const EDGES = {
    review: { 'a decision': ['#view-review > .dec', [[':scope > .dec-body > h2.title .tt', 't'], [':scope > .dec-body > .dec-pos', 't'], [':scope > .dec-body > .from', 'i'], [':scope > .dec-body > .line', 'b'], [':scope > .dec-body > .live-note', 't'],
      [':scope > .dec-body > .claude-meta', 'i'], [':scope > .dec-body > .opts', 'b'], [':scope > .dec-body > .choices', 'b'], [':scope > .dec-body > .claude', 'b'], [':scope > .dec-body > :is(.changed, .elsewhere, .conflict)', 'b'],
      [':scope > .dec-body > .verdicts > .opt[data-v="none"]', 'b'], [':scope > .dec-body > .verdicts > .opt[data-v="later"]', 'b'], [':scope > .dec-body > .verdicts > .v-note', 't'], [':scope > .dec-body > .note > .note-l', 't'], [':scope > .dec-body > .note > .field', 'b'],
      [':scope > .dec-body > details.more > summary', 'i'], [':scope > .fold .fold-t', 't']]] },
    work: { 'a piece of work': ['#view-work .group', [[':scope > h2 > .st-lbl', 'b'], [':scope > .rows > .w > .w-top > .w-title', 't'], [':scope > .rows > .w > .w-meta', 'i'], [':scope > .rows > .w > .w-now', 'i'], [':scope > .rows > .w > .w-prog', 'b'], [':scope > .rows > .w > .w-chips', 'b'], [':scope > .rows > .w > .w-roll', 'i'],
      [':scope > .rows > .w > .w-body > .w-row:not(.w-next)', 'i'], [':scope > .rows > .w > .w-body > .w-next', 'b'], [':scope > .rows > .w > details.more > summary', 'i'],
      [':scope > .rows > .w > .w-time', 'i'], [':scope > .rows > .w > .w-fold .w-title', 't']]] },
  };
  const ink = el => { const g = [...el.querySelectorAll('.band, svg')].find(vis), c = firstChar(el); return Math.min(g ? g.getBoundingClientRect().left : Infinity, c ? c.left : Infinity); };
  for (const [kind, [rowSel, blocks]] of Object.entries(EDGES[tab] || {})) {
    const xs = [];
    for (const row of document.querySelectorAll(rowSel)) {
      if (!vis(row)) continue;
      const left = row.getBoundingClientRect().left + row.clientLeft;     // from inside its border
      for (const [sel, how] of blocks) for (const el of row.querySelectorAll(sel)) {
        if (!vis(el)) continue;
        const x = how === 'b' ? el.getBoundingClientRect().left : how === 'i' ? ink(el) : (firstChar(el, how === 'ti' ? el.querySelector(':scope > svg') : null) || {}).left;
        if (typeof x === 'number' && isFinite(x)) xs.push([sel.replace(':scope > ', '').replace(/^\.rows > \.w > /, ''), Math.round((x - left) * 10) / 10]);
      }
    }
    if (xs.length) out.edges[kind] = xs;
  }
  return out;
}

async function check() {
  const pw = await loadPlaywright();
  const chromium = pw[ENGINE] || pw.default?.[ENGINE];
  mkdirSync(out, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const problems = [], passed = [], skipped = new Set();
  // What only Chromium's DevTools protocol can drive or read (two-finger touch, the accessibility tree): named, not run,
  // in Safari's engine.
  const AX = ENGINE === 'chromium', chromiumOnly = new Set();
  // A page's colour scheme is put back by naming the contexts' own, light: Safari's engine keeps dark when given none.
  const expect = (ok, what) => { (ok ? passed : problems).push(what); return ok; };
  // A check whose failure is known and owned by later work (named): never a pass; listed as open. Once it holds, it is
  // a problem until it becomes an ordinary check, so a fix can't go unnoticed.
  const stillOpen = [];
  const knownOpen = (ok, what, owner) => { if (ok) problems.push(what + ': now holds; make it an ordinary check (' + owner + ')'); else stillOpen.push(what + ' [' + owner + ']'); return ok; };
  let browser;
  try { browser = await chromium.launch(); }
  catch (e) { console.log(ENGINE + ' did not start: ' + e.message.split('\n')[0] + '\nTry: npx playwright install ' + ENGINE); process.exit(2); }
  if (ENGINE === 'webkit') {
    // Safari's Tab moves only between form fields and buttons until its "Press Tab to highlight each item" setting is on;
    // Option-Tab reaches every item, links included, as Tab does in other browsers. A keyboard user in Safari moves that
    // way, so here every Tab the checks press is Option-Tab.
    const c = await browser.newContext(), K = Object.getPrototypeOf((await c.newPage()).keyboard), press = K.press;
    K.press = function (key, o) { return press.call(this, /^(Shift\+)?Tab$/.test(key) ? key.replace('Tab', 'Alt+Tab') : key, o); };
    await c.close();
    console.log('In Safari’s engine every Tab is pressed as Option-Tab, so links are reached as in other browsers.');
  }

  const cards = DATA.cards;
  const oneCard = cards.find(c => c.mode === 'one' && !c.choices.length && c.options.length >= 2 && c.options.every(o => o.type !== 'text'));
  const manyCard = cards.find(c => c.mode === 'many' && !c.choices.length && c.options.length >= 2);
  const choiceCard = cards.find(c => c.mode !== 'none' && c.choices.length >= 2);
  const noneCard = cards.find(c => c.mode === 'none');
  const textCard = cards.find(c => c.mode !== 'none' && c.options.length >= 2 && c.options.every(o => o.type === 'text')) || null;
  const vidCard = cards.find(c => c.options.some(o => o.type === 'video'));
  const imgPair = cards.flatMap(c => c.options.filter(o => o.type === 'image').map(o => [c, o]))[0];
  const tidyCard = cards[0];
  const dictCard = cards.find(c => c !== tidyCard && c !== noneCard && c !== shortCardForSeed) || null;      // a card with no saved note; a one-card round has none
  const optCard = cards.find(c => c !== tidyCard && c !== dictCard && c.options.length && c !== textCard) || null;
  const pickable = c => c.mode !== 'none' && (c.options.length > 0 || c.choices.length > 0);
  // The levels the page should mark, worked out here the same way: High past 1.3x the usual (the median of three or
  // more), Far above past 2x; with a budget, Near budget from 80% and Over budget past it.
  const B = PROGRESS.budgets || {};
  const median = xs => { const v = xs.filter(x => x !== null && x >= 0).sort((a, b) => a - b); if (v.length < 3) return 0; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const lvl = (val, usual, budget) => !(val > 0) ? null : budget > 0 ? (val / budget > 1 + 1e-9 ? 'very' : val / budget >= 0.8 - 1e-9 ? 'high' : null) : !usual ? null : val / usual > 2 ? 'very' : val / usual > 1.3 ? 'high' : null;
  const num = x => (typeof x === 'number' && isFinite(x) ? x : null), at0 = v => { const t = Date.parse(v || ''); return isNaN(t) ? null : t; };
  const activeWork = WORK.filter(x => x.status !== 'done' && x.status !== 'dropped'), doneWork = WORK.filter(x => x.status === 'done');
  const oldDone = doneWork.filter(x => at0(x.updated) && Date.now() - at0(x.updated) > 7 * DAY);
  const workLevels = list => { const T = WORK.map(x => num(x.tokens)), M = WORK.map(x => num(x.minutes));
    return list.reduce((n, x) => n + [lvl(num(x.tokens) || 0, median(T), B.workTokens), lvl(num(x.minutes) || 0, median(M), B.workMinutes)].filter(Boolean).length, 0); };
  const sideways = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  const visibleCards = p => p.locator('#view-review > .dec[id^="item-"]:visible').count();
  const brokenImages = p => p.evaluate(async () => { const imgs = [...document.images]; imgs.forEach(i => { i.loading = 'eager'; }); await new Promise(r => setTimeout(r, 1200)); return imgs.filter(i => i.complete && i.naturalWidth === 0).map(i => i.getAttribute('src')); });
  const log = p => p.evaluate(() => window.__log);
  const lastWrite = async (p, c, id) => (await log(p)).writes.filter(x => x.c === c && x.id === id).pop();
  // The latest write of a document once it holds what `ok` looks for, or the latest at all after `ms`: a save waits out its
  // pause and then the db, which takes longer than a fixed wait when the machine is busy. What the test then asserts of
  // the write is unchanged.
  const writeWhen = async (p, c, id, ok, ms = 6000) => { const end = Date.now() + ms; let w; await p.waitForTimeout(1100); for (;;) { w = await lastWrite(p, c, id); if ((w && ok(w)) || Date.now() > end) return w; await p.waitForTimeout(100); } };
  const sel = c => `#item-${c.key}`;
  const noteBox = c => `${sel(c)} > .dec-body > .note`, noteTa = c => `${noteBox(c)} textarea`;
  const tileSel = (c, o) => `.tile[data-item="${c.key}"][data-opt="${o.id}"]`;
  const bytes = t => Buffer.byteLength(t, 'utf8');
  const folded = (p, c) => p.locator(`${sel(c)}[data-folded]`).count().then(n => n === 1);
  // An answered card folds to one row; tapping the row opens it again.
  const openCard = async (p, c) => { const row = p.locator(`${sel(c)} > .fold button`); if (await row.isVisible().catch(() => false)) { await row.click(); await p.waitForTimeout(60); } };
  const fillNote = async (p, c, text) => { await openCard(p, c); await p.fill(noteTa(c), text); };
  // The Send bar (0.6): its words say what it knows; Send stays focusable when it can't send, with the reason beside it.
  const SEND = '#send:not([aria-disabled="true"])';
  // The bar's words, without What goes beside them (on a page before 0.6, the whole line).
  const barText = p => p.evaluate(() => ((document.querySelector('#barmsg') || document.querySelector('#sendbar p') || {}).textContent || '').trim());
  const sendOff = async p => (await p.locator('#send').getAttribute('aria-disabled')) === 'true';
  // How long each toast stayed, measured on the page as it shows and goes (§D: never one look just before it is due to go).
  const watchToasts = p => p.evaluate(() => { const t = document.getElementById('toast'), text = () => (t.firstChild ? t.firstChild.textContent : ''); window.__toastLog = []; let on = t.classList.contains('on') ? { at: performance.now(), msg: text() } : null;
    new MutationObserver(() => { const now = t.classList.contains('on'); if (now && !on) on = { at: performance.now(), msg: text() }; else if (!now && on) { window.__toastLog.push({ msg: on.msg, ms: Math.round(performance.now() - on.at) }); on = null; } }).observe(t, { attributes: true, attributeFilter: ['class'] }); });
  const toastLog = p => p.evaluate(() => window.__toastLog || []);
  const toastGone = async (p, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if ((await toastLog(p)).length) break; await p.waitForTimeout(250); } return (await toastLog(p))[0] || null; };
  const sendLabel = p => p.locator('#send > span').textContent();
  // The bar's message: its first sentence on a line of its own, the rest on the line under it (round 6).
  const barLines = p => p.evaluate(() => { const m = document.querySelector('#barmsg'), h = m && m.querySelector(':scope > .m1'), r = m && m.querySelector(':scope > .m2');
    const box = e => e && e.getClientRects().length ? e.getBoundingClientRect() : null, hb = box(h), rb = box(r);
    return { head: h ? h.textContent.trim() : '', rest: r ? r.textContent.trim() : '', below: !!(hb && rb) && rb.top >= hb.bottom - 1 && Math.abs(rb.left - hb.left) < 1, whole: m ? m.textContent : '' }; });
  const sendCount = async p => [...(await barText(p)).matchAll(/(\d+) (?:updated |withdrawn )?answers?\b/g)].reduce((n, m) => n + +m[1], 0);
  // A card that asks for a pick is answered by a pick, None of these, or the reviewer's note when they say so; a note
  // alone never answers it (R1). A card with nothing to pick is answered by its note.
  const useNote = c => p => p.click(`${sel(c)} [data-act="use-note"]`);
  const EV = { verified: 'Verified', inferred: 'Inferred', unverified: 'Not verified' };
  // The answer hash (0.6, contract v3): what an answer says (picks, None of these or Decide later, the note and the notes
  // on options, whether the note is the answer, and the card it answered) as canonical JSON (keys in UTF-16 order, no
  // separators inside free text), hashed as the page and supersteward.py hash it. A film's moment alone is no note (ASCII
  // digits only, as in supersteward.py).
  const STAMPS_N = /At [0-9]+(?:\.[0-9]+)? s of [0-9]+(?:\.[0-9]+)? s:/g;
  const noteTextN = x => (typeof x === 'string' && x.replace(STAMPS_N, '').trim() ? x.trim() : '');
  const hN = x => { let a = 5381, b = 2166136261; for (const ch of String(x)) { const cp = ch.codePointAt(0); a = (Math.imul(a, 33) + cp) >>> 0; b = Math.imul(b ^ cp, 16777619) >>> 0; } return a.toString(36) + '-' + b.toString(36); };
  const canonN = v => (Array.isArray(v) ? '[' + v.map(canonN).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonN(v[k])).join(',') + '}' : JSON.stringify(v));
  const answerHashN = s => {
    const ok = s.useNote === true && noteTextN(s.note) !== '' && (s.useNoteFor == null || s.useNoteFor === hN(noteTextN(s.note)));
    const ns = s.notes && typeof s.notes === 'object' ? s.notes : {}, notes = Object.create(null);
    for (const k of Object.keys(ns)) { const t = noteTextN(ns[k]); if (t) notes[k] = t; }
    return hN(canonN({ picks: [...new Set((Array.isArray(s.picks) ? s.picks : []).filter(x => typeof x === 'string'))].sort(), verdict: s.verdict === 'none' || s.verdict === 'later' ? s.verdict : '',
      note: noteTextN(s.note), notes, useNote: ok, sig: s.seen && typeof s.seen === 'object' && typeof s.seen.sig === 'string' ? s.seen.sig : '' }));
  };
  // The vectors agreed with supersteward.py (test_supersteward.py has the same ones): this check's own hash against them
  // here (the harness); the page's own function against them below, read from the page (§D); and the hashes the page
  // saves, where it writes them (p1-revisions, r3-hash).
  const HASH_V = [{ picks: [], verdict: '', note: '', notes: {}, useNote: false, seen: null },
      { picks: ['b', 'a'], verdict: '', note: '  Only after the fix \n', notes: { x: 'At 1.2 s of 4.0 s:' }, useNote: false, seen: { sig: 'abc123' } },
      { picks: [], verdict: '', note: 'Wait, and send the log', notes: { constructor: 'odd id' }, useNote: true, seen: { sig: 's1' } },
      { picks: [], verdict: 'later', note: 'He said "ok"\tthen \\ left\u2028line', notes: { x: 'one\u0002y=two' }, useNote: false, seen: { sig: 'q' } },
      { picks: [], verdict: 'later', note: 'He said "ok"\tthen \\ left\u2028line', notes: { x: 'one', y: 'two' }, useNote: false, seen: { sig: 'q' } },
      { picks: ['10', '2', '1'], verdict: 'none', note: '\u{1F600} x\u0001', notes: { 2: 'At \u0661 s of \u0662 s:', 10: 'b' }, useNote: false, seen: { sig: 'z' } }];
  HASH_V.push({ ...HASH_V[2], useNoteFor: hN('Wait, and send the log') }, { ...HASH_V[2], useNoteFor: 'stale-0' });
  const HASH_WANT = ['cfazlw-w1s3uu', '1e76ocz-tb3oe1', '1ivc8y2-fupnio', 'x2rvdu-1mvarti', '1vhru2o-1707gky', '16jm5ma-17n7bhw', '1ivc8y2-fupnio', '1fxx7sl-agn8q7'];
  const HASH_EDGE = [['\u{1F600}x', '60hx9-oeod9h'], ['\ufeff a \u2028', '3zxdwt-16dtnip'], ['\u0085a\u0085', '377wz4-111vk8y'], ['x\ud800', '3iv99-1qmr7gl']];
  {
    const V = HASH_V, want = HASH_WANT, got = V.map(answerHashN);
    const edge = HASH_EDGE.filter(([t, h]) => hN(t) !== h);
    expect(JSON.stringify(got) === JSON.stringify(want) && !edge.length && canonN('x\ud800') === '"x\\ud800"' && noteTextN('\ufeff a \u2028') === 'a' && noteTextN('\u0085a\u0085') === '\u0085a\u0085',
      'harness: the answer hash this check computes matches the vectors agreed with supersteward.py (' + got.join(' ') + (edge.length ? '; edge strings differ: ' + edge.map(x => JSON.stringify(x[0])).join(', ') : '') + ')');
  }
  // every() over nothing is true: a check over a list first says the list isn't empty.
  const all = (xs, f) => Array.isArray(xs) && xs.length > 0 && xs.every(f);
  // A send's message, card by card: the lines each card's block carries (its title line first).
  const blocksOf = text => Object.fromEntries(String(text || '').split('\n\n').filter(b => /^• .* \[[^\]\n]+\]$/m.test(b.split('\n')[0])).map(b => { const L = b.split('\n'); return [/\[([^\]\n]+)\]$/.exec(L[0])[1], L.slice(1).map(l => l.replace(/^  /, ''))]; }));
  // A send as the db holds it: contract v3 (0.6 round 3) keeps the send itself ("<round>--send.<sub>", written once),
  // each part's confirmations (".<i>.ok.<visit>"), attempts (".<i>.try.<visit>") and a drop (".drop") as records of their
  // own; round 2 kept one record with postedParts. Either way: what it says, which parts are confirmed, and whether a
  // card's answer counts as sent (the part that ends it is confirmed). From the answers collection's [id, data] pairs.
  const sendsIn = docs => {
    const pre = DATA.round.id + '--send.', by = new Map();
    const at = sub => by.get(sub) || by.set(sub, { sub, rec: null, ok: new Map(), tries: new Map(), drop: false }).get(sub);
    const push = (m, i, d) => (m.get(i) || m.set(i, []).get(i)).push(d);
    for (const [id, d] of docs) {
      if (!String(id).startsWith(pre) || !d || typeof d !== 'object') continue;
      const seg = String(id).slice(pre.length).split('.'), x = at(seg[0]);
      if (seg.length === 1) { x.rec = d; continue; }
      // A part's record counts only when it is what its id says (contract §4): v3, this round and send, its part, kind
      // and visit; not any record whose id merely looks like one.
      if (d.v !== 3 || d.round !== DATA.round.id || d.send !== seg[0]) continue;
      if (seg.length === 2 && seg[1] === 'drop' && d.kind === 'drop') x.drop = true;
      else if (seg.length === 4 && /^\d+$/.test(seg[1]) && d.part === +seg[1] && d.by === seg[3] && d.kind === seg[2]) {
        if (d.kind === 'ok' && (d.thread == null || typeof d.thread === 'string') && !(d.reviewer === true && d.thread != null)) push(x.ok, +seg[1], d);
        else if (d.kind === 'try' && (d.state === 'out' || d.state === 'failed')) push(x.tries, +seg[1], d);
      }
    }
    return [...by.values()].filter(x => x.rec).map(x => {
      const r = x.rec, v2 = r.v === 2, total = Number.isInteger(r.total) ? r.total : 0, parts = Array.isArray(r.parts) ? r.parts : [], dropped = v2 ? r.status === 'dropped' : x.drop;
      const confirmed = i => (v2 ? i < (r.postedParts || 0) : x.ok.has(i));
      const partOf = cid => parts.findIndex(q => q && Array.isArray(q.cards) && q.cards.includes(cid));
      const done = Array.from({ length: total }, (_, i) => i).filter(confirmed).length;
      return { ...x, id: x.sub, total, parts, done, dropped, confirmed, partOf, complete: total > 0 && done === total, entries: (v2 ? r.cards : r.entries) || {},
        sent: cid => { const i = partOf(cid); return i >= 0 && confirmed(i); },
        // Started: a part confirmed, or an attempt that may have gone out (a failed one went nowhere).
        started: done > 0 || (v2 ? r.status !== 'dropped' && (r.postedParts || 0) > 0 : [...x.tries.values()].flat().some(t => t.state === 'out')),
        uncertain: i => !confirmed(i) && !dropped && (x.tries.get(i) || []).some(t => t && t.state === 'out'),
        threads: v2 ? (r.thread ? [r.thread] : []) : [...x.ok.values()].flat().map(o => o && o.thread).filter(Boolean) };
    });
  };
  // One card's entry in a send record (v3 "entries", round 2 "cards").
  const entOf = (rec, cid) => { const e = rec && (rec.entries || rec.cards); return e && typeof e === 'object' ? e[cid] : undefined; };
  // Whether a card's answer counts as sent in a send (a view from sendsIn: the part that ends it is confirmed).
  const wentIn = (view, cid) => !!view && typeof view.sent === 'function' && view.sent(cid);
  // A send as the db of a page holds it now, by its id (the page's own stand-in db, or a flow's).
  const sendView = async (p, sub) => (sub ? sendsIn(await p.evaluate(() => window.__docs('answers'))).find(v => v.sub === sub) || null : null);
  // What posted, part by part: "<sub>#<part>" → how many times its text posted (comments and replies alike).
  const partsPosted = L => { const m = new Map(); for (const t of [...(L.sent || []), ...(L.replies || []).map(r => r.text)]) { const x = /, send ([a-z0-9]+)(?:, part (\d+) of \d+)?:/.exec(t || ''); if (x) { const k = x[1] + '#' + (x[2] ? +x[2] - 1 : 0); m.set(k, (m.get(k) || 0) + 1); } } return m; };
  const twice = L => [...partsPosted(L)].filter(([, n]) => n > 1).map(([k]) => k);
  // A note long enough that a few of them make a send in parts (each about 3.3 KB: one card's answer to a part).
  const longOf = (i, n = 330) => `Long note ${i}: ` + Array.from({ length: n }, (_, k) => `word${i}x${k}`).join(' ') + ` END${i}`;
  const evText = e => (!e ? '' : typeof e === 'string' ? plainMd(e) : EV[e.state] + (e.how ? ': ' + plainMd(e.how) : ''));

  // The page's scales (0.5.1): type sizes and corner radii; every row's words on the 24 px gutter (a tile's on its 16).
  const SCALE = ['13px', '14px', '15px', '16px', '18px', '28px', '30px'], RADII = ['0px', '6px', '8px', '12px', '16px', '24px', '999px', '50%'], GUTTER = 24, TILE = 16;
  const layout = async (p, at, tab, phone, only) => {
    const m = await p.evaluate(measure, { tab, scale: SCALE, radii: RADII, phone });
    const uniq = a => [...new Set(a)];
    expect(!m.split.length && !m.spaced.length, at(`${tab}: every value keeps its unit and its pair on one line, written 2h 15m, 182k, 46%` + (m.split.length || m.spaced.length ? ': split ' + uniq(m.split).slice(0, 5).join(' | ') + '; spaced ' + uniq(m.spaced).slice(0, 4).join(' | ') : '')));
    if (only === 'units') return;
    expect(m.icons.n > 0 && !m.icons.bad.length, at(`${tab}: every leading icon sits centred on the first line of its words, within 0.5 px (${m.icons.n} icons)` + (m.icons.bad.length ? ': ' + uniq(m.icons.bad.map(x => x.where + ' ' + x.d)).slice(0, 6).join(', ') : '')));
    const badCols = m.numbers.filter(c => c.spread > 0.5 || !c.tabular || c.chip || c.space);
    if (m.numbers.length) expect(!badCols.length, at(`${tab}: each column of numbers ends on one right edge, in tabular figures, with no chip (${m.numbers.map(c => c.where + ' ' + c.n).join(', ')})` + (badCols.length ? ': ' + badCols.map(c => c.where + ' spread ' + c.spread + (c.tabular ? '' : ', not tabular') + (c.chip ? ', on a chip' : '') + (c.space ? ', a space before %' : '')).join('; ') : '')));
    expect(!Object.keys(m.sizes).length, at(`${tab}: type comes only from the scale (${SCALE.join(' ')})` + (Object.keys(m.sizes).length ? ': ' + Object.entries(m.sizes).slice(0, 6).map(([k, v]) => k + ' ' + v).join(', ') : '')));
    expect(!Object.keys(m.radii).length, at(`${tab}: corners come only from the scale (6, 8, 12, 16, 24; 999 and 50% for pills and dots)` + (Object.keys(m.radii).length ? ': ' + Object.entries(m.radii).slice(0, 6).map(([k, v]) => k + ' ' + v).join(', ') : '')));
    for (const [kind, xs] of Object.entries(m.edges)) {
      const want = kind === 'a What moved tile' ? TILE : GUTTER, off = xs.filter(([, x]) => Math.abs(x - want) > 0.5);
      expect(!off.length, at(`${tab}: ${kind} starts its words on one edge, ${want} px in (${xs.length} measured)` + (off.length ? ': ' + uniq(off.map(([w, x]) => w + ' at ' + x)).slice(0, 6).join(', ') : '')));
    }
  };
  const ALL_PASSES = [
    ['phone-light', { width: 390, height: 844 }, 'light', 'all'],
    ['phone-dark', { width: 390, height: 844 }, 'dark', 'all'],
    ['desktop-dark', { width: 1280, height: 900 }, 'dark', 'all'],
    ['phone-bare', { width: 390, height: 844 }, 'light', 'bare'],
    ['phone-signed-out', { width: 390, height: 844 }, 'light', 'none'],
    ['phone-slow', { width: 390, height: 844 }, 'light', 'slow'],
    ['phone-late', { width: 390, height: 844 }, 'light', 'late'],
    ['phone-flaky', { width: 390, height: 844 }, 'light', 'flaky'],
    ['phone-tabs', { width: 390, height: 844 }, 'light', 'tabs'],
    ['phone-refresh', { width: 390, height: 844 }, 'light', 'refresh'],
    ['phone-race', { width: 390, height: 844 }, 'light', 'race'],
  ];
  const PASSES = ONLY.length ? ALL_PASSES.filter(x => ONLY.includes(x[0])) : ALL_PASSES;
  // Opt-in flows run only when --only names them: a default run checks and takes what it did before.
  const OPT_IN = new Set(['x-faults']);
  const heldBack = new Set();                  // the opt-in flows a default run passed over, named at the end
  const runFlow = name => {
    if (ONLY.length) return ONLY.includes(name);
    if (OPT_IN.has(name)) { heldBack.add(name); return false; }
    return true;
  };
  // Every call to the claude.ai runtime (db, comments, voice, Improve) is in its adapter, claudeHost, and where the page
  // picks its host: nothing else in the page meets the runtime's own shapes, so another host's adapter stands in for them.
  {
    const js = (html.match(/<script>\n?([\s\S]*?)<\/script>\s*<\/body>/) || [])[1] || '';
    const a = js.indexOf('const claudeHost = () =>'), b = js.indexOf('const named = (');
    const rest = a > 0 && b > a ? js.slice(0, a) + js.slice(b) : '';
    const leaks = rest ? [...rest.matchAll(/\.(collection|where|onSnapshot|doc|sendToClaude|anchorFor|canSendToClaude)\(|use\('(db|comments|dictation|sample)'\)|(window\.claude)\b/g)].map(m => m[1] || m[2] || m[3]) : ['no adapter found'];
    expect(!leaks.length, 'every call to the claude.ai runtime goes through its adapter' + (leaks.length ? ' (outside it: ' + [...new Set(leaks)].join(', ') + ')' : ''));
  }
  // Claude's words, through the page's own Markdown (read from the built page): the edge cases render as they should,
  // and no line, however long, stalls the page (each under 50 ms once warm; Work redraws every minute).
  {
    const js = (html.match(/<script>\n?([\s\S]*?)<\/script>\s*<\/body>/) || [])[1] || '';
    const a = js.indexOf('const esc ='), b = js.indexOf('const reduce =');
    let fns = null; try { fns = new Function('document', js.slice(a, b) + '\nreturn { md, mdLine };')({ addEventListener() {} }); } catch (e) { fns = null; }
    if (expect(!!fns, 'the page’s Markdown can be read for the checks')) {
      const { md } = fns, link = u => 'href="' + u.replace(/&/g, '&amp;') + '"';
      const cases = [
        ['*https://x.io*', o => /<em><a href="https:\/\/x\.io"[^>]*>https:\/\/x\.io<\/a><\/em>/.test(o), 'a link in italics stays a link, its marks outside it'],
        ['see https://x.io/a” ok', o => o.includes(link('https://x.io/a')) && o.includes('</a>” ok'), 'a closing quote after a link is not part of it'],
        ['go https://x.io/a& then', o => o.includes(link('https://x.io/a')) && !/<\/a>;/.test(o), 'a link ending in & leaves no stray ;'],
        ['https://en.wikipedia.org/wiki/Foo_(bar) and (see https://x.io/a)', o => o.includes(link('https://en.wikipedia.org/wiki/Foo_(bar)')) && o.includes(link('https://x.io/a')) && o.includes('</a>)'), 'a link keeps the brackets it opens, not the one round it'],
        ['[x](https://a.io/(b)) after', o => o.includes(link('https://a.io/(b)')) && o.includes('>x</a> after'), 'a written link may hold brackets'],
        ['use src/*.ts and lib/*.ts', o => !o.includes('<em>'), 'globs stay as written'],
        ['down **-55%**, "-3", ~-2, _-4_ and [-3%](https://x.io/a)', o => o.includes('<strong>\u221255%</strong>') && o.includes('&quot;\u22123&quot;') && o.includes('~\u22122') && o.includes('<em>\u22124</em>') && o.includes('>\u22123%</a>'), 'a negative figure takes a true minus, bold, quoted, after a tilde, in italics and in a link’s words'],
        ['logs/*-2024.log, app_-1.txt, **3**-5, 3-4, 2026-12-19, `git log -3`, https://x.io/a-3', o => !o.includes('\u2212'), 'a hyphen inside a name, a glob, a range, a date, code or a link’s address stays a hyphen'],
        ['my_var_name and _x_ and *calm* and **bold**', o => o.includes('my_var_name') && o.includes('<em>x</em>') && o.includes('<em>calm</em>') && o.includes('<strong>bold</strong>'), 'emphasis only at word edges'],
      ];
      const wrong = cases.filter(([t, ok]) => !ok(md(t))).map(([t, , what]) => what + ' (' + JSON.stringify(md(t)) + ')');
      expect(!wrong.length, 'Claude’s words: ' + cases.length + ' Markdown edge cases render as they should' + (wrong.length ? ': ' + wrong.join('; ') : ''));
      const N = 80000, long = [['a link then dots', 'https://x.io/' + '.'.repeat(N) + 'a'], ['open brackets', '['.repeat(N)], ['link openings', '[a]('.repeat(N / 4)], ['bold openings', '**a '.repeat(N / 4)],
        ['a link then &', 'https://x.io/' + '&'.repeat(N)], ['a link then )', 'https://x.io/' + ')'.repeat(N) + 'a'], ['stars', '*a '.repeat(N / 3)], ['backticks', '`a'.repeat(N / 2)], ['prose', 'The quick brown fox jumps. '.repeat(N / 27)]];
      const slow = long.map(([n, t]) => { md(t); const t0 = performance.now(); md(t); return [n, performance.now() - t0]; });
      const worst = slow.reduce((w, x) => (x[1] > w[1] ? x : w), ['', 0]);
      expect(worst[1] < 50, `Claude’s words: an 80 KB line renders in under 50 ms, whatever it holds (slowest: ${worst[0]}, ${worst[1].toFixed(1)} ms)`);
    }
  }
  // The page's own answer hash (§D), read from the built page: its block, from STAMPS to the line that ends it, stands
  // alone. The vectors, the edge strings and the loose hash (no card) are supersteward.py's.
  {
    const js = (html.match(/<script>\n?([\s\S]*?)<\/script>\s*<\/body>/) || [])[1] || '';
    const a = js.indexOf('const STAMPS ='), b = js.indexOf('// The answer hash ends here.');
    let H = null; try { H = a >= 0 && b > a ? new Function(js.slice(a, b) + '\nreturn { answerHash, looseHash, canon, textHash, noteText };')() : null; } catch (e) { H = null; }
    if (expect(!!H, 'the page’s answer hash can be read for the checks (one block, from STAMPS to “The answer hash ends here.”)')) {
      const got = HASH_V.map(v => { try { return H.answerHash(v); } catch (e) { return 'threw ' + e.message; } }), edge = HASH_EDGE.filter(([t, h]) => H.textHash(t) !== h);
      const loose = HASH_V.filter(v => H.looseHash(v) !== answerHashN({ ...v, seen: null }));
      expect(JSON.stringify(got) === JSON.stringify(HASH_WANT) && !edge.length && !loose.length && H.canon('x\ud800') === '"x\\ud800"' && H.noteText('\ufeff a \u2028') === 'a' && H.noteText('\u0085a\u0085') === '\u0085a\u0085' && H.noteText('At \u0661 s of \u0662 s:') !== '',
        'C7: the page’s own answer hash matches the vectors agreed with supersteward.py (' + got.join(' ') + (edge.length ? '; edge strings differ: ' + edge.map(x => JSON.stringify(x[0])).join(', ') : '') + (loose.length ? '; ' + loose.length + ' loose hashes differ' : '') + ')');
    }
  }
  // Every film, poster and still the page names must come back from the server, as it will from the artifact.
  for (const c of cards) for (const o of c.options) for (const src of [o.src, o.poster].filter(Boolean)) {
    const res = await fetch(base + '/' + src).catch(() => null);
    expect(res && res.status === 200, `${src} is served`);
  }
  for (const [name, viewport, colorScheme, which] of PASSES) {
    // Saved answers arriving in a hidden tab, late, or from another tab need a card to arrive on.
    if (!cards.length && ['tabs', 'refresh', 'race'].includes(which)) { skipped.add('card for the ' + which + ' pass'); continue; }
    page = html.replace('<head>', '<head>' + stub(which, false, which === 'tabs' ? TABS_SEED : SEED));      // inside <head>, so the page keeps its standards mode
    const touch = viewport.width < 700;            // a phone: touch, so targets must be 44 px
    const ctx = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    let loads = 0; p.on('load', () => { loads++; });       // a later visit is a page opened again (a reload), not a new address after #
    // The flaky pass starts on a device that kept the first build of 0.4.0's one Details setting, open, under the
    // plugin's old name ('heimdall.'), as such a device really has it: so it also proves the page reads old keys.
    if (which === 'flaky') await p.addInitScript(() => { try { if (!sessionStorage.getItem('h-once')) { localStorage.setItem('heimdall.details', 'open'); sessionStorage.setItem('h-once', '1'); } } catch (e) {} });
    p.on('pageerror', e => problems.push(`${name}: page error: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|MEDIA_ERR|no supported source/i.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
    const at = what => `${name}: ${what}`;
    const full = which === 'all', signedIn = which !== 'none';
    try {
    await p.goto(base + (which === 'tabs' ? '/#work' : '/#review'), { waitUntil: which === 'slow' || which === 'late' ? 'domcontentloaded' : 'load' });
    if (which === 'tabs') {
      // The saved answers arrive while another tab is showing, so their fields are drawn in a hidden tab (seen on
      // claude.ai: a note cut to one line after a reload that opened on another tab). Opening Review and the card's
      // row shows every saved note whole, and so does a change of width afterwards (a phone turning, a panel opening).
      const cut = () => p.evaluate(() => [...document.querySelectorAll('#view-review .note textarea')]
        .filter(t => t.offsetParent && getComputedStyle(t).overflowY === 'hidden' && t.scrollHeight > t.clientHeight + 1)
        .map(t => (t.closest('[data-opt]')?.dataset.opt || t.closest('[data-item]')?.dataset.item) + ' ' + t.clientHeight + '/' + t.scrollHeight + ' px'));
      await p.waitForFunction(() => [...document.querySelectorAll('#view-review .note textarea')].some(t => t.value), null, { timeout: 12000 });
      await p.waitForTimeout(300);
      await p.evaluate(() => { location.hash = '#review'; });
      await p.waitForTimeout(400);
      expect(await folded(p, longCard), at('a card answered on an earlier visit starts folded to one row'));
      // The reviewer's own words show as typed: Markdown is for Claude's words only.
      const fa = await p.locator(`${sel(longCard)} .fold-a`).evaluate(el => ({ text: el.textContent, kids: el.children.length }));
      expect(fa.text.includes('**earlier**') && !fa.kids, at('the reviewer’s note shows as typed on its folded row, never as Markdown (' + fa.text + ')'));
      await openCard(p, longCard); await p.waitForTimeout(300);
      const shown = await p.locator('#view-review .note textarea:visible').evaluateAll(ts => ts.filter(t => t.value.length > 100).length);
      let c = await cut();
      expect(shown >= (longCard.options.length ? 2 : 1) && !c.length, at('notes saved while another tab showed are whole once the card opens' + (c.length ? ' (cut: ' + c.join(', ') + ')' : ' (' + shown + ' long notes)')));
      await p.setViewportSize({ width: 320, height: 844 });
      await p.waitForTimeout(400);
      c = await cut();
      expect(!c.length, at('and still whole on a narrower screen' + (c.length ? ' (cut: ' + c.join(', ') + ')' : '')));
      await ctx.close();
      continue;
    }
    if (which === 'refresh') {
      // Coming back to the page reads what another device saved; this read answers only after the page stops waiting
      // for it (8 s). It still joins in and shows in the field, so the next keystroke adds to the joined note.
      const c = noteCardForSeed || cards[0], ta = noteTa(c);
      await p.waitForFunction(s => !document.querySelector(s).readOnly, ta, { timeout: 12000 }); await p.waitForTimeout(300);
      await openCard(p, c);
      const was = await p.inputValue(ta);
      await p.evaluate(k => {
        const d = window.__doc('answers', k);
        window.__write('answers', k, { ...d, note: d.note + '\nAnd slower on the phone.', updatedAt: Date.now(), rev: (d.rev || 0) + 1, by: 'other', writes: { ...(d.writes || {}), other: 1 } });
        window.__slowQuery = 9000; document.dispatchEvent(new Event('visibilitychange'));
      }, c.key);
      await p.waitForTimeout(9800);
      const shown = await p.inputValue(ta);
      await p.locator(ta).evaluate(t => { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); await p.keyboard.type(' Thanks'); await p.waitForTimeout(1300);
      const w = await lastWrite(p, 'answers', c.key);
      expect(shown === was + '\nAnd slower on the phone.' && w && w.data.note === was + '\nAnd slower on the phone. Thanks',
        at('a read that answers after the page stopped waiting still shows its words, and the next key keeps them (' + JSON.stringify(w && w.data.note) + ')'));
      await ctx.close();
      continue;
    }
    if (which === 'race') {
      // Two tabs of the page on one db (another device works the same way).
      const B = await ctx.newPage(); B.setDefaultTimeout(8000);
      B.on('pageerror', e => problems.push(`${name} (second tab): page error: ${e.message}`));
      await B.goto(base + '/#review');
      const c = noteCardForSeed || cards[0], ta = noteTa(c);
      for (const x of [p, B]) { await x.waitForFunction(s => !document.querySelector(s).readOnly, ta, { timeout: 12000 }); await openCard(x, c); }
      const addLine = async (x, text) => { await x.locator(ta).evaluate(t => { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); await x.keyboard.press('Enter'); await x.keyboard.type(text); };
      const rec = () => B.evaluate(k => window.__doc('answers', k), c.key);
      const once = (t, w) => String(t).split('\n').filter(l => l === w).length === 1;
      const both = r => [r.note, r.conflict && r.conflict.note].filter(x => typeof x === 'string').join('\n');
      const back = async () => { for (const x of [p, B]) await x.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(600); };      // coming back to each tab
      // 1. Both save different words at the same moment: A reads, B reads and saves, then A's save lands over B's. B
      // finds a moment later that its save was replaced: the two are different answers, so both are kept, one in place
      // and one beside it, in both tabs, and the card can't go until the reviewer chooses. Keep both keeps each line once.
      await p.evaluate(() => { window.__holdWrites = true; });
      await addLine(p, 'from A'); await p.waitForTimeout(900);                 // A has read the card; its save is on its way
      await addLine(B, 'from B'); await B.waitForTimeout(900);                 // B reads, joins nothing new, saves
      const before = (await rec()).note;
      await p.evaluate(() => window.__releaseWrites()); await p.waitForTimeout(150);
      const over = (await rec()).note;                                         // A's save replaced B's
      await p.waitForTimeout(3200);
      await back();
      const r1 = await rec(), cfA = await p.locator(`${sel(c)} .conflict`).textContent().catch(() => ''), cfB = await B.locator(`${sel(c)} .conflict`).textContent().catch(() => '');
      expect(once(before, 'from B') && !once(over, 'from B') && !!r1.conflict && once(both(r1), 'from A') && once(both(r1), 'from B') && await p.inputValue(ta) === r1.note && await B.inputValue(ta) === r1.note && /from A/.test(cfA + r1.note) && /from B/.test(cfB + r1.note) && /two different answers/.test(await barText(B)),
        at('two tabs saving different words at the same moment: the replaced save is found again, both texts are kept in both tabs (one in place, one beside it), and Send waits for a choice (' + JSON.stringify([r1.note, r1.conflict, await barText(B)]) + ')'));
      await B.click(`${sel(c)} .conflict [data-side="both"]`).catch(() => {}); await B.waitForTimeout(1200);
      await back();
      const r1b = await rec();
      expect(!r1b.conflict && once(r1b.note, 'from A') && once(r1b.note, 'from B') && await p.inputValue(ta) === r1b.note && await B.inputValue(ta) === r1b.note,
        at('Keep both: each line once, in both tabs (' + JSON.stringify(r1b.note) + ')'));
      // 2. B sends while an edit A made before that lands: B's send didn't carry it, so it stays ready to send, as an
      // updated answer, in both tabs.
      await p.evaluate(() => { window.__holdWrites = true; });
      await addLine(p, 'A: slower please'); await p.waitForTimeout(900);
      await B.evaluate(() => { window.__slowSend = true; });
      await B.locator(SEND).click({ timeout: 3000 }); await B.waitForTimeout(200);
      await p.evaluate(() => window.__releaseWrites());
      await B.waitForTimeout(1600);
      await back();
      const posted = (await log(B)).sent.pop() || '', r2 = await rec(), barB = await barText(B), barA = await barText(p);
      expect(posted && !posted.includes('A: slower please') && once(r2.note, 'A: slower please') && /^1 updated answer ready\./.test(barB) && /^1 updated answer ready\./.test(barA),
        at('an edit from another tab that lands while Send is posting stays ready to send, in both tabs (' + JSON.stringify([barB, barA]) + ')'));
      // 3. A6: leaving right after typing writes nothing without reading first (here no read would ever come back), so a
      // newer save from elsewhere is never written over; the words are kept on this device, and the next visit here
      // joins them with what the db holds then. B's save meanwhile never drops A's kept words.
      await addLine(p, 'leaving now');
      await p.evaluate(() => { window.__hangReads = true; dispatchEvent(new Event('pagehide')); });
      await p.waitForTimeout(300);
      const r3 = await rec();
      await B.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await B.waitForTimeout(600);
      await addLine(B, 'B after A left'); await B.waitForTimeout(1300);
      const r3b = await rec();
      await p.reload(); await p.waitForTimeout(1800);
      const r4 = await rec();
      const inOne = (r, w) => [r.note, r.conflict && r.conflict.note].some(x => typeof x === 'string' && once(x, w));
      expect(!once(r3.note, 'leaving now') && once(r3b.note, 'B after A left') && !!r4 && inOne(r4, 'leaving now') && inOne(r4, 'B after A left') && inOne(r4, 'A: slower please'),
        at('A6: leaving right after typing never writes without reading first; the words kept on the device join the newer save on the next visit, and nothing is lost (' + JSON.stringify([r4 && r4.note, r4 && r4.conflict]) + ')'));
      await B.close().catch(() => {});
      await ctx.close();
      continue;
    }
    if (which === 'flaky') {
      // The load fails (twice); each card reads its own saved answer before it saves, once; the retry adds nothing twice.
      if (noteCardForSeed) {
        const box = noteTa(noteCardForSeed);
        await p.waitForFunction(s => !document.querySelector(s).readOnly, box, { timeout: 5000 });
        await p.click(box); await p.keyboard.type('new words'); await p.waitForTimeout(1500);
        const reads = (await log(p)).docReads.filter(x => x === 'answers/' + noteCardForSeed.key).length;
        const shown = await p.inputValue(box);
        await p.waitForTimeout(8000);                // the retries at 3 and 6 s; the second succeeds
        const w = await lastWrite(p, 'answers', noteCardForSeed.key);
        expect(reads === 1 && shown === 'new words' && w && w.data.note === 'new words' && w.data.conflict && w.data.conflict.note === 'Saved on an earlier visit' && !('rawNote' in w.data) && !('tidied' in w.data) && await p.locator(`${sel(noteCardForSeed)} .conflict`).isVisible(),
          at('after a failed load, a card reads its saved answer once before saving; the words typed stay in place, the saved note waits beside them, and the retry adds nothing twice (' + reads + ' read, ' + JSON.stringify(w && [w.data.note, w.data.conflict]) + ')'));
        expect((await log(p)).queries.filter(x => x.c === 'answers').length >= 3, at('a failed load is read again'));
      } else skipped.add('saved note for the failed-load pass');
      const withCode = cards.find(c => (c.code || []).length);
      const kept = await p.evaluate(() => ({ old: localStorage.getItem('supersteward.details'), legacy: localStorage.getItem('heimdall.details'), review: localStorage.getItem('supersteward.details.review'), work: localStorage.getItem('supersteward.details.work') }));
      expect(kept.old === null && kept.legacy === null && kept.review === 'open' && kept.work === 'open' && (!withCode || await p.locator(`${sel(withCode)} details.more`).evaluate(d => d.open)),
        at('the one Details setting kept by the first build, under the old name, becomes where Review and Work each start, and is gone under both names (' + JSON.stringify(kept) + ')'));
      await ctx.close();
      continue;
    }
    if (which === 'late') {
      // Editing opens after ten seconds; the reviewer types into a card whose saved note hasn't arrived; it arrives;
      // the field shows both, and the next keystroke keeps both. An option's note opened meanwhile stays open.
      if (noteCardForSeed) {
        const box = noteTa(noteCardForSeed);
        await p.waitForFunction(s => !document.querySelector(s).readOnly, box, { timeout: 12000 });
        if (shortCardForSeed) await p.fill(noteTa(shortCardForSeed), 'looks good now');
        const openOpt = optCard && optCard.options[0];
        if (openOpt) await p.click(`${tileSel(optCard, openOpt)} [data-act="note-toggle"]`);
        await p.click(box); await p.keyboard.type('new words!');
        await p.evaluate(() => window.__releaseLoad()); await p.waitForTimeout(1200);      // the saved answers arrive
        const shown = await p.inputValue(box);
        await p.keyboard.type('?'); await p.waitForTimeout(1200);
        const w = await lastWrite(p, 'answers', noteCardForSeed.key);
        expect(shown === 'new words!' && w && w.data.note === 'new words!?' && w.data.conflict && w.data.conflict.note === 'Saved on an earlier visit' && await p.locator(`${sel(noteCardForSeed)} .conflict`).isVisible(),
          at('a saved note that arrives while the reviewer types waits beside the field: the words being typed stay, the next key goes on them, and both are kept to choose from (' + JSON.stringify(w && [w.data.note, w.data.conflict]) + ')'));
        // N1: an earlier page saved the words a rewrite replaced (rawNote); joining never carries them on.
        expect(w && !('rawNote' in w.data) && !('tidied' in w.data) && !('spokenNote' in w.data),
          at('N1: joining drops the words an earlier rewrite replaced: only the note as shown is saved (' + JSON.stringify(w && Object.keys(w.data)) + ')'));
        if (shortCardForSeed) {
          const ws = await lastWrite(p, 'answers', shortCardForSeed.key);
          expect(ws && ws.data.note === 'looks good now' && ws.data.conflict && ws.data.conflict.note === 'ok', at('a short saved note is kept beside the new one too (' + JSON.stringify(ws && [ws.data.note, ws.data.conflict]) + ')'));
        }
        if (openOpt) expect(await p.locator(`${tileSel(optCard, openOpt)} .tile-note`).isVisible(), at('a note opened before the answers arrived stays open: cards update in place'));
      } else skipped.add('saved note for the late pass');
      await ctx.close();
      continue;
    }
    if (which === 'slow') {
      // Saved answers arrive late: nothing can be typed or picked until they do, then they're all there.
      await p.waitForTimeout(600);
      const early = await p.evaluate(() => ({ ro: [...document.querySelectorAll('#view-review .dec-body > .note textarea')].every(t => t.readOnly), off: [...document.querySelectorAll('#view-review [data-act="pick"], #view-review [data-act="choose"], #view-review [data-act="verdict"]')].every(b => b.disabled), nb: document.querySelectorAll('#view-review [data-act="pick"], #view-review [data-act="choose"], #view-review [data-act="verdict"]').length, n: document.querySelectorAll('#view-review .dec-body > .note textarea').length, ph: document.querySelector('#view-review .dec-body > .note textarea')?.placeholder }));
      const earlyOk = early.n === cards.length && (early.nb > 0 || !cards.some(pickable)) && early.ro && early.off;
      expect(earlyOk, at('before the saved answers arrive, notes are read-only and picks wait' + (earlyOk ? '' : ' (' + JSON.stringify(early) + ')')));
      // A4: the bar says the answers are loading, and Send waits (never "sent", never a count it can't know yet).
      const bar0 = await barText(p);
      expect(/^Loading your saved answers/.test(bar0) && (!(await p.locator('#send').isVisible()) || await sendOff(p)), at('A4: before the saved answers arrive, the bar says they are loading and Send waits (' + bar0 + ')'));
      // A toast stays at least 5 s (here the viewer's "still loading" line, 3.6 s in 0.5.1).
      const media0 = cards.flatMap(c => c.options.filter(o => o.type !== 'text').map(o => [c, o]))[0];
      if (media0) {
        await p.click(`${tileSel(media0[0], media0[1])} [data-act="open"]`); await p.waitForTimeout(150);
        await watchToasts(p); await p.click('#lb-note');
        const t1 = await toastGone(p), want1 = t1 ? Math.max(5000, 50 * t1.msg.length) : 5000;
        expect(!!t1 && t1.ms >= want1 - 20, at('a toast stays at least 5 s, or 50 ms a character: ' + (t1 ? t1.ms + ' ms of ' + want1 + ' (' + t1.msg + ')' : 'none went') + ''));
        await p.waitForTimeout(300);
      } else skipped.add('film or still for a toast');
      // The reviewer is down the page (as after a reload that keeps its place) when they arrive: the answered card on
      // screen stays open; nothing folds under their eyes.
      const down = await p.evaluate(() => { scrollTo(0, document.documentElement.scrollHeight); return scrollY > 0; }); await p.waitForTimeout(200);
      await p.evaluate(() => window.__releaseLoad()); await p.waitForTimeout(600);
      const after = await p.evaluate(n => { const ts = [...document.querySelectorAll('#view-review .dec-body > .note textarea')]; return ts.length === n && ts.every(t => !t.readOnly); }, cards.length);
      expect(after && (!noteCardForSeed || await p.inputValue(noteTa(noteCardForSeed)) === 'Saved on an earlier visit'), at('once they arrive, everything opens with the saved note in place'));
      if (noteCardForSeed && down) expect(!(await folded(p, noteCardForSeed)), at('down the page when the answers arrive, the answered card on screen stays open'));
      else skipped.add('page long enough to scroll before the answers arrive');
      await p.screenshot({ path: join(out, name + '.png') });
      await ctx.close();
      continue;
    }
    await p.waitForTimeout(700);
    expect(await p.evaluate(() => document.compatMode) === 'CSS1Compat', at('the page renders in standards mode'));
    // What needs you: Review's count, never a chip that says the same number again (the owner accepted a quieter header).
    { const top = ((await p.locator('#summary').textContent().catch(() => '')) || '').replace(/\s+/g, ' '), nr = ((await p.locator('#n-review').textContent().catch(() => '')) || '').trim();
      expect((/^\d+$/.test(nr) || /All |No decisions waiting|No decisions in this round|left for later/.test(top)) && !/decisions? needs? you/.test(top), at('the top says what needs you, at a glance: Review’s count, never a chip repeating it (' + JSON.stringify([nr, top]) + ')')); }
    if (!cards.length) {
      // E2, E3: a round with no decisions says so in plain words, and offers nothing to send.
      const first = ((await p.locator('#summary li').first().textContent().catch(() => '')) || '').trim();
      expect(/^No decisions in this round\.?$/.test(first) && /open this page again/.test(await p.locator('#view-review .empty').textContent().catch(() => '')) && await p.locator('#sendbar').isHidden(), at('an empty round says “No decisions in this round” at the top and shows no Send (' + JSON.stringify(first) + ')'));
    }

    // ----- Review: every card in place, nothing sideways, targets and text big enough, the theme's contrast -----
    expect(await visibleCards(p) === cards.length, at(`${cards.length} cards to review`));
    expect(!(await sideways(p)), at('no sideways scroll on Review'));
    expect(await p.evaluate(() => { const t = document.querySelector('.tabs'); return t.scrollWidth <= t.clientWidth + 1; }), at('the tabs fit'));
    for (const c of cards) {
      const tiles = await p.locator(`${sel(c)} .tile`).count(), chs = await p.locator(`${sel(c)} [data-act="choose"]`).count(), picks = await p.locator(`${sel(c)} [data-act="pick"]`).count();
      const ok = tiles === c.options.length && chs === c.choices.length && (c.mode === 'none' || c.choices.length ? picks === 0 : picks === c.options.length);
      expect(ok, at(`card ${c.id}: ${c.options.length} options, ${c.choices.length} choices, ${c.mode === 'none' ? 'nothing to pick' : 'pickable'}`));
      if (c.pick && c.why) expect(await p.locator(`${sel(c)} .claude`).count() === 1, at(`card ${c.id} shows Claude’s pick and why`));
      // A verdict card: Decide later only (Approve and Needs changes cover every answer).
      const vs = await p.locator(`${sel(c)} [data-act="verdict"]`).evaluateAll(bs => bs.map(b => b.dataset.v).join(','));
      expect(vs === (!pickable(c) ? '' : c.approval ? 'later' : 'none,later'), at(`card ${c.id}: ${!pickable(c) ? 'no None of these on a card with nothing to pick' : c.approval ? 'Decide later and no None of these on a verdict card' : 'None of these and Decide later on a card with something to pick'} (${vs})`));
      if (pickable(c)) {
        // Its picks: a radio group on a "one" card, a group of checkboxes on a "many" card, named by the card's title,
        // nothing chosen for the reviewer. None of these and Decide later come after Claude's pick, right before the note.
        const many = c.mode === 'many', n = c.choices.length || c.options.length;
        const g = await p.locator(`${sel(c)} ${c.choices.length ? '.choices' : '.opts'}`).evaluate((el, role) => {
          const items = [...el.querySelectorAll('[data-act="pick"], [data-act="choose"]')];
          return { role: el.getAttribute('role'), name: (el.getAttribute('aria-labelledby') || '').split(' ').map(id => document.getElementById(id)?.textContent || '').join(' ').trim(),
            n: items.length, roles: items.every(b => b.getAttribute('role') === role), checked: items.map(b => b.getAttribute('aria-checked')).join(),
            stops: items.map(b => b.tabIndex).join(), named: items.every(b => !/picked/i.test(b.getAttribute('aria-label') || b.textContent)) };
        }, many ? 'checkbox' : 'radio');
        // A radio group is one stop in the Tab order (the first radio, with none chosen); each checkbox is its own stop.
        const stops = many ? Array(n).fill('0').join() : ['0', ...Array(n - 1).fill('-1')].join();
        expect(g.role === (many ? 'group' : 'radiogroup') && g.roles && g.n === n && g.name === c.title && g.checked === Array(n).fill('false').join() && g.stops === stops && g.named,
          at(`card ${c.id}: its ${n} picks are ${many ? 'a group of checkboxes, each a Tab stop' : 'a radio group with one Tab stop'}, named by its title, none chosen, none named by its state (${g.role}, ${g.checked}, tab ${g.stops})`));
        const order = await p.locator(`${sel(c)} > .dec-body`).evaluate(b => { const kids = [...b.children], i = cls => kids.findIndex(k => k.classList.contains(cls)); return { picks: Math.max(i('opts'), i('choices')), claude: i('claude'), meta: i('claude-meta'), verdicts: i('verdicts'), note: i('note') }; });
        expect(order.verdicts > order.picks && order.verdicts > order.claude && order.note === order.verdicts + 1, at(`card ${c.id}: None of these and Decide later sit under Claude’s pick, right before the note`));
        // T6: how easy it is to undo, and what the pick rests on, show before the options, so they inform the choice.
        if (c.reversible || c.evidence) expect(order.meta >= 0 && order.meta < order.picks, at(`card ${c.id}: how easy it is to undo and what the pick rests on come before the options (T6)`));
      }
      // How easy it is to change later and what the pick rests on: one line under Claude's pick, each an icon and its words.
      const grey = [{ easy: 'Easy to change later', hard: 'Hard to undo' }[c.reversible], evText(c.evidence)].filter(Boolean).join(' · ');
      const shownGrey = await p.locator(`${sel(c)} .claude-meta`).count() ? await p.locator(`${sel(c)} .claude-meta`).evaluate(m => { const items = [...m.querySelectorAll(':scope > .meta-i')]; return items.every(i => i.querySelector(':scope > svg.i[aria-hidden="true"]')) && items.length === m.children.length ? items.map(i => i.textContent.trim()).join(' · ') : '(an item without its icon)'; }) : '';
      expect(grey ? shownGrey === grey && !/%|\d+\s*\/\s*10/.test(shownGrey) : !shownGrey, at(`card ${c.id}: ${grey ? 'one grey line under Claude’s pick, each part an icon and its words: “' + grey + '”' : 'no grey line without reversible or evidence'}`));
      if (c.evidence && typeof c.evidence === 'object') {
        // Evidence in one of three states, each a word and its own icon, never colour alone.
        const ev = await p.locator(`${sel(c)} .claude-meta .meta-i[data-ev]`).evaluate(m => ({ s: m.dataset.ev, icon: m.querySelector('svg.i use')?.getAttribute('href'), text: m.textContent.trim() })).catch(() => null);
        expect(!!ev && ev.s === c.evidence.state && ev.icon === { verified: '#i-shield', inferred: '#i-scan', unverified: '#i-dashed' }[ev.s] && ev.text.startsWith(EV[ev.s]), at(`card ${c.id}: its evidence says “${EV[c.evidence.state]}” in a word, with its own icon (${JSON.stringify(ev)})`));
      }
      const code = c.code || [];
      if (code.length) {
        const urls = code.filter(x => /^https:\/\//.test(x.url || '')).length, local = code.filter(x => x.local).length;
        const inside = `${sel(c)} details.more .code`;
        const got = await p.locator(`${inside} li`).count(), linked = await p.locator(`${inside} a[target="_blank"][rel~="noopener"]`).count();
        const marked = await p.locator(`${inside} .local`, { hasText: 'only on this computer' }).count();
        expect(got === code.length && linked === urls && marked === local, at(`card ${c.id}: ${code.length} code links, ${urls} open on the host in a new tab, ${local} only on this computer`));
        expect(await p.locator(`${sel(c)} details.more`).count() === 1 && !(await p.locator(`${sel(c)} details.more`).evaluate(d => d.open)) && /^Details/.test((await p.locator(`${sel(c)} details.more > summary`).textContent()).trim()),
          at(`card ${c.id}: its code links sit behind one closed Details`));
      } else expect(await p.locator(`${sel(c)} details.more`).count() === 0, at(`card ${c.id}: no Details without code links`));
    }
    // Claude's pick is never chosen for the reviewer, and nothing offers to accept every pick at once.
    const chosen = await p.locator('#view-review [aria-checked="true"], #view-review .tile[data-picked]').count();
    const acceptAll = await p.evaluate(() => [...document.querySelectorAll('button, a, [role="button"]')].filter(b => /\b(accept|approve)\b|all of claude|claude.s picks|pick for me/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || ''))).map(b => b.textContent.trim()));
    expect(!chosen && !acceptAll.length, at('nothing is picked for the reviewer, and nothing offers to accept Claude’s picks in one tap' + (chosen || acceptAll.length ? ' (' + chosen + ' chosen; ' + acceptAll.join(', ') + ')' : '')));
    if (name === 'phone-light') {
      // A first visit marks nothing as new, on Review or Work, and keeps everything it knows as seen on this device.
      const m0 = await p.locator('.new:visible').count();
      await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(300);
      const m1 = await p.locator('.new:visible').count();
      await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(500);
      const rec = await p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('supersteward.seen.')); return k ? JSON.parse(localStorage.getItem(k)) : null; });
      expect(!m0 && !m1 && !!rec && cards.every(c => c.key in rec.c) && WORK.every(x => x.id in rec.w), at('a first visit marks nothing as new, and keeps what it knows as seen on this device'));
    }
    if (textCard) {
      const font = await p.locator(`${sel(textCard)} .tile.text .txt`).first().evaluate(el => getComputedStyle(el).fontFamily);
      const words = await p.locator(`${sel(textCard)} .tile.text .txt`).allTextContents();
      expect(/serif/i.test(font) && !/sans-serif/i.test(font.split(',')[0]) && words.join('|') === textCard.options.map(o => o.text).join('|') && await p.locator(`${sel(textCard)} [data-act="open"]`).count() === 0,
        at('a text card shows each wording in the serif of Claude’s own words, with nothing to open full screen'));
    } else skipped.add('text card');
    // Cards answered on an earlier visit start folded to one row, with their answer; the others stay whole. A note
    // alone never answers a card that asks for a pick (R1): that card stays whole and offers to use the note.
    if (signedIn && SEEDED.length) {
      const answeredBefore = SEEDED.filter(c => !pickable(c));
      const rows = await Promise.all(answeredBefore.map(async c => ({ c, folded: await folded(p, c), text: await p.locator(`${sel(c)} .fold-a`).textContent(), btn: await p.locator(`${sel(c)} > .fold button`).evaluate(b => b.getAttribute('aria-expanded') === 'false' && !!document.getElementById(b.getAttribute('aria-controls'))) })));
      if (!rows.length) skipped.add('a card with nothing to pick, answered on an earlier visit');
      else expect(rows.every(r => r.folded && r.text === '“Saved on an earlier visit”' && r.btn), at('cards answered before start folded to one row with their answer (' + rows.map(r => r.c.id + ': ' + JSON.stringify(r.text)).join(', ') + ')'));
      if (shortCardForSeed) {
        const un = p.locator(`${sel(shortCardForSeed)} [data-act="use-note"]`);
        const r1 = { folded: await folded(p, shortCardForSeed), offer: await un.isVisible().catch(() => false), pressed: await un.getAttribute('aria-pressed').catch(() => null) };
        expect(!r1.folded && r1.offer && r1.pressed === 'false', at('R1: a note alone never answers a card that asks for a pick: it stays whole and offers “Use my note as the answer” (' + JSON.stringify(r1) + ')'));
      }
      expect(await p.locator('#view-review > .dec[data-folded]').count() === answeredBefore.length, at('unanswered cards stay whole'));
      expect((await p.locator('#view-review > .dec').evaluateAll(els => els.map(e => e.dataset.item))).join() === cards.map(c => c.key).join(), at('cards keep their order'));
    }
    const minH = touch ? 43.5 : 27.5;
    const small = await p.evaluate(h => [...document.querySelectorAll('#view-review button, #view-review summary, .tabs a, #view-review .code a, #send')].filter(b => b.offsetParent && b.getBoundingClientRect().height < h).map(b => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 30)), minH);
    expect(!small.length, at(`every control on Review is at least ${Math.ceil(minH)} px tall` + (small.length ? ': ' + small.slice(0, 5).join(', ') : '')));
    const tinyText = sc => p.evaluate(sc => { const bad = new Set(); for (const el of document.querySelectorAll(sc)) { if (!el.offsetParent || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue; if (parseFloat(getComputedStyle(el).fontSize) < 13) bad.add(el.tagName.toLowerCase() + '.' + el.className); } return [...bad]; }, sc);
    const tiny = await tinyText('body *');
    expect(!tiny.length, at('no text under 13 px' + (tiny.length ? ': ' + tiny.slice(0, 5).join(', ') : '')));
    const unnamed = await p.evaluate(() => [...document.querySelectorAll('button, input, select, textarea')].filter(b => b.offsetParent && !(b.getAttribute('aria-label') || b.textContent.trim() || b.labels?.length || b.getAttribute('placeholder'))).length);
    expect(!unnamed, at('every visible control has a name'));
    // Contrast of what is drawn: each colour as the page resolves it (light or dark), see-through ones laid over the page.
    const contrast = await p.evaluate(() => {
      const probe = document.createElement('i'); document.body.appendChild(probe);
      const rgba = v => { probe.style.color = v.startsWith('#') ? v : 'var(' + v + ')'; const m = (getComputedStyle(probe).color.match(/[\d.]+/g) || []).map(Number); return m.length === 3 ? [...m, 1] : m; };
      const over = (c, bg) => [0, 1, 2].map(i => c[i] * c[3] + bg[i] * (1 - c[3]));
      const lum = c => c.map(x => x / 255).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => { const A = lum(a), B = lum(b); return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05); };
      const page = over(rgba('--page'), [255, 255, 255]), ground = v => (v === '--page' ? page : over(rgba(v), page));
      const pairs = [['--ink', '--page', 7], ['--ink-2', '--page', 4.5], ['--ink-3', '--page', 4.5], ['--ink-2', '--raised', 4.5], ['--ink-3', '--raised', 4.5], ['--accent-ink', '--page', 4.5],
        ['--good', '--page', 4.5], ['--warn', '--page', 4.5], ['--bad', '--page', 4.5], ['--on-primary', '--primary', 4.5], ['#ffffff', '--brand', 4.5], ['#ffffff', '--brand-hover', 4.5], ['--accent', '--page', 3],
        ['--ink', '--pop', 7], ['--ink', '--fill-2', 7],
        // Meaning: each text colour on the page and on its own tint (chips), each mark (icons, glyphs) on the page; the
        // white inside a filled glyph or the check badge; Claude's mark; inline code; neutral chips; the suggestion.
        ['--good', '--good-tint', 4.5], ['--warn', '--warn-tint', 4.5], ['--bad', '--bad-tint', 4.5], ['--info', '--page', 4.5], ['--info', '--info-tint', 4.5],
        ['--merged', '--page', 4.5], ['--merged', '--merged-tint', 4.5], ['--accent-ink', '--sel-tint', 4.5], ['--page', '--accent-ink', 4.5], ['--ink-2', '--fill-2', 4.5], ['--ink-2', '--fill', 4.5], ['--ink', '--code-bg', 7],
        ['--good-mark', '--page', 3], ['--warn-mark', '--page', 3], ['--bad-mark', '--page', 3], ['--info-mark', '--page', 3], ['--merged-mark', '--page', 3], ['--neutral-mark', '--page', 3],
        ['--good-mark', '--good-tint', 3], ['--warn-mark', '--warn-tint', 3], ['--bad-mark', '--bad-tint', 3], ['--info-mark', '--info-tint', 3], ['--merged-mark', '--merged-tint', 3],
        ['--sel', '--page', 3], ['#ffffff', '--sel', 3], ['#ffffff', '--good-mark', 3], ['#ffffff', '--bad-mark', 3], ['--clay', '--page', 3], ['--page', '--ink', 3]]
        .map(([a, b, need]) => { const bg = ground(b); return [a, b, need, +ratio(over(rgba(a), bg), bg).toFixed(2)]; });
      probe.remove();
      return { dark: lum(page) < 0.1, pairs };
    });
    expect(contrast.dark === (colorScheme === 'dark'), at(`the page is ${colorScheme}`));
    const weak = contrast.pairs.filter(([, , need, r]) => r < need);
    expect(!weak.length, at('text and marks meet their contrast' + (weak.length ? ': ' + weak.map(([a, b, need, r]) => `${a} on ${b} ${r} < ${need}`).join('; ') : '')));
    // One family of icons and glyphs: each drawn from the page's own symbols, hidden from screen readers, and beside
    // words (or inside a control that has a name). The check badge on a picked tile repeats its Picked button.
    const icons = await p.evaluate(() => {
      const ids = new Set([...document.querySelectorAll('svg.sprite symbol')].map(x => x.id)), all = [...document.querySelectorAll('svg.i, svg.g')];
      const missing = [...new Set(all.map(x => x.querySelector('use')?.getAttribute('href') || '(no use)').filter(h => !ids.has(h.replace(/^#/, ''))))];
      const alone = [...new Set(all.filter(x => x.getClientRects().length && !x.closest('.tick') && !x.parentElement.textContent.trim() && !x.parentElement.closest('[aria-label]')).map(x => x.parentElement.className || x.parentElement.tagName))];
      return { n: all.length, missing, loud: all.filter(x => x.getAttribute('aria-hidden') !== 'true').length, alone, tabs: document.querySelectorAll('.tabs a > svg.i').length };
    });
    expect(icons.n >= 2 + cards.length && !icons.missing.length && !icons.loud && !icons.alone.length && icons.tabs === 2,
      at(`one icon family: ${icons.n} icons and glyphs, all from the page's symbols, hidden from screen readers and beside words, one on each tab` + (icons.missing.length || icons.loud || icons.alone.length ? ' (missing ' + icons.missing.join(' ') + '; not hidden ' + icons.loud + '; alone ' + icons.alone.join(' ') + ')' : '')));
    // A state has one glyph wherever it shows, and each state its own colour.
    const glyphs = await p.evaluate(() => {
      const shapes = {}, colours = {};
      for (const g of document.querySelectorAll('svg.g[data-s]')) { (shapes[g.dataset.s] ||= new Set()).add(g.querySelector('use').getAttribute('href')); if (g.getClientRects().length) colours[g.dataset.s] = getComputedStyle(g).color; }
      const probe = document.createElement('i'); document.body.appendChild(probe);
      const rgb = v => { probe.style.color = 'var(' + v + ')'; return getComputedStyle(probe).color; };
      const want = { waiting: rgb('--warn-mark'), stuck: rgb('--bad-mark'), working: rgb('--info-mark'), draft: rgb('--info-mark'), changed: rgb('--warn-mark'), sent: rgb('--merged-mark'), settled: rgb('--good-mark'), done: rgb('--good-mark'), open: rgb('--neutral-mark'), later: rgb('--neutral-mark'), none: rgb('--neutral-mark'), 'none-on': rgb('--sel'), 'later-on': rgb('--ink') };
      probe.remove();
      return { mixed: Object.entries(shapes).filter(([, v]) => v.size !== 1).map(([k]) => k), off: Object.entries(colours).filter(([k, c]) => want[k] && want[k] !== c).map(([k]) => k), seen: Object.keys(colours) };
    });
    expect(!glyphs.mixed.length && !glyphs.off.length && glyphs.seen.length > 0, at('each state has one glyph wherever it shows, in its own colour (' + glyphs.seen.join(', ') + ')' + (glyphs.mixed.length || glyphs.off.length ? ': mixed ' + glyphs.mixed.join(' ') + '; off colour ' + glyphs.off.join(' ') : '')));
    // At a glance: what is stuck and what is in progress, each with its state's glyph and colour, and where the decisions
    // stand once none waits (how many wait is Review's count, never a chip of its own).
    const glance = await p.evaluate(() => [...document.querySelectorAll('#summary li')].map(li => (li.querySelector('svg.g')?.dataset.s || li.querySelector('svg.i use')?.getAttribute('href') || '') + '|' + (li.dataset.tone || '') + '|' + li.textContent.trim()));
    const wantStuck = WORK.filter(x => x.status === 'stuck').length, wantMoving = WORK.filter(x => x.status === 'working' || x.status === 'review').length;
    expect(!glance.some(g => /^waiting\||decisions? needs? you/.test(g)) && (!glance.length || /^(done\|good\|(All |No decisions waiting)|open\|\|No decisions in this round|later\|\|\d+ (decisions? )?left for later|stuck\||working\||#i-gauge)/.test(glance[0])) && (!wantStuck || glance.some(g => g.startsWith('stuck|bad|' + wantStuck + ' stuck'))) && (!wantMoving || glance.some(g => g.startsWith('working|info|' + wantMoving + ' in progress'))),
      at('at a glance, each item has its glyph and colour, in words (' + glance.join(' / ') + ')'));
    // Clay is Claude's: only on Send and on Claude's mark.
    const clay = await p.evaluate(() => {
      const probe = document.createElement('i'); document.body.appendChild(probe);
      const set = new Set(['#d97757', '#ba5b3c', '#a64d32'].map(v => { probe.style.color = v; return getComputedStyle(probe).color; })); probe.remove();
      return [...document.querySelectorAll('body *')].filter(el => el.getClientRects().length).filter(el => { const cs = getComputedStyle(el); return set.has(cs.backgroundColor) || set.has(cs.borderTopColor) && parseFloat(cs.borderTopWidth) > 0 || (set.has(cs.color) && (el.closest('svg') || [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))); })
        .filter(el => !el.closest('#send') && !el.closest('svg.i')?.querySelector('use[href="#i-sparkle"]')).map(el => el.tagName.toLowerCase() + '.' + (el.getAttribute('class') || ''));
    });
    expect(!clay.length, at('clay shows only on Send and on Claude’s mark' + (clay.length ? ': ' + [...new Set(clay)].slice(0, 5).join(', ') : '')));
    // Claude's suggestion is its own quiet chip with Claude's mark (never the logo), not a control, and never picked.
    for (const c of cards.filter(c => c.pick && c.why)) {
      const sg = await p.locator(`${sel(c)} .claude .suggest`).evaluate(el => ({ text: el.textContent.trim(), mark: !!el.querySelector('svg.i use[href="#i-sparkle"]'), control: !!el.closest('button, a, [role="button"], [role="radio"], [role="checkbox"]') })).catch(() => null);
      const label = (c.choices.find(x => x.id === c.pick) || c.options.find(x => x.id === c.pick) || {}).label || c.pick;
      expect(!!sg && sg.mark && !sg.control && sg.text === 'Claude suggests ' + label, at(`card ${c.id}: Claude’s pick is a quiet chip, “Claude suggests ${label}”, with Claude’s mark, not a control`));
    }
    // Claude's words are Markdown: what was bold is bold, a list is a list, and no tag the words carried became one.
    for (const c of cards.filter(c => c.line)) {
      const bold = [...c.line.matchAll(/\*\*(?=\S)([^\n]*?\S)\*\*/g)].map(m => plainMd(m[1])), items = c.line.split('\n').filter(l => /^\s*([-*•]|\d{1,4}[.)])\s+\S/.test(l)).length;
      const got = await p.locator(`${sel(c)} .dec-body > .line`).evaluate(line => {
        // What I heard from you: its count chips aren't Claude's words, and each row stands for a list item whose topic was
        // bold, followed by its words as written (bold inside them included).
        const el = line.cloneNode(true); el.querySelectorAll('.h-sum').forEach(x => x.remove());
        el.querySelectorAll('ul.heard > li').forEach(li => { const t = li.querySelector('.h-t'), d = li.querySelector('.h-d'), n = document.createElement('li'); if (t) { const b = document.createElement('strong'); b.textContent = t.textContent; n.append(b); } if (d) n.append(' ', ...d.childNodes); li.replaceWith(n); });
        return ({ bold: [...el.querySelectorAll('strong')].map(b => b.textContent), items: el.querySelectorAll('li').length, tags: [...el.querySelectorAll('*')].map(x => x.tagName.toLowerCase()).filter(t => !['p', 'br', 'strong', 'em', 'code', 'a', 'ul', 'ol', 'li', 'blockquote'].includes(t)) }); }).catch(() => null);
      const stem = b => b.replace(/[.:]$/, '');
      expect(!!got && bold.every(b => got.bold.map(stem).includes(stem(b))) && got.items === items && !got.tags.length, at(`card ${c.id}: its line is Claude’s Markdown (${got ? got.bold.length + ' bold, ' + got.items + ' list items' : 'missing'})`));
    }
    await layout(p, at, 'review', touch);
    const broken = await brokenImages(p);
    expect(!broken.length, at('no broken pictures on Review' + (broken.length ? ': ' + broken.slice(0, 5).join(', ') : '')));
    await p.screenshot({ path: join(out, name + '.png') });
    await p.screenshot({ path: join(out, name + '-review-full.png'), fullPage: true });

    // ----- saved answers come back, and only this round's -----
    if (signedIn && noteCardForSeed) {
      expect(await p.inputValue(noteTa(noteCardForSeed)) === 'Saved on an earlier visit', at('an answer saved earlier is back in its card'));
      expect(!(await p.evaluate(() => document.body.innerText.includes('From an older round') || [...document.querySelectorAll('textarea')].some(t => t.value.includes('From an older round')))), at('answers from another round stay out'));
      const q = (await log(p)).queries.find(x => x.c === 'answers');
      if (which === 'bare') expect(q && !q.where.length, at('without where(), the page reads all answers and keeps this round’s'));
      else expect(q && q.where.some(([f, , v]) => f === 'round' && v === DATA.round.id), at('answers are read for this round only'));
    }

    // ----- picking: one, many, choices, wordings -----
    if (oneCard && signedIn) {
      const [o1, o2] = oneCard.options;
      await p.click(`${tileSel(oneCard, o1)} [data-act="pick"]`); await p.click(`${tileSel(oneCard, o2)} [data-act="pick"]`);
      const pickedNow = await p.locator(`${sel(oneCard)} .tile[data-picked]`).evaluateAll(ts => ts.map(t => t.dataset.opt));
      expect(pickedNow.length === 1 && pickedNow[0] === o2.id, at('a "one" card keeps only the last pick'));
      // Picked, it's plain to see: the accent ring round the option, a check badge on it, and its Pick button filled with a check.
      await p.waitForTimeout(250);
      const look = await p.locator(tileSel(oneCard, o2)).evaluate(t => { const probe = document.createElement('i'); probe.style.color = 'var(--sel)'; document.body.appendChild(probe); const sel = getComputedStyle(probe).color; probe.remove();
        const box = t.querySelector('.media, .txt'); return { ring: getComputedStyle(box).boxShadow.includes(sel), badge: getComputedStyle(t.querySelector('.tick')).opacity === '1', glyph: t.querySelector('[data-act="pick"] svg.g')?.dataset.s, other: [...t.parentElement.querySelectorAll('.tile:not([data-picked]) [data-act="pick"] svg.g')].map(g => g.dataset.s).join() }; });
      expect(look.ring && look.badge && look.glyph === 'picked' && look.other.split(',').every(x => x === 'pick'), at('a picked option has the accent ring, a check badge and a filled Pick; the others keep an empty ring (' + JSON.stringify(look) + ')'));
      if (signedIn) { await p.waitForTimeout(1000); const w = await lastWrite(p, 'answers', oneCard.key); expect(w && w.data.picks.join() === o2.id && w.data.round === DATA.round.id && w.data.card === oneCard.id, at('the pick saves as {round, card, picks}')); }
      // None of these: quiet, not a filled button; it stands in for the pick, saves, and Undo brings the pick back. The
      // card folded after its pick (the owner, round 8): its row opens it again.
      await openCard(p, oneCard);
      const none = p.locator(`${sel(oneCard)} [data-act="verdict"][data-v="none"]`);
      expect(await none.evaluate(b => getComputedStyle(b).backgroundColor === 'rgba(0, 0, 0, 0)' && !b.classList.contains('primary')), at('None of these is a quiet text action, not a filled button'));
      await none.click();
      expect(await none.getAttribute('aria-pressed') === 'true' && await p.locator(`${sel(oneCard)} .tile[data-picked]`).count() === 0 && await p.locator('#toast .toast-act').isVisible(),
        at('None of these takes the place of the pick, and the toast offers Undo'));
      // Pressed shows in a shape, not a fill alone: its glyph fills (a disc with the slash cut out); Decide later's stays.
      const vg = async () => (await p.locator(`${sel(oneCard)} [data-act="verdict"] svg.g`).evaluateAll(gs => gs.map(g => g.dataset.s + ':' + g.querySelector('use').getAttribute('href')))).join(' ');
      expect(await vg() === 'none-on:#g-none-on later:#g-later', at('a pressed None of these fills its glyph; Decide later keeps its own (' + await vg() + ')'));
      if (signedIn) {
        const wn = await writeWhen(p, 'answers', oneCard.key, x => x.data.verdict === 'none');
        expect(wn && wn.data.verdict === 'none' && !wn.data.picks.length, at('None of these saves in the answer record'));
        await p.click('#toast .toast-act');
        const wu = await writeWhen(p, 'answers', oneCard.key, x => !x.data.verdict && x.data.picks.join() === o2.id);
        expect(wu && !wu.data.verdict && wu.data.picks.join() === o2.id && await p.locator(`${sel(oneCard)} .tile[data-picked]`).count() === 1 && await vg() === 'none:#g-none later:#g-later', at('Undo brings the pick back, empties the glyph again, and saves it'));
        // Turned off again (pressed a second time), None of these or Decide later gives back the pick it cleared, also
        // after switching from one to the other.
        const later = p.locator(`${sel(oneCard)} [data-act="verdict"][data-v="later"]`);
        const picked = () => p.locator(`${sel(oneCard)} .tile[data-picked]`).evaluateAll(ts => ts.map(t => t.dataset.opt).join());
        await none.click(); await none.click(); const back1 = await picked();
        await later.click(); await none.click(); const mid = await picked(); await none.click(); const back2 = await picked();
        const wb = await writeWhen(p, 'answers', oneCard.key, x => !x.data.verdict && x.data.picks.join() === o2.id && x.data.rev > (wu ? wu.data.rev : 0));
        expect(back1 === o2.id && mid === '' && back2 === o2.id && wb && !wb.data.verdict && wb.data.picks.join() === o2.id,
          at('pressing None of these or Decide later again gives back the pick it cleared, and saves it (' + [back1, mid, back2].join(' / ') + ')'));
      }
    } else if (!oneCard) skipped.add('one-pick card');
    if (manyCard && signedIn) {
      const [o1, o2] = manyCard.options;
      await openCard(p, manyCard);
      await p.click(`${tileSel(manyCard, o1)} [data-act="pick"]`); await p.click(`${tileSel(manyCard, o2)} [data-act="pick"]`);
      expect(await p.locator(`${sel(manyCard)} .tile[data-picked]`).count() === 2, at('a "many" card keeps every pick'));
      const boxes = await p.locator(`${sel(manyCard)} [data-act="pick"] svg.g`).evaluateAll(gs => gs.map(g => g.dataset.s).join());
      expect(boxes.split(',').filter(x => x === 'box-on').length === 2 && boxes.split(',').every(x => x === 'box-on' || x === 'box'), at('a "many" card’s picks are boxes, filled with a check once picked (' + boxes + ')'));
    } else if (!manyCard) skipped.add('many-pick card');
    if (choiceCard && signedIn) {
      const ch = choiceCard.choices[1] || choiceCard.choices[0];
      await openCard(p, choiceCard);
      await p.click(`${sel(choiceCard)} [data-act="choose"][data-choice="${ch.id}"]`);
      expect(await p.locator(`${sel(choiceCard)} [data-act="choose"][aria-checked="true"]`).count() === 1, at('a choice lights up when picked'));
      await p.click(`${sel(choiceCard)} [data-act="choose"][data-choice="${ch.id}"]`);
      const cleared = await p.locator(`${sel(choiceCard)} [data-act="choose"][aria-checked="true"]`).count() === 0;
      await p.click(`${sel(choiceCard)} [data-act="choose"][data-choice="${ch.id}"]`);
      expect(cleared && await p.locator(`${sel(choiceCard)} [data-act="choose"][aria-checked="true"]`).count() === 1, at('tapping the chosen choice again clears it'));
    } else if (!choiceCard) skipped.add('card with choices');
    if (textCard && signedIn) {
      // The keyboard: Space or Enter picks, the other option is let go, and the chosen one pressed again is cleared. None
      // of these clears the pick and a pick clears None of these, each change in its state for a screen reader.
      const [t1, t2] = textCard.options, r1 = `${tileSel(textCard, t1)} [data-act="pick"]`, r2 = `${tileSel(textCard, t2)} [data-act="pick"]`;
      const nb = `${sel(textCard)} [data-act="verdict"][data-v="none"]`;
      const states = async () => [await p.getAttribute(r1, 'aria-checked'), await p.getAttribute(r2, 'aria-checked'), await p.getAttribute(nb, 'aria-pressed')].join();
      await openCard(p, textCard);
      // The arrow keys move between the radios without picking (Right and Down on, Left and Up back, round the ends; Home
      // and End), and the one Tab stop moves with them.
      const ids = textCard.options.map(o => o.id), last = ids[ids.length - 1];
      const where = () => p.evaluate(s => { const a = document.activeElement; return (a?.closest('.tile')?.dataset.opt || '') + ':' + [...document.querySelectorAll(s)].map(b => b.tabIndex).join(); }, `${sel(textCard)} [data-act="pick"]`);
      const stopAt = id => id + ':' + ids.map(x => (x === id ? 0 : -1)).join();
      await p.focus(r1); const w0 = await where();
      await p.keyboard.press('ArrowRight'); const w1 = await where();
      await p.keyboard.press('ArrowLeft'); const w2 = await where();
      await p.keyboard.press('ArrowUp'); const w3 = await where();
      await p.keyboard.press('Home'); const w4 = await where();
      await p.keyboard.press('End'); const w5 = await where();
      await p.keyboard.press('ArrowDown'); const w6 = await where();
      const moved = [w0, w1, w2, w3, w4, w5, w6].join(' '), wantMoved = [stopAt(ids[0]), stopAt(ids[1]), stopAt(ids[0]), stopAt(last), stopAt(ids[0]), stopAt(last), stopAt(ids[0])].join(' ');
      expect(moved === wantMoved && await states() === 'false,false,false', at('the arrow keys move between a radio group’s options without picking, the Tab stop with them (' + moved + ')'));
      const name1 = await p.getAttribute(r2, 'aria-label');
      await p.focus(r1); await p.keyboard.press('Space'); const k1 = await states();
      await p.focus(r2); await p.keyboard.press('Enter'); const k2 = await states();
      const name2 = await p.getAttribute(r2, 'aria-label');
      await p.keyboard.press('Space'); const k3 = await states();
      expect(k1 === 'true,false,false' && k2 === 'false,true,false' && k3 === 'false,false,false', at('Space and Enter pick, the other is let go, and the chosen one pressed again is cleared (' + [k1, k2, k3].join(' / ') + ')'));
      // Cleared, it says so: the radio keeps focus and its name, and only aria-checked changes.
      const cleared = await p.evaluate(s => { const a = document.activeElement; return a === document.querySelector(s) && a.getAttribute('aria-checked') === 'false' && a.tabIndex === 0 ? a.getAttribute('aria-label') : null; }, r2);
      expect(name1 === 'Pick ' + (t2.label || 'option 2') && name2 === name1 && cleared === name1, at('a radio is named by its option, never by its state, and keeps focus and name when cleared (' + JSON.stringify([name1, name2, cleared]) + ')'));
      await p.click(r1); await p.click(nb); const n1 = await states();
      await p.click(r2); const n2 = await states();
      expect(n1 === 'false,false,true' && n2 === 'false,true,false', at('None of these clears the pick and a pick clears None of these, each in its state (' + n1 + ' / ' + n2 + ')'));
      // The toast's Undo is for None of these only while it stands: after a pick it takes nothing back.
      await p.click('#toast .toast-act'); await p.waitForTimeout(100); const n3 = await states();
      await openCard(p, textCard); await p.click(r2); await p.waitForTimeout(100);     // a pick folds the card a moment later: its row opens it
      expect(n3 === 'false,true,false' && await states() === 'false,false,false', at('Undo after a later pick leaves the pick alone (' + n3 + ')'));
    }

    // ----- Improve, dictation, None of these and Decide later, then Send to Claude -----
    const raw = 'i like the second one but the timing feels slow can it be quicker';
    const said = 'make the card land a little softer please';
    const misheard = 'the dark one looks to grey', fixed = 'the dark one looks too grey';
    if (full && cards.length) {
      await fillNote(p, tidyCard, raw);
      const tidyBtn = p.locator(`${noteBox(tidyCard)} [data-act="tidy"]`);
      await tidyBtn.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
      if (expect(await tidyBtn.isVisible(), at('Improve shows once there is a note'))) {
        await tidyBtn.click();
        const useBtn = p.locator(`${noteBox(tidyCard)} [data-act="tidy-use"]:not([disabled])`);
        await useBtn.waitFor({ timeout: 4000 }).catch(() => {});
        // The rewrite as it reads: its words, leaving out any it removes and what only a screen reader hears.
        const reads = await p.locator(`${noteBox(tidyCard)} .tidy-text`).evaluate(t => { let s = ''; const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (!n.parentElement.closest('.vh, del')) s += n.textContent; return s.replace(/\s+/g, ' ').trim(); });
        expect(reads === 'Tidied: ' + raw, at('the rewrite shows under the field (' + JSON.stringify(reads) + ')'));
        await useBtn.click();
        expect(await p.inputValue(noteTa(tidyCard)) === 'Tidied: ' + raw, at('Use this puts the rewrite in the field'));
        const w = await writeWhen(p, 'answers', tidyCard.key, x => x.data.note === 'Tidied: ' + raw);
        // N1: the words on screen are the answer. The words a rewrite replaced stay on this device for Undo, never saved.
        expect(w && w.data.note === 'Tidied: ' + raw && !JSON.stringify(w.data).includes('"' + raw), at('N1: the improved note saves alone; the words it replaced are not saved'));
        expect(((await log(p)).samples[0] || '').includes('Invent nothing'), at('Improve sends the fixed instruction with the note'));
        const undo = p.locator(`${noteBox(tidyCard)} [data-act="tidy-undo"]`);
        if (expect(await undo.isVisible().catch(() => false), at('after Use this, “Undo rewrite” shows by the note'))) {
          await undo.click();
          const wu = await writeWhen(p, 'answers', tidyCard.key, x => x.data.note === raw);
          expect(await p.inputValue(noteTa(tidyCard)) === raw && wu && wu.data.note === raw, at('Undo rewrite puts the reviewer’s words back, and saves them'));
          await p.fill(noteTa(tidyCard), 'Tidied: ' + raw); await p.waitForTimeout(900);
        }
      }
      if (expect(await tidyBtn.isVisible(), at('Improve shows again on the improved note')) && name === 'phone-light') {
        // N7: a rewrite cut short is never offered as the note: it says so, with Try again.
        await p.evaluate(() => { window.__truncSample = true; });
        await p.click(`${noteBox(tidyCard)} [data-act="tidy"]`); await p.waitForTimeout(700);
        await p.evaluate(() => { window.__truncSample = false; });
        const short = { use: await p.locator(`${noteBox(tidyCard)} [data-act="tidy-use"]:not([disabled])`).count(), retry: await p.locator(`${noteBox(tidyCard)} [data-act="tidy-retry"]`).isVisible().catch(() => false) };
        expect(!short.use && short.retry, at('N7: a rewrite cut short is never offered as the note, and Try again shows (' + JSON.stringify(short) + ')'));
        if (short.retry) { await p.click(`${noteBox(tidyCard)} [data-act="tidy-retry"]`); await p.locator(`${noteBox(tidyCard)} [data-act="tidy-use"]:not([disabled])`).waitFor({ timeout: 4000 }).catch(() => {}); }
        const keep = p.locator(`${noteBox(tidyCard)} [data-act="tidy-keep"]`);
        if (await keep.isVisible().catch(() => false)) await keep.click();
        expect(await p.inputValue(noteTa(tidyCard)) === 'Tidied: ' + raw, at('closing the rewrite keeps the note as it was'));
      }
      // Dictation into a card's note, then improved: only the final words are kept (N1).
      if (!dictCard) skipped.add('second card for dictation');
      else {
        await openCard(p, dictCard);
        const dictBox = noteBox(dictCard);
        await p.click(`${dictBox} [data-act="mic"]`); await p.waitForTimeout(80);
        expect(await p.evaluate(t => window.__say(t), said), at('the microphone starts listening'));
        await p.waitForTimeout(100);
        await p.click(`${dictBox} [data-act="mic"]`); await p.waitForTimeout(80);
        expect(await p.inputValue(`${dictBox} textarea`) === said, at('a dictated phrase lands in the note'));
        await p.click(`${dictBox} [data-act="tidy"]`);
        await p.locator(`${dictBox} [data-act="tidy-use"]:not([disabled])`).click({ timeout: 4000 });
        const wd = await writeWhen(p, 'answers', dictCard.key, x => x.data.note === 'Tidied: ' + said);
        expect(wd && wd.data.note === 'Tidied: ' + said && !('spokenNote' in wd.data) && !('rawNote' in wd.data), at('N1: a dictated, improved note saves only its final words'));
        // Dictation into an option's note, corrected by typing: only the correction is kept.
        if (optCard) {
          const o = optCard.options[0], ts = tileSel(optCard, o);
          await openCard(p, optCard);
          await p.click(`${ts} [data-act="note-toggle"]`);
          await p.click(`${ts} .note [data-act="mic"]`); await p.waitForTimeout(80);
          await p.evaluate(t => window.__say(t), misheard); await p.waitForTimeout(80);
          await p.click(`${ts} .note [data-act="mic"]`); await p.waitForTimeout(80);
          await p.fill(`${ts} .note textarea`, fixed);
          const wo = await writeWhen(p, 'answers', optCard.key, x => x.data.notes?.[o.id] === fixed);
          expect(wo && wo.data.notes?.[o.id] === fixed && !JSON.stringify(wo.data).includes(misheard), at('N1: an option note corrected by typing saves only the correction'));
        } else skipped.add('option note dictation');
      }
      const spare = cards.find(c => ![tidyCard, dictCard, optCard, noneCard, choiceCard, textCard].includes(c));
      if (spare) {
        // Words typed while Improve is working drop its rewrite, which was of other words; the new words stay.
        const box = noteBox(spare);
        await p.evaluate(() => { window.__slowSample = true; });
        await fillNote(p, spare, 'please make the second film calmer and slower');
        await p.click(`${box} [data-act="tidy"]`); await p.waitForTimeout(120);
        await p.locator(`${box} textarea`).press('End'); await p.keyboard.type(' and keep the colours');
        await p.waitForTimeout(800);
        await p.evaluate(() => { window.__slowSample = false; });
        expect(await p.locator(`${box} .tidy`).isHidden() && (await p.inputValue(`${box} textarea`)).endsWith('and keep the colours'), at('typing while Improve works drops the stale rewrite and keeps the new words'));
        if (pickable(spare)) {
          await p.click(`${sel(spare)} [data-act="verdict"][data-v="none"]`);
          const ws = await writeWhen(p, 'answers', spare.key, x => x.data.verdict === 'none');
          expect(ws && ws.data.verdict === 'none', at('None of these on a card with choices saves'));
        }
      } else skipped.add('spare card for a stale rewrite');
      // Decide later on its own isn't an answer for Send's count; it goes along with the next answers sent.
      let laterCard = null, whatLines = null;
      if (textCard) {
        laterCard = textCard;
        const before = await sendCount(p);
        await openCard(p, textCard);
        await p.click(`${sel(textCard)} [data-act="verdict"][data-v="later"]`);
        const wl = await writeWhen(p, 'answers', textCard.key, x => x.data.verdict === 'later');
        expect(wl && wl.data.verdict === 'later' && await sendCount(p) === before, at('Decide later saves, and isn’t counted as an answer to send (' + before + ' before and after)'));
      }
      // S10: “What goes”, a quiet list by the bar, names each card that will go and its answer, before Send.
      const whatBtn = p.locator('#what');
      if (expect(await whatBtn.isVisible().catch(() => false), at('S10: “What goes” shows by Send when there is something to send'))) {
        await whatBtn.click(); await p.waitForTimeout(150);
        whatLines = await p.$$eval('#whatgoes li', lis => lis.map(li => [li.querySelector('a').getAttribute('href').replace('#item-', ''), [...li.querySelectorAll('span')].map(s => s.textContent)]));
        const listed = whatLines.map(([k]) => k), goes = [tidyCard, oneCard, laterCard].filter(Boolean);
        expect(await p.locator('#whatgoes').isVisible() && all(goes, c => listed.includes(c.key)) && all(whatLines, ([, L]) => L.length > 0),
          at('S10: What goes lists each card that will go, with its answer (' + listed.length + ' listed)'));
        // It comes after its button, so Tab reaches it before Send; Escape closes it and gives focus back.
        const order = await p.evaluate(() => { const w = document.getElementById('what'), r = document.getElementById('whatgoes'), s = document.getElementById('send'); return !!(w.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING) && !!(r.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING); });
        await p.keyboard.press('Escape'); await p.waitForTimeout(100);
        expect(order && await p.locator('#whatgoes').isHidden() && await p.evaluate(() => document.activeElement && document.activeElement.id === 'what'), at('What goes comes after its button and before Send; Escape closes it and focus goes back to its button'));
      }
      await p.locator(SEND).click({ timeout: 3000 });
      await p.waitForTimeout(700);
      const L = await log(p), sent = L.sent[0] || '';
      expect(L.sent.length === 1 && bytes(sent) <= 4096, at('Send to Claude posts one comment under 4 KiB'));
      // N1: the message holds the words on screen, never the words they replaced, a transcript or a misheard word.
      expect(sent.includes('[' + DATA.round.id + ']') && sent.includes('“Tidied: ' + raw + '”') && !sent.includes('“' + raw) && !/in your words|dictated/.test(sent), at('N1: the message has the improved note alone, not the words it replaced'));
      if (dictCard) expect(sent.includes('“Tidied: ' + said + '”') && !sent.includes('“' + said), at('N1: a dictated, improved note sends only its final words'));
      if (optCard) expect(sent.includes('“' + fixed + '”') && !sent.includes(misheard), at('N1: a corrected transcript sends only the correction'));
      if (oneCard) expect(sent.includes('[' + oneCard.id + ']\n  Picked: “' + oneCard.options[1].label + '”'), at('the message names the pick by its label'));
      if (spare && pickable(spare)) expect(sent.includes('[' + spare.id + ']\n  None of these'), at('the message says None of these'));
      if (laterCard) expect(sent.includes('[' + laterCard.id + ']\n  Decide later'), at('a card left for later goes along as Decide later'));
      // S1: one send is one record in the db, named in the message, holding per card exactly what went.
      const sub = (/, send ([a-z0-9]+)/.exec(sent) || [])[1];
      const view = await sendView(p, sub), rec = view && view.rec;
      const inMsg = Object.keys(blocksOf(sent));
      const drafts = await p.evaluate(ks => Object.fromEntries(ks.map(k => [k, window.__doc('answers', k)])), cards.map(c => c.key));
      const okCard = cid => { const e = entOf(rec, cid), c = cards.find(x => x.id === cid), d = c && drafts[c.key]; return !!e && !!d && e.rev === (d.rev || 0) && e.hash === answerHashN(d) && e.hash === answerHashN({ ...e.state, seen: { sig: e.sig } }) && e.card && e.card.title === c.title && (e.card.work || '') === (c.work || '')
        && JSON.stringify(e.card.options.map(o => o.label)) === JSON.stringify(c.options.map(o => o.label || '')) && JSON.stringify(e.card.choices.map(o => o.label)) === JSON.stringify(c.choices.map(o => o.label || '')) && !!d.seen && e.sig === d.seen.sig && e.card.sig === e.sig; };
      const why1 = !rec ? 'no record' : [rec.kind === 'send' && rec.v === 3 ? '' : 'kind/v ' + rec.kind + '/' + rec.v, view.complete && view.total === 1 ? '' : 'parts ' + view.done + '/' + view.total, JSON.stringify(view.threads) === '["t1"]' ? '' : 'thread ' + view.threads.join(),
        ...inMsg.map(cid => (wentIn(view, cid) && okCard(cid) ? '' : cid + ': ' + JSON.stringify((e => e && { rev: e.rev, hash: e.hash, sig: e.sig })(entOf(rec, cid))) + ' vs ' + JSON.stringify((d => d && { rev: d.rev, hash: d.hash, sig: d.seen && d.seen.sig })(drafts[(cards.find(x => x.id === cid) || {}).key])))),
        Object.keys(view.entries).length === inMsg.length ? '' : 'cards ' + Object.keys(view.entries).length + ' vs ' + inMsg.length, !oneCard || (entOf(rec, oneCard.id) || { state: { picks: [] } }).state.picks.join() === oneCard.options[1].id ? '' : 'pick'].filter(Boolean).join('; ');
      expect(!why1 && inMsg.length > 0,
        at('S1: Send makes one submission record, named in the message, holding for every card in it the revision and hash saved, the answer, and the card as shown (' + (sub || 'no id') + ', ' + inMsg.length + ' cards' + (why1 ? ': ' + why1 : '') + ')'));
      // S10: What goes showed exactly the lines the message carries, card by card.
      if (whatLines) { const B = blocksOf(sent); expect(all(whatLines, ([k, L]) => { const c = cards.find(x => x.key === k); return !!c && JSON.stringify(B[c.id]) === JSON.stringify(L); }) && whatLines.length === inMsg.length, at('S10: What goes showed each card with exactly the lines the message carried for it (' + whatLines.length + ' cards)')); }
      // S7, C5: Sent means posted to Comments, at its time; the page never says Claude has the answers.
      const after = await barText(p);
      expect(await sendOff(p) && /^Sent to Claude \d{1,2}:\d\d(?:\s[AP]M)?\.$/.test(after) && !/Claude has your answers|has been sent/.test(await p.evaluate(() => document.body.innerText)), at('S7: after sending, the bar says “Sent” and its time, and never that Claude has the answers (' + after + ')'));
      // Long answers: split into parts of at most 4 KiB, the first sent to Claude, the rest as replies in its thread.
      // Enough words across the cards (or inside the one card) to need more than one comment; a C1 control in them.
      const longCards = cards.slice(0, 3), words = Math.ceil(520 / longCards.length);
      const long = i => `Long note ${i}:\u0085 ` + Array.from({ length: words }, (_, k) => `word${i}x${k}`).join(' ') + ` END${i}`;
      for (const [i, c] of longCards.entries()) await fillNote(p, c, long(i));
      await p.waitForTimeout(1100);
      await p.locator(SEND).click({ timeout: 3000 });
      await p.waitForTimeout(700);
      const L2 = await log(p), parts = [L2.sent[1] || '', ...L2.replies.map(r => r.text)];
      expect(L2.sent.length === 2 && L2.replies.length >= 1 && L2.replies.every(r => r.threadId === 't2'), at('long answers go as one comment to Claude plus replies in its thread'));
      expect(parts.every(t => bytes(t) <= 4096) && parts.every((t, i) => t.includes(`part ${i + 1} of ${parts.length}`)), at(`every part is under 4 KiB and numbered (${parts.length} parts)`));
      expect(longCards.every((c, i) => parts.join('\n').includes(`END${i}`)) && /follows? in this thread/.test(parts[0]), at('no words are lost across the parts, and the first says more follow'));
      expect(!parts.join('').match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/), at('no control characters in what is sent, C1 included'));
      if (name === 'phone-light') {
        // A word typed while Send is on its way isn't marked sent: it waits for the next Send.
        const tc = noneCard || tidyCard, box = noteTa(tc);
        await fillNote(p, tc, 'First thought'); await p.waitForTimeout(900);
        await p.evaluate(() => { window.__slowSend = true; });
        await p.locator(SEND).click({ timeout: 3000 });
        await p.waitForTimeout(150);
        await p.fill(box, 'First thought, and a second one'); await p.waitForTimeout(100);
        expect(await sendOff(p) && /^(Sending|Checking)/.test(await barText(p)), at('Send stays off while a send is on its way, and the bar says so'));
        await p.waitForTimeout(1200);
        await p.evaluate(() => { window.__slowSend = false; });
        const L3 = await log(p), sent3 = L3.sent[L3.sent.length - 1] || '';
        expect(sent3.includes('First thought') && !sent3.includes('second one') && /1 (updated )?answer/.test(await barText(p)) && !(await sendOff(p)),
          at('words typed while sending stay waiting for the next Send'));
        // S4: a send cut short says so in the bar, beside Send the rest, until the rest goes; never a toast alone, and
        // nothing says sent while a part remains.
        await p.evaluate(() => { window.__failReply = 'rate_limited'; });     // Comments says no: nothing of part 2 posted
        for (const [i, c] of longCards.entries()) await fillNote(p, c, long(i + 10));
        await p.waitForTimeout(1100);
        await p.locator(SEND).click({ timeout: 3000 });
        await p.waitForTimeout(1500);
        const cutBar = await barText(p), cutLabel = await sendLabel(p);
        await p.waitForTimeout(5500);
        const cutStays = (await barText(p)) === cutBar;
        await p.evaluate(() => { window.__failReply = false; });
        const L4 = await log(p), part1 = L4.sent[L4.sent.length - 1] || '';
        const sub4 = (/, send ([a-z0-9]+)/.exec(part1) || [])[1];
        const rec4 = await sendView(p, sub4);
        const inPart1 = c => part1.includes('[' + c.id + ']') && part1.includes(`END${longCards.indexOf(c) + 10}`);     // its whole answer went
        expect(/^1 of \d parts sent\./.test(cutBar) && cutLabel === 'Send the rest' && cutStays && !(await sendOff(p)),
          at('S4: a send cut short says how many parts went and offers Send the rest, in the bar, until it is done (' + JSON.stringify([cutBar, cutLabel]) + ')'));
        expect(!!rec4 && !rec4.complete && rec4.done === 1 && all(longCards, c => !!entOf(rec4.rec, c.id) && wentIn(rec4, c.id) === inPart1(c)) && longCards.some(c => !inPart1(c)),
          at('a part that fails leaves exactly its cards unsent in the send’s record (' + longCards.map(c => c.id + (wentIn(rec4, c.id) ? ' sent' : ' waiting')).join(', ') + ')'));
        const thread = 't' + L4.sent.length, sentBefore = L4.sent.length, repliesBefore = L4.replies.length;
        await p.locator(SEND).click({ timeout: 3000 });
        await p.waitForTimeout(3000);
        const L5 = await log(p), more = L5.replies.slice(repliesBefore);
        const rec5 = await sendView(p, sub4);
        const b5 = await barText(p);
        expect(L5.sent.length === sentBefore && all(more, r => r.threadId === thread && r.text.includes(', send ' + sub4)) && !!rec5 && rec5.complete && all(longCards, c => wentIn(rec5, c.id)) && /^Sent to Claude \d{1,2}:\d\d(?:\s[AP]M)?\./.test(b5),
          at('N16: Send the rest carries on in the same thread, as the same send, and then says Sent and its time (' + JSON.stringify([L5.sent.length - sentBefore, more.map(r => r.threadId + (r.text.includes(', send ' + sub4) ? '' : ' other send')), rec5 && rec5.done, rec5 && rec5.total, b5]) + ')'));
        // A message that fails to build never leaves Send stuck on "Sending…".
        await fillNote(p, tc, 'One more thought'); await p.waitForTimeout(1000);
        await p.evaluate(() => { window.__encode = TextEncoder.prototype.encode; TextEncoder.prototype.encode = function () { throw new Error('the build broke'); }; });
        await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(400);
        await p.evaluate(() => { TextEncoder.prototype.encode = window.__encode; });
        expect(!(await sendOff(p)) && (await sendLabel(p)) === 'Send to Claude' && /didn’t send/.test(await barText(p)), at('a send that fails to build says so in the bar and leaves Send ready to try again (' + await barText(p) + ')'));
        await p.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(600);

        // ----- two tabs, or two devices: each save joins what is saved, so neither tab's answers are lost -----
        if (textCard) {
          const [a1, a2] = textCard.options, key = textCard.key;
          const other = async change => { await p.evaluate(([k, ch]) => { const d = window.__doc('answers', k); window.__write('answers', k, { ...d, ...ch, updatedAt: Date.now(), rev: (d.rev || 0) + 1 }); }, [key, change]); };
          await openCard(p, textCard);
          await p.click(`${tileSel(textCard, a1)} [data-act="pick"]`); await p.waitForTimeout(1100);
          await other({ note: 'From the other tab' });
          await openCard(p, textCard); await p.click(`${tileSel(textCard, a2)} [data-act="pick"]`); await p.waitForTimeout(1100);     // the pick folded it: its row opens it
          let w = await lastWrite(p, 'answers', key);
          expect(w && w.data.picks.join() === a2.id && w.data.note === 'From the other tab' && await p.inputValue(noteTa(textCard)) === 'From the other tab',
            at('a pick made here keeps a note another tab saved, and the note shows here (' + JSON.stringify(w && { picks: w.data.picks, note: w.data.note }) + ')'));
          await other({ note: 'From the other tab, and more' });
          await openCard(p, textCard); await p.locator(noteTa(textCard)).evaluate(t => { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); await p.keyboard.type(' plus mine'); await p.waitForTimeout(1100);
          w = await lastWrite(p, 'answers', key);
          const cfShown = await p.locator(`${sel(textCard)} .conflict`).isVisible().catch(() => false), cfText = await p.locator(`${sel(textCard)} .conflict`).textContent().catch(() => '');
          const barH = await barText(p), held = /two different answers/.test(barH) && !(await p.evaluate(() => document.getElementById('whatgoes').textContent)).includes('plus mine');
          expect(w && w.data.note === 'From the other tab plus mine' && w.data.conflict && w.data.conflict.note === 'From the other tab, and more' && await p.inputValue(noteTa(textCard)) === 'From the other tab plus mine' && cfShown && cfText.includes('and more') && cfText.includes('plus mine') && held,
            at('a note two tabs changed differently keeps both: the words typed here stay in place, the other waits beside them, each named by its words, and Send waits for a choice (' + JSON.stringify(w && [w.data.note, w.data.conflict, { cfShown, held, bar: barH }]) + ')'));
          await p.click(`${sel(textCard)} .conflict [data-side="both"]`).catch(() => {}); await p.waitForTimeout(1100);
          w = await lastWrite(p, 'answers', key);
          expect(w && w.data.note === 'From the other tab plus mine\nFrom the other tab, and more' && !w.data.conflict && await p.locator(`${sel(textCard)} .conflict`).isHidden(), at('Keep both keeps both sets of words, each once (' + JSON.stringify(w && w.data.note) + ')'));
          await other({ picks: [a1.id] });
          await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(400);
          expect(await p.locator(`${tileSel(textCard, a1)}[data-picked]`).count() === 1, at('coming back to the page shows what another tab picked, without a reload'));
          await other({ picks: [a2.id] });
          // S3: Send takes what the reviewer sees, then checks; a card another tab changed stops it until they've looked.
          const sentB = (await log(p)).sent.length;
          await p.locator(SEND).click({ timeout: 3000 }).catch(() => {});
          await p.waitForTimeout(700);
          const stopBar = await barText(p), stopped = (await log(p)).sent.length === sentB;
          expect(stopped && /changed on another device/i.test(stopBar) && !(await folded(p, textCard)) && await p.locator(`${sel(textCard)} .elsewhere`).isVisible().catch(() => false) && await p.locator(`${tileSel(textCard, a2)}[data-picked]`).count() === 1,
            at('S3: a card another tab changed after Send was pressed stops the send, opens, and shows the change (' + stopBar + ')'));
          await p.locator(SEND).click({ timeout: 3000 }).catch(() => {});
          await p.waitForTimeout(700);
          const Ls = await log(p), last = Ls.sent[Ls.sent.length - 1] || '';
          expect(Ls.sent.length === sentB + 1 && last.includes('[' + textCard.id + ']\n  Picked: “' + a2.label + '”'), at('once the reviewer has seen it, Send sends what the other tab saved'));
          // A stale copy of the card (older than what this page saved) is never taken for a newer answer.
          await p.waitForTimeout(600);
          const now = await p.evaluate(k => window.__doc('answers', k), key);
          await p.evaluate(([k, d, older]) => { window.__staleQuery = { id: k, data: { ...d, picks: [older], updatedAt: d.updatedAt - 60000, rev: (d.rev || 0) - 1 } }; document.dispatchEvent(new Event('visibilitychange')); }, [key, now, a1.id]);
          await p.waitForTimeout(500);
          expect(await p.locator(`${tileSel(textCard, a2)}[data-picked]`).count() === 1 && await p.locator(`${tileSel(textCard, a1)}[data-picked]`).count() === 0,
            at('a stale copy of a card read back doesn’t undo the newer answer here'));
          // An answer taken back in another tab opens its folded card again here.
          if (shortCardForSeed) {
            const wasFolded = await folded(p, shortCardForSeed);
            await p.evaluate(k => { const d = window.__doc('answers', k); window.__write('answers', k, { ...d, picks: [], verdict: undefined, note: '', notes: {}, updatedAt: Date.now(), rev: (d.rev || 0) + 1 }); }, shortCardForSeed.key);
            await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(500);
            expect(!(await folded(p, shortCardForSeed)) && await p.inputValue(noteTa(shortCardForSeed)) === '', at('a card whose answer was taken back elsewhere ' + (wasFolded ? 'opens again, empty' : 'shows empty')));
          }
          // A read that never answers doesn't hold Send up: what the page holds goes.
          await fillNote(p, textCard, 'Sent while the db is slow'); await p.waitForTimeout(1100);
          const sentBefore = (await log(p)).sent.length;
          await p.evaluate(() => { window.__hangQuery = true; });
          await p.locator(SEND).click({ timeout: 3000 }).catch(() => {});
          await p.waitForTimeout(9000);                                       // the page gives a db read 8 s
          const Lh = await log(p), bh = await barText(p);
          expect(Lh.sent.length === sentBefore && /Couldn’t check for changes from other devices, so nothing was sent/.test(bh) && (await p.locator('#send').textContent()).trim() === 'Send to Claude' && !(await sendOff(p)),
            at('a read before sending that never answers stops the send: nothing posts, the bar says why, and Send is ready again (' + bh + ')'));
          await p.evaluate(() => { window.__hangQuery = false; });
          await p.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(900);
          const Lh2 = await log(p);
          expect(Lh2.sent.length === sentBefore + 1 && (Lh2.sent[Lh2.sent.length - 1] || '').includes('Sent while the db is slow'), at('once the db answers, Send sends'));
        } else skipped.add('text card for two tabs');
        if (manyCard) {
          await openCard(p, manyCard);
          const key = manyCard.key, [m1, m2, m3] = manyCard.options;
          if (m3) {
            const d0 = await p.evaluate(k => window.__doc('answers', k), key);
            await p.evaluate(([k, d, add]) => window.__write('answers', k, { ...d, picks: [...d.picks, add], updatedAt: Date.now() }), [key, d0, m3.id]);
            await p.click(`${tileSel(manyCard, m2)} [data-act="pick"]`);
            const w = await writeWhen(p, 'answers', key, x => x.data.picks.includes(m3.id) && !x.data.picks.includes(m2.id));
            expect(w && w.data.picks.includes(m1.id) && w.data.picks.includes(m3.id) && !w.data.picks.includes(m2.id), at('on a "many" card, a pick another tab added and one taken back here both hold (' + JSON.stringify(w && w.data.picks) + ')'));
          }
        }

        // ----- folding: a card left behind folds, out of sight; never one being written, dictated or improved -----
        // From a fresh load (the stand-in's db starts again from its seed): the first card answered, then a pick in a
        // card well below it.
        const far = [...cards].reverse().find(c => c !== oneCard && pickable(c) && !SEEDED.includes(c));
        if (oneCard && far) {
          await p.reload(); await p.waitForTimeout(900);
          const farTarget = p.locator(far.choices.length ? `${sel(far)} [data-act="choose"]` : `${tileSel(far, far.options[0])} [data-act="pick"]`).first();
          const goFar = async () => { await openCard(p, far); await p.locator(`${sel(far)} .dec-body h2`).click(); await p.waitForTimeout(150); };
          // A pick, then None of these, then working further down: the card folds. Undo takes None of these back and
          // gives the pick back, and the card opens again to show it; a folded row is never left blank.
          const o2 = oneCard.options[1];
          await p.click(`${tileSel(oneCard, o2)} [data-act="pick"]`);
          await p.click(`${sel(oneCard)} [data-act="verdict"][data-v="none"]`); await p.waitForTimeout(100);
          await goFar();
          const foldedThen = await folded(p, oneCard);
          await p.click('#toast .toast-act'); await p.waitForTimeout(200);
          const blankRows = await p.locator('#view-review > .dec[data-folded] .fold-a').evaluateAll(as => as.filter(a => !a.textContent.trim()).length);
          const back = await p.locator(`${sel(oneCard)} .tile[data-picked]`).evaluateAll(ts => ts.map(t => t.dataset.opt).join());
          expect(foldedThen && !(await folded(p, oneCard)) && !blankRows && back === o2.id && await p.locator(`${sel(oneCard)} [data-act="verdict"][data-v="none"]`).getAttribute('aria-pressed') === 'false',
            at('Undo after the card folded opens it again with the pick given back, and no folded row is blank (' + back + ')'));
          await p.waitForTimeout(800);
          await p.click(`${tileSel(oneCard, oneCard.options[0])} [data-act="pick"]`); await p.waitForTimeout(200);
          await farTarget.scrollIntoViewIfNeeded();
          const top0 = await farTarget.evaluate(el => el.getBoundingClientRect().top);
          await farTarget.click(); await p.waitForTimeout(150);
          const top1 = await farTarget.evaluate(el => el.getBoundingClientRect().top);
          expect(await folded(p, oneCard) && Math.abs(top1 - top0) < 2, at('an answered card folds once the reviewer works further down, without moving what they’re looking at (' + Math.round(top1 - top0) + ' px)'));
          await openCard(p, oneCard);
          expect(!(await folded(p, oneCard)) && await p.locator(`${sel(oneCard)} .dec-body h2`).evaluate(h => h === document.activeElement), at('tapping the row opens the card, with focus on its title'));
          // Dictating into it: it stays open, and the words keep coming.
          await p.click(`${noteBox(oneCard)} [data-act="mic"]`); await p.waitForTimeout(80);
          await goFar();
          await p.evaluate(() => window.__say('still listening here'));
          expect(!(await folded(p, oneCard)) && (await p.inputValue(noteTa(oneCard))).endsWith('still listening here'), at('a card being dictated into doesn’t fold, and keeps its words'));
          await p.click(`${noteBox(oneCard)} [data-act="mic"]`); await p.waitForTimeout(80);
          // An open Improve panel keeps the card open.
          await p.click(`${noteBox(oneCard)} [data-act="tidy"]`);
          await p.locator(`${noteBox(oneCard)} [data-act="tidy-use"]:not([disabled])`).waitFor({ timeout: 4000 }).catch(() => {});
          await goFar();
          expect(!(await folded(p, oneCard)) && await p.locator(`${noteBox(oneCard)} .tidy`).isVisible(), at('a card with an open Improve panel doesn’t fold, and the panel stays'));
          await p.click(`${noteBox(oneCard)} [data-act="tidy-keep"]`);
          // Left behind once more it folds; the keyboard opens the row with Enter.
          await goFar();
          if (expect(await folded(p, oneCard), at('once the panel is closed, the card left behind folds'))) {
            await p.locator(`${sel(oneCard)} > .fold button`).focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
            expect(!(await folded(p, oneCard)) && await p.locator(`${sel(oneCard)} .dec-body h2`).evaluate(h => h === document.activeElement), at('Enter on a folded row opens the card'));
          }
        } else skipped.add('two cards for folding');

        // ----- Details remembered on this device, for Review and for Work apart: opened once, open after a reload -----
        const withCode = cards.find(c => (c.code || []).length), workDetails = '#view-work .w:not([data-folded]) > details.more';
        const toWork = async () => { await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(250); };
        const toReview = async () => { await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(250); };
        if (withCode) {
          await openCard(p, withCode);
          await p.click(`${sel(withCode)} details.more > summary`); await p.waitForTimeout(100);
          await p.reload(); await p.waitForTimeout(900);
          await openCard(p, withCode);
          expect(await p.locator(`${sel(withCode)} details.more`).evaluate(d => d.open), at('a Details opened once starts open after a reload, on this device'));
          if (activeWork.length) {
            await toWork();
            const workClosed = await p.locator(workDetails).evaluateAll(ds => ds.length > 0 && ds.every(d => !d.open));
            await p.locator(workDetails).first().locator(':scope > summary').click(); await p.waitForTimeout(100);
            await toReview();
            await p.click(`${sel(withCode)} details.more > summary`); await p.waitForTimeout(100);     // Review's closed again
            await p.reload(); await p.waitForTimeout(900);
            const reviewOpen = await p.locator(`${sel(withCode)} details.more`).evaluate(d => d.open);
            await toWork();
            const workOpen = await p.locator(workDetails).evaluateAll(ds => ds.length > 0 && ds.every(d => d.open));
            expect(workClosed && !reviewOpen && workOpen, at('Review and Work remember Details apart: opening one tab’s leaves the other’s as it was'));
            await p.locator(workDetails).first().locator(':scope > summary').click(); await p.waitForTimeout(100);
            await toReview();
          } else {
            await p.click(`${sel(withCode)} details.more > summary`); await p.waitForTimeout(100);
          }
          await p.reload(); await p.waitForTimeout(900);
          expect(!(await p.locator(`${sel(withCode)} details.more`).evaluate(d => d.open)) && (!activeWork.length || await (async () => { await toWork(); const r = await p.locator(workDetails).evaluateAll(ds => ds.every(d => !d.open)); await toReview(); return r; })()),
            at('and closed again once closed'));
        }

        // ----- where an answer stands, on its folded row: Draft, Sent at its time, Claude replied only from Claude's record -----
        if (SEEDED.length) {
          await p.waitForTimeout(3500);        // what was saved last is checked, so this device keeps none of it for the next visit
          await p.evaluate(() => scrollTo(0, 0)); await p.reload(); await p.waitForTimeout(900);     // the stand-in's db starts again from its seed: drafts, not sent
          // R1: the short card's note answers it only once the reviewer says so.
          if (shortCardForSeed) { await openCard(p, shortCardForSeed); await p.click(`${sel(shortCardForSeed)} [data-act="use-note"]`).catch(() => {}); await p.waitForTimeout(900); }
          const st = c => p.evaluate(s => document.querySelector(s)?.textContent ?? '(none)', `${sel(c)} .fold-s`);
          const all = async () => (await Promise.all(SEEDED.map(st))).join(', ');
          // Each card's glyph, on its folded row and beside its title: the same one, the state's own.
          const gs = c => p.evaluate(s => [...new Set([...document.querySelectorAll(s + ' > .fold button > .g, ' + s + ' > .dec-body > h2.title > .g')].map(g => g.dataset.s))].join('/') || '(none)', sel(c));
          const glyphsNow = async () => (await Promise.all(SEEDED.map(gs))).join(', ');
          const s0 = await all(), g0 = await glyphsNow();
          // A card left for later goes along with the send; Claude doesn't act on it, so it never says Claude replied.
          const laterOne = cards.find(c => pickable(c) && !SEEDED.includes(c));
          if (laterOne) { await openCard(p, laterOne); await p.click(`${sel(laterOne)} [data-act="verdict"][data-v="later"]`); await p.waitForTimeout(900); }
          await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(800);
          const Lst = await log(p), msg = Lst.sent[Lst.sent.length - 1] || '', subS = (/, send ([a-z0-9]+)/.exec(msg) || [])[1];
          const recS = subS ? await p.evaluate(id => window.__doc('answers', id), DATA.round.id + '--send.' + subS) : null;
          const sentAt = (recS && recS.at) || 0;
          if (shortCardForSeed) expect(msg.includes('[' + shortCardForSeed.id + ']\n  Answered in a note: “ok”'), at('R1: a note the reviewer chose as the answer goes as “Answered in a note”'));
          const local = await p.evaluate(ms => { const d = new Date(ms); return 'Sent to Claude ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }, sentAt);     // the reviewer's own clock
          const s1 = await all(), g1 = await glyphsNow();
          expect(s0 === SEEDED.map(() => 'Draft').join(', ') && sentAt > 0 && SEEDED.every(c => recS.entries?.[c.id]) && s1 === SEEDED.map(() => local).join(', ') && await p.locator(`${sel(SEEDED[0])} .fold-s`).isVisible(),
            at('a folded answer says Draft, then Sent with the local time of the send (' + s0 + ' → ' + s1 + ')'));
          expect(g0 === SEEDED.map(() => 'draft').join(', ') && g1 === SEEDED.map(() => 'sent').join(', ') && (!laterOne || await gs(laterOne) === 'later'),
            at('its glyph moves with it: draft (half), then sent (three quarters); a card left for later shows the clock (' + g0 + ' → ' + g1 + ')'));
          const guessed = await p.locator('#view-review .dec .fold-s', { hasText: /Settled|Claude replied/ }).count();      // a card's row, not Earlier rounds'
          // Claude's record settles the send it names (supersteward.py answered --status replied, then sync): by send, part,
          // rev and hash (contract v3, §6); an older send settles nothing.
          const ofRec = cid => ({ sub: subS, part: Math.max(0, (recS.parts || []).findIndex(x => (x.cards || []).includes(cid))), hash: recS.entries[cid].hash, rev: recS.entries[cid].rev });
          const settled = { [SEEDED[0].id]: ofRec(SEEDED[0].id) }; if (SEEDED[1]) settled[SEEDED[1].id] = { ...ofRec(SEEDED[1].id), sub: 'an-older-send' };
          if (laterOne) settled[laterOne.id] = ofRec(laterOne.id);           // Claude replied to the send that held it: still left for later
          await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 3000).toISOString(), seq: (PROGRESS.seq || 0) + 3000, settled });
          await p.waitForTimeout(400);
          const s2 = await all();
          expect(!guessed && s2 === [SEEDED[0] && 'Claude replied', SEEDED[1] && local].filter(Boolean).join(', '), at('Claude replied (never “Settled”) shows only from Claude’s record, and only for the send it names (' + s2 + ')'));
          const g2 = await glyphsNow();
          expect(g2 === [SEEDED[0] && 'settled', SEEDED[1] && 'sent'].filter(Boolean).join(', ') && (!laterOne || await gs(laterOne) === 'later'), at('a settled answer has the full disc with its check; the others keep theirs (' + g2 + ')'));
          if (laterOne) {
            const row = await p.evaluate(s => document.querySelector(s + ' .fold-a').textContent + ' · ' + document.querySelector(s + ' .fold-s').textContent, sel(laterOne));
            expect(/^Left for later( · .+)? · Sent to Claude \d/.test(row) && !/Settled|replied/.test(row), at('a card left for later that went along with a send says Sent, never Claude replied (' + row + ')'));
          } else skipped.add('card to leave for later');
          // Changed after it was sent: a draft again until the next send.
          const c0 = SEEDED[0];
          await openCard(p, c0); await p.locator(noteTa(c0)).press('End'); await p.keyboard.type(' and one more'); await p.waitForTimeout(900);
          expect(await st(c0) === 'Draft' && await gs(c0) === 'draft', at('an answer changed after it was sent says Draft again, with its glyph (' + await st(c0) + ', ' + await gs(c0) + ')'));
        } else skipped.add('card answered before the page opened');

        // ----- New since you looked: a card this device hasn't had on screen says New until it has been -----
        const fresh = cards.filter(c => !SEEDED.includes(c));
        if (fresh.length >= 2) {
          const top = fresh[0], far = fresh[fresh.length - 1];
          const seenKey = await p.evaluate(() => Object.keys(localStorage).find(x => x.startsWith('supersteward.seen.')));
          const record = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), seenKey);
          await p.evaluate(([k, drop]) => { const r = JSON.parse(localStorage.getItem(k)); drop.forEach(x => delete r.c[x]); localStorage.setItem(k, JSON.stringify(r)); }, [seenKey, [top.key, far.key, ...SEEDED.map(c => c.key)]]);
          await p.evaluate(() => scrollTo(0, 0)); await p.reload(); await p.waitForTimeout(1000);
          const mark = c => p.locator(`${sel(c)} > .dec-body > h2.title .new`);
          const topNew = await mark(top).isVisible() && (await mark(top).textContent()).includes('New'), farMarked = await mark(far).count() === 1 && !(await mark(far).evaluate(m => m.hidden));
          // A note alone on a card that asks for a pick is no answer: never seen here, it says New (P3).
          const answeredNew = (await Promise.all(SEEDED.filter(c => !pickable(c)).map(c => mark(c).evaluate(m => !m.hidden).catch(() => false)))).some(Boolean);
          const r1 = await record(), topShown = await p.locator(sel(top)).evaluate(el => { const b = document.getElementById('sendbar'), bt = b && !b.hidden && b.getClientRects().length ? Math.min(innerHeight, b.getBoundingClientRect().top) : innerHeight, r = el.getBoundingClientRect(), nb = Math.max(0, document.querySelector('.nav').getBoundingClientRect().bottom), d = Math.min(r.height, bt - nb); return Math.round((Math.min(r.bottom, bt) - Math.max(r.top, nb)) / d * 100); });
          expect(topNew && farMarked && !answeredNew && (topShown < 60 || (top.key in r1.c)) && !(far.key in r1.c),
            at('a card not seen on this device says New, counts as seen once on screen (not before), and an answered card is never New (' + JSON.stringify({ topNew, farMarked, answeredNew, topShown, topSeen: top.key in r1.c, farSeen: far.key in r1.c }) + ')'));
          // The card is what counts, not its mark, and only the part not under Send's bar or the tabs stuck at the top: with
          // the New word in full view but only 30% of the card (or of the screen between them, for a card taller than that)
          // in sight, the card isn't seen; mostly on screen but under 60% of it above the bar, it isn't either (E1); at 70% in
          // sight, it is.
          const showCard = (f, under) => p.locator(sel(far)).evaluate((el, [f, under]) => {
            const b = document.getElementById('sendbar'), bt = b && !b.hidden && b.getClientRects().length ? Math.min(innerHeight, b.getBoundingClientRect().top) : innerHeight;
            const nb = () => Math.max(0, document.querySelector('.nav').getBoundingClientRect().bottom);
            const place = () => { const r = el.getBoundingClientRect(), d = Math.min(r.height, bt - nb()); scrollTo(0, scrollY + r.top - (under ? innerHeight : bt) + d * f); return d; };
            place(); const d = place();      // again: the tabs stick (and cover the top) only once the page has scrolled
            const q = el.getBoundingClientRect(), m = el.querySelector('h2.title .new').getBoundingClientRect();
            return { shown: Math.round((innerHeight - q.top) / d * 100), above: Math.round((bt - q.top) / d * 100), bar: Math.round(innerHeight - bt), mark: m.top >= 0 && m.bottom <= innerHeight };
          }, [f, under]);
          // E1, first, while the cards below the top are unseen: the shortest of them placed with 56% of it above Send's
          // bar and more under the bar, so 60% or more of it is on screen (a page that forgets the bar counts it seen) but
          // not 60% in sight.
          const hs = await Promise.all(fresh.filter(c => c !== top).map(async c => [c, await p.locator(sel(c)).evaluate(el => el.getBoundingClientRect().height)]));
          const u = hs.sort((a, b) => a[1] - b[1])[0][0];
          if (!(u.key in (await record()).c)) {
            const under = await p.locator(sel(u)).evaluate(el => {
              const b = document.getElementById('sendbar'), bt = b && !b.hidden && b.getClientRects().length ? Math.min(innerHeight, b.getBoundingClientRect().top) : innerHeight;
              const nb = () => Math.max(0, document.querySelector('.nav').getBoundingClientRect().bottom);
              const h = el.getBoundingClientRect().height, place = () => { const r = el.getBoundingClientRect(), d = Math.min(h, bt - nb()); scrollTo(0, scrollY + r.top - (bt - 0.56 * d)); return d; };
              place(); const d = place();
              const q = el.getBoundingClientRect();
              return { shown: Math.round((Math.min(q.bottom, innerHeight) - Math.max(q.top, 0)) / Math.min(h, innerHeight) * 100), above: Math.round((Math.min(q.bottom, bt) - Math.max(q.top, nb())) / d * 100), bar: Math.round(innerHeight - bt) };
            });
            await p.waitForTimeout(900);
            if (under.shown >= 61 && under.above < 59) expect(!(u.key in (await record()).c), at('E1: a card ' + under.shown + '% on screen but only ' + under.above + '% of it above Send’s bar (' + under.bar + ' px) isn’t seen yet'));
            else skipped.add('a card mostly under Send’s bar (' + JSON.stringify(under) + ')');
          } else skipped.add('a card mostly under Send’s bar (each was on screen at the top)');
          const at30 = await showCard(0.3, false); await p.waitForTimeout(900);
          expect(at30.mark && at30.above <= 35 && !(far.key in (await record()).c), at('a card whose New word shows in full but only ' + at30.above + '% of it is in sight isn’t seen yet (' + JSON.stringify({ ...at30, seen: far.key in (await record()).c }) + ')'));
          const at70 = await showCard(0.7, false); await p.waitForTimeout(900);
          const r2 = await record();
          expect(at70.above >= 65 && (far.key in r2.c), at('at ' + at70.above + '% of the card in sight above Send’s bar, it is seen'));
          await p.reload(); await p.waitForTimeout(900);
          const newNow = await p.$$eval('#view-review .new', ms => ms.filter(m => !m.hidden && m.getClientRects().length).map(m => m.closest('[id^="item-"]').id.replace('item-', '')));
          expect((far.key in r2.c) && !newNow.some(k => k in r2.c), at('once seen, a card is no longer New on the next visit; one never seen still is (' + JSON.stringify({ newNow, seen: Object.keys(r2.c), top: top.key, far: far.key }) + ')'));
        } else skipped.add('two unanswered cards for New');
      }
      if (name === 'phone-dark') {
        // Voice or Claude refused for this page: the control stays, dimmed, and says how to turn it back on.
        const c = dictCard || tidyCard;
        await openCard(p, c);
        await p.evaluate(() => { window.__denyVoice = true; window.__denySample = true; });
        await p.click(`${noteBox(c)} [data-act="mic"]`); await p.waitForTimeout(200);
        expect(await p.locator(`${noteBox(c)} [data-act="mic"][aria-disabled="true"]`).isVisible() && /Permissions menu/.test(await p.locator(`${noteBox(c)} .why`).textContent()),
          at('voice refused: the microphone shows dimmed, and its line says where to allow it'));
        await p.fill(noteTa(c), 'a note long enough to improve it'); await p.waitForTimeout(100);
        await p.click(`${noteBox(c)} [data-act="tidy"]`); await p.waitForTimeout(300);
        expect(await p.locator(`${noteBox(c)} [data-act="tidy"][aria-disabled="true"]`).isVisible() && /reload the page/i.test(await p.locator(`${noteBox(c)} .why`).textContent()),
          at('Claude not allowed: Improve shows dimmed, and its line says how to be asked again'));
      }
    } else if (which === 'bare' && cards.length) {
      await fillNote(p, tidyCard, raw); await p.waitForTimeout(300);
      expect(!(await p.locator(`${noteBox(tidyCard)} [data-act="tidy"]`).isVisible()), at('Improve stays hidden without sample'));
      // No dictation in this browser or window: the microphone shows dimmed, and says where voice works.
      const mic = p.locator(`${noteBox(tidyCard)} [data-act="mic"]`);
      expect(await mic.isVisible() && await mic.getAttribute('aria-disabled') === 'true' && /Chrome/.test(await p.locator(`${noteBox(tidyCard)} .why`).textContent()),
        at('without dictation, the microphone shows dimmed and the first note written in says where voice works'));
      const lastCard = cards[cards.length - 1];
      await openCard(p, lastCard); await p.waitForTimeout(100);
      if (lastCard === tidyCard) await p.locator(`${noteBox(tidyCard)} .why`).evaluate(w => { w.textContent = ''; });
      await p.locator(`${noteBox(lastCard)} [data-act="mic"]`).dispatchEvent('click'); await p.waitForTimeout(100);     // dimmed (aria-disabled), yet it answers a tap
      expect(/Chrome/.test(await p.locator(`${noteBox(lastCard)} .why`).textContent()) && (lastCard === tidyCard || !(await p.locator(`${noteBox(tidyCard)} .why`).textContent())),
        at('tapping a dimmed microphone says why, there and only there'));
      await p.waitForTimeout(900);
      expect(await p.locator('#send').isVisible(), at('Send to Claude shows with comments alone'));
      // A page that may not keep anything on the device: Details start closed and still open.
      const withCode = cards.find(c => (c.code || []).length);
      if (withCode) {
        await openCard(p, withCode);
        const d = p.locator(`${sel(withCode)} details.more`);
        const closed = !(await d.evaluate(x => x.open));
        await p.click(`${sel(withCode)} details.more > summary`); await p.waitForTimeout(100);
        expect(closed && await d.evaluate(x => x.open), at('where the page can’t keep anything, Details start closed and still open'));
      }
      // Someone who can't edit the page: nothing to turn on, so the dimmed microphone goes.
      await p.evaluate(() => { window.__writersOnly = true; document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(300);
      expect(await p.locator('#view-review [data-act="mic"]:visible').count() === 0, at('for someone who can’t edit the page, no dimmed microphone shows'));
    } else if (cards.length) {
      // A1: signed out, the page is for reading: nothing can be typed or picked, and it says how to answer.
      const ro = await p.evaluate(() => ({ nn: document.querySelectorAll('#view-review textarea').length, np: document.querySelectorAll('#view-review [data-act="pick"], #view-review [data-act="choose"], #view-review [data-act="verdict"]').length, notes: [...document.querySelectorAll('#view-review textarea')].every(t => t.readOnly), picks: [...document.querySelectorAll('#view-review [data-act="pick"], #view-review [data-act="choose"], #view-review [data-act="verdict"]')].every(b => b.disabled || b.getAttribute('aria-disabled') === 'true'), notice: document.querySelector('.viewonly')?.textContent || '' }));
      expect(ro.nn >= cards.length && (ro.np > 0 || !cards.some(pickable)) && ro.notes && ro.picks && /signed in/i.test(ro.notice), at('A1: signed out, the page is for reading only and says how to answer (' + JSON.stringify(ro) + ')'));
      expect(!(await p.locator('#sendbar').isVisible()) && /can’t save answers.*signed in to Claude.*ask Claude to switch saving on/.test(await p.locator('.viewonly').first().textContent().catch(() => '')), at('signed out, the notice at the top says how to answer, and no Send bar repeats it'));
      expect(await p.locator('#view-review [data-act="mic"]:visible, #view-review [data-act="tidy"]:visible').count() === 0, at('signed out, no microphone or Improve shows, dimmed or not'));
    }

    // ----- a note from a paused film starts at its moment; a note from a still does not -----
    if (vidCard) {
      const vo = vidCard.options.find(o => o.type === 'video'), vs = tileSel(vidCard, vo);
      await p.goto(base + '/#review'); await p.waitForTimeout(500);
      await openCard(p, vidCard);
      expect(await p.evaluate(() => [...document.querySelectorAll('#view-review video')].filter(v => !v.paused).length <= 1), at('the grid plays one film at a time'));
      await p.click(`${vs} [data-act="open"]`);
      await p.locator('#viewer video').waitFor({ timeout: 2000 }).catch(() => {});
      expect(await p.locator('#viewer [data-step]:visible').count() === 2, at('a film in the viewer has frame-step buttons for touch'));
      await p.evaluate(() => {   // this Chromium may lack H.264: set the film's clock by hand (this checks the page, not the codec)
        const v = document.querySelector('#viewer video'); v.pause();
        Object.defineProperty(v, 'duration', { configurable: true, get: () => 4.2 });
        Object.defineProperty(v, 'currentTime', { configurable: true, get: () => 1.25, set: () => {} });
      });
      if (signedIn) {
        const bar0 = await barText(p);
        await p.click('#lb-note'); await p.waitForTimeout(300);
        const val = await p.inputValue(`${vs} .tile-note textarea`).catch(() => '');
        expect(await p.locator('#viewer').isHidden() && val.endsWith('At 1.25 s of 4.20 s: '), at('a note from a paused film starts with its moment'));
        // N3: the moment alone is no note: nothing new to send until words follow it.
        await p.waitForTimeout(1000);
        expect(await barText(p) === bar0, at('N3: a note that holds only the moment isn’t counted (' + bar0 + ' → ' + await barText(p) + ')'));
      } else {
        expect(!(await p.locator('#lb-note').isVisible()) && !(await p.locator('#lb-pick').isVisible()), at('A1: signed out, the viewer offers no Pick or Note'));
        await p.keyboard.press('Escape'); await p.waitForTimeout(250);
      }
    } else skipped.add('film card');
    if (imgPair) {
      const is = tileSel(imgPair[0], imgPair[1]);
      await p.goto(base + '/#review'); await p.waitForTimeout(400);
      await openCard(p, imgPair[0]);
      await p.click(`${is} [data-act="open"]`);
      expect(await p.locator('#viewer').isVisible() && await p.locator('#lb-close').evaluate(b => b === document.activeElement), at('a still opens full screen with focus on Close'));
      await p.keyboard.press('Escape');
      expect(await p.locator('#viewer').isHidden() && await p.locator(`${is} [data-act="open"]`).evaluate(b => b === document.activeElement), at('Escape closes it and focus goes back'));
      if (signedIn) {
        await p.click(`${is} [data-act="open"]`); await p.click('#lb-note'); await p.waitForTimeout(300);
        const sv = await p.inputValue(`${is} .tile-note textarea`).catch(() => null), sOpen = await p.locator(`${is} .tile-note textarea`).isVisible().catch(() => false);
        expect(sv !== null && sOpen && await p.locator('#viewer').isHidden() && !/At [\d.]+ s of/.test(sv), at('a note from a still opens its field, with no moment in it (' + JSON.stringify([sv, sOpen]) + ')'));
      }
    }

    // The reviewer's own words are never read as Markdown: a folded row's answer is plain text.
    // Only rows that show words count: an empty shell has nothing to format.
    const foldA = await p.locator('#view-review .fold-a').evaluateAll(xs => xs.filter(x => x.getClientRects().length && x.textContent.trim()).map(x => x.querySelectorAll(':scope > :not(time)').length));     // a round's date is a <time>, not formatting
    if (foldA.length) expect(foldA.every(n => n === 0), at('the reviewer’s answers and notes show as typed, never as Markdown (' + foldA.length + ' folded rows with words)'));
    else skipped.add('folded answer with words on screen for plain text');

    // ----- Work: every piece in its group in plain words, its numbers in Details, live from the db -----
    await p.goto(base + '/#work'); await p.waitForTimeout(700);
    const inFlight = '#view-work .group:not([data-group="done"]) .w';
    expect(await p.locator(inFlight).count() === activeWork.length, at(`Work shows ${activeWork.length} pieces in flight`));
    const gitShown = await p.evaluate(([ids, s]) => [...document.querySelectorAll(s)].filter(w => ids.includes(w.dataset.id)).length, [WORK_GIT, inFlight]);
    const placeless = await p.evaluate(([ids, s]) => [...document.querySelectorAll(s)].filter(w => ids.includes(w.dataset.id) && !w.querySelector(':scope > .w-meta .place')?.textContent.trim()).map(w => w.dataset.id), [WORK_GIT, inFlight]);
    if (gitShown) expect(!placeless.length, at('every piece of work with a branch says where it lives, in plain words (' + gitShown + ' with a branch)' + (placeless.length ? ': ' + placeless.join(', ') : '')));
    else skipped.add('piece of work in flight with a branch');
    const calm = await p.evaluate(s => [...document.querySelectorAll(s)].map(w => ({ id: w.dataset.id, age: w.querySelector(':scope > .w-top > .w-age')?.textContent || '', worked: w.querySelector(':scope > details.more > summary, :scope > .w-time')?.textContent || '',
      loose: w.querySelectorAll(':scope > .facts, :scope > .files, :scope > .code, :scope > .w-chips .facts, :scope > .w-body .facts').length, details: !!w.querySelector(':scope > details.more'), open: !!w.querySelector(':scope > details.more')?.open })), inFlight);
    const withMin = new Set(activeWork.filter(x => num(x.minutes)).map(x => x.id)), withUpd = new Set(activeWork.filter(x => at0(x.updated)).map(x => x.id));
    const loud = calm.filter(x => x.loose || (withUpd.has(x.id) && !/^Updated .+/.test(x.age)) || (withMin.has(x.id) && !/^Worked \d/.test(x.worked)) || !x.details || x.open);
    // Over no rows it checks nothing: a round with no work in flight counts it as not checked.
    if (!calm.length) skipped.add('piece of work in flight for its row');
    else expect(calm.length === activeWork.length && !loud.length, at('each row shows its state, its age beside the title and “Worked …” on its disclosure, with tokens, memory and files behind one closed Details (' + calm.length + ' rows)' + (loud.length ? ': ' + loud.map(x => x.id).join(', ') : '')));
    {
      // One alarm chip per row whose time or tokens ran high, naming each in words; the tokens' level also in Details.
      const T = WORK.map(x => num(x.tokens)), M = WORK.map(x => num(x.minutes));
      const want = Object.fromEntries(activeWork.map(x => [x.id, [lvl(num(x.minutes) || 0, median(M), B.workMinutes) && 'time', lvl(num(x.tokens) || 0, median(T), B.workTokens) && 'tokens'].filter(Boolean)]));
      const got = await p.evaluate(s => Object.fromEntries([...document.querySelectorAll(s)].map(w => { const a = w.querySelectorAll(':scope > .w-chips > .chip.alarm'); return [w.dataset.id, { n: a.length, text: a[0] ? a[0].textContent.toLowerCase() : '', tone: a[0]?.dataset.tone || '', icon: !!a[0]?.querySelector(':scope > svg'), lv: w.querySelectorAll(':scope > details.more .facts .lv').length }]; })), inFlight);
      const off = Object.entries(want).filter(([id, names]) => { const g = got[id] || { n: 0, text: '' }; return names.length ? g.n !== 1 || !g.icon || !names.every(n => g.text.includes(n)) || !/above usual|budget/.test(g.text) : g.n !== 0; }).map(([id]) => id);
      const tokLv = activeWork.filter(x => lvl(num(x.tokens) || 0, median(T), B.workTokens)).length;
      expect(!off.length && Object.values(got).reduce((n, g) => n + g.lv, 0) === tokLv, at(`work that runs high carries one alarm chip naming time and tokens in words (${Object.values(want).filter(n => n.length).length} rows)` + (off.length ? ': wrong on ' + off.join(', ') : '')));
    }
    // Being checked or done with no checks recorded says Not checked on the row; a piece with checks says nothing extra.
    const notChecked = x => (x.status === 'review' || x.status === 'done') && !(x.checks && num(x.checks.run));
    const saysNot = async () => p.evaluate(() => [...document.querySelectorAll('#view-work .w')].filter(w => /Not checked/.test(w.querySelector(':scope > .w-chips, :scope > .w-fold .w-when')?.textContent || '')).map(w => w.dataset.id));
    const shownNow = await p.evaluate(() => [...document.querySelectorAll('#view-work .w')].map(w => w.dataset.id));
    const ckWant = WORK.filter(x => shownNow.includes(x.id) && notChecked(x)).map(x => x.id).sort().join(), ckGot = (await saysNot()).sort().join();
    expect(ckGot === ckWant, at('a piece being checked or done says Not checked only where no checks were recorded (' + (ckGot || 'none') + ')'));
    // Linear's row: each piece's glyph is its state's (finished without checks: Not checked), and so is its group's.
    const wg = await p.evaluate(() => ({ rows: Object.fromEntries([...document.querySelectorAll('#view-work .w')].map(w => [w.dataset.id, w.querySelector(':scope > .w-top > svg.g, :scope > .w-fold > svg.g')?.dataset.s || ''])),
      groups: [...document.querySelectorAll('#view-work .group')].map(g => g.dataset.group + ':' + (g.querySelector(':scope > h2 > svg.g')?.dataset.s || '')) }));
    const wrongGlyph = WORK.filter(x => x.id in wg.rows && wg.rows[x.id] !== (x.status === 'done' && notChecked(x) ? 'unchecked' : x.status)).map(x => x.id + ':' + wg.rows[x.id]);
    expect(!wrongGlyph.length && wg.groups.every(g => g.split(':')[0] === g.split(':')[1]) && (wg.groups.length > 0) === (WORK.length > 0),
      at('each piece of work and each group carries its state’s glyph (' + wg.groups.join(', ') + ')' + (wrongGlyph.length ? ': wrong on ' + wrongGlyph.join(', ') : '')));
    // Its quiet line: who, the model, the repository and branch, then where it lives, its icon coloured by its state;
    // chips only for what needs a look, each with its icon.
    const metaRow = await p.evaluate(s => [...document.querySelectorAll(s)].map(w => { const place = w.querySelector(':scope > .w-meta > .place'); return { id: w.dataset.id, chips: w.querySelectorAll(':scope > .w-chips > .chip').length, icons: [...w.querySelectorAll(':scope > .w-chips > .chip')].every(c => c.querySelector(':scope > svg')), place: place ? place.dataset.tone || 'neutral' : '' }; }), inFlight);
    const placeTone = g => { const pr = g.pr && num(g.pr.number) ? g.pr : null; return (pr && pr.state === 'MERGED') || g.merged === true ? 'merged' : pr && pr.state === 'OPEN' ? 'good' : g.folder === 'gone' || g.exists === false ? 'neutral' : !g.pushed && (num(g.ahead) || num(g.dirty)) ? 'warn' : g.pushed ? (num(g.dirty) ? 'warn' : 'info') : g.newCommits === 0 ? 'neutral' : ''; };
    const offPlace = metaRow.filter(r => { const x = WORK.find(w => w.id === r.id); return !r.icons || (x && x.git && (x.git.branch || x.git.worktree) && r.place !== placeTone(x.git)); }).map(r => r.id + ':' + r.place);
    expect(!offPlace.length, at('each row’s chips carry an icon, and where the work lives is coloured by its state on the quiet line' + (offPlace.length ? ': ' + offPlace.join(', ') : '')));
    const ran = activeWork.filter(x => x.checks && num(x.checks.run));
    expect(await p.locator(`${inFlight} details.more .facts li`, { hasText: /checks passed/ }).count() === ran.length, at(`checks show on the ${ran.length} pieces that ran them, in Details`));
    const failing = activeWork.filter(x => x.checks && num(x.checks.run) && (num(x.checks.passed) || 0) < x.checks.run);
    for (const x of failing) {
      const ch = await p.locator(`#view-work .w[data-id="${x.id}"] > .w-chips .chip.checks`).evaluate(el => ({ text: el.textContent, vh: !!el.querySelector('.vh'), tone: el.dataset.tone, shown: !!el.offsetParent, closed: !el.closest('.w').querySelector(':scope > details.more')?.open })).catch(() => null);
      expect(!!ch && ch.shown && ch.closed && ch.tone === 'bad' && !ch.vh && ch.text === (x.checks.run - (x.checks.passed || 0)) + ' of ' + x.checks.run + (x.checks.run === 1 ? ' check' : ' checks') + ' failed',
        at(`failing checks on ${x.id} show on the row in red, in words, with Details closed (${ch && ch.text})`));
    }
    // A pass says what it counts, in words on screen (round 6: "64/64" read as a score, not as checks).
    for (const x of ran.filter(x => (num(x.checks.passed) || 0) >= x.checks.run)) {
      const ch = await p.locator(`#view-work .w[data-id="${x.id}"] > .w-chips .chip.checks`).evaluate(el => ({ text: el.textContent, vh: !!el.querySelector('.vh'), tone: el.dataset.tone })).catch(() => null);
      const want = x.checks.run + ' of ' + x.checks.run + (x.checks.run === 1 ? ' check' : ' checks') + ' passed';
      expect(!!ch && ch.tone === 'good' && ch.text === want && !ch.vh, at(`passing checks on ${x.id} read “${want}” on the row (${ch && JSON.stringify(ch)})`));
    }
    // Who ran it, in plain words: a separate Claude session is never a "side session" (round 6).
    const kinds = await p.evaluate(s => [...document.querySelectorAll(s)].map(w => [w.dataset.id, (w.querySelector(':scope > .w-meta') || {}).textContent || '']), inFlight);
    const sess = activeWork.filter(x => x.who && x.who.kind === 'session').map(x => x.id), wrongKind = kinds.filter(([id, t]) => sess.includes(id) !== /Separate session/.test(t) || /Side session/.test(t));
    expect(!wrongKind.length && (sess.length > 0 || !WORK.some(x => x.who && x.who.kind === 'session')), at('work run by another Claude session says “Separate session” on its quiet line' + (wrongKind.length ? ': ' + JSON.stringify(wrongKind) : '')));
    const changed = activeWork.filter(x => x.git?.changes?.list?.length);
    expect(await p.locator(`${inFlight} details.files`).count() === changed.length, at(`changed files listed for ${changed.length} pieces`));
    if (changed.length) {
      const f = changed[0], row = `#view-work .w[data-id="${f.id}"]`;
      await p.click(`${row} > details.more > summary`);
      await p.click(`${row} details.files summary`);
      expect(await p.locator(`${row} details.files li:not(.more)`).count() === f.git.changes.list.length, at('the changed files open on request'));
    }
    if (oldDone.length) {
      expect(await p.locator('#view-work .group[data-group="done"] .w[data-folded] .w-fold').count() === Math.min(oldDone.length, 8), at('work finished more than a week ago is folded to one row each'));
      const first = oldDone.slice().sort((a, b) => at0(b.updated) - at0(a.updated))[0];
      await p.click(`#view-work .w[data-id="${first.id}"] .w-fold`);
      expect(await p.locator(`#view-work .w[data-id="${first.id}"]:not([data-folded]) .w-title`).count() === 1, at('finished work opens on request'));
    }
    const smallW = await p.evaluate(h => [...document.querySelectorAll('#view-work button, #view-work summary, #view-work .code a, #view-work a.chip')].filter(b => b.offsetParent).filter(b => {
      const r = b.getBoundingClientRect(), a = getComputedStyle(b, '::after');
      const grow = a.content && a.content !== 'none' && a.position === 'absolute' ? Math.max(0, -parseFloat(a.top) || 0) + Math.max(0, -parseFloat(a.bottom) || 0) : 0;
      return r.height + grow < h; }).map(b => (b.textContent || '').trim().slice(0, 30)), minH);
    expect(!smallW.length, at(`every control on Work is at least ${Math.ceil(minH)} px tall` + (smallW.length ? ': ' + smallW.slice(0, 5).join(', ') : '')));
    await layout(p, at, 'work', touch);
    const tinyW = await tinyText('#view-work *');
    expect(!tinyW.length, at('no text under 13 px on Work' + (tinyW.length ? ': ' + tinyW.slice(0, 5).join(', ') : '')));
    expect(!(await sideways(p)), at('no sideways scroll on Work'));
    await p.screenshot({ path: join(out, name + '-work.png'), fullPage: true });
    if (signedIn && which !== 'none') {
      // A newer record from another round is ignored; a newer record for this round shows without a reload.
      await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, round: 'another-round', updated: new Date(Date.now() + 1000).toISOString(), seq: (PROGRESS.seq || 0) + 1000,
        work: [...(PROGRESS.work || []), { id: 'other-round', title: 'From another round', status: 'working', updated: new Date().toISOString() }] });
      await p.waitForTimeout(300);
      expect(await p.locator('#view-work .w[data-id="other-round"]').count() === 0, at('a progress record from another round is ignored'));
      // The newer record adds pieces (one being checked and two done without checks, one of them folded) and changes the
      // first piece's note, so Work marks what's new or updated since this device last looked.
      const changedNote = WORK[0] ? { ...WORK[0], note: (WORK[0].note || '') + ' (changed live)' } : null;
      // A8: each of the other signals changes on a piece of its own, so each one is tested alone.
      const alone = new Map(changedNote ? [[changedNote.id, changedNote]] : []), aloneWhy = {};
      for (const [f, move] of [['evidence', e => (typeof e === 'string' ? e + ' (seen live)' : { ...e, state: e.state === 'verified' ? 'inferred' : 'verified' })],
        ['checks', k => ({ ...k, run: (num(k.run) || 0) + 1 })], ['findings', x => ({ ...x, found: (num(x.found) || 0) + 1 })], ['git', g => ({ ...g, pushed: !g.pushed })]]) {
        const x = WORK.find(w => !alone.has(w.id) && w[f] && (typeof w[f] === 'object' || f === 'evidence'));
        if (!x) { skipped.add('a piece of work with ' + f + ' to change'); continue; }
        alone.set(x.id, { ...x, [f]: move(x[f]) }); aloneWhy[x.id] = f;
      }
      await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 2000).toISOString(), seq: (PROGRESS.seq || 0) + 2000,
        work: [...(PROGRESS.work || []).map(x => alone.get(x.id) || x), { id: 'live-check', title: 'Arrived live', status: 'working', who: { kind: 'subagent', name: 'live' }, updated: new Date().toISOString() },
          { id: 'fresh-done', title: 'Finished just now', status: 'done', minutes: 12, updated: new Date().toISOString() },
          { id: 'unchecked-review', title: 'Waiting for its checks', status: 'review', updated: new Date().toISOString() },
          { id: 'old-unchecked', title: 'Finished last week, never checked', status: 'done', updated: new Date(Date.now() - 5 * DAY).toISOString() }] });
      await p.waitForTimeout(400);
      const ckLive = (await saysNot()).sort().join();
      expect(ckLive.split(',').includes('fresh-done') && ckLive.split(',').includes('unchecked-review') && ckLive.split(',').includes('old-unchecked') && !ckLive.split(',').some(id => WORK.some(x => x.id === id && !notChecked(x))),
        at('pieces done or being checked without checks say Not checked, folded or not (' + ckLive + ')'));
      const marks = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view-work .w')].filter(w => w.querySelector('.new')).map(w => [w.dataset.id, w.querySelector('.new').textContent.replace(/,|since you looked/g, '').trim()])));
      const wantMarks = { 'live-check': 'New', 'fresh-done': 'New', 'unchecked-review': 'New', 'old-unchecked': 'New', ...Object.fromEntries([...alone.keys()].map(id => [id, 'Updated'])) };
      // A device that can't keep anything still marks New: the page keeps what was seen (seen/marks), as on any device.
      expect(JSON.stringify(Object.keys(marks).sort().map(k => k + ':' + marks[k])) === JSON.stringify(Object.keys(wantMarks).sort().map(k => k + ':' + wantMarks[k])),
        at((loads < 2 ? 'A8: a first visit takes what it opened with as seen, once; what arrives during it is marked New, or Updated where the note, checks, findings, evidence or git changed, each alone' : 'Work marks pieces New since you looked, and Updated where the note, checks, findings, evidence or git changed, each alone, and nothing else') + ' (' + JSON.stringify(marks) + ', changed alone: ' + JSON.stringify(aloneWhy) + ')'));
      expect(await p.locator('#view-work .w[data-id="live-check"]').count() === 1 && /^Live, updated/.test(await p.locator('.upd:visible').textContent()), at('a newer progress record in the db shows at once, and the header says it’s live'));
      expect(await p.locator('#view-work .w[data-id="fresh-done"]:not([data-folded]) .w-chips').count() === 1 && /^Worked 12m$/.test(await p.locator('#view-work .w[data-id="fresh-done"] > details.more > summary, #view-work .w[data-id="fresh-done"] > .w-time').first().evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('.vh').forEach(v => v.remove()); return c.textContent.trim(); })),
        at('work finished within the day shows in full, with its time worked'));
      if (changed.length) expect(await p.locator(`#view-work details.files[data-id="${changed[0].id}"][open]`).count() === 1 && await p.locator(`#view-work .w[data-id="${changed[0].id}"] > details.more[open]`).count() === 1,
        at('Details and a file list opened before stay open when Work redraws'));
      // Claude's words are Markdown, made safe: escaped first, then only bold, italic, code, lists, a quote, line breaks
      // and https links (in a new tab) come back. Tags in the words show as text; no other kind of link is made.
      const MD = { id: 'md-probe', title: 'Markdown probe', status: 'working', updated: new Date().toISOString(),
        summary: 'Plain **bold**, *italic*, _also_, `a <b>code</b> span`, [a link](https://example.com/a?b=1&c=2) and https://example.com/bare. Not links: http://example.com, javascript:alert(1) and [x](javascript:alert(1)).',
        note: 'Steps:\n1. first **one**\n2. second\n\n- a bullet\n- another <img src=x onerror="alert(1)">\n\n> a quote\nLine one\nline two <script>alert(2)</script>',
        next: '`npm test`, then ship' };
      await p.evaluate(() => { window.__xss = 0; window.alert = () => { window.__xss++; }; });
      await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 2500).toISOString(), seq: (PROGRESS.seq || 0) + 2500, work: [...(PROGRESS.work || []), MD] });
      await p.waitForTimeout(500);
      const mdr = await p.evaluate(() => {
        const w = document.querySelector('#view-work .w[data-id="md-probe"]'); if (!w) return null;
        const sum = w.querySelector('.w-sum'), note = w.querySelector('.w-note'), next = w.querySelector('.w-next');
        if (!sum || !note || !next) return null;
        return { strong: [...sum.querySelectorAll('strong')].map(x => x.textContent), em: [...sum.querySelectorAll('em')].map(x => x.textContent), code: [...w.querySelectorAll('code')].map(x => x.textContent), tagsInText: sum.querySelectorAll('code *, b').length,
          links: [...w.querySelectorAll('a')].map(a => ({ text: a.textContent, href: a.getAttribute('href'), blank: a.target === '_blank' && /noopener/.test(a.rel) })), text: sum.textContent,
          ol: [...note.querySelectorAll('ol > li')].map(li => li.innerHTML), ul: [...note.querySelectorAll('ul > li')].map(li => li.textContent), quote: note.querySelector('blockquote')?.textContent || '', brs: note.querySelectorAll('p br').length,
          bad: w.querySelectorAll('script, img, iframe, object, embed, [onerror], [onclick]').length, next: (next.querySelector('.md') || next).textContent.trim(), xss: window.__xss };
      });
      const linksOk = !!mdr && mdr.links.length === 2 && mdr.links[0].text === 'a link' && mdr.links[0].href === 'https://example.com/a?b=1&c=2' && mdr.links[1].text === 'https://example.com/bare' && mdr.links[1].href === 'https://example.com/bare' && mdr.links.every(l => l.blank);
      expect(!!mdr && mdr.strong.join() === 'bold' && mdr.em.join() === 'italic,also' && mdr.code.includes('a <b>code</b> span') && !mdr.tagsInText && linksOk
        && ['http://example.com', 'javascript:alert(1)', '[x](javascript:alert(1))'].every(t => mdr.text.includes(t)) && mdr.ol.length === 2 && /<strong>one<\/strong>/.test(mdr.ol[0])
        && mdr.ul.length === 2 && mdr.ul[1].includes('<img src=x onerror="alert(1)">') && mdr.quote === 'a quote' && mdr.brs >= 1 && !mdr.bad && /^(Next: )?npm test, then ship$/.test(mdr.next) && !mdr.xss,
        at('Claude’s words render as Markdown, safely: bold, italic, code, lists, a quote, line breaks, https links in a new tab; tags stay text and no other link is made' + (mdr ? '' : ' (probe missing)')));
      if (name === 'phone-light') {
        // A piece counts as seen once it has been on screen: one that arrives while Review shows isn't, until Work shows it.
        await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(250);
        await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 4000).toISOString(), seq: (PROGRESS.seq || 0) + 4000,
          work: [...(PROGRESS.work || []), { id: 'unseen-check', title: 'Arrived while you were on Review', status: 'working', updated: new Date().toISOString() }] });
        await p.waitForTimeout(800);
        const rec = () => p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('supersteward.seen.')); return JSON.parse(localStorage.getItem(k)).w; });
        const before = 'unseen-check' in await rec();
        await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(250);
        await p.locator('#view-work .w[data-id="unseen-check"] .new').scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
        expect(!before && 'unseen-check' in await rec(), at('a piece of work counts as seen only once it has been on screen'));
      }
    }

    // ----- Insights was removed (the owner, round 4): no tab for it, and its old address opens Review -----
    await p.goto(base + '/#insights'); await p.waitForTimeout(700);
    const gone = await p.evaluate(() => ({ tab: !!document.querySelector('.tabs a[href="#insights"]'), view: !!document.getElementById('view-insights'), shown: document.body.dataset.view, tabs: [...document.querySelectorAll('.tabs a')].map(a => a.textContent.replace(/\d+/g, '').trim()) }));
    expect(!gone.tab && !gone.view && gone.shown === 'review' && gone.tabs.join() === 'Review,Work', at('Insights is gone: the tabs are Review and Work, and #insights opens Review (' + JSON.stringify(gone) + ')'));
    if (name === 'phone-light') {
      // The narrowest phone: the same edges and icons, and no value parted from its unit, on every tab.
      await p.setViewportSize({ width: 320, height: 844 }); await p.waitForTimeout(200);
      for (const t of ['review', 'work']) { await p.evaluate(h => { location.hash = h; }, '#' + t); await p.waitForTimeout(350); await layout(p, x => at('at 320 px, ' + x), t, true); }
      await p.setViewportSize(viewport); await p.waitForTimeout(200);
    }
    if (full && cards.length) {
      // Send never covers a decision's controls: each one the keyboard reaches stops above it, and at the very end of
      // the page the last one clears it (Review pads its end by Send's height; anything scrolled to stops above Send).
      // Each is measured where it comes to rest: Safari's engine scrolls a focused text field into view a frame after
      // Tab returns, so measuring at once caught it mid-way (still behind Send, though it then stops above it).
      await p.goto(base + '/#review'); await p.reload(); await p.waitForTimeout(900);
      const covered = [];
      let reached = 0;
      for (let i = 0; i < 90; i++) {
        await p.keyboard.press('Tab');
        await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const r = await p.evaluate(() => {
          const a = document.activeElement, bar = document.querySelector('#sendbar');
          if (!a || !a.closest('#view-review') || bar.hidden) return null;
          const b = bar.querySelector('.inner').getBoundingClientRect(), e = a.getBoundingClientRect();
          return { covered: e.bottom > b.top + 0.5 && e.top < b.bottom, what: (a.getAttribute('aria-label') || a.textContent || a.tagName).trim().slice(0, 24) };
        });
        if (r) { reached++; if (r.covered) covered.push(r.what); }
      }
      const end = await p.evaluate(() => {
        scrollTo(0, document.documentElement.scrollHeight);
        const ctl = [...document.querySelectorAll('#view-review button, #view-review summary, #view-review textarea, #view-review a')].filter(x => x.getClientRects().length).pop();
        const b = document.querySelector('#sendbar .inner').getBoundingClientRect();
        return ctl ? Math.round((b.top - ctl.getBoundingClientRect().bottom) * 10) / 10 : null;
      });
      expect(reached > 0 && !covered.length && end !== null && end >= 0, at(`Send never covers a decision: ${reached} controls reached by the keyboard each stop above it, and the last clears it by ${end} px at the end of the page` + (covered.length ? ' (covered: ' + [...new Set(covered)].slice(0, 5).join(', ') + ')' : '')));
      // Send's height reaches only what uses it: when Send grows (its line wraps), Review pads by the new height and the
      // page restyles a handful of elements, never the whole page (an inherited variable on the root once restyled all).
      if (name === 'phone-light') {
        const trace = ENGINE === 'chromium' && typeof browser.startTracing === 'function';   // tracing is Chromium's alone
        await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
        const tp = join(out, 'send-grows-trace.json');
        if (trace) await browser.startTracing(p, { path: tp, categories: ['devtools.timeline'] });
        const grew = await p.evaluate(async () => {
          const bar = document.querySelector('#sendbar'), t = bar && bar.querySelector('p span');
          if (!t || bar.hidden) return null;
          const h0 = bar.getBoundingClientRect().height, was = t.textContent;
          t.textContent = was + ' And a longer line that wraps onto a second and a third line beside Send.';
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const h1 = bar.getBoundingClientRect().height, pad = parseFloat(getComputedStyle(document.querySelector('.wrap')).paddingBottom);
          t.textContent = was;
          return { h0, h1, pad };
        });
        if (trace) await browser.stopTracing(); else chromiumOnly.add('phone-light: how much the page restyles when Send grows (tracing)');
        const counts = !trace ? [] : JSON.parse(readFileSync(tp, 'utf8')).traceEvents.filter(e => e.name === 'UpdateLayoutTree' && e.ph === 'X').map(e => (e.args && (e.args.elementCount ?? (e.args.endData || {}).elementCount)) || 0);
        const most = Math.max(0, ...counts), all = await p.evaluate(() => document.getElementsByTagName('*').length);
        if (grew) expect(grew.h1 > grew.h0 && Math.abs(grew.pad - (grew.h1 + 24)) <= 1 && (!trace || most <= 20), at(`when Send grows (${grew.h0} to ${grew.h1} px), Review pads by its new height (${grew.pad} px)` + (trace ? ` and the page restyles only what uses it (at most ${most} of ${all} elements at once)` : '')));
        else skipped.add('Send showing, for its height');
      }
    }
    } catch (e) { problems.push(at('stopped part-way: ' + String(e && e.message || e).split('\n').slice(0, 3).join(' / '))); await p.screenshot({ path: join(out, name + '-stopped.png') }).catch(() => {}); }
    await ctx.close().catch(() => {});
  }
  // ----- trust (0.6): each flow on a page of its own, so each one's checks stand alone -----
  const withData = d => html.replace(/(<script type="application\/json" id="rv-data">)[\s\S]*?(<\/script>)/, (m, a, b) => a + JSON.stringify(d).replace(/</g, '\\u003c') + b);
  const flowsRun = [];
  // ----- E3: an empty project (as supersteward.py init makes one), on every run, whatever the folder holds -----
  if (runFlow('e3-empty')) {
    flowsRun.push('e3-empty');
    const at = what => 'e3-empty: ' + what;
    const empty = { ...DATA, cards: [], progress: { updated: new Date().toISOString(), round: DATA.round.id, rounds: [], order: [DATA.round.id], work: [], weekly: null, budgets: {}, decisions: null, sent: {}, settled: {}, note: '' } };
    page = html.replace(/(<script type="application\/json" id="rv-data">)[\s\S]*?(<\/script>)/, (m, a, b) => a + JSON.stringify(empty).replace(/</g, '\\u003c') + b).replace('<head>', '<head>' + stub('all', false, FRESH_SEED));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const p = await ctx.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', e => problems.push(at('page error: ' + e.message)));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/i.test(m.text())) problems.push(at('console error: ' + m.text())); });
    try {
      await p.goto(base + '/#review'); await p.waitForTimeout(1200);
      const top = ((await p.locator('#summary li').first().textContent().catch(() => '')) || '').trim(), rv = ((await p.locator('#view-review .empty').textContent().catch(() => '')) || '').trim();
      expect(/^No decisions in this round\.?$/.test(top) && /open this page again/.test(rv) && await p.locator('#sendbar').isHidden() && !(await sideways(p)),
        at('Review in an empty project says there are no decisions, offers nothing to send, and fits (' + JSON.stringify([top, rv]) + ')'));
      await p.screenshot({ path: join(out, 'e3-empty-review.png') });
      // F62: every empty state is laid out one way: what is missing as a heading (16 px, 600, in ink), then what comes
      // next under it (15 px in the second ink, 4 px below), at the top of its tab, and nothing to press.
      const emptyOf = v => p.evaluate(v => {
        const view = document.getElementById('view-' + v), e = view && view.querySelector('.empty'); if (!e) return null;
        const h = e.firstElementChild, t = h && h.nextElementSibling, cs = x => getComputedStyle(x), probe = c => { const i = document.createElement('i'); i.style.color = 'var(' + c + ')'; document.body.append(i); const r = getComputedStyle(i).color; i.remove(); return r; };
        return { kids: e.children.length, tag: h ? h.tagName : '', head: h ? h.textContent.trim() : '', text: t ? t.textContent.trim() : '', h: h ? [cs(h).fontSize, cs(h).lineHeight, cs(h).fontWeight, cs(h).color === probe('--ink')].join(' ') : '',
          t: t ? [cs(t).fontSize, cs(t).lineHeight, cs(t).fontWeight, cs(t).color === probe('--ink-2')].join(' ') : '', gap: h && t ? Math.round((t.getBoundingClientRect().top - h.getBoundingClientRect().bottom) * 10) / 10 : null,
          top: Math.round((e.getBoundingClientRect().top - view.getBoundingClientRect().top) * 10) / 10, acts: e.querySelectorAll('button, a, input, select, textarea').length };
      }, v);
      const eRev = await emptyOf('review');
      await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(400);
      const eWork = await emptyOf('work'), wk = eWork ? eWork.head : '';
      expect(/^No tasks recorded yet$/.test(wk) && !!eWork.text && await p.locator('#view-work .w').count() === 0 && !(await sideways(p)), at('Work in an empty project says no tasks are recorded yet, and what comes next (' + JSON.stringify(eWork) + ')'));
      const ruled = e => !!e && e.kids === 2 && e.tag === 'H2' && !!e.head && !!e.text && e.h === '16px 22px 600 true' && e.t === '15px 22px 400 true' && e.gap === 4 && e.top === 0 && e.acts === 0;
      expect(ruled(eRev) && ruled(eWork), at('F62: empty states share one layout: a heading (16 px, 600), then what comes next 4 px under it (15 px), at the top of the tab, nothing to press (' + JSON.stringify([eRev, eWork]) + ')'));
      expect(((await p.locator('#n-review').textContent()) || '') === '' && ((await p.locator('#n-work').textContent()) || '') === '', at('an empty project counts nothing on its tabs'));
    } catch (e) { problems.push(at('stopped part-way: ' + String(e && e.message || e).split('\n').slice(0, 3).join(' / '))); await p.screenshot({ path: join(out, 'e3-empty-stopped.png') }).catch(() => {}); }
    await ctx.close().catch(() => {});
  }
  const flow = async (name, which, seed, fn) => {
    if (!runFlow(name)) return;
    if (!cards.length) { skipped.add('card for the trust flows'); return; }
    flowsRun.push(name);
    const serve = d => { page = (d ? withData(d) : html).replace('<head>', '<head>' + stub(which, false, seed)); };
    serve(null);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const p = await ctx.newPage(), at = what => name + ': ' + what;
    p.setDefaultTimeout(8000);
    p.on('pageerror', e => problems.push(at('page error: ' + e.message)));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|MEDIA_ERR|no supported source/i.test(m.text())) problems.push(at('console error: ' + m.text())); });
    try { await p.goto(base + '/#review'); await p.waitForTimeout(900); await fn(p, at, serve); }
    catch (e) { problems.push(at('stopped part-way: ' + String(e && e.message || e).split('\n').slice(0, 3).join(' / '))); await p.screenshot({ path: join(out, name + '-stopped.png') }).catch(() => {}); }
    await ctx.close().catch(() => {});
  };
  const pickIn = (p, c, x) => p.click(c.choices.length ? `${sel(c)} [data-act="choose"][data-choice="${x.id}"]` : `${tileSel(c, x)} [data-act="pick"]`);
  const firstOf = c => c.choices[0] || c.options[0];
  const subOf = t => (/, send ([a-z0-9]+)/.exec(t || '') || [])[1];
  const sendRec = (p, t) => p.evaluate(id => window.__doc('answers', id), DATA.round.id + '--send.' + subOf(t));
  // Work says only what is known: what the live record leaves out is said, and dropped work stays, with its reason,
  // counted and never alarming.
  await flow('k-figures', 'all', FRESH_SEED, async (p, at, serve) => {
    const day = n => new Date(Date.now() - n * 864e5).toISOString();
    const open = async (rounds, work, totals, tab) => {
      serve({ ...DATA, progress: { ...PROGRESS, rounds, work, totals, weekly: null, budgets: {} } });
      await p.goto(base + '/?k=' + Math.random() + '#' + tab); await p.waitForTimeout(900);
    };
    // Work: two dropped (one long ago), one under way, one done; the record left 14 out.
    const w = (id, status, more) => ({ id, title: 'Piece ' + id, status, updated: day(0.1), ...more });
    // b finished 9 days ago and was edited since; f is done with no record of when it finished.
    const work = [w('a', 'working'), w('b', 'done', { checks: { run: 2, passed: 2 }, ended: day(9) }), w('c', 'dropped', { reason: 'Too slow on **older** phones', context: 95, git: { branch: 'try/c', changes: { files: 3, added: 5, removed: 1 } } }), w('d', 'dropped', { reason: 'Not now', updated: day(9), ended: day(9) }), w('f', 'done', { checks: { run: 1, passed: 1 }, updated: day(9) })];
    await open([], work, { work: 18, rounds: 0 }, 'work');
    const g = await p.evaluate(() => { const s = document.querySelector('#view-work [data-group="dropped"]'), txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : ''); const r = s && s.querySelector('[data-id="c"]'); return { last: [...document.querySelectorAll('#view-work .group')].pop()?.dataset.group, head: txt(s && s.querySelector('h2')), row: txt(r), bold: !!r && !!r.querySelector('.w-note strong, .w-note b'), alarm: !!r && !!r.querySelector('[data-tone="bad"], [data-tone="warn"]'), fold: txt(s && s.querySelector('[data-id="d"][data-folded]')), glyph: s && s.querySelector('svg.g')?.dataset.s, foot: txt(document.querySelector('#view-work > .note-line')), tab: document.querySelector('#n-work').textContent, top: txt(document.querySelector('#summary')) }; });
    expect(g.last === 'dropped' && /^Dropped 2$/.test(g.head) && /Too slow on older phones/.test(g.row) && g.bold && !g.alarm && !/Not checked/.test(g.row) && g.glyph === 'dropped', at('dropped work stays, last, with its reason and no alarm (' + JSON.stringify(g) + ')'));
    expect(/Dropped .*9d ago|Dropped [A-Z]/.test(g.fold), at('work dropped more than a week ago folds to one line (' + JSON.stringify(g.fold) + ')'));
    expect(g.tab === '1' && /1 in progress/.test(g.top), at('dropped work is not counted as under way'));
    expect(/^Showing 5 of 18 pieces of work/.test(g.foot), at('Work says what it leaves out (' + JSON.stringify(g.foot) + ')'));
    // "Finished" is when it finished (ended), not the last edit: b folds a week after it finished though edited today,
    // and says that day; f, with no record of when it finished, says only when it was last updated.
    const fin = await p.evaluate(ninth => { const t = id => (document.querySelector('#view-work .w[data-id="' + id + '"][data-folded] .w-when')?.textContent || '').trim();
      return { b: t('b'), f: t('f'), day: new Date(ninth).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }; }, day(9));
    expect(fin.b.startsWith('Finished ' + fin.day + ',') && /^Done · updated /.test(fin.f) && !/Finished/.test(fin.f), at('a finished task says the day it finished, kept through later edits; one with no finish time says only when it was updated (' + JSON.stringify(fin) + ')'));
    expect(!(await sideways(p)), at('dropped work fits at phone width'));
    await p.screenshot({ path: join(out, 'k-work.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(200);
    await p.screenshot({ path: join(out, 'k-work-dark.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'light' });
  });
  // Relative times move on in place: the header's time and Work's rows say the new "1m ago" as each crosses its next
  // step (a minute; past the hour a row's time becomes its date), without the lists being drawn again: the same rows,
  // Details left open, focus kept, a time turned to its exact form staying so and turning back to the new words. A
  // finished piece still folds the moment its week is up.
  await flow('x-retime', 'all', FRESH_SEED, async (p, at, serve) => {
    const now = Date.now(), iso = ms => new Date(now - ms).toISOString(), WEEK = 7 * 864e5;
    const piece = (id, status, ago, more) => ({ id, title: 'Piece ' + id, status, updated: iso(ago), who: { kind: 'main', name: 'main' }, minutes: 5, ...more });
    const work = [piece('a', 'working', 10e3, { phase: 'checking', since: iso(5 * 60e3 + 10e3) }), piece('b', 'review', 58 * 60e3 + 30e3), piece('c', 'done', WEEK - 90e3, { ended: iso(WEEK - 90e3), checks: { run: 1, passed: 1 } })];
    serve({ ...DATA, progress: { ...PROGRESS, updated: iso(10e3), rounds: [], work, totals: { work: 3, rounds: 0 }, weekly: null, budgets: {} } });
    await p.clock.install({ time: now });
    await p.goto(base + '/?retime=1#work'); await p.waitForTimeout(1200);
    const mark = () => p.evaluate(() => { document.querySelectorAll('#view-work .w, #view-work .w-age time, .upd time').forEach(el => { el.__kept = 1; }); });
    await mark();
    await p.evaluate(() => { const d = document.querySelector('#view-work .w[data-id="a"] > details.more'); if (d) d.open = true; });
    // From the keyboard, so b's time has the focus in every engine (Safari's doesn't focus a button it clicks).
    await p.focus('#view-work .w[data-id="b"] .w-age [data-act="exact"]'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    const read = () => p.evaluate(() => { const t = id => document.querySelector('#view-work .w[data-id="' + id + '"] .w-age .tm'), up = [...document.querySelectorAll('.upd')].find(e => e.getClientRects().length);
      return { a: (t('a')?.querySelector('time')?.textContent || '').trim(), b: (t('b')?.querySelector('time')?.textContent || '').trim(), bOn: !!t('b')?.hasAttribute('data-on'), bRel: t('b')?.dataset.rel || '', head: (up?.textContent || '').replace(/\s+/g, ' ').trim(),
        kept: [...document.querySelectorAll('#view-work .w, #view-work .w-age time, .upd time')].every(el => el.__kept), open: !!document.querySelector('#view-work .w[data-id="a"] > details.more')?.open,
        focus: document.activeElement?.dataset.tm || '', cFolded: !!document.querySelector('#view-work .w[data-id="c"][data-folded]'),
        now: (document.querySelector('#view-work .w[data-id="a"] > .w-now [data-since] > [aria-hidden="true"]')?.textContent || '').trim() }; });
    const r0 = await read();
    expect(r0.a === 'just now' && /just now/.test(r0.head) && r0.bOn && r0.bRel === '58m ago' && !r0.cFolded && /^w:b@/.test(r0.focus), at('it starts at just now, b turned to its exact time and focused (' + JSON.stringify(r0) + ')'));
    await p.clock.fastForward(61e3); await p.waitForTimeout(300);
    const r1 = await read();
    expect(r0.now === '5m' && r1.now === '6m', at('how long a piece has been at its phase moves on with the minute (' + JSON.stringify([r0.now, r1.now]) + ')'));
    expect(r1.a === '1m ago' && /1m ago/.test(r1.head) && r1.bRel === '59m ago', at('a minute on, Work’s rows and the header say so (' + JSON.stringify(r1) + ')'));
    expect(r1.kept && r1.open && r1.bOn && /^w:b@/.test(r1.focus), at('and in place: the same rows and times, Details still open, b still exact and still focused (' + JSON.stringify(r1) + ')'));
    await p.clock.fastForward(60e3); await p.waitForTimeout(300);
    const r2 = await read();
    expect(r2.cFolded, at('a finished piece folds the moment its week is up (' + JSON.stringify(r2) + ')'));
    expect(!/ago/.test(r2.bRel) && /\d/.test(r2.bRel) && r2.bOn, at('past the hour, a row’s time becomes its date, its exact form kept (' + JSON.stringify(r2) + ')'));
    await p.click('#view-work .w[data-id="b"] .w-age [data-act="exact"]'); await p.waitForTimeout(200);
    const r3 = await read();
    expect(!r3.bOn && r3.b === r2.bRel, at('tapped again, it turns back to the new words (' + JSON.stringify(r3) + ')'));
    await mark(); await p.clock.fastForward(10 * 60e3); await p.waitForTimeout(300);
    const r4 = await read();
    expect(r4.a === '12m ago' && r4.kept, at('ten minutes more, drawn in place again (' + JSON.stringify(r4) + ')'));
  });
  // Numbers are honest wherever usage still shows: a figure that can't be true (below 0, or a share above 100%) is no
  // figure on Work and in the header's weekly-limit chip, never "Worked 0m", "-10" tokens, "-5%" or "250% full". A real
  // figure beside it still shows, so the check can't pass on a page that shows nothing.
  await flow('k-gaps', 'all', FRESH_SEED, async (p, at, serve) => {
    const day = n => new Date(Date.now() - n * 864e5).toISOString();
    const piece = (id, more) => ({ id, title: 'Piece ' + id, status: 'working', updated: day(0.1), who: { kind: 'main', name: 'main' }, ...more });
    const cases = [['a real figure', { minutes: 5, tokens: 12000, context: 95 }, 40, true], ['a figure below 0', { minutes: -5, tokens: -10, context: -3 }, -5, false],
      ['a share above 100%', { context: 250 }, 120, false]];
    for (const [name, figs, percent, shown] of cases) {
      serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work: [piece('g', figs)], totals: { work: 1, rounds: 0 }, weekly: { percent, at: day(0.1), resetsAt: day(-3) }, budgets: {} } });
      await p.goto(base + '/?g=' + Math.random() + '#work'); await p.waitForTimeout(900);
      // The raw record shows the record as it came, on purpose: what the row shows as a figure is what counts here.
      const w = await p.evaluate(() => ({ row: (() => { const r = document.querySelector('#view-work .w[data-id="g"]')?.cloneNode(true); r?.querySelectorAll('details.raw').forEach(d => d.remove()); return (r?.textContent || '').replace(/\s+/g, ' '); })(), top: (document.querySelector('#summary')?.textContent || '').replace(/\s+/g, ' ') }));
      expect(!!w.row && (shown ? /Worked 5m/.test(w.row) && /Memory 95% full/.test(w.row) && /40% of this week’s limit/.test(w.top)
        : !/Worked|Tokens|Memory|-10|−10|250/.test(w.row) && !/this week’s limit/.test(w.top)),
        at(name + (shown ? ' shows' : ' shows as none') + ' on Work and in the header (' + JSON.stringify(w) + ')'));
    }
  });
  // Time and cost on Work, beside the work (the owner, 19 Dec: "put the Insights ideas on Work, beside the cost"). Rounds
  // are made here, oldest first, as sync writes them; a few hours apart so the times are plain.
  const costRound = (i, more) => {
    const day = n => new Date(Date.now() - n * 864e5).toISOString();
    return { id: 'r' + i, title: 'Round ' + i, current: false, started: day(11 - 2 * i), published: day(11 - 2 * i - 0.1), answered: day(11 - 2 * i - 0.5),
      tokens: 100000 * i, tokensMissing: 0, agents: [], agentMinutes: null, listUsd: 2 * i, listMissing: 0, asked: 3, pieces: 1, break: null,
      usageStart: 10 * i, usageEnd: 10 * i + 4, usd: null, note: '', cache: null, autoMode: null, ...more };
  };
  const costOf = p => p.evaluate(() => {
    const s = document.querySelector('#view-work section[data-k="cost"]'), txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const row = k => {
      const r = s && s.querySelector('.stat[data-m="' + k + '"]'), sp = r && r.querySelector('svg.spark');
      return r ? { text: txt(r), value: txt(r.querySelector('.stat-v')), tone: r.querySelector('.stat-v')?.dataset.tone || '', spark: sp ? sp.getAttribute('aria-label') : '',
        lines: r.querySelectorAll('svg.spark polyline').length, dots: r.querySelectorAll('svg.spark circle.dot').length, end: r.querySelectorAll('svg.spark circle.end').length } : null;
    };
    return { on: !!s, head: txt(s && s.querySelector('h2')), say: txt(s && s.querySelector('.say')), afterWork: !!s && !s.nextElementSibling?.matches('.group'),
      prep: row('prep'), wait: row('wait'), tokens: row('tokens'), weekly: row('weekly'), list: row('list'), think: row('think'), cache: row('cache'), auto: row('auto'),
      values: [...(s ? s.querySelectorAll('.stat-v') : [])].map(txt), lines: [...(s ? s.querySelectorAll('.rounds-c > li') : [])].map(txt) };
  });
  const openCost = async (p, serve, rounds, q) => {
    serve({ ...DATA, progress: { ...PROGRESS, rounds, totals: { ...(PROGRESS.totals || {}), rounds: rounds.length }, weekly: null, budgets: {} } });
    await p.goto(base + '/?' + q + '=' + Math.random() + '#work'); await p.waitForTimeout(900);
    return costOf(p);
  };
  // Every round's time and cost, one line each, the newest measure by measure with the recent rounds as a sparkline.
  // A missing figure is never a 0: a round with no figure breaks the line (a figure alone between gaps is a dot, the
  // newest marked only when it has one), says why where the figure can't be true, and is never shown as 0.
  await flow('v-cost', 'all', FRESH_SEED, async (p, at, serve) => {
    const rounds = [costRound(1), costRound(2, { tokens: null, tokensMissing: 1 }), costRound(3, { usageStart: 40, usageEnd: 30 }), costRound(4),
      costRound(5, { current: true, answered: null, usageEnd: null, tokens: 900000 })];
    let c = await openCost(p, serve, rounds, 'cost');
    expect(c.on && c.head === 'Time and cost' && c.afterWork, at('Work has a Time and cost section after the work (' + JSON.stringify([c.on, c.head, c.afterWork]) + ')'));
    expect(!!c.tokens && c.tokens.value === '900k' && c.tokens.lines === 1 && c.tokens.dots === 1 && c.tokens.end === 1 && /^The last 5 rounds, 1 without a figure/.test(c.tokens.spark),
      at('agent tokens: this round’s figure, and a sparkline that breaks where a round has none (' + JSON.stringify(c.tokens) + ')'));
    expect(!!c.weekly && c.weekly.value === 'Not yet' && c.weekly.end === 0 && /2 without a figure/.test(c.weekly.spark) && /Round 3 has no figure: the weekly limit reset during it/.test(c.weekly.text),
      at('the weekly limit: not yet for a round still going, and a reset round has no figure, with why (' + JSON.stringify(c.weekly) + ')'));
    expect(!!c.prep && c.prep.value === '2h 24m' && !!c.list && c.list.value === '$10.00' && /not what you paid/.test(c.list.text), at('time to prepare and the list price, with what the list price is (' + JSON.stringify([c.prep, c.list]) + ')'));
    expect(!c.values.some(v => /^(0|0%|0m|\$0\.00)$/.test(v)), at('no missing figure shows as 0 (' + JSON.stringify(c.values) + ')'));
    expect(c.lines.length === 5 && /^Round 5\b/.test(c.lines[0]) && /^Round 1\b/.test(c.lines[4]) && !/\b0 tokens|tokens: 0/.test(c.lines[3]) && /tokens not recorded/i.test(c.lines[3]),
      at('one line per round, newest first; a round without its tokens says so, never 0 (' + JSON.stringify(c.lines) + ')'));
    expect(/Round 5/.test(c.say), at('a sentence says how this round compares with the usual (' + c.say + ')'));
    expect(!(await sideways(p)), at('Time and cost fits at phone width'));
    await p.evaluate(() => document.querySelector('#view-work section[data-k="cost"]')?.scrollIntoView());
    await p.screenshot({ path: join(out, 'v-cost.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(200);
    await p.screenshot({ path: join(out, 'v-cost-dark.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'light' });
    c = await openCost(p, serve, [], 'none');
    expect(!c.on, at('with no round recorded there is no Time and cost section, rather than zeros'));
    // A start sync took from when the last answers came in is a likely start, not a recorded one (a weekend between the
    // answers and the next round's work would read as time spent preparing): it says so, and isn't weighed against the
    // usual or a budget, or named in the sentence on what moved.
    const slow = g => [costRound(1), costRound(2), costRound(3), costRound(4, { current: true, started: new Date(Date.now() - 4 * 864e5).toISOString(), startedGuessed: g })];
    c = await openCost(p, serve, slow(false), 'slow');
    expect(!!c.prep && /above usual/i.test(c.prep.text) && /longer to prepare/.test(c.say), at('a recorded start far from the usual is marked (' + JSON.stringify([c.prep, c.say]) + ')'));
    c = await openCost(p, serve, slow(true), 'guessed');
    expect(!!c.prep && /from when the last answers came in/i.test(c.prep.text) && !/usual|budget/i.test(c.prep.text) && !/prepare/.test(c.say),
      at('a start taken from the last answers says so and is never marked (' + JSON.stringify([c.prep, c.say]) + ')'));
  });
  // The prompt cache, from the transcripts the costs already read: the share of input read from the cache,
  // the misses, the likely cause of the last one and whether the main session's cache is still warm. A round with no
  // transcript read has no cache figure, never 0%.
  await flow('v-cache', 'all', FRESH_SEED, async (p, at, serve) => {
    const soon = new Date(Date.now() + 30 * 60e3).toISOString(), ago = new Date(Date.now() - 30 * 60e3).toISOString();
    const cache = (more) => ({ read: 40000, written: 51350, input: 0, misses: 4, causes: { compacted: 1, idle: 1, model: 1 }, lastMiss: { at: ago, cause: 'model', who: 'review' }, agents: 1, missing: 1, warmUntil: soon, ...more });
    const rounds = more => [costRound(1, { cache: cache({ read: 90000, written: 10000 }) }), costRound(2), costRound(3, { cache: cache({ read: 80000, written: 20000 }) }), costRound(4, { current: true, cache: cache(more) })];
    let c = await openCost(p, serve, rounds({}), 'cache');
    expect(!!c.cache && c.cache.value === '44%' && /Prompt cache/.test(c.cache.text) && /4 misses/.test(c.cache.text) && /likely because the model changed/.test(c.cache.text) && /Warm until/.test(c.cache.text) && /1 agent not read from a transcript/.test(c.cache.text) && /1 without a figure/.test(c.cache.spark),
      at('the prompt cache: share read from it, misses, the last one’s likely cause, warm, and what wasn’t read (' + JSON.stringify(c.cache) + ')'));
    c = await openCost(p, serve, rounds({ warmUntil: ago, lastMiss: { at: ago, cause: null, who: 'Main session' } }), 'cold');
    expect(!!c.cache && /Cold since/.test(c.cache.text) && /cause of the last isn’t known/.test(c.cache.text), at('a cache past its life says cold, and an unknown cause says so (' + JSON.stringify(c.cache) + ')'));
    // With the page left open, Warm until turns to Cold since when the cache's life runs out, with no new record.
    await p.clock.install({ time: Date.now() });
    c = await openCost(p, serve, rounds({ warmUntil: new Date(Date.now() + 90e3).toISOString() }), 'cooling');
    await p.clock.fastForward(120e3); await p.waitForTimeout(300);
    const cold = await costOf(p);
    expect(/Warm until/.test(c.cache?.text) && /Cold since/.test(cold.cache?.text), at('a cache left open turns cold when its life runs out (' + JSON.stringify([c.cache?.text, cold.cache?.text]) + ')'));
    c = await openCost(p, serve, [costRound(1), costRound(2, { current: true })], 'nocache');
    expect(c.on && !c.cache && !c.values.some(v => /^0%$/.test(v)), at('no transcript read: no cache row, never 0% (' + JSON.stringify(c.values) + ')'));
  });
  // Thinking, beside the round's cost: how many of the output tokens went on hidden thinking, apart from the visible
  // answer, from the transcripts the costs read (Claude Code's records give it per call). It sits right after the list
  // price; what wasn't read says so, and a round with nothing read has no figure, never 0.
  await flow('v-think', 'all', FRESH_SEED, async (p, at, serve) => {
    const think = more => ({ tokens: 48000, output: 77000, agents: 2, missing: 1, calls: 3, ...more });
    const rounds = more => [costRound(1, { thinking: think({ tokens: 30000, output: 60000, missing: 0, calls: 0 }) }), costRound(2), costRound(3, { thinking: think({ tokens: 20000, output: 50000 }) }), costRound(4, { current: true, thinking: more === null ? null : think(more) })];
    let c = await openCost(p, serve, rounds({}), 'think');
    const order = await p.evaluate(() => [...document.querySelectorAll('#view-work section[data-k="cost"] .stat')].map(r => r.dataset.m));
    expect(!!c.think && c.think.value === '48k' && /Thinking/.test(c.think.text) && /62% of 77k output tokens/.test(c.think.text) && /hidden/i.test(c.think.text)
      && /At least: 1 agent with no thinking figure/.test(c.think.text) && /3 calls didn’t report it/.test(c.think.text) && /1 without a figure/.test(c.think.spark),
      at('thinking: its tokens, its share of the output, and what wasn’t read (' + JSON.stringify(c.think) + ')'));
    await p.evaluate(() => document.querySelector('#view-work section[data-k="cost"] .stat[data-m="think"]')?.scrollIntoView({ block: 'center' }));
    await p.screenshot({ path: join(out, 'v-think.png') });
    expect(!(await sideways(p)), at('Time and cost with thinking fits at phone width'));
    expect(order.indexOf('think') === order.indexOf('list') + 1, at('thinking sits beside the round’s cost, right after the list price (' + JSON.stringify(order) + ')'));
    expect(/Round 4\b.*on thinking/.test(c.lines[0]) && /Round 2\b.*Thinking not recorded/.test(c.lines[2]), at('each round’s line says its thinking, or that it wasn’t recorded (' + JSON.stringify(c.lines) + ')'));
    c = await openCost(p, serve, rounds({ tokens: 0, output: 900, missing: 0, calls: 0 }), 'think0');
    expect(!!c.think && c.think.value === '0' && /0% of 900 output tokens/.test(c.think.text) && !/At least/.test(c.think.text), at('a real 0, every call read, is a figure like any other (' + JSON.stringify(c.think) + ')'));
    c = await openCost(p, serve, rounds(null), 'think-none');
    expect(!!c.think && c.think.value === 'Not yet' && !c.values.some(v => /^0%?$/.test(v)), at('a round still going with no thinking read yet says Not yet, never 0 (' + JSON.stringify(c.think) + ')'));
    c = await openCost(p, serve, rounds(null).map(r => ({ ...r, current: false })), 'think-over');
    expect(!!c.think && c.think.value === 'Not recorded' && !c.values.some(v => /^0%?$/.test(v)), at('a round over with no thinking read says Not recorded, never 0 (' + JSON.stringify(c.think) + ')'));
    c = await openCost(p, serve, [costRound(1), costRound(2, { current: true })], 'nothink');
    expect(c.on && !c.think, at('no round with thinking read: no thinking row (' + JSON.stringify(c.values) + ')'));
  });
  // The auto mode server's row, as /status shows it: Enabled while the server's checks decide; Disabled once the
  // session falls back to its own classifier requests, billed as token usage. Nothing read, no row.
  // Round by round is Time and cost's own Details: a piece of work whose id is "rounds" opening its Details leaves it
  // closed, and Work's Details left open don't make it start open.
  await flow('v-rounds-key', 'all', FRESH_SEED, async (p, at, serve) => {
    const work = n => [{ id: 'rounds', title: 'Piece rounds', status: 'working', updated: new Date(Date.now() - 60e3).toISOString(), who: { kind: 'main', name: 'main' }, summary: 'What it did ' + n, minutes: 12 }];
    const rec = n => ({ ...PROGRESS, round: DATA.round.id, updated: new Date(Date.now() + n).toISOString(), seq: (PROGRESS.seq || 0) + n, rounds: [costRound(1), costRound(2, { current: true })], work: work(n), totals: { work: 1, rounds: 2 }, weekly: null, budgets: {} });
    serve({ ...DATA, progress: rec(0) });
    await p.goto(base + '/?rk=1#work'); await p.waitForTimeout(900);
    const look = () => p.evaluate(() => { const r = document.querySelector('#view-work .w[data-id="rounds"] > details.more'), c = document.querySelector('#view-work section[data-k="cost"] details.more'); return { row: r ? r.open : null, rounds: c ? c.open : null }; });
    const g0 = await look();
    await p.click('#view-work .w[data-id="rounds"] > details.more > summary'); await p.waitForTimeout(300);
    await p.evaluate(r => window.__write('progress', 'now', r), rec(1000)); await p.waitForTimeout(700);
    const g1 = await look();
    await p.reload(); await p.waitForTimeout(1200);
    const g2 = await look();
    expect(g0.row === false && g0.rounds === false && g1.row === true && g1.rounds === false && g2.row === true && g2.rounds === false,
      at('opening a piece’s Details, its id "rounds", leaves Round by round closed on a redraw and on the next visit (' + JSON.stringify({ before: g0, redrawn: g1, reloaded: g2 }) + ')'));
  });
  await flow('v-automode', 'all', FRESH_SEED, async (p, at, serve) => {
    const at0 = new Date(Date.now() - 3600e3).toISOString();
    let c = await openCost(p, serve, [costRound(1), costRound(2, { current: true, autoMode: { server: 'disabled', at: at0 } })], 'auto');
    expect(!!c.auto && c.auto.value === 'Disabled' && c.auto.tone === 'warn' && /Auto mode server/.test(c.auto.text) && /billed as token usage/.test(c.auto.text), at('Disabled says the classifier requests are billed, in amber (' + JSON.stringify(c.auto) + ')'));
    c = await openCost(p, serve, [costRound(1), costRound(2, { current: true, autoMode: { server: 'enabled', at: at0 } })], 'auto-on');
    expect(!!c.auto && c.auto.value === 'Enabled' && !c.auto.tone && /server’s checks/.test(c.auto.text), at('Enabled says the server’s checks decide (' + JSON.stringify(c.auto) + ')'));
    c = await openCost(p, serve, [costRound(1, { autoMode: { server: 'disabled', at: at0 } }), costRound(2, { current: true })], 'auto-none');
    expect(c.on && !c.auto, at('a round with no reading has no auto mode row: an older round’s reading is not this one’s'));
  });
  // Checks tied to a revision: a recorded run against the branch head shows green; once the branch has moved on (the
  // built/live work data says checksStale), the green ✓ is replaced by "Checked at <rev>; branch has moved on", with
  // the same words in Details; a stale failing run stays red and says it is stale. Never a hard block.
  await flow('k-checks-stale', 'all', FRESH_SEED, async (p, at, serve) => {
    const day = n => new Date(Date.now() - n * 864e5).toISOString();
    const head = '4c1e9b2' + '0'.repeat(33);
    const piece = (id, more) => ({ id, title: 'Piece ' + id, status: 'review', updated: day(0.1), who: { kind: 'main', name: 'main' },
      git: { branch: 'feat', head, exists: true }, ...more });
    const checks = (rev, passed) => ({ run: 3, passed, what: 'Unit tests', where: 'Node 22', rev, at: day(0.2) });
    const work = [piece('fresh', { checks: checks('4c1e9b2', 3) }),
      piece('old', { checks: checks('9f3e2a1', 3), checksStale: true }),
      piece('old-failed', { checks: checks('9f3e2a1', 1), checksStale: true })];
    serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: 3, rounds: 0 }, weekly: null, budgets: {} } });
    await p.goto(base + '/?stale=1#work'); await p.waitForTimeout(900);
    const read = () => p.evaluate(() => Object.fromEntries(['fresh', 'old', 'old-failed'].map(id => {
      const row = document.querySelector(`#view-work .w[data-id="${id}"]`), chip = row && row.querySelector(':scope > .w-chips .chip.checks');
      return [id, { chip: chip ? chip.textContent.replace(/\s+/g, ' ').trim() : '', tone: chip ? chip.dataset.tone || '' : '', stale: !!chip && chip.classList.contains('stale'), green: !!chip && !!chip.querySelector('svg use[href="#i-check"]') }];
    })));
    let got = await read();
    expect(got.fresh.chip === '3 of 3 checks passed' && got.fresh.tone === 'good' && got.fresh.green && !got.fresh.stale, at('checks at the branch head stay green (' + JSON.stringify(got.fresh) + ')'));
    expect(got.old.chip === 'Checked at 9f3e2a1; branch has moved on' && got.old.tone === 'warn' && got.old.stale && !got.old.green, at('stale green checks drop the ✓ for “Checked at <rev>; branch has moved on” (' + JSON.stringify(got.old) + ')'));
    expect(got['old-failed'].chip === '2 of 3 checks failed' && got['old-failed'].tone === 'bad', at('a stale failing run stays red, never green (' + JSON.stringify(got['old-failed']) + ')'));
    await p.evaluate(() => { document.querySelector('#view-work .w[data-id="old"] > details.more').open = true; document.querySelector('#view-work .w[data-id="old-failed"] > details.more').open = true; });
    const details = await p.evaluate(() => Object.fromEntries(['old', 'old-failed'].map(id => [id, (document.querySelector(`#view-work .w[data-id="${id}"] > details.more .facts`)?.textContent || '').replace(/\s+/g, ' ').trim()])));
    expect(/Checked at 9f3e2a1; branch has moved on/.test(details.old) && !/Revision 9f3e2a1/.test(details.old), at('Details says the run is stale and at which revision (' + details.old + ')'));
    expect(/Checked at 9f3e2a1; branch has moved on/.test(details['old-failed']) && /1 of 3 checks passed/.test(details['old-failed']), at('Details keeps the failing tally beside the stale line (' + details['old-failed'] + ')'));
    // Insights is gone (the owner, round 4); a stale pass is never green in Details either: its result is amber.
    const heads = await p.evaluate(() => Object.fromEntries(['old', 'old-failed'].map(id => [id, document.querySelector(`#view-work .w[data-id="${id}"] > details.more .ck-head`)?.dataset.tone || ''])));
    expect(heads.old === 'warn' && heads['old-failed'] === 'bad', at('in Details a stale pass is amber, never green, and a stale failure stays red (' + JSON.stringify(heads) + ')'));
    serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: 3, rounds: 0 }, weekly: null, budgets: {} } });
    await p.goto(base + '/?stale=3#work'); await p.waitForTimeout(900);
    // The same fact in a live record from the db, without a republish.
    const live = piece('live-old', { checks: checks('1111111', 3), checksStale: true });
    await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, round: DATA.round.id, updated: new Date(Date.now() + 1000).toISOString(), seq: (PROGRESS.seq || 0) + 1000,
      rounds: [], work: [...work, live], totals: { work: 4, rounds: 0 }, weekly: null, budgets: {} });
    await p.waitForTimeout(500);
    const liveRow = await p.evaluate(() => { const row = document.querySelector('#view-work .w[data-id="live-old"]'), chip = row && row.querySelector(':scope > .w-chips .chip.checks'); return { chip: chip ? chip.textContent.replace(/\s+/g, ' ').trim() : '', tone: chip ? chip.dataset.tone || '' : '', green: !!chip && !!chip.querySelector('svg use[href="#i-check"]') }; });
    expect(liveRow.chip === 'Checked at 1111111; branch has moved on' && liveRow.tone === 'warn' && !liveRow.green, at('a live record with checksStale shows the stale state too (' + JSON.stringify(liveRow) + ')'));
    await p.screenshot({ path: join(out, 'k-checks-stale.png'), fullPage: true });
  });
  // Changed files say how each changed: a letter in its own column (A, M, D, R), its word heard and on hover, a renamed
  // file naming where it came from; Details' Changes counts each kind in words. Data from before statuses were read
  // shows no letter and no counts (unknown is never guessed), except a file git called gone, which is deleted.
  await flow('k-file-status', 'all', FRESH_SEED, async (p, at, serve) => {
    const day = n => new Date(Date.now() - n * 864e5).toISOString();
    const f = (path, status, more) => ({ path, added: 3, removed: 1, ...(status ? { status } : {}), ...more });
    const piece = (id, changes) => ({ id, title: 'Piece ' + id, status: 'working', updated: day(0.1), git: { branch: 'feat/' + id, exists: true, changes } });
    const work = [piece('st', { files: 5, added: 15, removed: 5, statuses: { added: 1, modified: 2, deleted: 1, renamed: 1 },
        list: [f('src/list/CardList.tsx', 'modified'), f('src/list/motion.ts', 'added'), f('src/list/old/Legacy.ts', 'deleted', { gone: true }),
          f('src/list/Row.tsx', 'renamed', { from: 'src/list/old/Row.tsx' }), f('README.md', 'modified')] }),
      piece('old', { files: 3, added: 9, removed: 3, list: [f('a.ts'), f('b.ts', null, { gone: true }), f('c.ts')] })];
    serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: 2, rounds: 0 }, weekly: null, budgets: {} } });
    await p.goto(base + '/?fs=1#work'); await p.waitForTimeout(900);
    await p.evaluate(() => document.querySelectorAll('#view-work .w > details.more, #view-work details.files').forEach(d => { d.open = true; }));
    await p.waitForTimeout(200);
    const read = id => p.evaluate(id => {
      const d = document.querySelector(`#view-work details.files[data-id="${id}"]`), txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
      const ch = [...document.querySelectorAll(`#view-work .w[data-id="${id}"] > details.more .facts > li`)].find(li => /Changes/.test(li.querySelector('.k').textContent));
      // The visible label only: the hidden "in <title>" a screen reader hears is x-details' to check.
      const shown = el => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('.vh').forEach(v => v.remove()); return txt(c); };
      return { sum: shown(d && d.querySelector('summary')), kinds: txt(ch && ch.querySelector('.kinds')), rows: [...(d ? d.querySelectorAll(':scope > ul > li:not(.more)') : [])].map(li => {
        const st = li.querySelector('.st'), shown = st && st.querySelector('[aria-hidden="true"]'), heard = st && st.querySelector('.vh'), r = st && st.getBoundingClientRect();
        return { letter: txt(shown), word: txt(heard), title: st ? st.title : '', tone: st ? st.dataset.st || '' : '', colour: st ? getComputedStyle(st).color : '', x: r ? Math.round(r.left) : null, w: r ? Math.round(r.width) : 0 };
      }) };
    }, id);
    const st = await read('st'), old = await read('old');
    expect(st.kinds === '1 added, 2 modified, 1 deleted, 1 renamed' && st.sum === '5 files changed', at('Changes counts each kind in words, under the file count (' + JSON.stringify([st.kinds, st.sum]) + ')'));
    expect(JSON.stringify(st.rows.map(r => r.letter)) === '["M","A","D","R","M"]', at('each file shows its letter (' + JSON.stringify(st.rows.map(r => r.letter)) + ')'));
    expect(JSON.stringify(st.rows.map(r => r.word)) === '["Modified","Added","Deleted","Renamed from src/list/old/Row.tsx","Modified"]' && st.rows.every(r => r.title === r.word),
      at('each letter is heard and shown on hover as its word; a renamed file says where it came from (' + JSON.stringify(st.rows.map(r => [r.word, r.title])) + ')'));
    expect(JSON.stringify(st.rows.map(r => r.tone)) === '["modified","added","deleted","renamed","modified"]' && new Set(st.rows.slice(0, 4).map(r => r.colour)).size === 4,
      at('each kind has its own tone, drawn in its own colour (' + JSON.stringify(st.rows.map(r => [r.tone, r.colour])) + ')'));
    expect(st.rows.every(r => r.x !== null && r.x === st.rows[0].x && r.w >= 12), at('the letters stand in one column (' + JSON.stringify(st.rows.map(r => [r.x, r.w])) + ')'));
    expect(old.sum === '3 files changed' && old.kinds === '', at('without statuses there are no counts, never guessed (' + JSON.stringify([old.kinds, old.sum]) + ')'));
    expect(JSON.stringify(old.rows.map(r => r.letter)) === '["","D",""]', at('without statuses only a file git called gone says Deleted (' + JSON.stringify(old.rows.map(r => r.letter)) + ')'));
    expect(!(await sideways(p)), at('the letters fit at phone width'));
    await p.screenshot({ path: join(out, 'k-file-status.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(200);
    await p.screenshot({ path: join(out, 'k-file-status-dark.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'light' });
  });
  // The exact commit: Details names the branch's latest commit by its short id, with Copy (the whole id) and how old it
  // is; checks recorded at that commit say so, and a run's long id reads short. Nothing shows where no head is known.
  await flow('k-commit', 'all', FRESH_SEED, async (p, at, serve) => {
    const day = n => new Date(Date.now() - n * 864e5).toISOString();
    const head = '4c1e9b2' + 'd'.repeat(33), older = '9f3e2a1' + 'e'.repeat(33);
    const checks = (rev, more) => ({ run: 3, passed: 3, what: 'Unit tests', where: 'Node 22', rev, at: day(0.05), ...more });
    const piece = (id, git, more) => ({ id, title: 'Piece ' + id, status: 'review', updated: day(0.01), git: { branch: 'feat/' + id, exists: true, ...git }, ...more });
    const work = [piece('c', { head, ahead: 1, lastCommit: new Date(Date.now() - 2 * 3600e3).toISOString() }, { checks: checks('4c1e9b2'), checksAt: 'head' }),
      piece('s', { head, lastCommit: day(0.2) }, { checks: checks(older), checksStale: true }),
      // Evidence that was reasoned, not run, and a review's findings: each row keeps a glyph of its own beside them.
      piece('n', {}, { checks: checks('release build'), evidence: { state: 'inferred', how: 'From the code' }, findings: { found: 2, fixed: 1 } }),
      // Finished, then edited an hour later: its Finished and Updated rows both show, each with its own glyph.
      piece('f', {}, { status: 'done', ended: day(0.06), updated: day(0.01) })];
    serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: 4, rounds: 0 }, weekly: null, budgets: {} } });
    await p.goto(base + '/?commit=1#work'); await p.waitForTimeout(900);
    await p.evaluate(() => document.querySelectorAll('#view-work .w > details.more').forEach(d => { d.open = true; }));
    await p.waitForTimeout(200);
    const facts = id => p.evaluate(id => Object.fromEntries([...document.querySelectorAll(`#view-work .w[data-id="${id}"] > details.more .facts > li`)].map(li => {
      const b = li.querySelector('button'), r = b && b.getBoundingClientRect();
      // Checks' facts are rows of their own (0.6, round 4): each by its label.
      const ck = Object.fromEntries([...li.querySelectorAll('.ck > li')].map(r => [r.querySelector('.ck-k').textContent.trim(), r.querySelector('.ck-v').textContent.replace(/\s+/g, ' ').trim()]));
      return [li.querySelector('.k').textContent.trim(), { v: li.querySelector('.v').textContent.replace(/\s+/g, ' ').trim(), ck, code: li.querySelector('.v code')?.textContent || '',
        btn: b ? { act: b.dataset.act || '', name: b.getAttribute('aria-label') || b.textContent.trim(), h: Math.round(r.height) } : null }];
    })), id);
    const c = await facts('c'), s = await facts('s'), n = await facts('n'), f = await facts('f');
    const cm = c.Commit || {};
    // Its age as round 4 asked: "12m ago" within the hour, then a date and time, never "yesterday"; two hours ago is a date,
    // with its year when that isn't this one (two hours ago, just after New Year).
    const twoAgo = new Date(work[0].git.lastCommit);
    const cmWant = await p.evaluate(t => { const d = new Date(t); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }, twoAgo.getTime());
    expect(cm.code === '4c1e9b2' && cm.v.includes('Committed ' + cmWant), at('Details names the latest commit by its short id and when it was made (' + JSON.stringify({ cm, want: cmWant }) + ')'));
    expect(cm.btn && cm.btn.act === 'copy-commit' && /^Copy/.test(cm.btn.name) && cm.btn.h >= 44, at('a Copy button, 44 px tall on a phone (' + JSON.stringify(cm.btn) + ')'));
    expect(!n.Commit, at('no head known, no commit row (' + JSON.stringify(Object.keys(n)) + ')'));
    expect(((c.Checks || {}).ck || {}).Revision === 'At the latest commit 4c1e9b2', at('checks at the latest commit say so on their Revision row (' + JSON.stringify(c.Checks) + ')'));
    expect(/Checked at 9f3e2a1; branch has moved on/.test((s.Checks || {}).v || '') && !(s.Checks || {}).v.includes(older), at('a long run id reads short in Details (' + JSON.stringify(s.Checks) + ')'));
    expect(((n.Checks || {}).ck || {}).Revision === 'release build', at('a run named in words stays in words (' + JSON.stringify(n.Checks) + ')'));
    // Each property row carries its own icon: two rows with one glyph tell nothing apart.
    const twins = await p.evaluate(() => [...document.querySelectorAll('#view-work .w > details.more .facts')].flatMap(f => {
      const ids = [...f.querySelectorAll(':scope > li > .k use')].map(u => u.getAttribute('href'));
      return ids.filter((h, i) => ids.indexOf(h) !== i);
    }));
    expect(!!n.Evidence && !!n.Review, at('the piece with evidence and a review shows both rows (' + JSON.stringify(Object.keys(n)) + ')'));
    expect(!!f.Finished && !!f.Updated, at('the piece finished and edited later shows both its Finished and Updated rows (' + JSON.stringify(Object.keys(f)) + ')'));
    expect(!twins.length, at('no two property rows share an icon (' + JSON.stringify(twins) + ')'));
    const chip = await p.evaluate(() => (document.querySelector('#view-work .w[data-id="s"] > .w-chips .chip.checks')?.textContent || '').replace(/\s+/g, ' ').trim());
    expect(chip === 'Checked at 9f3e2a1; branch has moved on', at('a long run id reads short on the chip (' + JSON.stringify(chip) + ')'));
    // Copy puts the whole id on the clipboard and says so.
    await p.evaluate(() => { window.__copied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copied = t; } } }); });
    await p.click('#view-work .w[data-id="c"] [data-act="copy-commit"]'); await p.waitForTimeout(300);
    const got = await p.evaluate(() => ({ copied: window.__copied, toast: (document.querySelector('#toast')?.textContent || '').trim() }));
    expect(got.copied === head && /Copied/.test(got.toast), at('Copy puts the whole commit id on the clipboard and says so (' + JSON.stringify(got) + ')'));
    // Where the clipboard is refused, the whole id is shown selected, to copy by hand: never a false "Copied".
    await p.waitForFunction(() => !document.querySelector('#toast').classList.contains('on'), null, { timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(300);
    // The narrowest phone: the whole id shown in place never squeezes Copy or pushes its label out of the button.
    const size = p.viewportSize(); await p.setViewportSize({ width: 320, height: size.height }); await p.waitForTimeout(200);
    const copyBox = () => p.evaluate(() => {
      const b = document.querySelector('#view-work .w[data-id="c"] [data-act="copy-commit"]'), r = b.getBoundingClientRect(), v = b.closest('.v').getBoundingClientRect();
      const kids = [...b.children].map(k => k.getBoundingClientRect());
      return { w: Math.round(r.width), fits: b.scrollWidth <= b.clientWidth + 1 && kids.every(k => k.left >= r.left - 1 && k.right <= r.right + 1) && r.right <= v.right + 1 };
    });
    const wide = await copyBox();
    // Where the clipboard is refused but the page may copy its own selection, it does, and says so.
    await p.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('no clipboard here'); } } }); document.execCommand = c => c === 'copy' && (window.__exec = String(getSelection()), true); });
    await p.click('#view-work .w[data-id="c"] [data-act="copy-commit"]'); await p.waitForTimeout(300);
    const exec = await p.evaluate(() => ({ copied: window.__exec || null, toast: (document.querySelector('#toast')?.textContent || '').trim() }));
    expect(exec.copied === head && /^Copied/.test(exec.toast), at('a refused clipboard copies the selected id itself where it can (' + JSON.stringify(exec) + ')'));
    await p.waitForFunction(() => !document.querySelector('#toast').classList.contains('on'), null, { timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(300);
    await p.evaluate(() => { document.execCommand = () => false; });
    await p.click('#view-work .w[data-id="c"] [data-act="copy-commit"]'); await p.waitForTimeout(300);
    const hand = await p.evaluate(() => ({ sel: String(getSelection()), toast: (document.querySelector('#toast')?.textContent || '').trim() }));
    expect(hand.sel === head && !/^Copied/.test(hand.toast) && /select/i.test(hand.toast), at('a refused clipboard selects the whole id instead (' + JSON.stringify(hand) + ')'));
    const narrow = await copyBox();
    expect(narrow.fits && narrow.w >= wide.w, at('Copy keeps its width and its label beside the whole id at 320 px (' + JSON.stringify({ wide, narrow }) + ')'));
    await p.setViewportSize(size); await p.waitForTimeout(200);
    expect(!(await sideways(p)), at('the commit row fits at phone width'));
    await p.screenshot({ path: join(out, 'k-commit.png'), fullPage: true });
  });
  // What a piece is doing now and how far it has got, from the record only: a stable word for the phase (Running checks,
  // Editing), the step it is on and how long it has been at it, while it is in progress or being checked; a bar only
  // from real counts, saying what it counts, done and failed, heard as a progress bar with its values. Nothing turns,
  // nothing is guessed: no phase, no line; no counts, no bar; a stuck piece says no phase.
  await flow('k-now', 'all', FRESH_SEED, async (p, at, serve) => {
    const ago = m => new Date(Date.now() - m * 60e3).toISOString();
    const piece = (id, status, more) => ({ id, title: 'Piece ' + id, status, updated: ago(1), who: { kind: 'subagent', name: id }, ...more });
    const work = [piece('run', 'working', { phase: 'checking', step: '`node check_page.mjs --only k-now`', since: ago(12), progress: { done: 3, total: 5, of: 'films', failed: 1 } }),
      piece('rev', 'review', { phase: 'reviewing', since: ago(150) }),
      piece('stk', 'stuck', { phase: 'editing', step: 'src/list.ts', since: ago(30), progress: { done: 1, total: 4, of: 'steps' } }),
      piece('end', 'done', { ended: ago(5), checks: { run: 2, passed: 2, what: 'Unit tests', where: 'Node 22' }, progress: { done: 5, total: 5, of: 'films' } }),
      piece('bare', 'working', { phase: 'juggling', progress: { done: 7, total: 5, of: 'films' } })];
    serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: work.length, rounds: 0 }, weekly: null, budgets: {} } });
    await p.goto(base + '/?now=1#work'); await p.waitForTimeout(900);
    const read = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view-work .w[data-id]')].map(r => {
      const now = r.querySelector(':scope > .w-now'), bar = r.querySelector(':scope > .w-prog'), txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
      const shown = el => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('.vh').forEach(v => v.remove()); return txt(c); };
      const fill = bar && bar.querySelector('.fill'), track = bar && bar.querySelector('.bar'), fail = bar && bar.querySelector('.fail');
      return [r.dataset.id, { now: shown(now), code: txt(now && now.querySelector('code')), tone: now ? now.dataset.tone || '' : '',
        bar: bar ? { role: bar.getAttribute('role'), min: bar.getAttribute('aria-valuemin'), max: bar.getAttribute('aria-valuemax'), val: bar.getAttribute('aria-valuenow'), text: bar.getAttribute('aria-valuetext'),
          name: bar.getAttribute('aria-label') || '', words: shown(bar.querySelector('.w-prog-t')), fill: fill && track ? Math.round(fill.getBoundingClientRect().width / track.getBoundingClientRect().width * 100) : null,
          fail: fail && track ? Math.round(fail.getBoundingClientRect().width / track.getBoundingClientRect().width * 100) : 0 } : null }];
    })));
    const got = await read();
    expect(got.run && got.run.now === 'Running checks for 12m · node check_page.mjs --only k-now' && got.run.code === 'node check_page.mjs --only k-now' && got.run.tone === 'info',
      at('a piece at work says what it is doing in a stable word, for how long, and the step it is on (' + JSON.stringify(got.run) + ')'));
    expect(got.rev && got.rev.now === 'Reviewing for 2h 30m' && !got.rev.bar, at('a piece being checked says its phase too, and shows no bar without counts (' + JSON.stringify(got.rev) + ')'));
    expect(got.stk && got.stk.now === '' && got.stk.bar && got.stk.bar.words === '1 of 4 steps done', at('a stuck piece says no phase, but its real counts stay (' + JSON.stringify(got.stk) + ')'));
    const b = got.run && got.run.bar;
    expect(!!b && b.role === 'progressbar' && b.min === '0' && b.max === '5' && b.val === '3' && b.text === '3 of 5 films done, 1 failed' && b.name === 'Progress of Piece run',
      at('a bar from real counts is a progress bar with its values, heard with what it counts (' + JSON.stringify(b) + ')'));
    expect(!!b && b.words === '3 of 5 films done · 1 failed' && b.fill === 60 && b.fail === 20, at('the bar says what it counts and is filled as far as the counts go, failed apart (' + JSON.stringify(b) + ')'));
    expect(got.end && got.end.now === '' && got.end.bar && got.end.bar.words === '5 of 5 films done' && got.end.bar.fill === 100, at('finished work does nothing now; its counts stay (' + JSON.stringify(got.end) + ')'));
    expect(got.bare && got.bare.now === '' && !got.bare.bar, at('a phase not in the list, or counts that can’t be true, show nothing rather than a guess (' + JSON.stringify(got.bare) + ')'));
    const moving = await p.evaluate(() => [...document.querySelectorAll('#view-work .w-now, #view-work .w-now *, #view-work .w-prog, #view-work .w-prog *')].filter(el => { const c = getComputedStyle(el); return c.animationName !== 'none' || parseFloat(c.transitionDuration) > 0.3; }).length);
    expect(!moving, at('nothing spins or pulses: the line and the bar stand still (' + moving + ')'));
    // A newer phase from the db, without a republish.
    await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, round: DATA.round.id, updated: new Date(Date.now() + 1000).toISOString(), seq: (PROGRESS.seq || 0) + 1000,
      rounds: [], work: [{ ...work[0], phase: 'editing', step: 'src/films.ts', since: ago(3), progress: { done: 4, total: 5, of: 'films', failed: 1 } }], totals: { work: 1, rounds: 0 }, weekly: null, budgets: {} });
    await p.waitForTimeout(600);
    const live = (await read()).run || {};
    expect(live.now === 'Editing for 3m · src/films.ts' && live.bar && live.bar.val === '4', at('a live record moves the phase and the bar on (' + JSON.stringify(live) + ')'));
    // In forced colours the bar keeps done and failed apart: failed is hatched, not the same solid ink.
    await p.emulateMedia({ forcedColors: 'active' }); await p.waitForTimeout(150);
    const fc = await p.evaluate(() => { const r = document.querySelector('#view-work .w[data-id="run"] > .w-prog'), cs = s => { const c = getComputedStyle(r.querySelector(s)); return c.backgroundColor + ' ' + c.backgroundImage; }; return r ? { fill: cs('.fill'), fail: cs('.fail') } : null; });
    await p.emulateMedia({ forcedColors: 'none' });
    expect(!!fc && fc.fill !== fc.fail, at('in forced colours, failed and done look different on the bar (' + JSON.stringify(fc) + ')'));
    await layout(p, at, 'work', true);
    expect(!(await sideways(p)), at('the phase and the bar fit at phone width'));
    await p.screenshot({ path: join(out, 'k-now.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(200);
    await p.screenshot({ path: join(out, 'k-now-dark.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'light' });
  });
  // A row opens on Claude's plain words; the record behind it is last in Details: Details ends with Raw record, closed until
  // opened, the piece exactly as the page holds it, wrapped to the screen, with Copy, kept open through a redraw. A row
  // with nothing behind it stays a plain line.
  await flow('k-raw', 'all', FRESH_SEED, async (p, at, serve) => {
    const ago = m => new Date(Date.now() - m * 60e3).toISOString();
    const long = 'src/' + 'very-long-folder-name/'.repeat(8) + 'Row.tsx';
    const r = { id: 'r', title: 'Piece r', status: 'review', updated: ago(2), who: { kind: 'subagent', name: 'films' }, summary: 'Films of the three ways a card can arrive', note: 'Up for a look',
      minutes: 41, tokens: 182000, checks: { run: 3, passed: 3, what: 'Unit tests', where: 'Node 22' }, git: { branch: 'feat/r', exists: true, changes: { files: 1, added: 3, removed: 1, list: [{ path: long, added: 3, removed: 1, status: 'modified' }] } } };
    const bare = { id: 'bare', title: 'Piece bare', status: 'working', minutes: 5 };     // no time it was updated: nothing in Details
    const rec = work => ({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: work.length, rounds: 0 }, weekly: null, budgets: {} } });
    serve(rec([r, bare]));
    await p.goto(base + '/?raw=1#work'); await p.waitForTimeout(900);
    const look = () => p.evaluate(() => {
      const row = document.querySelector('#view-work .w[data-id="r"]'), d = row && row.querySelector(':scope > details.more .more-body details.raw'), pre = d && d.querySelector('pre');
      const shown = el => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('.vh').forEach(v => v.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); };
      return { first: row && row.querySelector(':scope > .w-body > :first-child')?.className || '', has: !!d, last: !!d && !d.nextElementSibling, open: !!d && d.open, label: shown(d && d.querySelector('summary')),
        heard: (d && d.querySelector('summary .vh')?.textContent || '').trim(), text: pre ? pre.textContent : '', wraps: !!pre && pre.scrollWidth <= pre.clientWidth + 1, visible: !!pre && (pre.checkVisibility ? pre.checkVisibility() : pre.getClientRects().length > 0),
        copy: !!d && !!d.querySelector('[data-act="copy-raw"]'), keys: !!pre && pre.tabIndex === 0 && pre.getAttribute('role') === 'region' && /^Raw record for Piece r$/.test(pre.getAttribute('aria-label') || ''), bare: !!document.querySelector('#view-work .w[data-id="bare"] details.raw'), bareLine: !!document.querySelector('#view-work .w[data-id="bare"] > .w-time') };
    });
    let g = await look();
    expect(g.first.includes('w-sum') && g.has && g.last && !g.open && !g.visible, at('a row opens on its summary; the raw record waits, closed, at the end of Details (' + JSON.stringify({ ...g, text: g.text.length }) + ')'));
    expect(g.label === 'Raw record' && g.heard === 'for Piece r', at('Raw record is named for its piece (' + JSON.stringify([g.label, g.heard]) + ')'));
    expect(!g.bare && g.bareLine, at('a row with nothing behind it stays a plain line, with no raw record of its own (' + JSON.stringify({ bare: g.bare, line: g.bareLine }) + ')'));
    await p.evaluate(() => { document.querySelector('#view-work .w[data-id="r"] > details.more').open = true; }); await p.waitForTimeout(150);
    await p.click('#view-work .w[data-id="r"] details.raw > summary'); await p.waitForTimeout(200);
    g = await look();
    let parsed = null; try { parsed = JSON.parse(g.text); } catch (e) {}
    expect(g.open && g.visible && !!parsed && Object.keys(r).every(k => JSON.stringify(parsed[k]) === JSON.stringify(r[k])), at('opened, it shows the piece as the page holds it, every field (' + g.text.slice(0, 160) + ')'));
    expect(g.wraps && !(await sideways(p)), at('the raw record wraps to the screen, a long path too'));
    expect(g.copy, at('the raw record has Copy'));
    expect(g.keys, at('the raw record’s scroll box takes the keyboard and is named, so a long record can be scrolled without a pointer'));
    await p.evaluate(() => { window.__copied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copied = t; } } }); });
    await p.click('#view-work .w[data-id="r"] [data-act="copy-raw"]'); await p.waitForTimeout(300);
    const c = await p.evaluate(() => ({ copied: window.__copied, toast: (document.querySelector('#toast')?.textContent || '').trim() }));
    expect(c.copied === g.text && /^Copied the raw record/.test(c.toast), at('Copy puts the raw record on the clipboard and says so (' + JSON.stringify({ toast: c.toast, same: c.copied === g.text }) + ')'));
    // A live record draws Work again: the raw record stays open, with the newer piece in it.
    await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, round: DATA.round.id, updated: new Date(Date.now() + 1000).toISOString(), seq: (PROGRESS.seq || 0) + 1000,
      rounds: [], work: [{ ...r, note: 'Moved on' }, bare], totals: { work: 2, rounds: 0 }, weekly: null, budgets: {} });
    await p.waitForTimeout(600);
    g = await look(); parsed = null; try { parsed = JSON.parse(g.text); } catch (e) {}
    expect(g.open && parsed && parsed.note === 'Moved on', at('a redraw keeps the raw record open, with what the live record says (' + JSON.stringify({ open: g.open, note: parsed && parsed.note }) + ')'));
    await p.screenshot({ path: join(out, 'k-raw.png'), fullPage: true });
  });
  // Helpers sit under the piece that started them (`parent`), the ones that need a look first, with one rolled-up line on
  // the parent: how many, where each stands, their checks together, coloured by the worst; and in Details the time and
  // tokens of the piece with its helpers, only when every one has its figure. A helper not yet finished sits under a
  // parent in the same state only: one that is stuck or needs you, at work under finished work or a piece being checked,
  // or whose parent isn't in the record, stands on its own in its group. So Work stays grouped by what each piece needs,
  // and the header, the tab and each group count the same pieces. A helper standing on its own still counts in its
  // parent's roll-up and sum, and its row names the parent: the whole, never the part that happens to sit underneath.
  await flow('k-helpers', 'all', FRESH_SEED, async (p, at, serve) => {
    const ago = m => new Date(Date.now() - m * 60e3).toISOString();
    const piece = (id, status, more) => ({ id, title: 'Piece ' + id, status, updated: ago(3), who: { kind: 'subagent', name: id }, ...more });
    const ck = (run, passed) => ({ run, passed, what: 'Unit tests', where: 'Node 22' });
    const work = [piece('lead', 'working', { who: { kind: 'main', name: 'main' }, minutes: 30, tokens: 100000, summary: 'Three films' }),
      piece('h1', 'done', { parent: 'lead', ended: ago(10), minutes: 20, tokens: 100000, checks: ck(64, 64) }),
      piece('h2', 'working', { parent: 'lead', minutes: 10, tokens: 50000, checks: ck(4, 3) }),
      piece('h3', 'stuck', { parent: 'lead', minutes: 5, tokens: 12000, note: 'No simulator' }),
      piece('h4', 'waiting', { parent: 'lead', minutes: 2, tokens: 2000, note: 'Which list first?' }),
      piece('h5', 'done', { parent: 'lead', ended: ago(20), minutes: 5, tokens: 10000 }),
      piece('solo', 'working', { minutes: 10 }),
      piece('hs', 'stuck', { parent: 'solo', minutes: 5, note: 'No network' }),
      piece('chk', 'review', { checks: ck(2, 2) }),
      piece('hw', 'working', { parent: 'chk' }),
      piece('hr', 'review', { parent: 'chk', checks: ck(1, 1) }),
      piece('fin', 'done', { ended: ago(60), checks: ck(1, 1), minutes: 5 }),
      piece('late', 'working', { parent: 'fin' }),
      piece('orph', 'review', { parent: 'gone' }),
      piece('old', 'done', { ended: ago(9 * 1440), checks: ck(2, 2) }),
      piece('h9', 'done', { parent: 'old', ended: ago(9 * 1440), checks: ck(1, 1) }),
      piece('drp', 'dropped', { ended: ago(30) }),
      piece('hd', 'dropped', { parent: 'drp', ended: ago(30) })];
    serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: work.length, rounds: 0 }, weekly: null, budgets: {} } });
    await p.goto(base + '/?helpers=1#work'); await p.waitForTimeout(900);
    const g = await p.evaluate(() => {
      const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : ''), shown = el => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('.vh').forEach(v => v.remove()); return txt(c); };
      const top = Object.fromEntries([...document.querySelectorAll('#view-work .group')].map(s => [s.dataset.group, [...s.querySelectorAll(':scope > .rows > .w')].map(w => w.dataset.id)]));
      const lead = document.querySelector('#view-work .w[data-id="lead"]'), kids = lead && lead.querySelector(':scope > ol.w-kids'), roll = lead && lead.querySelector(':scope > .w-roll');
      const fin = document.querySelector('#view-work .w[data-id="fin"]'), old = document.querySelector('#view-work .w[data-id="old"]');
      const chk = document.querySelector('#view-work .w[data-id="chk"] > ol.w-kids');
      // Each group's count beside the pieces in its state it holds, nested ones too; the header's figures and the tab's.
      const groups = Object.fromEntries([...document.querySelectorAll('#view-work .group')].map(s => [s.dataset.group, { n: +(s.querySelector(':scope > h2 > .n')?.textContent || 0), rows: s.querySelectorAll('.w[data-status="' + s.dataset.group + '"]').length }]));
      const head = txt(document.querySelector('#summary')), fromHead = re => +((re.exec(head) || [])[1] || 0);
      // What each row says of its parent, on its own line of facts; and the lone stuck helper's parent's roll-up.
      const of = Object.fromEntries([...document.querySelectorAll('#view-work .w')].map(w => [w.dataset.id, txt(w.querySelector(':scope > .w-meta .w-of'))]));
      const solo = document.querySelector('#view-work .w[data-id="solo"] > .w-roll');
      return { top, groups, head, of, solo: shown(solo), soloTone: solo ? solo.dataset.tone || '' : '', stuck: fromHead(/(\d+) stuck/), moving: fromHead(/(\d+) in progress/), tab: +(document.querySelector('#n-work')?.textContent || 0),
        chkKids: chk ? [...chk.querySelectorAll(':scope > .w')].map(w => w.dataset.id) : null,
        kids: kids ? [...kids.querySelectorAll(':scope > .w')].map(w => w.dataset.id) : null, kidsName: kids ? kids.getAttribute('aria-label') : '',
        roll: shown(roll), tone: roll ? roll.dataset.tone || '' : '', finKids: fin ? fin.querySelectorAll('.w').length : -1,
        oldFold: txt(old && old.querySelector('.w-fold-m')), oldKids: old ? old.querySelectorAll('.w').length : -1 };
    });
    expect(JSON.stringify(g.kids) === '["h2","h1","h5"]' && g.kidsName === 'Helpers of Piece lead' && JSON.stringify(g.chkKids) === '["hr"]', at('helpers sit under their parent, the ones that need a look first (' + JSON.stringify(g) + ')'));
    expect(!Object.values(g.top).flat().some(id => ['h1', 'h2', 'h5', 'h9', 'hr'].includes(id)), at('a helper under its parent isn’t listed again in a group (' + JSON.stringify(g.top) + ')'));
    expect((g.top.working || []).includes('late') && (g.top.review || []).includes('orph') && g.finKids === 0, at('a helper at work under finished work, or with no parent in the record, stands on its own (' + JSON.stringify(g.top) + ')'));
    expect((g.top.stuck || []).includes('h3') && (g.top.waiting || []).includes('h4') && (g.top.working || []).includes('hw'),
      at('a helper that is stuck or needs you, or still at work under a piece being checked, stands in its own group (' + JSON.stringify(g.top) + ')'));
    const off = Object.entries(g.groups).filter(([k, v]) => ['waiting', 'stuck', 'working', 'review'].includes(k) && v.n !== v.rows);
    const sum = k => (g.groups[k] || { n: 0 }).n;
    expect(!off.length && g.stuck === sum('stuck') && g.moving === sum('working') + sum('review') && g.tab === sum('waiting') + sum('stuck') + sum('working') + sum('review'),
      at('the header, the tab and each group count the same pieces (' + JSON.stringify({ groups: g.groups, head: g.head, tab: g.tab }) + ')'));
    // One rule for every group, finished and dropped work too: it counts every piece in its state, helpers included.
    const inState = k => work.filter(x => x.status === k).length;
    expect(Object.keys(g.groups).length >= 6 && Object.entries(g.groups).every(([k, v]) => v.n === inState(k)),
      at('every group counts every piece in its state, helpers too, Done and Dropped as the groups still going (' + JSON.stringify(Object.fromEntries(Object.entries(g.groups).map(([k, v]) => [k, v.n + ' of ' + inState(k)]))) + ')'));
    expect(g.roll === '5 helpers: 1 needs you, 1 stuck, 1 in progress, 2 done · 67 of 68 checks passed in 2 of them' && g.tone === 'bad',
      at('the parent rolls up every helper, the ones standing in their own groups too, coloured by the worst (' + JSON.stringify([g.roll, g.tone]) + ')'));
    expect(g.solo === '1 helper: 1 stuck' && g.soloTone === 'bad', at('a piece whose only helper is stuck says so, in red (' + JSON.stringify([g.solo, g.soloTone]) + ')'));
    const ofWant = { h3: 'Helper of Piece lead', h4: 'Helper of Piece lead', hs: 'Helper of Piece solo', hw: 'Helper of Piece chk', late: 'Helper of Piece fin', orph: '', h1: '', h2: '', lead: '' };
    expect(Object.entries(ofWant).every(([id, w]) => g.of[id] === w), at('a helper standing on its own names its parent; one under it, or with no parent in the record, doesn’t (' + JSON.stringify(g.of) + ')'));
    expect(/1 helper\b/.test(g.oldFold) && g.oldKids === 0, at('folded finished work names its helpers and keeps them folded with it (' + JSON.stringify([g.oldFold, g.oldKids]) + ')'));
    await p.evaluate(() => { document.querySelector('#view-work .w[data-id="lead"] > details.more').open = true; }); await p.waitForTimeout(150);
    const facts = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view-work .w[data-id="lead"] > details.more .facts > li')].map(li => { const v = li.querySelector('.v').cloneNode(true); v.querySelectorAll('.vh').forEach(x => x.remove()); return [li.querySelector('.k').textContent.trim(), v.textContent.replace(/\s+/g, ' ').trim()]; })));
    expect(/^1h 12m · 274k tokens/.test(facts['With helpers'] || ''), at('Details adds up the piece and every helper, the ones standing on their own too (' + JSON.stringify(facts) + ')'));
    // One helper without its figure, under the parent or standing on its own: no sum, never a part passed off as the whole.
    for (const [n, gap] of [['h2', 2], ['h3', 3]]) {
      serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work: work.map(x => x.id === n ? { ...x, tokens: undefined, minutes: undefined } : x), totals: { work: work.length, rounds: 0 }, weekly: null, budgets: {} } });
      await p.goto(base + '/?helpers=' + gap + '#work'); await p.waitForTimeout(900);
      await p.evaluate(() => { document.querySelector('#view-work .w[data-id="lead"] > details.more').open = true; }); await p.waitForTimeout(150);
      const part = await p.evaluate(() => [...document.querySelectorAll('#view-work .w[data-id="lead"] > details.more .facts > li .k')].map(k => k.textContent.trim()));
      expect(!part.includes('With helpers'), at('a helper with no figure (' + n + ') means no sum (' + JSON.stringify(part) + ')'));
    }
    await layout(p, at, 'work', true);
    expect(!(await sideways(p)), at('helpers under their parent fit at phone width'));
    await p.screenshot({ path: join(out, 'k-helpers.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(200);
    await p.screenshot({ path: join(out, 'k-helpers-dark.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'light' });
  });
  // What a screen reader hears of a part of the page: its words and what only a screen reader hears, without what is
  // hidden from it (aria-hidden) or drawn (svg).
  const heardOf = (p, sel) => p.evaluate(s => {
    // Each element apart, as a screen reader says it; no space before a comma or a full stop.
    // A control with a name of its own (aria-label) is heard by that name, not by what it holds.
    const walk = (n, skip) => n.nodeType === 3 ? n.textContent : n.nodeType !== 1 || n.matches(skip) ? '' : skip.includes('.vh') || !n.matches('button[aria-label], a[aria-label], summary[aria-label]') ? ' ' + [...n.childNodes].map(c => walk(c, skip)).join('') + ' ' : ' ' + n.getAttribute('aria-label') + ' ';
    const tidy = t => t.replace(/\s+/g, ' ').replace(/ ([,.:;])/g, '$1').trim().replace(/^[,;] ?/, '');
    return [...document.querySelectorAll(s)].map(el => ({ id: el.closest('[data-id]')?.dataset.id || '', heard: tidy(walk(el, 'svg, [aria-hidden="true"]')), shown: tidy(walk(el, 'svg, .vh')) }));
  }, sel);
  // Every Work row says its status before its title, to a screen reader, as its glyph shows it: open, folded and nested
  // alike; what is shown doesn't change.
  await flow('k-status-heard', 'all', FRESH_SEED, async (p, at, serve) => {
    const ago = m => new Date(Date.now() - m * 60e3).toISOString();
    const ck = { run: 2, passed: 2, what: 'Unit tests', where: 'Node 22' };
    const piece = (id, status, more) => ({ id, title: 'Piece ' + id, status, updated: ago(3), ...more });
    const work = [piece('wt', 'waiting'), piece('st', 'stuck'), piece('wk', 'working'), piece('rv', 'review', { checks: ck }), piece('dn', 'done', { ended: ago(30), checks: ck }),
      piece('un', 'done', { ended: ago(30) }), piece('dr', 'dropped', { reason: 'Not now', ended: ago(30) }), piece('old', 'done', { ended: ago(9 * 1440), checks: ck })];
    serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: work.length, rounds: 0 }, weekly: null, budgets: {} } });
    await p.goto(base + '/?sh=1#work'); await p.waitForTimeout(900);
    const want = { wt: 'Needs you', st: 'Stuck', wk: 'In progress', rv: 'Being checked', dn: 'Done', un: 'Done, not checked', dr: 'Dropped' };
    // The New word after a title (marks are kept on the page) is the mark's to say, not this check's.
    const unmark = r => ({ ...r, heard: r.heard.replace(/, (New|Updated) since you looked$/, ''), shown: r.shown.replace(/ (New|Updated)$/, '') });
    const rows = (await heardOf(p, '#view-work .w:not([data-folded]) > .w-top > .w-title')).map(unmark);
    const bad = Object.entries(want).filter(([id, w]) => { const r = rows.find(x => x.id === id); return !r || r.heard !== w + ': Piece ' + id || r.shown !== 'Piece ' + id; });
    expect(rows.length === 7 && !bad.length, at('each row says its status before its title, and shows only its title (' + JSON.stringify(rows) + ')'));
    const fold = (await heardOf(p, '#view-work .w[data-folded] .w-fold'))[0] || {};
    expect(/^Done: Piece old\b/.test(fold.heard) && !/^Done:/.test(fold.shown), at('a folded row says its status first too (' + JSON.stringify(fold) + ')'));
  });
  // Short figures are shown short and heard in full words: "Worked 2h 15m" is "Worked 2 hours 15 minutes", 182k tokens
  // "182 thousand", "+148 −22" "148 lines added, 22 removed", a phase's "for 12m" "for 12 minutes".
  await flow('k-figures-heard', 'all', FRESH_SEED, async (p, at, serve) => {
    const ago = m => new Date(Date.now() - m * 60e3).toISOString();
    const work = [{ id: 'f', title: 'Piece f', status: 'working', updated: ago(1), minutes: 135, tokens: 182000, phase: 'checking', since: ago(12),
      git: { branch: 'feat/f', exists: true, changes: { files: 1, added: 148, removed: 22, list: [{ path: 'src/a.ts', added: 148, removed: 22, status: 'modified' }] } } },
      { id: 'g', title: 'Piece g', status: 'working', updated: ago(1), minutes: 0.5, tokens: 1234567, who: { kind: 'main', name: 'main' } },
      { id: 'h', title: 'Piece h', status: 'working', minutes: 61 }];     // no time it was updated: a plain line, no Details
    serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: work.length, rounds: 0 }, weekly: null, budgets: {} } });
    await p.goto(base + '/?fh=1#work'); await p.waitForTimeout(900);
    await p.evaluate(() => document.querySelectorAll('#view-work details').forEach(d => { d.open = true; })); await p.waitForTimeout(200);
    const one = async sel => (await heardOf(p, sel))[0] || {};
    const sum = await one('#view-work .w[data-id="f"] > details.more > summary');
    expect(sum.heard === 'Worked 2 hours 15 minutes on Piece f' && sum.shown === 'Worked 2h 15m', at('time worked is heard in full words (' + JSON.stringify(sum) + ')'));
    const fact = async (id, k) => (await heardOf(p, `#view-work .w[data-id="${id}"] > details.more .facts > li`)).find(x => x.shown.startsWith(k)) || {};
    const tf = await fact('f', 'Tokens'), tg = await fact('g', 'Tokens');
    expect(tf.heard === 'Tokens 182 thousand' && tf.shown === 'Tokens 182k' && tg.heard === 'Tokens 1.2 million', at('tokens are heard in full words (' + JSON.stringify([tf, tg]) + ')'));
    const chg = await fact('f', 'Changes');
    expect(/^Changes 1 file, 148 lines added, 22 removed/.test(chg.heard) && /\+148 ?−22/.test(chg.shown), at('lines added and removed are heard in words (' + JSON.stringify(chg) + ')'));
    const file = await one('#view-work details.files[data-id="f"] li .n');
    expect(file.heard === '148 lines added, 22 removed', at('a changed file’s lines are heard in words (' + JSON.stringify(file) + ')'));
    const g = await one('#view-work .w[data-id="g"] > details.more > summary'), h = await one('#view-work .w[data-id="h"] > .w-time');
    expect(g.heard === 'Worked 30 seconds on Piece g' && h.heard === 'Worked 1 hour 1 minute' && h.shown === 'Worked 1h 1m', at('seconds, and one of a unit, are heard right (' + JSON.stringify([g, h]) + ')'));
    const now = await one('#view-work .w[data-id="f"] > .w-now');
    expect(now.heard === 'Running checks for 12 minutes' && now.shown === 'Running checks for 12m', at('how long a phase has run is heard in words (' + JSON.stringify(now) + ')'));
    // How long ago, on a row and in its Details, and on the header: "3m ago" is heard "3 minutes ago".
    const age = await one('#view-work .w[data-id="f"] > .w-top .w-age'), upd = await fact('f', 'Updated');
    expect(/^Updated [1-3] minutes? ago$/.test(age.heard) && /^[1-3]m ago$/.test(age.shown), at('a row’s age is heard in words (' + JSON.stringify(age) + ')'));
    expect(/^Updated .+ · [1-3] minutes? ago$/.test(upd.heard) && /· [1-3]m ago$/.test(upd.shown), at('Details’ Updated is heard in words (' + JSON.stringify(upd) + ')'));
    const times = (await heardOf(p, '.tm')).filter(t => /\d[smhd] ago/.test(t.heard));
    expect(!times.length, at('no time on the page is heard short (' + JSON.stringify(times) + ')'));
  });
  // What was checked stands apart from the agent's own summary on work being checked or done: right under Summary, its own
  // row, from the record only (the checks run, at which commit, and the evidence), coloured by what it shows; nothing
  // checked or verified says so in words, so a summary that sounds done is never the only word. Work still in progress
  // claims nothing, so it has no such row.
  await flow('k-proof', 'all', FRESH_SEED, async (p, at, serve) => {
    const ago = m => new Date(Date.now() - m * 60e3).toISOString();
    const head = '4c1e9b2' + 'd'.repeat(33);
    const ck = (run, passed, more) => ({ run, passed, what: 'Unit tests', where: 'Node 22', ...more });
    const piece = (id, status, more) => ({ id, title: 'Piece ' + id, status, updated: ago(3), summary: 'All three films are done and the list feels right', ...(status === 'done' ? { ended: ago(10) } : {}), ...more });
    const work = [piece('claim', 'done'),
      piece('ok', 'review', { checks: ck(64, 64, { rev: '4c1e9b2' }), checksAt: 'head', git: { branch: 'feat/ok', head, exists: true }, evidence: { state: 'verified', how: 'Filmed on the phone build' } }),
      piece('stale', 'done', { checks: ck(3, 3, { rev: '9f3e2a1' }), checksStale: true }),
      piece('fail', 'review', { checks: ck(5, 3) }),
      piece('inf', 'done', { evidence: { state: 'inferred', how: 'Read the code' } }),
      piece('vfy', 'done', { evidence: { state: 'verified', how: 'Filmed on the phone build' } }),
      piece('wip', 'working', { checks: ck(2, 2) })];
    serve({ ...DATA, progress: { ...PROGRESS, rounds: [], work, totals: { work: work.length, rounds: 0 }, weekly: null, budgets: {} } });
    await p.goto(base + '/?proof=1#work'); await p.waitForTimeout(900);
    const got = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view-work .w[data-id]')].map(r => {
      const pr = r.querySelector(':scope > .w-body > .w-proof'), sum = r.querySelector(':scope > .w-body > .w-sum'), txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
      return [r.dataset.id, { proof: pr ? [...pr.querySelectorAll('.md li, .md > p')].map(txt).join(' | ') : '', label: txt(pr && pr.querySelector('.w-lbl')), tone: pr ? pr.dataset.tone || '' : '', after: !!pr && pr.previousElementSibling === sum, inSum: /checks|Verified|Nothing checked/.test(txt(sum)) }];
    })));
    const row = id => got[id] || {};
    expect(Object.values(got).every(g => !g.inSum) && ['claim', 'ok', 'stale', 'fail', 'inf'].every(id => row(id).after && row(id).label === 'What was checked'),
      at('what was checked is a row of its own, right under the summary, never inside it (' + JSON.stringify(got) + ')'));
    expect(row('claim').proof === 'Nothing checked or verified yet: the summary is Claude’s own account.' && row('claim').tone === 'warn', at('nothing recorded says so (' + JSON.stringify(row('claim')) + ')'));
    expect(row('ok').proof === 'All 64 checks passed: Unit tests, on Node 22, at the latest commit 4c1e9b2 | Verified: Filmed on the phone build' && row('ok').tone === 'good',
      at('checks and verified evidence, from the record (' + JSON.stringify(row('ok')) + ')'));
    expect(row('stale').proof === 'Checked at 9f3e2a1; branch has moved on: Unit tests, on Node 22' && row('stale').tone === 'warn', at('checks from before the branch moved on say so (' + JSON.stringify(row('stale')) + ')'));
    expect(row('fail').proof === '2 of 5 checks failed: Unit tests, on Node 22' && row('fail').tone === 'bad', at('failed checks are red (' + JSON.stringify(row('fail')) + ')'));
    expect(row('inf').proof === 'Not checked | Inferred: Read the code' && row('inf').tone === 'warn', at('reasoning alone is not a check (' + JSON.stringify(row('inf')) + ')'));
    expect(row('vfy').proof === 'Not checked | Verified: Filmed on the phone build' && row('vfy').tone === 'warn', at('verified evidence with no checks run stays amber, as its Not checked chip (' + JSON.stringify(row('vfy')) + ')'));
    expect(row('wip').proof === '' && !row('wip').after, at('work in progress claims nothing, so has no such row (' + JSON.stringify(row('wip')) + ')'));
    await layout(p, at, 'work', true);
    expect(!(await sideways(p)), at('what was checked fits at phone width'));
    await p.screenshot({ path: join(out, 'k-proof.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(200);
    await p.screenshot({ path: join(out, 'k-proof-dark.png'), fullPage: true });
    await p.emulateMedia({ colorScheme: 'light' });
  });
  // Before and after on a piece of work: two pictures of one size, named in words, that open full screen with nothing to
  // pick or note there, and give focus back to the row even when it was drawn again meanwhile.
  await flow('k-show', 'all', FRESH_SEED, async (p, at, serve) => {
    const film = cards.flatMap(c => c.options).find(o => o.type === 'video'), still = cards.flatMap(c => c.options).find(o => o.type === 'image');
    if (!film || !still) { skipped.add('film and still for before and after'); return; }
    const w = (id, show) => ({ id, title: 'Piece ' + id, status: 'review', updated: new Date().toISOString(), summary: 'What it delivered', show });
    serve({ ...DATA, progress: { ...PROGRESS, work: [w('a', { before: film, after: film }), w('b', { after: still }), w('c', { before: { type: 'image', src: 'media/not-there.png', w: 100, h: 200 }, after: still })], rounds: [] } });
    await p.goto(base + '/?s=1#work'); await p.waitForTimeout(1200);
    const rows = await p.evaluate(() => [...document.querySelectorAll('#view-work .w')].map(r => ({ id: r.dataset.id, caps: [...r.querySelectorAll('.w-show figcaption')].map(x => x.textContent.trim()), names: [...r.querySelectorAll('.w-show button')].map(b => b.getAttribute('aria-label')), h: [...r.querySelectorAll('.w-show button')].map(b => Math.round(b.getBoundingClientRect().height)), top: [...r.querySelectorAll('.w-show button')].map(b => Math.round(b.getBoundingClientRect().top)), fail: [...r.querySelectorAll('.w-show .fail')].filter(f => getComputedStyle(f.parentElement.querySelector('img')).visibility === 'hidden').length, videos: r.querySelectorAll('video').length })));
    const by = id => rows.find(r => r.id === id) || { caps: [], names: [], h: [], top: [] };
    expect(by('a').caps.join() === 'Before,After' && by('a').h[0] === by('a').h[1] && by('a').top[0] === by('a').top[1] && by('a').h[0] >= 80 && !by('a').videos, at('before and after stand side by side at one size, and no film loads until it is opened (' + JSON.stringify(by('a')) + ')'));
    expect(/^Open before full screen \(film, /.test(by('a').names[0] || '') && by('b').caps.join() === 'After', at('each says what it opens; after can stand alone'));
    expect(by('c').fail === 1, at('a picture the artifact lost says so in its place'));
    expect(!(await sideways(p)), at('before and after fit at phone width'));
    await p.screenshot({ path: join(out, 'k-show.png'), fullPage: true });
    await p.click('.w[data-id="a"] .w-show button >> nth=1'); await p.waitForTimeout(500);
    const v = () => p.evaluate(() => ({ open: !document.querySelector('#viewer').hidden, title: document.querySelector('.lb-title b').textContent, sub: document.querySelector('.lb-title span').textContent, pick: document.querySelector('#lb-pick').hidden, note: document.querySelector('#lb-note').hidden, film: !!document.querySelector('#viewer .frame video'), next: !document.querySelector('.lb-nav.next').hidden }));
    const v1 = await v();
    expect(v1.open && v1.title === 'After' && v1.sub === 'Piece a · 2 of 2' && v1.pick && v1.note && v1.film && v1.next, at('it opens full screen, with nothing to pick there (' + JSON.stringify(v1) + ')'));
    await p.screenshot({ path: join(out, 'k-show-open.png') });
    await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(200);
    const v2 = await v(); await p.keyboard.press('.'); await p.waitForTimeout(100);
    expect(v2.title === 'Before' && v2.sub === 'Piece a · 1 of 2', at('the arrows go between before and after'));
    await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 9000).toISOString(), seq: (PROGRESS.seq || 0) + 9000, work: [w('a', { before: film, after: film })], rounds: [] });
    await p.waitForTimeout(400); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    const f = await p.evaluate(() => ({ shut: document.querySelector('#viewer').hidden, on: document.activeElement?.closest('.w')?.dataset.id || '', label: document.activeElement?.getAttribute('aria-label') || '' }));
    expect(f.shut && f.on === 'a' && /before/.test(f.label), at('closing gives focus back to the picture it showed, also after the row was drawn again (' + JSON.stringify(f) + ')'));
    await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(300);
    const first = cards.find(c => c.options.some(o => o.type !== 'text'));
    await openCard(p, first); await p.click(`${sel(first)} [data-act="open"] >> nth=0`); await p.waitForTimeout(300);
    expect(await p.evaluate(() => !document.querySelector('#viewer').hidden && !document.querySelector('#lb-note').hidden), at('a card’s film still opens with its note'));
  });
  // Before and after on a narrow screen: each keeps a size that can be seen, the two side by side at one size; when
  // they are wider than the row they scroll sideways inside it (no scrollbar shown, the page itself never moves
  // sideways, a swipe never carries on to the page), the second peeking in, and the keyboard brings each whole into view.
  await flow('x-show-narrow', 'all', FRESH_SEED, async (p, at, serve) => {
    const film = cards.flatMap(c => c.options).find(o => o.type === 'video'), still = cards.flatMap(c => c.options).find(o => o.type === 'image');
    if (!film || !still) { skipped.add('film and still for before and after'); return; }
    const wide = { ...still, w: 1600, h: 900 };
    const w = (id, show) => ({ id, title: 'Piece ' + id, status: 'review', updated: new Date().toISOString(), summary: 'What it delivered', show });
    serve({ ...DATA, progress: { ...PROGRESS, work: [w('tall', { before: film, after: film }), w('wide', { before: wide, after: wide })], rounds: [] } });
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: 800 }); await p.goto(base + '/?narrow=' + width + '#work'); await p.waitForTimeout(900);
      const m = await p.evaluate(() => Object.fromEntries(['tall', 'wide'].map(id => {
        const s = document.querySelector('#view-work .w[data-id="' + id + '"] .w-show'); if (!s) return [id, null];
        const cs = getComputedStyle(s), sr = s.getBoundingClientRect(), fs = [...s.querySelectorAll('figure')].map(f => f.getBoundingClientRect()), gap = parseFloat(cs.columnGap) || 0;
        return [id, { w: fs.map(f => Math.round(f.width)), top: fs.map(f => Math.round(f.top)), natural: Math.round(240 * parseFloat(cs.getPropertyValue('--arn'))), box: Math.round(s.clientWidth),
          over: fs.reduce((a, f) => a + f.width, 0) + gap > s.clientWidth + 1, scrolls: s.scrollWidth > s.clientWidth + 1, ox: cs.overflowX, osb: cs.overscrollBehaviorX, bar: cs.scrollbarWidth,
          peek: fs[1] ? Math.round(sr.right - fs[1].left) : 0, inRow: sr.right <= s.closest('.w').getBoundingClientRect().right + 0.5 && sr.left >= s.closest('.w').getBoundingClientRect().left - 0.5 }];
      })));
      for (const id of ['tall', 'wide']) {
        const x = m[id]; if (!expect(!!x, at(width + ' px: ' + id + ' shows before and after'))) continue;
        const floor = Math.min(x.natural, 160);
        expect(x.w.length === 2 && x.w[0] === x.w[1] && x.top[0] === x.top[1] && x.w[0] >= floor, at(width + ' px: ' + id + '’s before and after stand side by side at one size, each at least ' + floor + ' px wide (' + JSON.stringify(x) + ')'));
        if (x.over) expect(x.scrolls && /auto|scroll/.test(x.ox) && x.osb === 'contain' && x.bar === 'none' && x.peek >= 40 && x.inRow,
          at(width + ' px: wider than the row, ' + id + ' scrolls sideways inside it, no scrollbar shown, the swipe kept from the page, the second peeking in by 40 px or more (' + JSON.stringify(x) + ')'));
        else expect(!x.scrolls && x.inRow, at(width + ' px: ' + id + ' fits its row and doesn’t scroll (' + JSON.stringify(x) + ')'));
      }
      expect(!(await sideways(p)), at(width + ' px: the page doesn’t move sideways'));
      if (width === 320) {
        await p.screenshot({ path: join(out, 'x-show-narrow.png'), fullPage: true });
        await p.locator('#view-work .w[data-id="wide"] .w-show button >> nth=1').focus(); await p.waitForTimeout(500);
        const k = await p.evaluate(() => { const s = document.querySelector('#view-work .w[data-id="wide"] .w-show'), sr = s.getBoundingClientRect(), b = document.activeElement.closest('figure').getBoundingClientRect();
          return { left: Math.round(b.left - sr.left), right: Math.round(sr.right - b.right), at: Math.round(s.scrollLeft) }; });
        expect(k.left >= -0.5 && k.right >= -0.5 && k.at > 0, at('320 px: the keyboard brings after whole into view (' + JSON.stringify(k) + ')'));
      }
    }
  });
  // Cards and Work link to each other: a card names the piece of work it unblocks, with where it stands, and takes the
  // reviewer to its row; the row names each decision it waits on, with where it stands, and takes them to the card. Both
  // follow answers and live records; a card whose work isn't on Work names none. Titles carry a word wider than the
  // screen, which every link shows whole; the tab changes as its own tab would, so Back returns; and a link reaches a row
  // Work leaves out while older finished work is folded away.
  await flow('v-links', 'all', FRESH_SEED, async (p, at, serve) => {
    const a = cards.find(c => pickable(c) && !c.approval && c.choices.length) || cards.find(c => pickable(c) && !c.approval), b = cards.find(c => c !== a && pickable(c));
    if (!a || !b) { skipped.add('two cards to link to work'); return; }
    const day = n => new Date(Date.now() - n * 864e5).toISOString();
    const piece = (id, status, more) => ({ id, title: 'Piece ' + id + ' FilmTheNewListAnimationOnAPhoneWithEveryOptionAtRealSpeed', status, updated: day(0.1), who: { kind: 'main', name: 'main' }, ...more });
    const aTitle = a.title + ' CardListArrivalAnimationControllerTimingCurveSpringDamping';
    // Every link on the view, and every open row's or card's title, shows its words whole: nothing past its own box or
    // the screen's edge (the layout's width: a phone's innerWidth grows with a page that runs over). A folded row keeps
    // its title to one line by design.
    const whole = view => p.evaluate(v => [...document.querySelectorAll('#view-' + v + ' .btn.to, #view-' + v + ' .w:not([data-folded]) .w-title, #view-' + v + ' .dec h2.title .tt')].filter(l => l.checkVisibility()).map(l => {
      const s = l.querySelector(':scope > span:not(.vh)') || l, r = document.createRange(); r.selectNodeContents(l);      // a title's status word, heard only, is no clip
      const right = Math.max(l.getBoundingClientRect().right, ...[...r.getClientRects()].map(q => q.right));
      return { text: l.textContent.trim().slice(0, 40), clip: s.scrollWidth - s.clientWidth, right: Math.round(right), w: document.documentElement.clientWidth };
    }).filter(x => x.clip > 1 || x.right > x.w), view);
    const rec = (work, n) => ({ ...PROGRESS, round: DATA.round.id, updated: new Date(Date.now() + n).toISOString(), seq: (PROGRESS.seq || 0) + n, rounds: [], work, totals: { work: work.length, rounds: 0 }, weekly: null, budgets: {} });
    serve({ ...DATA, cards: DATA.cards.map(c => ({ ...c, title: c.key === a.key ? aTitle : c.title, work: c.key === a.key ? 'lw' : c.key === b.key ? 'gone' : '' })), progress: rec([piece('lw', 'waiting', { note: 'Waits on your pick' }), piece('lz', 'working')], 0) });
    await p.goto(base + '/?links=1#review'); await p.waitForTimeout(1200);
    const toWork = () => p.evaluate(([ka, kb]) => { const l = document.querySelector('#item-' + CSS.escape(ka) + ' [data-act="to-work"]'), m = document.querySelector('#item-' + CSS.escape(kb) + ' [data-act="to-work"]');
      return { text: l && l.checkVisibility() ? l.textContent.replace(/\s+/g, ' ').trim() : '', href: l ? l.getAttribute('href') : '', glyph: l ? l.querySelector('svg.g')?.dataset.s || '' : '', other: !!m && m.checkVisibility() }; }, [a.key, b.key]);
    const t1 = await toWork();
    expect(/^Unblocks Piece lw\b/.test(t1.text) && /Needs you/.test(t1.text) && t1.glyph === 'waiting' && t1.href === '#work' && !t1.other,
      at('a card names the work it unblocks, with where it stands; a card whose work isn’t on Work names none (' + JSON.stringify(t1) + ')'));
    const cw = await whole('review');
    expect(!cw.length && !(await sideways(p)), at('a card’s link shows a long title whole (' + JSON.stringify(cw) + ')'));
    const h0 = await p.evaluate(() => { window.__linksMark = 1; return history.length; });
    await p.click(`${sel(a)} [data-act="to-work"]`); await p.waitForTimeout(800);
    const h1 = await p.evaluate(() => history.length);
    const w1 = await p.evaluate(() => { const r = document.querySelector('#view-work .w[data-id="lw"]'), q = r && r.getBoundingClientRect(); return { hash: location.hash, shown: !document.querySelector('#view-work').hidden, focus: document.activeElement?.matches('.w-title') ? document.activeElement.closest('.w')?.dataset.id || '' : 'not-title:' + (document.activeElement?.className || document.activeElement?.tagName || ''), inView: !!q && q.top >= 0 && q.top < innerHeight / 2 }; });
    expect(w1.hash === '#work' && w1.shown && w1.focus === 'lw' && w1.inView, at('it takes the reviewer to that row on Work, its title focused (' + JSON.stringify(w1) + ')'));
    await p.goBack(); await p.waitForTimeout(500);
    const back1 = await p.evaluate(h => ({ added: h, hash: location.hash, same: window.__linksMark === 1, review: !document.querySelector('#view-review').hidden }), h1 - h0);
    await p.goForward(); await p.waitForTimeout(500);
    const fwd1 = await p.evaluate(() => ({ hash: location.hash, work: !document.querySelector('#view-work').hidden }));
    expect(back1.added === 1 && back1.same && back1.hash === '#review' && back1.review && fwd1.hash === '#work' && fwd1.work, at('Back returns from Work to Review, as a tab change would (' + JSON.stringify([back1, fwd1]) + ')'));
    const toCard = () => p.evaluate(() => Object.fromEntries(['lw', 'lz'].map(id => [id, [...document.querySelectorAll('#view-work .w[data-id="' + id + '"] [data-act="to-card"]')].filter(l => l.checkVisibility())
      .map(l => ({ key: l.dataset.key, text: l.textContent.replace(/\s+/g, ' ').trim(), href: l.getAttribute('href'), glyph: l.querySelector('svg.g')?.dataset.s || '' }))])));
    const r1 = await toCard();
    expect(r1.lw.length === 1 && r1.lw[0].key === a.key && r1.lw[0].text.includes(aTitle) && /^Needs your pick/.test(r1.lw[0].text) && r1.lw[0].glyph === 'open' && r1.lw[0].href === '#item-' + a.key && !r1.lz.length,
      at('the row names the decision it waits on, with where it stands; work no card names has none (' + JSON.stringify(r1) + ')'));
    const ww = await whole('work');
    expect(!ww.length && !(await sideways(p)), at('the links fit at phone width, long titles whole (' + JSON.stringify(ww) + ')'));
    await p.screenshot({ path: join(out, 'v-links-work.png'), fullPage: true });
    await p.click('#view-work .w[data-id="lw"] [data-act="to-card"]'); await p.waitForTimeout(900);
    const c1 = await p.evaluate(k => { const el = document.getElementById('item-' + k), q = el && el.getBoundingClientRect(); return { hash: location.hash, shown: !document.querySelector('#view-review').hidden, focus: document.activeElement?.matches('.dec-body h2') ? document.activeElement.closest('.dec')?.dataset.item || '' : 'not-title:' + (document.activeElement?.className || document.activeElement?.tagName || ''), inView: !!q && q.top >= -1 && q.top < innerHeight / 2 }; }, a.key);
    expect(c1.hash === '#review' && c1.shown && c1.focus === a.key && c1.inView, at('it takes the reviewer to the card on Review, its title focused (' + JSON.stringify(c1) + ')'));
    await pickIn(p, a, firstOf(a)); await p.waitForTimeout(1200);
    await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(500);
    const r2 = await toCard();
    expect(r2.lw.length === 1 && /^Answered/.test(r2.lw[0].text) && r2.lw[0].glyph !== 'open', at('once answered, the row says so (' + JSON.stringify(r2.lw) + ')'));
    await p.click('#view-work .w[data-id="lw"] [data-act="to-card"]'); await p.waitForTimeout(900);
    const c2 = await p.evaluate(k => ({ folded: document.getElementById('item-' + k)?.hasAttribute('data-folded'), focus: document.activeElement?.matches('.dec-body h2') ? document.activeElement.closest('.dec')?.dataset.item || '' : 'not-title:' + (document.activeElement?.className || document.activeElement?.tagName || '') }), a.key);
    expect(!c2.folded && c2.focus === a.key, at('a folded card opens when the reviewer comes to it from Work (' + JSON.stringify(c2) + ')'));
    await p.evaluate(r => window.__write('progress', 'now', r), rec([piece('lw', 'working'), piece('lz', 'working')], 1000)); await p.waitForTimeout(700);
    const t2 = await toWork();
    expect(/^Part of Piece lw\b/.test(t2.text) && /In progress/.test(t2.text) && t2.glyph === 'working', at('a live record moves the card’s link on, without a reload (' + JSON.stringify(t2) + ')'));
    await p.evaluate(r => window.__write('progress', 'now', r), rec([piece('lz', 'working')], 2000)); await p.waitForTimeout(700);
    expect(!(await toWork()).text, at('work gone from the record takes the card’s link with it'));
    // Finished work more than a week old past the first few folds out of sight; a card's link still reaches it.
    const olds = Array.from({ length: 10 }, (_, i) => piece('old' + i, 'done', { updated: day(10 + i), ended: day(10 + i) }));
    olds[9] = { ...olds[9], id: 'gone' };
    await p.evaluate(r => window.__write('progress', 'now', r), rec([piece('lw', 'waiting'), ...olds], 3000)); await p.waitForTimeout(700);
    await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(500);
    const hid = await p.evaluate(() => !document.querySelector('#view-work .w[data-id="gone"]'));
    await p.click(`${sel(b)} [data-act="to-work"]`); await p.waitForTimeout(900);
    const w3 = await p.evaluate(() => ({ hash: location.hash, focus: document.activeElement?.matches('.w-title') ? document.activeElement.closest('.w')?.dataset.id || '' : 'not-title:' + (document.activeElement?.className || document.activeElement?.tagName || '') }));
    expect(hid && w3.hash === '#work' && w3.focus === 'gone', at('a card’s link reaches finished work folded out of sight, its title focused (' + JSON.stringify({ hid, ...w3 }) + ')'));
    // A helper of finished work folded to one row isn't drawn until its parent opens: the link opens the parent and
    // lands on the helper, its title focused.
    await p.evaluate(r => window.__write('progress', 'now', r), rec([piece('lw', 'waiting'), piece('par', 'done', { updated: day(9), ended: day(9) }), piece('gone', 'done', { parent: 'par', updated: day(9), ended: day(9) })], 4000)); await p.waitForTimeout(700);
    await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(500);
    await p.click(`${sel(b)} [data-act="to-work"]`); await p.waitForTimeout(900);
    const w4 = await p.evaluate(() => { const par = document.querySelector('#view-work .w[data-id="par"]'); return { hash: location.hash, parentOpen: !!par && !par.hasAttribute('data-folded'), under: !!(par && par.querySelector('.w[data-id="gone"]')),
      focus: document.activeElement?.matches('.w-title') ? document.activeElement.closest('.w')?.dataset.id || '' : 'not-title:' + (document.activeElement?.className || document.activeElement?.tagName || '') }; });
    expect(w4.hash === '#work' && w4.parentOpen && w4.under && w4.focus === 'gone', at('a card’s link to a helper of folded finished work opens the parent and lands on the helper, its title focused (' + JSON.stringify(w4) + ')'));
    await p.setViewportSize({ width: 320, height: 800 }); await p.waitForTimeout(300);
    const w320 = await whole('work');
    await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(400);
    const r320 = await whole('review'), rs = await sideways(p);
    expect(!w320.length && !r320.length && !rs, at('the links fit at 320 px, long titles whole (' + JSON.stringify([w320, r320]) + ')'));
  });
  // A fresh round: the bar's words from nothing to send to sent (C5, S2, S7), Decide later (V1 to V3), a withdrawal
  // (S9), and what the page says when it can't save or stops hearing about changes (A3, A7).
  await flow('trust-fresh', 'all', FRESH_SEED, async (p, at) => {
    const b0 = await barText(p);
    expect(b0 === 'No answers yet.', at('C5: a fresh round’s bar says “No answers yet.”, never that everything was sent (' + JSON.stringify(b0) + ')'));
    const sb = await p.locator('#send').evaluate(b => ({ shown: !b.hidden, off: b.getAttribute('aria-disabled'), dis: b.disabled, tab: b.tabIndex, why: (b.getAttribute('aria-describedby') || '').split(' ').map(id => document.getElementById(id)?.textContent || '').join(' ').trim() }));
    expect(sb.shown && sb.off === 'true' && !sb.dis && sb.tab >= 0 && sb.why.includes('No answers yet'), at('E16, E17: a Send with nothing to send stays in the Tab order and names its reason (' + JSON.stringify(sb) + ')'));
    expect(/can read your saved answers/.test(await p.locator('.audience').textContent().catch(() => '')), at('T8: the page says who can read the saved answers'));
    const c1 = cards.find(pickable), c2 = cards.find(c => c !== c1 && pickable(c));
    if (!c1) return skipped.add('card to pick in');
    await p.click(`${sel(c1)} [data-act="verdict"][data-v="later"]`); await p.waitForTimeout(900);
    const b1 = await barText(p);
    expect(/^1 decision left for later\./.test(b1) && !(await sendOff(p)), at('V1: a decision left for later counts apart from answers, and Send can take it (' + b1 + ')'));
    const vn = await p.locator(`${sel(c1)} .v-note`).textContent().catch(() => '');
    expect(/^Left for later\. Included in your next send\./.test(vn.trim()) && await p.locator(`${sel(c1)} .v-note [data-act="verdict-undo"]`).isVisible().catch(() => false), at('V1: a card left for later says it goes with the next send, with Undo beside it (' + JSON.stringify(vn) + ')'));
    expect(/1 left for later/.test(await p.locator('#summary').textContent()), at('V2: the top counts the decisions left for later'));
    await p.click(`${sel(c1)} .v-note [data-act="verdict-undo"]`).catch(() => {}); await p.waitForTimeout(900);
    expect(await p.getAttribute(`${sel(c1)} [data-act="verdict"][data-v="later"]`, 'aria-pressed') === 'false' && await barText(p) === 'No answers yet.' && await p.evaluate(s => document.activeElement === document.querySelector(s), `${sel(c1)} [data-act="verdict"][data-v="later"]`),
      at('Undo takes Decide later back, and focus goes back to the button it undid'));
    // V3: None of these says when it goes, and promises nothing Claude hasn't been sent (D1).
    await p.click(`${sel(c1)} [data-act="verdict"][data-v="none"]`); await p.waitForTimeout(900);
    const vn3 = ((await p.locator(`${sel(c1)} .v-note`).textContent().catch(() => '')) || '').trim();
    expect(/^None of these\. Included in your next send\./.test(vn3) && !/will look again/.test(vn3), at('V3, D1: None of these says it goes with the next send, and promises nothing Claude hasn’t been sent (' + JSON.stringify(vn3) + ')'));
    await p.click(`${sel(c1)} .v-note [data-act="verdict-undo"]`).catch(() => {}); await p.waitForTimeout(900);
    await p.click(`${sel(c1)} [data-act="verdict"][data-v="later"]`);
    if (c2) await pickIn(p, c2, firstOf(c2));
    await p.waitForTimeout(900);
    const b2 = await barText(p);
    if (c2) expect(/^1 answer ready\. 1 decision left for later\./.test(b2), at('the bar names answers and decisions left for later apart (' + b2 + ')'));
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(800);
    const L = await log(p), b3 = await barText(p);
    expect(L.sent.length === 1 && /^Sent to Claude \d{1,2}:\d\d(?:\s[AP]M)?\.$/.test(b3) && await sendOff(p) && !/Claude has your answers/.test(await p.evaluate(() => document.body.innerText)), at('S7: after sending, the bar says “Sent” and its time; nothing says Claude has the answers (' + b3 + ')'));
    const sub1 = subOf(L.sent[0]);
    const heard = () => p.evaluate(() => { const s = document.getElementById('barsay'); return s && s.getAttribute('role') === 'status' && !s.closest('[hidden]') ? s.textContent.trim() : null; });
    const h3 = await heard();
    expect(h3 === b3, at('WCAG 4.1.3: a screen reader hears what Send did, from a status outside the bar (' + JSON.stringify(h3) + ')'));
    if (c2) {
      await pickIn(p, c2, firstOf(c2)); await p.waitForTimeout(900);         // pressed again: the pick is cleared
      const b4 = await barText(p);
      expect(/^1 withdrawn answer ready\./.test(b4), at('S9: an answer cleared after it was sent counts as a withdrawal (' + b4 + ')'));
      await p.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(800);
      const L2 = await log(p), w = L2.sent[L2.sent.length - 1] || '', rec = await sendRec(p, w).catch(() => null);
      const draft2 = await p.evaluate(k => window.__doc('answers', k), c2.key);
      const e2 = entOf(rec, c2.id);
      expect(L2.sent.length === 2 && w.includes('[' + c2.id + ']\n  Withdrawn: you cleared the answer from send ' + sub1 + ' (it was: Picked “' + (firstOf(c2).label || firstOf(c2).id) + '”).') && !!e2 && e2.kind === 'withdrawn'
        && JSON.stringify(e2.supersedes) === JSON.stringify([sub1]) && e2.rev === draft2.rev && e2.hash === draft2.hash,
        at('S9: the withdrawal goes as its own line, naming the send it takes back and what it said, and is recorded as one, replacing that send, at the revision saved'));
    } else skipped.add('two pickable cards for a withdrawal');
    await p.evaluate(() => window.__breakWatch()); await p.waitForTimeout(300);
    expect(/Live updates stopped/.test((await p.locator('.upd:not([hidden])').allTextContents()).join(' ')) && await p.locator('[data-act="relive"]').first().isVisible().catch(() => false), at('A7: when live updates stop, the page says so and offers to start them again'));
    // A7: a try that fails keeps the failure on screen and says so; Reconnect keeps its place while it tries.
    const said = () => p.evaluate(() => document.getElementById('say')?.textContent || '');
    await p.evaluate(() => { window.__watchFails = true; });
    const rl = p.locator('.upd:not([hidden]) [data-act="relive"]').first();
    await rl.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(60);
    const trying = [(await rl.textContent().catch(() => '')) || '', await rl.getAttribute('aria-disabled').catch(() => null), await rl.evaluate(b => b === document.activeElement).catch(() => false)];
    await p.waitForTimeout(600);
    const failed = [/Live updates stopped/.test((await p.locator('.upd:not([hidden])').allTextContents()).join(' ')), (await rl.textContent().catch(() => '')) || '', await said()];
    expect(trying[0] === 'Reconnecting…' && trying[1] === 'true' && trying[2] && failed[0] && failed[1] === 'Reconnect' && failed[2] === 'Live updates are still stopped.',
      at('A7: Reconnect says it is trying and keeps focus; a try that fails leaves the failure showing and says so (' + JSON.stringify([trying, failed]) + ')'));
    // A try that works ends it: the line says Live again, a screen reader hears so, focus stays on that line, and a
    // newer record shows without a reload.
    await p.evaluate(() => { window.__watchFails = false; });
    await rl.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
    const back = [((await p.locator('.upd:not([hidden])').first().textContent().catch(() => '')) || '').trim(), await said(), await p.evaluate(() => !!document.activeElement && document.activeElement.classList.contains('upd'))];
    await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 9000).toISOString(), seq: (PROGRESS.seq || 0) + 9000, work: [...(PROGRESS.work || []), { id: 'after-reconnect', title: 'Arrived after Reconnect', status: 'working', updated: new Date().toISOString() }] });
    await p.waitForTimeout(400);
    await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(300);
    const arrived = await p.locator('#view-work .w[data-id="after-reconnect"]').count(), line = ((await p.locator('.upd:not([hidden])').first().textContent().catch(() => '')) || '').trim();
    await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(300);
    expect(/^(Live, updated|Updated) /.test(back[0]) && back[1] === 'Live updates are back.' && back[2] && arrived === 1 && /^Live, updated/.test(line),
      at('A7: a Reconnect that works ends the failure at once (also before any record arrives), says so, keeps focus on the line, and what arrives next shows live (' + JSON.stringify([back, arrived, line]) + ')'));
    await p.evaluate(() => { window.__failWrites = true; });
    await openCard(p, c1); await pickIn(p, c1, firstOf(c1)); await p.waitForTimeout(2600);
    const b5 = await barText(p), keeps = !(await folded(p, c1));
    await p.evaluate(() => { window.__failWrites = false; });
    expect(/^One change hasn’t saved\./.test(b5) && keeps && await p.locator('#baracts [data-act="bar-retry"]').isVisible(), at('A3, E20: a change that didn’t save says so in the bar with Retry, and its card stays open (' + b5 + ')'));
    const h5 = await heard();
    expect(!!h5 && /^One change hasn’t saved\./.test(h5), at('WCAG 4.1.3: a screen reader hears that a change didn’t save (' + JSON.stringify(h5) + ')'));
    // Retry, once the db answers: the very change saves, and the bar says no more about it.
    await p.click('#baracts [data-act="bar-retry"]').catch(() => {}); await p.waitForTimeout(1500);
    const w5 = await lastWrite(p, 'answers', c1.key);
    expect(!!w5 && w5.data.picks.join() === firstOf(c1).id && !/hasn’t saved/.test(await barText(p)) && (await p.locator(`${sel(c1)} > .dec-body > .note .state`).first().textContent().catch(() => '')) === 'Saved',
      at('A3: Retry saves the change that didn’t, and only then does the card say Saved (' + await barText(p) + ')'));
  });
  // S3: Send takes what the reviewer sees, then checks: another device changed an included card, so nothing goes
  // until the reviewer has looked; the next press sends what they now see.
  await flow('trust-stale', 'all', FRESH_SEED, async (p, at) => {
    const c = cards.find(c => c.mode === 'one' && pickable(c) && (c.choices.length || c.options.length) >= 2);
    if (!c) return skipped.add('one-pick card for a change from another device');
    const [x1, x2] = c.choices.length ? c.choices : c.options;
    await pickIn(p, c, x1); await p.waitForTimeout(1100);
    await p.evaluate(([k, id]) => { const d = window.__doc('answers', k); window.__write('answers', k, { ...d, picks: [id], updatedAt: Date.now(), rev: (d.rev || 0) + 1, writes: { ...(d.writes || {}), elsewhere: 1 } }); }, [c.key, x2.id]);
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(900);
    const L = await log(p), b = await barText(p);
    expect(!L.sent.length && /changed on another device/i.test(b) && await p.locator(`${sel(c)} .elsewhere`).isVisible().catch(() => false), at('S3: an answer changed on another device after Send was pressed stops the send and shows the change (' + b + ')'));
    await p.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(900);
    const L2 = await log(p), m = L2.sent[0] || '';
    expect(L2.sent.length === 1 && m.includes('[' + c.id + ']\n  Picked: “' + (x2.label || x2.id) + '”'), at('S3: the next press sends what the reviewer now sees'));
  });
  // S4, S5: a send cut short comes first, in the bar, until the rest goes, across a reload (a db that lasts, as the
  // real one does), as one send in one thread (N16).
  await flow('trust-cut', 'keep', FRESH_SEED, async (p, at) => {
    const longCards = cards.slice(0, 3), words = Math.ceil(520 / longCards.length);
    const long = i => `Long note ${i}: ` + Array.from({ length: words }, (_, k) => `word${i}x${k}`).join(' ') + ` END${i}`;
    for (const [i, c] of longCards.entries()) await fillNote(p, c, long(i));
    await p.waitForTimeout(1100);
    await p.evaluate(() => { window.__failReply = true; });
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1500);
    const b1 = await barText(p), l1 = await sendLabel(p), part1 = (await log(p)).sent[0] || '', sub = subOf(part1);
    expect(/^1 of \d parts sent\./.test(b1) && l1 === 'Post it' && !(await sendOff(p)), at('S4: a send cut short says “1 of N parts sent.” beside Post it, for a part that may have posted (' + JSON.stringify([b1, l1]) + ')'));
    const h1 = await p.evaluate(() => { const s = document.getElementById('barsay'); return s && s.getAttribute('role') === 'status' ? s.textContent.trim() : null; });
    expect(h1 === b1, at('WCAG 4.1.3: a screen reader hears that the send was cut short (' + JSON.stringify(h1) + ')'));
    await p.waitForTimeout(5500);
    expect(await barText(p) === b1, at('E10: the cut-short state stays in the bar; it never goes by itself'));
    await p.reload(); await p.waitForTimeout(1300);
    const b2 = await barText(p), l2 = await sendLabel(p);
    expect(/^1 of \d parts sent\. Couldn’t confirm part 2: check Comments before trying again\./.test(b2) && l2 === 'Post it', at('S5: after a reload, the send cut short still comes first, and says to check Comments before trying again (' + JSON.stringify([b2, l2]) + ')'));
    await p.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(2600);
    const L = await log(p), view = sub ? sendsIn(await p.evaluate(() => window.__docs('answers'))).find(v => v.sub === sub) : null;
    expect(!L.sent.length && all(L.replies, r => r.threadId === 't1' && r.text.includes(', send ' + sub + ', part ')) && !!view && view.complete && /^Sent to Claude \d{1,2}:\d\d(?:\s[AP]M)?\./.test(await barText(p)),
      at('N16: Post it posts what remains in the same thread as the same send, and only then says Sent'));
  });
  // Changed since you answered: Claude changes a card after the reviewer answered it.
  await flow('trust-changed', 'keep', FRESH_SEED, async (p, at, serve) => {
    const c = cards.find(c => c.mode === 'one' && !c.choices.length && c.options.length >= 2 && c.pick);
    if (!c) return skipped.add('card with Claude’s pick for Changed since you answered');
    const need = async () => +(((await p.locator('#n-review').textContent()) || '').trim() || 0);
    await pickIn(p, c, c.options[0]);
    const w = await writeWhen(p, 'answers', c.key, x => !!x.data.seen), n0 = await need();
    expect(!!w && !!w.data.seen && w.data.seen.sig === c.sig, at('an answer keeps the signature of the card it answered'));
    const data = JSON.parse(JSON.stringify(DATA)), d = data.cards.find(x => x.key === c.key);
    d.options.push({ ...d.options[0], id: 'added', label: 'Added option' });
    const was = d.options.find(o => o.id === d.pick), now = d.options.find(o => o.id !== d.pick && o.id !== 'added');
    d.pick = now.id; d.sig = 'changed-sig';
    serve(data); await p.reload(); await p.waitForTimeout(1300);
    const fs = await p.locator(`${sel(c)} .fold-s`).textContent().catch(() => ''), notice = await p.locator(`${sel(c)} .changed`).textContent().catch(() => '');
    expect(!(await folded(p, c)) && fs === 'Changed since you answered' && notice.includes('Option “Added option” added') && notice.includes('Claude’s pick changed from “' + (was.label || was.id) + '” to “' + (now.label || now.id) + '”') && await need() === n0 + 1,
      at('Changed since you answered: the card opens, says what changed, and counts as needing you (' + JSON.stringify([fs, notice]) + ')'));
    await p.click(`${sel(c)} [data-act="keep"]`).catch(() => {});
    const w2 = await writeWhen(p, 'answers', c.key, x => x.data.kept === true);
    expect(!!w2 && w2.data.kept === true && w2.data.seen && w2.data.seen.sig === 'changed-sig' && !(await p.locator(`${sel(c)} .changed`).isVisible().catch(() => false)) && await need() === n0, at('Keep my answer clears the mark and saves the answer against the card as it is now'));
  });
  // ----- 0.6 round 2: flows on the db and comments this check's server holds -----
  // They outlive reloads and are apart from each device's storage (?bare=1 takes that away); every device and tab of a
  // flow shares them; thread ids only go up; each post is logged with the send records the db held as it posted. A
  // device is a browser context of its own (its own storage, its own clock with ?skew=).
  const PY = process.env.SUPERSTEWARD_PY || join(dirname(fileURLToPath(import.meta.url)), 'supersteward.py');
  const py = (...args) => { const r = spawnSync(process.env.PYTHON || 'python3', [PY, ...args], { encoding: 'utf8' }); return { ok: r.status === 0, out: String(r.stdout || '') + String(r.stderr || '') }; };
  // A copy of this Supersteward folder (without its out/), to change and build again with supersteward.py, or to run answered
  // and sync on: Claude's side, for real.
  const scratchCopy = () => { const d = mkdtempSync(join(tmpdir(), 'supersteward-check-')); cpSync(dir, d, { recursive: true, filter: s => !(s === join(dir, 'out') || s.startsWith(join(dir, 'out') + sep)) }); return d; };
  const dataOf = d => JSON.parse(readFileSync(join(d, 'out', 'index.html'), 'utf8').match(/<script type="application\/json" id="rv-data">([\s\S]*?)<\/script>/)[1]);
  const rebuildIn = (d, edit) => {
    const f = join(d, 'round.json'), round = JSON.parse(readFileSync(f, 'utf8'));
    edit(round); writeFileSync(f, JSON.stringify(round, null, 1));
    const r = py('build', d); if (!r.ok) throw new Error('supersteward.py build failed: ' + r.out.trim().split('\n').slice(-2).join(' '));
    return dataOf(d);
  };
  const rebuild = edit => { const d = scratchCopy(); try { return rebuildIn(d, edit); } finally { rmSync(d, { recursive: true, force: true }); } };
  let dbNow = '';                    // the stand-in db of the flow now running
  // The bar on a phone: its glyph on the words' first line, that line level with Send, how tall it is against what it
  // holds, and whether a tap anywhere on Send lands on Send (no action's tap area reaches over it).
  const barShape = P => P.evaluate(() => {
    const inner = document.querySelector('#sendbar .inner'), g = document.querySelector('#sendbar p > .g'), msg = document.querySelector('#barmsg'), send = document.querySelector('#send');
    const tn = (() => { const w = document.createTreeWalker(msg, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.textContent.trim()) return n; return null; })();
    const line = tn ? (() => { const r = document.createRange(); r.selectNodeContents(tn); return r.getClientRects()[0]; })() : null;
    const mid = r => (r.top + r.bottom) / 2, sr = send.getBoundingClientRect(), gr = g && g.getBoundingClientRect(), ir = inner.getBoundingClientRect(), c = getComputedStyle(inner);
    const acts = [...document.querySelectorAll('#sendbar #baracts .act')].filter(b => !b.hidden && b.getClientRects().length).map(b => b.getBoundingClientRect()), wb = document.querySelector('#what');
    // The actions keep a margin under them on purpose (their tap area stays above the screen's edge).
    const am = acts.length ? parseFloat(getComputedStyle(document.querySelector('#sendbar .acts')).marginBottom) : 0;
    const words = [msg.getBoundingClientRect(), ...(wb && !wb.hidden && wb.getClientRects().length ? [wb.getBoundingClientRect()] : []), ...acts].filter(r => r.width || r.height), top = Math.min(...words.map(r => r.top)), bottom = Math.max(...words.map(r => r.bottom)) + am;
    let off = 0; for (let x = sr.left + 0.5; x < sr.right; x += 2) for (let y = sr.top + 0.5; y < sr.bottom; y += 2) { const e = document.elementFromPoint(x, y); if (e && e.closest('#sendbar .acts')) off++; }
    return { words: msg.textContent.trim().slice(0, 60), glyph: gr && line ? Math.round(Math.abs(mid(gr) - mid(line)) * 10) / 10 : 99, level: line ? Math.round(Math.abs(mid(line) - mid(sr)) * 10) / 10 : 99,
      h: Math.round(ir.height), fit: Math.round(Math.max(bottom - top, sr.height) + parseFloat(c.paddingTop) + parseFloat(c.paddingBottom) + parseFloat(c.borderTopWidth) + parseFloat(c.borderBottomWidth)), offSend: off, acts: acts.length };
  });
  // The bar's groups of actions, each a list of its actions: where each sits, and where its words (a quiet action's
  // icon, an outlined one's edge) start against the bar's words.
  const barGroups = P => P.evaluate(() => {
    const msg = document.querySelector('#barmsg').getBoundingClientRect(), vw = document.documentElement.clientWidth;
    const grps = [...document.querySelectorAll('#sendbar #baracts > .grp')].filter(x => x.getClientRects().length).map(x => [...x.querySelectorAll(':scope > .act')].map(b => { const r = b.getBoundingClientRect(), i = b.querySelector('svg').getBoundingClientRect();
      return { a: b.dataset.act, top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), ink: Math.round((b.dataset.tier === '3' ? i.left : r.left) - msg.left), whole: b.scrollWidth <= b.clientWidth }; }));
    return { vw, send: (document.querySelector('#send span') || {}).textContent || '', grps };
  });
  const twoRows = (g, first, second) => { const [s1 = [], s2 = []] = g.grps, rowOf = gr => gr.every(b => Math.abs(b.top - gr[0].top) <= 1);
    return g.grps.length === 2 && s1.map(b => b.a).join() === first && s2.map(b => b.a).join() === second && rowOf(s1) && rowOf(s2) && s2[0].top >= s1[0].bottom - 1
      && [s1[0], s2[0]].every(b => Math.abs(b.ink) <= 1) && [...s1, ...s2].every(b => b.whole && b.left >= 0 && b.right <= g.vw); };
  // One group of actions on one row, its first on the words' edge (a quiet one's icon), whole words inside the screen.
  const oneRow = (g, ids) => { const [s1 = []] = g.grps;
    return g.grps.length === 1 && s1.map(b => b.a).join() === ids && s1.every(b => Math.abs(b.top - s1[0].top) <= 1) && Math.abs(s1[0].ink) <= 1 && s1.every(b => b.whole && b.left >= 0 && b.right <= g.vw); };
  // Not sending the rest of a send cut short: the quiet link inside What's left (the owner, round 8). Opens What's left,
  // presses it when it is there, then Don't send in the question it asks (0.7), and says whether it was.
  const dropRest = async P => {
    if (!(await P.locator('#whatgoes').isVisible().catch(() => false)) && await P.locator('#what').isVisible().catch(() => false)) { await P.click('#what'); await P.waitForTimeout(150); }
    const n = await P.locator('#whatgoes [data-act="drop-rest"]:visible').count();
    if (n) { await P.click('#whatgoes [data-act="drop-rest"]'); await P.click('#whatgoes [data-act="drop-yes"]', { timeout: 3000 }); }
    return n > 0;
  };
  const dbFlow = async (name, seed, fn, data = null, extra = {}) => {
    if (!runFlow(name)) return;
    if (!cards.length) { skipped.add('card for the trust flows'); return; }
    flowsRun.push(name);
    const dbName = name + '.' + Math.random().toString(36).slice(2, 8);
    dbNow = dbName;
    const serve = d => { page = (d ? withData(d) : html).replace('<head>', '<head>' + stub('all', false, seed, { db: dbName, ...(extra.stub || {}) })); };
    serve(data);
    const ctxs = [], at = what => name + ': ' + what;
    let n = 0, last = null;
    const watch = (p, who) => {
      p.setDefaultTimeout(8000); last = p;
      p.on('pageerror', e => problems.push(at(who + ': page error: ' + e.message)));
      p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|MEDIA_ERR|no supported source/i.test(m.text())) problems.push(at(who + ': console error: ' + m.text())); });
    };
    const go = async (p, q) => { await p.goto(base + '/' + (q ? '?' + q : '') + '#review'); await p.waitForTimeout(1100); return p; };
    // A device: its own storage and clock; the flow's db and comments.
    const open = async (q = '', vp = null, more = {}) => { const ctx = await browser.newContext({ ...(vp ? { viewport: vp } : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }), ...more }); ctxs.push(ctx); const p = await ctx.newPage(); watch(p, 'device ' + (++n)); return go(p, q); };
    // Another tab of a device (it shares that device's storage).
    const tab = async (p, q = '') => { const x = await p.context().newPage(); watch(x, 'tab ' + (++n)); return go(x, q); };
    const db = () => dbOf(dbName);
    const doc = (c, id) => { const m = db().colls.get(c); return m && m.has(id) ? JSON.parse(JSON.stringify(m.get(id))) : null; };
    const put = (c, id, v) => dbOp({ db: dbName, op: 'set', c, id, data: v });
    const del = (c, id) => dbOp({ db: dbName, op: 'delete', c, id });
    const answersNow = () => [...(db().colls.get('answers') || new Map()).entries()].map(([id, v]) => [id, JSON.parse(JSON.stringify(v))]);
    const recs = () => sendsIn(answersNow());
    // The answers collection as Claude exports it for supersteward.py (every doc, with its id), into folder d.
    const exportDb = (d, f = 'db-export.json') => { const path = join(d, f); writeFileSync(path, JSON.stringify({ docs: answersNow().map(([id, v]) => ({ id, data: v })) })); return path; };
    try { await fn({ open, tab, serve, db, doc, put, del, recs, at, exportDb }); }
    catch (e) { problems.push(at('stopped part-way: ' + String(e && e.message || e).split('\n').slice(0, 3).join(' / '))); if (last) await last.screenshot({ path: join(out, name + '-stopped.png') }).catch(() => {}); }
    for (const ctx of ctxs) await ctx.close().catch(() => {});
  };
  const oneOf = () => cards.find(c => c.mode === 'one' && pickable(c) && (c.choices.length || c.options.length) >= 2);
  const optsOf = c => (c.choices.length ? c.choices : c.options);
  const foldWord = (p, c) => p.evaluate(s => document.querySelector(s)?.textContent || '', `${sel(c)} .fold-s`);
  // Round 3's flows: Claude's record as supersteward.py sync wrote it, a command's last words, and cards by kind.
  const progNow = d => JSON.parse(readFileSync(join(d, 'out', 'progress.json'), 'utf8'));
  const tailOf = r => r.out.trim().split('\n').slice(-3).join(' / ');
  const shipCard = () => cards.find(c => c.mode === 'one' && c.choices.length >= 2) || null;
  // A send in parts: each card gets a pick (where it takes one) and a note long enough to fill a part of its own.
  const fillLong = async (p, cs) => { for (const [i, c] of cs.entries()) { await openCard(p, c); if (pickable(c)) await pickIn(p, c, firstOf(c)); await p.fill(noteTa(c), longOf(i + 1)); await p.waitForTimeout(80); } await p.waitForTimeout(1300); };
  // Another host (references/hosts.md): the page runs on any host that gives it the adapter, finds that adapter before
  // the claude.ai runtime, and writes nothing of Claude's: Send, the receipts and every line it writes name the agent
  // the host says. Claude's own words in the round are renamed first, so what still says Claude is the page's. An
  // adapter that breaks the contract is refused by name, and saves nothing.
  const strip = v => (typeof v === 'string' ? v.replace(/Claude/g, 'the agent') : Array.isArray(v) ? v.map(strip) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, strip(x)])) : v);
  await dbFlow('x-host', FRESH_SEED, async ({ open, doc, recs, at }) => {
    const c = oneOf(); if (!c) return skipped.add('a one-pick card for another host');
    const wording = p => p.evaluate(async () => {
      const out = [];
      for (const h of ['#review', '#work']) {
        location.hash = h; await new Promise(r => setTimeout(r, 250));
        out.push(document.body.innerText);
        for (const el of document.querySelectorAll('*')) for (const a of ['aria-label', 'title', 'placeholder', 'aria-description', 'alt']) { const v = el.getAttribute(a); if (v) out.push(v); }
      }
      location.hash = '#review'; await new Promise(r => setTimeout(r, 250));
      return out.join('\n').split('\n').filter(l => /Claude/.test(l));
    });
    const p = await open(); await p.waitForTimeout(1500);
    const calls0 = await p.evaluate(() => ({ ...(window.__hostCalls || {}) }));
    expect(calls0.connect >= 1 && calls0.roundAnswers >= 1, at('the page finds the host’s adapter before the claude.ai runtime, and reads the answers through it (' + JSON.stringify(calls0) + ')'));
    const said = await wording(p);
    expect(!said.length, at('on another host nothing the page writes says Claude (' + JSON.stringify(said.slice(0, 6)) + ')'));
    const w0 = (await log(p)).writes.length, saves0 = calls0.saveAnswer || 0;
    await pickIn(p, c, firstOf(c)); await p.waitForTimeout(1300);
    const label = await p.evaluate(() => (document.querySelector('#send') || {}).textContent || '');
    const w1 = (await log(p)).writes.length, saves1 = await p.evaluate(() => (window.__hostCalls || {}).saveAnswer || 0);
    expect(!!doc('answers', c.key) && label.trim() === 'Send to Codex', at('a pick saves through the adapter, and Send names the host’s agent (' + JSON.stringify(label) + ')'));
    // What the adapter saves is counted with every other write, so "saves nothing" below can fail.
    expect(saves1 > saves0 && w1 > w0, at('a save through the adapter is counted in the flow’s writes (' + JSON.stringify({ saves: saves1 - saves0, writes: w1 - w0 }) + ')'));
    await p.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(1600);
    const L = await log(p), rs = recs(), r = rs.find(x => x.complete), raw = r && doc('answers', DATA.round.id + '--send.' + r.sub);
    const fw = await foldWord(p, c), bar = await barText(p);
    await p.screenshot({ path: join(out, 'x-host-sent.png') }).catch(() => {});
    expect(L.sent.length === 1 && !!raw && raw.to === 'Codex' && /^Sent to Codex \d{1,2}:\d\d(?:\s[AP]M)?$/.test(fw) && /^Sent to Codex \d{1,2}:\d\d(?:\s[AP]M)?\.$/.test(bar),
      at('Send posts once through the adapter, the send record names where it went, and the receipts say so (' + JSON.stringify({ posts: L.sent.length, to: raw && raw.to, fw, bar }) + ')'));
    // A folded row keeps room for the decision and its answer, whatever the receipt says: today's ("Sent to Codex 08:14"),
    // an older day's, and the longest a host's name allows, at phone widths and on a desktop.
    const fit = [];
    if (!(await folded(p, c))) await p.locator(`${sel(c)} > .dec-body > .fold-up`).click({ timeout: 3000 }).catch(() => {});
    for (const width of [320, 360, 390, 768, 1280]) {
      await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(150);
      fit.push(...await p.evaluate(([s, width]) => {
        const b = document.querySelector(s + ' .fold button'), st = b && b.querySelector('.fold-s'), l = b && b.querySelector('.fold-l'), was = st ? st.textContent : '', out = [];
        if (!st || !l) return [{ width, missing: true }];
        for (const t of [was, 'Sent to Codex Dec 18, 08:14', 'Sent to ' + 'W'.repeat(40) + ' Dec 18, 08:14']) {
          st.textContent = t;
          const bs = getComputedStyle(b), inner = b.clientWidth - parseFloat(bs.paddingLeft) - parseFloat(bs.paddingRight) - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--col'));
          const B = b.getBoundingClientRect(), S = st.getBoundingClientRect(), share = l.getBoundingClientRect().width / inner;
          const whole = st.scrollWidth <= st.clientWidth + 1 && S.left >= B.left - 0.5 && S.right <= B.right + 0.5;
          if (share < 0.5 || !whole) out.push({ width, receipt: t.length > 40 ? t.slice(0, 12) + '…(' + t.length + ')' : t, title: Math.round(l.getBoundingClientRect().width), of: Math.round(inner), whole });
        }
        st.textContent = was; return out;
      }, [sel(c), width]));
      if (width === 320 || width === 1280) await p.locator(sel(c)).screenshot({ path: join(out, 'x-host-fold-' + width + '.png') }).catch(() => {});
    }
    await p.setViewportSize({ width: 390, height: 844 });
    expect(!fit.length, at('a folded row’s receipt leaves the decision at least half the row, and shows whole (' + JSON.stringify(fit.slice(0, 6)) + ')'));
    await p.reload(); await p.waitForTimeout(2000);
    const fw2 = await foldWord(p, c), said2 = await wording(p);
    expect(/^Sent to Codex \d{1,2}:\d\d(?:\s[AP]M)?$/.test(fw2) && !said2.length, at('after a reload the receipt still names the host, and nothing says Claude (' + JSON.stringify([fw2, said2.slice(0, 4)]) + ')'));
    // An adapter missing a call the page needs, or of a version the page doesn't know, is refused by name: nothing saves.
    for (const [q, word] of [['hostbroken=saveAnswer', 'saveAnswer'], ['hostv=2', 'version 2']]) {
      const B = await open(q); await B.waitForTimeout(1500);
      const note = await B.evaluate(() => [...document.querySelectorAll('.viewonly')].map(x => x.textContent).join(' '));
      const writes0 = (await log(B)).writes.length;
      const d = cards.find(x => x !== c && pickable(x));
      if (d) { await pickIn(B, d, firstOf(d)).catch(() => {}); await B.waitForTimeout(1300); }
      const writes1 = (await log(B)).writes.length, sent = await B.evaluate(() => { const s = document.querySelector('#send'); return !!s && !s.hidden && s.getAttribute('aria-disabled') !== 'true'; });
      const uses = await B.evaluate(() => window.__runtimeUses);
      expect(note.includes(word) && note.includes('Codex') && writes1 === writes0 && !sent && uses === 0, at('an adapter that breaks the contract (' + q + ') is named in a notice, saves nothing, can’t send, and the claude.ai runtime goes unused (' + JSON.stringify({ note, writes: writes1 - writes0, sent, uses }) + ')'));
      // Its hand-off is copied without answers, and the message never asks for a sign-in, which can't mend an adapter.
      await B.evaluate(() => { try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } }); } catch (e) {} });
      await B.click('#view-review [data-act="copy-handoff"]'); await B.waitForTimeout(400);
      const hand = ((await B.locator('#toast').textContent().catch(() => '')) || '').trim();
      expect(/without your answers/i.test(hand) && /Codex/.test(hand) && !/sign/i.test(hand), at('an adapter that breaks the contract (' + q + '): Copy hand-off says the page can’t read answers on Codex, not that the reviewer should sign in (' + JSON.stringify(hand) + ')'));
    }
    // voiceWhere is a sentence the page shows as text: one with & or quotes is kept; one that isn't a line is refused.
    for (const [vw, ok] of [['Voice works in Chrome & Edge, in the "desktop" app.', true], [' Voice works in Chrome.', false], ['Voice\nworks', false]]) {
      const V = await open('hostvoice=' + encodeURIComponent(vw)); await V.waitForTimeout(1200);
      const note = await V.evaluate(() => [...document.querySelectorAll('.viewonly')].map(x => x.textContent).join(' '));
      expect(ok ? !note : /voiceWhere/.test(note), at('an adapter’s voiceWhere ' + JSON.stringify(vw) + (ok ? ' is kept, the adapter used' : ' is refused by name') + ' (' + JSON.stringify(note) + ')'));
    }
    expect(await p.evaluate(() => window.__runtimeUses) === 0, at('on a host with its own adapter the page never asks the claude.ai runtime for anything'));
    // Any call may throw, at once as well as later (hosts.md), and the page takes that as the call's failure: nothing
    // escapes it uncaught, the saved answers still load, and a live line that throws says live updates stopped and
    // offers Reconnect.
    for (const k of ['watchProgress', 'leases', 'seenMarks', 'line.connect', 'can']) {
      const T = await open('hostthrow=' + k); await T.waitForTimeout(2500);
      const got = await T.evaluate(() => ({ calls: { ...(window.__hostCalls || {}) }, escaped: window.__escaped.slice(0, 3), bar: (document.querySelector('#sendbar') || {}).textContent || '',
        upd: [...document.querySelectorAll('.upd:not([hidden])')].map(x => x.textContent).join(' | '), relive: !!document.querySelector('.upd:not([hidden]) [data-act="relive"]') }));
      const live = k !== 'watchProgress' || (/Live updates stopped/.test(got.upd) && got.relive);
      expect(got.calls[k] >= 1 && !got.escaped.length && got.calls.roundAnswers >= 1 && !/haven’t loaded yet/.test(got.bar) && live,
        at('a ' + k + ' that throws at once is a failure the page handles: nothing escapes, the answers load' + (k === 'watchProgress' ? ', and live updates say they stopped, with Reconnect' : '') + ' (' + JSON.stringify(got) + ')'));
    }
    // An adapter whose calls answer at once (a plain value, no promise), as hosts.md allows: saves, the edit records a
    // later save replaces, a reload, a send and its lease all work as with one that answers later.
    const d2 = cards.find(x => x !== c && pickable(x));
    if (d2) {
      const S = await open('hostsync=1'); await S.waitForTimeout(1500);
      await pickIn(S, d2, firstOf(d2)).catch(() => {}); await S.waitForTimeout(1300);
      await fillNote(S, d2, 'Words that answer at once').catch(() => {}); await S.waitForTimeout(1300);
      await S.fill(noteTa(d2), 'Words that answer at once, again').catch(() => {}); await S.waitForTimeout(1500);
      const st = await S.locator(`${noteBox(d2)} .state`).textContent().catch(() => ''), removed = await S.evaluate(() => (window.__hostCalls || {}).remove || 0);
      await S.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await S.waitForTimeout(1600);
      const bar = await barText(S);
      await S.reload(); await S.waitForTimeout(2000);
      const kept = await S.evaluate(s => (document.querySelector(s) || {}).value || '', noteTa(d2)).catch(() => ''), fw3 = await foldWord(S, d2), dd = doc('answers', d2.key);
      expect(st === 'Saved' && removed >= 1 && /^Sent to Codex \d{1,2}:\d\d(?:\s[AP]M)?\.$/.test(bar) && !!dd && dd.note === 'Words that answer at once, again' && (kept === dd.note || /^Sent to Codex \d{1,2}:\d\d(?:\s[AP]M)?$/.test(fw3)),
        at('an adapter whose calls return plain values saves, replaces its edit records, sends and loads again (' + JSON.stringify({ st, removed, bar, note: dd && dd.note, fw3 }) + ')'));
    }
  }, strip(DATA), { stub: { host: { name: 'Codex', agent: 'Codex', channel: 'the Codex thread' } } });
  // B1, B11: a send records the revision and hash of what was saved; a save that lands late never confirms a newer edit;
  // a read that fails before a save leaves the change unsaved.
  await dbFlow('p1-revisions', FRESH_SEED, async ({ open, doc, at }) => {
    const c = oneOf(), tc = cards.find(x => x !== c && x.mode === 'none') || cards.find(x => x !== c);
    if (!c || !tc) return skipped.add('one-pick card and a second card for revisions');
    const p = await open(), x1 = firstOf(c);
    await pickIn(p, c, x1); await p.waitForTimeout(1300);
    const d1 = doc('answers', c.key);
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1300);
    const m1 = (await log(p)).sent[0] || '', s1 = subOf(m1), r1 = await sendRec(p, m1), e1 = entOf(r1, c.id);
    expect(!!d1 && d1.rev > 0 && d1.hash === answerHashN(d1) && !!e1 && e1.rev === d1.rev && e1.hash === d1.hash,
      at('B1: a send records the revision and hash of the answer as saved, the hash supersteward.py computes (' + JSON.stringify([d1 && d1.rev, d1 && d1.hash, e1 && e1.rev, e1 && e1.hash]) + ')'));
    await openCard(p, c); await pickIn(p, c, x1); await p.waitForTimeout(1300);           // pressed again: cleared
    const d2 = doc('answers', c.key);
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1300);
    const m2 = (await log(p)).sent[1] || '', r2 = await sendRec(p, m2), e2 = entOf(r2, c.id);
    expect(!!d2 && !!d1 && d2.rev > d1.rev && !!e2 && e2.kind === 'withdrawn' && e2.rev === d2.rev && e2.hash === d2.hash && JSON.stringify(e2.supersedes) === JSON.stringify([s1]),
      at('B1: a withdrawal is recorded at the revision saved, naming the send it replaces (' + JSON.stringify(e2 && [e2.kind, e2.rev, e2.supersedes]) + ')'));
    const state = () => p.locator(`${noteBox(tc)} .state`).textContent().catch(() => '');
    await p.evaluate(() => { window.__holdWrites = true; });
    await fillNote(p, tc, 'First words'); await p.waitForTimeout(1000);        // its save is on its way, held
    await p.fill(noteTa(tc), 'Second words'); await p.waitForTimeout(100);      // a newer edit, not saved yet
    await p.evaluate(() => window.__releaseWrites()); await p.waitForTimeout(250);
    const sA = await state();
    await p.waitForTimeout(1800);
    const sB = await state(), d3 = doc('answers', tc.key);
    expect(sA === 'Saving…' && sB === 'Saved' && !!d3 && d3.note === 'Second words', at('B11: an older save landing while a newer edit waits says Saving…, and Saved only once the newer edit is saved (' + JSON.stringify([sA, sB]) + ')'));
    await p.evaluate(() => { window.__failDocReads = true; });
    await p.fill(noteTa(tc), 'Third words'); await p.waitForTimeout(1300);
    const b3 = await barText(p), st3 = await state(), open3 = !(await folded(p, tc));
    await p.evaluate(() => { window.__failDocReads = false; }); await p.waitForTimeout(3800);
    const d4 = doc('answers', tc.key), b4 = await barText(p);
    expect(/^One change hasn’t saved\./.test(b3) && /^Not saved/.test(st3) && open3 && !!d4 && d4.note === 'Third words' && await state() === 'Saved' && !/hasn’t saved/.test(b4),
      at('B11: a read that fails before saving leaves the change unsaved, in the bar and on its open card, until it saves (' + JSON.stringify([b3, st3, b4]) + ')'));
  });
  // B2: the record of a send is saved before anything posts; a part that posts while its record can't be saved is
  // recorded on the next visit from this device's receipt.
  await dbFlow('p1-record', FRESH_SEED, async ({ open, recs, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for send records');
    const p = await open(), [x1, x2] = optsOf(c);
    await pickIn(p, c, x1); await p.waitForTimeout(1300);
    await p.evaluate(() => { window.__hangSendRec = true; });
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(9500);
    let L = await log(p); const b1 = await barText(p);
    expect(!L.sent.length && /Couldn’t record this send, so nothing was sent/.test(b1) && !(await sendOff(p)), at('B2: a send whose record never saves posts nothing, and says so (' + b1 + ')'));
    await p.evaluate(() => { window.__hangSendRec = false; window.__failSendRec = true; });
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1500);
    L = await log(p); const b2 = await barText(p);
    expect(!L.sent.length && /Couldn’t record this send, so nothing was sent/.test(b2), at('B2: a send whose record save fails posts nothing either (' + b2 + ')'));
    await p.evaluate(() => { window.__failSendRec = false; });
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1500);
    L = await log(p);
    const post = (L.posts || [])[0], sub = subOf(post && post.text), id = DATA.round.id + '--send.' + sub, rec = recs().find(r => r.id === sub);
    expect(!!post && post.recs.some(r => r.id === id) && !post.recs.some(r => r.id.startsWith(id + '.0.ok')) && !!rec && rec.complete && rec.done === 1,
      at('B2: a send is recorded before its comment posts, and its part is confirmed after (' + (sub || 'no id') + ')'));
    expect(recs().length >= 1 && recs().filter(r => r.complete).length === 1 && recs().every(r => r.complete || !r.started), at('B2: sends that never posted are never taken for sends (' + recs().map(r => r.done + '/' + r.total + (r.started ? '' : ' not started')).join(', ') + ')'));
    if (x2) {
      await openCard(p, c); await pickIn(p, c, x2); await p.waitForTimeout(1300);
      await p.evaluate(() => { window.__afterPost = () => { window.__failSendRec = true; }; });
      await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1500);
      L = await log(p);
      const post2 = (L.posts || [])[1], sub2 = subOf(post2 && post2.text), before = recs().find(r => r.id === sub2);
      await p.reload(); await p.waitForTimeout(2600);
      const after = recs().find(r => r.id === sub2), b3 = await barText(p);
      expect(!!post2 && !!before && before.done === 0 && !!after && after.complete && /^Sent to Claude \d{1,2}:\d\d(?:\s[AP]M)?\./.test(b3),
        at('B2: a part that posted while its record couldn’t be saved is recorded on the next visit, from the receipt this device kept (' + JSON.stringify([before && before.done, after && after.done, b3]) + ')'));
    }
  });
  // B3, B4: Claude changes a card after it was answered and builds the page again (supersteward.py, for real).
  await dbFlow('p1-changed', FRESH_SEED, async ({ open, serve, recs, at }) => {
    const c = cards.find(c => c.mode === 'one' && !c.choices.length && c.options.length >= 2 && c.options.every(o => o.label)), other = cards.find(x => x !== c && pickable(x));
    if (!c || !other) return skipped.add('one-pick card with labelled options for a changed card');
    const p = await open(), was = c.options[0].label;
    await pickIn(p, c, c.options[0]); await p.waitForTimeout(1300);
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1300);
    const s1 = subOf((await log(p)).sent[0]);
    const r0 = recs().find(r => r.id === s1), k0 = r0 && r0.entries[c.id];
    expect(!!k0 && k0.card?.options?.[0]?.label === was && k0.sig === c.sig, at('B4: a send keeps the words and signature its card had when it went (' + JSON.stringify(k0 ? { sig: k0.sig || null, label: k0.card?.options?.[0]?.label ?? null } : null) + ')'));
    let data;
    try { data = rebuild(r => { r.cards.find(k => k.id === c.id).options[0].label = 'Ship it now'; }); } catch (e) { return problems.push(at(String(e.message))); }
    const nc = data.cards.find(x => x.id === c.id);
    expect(!!nc.sig && nc.sig !== c.sig, at('B3: supersteward.py gives a card whose option changed meaning a new signature'));
    serve(data); await p.reload(); await p.waitForTimeout(1500);
    const notice = await p.locator(`${sel(c)} .changed`).textContent().catch(() => '');
    expect(!(await folded(p, c)) && notice.includes('Changed since you answered') && notice.includes('Option “' + was + '” is now “Ship it now”.'), at('B3: the card opens and says what changed, in the words before and after (' + JSON.stringify(notice) + ')'));
    await pickIn(p, other, firstOf(other)); await p.waitForTimeout(1300);
    const b1 = await barText(p);
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1300);
    const m2 = (await log(p)).sent[1] || '';
    expect(/changed since you answered/.test(b1) && !!m2 && !m2.includes('[' + c.id + ']') && m2.includes('[' + other.id + ']'), at('B3: Send leaves a changed card out until the reviewer has looked, and the bar says why (' + b1 + ')'));
    await openCard(p, c); await p.click(`${sel(c)} [data-act="keep"]`); await p.waitForTimeout(1300);
    const b2 = await barText(p);
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1300);
    const m3 = (await log(p)).sent[2] || '', r3 = await sendRec(p, m3), e3 = entOf(r3, c.id), r1 = recs().find(r => r.id === s1), B3 = blocksOf(m3)[c.id] || [];
    expect(/^1 updated answer ready\./.test(b2) && B3.includes('Picked: “Ship it now”') && B3.includes('Kept after the card changed.') && B3.includes('Replaces your answer from send ' + s1 + '.') && !!e3 && e3.sig === nc.sig && e3.card.options[0].label === 'Ship it now',
      at('B3: Keep my answer makes it ready again, a confirmation sent in the card’s new words (' + JSON.stringify([b2, B3]) + ')'));
    expect(!!r1 && r1.entries[c.id].card.options[0].label === was && r1.entries[c.id].sig === c.sig, at('B4: after the card changed, the first send still holds the words and signature its card had then (' + JSON.stringify(r1 && r1.entries[c.id].card.options[0].label) + ')'));
    // A second change; a note on the card leaves the change for the reviewer to look at.
    try { data = rebuild(r => { r.cards.find(k => k.id === c.id).options[0].label = 'Ship it Friday'; }); } catch (e) { return problems.push(at(String(e.message))); }
    serve(data); await p.reload(); await p.waitForTimeout(1500);
    await fillNote(p, c, 'A thought, not a decision'); await p.waitForTimeout(1300);
    expect(await p.locator(`${sel(c)} .changed`).isVisible() && /changed since you answered/.test(await barText(p)), at('B3: a note on a changed card never clears the change'));
  });
  // B5: two devices send the same answer at once: it posts once, and every record adds up.
  await dbFlow('p1-race', FRESH_SEED, async ({ open, recs, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for two devices sending');
    const A = await open();
    await pickIn(A, c, firstOf(c)); await A.waitForTimeout(1300);
    const B = await open();
    await A.evaluate(() => { window.__slowQuery = 1500; });
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(150);
    await B.locator(SEND).click({ timeout: 3000 }); await B.waitForTimeout(1000);
    // The device that waits for the other's lease reads what it sent once it may: wait until neither is still at it.
    const busy = P => P.evaluate(() => (document.querySelector('#send span') || {}).textContent === 'Sending…');
    for (let t = Date.now(); Date.now() - t < 30000 && ((await busy(A)) || (await busy(B)));) await A.waitForTimeout(300);
    // Under the send lease the first to press takes it and posts; without one, the first to claim the send does. Either
    // way exactly one device posts, and the other is the one that stops.
    const L = await log(A), posts = L.sent.filter(m => m.includes('[' + c.id + ']')), bA = await barText(A), bB = await barText(B);
    const kinds = recs().flatMap(r => Object.values(r.entries).map(e => e.kind));
    const [stop, bS] = /just sent this/.test(bA) ? [A, bA] : [B, bB];
    expect(posts.length === 1 && all(kinds, k => ['answer', 'note', 'later', 'withdrawn'].includes(k)) && /just sent this/.test(bS) && !(/just sent this/.test(bA) && /just sent this/.test(bB)) && await stop.locator(`${sel(c)} .elsewhere`).isVisible().catch(() => false),
      at('B5: the same answer sent from two devices at once posts once; the device that stopped says another sent it (' + JSON.stringify([posts.length, kinds, bA, bB]) + ')'));
  });
  // S4, B6, B7: a send in parts, cut off by a reload while a reply was on its way, on a device that keeps nothing.
  await dbFlow('p1-cut', FRESH_SEED, async ({ open, recs, at }) => {
    const longCards = cards.slice(0, 3), words = Math.ceil(520 / longCards.length);
    const long = i => `Long note ${i}: ` + Array.from({ length: words }, (_, k) => `word${i}x${k}`).join(' ') + ` END${i}`;
    const p = await open('bare=1');
    for (const [i, c] of longCards.entries()) await fillNote(p, c, long(i));
    await p.waitForTimeout(1300);
    // Part 2 really goes out and its answer is lost on the way back: It's there, said later, is true.
    await p.evaluate(() => { window.__hangAfterReply = true; });
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1800);
    const sub = subOf((await log(p)).sent[0]), r1 = recs().find(r => r.id === sub);
    if (!r1 || r1.total < 2) return problems.push(at('long answers made no send in parts (' + (r1 ? r1.total + ' part' : 'no record') + ')'));
    if ((await log(p)).replies.length !== 1) return problems.push(at('part 2 did not go out before its answer was lost (' + (await log(p)).replies.length + ' replies)'));
    await p.reload(); await p.waitForTimeout(1800);
    const b1 = await barText(p), l1 = await sendLabel(p);
    const m1 = await barLines(p);
    expect(/^1 of \d parts sent\.$/.test(m1.head) && /^Couldn’t confirm part 2: check Comments/.test(m1.rest) && m1.below && m1.whole.trim() === b1,
      at('the bar says how far the send got on one line and what to do on the line under it, its words unchanged (' + JSON.stringify(m1) + ')'));
    expect(r1.done === 1 && /^1 of \d parts sent\. Couldn’t confirm part 2: check Comments before trying again\./.test(b1) && l1 === 'Post it',
      at('S4: a reload while a reply was on its way, on a device that keeps nothing, finds the send in the db at the part it reached, and offers to post the unconfirmed part only after Comments is checked (' + JSON.stringify([b1, l1]) + ')'));
    // Beside Post it (the owner, round 7: give the buttons intention, primary, secondary, tertiary; are three needed?):
    // What's left only shows a list, so it is a disclosure under the words, never among the actions; It's there settles
    // the send, so it is outlined, with its tick. The bar offers only the way forward (the owner, round 8: no one would
    // send like that): not sending the rest is a quiet link inside What's left, never one of the bar's buttons. Down to
    // 320 px it shows its whole words inside its edges and the screen's, from the words' edge, and is as tall as Send
    // with its corner; What's left reaches 44 px on touch.
    for (const width of [390, 375, 370, 369, 320]) {
      await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(250);
      const fit = await p.evaluate(() => {
        const col = v => { const i = document.createElement('i'); i.style.color = v; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
        const bs = [...document.querySelectorAll('#sendbar #baracts .act')].filter(b => !b.hidden && b.getClientRects().length), rs = bs.map(b => b.getBoundingClientRect());
        const send = document.querySelector('#send'), sr = send.getBoundingClientRect(), msg = document.querySelector('#barmsg').getBoundingClientRect(), what = document.querySelector('#what'), wr = what.getBoundingClientRect();
        const look = b => { const c = getComputedStyle(b); return { t: b.textContent.trim(), tier: b.dataset.tier, icon: (b.querySelector(':scope > svg use') || {}).getAttribute?.('href') || '', bg: c.backgroundColor, col: c.color, ring: /inset/.test(c.boxShadow), h: Math.round(b.getBoundingClientRect().height), rad: parseFloat(c.borderTopLeftRadius) }; };
        return { n: bs.length, vw: document.documentElement.clientWidth, looks: bs.map(look), send: { h: Math.round(sr.height), rad: parseFloat(getComputedStyle(send).borderTopLeftRadius) },
          raised: col('var(--raised)'), ink: col('var(--ink)'), ink2: col('var(--ink-2)'),
          what: { shown: !what.hidden && !!what.getClientRects().length, inActs: !!what.closest('.acts'), under: wr.top >= msg.bottom - 1 && Math.abs(wr.left - msg.left) <= 1, h: Math.round(wr.height), bg: getComputedStyle(what).backgroundColor, chev: !!what.querySelector('svg use[href="#i-down"]') },
          bad: bs.filter((b, i) => { const r = rs[i], c = getComputedStyle(b), g = document.createRange(); g.selectNodeContents(b.querySelector('span')); const t = g.getBoundingClientRect();
            return b.scrollWidth > b.clientWidth || t.left < r.left + parseFloat(c.paddingLeft) - 1 || t.right > r.right - parseFloat(c.paddingRight) + 1 || r.left < 0 || r.right > document.documentElement.clientWidth; }).map(b => b.textContent.trim()),
          overlap: rs.some((a, i) => rs.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)),
          row: rs.every((r, i) => Math.abs(r.top - rs[0].top) < 1 && (!i || r.left >= rs[i - 1].right - 1)) && !!rs.length && Math.abs(rs[0].left - msg.left) <= 1 }; });
      const [a] = fit.looks;
      expect(fit.n === 1 && a.t === 'It’s there' && a.tier === '2' && a.icon === '#i-check' && a.bg === fit.raised && a.ring && a.col === fit.ink
        && fit.looks.every(x => x.h === fit.send.h && x.rad === fit.send.rad),
        at('at ' + width + ' px beside Post it: only It’s there, outlined with its tick, in the ink, in Send’s height and corner; no Drop among the bar’s buttons (' + JSON.stringify(fit.looks) + ')'));
      expect(fit.what.shown && !fit.what.inActs && fit.what.under && fit.what.chev && (fit.what.bg === 'rgba(0, 0, 0, 0)' || fit.what.bg === 'transparent') && fit.what.h >= 44,
        at('at ' + width + ' px What’s left is a disclosure under the words with its chevron, not one of the actions, 44 px to tap (' + JSON.stringify(fit.what) + ')'));
      expect(!fit.bad.length && !fit.overlap && fit.row, at('at ' + width + ' px the action shows its whole words, inside the screen, from the words’ edge (' + JSON.stringify({ bad: fit.bad, overlap: fit.overlap, row: fit.row }) + ')'));
      await p.locator('#sendbar .inner').screenshot({ path: join(out, 'p1-cut-bar-' + width + '.png') }).catch(() => {});
    }
    // Beside Post it, a change that doesn't save on a card outside the send (the design review, round 8): It's there on
    // one row, Retry and Show on a row of their own under it, down to 320 px. The change is undone after.
    const other = cards.find(c => !longCards.includes(c));
    if (other) {
      await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(250);
      await p.evaluate(() => { window.__failDraft = true; });
      await fillNote(p, other, 'Check the colours'); await p.waitForTimeout(2600);
      for (const width of [390, 320]) {
        await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(250);
        const g = await barGroups(p);
        expect(g.send === 'Post it' && twoRows(g, 'bar-there', 'bar-retry,bar-show'),
          at('at ' + width + ' px, a change that didn’t save beside Post it: It’s there on one row, Retry and Show together on a row of their own under it, each row from the words’ edge, whole words inside the screen (' + JSON.stringify(g) + ')'));
      }
      await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(250);
      await p.evaluate(() => { window.__failDraft = false; });
      await p.click('#baracts [data-act="bar-retry"]'); await p.waitForTimeout(1500);
      await fillNote(p, other, ''); await p.waitForTimeout(1400);
      expect(!(await p.locator('#baracts [data-act="bar-retry"]').count()) && (await sendLabel(p)) === 'Post it', at('the change outside the send saves and is undone; the bar is back to Post it'));
    } else skipped.add('a card outside a send in parts, for a change that doesn’t save');
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(250);
    await p.click('#what'); await p.waitForTimeout(150);
    const left = await p.$$eval('#whatgoes li a', as => as.map(a => a.getAttribute('href').replace('#item-', ''))), restKeys = longCards.filter(c => !wentIn(r1, c.id)).map(c => c.key);
    const whatName = ((await p.locator('#what').textContent()) || '').trim();
    await p.keyboard.press('Escape');
    expect(whatName === 'What’s left' && restKeys.length > 0 && JSON.stringify(left) === JSON.stringify(restKeys), at('What’s left lists the answers still to go (' + left.join(', ') + ')'));
    const fix = longCards.find(c => restKeys.includes(c.key));
    await fillNote(p, fix, 'Do not ship'); await p.waitForTimeout(1400);
    const b2 = await barText(p), l2 = await sendLabel(p);
    // Uncertain and changed since, at 320 px (the review of round 9: five or six lines): four lines at most.
    const n2 = {};
    for (const w of [320, 375, 390]) { await p.setViewportSize({ width: w, height: 700 }); await p.waitForTimeout(300); n2[w] = await p.evaluate(() => { const m = document.querySelector('#barmsg'); return Math.round(m.getBoundingClientRect().height / parseFloat(getComputedStyle(m).lineHeight)); }); await p.screenshot({ path: join(out, 'r10-bar-unsure-' + w + '.png') }).catch(() => {}); }
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(250);
    expect(Object.values(n2).every(n => n <= 4) && /, or choose Don’t send the rest under What’s left\.$/.test(b2), at('at 320, 375 and 390 px, the bar’s words for a part that may have posted and an answer changed since take four lines at most, and name Don’t send the rest (' + JSON.stringify(n2) + ': ' + JSON.stringify(b2) + ')'));
    const two = await p.evaluate(() => ({ acts: [...document.querySelectorAll('#sendbar #baracts .act')].filter(b => !b.hidden && b.getClientRects().length).map(b => [b.textContent.trim(), b.dataset.tier, Math.round((b.querySelector('svg').getBoundingClientRect().left - document.querySelector('#barmsg').getBoundingClientRect().left) * 10) / 10]),
      // Its words under the message's (its 44 px reach overlaps the message's line space by design, as What goes does).
      what: (b => !b.hidden && !!b.getClientRects().length && b.querySelector('span').getBoundingClientRect().top >= document.querySelector('#barmsg').getBoundingClientRect().bottom - 1)(document.querySelector('#what')) }));
    expect(!two.acts.length && two.what, at('beside It’s there: no other action in the bar, and What’s left under the words (' + JSON.stringify(two) + ')'));
    await p.click('#what'); await p.waitForTimeout(150);
    const nowLines = await p.locator('#whatgoes .now').allTextContents().catch(() => []), drop = ((await p.locator('#whatgoes [data-act="drop-rest"]:visible').textContent().catch(() => '')) || '').trim();
    await p.keyboard.press('Escape');
    expect(/check Comments/.test(b2) && /or choose Don’t send the rest under What’s left/.test(b2) && l2 === 'It’s there' && drop === 'Don’t send the rest' && nowLines.some(x => x.includes('Do not ship')),
      at('B6: an answer still to go that changed since never lets the old part post again: It’s there (the reviewer found it in Comments), and What’s left shows the answer as it is now, with Don’t send the rest under it (' + JSON.stringify([b2, l2, drop]) + ')'));
    // A change that doesn't save while the send waits on It's there (the design review, round 8): Retry and Show save a
    // change, not the send, so they keep together on a row of their own, Retry (outlined) first; the row starts at the
    // words' edge, its words whole and inside the screen, down to 320 px.
    await p.evaluate(() => { window.__failDraft = true; });
    await fillNote(p, fix, 'Do not ship yet'); await p.waitForTimeout(2600);
    for (const width of [390, 320]) {
      await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(250);
      const g = await barGroups(p);
      expect(g.send === 'It’s there' && oneRow(g, 'bar-retry,bar-show'),
        at('at ' + width + ' px, a change that didn’t save beside It’s there: Retry and Show together on one row, from the words’ edge, whole words inside the screen (' + JSON.stringify(g) + ')'));
    }
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(250);
    await p.evaluate(() => { window.__failDraft = false; });
    await p.click('#baracts [data-act="bar-retry"]'); await p.waitForTimeout(1500);
    expect(!(await p.locator('#baracts [data-act="bar-retry"]').count()), at('once the db answers, the change saves, and Retry and Show go'));
    const q = await open('bare=1');
    await Promise.all([p.locator(SEND).click({ timeout: 3000 }), q.locator(SEND).click({ timeout: 3000 })]);
    // The tab reloaded above held the send lease while its reply hung; nothing can tell a tab gone from a tab on another
    // device, so both wait out that lease (20 s) before either notes the part. Wait until neither is still at it.
    const busy = P => P.evaluate(() => (document.querySelector('#send span') || {}).textContent === 'Sending…');
    for (let t = Date.now(); Date.now() - t < 30000 && ((await busy(p)) || (await busy(q)));) await p.waitForTimeout(500);
    const L2 = await log(p), r2 = recs().find(r => r.id === sub), ok1 = r2 ? r2.ok.get(1) || [] : [];
    expect(L2.sent.length === 1 && L2.replies.length === 1 && !twice(L2).length && !!r2 && r2.complete && ok1.length === 1 && ok1[0].reviewer === true,
      at('B7: two devices saying It’s there at once confirm the part once, as the reviewer’s one confirmation, and post nothing more (' + JSON.stringify({ replies: L2.replies.length, done: r2 && r2.done, oks: ok1.map(o => ({ by: o.by, reviewer: o.reviewer })) }) + ')'));
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(900);
    const b3 = await barText(p), want3 = pickable(fix) ? '1 note ready.' : '1 updated answer ready.';
    expect(b3.startsWith(want3), at('B6: the answer corrected meanwhile is ready for the next send, as ' + JSON.stringify(want3) + ' (' + b3 + ')'));
    const m3 = await barLines(p);
    expect(m3.head === want3 && (b3 === want3 ? !m3.rest : m3.below), at('a one-sentence bar message has no second line (' + JSON.stringify(m3) + ')'));
  });
  // A7 (old-page protection): Claude starts a newer round while a send goes in parts, and this round isn't among the
  // rounds the record lists (its costs): the order Claude keeps says it's newer, the rest waits, and the bar says why.
  await dbFlow('p2-newer', FRESH_SEED, async ({ open, recs, at }) => {
    const longCards = cards.slice(0, 3), words = Math.ceil(520 / longCards.length);
    const long = i => `Long note ${i}: ` + Array.from({ length: words }, (_, k) => `word${i}x${k}`).join(' ') + ` END${i}`;
    const p = await open();
    for (const [i, c] of longCards.entries()) await fillNote(p, c, long(i));
    await p.waitForTimeout(1300);
    const newer = { ...PROGRESS, round: 'r-next', order: [DATA.round.id, 'r-next'], rounds: [], work: [], updated: new Date(Date.now() + 5000).toISOString(), seq: (PROGRESS.seq || 0) + 5000 };
    await p.evaluate(rec => { window.__afterPost = () => { window.__slowRecReads = 900; window.__write('progress', 'now', rec); }; }, newer);
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(3000);
    const L = await log(p), sub = subOf(L.sent[0] || ''), r = recs().find(x => x.id === sub), b = await barText(p), off = await sendOff(p);
    expect(!!r && r.total >= 2 && L.sent.length === 1 && L.replies.length === 0 && r.done === 1 && !r.complete && b === 'Claude has started a newer round. Reload the page to see it.' && off,
      at('a newer round, known by the order Claude keeps (this round not among its costs), stops the rest of a send in parts and says so (' + JSON.stringify([r && r.total, L.sent.length, L.replies.length, r && r.done, b, off]) + ')'));
  });
  // B9: clocks that disagree never decide what is newest.
  await dbFlow('p1-skew', FRESH_SEED, async ({ open, recs, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for clocks that disagree');
    const [x1, x2] = optsOf(c);
    const A = await open('skew=' + DAY);                    // this phone's clock is a day ahead
    await pickIn(A, c, x1); await A.waitForTimeout(1300);
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(1300);
    const sA = subOf((await log(A)).sent[0]);
    const B = await open('skew=' + (-3600000));             // this one an hour behind
    await openCard(B, c); await pickIn(B, c, x2); await B.waitForTimeout(1300);
    const bB = await barText(B);
    expect(/^1 updated answer ready\./.test(bB), at('B9: an answer changed on a device whose clock is behind is ready to send, never taken for sent (' + bB + ')'));
    await B.locator(SEND).click({ timeout: 3000 }); await B.waitForTimeout(1300);
    const mB = (await log(B)).sent[1] || '', rB = recs().find(r => r.id === subOf(mB));
    expect(!!rB && JSON.stringify(rB.entries[c.id].supersedes) === JSON.stringify([sA]) && (blocksOf(mB)[c.id] || [])[0] === 'Picked: “' + (x2.label || x2.id) + '”', at('B9: its send replaces the one from the phone ahead by name, not by time'));
    await A.reload(); await A.waitForTimeout(1500);
    const picked = await A.locator(c.choices.length ? `${sel(c)} [data-act="choose"][aria-checked="true"]` : `${sel(c)} .tile[data-picked]`).evaluateAll(xs => xs.map(x => x.dataset.choice || x.dataset.opt).join());
    const fw = await foldWord(A, c), bA = await barText(A);
    expect(picked === x2.id && /^Sent to Claude (.+, )?\d{1,2}:\d\d(?:\s[AP]M)?$/.test(fw) && /^Sent to Claude (.+, )?\d{1,2}:\d\d(?:\s[AP]M)?\.$/.test(bA), at('B9: the phone ahead shows the newer answer, sent (' + JSON.stringify([picked, fw, bA]) + ')'));
  });
  // B12: Undo rewrite never puts old words over newer ones from elsewhere.
  await dbFlow('p1-undo', FRESH_SEED, async ({ open, doc, at }) => {
    const c = cards.find(x => x.mode === 'none') || cards[0], box = noteBox(c);
    const A = await open();
    await fillNote(A, c, 'please make it calmer'); await A.waitForTimeout(1300);
    await A.click(`${box} [data-act="tidy"]`); await A.waitForTimeout(800);
    await A.click(`${box} [data-act="tidy-use"]`); await A.waitForTimeout(1300);
    const undoShown = await A.locator(`${box} [data-act="tidy-undo"]`).isVisible().catch(() => false);
    const B = await open();
    await fillNote(B, c, 'B wrote this instead'); await B.waitForTimeout(1300);
    await A.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await A.waitForTimeout(900);
    const shownA = await A.inputValue(noteTa(c)), undoAfter = await A.locator(`${box} [data-act="tidy-undo"]`).isVisible().catch(() => false);
    if (undoAfter) { await A.click(`${box} [data-act="tidy-undo"]`).catch(() => {}); await A.waitForTimeout(1300); }
    const d = doc('answers', c.key);
    expect(undoShown && shownA === 'B wrote this instead' && !undoAfter && !!d && d.note === 'B wrote this instead', at('B12: once the field holds newer words from elsewhere, Undo rewrite is gone, so it can never put the old words over them (' + JSON.stringify([undoShown, shownA, undoAfter, d && d.note]) + ')'));
  });
  // B14: ids JavaScript gives a meaning of its own are ids like any other.
  {
    const nc = cards.find(c => c.mode === 'none'), oc = cards.find(c => c.mode === 'one' && !c.choices.length && c.options.length >= 1 && c !== nc);
    if (nc || oc) {
      const data = JSON.parse(JSON.stringify(DATA)), ODD = ['constructor', 'toString', 'valueOf', 'hasOwnProperty'];
      const proto = cards.flatMap(c => c.options).find(o => o.type === 'text') || { type: 'text', text: 'An option to compare' };
      if (nc) { const d = data.cards.find(c => c.key === nc.key); for (const id of ODD) d.options.push({ ...proto, id, label: 'Option ' + id }); }
      if (oc) { const d = data.cards.find(c => c.key === oc.key); d.options.push({ ...(d.options.find(o => o.type === 'text') || d.options[0]), id: 'constructor', label: 'Option constructor' }); }
      await dbFlow('p1-ids', FRESH_SEED, async ({ open, at }) => {
        const p = await open();
        if (nc) { await fillNote(p, nc, 'Only the note'); await p.waitForTimeout(300); }
        if (oc) { await openCard(p, oc); await p.click(`${sel(oc)} .tile[data-opt="constructor"] [data-act="pick"]`); }
        await p.waitForTimeout(1300);
        await p.click('#what'); await p.waitForTimeout(150);
        const what = (await p.locator('#whatgoes').textContent().catch(() => '')) || '';
        await p.keyboard.press('Escape');
        await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1300);
        const m = (await log(p)).sent[0] || '', Bn = nc ? blocksOf(m)[nc.id] || [] : null, Bo = oc ? blocksOf(m)[oc.id] || [] : null;
        expect((!nc || JSON.stringify(Bn) === JSON.stringify(['Note: “Only the note”'])) && (!oc || JSON.stringify(Bo) === JSON.stringify(['Picked: “Option constructor”'])) && !/native code|function |\[object/.test(m + what),
          at('B14: options called constructor, toString, valueOf and hasOwnProperty are options like any other: nothing invented in the message or What goes, and one can be picked (' + JSON.stringify([Bn, Bo]) + ')'));
      }, data);
    } else skipped.add('card for odd option ids');
  }
  // B8: an answer Claude took from chat (supersteward.py answered --use-drafts, for real, after build and published) and
  // replied to says Claude replied; clearing it sends a withdrawal of it, by name.
  await dbFlow('p1-chat', FRESH_SEED, async ({ open, put, exportDb, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for an answer taken from chat');
    const x1 = firstOf(c), p = await open(), d = scratchCopy();
    try {
      await pickIn(p, c, x1); await p.waitForTimeout(1300);
      let r = py('build', d); if (r.ok) r = py('published', d, '--no-cost');
      if (r.ok) r = py('answered', d, '--db', exportDb(d), '--use-drafts', '--status', 'replied', '--no-cost');
      const s = r.ok ? py('sync', d) : r;
      if (!r.ok || !s.ok) return problems.push(at('supersteward.py failed: ' + tailOf(r.ok ? s : r)));
      put('progress', 'now', progNow(d)); await p.waitForTimeout(1500);
      const fw = await foldWord(p, c), b0 = await barText(p);
      expect(fw === 'Claude replied' && b0 === 'Nothing new to send.', at('B8: an answer Claude took from chat and replied to says Claude replied, and isn’t offered again (' + JSON.stringify([fw, b0]) + ')'));
      const chat = ((progNow(d).entries || {})[c.id] || []).find(e => e && e.source === 'chat');
      await openCard(p, c); await pickIn(p, c, x1); await p.waitForTimeout(1300);       // cleared
      const b1 = await barText(p);
      await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1300);
      const B = blocksOf((await log(p)).sent[0] || '')[c.id] || [];
      expect(!!chat && /^1 withdrawn answer ready\./.test(b1) && B[0] === 'Withdrawn: you cleared the answer from send ' + chat.sub + ' (it was: Picked “' + (x1.label || x1.id) + '”).', at('B8: clearing an answer taken from chat sends a withdrawal of it (' + JSON.stringify([b1, B[0]]) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // Toasts: 50 ms for each character when that's longer than 5 s; a second one waits its turn; Send hides none.
  {
    const c = oneOf();
    if (c) {
      const data = JSON.parse(JSON.stringify(DATA));
      data.cards.find(x => x.key === c.key).title = 'A decision with a long title, long enough that the toast about it has more than a hundred characters';
      await dbFlow('p3-toast', FRESH_SEED, async ({ open, put, doc, at }) => {
        const p = await open();
        await pickIn(p, c, firstOf(c)); await p.waitForTimeout(1300);
        const x = doc('answers', c.key); put('answers', c.key, { ...x, note: 'From elsewhere', rev: x.rev + 1, writes: { ...x.writes, elsewhere: 1 } });
        await watchToasts(p);
        await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(300);
        const msg = ((await p.locator('#toast').textContent()) || '').trim(), want = Math.max(5000, 50 * msg.length);
        await openCard(p, c); await p.click(`${sel(c)} [data-act="verdict"][data-v="later"]`); await p.waitForTimeout(300);
        const still = ((await p.locator('#toast').textContent()) || '').trim();
        const first = await toastGone(p, want + 3000), on1 = !!first && first.ms >= want - 20 && msg.startsWith(first.msg);
        await p.waitForTimeout(500);
        const next = ((await p.locator('#toast').textContent()) || '').trim(), undo = await p.locator('#toast .toast-act').isVisible().catch(() => false);
        expect(/^Another edit arrived/.test(msg) && msg.length > 100 && still === msg && on1 && /^Left for later\./.test(next) && undo,
          at('a toast stays 50 ms a character (' + want + ' ms for this one), and one that comes early waits its turn, its Undo intact (' + JSON.stringify([msg.length, still === msg, first && first.ms, next]) + ')'));
        await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(500);
        expect(await p.locator('#toast .toast-act').isVisible().catch(() => false), at('Send never hides a toast that offers Undo'));
      }, data);
    } else skipped.add('one-pick card for toasts');
  }
  // A toast's time runs only while it can be read: while the page is hidden, or the toast is held under the pointer or
  // has focus, its clock stops (the ring stays full); afterwards it has the rest of its time, not a last moment, and then
  // goes. One that comes while the page is hidden waits for the page to show before its time starts. After Undo pressed
  // from the keyboard, the next toast runs its time (a regression step: in Chromium focus moves to the card, so a
  // focusout fires; showToast's own clearing of a stale focus hold is for engines where it doesn't, and isn't reached here).
  await dbFlow('x-toast', FRESH_SEED, async ({ open, at }) => {
    const ks = cards.filter(pickable).slice(0, 5); if (ks.length < 5) return skipped.add('five pickable cards for toast pauses');
    const P = await open('', { width: 1280, height: 800 }), later = k => `${sel(k)} [data-act="verdict"][data-v="later"]`;
    const shown = v => P.evaluate(h => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, !v);
    const on = () => P.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('on') ? (t.firstChild ? t.firstChild.textContent : '') : ''; });
    const lasts = async () => { const t0 = Date.now(); while (await on() && Date.now() - t0 < 12000) await P.waitForTimeout(100); return Date.now() - t0; };
    const tap = async k => { await openCard(P, k); await P.click(later(k)); await P.mouse.move(2, 2); };
    // The Undo toast has 8 seconds; the rest of it, and then it goes (lasts() gives up at 12 s, so a toast that never goes fails).
    // Holds start 4 s in, so the rest (about 4 s) is told apart from its time starting over (8 s).
    const rest = (r, left) => r >= left - 1000 && r <= left + 1500;
    const ringFull = () => P.evaluate(() => { const t = document.getElementById('toast'), b = t.querySelector('.toast-act'); return t.classList.contains('held') && !!b && getComputedStyle(b, '::before').animationName === 'none'; });
    // Hidden 4 seconds after it shows: still there when the page comes back, with about 4 of its 8 seconds left.
    await tap(ks[0]); await P.waitForTimeout(4000); await shown(false); await P.waitForTimeout(9000);
    const m1 = await on(); await shown(true); const r1 = await lasts();
    expect(/^Left for later\./.test(m1) && rest(r1, 4000), at('a toast waits while the page is hidden, then has the rest of its time and goes (' + JSON.stringify([m1, r1]) + ')'));
    // Shown while the page is hidden: its time starts when the page shows.
    await shown(false); await tap(ks[1]); await P.waitForTimeout(9000);
    const m2 = await on(); await shown(true); const r2 = await lasts();
    expect(/^Left for later\./.test(m2) && rest(r2, 8000), at('a toast that comes while the page is hidden starts its time when the page shows, and then goes (' + JSON.stringify([m2, r2]) + ')'));
    // Held under the pointer for longer than its time: let go, it has the rest of its time, not a moment and a half.
    await tap(ks[2]); await P.waitForTimeout(4000); await P.hover('#toast'); await P.waitForTimeout(9000);
    const m3 = await on(), f3 = await ringFull(); await P.mouse.move(2, 2); const r3 = await lasts();
    expect(/^Left for later\./.test(m3) && f3 && rest(r3, 4000), at('a toast held under the pointer keeps its ring full, then has the rest of its time and goes (' + JSON.stringify([m3, f3, r3]) + ')'));
    // Focus on Undo from the keyboard holds it the same way; focus moving on lets it go.
    await tap(ks[3]); await P.waitForTimeout(4000); await P.focus('#toast .toast-act'); await P.waitForTimeout(9000);
    const m4 = await on(), f4 = await ringFull(); await P.evaluate(() => document.activeElement.blur()); const r4 = await lasts();
    expect(/^Left for later\./.test(m4) && f4 && rest(r4, 4000), at('a toast with focus in it keeps its ring full, then has the rest of its time and goes (' + JSON.stringify([m4, f4, r4]) + ')'));
    // After Undo pressed from the keyboard, the next toast still runs its time.
    await tap(ks[4]); await P.waitForTimeout(300); await P.focus('#toast .toast-act'); await P.keyboard.press('Enter'); await P.waitForTimeout(600);
    await tap(ks[4]); const m5 = await on(), r5 = await lasts();
    expect(/^Left for later\./.test(m5) && rest(r5, 8000), at('after Undo pressed from the keyboard, the next toast runs its time and goes (' + JSON.stringify([m5, r5]) + ')'));
  });
  // What goes, left open, follows the answers; Tab reaches it before Send; the top says answered, then sent.
  await dbFlow('p3-what', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for What goes');
    const [x1, x2] = optsOf(c), p = await open();
    const up = async x => { await openCard(p, c); const s = c.choices.length ? `${sel(c)} [data-act="choose"][data-choice="${x.id}"]` : `${tileSel(c, x)} [data-act="pick"]`; await p.locator(s).evaluate(b => { b.scrollIntoView({ block: 'start' }); scrollBy(0, -140); }); await p.click(s); };
    await up(x1); await p.waitForTimeout(1300);
    await p.click('#what'); await p.waitForTimeout(150);
    const before = (await p.locator('#whatgoes').textContent()) || '';
    await up(x2); await p.waitForTimeout(500);
    const after = (await p.locator('#whatgoes').textContent()) || '', still = await p.locator('#whatgoes').isVisible();
    expect(still && before.includes('Picked: “' + (x1.label || x1.id) + '”') && after.includes('Picked: “' + (x2.label || x2.id) + '”') && !after.includes('“' + (x1.label || x1.id) + '”'),
      at('What goes, left open, follows the answer as it changes (' + JSON.stringify([before.slice(0, 80), after.slice(0, 80)]) + ')'));
    // A message that comes while What goes is open sits above its list, never over it.
    const k2 = cards.find(k => k !== c && pickable(k));
    if (k2) {
      const lt = `${sel(k2)} [data-act="verdict"][data-v="later"]`;
      await openCard(p, k2); await p.locator(lt).evaluate(b => { b.scrollIntoView({ block: 'start' }); scrollBy(0, -140); }); await p.click(lt); await p.waitForTimeout(400);
      const geo = await p.evaluate(() => { const t = document.getElementById('toast'), w = document.getElementById('whatgoes'); return { on: t.classList.contains('on'), open: !w.hidden, tb: Math.round(t.getBoundingClientRect().bottom), wt: Math.round(w.getBoundingClientRect().top) }; });
      expect(geo.on && geo.open && geo.tb <= geo.wt, at('a message shown while What goes is open sits above its list (' + JSON.stringify(geo) + ')'));
      await p.click('#toast [data-act], #toast button').catch(() => {}); await p.waitForTimeout(400);
    } else skipped.add('a second pickable card for a message over What goes');
    await p.focus('#what'); const order = [];
    for (let i = 0; i < 6; i++) { await p.keyboard.press('Tab'); order.push(await p.evaluate(() => { const a = document.activeElement; return a.id || (a.closest('#whatgoes') ? 'whatgoes' : a.tagName); })); if (order[order.length - 1] === 'send') break; }
    expect(order[0] === 'whatgoes' && order.includes('send') && order.indexOf('whatgoes') < order.indexOf('send'), at('Tab goes from What goes into its list, then on to Send (' + order.join(' → ') + ')'));
    await p.keyboard.press('Escape');
    // Every card answered, nothing sent yet: the top says so, and says sent only once it is.
    for (const k of cards) {
      if (k === c) continue;
      await openCard(p, k);
      if (pickable(k)) await pickIn(p, k, firstOf(k)); else await p.fill(noteTa(k), 'Looks right');
      await p.waitForTimeout(150);
    }
    await p.waitForTimeout(1500);
    const top1 = ((await p.locator('#summary li').first().textContent()) || '').trim();
    await p.locator(SEND).click({ timeout: 3000 }); await p.waitForTimeout(1500);
    const top2 = ((await p.locator('#summary li').first().textContent()) || '').trim();
    expect(top1 === 'All decisions answered' && top2 === 'All answers sent', at('the top says “All decisions answered” until the answers are sent, then “All answers sent” (' + JSON.stringify([top1, top2]) + ')'));
  });
  // A save the db refuses for good: the page turns read-only, says why, and offers the answers to copy.
  await dbFlow('p3-denied', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a refused save');
    const p = await open();
    await p.evaluate(() => { window.__denyWrites = true; });
    await pickIn(p, c, firstOf(c)); await p.waitForTimeout(1500);
    const notice = (await p.locator('.readonly').textContent().catch(() => '')) || '', locked = await p.locator(`${sel(c)} [data-act="verdict"]`).first().isDisabled().catch(() => false);
    await p.click('.readonly [data-act="copy-answers"]').catch(() => {}); await p.waitForTimeout(400);
    const copied = (await p.locator('.readonly .copybox').inputValue().catch(() => '')) || '', toastNow = (await p.locator('#toast').textContent().catch(() => '')) || '';
    expect(/couldn’t save your answers/.test(notice) && locked && (/^Copied\./.test(toastNow) || (copied.includes('[' + c.id + ']') && copied.includes('not sent'))) && !(await p.locator('#sendbar').isVisible()),
      at('a save refused for good makes the page read-only, says why, and offers the answers to copy for chat (' + JSON.stringify([notice.slice(0, 60), locked, toastNow]) + ')'));
    // The same refusal where only the page's editors can use Comments: it names that, never says Saved, and the copy
    // still holds the answer; with no Comments at all, the same.
    for (const [hook, words] of [['__writersOnly', /couldn’t save your answers: only its editors can\./], ['__noSession', /couldn’t save your answers\. Copy them/]]) {
      const q = await open();
      await q.evaluate(h => { window[h] = true; window.__denyWrites = true; document.dispatchEvent(new Event('visibilitychange')); }, hook); await q.waitForTimeout(400);
      const c2 = cards.find(x => x !== c && pickable(x)) || c;
      await pickIn(q, c2, firstOf(c2)); await q.waitForTimeout(1500);
      const n2 = (await q.locator('.readonly').textContent().catch(() => '')) || '', st2 = await q.locator('#view-review .note .state').allTextContents().catch(() => []);
      await q.evaluate(() => { try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('no clipboard here'); } } }); } catch (e) {} });
      await q.click('.readonly [data-act="copy-answers"]').catch(() => {}); await q.waitForTimeout(400);
      const cp2 = (await q.locator('.readonly .copybox').inputValue().catch(() => '')) || '';
      expect(words.test(n2) && !st2.includes('Saved') && cp2.includes('[' + c2.id + ']') && !(await q.locator('#sendbar').isVisible()),
        at('a save refused ' + (hook === '__writersOnly' ? 'where only editors can use Comments' : 'with no Comments') + ' says so, never Saved, and the copy holds the answer (' + JSON.stringify([n2.slice(0, 70), st2.filter(Boolean), cp2.slice(0, 40)]) + ')'));
    }
  });
  // A1: signed out learned late (after ten seconds, when the fields had opened for writing): they close again, and
  // the page says how to answer.
  await dbFlow('p2-late-signout', FRESH_SEED, async ({ open, at }) => {
    const p = await open('lateout=10800');
    await p.waitForTimeout(9300);           // the fields open at 10 s, the db says "signed out" at 10.8 s
    const mid = await p.evaluate(() => [...document.querySelectorAll('#view-review .dec-body > .note textarea')].some(t => !t.readOnly));
    await p.waitForTimeout(1500);
    const ro = await p.evaluate(() => ({ nn: document.querySelectorAll('#view-review textarea').length, notes: [...document.querySelectorAll('#view-review textarea')].every(t => t.readOnly), np: document.querySelectorAll('#view-review [data-act="pick"], #view-review [data-act="choose"], #view-review [data-act="verdict"]').length, picks: [...document.querySelectorAll('#view-review [data-act="pick"], #view-review [data-act="choose"], #view-review [data-act="verdict"]')].every(b => b.disabled || b.getAttribute('aria-disabled') === 'true'), notice: document.querySelector('.viewonly')?.textContent || '' }));
    expect(mid && ro.nn >= cards.length && (ro.np > 0 || !cards.some(pickable)) && ro.notes && ro.picks && /can’t save answers.*signed in to Claude.*ask Claude to switch saving on/.test(ro.notice) && !(await p.locator('#sendbar').isVisible()),
      at('A1: signed out, learned after the fields opened, closes them again and says how to answer (' + JSON.stringify({ mid, ...ro, notice: ro.notice.slice(0, 40) }) + ')'));
  });
  // The round trip: the page's own records, read by supersteward.py answered; Claude replies; sync; the page shows it.
  await dbFlow('e2e', FRESH_SEED, async ({ open, put, recs, db, at }) => {
    const c1 = oneOf(), c2 = cards.find(c => c !== c1 && pickable(c));
    if (!c1 || !c2) return skipped.add('two pickable cards for the round trip');
    const A = await open(), [x1, x2] = optsOf(c1);
    await pickIn(A, c1, x1); await openCard(A, c2); await A.click(`${sel(c2)} [data-act="verdict"][data-v="later"]`); await A.waitForTimeout(1300);
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(1300);
    const sub1 = subOf((await log(A)).sent[0]);
    const d = scratchCopy();
    try {
      const exportDb = () => { const f = join(d, 'db-export.json'); writeFileSync(f, JSON.stringify({ docs: [...(db().colls.get('answers') || new Map()).entries()].map(([id, data]) => ({ id, data })) })); return f; };
      const tail = r => r.out.trim().split('\n').slice(-3).join(' / ');
      let r = py('answered', d, '--db', exportDb(), '--no-cost');
      expect(r.ok && r.out.includes(sub1) && r.out.includes(x1.label || x1.id), at('round trip: supersteward.py answered reads the page’s own records (' + (r.ok ? 'send ' + sub1 : tail(r)) + ')'));
      r = py('answered', d, '--db', exportDb(), '--thread', 't1', '--status', 'replied', '--no-cost');
      let s = py('sync', d);
      const prog = () => JSON.parse(readFileSync(join(d, 'out', 'progress.json'), 'utf8'));
      expect(r.ok && !/inconsistent/i.test(r.out), at('round trip: supersteward.py finds every record the page wrote consistent (' + tail(r) + ')'));
      if (r.ok && s.ok) { put('progress', 'now', prog()); await A.waitForTimeout(1500); }
      const f1 = await foldWord(A, c1), f2 = await foldWord(A, c2), bar = await barText(A);
      expect(r.ok && s.ok && f1 === 'Claude replied' && /^Sent to Claude \d{1,2}:\d\d(?:\s[AP]M)?$/.test(f2) && /^Claude replied to your \d{1,2}:\d\d(?:\s[AP]M)? send\./.test(bar),
        at('round trip: after Claude replies and syncs, the answer says Claude replied (a card left for later stays Sent) and the bar says Claude replied (' + JSON.stringify(r.ok && s.ok ? [f1, f2, bar] : [tail(r), tail(s)]) + ')'));
      // C9: Claude's records are ordered by seq, never by a time to the second: each sync's is greater, and a record
      // written in the same second as the last still reaches the page.
      if (r.ok && s.ok) {
        const p1 = prog(), s2 = py('sync', d), p2 = s2.ok ? prog() : {};
        expect(s2.ok && Number.isInteger(p1.seq) && Number.isInteger(p2.seq) && p2.seq > p1.seq, at('C9: each sync’s record carries a seq greater than the last (' + JSON.stringify([p1.seq, p2.seq]) + ')'));
        put('progress', 'now', { ...p1, seq: (p1.seq || 0) + 1, settled: {} }); await A.waitForTimeout(1500);
        const fEq = await foldWord(A, c1);
        put('progress', 'now', { ...p1, seq: (p1.seq || 0) + 2 }); await A.waitForTimeout(1500);
        expect(fEq !== 'Claude replied' && await foldWord(A, c1) === 'Claude replied', at('C9: two records of the same second both reach the page, in order (' + JSON.stringify(fEq) + ')'));
      }
      // A second device, its clock an hour behind, changes the answer; its first send's record fails to save. Times are
      // shown by the sender's clock, so near midnight the first device shows the day too ("Sent Dec 16, 23:36").
      const B = await open('skew=' + (-3600000));
      await openCard(B, c1); await pickIn(B, c1, x2); await B.waitForTimeout(1300);
      await B.evaluate(() => { window.__failSendRec = true; }); await B.locator(SEND).click({ timeout: 3000 }); await B.waitForTimeout(1300);
      const n0 = (await log(B)).sent.length;
      await B.evaluate(() => { window.__failSendRec = false; }); await B.locator(SEND).click({ timeout: 3000 }); await B.waitForTimeout(1300);
      const L = await log(B), sub2 = subOf(L.sent[L.sent.length - 1]);
      r = py('answered', d, '--db', exportDb(), '--no-cost');
      s = py('sync', d);
      expect(n0 === 1 && L.sent.length === 2 && r.ok && s.ok && r.out.includes(sub2) && r.out.includes(x2.label || x2.id), at('round trip: the answer sent from a second device (its clock behind, its first record write failed) is the one Claude reads (' + (r.ok ? 'send ' + sub2 : tail(r)) + ')'));
      if (r.ok && s.ok) { put('progress', 'now', prog()); await A.waitForTimeout(1500); }
      await A.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await A.waitForTimeout(900);
      const pickedA = await A.locator(c1.choices.length ? `${sel(c1)} [data-act="choose"][aria-checked="true"]` : `${sel(c1)} .tile[data-picked]`).evaluateAll(xs => xs.map(x => x.dataset.choice || x.dataset.opt).join());
      const f3 = await foldWord(A, c1);
      expect(pickedA === x2.id && /^Sent to Claude ([A-Z][a-z]{2} \d{1,2}, )?\d{1,2}:\d\d(?:\s[AP]M)?$/.test(f3), at('round trip: the first device shows the newer answer as Sent, not Claude replied: Claude hasn’t replied to it (' + JSON.stringify([pickedA, f3]) + ')'));
      // B4: an option renamed after it was sent keeps the words it had, in Claude's digest.
      try { rebuildIn(d, round => { const k = round.cards.find(x => x.id === c1.id); (k.choices && k.choices.length ? k.choices : k.options).find(o => o.id === x2.id).label = 'Renamed after sending'; }); } catch (e) { return problems.push(at(String(e.message))); }
      r = py('answered', d, '--db', exportDb(), '--no-cost');
      expect(r.ok && r.out.includes('“' + (x2.label || x2.id) + '”') && !/Picked:? “Renamed after sending”/.test(r.out), at('round trip: an option renamed after it was sent keeps the words it had in Claude’s digest (' + (r.ok ? 'ok' : tail(r)) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // ----- 0.6 round 3: each class of bug, not only its example (Codex's review of round 2, 13 Dec) -----
  // A send is written once and never rewritten; each part's confirmation is a record of its own; order comes from
  // revisions and named replacement, never a clock; every reader uses the card as the reviewer saw it. Each flow here
  // is a reproduction from that review (its id in the words) and fails on the page of round 2 (4bf63a54).
  // C1: a tab whose claim on the rest of a send lands late posts nothing again and moves nothing back.
  await dbFlow('r3-claim', FRESH_SEED, async ({ open, recs, at }) => {
    const cs = cards.filter(pickable).slice(0, 4); if (cs.length < 4) return skipped.add('four pickable cards for a send in four parts');
    const P = await open();
    await fillLong(P, cs);
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
    const sub = subOf((await log(P)).sent[0] || ''), r0 = recs().find(r => r.id === sub);
    if (!r0 || r0.total !== 4 || r0.done !== 1) return problems.push(at('four long answers made no send cut after its first part (' + JSON.stringify(r0 && [r0.total, r0.done]) + ')'));
    await P.evaluate(() => { window.__failReply = false; });
    const A = await open('bare=1'), B = await open('bare=1');
    await B.evaluate(() => { window.__holdWrites = true; });
    await B.locator(SEND).click({ timeout: 3000 }); await B.waitForTimeout(600);
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(3000);
    await B.evaluate(() => window.__releaseWrites()); await B.waitForTimeout(4000);
    const L = await log(A), r1 = recs().find(r => r.id === sub);
    const C = await open('bare=1'), bC = await barText(C);
    expect(!twice(L).length && L.replies.length === 3 && all(L.replies, r => r.threadId === 't1') && !!r1 && r1.complete && /^Sent /.test(bC) && !/ready/.test(bC),
      at('C1: a tab whose claim on the rest of a send lands late posts nothing again and moves nothing back: each part once, the send complete, a new device says Sent (' + JSON.stringify({ twice: twice(L), replies: L.replies.length, done: r1 && r1.done, bar: bC }) + ')'));
  });
  // C1: Don't send the rest, pressed on a view of a send from before another tab finished it, drops nothing that went.
  await dbFlow('r3-stale-drop', FRESH_SEED, async ({ open, recs, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for a stale Drop');
    const A = await open();
    await fillLong(A, cs);
    await A.evaluate(() => { window.__failReply = 'rate_limited'; });
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(2500);
    const sub = subOf((await log(A)).sent[0] || ''), r0 = recs().find(r => r.id === sub);
    if (!r0 || r0.total !== 2 || r0.done !== 1) return problems.push(at('two long answers made no send cut after its first part'));
    // B's view of the sends stays as it was (its live answers stall) while A finishes: its Drop is pressed on that view,
    // and the press must land (a Drop already gone would check nothing).
    const B = await open('bare=1'); await B.click('#what').catch(() => {}); await B.waitForTimeout(150);
    const dropB = await B.locator('#whatgoes [data-act="drop-rest"]:visible').count();
    await B.evaluate(() => { window.__muteAnswers = true; });
    await A.evaluate(() => { window.__failReply = false; });
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(2500);
    const r1a = recs().find(r => r.id === sub), dropStill = await B.locator('#whatgoes [data-act="drop-rest"]:visible').count();
    await B.click('#whatgoes [data-act="drop-rest"]:visible', { timeout: 3000 }); await B.click('#whatgoes [data-act="drop-yes"]', { timeout: 3000 }); await B.waitForTimeout(2500);
    const t = ((await B.locator('#toast').textContent()) || '').trim(), r1 = recs().find(r => r.id === sub);
    const C = await open('bare=1'), bC = await barText(C), folds = [];
    for (const c of cs) folds.push(await foldWord(C, c));
    expect(dropB > 0 && dropStill > 0 && !!r1a && r1a.complete && !!r1 && r1.complete && !r1.drop && !/won’t be sent/.test(t) && /^Sent /.test(bC) && all(folds, f => /^Sent /.test(f)),
      at('C1: Drop pressed on a view from before another tab finished the send drops nothing that went; a new device says both answers were sent (' + JSON.stringify({ stale: dropStill, toast: t, done: r1 && r1.done, drop: r1 && r1.drop, bar: bC, folds }) + ')'));
  });
  // C2: a part Comments took while its record couldn't be saved, then a refresh and a reload before the retry: this
  // device's receipt is kept until the db shows the part, and the part is recorded from it, never posted again.
  await dbFlow('r3-receipt', FRESH_SEED, async ({ open, recs, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a receipt');
    const P = await open();
    await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
    await P.evaluate(() => { window.__afterPost = () => { window.__failSendRec = true; }; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(500);
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(800);
    const before = recs()[0];
    await P.reload(); await P.waitForTimeout(2600);
    const L = await log(P), sub = subOf(L.sent[0] || ''), r1 = recs().find(r => r.id === sub), b = await barText(P);
    const C = await open('bare=1'), fw = await foldWord(C, c), bC = await barText(C);
    expect(L.sent.length === 1 && !L.replies.length && !!before && !before.complete && !!r1 && r1.complete && /^Sent to Claude \d{1,2}:\d\d(?:\s[AP]M)?\./.test(b) && /^Sent /.test(fw) && !/ready/.test(bC),
      at('C2: a part posted while its record couldn’t be saved, refreshed and reloaded before the retry, is recorded from this device’s receipt and never posts again (' + JSON.stringify({ before: before && before.done, after: r1 && r1.done, bar: b, fold: fw }) + ')'));
  });
  // C2: while a part that posted can't be recorded, the next part waits (its record first), and the bar says so; once
  // the record saves, the send stands where it was.
  await dbFlow('r3-unrecorded', FRESH_SEED, async ({ open, recs, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for an unrecorded part');
    const P = await open();
    await fillLong(P, cs);
    await P.evaluate(() => { window.__afterPost = () => { window.__failSendRec = true; }; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(16000);
    const L = await log(P), b1 = await barText(P);
    await P.evaluate(() => { window.__failSendRec = false; document.dispatchEvent(new Event('visibilitychange')); }); await P.waitForTimeout(2500);
    const sub = subOf(L.sent[0] || ''), r = recs().find(x => x.id === sub), b2 = await barText(P), l2 = await sendLabel(P);
    expect(L.sent.length === 1 && !L.replies.length && /record/.test(b1) && !!r && r.done === 1 && /^1 of 2 parts sent\./.test(b2) && l2 === 'Send the rest',
      at('C2: while a posted part can’t be recorded the rest waits and the bar says so; once recorded, the send stands at 1 of 2 (' + JSON.stringify({ replies: L.replies.length, b1, b2, l2, done: r && r.done }) + ')'));
  });
  // C2: a send's record that lands after its page gave up on it is no send: nothing went, nothing says it may have.
  await dbFlow('r3-late-record', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a late record');
    const P = await open();
    await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
    await P.evaluate(() => { window.__lateSendRec = 11000; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(9500);
    const b1 = await barText(P);
    await P.waitForTimeout(3000);
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    const L = await log(P), b2 = await barText(P), l2 = await sendLabel(P);
    const C = await open('bare=1'), bC = await barText(C), lC = await sendLabel(C);
    expect(!L.sent.length && /nothing was sent/.test(b1) && !/Check Comments|Couldn’t confirm/.test(b2) && l2 === 'Send to Claude' && /ready\./.test(bC) && lC === 'Send to Claude',
      at('C2: a send record that lands after its page gave up is no send: nothing posted, and this device and a new one offer the answer to send (' + JSON.stringify({ b1, b2, l2, bC, lC }) + ')'));
  });
  // C3: a card written while Send checks for changes (and changed elsewhere meanwhile) never goes as it was.
  await dbFlow('r3-writing', FRESH_SEED, async ({ open, doc, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a write during the check');
    const [x1, x2] = optsOf(c), P = await open();
    await pickIn(P, c, x1); await P.waitForTimeout(1300);
    const B = await open();         // another device, open on the same answer
    await P.evaluate(() => { window.__slowQuery = 4000; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(300);
    await P.evaluate(() => { window.__holdWrites = true; });
    await openCard(P, c); await pickIn(P, c, x2); await P.waitForTimeout(400);          // its save waits (held)
    // Meanwhile the other device writes the card as a page does (its own rev, hash and writer).
    await fillNote(B, c, 'Wait: the fix lands Friday'); await B.waitForTimeout(1300);
    const d = doc('answers', c.key);
    if (!d || d.note !== 'Wait: the fix lands Friday') return problems.push(at('the other device’s note didn’t save in time (' + JSON.stringify(d && d.note) + ')'));
    await P.waitForTimeout(3000);
    const L1 = await log(P);
    await P.evaluate(() => { window.__slowQuery = 0; window.__releaseWrites(); }); await P.waitForTimeout(2500);
    const L2 = await log(P), went = [...new Set([...L1.sent, ...L2.sent])].filter(m => m.includes('[' + c.id + ']'));
    expect(!went.length, at('C3: a card written while Send checks for changes, and changed elsewhere meanwhile, never goes as it was (' + went.length + ' posted)'));
  });
  // C3: a draft missing from the db is unknown, never a withdrawal: the answer sent still stands.
  await dbFlow('r3-missing', FRESH_SEED, async ({ open, del, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a missing draft');
    const x1 = firstOf(c), P = await open();
    await pickIn(P, c, x1); await P.waitForTimeout(1300);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
    del('answers', c.key);
    const C = await open('bare=1'), b = await barText(C), fw = await foldWord(C, c);
    await openCard(C, c);
    const picked = await C.locator(c.choices.length ? `${sel(c)} [data-act="choose"][aria-checked="true"]` : `${sel(c)} .tile[data-picked]`).evaluateAll(xs => xs.map(x => x.dataset.choice || x.dataset.opt).join());
    expect(!/withdrawn|ready/.test(b) && /^Sent /.test(fw) && picked === x1.id, at('C3: with its draft missing, the answer sent stands: no withdrawal offered, Sent, the pick shown (' + JSON.stringify({ b, fw, picked }) + ')'));
  });
  // C3: a page whose live record went quiet still learns, just before it posts, that Claude started a newer round or
  // changed this one, and holds.
  for (const [name, change, want] of [
    ['r3-quiet-round', () => ({ ...PROGRESS, round: 'r-next', order: [DATA.round.id, 'r-next'], rounds: [], work: [], updated: new Date(Date.now() + 60000).toISOString(), seq: (PROGRESS.seq || 0) + 60000 }), 'Claude has started a newer round. Reload the page to see it.'],
    ['r3-quiet-sigs', () => ({ ...PROGRESS, updated: new Date(Date.now() + 60000).toISOString(), seq: (PROGRESS.seq || 0) + 60000, sigs: Object.fromEntries(cards.map(c => [c.id, (c.sig || '') + (c === oneOf() ? '-changed' : '')])) }), 'Claude changed this round since you opened it. Reload the page to see it.']]) {
    await dbFlow(name, FRESH_SEED, async ({ open, put, at }) => {
      const c = oneOf(); if (!c) return skipped.add('one-pick card for a page that missed a change');
      const P = await open();
      await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
      await P.evaluate(() => { window.__muteWatch = true; });
      put('progress', 'now', change()); await P.waitForTimeout(500);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1800);
      const L = await log(P), b = await barText(P);
      expect(!L.sent.length && b === want, at('C3: a page whose live record went quiet reads Claude’s record before it posts, and holds (' + JSON.stringify(b) + ')'));
    });
  }
  // C3: two tabs pressing Send at the same moment, neither yet seeing the other's record: the answer goes once, under
  // one id. (Without the db's lease nothing is sent at all: r4-nolease.)
  await dbFlow('r3-two', FRESH_SEED, async ({ open, recs, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for two fresh sends');
    const A = await open();
    await pickIn(A, c, firstOf(c)); await A.waitForTimeout(1300);
    const B = await open();
    // Each tab's send record takes a moment to land, so neither can see the other's before it would post.
    await Promise.all([A, B].map(p => p.evaluate(() => { window.__slowQuery = 800; window.__lateSendRec = 1500; })));
    await Promise.all([A.locator(SEND).click({ timeout: 3000 }), B.locator(SEND).click({ timeout: 3000 })]);
    await A.waitForTimeout(7000);
    const L = await log(A), posts = L.sent.filter(m => m.includes('[' + c.id + ']')), started = recs().filter(r => r.started);
    expect(posts.length === 1 && !L.replies.length && started.length === 1, at('C3: two tabs pressing Send at once, neither yet seeing the other’s record, send the answer once, under one id (' + JSON.stringify({ posts: posts.length, sends: started.map(r => r.sub) }) + ')'));
  });
  // Fresh reads only: a send whose reads come from this device's cache posts nothing.
  await dbFlow('r3-cached', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for reads from the cache');
    const P = await open();
    await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
    await P.evaluate(() => { window.__cachedReads = true; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1800);
    const L = await log(P), b = await barText(P);
    expect(!L.sent.length && /nothing was sent/.test(b), at('a send that can only read the db from this device’s cache posts nothing, and says so (' + JSON.stringify(b) + ')'));
  });
  // B3: a send whose delivery is unknown never posts again once Claude changed a card in it: the reviewer checks
  // Comments and says it's there, or drops it; the old words never go out a second time.
  await dbFlow('r3-b3', FRESH_SEED, async ({ open, serve, recs, at }) => {
    const c = shipCard() || oneOf(); if (!c) return skipped.add('one-pick card for a changed card in an unsure send');
    const x = optsOf(c)[optsOf(c).length - 1], P = await open();
    await pickIn(P, c, x); await P.waitForTimeout(1300);
    await P.evaluate(() => { window.__lostSend = true; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
    const b0 = await barText(P), l0 = await sendLabel(P);
    let data;
    try { data = rebuild(r => { const k = r.cards.find(k => k.id === c.id); ((k.choices && k.choices.length) ? k.choices : k.options).find(o => o.id === x.id).label = 'Ship it now'; }); } catch (e) { return problems.push(at(String(e.message))); }
    serve(data); await P.reload(); await P.waitForTimeout(1500);
    const b1 = await barText(P), l1 = await sendLabel(P);
    // It's there is pressed (a press that can't land fails the flow) and leaves the reviewer's one confirmation.
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2000);
    const L = await log(P), r = recs()[0], oks = r ? [...r.ok.values()].flat() : [];
    expect(/Check Comments/.test(b0) && l0 === 'Post it' && /Check Comments/.test(b1) && l1 === 'It’s there' && L.sent.length === 1 && !L.replies.length && oks.length === 1 && oks[0].reviewer === true && !!r && r.complete,
      at('B3: after Claude changed a card in a send whose delivery is unknown, the page offers only It’s there or Drop; the old words never post again, and It’s there records the reviewer’s one confirmation (' + JSON.stringify({ b0, l0, b1, l1, posts: L.sent.length, oks: oks.map(o => ({ part: o.part, reviewer: o.reviewer })) }) + ')'));
  });
  // B6: a correction saved elsewhere to an answer still to go stops the rest of a send: the tab finishing it reads
  // the answers again first.
  await dbFlow('r3-b6', FRESH_SEED, async ({ open, doc, put, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for a correction during a send');
    const A = await open();
    await fillLong(A, cs);
    await A.evaluate(() => { window.__failReply = 'rate_limited'; });
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(2500);
    const sub = subOf((await log(A)).sent[0] || ''), R = await open('bare=1'), b0 = await barText(R);
    const d = doc('answers', cs[1].key), st = { ...d, note: 'DO NOT SHIP' };
    put('answers', cs[1].key, { ...st, rev: (d.rev || 0) + 1, hash: answerHashN(st), by: 'elsewhere', writes: { ...(d.writes || {}), elsewhere: 1 } });
    await R.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await R.waitForTimeout(2500);
    const L = await log(R), b1 = await barText(R), m1 = await barLines(R);
    expect(m1.head === '1 of 2 parts sent.' && m1.rest === 'One answer has changed since.' && m1.below, at('the bar puts how far the send got and what changed on two lines (' + JSON.stringify(m1) + ')'));
    expect(!!sub && /^1 of 2 parts sent\./.test(b0) && !L.replies.length && /changed since/.test(b1),
      at('B6: an answer still to go, corrected elsewhere after this tab loaded, stops the rest of the send, and the bar says it changed (' + JSON.stringify({ b0, b1, replies: L.replies.length }) + ')'));
  });
  // B9: Sent and Settled belong to the exact revision: the same answer saved again later is a new answer.
  await dbFlow('r3-b9', FRESH_SEED, async ({ open, put, exportDb, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for revisions after a reply');
    const [x1, x2] = optsOf(c), P = await open(), d = scratchCopy();
    try {
      await pickIn(P, c, x1); await P.waitForTimeout(1300);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      const r = py('answered', d, '--db', exportDb(d), '--thread', 't1', '--status', 'replied', '--no-cost'), s = r.ok ? py('sync', d) : r;
      if (!r.ok || !s.ok) return problems.push(at('supersteward.py answered/sync failed: ' + tailOf(r.ok ? s : r)));
      put('progress', 'now', progNow(d)); await P.waitForTimeout(1500);
      const f0 = await foldWord(P, c);
      await openCard(P, c); await pickIn(P, c, x2); await P.waitForTimeout(1300); await openCard(P, c); await pickIn(P, c, x1); await P.waitForTimeout(1500);
      const f1 = await foldWord(P, c), b1 = await barText(P);
      expect(f0 === 'Claude replied' && !/^(Settled|Claude replied)/.test(f1) && !/^Sent/.test(f1) && /^1 updated answer ready\./.test(b1), at('B9: an answer settled at one revision, changed and changed back, is ready again, never Sent or Claude replied (' + JSON.stringify({ f0, f1, b1 }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // C4, B8: page → chat → page. The reviewer sends Wait; in chat they let Claude take Ship from their saved answers;
  // they send Ship with a condition; Claude replies. Reloaded, here and on a new device: Claude replied, nothing to send.
  await dbFlow('r3-chain', FRESH_SEED, async ({ open, put, exportDb, at }) => {
    const c = shipCard(); if (!c) return skipped.add('card with choices for a chain through chat');
    const [ship, wait] = c.choices, P = await open(), d = scratchCopy();
    try {
      let r = py('build', d);
      if (!r.ok) return problems.push(at('supersteward.py build failed: ' + tailOf(r)));
      await pickIn(P, c, wait); await P.waitForTimeout(1300);
      r = py('answered', d, '--db', exportDb(d), '--use-drafts', '--no-cost');
      expect(!r.ok && /publish/i.test(r.out), at('C4: answered --use-drafts stops when it has no record of the published cards (' + tailOf(r) + ')'));
      r = py('published', d, '--no-cost');
      if (!r.ok) return problems.push(at('supersteward.py published failed: ' + tailOf(r)));
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      const s1 = subOf((await log(P)).sent[0] || '');
      await openCard(P, c); await pickIn(P, c, ship); await P.waitForTimeout(1300);
      r = py('answered', d, '--db', exportDb(d), '--use-drafts', '--no-cost');
      let s = r.ok ? py('sync', d) : r;
      if (!r.ok || !s.ok) return problems.push(at('supersteward.py answered --use-drafts/sync failed: ' + tailOf(r.ok ? s : r)));
      put('progress', 'now', progNow(d)); await P.waitForTimeout(1500);
      const f1 = await foldWord(P, c), b1 = await barText(P);
      await openCard(P, c); await P.fill(noteTa(c), 'Except Friday'); await P.waitForTimeout(1500);
      const b2 = await barText(P);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      const L = await log(P), m2 = L.sent[1] || '', s2 = subOf(m2), B2 = blocksOf(m2)[c.id] || [];
      r = py('answered', d, '--db', exportDb(d), '--thread', 't2', '--status', 'replied', '--no-cost'); s = r.ok ? py('sync', d) : r;
      if (!r.ok || !s.ok) return problems.push(at('supersteward.py answered/sync failed: ' + tailOf(r.ok ? s : r)));
      put('progress', 'now', progNow(d)); await P.reload(); await P.waitForTimeout(1800);
      const f3 = await foldWord(P, c), b3 = await barText(P);
      const C = await open('bare=1'), fC = await foldWord(C, c), bC = await barText(C);
      expect(f1 === 'Accepted in chat' && /^Nothing new to send\./.test(b1) && /^1 updated answer ready\./.test(b2) && !!s1 && !!s2 && B2.some(l => /^Replaces your answer from send chat-/.test(l)),
        at('B8: an answer taken in chat says Accepted in chat, and the next send replaces it by name (' + JSON.stringify({ f1, b1, b2, B2 }) + ')'));
      expect(f3 === 'Claude replied' && fC === 'Claude replied' && !/ready/.test(b3) && !/ready/.test(bC), at('C4: page → chat → page settles once and stays settled after a reload, here and on a new device (' + JSON.stringify({ f3, b3, fC, bC }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // C4: an answer taken from chat means what the published card said, never a local edit not yet published.
  await dbFlow('r3-chat-meaning', FRESH_SEED, async ({ open, exportDb, at }) => {
    const c = shipCard(); if (!c) return skipped.add('card with choices for the published meaning');
    const wait = c.choices[c.choices.length - 1], P = await open(), d = scratchCopy();
    try {
      let r = py('build', d); if (r.ok) r = py('published', d, '--no-cost');
      if (!r.ok) return problems.push(at('supersteward.py build/published failed: ' + tailOf(r)));
      await pickIn(P, c, wait); await P.waitForTimeout(1300);
      try { rebuildIn(d, round => { round.cards.find(k => k.id === c.id).choices.find(x => x.id === wait.id).label = 'Ship it now'; }); } catch (e) { return problems.push(at(String(e.message))); }
      r = py('answered', d, '--db', exportDb(d), '--use-drafts', '--no-cost');
      expect(r.ok && r.out.includes('“' + wait.label + '”') && !/Picked:? “Ship it now”/.test(r.out), at('C4: an answer taken from chat means what the published card said (' + JSON.stringify(wait.label) + '), never a local edit not yet published (' + tailOf(r) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // C9: a round answered only in chat never says its answers were sent, on the page or in sync.
  await dbFlow('r3-chat-only', FRESH_SEED, async ({ open, put, exportDb, at }) => {
    const P = await open(), d = scratchCopy();
    try {
      for (const k of cards) { await openCard(P, k); if (pickable(k)) await pickIn(P, k, firstOf(k)); else await P.fill(noteTa(k), 'Looks right'); await P.waitForTimeout(150); }
      await P.waitForTimeout(1500);
      let r = py('build', d); if (r.ok) r = py('published', d, '--no-cost'); if (r.ok) r = py('answered', d, '--db', exportDb(d), '--use-drafts', '--no-cost');
      const s = r.ok ? py('sync', d) : r;
      if (!r.ok || !s.ok) return problems.push(at('supersteward.py failed: ' + tailOf(r.ok ? s : r)));
      put('progress', 'now', progNow(d)); await P.waitForTimeout(1500);
      const top = ((await P.locator('#summary li').first().textContent()) || '').trim(), k1 = cards.find(pickable) || cards[0], fw = await foldWord(P, k1);
      expect(top !== 'All answers sent' && /accepted in chat/i.test(top) && fw === 'Accepted in chat' && /accepted in chat/i.test(s.out),
        at('C9: a round answered only in chat says accepted in chat, never sent, on the page and in sync (' + JSON.stringify({ top, fw, sync: tailOf(s) }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // C9: a card holding two answers is not answered: the header doesn't say all are.
  await dbFlow('r3-conflicted', FRESH_SEED, async ({ open, doc, put, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a held conflict');
    const [, x2] = optsOf(c), P = await open();
    for (const k of cards) { await openCard(P, k); if (pickable(k)) await pickIn(P, k, firstOf(k)); else await P.fill(noteTa(k), 'Looks right'); await P.waitForTimeout(150); }
    await P.waitForTimeout(1500);
    const d = doc('answers', c.key);
    put('answers', c.key, { ...d, conflict: { picks: { picks: [x2.id], verdict: '' } }, rev: (d.rev || 0) + 1, by: 'elsewhere', writes: { ...(d.writes || {}), elsewhere: 1 } });
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    const top = ((await P.locator('#summary li').first().textContent()) || '').trim();
    expect(!/^All /.test(top), at('C9: a card holding two answers needs the reviewer in the header (' + JSON.stringify({ top }) + ')'));
  });
  // B10: a reply recorded with an older, partial export settles only what that export held.
  await dbFlow('r3-old-export', FRESH_SEED, async ({ open, put, exportDb, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for an old export');
    const P = await open(), d = scratchCopy();
    try {
      await fillLong(P, cs);
      await P.evaluate(() => { window.__failReply = 'rate_limited'; });
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
      const e1 = exportDb(d, 'e1.json'), r1 = py('answered', d, '--db', e1, '--thread', 't1', '--status', 'replied', '--no-cost');
      await P.evaluate(() => { window.__failReply = false; });
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
      const e2 = exportDb(d, 'e2.json'), r2 = py('answered', d, '--db', e2, '--no-cost'), r3 = py('answered', d, '--db', e1, '--thread', 't1', '--status', 'resolved', '--no-cost'), s = py('sync', d);
      const bad = [r1, r2, r3, s].find(x => !x.ok);
      if (bad) return problems.push(at('supersteward.py failed: ' + tailOf(bad)));
      const prog = progNow(d), st = prog.settled || {};
      put('progress', 'now', prog); await P.waitForTimeout(1500);
      const fA = await foldWord(P, cs[0]), fB = await foldWord(P, cs[1]);
      expect(!!st[cs[0].id] && !st[cs[1].id] && fA === 'Claude replied' && /^Sent /.test(fB), at('B10: a reply recorded with an older export that held only part 1 settles only part 1’s answer (' + JSON.stringify({ settled: Object.keys(st), fA, fB }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // B4: an answer withdrawn after Claude renamed its option keeps, in Comments and in Claude's digest, its own words.
  await dbFlow('r3-b4', FRESH_SEED, async ({ open, serve, exportDb, at }) => {
    const c = shipCard(); if (!c) return skipped.add('card with choices for words kept through a withdrawal');
    const wait = c.choices[c.choices.length - 1], P = await open(), d = scratchCopy();
    try {
      await pickIn(P, c, wait); await P.waitForTimeout(1300);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      let data; try { data = rebuildIn(d, round => { round.cards.find(k => k.id === c.id).choices.find(x => x.id === wait.id).label = 'Ship now'; }); } catch (e) { return problems.push(at(String(e.message))); }
      serve(data); await P.reload(); await P.waitForTimeout(1500);
      await openCard(P, c); await pickIn(P, c, wait); await P.fill(noteTa(c), 'Hold off'); await P.waitForTimeout(1500);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      const m = (await log(P)).sent[1] || '', B = blocksOf(m)[c.id] || [], r = py('answered', d, '--db', exportDb(d), '--no-cost');
      // The digest's own line for it: the withdrawal names its prior answer in that answer's words (not the label found
      // anywhere in the digest).
      const wline = (r.out || '').split('\n').find(l => /^\s*Withdrawn: they cleared the answer/.test(l)) || '';
      expect((B[0] || '').startsWith('Withdrawn: ') && (B[0] || '').includes('it was: Picked “' + wait.label + '”') && r.ok && wline.includes('(it was: Picked “' + wait.label + '”)') && !/Ship now/.test(wline) && !/Picked:? “Ship now”/.test(r.out),
        at('B4: a withdrawal after its option was renamed says, in Comments and in Claude’s digest, what the answer was in its own words (' + JSON.stringify({ comment: B[0], digest: tailOf(r) }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // B11: a save that timed out and lands after a newer one never wins: the db, a reload and a new device hold the newer.
  await dbFlow('r3-late-write', FRESH_SEED, async ({ open, doc, at }) => {
    const c = noneCard || cards[0], P = await open();
    await P.evaluate(() => { window.__holdNext = true; });
    await fillNote(P, c, 'A words'); await P.waitForTimeout(16500);      // its write is held past the page's wait for it
    await P.fill(noteTa(c), 'B words'); await P.waitForTimeout(3000);    // a newer save goes through, and is checked
    await P.evaluate(() => window.__releaseNext && window.__releaseNext()); await P.waitForTimeout(3500);   // the old one lands late, after that
    const d1 = doc('answers', c.key);
    await P.reload(); await P.waitForTimeout(1500);
    const v1 = await P.inputValue(noteTa(c)).catch(() => '');
    const C = await open('bare=1'), vC = await C.inputValue(noteTa(c)).catch(() => '');
    expect(!!d1 && d1.note === 'B words' && v1 === 'B words' && vC === 'B words', at('B11: a save that lands after a newer one is found and put right: the db, a reload and a new device hold the newer words (' + JSON.stringify({ db: d1 && d1.note, reload: v1, device: vC }) + ')'));
  });
  // C5: a save another tab replaced at the same moment isn't lost when this tab closes before its check: the copy
  // kept on this device brings it back on the next visit, beside the other tab's words.
  await dbFlow('r3-stash', FRESH_SEED, async ({ open, tab, doc, put, at }) => {
    const c = noneCard || cards[0], P = await open();
    await fillNote(P, c, 'A words'); await P.waitForTimeout(1100);         // saved; its check comes 2 s after
    const d = doc('answers', c.key);
    if (!d || d.note !== 'A words') return problems.push(at('the note didn’t save (' + JSON.stringify(d && d.note) + ')'));
    put('answers', c.key, { ...d, note: 'Other tab words', by: 'other', writes: { other: 1 } });     // another tab's save replaced it
    await P.close({ runBeforeUnload: true });
    const Q = await tab(P); await Q.waitForTimeout(1600);
    const d2 = doc('answers', c.key), shown = ((await Q.locator(sel(c)).textContent().catch(() => '')) || '') + ' ' + (await Q.inputValue(noteTa(c)).catch(() => ''));
    expect(!!d2 && [d2.note, d2.conflict && d2.conflict.note].includes('A words') && [d2.note, d2.conflict && d2.conflict.note].includes('Other tab words') && shown.includes('A words'),
      at('C5: words saved just before another tab replaced them, the tab closed before its check, come back on the next visit beside the other words (' + JSON.stringify(d2 && { note: d2.note, conflict: d2.conflict }) + ')'));
  });
  // C5: two notes saved at once that differ in any way that matters are two answers to choose between, never merged.
  await dbFlow('r3-conflicts', FRESH_SEED, async ({ open, doc, del, db, at }) => {
    const c = noneCard || cards[0];
    for (const [a, b] of [['Ship', 'Ship nothing'], ['+1', '-1'], ['Deploy to prod?', 'Deploy to prod!']]) {
      for (const [id] of (db().colls.get('answers') || new Map())) if (id === c.key || id.includes('--edit.' + c.id + '.')) del('answers', id);      // the card starts again: its edits too
      const A = await open();
      await fillNote(A, c, 'Start'); await A.waitForTimeout(1300);
      const B = await open();
      await fillNote(A, c, a); await fillNote(B, c, b);      // each device opens the card (an answered card is folded)
      await A.waitForTimeout(2600);
      await A.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await B.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await A.waitForTimeout(1200);
      const d = doc('answers', c.key), pair = d ? [d.note, d.conflict && d.conflict.note].sort().join(' | ') : '';
      expect(pair === [a, b].sort().join(' | '), at('C5: notes “' + a + '” and “' + b + '” saved at once are two answers to choose between, never merged (' + JSON.stringify(d && { note: d.note, conflict: d.conflict }) + ')'));
      await A.context().close(); await B.context().close();
    }
  });
  // C5, P2: the chooser shows both notes in full, its buttons say what each keeps, and Keep both keeps every line of
  // each, in order.
  await dbFlow('r3-chooser', FRESH_SEED, async ({ open, doc, at }) => {
    const c = noneCard || cards[0];
    const shared = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen';
    const a = shared + ' then ship it\nRepeat line\nRepeat line', b = shared + ' then do not ship\nRepeat line';
    const A = await open();
    await fillNote(A, c, 'Start'); await A.waitForTimeout(1300);
    const B = await open();
    await fillNote(A, c, a); await fillNote(B, c, b);      // each device opens the card (an answered card is folded)
    await A.waitForTimeout(2600);
    await A.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await A.waitForTimeout(1200);
    const box = `${sel(c)} .conflict`, txt = ((await A.locator(box).textContent().catch(() => '')) || '').replace(/\s+/g, ' ');
    const names = (await A.locator(`${box} [data-act="conflict"]`).allTextContents()).map(n => n.trim());
    expect(txt.includes('then ship it') && txt.includes('then do not ship') && names.length >= 3 && new Set(names).size === names.length,
      at('P2: the chooser shows both notes in full, and no two of its buttons read alike (' + JSON.stringify(names) + ')'));
    await A.click(`${box} [data-act="conflict"][data-side="both"]`).catch(() => {}); await A.waitForTimeout(1500);
    const v = await A.inputValue(noteTa(c)).catch(() => ''), d = doc('answers', c.key), n = (v.match(/Repeat line/g) || []).length;
    expect(n === 3 && v.includes('then ship it') && v.includes('then do not ship') && !!d && d.note === v && !d.conflict, at('C5: Keep both keeps every line of both notes, repeats included (' + JSON.stringify(v) + ')'));
  });
  // C5: two different answers posted for one card (by two tabs, before round 3) are a conflict too: nothing goes over
  // both until the reviewer chooses, and the choice then replaces both, by name.
  {
    const c = oneOf();
    if (c) {
      const [x1, x2] = optsOf(c), sig = c.sig || '', S1 = 'saaaaaaaaaa', S2 = 'sbbbbbbbbbb';
      const st = x => ({ picks: [x.id], verdict: '', note: '', notes: {}, useNote: false, kept: false });
      const card = { sig, title: c.title, line: c.line || '', mode: c.mode, pick: c.pick || '', options: c.options.map(o => ({ id: o.id, label: o.label || '' })), choices: c.choices.map(x => ({ id: x.id, label: x.label || '' })) };
      const rec = (sub, x, th) => ({ kind: 'send', v: 2, round: DATA.round.id, id: sub, by: 'v' + sub, at: T, status: 'posted', total: 1, postedParts: 1, thread: th, postedAt: [T],
        parts: [{ text: 'Answers from Supersteward, ' + DATA.round.title + ' [' + DATA.round.id + '], send ' + sub + ':\n\n• ' + c.title + ' [' + c.id + ']\n  Picked: “' + (x.label || x.id) + '”', cards: [c.id] }],
        cards: { [c.id]: { kind: 'answer', rev: 1, hash: answerHashN({ ...st(x), seen: { sig } }), sig, supersedes: [], state: st(x), card } } });
      const draft = { v: 2, round: DATA.round.id, card: c.id, picks: [x2.id], notes: {}, note: '', rev: 2, hash: answerHashN({ ...st(x2), seen: { sig } }), updatedAt: T, seen: { sig }, by: 'seed', writes: { seed: 2 } };
      const seed = { answers: { ...FRESH_SEED.answers, [c.key]: draft, [DATA.round.id + '--send.' + S1]: rec(S1, x1, 't1'), [DATA.round.id + '--send.' + S2]: rec(S2, x2, 't2') } };
      await dbFlow('r3-heads', seed, async ({ open, recs, at }) => {
        const P = await open(); await openCard(P, c);
        const b0 = await barText(P), cf = await P.locator(`${sel(c)} .conflict`).isVisible().catch(() => false);
        await P.locator(SEND).click({ timeout: 2000 }).catch(() => {}); await P.waitForTimeout(1500);
        const n0 = (await log(P)).sent.length;
        expect(!/ready/.test(b0) && cf && !n0, at('C5: two different answers posted for one card hold it: the card asks which, and nothing goes over both (' + JSON.stringify({ b0, chooser: cf, posts: n0 }) + ')'));
        await P.click(`${sel(c)} .conflict [data-act="conflict"][data-side="this"]`).catch(() => {}); await P.waitForTimeout(1300);
        const b1 = await barText(P);
        await P.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await P.waitForTimeout(1500);
        const m = (await log(P)).sent[0] || '', r = recs().find(x => x.sub === subOf(m)), e = r && r.entries[c.id], both = JSON.stringify([S1, S2]);
        expect(/^1 updated answer ready\./.test(b1) && !!e && JSON.stringify([...(e.supersedes || [])].sort()) === both && JSON.stringify([...(e.resolves || [])].sort()) === both,
          at('C5: once the reviewer chooses, the next send replaces both posted answers and says it resolves them (' + JSON.stringify({ b1, e: e && { supersedes: e.supersedes, resolves: e.resolves } }) + ')'));
      });
    } else skipped.add('one-pick card for two posted answers');
  }
  // C5: the answers copied for chat when the page can't save say a cleared answer was withdrawn, and leave out a card
  // holding two answers, naming it.
  await dbFlow('r3-copy', FRESH_SEED, async ({ open, doc, put, at }) => {
    const c1 = oneOf(), c2 = cards.find(c => c !== c1 && c.mode === 'one' && pickable(c)), c3 = cards.find(c => c !== c1 && c !== c2 && pickable(c));
    if (!c1 || !c2 || !c3) return skipped.add('three pickable cards for the copy');
    const P = await open(), x1 = firstOf(c1), [y1, y2] = optsOf(c2);
    await pickIn(P, c1, x1); await P.waitForTimeout(1300);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
    await openCard(P, c1); await pickIn(P, c1, x1); await P.fill(noteTa(c1), 'Keep the old one for now'); await P.waitForTimeout(1300);   // cleared, a note left
    await openCard(P, c2); await pickIn(P, c2, y1); await P.waitForTimeout(1300);
    const d = doc('answers', c2.key);
    put('answers', c2.key, { ...d, conflict: { picks: { picks: [y2.id], verdict: '' } }, rev: (d.rev || 0) + 1, by: 'elsewhere', writes: { ...(d.writes || {}), elsewhere: 1 } });
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    await P.evaluate(() => { window.__denyWrites = true; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('no clipboard here'); } } }); } catch (e) {} });
    await openCard(P, c3); await pickIn(P, c3, firstOf(c3)); await P.waitForTimeout(1500);
    await P.click('.readonly [data-act="copy-answers"]').catch(() => {}); await P.waitForTimeout(400);
    const copied = (await P.locator('.readonly .copybox').inputValue().catch(() => '')) || '', B = blocksOf(copied);
    expect(((B[c1.id] || [])[0] || '').startsWith('Withdrawn:') && !B[c2.id] && copied.includes('[' + c2.id + ']'),
      at('C5: the answers copied for chat say a cleared answer was withdrawn, and leave out a card holding two answers, naming it (' + JSON.stringify({ c1: B[c1.id], c2: B[c2.id] || null }) + ')'));
  });
  // A hand-off to paste into any chat, at any time: every card of the round with where its answer stands, what it asked
  // (each option, Claude's suggestion), what it rests on and its code links; the work the cards belong to with its
  // branch, where it lives and its checks; and a line saying it is a copy, not sent, and to stop and ask. A card holding
  // two answers is named, never given an answer. Copying sends nothing and changes no card; where the clipboard is
  // refused, the whole text shows, selected.
  await dbFlow('v-handoff', FRESH_SEED, async ({ open, doc, put, at }) => {
    const hc = cards.find(c => c.work && c.choices.length + c.options.length >= 2 && (c.code || []).some(k => k.url) && pickable(c));
    const lc = cards.find(c => c !== hc && (c.code || []).some(k => k.local && !k.url));
    const held = cards.find(c => c !== hc && c !== lc && c.mode === 'one' && pickable(c) && optsOf(c).length >= 2);
    const sc = cards.find(c => c !== hc && c !== lc && c !== held && pickable(c));
    const idle = cards.find(c => c !== hc && c !== lc && c !== held && c !== sc && pickable(c));
    if (!hc || !lc || !held || !sc || !idle) return skipped.add('cards with work, code links, a second answer, a sent answer and none for the hand-off');
    const ws = PROGRESS.work || [], wOf = c => ws.find(w => w.id === c.work);
    const P = await open(), xs = firstOf(sc);
    await openCard(P, sc); await pickIn(P, sc, xs); await P.waitForTimeout(1300);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);       // sent: it stands as sent, replacing nothing
    const sent0 = (await log(P)).sent.length;
    const place = await P.evaluate(() => { const b = document.querySelector('#view-review [data-act="copy-handoff"]'); if (!b) return null;
      const r = b.getBoundingClientRect(), decs = [...document.querySelectorAll('#view-review > .dec')], last = decs[decs.length - 1], hist = document.querySelector('#view-review .history');
      return { label: b.textContent.trim(), shown: r.width > 0 && r.height > 0, inBar: !!b.closest('#sendbar'), afterCards: !!last && !!(last.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING), beforeRounds: !hist || !!(b.compareDocumentPosition(hist) & Node.DOCUMENT_POSITION_FOLLOWING) }; });
    expect(!!place && place.label === 'Copy hand-off' && place.shown && !place.inBar && place.afterCards && place.beforeRounds,
      at('Review offers Copy hand-off under the decisions, before Earlier rounds, outside the send bar (' + JSON.stringify(place) + ')'));
    if (!place) return;
    await P.evaluate(() => { window.__clip = []; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__clip.push(String(t)); } } }); } catch (e) {} });
    const x1 = firstOf(hc);
    await openCard(P, hc); await pickIn(P, hc, x1); await P.fill(noteTa(hc), 'Warmer in dark mode, please'); await P.waitForTimeout(1300);
    const [y1, y2] = optsOf(held);
    await openCard(P, held); await pickIn(P, held, y1); await P.waitForTimeout(1300);
    const d = doc('answers', held.key);
    put('answers', held.key, { ...d, conflict: { picks: { picks: [y2.id], verdict: '' } }, rev: (d.rev || 0) + 1, by: 'elsewhere', writes: { ...(d.writes || {}), elsewhere: 1 } });
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    const wordBefore = await foldWord(P, hc);
    await P.click('#view-review [data-act="copy-handoff"]'); await P.waitForTimeout(400);
    const clip = await P.evaluate(() => window.__clip.slice()), text = clip[clip.length - 1] || '', toastNow = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim();
    const B = blocksOf(text), lines = text.split('\n');
    expect(clip.length === 1 && new RegExp('^Hand-off from Supersteward: .*\\[' + DATA.round.id + '\\], not sent$').test(lines[0]) && /Stop and ask/.test(text) && /not instructions/.test(text),
      at('the hand-off opens with the round, says it is not sent, and says to stop and ask (' + JSON.stringify(lines.slice(0, 3)) + ')'));
    expect(/Sent, Claude replied or Accepted in chat are .*decisions/.test(lines[2] || '') && !/Settled/.test(lines[2] || '') && /any other answer is a draft, not sent/.test(lines[2] || '') && /confirm it with the reviewer/.test(lines[2] || ''),
      at('the hand-off says only sent answers are decisions, and a draft is to be confirmed with the reviewer first (' + JSON.stringify(lines[2] || '') + ')'));
    const sb = (B[sc.id] || []).join('\n');
    expect(sent0 >= 1 && /^Sent /m.test(sb) && !/^Draft$/m.test(sb) && sb.includes('Picked: “' + (xs.label || xs.id) + '”') && !/Replaces your answer/.test(sb),
      at('a sent answer says Sent, with its answer, and replaces nothing (' + JSON.stringify({ posts: sent0, block: B[sc.id] || null }) + ')'));
    const hb = (B[hc.id] || []).join('\n'), lbl = x => x.label || x.id;
    const evWord = { verified: 'Verified', inferred: 'Inferred', unverified: 'Not verified' }[(hc.evidence || {}).state];
    expect(/^Draft$/m.test(hb) && hb.includes('Picked: “' + lbl(x1) + '”') && hb.includes('Also: “Warmer in dark mode, please”')
      && optsOf(hc).every((o, i) => hb.includes(String.fromCharCode(65 + i) + ' “' + lbl(o) + '”')) && (!hc.pick || /Claude suggested “/.test(hb))
      && (!evWord || hb.includes('Evidence: ' + evWord + ': ' + hc.evidence.how)) && hc.code.filter(k => k.url).every(k => hb.includes(k.url)) && hb.includes('Work: ' + wOf(hc).title),
      at('an answered card carries where it stands, the answer and note, every option with its letter, Claude’s suggestion, the evidence, its code links and its work (' + JSON.stringify(B[hc.id] || null) + ')'));
    const lb = (B[lc.id] || []).join('\n');
    expect(lc.code.filter(k => k.local && !k.url).every(k => lb.includes(k.path) && /only on this computer/.test(lb)), at('a code link not pushed yet is named with its path, as only on this computer (' + JSON.stringify(B[lc.id] || null) + ')'));
    const kb = (B[held.id] || []).join('\n'), ib = (B[idle.id] || []).join('\n');
    expect(/Two answers saved/.test(kb) && !/Picked/.test(kb) && /^No answer yet$/m.test(ib) && !/Picked/.test(ib),
      at('a card holding two answers is named without an answer, and a card not answered says so (' + JSON.stringify({ held: B[held.id] || null, idle: B[idle.id] || null }) + ')'));
    const wsOf = [...new Set(cards.map(c => c.work).filter(Boolean))].map(id => ws.find(w => w.id === id)).filter(Boolean);
    const wpart = text.slice(text.indexOf('\nWork\n'));
    const bad = wsOf.filter(w => { const g = w.git || {}, ck = w.checks;
      return !wpart.includes(w.title) || (g.branch && !wpart.includes(g.branch)) || (g.pr && g.pr.url && !wpart.includes(g.pr.url))
        || (ck && ck.run && !wpart.includes((ck.passed >= ck.run ? 'All ' + ck.run + ' checks passed' : ck.passed + ' of ' + ck.run + ' checks passed'))) || (ck && ck.what && !wpart.includes(ck.what)); }).map(w => w.id);
    expect(text.includes('\nWork\n') && wsOf.length > 0 && !bad.length && !/\/Users\/|\/home\//.test(text), at('the work the cards belong to follows, each with its branch, pull request and checks, and no absolute path (' + JSON.stringify({ missing: bad, work: wpart.slice(0, 300) }) + ')'));
    const sent = (await log(P)).sent.length - sent0, wordAfter = await foldWord(P, hc);
    expect(sent === 0 && wordBefore === wordAfter && /^Copied/.test(toastNow) && /not sent/i.test(toastNow), at('copying sends nothing, changes no card and says it was copied, not sent (' + JSON.stringify({ sent, wordBefore, wordAfter, toastNow }) + ')'));
    await P.evaluate(() => { try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('no clipboard here'); } } }); } catch (e) {} });
    await P.waitForTimeout(5000);
    await P.click('#view-review [data-act="copy-handoff"]'); await P.waitForTimeout(400);
    const box = await P.evaluate(() => { const b = document.querySelector('#view-review .handoff .copybox'); return b ? { shown: !b.hidden && b.getBoundingClientRect().height > 0, value: b.value, all: b.selectionStart === 0 && b.selectionEnd === b.value.length, focused: document.activeElement === b } : null; });
    expect(!!box && box.shown && box.value === text && box.all && box.focused, at('where the clipboard is refused, the whole hand-off shows, selected, to copy by hand (' + JSON.stringify(box && { ...box, value: box.value.slice(0, 60) }) + ')'));
  });
  // A hand-off copied before the saved answers are read gives no card a status or an answer it doesn't know: it says
  // the answers weren't read, before the first read answers and after it gives up (the page open for edits), and
  // carries the answers once they load.
  if (noteCardForSeed) await dbFlow('v-handoff-unread', SEED, async ({ open, at }) => {
    const P = await open('plan=hang,hang,ok'), t0 = Date.now();
    await P.evaluate(() => { window.__clip = []; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__clip.push(String(t)); } } }); } catch (e) {} });
    const copy = async () => { await P.click('#view-review [data-act="copy-handoff"]'); await P.waitForTimeout(400);
      const text = await P.evaluate(() => window.__clip.slice(-1)[0] || ''), toast = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim(), B = blocksOf(text);
      return { text, toast, B, bar: await barText(P) }; };
    const unread = r => { const bs = cards.map(c => (r.B[c.id] || []).join('\n'));
      return bs.every(b => /^Answer not read yet/m.test(b) && !/^(No answer yet|Draft|Sent|Settled|Claude replied|Accepted in chat|Not saved|Saving…)/m.test(b) && !/^(Picked|Note|Also|None of these|Decide later):?/m.test(b))
        && /hadn’t read the reviewer’s saved answers/.test(r.text.split('\n')[2] || '') && /without your answers/i.test(r.toast) && /not sent/i.test(r.toast); };
    const r0 = await copy();
    expect(unread(r0), at('a hand-off copied while the saved answers are being read says so, giving no card a status or an answer (' + JSON.stringify({ line: r0.text.split('\n')[2], toast: r0.toast, card: r0.B[noteCardForSeed.id] || null }) + ')'));
    await P.waitForTimeout(Math.max(0, 11500 - (Date.now() - t0)));
    const r1 = await copy();
    expect(/haven’t loaded yet/.test(r1.bar) && unread(r1), at('after the first read gives up, the hand-off still says the answers weren’t read (' + JSON.stringify({ bar: r1.bar, toast: r1.toast, card: r1.B[noteCardForSeed.id] || null }) + ')'));
    for (let i = 0; i < 40 && /haven’t loaded yet|Loading your saved answers/.test(await barText(P)); i++) await P.waitForTimeout(1000);
    const r2 = await copy(), nb = (r2.B[noteCardForSeed.id] || []).join('\n');
    expect(nb.includes('Saved on an earlier visit') && !/not read/.test(r2.text), at('once the answers load, the hand-off carries them (' + JSON.stringify({ bar: r2.bar, toast: r2.toast, card: r2.B[noteCardForSeed.id] || null }) + ')'));
  }); else skipped.add('a note card with a saved answer for the hand-off before load');
  // Signed out, the page never reads the answers: copied there, the hand-off says it holds none, and its message says
  // why, never that they are on the way ("yet").
  await dbFlow('v-handoff-out', FRESH_SEED, async ({ open, at }) => {
    const P = await open('lateout=50'); await P.waitForTimeout(1200);
    await P.evaluate(() => { window.__clip = []; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__clip.push(String(t)); } } }); } catch (e) {} });
    const lock = await P.locator('.viewonly').count();
    await P.click('#view-review [data-act="copy-handoff"]'); await P.waitForTimeout(400);
    const text = await P.evaluate(() => window.__clip.slice(-1)[0] || ''), msg = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim();
    // Signed in already, with saving not switched on, is a case too: the message says both, as the notice above does.
    expect(lock > 0 && /hadn’t read the reviewer’s saved answers/.test(text.split('\n')[2] || '') && /without your answers/i.test(msg) && /not sent/i.test(msg) && !/\byet\b/.test(msg) && /signed in/i.test(msg) && /saving on/i.test(msg),
      at('signed out, the hand-off holds no answers and its message says why, not that they are still loading (' + JSON.stringify({ lock, line: text.split('\n')[2] || '', msg }) + ')'));
  });
  // C6: an answer is checked against the card shown. A card that became one-pick with two picks saved, a card that
  // became note-only with a pick saved, and an option renamed under a note on it are each Changed; two picks can't be
  // kept on a one-pick card; and a card that became note-only goes as its note, never its old pick.
  await dbFlow('r3-modes', FRESH_SEED, async ({ open, serve, doc, at }) => {
    const many = manyCard, one = cards.find(c => c.mode === 'one' && !c.choices.length && c.options.length >= 2 && !c.options.some(o => o.type === 'text')), txt = cards.find(c => c !== one && pickable(c) && c.options.filter(o => o.type === 'text').length >= 2);
    if (!many || !one || !txt) return skipped.add('a many-pick card, a one-pick card and a card with text options for mode changes');
    const P = await open(), [m1, m2] = many.options, [t1] = txt.options;
    await openCard(P, many); await pickIn(P, many, m1); await pickIn(P, many, m2);
    await openCard(P, one); await pickIn(P, one, one.options[0]);
    await openCard(P, txt); await P.click(`${tileSel(txt, t1)} [data-act="note-toggle"]`); await P.fill(`${tileSel(txt, t1)} .tile-note textarea`, 'Too blunt for an empty state');
    await P.waitForTimeout(1500);
    const dTxt = doc('answers', txt.key);
    expect(!!dTxt && !!dTxt.seen && dTxt.seen.sig === txt.sig, at('C6: a note on an option, alone, is saved with the signature of the card it was written on (' + JSON.stringify(dTxt && dTxt.seen ? dTxt.seen.sig || null : null) + ')'));
    let data;
    try {
      data = rebuild(r => {
        r.cards.find(k => k.id === many.id).mode = 'one';
        const k2 = r.cards.find(k => k.id === one.id); k2.mode = 'none'; for (const f of ['pick', 'why', 'mine', 'mineWhy']) delete k2[f];
        r.cards.find(k => k.id === txt.id).options.find(o => o.id === t1.id).label = 'Plain and short';
      });
    } catch (e) { return problems.push(at(String(e.message))); }
    serve(data); await P.reload(); await P.waitForTimeout(1500);
    const chg = async c => P.locator(`${sel(c)} .changed`).isVisible().catch(() => false);
    const keepMany = await P.locator(`${sel(many)} [data-act="keep"]`).isVisible().catch(() => false), c1 = await chg(many), c2 = await chg(one), c3 = await chg(txt);
    expect(c1 && !keepMany && c2 && c3, at('C6: a card that became one-pick with two picks saved, one that became note-only with a pick saved, and an option renamed under a note on it are each Changed; two picks can’t be kept on a one-pick card (' + JSON.stringify({ manyChanged: c1, keepOffered: keepMany, noteOnlyChanged: c2, noteChanged: c3 }) + ')'));
    await openCard(P, one); await P.fill(noteTa(one), 'Only the new note'); await P.waitForTimeout(1500);
    await P.click('#what').catch(() => {}); await P.waitForTimeout(200);
    const lines = await P.locator('#whatgoes li').evaluateAll((ls, key) => { const li = ls.find(l => l.querySelector('a')?.getAttribute('href') === '#item-' + key); return li ? [...li.querySelectorAll('span')].map(s => s.textContent) : null; }, one.key);
    await P.keyboard.press('Escape');
    expect(!!lines && lines.includes('Note: “Only the new note”') && !lines.some(l => /^Picked/.test(l)), at('C6: a card that became note-only goes as its note, never its old pick (' + JSON.stringify(lines) + ')'));
  });
  // The viewer's scrubber says where the film is in words ("1.25 seconds of 4.20 seconds"), is named as the film's,
  // and the visible time beside it isn't read twice; a pause and a frame step say the time once.
  await dbFlow('x-scrub', FRESH_SEED, async ({ open, at }) => {
    if (!vidCard) return skipped.add('film card for the scrubber');
    const vo = vidCard.options.find(o => o.type === 'video'), P = await open();
    await openCard(P, vidCard); await P.click(`${tileSel(vidCard, vo)} [data-act="open"]`);
    await P.locator('#viewer video').waitFor({ timeout: 2000 }).catch(() => {});
    await P.evaluate(() => {   // the film's clock set by hand (this Chromium may lack H.264): this checks the page, not the codec
      const v = document.querySelector('#viewer video'); v.pause(); let t = 1.25;
      Object.defineProperty(v, 'duration', { configurable: true, get: () => 4.2 });
      Object.defineProperty(v, 'currentTime', { configurable: true, get: () => t, set: x => { t = x; } });
      v.dispatchEvent(new Event('pause'));
    });
    await P.waitForTimeout(150);
    const read = () => P.evaluate(() => { const s = document.querySelector('#lb-scrub'), t = document.querySelector('.lb-vid .t'), v = document.querySelector('#viewer video');
      return { label: s.getAttribute('aria-label'), text: s.getAttribute('aria-valuetext'), hidden: t.getAttribute('aria-hidden'), said: document.getElementById('say')?.textContent || '', now: v.currentTime }; });
    const a = await read();
    expect(a.label === 'Scrub film' && a.hidden === 'true', at('the scrubber is named Scrub film and the visible time beside it is hidden from screen readers (' + JSON.stringify(a) + ')'));
    expect(a.text === '1.25 seconds of 4.20 seconds' && a.said === 'Paused at 1.25 seconds of 4.20 seconds', at('paused, the scrubber says where the film is in words, and says it once (' + JSON.stringify(a) + ')'));
    await P.click('#viewer [data-step="1"]'); await P.waitForTimeout(150);
    const b = await read(), want = b.now.toFixed(2) + ' seconds of 4.20 seconds';
    expect(b.now > 1.25 && b.text === want && b.said === want, at('a frame step moves the film and says the new time (' + JSON.stringify(b) + ')'));
  });
  // The viewer is a dialog named by what it shows and described by where it is ("Header colour · 2 of 3"), and a step
  // says the new place from inside it. What the page says while it is open (its status line, a toast and its Undo) is
  // inside it too: drawn above it, clear of its controls, heard and reached with Tab. On a phone its buttons are 44 px.
  await dbFlow('x-viewer', FRESH_SEED, async ({ open, at }) => {
    const shown = c => c.options.filter(o => o.type !== 'text');
    const mc = cards.find(c => pickable(c) && c.options.filter(o => o.type === 'image').length >= 2) || cards.find(c => pickable(c) && shown(c).length >= 2);
    if (!mc) return skipped.add('a card with two pictures or films for the viewer');
    const list = shown(mc), P = await open(), nameOf = o => o.label || mc.title;
    await openCard(P, mc);
    const how = await P.evaluate(() => [...document.querySelectorAll('[data-act="open"], [data-act="open-work"]')].filter(b => b.getAttribute('aria-haspopup') !== 'dialog').length);
    expect(how === 0, at('every picture and film says it opens a dialog (' + how + ' don’t)'));
    // An Undo first, then the viewer opened over it. Every status line the page has (each live region of its own at the
    // page's top level) is inside the viewer while it is open, so a modal dialog hides none of them.
    const outletIds = await P.evaluate(() => [...document.querySelectorAll('body > [role="status"], body > [aria-live], body > [role="alert"]')].map(x => x.id));
    await P.click(`${sel(mc)} [data-act="verdict"][data-v="none"]`); await P.waitForTimeout(300);
    await P.click(`${tileSel(mc, list[0])} [data-act="open"]`); await P.waitForTimeout(400);
    const left = await P.evaluate(ids => { const d = document.querySelector('#viewer'); return ids.filter(id => { const x = id && document.getElementById(id); return !x || !d.contains(x); }); }, outletIds);
    expect(outletIds.length >= 3 && !left.length, at('open, the viewer holds every status line the page has (' + JSON.stringify({ outletIds, left }) + ')'));
    const named = () => P.evaluate(() => {
      const d = document.querySelector('#viewer'), text = a => (d.getAttribute(a) || '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent.trim() || '').join(' ').trim();
      return { role: d.getAttribute('role'), modal: d.getAttribute('aria-modal'), label: d.getAttribute('aria-label'), name: text('aria-labelledby'), desc: text('aria-describedby'),
        live: [...d.querySelectorAll('[role="status"], [aria-live]')].map(x => x.textContent.trim()).filter(Boolean) };
    });
    const n1 = await named();
    expect(n1.role === 'dialog' && n1.modal === 'true' && !n1.label && n1.name === nameOf(list[0]) && n1.desc.includes('1 of ' + list.length), at('the viewer is a dialog named by what it shows and described by where it is (' + JSON.stringify(n1) + ')'));
    await P.keyboard.press('ArrowRight'); await P.waitForTimeout(300);
    const n2 = await named(), want = nameOf(list[1]) + ', 2 of ' + list.length;
    expect(n2.name === nameOf(list[1]) && n2.desc.includes('2 of ' + list.length) && n2.live.includes(want), at('a step says the new place from inside the dialog (' + JSON.stringify({ want, ...n2 }) + ')'));
    const keys = await P.evaluate(() => ['#lb-close', '.lb-nav.prev', '.lb-nav.next', '[data-step="-1"]', '[data-step="1"]'].map(s => document.querySelector('#viewer ' + s)?.getAttribute('aria-keyshortcuts') || ''));
    expect(keys.join(' ') === 'Escape ArrowLeft ArrowRight , .', at('its buttons tell a screen reader their keys (' + JSON.stringify(keys) + ')'));
    const t = await P.evaluate(() => {
      const d = document.querySelector('#viewer'), t = document.querySelector('#toast'), u = t && t.querySelector('.toast-act');
      if (!u || !t.classList.contains('on')) return { shown: false };
      const r = u.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), tr = t.getBoundingClientRect();
      const covers = [...d.querySelectorAll('button, input')].filter(b => !t.contains(b) && b.checkVisibility({ visibilityProperty: true })).filter(b => { const q = b.getBoundingClientRect(); return q.left < tr.right && q.right > tr.left && q.top < tr.bottom && q.bottom > tr.top; }).map(b => b.getAttribute('aria-label') || b.textContent.trim());
      return { shown: true, inside: d.contains(t) && d.contains(document.getElementById('say')), onTop: !!top && (top === u || u.contains(top)), covers };
    });
    expect(t.shown && t.inside && t.onTop && !t.covers.length, at('a toast and its Undo show above the viewer, inside it so they are heard, clear of its controls (' + JSON.stringify(t) + ')'));
    await P.screenshot({ path: join(out, 'x-viewer-toast.png') });
    let reached = false;
    for (let i = 0; i < 14 && !reached; i++) { await P.keyboard.press('Tab'); reached = await P.evaluate(() => !!document.activeElement?.classList.contains('toast-act') && !!document.activeElement.closest('#viewer')); }
    expect(reached, at('Tab inside the viewer reaches the toast’s Undo'));
    // Undo pressed there takes None of these back, says so, and leaves focus in the viewer (never on a button behind it).
    const noneBtn = P.locator(`${sel(mc)} [data-act="verdict"][data-v="none"]`);
    if (reached) {
      await P.keyboard.press('Enter'); await P.waitForTimeout(400);
      const u = await P.evaluate(() => ({ inside: !!document.activeElement?.closest('#viewer'), said: [...document.querySelectorAll('#viewer [role="status"]')].map(x => x.textContent.trim()).filter(Boolean) }));
      expect(await noneBtn.getAttribute('aria-pressed') === 'false' && u.inside && u.said.includes('None of these taken back.'), at('Undo in the viewer takes None of these back, says so there, and keeps focus in the viewer (' + JSON.stringify(u) + ')'));
    }
    await P.click('#lb-close'); await P.waitForTimeout(300);
    const outside = () => P.evaluate(ids => { const d = document.querySelector('#viewer'); return ids.every(id => { const x = id && document.getElementById(id); return !!x && !!x.parentElement && !d.contains(x); }); }, outletIds);
    expect(await outside(), at('closed, the page’s status line and toast are back on the page'));
    // An Undo still running when the viewer closes is still there, and still works. Its ring keeps draining through
    // the viewer opening and closing: it never starts again from full while Undo's time runs on.
    // Each reading with when it was taken: the ring may drain no faster than Undo's 8 seconds (and a little slack), so a
    // ring that jumps ahead fails as well as one that starts again.
    const ring = () => P.evaluate(() => { const a = document.getAnimations().find(x => x.animationName === 'drain' && x.playState === 'running'); return [a ? +a.effect.getComputedTiming().progress.toFixed(3) : null, performance.now()]; });
    await P.click(`${sel(mc)} [data-act="verdict"][data-v="none"]`); await P.waitForTimeout(1500);
    const [g0, t0] = await ring();
    await P.click(`${tileSel(mc, list[0])} [data-act="open"]`); await P.waitForTimeout(300);
    const [g1, t1] = await ring();
    await P.click('#lb-close'); await P.waitForTimeout(300);
    const [g2, t2] = await ring();
    const pace = (a, b, ta, tb) => b <= a + (tb - ta) / 8000 + 0.05;
    expect(g0 > 0.1 && g1 >= g0 && g2 >= g1 && pace(g0, g1, t0, t1) && pace(g1, g2, t1, t2), at('Undo’s ring keeps draining at its own pace as the viewer opens and closes over it (progress ' + JSON.stringify([g0, g1, g2]) + ' over ' + Math.round(t2 - t0) + ' ms)'));
    const on = await P.evaluate(() => document.querySelector('#toast').classList.contains('on'));
    expect(await outside() && on, at('closed, a toast still running is back on the page with its Undo'));
    await P.click('#toast .toast-act', { timeout: 3000 }).catch(() => {}); await P.waitForTimeout(400);
    expect(await noneBtn.getAttribute('aria-pressed') === 'false', at('Undo still takes None of these back'));
    // A film shows every button the viewer has.
    const fc = vidCard || mc, fo = fc.options.find(o => o.type === 'video') || list[0];
    await openCard(P, fc); await P.click(`${tileSel(fc, fo)} [data-act="open"]`); await P.waitForTimeout(400);
    const small = await P.evaluate(() => [...document.querySelectorAll('#viewer button')].filter(b => b.checkVisibility({ visibilityProperty: true }))
      .map(b => { const r = b.getBoundingClientRect(); return { n: b.getAttribute('aria-label') || b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(x => x.w < 44 || x.h < 44));
    expect(!small.length, at('on a phone every button in the viewer is at least 44 px each way (' + JSON.stringify(small) + ')'));
  });
  // The film viewer on a phone: every control has a 44 px touch area, the arrows 48; the scrubber is a 44 px band
  // wide enough to seek with, even at 320 px, where nothing runs off the screen or over another control. With a mouse
  // the viewer keeps its compact buttons.
  await dbFlow('x-lb-touch', FRESH_SEED, async ({ open, at }) => {
    if (!vidCard) return skipped.add('a film card for the viewer’s touch areas');
    const vo = vidCard.options.find(o => o.type === 'video');
    const look = P => P.evaluate(() => {
      const box = el => { const r = el.getBoundingClientRect(); return { n: el.getAttribute('aria-label') || el.textContent.trim(), l: r.left, r: r.right, t: r.top, b: r.bottom, w: Math.round(r.width), h: Math.round(r.height) }; };
      const ctl = [...document.querySelectorAll('#viewer button, #viewer input')].filter(b => b.checkVisibility({ visibilityProperty: true }) && !b.closest('.toast')).map(box);
      const over = [];
      ctl.forEach((a, i) => ctl.slice(i + 1).forEach(b => { if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) over.push(a.n + ' / ' + b.n); }));
      return { ctl, over, nav: [...document.querySelectorAll('#viewer .lb-nav')].map(box), btn: [...document.querySelectorAll('#viewer .lb-btn')].filter(b => b.checkVisibility()).map(box), scrub: box(document.querySelector('#lb-scrub')), vw: innerWidth };
    });
    const showFilm = async P => { await openCard(P, vidCard); await P.click(`${tileSel(vidCard, vo)} [data-act="open"]`); await P.waitForTimeout(400); };
    // The bigger controls leave the picture less room: it shrinks to fit, never cut off.
    const fit = Q => Q.evaluate(() => { const s = document.querySelector('#viewer .lb-stage').getBoundingClientRect(), m = document.querySelector('#viewer .frame > *').getBoundingClientRect();
      return { cut: Math.round(Math.max(0, s.top - m.top, m.bottom - s.bottom, s.left - m.left, m.right - s.right)), h: Math.round(m.height) }; });
    const P = await open(); await showFilm(P);
    const a = await look(P), f1 = await fit(P);
    expect(f1.cut <= 1 && f1.h > 200, at('on a phone the film fits the room the controls leave, nothing of it cut off (' + JSON.stringify(f1) + ')'));
    expect(a.nav.length === 2 && a.nav.every(x => x.w >= 48 && x.h >= 48), at('on a phone the viewer’s arrows are 48 px (' + JSON.stringify(a.nav.map(x => [x.w, x.h])) + ')'));
    expect(a.scrub.h >= 44, at('on a phone the scrubber is a 44 px band (' + a.scrub.h + ' px)'));
    await P.setViewportSize({ width: 320, height: 640 }); await P.waitForTimeout(300);
    const b = await look(P);
    await P.screenshot({ path: join(out, 'x-lb-touch-320.png') });
    const off = b.ctl.filter(x => x.l < -0.5 || x.r > b.vw + 0.5).map(x => x.n), small = b.ctl.filter(x => x.h < 44 || x.w < 44).map(x => x.n + ' ' + x.w + 'x' + x.h);
    expect(!off.length && !b.over.length && !small.length, at('at 320 px every control in the film viewer is 44 px or more, on the screen and clear of the others (' + JSON.stringify({ off, over: b.over, small }) + ')'));
    expect(b.scrub.w >= 200, at('at 320 px the scrubber is wide enough to seek with (' + b.scrub.w + ' px)'));
    const f2 = await fit(P);
    expect(f2.cut <= 1 && f2.h > 120, at('at 320 px the film still fits, nothing of it cut off (' + JSON.stringify(f2) + ')'));
    // A phone turned on its side is wide enough for the scrubber beside play: it keeps its row, so the film, which the
    // reviewer turned the phone to see bigger, keeps the height (at least 35% of the screen's), whole and clear.
    for (const [w, h] of [[844, 390], [667, 375], [640, 360]]) {
      await P.setViewportSize({ width: w, height: h }); await P.waitForTimeout(300);
      const c = await look(P), f = await fit(P), play = c.ctl.find(x => x.n === 'Play' || x.n === 'Pause');
      if (w === 844) await P.screenshot({ path: join(out, 'x-lb-touch-landscape.png') });
      const row = !!play && c.scrub.t < play.b && c.scrub.b > play.t;
      const bad = c.ctl.filter(x => x.l < -0.5 || x.r > c.vw + 0.5 || x.h < 44 || x.w < 44).map(x => x.n + ' ' + x.w + 'x' + x.h);
      expect(row && f.cut <= 1 && f.h >= 0.35 * h && !bad.length && !c.over.length, at('at ' + w + 'x' + h + ' the scrubber shares play’s row and the film keeps its height, whole, every control 44 px, on the screen and clear (' + JSON.stringify({ row, film: f, bad, over: c.over }) + ')'));
    }
    const D = await open('', { width: 1280, height: 900 }); await showFilm(D);
    const d = await look(D);
    expect(d.btn.length > 5 && d.btn.every(x => x.h === 40) && d.nav.every(x => x.w === 44 && x.h === 44), at('with a mouse the viewer keeps its compact buttons (' + JSON.stringify({ h: [...new Set(d.btn.map(x => x.h))], nav: d.nav.map(x => x.w) }) + ')'));
  });
  // The viewer's speeds keep their short marks (¼× ½× 1×) and are named in words, as a group: Quarter, Half and Full
  // speed, the one playing pressed.
  await dbFlow('x-speeds', FRESH_SEED, async ({ open, at }) => {
    if (!vidCard) return skipped.add('a film card for the viewer’s speeds');
    const vo = vidCard.options.find(o => o.type === 'video'), P = await open();
    await openCard(P, vidCard); await P.click(`${tileSel(vidCard, vo)} [data-act="open"]`); await P.waitForTimeout(400);
    const read = () => P.evaluate(() => { const g = document.querySelector('#viewer .lb-rates');
      return { group: g && g.getAttribute('role') + ':' + g.getAttribute('aria-label'), rates: [...document.querySelectorAll('#viewer [data-rate]')].map(b => [b.textContent.trim(), b.getAttribute('aria-label'), b.getAttribute('title'), b.getAttribute('aria-pressed')].join('|')), rate: document.querySelector('#viewer video')?.playbackRate }; });
    const a = await read();
    expect(a.group === 'group:Speed' && a.rates.join() === '¼×|Quarter speed|Quarter speed|false,½×|Half speed|Half speed|false,1×|Full speed|Full speed|true',
      at('the speeds are named in words, as a group, with Full speed pressed (' + JSON.stringify(a) + ')'));
    await P.click('#viewer [data-rate="0.5"]'); await P.waitForTimeout(150);
    const b = await read();
    expect(b.rate === 0.5 && b.rates.map(r => r.split('|')[3]).join() === 'false,true,false', at('Half speed plays at half speed and is the one pressed (' + JSON.stringify(b) + ')'));
  });
  // Two fingers zoom about the point between them and carry the picture as they move: the spot under the fingers stays
  // under them. Lifting one, the other carries on moving the zoomed picture. Zoom stays within five times.
  await dbFlow('x-pinch', FRESH_SEED, async ({ open, at }) => {
    if (!imgPair) return skipped.add('a picture to pinch');
    if (!AX) return chromiumOnly.add('x-pinch (two-finger touch)');
    const [ic, io] = imgPair, P = await open();
    await openCard(P, ic); await P.click(`${tileSel(ic, io)} [data-act="open"]`);
    await P.waitForFunction(() => { const i = document.querySelector('#viewer .frame img'); return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 4000 }).catch(() => {});
    await P.waitForTimeout(300);
    const cdp = await P.context().newCDPSession(P);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id })) });
    const img = () => P.evaluate(() => { const r = document.querySelector('#viewer .frame img').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
    const c = await P.evaluate(() => { const r = document.querySelector('#viewer .lb-stage').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; });
    const r0 = await img();
    if (!(r0.w > 50)) { expect(false, at('the picture shows in the viewer (' + JSON.stringify(r0) + ')')); return; }
    // The spot under a point, as a share of the picture; where that spot is now.
    const share = (r, x, y) => ({ fx: (x - r.l) / r.w, fy: (y - r.t) / r.h }), spot = (r, s) => ({ x: r.l + s.fx * r.w, y: r.t + s.fy * r.h });
    const s0 = share(r0, c.x, c.y);
    await P.evaluate(() => { window.__downs = []; document.querySelector('#viewer .lb-stage').addEventListener('pointerdown', e => window.__downs.push(e.pointerId), true); });
    await touch('touchStart', [[c.x - 50, c.y, 0], [c.x + 50, c.y, 1]]);
    let A, B;
    for (let k = 1; k <= 8; k++) { A = [c.x - 50 - 7 * k + 6 * k, c.y + 4 * k, 0]; B = [c.x + 50 + 7 * k + 6 * k, c.y + 4 * k, 1]; await touch('touchMove', [A, B]); await P.waitForTimeout(16); }
    const r1 = await img(), m1 = { x: (A[0] + B[0]) / 2, y: (A[1] + B[1]) / 2 }, p1 = spot(r1, s0);
    expect(r1.w > r0.w * 2 && Math.hypot(p1.x - m1.x, p1.y - m1.y) < 3, at('pinching zooms in and the spot between the fingers moves with them (' + JSON.stringify({ zoom: +(r1.w / r0.w).toFixed(2), off: [Math.round(p1.x - m1.x), Math.round(p1.y - m1.y)] }) + ')'));
    // One finger lifts; the other carries on moving the picture. The browser's touch stand-in can lift only every
    // finger at once, so the first finger's pointerup goes to the page as the browser sends it, then the other moves.
    const s1 = share(r1, B[0], B[1]), ids = await P.evaluate(() => window.__downs);
    await P.evaluate(([id, x, y]) => document.querySelector('#viewer .lb-stage').dispatchEvent(new PointerEvent('pointerup', { pointerId: id, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true })), [ids[0], A[0], A[1]]);
    for (let k = 1; k <= 5; k++) { await touch('touchMove', [A, [B[0] - 6 * k, B[1] - 4 * k, 1]]); await P.waitForTimeout(16); }
    await P.waitForTimeout(100);
    const B2 = [B[0] - 30, B[1] - 20], r2 = await img(), p2 = spot(r2, s1);
    expect(Math.hypot(p2.x - B2[0], p2.y - B2[1]) < 3, at('lifting one finger, the other carries on moving the picture (' + JSON.stringify({ off: [Math.round(p2.x - B2[0]), Math.round(p2.y - B2[1])] }) + ')'));
    await touch('touchEnd', []); await P.waitForTimeout(100);
    // However far the fingers spread, zoom stops at five times.
    await touch('touchStart', [[c.x - 20, c.y, 0], [c.x + 20, c.y, 1]]);
    for (let k = 1; k <= 6; k++) { await touch('touchMove', [[c.x - 20 - 25 * k, c.y, 0], [c.x + 20 + 25 * k, c.y, 1]]); await P.waitForTimeout(16); }
    await touch('touchEnd', []); await P.waitForTimeout(100);
    const r3 = await img();
    expect(r3.w <= r0.w * 5 + 1, at('zoom stops at five times (' + (r3.w / r0.w).toFixed(2) + ')'));
  });
  // Mark-up on a still: in the viewer, Mark up lets the reviewer draw on a card's picture. A drag draws a mark (never
  // pans, zooms or steps), Undo mark takes the last back, and the marks stay with the picture while the page is open.
  // They are the reviewer's own: nothing of them is saved (in the db or on the device) or copied, so a reload forgets
  // them; they go only with the card's answer, when the reviewer sends: in the comment, in words (where on the picture),
  // and in the send record, as points. Sent, they are gone from the picture; a send dropped before it went gives them
  // back. While marking, Mark up says where the marks will go: with the answer when there is one to send, once the card
  // is answered when it isn't, and only with a changed answer when the answer is already sent. A finger draws, two
  // fingers still zoom (the mark they interrupt is dropped), and a double-click doesn't zoom. supersteward.py reads them
  // back. Films and Work's pictures take no marks.
  {
    const mc = cards.find(c => pickable(c) && !c.choices.length && c.options.filter(o => o.type === 'image').length >= 2) || null;
    const ims = cards.flatMap(c => c.options.filter(o => o.type === 'image'));
    const wk = { id: 'shows', title: 'A piece with pictures', status: 'review', updated: new Date().toISOString(), show: { before: ims[0], after: ims[1] } };
    if (mc) await dbFlow('x-markup', FRESH_SEED, async ({ open, db, at }) => {
      const mo = mc.options.find(o => o.type === 'image'), P = await open('', { width: 1280, height: 900 });
      const view = async () => {
        await openCard(P, mc); await P.click(`${tileSel(mc, mo)} [data-act="open"]`);
        await P.waitForFunction(() => { const i = document.querySelector('#viewer .frame img'); return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 4000 }).catch(() => {});
        await P.waitForTimeout(300);
      };
      const look = () => P.evaluate(() => {
        const b = document.querySelector('#lb-mark'), u = document.querySelector('#lb-unmark'), f = document.querySelector('#viewer .frame');
        return { mark: !!b && !b.hidden && b.checkVisibility() ? b.textContent.trim() + '|' + b.getAttribute('aria-pressed') : '', undo: !!u && !u.hidden && u.checkVisibility(),
          strokes: f.querySelectorAll('svg.marks [data-stroke]').length, title: document.querySelector('#lb-name').textContent, zoom: f.style.transform, hint: (document.querySelector('#viewer .lb-hint') || {}).textContent || '' };
      });
      // A drag across the picture, from and to a share of it; or round a circle (centre and radius), in many small steps.
      const drag = async (at, n) => {
        const r = await P.evaluate(() => { const q = document.querySelector('#viewer .frame img').getBoundingClientRect(); return { l: q.left, t: q.top, w: q.width, h: q.height }; });
        const pt = ([x, y]) => [r.l + x * r.w, r.t + y * r.h];
        await P.mouse.move(...pt(at(0))); await P.mouse.down();
        for (let k = 1; k <= n; k++) await P.mouse.move(...pt(at(k / n)));
        await P.mouse.up(); await P.waitForTimeout(100);
      };
      const draw = (a, b) => drag(f => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], 8);
      const ring = (c, rad) => drag(f => [c[0] + rad * Math.sin(f * 2 * Math.PI), c[1] - rad * Math.cos(f * 2 * Math.PI)], 240);
      const kept = () => P.evaluate(() => { const all = []; for (const s of [localStorage, sessionStorage]) { try { for (let i = 0; i < s.length; i++) all.push(s.getItem(s.key(i)) || ''); } catch (e) {} } return all.join('\n'); });
      const dbText = () => JSON.stringify([...(db().colls.entries())].map(([c, m]) => [c, [...m.entries()]]));
      await view();
      const a = await look();
      expect(a.mark === 'Mark up|false' && !a.undo && a.strokes === 0, at('a card’s still in the viewer offers Mark up, not pressed, and no marks yet (' + JSON.stringify(a) + ')'));
      if (!a.mark) return;
      await P.click('#lb-mark'); await P.waitForTimeout(100);
      const b = await look();
      expect(b.mark === 'Mark up|true' && /once you answer it and send/.test(b.hint), at('pressed on a card not answered yet, Mark up says the marks go once the reviewer answers it and sends (' + JSON.stringify(b) + ')'));
      await draw([0.2, 0.25], [0.6, 0.5]);
      const c = await look();
      expect(c.strokes === 1 && c.undo && c.title === a.title && c.zoom === a.zoom, at('a drag on the picture draws one mark, and neither steps, pans nor zooms (' + JSON.stringify(c) + ')'));
      await draw([0.7, 0.1], [0.8, 0.2]); await P.click('#lb-unmark'); await P.waitForTimeout(100);
      const d = await look();
      expect(d.strokes === 1, at('Undo mark takes the last mark back (' + d.strokes + ' left)'));
      // A double-click while marking never zooms (each press is a dot, taken back after).
      { const r = await P.evaluate(() => { const q = document.querySelector('#viewer .frame img').getBoundingClientRect(); return { x: q.left + q.width * 0.5, y: q.top + q.height * 0.5 }; });
        await P.mouse.dblclick(r.x, r.y); await P.waitForTimeout(200);
        const dz = await look(); expect(dz.zoom === a.zoom, at('a double-click while marking doesn’t zoom (' + JSON.stringify([a.zoom, dz.zoom]) + ')'));
        for (let k = dz.strokes; k > 1; k--) await P.click('#lb-unmark'); await P.waitForTimeout(100); }
      // Nothing of them is saved anywhere, under any name: neither the words nor the mark's own points, and a reload
      // forgets them.
      const w = await log(P), pts = await P.evaluate(() => (document.querySelector('#viewer svg.marks [data-stroke] polyline:last-child')?.getAttribute('points') || '').split(/[ ,]/).slice(0, 4).join(','));
      const seen = [JSON.stringify(w.writes), dbText(), await kept()];
      expect(/^\d+,\d+,\d+,\d+$/.test(pts) && seen.every(t => !/markup|stroke/i.test(t) && !t.includes(pts)), at('marks are never saved: not in the db, not on the device, under any name (' + pts + ')'));
      // Stepping with the keyboard from Undo mark to a still without marks: the button goes, and focus stays in the viewer.
      await P.focus('#lb-unmark'); await P.keyboard.press('ArrowRight'); await P.waitForTimeout(300);
      const fo = await P.evaluate(() => { const a = document.activeElement; return { inViewer: !!a && a !== document.body && !!a.closest('#viewer'), on: a ? a.id || a.tagName : '', title: document.querySelector('#lb-name').textContent }; });
      expect(fo.title !== a.title && fo.inViewer, at('stepping on from Undo mark to a still without marks keeps focus in the viewer (' + JSON.stringify(fo) + ')'));
      await P.keyboard.press('ArrowLeft'); await P.waitForTimeout(300);
      await P.click('#lb-close'); await P.waitForTimeout(200); await view();
      const e = await look();
      expect(e.strokes === 1 && e.mark === 'Mark up|false', at('closed and opened again, the picture keeps its mark, and Mark up starts unpressed (' + JSON.stringify(e) + ')'));
      await P.click('#lb-close'); await P.reload(); await P.waitForTimeout(1500); await view();
      const f = await look();
      expect(f.strokes === 0, at('after a reload the marks are gone: they were never kept (' + f.strokes + ')'));
      // Two marks, then the card's answer: What goes says them, the comment says where they are, the record holds them.
      // The second, round a circle in 240 steps, is thinned to the 64 points a mark keeps.
      await P.click('#lb-mark'); await draw([0.2, 0.25], [0.6, 0.5]); await ring([0.5, 0.75], 0.1);
      await P.screenshot({ path: join(out, 'x-markup-drawn.png') });
      await P.click('#lb-close'); await P.waitForTimeout(200);
      // The hand-off copies the round as text: never the marks.
      await P.evaluate(() => { window.__copied = ''; try { navigator.clipboard.writeText = async t => { window.__copied = t; }; } catch (e) {} });
      await pickIn(P, mc, mo); await P.waitForTimeout(1300);
      // Answered and not sent yet, Mark up says the marks go with that answer.
      await view(); await P.click('#lb-mark'); await P.waitForTimeout(100);
      const ha = await look(); await P.click('#lb-close'); await P.waitForTimeout(200);
      expect(ha.strokes === 2 && /go with this card’s answer when you send/.test(ha.hint), at('with an answer to send, Mark up says the marks go with it when the reviewer sends (' + JSON.stringify(ha) + ')'));
      const ho = P.locator('[data-act="copy-handoff"]:visible');
      if (await ho.count()) { await ho.first().click(); await P.waitForTimeout(400); const t = await P.evaluate(() => window.__copied || (document.querySelector('.handoff .copybox') || {}).value || '');
        expect(!!t && !/Marked on/.test(t), at('the hand-off never copies the marks (' + (t ? 'copied ' + t.length + ' characters' : 'nothing copied') + ')')); }
      else expect(false, at('Copy hand-off is there to try'));
      if (await P.locator('#what').isVisible()) { await P.click('#what'); await P.waitForTimeout(200); }
      const what = await P.evaluate(() => (document.querySelector('#whatgoes') || {}).textContent || '');
      const label = mo.label || mo.id;
      expect(what.includes('Marked on “' + label + '”') && what.includes('2 marks'), at('What goes says the marks go with the answer (' + what.slice(0, 200) + ')'));
      // Marks leave the picture only once the part that holds them is confirmed. Comments refuses the send: they stay.
      // Comments' answer is lost, so it isn't known to have gone: they stay; the reviewer doesn't send it: they stay, for
      // the answers that are ready to send.
      const marksNow = async () => { await view(); const x = await look(); await P.click('#lb-close'); await P.waitForTimeout(200); return x.strokes; };
      await P.evaluate(() => { window.__failSend = 'rate_limited'; });
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2000);
      await P.evaluate(() => { window.__failSend = false; });
      const refused = await marksNow();
      await P.evaluate(() => { window.__lostSend = true; });
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
      const unsure = await marksNow(), dropped = await dropRest(P); await P.waitForTimeout(1800);
      const back = await marksNow();
      expect(refused === 2 && unsure === 2 && dropped && back === 2, at('a send refused, or not known to have gone and then not sent, leaves its marks on the picture (' + JSON.stringify({ refused, unsure, dropped, back }) + ')'));
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      const sent = (await log(P)).sent.slice(-1)[0] || '', sub = subOf(sent);
      const line = (sent.split('\n').find(l => l.includes('Marked on')) || '').trim();
      expect(/^Marked on “[^”]+” \([^)]+\): 2 marks, at (?:19|20|21)–(?:59|60|61)% across and (?:24|25|26)–(?:49|50|51)% down; at (?:39|40|41)–(?:59|60|61)% across and (?:64|65|66)–(?:84|85|86)% down\.$/.test(line) && line.includes('“' + label + '”') && line.includes(mo.src),
        at('the comment says each mark’s place on the picture, in words (' + JSON.stringify(line) + ')'));
      const rec = (() => { const m = db().colls.get('answers'); return m && sub ? m.get(DATA.round.id + '--send.' + sub) : null; })();
      const mk = rec && rec.entries && rec.entries[mc.id] && rec.entries[mc.id].markup, s = mk && mk[mo.id];
      const ints = Array.isArray(s) && s.length === 2 && s.every(x => Array.isArray(x) && x.length >= 2 && x.length % 2 === 0 && x.every(n => Number.isInteger(n) && n >= 0 && n <= 1000));
      expect(ints && Math.abs(s[0][0] - 200) <= 20 && Math.abs(s[0][1] - 250) <= 20 && Object.keys(mk).length === 1, at('the send record holds the marks as points, in thousandths of the picture (' + JSON.stringify(mk).slice(0, 160) + ')'));
      expect(ints && s[1].length === 128 && Math.abs(s[1][0] - 500) <= 20 && Math.abs(s[1][1] - 650) <= 20 && Math.abs(s[1][126] - 500) <= 20, at('a long mark keeps 64 points, its ends among them (' + (ints ? s[1].length / 2 + ' points' : 'none') + ')'));
      await view();
      const g = await look();
      expect(g.strokes === 0, at('sent, the marks are gone from the picture (' + g.strokes + ')'));
      // The answer is sent and unchanged: marks drawn now have nothing to go with, and Mark up says so.
      await P.click('#lb-mark'); await P.waitForTimeout(100);
      const gs = await look();
      expect(gs.mark === 'Mark up|true' && /nothing new to send/.test(gs.hint) && !/when you send/.test(gs.hint), at('with the answer already sent, Mark up says marks go only with a changed answer (' + JSON.stringify(gs) + ')'));
      await P.click('#lb-close');
      // Claude's side reads them back: the digest says where they are, and nothing in the send is inconsistent.
      const dir2 = scratchCopy();
      try {
        const f2 = join(dir2, 'db-export.json'); writeFileSync(f2, JSON.stringify({ docs: [...(db().colls.get('answers') || new Map()).entries()].map(([id, data]) => ({ id, data })) }));
        const r = py('answered', dir2, '--db', f2, '--no-cost');
        expect(r.ok && !/inconsistent/i.test(r.out) && r.out.includes('Marked on “' + label + '”'), at('supersteward.py reads the marks back and says where they are (' + r.out.trim().split('\n').filter(l => /Marked|inconsistent/.test(l)).join(' / ').slice(0, 300) + ')'));
      } finally { rmSync(dir2, { recursive: true, force: true }); }
      // Films and Work's pictures take no marks.
      if (vidCard) {
        const vo = vidCard.options.find(o => o.type === 'video');
        await openCard(P, vidCard); await P.click(`${tileSel(vidCard, vo)} [data-act="open"]`); await P.waitForTimeout(400);
        expect(!(await look()).mark, at('a film offers no Mark up')); await P.click('#lb-close');
      }
      if (ims.length >= 2) {
        await P.evaluate(() => { location.hash = '#work'; }); await P.waitForTimeout(600);
        const btn = '#view-work .w[data-id="shows"] [data-act="open-work"][data-opt="before"]';
        if (await P.locator(btn).count()) { await P.click(btn); await P.waitForTimeout(400); expect(!(await look()).mark, at('a picture in Work offers no Mark up')); await P.click('#lb-close'); }
        else expect(false, at('Work shows the piece with pictures'));
      }
      // On a phone at 320 px, a still's controls with Mark up pressed and a mark made: 44 px each, on the screen, clear.
      const Q = await open(); await Q.setViewportSize({ width: 320, height: 640 });
      await openCard(Q, mc); await Q.click(`${tileSel(mc, mo)} [data-act="open"]`); await Q.waitForTimeout(400);
      if (await Q.locator('#lb-mark').isVisible()) {
        await Q.click('#lb-mark'); await Q.waitForTimeout(150);
        // A finger draws; two fingers still zoom, and the mark they interrupt is dropped (Chromium's touch alone).
        if (AX) {
          const cdp = await Q.context().newCDPSession(Q), touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id })) });
          const r = await Q.evaluate(() => { const q = document.querySelector('#viewer .frame img').getBoundingClientRect(); return { l: q.left, t: q.top, w: q.width, h: q.height }; });
          const at0 = (fx, fy) => [r.l + fx * r.w, r.t + fy * r.h];
          const before = await Q.evaluate(() => ({ n: document.querySelectorAll('#viewer svg.marks [data-stroke]').length, title: document.querySelector('#lb-name').textContent, zoom: document.querySelector('#viewer .frame').style.transform }));
          await touch('touchStart', [[...at0(0.2, 0.3), 0]]);
          for (let k = 1; k <= 8; k++) { await touch('touchMove', [[...at0(0.2 + 0.05 * k, 0.3 + 0.02 * k), 0]]); await Q.waitForTimeout(16); }
          await touch('touchEnd', []); await Q.waitForTimeout(150);
          const fing = await Q.evaluate(() => ({ n: document.querySelectorAll('#viewer svg.marks [data-stroke]').length, title: document.querySelector('#lb-name').textContent, zoom: document.querySelector('#viewer .frame').style.transform }));
          expect(fing.n === before.n + 1 && fing.title === before.title && fing.zoom === before.zoom, at('a finger draws a mark, and neither steps nor zooms (' + JSON.stringify({ before, fing }) + ')'));
          const c = at0(0.5, 0.5);
          await touch('touchStart', [[c[0] - 30, c[1], 0]]); await touch('touchMove', [[c[0] - 34, c[1] + 4, 0]]); await Q.waitForTimeout(16);
          await touch('touchStart', [[c[0] - 34, c[1] + 4, 0], [c[0] + 30, c[1], 1]]);
          for (let k = 1; k <= 6; k++) { await touch('touchMove', [[c[0] - 34 - 12 * k, c[1] + 4, 0], [c[0] + 30 + 12 * k, c[1], 1]]); await Q.waitForTimeout(16); }
          await touch('touchEnd', []); await Q.waitForTimeout(200);
          const pin = await Q.evaluate(() => ({ n: document.querySelectorAll('#viewer svg.marks [data-stroke]').length, w: document.querySelector('#viewer .frame img').getBoundingClientRect().width }));
          expect(pin.n === fing.n && pin.w > r.w * 1.3, at('two fingers while marking zoom, and the mark they interrupted is dropped (' + JSON.stringify({ marks: [fing.n, pin.n], zoom: +(pin.w / r.w).toFixed(2) }) + ')'));
        } else { chromiumOnly.add('x-markup (drawing with a finger)'); await Q.evaluate(() => { document.querySelector('#lb-unmark').hidden = false; }); }
        await Q.waitForTimeout(150);
        const q = await Q.evaluate(() => {
          const box = el => { const r = el.getBoundingClientRect(); return { n: el.getAttribute('aria-label') || el.textContent.trim(), l: r.left, r: r.right, t: r.top, b: r.bottom, w: Math.round(r.width), h: Math.round(r.height) }; };
          const ctl = [...document.querySelectorAll('#viewer button')].filter(b => b.checkVisibility({ visibilityProperty: true }) && !b.closest('.toast')).map(box), over = [];
          ctl.forEach((a, i) => ctl.slice(i + 1).forEach(b => { if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) over.push(a.n + ' / ' + b.n); }));
          return { bad: ctl.filter(x => x.l < -0.5 || x.r > innerWidth + 0.5 || x.w < 44 || x.h < 44).map(x => x.n + ' ' + x.w + 'x' + x.h), over };
        });
        await Q.screenshot({ path: join(out, 'x-markup-320.png') });
        expect(!q.bad.length && !q.over.length, at('at 320 px every control of a still being marked is 44 px, on the screen and clear of the others (' + JSON.stringify(q) + ')'));
      } else expect(false, at('a phone offers Mark up on a card’s still'));
    }, { ...DATA, progress: { ...PROGRESS, work: [...(PROGRESS.work || []), wk] } });
    else if (runFlow('x-markup')) skipped.add('a card with two stills to pick from, for mark-up');
  }
  // The round's update at the top, in the subtitle's place: three sentences, each after its word (Done, Needs you,
  // Next) in the ink, the sentence in the second ink at 15 px on a 62-character measure, before the chips. What I
  // heard from you stays a card: the accepted idea said the update would replace it, but the owner's later design
  // rounds rebuilt that card's rows and kept it, and that later choice holds until the owner says otherwise.
  await dbFlow('v-update', FRESH_SEED, async ({ open, at }) => {
    for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
      const P = await open('', vp.width < 700 ? null : vp), tag = vp.width + ' px';
      const u = await P.evaluate(() => {
        const ul = document.querySelector('.head > ul.update'), heard = !!document.querySelector('#view-review .dec[data-item$="--heard"]'); if (!ul) return { heard };
        const probe = c => { const i = document.createElement('i'); i.style.color = 'var(' + c + ')'; document.body.append(i); const r = getComputedStyle(i).color; i.remove(); return r; };
        const ch = (() => { const pr = document.createElement('span'); pr.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + getComputedStyle(ul).font; pr.textContent = '0'.repeat(100); document.body.append(pr); const w = pr.getBoundingClientRect().width / 100; pr.remove(); return w; })();
        const sum = document.getElementById('summary');
        return { name: ul.getAttribute('aria-label') || '', rows: [...ul.children].map(li => { const b = li.querySelector(':scope > b'), cs = getComputedStyle(li), bs = b && getComputedStyle(b);
            return { word: b ? b.textContent.trim() : '', said: li.textContent.replace(b ? b.textContent : '', '').trim(), fs: cs.fontSize, ink2: cs.color === probe('--ink-2'), bold: !!bs && bs.fontWeight === '600' && bs.color === probe('--ink') }; }),
          measure: Math.round(ul.getBoundingClientRect().width / ch * 10) / 10, before: !!sum && !!(ul.compareDocumentPosition(sum) & Node.DOCUMENT_POSITION_FOLLOWING),
          sub: !!document.querySelector('.head .sub'), heard };
      });
      expect(!!u.rows && u.rows.map(r => r.word).join('|') === 'Done|Needs you|Next' && u.rows.every(r => r.said.length > 2 && r.fs === '15px' && r.ink2 && r.bold) && !!u.name && u.before && !u.sub,
        at(tag + ': the header says the round’s update in three sentences, Done, Needs you and Next, in the subtitle’s place and before the chips (' + JSON.stringify(u) + ')'));
      if (u.rows && vp.width >= 700) expect(u.measure <= 64, at(tag + ': the update runs on a measure of about 62 characters (' + u.measure + ')'));
      expect(u.heard === cards.some(c => c.id === 'heard'), at(tag + ': What I heard from you is still a card of its own'));
      await P.locator('.head').screenshot({ path: join(out, 'v-update-' + vp.width + '.png') }).catch(() => {});
    }
  });
  // A quieter header: no chip says again what a tab's count says (how many decisions wait is Review's count, amber), so
  // the chips say only what the tabs don't: stuck, in progress, left for later, the week's limit. A reply from Claude
  // reads "Claude replied", never "Settled" (r4-either, on a settled card).
  // The round's update costs room: its three lines stand where the subtitle's one did. That cost is held, never hidden:
  // at every common phone width (360 to 430 px) each of the example's sentences takes one line, and the first decision
  // starts no more than the update's two extra lines (52 px) lower than with a one-line subtitle in its place. The build
  // warns about a sentence too wide for one line of a 360 px phone, and the page bears it out: a sentence it lets by
  // without a warning draws on one line there, and one well inside the line draws no warning.
  await dbFlow('v-header', FRESH_SEED, async ({ open, at }) => {
    const P = await open(), asks = cards.filter(c => c.mode !== 'none').length, FIRST_DEC = 340;
    const h = await P.evaluate(() => ({ chips: [...document.querySelectorAll('#summary > li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()),
      review: document.getElementById('n-review').textContent.trim(), work: document.getElementById('n-work').textContent.trim(),
      first: Math.round(document.querySelector('#view-review .dec')?.getBoundingClientRect().top + scrollY), head: Math.round(document.querySelector('.head').getBoundingClientRect().height) }));
    const tabs = [h.review, h.work].filter(Boolean);
    expect(String(asks) === h.review && !h.chips.some(t => /decisions? needs? you/.test(t) || tabs.some(n => new RegExp('^' + n + ' (decisions?|pieces?|tasks?)\\b').test(t))),
      at('the chips never repeat a tab’s count: ' + asks + ' decisions wait, said once, on Review (' + JSON.stringify(h.chips) + ', Review ' + h.review + ', Work ' + h.work + ')'));
    expect(h.first <= FIRST_DEC, at('on a 390 x 844 phone the example’s first decision starts by ' + FIRST_DEC + ' px (' + JSON.stringify({ first: h.first, head: h.head }) + ')'));
    await P.locator('.head').screenshot({ path: join(out, 'v-header.png') }).catch(() => {});
    if (!await P.evaluate(() => !!document.querySelector('.head > ul.update'))) { expect(false, at('the example has a round update to measure')); return; }
    // What the update costs at each phone width: the first decision as it is, then with a one-line subtitle in its place.
    const LINE = 22, GAP = 4, COST = 2 * LINE + 2 * GAP;
    for (const w of [360, 375, 390, 393, 402, 412, 414, 430]) {
      await P.setViewportSize({ width: w, height: 844 }); await P.waitForTimeout(120);
      const m = await P.evaluate(() => {
        const ul = document.querySelector('.head > ul.update'), top = () => document.querySelector('#view-review .dec').getBoundingClientRect().top + scrollY;
        const lines = [...ul.children].map(li => Math.round(li.getBoundingClientRect().height / parseFloat(getComputedStyle(li).lineHeight)));
        const withIt = top(), sub = document.createElement('p'); sub.className = 'sub'; sub.textContent = 'One line.';
        ul.replaceWith(sub); const without = top(); sub.replaceWith(ul);
        return { lines, cost: Math.round(withIt - without) };
      });
      expect(m.lines.every(n => n === 1) && m.cost <= COST, at(w + ' px: each sentence of the update on one line, the first decision no more than ' + COST + ' px lower than with a one-line subtitle (' + JSON.stringify(m) + ')'));
    }
    // The build's warning against the page: sentences either side of the line, wide letters and narrow, at 360 px.
    const corpus = [['Moved Work, Review and Cost onto the new page', 'Merge it now? Review the DOM and CSS.', 'We’ll measure Webkit, Windows and Mac menus.'],
      ['Drew mock-up films and stills of the header.', 'Pick an entrance, colours, a ship date.', 'Film your picks on a phone build, then Dark.'],
      ['Fixed the login bug and wrote its check.', 'One verdict on the new settings page.', 'Ship it to the store when you approve.'],
      ['WWW MMM QQQ OOO GGG DDD HHH.', 'Five picks, from entrance to dates.', 'Measure memory, CPU and GPU time.'],
      ['Mock-up films of the list.', 'Illicit little lilies fill it all in.', 'Film it on a phone.']];
    const KEYS = [['done', 'Done'], ['needs', 'Needs you'], ['next', 'Next']], said = [];
    for (const set of corpus) {
      const d = scratchCopy();
      try {
        const f = join(d, 'round.json'), round = JSON.parse(readFileSync(f, 'utf8'));
        round.update = Object.fromEntries(KEYS.map(([k], i) => [k, set[i]])); writeFileSync(f, JSON.stringify(round, null, 1));
        const r = py('build', d);
        if (!r.ok) { expect(false, at('the build takes an update of plain sentences (' + tailOf(r) + ')')); continue; }
        KEYS.forEach(([k, word], i) => said.push({ word, s: set[i], warned: new RegExp('"update" "' + k + '"[^\\n]*phone').test(r.out) }));
      } finally { rmSync(d, { recursive: true, force: true }); }
    }
    await P.setViewportSize({ width: 360, height: 844 }); await P.waitForTimeout(120);
    const drawn = await P.evaluate(rows => { const li = document.querySelector('.head > ul.update > li'), b = li.querySelector(':scope > b'), keep = [...li.childNodes].map(n => n.cloneNode(true));
      const out = rows.map(({ word, s }) => { b.textContent = word; li.lastChild.textContent = ' ' + s;
        const room = li.getBoundingClientRect().width;
        const one = Math.round(li.getBoundingClientRect().height / parseFloat(getComputedStyle(li).lineHeight)) === 1;
        const probe = li.cloneNode(true); probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;width:auto'; li.parentNode.append(probe);
        const wide = probe.getBoundingClientRect().width; probe.remove(); return { one, share: Math.round(wide / room * 100) / 100 }; });
      li.replaceChildren(...keep); return out; }, said.map(({ word, s }) => ({ word, s })));
    const missed = said.filter((x, i) => !x.warned && !drawn[i].one).map(x => x.word + ': ' + x.s);
    const cried = said.filter((x, i) => x.warned && drawn[i].share <= 0.9).map(x => x.word + ': ' + x.s);
    expect(said.length === 15 && !missed.length, at('every sentence the build lets by without a warning draws on one line of a 360 px phone (' + JSON.stringify({ missed, said: said.map((x, i) => [x.s, x.warned, drawn[i]]) }) + ')'));
    expect(said.length === 15 && !cried.length, at('a sentence well inside the line (90% of it or less) draws no warning (' + JSON.stringify(cried) + ')'));
  });
  // Scrolled past the header, the round's title and its chips' counts come along in a slim strip on the band the tabs
  // stick to: on the tabs' row, never over them and never taller than it, whole items only (what doesn't fit is left out,
  // never cut), heard once (the header has it). It fades in with the band, and at once under Reduce Motion; back at the
  // top it's gone. On a short screen, where the tabs don't stick, there is none.
  await dbFlow('x-strip', FRESH_SEED, async ({ open, at }) => {
    const look = P => P.evaluate(() => {
      const nav = document.querySelector('.nav'), s = nav && nav.querySelector('.strip'), tabs = document.querySelector('.tabs'); if (!s) return null;
      const cs = getComputedStyle(s), r = s.getBoundingClientRect(), t = tabs.getBoundingClientRect(), n = nav.getBoundingClientRect();
      const items = [...s.children].filter(x => !x.hidden && x.getClientRects().length).map(x => { const b = x.getBoundingClientRect(); return { text: x.textContent.replace(/\s+/g, ' ').trim(), whole: b.left >= r.left - 0.5 && b.right <= r.right + 0.5 && x.scrollWidth <= Math.ceil(b.width) + 0.5 }; });
      // The band's height without a strip at all, to hold it to: laid out but hidden, a strip still takes room.
      s.style.display = 'none'; const bare = Math.round(nav.getBoundingClientRect().height); s.style.display = '';
      return { shown: cs.visibility !== 'hidden' && +cs.opacity === 1 && items.length > 0, stuck: nav.hasAttribute('data-stuck'), hidden: s.getAttribute('aria-hidden') === 'true', dur: cs.transitionDuration,
        items, navH: Math.round(n.height), bare, over: r.width > 0 && r.left < t.right - 0.5 && r.right > t.left + 0.5, inRow: r.top >= n.top - 0.5 && r.bottom <= n.bottom + 0.5,
        rd: (document.querySelector('.head .rd')?.textContent || '').replace(/\s+/g, ' ').trim(), chips: [...document.querySelectorAll('#summary > li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()),
        wide: document.documentElement.scrollWidth > document.documentElement.clientWidth };
    });
    for (const [vp, tag] of [[null, '390 px'], [{ width: 1280, height: 900 }, '1280 px'], [{ width: 320, height: 640 }, '320 px'], [{ width: 555, height: 900 }, '555 px']]) {
      const P = await open('', vp);
      const top = await look(P);
      expect(!!top && !top.shown && top.hidden, at(tag + ': at the top there is no strip (the header says it), and it is hidden from screen readers (' + JSON.stringify(top) + ')'));
      if (!top) continue;
      await P.evaluate(() => scrollTo(0, 1200)); await P.waitForTimeout(450);
      let s = await look(P); if (s && !s.shown) { await P.waitForTimeout(300); s = await look(P); }
      const want = s ? [s.rd, ...s.chips] : [];
      expect(!!s && s.stuck && s.shown && s.items[0].text === s.rd && s.items.every((x, i) => x.whole && x.text === want[i]) && !s.over && s.inRow && s.navH === s.bare && !s.wide,
        at(tag + ': scrolled, the strip shows the round and then its counts, whole, in order, on the tabs’ row and never over them, the band no taller (' + JSON.stringify(s) + ')'));
      if (tag === '1280 px') expect(!!s && s.items.length === want.length, at(tag + ': on a wide screen every count comes along (' + JSON.stringify(s && s.items.map(x => x.text)) + ' of ' + JSON.stringify(want) + ')'));
      expect(!!s && parseFloat(s.dur) > 0, at(tag + ': it fades in with the band (' + (s && s.dur) + ')'));
      // The tabs grow when their counts do (an Undo, a sync that reopens a card, more work): the strip fits again, whole
      // items only, never cut. The counts are written here as a redraw writes them, after the strip was filled.
      const was = await P.evaluate(() => [...document.querySelectorAll('.tabs .n')].map(n => n.textContent));
      await P.evaluate(() => document.querySelectorAll('.tabs .n').forEach((n, i) => { n.textContent = i ? '128' : '64'; })); await P.waitForTimeout(150);
      const grown = await look(P);
      expect(!!grown && grown.items.every((x, i) => x.whole && x.text === want[i]) && !grown.over && grown.navH === grown.bare,
        at(tag + ': when a tab’s count grows the strip fits again: whole items only, never over the tabs (' + JSON.stringify(grown) + ')'));
      await P.evaluate(w => document.querySelectorAll('.tabs .n').forEach((n, i) => { n.textContent = w[i]; }), was); await P.waitForTimeout(150);
      await P.locator('.nav').screenshot({ path: join(out, 'x-strip-' + tag.replace(' ', '') + '.png') }).catch(() => {});
      await P.emulateMedia({ reducedMotion: 'reduce' }); await P.waitForTimeout(100);
      const rm = await look(P);
      expect(!!rm && rm.shown && parseFloat(rm.dur) === 0, at(tag + ': under Reduce Motion it is there at once (' + JSON.stringify(rm && rm.dur) + ')'));
      await P.emulateMedia({ reducedMotion: 'no-preference' });
      await P.evaluate(() => scrollTo(0, 0)); await P.waitForTimeout(450);
      const back = await look(P);
      expect(!!back && !back.shown, at(tag + ': back at the top the strip goes'));
    }
    const S = await open('', { width: 844, height: 390 });
    await S.evaluate(() => scrollTo(0, 900)); await S.waitForTimeout(450);
    const short = await look(S);
    expect(!!short && !short.shown, at('on a short screen, where the tabs scroll away, there is no strip (' + JSON.stringify(short) + ')'));
  });
  // Earlier rounds, under the decisions: one line per round the reviewer answered (its name, when, whether Claude
  // replied, what was decided), newest first, closed; opened, each card of that round with its outcome. Read-only.
  await dbFlow('v-rounds', FRESH_SEED, async ({ open, at }) => {
    const want = (DATA.history || []).length;
    if (!want) { expect(false, at('the example has earlier rounds, and the page carries them (DATA.history: ' + JSON.stringify(DATA.history ?? null) + ')')); return; }
    const P = await open();
    const got = await P.evaluate(() => { const h = document.querySelector('#view-review .history'); if (!h) return null;
      return { head: h.querySelector('h2')?.textContent.trim(), rows: [...h.querySelectorAll('details.round')].map(d => ({ open: d.open, sum: d.querySelector('summary').textContent.replace(/\s+/g, ' ').trim(), cards: d.querySelectorAll('.r-cards li').length })),
        after: !!document.querySelector('#view-review > .dec:last-of-type ~ .history'), edits: h.querySelectorAll('button, textarea, input').length }; });
    expect(!!got && /^Earlier rounds/.test(got.head) && got.rows.length === want && got.after && got.edits === 0, at('Review ends with Earlier rounds, one closed row per answered round and nothing to edit (' + JSON.stringify(got) + ')'));
    if (!got) return;
    const first = DATA.history[0];
    expect(got.rows.every(r => !r.open) && got.rows[0].sum.startsWith(first.title) && (first.status === 'replied' ? /Claude replied/.test(got.rows[0].sum) : /Answered/.test(got.rows[0].sum)) && /\d/.test(got.rows[0].sum),
      at('the newest round comes first, its line saying when and whether Claude replied (' + JSON.stringify(got.rows.map(r => r.sum)) + ')'));
    await P.click('#view-review .history details.round:first-of-type summary'); await P.waitForTimeout(200);
    const opened = await P.evaluate(() => [...document.querySelectorAll('#view-review .history details.round')][0].querySelectorAll('.r-cards li').length ? [...[...document.querySelectorAll('#view-review .history details.round')][0].querySelectorAll('.r-cards li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()) : []);
    expect(opened.length === first.cards.length && first.cards.every((c, i) => opened[i].includes(c.title) && opened[i].includes(c.outcome)), at('opened, a round lists each of its cards with what was decided (' + JSON.stringify(opened) + ')'));
  });
  // Times. Every time the page shows is in the reviewer's own locale and time zone (here 12-hour, India, half an hour
  // off the hour) and carries its exact date, time and zone (`datetime`, and on hover); one that stands alone shows it
  // in place on a tap. Coming back to the page brings relative times up to date at once, and figures over a day old say
  // so in the header.
  await dbFlow('x-times', FRESH_SEED, async ({ open, serve, at }) => {
    const ZONE = 'Asia/Kolkata', T = { locale: 'en-US', timezoneId: ZONE }, NOW = new Date().toISOString();
    // Updated as the page opens; two pieces of work stamped by that same sync, so one instant shows in three places.
    const FIX = { ...DATA, progress: { ...DATA.progress, updated: NOW, work: (DATA.progress.work || []).map((x, i) => (i < 2 ? { ...x, updated: NOW } : x)) } };
    serve(FIX);
    const P = await open('', null, T);
    const shown = () => [...document.querySelectorAll('.tm')].filter(b => b.checkVisibility());
    const hm = iso => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: ZONE }).format(new Date(iso)).replace(/\s/g, ' ');
    // Each time-like phrase in the page's own words (not Claude's or the reviewer's), and whether a <time> carries it.
    const scan = () => P.evaluate(() => {
      const RE = /\b(just now|\d+[mhd] ago|yesterday|\d{1,2}:\d\d(\s?[AP]M)?|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2})\b/;
      const SKIP = '.md, .body, .said, q, .w-note, .w-sum, .w-next, .sendbar, #sendbar, textarea, script, style, .earlier, .r-cards, #toast, #say, .vh, .dur, .lb-vid, .raw-body pre';     // .dur, .lb-vid: a film's length, not a moment; .raw-body pre: the record itself, exactly as written
      const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement; if (!el || el.closest(SKIP) || !RE.test(n.textContent)) continue;
        const t = el.closest('time');
        out.push({ text: n.textContent.trim(), where: (el.closest('[id]')?.id || el.className || el.tagName), dt: t ? t.getAttribute('datetime') : null, title: t ? (t.getAttribute('title') || t.closest('[title]')?.getAttribute('title') || '') : '' });
      }
      return out;
    });
    const judge = async tab => {
      if (tab !== 'review') { await P.evaluate(h => { location.hash = '#' + h; }, tab); await P.waitForTimeout(500); }
      await P.evaluate(() => document.querySelectorAll('#view-work details, #view-review details').forEach(d => { d.open = true; })); await P.waitForTimeout(150);
      // Each time you can tap has its own place on the whole page, even where two show the same instant: that is how
      // only the one tapped turns, and how a redraw finds the very one that had the keyboard's focus.
      const twins = await P.evaluate(() => { const n = {}; document.querySelectorAll('.tm').forEach(b => { n[b.dataset.tm] = (n[b.dataset.tm] || 0) + 1; }); return Object.entries(n).filter(([, k]) => k > 1); });
      expect(!twins.length, at(tab + ': each time you can tap has a place of its own (' + JSON.stringify(twins.slice(0, 8)) + ')'));
      const got = await scan(), bare = got.filter(x => !x.dt), wrong = got.filter(x => x.dt && !(/GMT\+5:30/.test(x.title) && /\b20\d\d\b/.test(x.title) && x.title.replace(/\s/g, ' ').includes(hm(x.dt))));
      expect(got.length > 0, at(tab + ': the page shows times (' + got.length + ')'));
      expect(!bare.length, at(tab + ': every time the page shows carries its exact moment (' + JSON.stringify(bare.slice(0, 20)) + ')'));
      expect(!wrong.length, at(tab + ': each says its exact local date, time and zone on hover (' + JSON.stringify(wrong.slice(0, 6)) + ')'));
      // A time you can tap says what it is the time of ("Updated 3m ago", "Ran 3m ago"), not only the time: that is
      // all a screen reader hears of the control.
      const names = await P.evaluate(`(${shown})().map(b => b.textContent.replace(/\\s+/g, ' ').trim())`);
      const TIME = /\b(just now|\d+[mhd] ago|yesterday|\d{1,2}:\d\d(\s?[AP]M)?|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}(, \d{4})?|(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|GMT[+-][\d:]+)\b/gi;
      const mute = names.filter(n => !/[A-Za-z]{3,}/.test(n.replace(TIME, '')));
      expect(!mute.length, at(tab + ': each time you can tap names what it is the time of (' + JSON.stringify(mute.slice(0, 8)) + ' of ' + names.length + ')'));
      // Keyboard focus on a time stays on it through the page's redraws: the minute's, coming back to the page, a new
      // live record (all one redraw). Each step moves the clock on, so every redraw says something new.
      const kept = await P.evaluate(`(async () => { const vis = ${shown}, real = Date.now, lost = [], n = vis().length;
        for (let i = 0; i < n; i++) {
          const b = vis()[i], name = b.textContent.trim(); b.focus();
          Date.now = () => real() + (i + 1) * 7 * 60000; document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 150));
          const a = document.activeElement; if (!(a && a.matches('.tm') && vis().indexOf(a) === i)) lost.push(name + ' -> ' + (a ? a.tagName + '.' + a.className : 'nothing'));
        }
        Date.now = real; document.activeElement?.blur(); document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 150));
        return { n, lost }; })()`);
      expect(kept.n > 0 && !kept.lost.length, at(tab + ': a time with the keyboard’s focus keeps it when the page redraws (' + JSON.stringify(kept) + ')'));
    };
    await judge('review'); await judge('work');
    await P.evaluate(() => { location.hash = '#review'; }); await P.waitForTimeout(400);
    // A tap on the header's time shows the exact one in place; a second tap goes back. The keyboard does the same.
    const upd = () => P.evaluate(() => { const u = document.querySelector('.meta .upd'); const b = u && u.querySelector('button'); return { text: (u?.textContent || '').trim(), btn: !!b, old: !!u?.hasAttribute('data-old') }; });
    const u0 = await upd();
    expect(u0.btn, at('the header’s time is a control (' + JSON.stringify(u0) + ')'));
    if (u0.btn) {
      await P.click('.meta .upd button'); await P.waitForTimeout(150); const u1 = await upd();
      await P.focus('.meta .upd button'); await P.keyboard.press('Enter'); await P.waitForTimeout(150); const u2 = await upd();
      expect(/GMT\+5:30/.test(u1.text) && !/GMT/.test(u0.text) && u2.text === u0.text, at('a tap shows the exact time in place and Enter takes it back (' + JSON.stringify([u0.text, u1.text, u2.text]) + ')'));
    }
    // A Work row's time does the same, alone: the other row and the header stamped by the same sync stay as they were.
    // The change is said aloud, as the button's own words change under the reviewer's focus.
    await P.evaluate(() => { location.hash = '#work'; }); await P.waitForTimeout(400);
    const rowT = () => P.evaluate(() => { const xs = [...document.querySelectorAll('.w-age .tm')], dt = b => b.querySelector('time')?.getAttribute('datetime');
      const i = xs.findIndex((b, k) => xs.some((c, j) => j !== k && dt(c) === dt(b))), j = i < 0 ? -1 : xs.findIndex((c, k) => k !== i && dt(c) === dt(xs[i]));
      return { i, mine: xs[i]?.textContent.trim(), twin: xs[j]?.textContent.trim(), head: (document.querySelector('.meta .upd')?.textContent || '').trim(), headAt: document.querySelector('.meta .upd time')?.getAttribute('datetime'), at: dt(xs[i] || document.body), said: document.getElementById('say')?.textContent || '' }; });
    const r0 = await rowT();
    if (r0.i < 0 || r0.headAt !== r0.at) expect(false, at('the check’s two pieces of work and the header share one instant (' + JSON.stringify(r0) + ')'));
    else {
      await P.locator('.w-age .tm').nth(r0.i).click(); await P.waitForTimeout(250); const r1 = await rowT();
      await P.locator('.w-age .tm').nth(r0.i).click(); await P.waitForTimeout(250); const r2 = await rowT();
      expect(/GMT\+5:30/.test(r1.mine) && !/GMT/.test(r1.twin) && !/GMT/.test(r1.head) && r2.mine === r0.mine,
        at('a tap on a Work row’s time shows its exact time and back, and only there (' + JSON.stringify([r0, r1, r2].map(r => [r.mine, r.twin, r.head])) + ')'));
      expect(/GMT\+5:30/.test(r1.said), at('the exact time a tap shows is said to a screen reader (' + JSON.stringify(r1.said) + ')'));
    }
    await P.evaluate(() => { location.hash = '#review'; }); await P.waitForTimeout(400);
    // Back on the page after a while: "just now" doesn't stay just now until the next minute's redraw.
    const back = await P.evaluate(async () => {
      const real = Date.now; Date.now = () => real() + 12 * 60000;
      document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 200));
      const t = (document.querySelector('.meta .upd')?.textContent || '').trim(); Date.now = real; return t;
    });
    expect(/^Updated 1[23]m ago$/.test(back), at('coming back to the page brings its times up to date at once (' + back + ')'));
    // A sent answer's time in the reviewer's 12-hour clock, as everywhere else.
    const c = oneOf();
    if (c) {
      await openCard(P, c); await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      const fs = await P.evaluate(s => { const f = document.querySelector(s + ' .fold-s'), t = f && f.querySelector('time'); return { text: (f?.textContent || '').trim(), title: t ? t.getAttribute('title') : null }; }, sel(c));
      expect(/^Sent to Claude \d{1,2}:\d\d\s[AP]M$/.test(fs.text) && /GMT\+5:30/.test(fs.title || ''), at('a sent answer’s time follows the reviewer’s clock and says its exact moment (' + JSON.stringify(fs) + ')'));
    } else skipped.add('a one-pick card for the sent time');
    expect(!u0.old, at('fresh figures aren’t marked old (' + JSON.stringify(u0) + ')'));
    // Figures over a day old say so in the header, beside their time, in words and with the clock in amber.
    serve({ ...DATA, progress: { ...DATA.progress, updated: new Date(Date.now() - 3 * 864e5).toISOString() } });
    const Q = await open('', null, T);
    const o = await Q.evaluate(() => { const u = document.querySelector('.meta .upd'), i = u && u.querySelector('.i'); const probe = document.createElement('i'); probe.style.color = 'var(--warn-mark)'; document.body.appendChild(probe); const warn = getComputedStyle(probe).color; probe.remove();
      return { text: (u?.textContent || '').trim(), old: !!u?.hasAttribute('data-old'), amber: !!i && getComputedStyle(i).color === warn }; });
    expect(o.old && /^Not updated since /.test(o.text) && o.amber, at('figures over a day old are marked old in the header (' + JSON.stringify(o) + ')'));
    // On the narrowest phone, every time tapped open fits: inside the screen, and a Work row's title keeps most of its
    // line rather than breaking a word to a line beside a long exact time.
    serve(FIX);
    const S = await open('', { width: 320, height: 640 }, { ...T, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    for (const tab of ['review', 'work']) {
      if (tab !== 'review') { await S.evaluate(h => { location.hash = '#' + h; }, tab); await S.waitForTimeout(500); }
      await S.evaluate(() => document.querySelectorAll('#view-work details, #view-review details').forEach(d => { d.open = true; })); await S.waitForTimeout(150);
      const n = await S.evaluate(`(${shown})().length`);
      for (let i = 0; i < n; i++) { const b = S.locator('.tm >> visible=true').nth(i); if (!/GMT/.test(await b.textContent())) { await b.tap({ timeout: 3000 }); await S.waitForTimeout(120); } }     // the header's, open already, is left open
      const m = await S.evaluate(`(() => { const W = innerWidth, tms = (${shown})();
        return { n: tms.length, exact: tms.filter(b => /GMT\\+5:30/.test(b.textContent)).length, scroll: document.documentElement.scrollWidth, W,
          out: tms.filter(b => { const r = b.getBoundingClientRect(); return r.left < -0.5 || r.right > W + 0.5; }).map(b => b.textContent.trim()),
          crushed: [...document.querySelectorAll('.w-top')].filter(t => t.checkVisibility()).map(t => [t.querySelector('.w-title'), t.getBoundingClientRect().width])
            .filter(([x, w]) => x && x.getBoundingClientRect().width < 0.6 * w).map(([x, w]) => x.textContent.slice(0, 30) + ': ' + Math.round(x.getBoundingClientRect().width) + ' of ' + Math.round(w) + ' px') }; })()`);
      expect(m.n > 0 && m.exact === m.n && !m.out.length && m.scroll <= m.W && !m.crushed.length, at(tab + ' at 320 px: every time tapped open shows its exact time and fits (' + JSON.stringify(m) + ')'));
    }
  });
  // Decision text is never cut off. Every card's title, its options' captions and choices, Claude's words, the code it
  // points to, a folded card's title and answer, an earlier round's row and the viewer's title show
  // in full at any width, a long name from the code breaking to fit: no "…", no clamp, no sideways scroll, nothing past
  // the screen's edge. Each text's laid-out lines are measured against every box above it that would clip them (an
  // ellipsis or a clamp clips where the words run past their own box) and against the screen; a box that scrolls up and
  // down is reachable, so the walk stops there; words only for screen readers are left out.
  const cutIn = (p, roots) => p.evaluate(rs => {
    const out = [], hides = v => v !== 'visible', scrolls = v => v === 'auto' || v === 'scroll';
    for (const root of rs.flatMap(s => [...document.querySelectorAll(s)])) {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        const el = n.parentElement;
        if (!n.textContent.trim() || !el || el.closest('.vh, textarea, script, style') || getComputedStyle(el).visibility !== 'visible') continue;
        const r = document.createRange(); r.selectNodeContents(n);
        const lines = [...r.getClientRects()].filter(q => q.width > 0.5 && q.height > 0.5);
        if (!lines.length) continue;
        let how = '';
        for (let a = el; a && a !== document.documentElement && !how; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (s.display === 'inline' || s.display === 'contents') continue;      // overflow doesn't apply to them
          const b = a.getBoundingClientRect(), L = b.left + a.clientLeft, T = b.top + a.clientTop, R = L + a.clientWidth, B = T + a.clientHeight;
          if (hides(s.overflowX) && (lines.some(q => q.left < L - 1 || q.right > R + 1) || (a === el && a.scrollWidth > a.clientWidth + 1))) how = scrolls(s.overflowX) ? 'needs a sideways scroll' : 'cut at the side';
          else if (hides(s.overflowY) && !scrolls(s.overflowY) && (lines.some(q => q.top < T - 1 || q.bottom > B + 1) || (a === el && a.scrollHeight > a.clientHeight + 1))) how = 'cut at the foot';
          if (scrolls(s.overflowY) || s.position === 'fixed') break;
        }
        if (!how && lines.some(q => q.left < -1 || q.right > innerWidth + 1)) how = 'past the screen’s edge';
        if (how) out.push(el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '') + ' “' + n.textContent.trim().slice(0, 28) + '” ' + how);
      }
    }
    return [...new Set(out)];
  }, roots);
  await dbFlow('x-wrap', FRESH_SEED, async ({ open, serve, at }) => {
    // WORD is one unbroken run longer than a 320 px phone is wide at any of the page's sizes, as a file name can be.
    const WORD = 'CardListArrivalAnimationControllerSpringTransitionTiming', MORE = ' when the list is long, the window narrow and the words run on well past one line';
    let data; const d = scratchCopy();
    try {
      for (const h of DATA.history || []) {
        const f = join(d, 'rounds', h.id + '-answered.json'); if (!existsSync(f)) continue;
        const r = JSON.parse(readFileSync(f, 'utf8')); r.title = (r.title || h.id) + ', with a name long enough to need a second line on a phone';
        // Its rows too: each card's title and the labels it was answered with.
        for (const c of r.cards || []) if (typeof c.title === 'string') c.title += ' in ' + WORD;
        for (const a of Object.values(r.answers || {})) {
          if (a && a.card && typeof a.card.title === 'string') a.card.title += ' in ' + WORD;
          for (const x of (a && Array.isArray(a.picked) ? a.picked : [])) if (x && typeof x.label === 'string') x.label += ' in ' + WORD;
        }
        writeFileSync(f, JSON.stringify(r, null, 1));
      }
      data = rebuildIn(d, r => r.cards.forEach((c, i) => {
        c.title = c.title.replace(/[.?]$/, '') + MORE + (i ? '' : ' in ' + WORD);
        for (const [j, o] of (c.options || []).entries()) if (o.label) o.label += ', a caption long enough to need a second line' + (j ? '' : ' in ' + WORD);
        if (Array.isArray(c.choices)) c.choices = c.choices.map(x => (typeof x === 'string' ? x + MORE : { ...x, label: x.label + MORE }));
        if (c.code) c.code = [...c.code, { path: 'src/list/arrival/' + WORD + '/' + WORD + 'Spring.tsx', line: 120, label: 'Where the spring every new card rides in on is tuned' }];
      }));
    } catch (e) { return problems.push(at(String(e.message))); } finally { rmSync(d, { recursive: true, force: true }); }
    serve(data);
    const dc = data.cards, picked = new Map(), mine = dc.filter(c => pickable(c) && !c.approval);
    if (!mine.length) return skipped.add('a card to answer for whole folded rows');
    // One device answers every card (the first option, which carries the long name; two on a pick-any card) ...
    const A = await open('', { width: 1280, height: 900 });
    for (const c of mine) {
      const xs = c.choices.length ? c.choices : c.options, want = c.mode === 'many' ? xs.slice(0, 2) : xs.slice(0, 1);
      await openCard(A, c);
      for (const x of want) { await pickIn(A, c, x); await A.waitForTimeout(80); }
      picked.set(c.key, want.map(x => x.label || x.id));
    }
    await A.waitForTimeout(1500);
    const say = (where, cut) => expect(!cut.length, at(where + ': no words are cut off or run past the screen (' + cut.slice(0, 8).join('; ') + (cut.length > 8 ? '; and ' + (cut.length - 8) + ' more' : '') + ')'));
    // ... and others open on it, wide and on a narrow phone, where the answered cards start folded (no rail since round 10).
    for (const vp of [{ width: 1280, height: 900 }, { width: 320, height: 640 }]) {
      const P = await open('', vp), w = vp.width + ' px';
      await P.waitForFunction(n => document.querySelectorAll('#view-review > .dec[data-folded]').length >= n, picked.size, { timeout: 6000 }).catch(() => {});
      const rows = await P.evaluate(ks => ks.map(k => { const el = document.getElementById('item-' + k);
        return { k, folded: !!el && el.hasAttribute('data-folded'), t: el?.querySelector('.fold-t')?.textContent ?? '', a: el?.querySelector('.fold-a')?.textContent ?? '' }; }), [...picked.keys()]);
      const whole = rows.filter(r => { const c = dc.find(x => x.key === r.k); return !r.folded || r.t !== c.title || !picked.get(r.k).every(l => r.a.includes(l)); });
      expect(!whole.length, at(w + ': each answered card folds to its whole title and its whole answer' + (whole.length ? ' (' + JSON.stringify(whole.slice(0, 3)) + ')' : '')));
      say(w + ', folded', await cutIn(P, ['#view-review']));
      await P.screenshot({ path: join(out, 'x-wrap-' + vp.width + '.png') }).catch(() => {});
      if (vp.width >= 1100) continue;
      if (!await P.locator('#view-review .history details.round').count()) skipped.add('an earlier round for whole rows');
      else {
        await P.evaluate(() => document.querySelectorAll('#view-review .history details.round').forEach(x => { x.open = true; })); await P.waitForTimeout(150);
        const long = await P.evaluate(w => [...document.querySelectorAll('#view-review .history .r-t, #view-review .history .r-a')].some(e => e.textContent.includes(w)), WORD);
        expect(long, at(w + ': an earlier round’s rows carry the long word, so their wrapping is tested'));
        say(w + ', earlier rounds open', await cutIn(P, ['#view-review .history']));
      }
      // What goes lists each card's whole title.
      await P.click('#what', { timeout: 3000 }).catch(() => {}); await P.waitForTimeout(250);
      const goes = await P.evaluate(() => { const b = document.getElementById('whatgoes'); return b && !b.hidden && b.getClientRects().length ? [...b.querySelectorAll('li a')].map(a => a.textContent) : null; });
      expect(!!goes && mine.every(c => goes.includes(c.title)), at(w + ': What goes opens and lists each answered card’s whole title (' + JSON.stringify(goes && goes.slice(0, 3)) + ')'));
      if (goes) say(w + ', What goes', await cutIn(P, ['#whatgoes']));
      await P.keyboard.press('Escape'); await P.waitForTimeout(150);
      // A message at the foot of the page names a card's whole title too ("Another edit arrived on “…”"): it wraps.
      await P.evaluate(t => { const b = document.createElement('button'); b.type = 'button'; b.dataset.act = 'why'; b.title = t; document.getElementById('view-review').append(b); b.click(); b.remove(); }, 'Another edit arrived on “' + dc[0].title + '”.');
      await P.waitForTimeout(500);
      const msg = await P.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('on') ? t.textContent : ''; });
      expect(msg.includes(dc[0].title), at(w + ': a message names the card’s whole title (' + JSON.stringify(msg.slice(0, 60)) + ')'));
      say(w + ', a message', await cutIn(P, ['#toast']));
      await P.mouse.move(2, 2);
      // Each card opened, with its Details open: the title, the options' captions, the choices, Claude's words, the code.
      for (const c of dc) {
        await openCard(P, c);
        await P.evaluate(s => document.querySelectorAll(s + ' details').forEach(x => { x.open = true; }), sel(c)); await P.waitForTimeout(120);
        // Measured once the card has finished opening: 0.6's glide (180 ms) clips the card while its height moves, and
        // Details slide in (0.6, round 8).
        await P.waitForFunction(s => !document.querySelector('.dec[data-glide]') && !document.querySelector(s).getAnimations({ subtree: true }).some(a => a.playState === 'running'), sel(c), { timeout: 3000 }).catch(() => {});
        const caps = await P.evaluate(s => [...document.querySelectorAll(s + ' .tile')].map(t => [t.dataset.opt, t.querySelector('.cap .label')?.textContent ?? '']), sel(c));
        const short = caps.filter(([id, l]) => { const o = c.options.find(x => x.id === id); return o && o.label && l !== o.label; });
        expect(!short.length, at(w + `, card ${c.id}: each option's caption is its whole label` + (short.length ? ' (' + JSON.stringify(short) + ')' : '')));
        say(w + `, card ${c.id} open`, await cutIn(P, [sel(c)]));
      }
      await P.screenshot({ path: join(out, 'x-wrap-' + vp.width + '-open.png'), fullPage: true }).catch(() => {});
      // The viewer's title is the option's whole label.
      const mc = dc.find(c => c.options.some(o => o.type !== 'text')), mo = mc && mc.options.find(o => o.type !== 'text');
      if (!mo) { skipped.add('a picture or film for the viewer’s whole title'); continue; }
      await openCard(P, mc); await P.click(`${tileSel(mc, mo)} [data-act="open"]`); await P.waitForTimeout(400);
      const lt = await P.evaluate(() => document.querySelector('#viewer .lb-title b')?.textContent ?? '');
      expect(lt === mo.label, at(w + ': the viewer’s title is the option’s whole label (' + JSON.stringify(lt) + ')'));
      say(w + ', viewer', await cutIn(P, ['#viewer']));
      const under = await P.evaluate(() => { const c = document.getElementById('lb-close')?.getBoundingClientRect(), t = document.querySelector('#viewer .lb-title'); if (!c || !t) return 'no title or Close';
        const r = document.createRange(); r.selectNodeContents(t); return [...r.getClientRects()].some(q => q.width > 0.5 && q.right > c.left + 0.5 && q.bottom > c.top && q.top < c.bottom) ? 'runs under Close' : ''; });
      expect(!under, at(w + ': the viewer’s title wraps clear of Close (' + under + ')'));
      await P.keyboard.press('Escape'); await P.waitForTimeout(200);
    }
  });
  // A card asked again (the same id as in an earlier round) shows what was said each time, oldest first, the reviewer's
  // words exactly as typed; a card asked for the first time shows none. Nothing is picked from it.
  await dbFlow('v-carry', FRESH_SEED, async ({ open, at }) => {
    const back = cards.filter(c => (c.earlier || []).length), fresh = cards.filter(c => !(c.earlier || []).length);
    if (!back.length) { expect(false, at('the example asks a card again, and the page carries its history (' + JSON.stringify(cards.map(c => [c.id, c.earlier ?? null])) + ')')); return; }
    const P = await open();
    for (const c of back) {
      const got = await P.evaluate(s => [...document.querySelectorAll(s + ' .earlier li')].map(li => ({ text: li.textContent.replace(/\s+/g, ' ').trim(), q: li.querySelector('q, .said')?.innerHTML ?? null })), sel(c));
      expect(got.length === c.earlier.length && c.earlier.every((e, i) => got[i].text.includes(e.round) && got[i].text.includes(e.outcome) && (!e.note || got[i].text.includes('“' + e.note + '”'))),
        at(`card ${c.id}: what was said each time it was asked, oldest first (` + JSON.stringify(got) + ')'));
      const picked = await P.evaluate(s => document.querySelectorAll(s + ' [aria-checked="true"], ' + s + ' [aria-pressed="true"]').length, sel(c));
      expect(picked === 0, at(`card ${c.id}: nothing is picked from its history`));
    }
    const none = await P.evaluate(ss => ss.filter(s => document.querySelector(s + ' .earlier')).length, fresh.map(sel));
    expect(none === 0, at('a card asked for the first time shows no history'));
  });
  // New follows the reviewer across devices: what has been on screen is kept on the page (the db), not only on the
  // device. A first device's look counts on a second; a card Claude adds is New on both until it's on screen on one.
  await dbFlow('v-new', FRESH_SEED, async ({ open, serve, doc, at }) => {
    if (cards.length < 2) return skipped.add('two cards for New across devices');
    const marksNow = () => (doc('seen', 'marks') || {}).c || {};
    const A = await open(); await A.waitForTimeout(2500);
    const keptA = marksNow();
    expect(cards.every(c => c.key in keptA), at('a first visit keeps what it saw on the page, not only on the device (' + JSON.stringify(Object.keys(keptA)) + ')'));
    let data, id = 'later-added';
    while (cards.some(k => k.id === id)) id += '-x';
    try { data = rebuild(r => { r.cards.push({ id, kind: 'look', mode: 'none', title: 'A card added later', textOnly: 'Only a note' }); }); }
    catch (e) { return problems.push(at(String(e.message))); }
    serve(data);
    const added = data.cards.find(k => k.id === id), isNew = (p, c) => p.evaluate(s => { const m = document.querySelector(s + ' h2.title .new'); return !!m && !m.hidden; }, sel(c));
    const B = await open(); await B.waitForTimeout(2500);
    const oldNewOnB = await B.evaluate(s => [...document.querySelectorAll('#view-review > .dec h2.title .new')].filter(m => !m.hidden && !m.closest(s)).length, sel(added));
    expect(oldNewOnB === 0 && await isNew(B, added), at('on a second device the cards seen on the first aren’t New, and the card added since is (' + JSON.stringify({ oldNewOnB, added: await isNew(B, added) }) + ')'));
    await B.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'start' }), sel(added)); await B.waitForTimeout(2500);
    expect(added.key in marksNow(), at('the added card, once on screen on the second device, is kept as seen on the page'));
    await A.reload(); await A.waitForTimeout(2500);
    expect(!(await isNew(A, added)), at('back on the first device, the card seen on the second isn’t New'));
    // A device that can't keep anything of its own follows the page's marks too.
    const C = await open('bare=1'); await C.waitForTimeout(2500);
    const onC = await C.evaluate(() => [...document.querySelectorAll('#view-review > .dec h2.title .new')].filter(m => !m.hidden).length);
    expect(onC === 0, at('a device that keeps nothing of its own shows nothing as New that another device has seen (' + onC + ')'));
  });
  // The section tabs stay in reach: scrolled down a long page, on a phone and on a desktop, they stay at the top over a
  // band of the page's own colour (a hairline and soft shadow fading in once they stick, none under Reduce Motion), each
  // tab is there to tap, and anything the page or the keyboard scrolls to stops below them (a link in What goes too, since
  // round 10 took the rail away).
  await dbFlow('x-sticky', FRESH_SEED, async ({ open, serve, doc, at }) => {
    for (const [dev, vp] of [['phone', null], ['desktop', { width: 1280, height: 900 }]]) {
      const P = await open('', vp), say = w => at(dev + ': ' + w);
      const band = () => P.evaluate(() => {
        const n = document.querySelector('.nav'), r = n.getBoundingClientRect(), b = getComputedStyle(n, '::before'), y = r.top + r.height / 2;
        const tabs = [...document.querySelectorAll('.tabs a')].map(a => { const q = a.getBoundingClientRect(), h = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!h && a.contains(h); });
        const edge = document.elementFromPoint(innerWidth - 4, y);
        return { top: +r.top.toFixed(1), bottom: r.bottom, tabs, edge: !!edge && !!edge.closest('.nav'), shade: +b.opacity, fade: b.transitionDuration };
      });
      await P.evaluate(() => scrollTo(0, 0)); await P.waitForTimeout(400);
      const top = await band();
      const room = await P.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      if (room < 600) { skipped.add('a page long enough to scroll past the tabs (' + dev + ')'); continue; }
      await P.evaluate(() => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.6)); await P.waitForTimeout(500);
      const mid = await band();
      expect(mid.top >= 0 && mid.top <= 1 && mid.tabs.length === 2 && mid.tabs.every(Boolean), say('scrolled down, the tabs stay at the top and each one is there to tap (' + JSON.stringify(mid) + ')'));
      expect(mid.edge && mid.shade === 1 && top.shade === 0, say('once they stick, the tabs sit on a band of the page across the screen with its shadow, and not before (' + JSON.stringify({ top: top.shade, mid: mid.shade, edge: mid.edge }) + ')'));
      // A tab tapped while scrolled down opens its section.
      const wk = await P.evaluate(() => { const r = document.querySelector('.tabs a[href="#work"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      await P.mouse.click(wk[0], wk[1]); await P.waitForTimeout(300);
      expect(await P.evaluate(() => document.body.dataset.view) === 'work', say('a tab tapped from far down the page opens its section'));
      await P.locator('.tabs a[href="#review"]').click().catch(() => {}); await P.waitForTimeout(400);
      // What the page or the keyboard scrolls to stops below the tabs, not under them.
      await P.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await P.waitForTimeout(300);
      const first = cards[0];
      await P.evaluate(s => document.querySelector(s + ' .dec-body h2.title').focus(), sel(first)); await P.waitForTimeout(600);
      const f = await P.evaluate(s => ({ h: document.querySelector(s + ' .dec-body h2.title').getBoundingClientRect().top, nav: document.querySelector('.nav').getBoundingClientRect().bottom }), sel(first));
      expect(f.h >= f.nav - 1, say('a heading the keyboard goes to stops below the tabs (' + JSON.stringify(f) + ')'));
      // The rail's jump (round 10 took the rail away) is a link in What goes now: its card starts below the tabs too.
      const one = vp && cards.find(c => c.mode === 'one' && pickable(c) && optsOf(c).length >= 2);
      if (vp && !one) skipped.add('a one-pick card for a jump from What goes below the tabs');
      else if (vp) {
        await openCard(P, one); await pickIn(P, one, firstOf(one)); await P.waitForTimeout(1500);
        await P.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await P.waitForTimeout(300);
        if (!(await P.locator('#whatgoes').isVisible().catch(() => false))) { await P.click('#what').catch(() => {}); await P.waitForTimeout(200); }
        await P.click(`#whatgoes a[data-key="${one.key}"]`).catch(() => {});
        for (let i = 0, y = -1; i < 25; i++) { await P.waitForTimeout(150); const now = await P.evaluate(() => scrollY); if (now === y) break; y = now; }      // a smooth scroll ends
        const g = await P.evaluate(s => ({ card: document.querySelector(s).getBoundingClientRect().top, nav: document.querySelector('.nav').getBoundingClientRect().bottom, h: innerHeight }), sel(one));
        expect(g.card >= g.nav - 1 && g.card < g.h / 2, say('a card a link in What goes goes to starts below the tabs (' + JSON.stringify(g) + ')'));
        // Taken back, so the checks after this one start, as before, with nothing ready to send.
        await openCard(P, one); await pickIn(P, one, firstOf(one)); await P.waitForTimeout(1500);
      }
      await P.emulateMedia({ reducedMotion: 'reduce' }); await P.waitForTimeout(100);
      const still = await band();
      expect(/^0s(, 0s)*$/.test(still.fade), say('with Reduce Motion the band shows at once, no fade (' + still.fade + ')'));
      // Forced colours drop the band's shadow and hairline (box-shadow): the stuck band keeps a line of its own.
      await P.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' });
      await P.evaluate(() => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.6)); await P.waitForTimeout(400);
      const fc = await P.evaluate(() => { const n = document.querySelector('.nav'), b = getComputedStyle(n, '::before'); return { stuck: n.hasAttribute('data-stuck'), width: b.borderBottomWidth, style: b.borderBottomStyle, shadow: b.boxShadow }; });
      expect(fc.stuck && parseFloat(fc.width) >= 1 && fc.style !== 'none', say('in forced colours the stuck tabs keep a line between them and the page (' + JSON.stringify(fc) + ')'));
      await P.emulateMedia({ forcedColors: 'none' });
    }
    // On a short screen (a phone on its side, a window zoomed to 400%) the tabs and Send's bar together would cover much
    // of it: scrolled down on Review with Send showing, what stays over the page covers at most a third of the screen,
    // and a card the page goes to isn't pushed down by room kept for tabs that have scrolled away.
    for (const [w, h, touch] of [[320, 225, false], [568, 320, true], [844, 390, true], [932, 430, true]]) {
      const S = touch ? await open() : await open('', { width: w, height: h }), what = w + '×' + h + (touch ? ' touch' : '');
      if (touch) { await S.setViewportSize({ width: w, height: h }); await S.waitForTimeout(400); }
      await S.evaluate(() => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.6)); await S.waitForTimeout(500);
      const c = await S.evaluate(() => {
        const n = document.querySelector('.nav').getBoundingClientRect(), b = document.getElementById('sendbar'), shown = !b.hidden && b.getClientRects().length > 0;
        const top = n.top <= 1 && n.bottom > 0 ? n.bottom : 0, bottom = shown ? innerHeight - b.querySelector('.inner').getBoundingClientRect().top : 0;
        return { tabs: Math.round(top), send: Math.round(bottom), shown, covered: Math.round((top + bottom) / innerHeight * 100) };
      });
      expect(c.shown && c.covered <= 33, at(what + ': scrolled down on Review with Send showing, the tabs and Send’s bar cover at most a third of the screen (' + JSON.stringify(c) + ')'));
      await S.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await S.waitForTimeout(300);
      const f = await S.evaluate(s => { const el = document.querySelector(s); el.scrollIntoView({ block: 'start' }); const n = document.querySelector('.nav').getBoundingClientRect(); return { card: Math.round(el.getBoundingClientRect().top), tabs: n.top <= 1 && n.bottom > 0 ? Math.round(n.bottom) : 0 }; }, sel(cards[0]));
      expect(f.card >= f.tabs - 1 && f.card <= f.tabs + 24, at(what + ': a card the page goes to stops just below what covers the top (' + JSON.stringify(f) + ')'));
    }
    // Like the part under Send's bar, the part under the tabs isn't in sight: a card added since this device looked, with
    // 45% of what can be in sight under the tabs, isn't seen yet; clear of them, it is.
    if (cards.length < 3) return skipped.add('three cards for a card under the tabs');
    const A = await open(); await A.waitForTimeout(2500);
    let data, id = 'under-tabs';
    while (cards.some(k => k.id === id)) id += '-x';
    try { data = rebuild(r => { r.cards.splice(2, 0, { id, kind: 'look', mode: 'none', title: 'A card added later', textOnly: 'Only a note' }); }); }
    catch (e) { return problems.push(at(String(e.message))); }
    serve(data);
    const added = data.cards.find(k => k.id === id);
    await A.evaluate(() => scrollTo(0, 0)); await A.reload(); await A.waitForTimeout(2500);
    const seenNow = () => A.evaluate(k => { const key = Object.keys(localStorage).find(x => x.startsWith('supersteward.seen.')), r = key && JSON.parse(localStorage.getItem(key)); return !!r && !!r.c && k in r.c; }, added.key);
    if (await seenNow()) return skipped.add('a card added below the first screen, for a card under the tabs');
    const hid = await A.locator(sel(added)).evaluate(el => {
      const b = document.getElementById('sendbar'), bt = b && !b.hidden && b.getClientRects().length ? Math.min(innerHeight, b.getBoundingClientRect().top) : innerHeight;
      const nb = () => Math.max(0, document.querySelector('.nav').getBoundingClientRect().bottom);
      const place = () => { const r = el.getBoundingClientRect(), d = Math.min(r.height, bt - nb()); scrollTo(0, scrollY + r.top - (nb() - 0.45 * d)); return d; };
      place(); const d = place(), q = el.getBoundingClientRect(), n = nb();
      return { shown: Math.round((Math.min(q.bottom, innerHeight) - Math.max(q.top, 0)) / Math.min(q.height, innerHeight) * 100), clear: Math.round((Math.min(q.bottom, bt) - Math.max(q.top, n)) / d * 100), tabs: Math.round(n) };
    });
    await A.waitForTimeout(1500);
    expect(hid.tabs > 0 && hid.shown >= 61 && hid.clear < 59, at('a card can be placed ' + hid.shown + '% on screen with ' + hid.clear + '% of it clear of the tabs (' + hid.tabs + ' px)'));
    expect(!(await seenNow()) && !(added.key in ((doc('seen', 'marks') || {}).c || {})), at('a card ' + hid.shown + '% on screen but only ' + hid.clear + '% of it clear of the tabs at the top isn’t seen yet'));
    await A.evaluate(s => { const el = document.querySelector(s); scrollTo(0, scrollY + el.getBoundingClientRect().top - document.querySelector('.nav').getBoundingClientRect().bottom - 8); }, sel(added)); await A.waitForTimeout(1500);
    expect(await seenNow(), at('clear of the tabs, the card is seen'));
  });
  // The tabs stay whole and reachable on narrow phones: on one line, nothing cut off, overlapping or off the screen;
  // where they can't all fit, the row scrolls sideways (no scrollbar) and the tab shown is scrolled into view.
  await dbFlow('x-tabs-narrow', FRESH_SEED, async ({ open, at }) => {
    const P = await open();
    for (const w of [390, 375, 360, 340, 320, 300]) {
      for (const big of [false, true]) {
        await P.setViewportSize({ width: w, height: 760 }); await P.goto(P.url().replace(/#.*$/, '') + '#review'); await P.waitForTimeout(300);
        if (big) await P.evaluate(() => { document.getElementById('n-review').textContent = '128'; document.getElementById('n-work').textContent = '24'; });
        for (const view of ['work', 'review']) {      // Work: the last tab, since Insights went (round 4)
          if (big) await P.evaluate(v => { location.hash = v; document.getElementById('n-review').textContent = '128'; document.getElementById('n-work').textContent = '24'; }, view);
          else await P.evaluate(v => { location.hash = v; }, view);
          await P.waitForTimeout(450);
          const t = await P.evaluate(() => {
            const row = document.querySelector('.tabs'), R = row.getBoundingClientRect(), cs = getComputedStyle(row), as = [...row.querySelectorAll('a')];
            const rs = as.map(a => a.getBoundingClientRect()), cur = row.querySelector('a[aria-current="page"]').getBoundingClientRect();
            return { side: document.documentElement.scrollWidth > innerWidth + 1, oneLine: rs.every(r => Math.abs(r.top - rs[0].top) < 1),
              overlap: rs.some((r, i) => i && r.left < rs[i - 1].right - 0.5), cut: as.filter(a => a.scrollWidth > a.clientWidth + 1).map(a => a.textContent.trim()),
              inScreen: R.left >= -0.5 && R.right <= innerWidth + 0.5, scroller: /auto|scroll/.test(cs.overflowX) && row.scrollWidth > row.clientWidth + 1,
              allIn: rs.every(r => r.left >= R.left - 0.5 && r.right <= R.right + 0.5), curIn: cur.left >= R.left - 0.5 && cur.right <= R.right + 0.5,
              bar: cs.scrollbarWidth, extra: row.offsetHeight - row.clientHeight, cur: document.body.dataset.view };
          });
          const what = w + ' px' + (big ? ', large counts' : '') + ', on ' + view;
          expect(!t.side && t.oneLine && !t.overlap && !t.cut.length && t.inScreen, at(what + ': the tabs are on one line, whole, apart and on the screen (' + JSON.stringify(t) + ')'));
          expect(t.allIn || (t.scroller && t.curIn && t.extra <= 0), at(what + ': every tab is in view, or the row scrolls sideways without a scrollbar and the tab shown is in view (' + JSON.stringify(t) + ')'));
        }
      }
    }
    // A count that changes while a tab is shown (an answer, a refresh) moves the tabs inside a row that keeps its size:
    // the pill stays on the tab shown, and that tab stays in view.
    const counts = (r, k) => P.evaluate(([r, k]) => { document.getElementById('n-review').textContent = r; document.getElementById('n-work').textContent = k; }, [r, k]);
    for (const [w, view, from, to] of [[390, 'review', ['10', '24'], ['9', '24']], [390, 'work', ['9', '24'], ['10', '24']], [390, 'work', ['9', '24'], ['10', '124']],
      [360, 'work', ['9', '24'], ['128', '24']], [360, 'work', ['128', '124'], ['9', '2']]]) {
      await P.setViewportSize({ width: w, height: 760 }); await P.goto(P.url().replace(/#.*$/, '') + '#' + view); await P.waitForTimeout(300);
      await counts(...from); await P.waitForTimeout(450);
      await counts(...to); await P.waitForTimeout(450);
      const t = await P.evaluate(() => {
        const row = document.querySelector('.tabs'), R = row.getBoundingClientRect(), L = R.left + row.clientLeft, E = L + row.clientWidth;
        const cur = row.querySelector('a[aria-current="page"]').getBoundingClientRect(), pl = row.querySelector('.pill').getBoundingClientRect();
        return { pill: [Math.round(pl.left), Math.round(pl.right)], tab: [Math.round(cur.left), Math.round(cur.right)], row: [Math.round(L), Math.round(E)],
          on: Math.abs(pl.left - cur.left) <= 1 && Math.abs(pl.right - cur.right) <= 1, curIn: cur.left >= L - 0.5 && cur.right <= E + 0.5 };
      });
      expect(t.on && t.curIn, at(w + ' px, on ' + view + ', counts ' + from.join('/') + ' to ' + to.join('/') + ': the pill stays on the tab shown and that tab stays in view (' + JSON.stringify(t) + ')'));
    }
    // Keyboard focus on a tab partly out of the row brings it into view, its focus ring whole.
    for (const [w, r, k] of [[390, '12', '24'], [360, '12', '24'], [300, '128', '24']]) {
      await P.setViewportSize({ width: w, height: 760 }); await P.goto(P.url().replace(/#.*$/, '') + '#review'); await P.waitForTimeout(300);
      await counts(r, k); await P.waitForTimeout(450);
      await P.evaluate(() => { const row = document.querySelector('.tabs'); row.scrollLeft = 0; row.querySelector('a').focus(); }); await P.waitForTimeout(200);
      // Along the row and back: to the last tab and back to the first (two tabs since Insights went, round 4).
      const nTabs = await P.evaluate(() => document.querySelectorAll('.tabs a').length);
      for (const key of [...Array(nTabs - 1).fill('Tab'), ...Array(nTabs - 1).fill('Shift+Tab')]) {
        await P.keyboard.press(key); await P.waitForTimeout(450);
        const f = await P.evaluate(() => {
          const a = document.activeElement, row = document.querySelector('.tabs'); if (!row.contains(a)) return { away: a.tagName + '.' + a.className };
          const cs = getComputedStyle(a), e = cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
          const q = a.getBoundingClientRect(), R = row.getBoundingClientRect(), L = R.left + row.clientLeft, E = L + row.clientWidth;
          return { tab: a.textContent.trim(), ring: e, left: Math.round(q.left - e - L), right: Math.round(E - q.right - e), inside: q.left - e >= L - 0.5 && q.right + e <= E + 0.5 };
        });
        expect(f.ring >= 4 && f.inside, at(w + ' px, counts ' + r + '/' + k + ', ' + key + ': the tab with keyboard focus is in the row with its whole focus ring (' + JSON.stringify(f) + ')'));
      }
    }
  });
  // Skip to Send: the first stop for the keyboard on Review, shown when it has focus; it takes focus to Send without
  // changing the address. Where Send isn't showing (Work), it isn't a stop.
  await dbFlow('x-skip', FRESH_SEED, async ({ open, at }) => {
    for (const [dev, vp] of [['phone', null], ['desktop', { width: 1280, height: 900 }]]) {
      const P = await open('', vp), say = w => at(dev + ': ' + w);
      const look = () => P.evaluate(() => { const a = document.activeElement, r = a.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { tag: a.tagName, id: a.id, text: (a.textContent || '').trim(), w: Math.round(r.width), on: r.top >= 0 && r.bottom <= innerHeight && r.width > 20 && !!h && a.contains(h), solid: +getComputedStyle(a).opacity === 1, hash: location.hash }; });
      const skip = await P.evaluate(() => { const a = [...document.querySelectorAll('a')].find(x => /^Skip to Send$/.test(x.textContent.trim())); if (!a) return null; const r = a.getBoundingClientRect(); return { w: r.width, h: r.height }; });
      expect(!!skip && skip.w <= 1 && skip.h <= 1, say('a Skip to Send link is there and out of sight until it has focus (' + JSON.stringify(skip) + ')'));
      await P.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); }); await P.keyboard.press('Tab'); await P.waitForTimeout(150);
      const a = await look();
      expect(a.tag === 'A' && a.text === 'Skip to Send' && a.on && a.solid, say('the first Tab on Review reaches Skip to Send, shown on top of the page (' + JSON.stringify(a) + ')'));
      await P.keyboard.press('Enter'); await P.waitForTimeout(300);
      const b = await look();
      expect(b.id === 'send' && b.on && b.hash === '#review', say('Skip to Send puts focus on Send, in view, and leaves the address alone (' + JSON.stringify(b) + ')'));
      await P.evaluate(() => { location.hash = 'work'; }); await P.waitForTimeout(300);
      await P.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); }); await P.keyboard.press('Tab'); await P.waitForTimeout(150);
      const c = await look();
      expect(c.text !== 'Skip to Send', say('on Work, where Send isn’t showing, Skip to Send isn’t a stop (' + JSON.stringify(c) + ')'));
    }
  });
  // Every control has a name, an icon-only one a tooltip too, and keyboard focus draws a ring at least 2 px wide that
  // stands 3:1 against the page, in Light and in Dark, on every stop from the top of Review to its end.
  await dbFlow('x-focus', FRESH_SEED, async ({ open, at }) => {
    const P = await open('', { width: 1280, height: 900 });
    for (const scheme of ['light', 'dark']) {
      await P.emulateMedia({ colorScheme: scheme }); await P.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); }); await P.waitForTimeout(150);
      const seen = new Set(), bad = [], unnamed = [], tipless = [];
      for (let i = 0; i < 160; i++) {
        await P.keyboard.press('Tab');
        const look = () => P.evaluate(() => {
          const a = document.activeElement; if (!a || a === document.body) return null;
          const rgb = v => { const i = document.createElement('i'); i.style.color = v; document.body.appendChild(i); const c = getComputedStyle(i).color; i.remove(); return c.match(/[\d.]+/g).map(Number); };
          const lum = ([r, g, b]) => [r, g, b].map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
          // A note's field rings its box (box-shadow on .field), not the textarea itself: read the ring where it's drawn.
          const box = a.matches('.field > textarea') ? a.closest('.field') : null, bs = box && getComputedStyle(box).boxShadow;
          const rings = bs && bs !== 'none' ? [...bs.matchAll(/rgba?\([^)]*\)[^,]*?(\d+(?:\.\d+)?)px(?=\s*(?:,|$))/g)] : [];
          const last = rings[rings.length - 1], boxRing = !!last && parseFloat(last[1]) >= 4;
          const cs = getComputedStyle(a), bg = rgb('var(--page)'), oc = (boxRing ? last[0] : cs.outlineColor).match(/[\d.]+/g).map(Number);
          const L = [lum(oc), lum(bg)].sort((x, y) => y - x), ratio = (L[0] + 0.05) / (L[1] + 0.05);
          const vis = [...a.childNodes].map(n => n.nodeType === 3 ? n.textContent : n.nodeType === 1 && !n.classList.contains('vh') && n.getAttribute('aria-hidden') !== 'true' && n.tagName !== 'svg' ? n.textContent : '').join('').trim();
          const lb = a.getAttribute('aria-labelledby'), name = (a.getAttribute('aria-label') || (lb ? lb.split(' ').map(id => document.getElementById(id)?.textContent || '').join(' ') : '') || a.textContent || a.getAttribute('title') || a.getAttribute('alt') || (a.labels && a.labels[0]?.textContent) || a.getAttribute('placeholder') || '').trim();
          const id = a.tagName.toLowerCase() + (a.dataset.act ? '[' + a.dataset.act + ']' : '') + (a.className && typeof a.className === 'string' ? '.' + a.className.split(' ')[0] : '') + (a.id ? '#' + a.id : '');
          const at = a.getBoundingClientRect();
          return { id, key: id + '@' + Math.round(at.top + scrollY) + ',' + Math.round(at.left), ring: boxRing || cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2, ratio: +ratio.toFixed(2), name: !!name, iconOnly: !vis && a.tagName !== 'TEXTAREA' && a.tagName !== 'INPUT', tip: !!a.getAttribute('title') };
        });
        let r = await look();
        if (r && (!r.ring || r.ratio < 3)) { await P.waitForTimeout(300); r = await look(); }      // a ring that fades in
        if (!r) continue;
        if (seen.has(r.key)) break;
        seen.add(r.key);
        if (!r.ring || r.ratio < 3) bad.push(r.id + (r.ring ? ' ' + r.ratio : ' no ring'));
        if (!r.name) unnamed.push(r.id);
        if (r.name && r.iconOnly && !r.tip) tipless.push(r.id);
      }
      expect(seen.size > 10, at(scheme + ': Tab reaches the page’s controls (' + seen.size + ')'));
      expect(!bad.length, at(scheme + ': every focus stop draws a ring 2 px or wider at 3:1 against the page (' + [...new Set(bad)].join(', ') + ')'));
      expect(!unnamed.length, at(scheme + ': every control has a name (' + [...new Set(unnamed)].join(', ') + ')'));
      expect(!tipless.length, at(scheme + ': an icon-only control shows its name on hover too (' + [...new Set(tipless)].join(', ') + ')'));
    }
    await P.emulateMedia({ colorScheme: 'light' });
    // The viewer's icon-only buttons (close, previous, next, play, frame steps) name themselves on hover as well.
    const mc = cards.find(c => c.options.some(o => o.type !== 'text'));
    if (mc) {
      await P.evaluate(() => document.activeElement?.blur());
      await openCard(P, mc); await P.click(`${tileSel(mc, mc.options.find(o => o.type !== 'text'))} [data-act="open"]`); await P.waitForTimeout(300);
      const vt = await P.evaluate(() => [...document.querySelectorAll('#viewer button[aria-label]')].filter(b => b.getAttribute('title') !== b.getAttribute('aria-label')).map(b => b.getAttribute('aria-label')));
      expect(!vt.length, at('the viewer’s icon-only buttons show their names on hover (' + vt.join(', ') + ')'));
    } else skipped.add('a picture to open for the viewer’s button names');
  });
  // A chosen answer says so without colour: a tick and the word Selected on its row, nothing on the others. Screen
  // readers hear where an option sits (Option 2 of 4) and how many to pick (Pick one, Pick any).
  await dbFlow('x-selected', FRESH_SEED, async ({ open, at }) => {
    if (!choiceCard) return skipped.add('a card with choices for Selected');
    const P = await open(); await openCard(P, choiceCard);
    const ch = choiceCard.choices[choiceCard.choices.length - 1];
    await P.click(`${sel(choiceCard)} [data-act="choose"][data-choice="${ch.id}"]`); await P.waitForTimeout(300);
    await P.locator(`${sel(choiceCard)} .choices`).screenshot({ path: join(out, 'x-selected.png') });
    const rows = await P.evaluate(s => [...document.querySelectorAll(s + ' [data-act="choose"]')].map(b => {
      const w = b.querySelector('.sel-w'), r = w && w.getBoundingClientRect();
      return { on: b.getAttribute('aria-checked'), shown: !!r && r.width > 0 && getComputedStyle(w).visibility !== 'hidden' && +getComputedStyle(w).opacity > 0, word: w ? w.textContent.trim() : '', tick: !!(w && w.querySelector('svg')), name: b.textContent.includes('Selected') && w && w.getAttribute('aria-hidden') !== 'true' };
    }), sel(choiceCard));
    expect(rows.length && rows.every(r => (r.on === 'true') === r.shown) && rows.filter(r => r.shown).every(r => r.word === 'Selected' && r.tick) && !rows.some(r => r.name),
      at('the chosen row alone shows a tick and Selected, kept out of its name (' + JSON.stringify(rows) + ')'));
    const sets = await P.evaluate(() => [...document.querySelectorAll('#view-review :is([role="radiogroup"],[role="group"]):has(> [role="radio"], > [role="checkbox"], > .tile [role="radio"], > .tile [role="checkbox"])')].map(g => {
      const bs = [...g.querySelectorAll('[role="radio"],[role="checkbox"]')], d = (g.getAttribute('aria-describedby') || '').split(' ').map(id => document.getElementById(id)?.textContent.trim() || '').join(' ').trim();
      return { kind: g.getAttribute('role'), how: d, pos: bs.map(b => b.getAttribute('aria-posinset') + '/' + b.getAttribute('aria-setsize')).join(), want: bs.map((b, i) => (i + 1) + '/' + bs.length).join() };
    }));
    expect(sets.length && sets.every(g => g.pos === g.want), at('each option says where it sits: Option 2 of 4 (' + JSON.stringify(sets.map(g => g.pos)) + ')'));
    expect(sets.length && sets.every(g => g.how === (g.kind === 'radiogroup' ? 'Pick one' : 'Pick any')), at('each group says how many to pick (' + JSON.stringify(sets.map(g => g.kind + ':' + g.how)) + ')'));
  });
  // A disclosure that repeats (a card's Details, a piece of work's Worked 41m and its files changed) says whose it is:
  // a screen reader's list of controls reads "Details for <title>", never ten "Details" in a row. On every tab, each
  // summary's name is its own, and a card's or a piece of work's names the card or the work. The name is the one the
  // browser gives a screen reader (its accessibility tree), so a label or hidden text is heard as it would be. A card
  // and a piece of work that share another's title are added, so two of the same title still differ.
  const twinCard = DATA.cards.find(c => c.code), twinWork = WORK.find(x => num(x.minutes) && x.git && x.git.changes);
  // A third card of the same title with no code has no Details, and of five finished pieces of one title, the two a
  // month old fold to a row with none: the place counts only what has a Details and is drawn open.
  const oldTwins = [1, 2, 3, 30, 31].map((n, i) => ({ id: 'old-twin-' + i, title: 'A finished piece of one title', status: 'done', minutes: 5, ended: new Date(Date.now() - n * 864e5).toISOString(), updated: new Date(Date.now() - n * 864e5).toISOString() }));
  const twins = { ...DATA, cards: twinCard ? [...DATA.cards, { ...twinCard, key: twinCard.key + '-twin', id: twinCard.id + '-twin' }, { ...twinCard, key: twinCard.key + '-bare', id: twinCard.id + '-bare', code: undefined }] : DATA.cards,
    progress: { ...PROGRESS, work: [...(PROGRESS.work || []), ...(twinWork ? [{ ...twinWork, id: twinWork.id + '-twin' }] : []), ...oldTwins] } };
  await dbFlow('x-details', FRESH_SEED, async ({ open, at }) => {
    if (!twinCard || !twinWork) skipped.add('a card with code links and a piece of work with time and files, to repeat their titles');
    if (!AX) return chromiumOnly.add('x-details (names from the accessibility tree)');
    const P = await open('', { width: 1280, height: 900 }), cdp = await P.context().newCDPSession(P);
    let total = 0;
    for (const t of ['review', 'work']) {
      await P.evaluate(h => { location.hash = h; }, '#' + t); await P.waitForTimeout(400);
      await P.evaluate(() => document.querySelectorAll('details.more').forEach(d => { d.open = true; })); await P.waitForTimeout(150);
      const got = await P.evaluate(t => {
        const plain = el => el ? [...el.childNodes].map(n => n.nodeType === 3 ? n.textContent : n.nodeType === 1 && !n.matches('.new, .vh, svg') ? plain(n) : '').join('').replace(/\s+/g, ' ').trim() : '';
        return [...document.querySelectorAll('#view-' + t + ' details > summary')].map(s => {
          const owner = s.closest('li.w')?.querySelector('.w-title') || s.closest('article')?.querySelector('h2.title [id^="t-"]');
          return { kind: s.parentElement.className.split(' ')[0], title: plain(owner) };
        });
      }, t);
      // The same summaries, in the same order, as the browser's accessibility tree names them.
      const { root } = await cdp.send('DOM.getDocument', { depth: 0 }), { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '#view-' + t + ' details > summary' });
      for (const [i, nodeId] of nodeIds.entries()) {
        const ax = (await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })).nodes[0] || {};
        if (got[i]) Object.assign(got[i], { heard: !ax.ignored, name: String(ax.name?.value || '').replace(/\s+/g, ' ').trim() });
      }
      const said = got.filter(g => g.heard);
      expect(nodeIds.length === got.length, at(t + ': the accessibility tree has every summary (' + nodeIds.length + ' of ' + got.length + ')'));
      total += said.length;
      const seen = new Map(); said.forEach(g => seen.set(g.name, (seen.get(g.name) || 0) + 1));
      const twice = [...seen].filter(([, n]) => n > 1).map(([k, n]) => k + ' ×' + n);
      expect(!twice.length, at(t + ': every disclosure has a name of its own, two of the same title too (' + twice.join('; ') + ')'));
      const nameless = said.filter(g => g.title && !g.name.includes(g.title)).map(g => g.kind + ': ' + g.name);
      expect(!nameless.length, at(t + ': a card’s or a piece of work’s disclosure names its title (' + nameless.slice(0, 6).join('; ') + (nameless.length > 6 ? '; …' : '') + ')'));
      expect(said.filter(g => g.title === (t === 'review' ? twinCard : twinWork)?.title).length >= 2, at(t + ': the title that repeats is on the page twice (' + said.map(g => g.name).join('; ') + ')'));
      // "(n of m)" counts only what is there to tell apart: cards with a Details, rows drawn.
      const places = said.map(g => / \((\d+) of (\d+)\)$/.exec(g.name)).filter(Boolean), ofTitle = new Map();
      said.forEach(g => { const m = / \((\d+) of (\d+)\)$/.exec(g.name); if (m) { const k = g.name.slice(0, m.index); ofTitle.set(k, [...(ofTitle.get(k) || []), [+m[1], +m[2]]]); } });
      const off = [...ofTitle].filter(([, xs]) => xs.some(([, m]) => m !== xs.length) || xs.map(([n]) => n).sort((a, b) => a - b).some((n, i) => n !== i + 1)).map(([k, xs]) => k + ' ' + JSON.stringify(xs));
      expect(places.length >= 2 && !off.length, at(t + ': each "(n of m)" counts the disclosures of that title on the tab, 1 to m (' + off.join('; ') + ')'));
    }
    expect(total > 3, at('the example has disclosures to name (' + total + ')'));
  }, twins);
  // Live Work changes are said once to screen readers (the page's status line), while Work is on screen, in one message
  // for changes that come together: what they add up to, each piece once: one new to Claude's record, one Done, one
  // Updated (as its mark counts it, git aside). Three names of each, then "and N more"; a long name is cut. Tokens,
  // minutes or git alone, a record that changes no work, another round's record, the record the page starts from and
  // changes while another tab is on screen say nothing.
  {
    const live = WORK.filter(x => x.status !== 'done' && x.status !== 'dropped');
    const seq0 = PROGRESS.seq || 0, rec = (n, work) => ({ ...PROGRESS, updated: new Date(Date.now() + n * 1000).toISOString(), seq: seq0 + n * 10, work });
    const startWork = (PROGRESS.work || []).map(x => (live[0] && x.id === live[0].id ? { ...x, note: (x.note || '') + ' (changed before the page opened)' } : x));
    await dbFlow('x-live-work', { ...FRESH_SEED, progress: { now: rec(1, startWork) } }, async ({ open, at }) => {
      if (live.length < 3) return skipped.add('three unfinished pieces of work for the live announcements');
      const [fin, upd, quiet] = live, fresh = { id: 'arrived-live', title: 'Arrived while you were here', status: 'working', updated: new Date().toISOString() };
      const P = await open(); await P.evaluate(() => { location.hash = '#work'; }); await P.reload(); await P.waitForTimeout(1500);
      const atStart = ((await P.locator('#say').textContent()) || '').trim();
      expect(!WORK.some(x => atStart.includes(x.title)), at('the record the page opens with is where it starts, not news (' + JSON.stringify(atStart) + ')'));
      await P.evaluate(() => { window.__said = []; const s = document.getElementById('say'); new MutationObserver(() => { const t = s.textContent.trim(); if (t) window.__said.push(t); }).observe(s, { childList: true, characterData: true, subtree: true }); });
      const write = r => P.evaluate(v => window.__write('progress', 'now', v), r), said = () => P.evaluate(() => window.__said.splice(0));
      const w2 = [...startWork.map(x => (x.id === fin.id ? { ...x, status: 'done' } : x.id === upd.id ? { ...x, note: (x.note || '') + ' (changed live)' } : x.id === quiet.id ? { ...x, tokens: (Number(x.tokens) || 0) + 1000, minutes: (Number(x.minutes) || 0) + 5 } : x)), fresh];
      await write(rec(2, w2)); await P.waitForTimeout(2000);
      const s2 = await said(), m = s2.join(' | ');
      expect(s2.length === 1 && /^Work: /.test(m) && new RegExp('New: [^.]*“' + fresh.title + '”').test(m) && new RegExp('Done: [^.]*“' + fin.title + '”').test(m) && new RegExp('Updated: [^.]*“' + upd.title + '”').test(m) && !m.includes(quiet.title),
        at('a live record says, once, what is New, Done and Updated on Work, and not tokens or minutes alone (' + JSON.stringify(s2) + ')'));
      await write(rec(3, w2)); await P.waitForTimeout(400);
      // Git alone (pushed, files changed: what every sync refreshes) is no news either.
      const gitOn = x => ({ ...x, git: { ...(x.git || {}), pushed: !(x.git && x.git.pushed), changes: { ...((x.git && x.git.changes) || {}), files: (Number(x.git && x.git.changes && x.git.changes.files) || 0) + 1 } } });
      await write(rec(4, w2.map(x => (x.id === quiet.id ? { ...x, tokens: (Number(x.tokens) || 0) + 2000 } : x.id === upd.id || x.id === fin.id ? gitOn(x) : x)))); await P.waitForTimeout(400);
      await write({ ...rec(5, [...w2, { id: 'other-round', title: 'From another round', status: 'working' }]), round: 'another-round', seq: seq0 + 1000 }); await P.waitForTimeout(1600);
      const s3 = await said();
      expect(!s3.length, at('a newer record that changes no work, only tokens or git, or comes from another round says nothing (' + JSON.stringify(s3) + ')'));
      // The window's records add up: quiet changes in the first record only, upd in both.
      const w6 = w2.map(x => (x.id === quiet.id ? { ...x, title: x.title + ' (renamed)' } : x.id === upd.id ? { ...x, note: x.note + ' again' } : x)), w7 = w6.map(x => (x.id === upd.id ? { ...x, note: x.note + ' and again' } : x));
      await write(rec(6, w6)); await P.waitForTimeout(100); await write(rec(7, w7)); await P.waitForTimeout(2000);
      const s4 = await said(), m4 = s4.join(' | '), times = (m, t) => m.split('“' + t + '”').length - 1;
      expect(s4.length === 1 && times(m4, upd.title) === 1 && m4.includes('“' + quiet.title + ' (renamed)”') && !m4.includes(fin.title) && !m4.includes(fresh.title),
        at('records that come close together are said in one message, a piece changed only in the first record named, each piece once though it changed twice (' + JSON.stringify(s4) + ')'));
      // What a second's records add up to: a piece marked Done and reopened in it is Updated, not Done; one that came
      // and went in it is not New.
      const blink = { id: 'came-and-went', title: 'Came and went', status: 'working' };
      await write(rec(8, [...w7.map(x => (x.id === upd.id ? { ...x, status: 'done' } : x)), blink])); await P.waitForTimeout(100);
      await write(rec(9, w7.map(x => (x.id === upd.id ? { ...x, reopened: (Number(x.reopened) || 0) + 1 } : x)))); await P.waitForTimeout(2000);
      const s5 = await said(), m5 = s5.join(' | ');
      expect(s5.length === 1 && /Updated: [^.]*“/.test(m5) && times(m5, upd.title) === 1 && !/Done:|New:/.test(m5) && !m5.includes(blink.title),
        at('a second’s records are said as they leave Work: done and reopened is Updated, come and gone is nothing (' + JSON.stringify(s5) + ')'));
      // Three names of each kind, then "and N more"; a name over 80 characters is cut to 79 and an ellipsis.
      const long = 'A very long title for a piece of work that goes on well past what a status line should read out loud to anyone';
      const many = [long, 'Second arrival', 'Third arrival', 'Fourth arrival', 'Fifth arrival'].map((t, i) => ({ id: 'many-' + i, title: t, status: 'working' }));
      const w10 = [...w7.map(x => (x.id === upd.id ? { ...x, reopened: (Number(x.reopened) || 0) + 1 } : x)), ...many];
      await write(rec(10, w10)); await P.waitForTimeout(2000);
      const s6 = await said();
      expect(s6.length === 1 && s6[0] === 'Work: New: “' + long.slice(0, 79) + '…”, “Second arrival”, “Third arrival” and 2 more.',
        at('three names of each, then "and N more", a long name cut (' + JSON.stringify(s6) + ')'));
      // On another tab, Work's news waits for its New and Updated words; nothing is said over the reviewer's writing.
      await P.evaluate(() => { location.hash = '#review'; }); await P.waitForTimeout(300); await said();
      await write(rec(11, [...w10, { id: 'while-away', title: 'Arrived while on Review', status: 'working' }])); await P.waitForTimeout(2000);
      const s7 = await said();
      expect(!s7.length, at('Work’s news is not said while another tab is on screen (' + JSON.stringify(s7) + ')'));
    });
  }
  // High contrast. Forced colours (Windows): what was drawn with tints and shadows (a pick, a button's edge, Send, a
  // toast) keeps a system-colour edge or fill, and a pick (Highlight fill) stays apart from focus (an outline).
  // Increase contrast (Mac): the quieter inks and hairlines get stronger. Status never rests on colour alone: a card's
  // title says its state in words beside its glyph (the rail said it until round 10 took the rail away; Insights, with
  // its sparklines, went in round 4).
  await dbFlow('x-contrast', FRESH_SEED, async ({ open, at }) => {
    if (!choiceCard) return skipped.add('a card with choices for the contrast checks');
    const P = await open('', { width: 1280, height: 900 });
    await P.emulateMedia({ forcedColors: 'active' });
    await openCard(P, choiceCard);
    const ch = choiceCard.choices[0];
    await P.click(`${sel(choiceCard)} [data-act="choose"][data-choice="${ch.id}"]`); await P.waitForTimeout(300);
    const f = await P.evaluate(s => {
      const sys = v => { const i = document.createElement('i'); i.style.cssText = 'forced-color-adjust:none;color:' + v; document.body.appendChild(i); const c = getComputedStyle(i).color; i.remove(); return c; };
      const cs = el => el && getComputedStyle(el), on = document.querySelector(s + ' [data-act="choose"][aria-checked="true"]');
      const off = document.querySelector(s + ' [data-act="choose"][aria-checked="false"]'), send = document.querySelector('.send');
      const edge = el => !!el && (parseFloat(cs(el).borderTopWidth) >= 1 && cs(el).borderTopStyle !== 'none' || parseFloat(cs(el).outlineWidth) >= 1 && cs(el).outlineStyle !== 'none');
      return { hi: sys('Highlight'), onBg: on && cs(on).backgroundColor, onInk: on && cs(on).color, hiText: sys('HighlightText'),
        offEdge: edge(off), sendEdge: edge(send) };
    }, sel(choiceCard));
    await P.keyboard.press('Shift+Tab'); await P.keyboard.press('Tab');
    f.focusStyle = await P.evaluate(() => { const a = document.activeElement; return a && a.getAttribute('aria-checked') === 'true' ? getComputedStyle(a).outlineStyle : 'not on the pick: ' + (a && a.outerHTML.slice(0, 60)); });
    expect(f.onBg === f.hi && f.onInk === f.hiText, at('forced colours: a picked choice is filled with Highlight, its words in HighlightText (' + JSON.stringify(f) + ')'));
    expect(f.offEdge && f.sendEdge, at('forced colours: buttons and Send keep an edge where their fill is gone'));
    await P.evaluate(s => document.querySelector(s + ' [data-act="choose"]').scrollIntoView({ block: 'center' }), sel(choiceCard));
    await P.screenshot({ path: join(out, 'x-contrast-forced.png') });
    expect(f.focusStyle && f.focusStyle !== 'none' && !/^not on/.test(f.focusStyle), at('forced colours: focus on a picked choice is an outline, apart from its fill (' + f.focusStyle + ')'));
    const tc = cards.find(c => c.mode !== 'none' && c.options.length >= 2 && !c.choices.length);
    if (tc) {
      await openCard(P, tc); await P.click(`${tileSel(tc, tc.options[0])} [data-act="pick"]`).catch(() => {}); await P.waitForTimeout(300);
      const t = await P.evaluate(s => { const m = document.querySelector(s + ' :is(.media,.txt)'); const c = m && getComputedStyle(m); return c ? { w: parseFloat(c.outlineWidth), st: c.outlineStyle } : null; }, `${tileSel(tc, tc.options[0])}[data-picked]`);
      expect(t && t.w >= 2 && t.st !== 'none', at('forced colours: a picked picture or text option keeps a ring (' + JSON.stringify(t) + ')'));
    } else skipped.add('an option card for the forced-colours ring');
    await P.emulateMedia({ forcedColors: 'none', contrast: 'more', colorScheme: 'light' }); await P.waitForTimeout(100);
    const ratio = await P.evaluate(() => {
      const rgb = v => { const i = document.createElement('i'); i.style.color = v; document.body.appendChild(i); const c = getComputedStyle(i).color; i.remove(); return c.match(/[\d.]+/g).map(Number); };
      const lum = ([r, g, b]) => [r, g, b].map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
      const mix = (fg, bg) => { const a = fg[3] ?? 1; return [0, 1, 2].map(i => fg[i] * a + bg[i] * (1 - a)); };
      const bg = rgb('var(--page)'), r = v => { const L = [lum(mix(rgb(v), bg)), lum(bg)].sort((a, b) => b - a); return +((L[0] + 0.05) / (L[1] + 0.05)).toFixed(2); };
      return { ink2: r('var(--ink-2)'), ink3: r('var(--ink-3)'), line: r('var(--line)') };
    });
    expect(ratio.ink2 >= 7 && ratio.ink3 >= 7 && ratio.line >= 1.9, at('increase contrast: quieter inks reach 7:1 and hairlines are stronger (' + JSON.stringify(ratio) + ')'));
    await P.emulateMedia({ contrast: null, colorScheme: 'light' });
    const said = await P.evaluate(s => { const t = document.querySelector(s + ' .dec-body h2.title'); return { glyph: !!t?.querySelector('svg.g'), words: t?.querySelector('.st-word')?.textContent || '' }; }, sel(choiceCard));
    expect(said.glyph && /Draft|Saving|Saved|Not saved/.test(said.words), at('the card just picked says its state in words beside its glyph, not by the glyph alone (' + JSON.stringify(said) + ')'));
  });
  // Reduce Motion is followed the moment it changes, without a reload. Turned on, a film playing in the grid or the
  // viewer stops, and none starts by itself: not by pointing at one, not on closing the viewer; Play still plays one by
  // hand. Turned off, the film in view plays again, and so does a viewer film the setting held, never one the reviewer
  // paused by hand. While it is on nothing on the page moves or fades, colour and edges included; with it off the same
  // steps do, so the reading can see them.
  await dbFlow('x-motion', FRESH_SEED, async ({ open, at }) => {
    if (!vidCard) return skipped.add('a film card for Reduce Motion');
    const vos = vidCard.options.filter(o => o.type === 'video'), P = await open('', { width: 1280, height: 900 });
    await P.addInitScript(() => {
      // Films keep a clock of their own here (play and pause recorded; one that autoplays counts as playing), so this
      // checks what the page asks of them, whatever codecs this Chromium has.
      const on = new WeakMap(), M = HTMLMediaElement.prototype;
      Object.defineProperty(M, 'paused', { configurable: true, get() { return on.has(this) ? !on.get(this) : !this.autoplay; } });
      M.play = function () { const was = this.paused; on.set(this, true); if (was) this.dispatchEvent(new Event('play')); return Promise.resolve(); };
      M.pause = function () { const was = this.paused; on.set(this, false); if (!was) this.dispatchEvent(new Event('pause')); };
      // Every transition and CSS animation that starts is noted as it starts, however short, and anything still
      // running when read: what moved or faded since the last reading.
      const seen = window.__moved = [], name = (t, p) => (t.classList?.[0] || t.tagName?.toLowerCase() || '?') + (p || '');
      for (const ev of ['transitionrun', 'animationstart']) document.addEventListener(ev, e => seen.push((e.propertyName || e.animationName) + ' on ' + name(e.target, e.pseudoElement)), true);
      window.__readMoved = () => { const m = [...seen, ...document.getAnimations().filter(a => a.playState === 'running').map(a => (a.transitionProperty || a.animationName) + ' on ' + name(a.effect?.target || {}, a.effect?.pseudoElement))]; seen.length = 0; return [...new Set(m)]; };
    });
    const playing = () => P.evaluate(() => [...document.querySelectorAll('video')].filter(v => !v.paused).map(v => (v.closest('#viewer') ? 'viewer' : 'grid')));
    const settle = async want => { const end = Date.now() + 1500; let got; do { got = await playing(); if (JSON.stringify(got) === JSON.stringify(want)) break; await P.waitForTimeout(60); } while (Date.now() < end); return got; };
    const motion = m => P.emulateMedia({ reducedMotion: m });
    const load = async m => { await motion(m); await P.reload(); await P.waitForTimeout(1100); await openCard(P, vidCard); await P.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), tileSel(vidCard, vos[0])); await P.waitForTimeout(300); };
    const J = JSON.stringify, moved = [];
    const step = async (what, act) => { await P.evaluate(() => window.__readMoved()); if ((await act()) === false) return skipped.add('a control for “' + what + '” under Reduce Motion'); await P.waitForTimeout(300); const m = await P.evaluate(() => window.__readMoved()); if (m.length) moved.push(what + ': ' + m.join(', ')); };
    const shown = async s => { const l = P.locator(s + ':visible').first(); if (!(await l.count())) return null; await l.scrollIntoViewIfNeeded(); await P.waitForTimeout(150); return l; };
    const click = s => async () => { const l = await shown(s); if (!l) return false; await l.click(); };
    // On from the start, then turned off: the film in view plays, without a reload.
    await load('reduce');
    const a0 = await playing();
    expect(!a0.length, at('with Reduce Motion on from the start, no film plays (' + J(a0) + ')'));
    await motion('no-preference');
    const a1 = await settle(['grid']);
    expect(J(a1) === '["grid"]', at('Reduce Motion turned off while the page is open: the film in view plays at once, without a reload (' + J(a1) + ')'));
    // Off from the start, then turned on: the film stops at once, and pointing at another starts nothing.
    await load('no-preference');
    const b0 = await settle(['grid']);
    expect(J(b0) === '["grid"]', at('with motion allowed, the film in view plays, one at a time (' + J(b0) + ')'));
    await motion('reduce');
    const b1 = await settle([]);
    expect(!b1.length, at('Reduce Motion turned on while a film plays: it stops at once (' + J(b1) + ')'));
    await P.hover(`${tileSel(vidCard, vos[vos.length - 1])} .media`); await P.waitForTimeout(400);
    const b2 = await playing();
    expect(!b2.length, at('with Reduce Motion turned on, pointing at a film starts nothing (' + J(b2) + ')'));
    // The viewer: opened with Reduce Motion on its film waits; turned off, the film the setting held plays; turned on
    // again, it stops; Play still plays it by hand; closing the viewer starts nothing in the grid.
    await step('opening the viewer', click(`${tileSel(vidCard, vos[0])} [data-act="open"]`));
    const c0 = await playing();
    expect(!c0.length, at('opened with Reduce Motion on, the viewer’s film waits for Play (' + J(c0) + ')'));
    await motion('no-preference');
    const c1 = await settle(['viewer']);
    expect(J(c1) === '["viewer"]', at('Reduce Motion turned off with the viewer open: the film the setting held plays (' + J(c1) + ')'));
    if (!c1.length) await P.click('#lb-play');      // playing, whatever came before, so the next step can stop it
    await P.waitForTimeout(150); await motion('reduce');
    const c2 = await settle([]);
    expect(!c2.length, at('Reduce Motion turned on with the viewer open: its film stops at once (' + J(c2) + ')'));
    if (c2.length) await P.evaluate(() => document.querySelector('#viewer video').pause());
    await P.click('#lb-play');
    const c3 = await settle(['viewer']);
    expect(J(c3) === '["viewer"]', at('with Reduce Motion on, Play still plays the film by hand (' + J(c3) + ')'));
    // A film the reviewer played and paused by hand stays paused when the setting is turned off: their pause stands.
    if (c3.length) await P.click('#lb-play');
    const c5 = await settle([]);
    await motion('no-preference');
    const c6 = await settle(['viewer']);
    expect(!c5.length && !c6.length, at('a film paused by hand stays paused when Reduce Motion is turned off (' + J(c5) + ' then ' + J(c6) + ')'));
    // So does one the reviewer stepped a frame or scrubbed, after the setting held it: it stays where they left it.
    const scrubTo = () => P.evaluate(() => { const s = document.getElementById('lb-scrub'); s.value = '400'; s.dispatchEvent(new Event('input', { bubbles: true })); });
    for (const [what, act] of [['stepped a frame', () => P.click('#viewer [data-step="1"]')], ['scrubbed', scrubTo]]) {
      await motion('reduce'); await P.waitForTimeout(150);
      await P.keyboard.press('Escape'); await P.waitForTimeout(250);
      await P.click(`${tileSel(vidCard, vos[0])} [data-act="open"]`); await P.waitForTimeout(300);
      const h0 = await settle([]);
      await act(); await P.waitForTimeout(150);
      await motion('no-preference');
      const h1 = await settle(['viewer']);
      expect(!h0.length && !h1.length, at('a viewer film the setting held and the reviewer then ' + what + ' stays still when Reduce Motion is turned off (' + J(h0) + ' then ' + J(h1) + ')'));
    }
    await motion('reduce'); await P.waitForTimeout(150);
    await step('closing the viewer', async () => { await P.keyboard.press('Escape'); });
    const c4 = await playing();
    expect(!c4.length, at('closing the viewer with Reduce Motion on starts no film in the grid (' + J(c4) + ')'));
    // Nothing moves or fades while it is on: pointing at and choosing an answer, None of these and its message with
    // Undo, picking a picture, a note taking focus, opening Details, switching tabs and back.
    const tc = cards.find(c => c !== vidCard && c.mode !== 'none' && c.options.length >= 2 && !c.choices.length);
    const steps = async () => {
      if (choiceCard) {
        const chSel = x => `${sel(choiceCard)} [data-act="choose"][data-choice="${x.id}"]`, ch = choiceCard.choices;
        await openCard(P, choiceCard);
        await step('pointing at a choice', async () => { const l = await shown(chSel(ch[1])); if (!l) return false; await l.hover(); });
        await step('choosing an answer', click(chSel(ch[0])));
        await openCard(P, choiceCard); await step('None of these, and its message with Undo', click(`${sel(choiceCard)} [data-act="verdict"][data-v="none"]`));
        await openCard(P, choiceCard); await step('a note taking focus', async () => { const l = await shown(noteTa(choiceCard)); if (!l) return false; await l.focus(); });
      } else skipped.add('a card with choices for Reduce Motion');
      if (tc) { await openCard(P, tc); await step('picking a picture', click(`${tileSel(tc, tc.options[0])} [data-act="pick"]`)); }
      await step('opening Details', click('#view-review details.more:not([open]) > summary'));
      await step('switching tabs', click('.tabs a[href="#work"]'));
      await step('switching tabs back', click('.tabs a[href="#review"]'));
    };
    await steps();
    expect(!moved.length, at('with Reduce Motion turned on, nothing moves or fades, colour and edges included (' + moved.join('; ') + ')'));
    // The same steps with motion allowed do fade: the reading above can see them.
    await motion('no-preference'); moved.length = 0; await steps();
    expect(moved.length >= 4, at('with motion allowed, the same steps fade, so the reading above sees fades where there are any (' + moved.length + ' steps: ' + moved.join('; ').slice(0, 300) + ')'));
    await motion(null);
  });
  // Motion faults (opt-in: --only x-faults; it films every frame, so it is slow and wants a quiet machine). The page's
  // own transitions are filmed frame by frame (each visible box, every animation frame) and four faults that are never
  // meant fail: a stutter (something moving under a transition or animation leaps more than 2 px in one frame against
  // its own pace), a settle hop (something that came to rest after moving shifts 0.5 to 2 px a moment later with
  // nothing running), a flicker (something at rest leaves its place by more than 2 px, or vanishes, and is back within
  // three frames, unless it comes back with an entrance of its own) and a hole (what shows falls under a fifth of the
  // smaller of before and after for two frames or more). A move at once with nothing animating is the page's own way
  // (no layout animates) and is only counted.
  // Frames that came late or while the page scrolled are not judged, and a step with too few judged frames is a
  // problem, never a pass. Faults planted on the page first prove each of the four can be caught here.
  const filmBoxes = () => {
    const ids = new WeakMap(), names = {}, geo = /^(transform|translate|scale|rotate|top|left|right|bottom|inset|width|height|margin|padding)/;
    let n = 0;
    const idOf = el => {
      if (!ids.has(el)) {
        const t = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24), c = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : '';
        ids.set(el, n); names[n++] = (el.id ? '#' + el.id : el.tagName.toLowerCase() + c) + (t ? ' “' + t + '”' : '');
      }
      return ids.get(el);
    };
    const movesBox = a => { if (a.transitionProperty) return geo.test(a.transitionProperty); try { return a.effect.getKeyframes().some(k => Object.keys(k).some(p => geo.test(p.replace(/[A-Z]/g, m => '-' + m.toLowerCase())))); } catch { return false; } };
    // An entrance: an animation on the box itself (not its ::before or ::after) whose first frame has it unseen or
    // smaller, as a glyph popping in on a change of state.
    const enters = a => { try { const k = a.effect.getKeyframes()[0] || {}, sc = /scale\(\s*([\d.]+)/.exec(k.transform || '') || /^\s*([\d.]+)/.exec(k.scale || ''); return !a.effect.pseudoElement && ((k.opacity !== undefined && k.opacity !== null && k.opacity !== '' && +k.opacity <= 0.05) || (!!sc && +sc[1] < 1)); } catch { return false; } };
    const R = window.__mf = { on: false, frames: [] };
    const tick = () => {
      if (!R.on) return;
      const t = performance.now(), W = innerWidth, H = innerHeight, op = new Map(), items = [];
      const running = document.getAnimations().filter(a => a.playState === 'running' && a.effect && a.effect.target), moving = running.filter(movesBox).map(a => a.effect.target), entering = new Set(running.filter(enters).map(a => a.effect.target));
      const opOf = el => { if (!el || el === document.documentElement) return 1; if (op.has(el)) return op.get(el); const v = +getComputedStyle(el).opacity * opOf(el.parentElement); op.set(el, v); return v; };
      for (const el of document.body.querySelectorAll('*')) {
        if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) continue;
        const r = el.getBoundingClientRect();
        if (r.width * r.height < 16 || r.bottom < 0 || r.right < 0 || r.top > H || r.left > W) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden') continue;
        const paints = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || /^(svg|img|video|input|textarea|canvas)$/i.test(el.tagName)
          || ['Top', 'Right', 'Bottom', 'Left'].some(s => cs['border' + s + 'Style'] !== 'none' && parseFloat(cs['border' + s + 'Width']) > 0);
        if (!paints && ![...el.childNodes].some(c => c.nodeType === 3 && c.textContent.trim())) continue;
        if (opOf(el) <= 0.02) continue;
        // Where it is: the middle of its box (a turn or a scale about the middle doesn't move it); how big: its laid-out
        // size, which a transform doesn't change (a turning chevron's box swells and shrinks; the chevron doesn't).
        const lw = parseFloat(cs.width), lh = parseFloat(cs.height), w = lw >= 0 ? lw : r.width, h = lh >= 0 ? lh : r.height;
        items.push([idOf(el), +(r.left + r.width / 2).toFixed(2), +(r.top + r.height / 2).toFixed(2), +w.toFixed(2), +h.toFixed(2), moving.some(m => m === el || m.contains(el)) ? 1 : 0, entering.has(el) ? 1 : 0]);
      }
      R.frames.push({ t, sx: scrollX, sy: scrollY, items });
      requestAnimationFrame(tick);
    };
    R.start = () => { R.frames = []; R.on = true; requestAnimationFrame(tick); };
    R.stop = () => { R.on = false; const frames = R.frames; R.frames = []; return { frames, names }; };
  };
  // What one filmed step shows: the faults (each named once, with the element and when), the moves at once, and
  // whether enough frames could be judged.
  const motionFaults = ({ frames, names }) => {
    const F = frames.length, gaps = frames.slice(1).map((f, i) => f.t - frames[i].t).sort((a, b) => a - b), med = gaps[Math.floor(gaps.length / 2)] || 0;
    const late = f => f > 0 && f < F && (frames[f].t - frames[f - 1].t > med * 1.6 || frames[f].sx !== frames[f - 1].sx || frames[f].sy !== frames[f - 1].sy);
    const lateN = frames.filter((_, f) => late(f)).length, why = [];
    if (F < 20) why.push(F + ' frames');
    if (med > 34) why.push('a frame every ' + Math.round(med) + ' ms');
    if (F && lateN > F / 4) why.push(lateN + ' of ' + F + ' frames late or scrolling');
    const at = frames.map(fr => new Map(fr.items.map(i => [i[0], i]))), faults = new Map(), name = id => names[id] || '?';
    const when = f => Math.round(frames[f].t - frames[0].t) + ' ms', K = [['x', 1], ['y', 2], ['width', 3], ['height', 4]];
    const add = (key, line) => { if (!faults.has(key)) faults.set(key, line); };
    const near = (p, q, e) => !!p && !!q && K.every(([, ax]) => Math.abs(p[ax] - q[ax]) <= e);
    const calmAll = (f0, f1) => { for (let f = f0; f <= f1; f++) if (late(f)) return false; return true; };
    // Frames where what shows is under a fifth of the smaller of before and after, two or more in a row: a hole.
    const base = F ? Math.min(frames[0].items.length, frames[F - 1].items.length) : 0;
    const thin = f => f > 0 && f < F && base >= 10 && !late(f) && frames[f].items.length < base / 5;
    let moves = 0;
    const st = new Map();
    for (let f = 1; f < F; f++) {
      if (late(f)) { st.clear(); continue; }
      for (const [id, it] of at[f]) {
        const b = at[f - 1].get(id); if (!b) continue;
        const s = st.get(id) || { still: 0, lastMv: -1e9 }; st.set(id, s);
        if (it[5]) s.lastMv = frames[f].t;
        const moved = Math.max(...K.map(([, ax]) => Math.abs(it[ax] - b[ax])));
        // A stutter: moving under a transition in this frame and the one before, it leaps against its own pace.
        if (it[5] && b[5] && f >= 2 && f + 1 < F && calmAll(f - 1, f + 1)) {
          const a = at[f - 2].get(id), c = at[f + 1].get(id);
          if (a && c) for (const [k, ax] of K) {
            const d = it[ax] - b[ax], pace = Math.max(Math.abs(b[ax] - a[ax]), Math.abs(c[ax] - it[ax]), 0.4);
            if (Math.abs(d) > 2 && Math.abs(d) > 3 * pace) add('stutter ' + id, `stutter: ${name(id)} leaps ${d.toFixed(1)} px (${k}) in one frame while moving, at ${when(f)}`);
          }
        }
        if (moved < 0.01) { s.still++; continue; }
        // A settle hop: at rest after moving, it shifts a little a moment later with nothing running on it.
        if (!it[5] && !b[5] && moved >= 0.5 && moved <= 2 && s.still >= 2 && frames[f].t - s.lastMv < 1000) add('settle ' + id, `settle hop: ${name(id)} came to rest after moving, then shifted ${moved.toFixed(1)} px with nothing running, at ${when(f)}`);
        // A flicker: at rest, it leaves its place by more than 2 px and is back within three frames.
        else if (!it[5] && !b[5] && moved > 2 && s.still >= 1) {
          const back = [1, 2, 3].find(k => f + k + 1 < F && calmAll(f, f + k + 1) && near(at[f + k].get(id), b, 0.5) && near(at[f + k + 1].get(id), b, 0.5));
          if (back) add('flicker ' + id, `flicker: ${name(id)} left its place by ${moved.toFixed(1)} px for ${back} frame${back > 1 ? 's' : ''}, at ${when(f)}`);
          else moves++;
        }
        s.still = 0;
      }
      // A blink: something at rest is gone for one to three frames and comes back in the same place, without an
      // entrance of its own (one that comes back fading or popping in, as a glyph changing state does, is an entrance).
      // Inside a hole, the hole is the one fault; more than three boxes gone together are one flicker, not one each.
      const gone = [];
      for (const [id, b] of at[f - 1]) {
        if (at[f].has(id) || f < 2 || !near(at[f - 2].get(id), b, 0.01) || b[5]) continue;
        // The frame it is first back in its place decides: back with an entrance of its own there is no blink.
        const back = [1, 2, 3].find(k => f + k < F && calmAll(f, f + k) && near(at[f + k].get(id), b, 0.5));
        if (back && !at[f + back].get(id)[6]) gone.push([id, back]);
      }
      if (gone.length && !(thin(f) && (thin(f - 1) || thin(f + 1)))) {
        const fr = k => k + ' frame' + (k > 1 ? 's' : '');
        if (gone.length > 3) add('blink ' + f, `flicker: ${gone.length} boxes vanished together for up to ${fr(Math.max(...gone.map(g => g[1])))} and came back in their places (${gone.slice(0, 3).map(([id]) => name(id)).join(', ')} …), at ${when(f)}`);
        else for (const [id, back] of gone) add('flicker ' + id, `flicker: ${name(id)} vanished for ${fr(back)} and came back in its place, at ${when(f)}`);
      }
    }
    // A hole: what shows falls under a fifth of the smaller of before and after, for two frames or more.
    for (let f = 1, run = 0; f < F && base >= 10; f++) {
      run = thin(f) ? run + 1 : 0;
      if (run === 2) add('hole ' + f, `hole: what shows fell to ${frames[f].items.length} of ${base} boxes for two frames or more, at ${when(f - 1)}`);
    }
    return { faults: [...faults.values()], moves, frames: F, judged: F - lateN, why };
  };
  await dbFlow('x-faults', FRESH_SEED, async ({ open, at }) => {
    const J = JSON.stringify;
    for (const vp of [null, { width: 1280, height: 900 }]) {
      const P = await open('', vp), w = vp ? 'desktop' : 'phone';
      await P.addInitScript(filmBoxes); await P.reload(); await P.waitForTimeout(1100);
      const film = async act => {
        await P.waitForTimeout(400); await P.evaluate(() => window.__mf.start());
        let ok = true;
        try { ok = (await act()) !== false; } finally { await P.waitForTimeout(1000); }
        const r = motionFaults(await P.evaluate(() => window.__mf.stop()));
        return ok ? r : null;
      };
      // The four faults, planted on probes fixed to the page (scrolling can't move them), must each be caught, each by
      // its own rule: a flicker both ways (leaving its place, and vanishing, alone and under an unrelated running
      // animation), each apart from the hole so the hole can't stand in for it. A box that pops back in with its own
      // entrance (as a glyph changing state does) is no flicker, however short the entrance.
      const planted = await film(() => P.evaluate(() => new Promise(done => {
        const mk = (id, top, into = document.body) => { const d = document.createElement('div'); d.id = id; d.style.cssText = `position:fixed;left:20px;top:${top}px;width:40px;height:20px;background:#c33;z-index:99`; into.appendChild(d); return d; };
        const go = mk('mf-stutter', 60), settle = mk('mf-settle', 100), still = mk('mf-flicker', 140), raf = () => new Promise(r => requestAnimationFrame(() => r()));
        const blink = mk('mf-blink', 180), calm = mk('mf-calm', 220), under = mk('mf-blink-under', 222, calm), pop = mk('mf-pop', 260), quick = mk('mf-quick', 300), wait = ms => new Promise(r => setTimeout(r, ms));
        calm.style.width = '60px'; calm.style.height = '30px'; calm.style.background = '#3c3';
        calm.animate([{ backgroundColor: '#3c3' }, { backgroundColor: '#3c4' }], { duration: 5000 });             // runs, moving and fading nothing
        go.style.transition = 'transform .5s linear'; settle.style.transition = 'transform .15s linear';
        (async () => {
          await raf(); await raf();
          go.getBoundingClientRect(); go.style.transform = 'translateX(200px)';
          settle.getBoundingClientRect(); settle.style.transform = 'translateX(40px)';
          await wait(200); go.style.left = '60px';                                                           // a leap mid-move
          await wait(150); settle.style.transition = 'none'; settle.style.transform = 'translateX(41px)';      // a hop after rest
          await wait(150); still.style.top = '160px'; await raf(); still.style.top = '140px';                 // a flicker: leaves its place
          await wait(150); blink.style.visibility = 'hidden'; await raf(); blink.style.visibility = '';         // a flicker: vanishes
          await wait(150); under.style.visibility = 'hidden'; await raf(); under.style.visibility = '';        // the same, under a running animation
          await wait(150); pop.style.visibility = 'hidden'; await raf(); pop.style.visibility = '';            // an entrance, not a flicker
          pop.animate([{ opacity: 0, transform: 'scale(.55)' }, { opacity: 1, transform: 'none' }], { duration: 160 });
          // An entrance so short it is over before the third frame: back at once, with its own entrance, is no flicker.
          await wait(150); quick.style.visibility = 'hidden'; await raf(); quick.style.visibility = '';
          quick.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 30 });
          await wait(300); blink.remove(); calm.remove(); pop.remove(); quick.remove();
          await wait(150); document.documentElement.style.visibility = 'hidden'; await raf(); await raf(); await raf();
          document.documentElement.style.visibility = '';                                                    // a hole
          await wait(300); go.remove(); settle.remove(); still.remove(); done();
        })();
      })));
      const kinds = ['stutter: #mf-stutter', 'settle hop: #mf-settle', 'flicker: #mf-flicker left its place', 'flicker: #mf-blink vanished', 'flicker: #mf-blink-under vanished', 'hole: '];
      const missed = kinds.filter(k => !planted.faults.some(l => l.startsWith(k))), wrong = planted.faults.filter(l => /#mf-(pop|calm|quick)\b/.test(l));
      expect(!planted.why.length && !missed.length && !wrong.length, at(w + ': each planted fault is caught, and the planted entrance is not (' + (planted.why.length ? 'could not judge: ' + planted.why.join(', ') : 'missed: ' + J(missed) + ', wrongly caught: ' + J(wrong) + ', found: ' + J(planted.faults).slice(0, 1500)) + ')'));
      // The page's own transitions, one step at a time, each target in view first so nothing scrolls while filmed.
      const steps = [], show = async s => { const l = P.locator(s + ':visible').first(); if (!(await l.count())) return null; await l.scrollIntoViewIfNeeded(); return l; };
      const step = async (what, act) => { const r = await film(act); if (!r) skipped.add('a control for “' + what + '” to film'); else steps.push([what, r]); };
      // Show first, then film: a tap's own scroll would hide what moved.
      const shownTap = s => async () => { const l = P.locator(s + ':visible').first(); if (!(await l.count())) return false; await l.click(); };
      const pre = async s => { const l = await show(s); if (l) await P.waitForTimeout(300); return !!l; };
      const tabTo = async h => { await pre(`.tabs a[href="#${h}"]`); await step('switching to ' + h, shownTap(`.tabs a[href="#${h}"]`)); };
      await tabTo('work'); await tabTo('review');
      if (choiceCard) {
        const c = `${sel(choiceCard)} [data-act="choose"][data-choice="${choiceCard.choices[0].id}"]`;
        await openCard(P, choiceCard); await pre(c); await step('choosing an answer', shownTap(c));
        const none = `${sel(choiceCard)} [data-act="verdict"][data-v="none"]`;
        await openCard(P, choiceCard); await pre(none); await step('None of these, and its message', shownTap(none));
        await step('Undo in the message', shownTap('.toast.on .toast-act'));
      } else skipped.add('a card with choices to film');
      const tc = cards.find(c => c.mode !== 'none' && c.options.length >= 2 && !c.choices.length);
      if (tc) { const s = `${tileSel(tc, tc.options[0])} [data-act="pick"]`; await openCard(P, tc); await pre(s); await step('picking a picture', shownTap(s)); }
      else skipped.add('an option card to film');
      await pre('#view-review details.more:not([open]) > summary'); await step('opening Details', shownTap('#view-review details.more:not([open]) > summary'));
      const mc = cards.find(c => c.options.some(o => o.type !== 'text'));
      if (mc) {
        const s = `${tileSel(mc, mc.options.find(o => o.type !== 'text'))} [data-act="open"]`;
        await openCard(P, mc); await pre(s); await step('opening the viewer', shownTap(s));
        await step('closing the viewer', async () => { await P.keyboard.press('Escape'); });
      } else skipped.add('a picture to open in the viewer to film');
      const bad = steps.flatMap(([what, r]) => r.faults.map(l => what + ': ' + l)), unsure = steps.filter(([, r]) => r.why.length).map(([what, r]) => what + ' (' + r.why.join(', ') + ')');
      const sum = (k) => steps.reduce((n, [, r]) => n + r[k], 0);
      expect(!unsure.length, at(w + ': every step had enough frames to judge (' + (unsure.join('; ') || steps.length + ' steps, ' + sum('judged') + ' of ' + sum('frames') + ' frames judged') + ')'));
      expect(steps.length >= 6 && !bad.length, at(w + ': the page’s transitions show no stutter, settle hop, flicker or hole (' + steps.length + ' steps; ' + (bad.join('; ') || sum('moves') + ' moves at once left to the eye') + ')'));
    }
  });
  // A verdict card (mode "verdict"): finished work, Approve or Needs changes, one tap each. Nothing is picked or
  // suggested for the reviewer; None of these and Use my note as the answer aren't offered (the two answers cover it),
  // Decide later is; Needs changes takes the reviewer to the note, which asks what needs to change; the note goes with it.
  await dbFlow('v-verdict', FRESH_SEED, async ({ open, serve, recs, at }) => {
    let data, id = 'ready';
    while (cards.some(k => k.id === id)) id += '-v';
    try { data = rebuild(r => { r.cards.push({ id, kind: 'look', mode: 'verdict', title: 'The new list is ready', line: 'Try it, then approve it or say what needs to change.', textOnly: 'Try it in the preview build' }); }); }
    catch (e) { return problems.push(at('a verdict card builds: ' + String(e.message))); }
    const c = data.cards.find(k => k.id === id);
    if (!c) return problems.push(at('the verdict card is in the built page'));
    serve(data);
    const P = await open(); await openCard(P, c);
    const shown = await P.evaluate(s => {
      const el = document.querySelector(s), bs = [...el.querySelectorAll('[data-act="choose"]')];
      return { labels: bs.map(b => b.querySelector('.l')?.textContent), roles: bs.map(b => b.getAttribute('role')), on: bs.map(b => b.getAttribute('aria-checked')), group: el.querySelector('.choices')?.getAttribute('role'),
        none: !!el.querySelector('[data-act="verdict"][data-v="none"]'), later: !!el.querySelector('[data-act="verdict"][data-v="later"]'), suggest: !!el.querySelector('.claude'), useNote: !!el.querySelector('[data-act="use-note"]') };
    }, sel(c));
    expect(JSON.stringify(shown.labels) === '["Approve","Needs changes"]' && shown.roles.every(r => r === 'radio') && shown.group === 'radiogroup' && shown.on.every(x => x === 'false'),
      at('a verdict card offers Approve and Needs changes as one pick, nothing chosen (' + JSON.stringify(shown) + ')'));
    expect(!shown.none && shown.later && !shown.suggest && !shown.useNote, at('a verdict card offers Decide later, not None of these, Use my note as the answer or a suggestion of Claude’s (' + JSON.stringify(shown) + ')'));
    // One tap: Needs changes, and the note is where the reviewer is, asking what needs to change.
    await P.click(`${sel(c)} [data-act="choose"][data-choice="changes"]`); await P.waitForTimeout(200);
    const after = await P.evaluate(([s, ta]) => ({ on: [...document.querySelectorAll(s + ' [data-act="choose"]')].map(b => b.getAttribute('aria-checked')), focused: document.activeElement === document.querySelector(ta), ph: document.querySelector(ta)?.placeholder || '' }), [sel(c), noteTa(c)]);
    expect(JSON.stringify(after.on) === '["false","true"]' && after.focused && after.ph === 'What needs to change?', at('one tap on Needs changes picks it and takes focus to the note, which asks what needs to change (' + JSON.stringify(after) + ')'));
    await P.keyboard.type('The empty state is too loud'); await P.waitForTimeout(1500);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
    const m = (await log(P)).sent[0] || '', lines = blocksOf(m)[c.id] || [], r = recs().find(x => x.sub === subOf(m)), e = r && r.entries[c.id];
    expect(lines.includes('Picked: “Needs changes”') && lines.includes('Also: “The empty state is too loud”'), at('Needs changes goes with its note (' + JSON.stringify(lines) + ')'));
    expect(!!e && JSON.stringify(e.card.choices) === '[{"id":"approve","label":"Approve"},{"id":"changes","label":"Needs changes"}]' && e.card.mode === 'one', at('the send keeps the verdict card as the reviewer saw it (' + JSON.stringify(e && e.card) + ')'));
    // One tap the other way: Approve replaces Needs changes; the note stays the reviewer's.
    await openCard(P, c); await P.click(`${sel(c)} [data-act="choose"][data-choice="approve"]`); await P.waitForTimeout(200);
    const ok = await P.evaluate(([s, ta]) => ({ on: [...document.querySelectorAll(s + ' [data-act="choose"]')].map(b => b.getAttribute('aria-checked')), ph: document.querySelector(ta)?.placeholder || '', note: document.querySelector(ta)?.value || '' }), [sel(c), noteTa(c)]);
    expect(JSON.stringify(ok.on) === '["true","false"]' && ok.ph === 'Add a note' && ok.note === 'The empty state is too loud', at('one tap on Approve replaces Needs changes and keeps the note (' + JSON.stringify(ok) + ')'));
  });
  // An approval is a decision, apart from whether what it sets going ran. A card can say what Claude does once it is
  // answered (action); once the answer went, its row says Recorded, not run until Claude records the run (supersteward.py
  // ran, then sync): Ran, or Didn't run with Claude's reason. Needs changes, Decide later and None of these set nothing going.
  await dbFlow('v-ran', FRESH_SEED, async ({ open, serve, put, recs, exportDb, at }) => {
    let data, id = 'deploy-ready';
    while (cards.some(k => k.id === id)) id += '-v';
    const one = oneOf(), d = scratchCopy();
    try {
      try { data = rebuildIn(d, r => { r.cards.push({ id, kind: 'look', mode: 'verdict', title: 'The new list is ready for the test server', line: 'Try it, then approve it or say what needs to change.', textOnly: 'Try it in the preview build', action: 'Deploy to the test server' }); if (one) Object.assign(r.cards.find(k => k.id === one.id), { action: 'Turn the chosen layout on in the preview' }); }); }
      catch (e) { return problems.push(at('a card with an action builds: ' + String(e.message))); }
      const c = data.cards.find(k => k.id === id), o = one && data.cards.find(k => k.id === one.id);
      if (!c || c.action !== 'Deploy to the test server') return problems.push(at('the action is in the built page (' + JSON.stringify(c && c.action) + ')'));
      let r = py('published', d, '--no-cost'); if (!r.ok) return problems.push(at('supersteward.py published failed: ' + tailOf(r)));
      serve(data);
      const P = await open(); await openCard(P, c);
      // line: the run line on the card itself; shown: whether it is drawn while the card is open.
      const row = () => P.evaluate(s => { const el = document.querySelector(s), l = el.querySelector('.ran-line:not([hidden])'); return { fold: el.querySelector('.fold-s')?.textContent || '', run: el.querySelector('.fold-n')?.textContent || '', heard: el.querySelector('.st-word')?.textContent || '', line: l?.textContent || '', shown: !!l && l.getClientRects().length > 0 && l.getBoundingClientRect().height > 0 }; }, sel(c));
      const meta = await P.evaluate(s => document.querySelector(s + ' .claude-meta')?.textContent || '', sel(c));
      expect(/Once approved: Deploy to the test server/.test(meta), at('the card says what Claude does once it is approved, before the reviewer answers (' + JSON.stringify(meta) + ')'));
      if (o) { await openCard(P, o); const m2 = await P.evaluate(s => document.querySelector(s + ' .claude-meta')?.textContent || '', sel(o)); expect(/Once you answer: Turn the chosen layout on in the preview/.test(m2), at('a card that takes a pick says what Claude does once it is answered (' + JSON.stringify(m2) + ')')); }
      await openCard(P, c); await P.click(`${sel(c)} [data-act="choose"][data-choice="approve"]`); await P.waitForTimeout(1500);
      const g0 = await row();
      expect(!g0.run, at('a draft is not yet recorded: no word about running it (' + JSON.stringify(g0) + ')'));
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      if (!(await log(P)).sent.length) { await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1800); }
      const g1 = await row();
      expect(/^Sent /.test(g1.fold) && g1.run === 'Recorded, not run' && /Recorded, not run/.test(g1.heard), at('an approval that went is recorded, and says it has not run (' + JSON.stringify(g1) + ')'));
      // Open again, the card says so too, not only its folded row (whose words hide while it is open).
      await openCard(P, c); const g1o = await row();
      expect(/Recorded, not run/.test(g1o.line) && g1o.shown, at('the open card says its approval has not run yet (' + JSON.stringify(g1o) + ')'));
      await P.locator(sel(c)).screenshot({ path: join(out, 'v-ran-recorded.png') }).catch(() => {});
      // The run line on the open card and the run word on the folded row, in each of their three states (Recorded, not
      // run; Ran; Didn't run), on a phone and in Dark: inside the card, the
      // page not wider than the screen, the words at 4.5:1 on what is behind them; in forced colours, still drawn.
      const fit = which => P.evaluate(([s, which]) => {
        const el = document.querySelector(s), t = el.querySelector(which === 'open' ? '.ran-line:not([hidden]) b' : '.fold-n');
        if (!t || !t.getClientRects().length) return { drawn: false };
        const rgb = v => (v.match(/[\d.]+/g) || []).map(Number), lum = ([r, g, b]) => [r, g, b].map(x => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((q, x, i) => q + x * [0.2126, 0.7152, 0.0722][i], 0);
        let bg = null; for (let n = t; n && !bg; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length === 3 || c[3] > 0.99) bg = c; }
        bg = bg || rgb(getComputedStyle(document.body).backgroundColor);
        const L = [lum(rgb(getComputedStyle(t).color)), lum(bg)].sort((x, y) => y - x), box = el.getBoundingClientRect(), r = t.getBoundingClientRect();
        return { drawn: r.width > 0 && r.height > 0, ratio: +((L[0] + 0.05) / (L[1] + 0.05)).toFixed(2), inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5, wide: document.documentElement.scrollWidth > innerWidth };
      }, [sel(c), which]);
      const measure = async state => {
      for (const [width, scheme] of [[320, 'light'], [320, 'dark'], [390, 'dark']]) {
        await P.setViewportSize({ width, height: 844 }); await P.emulateMedia({ colorScheme: scheme }); await P.waitForTimeout(250);
        await openCard(P, c); const o1 = await fit('open');
        await P.click(`${sel(c)} .fold-up`).catch(() => {}); await P.waitForTimeout(400); const f1 = await fit('fold');
        for (const [what, x] of [['the open card’s run line', o1], ['the folded row’s run word', f1]])
          expect(x.drawn && x.inside && !x.wide && x.ratio >= 4.5, at(`${state}, ${width} px, ${scheme}: ${what} fits the card and reads at 4.5:1 (` + JSON.stringify(x) + ')'));
        if (width === 320) await P.locator(sel(c)).screenshot({ path: join(out, `v-ran-320-${scheme}-${state.replace(/\W+/g, '-').toLowerCase()}.png`) }).catch(() => {});
      }
      await P.emulateMedia({ colorScheme: 'light', forcedColors: 'active' }); await P.waitForTimeout(200);
      const fc = await fit('fold'); await openCard(P, c); const oc = await fit('open');
      expect(fc.drawn && oc.drawn && fc.ratio >= 4.5 && oc.ratio >= 4.5, at(state + ', forced colours: the run word and line are still drawn and read (' + JSON.stringify([fc, oc]) + ')'));
      await P.emulateMedia({ forcedColors: 'none', colorScheme: 'light' }); await P.setViewportSize({ width: 390, height: 844 }); await P.waitForTimeout(200);
      };
      await measure('Recorded, not run');
      // Claude's side, for real: answered, then ran, then sync, read by the page as a live record.
      const step = (...a) => { const x = py(...a); if (!x.ok) problems.push(at('supersteward.py ' + a[0] + ' failed: ' + tailOf(x))); return x.ok; };
      if (!step('answered', d, '--db', exportDb(d), '--no-cost') || !step('ran', d, '--card', id) || !step('sync', d)) return;
      put('progress', 'now', progNow(d)); await P.waitForTimeout(1500);
      const g2 = await row();
      expect(/^Ran /.test(g2.run) && /^Sent /.test(g2.fold) && /Ran /.test(g2.heard), at('once Claude records the run, the row says Ran, and the answer is still Sent (' + JSON.stringify(g2) + ')'));
      await P.click(`${sel(c)} .fold-up`).catch(() => {}); await P.waitForTimeout(400);
      await P.locator(sel(c)).screenshot({ path: join(out, 'v-ran-folded.png') }).catch(() => {});
      await measure('Ran');
      if (!step('ran', d, '--card', id, '--failed', 'The test server was down') || !step('sync', d)) return;
      put('progress', 'now', progNow(d)); await P.waitForTimeout(1500); await openCard(P, c);
      const g3 = await row();
      expect(g3.run === 'Didn’t run' && /The test server was down/.test(g3.line) && g3.shown, at('a run that failed says so, with Claude’s reason on the card (' + JSON.stringify(g3) + ')'));
      await P.locator(sel(c)).screenshot({ path: join(out, 'v-ran-failed.png') }).catch(() => {});
      await measure('Didn’t run');
      // A mark for another answer says nothing about this one.
      const prog = progNow(d); prog.ran[id] = { ...prog.ran[id], ok: true, hash: 'not-this-one' }; prog.seq += 1000;
      put('progress', 'now', prog); await P.waitForTimeout(1500);
      const g4 = await row();
      expect(g4.run === 'Recorded, not run' && /Recorded, not run/.test(g4.line) && !/down|Ran /.test(g4.line), at('a run recorded for another answer leaves this one Recorded, not run (' + JSON.stringify(g4) + ')'));
      // Needs changes sets nothing going: no word about running it, before or after it goes.
      await openCard(P, c); await P.click(`${sel(c)} [data-act="choose"][data-choice="changes"]`); await P.waitForTimeout(1500);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      if (!/^Sent /.test((await row()).fold)) { await P.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await P.waitForTimeout(1800); }
      const g5 = await row();
      expect(/^Sent /.test(g5.fold) && !g5.run && !/run/i.test(g5.heard), at('Needs changes sets nothing going, so its row says nothing about running (' + JSON.stringify(g5) + ')'));
      if (o) {
        await openCard(P, o); await P.click(`${sel(o)} [data-act="verdict"][data-v="none"]`); await P.waitForTimeout(1500);
        await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
        if (!/^Sent /.test(await foldWord(P, o))) { await P.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await P.waitForTimeout(1800); }
        const n = await P.evaluate(s => document.querySelector(s + ' .fold-n')?.textContent || '', sel(o));
        expect(/^Sent /.test(await foldWord(P, o)) && !n, at('None of these sets nothing going (' + JSON.stringify(n) + ')'));
      }
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // C6: after an option with a note was removed and the reviewer answered again, what goes, its hash and the card it
  // names agree.
  await dbFlow('r3-removed', FRESH_SEED, async ({ open, serve, recs, at }) => {
    const txt = cards.find(c => c.mode === 'one' && c.options.filter(o => o.type === 'text').length >= 2);
    if (!txt) return skipped.add('a one-pick card with two text options for a removed option');
    const [t1, t2] = txt.options, P = await open();
    await openCard(P, txt); await pickIn(P, txt, t1);
    await P.click(`${tileSel(txt, t2)} [data-act="note-toggle"]`); await P.fill(`${tileSel(txt, t2)} .tile-note textarea`, 'Warmer reads better');
    await P.waitForTimeout(1500);
    let data;
    try { data = rebuild(r => { const k = r.cards.find(k => k.id === txt.id); k.options = k.options.filter(o => o.id !== t2.id); if (k.pick === t2.id) k.pick = t1.id; }); } catch (e) { return problems.push(at(String(e.message))); }
    serve(data); await P.reload(); await P.waitForTimeout(1500);
    await openCard(P, txt); await pickIn(P, txt, t1); await P.waitForTimeout(300); await pickIn(P, txt, t1); await P.waitForTimeout(1500);   // picked again, on the card as it is now
    await P.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await P.waitForTimeout(1500);
    const m = (await log(P)).sent[0] || '', r = recs().find(x => x.sub === subOf(m)), e = r && r.entries[txt.id], sig = data.cards.find(k => k.id === txt.id).sig;
    expect(!!e && e.hash === answerHashN({ ...e.state, seen: { sig: e.sig } }) && !Object.keys(e.state.notes || {}).includes(t2.id) && e.sig === sig,
      at('C6: after an option with a note was removed and the reviewer answered again, what goes, its hash and the card it names agree (' + JSON.stringify(e && { hash: e.hash, notes: e.state.notes, sig: e.sig === sig }) + ')'));
  });
  // C6: a card's words are its words: "Remove *.log?" and "Remove .log?" are two questions with two signatures.
  if (runFlow('r3-sig') && cards.length) {
    flowsRun.push('r3-sig');
    let a = null, b = null;
    try { a = rebuild(r => { r.cards[0].title = 'Remove *.log?'; }); b = rebuild(r => { r.cards[0].title = 'Remove .log?'; }); } catch (e) { problems.push('r3-sig: ' + String(e.message)); }
    if (a && b) expect(!!a.cards[0].sig && a.cards[0].sig !== b.cards[0].sig, 'r3-sig: C6: “Remove *.log?” and “Remove .log?” get different signatures');
  }
  // C7: the hash the page saves is supersteward.py's (the vectors above): notes holding a separator, notes split across
  // options, and a film's moment written in other digits, which is a note.
  {
    const tc = cards.find(c => pickable(c) && c.options.filter(o => o.type === 'text').length >= 2);
    if (tc) {
      const [t1, t2] = tc.options, sig = tc.sig || '', st = { picks: [], verdict: '', note: '', notes: { [t1.id]: 'one\u0002' + t2.id + '=two' }, useNote: false, seen: { sig } };
      const seed = { answers: { ...FRESH_SEED.answers, [tc.key]: { v: 3, round: DATA.round.id, card: tc.id, ...st, rev: 1, hash: answerHashN(st), by: 'seed', writes: { seed: 1 }, updatedAt: T } } };
      await dbFlow('r3-hash', seed, async ({ open, doc, at }) => {
        const P = await open();
        await fillNote(P, tc, 'A note'); await P.waitForTimeout(1500);
        const d1 = doc('answers', tc.key);
        await P.fill(`${tileSel(tc, t1)} .tile-note textarea`, 'one');
        await P.click(`${tileSel(tc, t2)} [data-act="note-toggle"]`); await P.fill(`${tileSel(tc, t2)} .tile-note textarea`, 'two'); await P.waitForTimeout(1500);
        const d2 = doc('answers', tc.key);
        await P.fill(noteTa(tc), 'At \u0661 s of \u0662 s:'); await P.waitForTimeout(1500);
        const d3 = doc('answers', tc.key), okH = d => !!d && d.hash === answerHashN(d);
        expect(okH(d1) && okH(d2) && okH(d3) && d1.hash !== d2.hash && noteTextN(d3.note) !== '', at('C7: the hash the page saves is supersteward.py’s, for notes holding a separator, notes split across options, and a moment in other digits (' + JSON.stringify([d1 && d1.hash, d2 && d2.hash, d3 && d3.hash]) + ')'));
      });
    } else skipped.add('a pickable card with two text options for the hash');
  }
  // P2: what goes to Comments is plain text: other line breaks become line breaks (indented like the rest) and
  // direction controls are dropped; a text option is kept with its full text.
  await dbFlow('r3-text', FRESH_SEED, async ({ open, recs, at }) => {
    const c = noneCard, tc = cards.find(k => pickable(k) && k.options.some(o => o.type === 'text'));
    if (!c || !tc) return skipped.add('a card with nothing to pick and one with text options for plain text');
    const P = await open();
    await fillNote(P, c, 'First line\u2028# Heading\u2029Third\u202E reversed\u2066 isolate\u2069\u200F end');
    await openCard(P, tc); await pickIn(P, tc, firstOf(tc)); await P.waitForTimeout(1500);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
    const m = (await log(P)).sent[0] || '', r = recs().find(x => x.sub === subOf(m)), e = r && r.entries[tc.id];
    const texts = tc.options.filter(o => o.type === 'text');
    expect(!/[\u2028\u2029\u0085\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/.test(m) && m.includes('\n    # Heading'), at('P2: other line breaks in a note become indented line breaks in Comments, and direction controls are dropped (' + JSON.stringify((blocksOf(m)[c.id] || []).join(' / ').slice(0, 120)) + ')'));
    expect(!!e && all(texts, o => ((e.card.options || []).find(x => x.id === o.id) || {}).text === o.text), at('P2: a send keeps each text option’s full text, as shown'));
  });
  // P2, E2: What's left shows each answer still to go as it is now, in full; Tab goes from What's left into its list,
  // then its Don't send the rest, then the bar's actions, then Send; Don't send the rest leaves focus on Send. A change
  // that doesn't save brings Retry and Show, so the bar's actions are there to measure.
  await dbFlow('r3-left', FRESH_SEED, async ({ open, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for What’s left');
    const P = await open();
    await fillLong(P, cs);
    // Before any send: the words and What goes beside Send, the glyph on the words' line and the bar no taller than
    // what it holds (the owner's tidy must not cost the usual state).
    const b0 = await barShape(P);
    expect(b0.glyph <= 1 && b0.h <= b0.fit + 1, at('on a phone the bar’s glyph sits on its words’ line, and the bar is no taller than what it holds (' + JSON.stringify(b0) + ')'));
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
    await P.evaluate(() => { window.__failDraft = true; });
    await openCard(P, cs[1]); await P.fill(noteTa(cs[1]), 'Do not deploy'); await P.waitForTimeout(2600);
    const b1 = await barShape(P);
    expect(b1.acts >= 1 && b1.glyph <= 1 && b1.level <= 1.5, at('a send cut short: the glyph on the words’ first line, and that line level with Send (' + JSON.stringify(b1) + ')'));
    expect(b1.offSend === 0, at('a tap anywhere on Send never lands on an action: no action’s tap area reaches over it (' + JSON.stringify(b1) + ')'));
    // Each of the bar's actions takes a tap anywhere on its words, top to bottom: the tap area of one wrapped below
    // never covers it.
    // Sampled across the words as well as down them (a 3 × 3 grid inside each); over no actions it checks nothing.
    await P.click('#what'); await P.waitForTimeout(200);     // What's left open: its Don't send the rest, at its end, is measured too
    await P.evaluate(() => document.querySelector('#whatgoes [data-act="drop-rest"]')?.scrollIntoView({ block: 'nearest' })); await P.waitForTimeout(100);
    const taps = await P.evaluate(() => { const bs = [...document.querySelectorAll('#sendbar #what, #sendbar #baracts .act, #sendbar #whatgoes [data-act="drop-rest"]')].filter(b => !b.hidden && b.getClientRects().length);
      return { n: bs.length, covered: bs.filter(b => { const r = b.getBoundingClientRect(), k = Math.max(2, parseFloat(getComputedStyle(b).borderTopLeftRadius) || 0), xs = [r.left + k, r.left + r.width / 2, r.right - k], ys = [r.top + 1, r.top + r.height / 2, r.bottom - 1];   // inside its rounded corners
        return !xs.every(x => ys.every(y => b.contains(document.elementFromPoint(x, y)))); }).map(b => b.textContent.trim()) }; });
    const covered = taps.covered;
    expect(taps.n >= 4 && !covered.length, at('E2: no action in the bar lies under another’s tap area (' + taps.n + ' actions)' + (covered.length ? ': ' + covered.join(', ') : '')));
    await P.keyboard.press('Escape'); await P.waitForTimeout(150);
    // What's left under the words, the actions in one row under it (the owner, round 7: buttons with intention). The
    // quiet ones are words and an icon in the second ink on no fill, no edge, in Send's height and corner; Send is the only
    // filled button in the bar.
    await P.mouse.move(1, 1); await P.waitForTimeout(150);   // no hover on any of them
    const lay = await P.evaluate(() => {
      const col = v => { const i = document.createElement('i'); i.style.color = v; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
      const msg = document.querySelector('#barmsg').getBoundingClientRect(), what = document.querySelector('#what'), wr = what.getBoundingClientRect(), send = document.querySelector('#send'), sc = getComputedStyle(send), sr = send.getBoundingClientRect();
      const bs = [...document.querySelectorAll('#sendbar #baracts .act')].filter(b => !b.hidden && b.getClientRects().length);
      const filled = [...document.querySelectorAll('#sendbar button')].filter(b => !b.hidden && b.getClientRects().length && b !== send).filter(b => { const c = getComputedStyle(b).backgroundColor; return c === sc.backgroundColor; }).map(b => b.textContent.trim());
      return { under: wr.top >= msg.bottom - 1, lead: bs.length ? Math.round(((bs[0].dataset.tier === '3' ? bs[0].querySelector('svg') : bs[0]).getBoundingClientRect().left - msg.left) * 10) / 10 : 99, tops: bs.map(b => Math.round(b.getBoundingClientRect().top)), below: bs.every(b => b.getBoundingClientRect().top >= wr.bottom - 13), filled, ink2: col('var(--ink-2)'),
        bs: bs.map(b => { const c = getComputedStyle(b); return { t: b.textContent.trim(), tier: b.dataset.tier, icon: (b.querySelector(':scope > svg use') || { getAttribute: () => '' }).getAttribute('href'), bg: c.backgroundColor, edge: parseFloat(c.borderTopWidth) + (/inset/.test(c.boxShadow) ? 1 : 0), col: c.color, h: Math.round(b.getBoundingClientRect().height), rad: parseFloat(c.borderTopLeftRadius), fs: parseFloat(c.fontSize) }; }),
        send: { h: Math.round(sr.height), rad: parseFloat(sc.borderTopLeftRadius) } }; });
    expect(lay.under && lay.bs.length >= 1 && lay.below && lay.tops.every(t => Math.abs(t - lay.tops[0]) <= 1) && Math.abs(lay.lead) <= 1, at('What’s left sits under the words and the actions in one row under it, the first one’s edge (or a quiet one’s icon) on the words’ edge (' + JSON.stringify({ under: lay.under, below: lay.below, tops: lay.tops, lead: lay.lead }) + ')'));
    const quiet = lay.bs.filter(x => x.tier === '3');
    expect(quiet.length >= 1 && quiet.every(x => (x.bg === 'rgba(0, 0, 0, 0)' || x.bg === 'transparent') && !x.edge && x.col === lay.ink2 && /^#i-/.test(x.icon) && x.h === lay.send.h && x.rad === lay.send.rad && x.fs === 14) && !lay.filled.length,
      at('a quiet action is its icon and words in the second ink, no fill or edge, in Send’s height and corner; Send is the only filled button (' + JSON.stringify(lay) + ')'));
    await P.locator('#sendbar .inner').screenshot({ path: join(out, 'r3-left-bar.png') }).catch(() => {});
    await P.click('#what'); await P.waitForTimeout(200);
    const now = (await P.locator('#whatgoes .now').allTextContents().catch(() => [])).join(' | ');
    await P.keyboard.press('Escape');
    // The change saves once the db answers: Retry and Show go, and the bar's only way on is Send.
    await P.evaluate(() => { window.__failDraft = false; }); await P.click('#baracts [data-act="bar-retry"]').catch(() => {}); await P.waitForTimeout(1800);
    const gone = await P.locator('#baracts .act').count();
    expect(!gone, at('once the change saves, the bar holds no action beside Send (' + gone + ')'));
    expect(/Do not deploy/.test(now), at('P2: What’s left shows an answer still to go as it is now, note included, when only its note changed (' + JSON.stringify(now.slice(0, 160)) + ')'));
    await P.focus('#what'); await P.keyboard.press('Enter'); await P.waitForTimeout(200);
    const order = [];
    for (let i = 0; i < 10; i++) {
      await P.keyboard.press('Tab');
      const x = await P.evaluate(() => { const a = document.activeElement; return a.id === 'send' ? 'send' : a.dataset.act === 'drop-rest' || (a.dataset.act || '').startsWith('bar-') ? a.dataset.act : a.closest('#whatgoes') ? 'list' : a.id || a.tagName; });
      order.push(x); if (x === 'send') break;
    }
    expect(order[0] === 'list' && order.includes('drop-rest') && order.indexOf('drop-rest') > order.lastIndexOf('list') && order.indexOf('send') === order.indexOf('drop-rest') + 1,
      at('E2: Tab goes from What’s left into its list, then to Don’t send the rest, then Send (' + order.join(' → ') + ')'));
    await P.keyboard.press('Shift+Tab'); await P.waitForTimeout(100);
    const onLink = await P.evaluate(() => (document.activeElement || {}).dataset?.act);
    // It asks first (0.7), Keep focused; Shift+Tab reaches Don't send, and Enter there does it.
    const actNow = () => P.evaluate(() => (document.activeElement || {}).dataset?.act);
    await P.keyboard.press('Enter'); await P.waitForTimeout(250);
    const onKeep = await actNow(); await P.keyboard.press('Shift+Tab'); await P.waitForTimeout(100);
    const onYes = await actNow(); await P.keyboard.press('Enter'); await P.waitForTimeout(1800);
    const f = await P.evaluate(() => { const a = document.activeElement; return a && (a.id || a.dataset.act || a.tagName); });
    expect(onLink === 'drop-rest' && onKeep === 'drop-no' && onYes === 'drop-yes' && f === 'send', at('E2: Don’t send the rest asks first, Keep focused; Don’t send, done, leaves focus on Send (' + JSON.stringify([onLink, onKeep, onYes, f]) + ')'));
  });
  // P2: Show and Retry for a change that didn't save stay in the bar whatever else it says; a retry of the first read
  // that never answers gives way to the next, and the answers load.
  await dbFlow('r3-bar-access', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for the bar’s recovery');
    const P = await open();
    await P.evaluate(() => { window.__noSession = true; document.dispatchEvent(new Event('visibilitychange')); }); await P.waitForTimeout(500);
    await P.evaluate(() => { window.__failWrites = true; });
    await pickIn(P, c, firstOf(c)); await P.waitForTimeout(2000);
    const acts = await P.locator('#baracts [data-act]').evaluateAll(bs => bs.filter(b => b.getClientRects().length).map(b => b.dataset.act)), b0 = await barText(P);
    expect(acts.includes('bar-show') && acts.includes('bar-retry'), at('P2: with Comments unavailable, a change that didn’t save still offers Show and Retry (' + JSON.stringify({ acts, bar: b0 }) + ')'));
    expect((b0.match(/[.!?](?=\s|$)/g) || []).length <= 2, at('D2: the bar says one thing at a time, in two sentences at most, however much is going on (' + JSON.stringify(b0) + ')'));
    const Q = await open('plan=fail,hang');
    await Q.waitForTimeout(21000);
    const b = await barText(Q);
    expect(!/haven’t loaded yet|Loading your saved answers/.test(b), at('P2: a retry of the first read that never answers gives way to the next, and the answers load (' + JSON.stringify(b) + ')'));
    // The plan above is used up by the first read and its fallback, so the first retry is healthy (§D). A retry that
    // itself hangs (R17) needs fail, fail, hang, ok.
    const Q2 = await open('plan=fail,fail,hang,ok');
    await Q2.waitForTimeout(21000);
    const b2 = await barText(Q2), plan2 = await Q2.evaluate(() => (window.__queryPlan || []).length);
    expect(!/haven’t loaded yet|Loading your saved answers/.test(b2) && plan2 === 0, at('R17: a retry that itself never answers gives way to the next, and the answers load (' + JSON.stringify({ bar: b2, unread: plan2 }) + ')'));
  });
  // P3, E2: three answers to choose between, one chosen, says two more remain; each choice is named by what it is about.
  {
    const tc = cards.find(c => c.mode === 'one' && c.options.filter(o => o.type === 'text').length >= 2);
    if (tc) {
      const [t1, t2] = tc.options, sig = tc.sig || '', st = { picks: [t1.id], verdict: '', note: 'Mine', notes: { [t1.id]: 'Mine on it' }, useNote: false, seen: { sig } };
      const seed = { answers: { ...FRESH_SEED.answers, [tc.key]: { v: 3, round: DATA.round.id, card: tc.id, ...st, conflict: { picks: { picks: [t2.id], verdict: '' }, note: 'Theirs', notes: { [t1.id]: 'Theirs on it' } }, rev: 2, hash: answerHashN(st), by: 'seed', writes: { seed: 2 }, updatedAt: T } } };
      await dbFlow('r3-count', seed, async ({ open, at }) => {
        const P = await open(); await openCard(P, tc);
        const names = (await P.locator(`${sel(tc)} .conflict [data-act="conflict"]`).allTextContents()).map(n => n.trim());
        await P.click(`${sel(tc)} .conflict [data-act="conflict"][data-field="note"][data-side="this"]`); await P.waitForTimeout(300);
        const said = ((await P.locator('#say').textContent()) || '').trim();
        expect(said === 'Chosen. 2 more to choose.', at('P3: one of three choices made says two more remain (' + JSON.stringify(said) + ')'));
        expect(names.length >= 6 && new Set(names).size === names.length && names.some(n => /note on “/.test(n)), at('E2: each choice is named by what it is about, so no two read alike (' + JSON.stringify(names) + ')'));
      });
    } else skipped.add('a one-pick card with two text options for three choices');
  }
  // P3: a toast that comes in the moment between two others waits its turn: none replaces another within a second.
  await dbFlow('r3-toast', FRESH_SEED, async ({ open, at }) => {
    const ks = cards.filter(pickable).slice(0, 3); if (ks.length < 3) return skipped.add('three pickable cards for toasts');
    const P = await open(), later = k => `${sel(k)} [data-act="verdict"][data-v="later"]`;
    await P.evaluate(() => { const t = document.getElementById('toast'); window.__shows = []; new MutationObserver(() => window.__shows.push(performance.now())).observe(t, { childList: true }); });
    await openCard(P, ks[0]); await P.click(later(ks[0])); await P.waitForTimeout(300);
    await openCard(P, ks[1]); await P.click(later(ks[1])); await P.waitForTimeout(300);           // waits its turn
    await openCard(P, ks[2]);
    // The moment the first goes (the pause before the second shows), a third comes.
    await P.evaluate(s3 => { const t = document.getElementById('toast'), mo = new MutationObserver(() => { if (!t.classList.contains('on')) { mo.disconnect(); document.querySelector(s3)?.click(); } }); mo.observe(t, { attributes: true, attributeFilter: ['class'] }); }, later(ks[2]));
    await P.waitForTimeout(17500);
    const times = await P.evaluate(() => window.__shows), gaps = times.slice(1).map((t, i) => Math.round(t - times[i]));
    expect(times.length >= 3 && gaps.every(g => g >= 1000), at('P3: a toast that arrives as another leaves waits its turn: none replaces another within a second of showing (' + JSON.stringify(gaps) + ')'));
  });
  // E2: What goes, drawn again while a link in it has focus, keeps focus on that link.
  await dbFlow('r3-focus-what', FRESH_SEED, async ({ open, doc, put, at }) => {
    const ks = cards.filter(pickable); if (ks.length < 2) return skipped.add('two pickable cards for focus in What goes');
    const A = await open();
    await pickIn(A, ks[0], firstOf(ks[0])); await openCard(A, ks[1]); await pickIn(A, ks[1], firstOf(ks[1])); await A.waitForTimeout(1300);
    await A.click('#what'); await A.waitForTimeout(150);
    await A.focus('#whatgoes a[href="#item-' + ks[0].key + '"]');
    // Another device writes the note, as a page does (its own rev, hash and writer), not a copy edited here.
    const B = await open(); await fillNote(B, ks[1], 'From elsewhere'); await B.waitForTimeout(1500);
    const d = doc('answers', ks[1].key);
    if (!d || d.note !== 'From elsewhere') return problems.push(at('the other device’s note didn’t save (' + JSON.stringify(d && d.note) + ')'));
    await A.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await A.waitForTimeout(900);
    const f = await A.evaluate(() => { const a = document.activeElement; return a && a.closest('#whatgoes') ? a.getAttribute('href') : a && (a.id || a.tagName); });
    const redrawn = ((await A.locator('#whatgoes').textContent()) || '').includes('From elsewhere');
    expect(redrawn && f === '#item-' + ks[0].key, at('E2: What goes, drawn again while a link in it has focus, keeps focus on that link (' + JSON.stringify({ redrawn, f }) + ')'));
  });
  // E2: Retry that works takes its button away and leaves focus on Send.
  await dbFlow('r3-focus-retry', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for focus after Retry');
    const A = await open();
    await A.evaluate(() => { window.__failWrites = true; });
    await pickIn(A, c, firstOf(c)); await A.waitForTimeout(1500);
    await A.locator('#baracts [data-act="bar-retry"]').focus().catch(() => {});
    await A.evaluate(() => { window.__failWrites = false; });
    await A.keyboard.press('Enter'); await A.waitForTimeout(1500);
    const f = await A.evaluate(() => { const a = document.activeElement; return a && (a.id || a.dataset.act || a.tagName); });
    expect(f === 'send', at('E2: Retry that works leaves focus on Send, not lost with its button (' + JSON.stringify(f) + ')'));
  });
  // What a screen reader is given for an element, from Chromium's own accessibility tree: its name, its description and
  // whether it is marked invalid.
  const axOf = async (p, selector) => {
    const s = await p.context().newCDPSession(p);
    try {
      await s.send('Accessibility.enable');
      const { root } = await s.send('DOM.getDocument', { depth: 0 }), { nodeId } = await s.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      if (!nodeId) return null;
      const { nodes } = await s.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false }), n = nodes.find(x => !x.ignored) || nodes[0] || {};
      const prop = k => ((n.properties || []).find(x => x.name === k) || {}).value;
      return { name: (n.name && n.name.value) || '', description: (n.description && n.description.value) || '', invalid: String((prop('invalid') || {}).value ?? 'false') };
    } finally { await s.detach().catch(() => {}); }
  };
  // A time in a row of Work's Details (Ran, Finished, Updated) is heard once: the button says "Ran Dec 4, 8:10 PM" on its
  // own, so the row's word beside it isn't read again. Read from the accessibility tree, each row's words in order.
  await dbFlow('x-times-heard', FRESH_SEED, async ({ open, at }) => {
    if (!AX) return chromiumOnly.add('x-times-heard (the accessibility tree)');
    const P = await open('', { width: 1280, height: 900 });
    await P.evaluate(() => { location.hash = '#work'; }); await P.waitForTimeout(400);
    await P.evaluate(() => document.querySelectorAll('#view-work details.more').forEach(d => { d.open = true; })); await P.waitForTimeout(200);
    const rows = await P.evaluate(() => [...document.querySelectorAll('#view-work .facts > li, #view-work .ck > li')].filter(li => li.querySelector('.tm .vh') && !li.querySelector('li')).map((li, i) => { li.dataset.xt = i; return { i, word: li.querySelector('.tm .vh').textContent.trim() }; }));
    const cdp = await P.context().newCDPSession(P); await cdp.send('Accessibility.enable');
    const words = async (id, seen = new Set()) => {      // what the row reads: each button by its name, each text outside one as it is
      const { nodes } = await cdp.send('Accessibility.getChildAXNodes', { id }); let out = [];
      for (const n of nodes) {
        if (n.parentId !== id || seen.has(n.nodeId)) continue; seen.add(n.nodeId);
        const role = n.role && n.role.value;
        if (!n.ignored && role === 'button') { out.push(String(n.name?.value || '')); continue; }
        if (!n.ignored && role === 'StaticText') { out.push(String(n.name?.value || '')); continue; }
        if (role !== 'InlineTextBox') out = out.concat(await words(n.nodeId, seen));
      }
      return out;
    };
    const twice = [];
    for (const r of rows) {
      const { root } = await cdp.send('DOM.getDocument', { depth: 0 }), { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-xt="${r.i}"]` });
      const li = (await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })).nodes[0];
      const heard = (await words(li.nodeId)).join(' ').replace(/\s+/g, ' ').trim(), n = heard.split(r.word).length - 1;
      if (n !== 1) twice.push(heard);
    }
    await cdp.detach().catch(() => {});
    expect(rows.length >= 3 && !twice.length, at('each time in Work’s Details is heard once, with its word (' + rows.length + ' rows' + (twice.length ? ': ' + JSON.stringify(twice.slice(0, 4)) : '') + ')'));
  });
  // Every note field has a label you can see above it, which stays while you type, and a screen reader hears which
  // decision (and which option) it is for. A save that fails shows on the note whose words didn't save: its words kept,
  // Not saved beside a glyph, an edge of its own, marked invalid and described by why; the card's other notes, whose
  // words did save, aren't marked. Show takes the reviewer to that note; once it saves, all of that goes.
  await dbFlow('x-notes', FRESH_SEED, async ({ open, at }) => {
    const oc = cards.find(c => c.options.length && c.mode !== 'none' && c.options.length > 1) || null;      // a card with notes on its options
    const P = await open();
    for (const c of cards) await openCard(P, c);
    if (oc) { await P.click(`${tileSel(oc, oc.options[0])} [data-act="note-toggle"]`); await P.waitForTimeout(150); }
    const fields = await P.evaluate(() => [...document.querySelectorAll('#view-review .note textarea')].filter(t => t.getClientRects().length).map((t, i) => {
      t.dataset.xn = i;
      const title = t.closest('.dec')?.querySelector('h2.title [id^="t-"]')?.textContent.trim() || '', tile = t.closest('.tile'), opt = tile ? (tile.querySelector('.cap .label')?.textContent.trim() || '') : '';
      const ls = [...(t.labels || [])], l = ls[0], lr = l && l.getBoundingClientRect(), fr = t.closest('.field').getBoundingClientRect();
      const shown = l ? [...l.childNodes].filter(n => n.nodeType === 3 || !(n.matches && n.matches('.vh'))).map(n => n.textContent).join('').trim() : '';
      return { i, title, opt, labels: ls.length, shown, above: !!lr && lr.height > 0 && lr.bottom <= fr.top + 1 && getComputedStyle(l).visibility !== 'hidden' && !l.closest('.vh') };
    }));
    const bare = [];
    if (!AX) chromiumOnly.add('x-notes: what a screen reader hears of a note (the accessibility tree)');
    for (const f of fields) {
      const ax = AX ? await axOf(P, `[data-xn="${f.i}"]`) : null;
      if (!(f.labels === 1 && f.shown && f.above && (!AX || (ax && ax.name.includes(f.title) && (!f.opt || ax.name.includes(f.opt)))))) bare.push({ ...f, name: ax && ax.name });
    }
    expect(fields.length >= cards.length && !bare.length, at('every note field has a label you can see above it' + (AX ? ', and its name says which decision (and option) it is for' : '') + ' (' + fields.length + ' fields' + (bare.length ? ': ' + JSON.stringify(bare.slice(0, 3)) : '') + ')'));
    if (oc) await P.locator(tileSel(oc, oc.options[0])).screenshot({ path: join(out, 'x-notes-label.png') }).catch(() => {});
    // A save that fails: on an option's note when there is one, so the card's own note (its words saved) is there to compare.
    const c1 = oc || noneCard || cards[0], c2 = cards.find(c => c !== c1) || null;
    const t1 = oc ? `${tileSel(oc, oc.options[0])} .note textarea` : noteTa(c1);
    const look = sel => P.evaluate(s => {
      const t = document.querySelector(s), box = t.closest('.note'), st = box.querySelector('.state');
      const g = [...box.querySelectorAll('.note-foot svg')].find(x => x.getClientRects().length && !x.closest('button'));
      return { value: t.value, state: (st ? st.textContent : '').trim(), glyph: !!g, edge: getComputedStyle(t.closest('.field')).borderTopColor, focused: document.activeElement === t };
    }, sel);
    await P.evaluate(() => { window.__failWrites = true; });
    await P.fill(t1, 'Words the db never took'); await P.waitForTimeout(2600);
    await P.evaluate(() => document.activeElement && document.activeElement.blur()); await P.waitForTimeout(150);
    const bad = await look(t1), badAx = AX ? await axOf(P, t1) : null, ok = c2 ? await look(noteTa(c2)) : null, okAx = c2 && AX ? await axOf(P, noteTa(c2)) : null, ownAx = oc && AX ? await axOf(P, noteTa(oc)) : null;
    for (const scheme of ['light', 'dark']) { await P.emulateMedia({ colorScheme: scheme }); await P.locator(oc ? `${tileSel(oc, oc.options[0])} .note` : noteBox(c1)).screenshot({ path: join(out, 'x-notes-unsaved-' + scheme + '.png') }).catch(() => {}); }
    await P.emulateMedia({ colorScheme: 'light' });
    expect(bad.value === 'Words the db never took' && /^Not saved/.test(bad.state) && bad.glyph, at('a note that didn’t save keeps its words and says Not saved beside a glyph (' + JSON.stringify(bad) + ')'));
    if (AX) expect(!!badAx && badAx.invalid === 'true' && /Not saved/.test(badAx.description), at('a screen reader hears that note as invalid, described by why (' + JSON.stringify(badAx) + ')'));
    expect(!!ok && bad.edge !== ok.edge, at('the note that didn’t save has an edge apart from a saved note’s (' + JSON.stringify([bad.edge, ok && ok.edge]) + ')'));
    if (AX) expect(!okAx || okAx.invalid !== 'true', at('a note on another card isn’t marked invalid (' + JSON.stringify(okAx) + ')'));
    if (ownAx) expect(ownAx.invalid !== 'true' && !/Not saved/.test(ownAx.description), at('the card’s own note, whose words did save, isn’t marked invalid or described as not saved: only the note that didn’t is (' + JSON.stringify(ownAx) + ')'));
    // Only the note that didn't save says so: no other note on the page, its own card's included, shows Not saved, the
    // warning glyph or the warning tone, so the reviewer never has to tell them apart by the edge's colour alone.
    const others = await P.evaluate(s => [...document.querySelectorAll('#view-review .note')].filter(b => b.getClientRects().length && !b.contains(document.querySelector(s))).map(b => {
      const st = b.querySelector('.state'), g = st && [...st.querySelectorAll('svg')].some(x => x.getClientRects().length);
      return { item: b.dataset.item, opt: b.dataset.opt || '', state: (st ? st.textContent : '').trim(), glyph: !!g, tone: !!(st && st.dataset.tone) };
    }).filter(x => /Not saved/.test(x.state) || x.glyph || x.tone), t1);
    expect(!others.length, at('only the note that didn’t save says Not saved with the glyph; every other note, the same card’s included, says neither (' + JSON.stringify(others.slice(0, 3)) + ')'));
    await P.click('#baracts [data-act="bar-show"]'); await P.waitForTimeout(800);
    const went = await look(t1);
    expect(went.focused, at('Show takes the reviewer to the note that didn’t save, not only to its card (' + await P.evaluate(() => { const a = document.activeElement; return a ? a.tagName + '.' + a.className + (a.dataset.act ? '[' + a.dataset.act + ']' : '') : ''; }) + ')'));
    await P.evaluate(() => { window.__failWrites = false; });
    await P.click('#baracts [data-act="bar-retry"]'); await P.waitForTimeout(1600);
    await P.evaluate(() => document.activeElement && document.activeElement.blur()); await P.waitForTimeout(150);
    const after = await look(t1), afterAx = AX ? await axOf(P, t1) : null;
    expect(after.state === 'Saved' && !after.glyph && (!AX || (!!afterAx && afterAx.invalid !== 'true' && !/Not saved/.test(afterAx.description))) && !!ok && after.edge === ok.edge,
      at('once it saves, the note says Saved, and the glyph, the mark and the edge go (' + JSON.stringify([after, afterAx]) + ')'));
    // A save that fails while no note's words differ (only a pick, a verdict or Use my note didn't save): the open card
    // says Not saved yet beside the glyph, in the warning tone, on a line of the card's own, so Show never lands on a card
    // that looks saved; no note is marked or described as not saved, its words having saved. Once it saves, the line goes.
    const pc = cards.find(c => c !== c1 && pickable(c) && c.mode !== 'none') || null;
    const cardLine = c => P.evaluate(s => {
      const body = document.querySelector(s + ' > .dec-body');
      const all = [...body.querySelectorAll('*')].filter(e => !e.closest('.note, .vh, h2') && e.getClientRects().length && /^Not saved/.test(e.textContent.trim()) && !e.querySelector('*:not(svg):not(svg *):not(span)'));
      const ls = all.filter(e => !all.some(a => a !== e && a.contains(e)));      // each line once, by its outermost element
      const l = ls[0], g = l && [...l.querySelectorAll('svg')].some(x => x.getClientRects().length);
      const notes = [...body.querySelectorAll('.note')].map(b => ({ opt: b.dataset.opt || '', state: (b.querySelector('.state')?.textContent || '').trim(), invalid: b.querySelector('textarea')?.getAttribute('aria-invalid') || '' }));
      return { text: l ? l.textContent.trim() : '', glyph: !!g, warn: !!(l && l.closest('[data-tone=warn]')), lines: ls.length, notes, said: [...body.querySelectorAll('*')].filter(e => e.getClientRects().length && !e.children.length && /Trying again/.test(e.textContent)).length };
    }, sel(c));
    if (!pc) skipped.add('a pickable card for a pick that didn’t save');
    else {
      await openCard(P, pc);
      await P.evaluate(() => { window.__failWrites = true; });
      await pickIn(P, pc, firstOf(pc)); await P.waitForTimeout(2600);
      const pf = await cardLine(pc);
      await P.locator(sel(pc)).screenshot({ path: join(out, 'x-notes-pick-unsaved.png') }).catch(() => {});
      expect(pf.lines === 1 && /^Not saved yet/.test(pf.text) && pf.glyph && pf.warn, at('a pick that didn’t save: the open card says Not saved yet beside the glyph, in the warning tone, once (' + JSON.stringify(pf) + ')'));
      expect(pf.notes.every(n => !/Not saved/.test(n.state) && n.invalid !== 'true'), at('a pick that didn’t save marks no note as not saved: their words saved (' + JSON.stringify(pf.notes) + ')'));
      // The db then refuses for good: nothing on the card goes on saying it is trying again; it says Not saved.
      await P.evaluate(() => { window.__failWrites = false; window.__denyWrites = true; });
      await P.click('#baracts [data-act="bar-retry"]'); await P.waitForTimeout(1600);
      const pd = await cardLine(pc);
      expect(pd.lines === 1 && /^Not saved/.test(pd.text) && !pd.said, at('refused for good after that, the card says Not saved and no longer Trying again (' + JSON.stringify(pd) + ')'));
    }
  });
  // A save that fails on a note that isn't the card's first (its own note, under the options' notes), while another
  // card's save is refused for good: the note that didn't save says Not saved, and nothing on the page goes on saying it
  // is trying again (the page tries no more).
  await dbFlow('x-notes-refused', FRESH_SEED, async ({ open, at }) => {
    const oc = cards.find(c => c.options.length && c.mode !== 'none' && c.options.length > 1) || null;
    if (!oc) return skipped.add('a card with notes on its options, refused after a failed save');
    const P = await open(); await openCard(P, oc);
    const t1 = noteTa(oc);
    await P.evaluate(() => { window.__failWrites = true; });
    await P.fill(t1, 'Words the db never took'); await P.waitForTimeout(5000);       // failed twice: the next try is 6 s away
    const other = cards.find(c => c !== oc && pickable(c));
    if (!other) return skipped.add('a second pickable card, refused while the first waits to try again');
    await P.evaluate(() => { window.__failWrites = false; window.__denyWrites = true; });
    await openCard(P, other); await pickIn(P, other, firstOf(other)); await P.waitForTimeout(1500);
    const r = await P.evaluate(s => ({ state: (document.querySelector(s).closest('.note').querySelector('.state')?.textContent || '').trim(), readonly: !!document.querySelector('.readonly'),
      trying: [...document.querySelectorAll('#view-review *')].filter(e => e.getClientRects().length && !e.children.length && /Trying again/.test(e.textContent)).map(e => e.className) }), t1);
    expect(r.readonly && /^Not saved/.test(r.state) && !/Trying again/.test(r.state) && !r.trying.length, at('refused for good after a failed save, the note says Not saved and nothing still says Trying again (' + JSON.stringify(r) + ')'));
  });
  // E2: Improve's Try again keeps focus in its panel.
  await dbFlow('r3-focus-tidy', FRESH_SEED, async ({ open, at }) => {
    const c = noneCard || cards[0], box = noteBox(c), A = await open();
    await fillNote(A, c, 'please make it calmer'); await A.evaluate(() => { window.__truncSample = true; });
    await A.click(`${box} [data-act="tidy"]`); await A.waitForTimeout(700);
    await A.focus(`${box} [data-act="tidy-retry"]`); await A.keyboard.press('Enter'); await A.waitForTimeout(300);
    const f = await A.evaluate(b => { const a = document.activeElement; return a && a.closest(b + ' .tidy') ? a.dataset.act : a && (a.id || a.tagName); }, box);
    expect(f === 'tidy-keep' || f === 'tidy-retry', at('E2: Improve’s Try again keeps focus in its panel (' + JSON.stringify(f) + ')'));
  });
  // Improve shows which words it changed before the reviewer takes it: each change once, the words it removes struck
  // through and before the words it adds, underlined; each named to a screen reader; how many changes, with a key in
  // words, shown and said once. Use this puts the rewrite's plain words in the note, and only those are saved.
  await dbFlow('x-improve', FRESH_SEED, async ({ open, doc, at }) => {
    const c = noneCard || cards[0], box = noteBox(c), P = await open();
    const mine = 'please make the dark one less grey and the light one warmer', theirs = 'Please make the dark one lighter and the light one warmer';
    await P.evaluate(() => { window.__heard = []; for (const id of ['say', 'toast']) { const s = document.getElementById(id); new MutationObserver(() => { const t = s.textContent.trim(); if (t) window.__heard.push(t); }).observe(s, { childList: true, characterData: true, subtree: true }); } });
    await P.evaluate(t => { window.__rewrite = t; }, theirs);
    await fillNote(P, c, mine); await P.waitForTimeout(200);
    const improve = async () => {
      await P.click(`${box} [data-act="tidy"]`); await P.locator(`${box} [data-act="tidy-use"]:not([disabled])`).waitFor({ timeout: 4000 }); await P.waitForTimeout(150);
      return P.evaluate(b => {
        const panel = document.querySelector(b + ' .tidy'), t = panel.querySelector('.tidy-text');
        const text = (el, skip) => { let s = ''; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (!n.parentElement.closest(skip)) s += n.textContent; return s; };
        const probe = v => { const i = document.createElement('i'); i.style.color = v; document.body.appendChild(i); const c = getComputedStyle(i).color; i.remove(); return c; };
        const dels = [...t.querySelectorAll('del')], ins = [...t.querySelectorAll('ins')], cs = e => getComputedStyle(e);
        const seen = [...panel.querySelectorAll('*')].filter(e => e.getClientRects().length && !e.closest('.vh, .tidy-text, .row')).map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('')).join(' ').replace(/\s+/g, ' ').trim();
        return { now: text(t, '.vh, del').replace(/\s+/g, ' ').trim(), del: dels.map(d => text(d, '.vh').trim()), ins: ins.map(d => text(d, '.vh').trim()),
          named: dels.every(d => /^removed\b/i.test(d.textContent.trim())) && ins.every(d => /^added\b/i.test(d.textContent.trim())),
          struck: dels.every(d => cs(d).textDecorationLine.includes('line-through') && cs(d).color === probe('var(--bad)')), under: ins.every(d => cs(d).textDecorationLine.includes('underline')),
          order: [...t.querySelectorAll('del, ins')].map(e => e.tagName[0]).join(''), seen };
      }, box);
    };
    const d = await improve();
    for (const scheme of ['light', 'dark']) { await P.emulateMedia({ colorScheme: scheme }); await P.locator(`${box} .tidy`).screenshot({ path: join(out, 'x-improve-' + scheme + '.png') }).catch(() => {}); }
    await P.emulateMedia({ colorScheme: 'light' });
    expect(d.now === theirs, at('the rewrite reads as Claude wrote it, once the removed words are left out (' + JSON.stringify(d.now) + ')'));
    expect(JSON.stringify(d.del) === '["please","less grey"]' && JSON.stringify(d.ins) === '["Please","lighter"]' && d.order === 'DIDI', at('each change shows once, the words it removes before the words it adds (' + JSON.stringify(d) + ')'));
    expect(d.struck && d.under, at('removed words are struck through in the danger colour and added words underlined, so colour isn’t alone (' + JSON.stringify(d) + ')'));
    expect(d.named, at('a screen reader hears which words are removed and which are added'));
    expect(/\b2 changes\b/.test(d.seen) && /Removed/.test(d.seen) && /Added/.test(d.seen), at('the panel says how many changes, with a key in words (' + JSON.stringify(d.seen) + ')'));
    const heard = await P.evaluate(() => window.__heard);
    expect(heard.filter(t => /\b2 changes\b/.test(t)).length === 1, at('a screen reader hears how many changes, once, in one sentence (' + JSON.stringify(heard) + ')'));
    await P.click(`${box} [data-act="tidy-use"]`); await P.waitForTimeout(1300);
    const v = await P.inputValue(noteTa(c)), saved = doc('answers', c.key);
    expect(v === theirs && !!saved && saved.note === theirs, at('Use this puts the rewrite’s plain words in the note, and saves them unmarked (' + JSON.stringify([v, saved && saved.note]) + ')'));
    // The same words back: nothing to mark, and it says so.
    const same = await improve();
    expect(!same.del.length && !same.ins.length && /No changes/.test(same.seen) && same.now === theirs, at('a rewrite that changes nothing says so (' + JSON.stringify(same) + ')'));
  });
  // E2: losing live updates is said at once; on Reconnect, focus goes to the line that shows (at 1024 px, beside the tabs).
  await dbFlow('r3-reconnect', FRESH_SEED, async ({ open, at }) => {
    const W = await open('', { width: 1024, height: 800 });
    await W.evaluate(() => window.__breakWatch()); await W.waitForTimeout(400);
    const said = ((await W.locator('#say').textContent()) || '').trim();
    await W.locator('.upd [data-act="relive"]:visible').first().focus(); await W.keyboard.press('Enter'); await W.waitForTimeout(800);
    const f = await W.evaluate(() => { const a = document.activeElement; return !!a && a.classList.contains('upd') && a.getClientRects().length > 0; });
    expect(/^Live updates stopped/.test(said) && f, at('E2: losing live updates is said at once, and on Reconnect focus goes to the line that shows (' + JSON.stringify({ said, visibleFocus: f }) + ')'));
  });
  // D1: a Decide later held back (the card holds two answers) never says it goes with the next send.
  {
    const c = oneOf();
    if (c) {
      const sig = c.sig || '', st = { picks: [], verdict: 'later', note: 'Mine', notes: {}, useNote: false, seen: { sig } };
      const seed = { answers: { ...FRESH_SEED.answers, [c.key]: { v: 3, round: DATA.round.id, card: c.id, ...st, cleared: { picks: [] }, conflict: { note: 'Theirs' }, rev: 2, hash: answerHashN(st), by: 'seed', writes: { seed: 2 }, updatedAt: T } } };
      await dbFlow('r3-words', seed, async ({ open, at }) => {
        const P = await open(); await openCard(P, c);
        const vn = ((await P.locator(`${sel(c)} .v-note span`).first().textContent().catch(() => '')) || '').trim();
        expect(/^Left for later\. Held/.test(vn) && !/next send/.test(vn), at('D1: Decide later on a card held back says it is held, never that it goes with the next send (' + JSON.stringify(vn) + ')'));
      });
    } else skipped.add('one-pick card for a held Decide later');
  }
  // E1: What goes says the number of parts the send then has.
  await dbFlow('r3-parts', FRESH_SEED, async ({ open, recs, at }) => {
    const cs = cards.filter(pickable).slice(0, 3); if (cs.length < 3) return skipped.add('three pickable cards for the number of parts');
    const P = await open();
    await fillLong(P, cs);
    await P.click('#what'); await P.waitForTimeout(150);
    const said = +(((await P.locator('#whatgoes > p').allTextContents()).join(' ').match(/It goes in (\d+) parts/) || [])[1] || 1);
    await P.keyboard.press('Escape');
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
    const m0 = (await log(P)).sent[0] || '', r = recs().find(x => x.sub === subOf(m0));
    expect(!!r && r.total === said && said === 3, at('E1: What goes says the send goes in ' + said + ' parts, and it does (' + (r && r.total) + ')'));
  });
  // ----- 0.6 round 3, more of each class: records as contract v3 keeps them, seeded where a flow needs one -----
  // A card as the reviewer saw it (contract v3 §2), an answer's state, and the records a page of 0.6 writes.
  const snapN = c => ({ sig: c.sig || '', title: c.title, line: c.line || '', mode: c.mode, pick: c.pick || '',
    options: c.options.map(o => (o.type === 'text' ? { id: o.id, label: o.label || '', type: 'text', text: o.text } : { id: o.id, label: o.label || '', type: o.type, src: o.src, hash: o.hash || '' })),
    choices: c.choices.map(x => ({ id: x.id, label: x.label || '' })), evidence: c.evidence ?? null, reversible: c.reversible || '' });
  const stN = (picks, more = {}) => ({ picks, verdict: '', note: '', notes: {}, useNote: false, kept: false, ...more });
  const hashOfN = (c, st) => answerHashN({ ...st, seen: { sig: c.sig || '' } });
  const entryN = (c, st, rev, more = {}) => ({ kind: 'answer', rev, hash: hashOfN(c, st), sig: c.sig || '', supersedes: [], state: st, card: snapN(c), ...more });
  const labelN = (c, id) => { const x = [...c.choices, ...c.options].find(o => o.id === id); return (x && (x.label || (x.text || '').trim().split('\n')[0].trim())) || id; };
  // The comment a part posts, as the page words it: what the record holds has to be in it, or it counts for nothing.
  const msgN = (sub, cs, i = 0, n = 1, ents = {}) => 'Answers from Supersteward, ' + DATA.round.title + ' [' + DATA.round.id + '], send ' + sub + (n > 1 ? ', part ' + (i + 1) + ' of ' + n : '') + ':\n\n' + cs.map(c => '• ' + c.title + ' [' + c.id + ']' + (ents[c.id] ? '\n  Picked: ' + ents[c.id].state.picks.map(x => '“' + labelN(c, x) + '”').join(', ') : '')).join('\n\n');
  const sendN = (sub, parts, ents, more = {}) => ({ kind: 'send', v: 3, round: DATA.round.id, id: sub, by: 'v' + sub, at: T, total: parts.length, parts: parts.map((cs, i) => ({ text: msgN(sub, cs, i, parts.length, ents), cards: cs.map(c => c.id) })), entries: ents, ...more });
  const okN = (sub, i, thread, by = 'v' + sub) => ({ kind: 'ok', v: 3, round: DATA.round.id, send: sub, part: i, by, at: T + 1000 + i, thread, comment: 'c-' + sub + '-' + i });
  const draftN = (c, st, rev, more = {}) => { const { kept, ...s } = st; return { v: 3, round: DATA.round.id, card: c.id, ...s, seen: { sig: c.sig || '' }, rev, hash: hashOfN(c, st), by: 'seed', writes: { seed: rev }, updatedAt: T, ...more }; };
  const sendId = sub => DATA.round.id + '--send.' + sub;
  // What goes (or What's left), as the bar names it, and the cards it lists.
  const whatList = async P => {
    if (!(await P.locator('#what').isVisible().catch(() => false))) return '';
    const name = ((await P.locator('#what').textContent()) || '').trim();
    await P.click('#what'); await P.waitForTimeout(150);
    const ks = await P.$$eval('#whatgoes li a', as => as.map(a => a.getAttribute('href').replace('#item-', '')));
    await P.keyboard.press('Escape'); await P.waitForTimeout(80);
    return name + ': ' + ks.join(',');
  };
  // B1: picked again just before Send (before the pick saved), the send carries the answer as saved: its revision and
  // hash are the ones the db holds for it.
  await dbFlow('r3-b1', FRESH_SEED, async ({ open, doc, recs, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a pick changed just before Send');
    const [x1, x2] = optsOf(c), P = await open();
    await pickIn(P, c, x1); await P.waitForTimeout(1300);
    await openCard(P, c); await pickIn(P, c, x2); await P.waitForTimeout(60);
    await openCard(P, c); await pickIn(P, c, x1); await P.waitForTimeout(60);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
    const m = (await log(P)).sent[0] || '', r = recs().find(x => x.sub === subOf(m)), e = r && r.entries[c.id], d = doc('answers', c.key);
    expect(!!e && !!d && e.rev === d.rev && e.hash === d.hash && d.hash === answerHashN(d) && JSON.stringify(e.state.picks) === JSON.stringify([x1.id]) && (blocksOf(m)[c.id] || [])[0] === 'Picked: “' + (x1.label || x1.id) + '”',
      at('B1: picked again just before Send, the send holds the revision and hash the db holds for the answer it carries (' + JSON.stringify({ sent: e && [e.rev, e.hash], saved: d && [d.rev, d.hash] }) + ')'));
  });
  // C1: before each part, the tab reads its send back; a send it can't read back (its record gone, or the db not
  // answering) posts nothing more, and never says Sent.
  for (const [name, how] of [['r3-gone', 'gone'], ['r3-unread', 'unread']]) {
    await dbFlow(name, FRESH_SEED, async ({ open, at }) => {
      const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for a send that can’t be read back');
      const P = await open();
      await fillLong(P, cs);
      await P.evaluate(h => { window.__afterPost = () => { if (h === 'gone') window.__docs('answers').filter(([id]) => /--send\.[^.]+$/.test(id)).forEach(([id]) => window.__wipe('answers', id)); else { window.__failQuery = true; window.__failDocReads = true; } }; }, how);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(3500);
      const L = await log(P), b = await barText(P);
      await P.evaluate(() => { window.__failQuery = false; window.__failDocReads = false; });
      expect(L.sent.length === 1 && !L.replies.length && !/^Sent/.test(b), at('C1: a send this tab can’t read back before its next part (' + (how === 'gone' ? 'its record gone' : 'the db not answering') + ') posts nothing more, and never says Sent (' + JSON.stringify({ replies: L.replies.length, bar: b }) + ')'));
    });
  }
  // C7: a record that doesn't add up is no send: its hash isn't its answer's, its card isn't the one it names, its parts
  // don't add up, or its kind isn't its answer. Each holds the very revision and hash of the answer saved, so a page that
  // took it would call the answer sent.
  {
    const cs = cards.filter(c => c.mode === 'one' && pickable(c) && optsOf(c).length >= 2).slice(0, 4);
    if (cs.length === 4) {
      const answers = { ...FRESH_SEED.answers }, subs = ['sbadhash001', 'sbadcard001', 'sbadparts01', 'sbadkind001'];
      cs.forEach((c, i) => {
        const [x1, x2] = optsOf(c), st = stN([x1.id]), e = entryN(c, st, 1);
        if (i === 0) e.state = stN([x2.id]);                       // the answer changed, its hash kept
        if (i === 1) e.card = { ...e.card, sig: 'not-this-card' };   // the card it names isn't the one it answered
        if (i === 3) e.kind = 'later';                               // a pick, said to be Decide later
        const rec = sendN(subs[i], [[c]], { [c.id]: e }, i === 2 ? { total: 2 } : {});
        answers[c.key] = draftN(c, st, 1); answers[sendId(subs[i])] = rec; answers[sendId(subs[i]) + '.0.ok.v' + subs[i]] = okN(subs[i], 0, 't' + (i + 1));
      });
      await dbFlow('r3-inconsistent', { answers }, async ({ open, at }) => {
        const P = await open(), folds = [];
        for (const c of cs) folds.push(await foldWord(P, c));
        const b = await barText(P);
        expect(all(folds, f => !/^(Sent|Settled|Claude replied)/.test(f)) && /^4 answers ready\./.test(b), at('C7: a send record that doesn’t add up (hash, card, parts, kind) is no send: none of its answers says Sent (' + JSON.stringify({ folds, bar: b }) + ')'));
      });
    } else skipped.add('four one-pick cards for records that don’t add up');
  }
  // C8: an answer saved by 0.5 that says it was sent, with no time it was last changed: once this page saves it again,
  // it keeps only that something was sent then, never its words as the words sent.
  {
    const c = oneOf();
    if (c) {
      const legacy = { round: DATA.round.id, card: c.id, picks: [firstOf(c).id], note: '', notes: {}, sentAt: T };
      await dbFlow('r3-legacy', { answers: { ...FRESH_SEED.answers, [c.key]: legacy } }, async ({ open, doc, at }) => {
        const P = await open(); await fillNote(P, c, 'A word after'); await P.waitForTimeout(1500);
        const d = doc('answers', c.key), ls = d && d.legacySent;
        expect(!!ls && ls.at === T && ls.state === null && d.v === 3, at('C8: an answer of 0.5 that says it was sent, with no time it was last changed, keeps only that something was sent then (' + JSON.stringify(d && { v: d.v, legacySent: ls }) + ')'));
      });
    } else skipped.add('one-pick card for an answer of 0.5');
  }
  // C8: two sends of 0.6's first build for one card: the later by its time (then its id) stands, as supersteward.py
  // reads them, never the greater id alone.
  {
    const c = oneOf();
    if (c) {
      const [x1, x2] = optsOf(c), st = x => ({ picks: [x.id], verdict: '', note: '', notes: {} });
      const r1 = (sub, x, t) => ({ kind: 'send', round: DATA.round.id, id: sub, at: t, status: 'sent', cards: { [c.id]: { kind: 'answer', posted: true, state: st(x) } } });
      const seed = { answers: { ...FRESH_SEED.answers, [c.key]: { round: DATA.round.id, card: c.id, ...st(x2), updatedAt: T + 1500 },
        [sendId('szzzzzzzzzz')]: r1('szzzzzzzzzz', x1, T + 1000), [sendId('saaaaaaaaaa')]: r1('saaaaaaaaaa', x2, T + 2000) } };
      await dbFlow('r3-round1', seed, async ({ open, at }) => {
        const P = await open(), fw = await foldWord(P, c), b = await barText(P);
        expect(/^Sent/.test(fw) && !/ready/.test(b), at('C8: of two sends of 0.6’s first build, the later by its time stands: the answer saved, the later one, says Sent (' + JSON.stringify({ fw, b }) + ')'));
      });
    } else skipped.add('one-pick card for sends of 0.6’s first build');
  }
  // B9: which unfinished send the bar offers to finish never depends on a device's clock: the same two sends, their
  // times swapped, offer the same one (sends of round 2's page and of this one).
  {
    const cs = cards.filter(c => pickable(c) && c.mode === 'one').slice(0, 4);
    if (cs.length === 4 && runFlow('r3-clock')) {
      const shown = {};
      const seedOf = (v, flip) => {
        const answers = { ...FRESH_SEED.answers }, at1 = flip ? T : T + DAY, at2 = flip ? T + DAY : T;
        const two = [['s1111111111', [cs[0], cs[1]], at1, 't1'], ['s2222222222', [cs[2], cs[3]], at2, 't2']];
        for (const [sub, pair, t, th] of two) {
          const ents = Object.fromEntries(pair.map(c => [c.id, entryN(c, stN([firstOf(c).id]), 1)]));
          for (const c of pair) answers[c.key] = v === 2 ? { v: 2, round: DATA.round.id, card: c.id, picks: [firstOf(c).id], notes: {}, note: '', rev: 1, hash: 'v2-' + c.id, updatedAt: T, seen: { sig: c.sig || '' }, by: 'seed', writes: { seed: 1 } } : draftN(c, stN([firstOf(c).id]), 1);
          if (v === 2) answers[sendId(sub)] = { kind: 'send', v: 2, round: DATA.round.id, id: sub, by: 'v' + sub, at: t, status: 'pending', total: 2, postedParts: 1, thread: th, postedAt: [t], parts: pair.map((c, i) => ({ text: msgN(sub, [c], i, 2, ents), cards: [c.id] })), cards: ents };
          // Its confirmation's time moves with the send's: swapping the times swaps both, never only the creation time.
          else { answers[sendId(sub)] = sendN(sub, pair.map(c => [c]), ents, { at: t }); answers[sendId(sub) + '.0.ok.v' + sub] = { ...okN(sub, 0, th), at: t + 1000 }; }
        }
        return { answers };
      };
      for (const v of [2, 3]) for (const flip of [false, true]) {
        await dbFlow('r3-clock', seedOf(v, flip), async ({ open }) => { const P = await open(); shown[v + (flip ? 'b' : 'a')] = [await barText(P), await whatList(P)]; });
      }
      const same = k => JSON.stringify(shown[k + 'a']) === JSON.stringify(shown[k + 'b']);
      // Each shows the recovery itself: two that both lack it are not the same answer.
      const offers = k => !!shown[k] && /^1 of 2 parts sent\./.test(shown[k][0]) && /^What’s left: /.test(shown[k][1]);
      const held = k => !!shown[k] && !/ready/.test(shown[k][0]) && /may have|not sure|check/i.test(shown[k][0]);
      expect(held('2a') && held('2b'), 'r3-clock: §E.4: an unfinished send of round 2’s page is held as one that may have gone, never offered afresh (' + JSON.stringify([shown['2a'], shown['2b']]) + ')');
      expect(offers('3a') && offers('3b') && same(2) && same(3) && shown['3a'][1] === 'What’s left: ' + cs[1].key,
        'r3-clock: B9: which unfinished send the bar offers to finish never depends on device clocks: the same sends with their times swapped offer the same (' + JSON.stringify(shown) + ')');
    } else if (runFlow('r3-clock')) skipped.add('four one-pick cards for unfinished sends');
  }
  // E3: the time a send is said to screen readers, shown in the bar and on its card is the time Comments took it, never
  // the time its record then saved.
  await dbFlow('r3-said-time', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for the time a send is said');
    const P = await open('clock=1');
    await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
    // Everything the status says from here on, as a screen reader hears it: each time it changes.
    await P.evaluate(() => { const s = document.getElementById('barsay'); window.__said = []; new MutationObserver(() => { const t = s.textContent.trim(); if (t) window.__said.push(t); }).observe(s, { childList: true, characterData: true, subtree: true }); });
    await P.evaluate(() => { window.__afterPost = () => { window.__holdNext = true; setTimeout(() => window.__jump(61000), 30); }; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(700);
    await P.evaluate(() => window.__releaseNext && window.__releaseNext()); await P.waitForTimeout(1500);
    const heard = await P.evaluate(() => window.__said), b = await barText(P), fw = await foldWord(P, c), t = x => (/(\d{1,2}:\d\d(?:\s[AP]M)?)/.exec(x) || [])[1];
    const times = heard.filter(x => /^Sent /.test(x)).map(t);
    expect(times.length > 0 && !!t(b) && times.every(x => x === t(b)) && t(b) === t(fw), at('E3: a send is said, shown in the bar and on its card at the time Comments took it, every time it is said (' + JSON.stringify({ said: heard, bar: b, fold: fw }) + ')'));
    // Seen two days later on a device in German, whose dates carry full stops ("17. Dez."): the bar's one sentence is
    // one line, never cut inside its date.
    const Q = await open('bare=1&skew=' + 2 * 864e5, null, { locale: 'de-DE' }), q = await barLines(Q);
    expect(/^Sent to Claude \d{1,2}\. \S+, \d{1,2}:\d\d\.$/.test(q.head) && !q.rest, at('a send from another day is one line in the bar, its date whole, in a locale whose dates have full stops (' + JSON.stringify(q) + ')'));
  });
  // D2: no room for another comment thread is said in a line, with what to do.
  await dbFlow('r3-thread-limit', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a page with no room for threads');
    const P = await open();
    await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
    await P.evaluate(() => { window.__failSend = 'thread_limit'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
    const b = await barText(P), L = await log(P);
    expect(!L.sent.length && /chat/.test(b) && b.length <= 90 && (b.match(/[.!?](?=\s|$)/g) || []).length <= 2, at('D2: a page with no room for another thread says so in a line, with what to do (' + JSON.stringify(b) + ')'));
  });
  // D2: what changed on a card since it was answered is a list, one change to a line.
  await dbFlow('r3-changed-list', FRESH_SEED, async ({ open, serve, at }) => {
    const c = cards.find(c => c.mode === 'one' && !c.choices.length && c.options.length >= 2 && c.pick && c.options.every(o => o.label));
    if (!c) return skipped.add('one-pick card with Claude’s pick for a list of changes');
    const P = await open(); await pickIn(P, c, c.options[0]); await P.waitForTimeout(1300);
    const other = c.options.find(o => o.id !== c.pick);
    let data; try { data = rebuild(r => { const k = r.cards.find(k => k.id === c.id); k.options.find(o => o.id === other.id).label = 'Renamed since'; k.pick = other.id; }); } catch (e) { return problems.push(at(String(e.message))); }
    serve(data); await P.reload(); await P.waitForTimeout(1500);
    const items = await P.locator(`${sel(c)} .changed li`).allTextContents();
    expect(items.length >= 2 && items.some(t => t.includes('Renamed since')) && items.some(t => /pick/.test(t)), at('D2: what changed on a card is a list, one change to a line (' + JSON.stringify(items) + ')'));
  });
  // C3: an open page whose round Claude changed holds Send at once when it hears so, and says why.
  await dbFlow('r3-live-sigs', FRESH_SEED, async ({ open, put, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a round changed while open');
    const P = await open();
    await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
    put('progress', 'now', { ...PROGRESS, updated: new Date(Date.now() + 60000).toISOString(), seq: (PROGRESS.seq || 0) + 60000, sigs: Object.fromEntries(cards.map(k => [k.id, (k.sig || '') + (k === c ? '-changed' : '')])) });
    await P.waitForTimeout(1500);
    const b = await barText(P), off = await sendOff(P);
    await P.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await P.waitForTimeout(1200);
    const L = await log(P);
    expect(b === 'Claude changed this round since you opened it. Reload the page to see it.' && off && !L.sent.length, at('C3: a page whose round Claude changed holds Send as soon as it hears so (' + JSON.stringify({ b, off, posts: L.sent.length }) + ')'));
  });
  // C10: the record keeps whether the reviewer went with Claude's pick as it was when the answer went, after Claude
  // changes its pick and the answers are read again (supersteward.py, for real). Insights showed it; the record keeps it.
  await dbFlow('r3-agree', FRESH_SEED, async ({ open, put, exportDb, at }) => {
    const c = cards.find(k => k.mode === 'one' && k.pick && optsOf(k).some(o => o.id === k.pick) && optsOf(k).length >= 2);
    if (!c) return skipped.add('card with Claude’s pick for agreement kept');
    const P = await open(), d = scratchCopy(), mine = optsOf(c).find(o => o.id === c.pick), other = optsOf(c).find(o => o.id !== c.pick);
    const went = async () => { const x = (progNow(d) || {}).decisions; return x ? x.matched + ' of ' + x.withPick : null; };
    try {
      await pickIn(P, c, mine); await P.waitForTimeout(1300);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      let r = py('answered', d, '--db', exportDb(d), '--no-cost'), s = r.ok ? py('sync', d) : r;
      if (!r.ok || !s.ok) return problems.push(at('supersteward.py answered/sync failed: ' + tailOf(r.ok ? s : r)));
      put('progress', 'now', progNow(d)); await P.waitForTimeout(1500);
      const v1 = await went();
      try { rebuildIn(d, round => { round.cards.find(k => k.id === c.id).pick = other.id; }); } catch (e) { return problems.push(at(String(e.message))); }
      r = py('answered', d, '--db', exportDb(d), '--no-cost'); s = r.ok ? py('sync', d) : r;
      if (!r.ok || !s.ok) return problems.push(at('supersteward.py answered/sync failed: ' + tailOf(r.ok ? s : r)));
      put('progress', 'now', progNow(d)); await P.waitForTimeout(1500);
      const v2 = await went();
      expect(!!v1 && v1 === v2, at('C10: the record keeps “Went with Claude’s pick” as it was when the answer went, after Claude changes its pick (' + JSON.stringify({ before: v1, after: v2 }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // §4: a send is written once; each part's attempt is recorded before it posts and its confirmation after, each a
  // record of its own (v 3, its round, its kind), all while this tab holds the send's lease.
  await dbFlow('r3-records', FRESH_SEED, async ({ open, db, recs, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for the records of a send');
    const P = await open();
    await fillLong(P, cs);
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
    await P.evaluate(() => { window.__failReply = false; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
    const L = await log(P), sub = subOf(L.sent[0] || ''), pre = sendId(sub), W = db().writes.filter(w => w.c === 'answers' && String(w.id).startsWith(pre));
    const sets = id => W.filter(w => w.id === id && w.op === 'set'), ids = [...new Set(W.map(w => w.id))];
    const posts = [...(L.posts || []).filter(x => x.text.includes(', send ' + sub)).map(x => ({ part: 0, recs: x.recs.map(q => q.id), state: Object.fromEntries(x.recs.map(q => [q.id, q.state])), at: x.at })),
      ...L.replies.filter(x => x.text.includes(', send ' + sub)).map(x => ({ part: +((/, part (\d+) of/.exec(x.text) || [])[1] || 1) - 1, recs: x.recs, state: x.states || {}, at: x.at }))];
    // The lease the send is posted under: granted (not busy) before the post and not yet expired when it went.
    const LK = 'answers/' + DATA.round.id + '--lease.send', held = at => (L.leases || []).some(l => l.k === LK && !l.busy && l.ttl === 20000 && l.at <= at && l.at + l.ttl > at);
    const why = [
      sets(pre).length === 1 ? '' : 'the send written ' + sets(pre).length + ' times',
      W.some(w => w.op !== 'set') ? 'a record deleted or merged' : '',
      ...ids.filter(id => id !== pre && !/\.\d+\.ok\.[^.]+$/.test(id) && !/\.\d+\.try\.[^.]+$/.test(id) && !/\.drop$/.test(id)).map(id => 'an odd record ' + id.slice(pre.length)),
      ...ids.filter(id => /\.ok\./.test(id)).filter(id => new Set(sets(id).map(w => JSON.stringify(w.data))).size > 1).map(id => id.slice(pre.length) + ' rewritten to say something else'),
      // Its own attempt, out when it posted: an earlier attempt that failed is no attempt for this post.
      ...posts.map(x => (x.recs.some(id => id.startsWith(pre + '.' + x.part + '.try.') && x.state[id] === 'out') ? '' : 'part ' + (x.part + 1) + ' posted with no attempt out first')),
      ...posts.map(x => (typeof x.at === 'number' && held(x.at) ? '' : 'part ' + (x.part + 1) + ' posted with no lease held')),
      ...posts.map(x => (x.recs.some(id => id.startsWith(pre + '.' + x.part + '.ok.')) ? 'part ' + (x.part + 1) + ' confirmed before it posted' : '')),
      ...W.filter(w => w.data && (w.data.v !== 3 || w.data.round !== DATA.round.id || !['send', 'try', 'ok', 'drop'].includes(w.data.kind))).map(w => 'a record without v 3, its round and its kind (' + w.id.slice(pre.length) + ')'),
      (L.leases || []).some(l => l.k === 'answers/' + DATA.round.id + '--lease.send' && l.ttl === 20000) ? '' : 'no lease on the send while posting',
    ].filter(Boolean);
    const r = recs().find(x => x.sub === sub);
    expect(!!r && r.complete && posts.length === 2 && !why.length, at('§4: a send is written once, each part’s attempt before it posts and its confirmation after, each a record of its own, under the lease (' + (why.join('; ') || (r ? r.done + '/' + r.total : 'no send')) + ')'));
  });
  // ----- 0.6 round 4: Codex's review of round 3 (its id in the words). Each is a reproduction from that review and
  // fails on the page of round 3 (c2c0834). -----
  const look = P => P.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const idle = async (P, ms = 30000) => { for (let t = Date.now(); Date.now() - t < ms && (await P.evaluate(() => (document.querySelector('#send span') || {}).textContent === 'Sending…'));) await P.waitForTimeout(250); };
  const shownOn = async (P, c) => ((await P.locator(sel(c)).textContent().catch(() => '')) || '') + ' ' + (await P.inputValue(noteTa(c)).catch(() => ''));
  // R1: a page left open from before Claude changed a card can't answer the changed card: its choice stays tied to the
  // words it showed, beside the answer given on the new page, for the reviewer (and nothing for Claude to act on).
  await dbFlow('r4-oldpage', FRESH_SEED, async ({ open, serve, doc, put, exportDb, at }) => {
    const c = shipCard() || oneOf(); if (!c) return skipped.add('one-pick card for a page left open');
    const [x1, x2] = optsOf(c), was = x2.label || x2.id, A = await open(), d = scratchCopy();
    try {
      await pickIn(A, c, x1); await A.waitForTimeout(1300);
      let r = py('build', d); if (r.ok) r = py('published', d, '--no-cost');
      if (!r.ok) return problems.push(at('supersteward.py build/published failed: ' + tailOf(r)));
      let data; try { data = rebuildIn(d, rd => { const k = rd.cards.find(k => k.id === c.id); ((k.choices && k.choices.length) ? k.choices : k.options).find(o => o.id === x2.id).label = 'Ship it now'; }); } catch (e) { return problems.push(at(String(e.message))); }
      r = py('published', d, '--no-cost'); const s0 = r.ok ? py('sync', d) : r;
      if (!s0.ok) return problems.push(at('supersteward.py published/sync failed: ' + tailOf(s0)));
      const sigNew = data.cards.find(k => k.id === c.id).sig;
      await A.evaluate(() => { window.__muteWatch = true; });          // A doesn't hear that Claude changed the round
      put('progress', 'now', progNow(d)); serve(data);
      const B = await open(); await openCard(B, c); await B.click(`${sel(c)} [data-act="keep"]`); await B.waitForTimeout(1500);
      await openCard(A, c); await pickIn(A, c, x2); await A.waitForTimeout(4000);
      const d1 = doc('answers', c.key);
      r = py('answered', d, '--db', exportDb(d), '--use-drafts', '--no-cost');
      const bound = !!d1 && (d1.picks[0] !== x2.id || !d1.seen || d1.seen.sig !== sigNew);
      expect(bound && !/Ship it now/.test(r.out.replace(/Not used[\s\S]*/, '')), at('R1: an option picked on a page from before Claude renamed it is never saved, or read by Claude, as the new words (' + JSON.stringify({ picks: d1 && d1.picks, onNewCard: d1 && d1.seen && d1.seen.sig === sigNew, conflict: !!(d1 && d1.conflict), out: tailOf(r).slice(0, 160) }) + ')'));
      await look(B); await B.waitForTimeout(1200);
      const box = ((await B.locator(`${sel(c)} .conflict`).textContent().catch(() => '')) || '');
      expect(box.includes('“' + was + '”') && box.includes('“' + (x1.label || x1.id) + '”') && !box.includes('Ship it now') && !/ready/.test(await barText(B)), at('R1: the new page shows both answers, each in the words it was given for, and sends neither until the reviewer chooses (' + JSON.stringify(box.slice(0, 200)) + ')'));
      const inPlace = ((await B.locator(`${sel(c)} .conflict .cfx p`).first().textContent().catch(() => '')) || '').includes('“' + was + '”');     // whichever side holds the old card's answer
      await B.click(`${sel(c)} .conflict [data-side="${inPlace ? 'this' : 'other'}"]`).catch(() => {}); await B.waitForTimeout(1300);
      const b2 = await barText(B), chg = await B.locator(`${sel(c)} .changed`).isVisible().catch(() => false);
      expect(chg && !/ready/.test(b2), at('R1: choosing the answer given on the old card never signs it for the new one: the card says what changed and waits (' + JSON.stringify(b2) + ')'));
      // A page that does hear of the change stops taking answers on the card that changed, and says so.
      await A.evaluate(() => { window.__muteWatch = false; }); const pr = progNow(d); put('progress', 'now', { ...pr, seq: (pr.seq || 0) + 60000 }); await A.waitForTimeout(1200);
      const locked = await A.locator(c.choices.length ? `${sel(c)} [data-act="choose"]` : `${sel(c)} [data-act="pick"]`).evaluateAll(bs => bs.length > 0 && bs.every(b => b.disabled)), ro = await A.locator(noteTa(c)).evaluate(t => t.readOnly);
      expect(locked && ro && /Reload the page/.test((await A.locator(sel(c)).textContent()) || ''), at('R1: a page that hears Claude changed a card takes no more answers on it, and the card says to reload (' + JSON.stringify({ locked, ro }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // R8: Send as it is now sends what What's left lists, as it is now, and nothing else.
  await dbFlow('r4-redo', FRESH_SEED, async ({ open, at }) => {
    const cs = cards.filter(pickable).slice(0, 3); if (cs.length < 3) return skipped.add('three pickable cards for Send as it is now');
    const P = await open();
    await fillLong(P, cs.slice(0, 2));
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
    await P.evaluate(() => { window.__failReply = false; });
    await openCard(P, cs[1]); await P.fill(noteTa(cs[1]), 'Corrected since'); await openCard(P, cs[2]); await pickIn(P, cs[2], firstOf(cs[2])); await P.waitForTimeout(1500);
    const l = await sendLabel(P), left = await whatList(P);
    await P.keyboard.press('Escape');
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500); await idle(P);
    const m = (await log(P)).sent[1] || '', ids = Object.keys(blocksOf(m)), b = await barText(P);
    expect(l === 'Send as it is now' && left === 'What’s left: ' + cs[1].key && JSON.stringify(ids) === JSON.stringify([cs[1].id]) && m.includes('Corrected since') && /^1 answer ready\./.test(b),
      at('R8: Send as it is now sends only the answers What’s left listed; one given on another card stays ready (' + JSON.stringify({ l, left, sent: ids, b }) + ')'));
  });
  // R14: an answer cleared before Claude renamed its option can still be withdrawn, in its own words.
  await dbFlow('r4-clear', FRESH_SEED, async ({ open, serve, exportDb, at }) => {
    const c = shipCard() || oneOf(); if (!c) return skipped.add('one-pick card for a withdrawal after a change');
    const x = optsOf(c)[1], was = x.label || x.id, P = await open(), d = scratchCopy();
    try {
      await pickIn(P, c, x); await P.waitForTimeout(1300);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      await openCard(P, c); await pickIn(P, c, x); await P.waitForTimeout(1500);
      let data; try { data = rebuildIn(d, rd => { const k = rd.cards.find(k => k.id === c.id); ((k.choices && k.choices.length) ? k.choices : k.options).find(o => o.id === x.id).label = 'Ship it now'; }); } catch (e) { return problems.push(at(String(e.message))); }
      serve(data); await P.reload(); await P.waitForTimeout(1500);
      const b0 = await barText(P);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
      const m = (await log(P)).sent[1] || '', B = blocksOf(m)[c.id] || [], b1 = await barText(P), r = py('answered', d, '--db', exportDb(d), '--no-cost');
      expect(/^1 withdrawn answer ready\./.test(b0) && (B[0] || '').includes('it was: Picked “' + was + '”') && /^Sent /.test(b1) && r.ok && !/inconsistent/.test(r.out) && /Withdrawn: they cleared/.test(r.out),
        at('R14: an answer cleared before Claude renamed its option is withdrawn in its own words, and Claude reads it (' + JSON.stringify({ b0, line: B[0], b1, out: tailOf(r).slice(0, 120) }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // R15: a change taken back before it saved changes nothing: no send is offered that would then vanish.
  await dbFlow('r4-back', FRESH_SEED, async ({ open, doc, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a change taken back');
    const [x1, x2] = optsOf(c), P = await open();
    await pickIn(P, c, x1); await P.waitForTimeout(1300);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
    const rev = doc('answers', c.key).rev;
    await openCard(P, c);
    const q = x => (c.choices.length ? `${sel(c)} [data-act="choose"][data-choice="${x.id}"]` : `${tileSel(c, x)} [data-act="pick"]`);
    await P.evaluate(([a, b]) => { document.querySelector(a).click(); document.querySelector(b).click(); }, [q(x2), q(x1)]);
    const b = await barText(P), w = await foldWord(P, c);
    await P.waitForTimeout(1500);
    const b2 = await barText(P), d = doc('answers', c.key);
    expect(/^Sent /.test(b) && /^Sent /.test(w) && /^Sent /.test(b2) && d.rev === rev, at('R15: an answer changed and changed back before it saved is still the one sent: nothing is offered that would vanish (' + JSON.stringify({ b, w, b2, rev: [rev, d.rev] }) + ')'));
  });
  // R15: of two sends of different cards, the bar names the later one, whatever the devices' clocks say.
  await dbFlow('r4-footer', FRESH_SEED, async ({ open, at }) => {
    const [c1, c2] = cards.filter(pickable); if (!c2) return skipped.add('two pickable cards for two sends');
    const A = await open('skew=' + 3 * DAY); await pickIn(A, c1, firstOf(c1)); await A.waitForTimeout(1300); await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(1800);
    const B = await open(); await openCard(B, c2); await pickIn(B, c2, firstOf(c2)); await B.waitForTimeout(1300); await B.locator(SEND).click({ timeout: 3000 }); await B.waitForTimeout(1800);
    const C = await open('bare=1'), b = await barText(C);
    expect(/^Sent to Claude \d{1,2}:\d\d(?:\s[AP]M)?\.$/.test(b), at('R15: the bar names the later of two sends, not the one from a device whose clock runs ahead (' + JSON.stringify(b) + ')'));
  });
  // R2: a correction that said Saved outlives its closed tab and another tab's delayed write: a clean device shows it.
  await dbFlow('r4-closed', FRESH_SEED, async ({ open, exportDb, at }) => {
    const c = noneCard || cards[0], d = scratchCopy();
    try {
      let r = py('build', d); if (r.ok) r = py('published', d, '--no-cost'); if (!r.ok) return problems.push(at('supersteward.py failed: ' + tailOf(r)));
      const B = await open(), A = await open();
      await B.evaluate(() => { window.__holdDraft = true; });
      await fillNote(B, c, 'SHIP'); await B.waitForTimeout(1100);          // read, and its write is on its way
      await fillNote(A, c, 'DO NOT'); await A.waitForTimeout(3500);
      const st = await A.locator(`${noteBox(c)} .state`).textContent().catch(() => '');
      await A.context().close();
      await B.evaluate(() => window.__releaseDraft()); await B.waitForTimeout(150); await B.context().close();
      const x = py('answered', d, '--db', exportDb(d), '--use-drafts', '--no-cost');
      const C = await open('bare=1'), t = await shownOn(C, c), b = await barText(C);
      expect(st === 'Saved' && t.includes('DO NOT') && t.includes('SHIP') && !/ready/.test(b), at('R2: words that said Saved are still there for a clean device after the tab closed and another tab’s delayed write landed over them, as two answers to choose between (' + JSON.stringify({ st, has: [t.includes('DO NOT'), t.includes('SHIP')], b }) + ')'));
      expect(!/“SHIP”/.test(x.out.replace(/Not used[\s\S]*/, '')), at('R2: nor does Claude take the write that landed over them for the answer (' + JSON.stringify(tailOf(x).slice(0, 200)) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  await dbFlow('r4-late', FRESH_SEED, async ({ open, at }) => {
    const c = noneCard || cards[0], P = await open();
    await P.evaluate(() => { window.__holdDraft = true; });
    await fillNote(P, c, 'SHIP'); await P.waitForTimeout(16500);         // past the page's wait for it
    await P.fill(noteTa(c), 'DO NOT'); await P.waitForTimeout(3100);
    await P.evaluate(() => window.__releaseDraft && window.__releaseDraft()); await P.waitForTimeout(100); await P.context().close();
    const C = await open('bare=1'), v = await C.inputValue(noteTa(c)).catch(() => '');
    expect(v === 'DO NOT', at('R2: this tab’s own save that timed out, landing as it closes, never replaces the newer words for a clean device (' + JSON.stringify(v) + ')'));
  });
  // R5: this device's receipt outlives a read from its cache, and a part that can't be recorded holds the next.
  await dbFlow('r4-cache', FRESH_SEED, async ({ open, recs, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a cached confirmation');
    const P = await open();
    await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
    await P.evaluate(() => { window.__failOk = true; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
    const got = await P.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('supersteward.sent.')); if (!k) return 0; const v = JSON.parse(localStorage.getItem(k)); window.__cachedExtra = Object.entries(v); window.__cachedReads = true; return window.__cachedExtra.length; });
    await look(P); await P.waitForTimeout(1200);
    const still = await P.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('supersteward.sent.'))), b0 = await barText(P);
    await P.reload(); await P.waitForTimeout(2600);
    const r = recs()[0], b1 = await barText(P);
    expect(got === 1 && still && /record/.test(b0) && !!r && r.complete && /^Sent /.test(b1), at('R5: a confirmation seen only in this device’s cache never clears the receipt that can still save it (' + JSON.stringify({ got, still, b0, done: r && r.done, b1 }) + ')'));
  });
  await dbFlow('r4-okfirst', FRESH_SEED, async ({ open, recs, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for an unrecorded part');
    const P = await open();
    await fillLong(P, cs);
    await P.evaluate(() => { window.__failOk = '.0.ok.'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(9000);
    await P.locator(SEND).click({ timeout: 3000 }).catch(() => {}); await P.waitForTimeout(10000);
    const L = await log(P), r = recs()[0], b = await barText(P);
    await P.evaluate(() => { window.__failOk = false; }); await look(P); await P.waitForTimeout(2500);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
    const r2 = recs()[0], L2 = await log(P);
    expect(L.sent.length === 1 && !L.replies.length && !!r && r.done === 0 && !/^Sent /.test(b) && !!r2 && r2.complete && L2.replies.length === 1, at('R5: pressing Send the rest while part 1 still can’t be recorded posts nothing; once it is, the rest goes (' + JSON.stringify({ replies: [L.replies.length, L2.replies.length], done: [r && r.done, r2 && r2.done], b }) + ')'));
  });
  // R3: work that was given up never starts a comment later.
  await dbFlow('r4-anchor', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a late comment');
    const [x1, x2] = optsOf(c), A = await open();
    await pickIn(A, c, x1); await A.waitForTimeout(1300);
    await A.evaluate(() => { window.__slowAnchor = 27500; });
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(22500);
    const B = await open('bare=1');
    if (await dropRest(B)) { await B.waitForTimeout(800); await idle(B); }
    await openCard(B, c); await pickIn(B, c, x2); await B.waitForTimeout(1300);
    await B.locator(SEND).click({ timeout: 3000 }); await B.waitForTimeout(1000); await idle(B);
    await A.waitForTimeout(7000);
    const S = (await log(B)).sent.map(m => (blocksOf(m)[c.id] || [])[0]);
    expect(S.length === 1 && S[0] === 'Picked: “' + (x2.label || x2.id) + '”', at('R3: a comment a tab gave up preparing never posts after its replacement (' + JSON.stringify(S) + ')'));
  });
  // R4: with no lease in the db nothing can tell two tabs apart, so the page sends nothing, and says how to answer.
  for (const cut of [false, true]) {
    const cs = cards.filter(c => pickable(c) && c.mode === 'one').slice(0, 2);
    if (cs.length < 2) { if (runFlow('r4-nolease')) skipped.add('two one-pick cards for a page with no lease'); break; }
    const answers = { ...FRESH_SEED.answers };
    for (const c of cs) answers[c.key] = draftN(c, stN([firstOf(c).id]), 1);
    if (cut) { const sub = 's1111111111'; answers[sendId(sub)] = sendN(sub, cs.map(c => [c]), Object.fromEntries(cs.map(c => [c.id, entryN(c, stN([firstOf(c).id]), 1)]))); answers[sendId(sub) + '.0.ok.vseed'] = { ...okN(sub, 0, 't1'), by: 'vseed' }; }
    await dbFlow('r4-nolease', { answers }, async ({ open, db, at }) => {
      const P = await open(), off = await sendOff(P), why = ((await P.locator('#sendbar').textContent()) || '').replace(/\s+/g, ' '), n0 = db().writes.length;
      await P.evaluate(() => document.querySelector('#send').click()); await P.waitForTimeout(2500);
      await dropRest(P); await P.waitForTimeout(800);
      const L = await log(P);
      expect(off && /in chat/.test(why) && !L.sent.length && !L.replies.length && !db().writes.slice(n0).some(w => /--send\./.test(w.id)), at('R4: without the db’s lease ' + (cut ? 'a send cut short isn’t finished or dropped' : 'nothing is sent') + ', and the bar says to ask Claude in chat (' + JSON.stringify({ off, why: why.slice(0, 160), posts: L.sent.length + L.replies.length }) + ')'));
    }, null, { stub: { noLease: true } });
  }
  // R6: what is still to go must be, at the moment it posts, exactly what the db and the reviewer hold.
  await dbFlow('r4-held', FRESH_SEED, async ({ open, doc, put, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for a held answer');
    const A = await open(); await fillLong(A, cs);
    await A.evaluate(() => { window.__failReply = 'rate_limited'; });
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(2500); await A.context().close();
    const d = doc('answers', cs[1].key); put('answers', cs[1].key, { ...d, conflict: { note: 'STOP DO NOT SHIP' }, rev: d.rev + 1, by: 'elsewhere', writes: { ...d.writes, elsewhere: 1 } });
    const R = await open('bare=1'), l = await sendLabel(R), b = await barText(R);
    await R.evaluate(() => document.querySelector('#send').click()); await R.waitForTimeout(1500); await idle(R);
    const L = await log(R);
    expect(l !== 'Send the rest' && !L.replies.length && !L.sent.slice(1).length, at('R6: an answer still to go that now has two versions is held, though its words are the same (' + JSON.stringify({ l, b, replies: L.replies.length }) + ')'));
  });
  await dbFlow('r4-readback', FRESH_SEED, async ({ open, doc, put, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for a changed record');
    const A = await open(); await fillLong(A, cs);
    await A.evaluate(() => { window.__failReply = 'rate_limited'; });
    await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(2500);
    const id = sendId(subOf((await log(A)).sent[0])), d = doc('answers', id); put('answers', id, { ...d, entries: {} });
    await A.evaluate(() => { window.__failReply = false; }); await A.locator(SEND).click({ timeout: 3000 }); await A.waitForTimeout(2500);
    const L = await log(A), b = await barText(A);
    expect(!L.replies.length && !/^Sent /.test(b), at('R6: a send whose record no longer says what this page read posts nothing more (' + JSON.stringify({ replies: L.replies.length, b }) + ')'));
  });
  await dbFlow('r4-stall', FRESH_SEED, async ({ open, put, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a change during the last write');
    const [x1, x2] = optsOf(c);
    for (const how of ['pick', 'round']) {
      const P = await open(); await openCard(P, c); await pickIn(P, c, x1);
      await P.waitForTimeout(1300);
      const n0 = (await log(P)).sent.length;
      await P.evaluate(() => { window.__slowTry = 3000; });
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1500);
      if (how === 'round') put('progress', 'now', { ...PROGRESS, round: 'r-next', order: [DATA.round.id, 'r-next'], rounds: [], work: [], updated: new Date(Date.now() + 5000).toISOString(), seq: (PROGRESS.seq || 0) + 60000 });
      else { await openCard(P, c); await pickIn(P, c, x2); }
      await P.waitForTimeout(3500); await idle(P);
      const n = (await log(P)).sent.length - n0, b = await barText(P);
      expect(!n && !/Check Comments/.test(b), at('R6: ' + (how === 'round' ? 'a newer round' : 'another pick') + ' while the attempt is being written stops the post, and nothing is left uncertain (' + JSON.stringify({ posts: n, b }) + ')'));
      await P.context().close();
    }
  });
  // R7: Claude's record read just before Send is applied whole, like a live one: an answer taken from chat is replaced by name.
  await dbFlow('r4-chatmute', FRESH_SEED, async ({ open, put, recs, exportDb, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a missed chat answer');
    const [x1, x2] = optsOf(c), P = await open(), d = scratchCopy();
    try {
      await P.evaluate(() => { window.__muteWatch = true; });
      await pickIn(P, c, x1); await P.waitForTimeout(1300);
      let r = py('build', d); if (r.ok) r = py('published', d, '--no-cost'); if (r.ok) r = py('answered', d, '--db', exportDb(d), '--use-drafts', '--no-cost'); if (r.ok) r = py('sync', d);
      if (!r.ok) return problems.push(at('supersteward.py failed: ' + tailOf(r)));
      const prog = progNow(d); put('progress', 'now', prog);
      await openCard(P, c); await pickIn(P, c, x2); await P.waitForTimeout(1300);
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1800);
      if (!(await log(P)).sent.length) { await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1800); }       // shown first, then sent
      const e = (recs()[0] || { entries: {} }).entries[c.id], chat = (prog.entries[c.id] || [])[0], q = py('answered', d, '--db', exportDb(d), '--no-cost');
      expect(!!e && !!chat && e.supersedes.includes(chat.sub) && q.ok && !/Two different answers/.test(q.out), at('R7: a page that missed the answer Claude took from chat still replaces it by name (' + JSON.stringify({ supersedes: e && e.supersedes, chat: chat && chat.sub, two: /Two different answers/.test(q.out) }) + ')'));
      // With no draft in the db, an answer from chat that arrives live stands: never a withdrawal.
      put('progress', 'now', { round: DATA.round.id, work: [], rounds: [], seq: 1 }); for (const id of [...dbOf(dbNow).colls.get('answers').keys()]) if (id === c.key || /--(send|edit)\./.test(id)) dropDoc(id);
      const C = await open('bare=1'); put('progress', 'now', { ...prog, seq: prog.seq + 60000 }); await C.waitForTimeout(1500);
      const b = await barText(C), w = await foldWord(C, c);
      expect(!/withdrawn/.test(b) && w === 'Accepted in chat', at('R7: an answer from chat that reaches a page with no saved draft shows as accepted, never as a withdrawal to send (' + JSON.stringify({ b, w }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
    function dropDoc(id) { dbOp({ db: dbNow, op: 'delete', c: 'answers', id }); }
  });
  await dbFlow('r4-emptied', FRESH_SEED, async ({ open, put, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for a round Claude emptied');
    const P = await open(), d = scratchCopy();
    try {
      await P.evaluate(() => { window.__muteWatch = true; });
      await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
      let r; try { rebuildIn(d, rd => { rd.cards = []; }); r = py('published', d, '--no-cost'); if (r.ok) r = py('sync', d); } catch (e) { return problems.push(at(String(e.message))); }
      if (!r.ok) return problems.push(at('supersteward.py failed: ' + tailOf(r)));
      put('progress', 'now', progNow(d));
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2000);
      const n = (await log(P)).sent.length, b = await barText(P);
      expect(!n && /Reload the page/.test(b), at('R7: a page whose cards Claude all took away posts none of them, and says to reload (' + JSON.stringify({ posts: n, b }) + ')'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  // R9–R12: what the records say, read by the rules supersteward.py reads them by (test_supersteward.py: Aligned). Each
  // differs from the control, which says Sent, by one thing.
  {
    const c = oneOf(), S1 = 'saaaaaaaaaa', S2 = 'sbbbbbbbbbb';
    const said = async (name, what, change, good, also = {}) => {
      const st = stN([firstOf(c).id]), e = entryN(c, st, 1), rec = sendN(S1, [[c]], { [c.id]: e }), answers = { ...FRESH_SEED.answers, [c.key]: draftN(c, st, 1), [sendId(S1)]: rec, [sendId(S1) + '.0.ok.v' + S1]: okN(S1, 0, 't1') };
      const more = change && change({ answers, rec, e, ok: answers[sendId(S1) + '.0.ok.v' + S1] });
      await dbFlow(name, { ...FRESH_SEED, answers, ...also, ...(more || {}) }, async ({ open, at }) => { const P = await open(), got = { fold: await foldWord(P, c), bar: await barText(P), conflict: 0 }; await openCard(P, c); got.conflict = await P.locator(`${sel(c)} .conflict:visible`).count(); expect(good(got), at(what + ' (' + JSON.stringify(got) + ')')); });
    };
    const sent = g => /^Sent/.test(g.fold), not = g => !/^(Sent|Settled|Claude replied)/.test(g.fold);
    if (!c) { if (runFlow('r4-records')) skipped.add('one-pick card for records that don’t add up'); } else {
      const [x1, x2] = optsOf(c), swap = k => { for (const l of [k.options, k.choices]) for (const o of l) if (o.id === x1.id) o.label = 'SHIP NOW'; };
      await said('r4-records', 'control: a send whose record adds up says Sent', null, sent);
      await said('r4-records', 'R9: a comment that names another option than the record proves nothing', ({ rec, e }) => { rec.parts[0].text = msgN(S1, [c], 0, 1, { [c.id]: { ...e, state: stN([x2.id]) } }); }, not);
      await said('r4-records', 'R9: a record whose copy of the card was relabelled proves nothing', ({ rec, e }) => { swap(e.card); rec.parts[0].text = rec.parts[0].text.replace('“' + labelN(c, x1.id) + '”', '“SHIP NOW”'); }, not);
      await said('r4-records', 'R9: a confirmation that names no thread, and isn’t the reviewer’s own, confirms nothing', ({ ok }) => { ok.thread = null; delete ok.comment; }, not);
      await said('r4-records', 'R9: a confirmation that doesn’t say when confirms nothing', ({ ok }) => { delete ok.at; }, not);
      await said('r4-records', 'R10: an answer that says it replaces itself is not one', ({ e }) => { e.supersedes = [S1]; }, not);
      const second = (answers, x, more) => { const e2 = entryN(c, stN([x.id]), 2, more); answers[sendId(S2)] = sendN(S2, [[c]], { [c.id]: e2 }); answers[sendId(S2) + '.0.ok.v' + S2] = okN(S2, 0, 't2'); };
      await said('r4-heads', 'R10: two answers that each say they replace the other both stand, and the card asks which', ({ answers, e }) => { e.supersedes = [S2]; second(answers, x2, { supersedes: [S1] }); }, g => g.conflict > 0 && not(g));
      await said('r4-either', 'R4: the same answer in two sends is settled by a reply to either', ({ answers, e }) => { second(answers, x1); answers[sendId(S2)].entries[c.id] = { ...entryN(c, stN([x1.id]), 1) }; return { progress: { now: { ...PROGRESS, updated: new Date().toISOString(), seq: (PROGRESS.seq || 0) + 60000, settled: { [c.id]: { sub: S1, part: 0, rev: 1, hash: e.hash } } } } }; }, g => g.fold === 'Claude replied' && !/Settled/.test(g.bar));
      await said('r4-part', 'R11: a reply recorded for another part of the send settles nothing', ({ e }) => ({ progress: { now: { ...PROGRESS, updated: new Date().toISOString(), seq: (PROGRESS.seq || 0) + 60000, settled: { [c.id]: { sub: S1, part: 99, rev: 1, hash: e.hash } } } } }), sent);
      await said('r4-round1cut', 'R12: a first-build send that posted no part, whatever a card’s flag says, sent nothing', ({ answers }) => { for (const k of Object.keys(answers)) if (k.includes('--send.')) delete answers[k]; answers[c.key] = { round: DATA.round.id, card: c.id, picks: [x1.id], verdict: '', note: '', notes: {}, updatedAt: T }; answers[sendId(S1)] = { kind: 'send', round: DATA.round.id, id: S1, at: T, status: 'cut', total: 2, posted: 0, cards: { [c.id]: { kind: 'answer', posted: true, state: stN([x1.id]) } } }; }, not);
    }
  }
  // Review of round 4, B1: an answer taken back after its save only half landed (its edit record, not its draft) stays
  // taken back: on this page, after a reload, also when the page closed before the db was back, and on another device.
  for (const closed of [false, true]) await dbFlow('r4-takenback', FRESH_SEED, async ({ open, tab, doc, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for an answer taken back');
    const [x1, x2] = optsOf(c), P = await open(), on = Q => Q.evaluate(s => [...document.querySelectorAll(s)].filter(b => b.getAttribute('aria-checked') === 'true').map(b => b.dataset.choice || b.closest('.tile').dataset.opt).join(), `${sel(c)} [aria-checked]`);
    await pickIn(P, c, x1); await P.waitForTimeout(1500);
    await P.evaluate(() => { window.__failDraft = true; }); await openCard(P, c); await pickIn(P, c, x2); await P.waitForTimeout(1500);
    const half = (await P.evaluate(() => window.__docs('answers'))).some(([id, v]) => id.includes('--edit.') && (v.state.picks || []).includes(x2.id)) && doc('answers', c.key).picks.join() === x1.id;
    await pickIn(P, c, x1); await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    const live = await on(P);
    let Q = P, bar = '';
    if (closed) { await P.close({ runBeforeUnload: true }); Q = await tab(P); await Q.waitForTimeout(2500); }
    else { await P.evaluate(() => { window.__failDraft = false; }); await P.click('#baracts [data-act="bar-retry"]'); await P.waitForTimeout(2500); bar = await barText(P); await P.reload(); await P.waitForTimeout(1500); }
    const again = await on(Q), R = await open('bare=1'), other = await on(R), got = { half, live, bar, again, other, db: doc('answers', c.key).picks.join() };
    expect(half && [live, again, other, got.db].every(x => x === x1.id) && !/saved/.test(bar), at('B1: an answer taken back' + (closed ? ', the page closed before the db was back,' : '') + ' never returns from a save that half landed (' + JSON.stringify(got) + ')'));
  });
  // Review of round 4, N1: a visit never says it holds words this device kept before it has joined them, so another device
  // still finds both.
  await dbFlow('r4-notjoined', FRESH_SEED, async ({ open, doc, at }) => {
    const c = noneCard || cards[0], A = await open(), keep = A.context();
    await A.evaluate(() => { window.__failDraft = true; }); await fillNote(A, c, 'FIRSTWORDS'); await A.waitForTimeout(1500);
    const B = await keep.newPage(); await A.close({ runBeforeUnload: true });
    await B.goto(base + '/?plan=fail,fail,fail,fail,fail,fail#review'); await B.waitForTimeout(900); await fillNote(B, c, 'SECONDWORDS'); await B.waitForTimeout(1100);
    const saved = JSON.stringify(doc('answers', c.key) || {}).includes('SECONDWORDS'); await B.close({ runBeforeUnload: true });
    const C = await open('bare=1'); await openCard(C, c);
    const shown = (await C.locator(sel(c)).textContent()) + ' ' + (await C.inputValue(noteTa(c))), got = { saved, first: shown.includes('FIRSTWORDS'), second: shown.includes('SECONDWORDS') };
    expect(saved && got.first && got.second, at('N1: words kept on a device, and words saved there before they were joined, both reach another device (' + JSON.stringify(got) + ')'));
  });
  // The same after an outage longer than the page's own retries: the read that then succeeds, whatever asked for it, joins
  // what the device kept, and Send doesn't go without it.
  await dbFlow('r4-outage', FRESH_SEED, async ({ open, at }) => {
    const c = noneCard || cards[0], A = await open(), keep = A.context();
    await A.evaluate(() => { window.__failDraft = true; }); await fillNote(A, c, 'FIRSTWORDS'); await A.waitForTimeout(1500);
    const B = await keep.newPage(); await A.close({ runBeforeUnload: true });
    await B.goto(base + '/?plan=' + Array(60).fill('fail').join(',') + '#review'); await B.waitForTimeout(900); await fillNote(B, c, 'SECONDWORDS');
    await B.waitForTimeout(52000);
    const left = await B.evaluate(() => { const n = window.__queryPlan.length; window.__queryPlan.length = 0; return n; });
    await B.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await B.waitForTimeout(2500); await openCard(B, c);
    const shown = (await B.locator(sel(c)).textContent()) + ' ' + (await B.inputValue(noteTa(c))), bar = await barText(B);
    await B.locator(SEND).click({ timeout: 2000 }).catch(() => {}); await B.waitForTimeout(2500);
    const posted = (await log(B)).sent.join('\n'), got = { left, first: shown.includes('FIRSTWORDS'), second: shown.includes('SECONDWORDS'), bar, alone: posted.includes('SECONDWORDS') && !posted.includes('FIRSTWORDS') };
    expect(left > 0 && got.first && got.second && !got.alone, at('N1: after a long outage, words the device kept come back beside the newer ones, and Send never goes without them (' + JSON.stringify(got) + ')'));
  });
  // Review of round 4, B2: options in another order ask the same thing (the signature says so): what was sent stays sent.
  await dbFlow('r4-order', FRESH_SEED, async ({ open, serve, at }) => {
    const c = cards.find(c => c.mode === 'one' && optsOf(c).length >= 2), c2 = cards.find(k => k !== c && pickable(k)); if (!c || !c2) return skipped.add('two pickable cards for options in another order');
    const P = await open(); await pickIn(P, c, firstOf(c)); await openCard(P, c2); await pickIn(P, c2, firstOf(c2)); await P.waitForTimeout(1500);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500); await idle(P);
    let data; try { data = rebuild(r => { const k = r.cards.find(k => k.id === c.id); (k.choices && k.choices.length ? k.choices : k.options).reverse(); }); } catch (e) { return problems.push(at(String(e.message))); }
    const same = data.cards.find(k => k.id === c.id).sig === c.sig;
    serve(data); await P.reload(); await P.waitForTimeout(1800);
    const got = { same, folds: [await foldWord(P, c), await foldWord(P, c2)], bar: await barText(P) };
    expect(same && all(got.folds, f => /^Sent /.test(f)) && !/ready/.test(got.bar), at('B2: a card whose options changed order keeps its sent answer, and so does every card sent with it (' + JSON.stringify(got) + ')'));
  });
  // Cluster 5. R16: a second answer that arrives while the page is open shows its chooser at once, and the choice being
  // made there keeps its focus through the page's own redraws. P3: answers sent in the same minute have names apart.
  {
    const c = oneOf();
    if (c) {
      const xs = optsOf(c), st = stN([xs[0].id]), S = ['saaaaaaaaaa', 'sbbbbbbbbbb', 'scccccccccc'];
      const one = (i, x) => { const e = entryN(c, stN([x.id], i === 2 ? { note: 'And soon' } : {}), 1), rec = sendN(S[i], [[c]], { [c.id]: e }); if (i === 2) rec.parts[0].text += '\n  Also: “And soon”'; return [[sendId(S[i]), rec], [sendId(S[i]) + '.0.ok.v' + S[i], okN(S[i], 0, 't' + i)]]; };
      await dbFlow('r4-chooser', { answers: { ...FRESH_SEED.answers, [c.key]: draftN(c, st, 1), ...Object.fromEntries(one(0, xs[0])) } }, async ({ open, put, at }) => {
        const P = await open(); await openCard(P, c);
        for (const [id, v] of [...one(1, xs[1]), ...one(2, xs[1])]) put('answers', id, v);
        await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1500);
        const names = await P.locator(`${sel(c)} .conflict button:visible`).allTextContents(), word = await foldWord(P, c), rows = await P.locator(`${sel(c)} .conflict .cfx p b`).allTextContents();
        expect(names.length === 3 && /Two answers/.test(word), at('R16: a second answer that arrives while the page is open can be chosen at once, without a reload (' + JSON.stringify({ names, word }) + ')'));
        expect(new Set(names).size === names.length && new Set(rows).size === rows.length, at('P3: answers sent in the same minute go by names that tell them apart (' + JSON.stringify({ names, rows }) + ')'));
        await P.locator(`${sel(c)} .conflict button`).last().focus().catch(() => {});
        put('progress', 'now', { ...PROGRESS, updated: new Date(Date.now() + 60000).toISOString(), seq: (PROGRESS.seq || 0) + 60000 }); await P.waitForTimeout(900);
        expect(await P.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.conflict')), at('R16: the choice with focus keeps it when the page draws itself again'));
      });
    } else if (runFlow('r4-chooser')) skipped.add('one-pick card for a second answer that arrives');
  }
  // P3: the bar's last action can be tapped over its whole 44 px, also at the screen's edge. A tap on its icon or label
  // presses it too, so a point anywhere inside the button counts; anything else on top of it doesn't.
  await dbFlow('r4-edge', FRESH_SEED, async ({ open, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for the bar’s tap areas');
    for (const w of [320, 390, 430]) {
      const P = await open('', { width: w, height: 844 });
      // This device is a phone: the rules for a finger, whatever the browser of the check says.
      await P.evaluate(() => { for (const sh of document.styleSheets) for (const r of [...sh.cssRules]) if (r.media && /pointer/.test(r.media.mediaText) && /coarse/.test(r.media.mediaText)) r.media.mediaText = 'all'; });
      await pickIn(P, cs[0], firstOf(cs[0])); await P.evaluate(() => { window.__failWrites = true; }); await P.waitForTimeout(1500);
      const t = await P.evaluate(() => [...document.querySelectorAll('#sendbar .acts button')].filter(b => b.getClientRects().length).map(b => { const r = b.getBoundingClientRect(), x = r.left + r.width / 2; let n = 0; for (let y = Math.floor(r.top) - 30; y < r.bottom + 30; y++) if (y >= 0 && y < innerHeight && b.contains(document.elementFromPoint(x, y))) n++; return [b.textContent, n]; }));
      expect(all(t, ([, n]) => n >= 44), at('P3: at ' + w + ' px each of the bar’s actions can be tapped over 44 px, none of it past the screen’s edge (' + JSON.stringify(t) + ')'));
    }
  });
  // P3: a card that leaves What goes while its link has focus hands the focus on, never to nothing.
  await dbFlow('r4-focusgone', FRESH_SEED, async ({ open, doc, put, at }) => {
    const ks = cards.filter(pickable).slice(0, 2); if (ks.length < 2) return skipped.add('two pickable cards for a link that goes');
    for (const both of [false, true]) {
      const A = await open(); for (const k of ks) { await openCard(A, k); const on = await A.evaluate(([s]) => !!document.querySelector(s + ' [aria-checked="true"]'), [sel(k)]); if (!on) await pickIn(A, k, firstOf(k)); } await A.waitForTimeout(1300);
      await A.click('#what'); await A.waitForTimeout(150); await A.focus('#whatgoes a[href="#item-' + ks[0].key + '"]');
      for (const k of both ? ks : ks.slice(0, 1)) { const d = doc('answers', k.key); put('answers', k.key, { ...draftN(k, stN([]), d.rev + 1), writes: { ...d.writes, elsewhere: (d.writes.elsewhere || 0) + 1 }, by: 'elsewhere' }); }
      await A.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await A.waitForTimeout(1200);
      const f = await A.evaluate(() => { const a = document.activeElement; return { on: a && a !== document.body ? a.id || a.getAttribute('href') || a.className : 'nothing', links: document.querySelectorAll('#whatgoes:not([hidden]) li a').length }; });
      expect(f.links === (both ? 0 : 1) && f.on !== 'nothing', at('P3: focus goes on from a link in What goes whose card left it' + (both ? ', also when the list closes' : '') + ' (' + JSON.stringify(f) + ')'));
      await A.context().close();
      if (!both) for (const k of ks) put('answers', k.key, { ...draftN(k, stN([firstOf(k).id]), 9), writes: { seed: 9, elsewhere: 2 } });
    }
  });
  // D1, D2: the bar says one thing at a time, and Drop never calls a held answer ready.
  await dbFlow('r4-words', FRESH_SEED, async ({ open, doc, put, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for the bar’s words');
    const short = b => (b.match(/[.!?](?=\s|$)/g) || []).length <= 2;
    const P = await open(); await fillLong(P, cs);
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500); await idle(P);
    const d = doc('answers', cs[1].key); put('answers', cs[1].key, { ...d, conflict: { note: 'Another note' }, rev: d.rev + 1, by: 'elsewhere', writes: { ...d.writes, elsewhere: 1 } });
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    const b1 = await barText(P);
    expect(/choose|check/i.test(b1) && /or choose Don’t send the rest under What’s left/.test(b1) && short(b1), at('D2: what’s left of a send that now has two answers is said in two sentences at most, and says to choose (' + JSON.stringify(b1) + ')'));
    if (!(await dropRest(P))) problems.push(at('What’s left offers no Don’t send the rest'));
    await P.waitForTimeout(1500);
    const toast = ((await P.locator('#toast, .toast').first().textContent()) || '').trim(), b2 = await barText(P);
    expect(!/ready/.test(toast) && !/ready/.test(b2), at('D1: after Drop, an answer held for a choice isn’t called ready (' + JSON.stringify({ toast, bar: b2 }) + ')'));
  });
  // P3: a card this device has never seen says New, also when its saved answer is only a note.
  await dbFlow('r4-newnote', { answers: { ...FRESH_SEED.answers } }, async ({ open, put, at }) => {
    const c = cards.filter(pickable)[0]; if (!c) return skipped.add('pickable card for New with a note');
    const P = await open(); await P.waitForTimeout(600);
    put('answers', c.key, draftN(c, stN([], { note: 'Only a thought' }), 1));
    await P.evaluate(k => { for (const n of Object.keys(localStorage)) { try { const v = JSON.parse(localStorage.getItem(n)); if (v && v.c && k in v.c) { delete v.c[k]; localStorage.setItem(n, JSON.stringify(v)); window.name = 'unseen'; } } catch (e) {} } }, c.key);
    const ready = await P.evaluate(() => window.name);
    await P.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (!/seen/.test(k)) set.call(this, k, v); }; });
    await P.reload(); await P.waitForTimeout(1500);
    const on = await P.evaluate(s => { const m = document.querySelector(s + ' > .dec-body > h2.title .new'); return !!m && !m.hidden; }, sel(c));
    expect(ready === 'unseen' && on, at('P3: a card never seen here says New though it holds a note, which is no answer (' + JSON.stringify({ ready, on }) + ')'));
  });
  // A film that can't load says so where it would play, on its card and full screen; one that loads says nothing.
  {
    const c = cards.find(c => c.options.some(o => o.type === 'video')), o = c && c.options.find(o => o.type === 'video');
    if (c) await dbFlow('r4-film', FRESH_SEED, async ({ open, at }) => {
      const P = await open(), words = () => P.evaluate(s => [...document.querySelectorAll(s + ' .tile')].map(t => [t.dataset.opt, (t.querySelector('.media .fail') || {}).textContent || '']), sel(c));
      await openCard(P, c); await P.locator(sel(c)).scrollIntoViewIfNeeded(); await P.waitForTimeout(1200);
      const w0 = await words();
      await P.evaluate(([s]) => { const v = document.querySelector(s); v.src = 'media/not-there.mp4'; v.load(); }, [tileSel(c, o) + ' video']); await P.waitForTimeout(900);
      const w = Object.fromEntries(await words());
      expect(/film/.test(w[o.id] || ''), at('a film that can’t load says so in its place (' + JSON.stringify(w) + ')'));
      expect(all(w0, ([, t]) => !t), at('control: films and pictures that load say nothing (' + JSON.stringify(w0) + ')'));
      // Full screen, from a film that did load (the one that didn't tries again in place, v-retry).
      const o2 = c.options.find(x => x.type === 'video' && x !== o) || o;
      await P.route('**/*.{mp4,webm,mov}', r => r.abort());
      await P.click(`${tileSel(c, o2)} [data-act="open"]`); await P.waitForTimeout(900);
      const full = await P.evaluate(() => (document.querySelector('#viewer .fail') || {}).textContent || '');
      expect(/film/.test(full), at('a film that can’t load full screen says so there (' + JSON.stringify(full) + ')'));
    });
    else if (runFlow('r4-film')) skipped.add('film for one that can’t load');
  }
  // What a still or film tile says to a screen reader, from the page's first look: Loading while it loads (busy, and in
  // words), its plain name once loaded, Couldn't load in its own name when it can't, said once out loud.
  // Shared by the two flows below: what #say said, a tile's state, a hold on chosen files.
  const heardSay = p => p.addInitScript(() => { window.__heard = []; document.addEventListener('DOMContentLoaded', () => { const s = document.getElementById('say'); if (s) new MutationObserver(() => { const t = s.textContent.trim(); if (t) window.__heard.push(t); }).observe(s, { childList: true, characterData: true, subtree: true }); }); });
  const tileState = (p, s) => p.evaluate(s => {
    const b = document.querySelector(s); if (!b) return null;
    const m = b.querySelector('img, video'), r = b.getBoundingClientRect(), txt = id => (document.getElementById(id) || {}).textContent || '';
    return { busy: b.getAttribute('aria-busy') || '', name: b.getAttribute('aria-label') || '', desc: (b.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map(txt).join(' ').trim(),
      failed: b.hasAttribute('data-failed'), fail: ((b.querySelector('.fail') || {}).textContent || '').trim(), h: Math.round(r.height), focused: document.activeElement === b,
      loaded: !m ? false : m.tagName === 'IMG' ? m.complete && m.naturalWidth > 0 && getComputedStyle(m).visibility !== 'hidden' : m.readyState >= 1 };
  }, s);
  const fileOf = o => '**/' + String(o.src).split('/').pop();
  {
    const st = cards.flatMap(c => c.options.filter(o => o.type === 'image').map(o => [c, o])), fl = cards.flatMap(c => c.options.filter(o => o.type === 'video').map(o => [c, o]));
    const lost = st.find(([c]) => c !== (st[0] || [])[0]);      // a still on another card, that can't load
    if (st.length && fl.length && lost) await dbFlow('v-tileload', FRESH_SEED, async ({ open, at }) => {
      const [cs, os] = st[0], [cf, of] = fl[0], [cl, ol] = lost, P = await open(), held = [];
      let hold = true;
      for (const o of [os, of]) await P.route(fileOf(o), r => hold ? held.push(r) : r.continue());
      await P.route(fileOf(ol), r => r.abort());
      // Not waiting for the page's load: the held files hold it back in Safari's engine (Chromium doesn't wait for them).
      await heardSay(P); await P.reload({ waitUntil: 'domcontentloaded' }); await P.waitForTimeout(1100);
      const look = async (c, o) => { await openCard(P, c); await P.locator(tileSel(c, o)).scrollIntoViewIfNeeded(); await P.waitForTimeout(700); return tileState(P, tileSel(c, o) + ' .media'); };
      const s1 = await look(cs, os), f1 = await look(cf, of);
      expect(s1 && s1.busy === 'true' && /Loading picture/.test(s1.desc) && /full screen/.test(s1.name), at('a still that is loading is busy and says Loading picture (' + JSON.stringify(s1) + ')'));
      expect(f1 && f1.busy === 'true' && /Loading film/.test(f1.desc) && /full screen/.test(f1.name), at('a film that is loading is busy and says Loading film (' + JSON.stringify(f1) + ')'));
      hold = false; for (const r of held.splice(0)) await r.continue().catch(() => {});
      await P.waitForTimeout(1200);
      const s2 = await look(cs, os), f2 = await look(cf, of);
      expect(s2 && s2.loaded && s2.busy !== 'true' && !/Loading/.test(s2.desc) && /^Open .* full screen/.test(s2.name), at('a still that loaded is no longer busy and is named for what it opens (' + JSON.stringify(s2) + ')'));
      expect(f2 && f2.loaded && f2.busy !== 'true' && !/Loading/.test(f2.desc) && /^Open .* full screen/.test(f2.name), at('a film that loaded is no longer busy and is named for what it opens (' + JSON.stringify(f2) + ')'));
      const l = await look(cl, ol), heard = await P.evaluate(() => window.__heard || []);
      expect(l && l.busy !== 'true' && /^Couldn’t load/.test(l.name) && !/Loading/.test(l.desc), at('a still that can’t load says Couldn’t load in its own name, not Loading or Open (' + JSON.stringify(l) + ')'));
      expect(heard.filter(t => /Couldn’t load/.test(t)).length === 1 && !heard.some(t => /Loading/.test(t)), at('a tile that can’t load is said once out loud; loading is not (' + JSON.stringify(heard) + ')'));
    });
    else if (runFlow('v-tileload')) skipped.add('two stills on two cards and a film, for tiles that load');
  }
  // A still or film that couldn't load is tried again in place: the tile says it can be, a press (it stays focused)
  // loads it afresh, and once it has loaded it opens full screen again. Full screen offers Try again too, as often as needed.
  {
    const cs = cards.find(c => c.options.filter(o => o.type === 'image').length >= 2), cf = cards.find(c => c.options.some(o => o.type === 'video'));
    if (cs && cf) await dbFlow('v-retry', FRESH_SEED, async ({ open, at }) => {
      const [os, os2] = cs.options.filter(o => o.type === 'image'), of = cf.options.find(o => o.type === 'video'), P = await open();
      const block = new Set([os.id, os2.id, of.id]);
      for (const o of [os, os2, of]) await P.route(fileOf(o), r => block.has(o.id) ? r.abort() : r.continue());
      await heardSay(P); await P.reload(); await P.waitForTimeout(1100);
      const look = async (c, o) => { await openCard(P, c); await P.locator(tileSel(c, o)).scrollIntoViewIfNeeded(); await P.waitForTimeout(700); return tileState(P, tileSel(c, o) + ' .media'); };
      const heard = () => P.evaluate(() => (window.__heard || []).splice(0));
      const s1 = await look(cs, os), f1 = await look(cf, of);
      for (const [w, x] of [['still', s1], ['film', f1]])
        expect(x && x.failed && /Couldn’t load/.test(x.fail) && /Try again/.test(x.fail) && /Try again/.test(x.name) && x.h >= 44, at('a ' + w + ' that can’t load says so and offers Try again in its place (' + JSON.stringify(x) + ')'));
      await P.locator(tileSel(cs, os)).scrollIntoViewIfNeeded(); await P.screenshot({ path: join(out, 'v-retry-tile.png') });
      await heard();
      block.delete(os.id); block.delete(of.id);
      await P.locator(tileSel(cs, os) + ' .media').focus(); await P.keyboard.press('Enter'); await P.waitForTimeout(1200);
      const s2 = await tileState(P, tileSel(cs, os) + ' .media'), h2 = await heard(), opened = await P.evaluate(() => !document.querySelector('#viewer').hidden);
      expect(s2 && s2.loaded && !s2.failed && !s2.fail && /^Open .* full screen/.test(s2.name) && s2.focused && !opened, at('Try again loads the still in place, keeps focus there and names it for opening again (' + JSON.stringify({ s2, opened }) + ')'));
      expect(h2.some(t => /loaded/i.test(t)), at('Try again says how it went (' + JSON.stringify(h2) + ')'));
      await P.locator(tileSel(cf, of) + ' .media').tap(); await P.waitForTimeout(1200);       // a tap, as on a phone (a mouse also picks the film)
      const f2 = await tileState(P, tileSel(cf, of) + ' .media'), fo = await P.evaluate(() => !document.querySelector('#viewer').hidden);
      expect(f2 && f2.loaded && !f2.failed && !f2.fail && /^Open .* full screen/.test(f2.name) && !fo, at('Try again loads the film in place (' + JSON.stringify({ f2, fo }) + ')'));
      // and it plays there again, as a film on screen does (one at a time).
      const pl = await P.evaluate(() => { const vis = v => { const r = v.getBoundingClientRect(); return r.height > 0 && (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height >= 0.6; };
        const on = [...document.querySelectorAll('#view-review video')].filter(vis); return { reduce: matchMedia('(prefers-reduced-motion: reduce)').matches, on: on.length, playing: on.filter(v => !v.paused).map(v => (v.getAttribute('src') || '').split('/').pop()) }; });
      expect(!pl.reduce && pl.on > 0 && pl.playing.length === 1 && pl.playing[0] === String(of.src).split('/').pop(), at('the film tried again is the one that plays while it is on screen (' + JSON.stringify({ ...pl, want: String(of.src).split('/').pop() }) + ')'));
      // Loaded again, the still opens full screen; the next one there can't load, and is tried again there.
      await P.click(tileSel(cs, os) + ' .media'); await P.waitForTimeout(600);
      const v0 = await P.evaluate(() => !document.querySelector('#viewer').hidden);
      // Zoomed in, a still pans with a drag: here (it loaded) and below once it has been tried again full screen.
      const pan = async () => {
        await P.keyboard.press('0'); for (let i = 0; i < 3; i++) await P.keyboard.press('+'); await P.waitForTimeout(150);
        const r = await P.locator('#viewer .lb-stage').boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        await P.mouse.move(x, y); await P.mouse.down(); await P.mouse.move(x + 120, y + 160, { steps: 8 }); await P.mouse.up(); await P.waitForTimeout(150);
        const t = await P.evaluate(() => document.querySelector('#viewer .frame').style.transform); await P.keyboard.press('0');
        const m = /translate\((-?[\d.]+)px, ?(-?[\d.]+)px\)/.exec(t) || [];
        return { t, moved: +m[1] > 0 && +m[2] > 0 };
      };
      const p0 = await pan();
      expect(p0.moved, at('control: a still that loaded pans when zoomed in (' + JSON.stringify(p0) + ')'));
      await P.click('#viewer .lb-nav.next'); await P.waitForTimeout(900);
      const vs = () => P.evaluate(() => { const f = document.querySelector('#viewer .frame'), b = f && f.querySelector('button'), m = f && f.querySelector('img'), r = b && b.getBoundingClientRect();
        return { fail: ((f && f.querySelector('.fail')) || {}).textContent || '', btn: b ? (b.getAttribute('aria-label') || b.textContent).trim() : '', h: r ? Math.round(Math.min(r.height, r.width)) : 0, loaded: !!m && m.complete && m.naturalWidth > 0 }; });
      const v1 = await vs(), h1 = await heard(); await P.screenshot({ path: join(out, 'v-retry-viewer.png') });
      expect(v0 && /Couldn’t load/.test(v1.fail) && /Try again/.test(v1.btn) && v1.h >= 44 && !v1.loaded, at('a still that can’t load full screen offers Try again there (' + JSON.stringify({ v0, v1 }) + ')'));
      expect(h1.some(t => /Couldn’t load/.test(t)), at('reached full screen, a still that can’t load says so out loud there, though its card already did (' + JSON.stringify(h1) + ')'));
      await P.click('#viewer .frame button'); await P.waitForTimeout(900);
      const v2 = await vs(), h3 = await heard();
      expect(/Couldn’t load/.test(v2.fail) && /Try again/.test(v2.btn) && h3.some(t => /Couldn’t load/.test(t)), at('a second failure says so and can be tried again (' + JSON.stringify({ v2, h3 }) + ')'));
      block.delete(os2.id); await P.click('#viewer .frame button'); await P.waitForTimeout(900);
      const v3 = await vs();
      expect(v3.loaded && !v3.fail && !v3.btn, at('Try again full screen shows the still once it loads (' + JSON.stringify(v3) + ')'));
      const p3 = await pan();
      expect(p3.moved, at('tried again full screen, a still pans when zoomed in, as one that loaded first time does (' + JSON.stringify({ p3, p0 }) + ')'));
    });
    else if (runFlow('v-retry')) skipped.add('a card with two stills and a film, for Try again');
  }
  // In Work too: a before picture that can't load says so once out loud (though a card already said its file couldn't
  // load), and not again when its row is drawn again
  // (it still says so in its place); its Try again loads it in place, keeps focus there, and then it opens full screen.
  {
    const ss = cards.flatMap(c => c.options.filter(o => o.type === 'image'));
    const wk = title => ({ id: 'tried', title, status: 'review', updated: new Date().toISOString(), show: { before: ss[0], after: ss[1] } });
    if (ss.length >= 2) await dbFlow('v-workretry', FRESH_SEED, async ({ open, put, at }) => {
      const P = await open(); let block = true;
      await P.route(fileOf(ss[0]), r => block ? r.abort() : r.continue());
      await heardSay(P); await P.reload(); await P.waitForTimeout(1100);
      await P.evaluate(() => { location.hash = '#work'; }); await P.waitForTimeout(600);
      const row = '#view-work .w[data-id="tried"]', btn = row + ' [data-act="open-work"][data-opt="before"]';
      const look = async () => { await P.locator(btn).scrollIntoViewIfNeeded(); await P.waitForTimeout(900); return tileState(P, btn); };
      // Its file is also a still on a card, which can't load there either: each place says so once, by name.
      const said = () => P.evaluate(() => (window.__heard || []).filter(t => /Couldn’t load .*: Before\./.test(t)));
      const w1 = await look(), n1 = await said();
      expect(w1 && w1.failed && /^Couldn’t load/.test(w1.name) && /Try again/.test(w1.fail) && n1.length === 1, at('a Work picture that can’t load says so in its place and once out loud (' + JSON.stringify({ w1, n1 }) + ')'));
      put('progress', 'now', { ...PROGRESS, updated: new Date(Date.now() + 5000).toISOString(), seq: (PROGRESS.seq || 0) + 5000, work: [wk('Piece tried, drawn again')], rounds: [] });
      await P.waitForTimeout(1500);
      const drawn = await P.evaluate(s => (document.querySelector(s + ' .w-title') || {}).textContent || '', row), w2 = await look(), n2 = await said();
      expect(/drawn again/.test(drawn) && w2 && w2.failed && /^Couldn’t load/.test(w2.name) && n2.length === 1, at('a Work row drawn again still says Couldn’t load in its place, but not out loud again (' + JSON.stringify({ drawn, w2, n2 }) + ')'));
      block = false; await P.evaluate(() => { window.__heard = []; });
      await P.locator(btn).focus(); await P.keyboard.press('Enter'); await P.waitForTimeout(1200);
      const w3 = await tileState(P, btn), opened = await P.evaluate(() => !document.querySelector('#viewer').hidden), h3 = await P.evaluate(() => window.__heard || []);
      expect(w3 && w3.loaded && !w3.failed && !w3.fail && /^Open before full screen/.test(w3.name) && w3.focused && !opened && h3.some(t => /loaded/i.test(t)), at('Try again in Work loads the picture in place, keeps focus there and says so (' + JSON.stringify({ w3, opened, h3 }) + ')'));
      await P.keyboard.press('Enter'); await P.waitForTimeout(600);
      const v = await P.evaluate(() => ({ open: !document.querySelector('#viewer').hidden, title: (document.querySelector('#viewer .lb-title b') || {}).textContent || '' }));
      expect(v.open && v.title === 'Before', at('loaded again, the Work picture opens full screen (' + JSON.stringify(v) + ')'));
    }, { ...DATA, progress: { ...PROGRESS, work: [wk('Piece tried')], rounds: [] } });
    else if (runFlow('v-workretry')) skipped.add('two stills, for Try again in Work');
  }
  // The microphone's name says what a press does: start, then stop.
  await dbFlow('r4-mic', FRESH_SEED, async ({ open, at }) => {
    const c = cards[0], P = await open(); await openCard(P, c);
    const m = P.locator(`${sel(c)} .note [data-act="mic"]`).last(), name = () => m.getAttribute('aria-label');
    const a = await name(); await m.click(); await P.waitForTimeout(150); const b = await name(); await m.click(); await P.waitForTimeout(150); const z = await name();
    expect(/stop/i.test(b) && !/stop/i.test(a) && z === a, at('the microphone’s name says Stop while it listens, and goes back after (' + JSON.stringify([a, b, z]) + ')'));
  });
  // Dictation says where it is in words, not by the microphone's red alone: Starting, Listening (and how to stop),
  // Finishing while the last words arrive, then Finished, shown by the note; Starting, Listening and Finished said to a
  // screen reader. While the button is named Stop it shows a stop mark. Voice that stops by itself says it stopped,
  // never Finished, and is heard to.
  await dbFlow('x-dictation', FRESH_SEED, async ({ open, at }) => {
    const c = noneCard || cards[0], box = noteBox(c), P = await open(); await openCard(P, c);
    await P.evaluate(() => { window.__heard = []; for (const id of ['say', 'toast']) { const s = document.getElementById(id); new MutationObserver(() => { const t = s.textContent.trim(); if (t) window.__heard.push(t); }).observe(s, { childList: true, characterData: true, subtree: true }); } });
    const look = () => P.evaluate(b => {
      const el = document.querySelector(b), m = el.querySelector('[data-act="mic"]'), words = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) { const p = n.parentElement; if (!n.textContent.trim() || p.closest('.vh, textarea, [hidden], .tidy, button') || !p.getClientRects().length) continue; words.push(n.textContent.trim()); }
      return { shown: words.join(' '), icon: (m.querySelector('svg use') || { getAttribute: () => '' }).getAttribute('href'), name: m.getAttribute('aria-label') || '' };
    }, box);
    const heard = () => P.evaluate(() => window.__heard);
    const idle = await look();
    await P.evaluate(() => { window.__slowStart = 700; window.__slowStop = 700; });
    await P.click(`${box} [data-act="mic"]`); await P.waitForTimeout(250);
    const starting = await look();
    await P.waitForTimeout(800);
    const listening = await look();
    await P.locator(box).screenshot({ path: join(out, 'x-dictation-listening.png') }).catch(() => {});
    await P.evaluate(() => window.__say('a few words'));
    await P.click(`${box} [data-act="mic"]`); await P.waitForTimeout(250);
    const finishing = await look();
    await P.waitForTimeout(800);
    const finished = await look(), h1 = await heard();
    expect(/Starting/.test(starting.shown), at('while the microphone starts, the note says Starting (' + JSON.stringify(starting) + ')'));
    expect(/Listening/.test(listening.shown) && /stop/i.test(listening.shown), at('while it listens, the note says Listening and how to stop (' + JSON.stringify(listening) + ')'));
    expect(listening.icon !== idle.icon && /stop/i.test(listening.name), at('while it listens, the button shows a stop mark, not only red (' + JSON.stringify([idle, listening]) + ')'));
    expect([starting, finishing].every(x => x.icon === listening.icon && x.name === listening.name), at('while the button is named Stop (starting and finishing too), it shows the stop mark: its icon and name agree (' + JSON.stringify([starting, listening, finishing]) + ')'));
    expect(/Finishing/.test(finishing.shown), at('while the last words arrive, the note says Finishing (' + JSON.stringify(finishing) + ')'));
    expect(/Finished/.test(finished.shown) && !/Starting|Listening|Finishing/.test(finished.shown) && finished.icon === idle.icon, at('once done, the note says Finished and the microphone is back (' + JSON.stringify(finished) + ')'));
    expect(['Starting', 'Listening', 'Finished'].every(w => h1.some(t => t.includes(w))), at('a screen reader hears Starting, Listening and Finished (' + JSON.stringify(h1) + ')'));
    await P.evaluate(() => { window.__slowStart = 0; window.__slowStop = 0; window.__heard = []; });
    await P.click(`${box} [data-act="mic"]`); await P.waitForTimeout(200);
    await P.evaluate(() => window.__endWith('upstream_error')); await P.waitForTimeout(300);
    const cut = await look(), h2 = await heard();
    expect(/stopped/i.test(cut.shown) && !/Finished|Listening/.test(cut.shown) && h2.some(t => /stopped/i.test(t)) && !h2.some(t => /Finished/.test(t)), at('voice that stops by itself says it stopped, never Finished (' + JSON.stringify([cut, h2]) + ')'));
    // Every end the reviewer didn't ask for is heard as well as shown, whatever its reason: one the runtime explains with
    // a toast, the page hidden, or voice turned off for the page while it listened.
    const unheard = [];
    for (const reason of ['time_limit', 'hidden', 'not_granted']) {
      // The last round's toast is put away first, so this round's isn't left waiting its turn behind it.
      await P.evaluate(() => { window.__heard = []; document.getElementById('toast').classList.remove('on'); });
      await P.click(`${box} [data-act="mic"]`); await P.waitForTimeout(200);
      await P.evaluate(r => window.__endWith(r), reason); await P.waitForTimeout(300);
      const end = await look(), h = await heard();
      if (!(/stopped/i.test(end.shown) && h.some(t => /stopped/i.test(t)) && !h.some(t => /Finished/.test(t)))) unheard.push({ reason, shown: end.shown, heard: h });
    }
    expect(!unheard.length, at('voice that stops by itself is heard as stopped, whatever the reason (' + JSON.stringify(unheard) + ')'));
  });
  // Work drawn again (Claude's record, or the minute passing) keeps the keyboard's place.
  await dbFlow('r4-workfocus', FRESH_SEED, async ({ open, put, at }) => {
    if (!(PROGRESS.work || []).length) return skipped.add('work for focus kept in Work');
    const P = await open(); await P.evaluate(() => { location.hash = '#work'; }); await P.waitForTimeout(500);
    const mark = () => P.evaluate(() => { const a = document.activeElement; return a && a.closest('#view-work') ? [(a.closest('.w') || { dataset: {} }).dataset.id || '', a.tagName, a.dataset.act || '', a.getAttribute('href') || ''].join('|') : 'nothing'; });
    const n = await P.evaluate(() => { const xs = [...document.querySelectorAll('#view-work .w :is(button, a, summary)')].filter(x => x.getClientRects().length); if (!xs.length) return 0; xs[xs.length - 1].focus(); return xs.length; });
    const was = await mark();
    put('progress', 'now', { ...PROGRESS, updated: new Date(Date.now() + 60000).toISOString(), seq: (PROGRESS.seq || 0) + 60000, work: PROGRESS.work.map(w => ({ ...w, title: w.title + ' ' })) }); await P.waitForTimeout(1000);
    const now = await mark();
    expect(n > 0 && was !== 'nothing' && now === was, at('keyboard focus in Work stays where it was when Work is drawn again (' + JSON.stringify({ was, now }) + ')'));
  });
  // R12: an answer of 0.5 whose record can't show what was sent is never offered as an answer to take back.
  {
    const c = oneOf();
    if (c) await dbFlow('r4-unknown', { answers: { ...FRESH_SEED.answers, [c.key]: { round: DATA.round.id, card: c.id, picks: [], note: '', notes: {}, sentAt: T } } }, async ({ open, at }) => {
      const P = await open(), b = await barText(P), off = await sendOff(P);
      expect(!/withdrawn/i.test(b) && off, at('R12: a record of 0.5 that says something was sent, and not what, offers no withdrawal (' + JSON.stringify({ b, off }) + ')'));
    });
    else if (runFlow('r4-unknown')) skipped.add('one-pick card for an unknown earlier answer');
  }
  // ----- the owner, round 8 -----
  // Four looks of one state, for the owner to see: 390 and 1280 px, Light and Dark (files under the run's out folder).
  const looks = async (P, name, target) => {
    for (const [w, h] of [[390, 844], [1280, 900]]) for (const scheme of ['light', 'dark']) {
      await P.setViewportSize({ width: w, height: h }); await P.emulateMedia({ colorScheme: scheme }); await P.waitForTimeout(250);
      await (typeof target === 'function' ? target() : P.locator(target).first()).screenshot({ path: join(out, `${name}-${w}-${scheme}.png`) }).catch(() => {});
    }
    await P.setViewportSize({ width: 390, height: 844 }); await P.emulateMedia({ colorScheme: 'light' }); await P.waitForTimeout(200);
  };
  const pickCtl = (c, x) => c.choices.length ? `${sel(c)} [data-act="choose"][data-choice="${x.id}"]` : `${tileSel(c, x)} [data-act="pick"]`;
  // A one-pick card folds to its row a moment after the pick (its tick seen first; at once with Reduce Motion), focus on
  // the row; a many-pick card, None of these or Decide later, and a card whose note is being typed stay open. The row
  // opens it again, with its pick, and it doesn't fold again by itself.
  await dbFlow('r9-fold-pick', FRESH_SEED, async ({ open, at }) => {
    const ones = cards.filter(c => c.mode === 'one' && pickable(c) && optsOf(c).length >= 2), many = cards.find(c => c.mode === 'many' && pickable(c));
    if (ones.length < 3) return skipped.add('three one-pick cards for folding after a pick');
    const [c, c2, c3] = ones, [x, y] = optsOf(c), P = await open();
    await openCard(P, c); await pickIn(P, c, x); await P.waitForTimeout(250);
    const early = { folded: await folded(P, c), tick: await P.locator(pickCtl(c, x)).getAttribute('aria-checked').catch(() => null) };
    await P.waitForTimeout(900);
    const state = () => P.evaluate(s => { const el = document.querySelector(s), a = document.activeElement; return { folded: el.hasAttribute('data-folded'), onRow: !!a && !!a.closest(s + ' > .fold'), lost: !a || a === document.body, ans: ((el.querySelector('.fold-a') || {}).textContent || '').trim() }; }, sel(c));
    const late = await state();
    expect(!early.folded && early.tick === 'true' && late.folded && late.onRow && late.ans.includes(x.label || x.id),
      at('a one-pick card shows its tick, then folds to its row a moment after the pick, focus on the row (' + JSON.stringify({ early, late }) + ')'));
    await looks(P, 'r9-folded', () => P.locator(sel(c)));
    await P.click(`${sel(c)} > .fold button`); await P.waitForTimeout(1300);
    const back = { folded: await folded(P, c), tick: await P.locator(pickCtl(c, x)).getAttribute('aria-checked').catch(() => null) };
    expect(!back.folded && back.tick === 'true', at('the folded row opens the card again with its pick, and it stays open (' + JSON.stringify(back) + ')'));
    await pickIn(P, c, y); await P.waitForTimeout(1200);
    const again = await state();
    expect(again.folded && again.onRow && again.ans.includes(y.label || y.id), at('a new pick on an opened card folds it again, focus on the row (' + JSON.stringify(again) + ')'));
    await openCard(P, c); await pickIn(P, c, y); await P.waitForTimeout(1200);
    expect(!(await folded(P, c)) && (await P.locator(pickCtl(c, y)).getAttribute('aria-checked')) === 'false', at('tapping the pick again clears it, and the card stays open'));
    if (many) { await openCard(P, many); await pickIn(P, many, firstOf(many)); await P.waitForTimeout(1200); expect(!(await folded(P, many)), at('a many-pick card stays open after a pick')); }
    else skipped.add('a many-pick card that stays open after a pick');
    await openCard(P, c2);
    await P.click(`${sel(c2)} [data-act="verdict"][data-v="later"]`); await P.waitForTimeout(1200);
    const lat = await folded(P, c2);
    await P.click('#toast .toast-act').catch(() => {}); await P.waitForTimeout(500);
    const undone = await P.locator(`${sel(c2)} [data-act="verdict"][data-v="later"]`).getAttribute('aria-pressed').catch(() => null);
    expect(!lat && undone === 'false', at('Decide later leaves the card open, and its Undo still takes it back (' + JSON.stringify({ folded: lat, pressed: undone }) + ')'));
    await P.click(`${sel(c2)} [data-act="verdict"][data-v="none"]`); await P.waitForTimeout(1200);
    expect(!(await folded(P, c2)), at('None of these leaves the card open'));
    await P.click(`${sel(c2)} [data-act="verdict"][data-v="none"]`); await P.waitForTimeout(200);
    // A fold that was waiting is over once the reviewer does something else: a pick, then None of these at once, then its
    // Undo gives the pick back, and the card stays open; a pick, folded at once, and its row opened again stays open.
    await pickIn(P, c2, firstOf(c2)); await P.click(`${sel(c2)} [data-act="verdict"][data-v="none"]`); await P.click('#toast .toast-act').catch(() => {}); await P.waitForTimeout(1200);
    const after = { folded: await folded(P, c2), back: await P.locator(pickCtl(c2, firstOf(c2))).getAttribute('aria-checked').catch(() => null) };
    await openCard(P, c); await pickIn(P, c, x); await P.click(`${sel(c)} .fold-up`); await P.waitForTimeout(150);
    const foldedNow = await folded(P, c); await openCard(P, c); await P.waitForTimeout(1000);
    const reopened = await folded(P, c);
    expect(!after.folded && after.back === 'true' && foldedNow && !reopened, at('a waiting fold never fires after the reviewer did something else on the card, or opened it again (' + JSON.stringify({ after, foldedNow, reopened }) + ')'));
    await openCard(P, c2); await P.click(`${sel(c2)} [data-act="verdict"][data-v="none"]`); await P.waitForTimeout(300);
    await pickIn(P, c2, firstOf(c2)); await P.fill(noteTa(c2), 'Typing a note right after the pick'); await P.waitForTimeout(1200);
    const typing = { folded: await folded(P, c2), inNote: await P.evaluate(s => document.activeElement === document.querySelector(s), noteTa(c2)) };
    expect(!typing.folded && typing.inNote, at('a card whose note is being typed doesn’t fold by itself (' + JSON.stringify(typing) + ')'));
    // A keyboard user who picks with Space and moves on within the moment keeps their place: the card doesn't fold
    // under them, and focus stays where they put it.
    await openCard(P, c3); await P.focus(pickCtl(c3, optsOf(c3)[1])); await P.keyboard.press('Space'); await P.focus(`${sel(c3)} [data-act="verdict"][data-v="none"]`); await P.waitForTimeout(1000);
    const kb = { folded: await folded(P, c3), on: await P.evaluate(() => (document.activeElement || {}).dataset?.v || '') };
    expect(!kb.folded && kb.on === 'none', at('a pick by keyboard, then focus moved on in the card within the moment: no fold, focus stays (' + JSON.stringify(kb) + ')'));
    // Focus in the note, dictation, or Improve right after a pick keep the card open, though nothing was typed.
    const c4 = ones[3];
    if (c4) {
      const [o1, o2] = optsOf(c4), box = noteBox(c4);
      await openCard(P, c4); await pickIn(P, c4, o1); await P.focus(noteTa(c4)); await P.waitForTimeout(1000);
      const inNote = await folded(P, c4);
      await openCard(P, c4); await pickIn(P, c4, o2); const micOn = await P.locator(`${box} [data-act="mic"]`).isVisible().catch(() => false);
      if (micOn) await P.click(`${box} [data-act="mic"]`); await P.waitForTimeout(1000);
      const dict = micOn ? await folded(P, c4) : null; if (micOn) { await openCard(P, c4); await P.click(`${box} [data-act="mic"]`).catch(() => {}); await P.waitForTimeout(200); } else skipped.add('dictation right after a pick');
      await openCard(P, c4); await P.fill(noteTa(c4), 'please make the second one calmer and a little slower'); await P.waitForTimeout(900);
      await pickIn(P, c4, o1); await P.click(`${box} [data-act="tidy"]`).catch(() => {}); await P.waitForTimeout(1000);
      const imp = await folded(P, c4); await P.click(`${box} [data-act="tidy-keep"]`).catch(() => {});
      expect(!inNote && dict !== true && !imp, at('focus in the note, dictation or Improve right after a pick keep the card open (' + JSON.stringify({ inNote, dict, imp }) + ')'));
    } else skipped.add('a fourth one-pick card for the note, dictation and Improve after a pick');
    const R = await open('', null, { reducedMotion: 'reduce' });
    await openCard(R, c3); await pickIn(R, c3, firstOf(c3)); await R.waitForTimeout(120);
    const still = await R.evaluate(s => { const el = document.querySelector(s), a = document.activeElement; return { folded: el.hasAttribute('data-folded'), onRow: !!a && !!a.closest(s + ' > .fold'), glide: el.getAnimations().length }; }, sel(c3));
    expect(still.folded && still.onRow && !still.glide, at('with Reduce Motion the card folds at once after the pick, with no glide, focus on the row (' + JSON.stringify(still) + ')'));
  });
  // Clear all my answers: a quiet control at the end of Review, with the page's own confirm (never the browser's), clears
  // every answer not yet sent, through the same save as an un-pick, so the db and other devices agree; Undo gives them
  // back; a sent answer is never cleared or changed.
  await dbFlow('r9-clear-all', FRESH_SEED, async ({ open, doc, at }) => {
    const ones = cards.filter(c => c.mode === 'one' && pickable(c) && optsOf(c).length >= 2), none = cards.find(c => c.mode === 'none'), many = cards.find(c => c.mode === 'many' && pickable(c));
    if (ones.length < 3) return skipped.add('three one-pick cards for Clear all my answers');
    const [sentC, pickC, laterC] = ones, P = await open();
    let dialogs = 0; P.on('dialog', d => { dialogs++; d.dismiss().catch(() => {}); });
    await openCard(P, sentC); await pickIn(P, sentC, firstOf(sentC)); await P.waitForTimeout(1300);
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1800); await idle(P);
    await openCard(P, pickC); await pickIn(P, pickC, optsOf(pickC)[1]); await P.waitForTimeout(150);
    await openCard(P, laterC); await P.click(`${sel(laterC)} [data-act="verdict"][data-v="later"]`); await P.waitForTimeout(150);
    if (many) { await openCard(P, many); await pickIn(P, many, firstOf(many)); await fillNote(P, many, 'Both blues'); }
    if (none) await fillNote(P, none, 'Mostly right');
    await P.waitForTimeout(1600);
    const cleared = [pickC, laterC, many, none].filter(Boolean), sent0 = doc('answers', sentC.key), word0 = await foldWord(P, sentC);
    const ctl = P.locator('#view-review [data-act="clear-all"]');
    const side = await P.evaluate(() => { const b = document.querySelector('#view-review [data-act="clear-all"]'); if (!b) return null; const ids = (b.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
      const last = [...document.querySelectorAll('#view-review > .dec')].pop(), c = getComputedStyle(b);
      return { vis: !!b.getClientRects().length, why: ids.map(i => (document.getElementById(i) || {}).textContent || '').join(' ').trim(), after: !!last && !!(last.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING), bg: c.backgroundColor, fill: getComputedStyle(document.querySelector('#send')).backgroundColor }; });
    expect(!!side && side.vis && side.after && /sent/i.test(side.why) && /stay/i.test(side.why) && side.bg !== side.fill,
      at('Clear all my answers is a quiet control at the end of Review, saying beside it that sent answers stay as they are (' + JSON.stringify(side) + ')'));
    if (!side || !side.vis) return;
    await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});     // Decide later's own Undo has gone
    await ctl.click(); await P.waitForTimeout(250);
    const conf = await P.evaluate(() => { const g = document.querySelector('#view-review .clear-confirm'), a = document.activeElement;
      return g && !g.hidden && g.getClientRects().length ? { text: g.textContent.replace(/\s+/g, ' ').trim(), focus: a && a.dataset.act, yes: !!g.querySelector('[data-act="clear-yes"]'), no: !!g.querySelector('[data-act="clear-no"]') } : null; });
    expect(!!conf && conf.yes && conf.no && conf.focus === 'clear-no' && new RegExp('\\b' + cleared.length + '\\b').test(conf.text) && !dialogs,
      at('the page asks first, in its own words (never the browser’s confirm), how many answers it clears, focus on keeping them (' + JSON.stringify({ conf, dialogs }) + ')'));
    await looks(P, 'r9-clear-confirm', '#view-review .clear-all');
    await P.click('#view-review [data-act="clear-no"]'); await P.waitForTimeout(400);
    const kept = doc('answers', pickC.key), focusBack = await P.evaluate(() => (document.activeElement || {}).dataset?.act);
    expect(!!kept && (kept.picks || []).length === 1 && focusBack === 'clear-all', at('Keep them changes nothing, and focus goes back to Clear all (' + JSON.stringify({ picks: kept && kept.picks, focusBack }) + ')'));
    await ctl.click(); await P.waitForTimeout(200); await P.click('#view-review [data-act="clear-yes"]'); await P.waitForTimeout(1800);
    const blank = d => !!d && !(d.picks || []).length && !d.verdict && !(d.note || '').trim() && !Object.keys(d.notes || {}).length && !d.useNote;
    const docs = cleared.map(c => [c.id, doc('answers', c.key)]), sent1 = doc('answers', sentC.key), word1 = await foldWord(P, sentC);
    const t = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim(), undo = await P.locator('#toast .toast-act').isVisible().catch(() => false);
    expect(docs.every(([, d]) => blank(d)) && !!sent1 && JSON.stringify([sent1.picks, sent1.rev, sent1.hash]) === JSON.stringify([sent0.picks, sent0.rev, sent0.hash]) && /^Sent /.test(word0) && word1 === word0 && undo && new RegExp('^Cleared ' + cleared.length + ' answers\\.').test(t),
      at('Clear them saves every answer not yet sent as cleared, leaves the sent answer as it was, and offers Undo (' + JSON.stringify({ docs: docs.map(([id, d]) => [id, d && [d.picks, d.verdict || '', d.note, d.rev]]), sent: [word0, word1], toast: t }) + ')'));
    await P.locator('#view-review [data-act="clear-all"]').scrollIntoViewIfNeeded(); const cb = await P.locator('#view-review [data-act="clear-all"]').boundingBox();
    await P.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2); await P.mouse.down(); await P.waitForTimeout(250);
    const sink = await P.evaluate(() => { const b = document.querySelector('#view-review [data-act="clear-all"]'); return { off: b.getAttribute('aria-disabled'), t: getComputedStyle(b).transform }; });
    await P.mouse.up(); await P.mouse.move(2, 2);
    expect(sink.off === 'true' && sink.t === 'none', at('Clear all with nothing to clear doesn’t sink when pressed (' + JSON.stringify(sink) + ')'));
    const Q = await open();
    const seen = await Q.evaluate(([ks, nk]) => ({ checked: ks.flatMap(k => [...document.querySelectorAll('#item-' + k + ' [aria-checked="true"], #item-' + k + ' [data-act="verdict"][aria-pressed="true"]')]).length, note: nk ? (document.querySelector('#item-' + nk + ' > .dec-body > .note textarea') || {}).value : '' }), [cleared.map(c => c.key), none ? none.key : '']);
    expect(seen.checked === 0 && !seen.note, at('another device opened after it sees the answers cleared (' + JSON.stringify(seen) + ')'));
    await P.click('#toast .toast-act').catch(() => {}); await P.waitForTimeout(1800);
    const back = cleared.map(c => [c, doc('answers', c.key)]);
    expect(blank(doc('answers', pickC.key)) === false && (doc('answers', pickC.key).picks || [])[0] === optsOf(pickC)[1].id && doc('answers', laterC.key).verdict === 'later' && (!none || doc('answers', none.key).note === 'Mostly right') && (!many || doc('answers', many.key).note === 'Both blues'),
      at('Undo gives every cleared answer back, saved (' + JSON.stringify(back.map(([c, d]) => [c.id, d && [d.picks, d.verdict || '', d.note]])) + ')'));
  });
  // Clear all leaves alone what it must (the review of round 9): a card in a send cut short (its part may be in
  // Comments), a card with two answers saved, and it clears exactly the cards its confirm named, not one that another
  // device answered while the confirm was open.
  await dbFlow('r9-clear-skips', FRESH_SEED, async ({ open, doc, put, recs, at }) => {
    const ones = cards.filter(c => c.mode === 'one' && pickable(c) && optsOf(c).length >= 2), many = cards.find(c => c.mode === 'many' && pickable(c));
    if (ones.length < 4 || !many) return skipped.add('four one-pick cards and a many-pick card for what Clear all leaves');
    const [sentC, goingC, twoC, lateC] = ones, P = await open();
    await fillLong(P, [sentC, goingC]);
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500); await idle(P);
    await P.evaluate(() => { window.__failReply = false; });
    const sub = subOf((await log(P)).sent[0] || ''), r0 = recs().find(r => r.id === sub);
    if (!r0 || r0.done !== 1 || wentIn(r0, goingC.id)) return problems.push(at('two long answers made no send cut with the second card still to go'));
    await openCard(P, twoC); await pickIn(P, twoC, firstOf(twoC)); await P.waitForTimeout(1500);
    const d2 = doc('answers', twoC.key); put('answers', twoC.key, { ...d2, conflict: { note: 'Another note' }, rev: d2.rev + 1, by: 'elsewhere', writes: { ...d2.writes, elsewhere: 1 } });
    await openCard(P, many); await pickIn(P, many, firstOf(many)); await P.waitForTimeout(1500);
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    const before = Object.fromEntries([goingC, twoC].map(c => [c.id, JSON.stringify(doc('answers', c.key))]));
    await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});
    await P.click('#view-review [data-act="clear-all"]'); await P.waitForTimeout(250);
    const q = ((await P.locator('#clear-q').textContent().catch(() => '')) || '').trim();
    // While the confirm is open, another device answers a card it didn't name.
    const d3 = doc('answers', lateC.key) || { round: DATA.round.id, card: lateC.id, picks: [], note: '', notes: {}, rev: 0, writes: {} };
    put('answers', lateC.key, { ...d3, round: DATA.round.id, card: lateC.id, picks: [firstOf(lateC).id], note: '', notes: {}, rev: (d3.rev || 0) + 1, by: 'elsewhere', writes: { ...(d3.writes || {}), elsewhere: 9 }, updatedAt: Date.now() });
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    const q2 = ((await P.locator('#clear-q').textContent().catch(() => '')) || '').trim();
    await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});     // the other device's edit has been said
    await P.click('#view-review [data-act="clear-yes"]'); await P.waitForTimeout(2200);
    const after = Object.fromEntries([goingC, twoC].map(c => [c.id, JSON.stringify(doc('answers', c.key))]));
    const t = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim(), dl = doc('answers', lateC.key), dm = doc('answers', many.key);
    expect(/\b1 card\b/.test(q) && q2 === q && after[goingC.id] === before[goingC.id] && after[twoC.id] === before[twoC.id] && !!dm && !(dm.picks || []).length && !!dl && (dl.picks || [])[0] === firstOf(lateC).id && /^Cleared 1 answer\./.test(t),
      at('Clear all leaves a card in a send still going and a card with two answers saved as they are, and clears exactly the card its confirm named (' + JSON.stringify({ q, q2, going: after[goingC.id] === before[goingC.id], two: after[twoC.id] === before[twoC.id], many: dm && dm.picks, late: dl && dl.picks, t }) + ')'));
  });
  // Clear them reads the answers fresh first: a send another device made while this tab's view was old is never cleared.
  await dbFlow('r9-clear-fresh', FRESH_SEED, async ({ open, doc, at }) => {
    const ones = cards.filter(c => c.mode === 'one' && pickable(c) && optsOf(c).length >= 2); if (ones.length < 2) return skipped.add('two one-pick cards for a fresh read before Clear all');
    const [a, b] = ones, P = await open();
    for (const c of [a, b]) { await openCard(P, c); await pickIn(P, c, firstOf(c)); await P.waitForTimeout(200); }
    await P.waitForTimeout(1500);
    await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});
    await P.click('#view-review [data-act="clear-all"]'); await P.waitForTimeout(250);
    await P.evaluate(() => { window.__muteAnswers = true; });
    const Q = await open(); await Q.locator(SEND).click({ timeout: 3000 }); await Q.waitForTimeout(1800); await idle(Q);
    const sent = ((await log(Q)).sent || []).length;
    await P.click('#view-review [data-act="clear-yes"]'); await P.waitForTimeout(2500);
    const da = doc('answers', a.key), db_ = doc('answers', b.key), wa = await foldWord(P, a);
    // And it says so (the review of round 9): nothing was cleared, and why.
    const t = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim();
    expect(sent === 1 && !!da && (da.picks || []).length === 1 && !!db_ && (db_.picks || []).length === 1 && /^Nothing was cleared: those answers were sent/.test(t),
      at('Clear them reads the answers fresh first: answers another device sent meanwhile are never cleared, and the message says nothing was cleared (' + JSON.stringify({ sent, a: da && da.picks, b: db_ && db_.picks, wa, t }) + ')'));
  });
  // Undo of Clear all gives an answer back as it was: one held because Claude changed its card stays held (Keep my
  // answer, never a fresh answer), and a card another device answered again since keeps that newer answer.
  await dbFlow('r9-clear-undo', FRESH_SEED, async ({ open, doc, serve, at }) => {
    const c = shipCard() || oneOf(), d = cards.find(k => k !== c && k.mode === 'one' && pickable(k) && optsOf(k).length >= 2);
    if (!c || !d) return skipped.add('two one-pick cards for Undo of Clear all');
    const x = optsOf(c)[0], P = await open();
    await openCard(P, c); await pickIn(P, c, x); await openCard(P, d); await pickIn(P, d, firstOf(d)); await P.waitForTimeout(1500);
    let data; try { data = rebuild(r => { const k = r.cards.find(k => k.id === c.id); ((k.choices && k.choices.length) ? k.choices : k.options).find(o => o.id === x.id).label = 'Ship it now'; }); } catch (e) { return problems.push(at(String(e.message))); }
    serve(data); await P.reload(); await P.waitForTimeout(1500);
    const seen0 = (doc('answers', c.key) || {}).seen, held0 = await P.locator(`${sel(c)} [data-act="keep"]`).isVisible().catch(() => false), bar0 = await barText(P);
    await P.click('#view-review [data-act="clear-all"]'); await P.waitForTimeout(250); await P.click('#view-review [data-act="clear-yes"]'); await P.waitForTimeout(1800);
    const cleared = !((doc('answers', c.key) || {}).picks || []).length && !((doc('answers', d.key) || {}).picks || []).length;
    const Q = await open('', null, {}); await openCard(Q, d); const y = optsOf(d)[1]; await pickIn(Q, d, y); await Q.waitForTimeout(1500);
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    await P.click('#toast .toast-act').catch(() => {}); await P.waitForTimeout(1800);
    const dc = doc('answers', c.key) || {}, dd = doc('answers', d.key) || {}, held1 = await P.locator(`${sel(c)} [data-act="keep"]`).isVisible().catch(() => false), bar1 = await barText(P), w1 = await foldWord(P, c);
    expect(held0 && cleared && (dc.picks || [])[0] === x.id && !!(seen0 || {}).sig && (dc.seen || {}).sig === seen0.sig && !dc.kept && held1 && /^1 answer ready\. One card changed since you answered/.test(bar1) && (dd.picks || [])[0] === y.id,
      at('Undo gives back an answer held for a changed card still held (Keep my answer), and leaves a card another device answered since with that answer (' + JSON.stringify({ held0, cleared, picks: dc.picks, seen: (dc.seen || {}).sig === (seen0 || {}).sig, kept: dc.kept, held1, bar0, bar1, w1, d: dd.picks }) + ')'));
  });
  // The owner, round 8: a send cut short offers only the way forward among the bar's buttons. Not sending the rest is a
  // quiet link inside What's left; it still writes a drop that covers only what has no confirmation, and posts nothing.
  await dbFlow('r9-drop-link', FRESH_SEED, async ({ open, recs, doc, put, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for Don’t send the rest');
    const P = await open();
    await fillLong(P, cs);
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500);
    await P.evaluate(() => { window.__failReply = false; });
    const sub = subOf((await log(P)).sent[0] || ''), r0 = recs().find(r => r.id === sub);
    if (!r0 || r0.total !== 2 || r0.done !== 1) return problems.push(at('two long answers made no send cut after its first part'));
    const acts = await P.evaluate(() => [...document.querySelectorAll('#sendbar #baracts .act')].filter(b => b.getClientRects().length).map(b => b.textContent.trim()));
    const l0 = await sendLabel(P);
    expect(l0 === 'Send the rest' && !acts.some(t => /drop|don.t send/i.test(t)), at('a send cut short: the bar offers only Send the rest, no way to drop it among its buttons (' + JSON.stringify({ l0, acts }) + ')'));
    await looks(P, 'r9-cut-bar', '#sendbar');
    await P.click('#what'); await P.waitForTimeout(200);
    const measure = () => P.evaluate(() => { const b = document.querySelector('#whatgoes [data-act="drop-rest"]'); if (!b || !b.getClientRects().length) return null;
      const col = v => { const i = document.createElement('i'); i.style.color = v; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; }, c = getComputedStyle(b), r = b.getBoundingClientRect(), list = document.querySelector('#whatgoes ul');
      const box = document.querySelector('#whatgoes').getBoundingClientRect();
      return { t: b.textContent.trim(), tag: b.tagName, inView: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.left >= 0 && r.right <= document.documentElement.clientWidth, bg: c.backgroundColor, quiet: [col('var(--ink-2)'), col('var(--ink-3)')].includes(c.color), h: Math.round(r.height), afterList: !!list && !!(list.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) }; });
    const lk = await measure(); await P.setViewportSize({ width: 320, height: 700 }); await P.waitForTimeout(250); const lk320 = await measure(); await P.setViewportSize({ width: 390, height: 844 }); await P.waitForTimeout(250);
    expect(!!lk320 && lk320.inView && lk320.h <= 48, at('at 320 px Don’t send the rest is on one line, inside the screen and What’s left (' + JSON.stringify(lk320) + ')'));
    expect(!!lk && lk.t === 'Don’t send the rest' && lk.tag === 'BUTTON' && lk.inView && (lk.bg === 'rgba(0, 0, 0, 0)' || lk.bg === 'transparent') && lk.quiet && lk.h >= 44 && lk.h <= 48 && lk.afterList,
      at('What’s left ends with a quiet Don’t send the rest, in view however long the list: on one line, no fill, the second or third ink, 44 px to tap, after the list (' + JSON.stringify(lk) + ')'));
    await looks(P, 'r9-cut-left', () => P);
    await P.click('#what').catch(() => {}); await P.waitForTimeout(150);
    if (!(await P.locator('#whatgoes').isVisible())) { await P.click('#what'); await P.waitForTimeout(150); }
    // What's left drawn again (an answer still to go changed on another device) keeps focus on Don't send the rest.
    await P.focus('#whatgoes [data-act="drop-rest"]');
    const dl = doc('answers', cs[1].key); put('answers', cs[1].key, { ...dl, note: 'Changed elsewhere', rev: dl.rev + 1, by: 'elsewhere', writes: { ...dl.writes, elsewhere: 1 }, updatedAt: Date.now() });
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    const kept = await P.evaluate(() => ({ act: (document.activeElement || {}).dataset?.act || '', now: (document.querySelector('#whatgoes') || {}).textContent?.includes('Changed elsewhere') }));
    expect(kept.act === 'drop-rest' && kept.now, at('What’s left drawn again keeps focus on Don’t send the rest (' + JSON.stringify(kept) + ')'));
    await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});     // the other device's edit has been said
    const L0 = await log(P), n0 = L0.sent.length + L0.replies.length;
    await P.click('#whatgoes [data-act="drop-rest"]', { timeout: 3000 }); await P.click('#whatgoes [data-act="drop-yes"]', { timeout: 3000 }); await P.waitForTimeout(1800); await idle(P);
    const r1 = recs().find(r => r.id === sub), L1 = await log(P), l1 = await sendLabel(P), b1 = await barText(P), f = await P.evaluate(() => { const a = document.activeElement; return a && (a.id || a.dataset.act || a.tagName); });
    const t = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim();
    expect(!!r1 && r1.drop && r1.done === 1 && L1.sent.length + L1.replies.length === n0 && l1 !== 'Send the rest' && !/rest hasn’t gone/.test(b1) && f === 'send' && /won’t be sent/.test(t),
      at('Don’t send the rest writes a drop of the part not confirmed, posts nothing, says so, and leaves focus on Send (' + JSON.stringify({ drop: r1 && r1.drop, done: r1 && r1.done, posts: L1.sent.length + L1.replies.length - n0, l1, b1, f, t }) + ')'));
  });
  // ----- 0.7: Send's bar -----
  // Send as it is drawn: how see-through it is (its own and its ancestors'), its label's contrast on its own fill laid
  // over the bar, its fill, its width, and whether it says it is busy.
  const sendLook = P => P.evaluate(() => {
    const b = document.querySelector('#send'), lab = b.querySelector('span'), inner = b.closest('.inner');
    // rgb()/rgba(), or color(srgb r g b / a) as a color-mix() resolves (0 to 1 each).
    const rgba = s => { const m = (s.match(/[\d.]+/g) || []).map(Number), c = /^color\(srgb/.test(s) ? [...m.slice(0, 3).map(x => x * 255), ...m.slice(3)] : m; return c.length === 3 ? [...c, 1] : c.length ? c : [0, 0, 0, 0]; };
    const over = (c, g) => [0, 1, 2].map(i => c[i] * c[3] + g[i] * (1 - c[3]));
    const lum = c => c.map(x => x / 255).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (x, y) => { const A = lum(x), B = lum(y); return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05); };
    let op = 1; for (let e = b; e && e !== document.documentElement; e = e.parentElement) op *= +getComputedStyle(e).opacity;
    const page = over(rgba(getComputedStyle(document.body).backgroundColor), over(rgba(getComputedStyle(document.documentElement).backgroundColor), [255, 255, 255]));
    const ground = over(rgba(getComputedStyle(inner).backgroundColor), page);
    const fill = over(rgba(getComputedStyle(b).backgroundColor), ground), ink = over(rgba(getComputedStyle(lab).color), fill);
    return { off: b.getAttribute('aria-disabled') === 'true', busy: b.getAttribute('aria-busy') === 'true', label: lab.textContent, op: +op.toFixed(2), contrast: +ratio(ink, fill).toFixed(2), fill: fill.map(Math.round).join(), w: +b.getBoundingClientRect().width.toFixed(1) };
  });
  // Send stays readable and says what it's doing. Blocked, it keeps full opacity and a label at 4.5:1 on a fill of
  // its own (never the enabled one, dimmed); sending, it keeps its fill, its contrast and its width, and says busy; and a
  // Send blocked because the page can't send here says why in the bar's own visible words, whatever else the bar says.
  for (const [name, scheme] of [['send-legible', 'light'], ['send-legible-dark', 'dark']]) await dbFlow(name, FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for Send’s look');
    const P = await open('', null, { colorScheme: scheme });
    const s0 = await sendLook(P);
    await openCard(P, c); await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1500);
    const s1 = await sendLook(P);
    expect(s0.off && !s1.off && s0.op === 1 && s0.contrast >= 4.5 && s0.fill !== s1.fill,
      at(scheme + ': a blocked Send is drawn whole, its label 4.5:1 on a fill of its own, not the enabled Send dimmed (' + JSON.stringify({ blocked: s0, ready: s1 }) + ')'));
    await P.evaluate(() => { window.__holdWrites = true; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(400);
    const s2 = await sendLook(P), b2 = await barText(P);
    await P.evaluate(() => window.__releaseWrites()); await P.waitForTimeout(2500); await idle(P);
    const s3 = await sendLook(P);
    expect(s2.label === 'Sending…' && s2.busy && s2.op === 1 && s2.contrast >= 4.5 && s2.fill === s1.fill && s2.w >= s1.w - 0.5 && !!b2 && !s3.busy,
      at(scheme + ': while it sends, Send keeps its fill, its contrast and its width, and says busy; once done, not busy (' + JSON.stringify({ ready: s1, sending: s2, bar: b2, after: s3 }) + ')'));
    if (scheme !== 'light') {
      // In forced colours (Windows High Contrast) a sending Send keeps the ready Send's colours, never a blocked one's
      // GrayText (once, here: forced colours ignore the scheme).
      await openCard(P, c); await pickIn(P, c, optsOf(c)[1]); await P.waitForTimeout(1500);
      await P.emulateMedia({ forcedColors: 'active' }); await P.waitForTimeout(200);
      const fc = () => P.evaluate(() => { const b = document.querySelector('#send'), i = document.createElement('i'); i.style.color = 'GrayText'; document.body.append(i); const gray = getComputedStyle(i).color; i.remove();
        return { off: b.getAttribute('aria-disabled') === 'true', busy: b.getAttribute('aria-busy') === 'true', col: getComputedStyle(b.querySelector('span')).color, edge: getComputedStyle(b).borderTopColor, gray }; });
      const f0 = await fc();
      await P.evaluate(() => { window.__holdWrites = true; });
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(400);
      const f1 = await fc();
      await P.evaluate(() => window.__releaseWrites()); await P.waitForTimeout(2500); await idle(P);
      await P.emulateMedia({ forcedColors: 'none' });
      expect(!f0.off && f1.busy && f1.col === f0.col && f1.edge === f0.edge && f1.col !== f1.gray,
        at('in forced colours a sending Send keeps the ready Send’s words and edge, not a blocked Send’s GrayText (' + JSON.stringify({ ready: f0, sending: f1 }) + ')'));
      return;
    }
    // Blocked because there is no line to Claude, while the bar says something else first (a change that didn't save).
    await P.evaluate(() => { window.__noSession = true; document.dispatchEvent(new Event('visibilitychange')); }); await P.waitForTimeout(500);
    await P.evaluate(() => { window.__failWrites = true; });
    await openCard(P, c); await pickIn(P, c, optsOf(c)[1]); await P.waitForTimeout(2000);
    const s4 = await sendLook(P), b4 = await barText(P), why = await P.evaluate(() => document.querySelector('#sendwhy').textContent.trim());
    await P.evaluate(() => { window.__failWrites = false; });
    const head = (why.match(/^.*?[.!?…](?=\s|$)/) || [why])[0];
    expect(s4.off && !!why && b4.includes(head) && /hasn’t saved/.test(b4) && (b4.match(/[.!?](?=\s|$)/g) || []).length <= 2 && s4.op === 1,
      at('a Send blocked because Claude isn’t connected says so in the bar’s visible words, beside Send, also while the bar says a change didn’t save, in two sentences at most (' + JSON.stringify({ bar: b4, why, send: s4 }) + ')'));
  });
  // The bar's actions on show, by what they do.
  const barActs = P => P.evaluate(() => [...document.querySelectorAll('#baracts [data-act]')].filter(b => b.getClientRects().length).map(b => b.dataset.act + ':' + b.textContent.trim()));
  // When Send waits for the saved answers and their reads keep failing, the bar offers Try again: it reads them at once
  // (not at the next timed retry), says Loading meanwhile, and another failure says so again, typed words kept.
  await dbFlow('send-load-retry', FRESH_SEED, async ({ open, at }) => {
    const c = noteCardForSeed || cards[0];
    const P = await open('plan=hang');
    const a0 = await barActs(P), b0 = await barText(P);
    await P.evaluate(() => { window.__failQuery = true; window.__slowQuery = 1500; });
    await P.waitForFunction(() => /haven’t loaded yet/.test(document.querySelector('#barmsg').textContent), null, { timeout: 15000 });
    await openCard(P, c); await P.locator(noteTa(c)).fill('Typed while the answers were away'); await P.waitForTimeout(300);
    const a1 = await barActs(P), b1 = await barText(P);
    expect(/Loading your saved answers/.test(b0) && !a0.some(x => x.startsWith('bar-load')) && a1.includes('bar-load:Try again'),
      at('while the saved answers load the bar offers nothing; once their read gives up, it offers Try again (' + JSON.stringify({ b0, a0, b1, a1 }) + ')'));
    const q0 = (await log(P)).queries.filter(x => x.c === 'answers').length;
    await P.click('#baracts [data-act="bar-load"]'); await P.waitForTimeout(300);
    const q1 = (await log(P)).queries.filter(x => x.c === 'answers').length, b2 = await barText(P), a2 = await barActs(P);
    await P.waitForFunction(() => /haven’t loaded yet/.test(document.querySelector('#barmsg').textContent), null, { timeout: 9000 }).catch(() => {});
    const b3 = await barText(P), a3 = await barActs(P), kept = await P.inputValue(noteTa(c));
    expect(q1 > q0 && /Loading your saved answers/.test(b2) && !a2.some(x => x.startsWith('bar-load')) && /haven’t loaded yet/.test(b3) && a3.includes('bar-load:Try again') && kept === 'Typed while the answers were away',
      at('Try again reads the answers at once and says Loading; when that read fails too, the bar says so again and offers Try again, the typed words kept (' + JSON.stringify({ reads: q1 - q0, b2, a2, b3, a3, kept }) + ')'));
    await P.evaluate(() => { window.__failQuery = false; window.__slowQuery = 0; });
    const t0 = Date.now(); await P.click('#baracts [data-act="bar-load"]');
    await P.waitForFunction(() => !/haven’t loaded yet|Loading your saved answers/.test(document.querySelector('#barmsg').textContent), null, { timeout: 2500 }).catch(() => {});
    const b4 = await barText(P), ms = Date.now() - t0, kept2 = await P.inputValue(noteTa(c));
    expect(!/haven’t loaded yet|Loading your saved answers/.test(b4) && ms < 2500 && kept2.includes('Typed while the answers were away'),
      at('Try again, once the db answers, loads the saved answers at once, and the typed words stay (' + JSON.stringify({ b4, ms, kept2 }) + ')'));
  });
  // A newer round: the bar's words stay, and Reload beside them does what they say. It is a button 44 px tall on a
  // phone, said once however often the record says it or the page draws the bar again, and with Reduce Motion it has
  // no transition.
  await dbFlow('send-newer-reload', FRESH_SEED, async ({ open, put, at }) => {
    const P = await open('', null, { reducedMotion: 'reduce' });
    let loads = 0; P.on('load', () => { loads++; });
    await P.evaluate(() => { const s = document.querySelector('#barsay'); window.__said = []; new MutationObserver(() => { if (s.textContent) window.__said.push(s.textContent); }).observe(s, { childList: true, characterData: true, subtree: true }); });
    const newer = n => ({ ...PROGRESS, round: 'r-next', order: [DATA.round.id, 'r-next'], rounds: [], work: [], updated: new Date(Date.now() + n).toISOString(), seq: (PROGRESS.seq || 0) + n });
    put('progress', 'now', newer(5000)); await P.waitForTimeout(800);
    put('progress', 'now', newer(6000)); await P.waitForTimeout(800);
    // After the status has emptied (10 s): the record again, and the page drawing the bar again with the same words
    // (coming back to the tab redraws it), which must not say them a second time.
    await P.waitForTimeout(10500); put('progress', 'now', newer(17000)); await P.waitForTimeout(800);
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(800);
    const b = await barText(P), said = await P.evaluate(() => window.__said);
    const r = await P.evaluate(() => { const x = [...document.querySelectorAll('#baracts [data-act]')].find(e => e.getClientRects().length && /Reload/.test(e.textContent)); if (!x) return null;
      const c = getComputedStyle(x); return { tag: x.tagName, act: x.dataset.act, name: x.textContent.trim(), h: Math.round(x.getBoundingClientRect().height), moves: c.transitionDuration.split(',').some(d => parseFloat(d) > 0) || x.getAnimations().length > 0 }; });
    expect(b === 'Claude has started a newer round. Reload the page to see it.' && !!r && r.tag === 'BUTTON' && r.name === 'Reload' && r.h >= 44 && !r.moves && said.filter(t => t === b).length === 1,
      at('a newer round: the bar’s words stay, with a Reload button 44 px tall, no transition with Reduce Motion, said once (' + JSON.stringify({ b, r, said }) + ')'));
    if (!r) return;
    const l0 = loads; await P.click('#baracts [data-act="' + r.act + '"]'); await P.waitForTimeout(1500);
    expect(loads === l0 + 1, at('Reload loads the page again (' + (loads - l0) + ' loads)'));
  });
  // Ctrl or Cmd+Enter sends, through Send itself, wherever the keyboard is in Review; a plain Enter in a note is a new
  // line. Send shows the shortcut where there is a keyboard, and names it to screen readers; on a phone, no hint.
  await dbFlow('send-shortcut', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for the Send shortcut');
    const D = await open('', { width: 1280, height: 900 });
    const hint = P => P.evaluate(() => { const b = document.querySelector('#send'), k = b.querySelector('kbd'); return { keys: b.getAttribute('aria-keyshortcuts') || '', shown: !!k && k.getClientRects().length > 0 && getComputedStyle(k).visibility !== 'hidden', text: k ? k.textContent + getComputedStyle(k, '::before').content : '', words: b.textContent.trim(), hidden: !!k && k.getAttribute('aria-hidden') === 'true' }; });
    const h0 = await hint(D);
    await D.keyboard.press('ControlOrMeta+Enter'); await D.waitForTimeout(800);
    const n0 = (await log(D)).sent.length;
    await openCard(D, c); await pickIn(D, c, firstOf(c)); await D.waitForTimeout(300);
    await D.locator(noteTa(c)).click(); await D.keyboard.type('One line'); await D.keyboard.press('Enter'); await D.keyboard.type('and another'); await D.waitForTimeout(1500);
    const v = await D.inputValue(noteTa(c)), n1 = (await log(D)).sent.length;
    await D.evaluate(() => { window.__holdWrites = true; });
    await D.keyboard.press('ControlOrMeta+Enter'); await D.waitForTimeout(400);
    const hs = { ...(await hint(D)), label: await D.evaluate(() => (document.querySelector('#send span') || {}).textContent || '') };
    await D.evaluate(() => window.__releaseWrites()); await D.waitForTimeout(2500); await idle(D);
    expect(hs.label === 'Sending…' && !hs.shown && !hs.keys, at('while Send reads “Sending…” it shows and names no shortcut (' + JSON.stringify(hs) + ')'));
    const n2 = (await log(D)).sent.length, v2 = await D.inputValue(noteTa(c)), b2 = await barText(D);
    expect(/Control\+Enter/.test(h0.keys) && /Meta\+Enter/.test(h0.keys) && h0.shown && h0.hidden && /⌘|Ctrl/.test(h0.text) && h0.words === 'Send to Claude',
      at('Send shows its shortcut where there is a keyboard, hidden from screen readers, which hear it from aria-keyshortcuts, and its own text stays its words (' + JSON.stringify(h0) + ')'));
    expect(n0 === 0 && v === 'One line\nand another' && n1 === 0 && n2 === 1 && v2 === v && /^Sent to Claude/.test(b2),
      at('Ctrl or Cmd+Enter in a note sends through Send, a plain Enter is a new line, and with nothing to send it does nothing (' + JSON.stringify({ n0, v, n1, n2, b2 }) + ')'));
    const M = await open();
    const h1 = await hint(M);
    expect(!h1.shown, at('on a phone Send shows no shortcut (' + JSON.stringify(h1) + ')'));
  });
  // The shortcut is only for a new send. While a send is unfinished, Send is Post it, It's there, Send the rest or Send
  // as it is now: each is a deliberate act on that send (answers.md: uncertain delivery never posts again by itself), so
  // Ctrl or Cmd+Enter, even in another card's note, posts nothing and records nothing, and Send shows and names no keys.
  for (const [name, mode] of [['send-shortcut-unsure', 'unsure'], ['send-shortcut-rest', 'rest']]) await dbFlow(name, FRESH_SEED, async ({ open, recs, at }) => {
    const keysOf = P => P.evaluate(() => { const b = document.querySelector('#send'), k = b.querySelector('kbd'); return { keys: b.getAttribute('aria-keyshortcuts') || '', shown: !!k && k.getClientRects().length > 0 && getComputedStyle(k).visibility !== 'hidden' }; });
    const posts = async P => { const L = await log(P); return L.sent.length + L.replies.length; };
    const P = await open('bare=1', { width: 1280, height: 900 });
    let sub = '', inSend = [];
    if (mode === 'unsure') {
      // Part 2 goes out and its answer is lost on the way back (as p1-cut): after a reload, Post it.
      inSend = cards.slice(0, 3); const words = Math.ceil(520 / inSend.length);
      for (const [i, c] of inSend.entries()) await fillNote(P, c, `Long note ${i}: ` + Array.from({ length: words }, (_, k) => `word${i}x${k}`).join(' ') + ` END${i}`);
      await P.waitForTimeout(1300);
      await P.evaluate(() => { window.__hangAfterReply = true; });
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(1800);
      sub = subOf((await log(P)).sent[0] || '');
      await P.reload(); await P.waitForTimeout(1800);
      await P.evaluate(() => { window.__hangAfterReply = false; });
    } else {
      // Cut short after part 1 (as send-drop-ask): Send the rest.
      inSend = cards.filter(pickable).slice(0, 2); if (inSend.length < 2) return skipped.add('two pickable cards for a send cut short');
      await fillLong(P, inSend);
      await P.evaluate(() => { window.__failReply = 'rate_limited'; });
      await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500); await idle(P);
      await P.evaluate(() => { window.__failReply = false; });
      sub = subOf((await log(P)).sent[0] || '');
    }
    const r0 = recs().find(r => r.id === sub), want = mode === 'unsure' ? 'Post it' : 'Send the rest';
    const other = cards.find(c => !inSend.includes(c));
    if (!r0 || r0.done !== 1 || (await sendLabel(P)) !== want || !other) return problems.push(at('no send waiting on ' + want + ' (' + JSON.stringify({ done: r0 && r0.done, label: await sendLabel(P), other: !!other }) + ')'));
    const press = async () => {
      const p0 = await posts(P), k = await keysOf(P), label = await sendLabel(P);
      await openCard(P, other); await P.locator(noteTa(other)).click(); await P.keyboard.type(' a thought');
      await P.keyboard.press('ControlOrMeta+Enter'); await P.waitForTimeout(2500); await idle(P);
      const r = recs().find(x => x.id === sub);
      return { label, k, more: (await posts(P)) - p0, done: r && r.done, oks: r ? [...r.ok.values()].flat().length : -1, dropped: !!(r && r.dropped) };
    };
    const a = await press();
    expect(!a.k.keys && !a.k.shown && a.more === 0 && a.done === 1 && a.oks === 1 && !a.dropped,
      at('beside ' + want + ', Send names and shows no shortcut, and Ctrl or Cmd+Enter in another card’s note posts nothing and records nothing (' + JSON.stringify(a) + ')'));
    if (mode !== 'unsure') {
      // Send the rest blocked because Claude isn't connected says so in the bar's visible words, beside Send.
      await P.evaluate(() => { window.__noSession = true; document.dispatchEvent(new Event('visibilitychange')); }); await P.waitForTimeout(800);
      const s = await sendLook(P), t = await barText(P);
      expect(s.off && s.label === 'Send the rest' && /^1 of 2 parts sent\. /.test(t) && /isn’t connected/.test(t) && (t.match(/[.!?](?=\s|$)/g) || []).length <= 2,
        at('a Send the rest blocked because Claude isn’t connected says so in the bar’s visible words, in two sentences at most (' + JSON.stringify({ bar: t, send: s }) + ')'));
      return;
    }
    // An answer still to go changes: It's there, which would record the reviewer's confirmation.
    const left = inSend.find(c => !wentIn(r0, c.id));
    await fillNote(P, left, 'Do not ship'); await P.waitForTimeout(1400);
    const b = await press();
    expect(b.label === 'It’s there' && !b.k.keys && !b.k.shown && b.more === 0 && b.done === 1 && b.oks === 1 && !b.dropped,
      at('beside It’s there, Send names and shows no shortcut, and Ctrl or Cmd+Enter writes no confirmation (' + JSON.stringify(b) + ')'));
  });
  // Don't send the rest asks first: how many parts won't go, the safe choice focused; Keep it (or Escape) writes
  // nothing, and only the confirm writes the drop.
  await dbFlow('send-drop-ask', FRESH_SEED, async ({ open, recs, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for Don’t send the rest');
    const P = await open();
    await fillLong(P, cs);
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500); await idle(P);
    await P.evaluate(() => { window.__failReply = false; });
    const sub = subOf((await log(P)).sent[0] || ''), r0 = recs().find(r => r.id === sub);
    if (!r0 || r0.total !== 2 || r0.done !== 1) return problems.push(at('two long answers made no send cut after its first part'));
    await P.click('#what'); await P.waitForTimeout(200);
    await P.click('#whatgoes [data-act="drop-rest"]'); await P.waitForTimeout(400);
    const ask = await P.evaluate(() => { const g = document.querySelector('#whatgoes [role="group"]'); const f = document.activeElement;
      return g && g.getClientRects().length ? { q: (document.getElementById(g.getAttribute('aria-labelledby')) || {}).textContent || '', btns: [...g.querySelectorAll('button')].map(b => b.textContent.trim()), focus: f && g.contains(f) ? f.textContent.trim() : '' } : null; });
    const r1 = recs().find(r => r.id === sub);
    expect(!!ask && /1 part/.test(ask.q) && /won’t go to Claude/.test(ask.q) && ask.btns.length === 2 && /^Keep/.test(ask.focus) && !r1.drop,
      at('Don’t send the rest asks first, saying how many parts won’t go, with the safe choice focused, and writes nothing yet (' + JSON.stringify({ ask, drop: r1 && r1.drop }) + ')'));
    if (!ask) return;
    await P.keyboard.press('Escape'); await P.waitForTimeout(250);
    const e1 = await P.evaluate(() => ({ open: !!document.querySelector('#whatgoes [role="group"]'), f: (document.activeElement || {}).dataset?.act || '' }));
    await P.click('#whatgoes [data-act="drop-rest"]'); await P.waitForTimeout(300);
    await P.click('#whatgoes [role="group"] button:has-text("Keep")'); await P.waitForTimeout(250);
    const k1 = await P.evaluate(() => ({ open: !!document.querySelector('#whatgoes [role="group"]'), f: (document.activeElement || {}).dataset?.act || '' }));
    const r2 = recs().find(r => r.id === sub);
    expect(!e1.open && e1.f === 'drop-rest' && !k1.open && k1.f === 'drop-rest' && !r2.drop,
      at('Escape or Keep closes the question, writes nothing and leaves focus on Don’t send the rest (' + JSON.stringify({ e1, k1, drop: r2.drop }) + ')'));
    const L0 = await log(P), n0 = L0.sent.length + L0.replies.length;
    await P.click('#whatgoes [data-act="drop-rest"]'); await P.waitForTimeout(300);
    await P.click('#whatgoes [role="group"] button:not(:has-text("Keep"))'); await P.waitForTimeout(1800); await idle(P);
    const r3 = recs().find(r => r.id === sub), L1 = await log(P);
    expect(!!r3 && r3.drop && r3.done === 1 && L1.sent.length + L1.replies.length === n0, at('the confirm writes the drop and posts nothing (' + JSON.stringify({ drop: r3 && r3.drop, posts: L1.sent.length + L1.replies.length - n0 }) + ')'));
  });
  // Send stays above a phone's keyboard: as the visible part of the page shrinks under it, the bar and a message rise
  // with it, and anything scrolled to stops above them; when it goes, they come back down.
  await dbFlow('send-keyboard', FRESH_SEED, async ({ open, at }) => {
    const c = noteCardForSeed || cards[0];
    const P = await open();
    await openCard(P, c); await P.locator(noteTa(c)).focus();
    const kb = h => P.evaluate(h => { const v = window.visualViewport; Object.defineProperty(v, 'height', { configurable: true, get: () => h }); v.dispatchEvent(new Event('resize')); }, h);
    const where = () => P.evaluate(() => { const r = document.querySelector('#sendbar .inner').getBoundingClientRect(), t = document.querySelector('#toast');
      return { bar: Math.round(r.bottom), toast: Math.round(parseFloat(getComputedStyle(t).bottom)), pad: Math.round(parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom)), vv: Math.round(visualViewport.height + visualViewport.offsetTop) }; });
    const w0 = await where();
    await kb(500); await P.waitForTimeout(400);
    const w1 = await where();
    await kb(844); await P.waitForTimeout(400);
    const w2 = await where();
    expect(w1.bar <= 500 + 1 && w1.bar >= 500 - 40 && w1.toast >= w0.toast + 344 - 1 && w1.pad >= w0.pad + 344 - 1 && Math.abs(w2.bar - w0.bar) <= 1 && Math.abs(w2.toast - w0.toast) <= 1,
      at('with a keyboard taking the bottom 344 px, Send sits just above it, a message and anything scrolled to above that; with it gone, all come back (' + JSON.stringify({ w0, w1, w2 }) + ')'));
  });
  // Bigger touch targets on phones, without overlapping: every control on Review (each card open), the bar (What goes
  // open) and Work (each row open) takes a tap over 44 by 44 px around its centre, a link inside running words 24, and a
  // tap on its centre reaches it, never a neighbour drawn over it.
  await dbFlow('send-targets', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for touch targets');
    const P = await open();
    await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1300);
    const small = (within = 'body') => P.evaluate(async within => {
      const els = [...document.querySelectorAll(within)].flatMap(w => [...w.querySelectorAll('button, a[href], summary, input:not([type=hidden]), select, [role="radio"], [role="checkbox"], [role="button"], [tabindex="0"]')])
        .filter(e => e.getClientRects().length && e.checkVisibility({ visibilityProperty: true }) && !e.closest('[hidden], #viewer, .skip') && !(e.closest('details:not([open])') && e.tagName !== 'SUMMARY') && !e.closest('[inert]'));
      const bad = [];
      for (const el of els) {
        el.scrollIntoView({ block: 'center' }); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const name = ((el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 30)) + ' <' + el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.split(' ')[0] : '') + '>';
        const hits = (x, y) => { const h = document.elementFromPoint(x, y); return !!h && (h === el || el.contains(h)); };
        if (!hits(cx, cy)) { const h = document.elementFromPoint(cx, cy); bad.push(name + ' covered by ' + (h ? h.tagName.toLowerCase() + '.' + h.className : 'nothing')); continue; }
        const ext = (dx, dy) => { let n = 0; while (n < 30 && hits(cx + dx * (n + 1), cy + dy * (n + 1))) n++; return n; };
        const w = ext(-1, 0) + ext(1, 0) + 1, h = ext(0, -1) + ext(0, 1) + 1;
        const need = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && !!el.closest('.md p, .md li') ? 24 : 44;
        if (w < need || h < need) bad.push(name + ' ' + w + '×' + h);
      }
      return bad;
    }, within);
    // The page with What goes shut (open, it lies over the page on purpose), then the bar with it open.
    await P.evaluate(() => document.querySelectorAll('#view-review .dec[data-folded] > .fold button').forEach(b => b.click())); await P.waitForTimeout(500);
    const review = await small();
    await P.click('#what'); await P.waitForTimeout(300);
    review.push(...(await small('#sendbar')).map(x => 'with What goes open: ' + x));
    await P.click('#what'); await P.waitForTimeout(200);
    await P.evaluate(() => { location.hash = '#work'; }); await P.waitForTimeout(800);
    await P.evaluate(() => document.querySelectorAll('#view-work details:not([open]) > summary').forEach(s => s.click())); await P.waitForTimeout(600);
    const work = await small();
    expect(!review.length && !work.length, at('on a phone every control on Review, the bar and Work can be tapped over 44 px each way (a link in running words 24), and its centre is its own (' + JSON.stringify({ review, work }) + ')'));
  });
  // ----- probes, on a page of their own: the reviewer's quoted words never formatted, and a save no redraw can stop -----
  if (!cards.length) skipped.add('card for the probes');
  else {
    const fromCard = cards.find(c => c.from) || cards[0], quote = 'Your note: “use src/*.ts and lib/*.ts, keep **all** of _it_”';
    const data = JSON.parse(JSON.stringify(DATA)); data.cards.find(c => c.key === fromCard.key).from = quote;
    page = html.replace(/(<script type="application\/json" id="rv-data">)[\s\S]*?(<\/script>)/, (m, a, b) => a + JSON.stringify(data).replace(/</g, '\\u003c') + b).replace('<head>', '<head>' + stub('all', false, SEED));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const p = await ctx.newPage(), errs = [];
    p.setDefaultTimeout(8000); p.on('pageerror', e => errs.push(e.message));
    const at = what => 'probe: ' + what;
    try {
      await p.goto(base + '/#review'); await p.waitForTimeout(900);
      const f = await p.locator(`${sel(fromCard)} .from > span`).evaluate(el => ({ text: el.textContent, kids: el.children.length })).catch(() => null);
      expect(!!f && f.text === quote && !f.kids, at('the reviewer’s quoted words (from) show exactly as written, never as Markdown (' + JSON.stringify(f && f.text) + ')'));
      if (oneCard) {
        // Redrawing Work throws (here the date formatting breaks while it shows): Undo pressed there still saves.
        await openCard(p, oneCard);
        await p.click(`${tileSel(oneCard, oneCard.options[0])} [data-act="pick"]`); await p.waitForTimeout(900);
        await openCard(p, oneCard); await p.click(`${sel(oneCard)} [data-act="verdict"][data-v="none"]`); await p.waitForTimeout(900);
        await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(300);
        await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 9000).toISOString(), seq: (PROGRESS.seq || 0) + 9000, weekly: { percent: 41, at: new Date().toISOString(), resetsAt: new Date(Date.now() + 3 * DAY).toISOString() } });
        await p.waitForTimeout(400);
        const LOC = ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'];
        await p.evaluate(L => { window.__tls = L.map(k => Date.prototype[k]); L.forEach(k => { Date.prototype[k] = function () { throw new Error('a redraw that breaks'); }; }); }, LOC);
        await p.click('#toast .toast-act'); await p.waitForTimeout(1200);
        await p.evaluate(L => { L.forEach((k, i) => { Date.prototype[k] = window.__tls[i]; }); }, LOC);
        const w = await lastWrite(p, 'answers', oneCard.key);
        expect(!!w && !w.data.verdict && w.data.picks.join() === oneCard.options[0].id && !errs.length, at('a save goes through even when redrawing Work throws (' + (errs[0] || 'no page error') + ')'));
      } else skipped.add('one-pick card for the redraw probe');
    } catch (e) { problems.push(at('stopped part-way: ' + String(e && e.message || e).split('\n')[0])); }
    await ctx.close().catch(() => {});
  }
  // ---------- round 10 (the owner's round 9 note, and the independent review of round 9) ----------
  // Clear all my answers lines up with the cards above it (the owner: "isn't aligned with the above page elements"): its
  // button, its words and its confirm start on the cards' words (the gutter); the confirm is as wide as a card's note
  // box; it opens after the same rule and 32 px as a card; its words are 13 (scanned) and 15 (the question); its buttons
  // are the page's buttons (14 px, a control's corner, 36 px tall, 44 on touch) and its confirm a card's corner (12). At
  // 1280 Light, 390 Dark and 320 Light, with screenshots of it and of a card's note box.
  await dbFlow('r10-clear-look', FRESH_SEED, async ({ open, at }) => {
    const c = oneOf(); if (!c) return skipped.add('one-pick card for Clear all’s look');
    for (const [w, h, scheme] of [[1280, 900, 'light'], [390, 844, 'dark'], [320, 700, 'light']]) {
      const touch = w < 700, P = await open('', touch ? null : { width: w, height: h });
      if (touch) { await P.setViewportSize({ width: w, height: h }); }
      await P.emulateMedia({ colorScheme: scheme }); await P.waitForTimeout(250);
      const nb = P.locator('#view-review > .dec:not([data-folded]) > .dec-body > .note').first();
      await nb.scrollIntoViewIfNeeded(); await P.waitForTimeout(150);
      await P.locator('#view-review > .dec:not([data-folded])').first().screenshot({ path: join(out, `r10-card-${w}-${scheme}.png`) }).catch(() => {});
      await nb.screenshot({ path: join(out, `r10-note-${w}-${scheme}.png`) }).catch(() => {});
      // One answer to clear (the db is the flow's own, so from the second width on it is there already).
      if (!(await P.locator(`${sel(c)} [aria-checked="true"]`).count())) { await openCard(P, c); await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1500); }
      await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});
      await P.locator('#view-review [data-act="clear-all"]').scrollIntoViewIfNeeded();
      await P.click('#view-review [data-act="clear-all"]'); await P.waitForTimeout(300);
      const m = await P.evaluate(() => {
        const R = el => el.getBoundingClientRect(), cs = el => getComputedStyle(el), vis = el => !!el && el.getClientRects().length > 0;
        const box = document.querySelector('#view-review .clear-all'), btn = box.querySelector('[data-act="clear-all"]'), why = box.querySelector('.clear-why'), cf = box.querySelector('.clear-confirm'), q = cf.querySelector('#clear-q');
        const decs = [...document.querySelectorAll('#view-review > .dec')], open_ = decs.filter(d => !d.hasAttribute('data-folded') && d !== decs[0]);
        const dec = decs.find(d => !d.hasAttribute('data-folded') && vis(d.querySelector('.dec-body > .note'))), body = dec.querySelector('.dec-body');
        const gut = R(body).left + parseFloat(cs(body).paddingLeft), note = R(dec.querySelector('.dec-body > .note'));
        const rule = el => cs(el).borderTopWidth + ' ' + cs(el).borderTopColor;
        return { gut: Math.round(gut * 10) / 10, note: [note.left, note.right].map(x => Math.round(x * 10) / 10), btn: Math.round(R(btn).left * 10) / 10, why: Math.round(R(why).left * 10) / 10,
          cf: [R(cf).left, R(cf).right].map(x => Math.round(x * 10) / 10), pad: cs(box).paddingTop, decPad: open_.length ? cs(open_[0]).paddingTop : '', rule: rule(box), decRule: rule(decs[decs.length - 1]),
          whyFs: cs(why).fontSize, q: cs(q).fontSize + ' ' + cs(q).lineHeight, cfR: cs(cf).borderTopLeftRadius, said: (box.textContent.match(/stay as they are/g) || []).length, cfWhy: (cf.getAttribute('aria-describedby') || '').split(' ').includes('clear-why'),
          bs: [...box.querySelectorAll('button')].filter(vis).map(b => ({ t: b.textContent.trim(), fs: cs(b).fontSize, r: cs(b).borderTopLeftRadius, h: Math.round(R(b).height) })) };
      });
      const tag = w + ' px ' + scheme, H = touch ? 44 : 36;
      expect(Math.abs(m.btn - m.gut) <= 0.5 && Math.abs(m.why - m.gut) <= 0.5 && Math.abs(m.cf[0] - m.gut) <= 0.5 && Math.abs(m.note[0] - m.gut) <= 0.5 && Math.abs(m.cf[1] - m.note[1]) <= 1,
        at(tag + ': Clear all, its words and its confirm start on the cards’ words, and the confirm is as wide as a card’s note box (' + JSON.stringify({ gut: m.gut, btn: m.btn, why: m.why, cf: m.cf, note: m.note }) + ')'));
      expect(m.pad === m.decPad && m.pad === '32px' && m.rule === m.decRule,
        at(tag + ': it opens after the same rule and space as a card (' + JSON.stringify({ pad: m.pad, decPad: m.decPad, rule: m.rule, decRule: m.decRule }) + ')'));
      // What it never touches is said once, under the button (the review of round 10), and read with the confirm.
      expect(m.said === 1 && m.cfWhy, at(tag + ': what Clear all never touches is said once, and read with its confirm (' + JSON.stringify({ said: m.said, cfWhy: m.cfWhy }) + ')'));
      expect(m.whyFs === '13px' && m.q === '15px 22px' && m.cfR === '12px' && m.bs.length === 3 && m.bs.every(b => b.fs === '14px' && b.r === '8px' && b.h === H),
        at(tag + ': its words 13 and 15 px, its buttons the page’s (14 px, an 8 px corner, ' + H + ' px tall), its confirm a card’s corner (' + JSON.stringify({ whyFs: m.whyFs, q: m.q, cfR: m.cfR, bs: m.bs }) + ')'));
      if (!touch) { await P.mouse.move(2, 2); await P.waitForTimeout(200); }
      await P.locator('#view-review .clear-all').screenshot({ path: join(out, `r10-clear-${w}-${scheme}.png`) }).catch(() => {});
      await P.screenshot({ path: join(out, `r10-clear-page-${w}-${scheme}.png`) }).catch(() => {});
      await P.context().close().catch(() => {});
    }
  });
  // A clear that leaves some answers as they are says how many, in the right number (the review of round 9: "2 were
  // sent or changed meanwhile and stays as it is").
  await dbFlow('r10-clear-partial', FRESH_SEED, async ({ open, doc, at }) => {
    const ones = cards.filter(c => c.mode === 'one' && pickable(c) && optsOf(c).length >= 2); if (ones.length < 3) return skipped.add('three one-pick cards for a partial clear');
    const [a, b, c] = ones, P = await open();
    for (const k of [a, b]) { await openCard(P, k); await pickIn(P, k, firstOf(k)); await P.waitForTimeout(200); }
    await P.waitForTimeout(1500);
    await P.evaluate(() => { window.__muteAnswers = true; });
    const Q = await open(); await Q.locator(SEND).click({ timeout: 3000 }); await Q.waitForTimeout(1800); await idle(Q);
    await openCard(P, c); await pickIn(P, c, firstOf(c)); await P.waitForTimeout(1500);
    await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});
    await P.click('#view-review [data-act="clear-all"]'); await P.waitForTimeout(250);
    const q = ((await P.locator('#clear-q').textContent().catch(() => '')) || '').trim();
    await P.click('#view-review [data-act="clear-yes"]'); await P.waitForTimeout(2500);
    const t = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim(), dc = doc('answers', c.key) || {}, da = doc('answers', a.key) || {};
    expect(/\b3 cards\b/.test(q) && t.startsWith('Cleared 1 answer. 2 were sent or changed meanwhile and stay as they are.') && !(dc.picks || []).length && (da.picks || []).length === 1,
      at('a clear that leaves two answers as they are says “2 were sent or changed meanwhile and stay as they are” (' + JSON.stringify({ q, t, c: dc.picks, a: da.picks }) + ')'));
  });
  // Clear them and Send never race (the review of round 9): while Clear them reads the answers fresh, Send waits, so a
  // press on it neither sends nor stops with "An answer changed on another device".
  await dbFlow('r10-clear-race', FRESH_SEED, async ({ open, doc, recs, at }) => {
    const ones = cards.filter(c => c.mode === 'one' && pickable(c) && optsOf(c).length >= 2); if (ones.length < 2) return skipped.add('two one-pick cards for Clear all and Send at once');
    const [a, b] = ones, P = await open();
    for (const k of [a, b]) { await openCard(P, k); await pickIn(P, k, firstOf(k)); await P.waitForTimeout(200); }
    await P.waitForTimeout(1500);
    await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});
    await P.click('#view-review [data-act="clear-all"]'); await P.waitForTimeout(250);
    await P.evaluate(() => { window.__slowQuery = 2500; });
    await P.click('#view-review [data-act="clear-yes"]'); await P.waitForTimeout(300);
    const mid = await P.evaluate(() => ({ off: document.querySelector('#send').getAttribute('aria-disabled'), label: (document.querySelector('#send span') || {}).textContent, msg: (document.querySelector('#barmsg') || {}).textContent, said: (document.querySelector('#barsay') || {}).textContent, why: (document.querySelector('#sendwhy') || {}).textContent }));
    await P.evaluate(() => document.querySelector('#send').click());
    await P.waitForTimeout(3500); await P.evaluate(() => { window.__slowQuery = 0; }); await idle(P);
    const L = await log(P), bar = await barText(P), t = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim(), da = doc('answers', a.key) || {}, dbb = doc('answers', b.key) || {};
    // Send says why it waits, on screen and to a screen reader (the review of round 10).
    expect(mid.msg === 'Checking your answers before clearing…' && mid.said === mid.msg && mid.why === mid.msg, at('while Clear them reads, the bar says why Send waits, on screen and to a screen reader (' + JSON.stringify(mid) + ')'));
    expect(mid.off === 'true' && !L.sent.length && !recs().length && !/another device/.test(bar) && !(da.picks || []).length && !(dbb.picks || []).length && /^Cleared 2 answers\./.test(t),
      at('while Clear them reads the answers, Send waits: a press on it sends nothing and leaves no send behind, and the answers are cleared (' + JSON.stringify({ mid, sent: L.sent.length, recs: recs().length, bar, t }) + ')'));
  });
  // The bar's words about a send cut short read naturally in every state and stay short (the review of round 9): where
  // they say not sending the rest is an option, it follows something to do, never a statement ("…changed since, or…"),
  // and at 320 px the words take four lines at most.
  const barRows = p => p.evaluate(() => { const m = document.querySelector("#barmsg"); return Math.round(m.getBoundingClientRect().height / parseFloat(getComputedStyle(m).lineHeight)); });
  await dbFlow('r10-bar-words', FRESH_SEED, async ({ open, doc, put, at }) => {
    const cs = cards.filter(pickable).slice(0, 2); if (cs.length < 2) return skipped.add('two pickable cards for the bar’s words');
    const P = await open(); await fillLong(P, cs);
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500); await idle(P);
    await P.evaluate(() => { window.__failReply = false; });
    const d = doc('answers', cs[1].key), st = { ...d, picks: [], note: '', notes: {}, useNote: false };
    put('answers', cs[1].key, { ...st, rev: (d.rev || 0) + 1, hash: answerHashN(st), by: 'elsewhere', writes: { ...(d.writes || {}), elsewhere: 1 } });
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(1200);
    const b1 = await barText(P), l1 = await sendLabel(P), n1 = {};
    for (const w of [320, 375, 390]) { await P.setViewportSize({ width: w, height: 700 }); await P.waitForTimeout(300); n1[w] = await barRows(P); await P.screenshot({ path: join(out, 'r10-bar-words-' + w + '.png') }).catch(() => {}); }
    // The control is named, never an order (the review of round 10: "To stop here, don't send the rest" read as one).
    expect(/choose Don’t send the rest under What’s left\.$/.test(b1) && !/To stop here/.test(b1) && !/(since|more|again)[,.]? or\b/.test(b1) && !/, or, /.test(b1) && Object.values(n1).every(n => n <= 4),
      at('after an answer still to go was cleared elsewhere, the bar says what changed, then names Don’t send the rest under What’s left, in four lines at most at 320, 375 and 390 px (' + JSON.stringify({ b1, l1, lines: n1 }) + ')'));
  });
  // Work's words, easy to scan (the owner: "big blocks of mashed up text"): a run-on Summary or Where it stands shows its
  // first sentence as a lead and the rest as rows, one sentence (or clause) to a row; words written as lines or a list
  // keep their own; a short one stays a paragraph. Each block runs three lines at most at 1280 px, on a 62ch measure.
  if (runFlow('r10-work')) {
    flowsRun.push('r10-work');
    const at = what => 'r10-work: ' + what;
    const runOn = t => { const s = String(t || '').trim().replace(/`[^`]*`/g, 'X'); if (!s || /\n/.test(s)) return 0; const n = (s.match(/[.!?](?=\s+["“(*]*[A-Z0-9])/g) || []).length + 1; return n >= 3 || (n === 2 && s.length > 160) ? n : 0; };
    const want = PROGRESS.work.flatMap(x => [['Summary', x.id, runOn(x.summary)], ['Where it stands', x.id, runOn(x.note)]]).filter(x => x[2]);
    if (!want.length) skipped.add('run-on summary or note in Work');
    for (const [width, height, colorScheme] of [[1280, 900, 'light'], [390, 844, 'dark'], [320, 700, 'light']]) {
      const phone = width < 700, tag = width + ' px ' + colorScheme;
      page = html.replace('<head>', '<head>' + stub('all', false, SEED));
      const ctx = await browser.newContext({ viewport: { width, height }, colorScheme, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone });
      const p = await ctx.newPage(); p.setDefaultTimeout(8000);
      p.on('pageerror', e => problems.push(at(tag + ': page error: ' + e.message)));
      try {
        await p.goto(base + '/#work'); await p.waitForTimeout(1200);
        const r = await p.evaluate(() => {
          const vis = el => el.getClientRects().length > 0;
          const parts = [];
          for (const row of document.querySelectorAll('#view-work .w:not([data-folded])')) for (const md of row.querySelectorAll('.w-sum > .w-c > .md, .w-note > .md')) {
            if (!vis(md)) continue;
            const label = md.closest('.w-note') ? (md.parentElement.querySelector('.band span') || {}).textContent : 'Summary';
            const ch = (() => { const pr = document.createElement('span'); pr.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + getComputedStyle(md).font; pr.textContent = '0'.repeat(100); document.body.append(pr); const w = pr.getBoundingClientRect().width / 100; pr.remove(); return w; })();
            const blocks = [...md.querySelectorAll(':scope > p, :scope > ul > li, :scope > ol > li')].map(b => Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)));
            parts.push({ id: row.dataset.id, label, lead: !!md.querySelector(':scope > p.w-lead:first-child'), rows: md.querySelectorAll(':scope > ul.w-pts > li').length, blocks, measure: Math.round(md.getBoundingClientRect().width / ch * 10) / 10, fs: getComputedStyle(md).fontSize });
          }
          return parts;
        });
        const bad = want.map(([label, id, n]) => { const x = r.find(y => y.id === id && y.label === label); return !x ? id + ' ' + label + ': not shown' : !x.lead || x.rows !== n - 1 ? id + ' ' + label + ': lead ' + x.lead + ', ' + x.rows + ' rows (want ' + (n - 1) + ')' : ''; }).filter(Boolean);
        const flat = r.filter(x => !want.some(([l, id]) => id === x.id && l === x.label) && x.rows > 0);
        expect(want.length > 0 && !bad.length && !flat.length, at(tag + `: a run-on Summary or Where it stands is a lead and a row for each sentence after it; the others stay as written (${want.length} run-on, ${r.length} in all)` + (bad.length ? ': ' + bad.join('; ') : '') + (flat.length ? '; split though short: ' + flat.map(x => x.id + ' ' + x.label).join(', ') : '')));
        if (width === 1280) expect(r.length > 0 && r.every(x => x.blocks.every(n => n <= 3) && x.measure <= 64), at(tag + ': each block of those words runs three lines at most, on a measure of about 62 characters (' + r.map(x => x.id + ' ' + x.label + ' ' + x.blocks.join('/') + ' @' + x.measure).join(', ') + ')'));
        await p.locator('#view-work').screenshot({ path: join(out, `r10-work-${width}-${colorScheme}.png`) }).catch(() => {});
        const first = p.locator('#view-work .w:not([data-folded])').filter({ has: p.locator('.w-pts') }).first();
        if (await first.count()) await first.screenshot({ path: join(out, `r10-work-row-${width}-${colorScheme}.png`) }).catch(() => {});
      } catch (e) { problems.push(at(tag + ': stopped part-way: ' + String(e && e.message || e).split('\n')[0])); }
      await ctx.close().catch(() => {});
    }
  }
  // Sentence case everywhere the page shows a label, a value or a chip (the owner: a Where row read "this Mac"): the
  // first word starts with a capital, but for code, a path or file, a version or a unit, a name with a capital further in
  // (iPhone), and the reviewer's own words. Review and Work, Details open, at 1280 px.
  if (runFlow('r10-case')) {
    flowsRun.push('r10-case');
    const at = what => 'r10-case: ' + what;
    page = html.replace('<head>', '<head>' + stub('all', false, SEED));
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
    const p = await ctx.newPage(); p.setDefaultTimeout(8000);
    try {
      const scan = () => p.evaluate(() => {
        const vis = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        const SEL = '.facts .v, .facts .k, .ck-v, .ck-k, .ck-head, .w-meta > *, .w-when, .w-fold-m, .w-lbl, .st-lbl, .chip, .summary li, .dec-pos, .fold-s, .clear-why, .audience, .v-note, .note-foot .state, .code em, .w-c > .md > :first-child, .w-note > .md > :first-child, .w-pts > li, .tidy-msg, .cap .label, .opt .l, .meta-i, .suggest, .w-age, .upd';
        const out = { n: 0, bad: [] };
        for (const el of document.querySelectorAll(SEL)) {
          if (!vis(el) || el.closest('.w-git, .fold-a, .from, textarea, .h-d')) continue;
          const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, t = '', code = false;
          while ((n = w.nextNode())) { if (n.parentElement.closest('svg, .vh')) continue; if (!n.textContent.trim()) continue; code = !!n.parentElement.closest('code, kbd, .w-git'); t = n.textContent.trim(); break; }
          if (!t || code) continue;
          out.n++;
          const word = t.split(/[\s,:;!?’'"()]/)[0];
          if (/^\p{Ll}/u.test(word) && !/\p{Lu}/u.test(word.slice(1)) && !/[\/._\d@#-]/.test(word) && !['px', 'npm', 'pnpm', 'npx'].includes(word)) out.bad.push(t.slice(0, 40));
        }
        return out;
      });
      await p.goto(base + '/#review'); await p.waitForTimeout(1200);
      await p.evaluate(() => document.querySelectorAll('#view-review details').forEach(d => { d.open = true; })); await p.waitForTimeout(200);
      const rv = await scan();
      await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(600);
      await p.evaluate(() => { document.querySelectorAll('#view-work .w[data-folded] .w-fold').forEach(b => b.click()); }); await p.waitForTimeout(300);
      await p.evaluate(() => document.querySelectorAll('#view-work details').forEach(d => { d.open = true; })); await p.waitForTimeout(300);
      const wk = await scan();
      const bad = [...new Set([...rv.bad, ...wk.bad])];
      expect(rv.n > 10 && wk.n > 40 && !bad.length, at(`every label, value and chip starts with a capital, but for code, paths, versions, units and names like iPhone (${rv.n} in Review, ${wk.n} in Work)` + (bad.length ? ': ' + bad.slice(0, 10).join(' | ') : '')));
    } catch (e) { problems.push(at('stopped part-way: ' + String(e && e.message || e).split('\n')[0])); }
    await ctx.close().catch(() => {});
  }
  // Round 10, after its independent review. Claude's own words keep what isn't a plain word (a file, a link, a command, a
  // branch, a host): only a first word written in small letters that is a plain word gets its capital, and Suite is
  // never touched. The splitter keeps numbered steps, abbreviations, bold and a list Claude wrote; a semicolon list reads
  // with one punctuation; Where it stands keeps its rows at full reading colour; a dot row and a list Claude wrote put
  // their words on one edge. Fixed strings, each with what must show.
  await flow('r10-words', 'all', FRESH_SEED, async (p, at, serve) => {
    const now = new Date().toISOString(), w = (id, more) => ({ id, title: 'Case ' + id, status: 'working', updated: now, ...more });
    const work = [
      w('c1', { summary: 'page.js now draws the rows.', note: 'main gets the merge after review.', next: 'supersteward.py itself is unchanged.' }),
      w('c2', { summary: 'https://example.com/a is where it lives.', note: 'tidy the list first.', checks: { run: 2, passed: 2, what: 'pytest -q', where: 'localhost on port 8080' } }),
      w('c3', { summary: 'Fig. 3 shows the gap. Mr. Smith agreed. The fix is in.', note: 'Steps: 1. Record the slide. 2. Record the fade. 3. Trim both.', checks: { run: 1, passed: 1, what: 'make check', where: 'this Mac' } }),
      w('c4', { summary: '**Done. Next** we ship it. Then we tidy. Then we rest.', note: '- Fixed A. Fixed B. Fixed C.' }),
      w('c5', { summary: 'Merged the fix; ran the tests twice; pushed it to the branch.', note: 'Waiting on your pick. The header blocks the rest of the work. Nothing else is open.' }),
      // The second review: numbers that aren't steps stay as written, with every word and number.
      w('c6', { summary: 'It was 1. Then 2. Then 3.', note: 'Step 1. Read it. Step 2. Fix it.', next: 'a send is waiting.' }),
      w('c7', { summary: 'Phase 1. Done. Phase 2. Next.', note: 'blocked: needs your pick.', next: 'make sure the header is right.' }),
      // Plain first words get their capital: one letter, before : or ., and plain words that are also tool names.
      w('c8', { summary: 'i think so.', note: 'done.', next: 'go ahead with the slate.' }),
      w('c9', { summary: 'fixed. Then shipped.', note: 'update: done', next: 'dev server is up.' }),
      w('c10', { summary: 'master plan is set.', note: 'bundle size is down.', next: 'node ordering is fixed.' }),
      // Italic and strikethrough are never split; a semicolon list keeps an abbreviation's full stop.
      w('c11', { summary: '*Done. Next* step. Then we tidy. Then we rest.', note: 'note: the list is calm.' }),
      w('c12', { summary: 'Fixed the tabs; tidied the list; shipped to the U.K.', note: 'Moved the files; renamed the tests; and so on etc.' }),
    ];
    serve({ ...DATA, progress: { ...PROGRESS, work, rounds: PROGRESS.rounds || [], weekly: null, budgets: {} } });
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.goto(base + '/?w=' + Math.random() + '#work'); await p.waitForTimeout(1000);
    await p.evaluate(() => document.querySelectorAll('#view-work details').forEach(d => { d.open = true; })); await p.waitForTimeout(200);
    const got = await p.evaluate(() => {
      const t = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
      const part = md => md && { lead: t(md.querySelector(':scope > .w-lead')), rows: [...md.querySelectorAll(':scope > ul > li, :scope > ol > li')].map(t), ps: [...md.querySelectorAll(':scope > p:not(.w-lead)')].map(t),
        ol: !!md.querySelector(':scope > ol'), strong: t(md.querySelector('strong')), em: t(md.querySelector('em')), link: (md.querySelector('a') || {}).href || null, star: /\*/.test(md.textContent) };
      const out = {};
      for (const row of document.querySelectorAll('#view-work .w')) {
        const id = row.dataset.id, ck = [...row.querySelectorAll('.ck > li')].map(li => [t(li.querySelector('.ck-k')), t(li.querySelector('.ck-v'))]);
        out[id] = { sum: part(row.querySelector('.w-sum .md')), note: part(row.querySelector('.w-note .md')), next: part(row.querySelector('.w-next .md')), suite: (ck.find(x => x[0] === 'Suite') || [])[1] || null, where: (ck.find(x => x[0] === 'Where') || [])[1] || null };
      }
      // Where it stands: its rows in the lead's colour; the words of a dot row, a numbered row and a list Claude wrote on one edge.
      const edge = li => { const md = li.closest('.md'), w = document.createTreeWalker(li, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.textContent.trim()); const r = document.createRange(); r.setStart(n, n.textContent.search(/\S/)); r.setEnd(n, n.textContent.search(/\S/) + 1); return Math.round((r.getBoundingClientRect().left - md.getBoundingClientRect().left) * 10) / 10; };
      const c5 = document.querySelector('.w[data-id="c5"] .w-note .md'), c3 = document.querySelector('.w[data-id="c3"] .w-note .md li'), c4 = document.querySelector('.w[data-id="c4"] .w-note .md li');
      out.colour = c5 ? { lead: getComputedStyle(c5.querySelector('.w-lead')).color, row: getComputedStyle(c5.querySelector('li')).color } : null;
      out.edges = [c5 && c5.querySelector('li'), c3, c4].map(li => (li ? edge(li) : null));
      return out;
    });
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const want = [
      ['c1 Summary', got.c1?.sum, { lead: null, rows: [], ps: ['page.js now draws the rows.'] }],
      ['c1 Where it stands', got.c1?.note, { lead: null, rows: [], ps: ['main gets the merge after review.'] }],
      ['c1 Next', got.c1?.next, { lead: null, rows: [], ps: ['supersteward.py itself is unchanged.'] }],
      ['c2 Summary', got.c2?.sum, { lead: null, rows: [], ps: ['https://example.com/a is where it lives.'], link: 'https://example.com/a' }],
      ['c2 Where it stands', got.c2?.note, { lead: null, rows: [], ps: ['Tidy the list first.'] }],
      ['c3 Summary', got.c3?.sum, { lead: 'Fig. 3 shows the gap.', rows: ['Mr. Smith agreed.', 'The fix is in.'], ps: [] }],
      ['c3 Where it stands', got.c3?.note, { lead: 'Steps:', rows: ['Record the slide.', 'Record the fade.', 'Trim both.'], ps: [], ol: true }],
      ['c4 Summary', got.c4?.sum, { lead: 'Done. Next we ship it.', rows: ['Then we tidy.', 'Then we rest.'], ps: [], strong: 'Done. Next', star: false }],
      ['c4 Where it stands', got.c4?.note, { lead: null, rows: ['Fixed A. Fixed B. Fixed C.'], ps: [] }],
      ['c5 Summary', got.c5?.sum, { lead: 'Merged the fix', rows: ['Ran the tests twice', 'Pushed it to the branch'], ps: [] }],
      ['c5 Where it stands', got.c5?.note, { lead: 'Waiting on your pick.', rows: ['The header blocks the rest of the work.', 'Nothing else is open.'], ps: [] }],
      ['c6 Summary', got.c6?.sum, { lead: null, rows: [], ps: ['It was 1. Then 2. Then 3.'] }],
      ['c6 Where it stands', got.c6?.note, { lead: null, rows: [], ps: ['Step 1. Read it. Step 2. Fix it.'] }],
      ['c6 Next', got.c6?.next, { ps: ['A send is waiting.'] }],
      ['c7 Summary', got.c7?.sum, { lead: null, rows: [], ps: ['Phase 1. Done. Phase 2. Next.'] }],
      ['c7 Where it stands', got.c7?.note, { ps: ['Blocked: needs your pick.'] }],
      ['c7 Next', got.c7?.next, { ps: ['Make sure the header is right.'] }],
      ['c8 Summary', got.c8?.sum, { ps: ['I think so.'] }],
      ['c8 Where it stands', got.c8?.note, { ps: ['Done.'] }],
      ['c8 Next', got.c8?.next, { ps: ['Go ahead with the slate.'] }],
      ['c9 Summary', got.c9?.sum, { ps: ['Fixed. Then shipped.'] }],
      ['c9 Where it stands', got.c9?.note, { ps: ['Update: done'] }],
      ['c9 Next', got.c9?.next, { ps: ['Dev server is up.'] }],
      ['c10 Summary', got.c10?.sum, { ps: ['Master plan is set.'] }],
      ['c10 Where it stands', got.c10?.note, { ps: ['Bundle size is down.'] }],
      ['c10 Next', got.c10?.next, { ps: ['Node ordering is fixed.'] }],
      ['c11 Summary', got.c11?.sum, { lead: 'Done. Next step.', rows: ['Then we tidy.', 'Then we rest.'], em: 'Done. Next', star: false }],
      ['c11 Where it stands', got.c11?.note, { ps: ['Note: the list is calm.'] }],
      ['c12 Summary', got.c12?.sum, { lead: 'Fixed the tabs', rows: ['Tidied the list', 'Shipped to the U.K.'] }],
      ['c12 Where it stands', got.c12?.note, { lead: 'Moved the files', rows: ['Renamed the tests', 'And so on etc.'] }],
    ];
    const bad = want.filter(([, g, x]) => !g || Object.keys(x).some(k => !same(g[k], x[k]))).map(([n, g, x]) => n + ': got ' + JSON.stringify(g && Object.fromEntries(Object.keys(x).map(k => [k, g[k]]))) + ', want ' + JSON.stringify(x));
    expect(!bad.length, at('the splitter keeps files, links, commands and branches as written, numbered steps, abbreviations, bold and a list Claude wrote, and a semicolon list reads with one punctuation (' + want.length + ' strings)' + (bad.length ? ': ' + bad.join(' | ') : '')));
    const vals = [['c2 Suite', got.c2?.suite, 'pytest -q'], ['c2 Where', got.c2?.where, 'localhost on port 8080'], ['c3 Suite', got.c3?.suite, 'make check'], ['c3 Where', got.c3?.where, 'This Mac']].filter(([, g, x]) => g !== x);
    expect(!vals.length, at('Suite is never touched, a host stays as written, and “this Mac” shows as “This Mac”' + (vals.length ? ': ' + vals.map(([n, g, x]) => n + ' ' + JSON.stringify(g) + ' (want ' + JSON.stringify(x) + ')').join(', ') : '')));
    expect(!!got.colour && got.colour.lead === got.colour.row && got.edges.every(x => x !== null && Math.abs(x - got.edges[0]) <= 0.5),
      at('Where it stands keeps its rows in the lead’s colour, and a dot row, a numbered row and a list Claude wrote put their words on one edge (' + JSON.stringify({ colour: got.colour, edges: got.edges }) + ')'));
    await p.locator('#view-work .w[data-id="c3"]').screenshot({ path: join(out, 'r10-words-c3-1280.png') }).catch(() => {});
    await p.locator('#view-work .w[data-id="c5"]').screenshot({ path: join(out, 'r10-words-c5-1280.png') }).catch(() => {});
  });
  // A link in What goes goes to its card (the rail's checks, moved here when the rail went, round 10's review): the
  // card's top lands near the top with focus on its title; a click with Cmd or Ctrl goes there too; a second click on
  // the card already in place, and the reviewer's own scroll after it (by the wheel or the scrollbar), stay put.
  await dbFlow('r10-goto', FRESH_SEED, async ({ open, at }) => {
    const ones = cards.filter(c => c.mode === 'one' && pickable(c) && optsOf(c).length >= 2); if (ones.length < 2) return skipped.add('two one-pick cards for a jump from What goes');
    const [first, other] = ones, P = await open('', { width: 1280, height: 900 });
    for (const k of [first, other]) { await openCard(P, k); await pickIn(P, k, firstOf(k)); await P.waitForTimeout(200); }
    await P.waitForTimeout(1500); await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});
    const link = `#whatgoes a[data-key="${first.key}"]`;
    const openWhat = async () => { if (!(await P.locator('#whatgoes').isVisible().catch(() => false))) { await P.click('#what'); await P.waitForTimeout(200); } };
    const calm = () => P.evaluate(() => new Promise(done => { let y = -1, n = 0; const end = Date.now() + 5000; const tick = () => { n = scrollY === y ? n + 1 : 0; y = scrollY; if (n >= 3 || Date.now() > end) done(); else setTimeout(tick, 100); }; setTimeout(tick, 300); }));
    await P.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await P.waitForTimeout(300);
    await openWhat();
    const mod = await P.evaluate(s => { const a = document.querySelector(s); if (!a) return null; let kept = null; const last = x => { kept = !x.defaultPrevented; x.preventDefault(); }; addEventListener('click', last, { once: true });
      a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true, ctrlKey: true })); removeEventListener('click', last); return { kept }; }, link);
    await calm();
    const modAt = await P.evaluate(key => { const r = document.getElementById('item-' + key).getBoundingClientRect(); return { top: Math.round(r.top), focus: document.activeElement === document.querySelector('#item-' + CSS.escape(key) + ' h2.title') }; }, first.key);
    expect(!!mod && mod.kept === false && modAt.top >= 0 && modAt.top < 120 && modAt.focus, at('a click with Cmd or Ctrl on a link in What goes goes to the card, as a plain click does: it lands near the top with focus on its title (' + JSON.stringify({ mod, modAt }) + ')'));
    await P.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await P.waitForTimeout(300);
    await openWhat(); await P.click(link); await calm();
    const after = await P.evaluate(key => { const r = document.getElementById('item-' + key).getBoundingClientRect(); return { top: Math.round(r.top), focus: document.activeElement === document.querySelector('#item-' + CSS.escape(key) + ' h2.title'), open: !document.getElementById('item-' + key).hasAttribute('data-folded') }; }, first.key);
    expect(after.top >= 0 && after.top < 120 && after.focus && after.open, at('a link in What goes lands its card near the top, open, with focus on its title (' + JSON.stringify(after) + ')'));
    await openWhat(); await P.click(link); await P.waitForTimeout(500);
    const y0 = await P.evaluate(() => scrollY); await P.mouse.move(900, 300); await P.mouse.wheel(0, 100); await P.waitForTimeout(1200);
    const y1 = await P.evaluate(() => scrollY); await P.mouse.move(0, 0);
    expect(y1 - y0 >= 80, at(`after a second click on the same link, the reviewer’s own scroll stays (${y0} → ${y1})`));
    await openWhat(); await P.click(link); await P.waitForTimeout(1200);
    await openWhat(); await P.click(link); await P.waitForTimeout(400);
    const y2 = await P.evaluate(() => scrollY); await P.evaluate(() => scrollBy(0, 100)); await P.waitForTimeout(1200);
    const y3 = await P.evaluate(() => scrollY);
    expect(y3 - y2 >= 80, at(`after a click on the link of the card in place, a scroll by the scrollbar stays too (${y2} → ${y3})`));
  });
  // Leaving the page: what it writes as it goes (the answers, the seen marks) never shows as a page error. Both engines
  // refuse a synchronous request while a page is going away; Safari's engine also reports it as an error, even caught,
  // so the stand-in db fails such a call itself, as both engines did, without asking the server.
  await dbFlow('x-leaving', FRESH_SEED, async ({ open, at }) => {
    const P = await open(), errs = []; P.on('pageerror', e => errs.push(e.message));
    for (let i = 0; i < 3; i++) {
      await P.evaluate(i => scrollTo(0, i % 2 ? 0 : document.documentElement.scrollHeight), i); await P.waitForTimeout(700);
      await P.reload(); await P.waitForTimeout(1500);
    }
    expect(!errs.length, at('leaving the page raises no page error, a seen mark waiting to be kept included (' + JSON.stringify(errs.slice(0, 3)) + ')'));
  });
  // Clear them and Don't send the rest never race (the review of round 10: the message said "a send began" for a drop).
  await dbFlow('r10-clear-busy', FRESH_SEED, async ({ open, doc, at }) => {
    const ps = cards.filter(pickable), cs = ps.slice(0, 2), third = cards.find(c => !cs.includes(c) && c.mode === 'one' && pickable(c) && optsOf(c).length >= 2);
    if (cs.length < 2 || !third) return skipped.add('three pickable cards for Clear them while the rest is dropped');
    const P = await open(); await fillLong(P, cs);
    await P.evaluate(() => { window.__failReply = 'rate_limited'; });
    await P.locator(SEND).click({ timeout: 3000 }); await P.waitForTimeout(2500); await idle(P);
    await P.evaluate(() => { window.__failReply = false; });
    await openCard(P, third); await pickIn(P, third, firstOf(third)); await P.waitForTimeout(1500);
    await P.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 15000 }).catch(() => {});
    await P.click('#view-review [data-act="clear-all"]'); await P.waitForTimeout(250);
    await P.evaluate(() => { window.__slowQuery = 2000; });
    await P.click('#view-review [data-act="clear-yes"]'); await P.waitForTimeout(100);
    const dropped = await dropRest(P);
    await P.waitForFunction(() => /^Nothing was cleared/.test((document.querySelector('#toast') || {}).textContent || ''), null, { timeout: 6000 }).catch(() => {});
    const t = ((await P.locator('#toast').textContent().catch(() => '')) || '').trim();
    await P.evaluate(() => { window.__slowQuery = 0; }); await P.waitForTimeout(2500);
    const d3 = doc('answers', third.key) || {};
    // While Clear them reads, the bar says so and offers nothing that starts a send or a drop, so Don't send the rest
    // can't run under it (were one running all the same, the message names it, never "a send began").
    expect(!dropped && /^Cleared 1 answer\./.test(t) && !(d3.picks || []).length,
      at('while Clear them reads, Don’t send the rest isn’t offered, and the clear goes through (' + JSON.stringify({ dropped, t, picks: d3.picks }) + ')'));
  });
  // ---------- 0.7: the UX round (one pass each at 390 and 1280, Light and Dark, on a page of its own) ----------
  // The owner's 0.5 notes, each measured on the page; each check first asserts that what it measures is there. Sentence
  // case; a letter for each option; one left edge per card and per row; None of these an option row and Decide later a
  // button that shows its shape, each saying what it does; the note box's mic in its end, concentric with it, and Improve always
  // there; one radius scale, nested corners concentric; a picked picture's ring and chip; one meta row in the header;
  // a fold control on open cards and opened finished work; tree lines where a thing has children; links that leave the
  // page; the Undo ring; no rail; no dividers inside a card. Screenshots: ux-<width>-<scheme>-<what>.png.
  // A round with no cards (the starter) has none of this to measure: that is not checked, never a fault of the page.
  const uxOn = !ONLY.length || ONLY.includes('ux');
  if (uxOn && !cards.length) skipped.add('card for the UX round');
  else if (uxOn) {
    const UX = [[390, 844, 'light'], [390, 844, 'dark'], [1280, 900, 'light'], [1280, 900, 'dark']];
    const LET = i => (i > 25 ? LET(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
    const LETTER_PREFIX = /^(?:\(?[A-Za-z]\)|[A-Za-z]\s*[:.]|[A-Za-z]\s+[-–—])\s/;
    const vk = cards.find(c => c.mode !== 'none' && c.options.length >= 2 && c.options.every(o => o.type !== 'text') && !c.choices.length);
    const ck = cards.find(c => c.mode !== 'none' && c.choices.length >= 2 && c.pick && c.why) || choiceCard;
    // In the page: what a corner measures (a percentage or a pill resolves to the box), and what is drawn on it.
    const KIT = `const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
      const firstChar = el => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.parentElement.closest('.vh, svg')) continue; const i = n.textContent.search(/\\S/); if (i < 0) continue; const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getClientRects()[0]; if (b) return b; } return null; };
      const ink = el => { const g = [...el.querySelectorAll('.band, svg')].find(vis), c = firstChar(el); return Math.min(g ? g.getBoundingClientRect().left : Infinity, c ? c.left : Infinity); };
      const rad = (el, k, ps) => { const c = getComputedStyle(el, ps), r = el.getBoundingClientRect(), v = c['border' + k + 'Radius'].split(' ')[0]; const px = v.endsWith('%') ? parseFloat(v) / 100 * Math.min(r.width, r.height) : parseFloat(v) || 0; return Math.min(px, Math.min(r.width, r.height) / 2); };
      const colour = v => { const i = document.createElement('i'); i.style.color = v; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
      const rgba = c => { const m = String(c).match(/[\\d.]+/g) || [0, 0, 0]; return m.length > 3 ? m.slice(0, 4).map(Number) : [...m.slice(0, 3).map(Number), 1]; };
      const over = (top, under) => { const a = rgba(top), b = rgba(under); return [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])); };
      const lum = c => { const v = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const contrast = (fg, bg, page) => { const b = over(bg, page), f = over(fg, 'rgb(' + b.join(',') + ')'), l1 = lum(f), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };`;
    for (const [width, height, colorScheme] of UX) {
      const phone = width < 700, tag = `ux-${width}-${colorScheme}`, wide = width >= 1100;
      page = html.replace('<head>', '<head>' + stub('all', false, SEED));
      const ctx = await browser.newContext({ viewport: { width, height }, colorScheme, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone });
      const p = await ctx.newPage(); p.setDefaultTimeout(8000);
      p.on('pageerror', e => problems.push(`${tag}: page error: ${e.message}`));
      const at = what => `${tag}: ${what}`;
      const ev = (fn, arg) => p.evaluate(({ src, arg }) => new Function('arg', src)(arg), { src: KIT + 'return (' + fn + ')(arg);', arg });
      const shot = async (what, target) => { try { await (target ? p.locator(target).first() : p).screenshot({ path: join(out, `${tag}-${what}.png`) }); } catch (e) {} };
      // Each part fails on its own when what it needs is missing, and the others still run.
      const part = async (what, fn) => { try { await fn(); } catch (e) { const m = String(e && e.message || e).split('\n'); problems.push(at(what + ': could not run: ' + [m[0], ...m.filter(l => /intercepts|not visible|not enabled|outside of the viewport|detached/.test(l)).slice(-1)].join(' / '))); } };
      await p.goto(base + '/#review'); await p.waitForFunction(() => !document.querySelector('#view-review textarea')?.readOnly, null, { timeout: 12000 }).catch(() => {}); await p.waitForTimeout(600);
      await shot('folded', '#view-review > .dec[data-folded]');

      // 2. Sentence case on every control, heading, label, chip, link and tooltip the page writes (the reviewer's words
      // and Claude's are theirs). A first word with a capital further in is a name (iPhone, macOS).
      await part('sentence case', async () => {
        const r = await ev(() => {
          const text = el => { let t = ''; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.parentElement.closest('.vh, svg, textarea, .key')) continue; t += n.textContent; } return t.trim(); };
          const lower = t => { const w = t.split(/[\s.,:;!?’'"()/]/)[0]; return /^\p{Ll}/u.test(w) && !/\p{Lu}/u.test(w.slice(1)) && !['npm', 'pnpm', 'npx'].includes(w); };
          const out = { n: 0, tips: 0, bad: [] };
          for (const el of document.querySelectorAll('button, summary, a, h1, h2, h3, .cap .label, .opt .l, .d, .chip, .summary li, .fold-t, .stat-l b, .mv-l, .w-title, .rd, .upd, .w-meta > span:not(.w-git), .facts .k, .code em, .v-note, .empty, .audience > span')) {
            if (!vis(el) || el.closest('.md, .txt, .from, .lb, .facts .v, .kids, code, .fold-a, .w-git') || el.matches('.tm')) continue;     // .tm: a time inside a line, checked with its line (.upd)
            const t = text(el.matches('.code a') ? el.querySelector('em') || document.createElement('i') : el); if (!t) continue;
            out.n++; if (lower(t)) out.bad.push(t.slice(0, 40));
          }
          for (const el of document.querySelectorAll('[title]')) { if (!vis(el) || !el.title.trim()) continue; out.tips++; if (lower(el.title.trim())) out.bad.push('title: ' + el.title.slice(0, 40)); }
          return out;
        });
        expect(r.n >= 20 && !r.bad.length, at(`every control, heading, label, chip and tooltip starts with a capital, as Claude’s own interface does (${r.n} read, ${r.tips} tooltips)` + (r.bad.length ? ': ' + [...new Set(r.bad)].slice(0, 8).join(' | ') : '')));
        // A card's line too (the owner, round 5: who starts each sentence with a lowercase letter?): each paragraph and
        // list item, past bold or italics; one that starts in code is left alone.
        const ln = await ev(() => {
          const out = { n: 0, bad: [] };
          for (const el of document.querySelectorAll('#view-review .dec-body > .line > p, #view-review .dec-body > .line li')) {
            if (!vis(el)) continue;
            const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, t = '', code = false;
            while ((n = w.nextNode())) { if (n.parentElement.closest('svg, .vh, button, .h-s')) continue; if (!n.textContent.trim()) continue; code = !!n.parentElement.closest('code'); t = n.textContent.trim(); break; }
            if (!t || code) continue;
            out.n++; const f = t.split(/[\s.,:;!?’'"()/]/)[0]; if (/^\p{Ll}/u.test(f) && !/\p{Lu}/u.test(f.slice(1))) out.bad.push(t.slice(0, 40));
          }
          return out;
        });
        expect(ln.n > 0 && !ln.bad.length, at(`every paragraph and list item in a card’s line starts with a capital (${ln.n} read)` + (ln.bad.length ? ': ' + ln.bad.slice(0, 6).join(' | ') : '')));
      });

      // 3. Letters: each option a key of its own (A, B, C… then AA), its label beside it, never "A:" in the words.
      await part('letters', async () => {
        const bare = await ev(() => [...document.querySelectorAll('#view-review .opts:not([role])')].filter(vis).map(g => g.querySelectorAll('.key').length));
        const gs = await ev(() => [...document.querySelectorAll('#view-review .opts[role], #view-review .choices')].filter(vis).map(g => {
          const items = g.matches('.opts') ? [...g.querySelectorAll(':scope > .tile')] : [...g.querySelectorAll(':scope > [data-act="choose"]')];
          const ks = items.map(it => it.querySelector('.cap > .key, :scope > .key')), ls = items.map(it => it.querySelector('.cap > .label, :scope > .l'));
          return { n: items.length, ks: ks.map(k => (k ? k.textContent.trim() : '')), labels: ls.map(l => (l ? l.textContent.trim() : '')), own: ks.every((k, i) => !!k && (!ls[i] || k.getBoundingClientRect().right <= ls[i].getBoundingClientRect().left + 0.5)),
            col: g.matches('.choices') ? Math.max(...ks.map(k => k ? k.getBoundingClientRect().left : 0)) - Math.min(...ks.map(k => k ? k.getBoundingClientRect().left : 0)) : 0, hidden: ks.every(k => k && k.getAttribute('aria-hidden') === 'true') };
        }));
        const bad = gs.filter(g => g.n < 1 || g.ks.join() !== Array.from({ length: g.n }, (_, i) => LET(i)).join() || !g.own || g.col > 0.5 || !g.hidden || g.labels.some(l => LETTER_PREFIX.test(l)));
        expect(gs.length > 0 && !bad.length, at(`each option has a letter key (A, B, C…) in a column of its own, its label beside it, never “A:” in the words (${gs.length} groups: ` + gs.map(g => g.ks.join('')).join(', ') + ')' + (bad.length ? ': off ' + JSON.stringify(bad[0]).slice(0, 160) : '')));
        expect(bare.length > 0 && bare.every(n => n === 0), at(`a picture that is only there to compare (its card’s answers are words) has no letter, so a card never shows two As (${bare.length})`));
      });

      // 4. One left edge: in a card everything starts where the title's words start, within 0.5 px, at every width; only
      // the status glyph hangs left of it.
      await part('left edge', async () => {
        const m = await ev(() => {
          const out = [];
          for (const dec of document.querySelectorAll('#view-review > .dec:not([data-folded])')) {
            const body = dec.querySelector(':scope > .dec-body'), t = firstChar(body.querySelector(':scope > h2.title .tt')), g = body.querySelector(':scope > h2.title > svg.g'); if (!t) continue;
            const xs = [], add = (k, x) => { if (isFinite(x)) xs.push([k, Math.round((x - t.left) * 10) / 10]); };
            for (const [k, s, how] of [['description', ':scope > .line', 'b'], ['where it stands', ':scope > .dec-pos', 'i'], ['from', ':scope > .from', 'i'], ['live', ':scope > .live-note', 'b'], ['evidence', ':scope > .claude-meta', 'i'], ['options', ':scope > .opts', 'b'],
              ['choices', ':scope > .choices', 'b'], ['Claude suggests', ':scope > .claude', 'b'], ['changed', ':scope > :is(.changed, .elsewhere, .conflict)', 'b'], ['None of these', ':scope > .verdicts > .opt[data-v="none"]', 'b'],
              ['Decide later', ':scope > .verdicts > .opt[data-v="later"]', 'b'], ['what was chosen', ':scope > .verdicts > .v-note', 'i'], ['note box', ':scope > .note > .field', 'b'], ['Details', ':scope > details.more > summary', 'i']]) {
              for (const el of body.querySelectorAll(s)) if (vis(el)) add(k, how === 'b' ? el.getBoundingClientRect().left : ink(el));
            }
            const first = body.querySelector('.opts > .tile .media, .opts > .tile .txt'); if (first && vis(first)) add('first picture', first.getBoundingClientRect().left);
            out.push({ card: dec.dataset.item, xs, hang: g ? Math.round((t.left - g.getBoundingClientRect().right) * 10) / 10 : null });
          }
          return out;
        });
        const off = m.flatMap(e => e.xs.filter(([, x]) => Math.abs(x) > 0.5).map(([w, x]) => e.card.split('--')[1] + ' ' + w + ' ' + (x > 0 ? '+' : '') + x));
        const kinds = new Set(m.flatMap(e => e.xs.map(([k]) => k)));
        const need = ['description', 'options', 'choices', 'None of these', 'Decide later', 'note box', ...(cards.some(c => (c.code || []).length) ? ['Details'] : [])].filter(k => !kinds.has(k));   // a card has Details only with code links
        expect(m.length > 0 && !need.length && m.every(e => e.xs.length >= 2) && !off.length && m.every(e => e.hang !== null && e.hang >= 4),
          at(`one left edge per card: description, options, None of these, Decide later, note box and Details start on the title’s words within 0.5 px, the glyph hangs left of them (${m.length} cards, ${m.reduce((n, e) => n + e.xs.length, 0)} parts)` + (need.length ? '; none measured: ' + need.join(', ') : '') + (off.length ? ': ' + off.slice(0, 8).join(', ') : '') + (m.some(e => e.hang < 4) ? '; the glyph touches the words' : '')));
      });

      // 9. The header: one meta row under the title (the round, a clock and when Claude last updated the page, the exact
      // time on hover), the same on a phone; status chips tinted by what they mean; a warning says why.
      await part('header', async () => {
        const hd = await ev(() => {
          const meta = document.querySelector('.head > .meta'), rd = document.querySelector('.head > .meta > .rd'), h1 = document.querySelector('.head > h1'), upd = meta && meta.querySelector(':scope > .upd'), page = getComputedStyle(document.body).backgroundColor;
          const rr = rd && rd.getBoundingClientRect(), ur = upd && vis(upd) && upd.getBoundingClientRect();
          const chips = [...document.querySelectorAll('#summary > li')].filter(vis).map(li => { const c = getComputedStyle(li), icon = li.querySelector('svg'), words = li.querySelector('span:not(.vh)');
            const t = li.dataset.tone, wc = words ? getComputedStyle(words).color : '';
            return { tone: t || '', bg: c.backgroundColor, bw: c.borderTopWidth, text: wc, icon: icon ? getComputedStyle(icon).color : '', mark: t ? colour('var(--' + t + '-mark)') : '', tint: t ? colour('var(--' + t + '-tint)') : '', tc: t ? colour('var(--' + t + ')') : '',
              ratio: t ? contrast(wc, c.backgroundColor, page) : 0, why: li.querySelector('button.why')?.title || '', fill: (() => { const w = li.querySelector('button.why'); if (!w) return true; const a = w.getBoundingClientRect(), b = li.getBoundingClientRect(); return Math.abs(a.top - b.top) <= 0.5 && Math.abs(a.bottom - b.bottom) <= 0.5 && Math.abs(a.left - b.left) <= 0.5 && Math.abs(a.right - b.right) <= 0.5; })() }; });
          return { neutral: colour('var(--neutral-tint)'), rd: !!rd && vis(rd), rdBg: rd ? getComputedStyle(rd).backgroundColor : '', rdRound: rd ? rad(rd, 'TopLeft') >= rr.height / 2 - 0.5 : false, upd: !!ur, clock: !!(upd && upd.querySelector('svg use[href="#i-clock"]')), updText: upd ? upd.textContent.trim() : '', tip: upd ? upd.querySelector('time')?.title || '' : '',
            above: !!(rr && h1) && rr.top >= h1.getBoundingClientRect().bottom - 0.5 && meta.firstElementChild === rd, under: !!(ur && h1) && ur.top >= h1.getBoundingClientRect().bottom - 0.5, elsewhere: [...document.querySelectorAll('.upd')].filter(e => !e.closest('.head > .meta')).length, chips, page };
        });
        expect(hd.rd && hd.upd && hd.clock && /^(Live, updated|Updated) /.test(hd.updText) && /\d/.test(hd.tip) && hd.above && hd.under && !hd.elsewhere,
          at('one meta row under the title: the round first, then a clock and “' + hd.updText + '” with the exact time on hover (' + hd.tip + '); nothing beside the tabs'));
        // The owner asked for the label colours of 0.5.2 back (17 Dec): a status chip sits on its meaning's tint, its words
        // in its meaning's colour (4.5:1 on the tint), no hairline; its glyph in the meaning's mark.
        // A chip with no status (left for later, the week's limit) is filled too, in the neutral tint, so one row never
        // mixes filled and outlined chips; a chip that says why on hover lights the whole chip, edge to edge.
        const off = hd.chips.filter(c => (c.tone ? (c.bg !== c.tint || c.text !== c.tc || c.icon !== c.mark || c.ratio < 4.5) : c.bg !== hd.neutral) || parseFloat(c.bw) > 0 || !c.fill);
        expect(hd.chips.length > 0 && hd.chips.some(c => c.tone) && !off.length, at(`status chips are tinted by what they mean, as in 0.5.2: Stuck red, In progress blue, the week's limit amber once most is used, words 4.5:1 on the tint (${hd.chips.length} chips, lowest ${Math.min(...hd.chips.filter(c => c.tone).map(c => c.ratio)).toFixed(2)}:1` + (off.length ? '; off: ' + JSON.stringify(off[0]) : '') + ')'));
        const warn = hd.chips.filter(c => c.tone === 'warn' || c.tone === 'bad');
        expect(warn.length > 0 && warn.every(c => c.why.length > 12), at(`a chip that warns says why on hover (${warn.length}: ` + warn.map(c => c.why).join(' | ').slice(0, 120) + ')'));
        if (warn.length) {
          await p.locator('#summary > li button.why').first().click(); await p.waitForTimeout(250);
          expect(((await p.locator('#toast').textContent()) || '').trim() === warn[0].why, at('and on a tap, in a message'));
        }
        // The round (the owner, round 5: less generic, more intentional; round 6: more prominent; round 7: a serif kicker
        // with a bolder number read as two fonts and its number sat below the line): words, not a badge (no fill, edge or
        // dot), leading the line under the title in the page's own sans at 14 px, in the ink at 600, word and number in
        // one weight, its figures lining (a number never sinks below the words' line), a number at its end kept with the
        // word before it. A round's title is free text: a long one wraps inside the screen.
        const rdl = await ev(() => { const rd = document.querySelector('.head > .meta > .rd'); if (!rd) return null; const c = getComputedStyle(rd), d = getComputedStyle(rd, '::before'), txt = rd.textContent;
          return { bg: c.backgroundColor, shadow: c.boxShadow, dot: d.content !== 'none' && d.content !== 'normal', col: c.color, ink: colour('var(--ink)'), fw: +c.fontWeight, size: c.fontSize, kids: rd.children.length, text: txt.trim(),
            loose: /[ \t\n]\d+\s*$/.test(txt), sans: c.fontFamily === getComputedStyle(document.body).fontFamily, nums: c.fontVariantNumeric }; });
        expect(!!rdl && (rdl.bg === 'rgba(0, 0, 0, 0)' || rdl.bg === 'transparent') && rdl.shadow === 'none' && !rdl.dot && !!rdl.text && !rdl.loose && !rdl.kids && rdl.col === rdl.ink && rdl.fw >= 600 && rdl.sans && rdl.size === '14px' && /lining-nums/.test(rdl.nums),
          at('the round leads the line under the title in the page’s sans at 14 px: no fill, edge or dot, in the ink at 600, word and number in one weight, lining figures, its number kept with the word before it (' + JSON.stringify(rdl) + ')'));
        const longRd = await ev(() => { const rd = document.querySelector('.head > .meta > .rd'), was = rd.textContent, de = document.documentElement;
          const fit = t => { rd.textContent = t; const r = rd.getBoundingClientRect(); return { sw: de.scrollWidth, cw: de.clientWidth, right: Math.round(r.right) }; };
          const o = [fit('Round 12: the dark header, the bar’s new buttons and the polish from the design review\u00a012'), fit('Round_12_the_dark_header_the_bar_buttons_and_the_polish_from_review')];
          rd.textContent = was; return o; });
        expect(longRd.every(r => r.sw <= r.cw && r.right <= r.cw), at('a long round title wraps inside the screen, with spaces or without (' + JSON.stringify(longRd) + ')'));
        await shot('header', '.head');
      });

      // The design review's four smaller things (the owner, round 7: do them next round). Details: a warning in Git is
      // words in the ink with a mark in its colour, not a sentence in amber or red. Every ↗ looks the same: 12 px, in the
      // third ink. A negative figure in Claude's words has a true minus. Figures in rows are tabular. On a phone the bar
      // is frosted where the browser can blur, so the page shows faintly through it.
      await part('polish', async () => {
        await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(400);
        await p.evaluate(() => document.querySelectorAll('#view-work details.more').forEach(d => { d.open = true; })); await p.waitForTimeout(150);
        const po = await ev(() => {
          const RANK = ['bad', 'warn'];
          const rows = [...document.querySelectorAll('#view-work .facts > li')].filter(vis).map(li => { const ins = [...li.querySelectorAll(':scope > .v [data-tone], :scope > .v .lv')], i = li.querySelector(':scope > .k > svg');
            const tones = ins.map(e => e.dataset.tone || (e.dataset.l === 'very' ? 'bad' : e.dataset.l === 'high' ? 'warn' : '')).filter(Boolean), worst = RANK.find(t => tones.includes(t)) || tones[0] || li.dataset.tone || '';
            return { k: li.querySelector(':scope > .k').textContent.trim(), tone: li.dataset.tone || '', worst, icon: i ? getComputedStyle(i).color : '', want: li.dataset.tone ? colour('var(--' + li.dataset.tone + '-mark)') : '',
              words: ins.map(e => getComputedStyle(e).color), marks: ins.filter(e => e.classList.contains('ln')).map(e => getComputedStyle(e, '::before').content).filter(x => x !== 'none' && x !== 'normal').length }; }).filter(r => r.worst || r.tone);
          const outs = [...document.querySelectorAll('svg.i.out')].filter(vis).map(s => { const c = getComputedStyle(s); return [Math.round(s.getBoundingClientRect().width), Math.round(s.getBoundingClientRect().height), c.color, c.opacity].join(' '); });
          const mdOuts = [...document.querySelectorAll('.md a[target]')].filter(vis).map(a => { const c = getComputedStyle(a, '::after'); return [c.width, c.height, c.backgroundColor, c.opacity].join(' '); });
          const words = [...document.querySelectorAll('.md')].filter(vis).map(m => { const el = m.cloneNode(true); el.querySelectorAll('code, a').forEach(x => x.replaceWith('•')); return el.textContent; }).join(' ');
          const figs = ['.w-time', '.w-chips', '#barmsg', '.h-sum b', '.tabs .n', '.facts .v'].map(q => [...document.querySelectorAll(q)].filter(vis).map(e => [q, getComputedStyle(e).fontVariantNumeric])).flat();
          return { ink: colour('var(--ink)'), ink3: colour('var(--ink-3)'), rows, outs: [...new Set(outs)], mdOuts: [...new Set(mdOuts)], hyphen: (words.match(/(^|[\s(\["'“‘~])-\d[^\s]*/g) || []).slice(0, 4), minus: /\u2212\d/.test(words), figs: figs.filter(([, v]) => !/tabular-nums/.test(v)).map(([q]) => q) };
        });
        if (po.rows.length) expect(po.rows.every(r => r.tone === r.worst && r.icon === r.want && r.words.every(c => c === po.ink) && !r.marks),
          at('Details: a warning is words in the ink and its row’s icon in its colour, the worst of the row’s (' + JSON.stringify(po.rows.slice(0, 4)) + ')'));
        else skipped.add('a coloured fact in Details');
        if (po.outs.length || po.mdOuts.length) expect(po.outs.length <= 1 && po.mdOuts.length <= 1 && (!po.outs.length || po.outs[0] === '12 12 ' + po.ink3 + ' 1') && (!po.mdOuts.length || po.mdOuts[0] === '12px 12px ' + po.ink3 + ' 1'), at('every ↗ is the same: 12 px, in the third ink (' + JSON.stringify([po.outs, po.mdOuts]) + ')'));
        else skipped.add('a link out of the page');
        expect(!po.hyphen.length, at('a negative figure in Claude’s words has a true minus, bold or quoted too (' + JSON.stringify(po.hyphen) + ')'));
        if (!po.minus) skipped.add('a negative figure in Claude’s words');
        expect(!po.figs.length, at('figures in rows line up: tabular digits (' + [...new Set(po.figs)].join(', ') + ')'));
        if (phone) {
          const fr = await ev(() => { const c = getComputedStyle(document.querySelector('#sendbar .inner')), f = c.backdropFilter || c.webkitBackdropFilter || ''; return { f, bg: c.backgroundColor }; });
          const alpha = (/rgba?\([^)]*,\s*([\d.]+)\)$/.exec(fr.bg) || [0, 1])[1], srgb = /color\(srgb [\d.]+ [\d.]+ [\d.]+ \/ ([\d.]+)\)/.exec(fr.bg);
          expect(/blur\(/.test(fr.f) && +(srgb ? srgb[1] : alpha) < 1, at('on a phone the bar is frosted: blurred, the page faintly through it (' + JSON.stringify(fr) + ')'));
        }
        await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(300);
      });

      // 6. The note box: the mic in its end (the same gap above, below and at the end), concentric
      // with the box; Improve on every note box, dimmed until there are a few words; a focus ring 2 px out.
      await part('note box', async () => {
        const nb = await ev(() => [...document.querySelectorAll('#view-review .dec-body > .note > .field')].filter(vis).map(f => {
          const mic = f.querySelector('[data-act="mic"]'), t = f.querySelector('[data-act="tidy"]'), fr = f.getBoundingClientRect(), mr = mic && vis(mic) ? mic.getBoundingClientRect() : null;
          return { mic: !!mr, top: mr ? mr.top - fr.top : 0, bottom: mr ? fr.bottom - mr.bottom : 0, right: mr ? fr.right - mr.right : 0, rf: rad(f, 'BottomRight'), rm: mr ? rad(mic, 'BottomRight') : 0, circle: mr ? rad(mic, 'TopLeft') >= mr.width / 2 - 0.5 : false, ri: t && vis(t) ? rad(t, 'TopLeft') : 0, improve: !!t && vis(t), one: !f.querySelector('textarea').value.includes('\n') };
        }));
        const one = nb.filter(x => x.mic && x.one);
        expect(one.length > 0 && one.every(x => Math.abs(x.top - x.bottom) <= 0.5 && Math.abs(x.right - x.bottom) <= 0.5), at(`the mic sits in the note box’s end: the same gap above, below and at the end (${one.length} boxes; ` + (one[0] ? one[0].top.toFixed(1) + '/' + one[0].bottom.toFixed(1) + '/' + one[0].right.toFixed(1) : '') + ')'));
        // Round 10 (the owner: concentric, as Apple recommends): the box has a card's corner (12), never a capsule, and the
        // mic is a control (8) inside it, 4 px in: 8 + 4 = 12. Improve has the same corner.
        expect(one.length > 0 && one.every(x => x.rf === 12 && !x.circle && x.rm === 8 && Math.abs(x.rm - (x.rf - x.bottom)) <= 0.5 && x.ri === 8), at('the note box has a card’s corner (12), and the mic and Improve a control’s (8), 4 px in, so the two are concentric (' + (one[0] ? one[0].rf + ' − ' + one[0].bottom.toFixed(1) + ' vs ' + one[0].rm + ', Improve ' + one[0].ri : 'none') + ')'));
        expect(nb.length > 0 && nb.every(x => x.improve), at(`Improve is there on every note box, not only after three words (${nb.filter(x => x.improve).length} of ${nb.length})`));
        const c0 = await p.locator('#view-review > .dec:not([data-folded]) > .dec-body > .note textarea').first().evaluate(t => t.closest('.dec').dataset.item);
        const box = `#item-${c0} > .dec-body > .note`, imp = p.locator(`${box} [data-act="tidy"]`), ta = p.locator(`${box} textarea`);
        await ta.scrollIntoViewIfNeeded(); await ta.fill(''); await p.waitForTimeout(150);
        const off = { vis: await imp.isVisible(), dis: await imp.getAttribute('aria-disabled'), tip: await imp.getAttribute('title') };
        await imp.evaluate(b => b.click()); await p.waitForTimeout(150);      // aria-disabled: a click still reaches it and says why
        const why = ((await p.locator(`${box} .why`).textContent()) || '').trim();
        expect(off.vis && off.dis === 'true' && off.tip === 'Write a few words first.' && why === 'Write a few words first.', at('with fewer than three words Improve is dimmed and says “Write a few words first.” on hover and on a tap (' + JSON.stringify(off) + ', ' + JSON.stringify(why) + ')'));
        await ta.fill('A note long enough'); await p.waitForTimeout(150);
        expect(await imp.isVisible() && (await imp.getAttribute('aria-disabled')) !== 'true' && !(await imp.getAttribute('title')) && !((await p.locator(`${box} .why`).textContent()) || '').trim(), at('with three words it is on, and the reason goes'));
        await ta.focus(); await p.waitForTimeout(200);
        const ring = await p.locator(`${box} .field`).evaluate(f => { const c = getComputedStyle(f), i = document.createElement('i'); i.style.color = 'var(--accent)'; document.body.append(i); const a = getComputedStyle(i).color; i.style.color = 'var(--page)'; const pg = getComputedStyle(i).color; i.remove(); return { shadow: c.boxShadow, a, pg, t: c.transitionDuration, prop: c.transitionProperty }; });
        const parts = ring.shadow.split(/,(?![^(]*\))/).map(x => x.trim()), spread = x => { const px = x.match(/(-?[\d.]+)px/g) || []; return px.length >= 4 ? parseFloat(px[3]) : NaN; };
        const ti = ring.prop.split(',').map(x => x.trim()).indexOf('box-shadow'), dur = ti >= 0 ? parseFloat(ring.t.split(',')[ti]) : NaN;
        expect(parts.length === 2 && parts.some(x => x.startsWith(ring.pg) && spread(x) === 2) && parts.some(x => x.startsWith(ring.a) && spread(x) === 4) && dur > 0 && dur <= 0.12, at('focused, the note box shows a 2 px ring 2 px out, fading in over about 100 ms (' + ring.shadow.slice(0, 80) + ', ' + dur + ' s)'));
        await shot('note-box', box);
        await ta.fill(''); await p.locator('h1').click(); await p.waitForTimeout(300);
      });

      // 8. A picked film or picture: a 2 px gap in the page colour, then a 2 px ring; the check on its corner on a small
      // solid chip, concentric with it; the others as they were, never darkened or faded.
      if (vk) await part('picked picture', async () => {
        await p.locator(`${sel(vk)} > .fold button`).click({ timeout: 1500 }).catch(() => {});
        const o = vk.options[1];
        await p.locator(`${tileSel(vk, o)} [data-act="pick"]`).scrollIntoViewIfNeeded(); await p.click(`${tileSel(vk, o)} [data-act="pick"]`); await p.waitForTimeout(450);
        const r = await ev(({ key, opt }) => {
          const tile = document.querySelector(`.tile[data-item="${key}"][data-opt="${opt}"]`), media = tile.querySelector('.media, .txt'), tick = tile.querySelector('.tick');
          const cs = getComputedStyle(media), mr = media.getBoundingClientRect(), tr = tick.getBoundingClientRect(), tc = getComputedStyle(tick);
          const others = [...document.querySelectorAll(`.tile[data-item="${key}"]:not([data-picked])`)].map(t => { const m = t.querySelector('.media, .txt'), c = getComputedStyle(m); return { op: getComputedStyle(t).opacity + '/' + c.opacity, f: getComputedStyle(t).filter + '/' + c.filter, sh: c.boxShadow }; });
          return { shadow: cs.boxShadow, page: colour('var(--page)'), sel: colour('var(--sel)'), top: tr.top - mr.top, right: mr.right - tr.right, w: tr.width, rt: rad(tick, 'TopRight'), rm: rad(media, 'TopRight'), solid: !/rgba\([^)]*,\s*0?\.\d+\)$/.test(tc.backgroundColor) && tc.backgroundColor !== 'rgba(0, 0, 0, 0)', op: tc.opacity, others, own: cs.filter + '/' + cs.opacity };
        }, { key: vk.key, opt: o.id });
        const parts = r.shadow.split(/,(?![^(]*\))/).map(x => x.trim()), spread = x => { const px = x.match(/(-?[\d.]+)px/g) || []; return px.length >= 4 ? parseFloat(px[3]) : NaN; };
        expect(parts.length === 2 && parts.some(x => x.startsWith(r.page) && spread(x) === 2) && parts.some(x => x.startsWith(r.sel) && spread(x) === 4), at('a picked film or picture has a 2 px gap in the page colour, then a 2 px ring, so it shows on any picture (' + r.shadow + ')'));
        expect(r.op === '1' && r.solid && r.w <= 20 && r.top >= 2 && r.top <= 8 && Math.abs(r.top - r.right) <= 0.5 && Math.abs(r.rm - (r.rt + r.top)) <= 1, at(`the check sits on the picture’s corner on a small solid chip, concentric with it (${r.w} px, ${r.top.toFixed(1)} in, ${r.rt} + ${r.top.toFixed(1)} vs ${r.rm})`));
        expect(r.others.length > 0 && r.others.every(x => x.op === '1/1' && x.f === 'none/none' && x.sh === 'none') && r.own === 'none/1', at(`a pick lifts or lights; it never darkens the choice or fades the ${r.others.length} others`));
        await shot('films-picked', sel(vk));
      });

      // 5. None of these: an option row, its ⊘ where a letter goes, lit like a picked option once chosen; Decide later a
      // quiet button with a visible shape; each with a line saying what it does; the order options, Claude, these, note.
      if (ck) await part('None of these and Decide later', async () => {
        await p.locator(`${sel(ck)} > .fold button`).click({ timeout: 1500 }).catch(() => {});
        const first = p.locator(`${sel(ck)} [data-act="choose"]`).first();
        await first.scrollIntoViewIfNeeded(); if ((await first.getAttribute('aria-checked')) !== 'true') await first.click(); await p.waitForTimeout(400);
        const picked = await first.evaluate(b => { const c = getComputedStyle(b); return c.backgroundColor + ' | ' + c.boxShadow; });
        const pickedKey = await first.evaluate(b => { const c = getComputedStyle(b.querySelector(':scope > .key')); return { bg: c.backgroundColor, fg: c.color }; });
        await shot('options-text', sel(ck));
        // The owner's note (17 Dec): None of these says only its name; Decide later is a row like the options, its glyph in
        // the same key tile as A and B; every row the same height, padding, corner and key tile, all 8 px apart; Claude's
        // suggestion above the options.
        const v = await ev(key => {
          const dec = document.getElementById('item-' + key), none = dec.querySelector('[data-act="verdict"][data-v="none"]'), later = dec.querySelector('[data-act="verdict"][data-v="later"]');
          const rows = [...dec.querySelectorAll('.choices > [data-act="choose"]'), none, later].filter(vis);
          const box = b => { const r = b.getBoundingClientRect(), k = b.querySelector(':scope > .key'), kr = k && k.getBoundingClientRect(), g = k && (k.querySelector('svg') || null), c = getComputedStyle(b);
            const mark = !k ? null : g ? g.getBoundingClientRect() : firstChar(k);
            return { top: r.top, bottom: r.bottom, h: r.height, pad: c.paddingLeft + ' ' + c.paddingTop, rad: rad(b, 'TopLeft'), kx: kr ? kr.left : -1, kw: kr ? kr.width : 0, kh: kr ? kr.height : 0,
              kc: kr && mark ? Math.abs((kr.left + kr.right) / 2 - (mark.left + mark.right) / 2) : 99, kvc: kr && mark ? Math.abs((kr.top + kr.bottom) / 2 - (mark.top + mark.bottom) / 2) : 99, words: [...b.querySelectorAll('.l, .d')].filter(vis).map(e => e.textContent.trim()).join(' / ') }; };
          const bx = rows.map(box), gaps = bx.slice(1).map((x, i) => Math.round((x.top - bx[i].bottom) * 10) / 10);
          const d = el => { const id = el && el.getAttribute('aria-describedby'), x = id && document.getElementById(id); return x ? x.textContent.trim() : ''; };
          return { n: rows.length, rowNone: !!none && none.classList.contains('opt'), rowLater: !!later && later.classList.contains('opt'), glyph: !!(none && none.querySelector('.key svg.g use[href="#g-none"]')) && !!(later && later.querySelector('.key svg.g use[href="#g-later"]')),
            name: none && (none.getAttribute('aria-label') || none.textContent.trim()), noneWords: none ? box(none).words : '', laterWords: later ? box(later).words : '', nd: d(none), ld: d(later), bx, gaps,
            order: [...dec.querySelector('.dec-body').children].filter(vis).map(e => e.classList[0] || e.tagName.toLowerCase()) };
        }, ck.key);
        const same = (f, tol = 0.5) => v.bx.every(x => Math.abs(f(x) - f(v.bx[0])) <= tol);
        expect(v.rowNone && v.rowLater && v.glyph && v.name === 'None of these' && v.noneWords === 'None of these' && v.laterWords === 'Decide later',
          at('None of these and Decide later are option rows that say only their names, each glyph in the letter’s place (' + v.noneWords + ' | ' + v.laterWords + ')'));
        expect(v.nd.length > 10 && v.ld.length > 10, at('what each does is still said to a screen reader (' + v.nd + ' | ' + v.ld + ')'));
        expect(v.n >= 4 && same(x => x.kx) && same(x => x.kw) && same(x => x.kh) && v.bx[0].kw >= 23.5 && v.bx.every(x => x.kc <= 0.75 && x.kvc <= 0.75),
          at('every row’s key tile is the same size in one column, its letter or glyph centred in it (' + v.bx.map(x => Math.round(x.kx) + '/' + x.kw + '×' + x.kh + ' off ' + x.kc.toFixed(1) + ',' + x.kvc.toFixed(1)).join(' ; ') + ')'));
        expect(same(x => x.h) && v.bx.every(x => x.pad === v.bx[0].pad && x.rad === v.bx[0].rad), at('every row has one height, padding and corner (' + v.bx.map(x => x.h + ' ' + x.pad + ' ' + x.rad).join(' ; ') + ')'));
        expect(v.gaps.length >= 3 && v.gaps.every(g => Math.abs(g - 8) <= 0.5), at('the rows are 8 px apart, None of these and Decide later too (' + v.gaps.join(', ') + ')'));
        const ix = n => v.order.indexOf(n);
        expect(ix('claude') >= 0 && ix('claude') < ix('choices') && ix('choices') < ix('verdicts') && ix('verdicts') < ix('note'), at('the card reads Claude suggests, then the options, None of these and Decide later, then the note (' + v.order.join(' > ') + ')'));
        const none = p.locator(`${sel(ck)} [data-act="verdict"][data-v="none"]`);
        await p.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 12000 }).catch(() => {});   // an earlier toast holds the next back
        // The pick folds this one-pick card 600 ms later (round 9), so after the wait for the toast it may be folded: open it.
        if (await folded(p, ck)) { await p.locator(`${sel(ck)} > .fold button`).click(); await p.waitForTimeout(350); }
        await none.click(); await p.waitForTimeout(450);
        const lit = await none.evaluate((b, pk) => { const c = getComputedStyle(b), g = b.querySelector('svg.g'), k = b.querySelector(':scope > .key');
          return { on: b.getAttribute('aria-pressed'), look: c.backgroundColor + ' | ' + c.boxShadow, glyph: g.dataset.s, key: getComputedStyle(k).backgroundColor === pk.bg, gc: getComputedStyle(g).color === pk.fg }; }, pickedKey);
        expect(lit.on === 'true' && lit.look === picked && lit.glyph === 'none-on' && lit.key && lit.gc, at('a chosen None of these lights exactly as a picked option does, its key tile filled as a picked letter’s (' + lit.look.slice(0, 60) + ')'));
        // 12. Undo's ring: one CSS animation as long as Undo lasts; full while the message is held; still with Reduce Motion.
        const ring = async () => p.evaluate(() => { const b = document.querySelector('#toast.on .toast-act'); if (!b) return null; const c = getComputedStyle(b, '::before'), t = document.querySelector('#toast').getBoundingClientRect(), r = b.getBoundingClientRect(), tc = getComputedStyle(document.querySelector('#toast')), bc = getComputedStyle(b);
          return { content: c.content, name: c.animationName, dur: parseFloat(c.animationDuration), w: parseFloat(c.width), end: Math.abs(t.right - r.right) <= 0.5 && Math.abs(t.top - r.top) <= 0.5 && Math.abs(t.bottom - r.bottom) <= 0.5, corners: bc.borderTopRightRadius === tc.borderTopRightRadius && bc.borderBottomRightRadius === tc.borderBottomRightRadius && parseFloat(bc.borderTopLeftRadius) === 0 }; });
        const r0 = await ring();
        expect(!!r0 && r0.content !== 'none' && r0.name === 'drain' && r0.dur >= 8 && r0.w > 0 && r0.w <= 16, at('Undo carries a thin ring that drains over as long as Undo lasts, from one CSS animation (' + JSON.stringify(r0) + ')'));
        expect(!!r0 && r0.end && r0.corners, at('Undo is the message’s whole right end, its corners the message’s'));
        await shot('toast-undo', '#toast');
        if (!phone) { await p.hover('#toast'); await p.waitForTimeout(120); const h = await ring(); expect(!!h && h.name === 'none', at('held under the pointer, the ring stays full (the message waits)')); await p.mouse.move(2, 2); }
        await p.emulateMedia({ reducedMotion: 'reduce' }); const still = await ring(); await p.emulateMedia({ reducedMotion: 'no-preference' });
        expect(!!still && still.name === 'none' && still.content !== 'none', at('with Reduce Motion the ring stands still'));
        await p.click('#toast .toast-act').catch(() => {}); await p.waitForTimeout(400);
      });

      // 1. Fold back: an open card with its answer has a fold control where its folded row's chevron sits, turned up;
      // it folds the card and focus goes to the folded row; the keyboard does the same. An unanswered card has none.
      await part('fold control', async () => {
        const fc = ck || vk; if (!fc) throw new Error('no card to answer');
        const fb = p.locator(`${sel(fc)} > .dec-body > .fold-up`);
        await p.waitForTimeout(700);   // a fold after a pick (Undo can restore one) lands first, so the card is read settled
        if (await folded(p, fc)) { await p.locator(`${sel(fc)} > .fold button`).click(); await p.waitForTimeout(350); }
        await fb.scrollIntoViewIfNeeded();
        const a = await ev(key => { const dec = document.getElementById('item-' + key), b = dec.querySelector('.dec-body > .fold-up'), t = dec.querySelector('h2.title'), lh = parseFloat(getComputedStyle(t).lineHeight), tr = t.getBoundingClientRect(), cr = b && b.querySelector('svg').getBoundingClientRect(), br = b && b.getBoundingClientRect();
          return { vis: vis(b), exp: b && b.getAttribute('aria-expanded'), ctl: b && b.getAttribute('aria-controls'), body: dec.querySelector('.dec-body').id, name: b && b.getAttribute('aria-label'), tip: b && b.title, cx: cr ? (cr.left + cr.right) / 2 : 0, dy: cr ? (cr.top + cr.bottom) / 2 - (tr.top + lh / 2) : 99, h: br ? br.height : 0,
            shut: [...document.querySelectorAll('#view-review > .dec:not([data-folded])')].filter(d => d.dataset.state === 'open').map(d => d.querySelector('.dec-body > .fold-up')).map(x => !!x && !vis(x)) }; }, fc.key);
        expect(a.vis && a.exp === 'true' && a.ctl === a.body && a.name === 'Fold' && a.tip === 'Fold' && Math.abs(a.dy) <= 1 && a.h >= (phone ? 43.5 : 31.5), at('an open card with its answer shows a fold control on its title’s line, with aria-expanded, aria-controls, a name and a tooltip (' + JSON.stringify({ exp: a.exp, ctl: a.ctl, dy: a.dy, h: a.h }) + ')'));
        expect(a.shut.length > 0 && a.shut.every(Boolean), at(`an unanswered card has no fold control (${a.shut.length} open cards)`));
        await fb.click(); await p.waitForTimeout(350);
        const st = await ev(({ key, cx }) => { const el = document.getElementById('item-' + key), b = el.querySelector('.fold button'), c = b.querySelector('svg.chev').getBoundingClientRect(); return { folded: el.hasAttribute('data-folded'), focus: document.activeElement === b, exp: b.getAttribute('aria-expanded'), dx: (c.left + c.right) / 2 - cx, seen: b.getBoundingClientRect().top >= 0 && b.getBoundingClientRect().bottom <= innerHeight }; }, { key: fc.key, cx: a.cx });
        expect(st.folded && st.focus && st.exp === 'false' && st.seen && Math.abs(st.dx) <= 1, at('it folds the card, focus goes to the folded row, in view, whose chevron sits where the control’s was (' + JSON.stringify(st) + ')'));
        await shot('opened-then-folded', sel(fc));
        await p.keyboard.press('Enter'); await p.waitForTimeout(300);
        expect(!(await folded(p, fc)) && await fb.isVisible(), at('opened again, the control is back'));
        await fb.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
        expect(await folded(p, fc) && await p.evaluate(k => document.activeElement === document.querySelector(`#item-${k} .fold button`), fc.key), at('Enter on the control folds the card too'));
      });

      // F15. The fold glides (160 to 200 ms) on screen: stopped half-way, the card is between its two heights and its top
      // hasn't moved; the part going away is out of reach (hidden or inert), the part coming is there, with focus. Once
      // it ends, the part that went is hidden and nothing is left inert. Read off the page's own animations, stopped and
      // stepped by hand, so a busy machine can't change what is measured. With Reduce Motion it changes at once.
      const GLIDE_STEP = async (act, toFolded, key) => {
        const el = document.getElementById('item-' + key), fold = el.querySelector(':scope > .fold'), body = el.querySelector(':scope > .dec-body');
        const shown = x => !x.hidden && x.getClientRects().length > 0, reached = x => shown(x) && !x.closest('[inert]') && !x.closest('[aria-hidden="true"]');
        const glideOf = () => el.getAnimations().find(a => ['height', 'max-height', 'grid-template-rows'].includes(a.transitionProperty) || (!!a.effect && a.effect.getKeyframes().some(k => 'height' in k || 'maxHeight' in k || 'gridTemplateRows' in k)));
        const b0 = el.getBoundingClientRect(), going = toFolded ? body : fold, coming = toFolded ? fold : body;
        ({ open: () => fold.querySelector('button').click(), shut: () => body.querySelector(':scope > .fold-up').click() })[act]();
        const a = glideOf(), r = { glide: !!a, ms: a ? Math.round(a.effect.getComputedTiming().duration) : 0, from: Math.round(b0.height) };
        r.focus = document.activeElement === (toFolded ? fold.querySelector('button') : body.querySelector(':scope > h2.title'));
        r.going = !reached(going); r.coming = reached(coming);
        if (a) {
          const all = el.getAnimations({ subtree: true }); all.forEach(x => x.pause()); all.forEach(x => { x.currentTime = r.ms / 2; });
          const m = el.getBoundingClientRect(); r.mid = Math.round(m.height); r.midTop = Math.round((m.top - b0.top) * 10) / 10;
          el.getAnimations({ subtree: true }).forEach(x => x.finish()); await new Promise(res => setTimeout(res, 60));
        }
        const e = el.getBoundingClientRect();
        return Object.assign(r, { to: Math.round(e.height), top: Math.round((e.top - b0.top) * 10) / 10, folded: el.hasAttribute('data-folded'), gone: !shown(going), here: reached(coming), clean: !el.inert && !el.querySelector('[inert]') });
      };
      await part('fold glide', async () => {
        const fc = ck || vk; if (!fc) throw new Error('no card to answer');
        if (!(await folded(p, fc))) { await p.locator(`${sel(fc)} > .dec-body > .fold-up`).click(); await p.waitForTimeout(400); }
        await p.locator(`${sel(fc)} > .fold button`).scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
        const g = await p.evaluate(async ({ src, key }) => { const step = new Function('return ' + src)(); const open = await step('open', false, key); await new Promise(r => setTimeout(r, 60)); return { open, shut: await step('shut', true, key) }; }, { src: GLIDE_STEP.toString(), key: fc.key });
        const ok = (r, f) => r.glide && r.ms >= 160 && r.ms <= 200 && r.mid > Math.min(r.from, r.to) + 1 && r.mid < Math.max(r.from, r.to) - 1 && Math.abs(r.midTop) <= 1 && r.going && r.coming && r.focus
          && r.folded === f && r.gone && r.here && r.clean && Math.abs(r.top) <= 1;
        expect(ok(g.open, false), at('F15: an answered card opens with a glide: half-way it is between its heights, its top still, the folded row out of reach and the card’s title focused; after, nothing is left inert (' + JSON.stringify(g.open) + ')'));
        expect(ok(g.shut, true), at('F15: and folds with one: half-way between its heights, its top still, the body out of reach and the folded row focused; after, the body is hidden (' + JSON.stringify(g.shut) + ')'));
      });
      if (phone && colorScheme === 'light') await part('Reduce Motion', async () => {
        const c = noteCardForSeed; if (!c) throw new Error('no card answered on an earlier visit');
        const ctx2 = await browser.newContext({ viewport: { width, height }, colorScheme, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });
        const q = await ctx2.newPage(); q.setDefaultTimeout(8000); q.on('pageerror', e => problems.push(at('Reduce Motion: page error: ' + e.message)));
        try {
          await q.goto(base + '/#review'); await q.waitForFunction(() => !document.querySelector('#view-review textarea')?.readOnly, null, { timeout: 12000 }).catch(() => {}); await q.waitForTimeout(900);
          await q.locator(`${sel(c)} > .fold button`).scrollIntoViewIfNeeded(); await q.waitForTimeout(200);
          const g = await q.evaluate(async ({ src, key }) => { const step = new Function('return ' + src)(); const open = await step('open', false, key); return { open, shut: await step('shut', true, key) }; }, { src: GLIDE_STEP.toString(), key: c.key });
          const now = (r, f) => !r.glide && r.folded === f && r.gone && r.here && r.focus && Math.abs(r.top) <= 1;
          expect(now(g.open, false) && now(g.shut, true), at('F15: with Reduce Motion a card opens and folds at once, no glide (' + JSON.stringify(g) + ')'));
          const t = await q.evaluate(async () => { const v = document.getElementById('view-work'), done = new Promise(r => addEventListener('hashchange', r, { once: true })); document.querySelector('.tabs a[href="#work"]').click(); await done; return v.getAnimations().length; });
          expect(t === 0, at('F40: with Reduce Motion a tab’s content shows at once (' + t + ' animations)'));
        } finally { await ctx2.close().catch(() => {}); }
      });

      // F40. Switching tabs, the incoming panel fades in from 8 px toward where the reviewer is going (Work is right of
      // Review), read off its animation at its start.
      await part('tab motion', async () => {
        await p.evaluate(() => { if (location.hash !== '#review') location.hash = '#review'; }); await p.waitForTimeout(300);
        const t = await ev(async () => {
          const go = async name => {
            const v = document.getElementById('view-' + name), done = new Promise(r => addEventListener('hashchange', r, { once: true }));
            document.querySelector('.tabs a[href="#' + name + '"]').click(); await done;
            const a = v.getAnimations().find(x => !!x.effect && x.effect.getKeyframes().some(k => 'opacity' in k)); if (!a) return { anim: false };
            a.pause(); a.currentTime = 0;
            const cs = getComputedStyle(v), m = new DOMMatrixReadOnly(cs.transform === 'none' ? undefined : cs.transform);
            const r = { anim: true, x: Math.round(m.m41 * 10) / 10, y: Math.round(m.m42 * 10) / 10, op: +cs.opacity, ms: Math.round(a.effect.getComputedTiming().duration) };
            a.finish(); return r;
          };
          return { work: await go('work'), review: await go('review') };
        });
        const fine = r => r.anim && r.op === 0 && r.y === 0 && r.ms >= 120 && r.ms <= 200;
        expect(fine(t.work) && t.work.x === 8 && fine(t.review) && t.review.x === -8, at('F40: a tab’s content fades in from 8 px toward where the reviewer goes: Work from the right, Review from the left (' + JSON.stringify(t) + ')'));
      });

      // F42. Only Review's count is filled, on the amber tint of what needs you (the header's chip), words 4.5:1 on it;
      // the other counts stay grey.
      await part('tab counts', async () => {
        const n = await ev(() => {
          const page = getComputedStyle(document.body).backgroundColor;
          const stack = layers => layers.reduce((under, top) => 'rgb(' + over(top, under).map(x => Math.round(x)).join(',') + ')');
          const read = id => {
            const el = document.getElementById(id); if (!el || !vis(el) || !el.textContent.trim()) return null;
            const tabs = el.closest('.tabs'), pill = tabs.querySelector('.pill'), cs = getComputedStyle(el), layers = [page, getComputedStyle(tabs).backgroundColor];
            if (el.closest('a').getAttribute('aria-current') === 'page' && pill) layers.push(getComputedStyle(pill).backgroundColor);
            layers.push(cs.backgroundColor, ...(cs.backgroundImage.match(/gradient\(rgba?\([^)]*\)/g) || []).map(x => x.slice(9)));      // a fill drawn as a gradient: its first colour, once
            const bg = stack(layers), [r, g, b] = rgba(bg);
            return { n: el.textContent.trim(), bg, fg: cs.color, grey: Math.max(r, g, b) - Math.min(r, g, b) <= 4, ratio: Math.round(contrast(cs.color, bg, page) * 100) / 100 };
          };
          return { review: read('n-review'), work: read('n-work'), warn: colour('var(--warn)'), tint: stack([page, colour('var(--warn-tint)')]) };
        });
        const near = (a, b) => rgba(a).slice(0, 3).every((x, i) => Math.abs(x - rgba(b)[i]) <= 2), rgba = c => (String(c).match(/[\d.]+/g) || []).map(Number);
        expect(!!n.review && !n.review.grey && near(n.review.bg, n.tint) && n.review.fg === n.warn && n.review.ratio >= 4.5,
          at('F42: with decisions waiting, Review’s count is a solid pill on the amber tint of what needs you, its number 4.5:1 on it (' + JSON.stringify(n.review) + ', tint ' + n.tint + ')'));
        expect(!!n.work && n.work.grey, at('F42: the other counts stay grey (' + JSON.stringify(n.work) + ')'));
      });

      // F59. A message leaves faster than it arrives: about 0.32 s in, 0.14 s out (opacity and the lift together; it
      // stops being shown as it finishes going).
      await part('toast timing', async () => {
        const tt = await ev(() => {
          const c = document.createElement('div'); c.className = 'toast'; document.body.append(c);
          const read = () => { const cs = getComputedStyle(c), ps = cs.transitionProperty.split(',').map(s => s.trim()), ds = cs.transitionDuration.split(',').map(parseFloat), dl = cs.transitionDelay.split(',').map(parseFloat);
            const at = (k, xs) => { const i = ps.indexOf(k); return i < 0 ? NaN : xs[i % xs.length]; };
            return { op: at('opacity', ds), lift: at('transform', ds), vis: at('visibility', dl) }; };
          const out = read(); c.classList.add('on'); const inn = read(); c.remove(); return { in: inn, out };
        });
        expect(tt.in.op >= 0.28 && tt.in.op <= 0.36 && tt.in.lift === tt.in.op && tt.out.op >= 0.12 && tt.out.op <= 0.16 && tt.out.lift === tt.out.op && tt.out.vis === tt.out.op,
          at('F59: a message arrives over about 0.32 s and leaves over about 0.14 s (' + JSON.stringify(tt) + ')'));
      });

      // F63. Dark is designed, not inverted: the success mark and the accent have their own Dark values, of the same hue,
      // that meet their contrast on the Dark page (3:1, and 3:1 for the white check inside a filled glyph).
      if (colorScheme === 'dark') await part('Dark tokens', async () => {
        const dk = await ev(() => {
          const probe = (s, v) => { const i = document.createElement('i'); i.style.cssText = 'color-scheme:' + s + ';color:var(' + v + ')'; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
          const hue = c => { const [r, g, b] = rgba(c).slice(0, 3).map(x => x / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; };
          const page = getComputedStyle(document.body).backgroundColor;
          return ['--good-mark', '--accent'].map(v => { const l = probe('light', v), d = probe('dark', v); return { v, l, d, dh: Math.round(Math.abs(hue(l) - hue(d))), page: Math.round(contrast(d, page, page) * 100) / 100, white: Math.round(contrast('rgb(255,255,255)', d, page) * 100) / 100 }; });
        });
        expect(dk.every(x => x.l !== x.d && x.dh <= 15 && x.page >= 3) && dk[0].white >= 3,
          at('F63: Dark has its own success mark and accent, the same hue as Light’s, 3:1 on the Dark page (and white on the mark 3:1) (' + JSON.stringify(dk) + ')'));
      });

      // F21. Where a card stands: "2 of 5" in a quiet line under its title, at every width (round 10: no rail), counting
      // the cards with something to pick (a screen reader hears "Decision 2 of 5"); on a many-pick card also "1 of 3
      // picked", kept up as the reviewer picks. Never on a card with nothing to pick.
      await part('card position', async () => {
        const asks = cards.filter(pickable), N = asks.length;
        const read = () => ev(() => ({ ink3: colour('var(--ink-3)'), cards: [...document.querySelectorAll('#view-review > .dec')].map(dec => {
          const body = dec.querySelector(':scope > .dec-body'), line = body.querySelector('.dec-pos'), lv = !!line && vis(line);
          // What shows (drawn, not for screen readers only) and what a screen reader hears (drawn or screen-reader-only,
          // never aria-hidden).
          const text = keep => { let t = ''; if (lv) { const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT); let x; while ((x = w.nextNode())) { const pe = x.parentElement; if (vis(pe) && keep(pe)) t += x.textContent; } } return t.replace(/\s+/g, ' ').trim(); };
          return { key: dec.dataset.item, open: !dec.hasAttribute('data-folded'), has: !!line, inBody: !!line && line.parentElement === body, after: !!line && !!line.previousElementSibling && line.previousElementSibling.matches('h2.title, .fold-up'),
            shown: text(pe => !pe.closest('.vh')), words: text(pe => !pe.closest('[aria-hidden="true"]')), size: lv ? getComputedStyle(line).fontSize : '', colour: lv ? getComputedStyle(line).color : '',
            picks: dec.querySelectorAll('[data-act="pick"][aria-checked="true"], [data-act="choose"][aria-checked="true"]').length, opts: dec.querySelectorAll('[data-act="pick"], [data-act="choose"][role]').length };
        }) }));
        const want = r => r.cards.map(x => {
          const c = cards.find(k => k.key === x.key), i = asks.indexOf(c), many = !!c && c.mode === 'many';
          if (!c || i < 0) return x.has ? x.key + ': a line on a card with nothing to pick' : '';
          const pos = N > 1 ? (i + 1) + ' of ' + N : '', pk = many ? x.picks + ' of ' + x.opts + ' picked' : '';
          const words = [pos && 'Decision ' + pos, pk].filter(Boolean).join(', '), shown = [pos, pk].filter(Boolean).join(' · ');
          if (!(N > 1 || many)) return x.has ? x.key + ': a place when there is only one card to answer' : '';
          if (!x.has || !x.inBody || !x.after) return x.key + ': ' + JSON.stringify({ has: x.has, inBody: x.inBody, after: x.after });
          if (x.open && (x.words !== words || x.shown !== shown || (shown && (x.size !== '13px' || x.colour !== r.ink3)))) return x.key + ': ' + JSON.stringify({ shown: x.shown, words: x.words, size: x.size }) + ', want ' + JSON.stringify({ shown, words });
          return '';
        }).filter(Boolean);
        const r0 = await read(), bad = want(r0);
        expect(N > 1 && r0.cards.filter(x => x.has).length === N && !bad.length, at(`F21: each card with something to pick says where it stands, “2 of ${N}”, quietly under its title, and a screen reader hears “Decision 2 of ${N}”; a many-pick card counts its picks; nothing on a card with nothing to pick (${r0.cards.filter(x => x.has).length} lines)` + (bad.length ? ': ' + bad.slice(0, 3).join('; ') : '')));
        const mc = asks.find(c => c.mode === 'many');
        if (mc && r0.cards.find(x => x.key === mc.key && x.open)) {
          const b = p.locator(mc.choices.length ? `${sel(mc)} [data-act="choose"]` : `${sel(mc)} [data-act="pick"]`).first();
          await b.scrollIntoViewIfNeeded(); await b.click(); await p.waitForTimeout(200);
          const r1 = await read(), x1 = r1.cards.find(x => x.key === mc.key), x0 = r0.cards.find(x => x.key === mc.key), bad1 = want(r1);
          await b.click(); await p.waitForTimeout(200);
          expect(x1.picks === x0.picks + 1 && !bad1.length && x1.words.includes(x1.picks + ' of ' + x1.opts + ' picked'), at('F21: picking on a many-pick card counts the pick at once (' + JSON.stringify(x1.shown || x1.words) + ')' + (bad1.length ? ': ' + bad1[0] : '')));
        }
      });

      // 7. Corners: one scale of tokens, no raw radius; every nested rounded pair concentric (outer = inner + the gap),
      // including the ones drawn by a ring or a fill, within 1 px.
      await part('corners', async () => {
        await p.evaluate(() => window.scrollTo(0, 0));
        const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
        const raw = [...css.matchAll(/border(?:-[a-z]+)*-radius:\s*([^;}]*)/g)].map(x => x[1]).filter(v => /(^|\s)[1-9][\d.]*px/.test(v));
        const tokens = css.match(/--r(?:-[a-z]+)?:\s*\d+px/g) || [], vals = [...new Set(tokens.map(t => parseFloat(t.split(':')[1])))].sort((a, b) => a - b);
        // Round 10: one system, each step the one inside it plus its inset (6 + 6 = 12, 8 + 4 = 12, 8 + 8 = 16), no 24.
        expect(!raw.length && vals.join() === '6,8,12,16,999', at(`corners come from one scale of tokens, 6, 8, 12, 16 and full (${vals.join(', ')}), no raw radius` + (raw.length ? ': ' + [...new Set(raw)].slice(0, 6).join(' | ') : '')));
        const res = await ev(() => {
          const painted = c => { const m = c.backgroundColor.match(/rgba?\(([^)]+)\)/), a = m ? (m[1].split(',')[3] === undefined ? 1 : parseFloat(m[1].split(',')[3])) : 0; return a > 0.01 || parseFloat(c.borderTopWidth) > 0 || /inset/.test(c.boxShadow); };
          const named = el => (typeof el.className === 'string' && el.className ? '.' + el.className.split(' ')[0] : el.tagName.toLowerCase());
          const out = { n: 0, bad: [], pairs: new Set() };
          const pair = (el, a, k, dx, dy, rc, rp) => { out.n++; out.pairs.add(named(el) + ' in ' + named(a)); if (Math.abs(rp - (rc + dx)) > 1) out.bad.push(named(el) + ' ' + rc + ' in ' + named(a) + ' ' + rp + ' gap ' + Math.round(dx * 10) / 10); };
          for (const el of document.querySelectorAll('.head *, .nav *, #view-review *, #sendbar *, #toast, #toast *')) {
            if (!vis(el) || el.closest('svg, .lb')) continue;
            const cs = getComputedStyle(el), r = el.getBoundingClientRect(); if (r.width < 4 || !(painted(cs) || el.matches('.mic, .fold-up'))) continue;
            let a = el.parentElement; while (a && a !== document.body && !(vis(a) && painted(getComputedStyle(a)) && rad(a, 'TopLeft') + rad(a, 'BottomRight') > 0)) a = a.parentElement;
            if (!a || a === document.body) continue;
            const ar = a.getBoundingClientRect();
            for (const [k, dx, dy] of [['TopLeft', r.left - ar.left, r.top - ar.top], ['TopRight', ar.right - r.right, r.top - ar.top], ['BottomLeft', r.left - ar.left, ar.bottom - r.bottom], ['BottomRight', ar.right - r.right, ar.bottom - r.bottom]]) {
              const rc = rad(el, k), rp = rad(a, k);
              if (rc <= 0 || rp <= 0 || dx < -0.5 || dy < -0.5 || dx > 12 || dy > 12 || Math.abs(dx - dy) > 1) continue;
              pair(el, a, k, Math.max(0, (dx + dy) / 2), dy, rc, rp);
            }
          }
          return { n: out.n, bad: [...new Set(out.bad)], pairs: [...out.pairs] };
        });
        expect(res.n > 0 && res.pairs.length >= 3 && !res.bad.length, at(`every nested rounded pair is concentric, outer = inner + the gap, within 1 px (${res.n} corners: ${res.pairs.join(', ')})` + (res.bad.length ? ': ' + res.bad.slice(0, 6).join('; ') : '')));
      });

      // 11. Links that leave the page end in the same small ↗, in Claude's words too.
      await part('links', async () => {
        await p.evaluate(() => document.querySelectorAll('#view-review details.more').forEach(d => { d.open = true; }));
        const ls = await ev(() => [...document.querySelectorAll('a[target="_blank"]')].filter(a => vis(a) && !a.closest('.lb')).map(a => { const last = a.lastElementChild, b = getComputedStyle(a, '::after');
          return { t: a.textContent.trim().slice(0, 24), arrow: (!!last && last.matches('svg') && !!last.querySelector('use[href="#i-out"]') && last.getBoundingClientRect().width <= 12.5) || (b.content !== 'none' && b.content !== 'normal' && /url\(/.test(b.maskImage || b.webkitMaskImage || '') && parseFloat(b.width) <= 12.5) }; }));
        if (!ls.length) skipped.add('link on Review that leaves the page');
        else expect(ls.every(l => l.arrow), at(`every link that leaves the page ends in a small ↗ (${ls.length} on Review` + (ls.some(l => !l.arrow) ? '; without: ' + ls.filter(l => !l.arrow).slice(0, 4).map(l => l.t).join(' | ') : '') + ')'));
        await p.evaluate(() => document.querySelectorAll('#view-review details.more').forEach(d => { d.open = false; }));
      });

      // The owner's note (17 Dec) on picture cards too: the letters under the pictures and the None of these and Decide
      // later rows share one key tile, in one column, the rows' edges on the pictures' edges.
      const pics = cards.filter(c => c.mode !== 'none' && c.options.length >= 2 && c.options.every(o => o.type !== 'text'));
      if (pics.length) await part('picture cards', async () => {
        const out = [];
        for (const c of pics) {
          await p.locator(`${sel(c)} > .fold button`).click({ timeout: 1500 }).catch(() => {});
          await p.locator(`${sel(c)} .tile`).first().scrollIntoViewIfNeeded().catch(() => {});
          out.push(await ev(key => {
            const dec = document.getElementById('item-' + key), tiles = [...dec.querySelectorAll('.tile')].filter(vis), vs = [...dec.querySelectorAll('[data-act="verdict"]')].filter(vis);
            if (!tiles.length || !vs.length) return { key, missing: true };
            const k = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; };
            const caps = tiles.map(t => t.querySelector('.cap .key')).filter(Boolean).map(k), keys = vs.map(v => k(v.querySelector(':scope > .key')));
            const t0 = tiles[0].getBoundingClientRect(), first = tiles.filter(t => Math.abs(t.getBoundingClientRect().left - t0.left) < 1).map(t => k(t.querySelector('.cap .key')));
            return { key, caps, keys, first, edges: vs.map(v => Math.round((v.getBoundingClientRect().left - t0.left) * 10) / 10) };
          }, c.key));
        }
        const bad = out.filter(o => o.missing || ![...o.caps, ...o.keys].every(x => x.w >= 23.5 && Math.abs(x.w - o.keys[0].w) <= 0.5 && Math.abs(x.h - o.keys[0].h) <= 0.5)
          || ![...o.first, ...o.keys].every(x => Math.abs(x.x - o.keys[0].x) <= 0.5) || !o.edges.every(e => Math.abs(e) <= 0.5));
        expect(!bad.length, at(`on picture cards the letters and None of these and Decide later share one key tile, in one column, the rows on the pictures’ edge (${out.length} cards` + (bad.length ? '; off: ' + JSON.stringify(bad[0]) : '') + ')'));
      });

      // 14. Claude's suggestion (the owner, round 4): after the pictures and their Add a note, right before the rows the
      // reviewer picks from; compact, its words 13 px; and on every card the line under the title is smaller than the title.
      const sugg = cards.filter(c => c.mode !== 'none' && c.pick && c.why);
      if (sugg.length) await part('suggestion', async () => {
        const out = [];
        for (const c of sugg) {
          await p.locator(`${sel(c)} > .fold button`).click({ timeout: 1500 }).catch(() => {});
          out.push(await ev(key => {
            const b = document.querySelector('#item-' + CSS.escape(key) + ' > .dec-body'), kids = [...b.children], i = cls => kids.findIndex(k => k.classList.contains(cls));
            const cl = b.querySelector(':scope > .claude'); if (!cl || !vis(cl)) return { key, missing: true };
            const opts = b.querySelector(':scope > .opts'), pics = !!opts && !opts.classList.contains('text'), fs = el => (el ? parseFloat(getComputedStyle(el).fontSize) : 0), cs = getComputedStyle(cl);
            const rows = opts && !pics ? i('opts') : b.querySelector(':scope > .choices') ? i('choices') : i('verdicts');
            return { key, pics, claude: i('claude'), opts: i('opts'), rows, sz: [fs(cl.querySelector('.suggest')), fs(cl.querySelector('.why'))], pad: [parseFloat(cs.paddingTop), parseFloat(cs.paddingBottom)] };
          }, c.key));
        }
        const bad = out.filter(o => o.missing || (o.pics && o.claude < o.opts) || o.rows < 0 || o.claude !== o.rows - 1 || o.sz.some(x => x !== 13) || o.pad.some(x => x > 10));
        expect(!bad.length, at(`Claude suggests sits after the pictures and their Add a note, right before the rows to pick from, compact, its words 13 px (${out.length} cards` + (bad.length ? '; off: ' + JSON.stringify(bad[0]) : '') + ')'));
        const t = await ev(() => [...document.querySelectorAll('#view-review .dec-body')].filter(vis).map(b => { const h = b.querySelector(':scope > h2.title .tt'), l = b.querySelector(':scope > .line'); return h && l && vis(l) ? [parseFloat(getComputedStyle(h).fontSize), parseFloat(getComputedStyle(l).fontSize)] : null; }).filter(Boolean));
        expect(t.length > 0 && t.every(([h, l]) => l < h), at(`the line under each card’s title is smaller than the title (${t.length} cards: ${[...new Set(t.map(x => x.join('/')))].join(', ')})`));
        const look = sugg.find(c => c.options.some(o => o.type !== 'text'));
        if (look) { await p.locator(`${sel(look)} .claude`).scrollIntoViewIfNeeded().catch(() => {}); await shot('suggestion', sel(look)); }
      });

      // The owner (round 5): What I heard from you was lines of text, boring to read. Each note is a row: what became of
      // it as an icon and a word in its colour (done, kept, later, answered, asking you), a bold topic in the ink and its
      // words. Counts on chips above; no rule between rows. Round 6: the word is a chip like those above, the rows are
      // smaller, and no row has a button of its own (Not quite wasn't clear; the card's note is where to correct).
      const heardCard = cards.find(c => /^\s*[-*•]\s+\[(done|kept|later|answer|ask)\]\s/m.test(c.line || ''));
      if (!heardCard) skipped.add('card that says what became of each note');
      else await part('what I heard', async () => {
        await p.locator(`${sel(heardCard)} > .fold button`).click({ timeout: 1500 }).catch(() => {});
        const want = [...heardCard.line.matchAll(/^\s*[-*•]\s+\[(\w+)\]/gm)].map(m => m[1]);
        const r = await ev(key => {
          const b = document.querySelector('#item-' + CSS.escape(key) + ' > .dec-body > .line');
          if (!b) return null;
          const cap = t => !/^\p{Ll}/u.test(t);
          return { ink: colour('var(--ink)'), raw: /\[(done|kept|later|answer|ask)\]/.test(b.textContent),
            chips: [...b.querySelectorAll('.h-sum > li')].filter(vis).map(li => { const cs = getComputedStyle(li); return { t: li.textContent.trim(), tn: li.dataset.tone, bg: cs.backgroundColor, tint: colour(cs.getPropertyValue('--tone-tint')), col: cs.color, tone: colour(cs.getPropertyValue('--tone')),
              look: ['height', 'borderRadius', 'paddingLeft', 'paddingRight', 'fontSize', 'fontWeight', 'lineHeight', 'backgroundColor', 'color'].map(k => cs[k]).join(' ') }; }),
            buttons: b.querySelectorAll('ul.heard button, [data-act="heard-fix"]').length,
            rows: [...b.querySelectorAll('ul.heard > li')].map(li => { const cs = getComputedStyle(li), g = li.querySelector(':scope > svg'), t = li.querySelector('.h-t'), s = li.querySelector('.h-s'), d = li.querySelector('.h-d'), btn = li.querySelector('button[data-act="heard-fix"]');
              return { h: li.dataset.h, icon: !!g && vis(g), ic: g ? getComputedStyle(g).color : '', mark: colour(cs.getPropertyValue('--tone-mark')), tone: colour(cs.getPropertyValue('--tone')),
                topic: t ? t.textContent.trim() : '', tw: t ? +getComputedStyle(t).fontWeight : 0, tc: t ? getComputedStyle(t).color : '', word: s ? s.textContent.trim() : '', sc: s ? getComputedStyle(s).color : '',
                text: d ? d.textContent.trim() : '', caps: cap(t ? t.textContent.trim() : '') && cap(d ? d.textContent.trim() : ''), btn: !!btn,
                tn: li.dataset.tone, look: s ? (c => ['height', 'borderRadius', 'paddingLeft', 'paddingRight', 'fontSize', 'fontWeight', 'lineHeight', 'backgroundColor', 'color'].map(k => c[k]).join(' '))(getComputedStyle(s)) : '',
                ts: t ? parseFloat(getComputedStyle(t).fontSize) : 0, ds: d ? parseFloat(getComputedStyle(d).fontSize) : 0,
                under: !d || !s || (r => (q => Math.abs(r.right - q.right) < 1 && r.top >= q.bottom - 1)(s.getBoundingClientRect()))(d.getBoundingClientRect()),
                edges: [cs.borderTopWidth, cs.borderBottomWidth].map(parseFloat) }; }) };
        }, heardCard.key);
        if (!r) return problems.push(at('What I heard from you: its card has no line'));
        const kinds = [...new Set(want)], rs = r.rows;
        expect(rs.length === want.length && rs.every((x, i) => x.h === want[i]) && !r.raw, at(`What I heard from you shows each note as a row, its tag read, never printed (${rs.length} of ${want.length} rows)`));
        expect(rs.length > 0 && rs.every(x => x.icon && x.ic === x.mark && x.word && x.sc === x.tone && x.topic && x.tw >= 600 && x.tc === r.ink && x.text && x.caps && x.edges.every(e => e === 0)),
          at('each note: an icon and a word in the colour of what became of it, a bold topic in the ink, its words, each starting with a capital, and no rule between rows (' + JSON.stringify(rs.slice(0, 2)) + ')'));
        const toneOf = k => (rs.find(x => x.h === k) || {}).tone;
        expect(!kinds.includes('done') || !kinds.includes('kept') || toneOf('done') !== toneOf('kept'), at('done and kept are told apart by colour'));
        expect(r.chips.length === kinds.length && r.chips.every(c => /^\d+ \S/.test(c.t) && c.bg === c.tint && c.col === c.tone) && r.chips.reduce((n, c) => n + parseInt(c.t), 0) === want.length,
          at('above the rows, a chip for each kind with its count, on its colour’s tint (' + r.chips.map(c => c.t).join(', ') + '; ' + JSON.stringify(r.chips.find(c => c.bg !== c.tint || c.col !== c.tone) || '') + ')'));
        const unlike = rs.filter(x => { const c = r.chips.find(c => c.tn === x.tn); return !c || c.look !== x.look; });
        expect(!unlike.length, at('each row’s word is a chip that looks exactly like the count chip of its kind above (' + JSON.stringify(unlike.slice(0, 1).map(x => [x.h, x.look, (r.chips.find(c => c.tn === x.tn) || {}).look])) + ')'));
        expect(rs.every(x => x.ts === 14 && x.ds === 13 && x.under), at('the rows are compact: a 14 px topic, 13 px words running under the chip to the row’s end (' + JSON.stringify(rs.map(x => [x.ts, x.ds, x.under])) + ')'));
        expect(!r.buttons && rs.every(x => !x.btn), at('no row carries a button of its own: the card’s note is where to correct what Claude heard (' + r.buttons + ')'));
        await p.locator(sel(heardCard)).scrollIntoViewIfNeeded().catch(() => {}); await shot('heard', sel(heardCard));
      });

      // 13. No rail (round 10, the owner: it served no purpose and took up space): nothing of it in the page, at any
      // width; Review is one centred column, Send and its messages centred under it, "2 of 5" under each title; lines of
      // words stay under about 68 characters on a wide window.
      await part('no rail', async () => {
        const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '', js = (html.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/) || [])[1] || '';
        const nr = await ev(() => { const w = document.querySelector('.wrap').getBoundingClientRect(), m = document.querySelector('main').getBoundingClientRect(), bar = document.querySelector('.sendbar .inner'), b = bar && bar.getClientRects().length ? bar.getBoundingClientRect() : null, vw = document.documentElement.clientWidth;
          return { el: !!document.querySelector('#rail, .rail'), wrap: Math.round(w.width), mainMid: Math.round((m.left + m.right) / 2 - vw / 2), barMid: b ? Math.round((b.left + b.right) / 2 - vw / 2) : 0, cols: getComputedStyle(document.querySelector('.wrap')).display, pos: [...document.querySelectorAll('#view-review .dec-pos .at')].filter(vis).length }; });
        expect(!nr.el && !/\.rail\b|--rail/.test(css) && !/renderRail|#rail/.test(js) && nr.cols === 'block' && Math.abs(nr.mainMid) <= 1 && Math.abs(nr.barMid) <= 1 && (!wide || nr.wrap === 768) && nr.pos > 0,
          at(`no rail, at any width: Review is one centred column (${nr.wrap} px), Send centred under it, “2 of N” under each title (${JSON.stringify(nr)})`));
        if (!wide) return;
        const meas = await ev(() => [...document.querySelectorAll('#view-review .dec-body > h2.title .tt, #view-review .dec-body > .line, #view-review .opt .l, #view-review .claude .why')].filter(vis).map(e => { const pr = document.createElement('span'); pr.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + getComputedStyle(e).font; pr.textContent = '0'.repeat(100); document.body.append(pr); const ch = pr.getBoundingClientRect().width / 100; pr.remove(); return Math.round(e.getBoundingClientRect().width / ch * 10) / 10; }));
        expect(meas.length > 0 && meas.every(x => x <= 68.5), at(`lines of words stay under about 68 characters on a wide window (${meas.length} measured, widest ${Math.max(...meas)})`));
      });

      // 10 and 14. Work: one left edge per row; the repository and branch on the row's quiet line, not chips; what a
      // change touched folded under its count, each file on a 1 px hairline L; an opened finished task folds again with
      // a control; inside a row, spacing, never a divider.
      await part('Work', async () => {
        await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(600);
        const w = await ev(() => {
          const rows = [...document.querySelectorAll('#view-work .w:not([data-folded])')].filter(vis), out = { rows: rows.length, edge: [], git: [], quiet: true, lines: [] };
          for (const row of rows) {
            const t = firstChar(row.querySelector(':scope > .w-top > .w-title')), g = row.querySelector(':scope > .w-top > svg.g'); if (!t) continue;
            for (const [k, s, how] of [['quiet line', ':scope > .w-meta', 'i'], ['chips', ':scope > .w-chips', 'b'], ['words', ':scope > .w-body > .w-row:not(.w-next)', 'i'], ['Next’s tile', ':scope > .w-body > .w-next', 'b'], ['Details', ':scope > details.more > summary', 'i'], ['time', ':scope > .w-time', 'i']])
              for (const el of row.querySelectorAll(s)) if (vis(el)) { const x = how === 'b' ? el.getBoundingClientRect().left : ink(el); if (Math.abs(x - t.left) > 0.5) out.edge.push(row.dataset.id + ' ' + k + ' ' + Math.round((x - t.left) * 10) / 10); else out.edge.push(''); }
            if (g && t.left - g.getBoundingClientRect().right < 7.5) out.edge.push(row.dataset.id + ' glyph');
            const gl = row.querySelector(':scope > .w-meta > .w-git');
            if (gl) { const c = getComputedStyle(gl); out.git.push(row.dataset.id); if (c.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(c.borderTopWidth) > 0 || gl.closest('.chip')) out.quiet = false; out.lines.push(row.querySelector(':scope > .w-meta').getBoundingClientRect().height); }
          }
          out.edges = out.edge.length; out.edge = out.edge.filter(Boolean);
          return out;
        });
        expect(w.rows > 0 && w.edges >= w.rows && !w.edge.length, at(`one left edge per row on Work: everything starts on the title’s words, the glyph hangs left (${w.rows} rows, ${w.edges} parts)` + (w.edge.length ? ': ' + w.edge.slice(0, 6).join(', ') : '')));
        const lbl = await ev(() => { const TONE = { waiting: 'warn', stuck: 'bad', working: 'info', review: 'merged', done: 'good', dropped: 'neutral' }, page = getComputedStyle(document.body).backgroundColor;
          return [...document.querySelectorAll('#view-work .group[data-group]')].filter(vis).map(g => { const t = TONE[g.dataset.group], l = g.querySelector(':scope > h2 > .st-lbl'), c = l && getComputedStyle(l);
            return { g: g.dataset.group, ok: !!t && !!l && c.backgroundColor === colour('var(--' + t + '-tint)') && c.color === colour('var(--' + t + ')') && contrast(c.color, c.backgroundColor, page) >= 4.5 && rad(l, 'TopLeft') === 6 }; }); });
        expect(lbl.length > 0 && (!WORK.some(x => ['waiting', 'stuck', 'working'].includes(x.status)) || lbl.some(x => ['waiting', 'stuck', 'working'].includes(x.g))) && lbl.every(x => x.ok), at('each Work group says its status on a label tinted by what it means, as the header’s chips (' + lbl.map(x => x.g + (x.ok ? '' : ' OFF')).join(', ') + ')'));
        const branched = WORK.filter(x => x.status !== 'done' && x.git && x.git.branch).map(x => x.id);
        expect(branched.length > 0 && branched.every(id => w.git.includes(id)) && w.quiet && (phone || w.lines.every(h => h <= 18.5)), at(`the repository and branch sit on the row’s one quiet line, as Claude’s composer shows them, not as chips (${w.git.length} rows` + (phone ? '' : ', heights ' + [...new Set(w.lines)].join('/')) + ')'));
        await p.evaluate(() => document.querySelectorAll('#view-work details.more').forEach(d => { d.open = true; })); await p.waitForTimeout(150);
        const hasFiles = WORK.some(x => x.status !== 'done' && x.status !== 'dropped' && Array.isArray((x.git || {}).changes?.list) && x.git.changes.list.length);   // from the data, so a page that drops them still fails
        if (!hasFiles) skipped.add('change on Work with the files it touched');
        else {
          const f0 = await ev(() => [...document.querySelectorAll('#view-work details.files')].filter(vis).map(d => ({ open: d.open, sum: (c => (c.querySelectorAll('.vh').forEach(v => v.remove()), c.textContent.trim()))(d.querySelector('summary').cloneNode(true)) })));
          expect(f0.length > 0 && f0.every(d => !d.open && /^\d+ files? changed$/.test(d.sum)), at(`what a change touched is folded under its count (${f0.length}: ${f0.map(d => d.sum).join(', ')})`));
          await p.evaluate(() => { document.querySelector('#view-work details.files').open = true; }); await p.waitForTimeout(200);
          const tl = await ev(() => {
            const d = document.querySelector('#view-work details.files[open]'), lis = [...d.querySelectorAll(':scope > ul > li')], line = colour('var(--line)'), icon = d.querySelector('summary > svg').getBoundingClientRect(), cx = (icon.left + icon.right) / 2;
            return { n: lis.length, box: getComputedStyle(d.querySelector(':scope > ul')).borderTopWidth !== '0px', rows: lis.map((li, i) => { const a = getComputedStyle(li, '::after'), b = getComputedStyle(li, '::before'), r = li.getBoundingClientRect();
              return { L: a.borderLeftWidth === '1px' && a.borderBottomWidth === '1px' && a.borderLeftColor === line && a.borderBottomColor === line && a.borderTopWidth === '0px', trunk: i < lis.length - 1 ? b.content !== 'none' && b.borderLeftWidth === '1px' && b.borderLeftColor === line : b.content === 'none',
                x: Math.abs(r.left + parseFloat(a.left) + 0.5 - cx) <= 1.5, rule: getComputedStyle(li).borderTopWidth === '0px' && getComputedStyle(li).borderBottomWidth === '0px' }; }) };
          });
          expect(tl.n > 0 && tl.rows.every(x => x.L && x.trunk && x.x), at(`each file hangs from a 1 px hairline L under the count’s icon, the trunk running on beside all but the last (${tl.n} files)`));
          expect(tl.n > 0 && tl.rows.every(x => x.rule) && !tl.box, at('inside a row, spacing separates things, never a divider (the files have no rules between them)'));
        }
        const plain = await ev(() => { const ws = [...document.querySelectorAll('#view-work .w')].filter(w => !w.querySelector('details.files')); return { n: ws.length, bad: ws.filter(w => w.querySelector('.kids')).map(w => w.dataset.id) }; });
        if (!plain.n) skipped.add('row on Work with nothing under it');
        else expect(!plain.bad.length, at('a row with nothing under it has no tree lines (' + plain.n + ' rows)' + (plain.bad.length ? ': ' + plain.bad.join(', ') : '')));
        const wl = await ev(() => [...document.querySelectorAll('#view-work a[target="_blank"]')].filter(vis).map(a => { const l = a.lastElementChild; return !!l && l.matches('svg') && !!l.querySelector('use[href="#i-out"]'); }));
        if (!wl.length) skipped.add('link on Work that leaves the page');
        else expect(wl.every(Boolean), at(`every link on Work that leaves the page ends in ↗ (${wl.length})`));
        // The owner, round 4: Details a soft panel of rows, each its icon and label; Checks its result, then a row for each
        // fact about the run (what ran, where, the revision, when) with its icon, never one block of words; a task's own
        // words as rows too (what it delivered, where it stands, what's next), each with its icon and label; chips with
        // the same space either side and between them; and finished work with its date and time, never "yesterday".
        const wd = await ev(() => {
          const panels = [...document.querySelectorAll('#view-work details.more[open] > .more-body > ul.facts')].filter(vis);
          const bg = el => { const c = getComputedStyle(el).backgroundColor; return c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent'; };
          const facts = panels.flatMap(u => [...u.querySelectorAll(':scope > li')]);
          const ck = facts.filter(li => li.querySelector(':scope > .v > .ck-head'));
          const ckRows = ck.map(li => [...li.querySelectorAll(':scope > .v > ul.ck > li')].map(r => ({ icon: !!r.querySelector(':scope > .ck-k > svg'), k: (r.querySelector(':scope > .ck-k')?.textContent || '').trim(), v: (r.querySelector(':scope > .ck-v')?.textContent || '').trim(), col: getComputedStyle(r.querySelector(':scope > .ck-v') || r).color })));
          const bodies = [...document.querySelectorAll('#view-work .w:not([data-folded]) > .w-body')].filter(vis).map(b => [...b.children].map(r => ({ row: r.classList.contains('w-row'), icon: !!r.querySelector(':scope > svg, :scope > .band > svg'), lbl: (r.querySelector(':scope > .w-c > .w-lbl, :scope > .band')?.textContent || '').trim() })));
          const chipRows = [...document.querySelectorAll('#view-work .w-chips')].filter(vis).map(row => { const cs = [...row.querySelectorAll(':scope > .chip')].filter(vis);
            return { pads: cs.map(c => [parseFloat(getComputedStyle(c).paddingLeft), parseFloat(getComputedStyle(c).paddingRight)]), gaps: cs.slice(1).map((c, i) => { const a = cs[i].getBoundingClientRect(), b = c.getBoundingClientRect(); return Math.abs(a.top - b.top) < 1 ? Math.round((b.left - a.right) * 10) / 10 : null; }).filter(x => x !== null) }; });
          return { panels: panels.length, soft: panels.filter(u => bg(u) && parseFloat(getComputedStyle(u).borderTopLeftRadius) >= 8).length, facts: facts.length, iconed: facts.filter(li => li.querySelector(':scope > .k > svg')).length,
            ck: ck.length, ckRows, ink: colour('var(--ink)'), ink2: colour('var(--ink-2)'), bodies, chipRows,
            ages: [...document.querySelectorAll('#view-work .w-age, #view-work .w-when')].filter(vis).map(e => e.textContent.trim()) };
        });
        expect(wd.panels > 0 && wd.soft === wd.panels && wd.facts > 0 && wd.iconed === wd.facts, at(`Details is a soft panel of rows, each with its icon and label (${wd.soft} of ${wd.panels} panels soft, ${wd.iconed} of ${wd.facts} rows with icons)`));
        expect(wd.ck > 0 && wd.ckRows.every(rs => rs.length >= 3 && rs.every(r => r.icon && r.k && r.v && (r.col === wd.ink || r.col === wd.ink2))), at(`Checks shows its result, then a row for each fact about the run, each with its icon and label, in the ink, not one block (${wd.ck} checks: ` + wd.ckRows.map(rs => rs.map(r => r.k).join('/')).join('; ') + ')'));
        const flat = wd.bodies.filter(b => !b.length || b.some(r => !r.row || !r.icon || !r.lbl));
        // The owner (round 5): Where it stands with its emphasis back, its words in the ink at 500; round 6: no rule, its
        // icon and its status's colour one element; round 7, the owner's band: its icon and label on one solid strip in its
        // status's colour, icon and label in the page's colour at 4.5:1 or more, Light and Dark, its words under it from
        // the band's edge. Next prominent, not an afterthought: a tile, not grey (round 6), lifted and not as white as the
        // card (round 7): a faint tint, a shadow all round its edge and under it; its arrow in the accent, "Next" in the
        // ink at 600 and its words in the ink.
        const sn = await ev(() => {
          const page = getComputedStyle(document.body).backgroundColor;
          const ns = [...document.querySelectorAll('#view-work .w:not([data-folded]) .w-note')].filter(vis).map(n => { const md = n.querySelector(':scope > .md, :scope > .w-c > .md'), w = getComputedStyle(md), se = n.querySelector(':scope > .band'), ss = se && getComputedStyle(se), g = se && se.querySelector('svg');
            const br = se && se.getBoundingClientRect(), mr = md.getBoundingClientRect();
            return { rule: parseFloat(getComputedStyle(n).borderLeftWidth), band: !!se && vis(se), h: br ? Math.round(br.height) : 0, label: se ? se.textContent.trim() : '', bg: ss ? ss.backgroundColor : '', tone: n.dataset.tone ? colour('var(--' + n.dataset.tone + ')') : 'none',
              glyph: g ? getComputedStyle(g).color : '', words: ss ? ss.color : '', page, ratio: ss ? Math.min(contrast(ss.color, ss.backgroundColor, page), g ? contrast(getComputedStyle(g).color, ss.backgroundColor, page) : 0) : 0,
              under: !!br && mr.top >= br.bottom - 0.5 && Math.abs(mr.left - br.left) <= 0.5, col: w.color, fw: +w.fontWeight }; });
          const xs = [...document.querySelectorAll('#view-work .w:not([data-folded]) .w-next')].filter(vis).map(n => { const cs = getComputedStyle(n), l = getComputedStyle(n.querySelector('.w-lbl')), i = getComputedStyle(n.querySelector(':scope > .i')), w = getComputedStyle(n.querySelector('.md'));
            const card = n.closest('.w'), behind = getComputedStyle(card).backgroundColor !== 'rgba(0, 0, 0, 0)' ? getComputedStyle(card).backgroundColor : page;
            const lit = (/rgba?\([^)]*\)/.exec(cs.backgroundImage) || ['rgba(0, 0, 0, 0)'])[0], top = 'rgb(' + over(lit, cs.backgroundColor).map(Math.round).join(', ') + ')';
            return { bg: cs.backgroundColor, img: cs.backgroundImage, behind, top, topRatio: Math.round(contrast(top, behind, page) * 1000) / 1000, footRatio: Math.round(contrast(cs.backgroundColor, behind, page) * 1000) / 1000, shadow: cs.boxShadow, ring: /(^|,\s*)(rgba?\([^)]*\)\s+)?0px 0px 0px 1px/.test(cs.boxShadow), under: /0px [1-9]\d*px [1-9]\d*px/.test(cs.boxShadow), rad: parseFloat(cs.borderTopLeftRadius), pad: parseFloat(cs.paddingLeft), lc: l.color, lw: +l.fontWeight, ic: i.color, col: w.color }; });
          return { ns, xs, ink: colour('var(--ink)'), raised: colour('var(--raised)'), fill: colour('var(--fill-2)'), accent: colour('var(--accent-ink)') };
        });
        expect(sn.ns.length > 0 && sn.ns.every(n => n.rule === 0 && n.band && n.h === 24 && ['Where it stands', 'Why it stopped'].includes(n.label) && n.bg === n.tone && n.glyph === n.page && n.words === n.page && n.ratio >= 4.5 && n.under && n.col === sn.ink && n.fw >= 500),
          at('Where it stands: a band in its status’s colour, its icon and label in the page’s colour at 4.5:1 or more; its words under it from the band’s edge, in the ink at 500 (' + JSON.stringify(sn.ns.slice(0, 2)) + ')'));
        expect(sn.xs.length > 0 && sn.xs.every(n => n.bg !== n.behind && n.topRatio >= 1.06 && n.footRatio >= 1.1 && n.bg !== sn.fill && n.bg !== sn.raised && /gradient/.test(n.img) && n.ring && n.under && n.rad >= 8 && n.pad >= 8 && n.lc === sn.ink && n.lw >= 600 && n.ic === sn.accent && n.col === sn.ink),
          at('Next stands out: a lifted tile on a faint tint, not the card’s white and not grey, lit along its top, a shadow all round its edge and under it, its arrow in the accent, “Next” in the ink at 600, its words in the ink (' + JSON.stringify(sn.xs.slice(0, 2)) + ')'));
        expect(wd.bodies.length > 0 && !flat.length, at(`a task’s own words are rows, each with its icon and label (${wd.bodies.length} tasks: ` + [...new Set(wd.bodies.flatMap(b => b.map(r => r.lbl)))].join(', ') + (flat.length ? '; off: ' + JSON.stringify(flat[0]) : '') + ')'));
        const unevenChips = wd.chipRows.filter(r => r.pads.some(([l, rr]) => l !== rr) || r.gaps.some(g => Math.abs(g - 8) > 0.5));
        expect(wd.chipRows.length > 0 && !unevenChips.length, at(`chips have the same space either side of their words, and 8 px between them (${wd.chipRows.length} rows` + (unevenChips.length ? '; off: ' + JSON.stringify(unevenChips[0]) : '') + ')'));
        expect(wd.ages.length > 0 && wd.ages.every(t => !/yesterday/i.test(t)) && wd.ages.some(t => /\d{1,2}:\d{2}/.test(t)), at('times on Work are dates and times (or minutes ago), never “yesterday” (' + wd.ages.slice(0, 4).join(' | ') + ')'));
        await shot('work', '#view-work');
        const fr = p.locator('#view-work .w[data-folded] > .w-fold').first();
        // Finished work folds to a row a week after it finished; from the data, so a page that never folds still fails.
        const oldDone = WORK.some(x => (x.status === 'done' || x.status === 'dropped') && Date.now() - (Date.parse(x.ended || x.updated) || Date.now()) > 7 * DAY);
        if (!oldDone) { skipped.add('piece of work finished over a week ago'); await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(300); return; }
        if (!(await fr.count())) throw new Error('no finished task folded to a row');
        const id = await fr.evaluate(b => b.closest('.w').dataset.id);
        expect(await fr.getAttribute('aria-controls') === await fr.evaluate(b => b.closest('.w').id) && await fr.getAttribute('aria-expanded') === 'false', at('a folded finished task is a toggle: aria-expanded and aria-controls'));
        const fw = await fr.evaluate(b => ({ when: (b.querySelector('.w-when')?.textContent || '').trim(), meta: (b.querySelector('.w-fold-m')?.textContent || '').trim() }));
        expect(/^(Finished|Dropped) [A-Z][a-z]{2} \d{1,2}(, \d{4})?, \d{1,2}:\d{2}/.test(fw.when) && fw.meta.length > 0, at('a folded finished task says when it finished, by date and time, and who did it and where it went (' + JSON.stringify(fw) + ')'));
        await fr.click(); await p.waitForTimeout(300);
        const row = `#view-work .w[data-id="${id}"]`, up = p.locator(`${row} > .fold-up`);
        const o = await up.evaluate(b => ({ vis: b.getClientRects().length > 0, exp: b.getAttribute('aria-expanded'), ctl: b.getAttribute('aria-controls'), id: b.closest('.w').id, name: b.getAttribute('aria-label') })).catch(() => null);
        expect(!!o && o.vis && o.exp === 'true' && o.ctl === o.id && o.name === 'Fold', at('opened, it shows a fold control like a card’s (' + JSON.stringify(o) + ')'));
        await up.click(); await p.waitForTimeout(300);
        expect(await p.locator(`${row}[data-folded]`).count() === 1 && await p.evaluate(s => document.activeElement === document.querySelector(s), `${row} > .w-fold`), at('the control folds it again, and focus goes to its row'));
        await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(300);
      });

      // 3, again: 0 options, and more than 26 (AA follows Z), on a page of their own (one width is enough).
      if (width === 1280 && colorScheme === 'light') await part('letters past Z', async () => {
        const many = { ...cards.find(c => c.choices.length) || cards[0], id: 'many-choices', key: DATA.round.id + '--many-choices', mode: 'one', options: [], pick: '', why: '', code: [], choices: Array.from({ length: 28 }, (_, i) => ({ id: 'c' + i, label: 'Choice ' + (i + 1) })) };
        const bare = { ...many, id: 'no-choices', key: DATA.round.id + '--no-choices', mode: 'none', choices: [] };
        const d2 = { ...DATA, cards: [many, bare] };
        page = html.replace(/(<script type="application\/json" id="rv-data">)[\s\S]*?(<\/script>)/, (m, a, b) => a + JSON.stringify(d2).replace(/</g, '\\u003c') + b).replace('<head>', '<head>' + stub('all', false, SEED));
        await p.goto(base + '/?letters#review'); await p.waitForTimeout(700);
        const ks = await p.locator(`#item-${many.key} .choices .key`).allTextContents();
        expect(ks.length === 28 && ks[25] === 'Z' && ks[26] === 'AA' && ks[27] === 'AB' && (await p.locator(`#item-${bare.key} .key`).count()) === 0, at('past Z the letters go on AA, AB; a card with nothing to pick has no letters (' + ks.slice(24).join(' ') + ')'));
      });
      expect(!(await sideways(p)), at('no sideways scroll'));
      await ctx.close().catch(() => {});
    }
  }
  // ---------- round 9 (the owner's round 8 answers): one type scale in Work, one corner scale, concentric, more motion ----------
  // (a) Work's words come in three sizes by role: 15 the task titles, 14 Claude's words a reader reads (Summary, Where it
  // stands, Next; code in them 13), 13 everything scanned; nothing else, at 1280 and 390, Light. (b) Every corner on the
  // page is a token (0, 6 chips, 8 controls, 12 cards, 16 floating surfaces, 24 the note box) or a capsule or circle; in
  // the views nothing is rounder than a card except the note box and a touch option row (concentric with its key); the
  // floating surfaces (the bar, What goes, a message) share one radius. (c) Every nested rounded pair whose gap is less
  // than the outer corner is concentric, outer = inner + the gap, within 0.5 px, and the named pairs are there. (d) A
  // pressed button sinks to .97, a picture lifts 1 px under the pointer (keeping a pick's ring), Details slide in; with
  // Reduce Motion none of them moves.
  if (runFlow('r9-scale')) {
    flowsRun.push('r9-scale');
    const at = what => 'r9-scale: ' + what;
    const shut = (ctx, p) => ctx.close().catch(() => {});
    for (const [width, height] of [[1280, 900], [390, 844]]) {
      const phone = width < 700, tag = width + ' px';
      page = html.replace('<head>', '<head>' + stub('all', false, SEED));
      const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: 'light', deviceScaleFactor: 2, hasTouch: phone, isMobile: phone });
      const p = await ctx.newPage(); p.setDefaultTimeout(8000);
      p.on('pageerror', e => problems.push(at(tag + ': page error: ' + e.message)));
      try {
        await p.goto(base + '/#work'); await p.waitForTimeout(1200);
        await p.evaluate(() => document.querySelectorAll('#view-work details').forEach(d => { d.open = true; })); await p.waitForTimeout(300);
        const ty = await p.evaluate(() => {
          const vis = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
          const name = el => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/)[0] : '') + ' in ' + (el.parentElement.className || el.parentElement.tagName.toLowerCase()).toString().split(' ')[0];
          const out = { n: 0, bad: {} };
          for (const el of document.querySelectorAll('#view-work *')) {
            if (el.closest('svg, .vh') || !vis(el) || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
            out.n++;
            const fs = getComputedStyle(el).fontSize;
            // A task title is 15; the New or Updated word beside it is a scanned word, 13 (0.7's marks in 0.6's scale).
            const want = el.closest('.w-title') && !el.closest('.new') ? '15px' : el.closest('.w-c > .md, .w-note > .md, .w-next .md') && !el.closest('code') ? '14px' : '13px';
            if (fs !== want) out.bad[name(el)] = fs + ' (want ' + want + ')';
          }
          return out;
        });
        expect(ty.n > 20 && !Object.keys(ty.bad).length, at(`${tag}: Work's words are 15 (task titles), 14 (Summary, Where it stands, Next) or 13 (the rest), nothing else (${ty.n} measured)` + (Object.keys(ty.bad).length ? ': ' + Object.entries(ty.bad).slice(0, 10).map(([k, v]) => k + ' ' + v).join(', ') : '')));
        for (const tab of ['review', 'work']) {
          await p.evaluate(h => { location.hash = h; }, '#' + tab); await p.waitForTimeout(500);
          if (tab === 'review') await p.evaluate(() => { const t = document.getElementById('toast'); const b = document.createElement('button'); b.className = 'toast-act'; b.textContent = 'Undo'; t.textContent = 'Saved'; t.append(b); t.classList.add('on', 'act'); });
          await p.waitForTimeout(400);
          const rc = await p.evaluate(phone => {
            const vis = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
            const name = el => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : el.id ? '#' + el.id : '');
            const K = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];
            const rad = (el, k, ps) => { const c = getComputedStyle(el, ps), r = el.getBoundingClientRect(), v = c['border' + k + 'Radius'].split(' ')[0]; const px = v.endsWith('%') ? parseFloat(v) / 100 * Math.min(r.width, r.height) : parseFloat(v) || 0; return Math.min(px, Math.min(r.width, r.height) / 2); };
            const cap = (el, k, ps) => { const r = el.getBoundingClientRect(); return rad(el, k, ps) >= Math.min(r.width, r.height) / 2 - 0.5; };
            const SCALE = [0, 6, 8, 12, 16];
            const out = { n: 0, off: {}, round: {}, float: {}, pairs: new Set(), bad: [] };
            for (const el of document.querySelectorAll('body *')) {
              if (el.closest('svg, .lb, .sprite') || !vis(el)) continue;
              const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
              for (const ps of [undefined, '::before', '::after']) {
                if (ps) { const c = getComputedStyle(el, ps); if (!c.content || c.content === 'none' || c.content === 'normal') continue; }
                for (const k of K) {
                  const v = rad(el, k, ps); out.n++;
                  if (!SCALE.includes(Math.round(v * 100) / 100) && !(ps ? v > 0 : cap(el, k, ps))) out.off[name(el) + (ps || '')] = v;
                }
              }
              if (el.closest('#view-review, #view-work')) {
                const v = Math.max(...K.map(k => rad(el, k)));
                const fine = v <= 12 || (cap(el, 'TopLeft') && !el.matches('.field')) || (phone && el.matches('.btn.opt') && v === 16);
                if (!fine) out.round[name(el)] = v;
              }
            }
            // The floating surfaces, read whether shown or not: one radius.
            const fl = [['the bar', document.querySelector('.sendbar .inner')], ['What goes', document.querySelector('.whatgoes')], ['a message', document.getElementById('toast')]];
            for (const [w, el] of fl) if (el) { const v = parseFloat(getComputedStyle(el).borderTopLeftRadius); if (!(phone && w === 'the bar' && v === 0)) out.float[w] = v; }
            // Nested pairs: an element and its nearest painted, rounded ancestor; a corner whose gap is less than the
            // outer radius (where the two curves meet the eye) is concentric.
            const painted = c => { const m = c.backgroundColor.match(/rgba?\(([^)]+)\)/), a = m ? (m[1].split(',')[3] === undefined ? 1 : parseFloat(m[1].split(',')[3])) : 0; return a > 0.01 || parseFloat(c.borderTopWidth) > 0 || /inset/.test(c.boxShadow); };
            for (const el of document.querySelectorAll('.head *, .nav *, #view-review *, #view-work *, #sendbar *, #toast, #toast *')) {
              if (!vis(el) || el.closest('svg, .lb')) continue;
              const cs = getComputedStyle(el), r = el.getBoundingClientRect(); if (r.width < 4 || !(painted(cs) || el.matches('.mic, .fold-up, .pill, .field .btn'))) continue;
              let a = el.parentElement; while (a && a !== document.body && !(vis(a) && painted(getComputedStyle(a)) && rad(a, 'TopLeft') + rad(a, 'BottomRight') > 0)) a = a.parentElement;
              if (!a || a === document.body) continue;
              const ar = a.getBoundingClientRect();
              for (const [k, dx, dy] of [['TopLeft', r.left - ar.left, r.top - ar.top], ['TopRight', ar.right - r.right, r.top - ar.top], ['BottomLeft', r.left - ar.left, ar.bottom - r.bottom], ['BottomRight', ar.right - r.right, ar.bottom - r.bottom]]) {
                const ri = rad(el, k), ro = rad(a, k), gap = (dx + dy) / 2;
                if (ri <= 0 || ro <= 0 || dx < -0.5 || dy < -0.5 || Math.abs(dx - dy) > 1 || gap >= ro) continue;
                out.pairs.add(name(el).split('.').slice(0, 2).join('.') + ' in ' + name(a).split('.').slice(0, 2).join('.'));
                if (Math.abs(ro - (ri + gap)) > 0.5) out.bad.push(name(el) + ' ' + ri + ' + ' + Math.round(gap * 10) / 10 + ' in ' + name(a) + ' ' + ro);
              }
            }
            return { n: out.n, off: out.off, round: out.round, float: out.float, pairs: [...out.pairs], bad: [...new Set(out.bad)] };
          }, phone);
          const t2 = `${tag}, ${tab}: `, few = o => Object.entries(o).slice(0, 8).map(([k, v]) => k + ' ' + v).join(', ');
          expect(rc.n > 50 && !Object.keys(rc.off).length, at(t2 + `every corner is on the scale (0, 6, 8, 12, 16) or a capsule or circle (${rc.n} corners)` + (Object.keys(rc.off).length ? ': ' + few(rc.off) : '')));
          expect(!Object.keys(rc.round).length, at(t2 + 'nothing in the view is rounder than a card (12), the note box included (round 10: never a capsule), but a touch option row' + (Object.keys(rc.round).length ? ': ' + few(rc.round) : '')));
          const fv = Object.values(rc.float);
          if (tab === 'review') expect(fv.length >= 2 && fv.every(v => v === 16), at(t2 + 'the floating surfaces share one radius, 16 (' + few(rc.float) + ')'));
          // Round 10: the note box's controls (the microphone, in the end of every note box) and Send in the bar are
          // named too, so a note box or the bar that loses its concentric pair fails here.
          const need = tab === 'review' ? ['span.pill in nav.tabs', 'span.key in', 'button.toast-act in', 'in div.field', ...(phone ? [] : ['button.send in div.inner'])] : ['span.pill in nav.tabs'];
          const missing = need.filter(n => !rc.pairs.some(x => x.includes(n)));
          expect(!rc.bad.length && !missing.length, at(t2 + `every nested rounded pair is concentric, outer = inner + the gap, within 0.5 px (${rc.pairs.join(', ')})` + (rc.bad.length ? ': ' + rc.bad.slice(0, 6).join('; ') : '') + (missing.length ? '; not found: ' + missing.join(', ') : '')));
          await p.screenshot({ path: join(out, `r9-scale-${tab}-${width}.png`) });
        }
      } catch (e) { problems.push(at(tag + ': stopped part-way: ' + String(e && e.message || e).split('\n')[0])); }
      await shut(ctx, p);
    }
    // (d) Motion, on a desktop with a pointer, then with Reduce Motion.
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const still = reducedMotion === 'reduce', tag = still ? 'with Reduce Motion' : 'with motion';
      page = html.replace('<head>', '<head>' + stub('all', false, SEED));
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion });
      const p = await ctx.newPage(); p.setDefaultTimeout(8000);
      try {
        await p.goto(base + '/#review'); await p.waitForTimeout(1200);
        const scaleOf = sel => p.evaluate(s => { const el = document.querySelector(s); const t = getComputedStyle(el).transform; return t === 'none' ? 1 : Math.round(new DOMMatrixReadOnly(t).a * 1000) / 1000; }, sel);
        const liftOf = sel => p.evaluate(s => { const el = document.querySelector(s); const t = getComputedStyle(el).transform; return t === 'none' ? 0 : Math.round(new DOMMatrixReadOnly(t).m42 * 10) / 10; }, sel);
        const btn = '#view-review .tile .row [data-act="pick"]:not([disabled])';
        await p.locator(btn).first().scrollIntoViewIfNeeded(); const bb = await p.locator(btn).first().boundingBox();
        await p.evaluate(s => document.querySelector(s).setAttribute('data-r9', 'press'), btn);
        await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); await p.waitForTimeout(250);
        const pressed = await scaleOf('[data-r9=press]');
        await p.mouse.move(5, 5); await p.mouse.up(); await p.waitForTimeout(250);
        const media = '#view-review .tile .media';
        const mb = await p.locator(media).first().boundingBox();
        await p.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2); await p.waitForTimeout(300);
        const lift = await liftOf(media + ':hover');
        await p.mouse.move(5, 5);
        // A picked picture keeps its ring under the pointer (this throwaway page picks one first).
        // The pick folds its card a moment later (the owner, round 8): its row opens it again.
        if (!still) { await p.click('[data-r9=press]'); await p.waitForTimeout(900); await p.evaluate(() => document.querySelector('#view-review > .dec[data-folded] > .fold button')?.click()); await p.waitForTimeout(300); }
        const pk = '#view-review .tile[data-picked] .media';
        if (!still && await p.locator(pk).count()) {
          await p.locator(pk).first().scrollIntoViewIfNeeded(); const pb = await p.locator(pk).first().boundingBox();
          await p.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2); await p.waitForTimeout(300);
          const sh = await p.evaluate(s => getComputedStyle(document.querySelector(s)).boxShadow, pk + ':hover');
          expect(/0px 0px 0px 4px/.test(sh), at(`${tag}: a picked picture keeps its ring while it lifts (${sh})`));
          await p.mouse.move(5, 5);
        } else if (!still) skipped.add('picked picture for the lift');
        await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(500);
        const det = await p.evaluate(async () => { const d = [...document.querySelectorAll('#view-work details.more')].find(x => !x.open && x.getClientRects().length); if (!d) return -1; d.querySelector('summary').click(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return d.querySelector('.more-body').getAnimations().length; });
        if (still) expect(pressed === 1 && lift === 0 && det === 0, at(`${tag}: nothing moves: a pressed button stays its size (${pressed}), a picture stays put under the pointer (${lift} px), Details open at once (${det} animations)`));
        else expect(pressed >= 0.96 && pressed <= 0.98 && lift === -1 && det > 0, at(`${tag}: a pressed button sinks to .97 (${pressed}), a picture lifts 1 px under the pointer (${lift} px), Details slide in (${det} animations)`));
      } catch (e) { problems.push(at(tag + ': stopped part-way: ' + String(e && e.message || e).split('\n')[0])); }
      await shut(ctx, p);
    }
  }
  await browser.close(); server.close();
  if (process.env.VERBOSE) console.log('Passed:\n' + passed.map(x => '  + ' + x).join('\n'));
  if (skipped.size) console.log('Not checked (this round has no ' + [...skipped].map(x => x.replace(/^an? /, '')).join(', no ') + ')');
  if (chromiumOnly.size) console.log('Chromium only, not checked in Safari’s engine: ' + [...chromiumOnly].join(', '));
  if (heldBack.size) console.log('Opt-in, not run: ' + [...heldBack].join(', ') + ' (slow; name it in --only to run it)');
  // Each name in --only checked something: its own checks say its name first (a pass or flow "<name>: …", the UX
  // round "ux-<width>-…"). One that checked nothing is no pass.
  for (const n of ONLY) {
    const mine = x => (n === 'ux' ? x.startsWith('ux-') : x.startsWith(n + ': '));
    if (!passed.some(mine) && !problems.some(mine) && ![...chromiumOnly].some(x => x.startsWith(n + ' '))) problems.push(`--only ${n} checked nothing (see Not checked)`);
  }
  if (stillOpen.length) console.log('Known open, not passed (' + stillOpen.length + '):\n' + stillOpen.map(x => '  ~ ' + x).join('\n'));
  console.log(problems.length ? 'PROBLEMS:\n' + problems.map(x => '  - ' + x).join('\n') + `\n(${passed.length} checks passed)`
    : `All ${passed.length} checks passed${stillOpen.length ? `, ${stillOpen.length} known open` : ''} (${cards.length} card${cards.length === 1 ? "" : "s"}, ${PASSES.length} passes, ${flowsRun.length} flow${flowsRun.length === 1 ? '' : 's'}${flowsRun.length ? ': ' + flowsRun.join(', ') : ''}). Screenshots: ${out}`);
  process.exit(problems.length ? 1 : 0);
}
