// The record supersteward.py writes to out/pane.json at each build and sync, and what the pane keeps of it.
// test_supersteward.py checks that PaneRecord, PaneCost, PaneDecision and PaneWork name exactly the fields sync writes.

// Where each answer stands as Claude has read it. open: no answer read yet (one the reviewer sent may still be
// unread); changed: the card on the page changed since the answer, so it asks the reviewer again, as the page does.
export type PaneDecisionState = 'open' | 'sent' | 'chat' | 'settled' | 'later' | 'withdrawn' | 'conflict' | 'changed'

export type PaneDecision = { id: string; title: string; state: PaneDecisionState; outcome: string }

export type PaneWorkStatus = 'working' | 'waiting' | 'review' | 'stuck' | 'done'

export type PaneWork = { id: string; title: string; status: PaneWorkStatus; parent?: string }

export type PaneCost = {
  round: string
  tokens: number | null
  tokensMissing: number
  agentMinutes: number | null
  usd: number | null
  listUsd: number | null
  // This week's limit while its week lasts, and when it resets (an ISO time, or null when unknown).
  weekly: number | null
  weeklyResets: string | null
}

export type PaneRecord = {
  v: number
  updated: string
  round: { id: string; title: string }
  url: string | null
  // Whether this round is on the review page: before it is published, no decision is listed.
  published: boolean
  decisions: PaneDecision[]
  work: PaneWork[]
  cost: PaneCost
}

// What the pane last read: nothing there yet, a file it could not use (and why), or the record.
export type PaneRead =
  | { kind: 'none'; folder: string }
  | { kind: 'bad'; folder: string; why: string }
  | { kind: 'ok'; folder: string; record: PaneRecord }

declare module 'claude-code' {
  interface PluginState {
    'supersteward-pane': { read: Shaped<PaneRead>; minute: number }
  }
}
