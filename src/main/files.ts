import { createReadStream } from 'node:fs'
import { open, readdir, stat, lstat, realpath, statfs } from 'node:fs/promises'
import { basename, extname, join, resolve, sep } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { Source, Draft, Tick } from '../shared/types'
import { worker, stopped } from './worker'

export const extensions = [
  'mp4',
  'm4v',
  'mov',
  'mkv',
  'avi',
  'mts',
  'm2ts',
  'ts',
  'webm',
  'mpg',
  'mpeg',
  'flv',
  'wmv',
  '3gp',
  'vob',
  'dav',
  'h264',
  'h265',
  'hevc',
  '264',
  '265',
]
const supported = new Set(extensions.map((x) => '.' + x))
export type Pending = Draft & { poster?: string; signature?: string }
export const dictKey = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path)
export const inside = (path: string, parent: string) =>
  dictKey(resolve(path) + sep).startsWith(dictKey(resolve(parent) + sep))
export const label = (p: string) => basename(p)
export function simpleError(e: unknown) {
  if (!(e instanceof Error)) return '操作失败，请重试。'
  const code = (e as NodeJS.ErrnoException).code
  if (code === 'ENOENT') return '找不到原片，请检查移动硬盘或重新定位。'
  if (code === 'ENOSPC' || code === 'SQLITE_FULL') return '磁盘空间不足，请清理可用空间后重试。'
  if (code === 'EACCES' || code === 'EPERM') return '没有读写权限，请检查文件权限。'
  if (code === 'EEXIST') return '此位置已有同名文件，请换一个保存位置。'
  return e.message || '操作失败，请重试。'
}
export async function digest(path: string) {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) h.update(chunk)
  return h.digest('hex')
}
export async function signature(path: string, size: number) {
  const file = await open(path, 'r')
  try {
    const h = createHash('sha256').update(String(size))
    const buffer = Buffer.alloc(65536)
    for (const from of new Set([0, Math.floor(size / 2), Math.max(0, size - buffer.length)])) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, from)
      h.update(buffer.subarray(0, bytesRead))
    }
    return h.digest('hex')
  } finally {
    await file.close()
  }
}
export async function agrees(s: Source) {
  try {
    const f = await stat(s.path)
    return (
      f.isFile() &&
      f.size === s.size &&
      Math.abs(f.mtimeMs - s.mtime) < 0.01 &&
      (!s.signature || (await signature(s.path, f.size)) === s.signature)
    )
  } catch {
    return false
  }
}
export async function freeSpace(root: string) {
  const d = await statfs(root)
  return d.bavail * d.bsize
}
export async function usage(path: string): Promise<number> {
  let size = 0
  for (const entry of await readdir(path, { withFileTypes: true }).catch(() => [])) {
    const file = join(path, entry.name)
    if (entry.isDirectory()) size += await usage(file)
    if (entry.isFile())
      size += await stat(file).then(
        (s) => s.size,
        () => 0,
      )
  }
  return size
}
export async function collect(
  paths: string[],
  cache: string,
  send: (action: Tick) => void,
  signal: AbortSignal,
) {
  const rows: Pending[] = [],
    seen = new Set<string>()
  let skipped = 0
  const folderOrder = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
  async function visit(file: string, direct = false): Promise<void> {
    if (signal.aborted) throw Error(stopped)
    if (inside(file, cache)) return
    let info
    try {
      info = await lstat(file)
      if (info.isSymbolicLink()) {
        skipped++
        return
      }
      if (info.isDirectory()) {
        const entries = await readdir(file, { withFileTypes: true })
        for (const item of entries.sort((a, b) => folderOrder.compare(a.name, b.name))) {
          if (item.name.startsWith('.') || item.name === '__MACOSX') continue
          if (item.isDirectory() || item.isSymbolicLink() || supported.has(extname(item.name).toLowerCase()))
            await visit(join(file, item.name))
        }
        return
      }
    } catch (e) {
      if (signal.aborted) throw e
      skipped++
      return
    }
    if (!info.isFile() || (!direct && !supported.has(extname(file).toLowerCase()))) return
    const path = await realpath(file).catch(() => file)
    if (inside(path, cache) || seen.has(dictKey(path))) return
    seen.add(dictKey(path))
    const row: Pending = { id: randomUUID(), path, name: label(path), mtime: info.mtimeMs, size: info.size }
    if (!info.size) row.error = '文件为空，无法分析。'
    rows.push(row)
    if (rows.length % 25 === 0) send({ type: 'scan', done: 0, total: rows.length, skipped })
  }
  for (const p of paths) await visit(p, true)
  const byId = new Map(rows.map((s) => [s.id, s]))
  let done = 0
  send({ type: 'scan', done, total: rows.length, skipped })
  const files = rows.filter((r) => !r.error)
  if (files.length) {
    const probe = async (group: Pending[]): Promise<void> => {
      try {
        await worker(
          { op: 'probe', files: group.map(({ id, path }) => ({ id, path })) },
          (msg) => {
            if (msg.type !== 'metadata') return
            const row = byId.get(msg.id)
            if (!row) return
            if (msg.error) row.error = msg.error
            else {
              const { poster, ...meta } = msg.info
              row.meta = meta
              row.poster = poster
            }
            done++
            if (done % 5 === 0 || done === files.length)
              send({ type: 'scan', done, total: rows.length, skipped })
          },
          signal,
        )
      } catch (e) {
        if (signal.aborted) throw e
        const left = group.filter((s) => !s.error && !s.meta)
        if (left.length > 1) {
          const split = Math.ceil(left.length / 2)
          await probe(left.slice(0, split))
          await probe(left.slice(split))
        } else if (left.length) left[0].error = simpleError(e)
      }
    }
    for (let i = 0; i < files.length; i += 250) await probe(files.slice(i, i + 250))
  }
  for (const row of files) {
    if (signal.aborted) throw Error(stopped)
    if (!row.error && row.meta) {
      try {
        row.signature = await signature(row.path, row.size)
      } catch (e) {
        row.error = simpleError(e)
      }
    }
  }
  return { rows, skipped }
}
