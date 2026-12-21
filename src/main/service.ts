import { app, dialog, shell, type BrowserWindow } from 'electron'
import { availableParallelism } from 'node:os'
import { join, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import { stat, realpath, open, mkdir, writeFile, rm, unlink } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { Library } from './store'
import { Queue } from './queue'
import { worker, stopped, stopAll } from './worker'
import { Delivery } from './export'
import {
  collect,
  dictKey,
  usage,
  freeSpace,
  digest,
  signature,
  agrees,
  inside,
  extensions,
  simpleError,
  type Pending,
} from './files'
import {
  labels,
  initialView,
  rates,
  type Hit,
  type Label,
  type Methods,
  type Tick,
  type Source,
  type Staged,
  type View,
  type Preferences,
  type Mark,
} from '../shared/types'
import { parseTime } from '../shared/logic'

const validLabels = (keys: Label[]) =>
  Array.isArray(keys) && keys.length <= labels.length && keys.every((k) => labels.includes(k))
const clean = (value: string, length = 80) =>
  String(value || '')
    .replace(/[\x00-\x1f]/g, ' ')
    .trim()
    .slice(0, length)
const bounded = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
function validateView(view: View): View {
  if (
    !validLabels(view.target) ||
    !['source', 'clock', 'reverse'].includes(view.order) ||
    !['all', 'new', 'seen', 'check', 'star', 'weak', 'dismissed', 'manual'].includes(view.mode)
  )
    throw Error('筛选条件无效')
  if (
    view.area &&
    (!Array.isArray(view.area.rect) ||
      view.area.rect.length !== 4 ||
      !view.area.rect.every((v) => bounded(v, 0, 1)))
  )
    throw Error('选区无效')
  const num = (value: string) => (Number.isFinite(parseTime(value)) ? value : '')
  const wall = (value?: number) =>
    value != null && bounded(value, -2208988800000, 32503680000000) ? value : undefined
  return {
    target: [...new Set(view.target)],
    direction:
      view.direction && ['up', 'left', 'right', 'down'].includes(view.direction) ? view.direction : undefined,
    movement: view.movement && ['person', 'rider'].includes(view.movement) ? view.movement : undefined,
    clockBegin: wall(view.clockBegin),
    clockEnd: wall(view.clockEnd),
    order: view.order,
    mode: view.mode,
    source: clean(view.source),
    area: view.area && { source: clean(view.area.source), rect: view.area.rect },
    begin: num(view.begin),
    end: num(view.end),
    query: clean(view.query, 160),
    active: clean(view.active),
    selected: clean(view.selected, 128),
    at: bounded(view.at, 0, 1e10) ? view.at : 0,
    offset: bounded(view.offset, 0, 1e9) ? view.offset : 0,
  }
}
function validatePrefs(p: Preferences) {
  if (
    !Number.isInteger(p.rate) ||
    !Object.hasOwn(rates, p.rate) ||
    ![p.accelerated, p.muted, p.hideLibrary, p.crop, p.showTarget].every((x) => typeof x === 'boolean') ||
    !bounded(p.pre, 0, 30) ||
    !bounded(p.tail, 0, 30) ||
    !bounded(p.threads, 1, 8) ||
    !Number.isInteger(p.threads) ||
    !bounded(p.speed, 0.125, 8) ||
    !bounded(p.volume, 0, 1) ||
    !bounded(p.playerWidth, 30, 75) ||
    !['dark', 'system', 'light'].includes(p.theme) ||
    !['small', 'medium', 'large'].includes(p.density) ||
    !['loop', 'stop', 'full', 'next'].includes(p.loop)
  )
    throw Error('设置参数无效')
}
function validateMark(data: Mark): Mark {
  const mark: Mark = {}
  if (typeof data.note === 'string') mark.note = data.note.slice(0, 2000)
  if (typeof data.dismissed === 'boolean') mark.dismissed = data.dismissed
  if (typeof data.star === 'boolean') mark.star = data.star
  if (data.review && ['seen', 'new', 'check'].includes(data.review)) mark.review = data.review
  if (data.labels && validLabels(data.labels)) mark.labels = [...new Set(data.labels)]
  return mark
}

export class Service {
  db: Library
  queue: Queue
  export: Delivery
  private draft = new Map<string, Pending>()
  private scanning?: AbortController
  private proxies = new Map<string, AbortController>()
  private pinning = new Set<string>()
  private closing = false
  constructor(
    public window: () => BrowserWindow,
    public send: (event: Tick) => void,
    private permitted: () => boolean,
  ) {
    this.db = new Library(join(app.getPath('userData'), 'OmniFrame'))
    this.queue = new Queue(this.db, send)
    this.export = new Delivery(this.db, send, window, permitted)
  }
  async stage(paths: string[]): Promise<Staged> {
    if (!this.permitted()) throw Error('请先激活万帧。')
    if (this.scanning) throw Error('正在读取录像，请稍候。')
    const ctrl = new AbortController()
    this.scanning = ctrl
    try {
      const data = await collect(paths, this.db.cache, this.send, ctrl.signal)
      const rows = data.rows.map((item) => {
        this.draft.set(item.id, item)
        const { signature, poster, ...draft } = item
        return draft
      })
      return { rows, skipped: data.skipped }
    } finally {
      this.scanning = undefined
    }
  }
  thumbnail(id: string) {
    return this.draft.get(id)?.poster
  }
  private async add(options: Parameters<Methods['import']>[0]) {
    const { ids, rate, target } = options
    if (!validLabels(target) || ![0, 2, 5, 10].includes(rate)) throw Error('分析参数有误')
    const project = options.batch
      ? this.db.batch(options.batch)
      : {
          id: randomUUID(),
          created: Date.now(),
          name: clean(options.name) || '未命名任务',
          rate,
          view: { ...initialView, target },
        }
    const paths = new Set(this.db.files(project.id).map((s) => dictKey(s.path)))
    const files: Source[] = []
    try {
      for (const id of new Set(ids)) {
        const pending = this.draft.get(id)
        if (!pending?.meta || pending.error || paths.has(dictKey(pending.path))) continue
        const { poster, ...file } = pending
        const turn = options.turns?.[id] ?? 0
        if (![0, 90, 180, 270].includes(turn)) throw Error('画面方向无效')
        const meta = { ...pending.meta }
        if (turn % 180) [meta.width, meta.height] = [meta.height, meta.width]
        const source: Source = {
          ...file,
          meta,
          turn,
          alias: '',
          batch: project.id,
          rate,
          processed: 0,
          at: 0,
          speed: 0,
          status: 'queued',
          revision: 0,
          gaps: [],
        }
        if (!(await agrees(source))) throw Error(file.name + ' 已发生变化，请重新导入。')
        const dir = this.db.folder(id)
        await mkdir(dir, { mode: 0o700 })
        files.push(source)
        if (poster) await writeFile(join(dir, 'poster.jpg'), Buffer.from(poster, 'base64'), { flag: 'wx' })
        paths.add(dictKey(file.path))
      }
      if (!this.permitted()) throw Error('请先激活万帧。')
      if (!files.length) throw Error('没有新增的可用录像，请检查是否重复导入。')
      this.db.transaction(() => {
        if (!options.batch) this.db.saveProject(project)
        for (const s of files) this.db.saveSource(s)
        this.db.set('current', project.id)
      })
      this.db.current = project.id
      for (const id of ids) this.draft.delete(id)
      void this.queue.pump()
      return project.id
    } catch (e) {
      for (const s of files) {
        if (!this.db.sources.has(s.id)) await rm(this.db.folder(s.id), { force: true, recursive: true })
      }
      throw e
    }
  }

  private remember(id: string, view: View) {
    const batch = this.db.projects.get(id)
    if (!batch) return
    const next = validateView(view)
    const belongs = (key: string) => this.db.sources.get(key)?.batch === id
    if (next.source && !belongs(next.source)) next.source = ''
    if (next.area && !belongs(next.area.source)) next.area = undefined
    if (next.active && !belongs(next.active)) {
      next.active = next.selected = ''
      next.at = next.offset = 0
    }
    this.db.saveProject({ ...batch, view: next })
  }
  flush(id: string, view: View, pending?: { id: string; note: string }) {
    if (id !== this.db.current || !this.db.projects.has(id)) return false
    this.db.transaction(() => {
      this.remember(id, view)
      if (pending && typeof pending.note === 'string' && typeof pending.id === 'string') {
        const h = this.db.hit(pending.id)
        if (h?.batch === id) this.db.saveHit({ ...h, note: pending.note.slice(0, 2000) })
      }
    })
    return true
  }
  private async relocate(s: Source) {
    if (s.status === 'running') throw Error('请先暂停该录像的分析。')
    const result = await dialog.showOpenDialog(this.window(), {
      title: '重新定位原片，核对后才会关联',
      properties: ['openFile'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const path = await realpath(result.filePaths[0])
    const info = await stat(path)
    if (
      inside(path, this.db.cache) ||
      info.size !== s.size ||
      !s.signature ||
      (await signature(path, info.size)) !== s.signature
    )
      throw Error('选中的文件与原片不符，未更改关联。请核对文件内容。')
    const sha = await digest(path)
    if (s.sha && s.sha !== sha) throw Error('文件校验值与原片不同，未更改关联。')
    if (!s.sha) {
      const confirm = await dialog.showMessageBox(this.window(), {
        type: 'warning',
        message: '尚未完成过整份原片校验',
        detail: '文件大小和分段指纹一致，但无法核对整份原片。请确认选中的录像来源可靠。',
        buttons: ['取消', '确认关联'],
        defaultId: 0,
        cancelId: 0,
      })
      if (confirm.response !== 1) return null
    }
    if (!this.permitted() || !this.db.sources.has(s.id)) return null
    s.path = path
    s.name = basename(path)
    s.mtime = info.mtimeMs
    s.sha = sha
    s.revision++
    this.queue.update(s)
    return s
  }

  private async remove(batch: string, id?: string) {
    const project = this.db.batch(batch)
    const files = id ? [this.db.source(id)] : this.db.files(batch)
    if (files.some((f) => f.batch !== batch)) throw Error('任务与录像不对应')
    if (this.export.controller || files.some((f) => this.pinning.has(f.id) || this.proxies.has(f.id)))
      throw Error('请先完成或中止导出、保存和兼容回放处理。')
    const count = files.reduce((n, s) => n + this.db.keys(s.id).length, 0)
    const question = await dialog.showMessageBox(this.window(), {
      type: 'warning',
      title: '移除本机记录',
      message: id ? '从任务移除这份录像？' : '删除整个任务？',
      detail: `${id ? files[0].name : project.name}\n将删除 ${files.length} 份录像对应的本机分析记录、${count} 张抓拍及其备注和缓存。保留原始录像和已经导出的文件。`,
      buttons: ['取消', id ? '移除记录' : '删除任务'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (question.response !== 1 || !this.permitted()) return false
    for (const s of files) this.queue.stop(s.id)
    const removeProject = !id || this.db.files(batch).length === 1
    this.db.remove(batch, removeProject ? undefined : id)
    if (!removeProject) {
      if (project.view.source === id || project.view.active === id || project.view.area?.source === id) {
        project.view = { ...initialView, target: project.view.target }
        this.db.saveProject(project)
      }
    }
    for (const s of files)
      await rm(this.db.folder(s.id), { force: true, recursive: true, maxRetries: 4, retryDelay: 180 })
    return true
  }

  private async step(s: Source, at: number, direction: 1 | -1) {
    if (!bounded(at, 0, 1e10) || ![1, -1].includes(direction)) throw Error('时间不正确')
    const path = join(this.db.folder(s.id), 'timeline.bin')
    if (existsSync(path)) {
      const file = await open(path, 'r')
      try {
        const count = Math.floor((await file.stat()).size / 8)
        const buffer = Buffer.alloc(8)
        async function read(i: number) {
          const r = await file.read(buffer, 0, 8, i * 8)
          if (r.bytesRead !== 8) throw Error('正在重建帧索引，请稍后再试。')
          return buffer.readDoubleLE()
        }
        if (count && (s.status === 'done' || at + 0.0001 < (await read(count - 1)))) {
          let lo = 0,
            hi = count
          const target = at + 0.0001
          while (lo < hi) {
            const j = Math.floor((lo + hi) / 2)
            if ((await read(j)) <= target) lo = j + 1
            else hi = j
          }
          return await read(Math.min(count - 1, Math.max(0, lo + (direction === 1 ? 0 : -2))))
        }
      } finally {
        await file.close()
      }
    }
    if (!(await agrees(s))) throw Error('找不到对应原片。')
    let next = at
    await worker({ op: 'step', path: s.path, at, direction }, (m) => {
      if (m.type === 'step') next = m.at
    })
    return next
  }

  private async pin(id: string, at: number, end?: number) {
    const s = this.db.source(id)
    if (this.pinning.has(id)) throw Error('正在保存上一条记录。')
    if (
      !bounded(at, 0, s.meta?.duration || 1e10) ||
      (end != null && !bounded(end, at, s.meta?.duration || 1e10))
    )
      throw Error('请检查选段起止时间')
    this.pinning.add(id)
    try {
      if (!(await agrees(s))) throw Error('请先定位原片。')
      const key = randomUUID()
      const path = join(this.db.folder(id), key + '.jpg')
      let t = at
      await worker(
        {
          op: 'snapshot',
          path: s.path,
          at,
          out: path,
          turn: s.turn,
          thumbnail: join(this.db.folder(id), key + '.small.jpg'),
        },
        (m) => {
          if (m.type === 'saved') t = m.at
        },
      )
      const hit: Hit = {
        key,
        id: id + ':' + key,
        source: id,
        batch: s.batch,
        start: t,
        end: Math.max(t, end || 0),
        shot: t,
        box: [0, 0, 1, 1],
        route: [],
        labels: [],
        peak: 0,
        weak: false,
        manual: true,
        star: true,
        review: 'seen',
        note: '',
        dismissed: false,
      }
      this.db.saveHit(hit)
      this.send({ type: 'events', hits: [hit] })
      return hit
    } finally {
      this.pinning.delete(id)
    }
  }
  async preview(s: Source) {
    if (this.proxies.has(s.id)) throw Error('正在生成兼容回放。')
    if (!(await agrees(s))) throw Error('请先定位原片。')
    const ctrl = new AbortController()
    this.proxies.set(s.id, ctrl)
    const dir = this.db.folder(s.id),
      out = join(dir, 'preview.mp4')
    try {
      if (s.proxy && existsSync(out)) throw Error('兼容回放也无法播放，请检查原片编码或文件完整性。')
      if (!existsSync(out))
        await worker(
          { op: 'convert', path: s.path, out, rotation: s.meta?.rotation, limit: 1920 },
          (m) => {
            if (m.type === 'converting') this.send({ type: 'proxy', id: s.id, at: m.at })
          },
          ctrl.signal,
        )
      if (!this.closing) {
        s.proxy = true
        s.revision++
        this.queue.update(s)
      }
    } finally {
      this.proxies.delete(s.id)
      await unlink(join(dir, 'preview.part')).catch(() => {})
    }
  }

  methods: Methods = {
    workspace: async (id) => this.db.workspace(id, app.getVersion()),
    choose: async (what) => {
      const options = await dialog.showOpenDialog(
        this.window(),
        what === 'folder'
          ? { title: '选取录像文件夹（包含子文件夹）', properties: ['openDirectory'] }
          : {
              title: '选取一份或多份录像',
              properties: ['openFile', 'multiSelections'],
              filters: [
                { name: '录像文件', extensions },
                { name: '所有文件', extensions: ['*'] },
              ],
            },
      )
      if (options.canceled || !options.filePaths.length) return null
      return this.stage(options.filePaths)
    },
    stopScan: async () => {
      this.scanning?.abort()
    },
    unstage: async (ids) => {
      for (const id of ids) this.draft.delete(id)
    },
    import: (opts) => this.add(opts),
    command: async ({ id, all, action }) => this.queue.command(id, all, action),
    remember: async (id, view) => this.remember(id, view),
    preferences: async (p) => {
      validatePrefs(p)
      this.db.set('settings', p)
      this.db.prefs = p
    },
    rename: async (id, name) => {
      const project = this.db.batch(id)
      if (!clean(name)) throw Error('任务名不能为空')
      project.name = clean(name)
      this.db.saveProject(project)
    },
    editSource: async (id, { alias, clock }) => {
      const s = this.db.source(id)
      if (clock !== undefined && !bounded(clock, -2208988800000, 32503680000000))
        throw Error('拍摄时间不正确')
      s.alias = clean(alias)
      s.clock = clock
      this.queue.update(s)
      return s
    },
    remove: (batch, id) => this.remove(batch, id),
    mark: async (ids, mark) => {
      const update = validateMark(mark)
      const hits: Hit[] = []
      this.db.transaction(() => {
        for (const id of new Set(ids)) {
          const hit = this.db.hit(id)
          if (!hit) continue
          if (mark.restoreLabels === true && hit.original) {
            hit.labels = hit.original
            delete hit.original
          } else if (update.labels && !hit.original) hit.original = hit.labels
          Object.assign(hit, update)
          this.db.saveHit(hit)
          hits.push(hit)
        }
      })
      this.send({ type: 'events', hits })
    },
    check: async (id) => agrees(this.db.source(id)),
    reveal: async (id) => {
      const s = this.db.source(id)
      if (!(await agrees(s))) throw Error('原片已移动或发生变化，请重新定位。')
      shell.showItemInFolder(s.path)
    },
    relink: (id) => this.relocate(this.db.source(id)),
    step: (id, t, direction) => this.step(this.db.source(id), t, direction),
    pin: (id, t, end) => this.pin(id, t, end),
    proxy: (id) => this.preview(this.db.source(id)),
    stopProxy: async (id) => {
      this.proxies.get(id)?.abort()
    },
    export: (req) => this.export.start(req),
    stopExport: async () => this.export.stop(),
    showExport: () => this.export.open(),
    stats: async () => ({
      free: await freeSpace(this.db.root),
      cache: await usage(this.db.cache),
      core: availableParallelism(),
      location: this.db.root,
    }),
    diagnose: async () => {
      let result = ''
      await worker({ op: 'health' }, (m) => {
        if (m.type === 'healthy') result = '识别模型、H.264 与 H.265 解码、短片编码均可用。'
      })
      if (!result) throw Error('本机自检未完成')
      return result
    },
  }
  async dropped(paths: string[]) {
    try {
      this.send({ type: 'drop', ...(await this.stage(paths)) })
    } catch (e) {
      this.send({ type: 'message', text: simpleError(e) === stopped ? '已停止读取' : simpleError(e) })
    }
  }
  suspend() {
    this.scanning?.abort()
    this.draft.clear()
    this.queue.pauseAll()
    this.export.stop()
    for (const c of this.proxies.values()) c.abort()
    stopAll()
  }
  close() {
    if (this.closing) return
    this.closing = true
    this.scanning?.abort()
    this.queue.close()
    this.export.stop()
    for (const c of this.proxies.values()) c.abort()
    stopAll()
    this.db.close()
  }
}
