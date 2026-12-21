import { useRef, useLayoutEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Check,
  CheckCircle2,
  ChevronDown,
  EyeOff,
  Flag,
  Grid2X2,
  ListFilter,
  Play,
  ScanSearch,
  Search,
  SquareCheckBig,
  Star,
  X,
  Download,
  RotateCcw,
  Video,
  ZoomIn,
  HelpCircle,
  AlertTriangle,
} from 'lucide-react'
import { Blank, IconButton, Popover, Targets, cn, prefix, useWidth } from './common'
import { useDesk } from './studio'
import { type Box, type Hit, type Preferences, type View, directions, movementTypes } from '../shared/types'
import { shotURL, time, wallClock, titleOf, uncertain, labelText } from '../shared/logic'

const descriptions: Record<View['mode'], string> = {
  all: '全部',
  new: '未看',
  seen: '已看',
  star: '重点',
  check: '待核实',
  weak: '需辨认',
  manual: '手动记录',
  dismissed: '已排除',
}
export const modes: View['mode'][] = ['all', 'new', 'star', 'check', 'seen', 'weak', 'manual', 'dismissed']
const sizes: Record<Preferences['density'], number> = { small: 136, medium: 177, large: 292 }
function cropStyle([l, t, r, b]: Box) {
  const scale = Math.max(1, Math.min(5, 0.77 / Math.max(r - l, b - t)))
  const x = Math.max(1 - scale, Math.min(0, 0.5 - (l + r) * 0.5 * scale))
  const y = Math.max(1 - scale, Math.min(0, 0.5 - (t + b) * 0.5 * scale))
  return { width: scale * 100 + '%', height: scale * 100 + '%', left: x * 100 + '%', top: y * 100 + '%' }
}
export function BoxOutline({ box }: { box: Box }) {
  const [l, t, r, b] = box
  return (
    <i
      className="box-outline"
      style={{
        left: l * 100 + '%',
        top: t * 100 + '%',
        width: (r - l) * 100 + '%',
        height: (b - t) * 100 + '%',
      }}
    >
      <i />
      <i />
      <i />
      <i />
    </i>
  )
}
export function Still({ item, zoom = false, large = false }: { item: Hit; zoom?: boolean; large?: boolean }) {
  const meta = useDesk().sourceMap.get(item.source)?.meta
  const ratio = meta?.height ? meta.width / meta.height : 16 / 9
  const width = Math.min(1, (ratio * 9) / 16) * 100
  const height = Math.min(1, 16 / 9 / ratio) * 100
  return (
    <div className="photo" style={{ width: width + '%', height: height + '%', margin: 'auto' }}>
      <div className="photo-image" style={zoom && !item.manual ? cropStyle(item.box) : {}}>
        <img draggable={false} src={shotURL(item, large || zoom)} alt="" decoding="async" />
        {!item.manual && !zoom && <BoxOutline box={item.box} />}
      </div>
    </div>
  )
}
function Card({ item, number }: { item: Hit; number: number }) {
  const d = useDesk(),
    s = d.sourceMap.get(item.source)!
  const selected = d.view.selected === item.id
  const checked = d.picks.has(item.id)
  const issue = uncertain(item)
  const label = labelText(item)
  const date = d.view.order === 'clock' && s.clock != null ? wallClock(s.clock, item.shot, false) : undefined
  return (
    <article
      className={cn(
        'capture',
        selected && 'selected',
        checked && d.multi && 'checked',
        item.dismissed && 'dismissed',
      )}
      data-hit={item.id}
    >
      <button
        type="button"
        className="capture-body"
        aria-label={`${number} ${label} ${time(item.shot, true)}`}
        aria-pressed={d.multi ? checked : selected}
        title={`${titleOf(s)}\n${time(item.start, true)} 至 ${time(item.end, true)}${s.clock != null ? '\n校准时间 ' + wallClock(s.clock, item.shot) : ''}${item.note ? '\n' + item.note : ''}`}
        onClick={(e) => {
          if (d.multi || e.metaKey || e.ctrlKey) {
            if (!d.multi) d.multiMode(true)
            d.pick(item.id)
          } else d.openHit(item)
        }}
        onDoubleClick={() => {
          if (!d.multi) d.setTheater(true)
        }}
      >
        <div className="capture-frame">
          <Still item={item} zoom={d.prefs.crop} />
          <span className="time-chip">{date || time(item.shot, false, false)}</span>
          {item.review === 'seen' && (
            <span className="review-chip seen">
              <Check size={12} />
              已看
            </span>
          )}
          {item.review === 'check' && (
            <span className="review-chip check">
              <Flag size={11} />
              待核实
            </span>
          )}
          {d.multi && (
            <span className={cn('select-chip', checked && 'checked')}>{checked && <Check size={13} />}</span>
          )}
          {selected && !d.multi && (
            <span className="playing-chip">
              <Play size={9} fill="currentColor" />
            </span>
          )}
        </div>
        <div className="capture-info">
          <strong className="truncate">{label}</strong>
          {issue && !item.labels.includes(9) && (
            <span title="识别线索较弱，建议回看原片" className="uncertain">
              <HelpCircle size={13} />
            </span>
          )}
          <div className="grow" />
          <small>{Math.max(0.1, item.end - item.start).toFixed(1)}s</small>
        </div>
        {d.data.sources.length > 1 && !d.view.source && (
          <div className="capture-source truncate">
            {d.view.order === 'clock' && s.clock != null && wallClock(s.clock, item.shot).slice(0, 10) + '　'}
            {titleOf(s)}
          </div>
        )}
      </button>
      {!d.multi && (
        <IconButton
          title={item.star ? '取消重点' : '标为重点'}
          className={cn('star-button', item.star && 'starred')}
          onClick={() => void d.mark([item.id], { star: !item.star })}
        >
          <Star size={15} fill={item.star ? 'currentColor' : 'none'} />
        </IconButton>
      )}
    </article>
  )
}

