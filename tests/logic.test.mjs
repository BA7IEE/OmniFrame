import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function load(contents) {
  const built = await build({
    stdin: { contents, loader: 'ts', resolveDir: process.cwd() },
    platform: 'node',
    bundle: true,
    write: false,
    format: 'esm',
    target: 'node22',
  })
  return import(
    'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64')
  )
}
const {
  filterHits,
  initialView,
  vehicleLabels,
  time,
  parseTime,
  wallClock,
  targetName,
  focusBox,
  playWindows,
  readable,
  percent,
  Library,
  album,
} = await load(
  "export * from './src/shared/types';export * from './src/shared/logic';export * from './src/main/store';export * from './src/main/report'",
)
const sources = [
  { id: 'a', name: 'a.mp4', alias: '入口', clock: 10000 },
  { id: 'b', name: 'b.mp4', clock: 0 },
  { id: 'c', name: 'c.mp4' },
]
const hits = [
  { id: 'walking', labels: [1], start: 1, review: 'seen' },
  { id: 'car', labels: [3], start: 5, source: 'b', star: true, note: '红色' },
  { id: 'rider', labels: [1, 9], start: 10, route: [[10, 0.7, 0.7, 0.8, 0.8]], review: 'check' },
  { id: 'bus', labels: [6], start: 11, dismissed: true },
  { id: 'portrait', labels: [], start: 12, source: 'c', manual: true },
].map((v) => ({
  source: 'a',
  review: 'new',
  star: false,
  box: [0.1, 0.1, 0.2, 0.2],
  route: [],
  dismissed: false,
  note: '',
  shot: v.start + 0.5,
  end: v.start + 1,
  ...v,
}))
const filtered = (options) => filterHits(hits, sources, { ...initialView, ...options }).map((h) => h.id)
test('cards are ordered by the time printed on them, including overlapping movements', () => {
  const crossing = [
    { ...hits[0], start: 0, shot: 12, end: 14 },
    { ...hits[2], start: 3, shot: 5, end: 6 },
  ]
  assert.deepEqual(
    filterHits(crossing, sources, initialView).map((h) => h.shot),
    [5, 12],
  )
})

