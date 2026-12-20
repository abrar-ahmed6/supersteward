// The record supersteward.py writes to out/pane.json at each build and sync, and what the pane keeps of it.
// test_supersteward.py checks that PaneRecord names exactly the fields sync writes.

export type PaneDecisionState = 'open' | 'sent' | 'chat' | 'settled' | 'later' | 'withdrawn' | 'conflict'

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
  weekly: number | null
}

export type PaneRecord = {
  v: number
  updated: string
  round: { id: string; title: string }
  url: string | null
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
