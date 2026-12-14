// node check_page.mjs <supersteward-dir> [--out <dir>]      check the built page end to end, with screenshots
// node check_page.mjs <supersteward-dir> --serve [--port N]  serve it locally with a stand-in runtime, to look and click
//
// Serves <supersteward-dir>/out/index.html (run supersteward.py build first) with a stand-in for the claude.ai runtime: a db
// with live snapshots and frozen data, comments, dictation and sample (Claude in the page). Eleven passes: phone Light,
// phone Dark, desktop Dark, a phone with only db and comments (and a page that may not keep anything on the device), a
// phone signed out (no capability at all), two phones whose saved answers arrive late (before editing opens, and
// after), a phone whose first reads of the saved answers fail, a phone whose saved answers arrive while another tab is
// showing, a phone whose read of another device's answers answers after the page stopped waiting, and two tabs of the
// page on one db. It fails on page errors, quirks mode, a film or picture the server can't give, broken pictures,
// sideways scroll, small touch targets or text, weak contrast (the semantic colours on the page and on their tints, each
// glyph's mark, the white in a filled glyph), clay anywhere but Send and Claude's mark, an icon that isn't one of the
// page's symbols, isn't hidden from screen readers or stands without words, a state shown with two glyphs or the wrong
// colour (cards through Answered, Sent, Settled and Later; work rows and groups; the top line), Claude's words that
// don't render as Markdown or that render anything unsafe (tags, script, a link other than https), the reviewer's notes
// formatted, a missing card, a saved note cut short, or a broken
// flow: picking (one, many, choices, wordings; a radio group with one Tab stop and arrow keys, or a group of
// checkboxes, by keyboard too, named by the option and never by its state, a second tap clearing it, nothing chosen
// for the reviewer and no accept-all), None of these and Decide later (with Undo, under Claude's pick, beside the
// note, giving back the picks they cleared, and Undo opening a card that folded), answered cards folding to one row
// that says where the answer stands (Answered, Sent at its time, Settled only from Claude's record and never for a card
// left for later) and never while being written, dictated or improved, New since you looked (nothing on a first
// visit, seen once on screen, kept on the device), saved answers coming back (nothing editable before they do, joined
// with what was written meanwhile, read again when a read fails, shown even when the read comes late), another tab's
// answers kept (each save joins what is saved, field by field; a save replaced by one made at the same moment joined
// again; the last words saved on leaving), Improve (the reviewer's first words kept through rewrites, an undo and a
// trimmed rewrite), dictation (each phrase kept as said), a control that could work shown dimmed with the reason, Send
// to Claude (the improved note, the reviewer's own words, the transcript where it differs, None of these and Decide
// later, long answers in parts of at most 4 KiB, no control characters, words typed while sending kept for the next
// Send, another tab's change landing while it sends kept for the next Send, a failed part leaving its cards to send
// again, a failed build never leaving Send stuck), a note from a paused film starting at its moment, the viewer,
// Details (closed, remembered on the device for Review and Work apart, where it may be), code links (on the host, or
// marked as only on this computer), Work (every piece in its group in plain words, Not checked where nothing was
// checked, New and Updated, its numbers and files in Details, finished work folding after a day, live updates from the
// db), Insights (What moved first, against the usual and coloured by meaning, never the time waiting on the reviewer,
// each round measure by measure behind Details, this week, quality, decisions, work), and every db and comment call
// going through the page's store. And the geometry, measured on every tab (at 320 px too): every leading icon centred
// on the first line of its words (±0.5 px), each kind of row starting its words on one 24 px gutter, columns of numbers
// on one right edge in tabular figures and never on a chip, no value parted from its unit (2h 15m, 182k, 46%), type and
// corners only from their scales, Send never over a decision's controls, Send's height restyling only what uses it;
// Claude's Markdown edge cases and an 80 KB line
// in under 50 ms; the reviewer's quoted words never formatted; a save no redraw can stop.
// Needs Node 18+ and Playwright (npm i -D playwright && npx playwright install chromium), found from the current
// folder, the Supersteward folder or this script's folder; or set PLAYWRIGHT_PATH to its index.mjs.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (name, d) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const positional = argv.filter((a, i) => !a.startsWith('--') && !['--out', '--port'].includes(argv[i - 1]));
if (!positional.length) { console.log('usage: node check_page.mjs <review-dir> [--out <dir>] | --serve [--port N]'); process.exit(2); }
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
const shortCardForSeed = DATA.cards.find(c => c !== noteCardForSeed && c.mode !== 'none' && !c.options.length) || null;     // a card with a short saved note
const SEED = {
  answers: {
    'an-older-round--card': { round: 'an-older-round', card: 'card', picks: ['x'], notes: {}, note: 'From an older round; never shown here', updatedAt: T - 30 * DAY, sentAt: T - 30 * DAY },
    ...(noteCardForSeed ? { [noteCardForSeed.key]: { round: DATA.round.id, card: noteCardForSeed.id, picks: [], notes: {}, note: 'Saved on an earlier visit', rawNote: 'um saved on an earlier visit', tidied: 'Saved on an earlier visit', updatedAt: T - DAY, sentAt: 0 } } : {}),
    ...(shortCardForSeed ? { [shortCardForSeed.key]: { round: DATA.round.id, card: shortCardForSeed.id, picks: [], notes: {}, note: 'ok', updatedAt: T - DAY, sentAt: 0 } } : {}),
  },
};
const SEEDED = [noteCardForSeed, shortCardForSeed].filter(Boolean);
// The tabs pass: notes saved long enough to wrap, on a card and on one of its options, arriving while Work shows.
const longCard = DATA.cards.find(c => c.options.length) || DATA.cards[0];
const LONG = 'A note saved on an **earlier** visit, long enough to wrap onto several lines in a narrow field, so a field cut to one line shows.';
const TABS_SEED = { ...SEED, answers: { ...SEED.answers, [longCard.key]: { round: DATA.round.id, card: longCard.id, picks: [], note: LONG,
  notes: longCard.options.length ? { [longCard.options[longCard.options.length - 1].id]: LONG } : {}, updatedAt: T - DAY, sentAt: 0 } } };

function runtime(seed, which, serve) {
  if (which === 'none') { window.claude = Object.freeze({ use: async () => null }); return; }
  // The bare pass's frame refuses storage, as a sandboxed frame can: the page must not break, and Details start closed.
  if (which === 'bare') { try { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } }); } catch (e) {} }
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
  const stores = {};
  if (which === 'race') { if (!localStorage.getItem('__db.seeded')) { for (const [c, docs] of Object.entries(seed)) for (const [id, d] of Object.entries(docs)) shared(c).set(id, d); localStorage.setItem('__db.seeded', '1'); } }
  else for (const [c, docs] of Object.entries(seed)) stores[c] = new Map(Object.entries(clone(docs)));
  const log = window.__log = { writes: [], uploads: [], deletes: [], samples: [], sent: [], replies: [], queries: [], docReads: [] };
  let release; const gate = new Promise(r => { release = r; }); window.__releaseLoad = () => release();     // the test says when saved answers arrive
  // A test can hold this tab's writes (each lands when released), make the answers query slow, or make every read hang
  // (a tab that is going away).
  let held = []; window.__releaseWrites = () => { window.__holdWrites = false; const h = held; held = []; h.forEach(r => r()); };
  const never = () => new Promise(() => {});
  const listeners = new Set(); let n = 0;
  const coll = c => (which === 'race' ? shared(c) : (stores[c] ||= new Map()));
  const snap = (id, d) => ({ id, exists: true, data: () => freeze(clone(d)), metadata: { fromCache: false, hasPendingWrites: false } });
  const run = (c, q) => {
    let docs = [...coll(c).entries()].filter(([, d]) => q.where.every(([f, op, v]) => op === '==' ? d[f] === v : true)).map(([id, d]) => snap(id, d));
    if (q.order) docs.sort((a, b) => ((a.data()[q.order[0]] ?? 0) - (b.data()[q.order[0]] ?? 0)) * (q.order[1] === 'desc' ? -1 : 1));
    return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
  };
  const notify = c => listeners.forEach(l => { if (l.c === c) setTimeout(() => l.next(run(c, l.q)), 5); });
  // The bare pass's db has no where(), so the page's fallback (read all, keep this round's) is checked too.
  const where = which === 'bare' ? () => { throw new TypeError('where is not supported here'); } : null;
  const query = (c, q = { where: [], order: null }) => ({
    where: where || ((f, op, v) => query(c, { ...q, where: [...q.where, [f, op, v]] })), limit: () => query(c, q), orderBy: (f, dir = 'asc') => query(c, { ...q, order: [f, dir] }),
    get: async () => {
      log.queries.push({ c, where: q.where });
      if ((window.__hangQuery || window.__hangReads) && c === 'answers') return never();
      if (window.__slowQuery && c === 'answers') await wait(window.__slowQuery);
      if (window.__staleQuery && c === 'answers') { const old = window.__staleQuery; window.__staleQuery = null; const r = run(c, q); return { ...r, docs: r.docs.map(d => (d.id === old.id ? snap(old.id, old.data) : d)) }; }
      if ((which === 'slow' || which === 'late') && c === 'answers') await gate;
      if (which === 'flaky' && c === 'answers' && log.queries.filter(x => x.c === 'answers').length <= 2) throw { code: 'unavailable', message: 'flaky' };
      return run(c, q);
    },
    onSnapshot: next => { const l = { c, q, next }; listeners.add(l); setTimeout(() => next(run(c, q)), 20); return () => listeners.delete(l); },
  });
  const ref = (c, id) => ({
    id, path: c + '/' + id,
    get: async () => { log.docReads.push(c + '/' + id); if (window.__hangReads) return never(); return coll(c).has(id) ? snap(id, coll(c).get(id)) : { id, exists: false, data: () => undefined, metadata: {} }; },
    set: async data => {
      data = clone(data);
      if (window.__holdWrites) await new Promise(r => held.push(r));
      coll(c).set(id, data); log.writes.push({ op: 'set', c, id, data: clone(data) }); notify(c);
    },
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
    const note = (String(input).split('<<<\n')[1] || '').split('\n>>>')[0].trim(), text = 'Tidied: ' + note;
    for (const part of [text.slice(0, 9), text]) {
      await wait(40);
      if (opts.signal?.aborted) throw { code: 'cancelled', message: 'stopped' };
      opts.onText?.({ text: part, delta: part });
    }
    return { text, truncated: false, modelTierApplied: 'quick' };
  };
  sample.json = async () => ({}); sample.limits = async () => ({ maxPromptBytes: 262144 });
  const tell = (kind, text) => { if (serve) fetch('/__log', { method: 'POST', body: kind + '\n' + text }).catch(() => {}); };
  const comments = Object.freeze({
    canSendToClaude: async () => (window.__writersOnly ? 'writers_only' : 'available'), anchorFor: async () => ({ path: 'h1', x: 0, y: 0 }), openComposer: async () => ({ opened: true }),
    sendToClaude: async ({ text }) => { if (window.__slowSend) await wait(600); log.sent.push(text); tell('Sent to Claude', text); return { threadId: 't' + log.sent.length, commentId: 'c' + log.sent.length }; },
    reply: async (threadId, text) => { if (window.__failReply) throw { code: 'upstream_error', message: 'no' }; log.replies.push({ threadId, text }); tell('Reply in thread ' + threadId, text); return { commentId: 'r' + log.replies.length }; },
  });
  // Dictation: start() listens until stop(); window.__say(text) speaks a settled phrase into it.
  const cbs = { state: [], partial: [], final: [] }; let on = false;
  const emit = (k, v) => cbs[k].forEach(f => f(v));
  const dictation = Object.freeze({
    start: async () => { if (window.__denyVoice) throw { code: 'not_granted', message: 'the viewer said no' }; on = true; setTimeout(() => emit('state', { state: 'listening' }), 5); },
    stop: async () => { on = false; setTimeout(() => emit('state', { state: 'idle', reason: 'stopped' }), 5); },
    onState: f => { cbs.state.push(f); return () => {}; }, onPartial: f => { cbs.partial.push(f); return () => {}; }, onFinal: f => { cbs.final.push(f); return () => {}; },
  });
  window.__say = text => { if (!on) return false; emit('partial', { text: text.slice(0, 8) }); emit('final', { text }); return true; };
  window.__write = (c, id, data) => { coll(c).set(id, clone(data)); notify(c); };     // another tab or device writing to the db
  window.__doc = (c, id) => (coll(c).has(id) ? clone(coll(c).get(id)) : null);
  const caps = which === 'bare' ? { db, comments } : { db, comments, dictation, sample };
  window.claude = Object.freeze({ use: async name => { await wait(5); return caps[name] ?? null; } });
}
const stub = (which, serve = false, seed = SEED) => `<script>(${runtime.toString()})(${JSON.stringify(seed)}, ${JSON.stringify(which)}, ${serve});</script>`;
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
    for (const ul of root.querySelectorAll('ul.stats')) column('Insights ' + (ul.closest('.sec')?.dataset.k || ''), [...ul.querySelectorAll(':scope > .stat > .stat-v')]);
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
  // 'ti' the first character after its icon, 'b' the block's own edge).
  const EDGES = {
    review: { 'a decision': ['#view-review > .dec', [[':scope > .dec-body > h2.title .tt', 't'], [':scope > .dec-body > .from > span', 't'], [':scope > .dec-body > .line', 'b'], [':scope > .dec-body > .live-note', 't'],
      [':scope > .dec-body > .claude-meta', 'b'], [':scope > .dec-body > .verdicts > .btn:first-child > span', 't'], [':scope > .dec-body > details.more > summary > span:not(.hint)', 't'], [':scope > .fold .fold-t', 't']]] },
    work: { 'a piece of work': ['#view-work .group', [[':scope > h2', 'ti'], [':scope > .rows > .w > .w-top > .w-title', 't'], [':scope > .rows > .w > .w-meta', 'b'], [':scope > .rows > .w > .w-chips', 'b'],
      [':scope > .rows > .w > .w-body > .w-sum', 'b'], [':scope > .rows > .w > .w-body > .w-note', 'b'], [':scope > .rows > .w > .w-body > .w-next > .md', 'b'], [':scope > .rows > .w > details.more > summary > span:not(.hint)', 't'],
      [':scope > .rows > .w > .w-time > span', 't'], [':scope > .rows > .w > .w-fold .w-title', 't']]] },
    insights: { 'an Insights row': ['#view-insights > .sec', [[':scope > h2', 'ti'], [':scope > .say', 'b'], [':scope > .stats > .stat > .stat-l', 'b'], [':scope > details.more > summary > span:not(.hint)', 't'], [':scope > .note-line', 'b']].concat(phone ? [[':scope > .stats > .stat > .bar', 'b']] : [])],
      'a What moved tile': ['#view-insights .moved', [[':scope > .mv-l', 'b'], [':scope > .mv-v', 'b'], [':scope > .mv-d', 'b']]] },
  };
  for (const [kind, [rowSel, blocks]] of Object.entries(EDGES[tab] || {})) {
    const xs = [];
    for (const row of document.querySelectorAll(rowSel)) {
      if (!vis(row)) continue;
      const left = row.getBoundingClientRect().left + row.clientLeft;     // from inside its border
      for (const [sel, how] of blocks) for (const el of row.querySelectorAll(sel)) {
        if (!vis(el)) continue;
        const x = how === 'b' ? el.getBoundingClientRect().left : (firstChar(el, how === 'ti' ? el.querySelector(':scope > svg') : null) || {}).left;
        if (typeof x === 'number') xs.push([sel.replace(':scope > ', '').replace(/^\.rows > \.w > /, ''), Math.round((x - left) * 10) / 10]);
      }
    }
    if (xs.length) out.edges[kind] = xs;
  }
  return out;
}

