import { dialog, shell, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { mkdir, copyFile, writeFile, unlink, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { randomBytes } from 'node:crypto'
import type { Library } from './store'
import { names, states, rates, type Hit, type ExportRequest, type Tick, type Source } from '../shared/types'
import { time, wallClock, alternatives, uncertain } from '../shared/logic'
import { agrees, inside, simpleError } from './files'
import { worker } from './worker'

export function csvCell(v: unknown) {
  let text = String(v ?? '')
  if (/^[\s\uFEFF]*[=+\-@＝＋－＠\t\r]/u.test(text)) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}
const csv = (rows: unknown[][]) =>
  '\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
function safeName(n: string) {
  return (
    n
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .replace(/[. ]+$/g, '')
      .slice(0, 32) || '录像'
  )
}

export class Delivery {
  controller?: AbortController
  destination = ''
  constructor(
    private db: Library,
    private send: (tick: Tick) => void,
    private window: () => BrowserWindow,
  ) {}
  async start(request: ExportRequest) {
    if (this.controller) throw Error('已有导出正在进行')
    const { images, clips, ids, pre, tail } = request
    if (!Array.isArray(ids) || !ids.length || !(images || clips || request.csv))
      throw Error('请选择导出内容。')
    if (![pre, tail].every((n) => Number.isFinite(n) && n >= 0 && n <= 60))
      throw Error('请检查片段前后预留的时间。')
    const project = this.db.batch(this.db.current)
    const items = [...new Set(ids)].map((id) => {
      const hit = this.db.hit(id)
      if (!hit || hit.batch !== project.id) throw Error('部分记录已不存在，请重新选择。')
      return hit
    })
    const options = await dialog.showOpenDialog(this.window(), {
      title: '选择导出位置',
      buttonLabel: '保存到这里',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (options.canceled || !options.filePaths[0]) return null
    if (this.controller) throw Error('已有导出正在进行')
    const controller = new AbortController()
    this.controller = controller
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
    const name = `万帧-${safeName(project.name)}-${stamp}-${randomBytes(2).toString('hex')}`
    const dir = join(options.filePaths[0], name)
    let done = 0
    const issues: string[] = []
    const rows: unknown[][] = [
      [
        '编号',
        '文件名',
        '自定义名称',
        '原片 SHA-256',
        '类别',
        '片内开始',
        '抓拍时刻',
        '片内结束',
        '校准后抓拍时间',
        '复查状态',
        '重点',
        '识别提示',
        '备注',
        '来源',
        '分析状态',
        '抓拍图片',
        '导出视频',
        '导出片段开始',
        '导出片段结束',
      ],
    ]
    try {
      if (inside(await realpath(options.filePaths[0]), this.db.cache))
        throw Error('请把导出内容保存在任务缓存目录以外。')
      await mkdir(dir, { mode: 0o700 })
      if (images) await mkdir(join(dir, '抓拍'))
      if (clips) await mkdir(join(dir, '片段'))
      this.destination = dir
      for (const hit of items) {
        if (controller.signal.aborted) break
        const s = this.db.source(hit.source)
        const key = String(done + 1).padStart(4, '0')
        const stem = key + '_' + time(hit.shot, true).replace(/[:.]/g, '-')
        const start = Math.max(0, hit.start - pre)
        const end = Math.min(s.meta?.duration || Infinity, Math.max(hit.end + tail, hit.shot + 0.2))
        let picture = '',
          clip = ''
        const progress = (detail: string) => this.send({ type: 'export', done, total: items.length, detail })
        progress('正在整理第 ' + (done + 1) + ' 条')
        if (images) {
          try {
            const path = join('抓拍', stem + '.jpg')
            await copyFile(
              join(this.db.folder(s.id), hit.key + '.jpg'),
              join(dir, path),
              constants.COPYFILE_EXCL,
            )
            picture = path
          } catch (error) {
            issues.push(key + ' 抓拍未导出。' + simpleError(error))
          }
        }
        if (clips) {
          const path = join('片段', stem + '.mp4')
          try {
            if (!(await agrees(s))) throw Error('原片已移动或内容发生变化，请重新定位。')
            await worker(
              { op: 'convert', path: s.path, rotation: s.meta?.rotation, start, end, out: join(dir, path) },
              (m) => {
                if (m.type === 'converting') progress(`第 ${done + 1} 条视频，已处理到 ${time(m.at)}`)
              },
              controller.signal,
            )
            clip = path
          } catch (error) {
            await unlink(join(dir, '片段', stem + '.part')).catch(() => {})
            issues.push(key + ' 视频未导出。' + simpleError(error))
          }
        }
        rows.push(line(hit, s, key, picture, clip, start, end))
        done++
        progress('已保存 ' + done + ' 条')
      }
      if (request.csv) await writeFile(join(dir, '复查清单.csv'), csv(rows), { flag: 'wx' })
      const summary = [
        '万帧 OmniFrame　复查资料',
        project.name,
        `本次处理 ${done} / ${items.length} 条。${controller.signal.aborted ? '已中止。' : ''}${issues.length ? '有 ' + issues.length + ' 个文件导出失败。' : ''}`,
        '画面与片段仅供复核。静止、短暂出现、远处或被遮挡的目标可能漏检，类别可能判断错误。未检出不代表无人或无车。',
        '清单所列时间为片内位置，拍摄时间仅采用手动校准值。抓拍图片可能缩小，短片经重新编码，起止位置受帧间隔影响。请保留并核对原片。',
        '复查标记、备注及修改后的类别来自使用者。原片校验值为空表示尚未完成校验。请妥善保管本目录。',
        '',
        '以下为同一任务内的分析范围和缺口。清单只包括本次导出的记录。',
        ...this.db
          .files(project.id)
          .map(
            (s) =>
              `${s.alias || s.name}　${rates[s.rate]}　${states[s.status]}　${time(s.at, true)} / ${s.meta?.duration ? time(s.meta.duration, true) : '时长未知'}${s.error ? '　' + s.error : ''}${s.gaps.length ? '　时间跳跃 ' + s.gaps.map((g) => g.map((x) => time(x, true)).join(' 至 ')).join('，') : ''}`,
          ),
        '',
        ...issues,
      ]
      await writeFile(join(dir, '说明.txt'), '\ufeff' + summary.join('\r\n'), { flag: 'wx' })
      return { path: dir, total: done, errors: issues.length, cancelled: controller.signal.aborted }
    } finally {
      this.controller = undefined
    }
  }
  async open() {
    if (this.destination) {
      const error = await shell.openPath(this.destination)
      if (error) throw Error('无法打开导出目录，请检查它的位置。')
    }
  }
  stop() {
    this.controller?.abort()
  }
}
function line(hit: Hit, s: Source, key: string, picture: string, clip: string, start: number, end: number) {
  return [
    key,
    s.name,
    s.alias,
    s.sha || '',
    hit.labels.map((z) => names[z]).join('、') || '手动记录',
    time(hit.start, true),
    time(hit.shot, true),
    time(hit.end, true),
    s.clock == null ? '' : wallClock(s.clock, hit.shot),
    hit.dismissed ? '已排除' : { new: '未看', seen: '已看', check: '待核实' }[hit.review],
    hit.star ? '是' : '否',
    alternatives(hit).length
      ? '疑似' +
        alternatives(hit)
          .map((k) => names[k])
          .join('或') +
        '，需核对'
      : uncertain(hit)
        ? '需核对'
        : '',
    hit.note,
    hit.manual ? '手动' : hit.original ? '人工修订' : '自动',
    states[s.status],
    picture,
    clip,
    clip ? time(start, true) : '',
    clip ? time(end, true) : '',
  ]
}
