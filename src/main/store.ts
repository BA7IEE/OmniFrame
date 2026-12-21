import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import {
  defaults,
  type Workspace,
  type Batch,
  type Source,
  type Preferences,
  type Hit,
  type Overview,
} from '../shared/types'

export class Library {
  db: DatabaseSync
  projects = new Map<string, Batch>()
  sources = new Map<string, Source>()
  prefs: Preferences
  current: string
  cache: string
  constructor(public root: string) {
    this.cache = join(root, 'media')
    mkdirSync(this.cache, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(root, 'library.sqlite'))
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=5000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS prefs(name TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, file TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS events_project ON events(project);
      CREATE INDEX IF NOT EXISTS events_file ON events(file);
      CREATE INDEX IF NOT EXISTS files_project ON files(project);
      PRAGMA user_version=1;
    `)
    this.loadRows(true)
    this.prefs = { ...defaults, ...this.pref('settings') }
    this.current = this.pref('current') || ''
    if (!this.projects.has(this.current)) this.current = this.projects.keys().next().value || ''
  }
  private loadRows(startup = false) {
    this.projects.clear()
    this.sources.clear()
    for (const row of this.db.prepare('SELECT data FROM projects ORDER BY rowid DESC').all()) {
      const batch: Batch = JSON.parse(String(row.data))
      this.projects.set(batch.id, batch)
    }
    for (const row of this.db.prepare('SELECT data FROM files ORDER BY rowid').all()) {
      const s: Source = JSON.parse(String(row.data))
      if (startup && (s.status === 'running' || s.status === 'queued')) {
        s.status = 'paused'
        s.phase = ''
        s.speed = 0
        this.saveSource(s)
      } else this.sources.set(s.id, s)
    }
  }
  private pref(name: string) {
    const row = this.db.prepare('SELECT data FROM prefs WHERE name=?').get(name)
    return row && JSON.parse(String(row.data))
  }
  set(name: string, value: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)').run(name, JSON.stringify(value))
  }
  folder(id: string) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw Error('录像编号无效')
    return join(this.cache, id)
  }
  source(id: string) {
    const s = this.sources.get(id)
    if (!s) throw Error('找不到这份录像的记录')
    return s
  }
  batch(id: string) {
    const p = this.projects.get(id)
    if (!p) throw Error('任务已不存在')
    return p
  }
  files(id: string) {
    return Array.from(this.sources.values()).filter((f) => f.batch === id)
  }
  saveProject(p: Batch) {
    this.db
      .prepare('INSERT INTO projects VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
      .run(p.id, JSON.stringify(p))
    this.projects.set(p.id, p)
  }
  saveSource(s: Source) {
    this.db
      .prepare('INSERT INTO files VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
      .run(s.id, s.batch, JSON.stringify(s))
    this.sources.set(s.id, s)
  }
  saveHit(h: Hit) {
    this.db
      .prepare('INSERT INTO events VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
      .run(h.id, h.batch, h.source, JSON.stringify(h))
  }
  hit(id: string) {
    const row = this.db.prepare('SELECT data FROM events WHERE id=?').get(id)
    return row ? (JSON.parse(String(row.data)) as Hit) : undefined
  }
  keys(id: string) {
    return this.db
      .prepare('SELECT id FROM events WHERE file=?')
      .all(id)
      .map((r) => String(r.id).split(':')[1])
  }
  transaction<T>(work: () => T): T {
    const current = this.current
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      // SQLite may already have rolled back on disk I/O errors. Rebuild the
      // in-memory lists so a failed import never leaves a queued phantom file.
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      this.current = current
      this.loadRows()
      throw e
    }
  }
  remove(batch: string, id?: string) {
    if (id) {
      this.db.prepare('DELETE FROM files WHERE id=? AND project=?').run(id, batch)
      this.sources.delete(id)
    } else {
      this.db.prepare('DELETE FROM projects WHERE id=?').run(batch)
      this.projects.delete(batch)
      for (const s of this.files(batch)) this.sources.delete(s.id)
      if (this.current === batch) {
        this.current = this.summaries()[0]?.id || ''
        this.set('current', this.current)
      }
    }
  }
  summaries(): Overview[] {
    const stats = new Map(
      this.db
        .prepare(
          `SELECT project, count(*) AS n, sum(json_extract(data,'$.star')) AS stars
      FROM events WHERE NOT json_extract(data,'$.dismissed') GROUP BY project`,
        )
        .all()
        .map((z) => [String(z.project), z]),
    )
    return Array.from(this.projects.values(), (p) => {
      const files = this.files(p.id)
      const status = stats.get(p.id)
      return {
        ...p,
        count: files.length,
        hits: Number(status?.n || 0),
        starred: Number(status?.stars || 0),
        done: files.filter((s) => s.status === 'done').length,
        pending: files.filter((s) => s.status === 'queued' || s.status === 'running').length,
        duration: files.reduce((t, s) => t + (s.meta?.duration || 0), 0),
      }
    }).sort((a, b) => b.created - a.created)
  }
  workspace(batch: string | undefined, version: string): Workspace {
    if (batch && this.projects.has(batch) && batch !== this.current) {
      this.current = batch
      this.set('current', batch)
    }
    const sources = this.files(this.current)
    const hits = this.db
      .prepare('SELECT data FROM events WHERE project=? ORDER BY rowid')
      .all(this.current)
      .map((r) => JSON.parse(String(r.data)) as Hit)
    const active = Array.from(this.sources.values()).find((s) => s.status === 'running')
    return {
      current: this.current,
      projects: this.summaries(),
      sources,
      hits,
      prefs: this.prefs,
      version,
      running: active
        ? { batch: active.batch, name: this.projects.get(active.batch)?.name || '' }
        : undefined,
    }
  }
  close() {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    this.db.close()
  }
}