async function check() {
  const pw = await loadPlaywright();
  const chromium = pw.chromium || pw.default?.chromium;
  mkdirSync(out, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const problems = [], passed = [], skipped = new Set();
  const expect = (ok, what) => { (ok ? passed : problems).push(what); return ok; };
  let browser;
  try { browser = await chromium.launch(); }
  catch (e) { console.log('Chromium did not start: ' + e.message.split('\n')[0] + '\nTry: npx playwright install chromium'); process.exit(2); }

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
  const median = xs => { const v = xs.filter(x => x > 0).sort((a, b) => a - b); if (v.length < 3) return 0; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const lvl = (val, usual, budget) => !(val > 0) ? null : budget > 0 ? (val / budget > 1 ? 'very' : val / budget >= 0.8 ? 'high' : null) : !usual ? null : val / usual > 2 ? 'very' : val / usual > 1.3 ? 'high' : null;
  const num = x => (typeof x === 'number' && isFinite(x) ? x : null), at0 = v => { const t = Date.parse(v || ''); return isNaN(t) ? null : t; };
  const roundLevels = (() => {
    const P = COSTS.map(r => (at0(r.started) && at0(r.published) ? (at0(r.published) - at0(r.started)) / 60000 : 0));
    const T = COSTS.map(r => num(r.tokens) || 0), W = COSTS.map(r => (num(r.usageEnd) !== null && num(r.usageStart) !== null ? Math.max(0, r.usageEnd - r.usageStart) : 0)), U = COSTS.map(r => num(r.usd) || 0);
    const live = COSTS.some(r => at0(r.started) && !at0(r.published) && r.current && !r.answered);     // its time so far keeps growing: not counted
    let n = 0;
    COSTS.forEach((r, i) => { n += [lvl(P[i], median(P), B.roundHours && B.roundHours * 60), lvl(T[i], median(T), B.roundTokens), lvl(W[i], median(W), B.roundPoints), lvl(U[i], median(U), B.roundUsd)].filter(Boolean).length; });
    return live ? null : n;
  })();
  // What moved, worked out here the same way: the newest round's measures against the usual (the median of three or
  // more), within 15% not moved, a figure still running counted only once above usual, the three that moved most. Time
  // waiting on the reviewer is never among them: it's theirs to spend.
  const movedExpect = (() => {
    const R = COSTS.filter(r => r && typeof r === 'object').slice().reverse(), now = Date.now();
    if (!R.length) return null;
    const prep = r => { const s0 = at0(r.started), p1 = at0(r.published); return s0 && p1 ? (p1 - s0) / 60000 : s0 && r.current && !p1 ? (now - s0) / 60000 : 0; };
    const pts = r => (num(r.usageEnd) !== null && num(r.usageStart) !== null ? Math.max(0, r.usageEnd - r.usageStart) : 0);
    const mins = m => { m = Math.max(0, m); if (m > 0 && m < 1) return Math.round(m * 60) + 's'; m = Math.round(m); if (m < 60) return m + 'm'; const d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), r = m % 60; return d ? d + 'd' + (h ? '\u00a0' + h + 'h' : '') : h + 'h' + (r ? '\u00a0' + r + 'm' : ''); };
    const toks = t => (t >= 999500 ? (t / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : t >= 1e3 ? Math.round(t / 1e3) + 'k' : String(Math.round(t)));
    const M = [['Time to prepare', prep, r => !!at0(r.published), mins], ['Agent tokens', r => num(r.tokens) || 0, r => !r.current, toks],
      ['Weekly limit used', pts, r => num(r.usageEnd) !== null, v => Math.round(v * 10) / 10 + '%'], ['Money', r => num(r.usd) || 0, r => !r.current, v => '$' + v.toFixed(2)]];
    const n = R.filter(r => M.some(([, f]) => f(r) > 0)).length, top = [];
    if (n >= 3) for (const [name, f, done, fmt] of M) {
      const vals = R.map(f), v = vals[0], usual = median(vals);
      if (!(v > 0) || !usual) continue;
      const k = v / usual;
      if (Math.abs(Math.log(k)) < Math.log(1.15) || (k < 1 && !done(R[0]))) continue;
      top.push({ name, k, value: fmt(v) + (done(R[0]) ? '' : ' so far'), usual: 'usual ' + fmt(usual) });
    }
    top.sort((p, q) => Math.abs(Math.log(q.k)) - Math.abs(Math.log(p.k)));
    return { n, rows: top.slice(0, 3).map(x => ({ name: x.name, m: x.k > 1 ? 'worse' : 'better', value: x.value, usual: x.usual })) };
  })();
  const activeWork = WORK.filter(x => x.status !== 'done'), doneWork = WORK.filter(x => x.status === 'done');
  const oldDone = doneWork.filter(x => at0(x.updated) && Date.now() - at0(x.updated) > DAY);
  const workLevels = list => { const T = WORK.map(x => num(x.tokens) || 0), M = WORK.map(x => num(x.minutes) || 0);
    return list.reduce((n, x) => n + [lvl(num(x.tokens) || 0, median(T), B.workTokens), lvl(num(x.minutes) || 0, median(M), B.workMinutes)].filter(Boolean).length, 0); };
  const sideways = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  const visibleCards = p => p.locator('#view-review > .dec[id^="item-"]:visible').count();
  const brokenImages = p => p.evaluate(async () => { const imgs = [...document.images]; imgs.forEach(i => { i.loading = 'eager'; }); await new Promise(r => setTimeout(r, 1200)); return imgs.filter(i => i.complete && i.naturalWidth === 0).map(i => i.getAttribute('src')); });
  const log = p => p.evaluate(() => window.__log);
  const lastWrite = async (p, c, id) => (await log(p)).writes.filter(x => x.c === c && x.id === id).pop();
  const sel = c => `#item-${c.key}`;
  const noteBox = c => `${sel(c)} > .dec-body > .note`, noteTa = c => `${noteBox(c)} textarea`;
  const tileSel = (c, o) => `.tile[data-item="${c.key}"][data-opt="${o.id}"]`;
  const bytes = t => Buffer.byteLength(t, 'utf8');
  const folded = (p, c) => p.locator(`${sel(c)}[data-folded]`).count().then(n => n === 1);
  // An answered card folds to one row; tapping the row opens it again.
  const openCard = async (p, c) => { const row = p.locator(`${sel(c)} > .fold button`); if (await row.isVisible().catch(() => false)) { await row.click(); await p.waitForTimeout(60); } };
  const fillNote = async (p, c, text) => { await openCard(p, c); await p.fill(noteTa(c), text); };
  const sendCount = async p => { const m = /(\d+) answers? (ready|saved)/.exec(await p.locator('#sendbar p').textContent()); return m ? +m[1] : 0; };

  // The page's scales (0.5.1): type sizes and corner radii; every row's words on the 24 px gutter (a tile's on its 16).
  const SCALE = ['13px', '14px', '15px', '16px', '18px', '28px', '30px'], RADII = ['0px', '6px', '8px', '12px', '16px', '999px', '50%'], GUTTER = 24, TILE = 16;
  const layout = async (p, at, tab, phone, only) => {
    const m = await p.evaluate(measure, { tab, scale: SCALE, radii: RADII, phone });
    const uniq = a => [...new Set(a)];
    expect(!m.split.length && !m.spaced.length, at(`${tab}: every value keeps its unit and its pair on one line, written 2h 15m, 182k, 46%` + (m.split.length || m.spaced.length ? ': split ' + uniq(m.split).slice(0, 5).join(' | ') + '; spaced ' + uniq(m.spaced).slice(0, 4).join(' | ') : '')));
    if (only === 'units') return;
    expect(m.icons.n > 0 && !m.icons.bad.length, at(`${tab}: every leading icon sits centred on the first line of its words, within 0.5 px (${m.icons.n} icons)` + (m.icons.bad.length ? ': ' + uniq(m.icons.bad.map(x => x.where + ' ' + x.d)).slice(0, 6).join(', ') : '')));
    const badCols = m.numbers.filter(c => c.spread > 0.5 || !c.tabular || c.chip || c.space);
    if (m.numbers.length) expect(!badCols.length, at(`${tab}: each column of numbers ends on one right edge, in tabular figures, with no chip (${m.numbers.map(c => c.where + ' ' + c.n).join(', ')})` + (badCols.length ? ': ' + badCols.map(c => c.where + ' spread ' + c.spread + (c.tabular ? '' : ', not tabular') + (c.chip ? ', on a chip' : '') + (c.space ? ', a space before %' : '')).join('; ') : '')));
    expect(!Object.keys(m.sizes).length, at(`${tab}: type comes only from the scale (${SCALE.join(' ')})` + (Object.keys(m.sizes).length ? ': ' + Object.entries(m.sizes).slice(0, 6).map(([k, v]) => k + ' ' + v).join(', ') : '')));
    expect(!Object.keys(m.radii).length, at(`${tab}: corners come only from the scale (6, 8, 12, 16; 999 and 50% for dots)` + (Object.keys(m.radii).length ? ': ' + Object.entries(m.radii).slice(0, 6).map(([k, v]) => k + ' ' + v).join(', ') : '')));
    for (const [kind, xs] of Object.entries(m.edges)) {
      const want = kind === 'a What moved tile' ? TILE : GUTTER, off = xs.filter(([, x]) => Math.abs(x - want) > 0.5);
      expect(!off.length, at(`${tab}: ${kind} starts its words on one edge, ${want} px in (${xs.length} measured)` + (off.length ? ': ' + uniq(off.map(([w, x]) => w + ' at ' + x)).slice(0, 6).join(', ') : '')));
    }
  };
  const PASSES = [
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
  // Every db and comment call goes through the page's store and its line to Claude: nothing else in the page meets the
  // runtime's own shapes, so another host could stand in for them.
  {
    const js = (html.match(/<script>\n?([\s\S]*?)<\/script>\s*<\/body>/) || [])[1] || '';
    const a = js.indexOf('const store = (() =>'), b = js.indexOf('const device = (() =>');
    const rest = a > 0 && b > a ? js.slice(0, a) + js.slice(b) : '';
    const leaks = rest ? [...rest.matchAll(/\.(collection|where|onSnapshot|doc|sendToClaude|anchorFor|canSendToClaude)\(|use\('(db|comments)'\)/g)].map(m => m[1] || m[2]) : ['no store found'];
    expect(!leaks.length, 'every db and comment call goes through the page’s store' + (leaks.length ? ' (outside it: ' + [...new Set(leaks)].join(', ') + ')' : ''));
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
  // Every film, poster and still the page names must come back from the server, as it will from the artifact.
  for (const c of cards) for (const o of c.options) for (const src of [o.src, o.poster].filter(Boolean)) {
    const res = await fetch(base + '/' + src).catch(() => null);
    expect(res && res.status === 200, `${src} is served`);
  }
  for (const [name, viewport, colorScheme, which] of PASSES) {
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
      // 1. Both save at the same moment: A reads, B reads and saves, then A's save lands over B's. B finds a moment
      // later that its save was replaced, and joins the two again; then both tabs show both.
      await p.evaluate(() => { window.__holdWrites = true; });
      await addLine(p, 'from A'); await p.waitForTimeout(900);                 // A has read the card; its save is on its way
      await addLine(B, 'from B'); await B.waitForTimeout(900);                 // B reads, joins nothing new, saves
      const before = (await rec()).note;
      await p.evaluate(() => window.__releaseWrites()); await p.waitForTimeout(150);
      const over = (await rec()).note;                                         // A's save replaced B's
      await p.waitForTimeout(3200);
      const r1 = await rec(), toastB = await B.locator('#toast').textContent();
      for (const x of [p, B]) await x.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));      // coming back to each tab
      await p.waitForTimeout(500);
      expect(once(before, 'from B') && !once(over, 'from B') && once(r1.note, 'from A') && once(r1.note, 'from B') && await p.inputValue(ta) === r1.note && await B.inputValue(ta) === r1.note && /kept with them/.test(toastB),
        at('two tabs saving at the same moment: the replaced save is found and joined again, each line once, in both tabs (' + JSON.stringify(r1.note) + ')'));
      // 2. B sends while an edit A made before that lands: B's send didn't carry it, so it stays ready to send.
      await p.evaluate(() => { window.__holdWrites = true; });
      await addLine(p, 'A: slower please'); await p.waitForTimeout(900);
      await B.evaluate(() => { window.__slowSend = true; });
      await B.locator('#send:not([disabled])').click({ timeout: 3000 }); await B.waitForTimeout(200);
      await p.evaluate(() => window.__releaseWrites());
      await B.waitForTimeout(1600);
      const posted = (await log(B)).sent.pop() || '', r2 = await rec(), barB = await B.locator('#sendbar p').textContent();
      expect(posted && !posted.includes('A: slower please') && once(r2.note, 'A: slower please') && r2.updatedAt > r2.sentAt && /^1 answer ready\./.test(barB),
        at('an edit from another tab that lands while Send is posting stays ready to send (' + barB + ')'));
      // 3. Leaving right after typing: what's waiting is written at once, without reading first (here no read would ever
      // come back), and the other tab shows it when the reviewer comes back to it.
      await addLine(p, 'leaving now');
      await p.evaluate(() => { window.__hangReads = true; dispatchEvent(new Event('pagehide')); });
      await p.waitForTimeout(300);
      const r3 = await rec();
      await B.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await B.waitForTimeout(600);
      expect(once(r3.note, 'leaving now') && once(r3.note, 'from A') && once(r3.note, 'from B') && once(await B.inputValue(ta), 'leaving now'),
        at('leaving right after typing saves the last words at once, and the other tab gets them (' + JSON.stringify(r3.note) + ')'));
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
        const joined = await p.inputValue(box);
        await p.waitForTimeout(8000);                // the retries at 3 and 6 s; the second succeeds
        const w = await lastWrite(p, 'answers', noteCardForSeed.key);
        expect(reads === 1 && joined === 'Saved on an earlier visit\nnew words' && w && w.data.note === joined && w.data.rawNote === 'um saved on an earlier visit\nnew words',
          at('after a failed load, a card reads its saved answer once before saving, joins it, and the retry adds nothing twice (' + reads + ' read, ' + JSON.stringify(w && w.data.note) + ')'));
        expect((await log(p)).queries.filter(x => x.c === 'answers').length >= 3, at('a failed load is read again'));
      } else skipped.add('saved note for the failed-load pass');
      const withCode = cards.find(c => (c.code || []).length);
      const kept = await p.evaluate(() => ({ old: localStorage.getItem('supersteward.details'), review: localStorage.getItem('supersteward.details.review'), work: localStorage.getItem('supersteward.details.work') }));
      expect(kept.old === null && kept.review === 'open' && kept.work === 'open' && (!withCode || await p.locator(`${sel(withCode)} details.more`).evaluate(d => d.open)),
        at('the one Details setting kept by the first build becomes where Review and Work each start (' + JSON.stringify(kept) + ')'));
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
        const joined = await p.inputValue(box);
        await p.keyboard.type('?'); await p.waitForTimeout(1200);
        const w = await lastWrite(p, 'answers', noteCardForSeed.key);
        expect(joined === 'Saved on an earlier visit\nnew words!' && w && w.data.note === 'Saved on an earlier visit\nnew words!?',
          at('a late answer joins the field being typed in, and the next key keeps both (' + JSON.stringify(w && w.data.note) + ')'));
        expect(w && w.data.rawNote === 'um saved on an earlier visit\nnew words!' && w.data.tidied === 'Saved on an earlier visit\nnew words!',
          at('joining keeps the reviewer’s words behind the saved, improved note (' + JSON.stringify(w && w.data.rawNote) + ')'));
        if (shortCardForSeed) {
          const ws = await lastWrite(p, 'answers', shortCardForSeed.key);
          expect(ws && ws.data.note === 'ok\nlooks good now', at('a short saved note joins too, even when its words appear in the new one'));
        }
        if (openOpt) expect(await p.locator(`${tileSel(optCard, openOpt)} .tile-note`).isVisible(), at('a note opened before the answers arrived stays open: cards update in place'));
      } else skipped.add('saved note for the late pass');
      await ctx.close();
      continue;
    }
    if (which === 'slow') {
      // Saved answers arrive late: nothing can be typed or picked until they do, then they're all there.
      await p.waitForTimeout(600);
      const early = await p.evaluate(() => ({ ro: [...document.querySelectorAll('#view-review .dec-body > .note textarea')].every(t => t.readOnly), off: [...document.querySelectorAll('#view-review [data-act="pick"], #view-review [data-act="choose"], #view-review [data-act="verdict"]')].every(b => b.disabled), n: document.querySelectorAll('#view-review .dec-body > .note textarea').length, ph: document.querySelector('#view-review .dec-body > .note textarea')?.placeholder }));
      expect(early.ro && early.off, at('before the saved answers arrive, notes are read-only and picks wait' + (early.ro && early.off ? '' : ' (' + JSON.stringify(early) + ')')));
      // The reviewer is down the page (as after a reload that keeps its place) when they arrive: the answered card on
      // screen stays open; nothing folds under their eyes.
      const down = await p.evaluate(() => { scrollTo(0, document.documentElement.scrollHeight); return scrollY > 0; }); await p.waitForTimeout(200);
      await p.evaluate(() => window.__releaseLoad()); await p.waitForTimeout(600);
      const after = await p.evaluate(() => [...document.querySelectorAll('#view-review .dec-body > .note textarea')].every(t => !t.readOnly));
      expect(after && (!noteCardForSeed || await p.inputValue(noteTa(noteCardForSeed)) === 'Saved on an earlier visit'), at('once they arrive, everything opens with the saved note in place'));
      if (noteCardForSeed && down) expect(!(await folded(p, noteCardForSeed)), at('down the page when the answers arrive, the answered card on screen stays open'));
      else skipped.add('page long enough to scroll before the answers arrive');
      await p.screenshot({ path: join(out, name + '.png') });
      await ctx.close();
      continue;
    }
    await p.waitForTimeout(700);
    expect(await p.evaluate(() => document.compatMode) === 'CSS1Compat', at('the page renders in standards mode'));
    expect(/need|Review complete|No decisions waiting/.test(await p.locator('#summary li').first().textContent().catch(() => '')), at('the top says what needs you, at a glance'));

    // ----- Review: every card in place, nothing sideways, targets and text big enough, the theme's contrast -----
    expect(await visibleCards(p) === cards.length, at(`${cards.length} cards to review`));
    expect(!(await sideways(p)), at('no sideways scroll on Review'));
    expect(await p.evaluate(() => { const t = document.querySelector('.tabs'); return t.scrollWidth <= t.clientWidth + 1; }), at('the tabs fit'));
    for (const c of cards) {
      const tiles = await p.locator(`${sel(c)} .tile`).count(), chs = await p.locator(`${sel(c)} [data-act="choose"]`).count(), picks = await p.locator(`${sel(c)} [data-act="pick"]`).count();
      const ok = tiles === c.options.length && chs === c.choices.length && (c.mode === 'none' || c.choices.length ? picks === 0 : picks === c.options.length);
      expect(ok, at(`card ${c.id}: ${c.options.length} options, ${c.choices.length} choices, ${c.mode === 'none' ? 'nothing to pick' : 'pickable'}`));
      if (c.pick && c.why) expect(await p.locator(`${sel(c)} .claude`).count() === 1, at(`card ${c.id} shows Claude’s pick and why`));
      expect(await p.locator(`${sel(c)} [data-act="verdict"]`).count() === (pickable(c) ? 2 : 0), at(`card ${c.id}: ${pickable(c) ? 'None of these and Decide later on a card with something to pick' : 'no None of these on a card with nothing to pick'}`));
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
        const order = await p.locator(`${sel(c)} > .dec-body`).evaluate(b => { const kids = [...b.children], i = cls => kids.findIndex(k => k.classList.contains(cls)); return { picks: Math.max(i('opts'), i('choices')), claude: Math.max(i('claude'), i('claude-meta')), verdicts: i('verdicts'), note: i('note') }; });
        expect(order.verdicts > order.picks && order.verdicts > order.claude && order.note === order.verdicts + 1, at(`card ${c.id}: None of these and Decide later sit under Claude’s pick, right before the note`));
      }
      // How easy it is to change later and what the pick rests on: one line under Claude's pick, each an icon and its words.
      const grey = [{ easy: 'Easy to change later', hard: 'Hard to undo' }[c.reversible], c.evidence && plainMd(c.evidence)].filter(Boolean).join(' · ');
      const shownGrey = await p.locator(`${sel(c)} .claude-meta`).count() ? await p.locator(`${sel(c)} .claude-meta`).evaluate(m => { const items = [...m.querySelectorAll(':scope > .meta-i')]; return items.every(i => i.querySelector(':scope > svg.i[aria-hidden="true"]')) && items.length === m.children.length ? items.map(i => i.textContent.trim()).join(' · ') : '(an item without its icon)'; }) : '';
      expect(grey ? shownGrey === grey && !/%|\d+\s*\/\s*10/.test(shownGrey) : !shownGrey, at(`card ${c.id}: ${grey ? 'one grey line under Claude’s pick, each part an icon and its words: “' + grey + '”' : 'no grey line without reversible or evidence'}`));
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
    // Cards answered on an earlier visit start folded to one row, with their answer; the others stay whole.
    if (signedIn && SEEDED.length) {
      const rows = await Promise.all(SEEDED.map(async c => ({ c, folded: await folded(p, c), text: await p.locator(`${sel(c)} .fold-a`).textContent(), btn: await p.locator(`${sel(c)} > .fold button`).evaluate(b => b.getAttribute('aria-expanded') === 'false' && !!document.getElementById(b.getAttribute('aria-controls'))) })));
      const wantText = c => (c === noteCardForSeed ? '“Saved on an earlier visit”' : '“ok”');
      expect(rows.every(r => r.folded && r.text === wantText(r.c) && r.btn), at('cards answered before start folded to one row with their answer (' + rows.map(r => r.c.id + ': ' + JSON.stringify(r.text)).join(', ') + ')'));
      expect(await p.locator('#view-review > .dec[data-folded]').count() === SEEDED.length, at('unanswered cards stay whole'));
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
        ['--merged', '--page', 4.5], ['--merged', '--merged-tint', 4.5], ['--accent-ink', '--sel-tint', 4.5], ['--ink-2', '--fill-2', 4.5], ['--ink-2', '--fill', 4.5], ['--ink', '--code-bg', 7],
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
    expect(icons.n >= 3 + cards.length && !icons.missing.length && !icons.loud && !icons.alone.length && icons.tabs === 3,
      at(`one icon family: ${icons.n} icons and glyphs, all from the page's symbols, hidden from screen readers and beside words, one on each tab` + (icons.missing.length || icons.loud || icons.alone.length ? ' (missing ' + icons.missing.join(' ') + '; not hidden ' + icons.loud + '; alone ' + icons.alone.join(' ') + ')' : '')));
    // A state has one glyph wherever it shows, and each state its own colour.
    const glyphs = await p.evaluate(() => {
      const shapes = {}, colours = {};
      for (const g of document.querySelectorAll('svg.g[data-s]')) { (shapes[g.dataset.s] ||= new Set()).add(g.querySelector('use').getAttribute('href')); if (g.getClientRects().length) colours[g.dataset.s] = getComputedStyle(g).color; }
      const probe = document.createElement('i'); document.body.appendChild(probe);
      const rgb = v => { probe.style.color = 'var(' + v + ')'; return getComputedStyle(probe).color; };
      const want = { waiting: rgb('--warn-mark'), stuck: rgb('--bad-mark'), working: rgb('--info-mark'), answered: rgb('--info-mark'), sent: rgb('--merged-mark'), settled: rgb('--good-mark'), done: rgb('--good-mark'), open: rgb('--neutral-mark'), later: rgb('--neutral-mark'), none: rgb('--neutral-mark'), 'none-on': rgb('--ink'), 'later-on': rgb('--ink') };
      probe.remove();
      return { mixed: Object.entries(shapes).filter(([, v]) => v.size !== 1).map(([k]) => k), off: Object.entries(colours).filter(([k, c]) => want[k] && want[k] !== c).map(([k]) => k), seen: Object.keys(colours) };
    });
    expect(!glyphs.mixed.length && !glyphs.off.length && glyphs.seen.length > 0, at('each state has one glyph wherever it shows, in its own colour (' + glyphs.seen.join(', ') + ')' + (glyphs.mixed.length || glyphs.off.length ? ': mixed ' + glyphs.mixed.join(' ') + '; off colour ' + glyphs.off.join(' ') : '')));
    // At a glance: what needs you, what is stuck and what is in progress, each with its state's glyph and colour.
    const glance = await p.evaluate(() => [...document.querySelectorAll('#summary li')].map(li => (li.querySelector('svg.g')?.dataset.s || li.querySelector('svg.i use')?.getAttribute('href') || '') + '|' + (li.dataset.tone || '') + '|' + li.textContent.trim()));
    const wantStuck = WORK.filter(x => x.status === 'stuck').length, wantMoving = WORK.filter(x => x.status === 'working' || x.status === 'review').length;
    expect(/^(waiting\|warn\|\d+ decisions? needs? you|done\|good\|(Review complete|No decisions waiting))/.test(glance[0] || '') && (!wantStuck || glance.some(g => g.startsWith('stuck|bad|' + wantStuck + ' stuck'))) && (!wantMoving || glance.some(g => g.startsWith('working|info|' + wantMoving + ' in progress'))),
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
      const got = await p.locator(`${sel(c)} .dec-body > .line`).evaluate(el => ({ bold: [...el.querySelectorAll('strong')].map(b => b.textContent), items: el.querySelectorAll('li').length, tags: [...el.querySelectorAll('*')].map(x => x.tagName.toLowerCase()).filter(t => !['p', 'br', 'strong', 'em', 'code', 'a', 'ul', 'ol', 'li', 'blockquote'].includes(t)) })).catch(() => null);
      expect(!!got && bold.every(b => got.bold.includes(b)) && got.items === items && !got.tags.length, at(`card ${c.id}: its line is Claude’s Markdown (${got ? got.bold.length + ' bold, ' + got.items + ' list items' : 'missing'})`));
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
    if (oneCard) {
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
      // None of these: quiet, not a filled button; it stands in for the pick, saves, and Undo brings the pick back.
      const none = p.locator(`${sel(oneCard)} [data-act="verdict"][data-v="none"]`);
      expect(await none.evaluate(b => getComputedStyle(b).backgroundColor === 'rgba(0, 0, 0, 0)' && !b.classList.contains('primary')), at('None of these is a quiet text action, not a filled button'));
      await none.click();
      expect(await none.getAttribute('aria-pressed') === 'true' && await p.locator(`${sel(oneCard)} .tile[data-picked]`).count() === 0 && await p.locator('#toast .toast-act').isVisible(),
        at('None of these takes the place of the pick, and the toast offers Undo'));
      // Pressed shows in a shape, not a fill alone: its glyph fills (a disc with the slash cut out); Decide later's stays.
      const vg = async () => (await p.locator(`${sel(oneCard)} [data-act="verdict"] svg.g`).evaluateAll(gs => gs.map(g => g.dataset.s + ':' + g.querySelector('use').getAttribute('href')))).join(' ');
      expect(await vg() === 'none-on:#g-none-on later:#g-later', at('a pressed None of these fills its glyph; Decide later keeps its own (' + await vg() + ')'));
      if (signedIn) {
        await p.waitForTimeout(1100);
        const wn = await lastWrite(p, 'answers', oneCard.key);
        expect(wn && wn.data.verdict === 'none' && !wn.data.picks.length, at('None of these saves in the answer record'));
        await p.click('#toast .toast-act'); await p.waitForTimeout(1100);
        const wu = await lastWrite(p, 'answers', oneCard.key);
        expect(wu && !wu.data.verdict && wu.data.picks.join() === o2.id && await p.locator(`${sel(oneCard)} .tile[data-picked]`).count() === 1 && await vg() === 'none:#g-none later:#g-later', at('Undo brings the pick back, empties the glyph again, and saves it'));
        // Turned off again (pressed a second time), None of these or Decide later gives back the pick it cleared, also
        // after switching from one to the other.
        const later = p.locator(`${sel(oneCard)} [data-act="verdict"][data-v="later"]`);
        const picked = () => p.locator(`${sel(oneCard)} .tile[data-picked]`).evaluateAll(ts => ts.map(t => t.dataset.opt).join());
        await none.click(); await none.click(); const back1 = await picked();
        await later.click(); await none.click(); const mid = await picked(); await none.click(); const back2 = await picked();
        await p.waitForTimeout(1100);
        const wb = await lastWrite(p, 'answers', oneCard.key);
        expect(back1 === o2.id && mid === '' && back2 === o2.id && wb && !wb.data.verdict && wb.data.picks.join() === o2.id,
          at('pressing None of these or Decide later again gives back the pick it cleared, and saves it (' + [back1, mid, back2].join(' / ') + ')'));
      }
    } else skipped.add('one-pick card');
    if (manyCard) {
      const [o1, o2] = manyCard.options;
      await openCard(p, manyCard);
      await p.click(`${tileSel(manyCard, o1)} [data-act="pick"]`); await p.click(`${tileSel(manyCard, o2)} [data-act="pick"]`);
      expect(await p.locator(`${sel(manyCard)} .tile[data-picked]`).count() === 2, at('a "many" card keeps every pick'));
      const boxes = await p.locator(`${sel(manyCard)} [data-act="pick"] svg.g`).evaluateAll(gs => gs.map(g => g.dataset.s).join());
      expect(boxes.split(',').filter(x => x === 'box-on').length === 2 && boxes.split(',').every(x => x === 'box-on' || x === 'box'), at('a "many" card’s picks are boxes, filled with a check once picked (' + boxes + ')'));
    } else skipped.add('many-pick card');
    if (choiceCard) {
      const ch = choiceCard.choices[1] || choiceCard.choices[0];
      await openCard(p, choiceCard);
      await p.click(`${sel(choiceCard)} [data-act="choose"][data-choice="${ch.id}"]`);
      expect(await p.locator(`${sel(choiceCard)} [data-act="choose"][aria-checked="true"]`).count() === 1, at('a choice lights up when picked'));
      await p.click(`${sel(choiceCard)} [data-act="choose"][data-choice="${ch.id}"]`);
      const cleared = await p.locator(`${sel(choiceCard)} [data-act="choose"][aria-checked="true"]`).count() === 0;
      await p.click(`${sel(choiceCard)} [data-act="choose"][data-choice="${ch.id}"]`);
      expect(cleared && await p.locator(`${sel(choiceCard)} [data-act="choose"][aria-checked="true"]`).count() === 1, at('tapping the chosen choice again clears it'));
    } else skipped.add('card with choices');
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
      await p.click(r2); await p.waitForTimeout(100);
      expect(n3 === 'false,true,false' && await states() === 'false,false,false', at('Undo after a later pick leaves the pick alone (' + n3 + ')'));
    }

    // ----- Improve, dictation, None of these and Decide later, then Send to Claude -----
    const raw = 'i like the second one but the timing feels slow can it be quicker';
    const said = 'make the card land a little softer please';
    const misheard = 'the dark one looks to grey', fixed = 'the dark one looks too grey';
    if (full) {
      await fillNote(p, tidyCard, raw);
      const tidyBtn = p.locator(`${noteBox(tidyCard)} [data-act="tidy"]`);
      await tidyBtn.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
      if (expect(await tidyBtn.isVisible(), at('Improve shows once there is a note'))) {
        await tidyBtn.click();
        const useBtn = p.locator(`${noteBox(tidyCard)} [data-act="tidy-use"]:not([disabled])`);
        await useBtn.waitFor({ timeout: 4000 }).catch(() => {});
        expect((await p.locator(`${noteBox(tidyCard)} .tidy-text`).textContent()) === 'Tidied: ' + raw, at('the rewrite shows under the field'));
        await useBtn.click();
        expect(await p.inputValue(noteTa(tidyCard)) === 'Tidied: ' + raw, at('Use this puts the rewrite in the field'));
        await p.waitForTimeout(1100);
        const w = await lastWrite(p, 'answers', tidyCard.key);
        expect(w && w.data.note === 'Tidied: ' + raw && w.data.rawNote === raw, at('the improved note and the words before it save together'));
        expect(((await log(p)).samples[0] || '').includes('Invent nothing'), at('Improve sends the fixed instruction with the note'));
      }
      // Improve twice, with words added in between: the reviewer's first words stay, and the added words join them.
      let rawNow = raw;
      if (expect(await tidyBtn.isVisible(), at('Improve shows again on the improved note'))) {
        await p.fill(noteTa(tidyCard), 'Tidied: ' + raw + ' and a touch slower');
        await p.click(`${noteBox(tidyCard)} [data-act="tidy"]`);
        await p.locator(`${noteBox(tidyCard)} [data-act="tidy-use"]:not([disabled])`).click({ timeout: 4000 });
        await p.waitForTimeout(1100);
        const w2 = await lastWrite(p, 'answers', tidyCard.key);
        expect(w2 && w2.data.rawNote === raw + ' and a touch slower' && w2.data.note.startsWith('Tidied: Tidied: '), at('a second rewrite keeps the first words, with the words added after the first one'));
        rawNow = raw + ' and a touch slower';
        // Replaced by typing, then undone: the words behind the note come back with it.
        const ta = noteTa(tidyCard), tidiedNow = await p.inputValue(ta);
        await p.click(ta); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('something else entirely');
        await p.keyboard.press('ControlOrMeta+z'); await p.waitForTimeout(100);
        if (await p.inputValue(ta) !== tidiedNow) await p.fill(ta, tidiedNow);      // where the browser's own undo differs, put the words back by hand
        await p.waitForTimeout(1100);
        const wu = await lastWrite(p, 'answers', tidyCard.key);
        expect(wu && wu.data.rawNote === rawNow && wu.data.note === tidiedNow, at('an undo brings an improved note back with the words behind it'));
        // A rewrite trimmed to a few of its own words and improved again keeps the first words.
        await p.fill(ta, tidiedNow.split(' ').slice(0, 4).join(' '));
        await p.click(`${noteBox(tidyCard)} [data-act="tidy"]`);
        await p.locator(`${noteBox(tidyCard)} [data-act="tidy-use"]:not([disabled])`).click({ timeout: 4000 });
        await p.waitForTimeout(1100);
        const wt = await lastWrite(p, 'answers', tidyCard.key);
        expect(wt && wt.data.rawNote === rawNow, at('a trimmed rewrite, improved again, keeps the reviewer’s first words'));
        await p.fill(ta, 'Tidied: ' + raw); await p.waitForTimeout(900);
      }
      // Dictation into a card's note, then improved: the transcript is kept as said.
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
        await p.waitForTimeout(1100);
        const wd = await lastWrite(p, 'answers', dictCard.key);
        expect(wd && wd.data.note === 'Tidied: ' + said && wd.data.rawNote === said && JSON.stringify(wd.data.spokenNote) === JSON.stringify([said]), at('a dictated note keeps its transcript (spokenNote) beside the improved note'));
        // Dictation into an option's note, corrected by typing: the transcript stays beside the corrected note.
        if (optCard) {
          const o = optCard.options[0], ts = tileSel(optCard, o);
          await openCard(p, optCard);
          await p.click(`${ts} [data-act="note-toggle"]`);
          await p.click(`${ts} .note [data-act="mic"]`); await p.waitForTimeout(80);
          await p.evaluate(t => window.__say(t), misheard); await p.waitForTimeout(80);
          await p.click(`${ts} .note [data-act="mic"]`); await p.waitForTimeout(80);
          await p.fill(`${ts} .note textarea`, fixed); await p.waitForTimeout(1100);
          const wo = await lastWrite(p, 'answers', optCard.key);
          expect(wo && wo.data.notes?.[o.id] === fixed && JSON.stringify(wo.data.spokenNotes?.[o.id]) === JSON.stringify([misheard]), at('an option note keeps its transcript (spokenNotes) after a typed correction'));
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
          await p.click(`${sel(spare)} [data-act="verdict"][data-v="none"]`); await p.waitForTimeout(1100);
          const ws = await lastWrite(p, 'answers', spare.key);
          expect(ws && ws.data.verdict === 'none', at('None of these on a card with choices saves'));
        }
      } else skipped.add('spare card for a stale rewrite');
      // Decide later on its own isn't an answer for Send's count; it goes along with the next answers sent.
      let laterCard = null;
      if (textCard) {
        laterCard = textCard;
        const before = await sendCount(p);
        await openCard(p, textCard);
        await p.click(`${sel(textCard)} [data-act="verdict"][data-v="later"]`); await p.waitForTimeout(1100);
        const wl = await lastWrite(p, 'answers', textCard.key);
        expect(wl && wl.data.verdict === 'later' && await sendCount(p) === before, at('Decide later saves, and isn’t counted as an answer to send (' + before + ' before and after)'));
      }
      await p.locator('#send:not([disabled])').click({ timeout: 3000 });
      await p.waitForTimeout(500);
      const L = await log(p), sent = L.sent[0] || '';
      expect(L.sent.length === 1 && bytes(sent) <= 4096, at('Send to Claude posts one comment under 4 KiB'));
      expect(sent.includes('[' + DATA.round.id + ']') && sent.includes('“Tidied: ' + raw + '”') && sent.includes('in your words: “' + rawNow + '”'), at('the message has the improved note and the reviewer’s own words'));
      if (dictCard) expect(sent.includes('in your words: “' + said + '”') && !sent.includes('dictated: “' + said), at('a dictated, improved note sends the transcript once, as their words'));
      if (optCard) expect(sent.includes('“' + fixed + '”') && sent.includes('dictated: “' + misheard + '”'), at('a corrected transcript is sent beside the correction'));
      if (oneCard) expect(sent.includes('[' + oneCard.id + ']\n  Picked: “' + oneCard.options[1].label + '”'), at('the message names the pick by its label'));
      if (spare && pickable(spare)) expect(sent.includes('[' + spare.id + ']\n  None of these'), at('the message says None of these'));
      if (laterCard) expect(sent.includes('[' + laterCard.id + ']\n  Decide later'), at('a card left for later goes along as Decide later'));
      expect(await p.locator('#send').isDisabled() && /has been sent/.test(await p.locator('#sendbar p').textContent()), at('after sending, the bar says everything was sent'));
      // Long answers: split into parts of at most 4 KiB, the first sent to Claude, the rest as replies in its thread.
      // Enough words across the cards (or inside the one card) to need more than one comment; a C1 control in them.
      const longCards = cards.slice(0, 3), words = Math.ceil(520 / longCards.length);
      const long = i => `Long note ${i}:\u0085 ` + Array.from({ length: words }, (_, k) => `word${i}x${k}`).join(' ') + ` END${i}`;
      for (const [i, c] of longCards.entries()) await fillNote(p, c, long(i));
      await p.waitForTimeout(1100);
      await p.locator('#send:not([disabled])').click({ timeout: 3000 });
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
        await p.locator('#send:not([disabled])').click({ timeout: 3000 });
        await p.waitForTimeout(150);
        await p.fill(box, 'First thought, and a second one'); await p.waitForTimeout(100);
        expect(await p.locator('#send').isDisabled(), at('Send stays off while a send is on its way'));
        await p.waitForTimeout(1200);
        await p.evaluate(() => { window.__slowSend = false; });
        const L3 = await log(p), sent3 = L3.sent[L3.sent.length - 1] || '';
        expect(sent3.includes('First thought') && !sent3.includes('second one') && /1 answer/.test(await p.locator('#sendbar p').textContent()) && await p.locator('#send').isEnabled(),
          at('words typed while sending stay waiting for the next Send'));
        // A part that fails to post leaves its cards to send again; the cards in parts that went are marked sent.
        await p.evaluate(() => { window.__failReply = true; });
        for (const [i, c] of longCards.entries()) await fillNote(p, c, long(i + 10));
        await p.waitForTimeout(1100);
        const t0 = await p.evaluate(() => Date.now());
        await p.locator('#send:not([disabled])').click({ timeout: 3000 });
        await p.waitForTimeout(1500);
        await p.evaluate(() => { window.__failReply = false; });
        const L4 = await log(p), part1 = L4.sent[L4.sent.length - 1] || '';
        const sentNow = c => { const w = L4.writes.filter(x => x.c === 'answers' && x.id === c.key).pop(); return !!w && w.data.sentAt >= t0; };
        const inPart1 = c => part1.includes('[' + c.id + ']') && part1.includes(`END${longCards.indexOf(c) + 10}`);     // its whole answer went
        expect(/Tap Send again/.test(await p.locator('#toast').textContent()) && await p.locator('#send').isEnabled() && longCards.every(c => sentNow(c) === inPart1(c)) && longCards.some(c => !inPart1(c)),
          at('a part that fails leaves exactly its cards to send again (' + longCards.map(c => c.id + (sentNow(c) ? ' sent' : ' waiting')).join(', ') + ')'));
        const thread = 't' + L4.sent.length, sentBefore = L4.sent.length, repliesBefore = L4.replies.length;
        await p.locator('#send:not([disabled])').click({ timeout: 3000 });
        await p.waitForTimeout(900);
        const L5 = await log(p), more = L5.replies.slice(repliesBefore);
        const allSent = longCards.every(c => { const w = L5.writes.filter(x => x.c === 'answers' && x.id === c.key).pop(); return !!w && w.data.sentAt >= t0; });
        expect(L5.sent.length === sentBefore && more.length >= 1 && more.every(r => r.threadId === thread) && allSent && /has been sent/.test(await p.locator('#sendbar p').textContent()),
          at('Send again carries on in the same thread with the parts left, and then everything is sent'));
        // A message that fails to build never leaves Send stuck on "Sending…".
        await fillNote(p, tc, 'One more thought'); await p.waitForTimeout(1000);
        await p.evaluate(() => { window.__encode = TextEncoder.prototype.encode; TextEncoder.prototype.encode = function () { throw new Error('the build broke'); }; });
        await p.locator('#send:not([disabled])').click({ timeout: 3000 }); await p.waitForTimeout(400);
        await p.evaluate(() => { TextEncoder.prototype.encode = window.__encode; });
        expect(await p.locator('#send').isEnabled() && (await p.locator('#send').textContent()).trim() === 'Send to Claude', at('a send that fails to build leaves Send ready to try again'));
        await p.locator('#send:not([disabled])').click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(600);

        // ----- two tabs, or two devices: each save joins what is saved, so neither tab's answers are lost -----
        if (textCard) {
          const [a1, a2] = textCard.options, key = textCard.key;
          const other = async change => { await p.evaluate(([k, ch]) => { const d = window.__doc('answers', k); window.__write('answers', k, { ...d, ...ch, updatedAt: Date.now(), rev: (d.rev || 0) + 1 }); }, [key, change]); };
          await openCard(p, textCard);
          await p.click(`${tileSel(textCard, a1)} [data-act="pick"]`); await p.waitForTimeout(1100);
          await other({ note: 'From the other tab' });
          await p.click(`${tileSel(textCard, a2)} [data-act="pick"]`); await p.waitForTimeout(1100);
          let w = await lastWrite(p, 'answers', key);
          expect(w && w.data.picks.join() === a2.id && w.data.note === 'From the other tab' && await p.inputValue(noteTa(textCard)) === 'From the other tab',
            at('a pick made here keeps a note another tab saved, and the note shows here (' + JSON.stringify(w && { picks: w.data.picks, note: w.data.note }) + ')'));
          await other({ note: 'From the other tab, and more' });
          await p.locator(noteTa(textCard)).evaluate(t => { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); await p.keyboard.type(' plus mine'); await p.waitForTimeout(1100);
          w = await lastWrite(p, 'answers', key);
          expect(w && /From the other tab plus mine/.test(w.data.note) && /and more/.test(w.data.note), at('a note both tabs added to keeps both sets of words (' + JSON.stringify(w && w.data.note) + ')'));
          await other({ picks: [a1.id] });
          await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(400);
          expect(await p.locator(`${tileSel(textCard, a1)}[data-picked]`).count() === 1, at('coming back to the page shows what another tab picked, without a reload'));
          await other({ picks: [a2.id] });
          await p.locator('#send:not([disabled])').click({ timeout: 3000 }).catch(() => {});
          await p.waitForTimeout(600);
          const Ls = await log(p), last = Ls.sent[Ls.sent.length - 1] || '';
          expect(last.includes('[' + textCard.id + ']\n  Picked: “' + a2.label + '”'), at('Send takes in what another tab saved just before it'));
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
          await p.locator('#send:not([disabled])').click({ timeout: 3000 }).catch(() => {});
          await p.waitForTimeout(5000);
          await p.evaluate(() => { window.__hangQuery = false; });
          const Lh = await log(p);
          expect(Lh.sent.length === sentBefore + 1 && (Lh.sent[Lh.sent.length - 1] || '').includes('Sent while the db is slow') && (await p.locator('#send').textContent()).trim() === 'Send to Claude',
            at('a read that never answers doesn’t leave Send stuck'));
        } else skipped.add('text card for two tabs');
        if (manyCard) {
          await openCard(p, manyCard);
          const key = manyCard.key, [m1, m2, m3] = manyCard.options;
          if (m3) {
            const d0 = await p.evaluate(k => window.__doc('answers', k), key);
            await p.evaluate(([k, d, add]) => window.__write('answers', k, { ...d, picks: [...d.picks, add], updatedAt: Date.now() }), [key, d0, m3.id]);
            await p.click(`${tileSel(manyCard, m2)} [data-act="pick"]`); await p.waitForTimeout(1100);
            const w = await lastWrite(p, 'answers', key);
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

        // ----- where an answer stands, on its folded row: Answered, Sent at its time, Settled only from Claude's record -----
        if (SEEDED.length) {
          await p.evaluate(() => scrollTo(0, 0)); await p.reload(); await p.waitForTimeout(900);     // the stand-in's db starts again from its seed: answered, not sent
          const st = c => p.evaluate(s => document.querySelector(s)?.textContent ?? '(none)', `${sel(c)} .fold-s`);
          const all = async () => (await Promise.all(SEEDED.map(st))).join(', ');
          // Each card's glyph, on its folded row and beside its title: the same one, the state's own.
          const gs = c => p.evaluate(s => [...new Set([...document.querySelectorAll(s + ' > .fold button > .g, ' + s + ' > .dec-body > h2.title > .g')].map(g => g.dataset.s))].join('/') || '(none)', sel(c));
          const glyphsNow = async () => (await Promise.all(SEEDED.map(gs))).join(', ');
          const s0 = await all(), g0 = await glyphsNow();
          // A card left for later goes along with the send; Claude doesn't act on it, so it never says Settled.
          const laterOne = cards.find(c => pickable(c) && !SEEDED.includes(c));
          if (laterOne) { await openCard(p, laterOne); await p.click(`${sel(laterOne)} [data-act="verdict"][data-v="later"]`); await p.waitForTimeout(900); }
          await p.locator('#send:not([disabled])').click({ timeout: 3000 }); await p.waitForTimeout(800);
          const sentAt = await Promise.all(SEEDED.map(c => p.evaluate(k => (window.__doc('answers', k) || {}).sentAt || 0, c.key)));
          const local = await p.evaluate(ms => { const d = new Date(ms); return 'Sent ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }, sentAt[0]);
          const s1 = await all(), g1 = await glyphsNow();
          expect(s0 === SEEDED.map(() => 'Answered').join(', ') && sentAt.every(x => x > 0) && s1 === SEEDED.map(() => local).join(', ') && await p.locator(`${sel(SEEDED[0])} .fold-s`).isVisible(),
            at('a folded answer says Answered, then Sent with the local time of the send (' + s0 + ' → ' + s1 + ')'));
          expect(g0 === SEEDED.map(() => 'answered').join(', ') && g1 === SEEDED.map(() => 'sent').join(', ') && (!laterOne || await gs(laterOne) === 'later'),
            at('its glyph moves with it: answered (half), then sent (three quarters); a card left for later shows the clock (' + g0 + ' → ' + g1 + ')'));
          const guessed = await p.locator('#view-review .fold-s', { hasText: 'Settled' }).count();
          // Claude's record settles the send it names (supersteward.py answered --status replied, then sync); an older send settles nothing.
          const settled = { [SEEDED[0].id]: sentAt[0] }; if (SEEDED[1]) settled[SEEDED[1].id] = sentAt[1] - 1;
          const laterSent = laterOne ? await p.evaluate(k => (window.__doc('answers', k) || {}).sentAt || 0, laterOne.key) : 0;
          if (laterOne) settled[laterOne.id] = laterSent;           // as a record from before this rule would have it
          await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 3000).toISOString(), settled });
          await p.waitForTimeout(400);
          const s2 = await all();
          expect(!guessed && s2 === [SEEDED[0] && 'Settled', SEEDED[1] && local].filter(Boolean).join(', '), at('Settled shows only from Claude’s record, and only for the send it names (' + s2 + ')'));
          const g2 = await glyphsNow();
          expect(g2 === [SEEDED[0] && 'settled', SEEDED[1] && 'sent'].filter(Boolean).join(', ') && (!laterOne || await gs(laterOne) === 'later'), at('a settled answer has the full disc with its check; the others keep theirs (' + g2 + ')'));
          if (laterOne) {
            const row = await p.evaluate(s => document.querySelector(s + ' .fold-a').textContent + ' · ' + document.querySelector(s + ' .fold-s').textContent, sel(laterOne));
            expect(laterSent > 0 && /^Later · Sent \d/.test(row), at('a card left for later that went along with a send says Sent, never Settled (' + row + ')'));
          } else skipped.add('card to leave for later');
          // Changed after it was sent: Answered again until the next send.
          const c0 = SEEDED[0];
          await openCard(p, c0); await p.locator(noteTa(c0)).press('End'); await p.keyboard.type(' and one more'); await p.waitForTimeout(900);
          expect(await st(c0) === 'Answered' && await gs(c0) === 'answered', at('an answer changed after it was sent says Answered again, with its glyph (' + await st(c0) + ', ' + await gs(c0) + ')'));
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
          const answeredNew = (await Promise.all(SEEDED.map(c => mark(c).evaluate(m => !m.hidden).catch(() => false)))).some(Boolean);
          const r1 = await record();
          expect(topNew && farMarked && !answeredNew && (top.key in r1.c) && !(far.key in r1.c),
            at('a card not seen on this device says New, counts as seen once on screen (not before), and an answered card is never New'));
          await mark(far).scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
          const r2 = await record();
          await p.reload(); await p.waitForTimeout(900);
          expect((far.key in r2.c) && await p.locator('#view-review .new:visible').count() === 0, at('once seen, a card is no longer New on the next visit'));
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
    } else if (which === 'bare') {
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
    } else {
      await fillNote(p, tidyCard, raw); await p.waitForTimeout(1100);
      expect(/signed in to Claude/.test(await p.locator(`${noteBox(tidyCard)} .state`).textContent()), at('signed out, a note says it is not saved'));
      expect(/signed in to Claude/.test(await p.locator('#sendbar p').textContent()) && !(await p.locator('#send').isVisible()), at('signed out, the bar asks to sign in and offers no Send'));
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
      await p.click('#lb-note'); await p.waitForTimeout(300);
      const val = await p.inputValue(`${vs} .tile-note textarea`).catch(() => '');
      expect(await p.locator('#viewer').isHidden() && val.endsWith('At 1.25 s of 4.20 s: '), at('a note from a paused film starts with its moment'));
    } else skipped.add('film card');
    if (imgPair) {
      const is = tileSel(imgPair[0], imgPair[1]);
      await p.goto(base + '/#review'); await p.waitForTimeout(400);
      await openCard(p, imgPair[0]);
      await p.click(`${is} [data-act="open"]`);
      expect(await p.locator('#viewer').isVisible() && await p.locator('#lb-close').evaluate(b => b === document.activeElement), at('a still opens full screen with focus on Close'));
      await p.keyboard.press('Escape');
      expect(await p.locator('#viewer').isHidden() && await p.locator(`${is} [data-act="open"]`).evaluate(b => b === document.activeElement), at('Escape closes it and focus goes back'));
      await p.click(`${is} [data-act="open"]`); await p.click('#lb-note'); await p.waitForTimeout(300);
      expect(!/At [\d.]+ s of/.test(await p.inputValue(`${is} .tile-note textarea`).catch(() => 'missing')), at('a note from a still has no moment'));
    }

    // The reviewer's own words are never read as Markdown: a folded row's answer is plain text.
    expect(await p.locator('#view-review .fold-a *').count() === 0, at('the reviewer’s answers and notes show as typed, never as Markdown'));

    // ----- Work: every piece in its group in plain words, its numbers in Details, live from the db -----
    await p.goto(base + '/#work'); await p.waitForTimeout(700);
    const inFlight = '#view-work .group:not([data-group="done"]) .w';
    expect(await p.locator(inFlight).count() === activeWork.length, at(`Work shows ${activeWork.length} pieces in flight`));
    const placeless = await p.evaluate(([ids, s]) => [...document.querySelectorAll(s)].filter(w => ids.includes(w.dataset.id) && !w.querySelector('.w-chips .place')?.textContent.trim()).map(w => w.dataset.id), [WORK_GIT, inFlight]);
    expect(!placeless.length, at('every piece of work with a branch says where it lives, in plain words' + (placeless.length ? ': ' + placeless.join(', ') : '')));
    const calm = await p.evaluate(s => [...document.querySelectorAll(s)].map(w => ({ id: w.dataset.id, age: w.querySelector(':scope > .w-top > .w-age')?.textContent || '', worked: w.querySelector(':scope > details.more > summary, :scope > .w-time')?.textContent || '',
      loose: w.querySelectorAll(':scope > .facts, :scope > .files, :scope > .code, :scope > .w-chips .facts, :scope > .w-body .facts').length, details: !!w.querySelector(':scope > details.more'), open: !!w.querySelector(':scope > details.more')?.open })), inFlight);
    const withMin = new Set(activeWork.filter(x => num(x.minutes)).map(x => x.id)), withUpd = new Set(activeWork.filter(x => at0(x.updated)).map(x => x.id));
    const loud = calm.filter(x => x.loose || (withUpd.has(x.id) && !/^Updated .+/.test(x.age)) || (withMin.has(x.id) && !/^Worked \d/.test(x.worked)) || !x.details || x.open);
    expect(!loud.length, at('each row shows its state, its age beside the title and “Worked …” on its disclosure, with tokens, memory and files behind one closed Details' + (loud.length ? ': ' + loud.map(x => x.id).join(', ') : '')));
    {
      // One alarm chip per row whose time or tokens ran high, naming each in words; the tokens' level also in Details.
      const T = WORK.map(x => num(x.tokens) || 0), M = WORK.map(x => num(x.minutes) || 0);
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
    // Its meta row: who and the model as plain chips, then where it lives in git as one chip coloured by its state.
    const metaRow = await p.evaluate(s => [...document.querySelectorAll(s)].map(w => { const place = w.querySelector(':scope > .w-chips .chip.place'); return { id: w.dataset.id, chips: w.querySelectorAll(':scope > .w-chips > .chip').length, icons: [...w.querySelectorAll(':scope > .w-chips > .chip')].every(c => c.querySelector(':scope > svg')), place: place ? place.dataset.tone || 'neutral' : '' }; }), inFlight);
    const placeTone = g => { const pr = g.pr && num(g.pr.number) ? g.pr : null; return (pr && pr.state === 'MERGED') || g.merged === true ? 'merged' : pr && pr.state === 'OPEN' ? 'good' : g.folder === 'gone' || g.exists === false ? 'neutral' : !g.pushed && (num(g.ahead) || num(g.dirty)) ? 'warn' : g.pushed ? (num(g.dirty) ? 'warn' : 'info') : g.newCommits === 0 ? 'neutral' : ''; };
    const offPlace = metaRow.filter(r => { const x = WORK.find(w => w.id === r.id); return !r.icons || (x && x.git && (x.git.branch || x.git.worktree) && r.place !== placeTone(x.git)); }).map(r => r.id + ':' + r.place);
    expect(!offPlace.length, at('each row’s chips carry an icon, and the git chip is coloured by where the work lives' + (offPlace.length ? ': ' + offPlace.join(', ') : '')));
    const ran = activeWork.filter(x => x.checks && num(x.checks.run));
    expect(await p.locator(`${inFlight} details.more .facts li`, { hasText: /checks passed/ }).count() === ran.length, at(`checks show on the ${ran.length} pieces that ran them, in Details`));
    const failing = activeWork.filter(x => x.checks && num(x.checks.run) && (num(x.checks.passed) || 0) < x.checks.run);
    for (const x of failing) {
      const ch = await p.locator(`#view-work .w[data-id="${x.id}"] > .w-chips .chip.checks`).evaluate(el => ({ text: el.textContent, tone: el.dataset.tone, shown: !!el.offsetParent, closed: !el.closest('.w').querySelector(':scope > details.more')?.open })).catch(() => null);
      expect(!!ch && ch.shown && ch.closed && ch.tone === 'bad' && new RegExp('^' + (x.checks.run - (x.checks.passed || 0)) + ' failed').test(ch.text) && new RegExp(x.checks.passed + ' of ' + x.checks.run + ' checks passed').test(ch.text),
        at(`failing checks on ${x.id} show on the row in red, with Details closed (${ch && ch.text})`));
    }
    const changed = activeWork.filter(x => x.git?.changes?.list?.length);
    expect(await p.locator(`${inFlight} details.files`).count() === changed.length, at(`changed files listed for ${changed.length} pieces`));
    if (changed.length) {
      const f = changed[0], row = `#view-work .w[data-id="${f.id}"]`;
      await p.click(`${row} > details.more > summary`);
      await p.click(`${row} details.files summary`);
      expect(await p.locator(`${row} details.files li:not(.more)`).count() === f.git.changes.list.length, at('the changed files open on request'));
    }
    if (oldDone.length) {
      expect(await p.locator('#view-work .group[data-group="done"] .w[data-folded] .w-fold').count() === Math.min(oldDone.length, 8), at('work finished more than a day ago is folded to one row each'));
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
      await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, round: 'another-round', updated: new Date(Date.now() + 1000).toISOString(),
        work: [...(PROGRESS.work || []), { id: 'other-round', title: 'From another round', status: 'working', updated: new Date().toISOString() }] });
      await p.waitForTimeout(300);
      expect(await p.locator('#view-work .w[data-id="other-round"]').count() === 0, at('a progress record from another round is ignored'));
      // The newer record adds pieces (one being checked and two done without checks, one of them folded) and changes the
      // first piece's note, so Work marks what's new or updated since this device last looked.
      const changedNote = WORK[0] ? { ...WORK[0], note: (WORK[0].note || '') + ' (changed live)' } : null;
      await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 2000).toISOString(),
        work: [...(PROGRESS.work || []).map(x => (changedNote && x.id === changedNote.id ? changedNote : x)), { id: 'live-check', title: 'Arrived live', status: 'working', who: { kind: 'subagent', name: 'live' }, updated: new Date().toISOString() },
          { id: 'fresh-done', title: 'Finished just now', status: 'done', minutes: 12, updated: new Date().toISOString() },
          { id: 'unchecked-review', title: 'Waiting for its checks', status: 'review', updated: new Date().toISOString() },
          { id: 'old-unchecked', title: 'Finished last week, never checked', status: 'done', updated: new Date(Date.now() - 5 * DAY).toISOString() }] });
      await p.waitForTimeout(400);
      const ckLive = (await saysNot()).sort().join();
      expect(ckLive.split(',').includes('fresh-done') && ckLive.split(',').includes('unchecked-review') && ckLive.split(',').includes('old-unchecked') && !ckLive.split(',').some(id => WORK.some(x => x.id === id && !notChecked(x))),
        at('pieces done or being checked without checks say Not checked, folded or not (' + ckLive + ')'));
      const marks = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view-work .w')].filter(w => w.querySelector('.new')).map(w => [w.dataset.id, w.querySelector('.new').textContent.replace(/,|since you looked/g, '').trim()])));
      const wantMarks = { 'live-check': 'New', 'fresh-done': 'New', 'unchecked-review': 'New', 'old-unchecked': 'New', ...(changedNote ? { [changedNote.id]: 'Updated' } : {}) };
      if (which === 'bare') expect(!Object.keys(marks).length, at('where the page can’t keep anything, nothing is marked New'));
      else if (loads < 2) expect(!Object.keys(marks).length, at('on a first visit nothing is marked New, not even what arrives during it'));
      else expect(JSON.stringify(Object.keys(marks).sort().map(k => k + ':' + marks[k])) === JSON.stringify(Object.keys(wantMarks).sort().map(k => k + ':' + wantMarks[k])),
        at('Work marks pieces New since you looked, and Updated where the note or state changed, and nothing else (' + JSON.stringify(marks) + ')'));
      expect(await p.locator('#view-work .w[data-id="live-check"]').count() === 1 && /^Live, updated/.test(await p.locator('.upd:visible').textContent()), at('a newer progress record in the db shows at once, and the header says it’s live'));
      expect(await p.locator('#view-work .w[data-id="fresh-done"]:not([data-folded]) .w-chips').count() === 1 && /^Worked 12m$/.test((await p.locator('#view-work .w[data-id="fresh-done"] > :is(details.more > summary, .w-time)').textContent()).trim()),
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
      await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 2500).toISOString(), work: [...(PROGRESS.work || []), MD] });
      await p.waitForTimeout(500);
      const mdr = await p.evaluate(() => {
        const w = document.querySelector('#view-work .w[data-id="md-probe"]'); if (!w) return null;
        const sum = w.querySelector('.w-sum'), note = w.querySelector('.w-note'), next = w.querySelector('.w-next');
        if (!sum || !note || !next) return null;
        return { strong: [...sum.querySelectorAll('strong')].map(x => x.textContent), em: [...sum.querySelectorAll('em')].map(x => x.textContent), code: [...w.querySelectorAll('code')].map(x => x.textContent), tagsInText: sum.querySelectorAll('code *, b').length,
          links: [...w.querySelectorAll('a')].map(a => ({ text: a.textContent, href: a.getAttribute('href'), blank: a.target === '_blank' && /noopener/.test(a.rel) })), text: sum.textContent,
          ol: [...note.querySelectorAll('ol > li')].map(li => li.innerHTML), ul: [...note.querySelectorAll('ul > li')].map(li => li.textContent), quote: note.querySelector('blockquote')?.textContent || '', brs: note.querySelectorAll('p br').length,
          bad: w.querySelectorAll('script, img, iframe, object, embed, [onerror], [onclick]').length, next: next.textContent.trim(), xss: window.__xss };
      });
      const linksOk = !!mdr && mdr.links.length === 2 && mdr.links[0].text === 'a link' && mdr.links[0].href === 'https://example.com/a?b=1&c=2' && mdr.links[1].text === 'https://example.com/bare' && mdr.links[1].href === 'https://example.com/bare' && mdr.links.every(l => l.blank);
      expect(!!mdr && mdr.strong.join() === 'bold' && mdr.em.join() === 'italic,also' && mdr.code.includes('a <b>code</b> span') && !mdr.tagsInText && linksOk
        && ['http://example.com', 'javascript:alert(1)', '[x](javascript:alert(1))'].every(t => mdr.text.includes(t)) && mdr.ol.length === 2 && /<strong>one<\/strong>/.test(mdr.ol[0])
        && mdr.ul.length === 2 && mdr.ul[1].includes('<img src=x onerror="alert(1)">') && mdr.quote === 'a quote' && mdr.brs >= 1 && !mdr.bad && /^Next: npm test, then ship$/.test(mdr.next) && !mdr.xss,
        at('Claude’s words render as Markdown, safely: bold, italic, code, lists, a quote, line breaks, https links in a new tab; tags stay text and no other link is made' + (mdr ? '' : ' (probe missing)')));
      if (name === 'phone-light') {
        // A piece counts as seen once it has been on screen: one that arrives while Review shows isn't, until Work shows it.
        await p.evaluate(() => { location.hash = '#review'; }); await p.waitForTimeout(250);
        await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 4000).toISOString(),
          work: [...(PROGRESS.work || []), { id: 'unseen-check', title: 'Arrived while you were on Review', status: 'working', updated: new Date().toISOString() }] });
        await p.waitForTimeout(800);
        const rec = () => p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('supersteward.seen.')); return JSON.parse(localStorage.getItem(k)).w; });
        const before = 'unseen-check' in await rec();
        await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(250);
        await p.locator('#view-work .w[data-id="unseen-check"] .new').scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
        expect(!before && 'unseen-check' in await rec(), at('a piece of work counts as seen only once it has been on screen'));
      }
    }

    // ----- Insights: What moved first, then this week, quality, decisions, work -----
    await p.goto(base + '/#insights'); await p.waitForTimeout(700);
    if (movedExpect) {
      // One plain sentence, then at most three measures against the usual, with real numbers, coloured by meaning (more
      // is worse); each round, measure by measure, behind a closed Details, so Insights is no longer than before.
      const mv = await p.evaluate(() => {
        const sec = document.querySelector('#view-insights .sec[data-k="moved"]'); if (!sec) return null;
        const probe = document.createElement('i'); document.body.appendChild(probe);
        const colour = v => { probe.style.color = 'var(' + v + ')'; return getComputedStyle(probe).color; };
        const tone = { worse: colour('--bad'), better: colour('--good') }; probe.remove();
        const d = sec.querySelector(':scope > details.more');
        // Each tile: its name; the figure; its change in words for a screen reader (shown as ▲/▼ and a figure) and the
        // usual, both on one line; a sparkline in the change's colour that stands on the figure's baseline.
        const rows = [...sec.querySelectorAll(':scope > .tiles > .moved')].map(li => { const v = li.querySelector('.mv-v'), d = li.querySelector('.mv-d'), sp = li.querySelector('svg.spark'), vr = v.getBoundingClientRect(), dr = d.getBoundingClientRect();
          const base = (() => { const r = document.createRange(); r.selectNodeContents(v); const probe = document.createElement('span'); probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'; v.appendChild(probe); const y = probe.getBoundingClientRect().bottom; probe.remove(); return y; })();
          return { name: li.querySelector('.mv-l')?.textContent, m: li.dataset.m,
          toned: getComputedStyle(li.querySelector('.mv')).color === tone[li.dataset.m], words: /times the usual|% (more|less) than usual/.test(li.querySelector('.mv .vh')?.textContent || ''),
          usual: li.querySelector('.mv-u')?.textContent || '', value: v.textContent,
          whole: d.getClientRects().length === 1 && dr.height <= 20,
          big: parseFloat(getComputedStyle(v).fontSize) >= 22 && getComputedStyle(v).fontVariantNumeric.includes('tabular-nums'),
          spark: !!sp?.querySelector('polyline') && getComputedStyle(sp).color === getComputedStyle(li.querySelector('.mv')).color && Math.abs(sp.getBoundingClientRect().bottom - base) <= 1 && !!sp.querySelector('line.usual') && !!sp.querySelector('pattern') }; });
        return { first: document.querySelector('#view-insights .sec') === sec, say: sec.querySelector(':scope > .say')?.textContent || '', rows, closed: !!d && !d.open,
          inside: d ? d.querySelectorAll('.sec[data-k="measure"]').length : 0, outside: document.querySelectorAll('#view-insights > .sec[data-k="measure"]').length };
      });
      const want = movedExpect.rows;
      expect(!!mv && mv.first && mv.closed && mv.inside > 0 && !mv.outside, at('Insights leads with What moved, each round measure by measure behind a closed Details'));
      if (mv) {
        const okRows = mv.rows.length === want.length && mv.rows.every((r, i) => r.name === want[i].name && r.m === want[i].m && r.toned && r.words && r.whole && r.usual === want[i].usual && r.value === want[i].value && r.big && r.spark);
        const lone = await p.evaluate(() => { const t = [...document.querySelectorAll('#view-insights .tiles > .moved')], u = document.querySelector('#view-insights .tiles'); return t.length === 1 ? Math.abs(t[0].getBoundingClientRect().width - u.getBoundingClientRect().width) <= 1 && t[0].querySelector('svg.spark')?.getBoundingClientRect().width === 160 : true; });
        expect(lone, at('a What moved tile alone takes the whole row, with a wider sparkline'));
        expect(okRows && (movedExpect.n < 3 ? /^Too early to say what moved/.test(mv.say) : mv.say.length > 10),
          at('What moved names ' + (want.map(r => r.name + ' (' + r.m + ', ' + r.value + ', ' + r.usual + ')').join('; ') || 'nothing') + ', each a big tabular figure with its change in words and a sparkline coloured by meaning: “' + mv.say + '”' + (okRows ? '' : ' (shown: ' + JSON.stringify(mv.rows) + ')')));
        // No longer than before: What moved, closed, takes no more room than the detail it folds away.
        const sizes = await p.evaluate(() => {
          const sec = document.querySelector('#view-insights .sec[data-k="moved"]'), d = sec.querySelector(':scope > details.more');
          const closed = sec.getBoundingClientRect().height; d.open = true;
          const body = d.querySelector('.more-body').getBoundingClientRect().height; d.open = false;
          return { closed: Math.round(closed), body: Math.round(body) };
        });
        expect(sizes.closed <= sizes.body, at(`What moved, with its Details closed, is no taller than the detail it folds away (${sizes.closed} px against ${sizes.body} px)`));
        if (name === 'phone-light' && mv.rows.length) {
          // On the narrowest phone too, no figure breaks across two lines.
          await p.setViewportSize({ width: 320, height: 844 }); await p.waitForTimeout(200);
          const broken = await p.evaluate(() => [...document.querySelectorAll('#view-insights .moved')].filter(li => [li.querySelector('.mv-d'), li.querySelector('.mv-v'), li.querySelector('.mv-l')].some(el => !el || el.getClientRects().length !== 1 || el.getBoundingClientRect().height > parseFloat(getComputedStyle(el).lineHeight) + 1)).length);
          await p.setViewportSize(viewport); await p.waitForTimeout(200);
          expect(!broken && !(await sideways(p)), at('at 320 px, What moved keeps each figure on one line, with no sideways scroll'));
        }
      }
      // Time waiting on the reviewer is theirs to spend: shown, never marked. It's never a row of What moved or in its
      // sentence, and its own bars carry no level or colour, however long it ran: here a round still waiting thirty
      // times longer than usual, with nothing else moved.
      const waiting = () => p.evaluate(() => {
        const sec = document.querySelector('#view-insights .sec[data-k="moved"]'); if (!sec) return null;
        const m = [...sec.querySelectorAll('.sec[data-k="measure"]')].find(x => (x.querySelector('h3')?.textContent || '') === 'Waiting on you');
        const probe = document.createElement('i'); probe.style.color = 'var(--ink-3)'; document.body.appendChild(probe); const grey = getComputedStyle(probe).color; probe.remove();
        return { rows: [...sec.querySelectorAll(':scope > .tiles > .moved .mv-l')].map(b => b.textContent), say: sec.querySelector(':scope > .say')?.textContent || '',
          bars: m ? m.querySelectorAll('.stat').length : 0, marks: m ? m.querySelectorAll('.lv, [data-l], [data-m]').length : 0,
          greySpark: !m || [...m.querySelectorAll('svg.spark')].every(x => getComputedStyle(x).color === grey) };
      });
      const quietWait = w => !!w && !w.rows.includes('Waiting on you') && !/wait/i.test(w.say) && !w.marks && w.greySpark;
      const w0 = await waiting();
      let w1 = null;
      if (signedIn && which !== 'none') {
        const h = n => new Date(Date.now() - n * 3600e3).toISOString();
        const r = (id, s0, p1, a1, more) => ({ id, round: id, title: 'Round ' + id.slice(1), started: h(s0), published: h(p1), ...(a1 === null ? {} : { answered: h(a1) }), tokens: 100000, ...more });
        await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 5000).toISOString(),
          rounds: [r('w1', 100, 99, 98), r('w2', 80, 79, 78), r('w3', 60, 59, 58), r('w4', 31, 30, null, { current: true })] });
        await p.waitForTimeout(400);
        w1 = await waiting();
      }
      expect(quietWait(w0) && (w1 === null || (quietWait(w1) && w1.bars === 4 && !w1.rows.length)),
        at('time waiting on you is never in What moved, never coloured, and its bars carry no level (' + JSON.stringify(w1 || w0) + ')'));
      if (signedIn && which !== 'none' && (PROGRESS.rounds || []).length >= 3) {
        await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 6000).toISOString(), rounds: PROGRESS.rounds.slice(0, 2) });
        await p.waitForTimeout(400);
        const two = await p.evaluate(() => { const sec = document.querySelector('#view-insights .sec[data-k="moved"]'); return sec ? { say: sec.querySelector(':scope > .say')?.textContent || '', rows: sec.querySelectorAll(':scope > .tiles > .moved').length } : { say: '', rows: 0 }; });
        expect(/^Too early to say what moved: that needs three rounds to compare, and there are two so far\.$/.test(two.say) && !two.rows, at('with two rounds, What moved says it is too early, and shows nothing it would have to guess'));
        await p.reload(); await p.waitForTimeout(700);      // the stand-in's db starts again: back to the built record
      }
    }
    if (PROGRESS.weekly) expect(await p.locator('#view-insights .sec[data-k="week"] .bar').count() === 1, at('this week’s limit shows as a bar'));
    const tokRounds = COSTS.filter(r => num(r.tokens) > 0).length;
    if (tokRounds) expect(await p.locator('#view-insights .sec[data-k="measure"]', { hasText: 'Agent tokens' }).locator('.stat').count() === tokRounds, at(`agent tokens show for ${tokRounds} rounds`));
    if (roundLevels !== null) expect(await p.locator('#view-insights .sec[data-k="measure"] .stat .lv').count() === roundLevels, at(`rounds that ran high are marked (${roundLevels} marks), each with words, not colour alone`));
    const dec = PROGRESS.decisions;
    if (dec && num(dec.withPick)) expect((await p.locator('#view-insights .stat', { hasText: 'Claude’s pick' }).textContent()).includes(dec.matched + ' of ' + dec.withPick), at('decisions show how often the reviewer went with Claude’s pick where it had one, as a count'));
    if (dec && num(dec.noneFit)) expect((await p.locator('#view-insights .stat', { hasText: 'None of these' }).locator('.stat-v').textContent()) === String(dec.noneFit), at(`Insights counts None of these from the answers (${dec.noneFit})`));
    if (WORK.length) expect(await p.locator('#view-insights .sec[data-k="quality"]').count() === 1 && await p.locator('#view-insights .sec[data-k="work"]').count() === 1, at('Quality and Work show when there is work'));
    const secIcons = await p.evaluate(() => [...document.querySelectorAll('#view-insights > .sec > h2')].map(h => !!h.querySelector(':scope > svg.i')));
    if (secIcons.length) expect(secIcons.every(Boolean), at(`each of the ${secIcons.length} Insights sections has its icon`));
    else skipped.add('Insights section');
    await layout(p, at, 'insights', touch);
    const tinyI = await tinyText('#view-insights *');
    expect(!tinyI.length, at('no text under 13 px on Insights' + (tinyI.length ? ': ' + tinyI.slice(0, 5).join(', ') : '')));
    expect(!(await sideways(p)), at('no sideways scroll on Insights'));
    await p.screenshot({ path: join(out, name + '-insights.png'), fullPage: true });
    if (name === 'phone-light') {
      // The narrowest phone: the same edges and icons, and no value parted from its unit, on every tab.
      await p.setViewportSize({ width: 320, height: 844 }); await p.waitForTimeout(200);
      for (const t of ['review', 'work', 'insights']) { await p.evaluate(h => { location.hash = h; }, '#' + t); await p.waitForTimeout(350); await layout(p, x => at('at 320 px, ' + x), t, true); }
      await p.setViewportSize(viewport); await p.waitForTimeout(200);
    }
    if (full && cards.length) {
      // Send never covers a decision's controls: each one the keyboard reaches stops above it, and at the very end of
      // the page the last one clears it (Review pads its end by Send's height; anything scrolled to stops above Send).
      await p.goto(base + '/#review'); await p.reload(); await p.waitForTimeout(900);
      const covered = [];
      let reached = 0;
      for (let i = 0; i < 90; i++) {
        await p.keyboard.press('Tab');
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
      if (name === 'phone-light' && typeof browser.startTracing === 'function') {
        await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
        const tp = join(out, 'send-grows-trace.json');
        await browser.startTracing(p, { path: tp, categories: ['devtools.timeline'] });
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
        await browser.stopTracing();
        const counts = JSON.parse(readFileSync(tp, 'utf8')).traceEvents.filter(e => e.name === 'UpdateLayoutTree' && e.ph === 'X').map(e => (e.args && (e.args.elementCount ?? (e.args.endData || {}).elementCount)) || 0);
        const most = Math.max(0, ...counts), all = await p.evaluate(() => document.getElementsByTagName('*').length);
        if (grew) expect(grew.h1 > grew.h0 && Math.abs(grew.pad - (grew.h1 + 24)) <= 1 && most <= 20, at(`when Send grows (${grew.h0} to ${grew.h1} px), Review pads by its new height (${grew.pad} px) and the page restyles only what uses it (at most ${most} of ${all} elements at once)`));
        else skipped.add('Send showing, for its height');
      }
    }
    } catch (e) { problems.push(at('stopped part-way: ' + String(e && e.message || e).split('\n').slice(0, 3).join(' / '))); }
    await ctx.close().catch(() => {});
  }
  // ----- probes, on a page of their own: the reviewer's quoted words never formatted, and a save no redraw can stop -----
  {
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
        // Redrawing Insights throws (here the date formatting breaks while it shows): Undo pressed there still saves.
        await openCard(p, oneCard);
        await p.click(`${tileSel(oneCard, oneCard.options[0])} [data-act="pick"]`); await p.waitForTimeout(900);
        await p.click(`${sel(oneCard)} [data-act="verdict"][data-v="none"]`); await p.waitForTimeout(900);
        await p.evaluate(() => { location.hash = '#insights'; }); await p.waitForTimeout(300);
        await p.evaluate(rec => window.__write('progress', 'now', rec), { ...PROGRESS, updated: new Date(Date.now() + 9000).toISOString(), weekly: { percent: 41, at: new Date().toISOString(), resetsAt: new Date(Date.now() + 3 * DAY).toISOString() } });
        await p.waitForTimeout(400);
        await p.evaluate(() => { window.__tls = Date.prototype.toLocaleString; Date.prototype.toLocaleString = function () { throw new Error('a redraw that breaks'); }; });
        await p.click('#toast .toast-act'); await p.waitForTimeout(1200);
        await p.evaluate(() => { Date.prototype.toLocaleString = window.__tls; });
        const w = await lastWrite(p, 'answers', oneCard.key);
        expect(!!w && !w.data.verdict && w.data.picks.join() === oneCard.options[0].id && !errs.length, at('a save goes through even when redrawing Insights throws (' + (errs[0] || 'no page error') + ')'));
      } else skipped.add('one-pick card for the redraw probe');
    } catch (e) { problems.push(at('stopped part-way: ' + String(e && e.message || e).split('\n')[0])); }
    await ctx.close().catch(() => {});
  }
  await browser.close(); server.close();
  if (process.env.VERBOSE) console.log('Passed:\n' + passed.map(x => '  + ' + x).join('\n'));
  if (skipped.size) console.log('Not checked (this round has no ' + [...skipped].join(', no ') + ')');
  console.log(problems.length ? 'PROBLEMS:\n' + problems.map(x => '  - ' + x).join('\n') + `\n(${passed.length} checks passed)`
    : `All ${passed.length} checks passed (${cards.length} card${cards.length === 1 ? "" : "s"}, ${PASSES.length} passes). Screenshots: ${out}`);
  process.exit(problems.length ? 1 : 0);
}
