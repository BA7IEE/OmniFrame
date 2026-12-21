export const labels = [1, 2, 4, 3, 6, 8, 9] as const
export type Label = (typeof labels)[number]
export const names: Record<Label, string> = {
  1: '人',
  2: '自行车',
  4: '摩托车',
  3: '汽车',
  6: '公交车',
  8: '卡车',
  9: '两轮车待辨',
}
export const vehicleLabels: Label[] = [2, 4, 3, 6, 8, 9]
export type Rate = 0 | 2 | 5 | 10
export const rates: Record<Rate, string> = { 0: '逐帧', 2: '快速', 5: '标准', 10: '精细' }
export type Status = 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled'
export const states: Record<Status, string> = {
  queued: '排队中',
  running: '分析中',
  paused: '已暂停',
  done: '已完成',
  failed: '未完成',
  cancelled: '已取消',
}
export type Meta = {
  width: number
  height: number
  duration: number
  fps: number
  rotation: number
  codec: string
  frames: number
  audio: boolean
}
export type Draft = {
  id: string
  path: string
  name: string
  size: number
  mtime: number
  meta?: Meta
  error?: string
}
export type Source = Draft & {
  turn?: number
  batch: string
  alias: string
  rate: Rate
  status: Status
  at: number
  processed: number
  sha?: string
  phase?: string
  speed: number
  clock?: number
  signature?: string
  gaps: [number, number][]
  proxy?: boolean
  revision: number
  device?: string
}
export type Box = [number, number, number, number]
export type Hit = {
  id: string
  key: string
  source: string
  batch: string
  start: number
  end: number
  shot: number
  box: Box
  route: [number, ...Box][]
  labels: Label[]
  possible?: Label[]
  original?: Label[]
  weak: boolean
  peak: number
  manual?: boolean
  star: boolean
  note: string
  review: Review
  dismissed: boolean
}
export type Review = 'new' | 'seen' | 'check'
export type Mark = Partial<Pick<Hit, 'star' | 'note' | 'review' | 'labels' | 'dismissed'>> & {
  restoreLabels?: boolean
}
export const directions = { left: '向左', right: '向右', up: '向上', down: '向下' } as const
export const movementTypes = { person: '只标了人', rider: '人和两轮车同框' } as const
export type View = {
  target: Label[]
  direction?: keyof typeof directions
  movement?: keyof typeof movementTypes
  clockBegin?: number
  clockEnd?: number
  source: string
  mode: 'all' | Review | 'star' | 'weak' | 'dismissed' | 'manual'
  begin: string
  end: string
  area?: { source: string; rect: Box }
  query: string
  selected: string
  active: string
  at: number
  offset: number
  order: 'source' | 'clock' | 'reverse'
}
export const initialView: View = {
  target: [],
  source: '',
  mode: 'all',
  begin: '',
  end: '',
  query: '',
  selected: '',
  active: '',
  at: 0,
  offset: 0,
  order: 'source',
}
export type Batch = { id: string; name: string; created: number; view: View; rate: Rate }
export type Overview = Batch & {
  count: number
  done: number
  pending: number
  hits: number
  starred: number
  duration: number
}
export type Preferences = {
  threads: number
  accelerated: boolean
  rate: Rate
  pre: number
  tail: number
  muted: boolean
  volume: number
  playerWidth: number
  hideLibrary: boolean
  density: 'small' | 'medium' | 'large'
  crop: boolean
  showTarget: boolean
  speed: number
  loop: 'stop' | 'next' | 'loop' | 'full'
  theme: 'dark' | 'light' | 'system'
}
export const defaults: Preferences = {
  threads: 4,
  accelerated: true,
  rate: 5,
  pre: 3,
  tail: 2,
  muted: true,
  volume: 0.6,
  playerWidth: 45,
  hideLibrary: false,
  density: 'medium',
  crop: false,
  showTarget: true,
  speed: 1,
  loop: 'stop',
  theme: 'dark',
}
export type Workspace = {
  projects: Overview[]
  current: string
  sources: Source[]
  hits: Hit[]
  prefs: Preferences
  running?: { batch: string; name: string }
  version: string
}
export type Command = 'pause' | 'continue' | 'cancel' | 'retry' | 'first'
export type ExportRequest = {
  ids: string[]
  images: boolean
  originalSize?: boolean
  clips: boolean
  mergeClips?: boolean
  csv: boolean
  pre: number
  tail: number
}
export type Tick =
  | { type: 'source'; source: Source }
  | { type: 'events'; hits: Hit[] }
  | { type: 'reload' }
  | { type: 'shortcut'; key: string }
  | { type: 'scan'; done: number; total: number; skipped: number }
  | { type: 'drop'; rows: Draft[]; skipped: number }
  | { type: 'message'; text: string }
  | { type: 'export'; done: number; total: number; detail: string }
  | { type: 'proxy'; id: string; at: number }
export type Staged = { rows: Draft[]; skipped: number }
export type Methods = {
  workspace: (batch?: string) => Promise<Workspace>
  choose: (what: 'files' | 'folder') => Promise<Staged | null>
  stopScan: () => Promise<void>
  unstage: (ids: string[]) => Promise<void>
  import: (options: {
    ids: string[]
    turns?: Record<string, number>
    name: string
    batch?: string
    rate: Rate
    target: Label[]
  }) => Promise<string>
  command: (args: { id: string; all: boolean; action: Command }) => Promise<void>
  remember: (id: string, view: View) => Promise<void>
  preferences: (prefs: Preferences) => Promise<void>
  rename: (id: string, name: string) => Promise<void>
  editSource: (id: string, args: { alias: string; clock?: number }) => Promise<Source>
  remove: (batch: string, id?: string) => Promise<boolean>
  mark: (ids: string[], mark: Mark) => Promise<void>
  check: (id: string) => Promise<boolean>
  reveal: (id: string) => Promise<void>
  relink: (id: string) => Promise<Source | null>
  step: (id: string, at: number, direction: 1 | -1) => Promise<number>
  pin: (id: string, at: number, end?: number) => Promise<Hit>
  proxy: (id: string) => Promise<void>
  stopProxy: (id: string) => Promise<void>
  export: (
    request: ExportRequest,
  ) => Promise<{ path: string; total: number; errors: number; cancelled: boolean } | null>
  showExport: () => Promise<void>
  stopExport: () => Promise<void>
  stats: () => Promise<{ free: number; cache: number; core: number; location: string }>
  diagnose: () => Promise<string>
}
export type Api = Methods &
  import('./activation').LicenseAPI & {
    os: string
    on: (fn: (event: Tick) => void) => () => void
    flush: (id: string, view: View, pending?: { id: string; note: string }) => boolean
  }
declare global {
  interface Window {
    omni: Api
  }
}
