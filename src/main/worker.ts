import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

const children = new Set<ChildProcessWithoutNullStreams>()
export const stopped = '操作已停止'
export function stopAll() {
  pool.clear()
  for (const p of children) p.kill()
}
export type Result = Record<string, any> & { type: string }
type Job = {
  receive: (message: Result) => void
  end: (error?: Error) => void
  signal?: AbortSignal
  received: boolean
  error?: string
}
type Channel = { child: ChildProcessWithoutNullStreams; job?: Job; timer?: NodeJS.Timeout; model: string }
const pool = new Map<'engine' | 'export', Channel>()

function createChannel(): Channel {
  const win = process.platform === 'win32'
  const folder = app.isPackaged ? process.resourcesPath : app.getAppPath()
  const model = join(folder, app.isPackaged ? '' : 'resources', 'models', 'rf-detr-nano.onnx')
  const exe = app.isPackaged
    ? join(folder, 'engine', win ? 'python.exe' : 'omni-engine')
    : join(folder, '.venv', win ? 'Scripts' : 'bin', win ? 'python.exe' : 'python')
  const args = app.isPackaged && !win ? [] : ['-B', '-u', join(folder, 'engine', 'worker.py')]
  if (!existsSync(exe)) throw Error('本地分析组件缺失，请安装完整的万帧应用。')
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONNOUSERSITE: '1',
    OMP_NUM_THREADS: '1',
    ORT_DISABLE_TELEMETRY: '1',
    OPENBLAS_NUM_THREADS: '1',
    MKL_NUM_THREADS: '1',
  }
  for (const key of ['PYTHONHOME', 'PYTHONPATH', 'NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'OMNI_ENGINE_DEBUG'])
    delete env[key]
  const child = spawn(exe, args, {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    cwd: app.getPath('userData'),
    env,
  })
  children.add(child)
  const ch: Channel = { child, model }
  const reader = createInterface({ input: child.stdout, crlfDelay: Infinity })
  reader.on('line', (line) => {
    const job = ch.job
    if (!job || job.signal?.aborted) return
    try {
      const msg = JSON.parse(line) as Result
      if (msg.type === 'idle') {
        job.end()
        return
      }
      job.received = true
      if (msg.type === 'failure') job.error = msg.message
      else if (!job.error) job.receive(msg)
    } catch (e) {
      job.error = e instanceof Error ? e.message : '分析结果无法读取'
      child.kill()
    }
  })
  child.once('error', () => {
    if (ch.job) ch.job.error = '本地引擎启动失败，请确认安装包解压完整。'
  })
  child.stderr.resume()
  child.stdin.on('error', () => {
    child.kill()
  })
  child.once('close', (code) => {
    children.delete(child)
    for (const [key, value] of pool) if (value === ch) pool.delete(key)
    clearTimeout(ch.timer)
    ch.job?.end(
      code !== 0
        ? Error(`本地处理意外停止（${code ?? '中断'}）。请检查空间，或在设置里减少处理线程。`)
        : undefined,
    )
  })
  return ch
}

export function worker(
  params: Record<string, unknown>,
  receive: (msg: Result) => void,
  signal?: AbortSignal,
) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(Error(stopped))
    const key = params.op === 'analyze' ? 'engine' : params.deliver === true ? 'export' : undefined
    const reuse = !!key
    const ch = (key && pool.get(key)) || createChannel()
    if (key) pool.set(key, ch)
    if (ch.job) return reject(Error('上一个分析尚未结束。'))
    clearTimeout(ch.timer)
    const cancel = () => {
      if (key && pool.get(key) === ch) pool.delete(key)
      ch.child.kill()
    }
    signal?.addEventListener('abort', cancel, { once: true })
    const job: Job = {
      receive,
      signal,
      received: false,
      end: (error) => {
        if (ch.job !== job) return
        ch.job = undefined
        signal?.removeEventListener('abort', cancel)
        if (signal?.aborted) return reject(Error(stopped))
        if (key && pool.get(key) === ch) {
          ch.timer = setTimeout(
            () => {
              if (pool.get(key) === ch && !ch.job) {
                pool.delete(key)
                ch.child.stdin.end()
              }
            },
            key === 'engine' ? 90000 : 10000,
          )
          ch.timer.unref()
        }
        if (job.error) return reject(Error(job.error))
        if (error) return reject(error)
        if (!job.received) return reject(Error('本机引擎未返回结果，请重试。'))
        resolve()
      },
    }
    ch.job = job
    const payload = JSON.stringify({ ...params, model: ch.model, reuse }) + '\n'
    if (reuse) ch.child.stdin.write(payload)
    else ch.child.stdin.end(payload)
  })
}
