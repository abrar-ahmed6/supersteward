import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// The pane as a surface asks for it. Nothing sits beneath the plugin: each hook here stands for the engine.
const PANE = {
  plugin: 'supersteward-pane',
  component: 'Pane',
  requestId: 'supersteward',
  props: {
    title: 'Supersteward',
    isFocused: false,
    bodyColumns: 48,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const NOW = Date.parse('2026-12-20T12:00:00Z')

const RECORD = {
  v: 1,
  updated: '2026-12-20T11:57:00Z',
  round: { id: 'r4', title: 'Round 4' },
  url: 'https://claude.ai/code/artifact/example',
  published: true,
  decisions: [
    { id: 'header', title: 'Header colour', state: 'settled', outcome: 'Picked: Warm' },
    { id: 'enter', title: 'What Enter does', state: 'sent', outcome: 'None of these' },
    { id: 'ship', title: 'Ship it?', state: 'open', outcome: '' },
    { id: 'later', title: 'Spacing', state: 'later', outcome: 'Decide later' },
    { id: 'tone', title: 'Tone', state: 'chat', outcome: 'Picked: Plain' },
    { id: 'icon', title: 'Icon', state: 'changed', outcome: 'Picked: Round' },
  ],
  work: [
    { id: 'w1', title: 'Dark header', status: 'done' },
    { id: 'w2', title: 'Film the fold', status: 'waiting' },
    { id: 'w3', title: 'Its helper', status: 'stuck', parent: 'w2' },
  ],
  cost: {
    round: 'Round 4',
    tokens: 246000,
    tokensMissing: 1,
    agentMinutes: 52,
    usd: null,
    listUsd: 3.2,
    weekly: 46,
    weeklyResets: '2026-12-22T09:00:00Z',
  },
}

type Files = Record<string, string>
type TestOn = On

// The engine's file system, from memory, by the path's end (the host hands the hook a full path): a missing file
// rejects as the host's does.
function files(on: TestOn, all: Files) {
  const find = (path: string) => Object.keys(all).find(k => path === k || path.endsWith(`/${k}`))
  on('fs.stat', (_, e) => {
    const k = find(e.path)
    if (k === undefined) return { deny: `stat ${e.path} failed: ENOENT` }
    const text = all[k] ?? ''
    return { value: { kind: 'file', size: text.length, mtimeMs: text.length, isLink: false } }
  })
  on('fs.read', (_, e) => {
    const k = find(e.path)
    if (k === undefined) return { deny: `read ${e.path} failed: ENOENT` }
    return { value: all[k] ?? '' }
  })
  on('command.register', () => ({ value: { command: 'supersteward-pane' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
}

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

test('the pane shows decisions, work, cost and the page link, on every surface', async ($, on) => {
  mock.clock(on, { now: NOW })
  files(on, { 'supersteward/out/pane.json': JSON.stringify(RECORD) })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Round 4/ }))?.text).toBe('Round 4')
    expect((await ui.find({ type: 'Text', text: /^Updated/ }))?.text).toBe('Updated 3m ago')
    // An answer accepted in chat is never counted as sent; a card with no answer Claude has read is never called
    // unsent: the reviewer may have sent it from the page already.
    expect((await ui.find({ type: 'Text', text: /no answer read yet ·/ }))?.text).toBe(
      '1 changed since you answered · 1 with no answer read yet · 1 sent · 1 accepted in chat · 1 Claude replied · 1 left for later',
    )
    expect((await ui.find({ type: 'Text', text: /once Claude/ }))?.text).toBe(
      'An answer you sent from the page shows here once Claude has read it.',
    )
    expect(await ui.find({ type: 'Text', text: /Not sent/ })).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: /Claude replied/ }))?.text).toBe('✓ Claude replied · Picked: Warm')
    expect((await ui.find({ type: 'Text', text: /Sent to Claude/ }))?.text).toBe('◕ Sent to Claude · None of these')
    expect((await ui.find({ type: 'Text', text: /^○/ }))?.text).toBe('○ No answer read yet')
    expect((await ui.find({ type: 'Text', text: /^◐/ }))?.text).toBe(
      '◐ Changed since you answered: look again on the page · Picked: Round',
    )
    expect((await ui.find({ type: 'Text', text: /Left for later/ }))?.text).toBe('◷ Left for later')
    expect((await ui.find({ type: 'Text', text: /Film the fold/ }))?.text).toBe('Needs you · Film the fold')
    expect((await ui.find({ type: 'Text', text: /Its helper/ }))?.text).toBe('Stuck · Helper: Its helper')
    expect((await ui.find({ type: 'Text', text: /Agent tokens/ }))?.text).toBe('Agent tokens: At least 246k')
    expect((await ui.find({ type: 'Text', text: /^Money/ }))?.text).toBe('Money: Not recorded')
    expect((await ui.find({ type: 'Text', text: /Weekly/ }))?.text).toBe('Weekly limit used: 46%')
    expect(await ui.find({ type: 'Link' })).toBeDefined()
    expect(await ui.find({ type: 'Button' })).toBeUndefined()
    expect(await ui.find({ type: 'Input' })).toBeUndefined()
    await ui.unmount()
  }
})