test('people, vehicles, riders, individual classes and dismissed records', () => {
  assert.deepEqual(filtered({ target: [1] }), ['walking', 'rider'])
  assert.deepEqual(filtered({ target: vehicleLabels }), ['rider', 'car'])
  assert.deepEqual(filtered({ target: [3, 8] }), ['car'])
  assert.deepEqual(filtered({ target: [6] }), [])
  assert.deepEqual(filtered({ mode: 'dismissed' }), ['bus'])
  assert.deepEqual(filtered({ mode: 'manual' }), ['portrait'])
  assert.deepEqual(filtered({ mode: 'weak' }), ['rider'])
  assert.equal(targetName([1]), '找人')
  assert.equal(targetName([...vehicleLabels].reverse()), '找车')
})
test('time overlap, location on path, notes, aliases and review states intersect', () => {
  assert.deepEqual(filtered({ begin: '1.6', end: '4' }), ['walking'])
  assert.deepEqual(filtered({ area: { source: 'a', rect: [0.65, 0.62, 0.95, 0.88] } }), ['rider'])
  assert.deepEqual(filtered({ source: 'b', target: [3], query: '红', mode: 'star' }), ['car'])
  assert.deepEqual(filtered({ query: '入口', mode: 'check' }), ['rider'])
  assert.deepEqual(filtered({ target: [1], mode: 'new' }), [])
  assert.deepEqual(filtered({ source: 'b', query: '入口' }), [])
})
test('defaults use source order, calibrated time puts unknown times last', () => {
  assert.deepEqual(filtered({}), ['walking', 'rider', 'car', 'portrait'])
  assert.deepEqual(filtered({ order: 'clock' }), ['car', 'walking', 'rider', 'portrait'])
  assert.deepEqual(filtered({ order: 'reverse' }), ['portrait', 'car', 'rider', 'walking'])
  assert.equal(wallClock(Date.UTC(2026, 0, 1, 23, 59, 59), 2), '2026-01-02 00:00:01')
})
test('variable frame time, duration, limits and progress', () => {
  for (const s of [0, 1.125, 65.99, 3602.019, 360001.981]) assert.equal(parseTime(time(s, true)), s)
  assert.equal(parseTime('1：02.02'), 62.02)
  assert.equal(parseTime(''), undefined)
  for (const bad of ['1:61', '-2', '1.2345', '2::1', '12:59:60', 'Infinity', '30秒'])
    assert.ok(Number.isNaN(parseTime(bad)))
  assert.equal(time(59.9999, true), '00:01:00.000')
  assert.equal(percent({ status: 'running', at: 3, meta: { duration: 2 } }), 99)
  assert.equal(percent({ status: 'done' }), 100)
  assert.equal(readable(1024), '1.0 KB')
})
test('closing mid-analysis preserves the task as paused and retains annotations', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'omni-store-'))
  const p = { id: 'p', name: 'test', rate: 5, view: initialView, created: 1 }
  const f = { id: 'f', batch: 'p', name: 'source', status: 'running', at: 3, meta: { duration: 10 } }
  let db = new Library(dir)
  db.transaction(() => {
    db.saveProject(p)
    db.saveSource(f)
    db.saveHit({ ...hits[1], id: 'f:1', batch: 'p', source: 'f' })
  })
  db.close()
  db = new Library(dir)
  const w = db.workspace('p', 'test')
  assert.equal(w.sources[0].status, 'paused')
  assert.equal(w.sources[0].at, 3)
  assert.equal(w.projects[0].starred, 1)
  assert.equal(w.hits[0].note, '红色')
  db.remove('p')
  assert.equal(db.workspace('', 'test').projects.length, 0)
  assert.equal(db.hit('f:1'), undefined)
  db.close()
})
test('target overlay follows nearby observations and hides in gaps', () => {
  const hit = {
    start: 1,
    shot: 1.2,
    end: 4,
    box: [0, 0.1, 0.2, 0.3],
    route: [
      [1, 0, 0, 0.2, 0.3],
      [2, 0.4, 0, 0.6, 0.3],
      [4, 0.7, 0.1, 0.9, 0.4],
    ],
  }
  assert.deepEqual(focusBox(hit, 1.2), hit.box)
  assert.deepEqual(focusBox(hit, 1.5), [0.2, 0, 0.4, 0.3])
  for (const t of [0, 2.1, 3, 4.1]) assert.equal(focusBox(hit, t), undefined)
  assert.equal(focusBox({ ...hit, manual: true }, 1.5), undefined)
})
test('credible alternative is discoverable until manually reviewed, always a single card', () => {
  const car = { ...hits[1], possible: [8] }
  for (const target of [[8], [3], [3, 8], vehicleLabels])
    assert.equal(filterHits([car], sources, { ...initialView, target }).length, 1)
  assert.equal(filterHits([car], sources, { ...initialView, query: '疑似卡车' }).length, 1)
  assert.equal(filterHits([{ ...car, original: [3] }], sources, { ...initialView, target: [8] }).length, 0)
})
test('quick person & rider choices combine with a camera, notes and other filters', () => {
  assert.deepEqual(filtered({ movement: 'person' }), ['walking'])
  assert.deepEqual(filtered({ movement: 'rider' }), ['rider'])
  assert.deepEqual(filtered({ movement: 'rider', target: vehicleLabels }), ['rider'])
  assert.deepEqual(filtered({ movement: 'rider', source: 'b' }), [])
})
test('calibrated filters include crossings at the window edge and skip unsynchronised files', () => {
  assert.deepEqual(filtered({ clockBegin: 0, clockEnd: 11000, order: 'clock' }), ['car', 'walking'])
  assert.deepEqual(filtered({ clockBegin: 12000 }), ['walking', 'rider'])
  assert.deepEqual(filtered({ clockBegin: 12001 }), ['rider'])
  const stamp = Date.UTC(2026, 11, 31, 23, 59, 58)
  const rows = filterHits(hits, [{ ...sources[0], clock: stamp }], {
    ...initialView,
    clockBegin: stamp + 2000,
    clockEnd: stamp + 5000,
  })
  assert.deepEqual(
    rows.map((h) => h.id),
    ['walking'],
  )
  assert.equal(wallClock(stamp, 2), '2027-01-01 00:00:00')
})
test('direction is based on the frame aspect ratio. Thin gates exclude gaps and manual shots', () => {
  const route = [
    [3, 0.12, 0.1, 0.22, 0.2],
    [3.25, 0.66, 0.76, 0.76, 0.86],
  ]
  const hit = { ...hits[0], route }
  const check = (row, opts, source = sources[0]) =>
    filterHits([row], [source], { ...initialView, ...opts }).length
  const gate = { area: { source: 'a', rect: [0.39, 0.4, 0.42, 0.49] } }
  assert.equal(check(hit, { ...gate, direction: 'right' }), 1)
  assert.equal(check(hit, { direction: 'down' }), 0)
  assert.equal(check(hit, { direction: 'down' }, { ...sources[0], meta: { width: 9, height: 16 } }), 1)
  assert.equal(check({ ...hit, route: [[1, ...route[0].slice(1)], route[1]] }, gate), 0)
  assert.equal(check({ ...hit, manual: true }, gate), 0)
  assert.equal(check({ ...hit, route: [[1, ...route[1].slice(1)], route[0]] }, { direction: 'left' }), 1)
  assert.equal(check({ ...hit, route: [] }, { direction: 'right' }), 0)
})
test('a failed import rolls the queued files and project out of memory with SQLite', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'omni-store-'))
  const db = new Library(dir)
  const p = { id: 'p', name: 'demo', rate: 5, created: 1, view: initialView }
  const f = { id: 'f', name: 'test.mp4', batch: 'p', status: 'queued', at: 0, meta: { duration: 2 } }
  db.saveProject(p)
  db.saveSource(f)
  db.workspace('p', 'test')
  assert.throws(() =>
    db.transaction(() => {
      db.saveProject({ ...p, id: 'q' })
      db.saveSource({ ...f, id: 'g', batch: 'q' })
      db.current = 'q'
      db.saveSource({ ...f, id: 'h', batch: 'missing' })
    }),
  )
  assert.deepEqual([...db.projects.keys()], ['p'])
  assert.deepEqual([...db.sources.keys()], ['f'])
  assert.equal(db.source('f').status, 'queued')
  assert.equal(db.current, 'p')
  db.close()
})
test('skip empty time once per recording. Overlap and playback padding never duplicate a window', () => {
  const list = [
    { ...hits[1], id: 'same-clock', start: 4, end: 6 },
    { ...hits[0], id: 'second', start: 21, end: 24 },
    { ...hits[0], id: 'first', start: 0, end: 3 },
    { ...hits[0], id: 'earlier', start: 4, end: 7 },
    { ...hits[0], id: 'nested', start: 4, end: 5 },
  ]
  const plan = playWindows(list, [{ ...sources[0], meta: { duration: 24 } }, sources[1]], 1, 2)
  assert.deepEqual(
    plan.map(({ source, start, end, ids }) => [source, start, end, ids]),
    [
      ['b', 3, 8, ['same-clock']],
      ['a', 20, 24, ['second']],
      ['a', 0, 9, ['first', 'earlier', 'nested']],
    ],
  )
  assert.equal(playWindows(list, sources, 0, 0).length, 4)
  assert.equal(playWindows([], sources, 1, 1).length, 0)
  assert.equal(playWindows([{ ...hits[0], start: 0, end: 0 }], sources, 0, 0)[0].end, 0.2)
})
test('portable photo list escapes notes and accepts only links to generated local files', () => {
  const s = { ...sources[0], name: '<&" 放映.mp4', path: 'do-not-export/path/original.mp4' }
  const h = { ...hits[0], note: '<script>alert(1)</script> & 带换行\n备注' }
  const entry = {
    key: '0001',
    picture: '抓拍\\0001_00-00-05-256.jpg',
    clip: '片段/0001_00-00-05-256.mp4',
    s,
    h,
  }
  const file = album('事故 <示范>', [entry], false)
  assert.ok(!file.includes('<script') && !file.includes('do-not-export') && !file.includes('http://'))
  assert.ok(
    file.includes('事故 &lt;示范&gt;') && file.includes('&lt;script&gt;') && file.includes('&amp; 带换行'),
  )
  assert.ok(file.includes('./%E6%8A%93%E6%8B%8D/0001_00-00-05-256.jpg'))
  assert.ok(file.includes('0001_00-00-05-256.mp4'))
  const skipped = album(
    'test',
    [{ ...entry, clip: 'javascript:anything', picture: '../../remote.jpg' }],
    true,
  )
  assert.ok(!skipped.includes('<img') && !skipped.includes('href=') && skipped.includes('未全部完成'))
})
