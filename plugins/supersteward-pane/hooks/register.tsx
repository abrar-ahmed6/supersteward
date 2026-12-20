// Supersteward pane: a read-only glance beside the chat at what the review page holds. It reads the record
// supersteward.py writes at each build and sync (out/pane.json in the Supersteward folder) and draws it. It never
// writes a file, runs a program, reaches the network or sends anything: answers go through the page alone.
import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, Register } from 'claude-code'

import type { PaneDecisionState, PaneRead, PaneRecord, PaneWorkStatus } from '../types'

const PANE = 'supersteward'
const TITLE = 'Supersteward'
const RECORD = 'out/pane.json'
const EVERY_MS = 5000

// Change the tag when PaneRead changes: a value an earlier version stored is read as nothing there yet.
const last = atom({ plugin: 'supersteward-pane', key: 'read' } as const, { kind: 'none', folder: '' } as PaneRead, {
  shape: 'read-1',
})
// The minute, so "Updated 3m ago" moves on without a redraw every few seconds.
const minute = atom({ plugin: 'supersteward-pane', key: 'minute' } as const, 0)

// The page's words for where an answer stands, with a glyph that fills as it goes and the page's semantic colour.
// The pane knows only the answers Claude has read: a card with none may hold one the reviewer sent from the page, so it
// is never called unsent, and it isn't amber.
const STATES: Record<PaneDecisionState, { glyph: string; word: string; color?: Color }> = {
  open: { glyph: '○', word: 'No answer read yet' },
  changed: { glyph: '◐', word: 'Changed since you answered: look again on the page', color: 'warning' },
  sent: { glyph: '◕', word: 'Sent to Claude', color: 'suggestion' },
  chat: { glyph: '◕', word: 'Accepted in chat', color: 'suggestion' },
  settled: { glyph: '✓', word: 'Claude replied', color: 'success' },
  later: { glyph: '◷', word: 'Left for later' },
  withdrawn: { glyph: '–', word: 'Withdrawn' },
  conflict: { glyph: '!', word: 'Two answers: choose one on the page', color: 'error' },
}

// Work in the page's order: what needs the reviewer first.
const WORK: Record<PaneWorkStatus, { word: string; color?: Color; rank: number }> = {
  waiting: { word: 'Needs you', color: 'warning', rank: 0 },
  stuck: { word: 'Stuck', color: 'error', rank: 1 },
  working: { word: 'In progress', color: 'suggestion', rank: 2 },
  review: { word: 'Being checked', color: 'merged', rank: 3 },
  done: { word: 'Done', color: 'success', rank: 4 },
}

// How many decisions stand where, what asks for the reviewer first; a state none is in isn't named. Answers accepted
// in chat are never counted as sent.
const TALLY: [PaneDecisionState, string][] = [
  ['changed', 'changed since you answered'],
  ['conflict', 'with two answers'],
  ['open', 'with no answer read yet'],
  ['sent', 'sent'],
  ['chat', 'accepted in chat'],
  ['settled', 'Claude replied'],
  ['later', 'left for later'],
  ['withdrawn', 'withdrawn'],
]

export function tally(rec: PaneRecord): string {
  if (!rec.published) return 'Not on the review page yet'
  if (rec.decisions.length === 0) return 'None in this round'
  return TALLY.map(([state, word]) => [rec.decisions.filter(d => d.state === state).length, word] as const)
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(' · ')
}

// This week's limit, as the page's chip: a figure from a week that has since reset says nothing about now.
export function weekly(c: PaneRecord['cost'], nowMs: number): string {
  const resets = c.weeklyResets === null ? NaN : Date.parse(c.weeklyResets)
  if (!Number.isNaN(resets) && resets <= nowMs) return 'Not read since it reset'
  return c.weekly === null ? 'Not recorded' : `${c.weekly}%`
}

export function joinPath(folder: string, file: string): string {
  const f = folder.replace(/[\\/]+$/, '')
  return f ? `${f}/${file}` : file
}

// A record this pane can draw, or why not: nothing is guessed or filled in.
export function check(text: string): PaneRecord | string {
  let rec: unknown
  try {
    rec = JSON.parse(text)
  } catch {
    return 'it is not JSON (a build or sync may be writing it: it is read again in a few seconds)'
  }
  const r = rec as Partial<PaneRecord> | null
  if (!r || typeof r !== 'object') return 'it holds no record'
  if (r.v !== 1) return `it is a record this pane doesn't know (version ${String(r.v)}): update the pane`
  if (!r.round || typeof r.published !== 'boolean' || !Array.isArray(r.decisions) || !Array.isArray(r.work) || !r.cost || typeof r.updated !== 'string') {
    return 'it is missing part of the record'
  }
  for (const d of r.decisions) if (!(d.state in STATES)) return `a decision has an unknown state, "${String(d.state)}"`
  for (const w of r.work) if (!(w.status in WORK)) return `a piece of work has an unknown status, "${String(w.status)}"`
  return r as PaneRecord
}