function Grid() {
  const d = useDesk()
  const [parent, width] = useWidth<HTMLDivElement>()
  const count = d.filtered.length
  const columns = Math.max(1, Math.floor((width - 20) / (sizes[d.prefs.density] + 12)))
  const twoLines = d.data.sources.length > 1 && !d.view.source
  const rowHeight =
    Math.ceil(Math.max(48, (width - 32 - (columns - 1) * 12) / columns) * 0.5625) + (twoLines ? 69 : 51)
  const rows = Math.ceil(count / columns)
  const virtual = useVirtualizer({
    count: rows,
    getScrollElement: () => parent.current,
    estimateSize: () => rowHeight,
    overscan: 3,
    initialOffset: d.offset.current,
  })
  useLayoutEffect(() => {
    virtual.measure()
  }, [rowHeight, columns, virtual])
  const played = useRef(0)
  useLayoutEffect(() => {
    if (!width || !d.launch || d.launch.sequence === played.current) return
    if (d.launch.hit && d.index >= 0) {
      virtual.scrollToIndex(Math.floor(d.index / columns), { align: 'auto' })
    }
    played.current = d.launch.sequence
  }, [width, d.launch, d.index, columns, virtual])
  useLayoutEffect(() => {
    if (!d.view.offset && d.offset.current === 0 && parent.current) parent.current.scrollTop = 0
  }, [
    d.view.target,
    d.view.source,
    d.view.mode,
    d.view.order,
    d.view.begin,
    d.view.clockBegin,
    d.view.clockEnd,
    d.view.direction,
    d.view.movement,
    d.view.end,
    d.view.query,
    d.view.area,
  ])
  // Preserve the visible row when a long, earlier passage is delivered late.
  const old = useRef(d.filtered)
  useLayoutEffect(() => {
    const el = parent.current,
      prior = old.current
    if (el && el.scrollTop > rowHeight && prior.length && d.filtered.length > prior.length) {
      const i = Math.floor(el.scrollTop / rowHeight) * columns
      const anchor = prior[i]
      if (anchor) {
        const next = d.filtered.findIndex((h) => h.id === anchor.id)
        if (next >= 0) el.scrollTop += (Math.floor(next / columns) - Math.floor(i / columns)) * rowHeight
      }
    }
    old.current = d.filtered
  }, [d.filtered, columns, rowHeight])
  return (
    <div
      className="gallery-scroll"
      ref={parent}
      onScroll={(e) => {
        d.offset.current = e.currentTarget.scrollTop
        d.later()
      }}
    >
      <div className="virtual" style={{ height: virtual.getTotalSize() }}>
        {!!width &&
          virtual.getVirtualItems().map((row) => {
            const start = row.index * columns
            return (
              <div
                key={row.index}
                className="capture-row"
                style={{
                  transform: `translateY(${row.start}px)`,
                  height: rowHeight,
                  gridTemplateColumns: `repeat(${columns},minmax(0,1fr))`,
                }}
              >
                {d.filtered.slice(start, start + columns).map((hit, i) => (
                  <Card key={hit.id} item={hit} number={start + i + 1} />
                ))}
              </div>
            )
          })}
      </div>
    </div>
  )
}

