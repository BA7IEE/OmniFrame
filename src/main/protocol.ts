import { app, type Session } from 'electron'
import { join, extname } from 'node:path'
import { createReadStream } from 'node:fs'
import { stat, readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import type { Library } from './store'
import { agrees } from './files'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.woff2': 'font/woff2',
}
const csp =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'"
const status = (n: number) => new Response(null, { status: n })
const base = 'omni://desk/'
export function serve(
  s: Session,
  allowed: () => Library | undefined,
  thumbnail: (id: string) => string | undefined,
) {
  s.setPermissionRequestHandler((_a, _b, reply) => reply(false))
  s.setPermissionCheckHandler(() => false)
  s.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] },
    (_details, reply) => reply({ cancel: true }),
  )
  s.on('will-download', (e) => e.preventDefault())
  s.protocol.handle('omni', async (req) => {
    if (!req.url.startsWith(base) || !['GET', 'HEAD'].includes(req.method)) return status(403)
    const url = new URL(req.url)
    const file = url.pathname.slice(1) || 'index.html'
    try {
      if (file === 'index.html' || /^assets\/[\w.-]+\.(?:js|css|svg|png|jpg|woff2)$/.test(file)) {
        const data = await readFile(join(app.getAppPath(), 'dist/ui', file))
        return new Response(new Uint8Array(data), {
          headers: {
            'Content-Type': types[extname(file)],
            'Content-Security-Policy': csp,
            'X-Content-Type-Options': 'nosniff',
          },
        })
      }
      const db = allowed()
      if (!db) return status(403)
      const draft = /^draft\/([a-f0-9-]{36})$/.exec(file)
      if (draft) {
        const jpeg = thumbnail(draft[1])
        if (!jpeg) return status(404)
        return new Response(new Uint8Array(Buffer.from(jpeg, 'base64')), {
          headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' },
        })
      }
      const match = /^(poster|film|shot)\/([a-f0-9-]{36})(?:\/([0-9a-f-]+(?:\.small)?\.jpg))?$/.exec(file)
      if (!match) return status(404)
      const [, type, id, key] = match
      const item = db.sources.get(id)
      if (!item) return status(404)
      if (type !== 'film') {
        const img = type === 'poster' ? 'poster.jpg' : key
        if (!img) return status(404)
        return new Response(new Uint8Array(await readFile(join(db.folder(id), img))), {
          headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=900' },
        })
      }
      if (!(await agrees(item))) return status(410)
      const path = item.proxy ? join(db.folder(id), 'preview.mp4') : item.path
      const total = (await stat(path)).size
      const range = req.headers.get('Range')
      const m = /^bytes=(\d*)-(\d*)$/i.exec(range || '')
      const invalid = () =>
        new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } })
      if (range && (!m || (!m[1] && !m[2]))) return invalid()
      const start = m ? (m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]))) : 0
      const end = m?.[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        start > end ||
        start >= total
      )
        return invalid()
      const headers: Record<string, string> = {
        'Content-Type': types[extname(path).toLowerCase()] || 'video/mp4',
        'Content-Length': String(end - start + 1),
        'Cache-Control': 'no-store',
        'Accept-Ranges': 'bytes',
      }
      if (m) headers['Content-Range'] = `bytes ${start}-${end}/${total}`
      if (req.method === 'HEAD') return new Response(null, { status: m ? 206 : 200, headers })
      const input = createReadStream(path, { start, end })
      const abort = () => input.destroy()
      req.signal.addEventListener('abort', abort, { once: true })
      input.once('close', () => req.signal.removeEventListener('abort', abort))
      return new Response(Readable.toWeb(input) as ReadableStream, { status: m ? 206 : 200, headers })
    } catch {
      return status(404)
    }
  })
}