// Figures as the page writes them: compact and whole, and a figure nobody recorded says so, never 0.
export function tokens(n: number | null, missing = 0): string {
  if (n === null) return 'Not recorded'
  const t = n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`
  return missing > 0 ? `At least ${t}` : t
}

export function minutes(m: number | null): string {
  if (m === null) return 'Not recorded'
  const r = Math.round(m)
  return r >= 60 ? `${Math.floor(r / 60)}h ${r % 60}m` : `${r}m`
}

export function money(usd: number | null): string {
  return usd === null ? 'Not recorded' : `$${usd.toFixed(2)}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function since(updated: string, nowMs: number): string {
  const t = Date.parse(updated)
  if (Number.isNaN(t)) return 'Updated at an unknown time'
  const mins = Math.max(0, Math.floor((nowMs - t) / 60000))
  if (mins < 1) return 'Updated just now'
  if (mins < 60) return `Updated ${mins}m ago`
  const at = new Date(t)
  const when = `${MONTHS[at.getMonth()]} ${at.getDate()}, ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  return mins < 24 * 60 ? `Updated ${when}` : `Not updated since ${when}`
}

// What the pane last read, by the file's time and size (or the error): an unchanged file is not read again.
let seen = ''

// Reads the record when it changed, and keeps what was read; nothing else is touched.
async function refresh($: EngineInterface, folder: string): Promise<void> {
  const path = joinPath(folder, RECORD)
  let next: PaneRead
  let key: string
  try {
    const st = await $.fs.stat(path)
    key = `${st.mtimeMs}:${st.size}`
    if (key === seen) return
    const text = await $.fs.read(path)
    const rec = check(text)
    next = typeof rec === 'string' ? { kind: 'bad', folder, why: rec } : { kind: 'ok', folder, record: rec }
  } catch (no) {
    const why = no instanceof Error ? no.message : String(no)
    key = `error:${why}`
    if (key === seen) return
    next = / failed: ENOENT$/.test(why) ? { kind: 'none', folder } : { kind: 'bad', folder, why }
  }
  seen = key
  await update($, last, () => next)
}

export const register: Register = (on, options) => {
  const folder = typeof options.folder === 'string' && options.folder.trim() ? options.folder.trim() : 'supersteward'

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'supersteward-pane',
      description: 'Show your Supersteward decisions, work and cost beside the chat (read-only)',
    })
    await refresh($, folder)
    $.clock.every(EVERY_MS, () => refresh($, folder))
    $.clock.every(60000, () => update($, minute, n => n + 1))
    // Never opened unasked: a narrow terminal would seat it above the prompt. /supersteward-pane opens it.

    return next(e)
  })

  on('command.run', { command: 'supersteward-pane' }, async $ => {
    await refresh($, folder)
    const { isPlaced } = await $.ui.open({ id: PANE, title: TITLE })
    return {
      text: isPlaced
        ? 'Supersteward pane opened. It only shows; answer on the review page.'
        : "This surface can't show a pane; the review page has everything.",
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Link } = $.ui.resolve(e)
    const got = await read($, last)
    await read($, minute)

    if (got.kind !== 'ok') {
      return (
        <Box flexDirection="column" gap="md">
          {got.kind === 'none' ? (
            <Text>No Supersteward record in {joinPath(got.folder, 'out')} yet. Claude writes it when it builds or syncs the page.</Text>
          ) : (
            <Text color="error">Can't read {joinPath(got.folder, RECORD)}: {got.why}</Text>
          )}
          <Text dimColor>Read-only. Answers go through the review page.</Text>
        </Box>
      )
    }

    const r = got.record
    const open = r.decisions.filter(d => d.state === 'open').length
    const now = await $.clock.now()
    const fresh = since(r.updated, now)

    if (e.props.placement === 'widget') {
      return (
        <Text>
          {r.round.title} · {tally(r)}
        </Text>
      )
    }

    const work = [...r.work].sort((a, b) => WORK[a.status].rank - WORK[b.status].rank)
    const c = r.cost
    return (
      <Box flexDirection="column" gap="md">
        <Box flexDirection="column">
          <Text bold>{r.round.title}</Text>
          <Text dimColor>{fresh}</Text>
          {r.url ? (
            <Link href={r.url}>Open the review page ↗</Link>
          ) : (
            <Text dimColor>The review page isn't published yet.</Text>
          )}
        </Box>

        <Box flexDirection="column">
          <Text bold>Decisions</Text>
          {r.published ? <Text dimColor>{tally(r)}</Text> : <Text dimColor>This round isn't on the review page yet.</Text>}
          {open > 0 && <Text dimColor>An answer you sent from the page shows here once Claude has read it.</Text>}
          {r.decisions.map(d => (
            <Box flexDirection="column">
              <Text>{d.title}</Text>
              <Text color={STATES[d.state].color} dimColor={!STATES[d.state].color}>
                {STATES[d.state].glyph} {STATES[d.state].word}
                {d.outcome && d.state !== 'later' ? ` · ${d.outcome}` : ''}
              </Text>
            </Box>
          ))}
        </Box>

        <Box flexDirection="column">
          <Text bold>Work</Text>
          {work.length === 0 && <Text dimColor>No work logged</Text>}
          {work.map(w => (
            <Text>
              <Text color={WORK[w.status].color}>{WORK[w.status].word}</Text>
              {w.parent ? ' · Helper: ' : ' · '}
              {w.title}
            </Text>
          ))}
        </Box>

        <Box flexDirection="column">
          <Text bold>Time and cost, {c.round}</Text>
          <Text>Agent tokens: {tokens(c.tokens, c.tokensMissing)}</Text>
          <Text>Agent time: {minutes(c.agentMinutes)}</Text>
          <Text>Money: {money(c.usd)}</Text>
          {c.listUsd !== null && <Text dimColor>At list price: {money(c.listUsd)}</Text>}
          <Text>Weekly limit used: {weekly(c, now)}</Text>
        </Box>

        <Text dimColor>Read-only. Answers go through the review page.</Text>
      </Box>
    )
  })
}
