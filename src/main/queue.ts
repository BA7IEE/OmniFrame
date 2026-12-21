import { join } from 'node:path'
import { unlink } from 'node:fs/promises'
import type { Library } from './store'
import type { Tick, Source, Hit, Command } from '../shared/types'
import { worker } from './worker'
import { agrees, freeSpace, simpleError } from './files'

// One background inference worker across all projects. Killing it never deletes
// the progress journal, and the next job starts only after the old one exits.
export class Queue {
  #active?: { id: string; abort: AbortController }
  #closing = false
  #first = ''
  constructor(
    private db: Library,
    private send: (event: Tick) => void,
  ) {}
  update(s: Source) {
    this.db.saveSource(s)
    this.send({ type: 'source', source: s })
  }
  async pump() {
    if (this.#active || this.#closing) return
    const waiting = Array.from(this.db.sources.values()).filter((s) => s.status === 'queued')
    const s = waiting.find((f) => f.id === this.#first) || waiting[0]
    if (!s) return
    this.#first = ''
    const abort = new AbortController()
    this.#active = { id: s.id, abort }
    const dir = this.db.folder(s.id)
    try {
      s.status = 'running'
      s.phase = '核验原片'
      s.speed = 0
      delete s.error
      this.update(s)
      if (!(await agrees(s))) throw Error('原片已移动或有变化，请重新定位原片。')
      const free = await freeSpace(this.db.cache)
      if (free < 128 * 1024 ** 2) throw Error('剩余磁盘空间不足 128 MB，请腾出空间后继续。')
      if (abort.signal.aborted || this.#closing) return
      const known = this.db.keys(s.id)
      let finished = false
      const acceleratorCache =
        this.db.prefs.accelerated &&
        free > 1024 ** 3 &&
        process.platform === 'darwin' &&
        process.arch === 'arm64'
          ? join(this.db.root, 'model-cache')
          : undefined
      await worker(
        {
          op: 'analyze',
          path: s.path,
          rate: s.rate,
          turn: s.turn,
          sha: s.sha,
          folder: dir,
          known,
          threads: this.db.prefs.threads,
          acceleratorCache,
        },
        (m) => {
          if (this.#closing || abort.signal.aborted) return
          switch (m.type) {
            case 'hash':
              s.sha = m.sha
              break
            case 'phase':
              s.phase = m.name
              break
            case 'progress':
              s.at = m.at
              s.processed = m.frames
              s.speed = m.speed
              s.device = m.device || s.device
              break
            case 'gap':
              if (!s.gaps.some(([a, b]) => a === m.start && b === m.end)) s.gaps.push([m.start, m.end])
              break
            case 'event': {
              const hit: Hit = {
                ...m.event,
                id: s.id + ':' + m.event.key,
                batch: s.batch,
                source: s.id,
                review: 'new',
                note: '',
                star: false,
                dismissed: false,
              }
              const saved = this.db.hit(hit.id)
              const result = saved || hit
              this.db.saveHit(result)
              this.send({ type: 'events', hits: [result] })
              return
            }
            case 'done':
              if (s.meta) {
                s.meta.duration = m.at
                s.meta.frames = m.frames
              }
              s.at = m.at
              s.processed = m.frames
              finished = true
              break
            default:
              return
          }
          this.update(s)
        },
        abort.signal,
      )
      if (!finished) throw Error('未读到录像结尾，进度已保存。')
      if (this.#closing || abort.signal.aborted) return
      s.status = 'done'
      s.speed = 0
      s.phase = ''
      this.update(s)
      await unlink(join(dir, 'observations.ndjson')).catch(() => {})
    } catch (error) {
      if (!abort.signal.aborted && !this.#closing && this.db.sources.has(s.id)) {
        s.error = simpleError(error)
        s.status = 'failed'
        s.speed = 0
        s.phase = ''
        try {
          this.update(s)
        } catch {
          this.send({ type: 'message', text: s.error })
        }
      }
    } finally {
      this.#active = undefined
      if (!this.#closing) queueMicrotask(() => void this.pump())
    }
  }
  stop(id: string) {
    if (this.#active?.id === id) this.#active.abort.abort()
  }
  command(id: string, all: boolean, action: Command) {
    const selected = all ? this.db.files(id) : [this.db.source(id)]
    for (const s of selected) {
      const busy = s.status === 'queued' || s.status === 'running'
      if (s.status === 'done') continue
      if ((action === 'pause' && busy) || (action === 'cancel' && (busy || s.status === 'paused'))) {
        this.stop(s.id)
        s.status = action === 'pause' ? 'paused' : 'cancelled'
        s.phase = ''
        s.speed = 0
      } else if (
        (action === 'retry' && (s.status === 'failed' || s.status === 'cancelled')) ||
        (action === 'continue' && (s.status === 'paused' || s.status === 'cancelled')) ||
        (action === 'first' && !all && s.status !== 'running')
      ) {
        if (action === 'first') this.#first = s.id
        s.status = 'queued'
        s.phase = ''
        delete s.error
      } else continue
      this.update(s)
    }
    void this.pump()
  }
  pauseAll() {
    this.#active?.abort.abort()
    for (const s of this.db.sources.values()) {
      if (s.status !== 'running' && s.status !== 'queued') continue
      s.status = 'paused'
      s.speed = 0
      s.phase = ''
      this.update(s)
    }
  }
  close() {
    this.#closing = true
    this.#active?.abort.abort()
  }
}
