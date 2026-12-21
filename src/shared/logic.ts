import { type View, type Label, type Box, type Hit, type Source, vehicleLabels, names } from './types'

export function time(n: number, precise = false, hours = true) {
  if (!Number.isFinite(n)) return '—'
  const ms = Math.round(Math.max(0, n) * 1000)
  const sec = Math.floor(ms / 1000)
  const two = (v: number) => String(v).padStart(2, '0')
  const lead = hours || sec >= 3600 ? two(Math.floor(sec / 3600)) + ':' : ''
  return (
    lead +
    two(Math.floor((sec % 3600) / 60)) +
    ':' +
    two(sec % 60) +
    (precise ? '.' + String(ms % 1000).padStart(3, '0') : '')
  )
}
export function parseTime(value: string) {
  const v = value.trim().replaceAll('：', ':')
  if (!v) return undefined
  if (!/^(?:\d+:){0,2}\d+(?:\.\d{1,3})?$/.test(v)) return NaN
  const parts = v.split(':').map(Number)
  if (parts.slice(1).some((n) => n >= 60)) return NaN
  return parts.reduce((sum, n) => sum * 60 + n, 0)
}
export function readable(n: number) {
  if (!Number.isFinite(n) || n < 0) return '—'
  const unit = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  while (n >= 1024 && i < unit.length - 1) {
    n /= 1024
    i++
  }
  return (i === 0 ? n.toFixed(0) : n.toFixed(1)) + ' ' + unit[i]
}
export function wallClock(ms: number, t: number, date = true) {
  const d = new Date(ms + t * 1000)
  return Number.isFinite(d.getTime())
    ? d
        .toISOString()
        .substring(date ? 0 : 11, 19)
        .replace('T', ' ')
    : '—'
}
export function isVehicles(target: Label[]) {
  return target.length === vehicleLabels.length && vehicleLabels.every((l) => target.includes(l))
}
export function targetName(target: Label[]) {
  if (!target.length) return '全部'
  if (target.length === 1 && target[0] === 1) return '找人'
  if (isVehicles(target)) return '找车'
  return target.map((n) => names[n]).join('、')
}
/** A cue for following the selected object, never extrapolated into a gap. */
export function focusBox(hit: Hit | undefined, at: number): Box | undefined {
  if (!hit || hit.manual) return
  if (Math.abs(at - hit.shot) < 0.002) return hit.box
  if (at < hit.start || at > hit.end) return
  const next = hit.route.findIndex((p) => p[0] >= at)
  if (next < 0) return
  const b = hit.route[next]
  if (Math.abs(b[0] - at) < 0.002) return [b[1], b[2], b[3], b[4]]
  if (!next) return
  const a = hit.route[next - 1]
  const dt = b[0] - a[0]
  if (dt <= 0 || dt > 1.25) return
  const u = (at - a[0]) / dt
  return [1, 2, 3, 4].map((i) => a[i] + (b[i] - a[i]) * u) as Box
}
export function alternatives(hit: Hit) {
  return hit.original ? [] : hit.possible || []
}
export function uncertain(hit: Hit) {
  return !hit.original && (hit.weak || hit.labels.includes(9) || !!hit.possible?.length)
}
export function labelText(hit: Hit) {
  return (
    [...hit.labels.map((l) => names[l]), ...alternatives(hit).map((l) => '疑似' + names[l])].join(' · ') ||
    '手动记录'
  )
}
export function intersectsArea(row: Hit, rect: Box) {
  if (row.manual) return false
  const inside = ([l, u, r, b]: number[]) =>
    (l + r) / 2 >= rect[0] && (l + r) / 2 <= rect[2] && (u + b) / 2 >= rect[1] && (u + b) / 2 <= rect[3]
  if (inside(row.box)) return true
  for (let i = 0; i < row.route.length; i++) {
    const [t, x, y, r, b] = row.route[i]
    if (inside([x, y, r, b])) return true
    if (i === 0 || t - row.route[i - 1][0] > 1.25) continue
    // For a thin gate, successive samples can be on opposite sides. Clip
    // the segment between centres to the rectangle along both axes.
    const [, l, u, R, B] = row.route[i - 1]
    let enter = 0,
      leave = 1
    for (const [a, z, low, high] of [
      [(l + R) / 2, (x + r) / 2, rect[0], rect[2]],
      [(u + B) / 2, (y + b) / 2, rect[1], rect[3]],
    ]) {
      if (z === a) {
        if (a < low || a > high) leave = -1
        continue
      }
      const p = (low - a) / (z - a),
        q = (high - a) / (z - a)
      enter = Math.max(enter, Math.min(p, q))
      leave = Math.min(leave, Math.max(p, q))
    }
    if (enter <= leave) return true
  }
  return false
}
export function travelDirection(hit: Hit, source: Source): View['direction'] {
  const a = hit.route[0],
    b = hit.route.at(-1)
  if (!a || !b || a === b || hit.manual) return
  const dx = (b[1] + b[3] - a[1] - a[3]) / 2
  const dy = (b[2] + b[4] - a[2] - a[4]) / 2
  if (Math.hypot(dx, dy) < 0.02) return
  if (Math.abs(dx) * (source.meta?.width || 16) >= Math.abs(dy) * (source.meta?.height || 9))
    return dx < 0 ? 'left' : 'right'
  return dy < 0 ? 'up' : 'down'
}
export function filterHits(hits: Hit[], sources: Source[], view: View) {
  const from = parseTime(view.begin) ?? 0,
    to = parseTime(view.end) ?? Infinity
  const query = view.query.trim().toLocaleLowerCase()
  const map = new Map(sources.map((s, i) => [s.id, { s, i }]))
  const items = hits.filter((r) => {
    const entry = map.get(r.source)
    if (!entry || (view.source && r.source !== view.source) || r.dismissed !== (view.mode === 'dismissed'))
      return false
    if (view.target.length && !view.target.some((k) => r.labels.includes(k) || alternatives(r).includes(k)))
      return false
    if (view.movement === 'person' && !(r.labels.length === 1 && r.labels[0] === 1)) return false
    if (
      view.movement === 'rider' &&
      !(r.labels.includes(1) && r.labels.some((k) => k === 2 || k === 4 || k === 9))
    )
      return false
    if (view.direction && view.direction !== travelDirection(r, entry.s)) return false
    if (view.clockBegin != null || view.clockEnd != null) {
      const base = entry.s.clock
      if (
        base == null ||
        (view.clockBegin != null && base + r.end * 1000 < view.clockBegin) ||
        (view.clockEnd != null && base + r.start * 1000 >= view.clockEnd + 1000)
      )
        return false
    }
    if (
      (view.mode === 'star' && !r.star) ||
      (view.mode === 'weak' && !uncertain(r)) ||
      (view.mode === 'manual' && !r.manual)
    )
      return false
    if (['seen', 'new', 'check'].includes(view.mode) && r.review !== view.mode) return false
    if (!(r.end >= from && r.start <= to)) return false
    if (view.area && (view.area.source !== r.source || !intersectsArea(r, view.area.rect))) return false
    if (
      query &&
      ![entry.s.name, entry.s.alias, r.note, labelText(r)].join(' ').toLocaleLowerCase().includes(query)
    )
      return false
    return true
  })
  return items.sort((a, b) => {
    const A = map.get(a.source)!,
      B = map.get(b.source)!
    if (view.order === 'clock') {
      if (A.s.clock != null && B.s.clock != null)
        return A.s.clock - B.s.clock + (a.shot - b.shot) * 1000 || A.i - B.i || a.start - b.start
      if (A.s.clock != null) return -1
      if (B.s.clock != null) return 1
    }
    return (A.i - B.i || a.shot - b.shot || a.start - b.start) * (view.order === 'reverse' ? -1 : 1)
  })
}
export function percent(source: Source) {
  if (source.status === 'done') return 100
  return source.meta?.duration ? Math.min(99, Math.floor((100 * source.at) / source.meta.duration)) : 0
}
export function folderOf(path: string) {
  return path.split(/[\\/]/).at(-2) || ''
}
export function titleOf(s: Source) {
  if (s.alias) return s.alias
  const hash = /^([a-f0-9]{16,})([^.]*)\.[^.]+$/i.exec(s.name)
  if (hash)
    return [
      folderOf(s.path),
      hash[1].slice(0, 5) + (hash[2] || ''),
      s.meta?.height ? s.meta.height + 'p' : '',
    ]
      .filter(Boolean)
      .join(' · ')
  return s.name
}
export function shortTitle(s: Source) {
  const name = s.alias || s.name
  const hash = /^([a-f0-9]{16,})([^.]*)\.[^.]+$/i.exec(name)
  if (hash) return hash[1].slice(0, 4) + '…' + hash[1].slice(-3) + (hash[2] || '')
  const stem = name.replace(/\.[A-Za-z0-9]{2,5}$/, '')
  return stem.length > 15 ? stem.slice(0, 6) + '…' + stem.slice(-6) : stem
}
export const shotURL = (hit: Hit, full = false) =>
  `omni://desk/shot/${hit.source}/${hit.key}${full ? '' : '.small'}.jpg?v=${hit.shot}`