function EmptyResults() {
  const d = useDesk()
  const f = d.view
  const subset = f.source ? d.data.sources.filter((s) => s.id === f.source) : d.data.sources
  const busy = subset.find((s) => s.status === 'running') || subset.find((s) => s.status === 'queued')
  const stopped = subset.find((s) => s.status === 'paused' || s.status === 'cancelled')
  const fault = subset.find((s) => s.status === 'failed' || s.gaps.length)
  const filters = !!(
    f.area ||
    f.query ||
    f.begin ||
    f.end ||
    f.direction ||
    f.movement ||
    f.clockBegin != null ||
    f.clockEnd != null ||
    f.mode !== 'all' ||
    f.target.length ||
    f.source
  )
  const reset = filters ? (
    <button className="soft" onClick={() => d.clearFilters(f.order)}>
      清除筛选
    </button>
  ) : null
  if (d.data.hits.length && filters)
    return (
      <Blank icon={<Search size={32} />} heading="当前条件下没有抓拍" actions={reset}>
        {busy ? '分析仍在进行，新结果会陆续出现在这里。' : '可以换个目标，或扩大时间和画面范围。'}
      </Blank>
    )
  if (busy)
    return (
      <Blank
        icon={<ScanSearch size={36} className="accent" />}
        heading={busy.phase || '等待分析'}
        actions={
          <>
            <button className="soft" onClick={() => d.openSource(busy, false)}>
              <Play />
              先看原片
            </button>
            {reset}
          </>
        }
      >
        已处理到 {time(busy.at)}，抓拍生成后会自动显示。
        <br />
        你可以切换录像或查看其他任务。
      </Blank>
    )
  if (fault || stopped)
    return (
      <Blank
        icon={<AlertTriangle size={32} />}
        heading="还有录像未查完"
        actions={
          <>
            <button
              className="soft"
              onClick={() => (fault ? d.edit(fault.id) : d.command('continue', stopped?.id))}
            >
              {fault ? '查看详情' : '继续分析'}
            </button>
            {reset}
          </>
        }
      >
        {fault?.error || '仅保留已分析部分的结果。'}
      </Blank>
    )
  const replay = (
    <button className="soft" onClick={() => d.controller.current?.toggle()}>
      <Play />
      回看原片
    </button>
  )
  if (d.data.hits.length && d.data.hits.every((h) => h.dismissed))
    return (
      <Blank
        icon={<EyeOff size={32} />}
        heading="抓拍均已排除"
        actions={
          <>
            <button className="soft" onClick={() => d.change({ mode: 'dismissed' }, true)}>
              查看已排除
            </button>
            {replay}
          </>
        }
      >
        这些抓拍仍保留在本任务中，可在「已排除」中查看或恢复。
      </Blank>
    )
  return (
    <Blank icon={<Video size={34} />} heading="在已分析范围内未检出移动人车" actions={replay}>
      静止、被遮挡或短暂出现的目标可能未被检出，请结合原片确认。
    </Blank>
  )
}
export function Results() {
  const d = useDesk(),
    f = d.view
  const extra = !!(
    f.begin ||
    f.end ||
    f.clockBegin != null ||
    f.clockEnd != null ||
    f.direction ||
    f.movement ||
    f.area ||
    f.query ||
    f.order !== 'source'
  )
  const picked = d.filtered.filter((h) => d.picks.has(h.id)).map((h) => h.id)
  const playTime = (d.reel?.segments || d.windows).reduce((sum, w) => sum + w.end - w.start, 0)
  const mark = (patch: Parameters<typeof d.mark>[1]) => {
    void d.mark(picked, patch, true)
    d.multiMode(false)
  }
  return (
    <section className="results">
      <div className="target-line">
        <Targets compact value={f.target} change={(target) => d.change({ target }, true)} />
        <div className="grow" />
        <IconButton
          title={`筛选与排序（${prefix}F）`}
          className={cn(extra && 'toggled')}
          onClick={() => d.sheet('filters')}
        >
          <ListFilter />
        </IconButton>
        <Popover title="抓拍显示" buttonClass="icon" label={<Grid2X2 />} width={186}>
          {(close) => (
            <>
              <div className="menu-title">图片大小</div>
              {(['small', 'medium', 'large'] as const).map((n) => (
                <button
                  className="menu-line"
                  key={n}
                  onClick={() => {
                    d.apply({ density: n })
                    close()
                  }}
                >
                  {{ small: '紧凑', medium: '标准', large: '大图' }[n]}
                  <div className="grow" />
                  {d.prefs.density === n && <Check size={15} />}
                </button>
              ))}
              <hr />
              <button
                className="menu-line"
                onClick={() => {
                  d.apply({ crop: !d.prefs.crop })
                  close()
                }}
              >
                <ZoomIn />
                局部放大
                <div className="grow" />
                {d.prefs.crop && <Check size={15} />}
              </button>
            </>
          )}
        </Popover>
      </div>
      {d.multi ? (
        <div className="tab-line selection">
          <button className="plain" onClick={() => d.pickSet(new Set(d.filtered.map((h) => h.id)))}>
            全选
          </button>
          <span>已选 {picked.length}</span>
          <div className="grow" />
          <IconButton disabled={!picked.length} title="标为重点" onClick={() => mark({ star: true })}>
            <Star />
          </IconButton>
          <IconButton disabled={!picked.length} title="标为已看" onClick={() => mark({ review: 'seen' })}>
            <CheckCircle2 />
          </IconButton>
          <IconButton disabled={!picked.length} title="标为待核实" onClick={() => mark({ review: 'check' })}>
            <Flag />
          </IconButton>
          <IconButton
            disabled={!picked.length}
            title={f.mode === 'dismissed' ? '恢复' : '排除'}
            onClick={() => mark({ dismissed: f.mode !== 'dismissed' })}
          >
            {f.mode === 'dismissed' ? <RotateCcw /> : <EyeOff />}
          </IconButton>
          <IconButton disabled={!picked.length} title="导出选中项" onClick={() => d.delivery(picked)}>
            <Download />
          </IconButton>
          <button className="plain" onClick={() => d.multiMode(false)}>
            完成
          </button>
        </div>
      ) : (
        <div className="tab-line">
          <strong>
            抓拍 <em>{d.filtered.length}</em>
          </strong>
          <div className="grow" />
          {modes.slice(0, 4).map((m) => (
            <button
              className={cn('tab', m === f.mode && 'current')}
              key={m}
              onClick={() => d.change({ mode: m }, true)}
            >
              {m === 'star' && <Star size={13} />}
              {descriptions[m]}
            </button>
          ))}
          <Popover
            title="其他复查状态"
            buttonClass={cn('tab', modes.indexOf(f.mode) > 3 && 'current')}
            width={160}
            label={
              <>
                {modes.indexOf(f.mode) > 3 ? descriptions[f.mode] : ''}
                <ChevronDown size={15} />
              </>
            }
          >
            {(close) => (
              <>
                {modes.slice(4).map((m) => (
                  <button
                    className="menu-line"
                    key={m}
                    onClick={() => {
                      d.change({ mode: m }, true)
                      close()
                    }}
                  >
                    {descriptions[m]}
                    <div className="grow" />
                    {f.mode === m && <Check />}
                  </button>
                ))}
              </>
            )}
          </Popover>
          <IconButton title="批量选择" disabled={!d.filtered.length} onClick={() => d.multiMode(true)}>
            <SquareCheckBig />
          </IconButton>
        </div>
      )}
      {extra && (
        <div className="active-filters">
          {f.movement && (
            <button onClick={() => d.change({ movement: undefined }, true)}>
              {movementTypes[f.movement]}
              <X />
            </button>
          )}
          {f.direction && (
            <button onClick={() => d.change({ direction: undefined }, true)}>
              {directions[f.direction]}
              <X />
            </button>
          )}
          {(f.clockBegin != null || f.clockEnd != null) && (
            <button onClick={() => d.change({ clockBegin: undefined, clockEnd: undefined }, true)}>
              <span className="truncate">
                {f.clockBegin != null ? wallClock(f.clockBegin, 0) : '最早'} 至{' '}
                {f.clockEnd != null ? wallClock(f.clockEnd, 0) : '最晚'}
              </span>
              <X />
            </button>
          )}
          {f.area && (
            <button onClick={() => d.change({ area: undefined }, true)}>
              画面选区
              <X />
            </button>
          )}
          {(f.begin || f.end) && (
            <button onClick={() => d.change({ begin: '', end: '' }, true)}>
              {f.begin || '片头'} 至 {f.end || '片尾'}
              <X />
            </button>
          )}
          {f.query && (
            <button onClick={() => d.change({ query: '' }, true)}>
              <span className="truncate">{f.query}</span>
              <X />
            </button>
          )}
          {f.order !== 'source' && (
            <button onClick={() => d.change({ order: 'source' }, true)}>
              {f.order === 'clock' ? '拍摄时间' : '倒序'}
              <X />
            </button>
          )}
        </div>
      )}
      {!!d.windows.length && !d.multi && (
        <div className="reel-bar">
          {d.reel ? (
            <button className="plain accent" onClick={d.stopReel}>
              <X />
              退出连播
            </button>
          ) : (
            <button
              className="plain accent"
              onClick={() => d.playReel()}
              title="连播当前结果，合并同一录像的重叠时段。保留设置中的前后预留时间。"
            >
              <Play size={13} fill="currentColor" />
              跳过空白连播
            </button>
          )}
          <div className="grow" />
          <span className="fine digits" title="按正常播放速度估算，包含片段前后预留时间">
            {d.reel ? d.reel.index + 1 + ' / ' + d.reel.segments.length + ' 段' : d.windows.length + ' 段'}
            　约 {time(Math.ceil(playTime), false, false)}
          </span>
        </div>
      )}
      {d.filtered.length ? <Grid /> : <EmptyResults />}
    </section>
  )
}
