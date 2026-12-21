import { useMemo, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  AlertCircle,
  Pause,
  Play,
  RotateCw,
  Square,
  Files,
  Ellipsis,
  Info,
  FolderOpen,
  Link2,
  ListStart,
  Plus,
  Trash2,
  Search,
  X,
  Check,
  Video,
} from 'lucide-react'
import { useDesk } from './studio'
import { api, cn, IconButton, Popover, useWidth } from './common'
import { percent, posterURL, time, shortTitle, folderOf } from '../shared/logic'
import { turnStyle } from './common'
import { states, type Source } from '../shared/types'

export function SourceMenu({ s }: { s: Source }) {
  const d = useDesk()
  return (
    <Popover
      title="录像操作"
      label={<Ellipsis size={17} />}
      buttonClass="icon file-menu"
      align="left"
      width={200}
    >
      {(close) => (
        <>
          <button
            className="menu-line"
            onClick={() => {
              close()
              d.openSource(s)
            }}
          >
            <Video />
            查看整段原片
          </button>
          <button
            className="menu-line"
            onClick={() => {
              close()
              d.edit(s.id)
            }}
          >
            <Info />
            详情与时间校准
          </button>
          <button
            className="menu-line"
            onClick={() => {
              close()
              void api.reveal(s.id).catch(d.fail)
            }}
          >
            <FolderOpen />
            在文件夹中显示
          </button>
          <hr />
          {s.status === 'queued' && (
            <button
              className="menu-line"
              onClick={() => {
                close()
                d.command('first', s.id)
                d.message('已移至等待队列第一位。')
              }}
            >
              <ListStart />
              优先分析
            </button>
          )}
          {['running', 'queued'].includes(s.status) && (
            <button
              className="menu-line"
              onClick={() => {
                close()
                d.command('pause', s.id)
              }}
            >
              <Pause />
              暂停此录像
            </button>
          )}
          {['paused', 'cancelled', 'failed'].includes(s.status) && (
            <button
              className="menu-line"
              onClick={() => {
                close()
                d.command(s.status === 'failed' ? 'retry' : 'continue', s.id)
              }}
            >
              <Play />
              {s.status === 'failed' ? '重试此录像' : '继续分析'}
            </button>
          )}
          {['running', 'queued', 'paused'].includes(s.status) && (
            <button
              className="menu-line"
              onClick={() => {
                close()
                d.cancel(s.id)
              }}
            >
              <Square />
              取消此录像的分析
            </button>
          )}
          {s.status !== 'running' && (
            <button
              className="menu-line"
              onClick={() => {
                close()
                void api
                  .relink(s.id)
                  .then((result) => {
                    if (result) d.message('原片已重新关联。')
                  })
                  .catch(d.fail)
              }}
            >
              <Link2 />
              重新定位原片
            </button>
          )}
          <hr />
          <button
            className="menu-line danger"
            onClick={() => {
              close()
              void d.remove(s.batch, s.id)
            }}
          >
            <Trash2 />
            移除记录
          </button>
        </>
      )}
    </Popover>
  )
}
export function Library() {
  const d = useDesk(),
    files = d.data.sources
  const [search, set] = useState('')
  const visible = useMemo(
    () =>
      files.filter((s) =>
        (s.alias + ' ' + s.name + ' ' + s.path).toLowerCase().includes(search.toLowerCase()),
      ),
    [search, files],
  )
  const counts = useMemo(() => {
    const count = new Map<string, number>()
    for (const h of d.data.hits) if (!h.dismissed) count.set(h.source, (count.get(h.source) || 0) + 1)
    return count
  }, [d.data.hits])
  const [ref] = useWidth<HTMLDivElement>()
  const virtual = useVirtualizer({
    count: visible.length,
    getScrollElement: () => ref.current,
    estimateSize: () => 72,
    overscan: 5,
  })
  const total = files.reduce((sum, s) => sum + (s.meta?.duration || 0), 0)
  const analyzed = files.reduce((sum, s) => sum + s.at, 0)
  const done = files.filter((s) => s.status === 'done').length
  const pending = files.filter((s) => s.status === 'queued').length
  const interrupted = files.filter((s) => s.status === 'paused' || s.status === 'cancelled').length
  const errors = files.filter((s) => s.status === 'failed')
  const gaps = files.filter((s) => s.gaps.length > 0)
  const running = files.find((s) => s.status === 'running')
  const playing = !!(pending || running)
  const flag = !!(errors.length || gaps.length)
  const pct = total ? Math.min(100, (analyzed / total) * 100) : 0
  return (
    <aside className="library">
      <div className="side-heading">
        <h2>录像</h2>
        <span>{files.length}</span>
        <div className="grow" />
        <IconButton title="添加录像" onClick={() => void d.choose('files', d.data.current)}>
          <Plus />
        </IconButton>
      </div>
      {files.length > 4 && (
        <label className="search sidebar-search">
          <Search size={15} />
          <input placeholder="搜索文件或目录" value={search} onChange={(e) => set(e.target.value)} />
          {search && (
            <IconButton title="清除搜索" onClick={() => set('')}>
              <X />
            </IconButton>
          )}
        </label>
      )}
      <button
        className={cn('all-files', !d.view.source && 'current')}
        onClick={() => d.change({ source: '', area: undefined }, true)}
      >
        <Files size={17} />
        全部录像
        <span className="grow" />
        <span>{d.data.hits.filter((h) => !h.dismissed).length}</span>
      </button>
      <div ref={ref} className="file-list">
        <div className="virtual" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((r) => {
            const f = visible[r.index]
            const pct = percent(f),
              isCurrent = d.view.source === f.id
            return (
              <div
                className={cn('file-row', isCurrent && 'current', d.active?.id === f.id && 'loaded')}
                key={f.id}
                style={{ transform: `translateY(${r.start}px)` }}
              >
                <button
                  className="file-item"
                  aria-pressed={isCurrent}
                  onClick={() => d.openSource(f)}
                  title={f.path + '\n' + states[f.status] + (f.error ? '　' + f.error : '')}
                >
                  <div className="file-preview">
                    <img src={posterURL(f)} alt="" style={turnStyle(f.turn, 1.46)} />
                    <span>{time(f.meta?.duration || 0, false, false)}</span>
                    {f.status === 'running' && <i style={{ width: pct + '%' }} />}
                  </div>
                  <div className="file-info">
                    <span className="truncate">{shortTitle(f)}</span>
                    <small className="file-folder truncate">
                      {f.meta?.height}p · {folderOf(f.path)}
                    </small>
                    <small className={cn(f.status, (f.gaps.length > 0 || f.error) && 'warn')}>
                      {f.status === 'running' ? (
                        <>
                          <i className="live-dot" />
                          {pct}%　
                        </>
                      ) : f.status === 'done' ? (
                        !f.gaps.length ? (
                          <Check size={13} />
                        ) : (
                          <AlertCircle size={13} />
                        )
                      ) : null}
                      {f.status === 'done' || f.status === 'running'
                        ? `${counts.get(f.id) || 0} 条抓拍`
                        : states[f.status]}
                      {f.gaps.length > 0 ? ' · 有缺口' : ''}
                    </small>
                  </div>
                </button>
                <SourceMenu s={f} />
              </div>
            )
          })}
        </div>
        {!visible.length && <div className="muted centered smalltext">没有匹配的文件</div>}
      </div>
      <div className="queue">
        {flag && (
          <button className="queue-error" onClick={() => d.edit(errors[0]?.id || gaps[0].id)}>
            <AlertCircle size={14} />
            {errors.length ? `${errors.length} 份未完成` : `${gaps.length} 份有时间缺口`}，查看详情
          </button>
        )}
        <div className="row">
          <strong
            title={running?.device === 'preparing' ? '准备芯片加速中，已开始用处理器分析' : running?.device}
          >
            {playing
              ? running?.device === 'Core ML' && running.phase === '正在分析'
                ? '加速分析中'
                : running?.phase || '等待分析'
              : interrupted
                ? '分析已暂停'
                : flag
                  ? '部分需要检查'
                  : '分析完成'}
          </strong>
          <span className="grow" />
          <span className="digits">
            {done} / {files.length}
          </span>
        </div>
        <progress value={pct} max={100} />
        <div className="row fine digits">
          <span>
            {time(analyzed)} / {time(total)}
          </span>
          <span className="grow" />
          {running && running.speed > 0 && (
            <span title="每秒处理的录像时长">{running.speed.toFixed(1)}×</span>
          )}
        </div>
        {playing || interrupted || errors.length ? (
          <div className="row queue-buttons">
            {playing ? (
              <>
                <button className="soft grow" onClick={() => d.command('pause')}>
                  <Pause />
                  暂停分析
                </button>
                <IconButton title="取消分析" onClick={() => d.cancel()}>
                  <Square />
                </IconButton>
              </>
            ) : (
              <>
                {interrupted > 0 && (
                  <button className="soft grow" onClick={() => d.command('continue')}>
                    <Play />
                    继续分析
                  </button>
                )}
                {errors.length > 0 && (
                  <button className="soft grow" onClick={() => d.command('retry')}>
                    <RotateCw />
                    重试
                  </button>
                )}
              </>
            )}
          </div>
        ) : null}
      </div>
    </aside>
  )
}