test('a glance as a widget', async ($, on) => {
  mock.clock(on, { now: NOW })
  files(on, { 'supersteward/out/pane.json': JSON.stringify(RECORD) })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, placement: 'widget' } })
  expect((await ui.find({ type: 'Text' }))?.text).toBe(
    'Round 4 · 1 changed since you answered · 1 with no answer read yet · 1 sent · 1 accepted in chat · 1 Claude replied · 1 left for later',
  )
  await ui.unmount()
})

test('a round not on the page yet lists no decisions and says why', async ($, on) => {
  mock.clock(on, { now: NOW })
  files(on, { 'supersteward/out/pane.json': JSON.stringify({ ...RECORD, published: false, decisions: [] }) })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /isn't on/ }))?.text).toBe("This round isn't on the review page yet.")
  expect(await ui.find({ type: 'Text', text: /None in this round/ })).toBeUndefined()
  await ui.unmount()
  const glance = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, placement: 'widget' } })
  expect((await glance.find({ type: 'Text' }))?.text).toBe('Round 4 · Not on the review page yet')
  await glance.unmount()
})

test('a weekly figure from a week that has since reset is not shown as current', async ($, on) => {
  mock.clock(on, { now: NOW })
  files(on, { 'supersteward/out/pane.json': JSON.stringify({ ...RECORD, cost: { ...RECORD.cost, weeklyResets: '2026-12-08T09:00:00Z' } }) })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Weekly/ }))?.text).toBe('Weekly limit used: Not read since it reset')
  await ui.unmount()
})

test('with no record yet, it says so and where it looks', { options: { folder: 'review/' } }, async ($, on) => {
  mock.clock(on, { now: NOW })
  files(on, {})
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /No Supersteward record/ }))?.text).toBe(
    'No Supersteward record in review/out yet. Claude writes it when it builds or syncs the page.',
  )
  await ui.unmount()
})

test('a record it cannot use is named, never drawn as if it were fine', async ($, on) => {
  mock.clock(on, { now: NOW })
  files(on, { 'supersteward/out/pane.json': JSON.stringify({ ...RECORD, v: 2 }) })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Can't read/ }))?.text).toBe(
    "Can't read supersteward/out/pane.json: it is a record this pane doesn't know (version 2): update the pane",
  )
  expect(await ui.find({ type: 'Text', text: /Round 4/ })).toBeUndefined()
  await ui.unmount()
})

test('a new record shows within one poll, and an old one says how old', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const all: Files = { 'supersteward/out/pane.json': JSON.stringify(RECORD) }
  files(on, all)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  all['supersteward/out/pane.json'] = JSON.stringify({
    ...RECORD,
    updated: '2026-12-18T09:05:00Z',
    decisions: [{ ...RECORD.decisions[2], state: 'chat', outcome: 'Picked: Yes' }],
  })
  await clock.advance(5000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Accepted in chat/ }))?.text).toBe('◕ Accepted in chat · Picked: Yes')
  expect((await ui.find({ type: 'Text', text: /updated/i }))?.text).toMatch(/^Not updated since Dec 18, /)
  await ui.unmount()
})

test('a file it may not read is a failure, never "no record yet"', async ($, on) => {
  mock.clock(on, { now: NOW })
  on('fs.stat', (_, e) => ({ deny: `stat ${e.path} failed: EACCES` }))
  on('command.register', () => ({ value: { command: 'supersteward-pane' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Can't read/ }))?.text).toMatch(/^Can't read supersteward\/out\/pane\.json: .*EACCES/)
  expect(await ui.find({ type: 'Text', text: /No Supersteward record/ })).toBeUndefined()
  await ui.unmount()
})