export const posterURL = (s: Source) => `omni://desk/poster/${s.id}?v=${s.revision}`
export const videoURL = (s: Source) => `omni://desk/film/${s.id}?v=${s.revision}`
export type WindowSegment = {
  source: string
  start: number
  end: number
  ids: string[]
  rank: number
}
/** Coalesce overlapping review windows on the same recording, independent of
 * capture order. Retain the operator's result order between distinct windows. */
export function playWindows(hits: Hit[], sources: Source[], pre: number, tail: number) {
  const limits = new Map(sources.map((s) => [s.id, s.meta?.duration || Infinity]))
  const windows: WindowSegment[] = []
  const sorted = hits
    .map((h, rank) => ({ h, rank }))
    .sort((a, b) => (a.h.source < b.h.source ? -1 : a.h.source > b.h.source ? 1 : a.h.start - b.h.start))
  for (const { h, rank } of sorted) {
    const limit = limits.get(h.source)
    if (!limit) continue
    const start = Math.max(0, h.start - pre)
    const end = Math.min(limit, Math.max(h.end + tail, h.start + 0.2))
    if (end <= start) continue
    const prev = windows.at(-1)
    if (prev && h.source === prev.source && start <= prev.end + 0.000001) {
      prev.end = Math.max(prev.end, end)
      prev.rank = Math.min(rank, prev.rank)
      prev.ids.push(h.id)
    } else windows.push({ start, end, source: h.source, rank, ids: [h.id] })
  }
  return windows.sort((a, b) => a.rank - b.rank)
}
