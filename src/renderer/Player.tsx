import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  Camera,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Crosshair,
  Download,
  EyeOff,
  FileVideo,
  Flag,
  Focus,
  Info,
  Link2,
  Maximize,
  Minimize,
  NotebookPen,
  Pause,
  PencilLine,
  Play,
  Repeat,
  RotateCcw,
  Scan,
  Scissors,
  SkipBack,
  SkipForward,
  Star,
  StepBack,
  StepForward,
  Timer,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { api, Busy, cn, IconButton, LabelIcon, Popover } from './common'
import { useDesk } from './studio'
import { type Hit, type Source, type Box, type Preferences, names } from '../shared/types'
import {
  time,
  wallClock,
  videoURL,
  posterURL,
  titleOf,
  focusBox,
  alternatives,
  uncertain as needsCheck,
} from '../shared/logic'
import { BoxOutline, Still } from './Results'
import { turnStyle } from './common'

const behavior: Record<Preferences['loop'], string> = {
  stop: '片段结束暂停',
  next: '连播下一条',
  loop: '循环当前片段',
  full: '连续播放原片',
}
const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(n, max))

function scrubPosition(e: { clientX: number; currentTarget: HTMLElement }, total: number) {
  const bounds = e.currentTarget.getBoundingClientRect()
  return clamp((e.clientX - bounds.left) / Math.max(1, bounds.width)) * total
}
function Timeline({
  s,
  now,
  total,
  seek,
  pause,
}: {
  s: Source
  now: number
  total: number
  seek: (t: number) => void
  pause: () => void
}) {
  const d = useDesk()
  const [hover, setHover] = useState<number>()
  const dragging = useRef(false)
  const items = useMemo(() => d.filtered.filter((h) => h.source === s.id), [s.id, d.filtered])
  const spans = useMemo(() => {
    if (items.length < 400) return items
    const bins = new Map<number, Hit>()
    for (const e of items) {
      const pos = Math.floor((e.shot / total) * 400)
      if (!bins.has(pos) || e.star || e.id === d.selected?.id) bins.set(pos, e)
    }
    return Array.from(bins.values())
  }, [items, total, d.selected?.id])
  const pct = (v: number) => clamp(v / total) * 100 + '%'
  return (
    <div className="timeline">
      <div className="timeline-labels">
        <button className="timeline-time" onClick={() => d.sheet('jump')} title="跳转到片内时间（G）">
          <span>{time(now, true)}</span>
          <span className="fine">/ {time(total)}</span>
        </button>
        <span className="grow" />
        {s.clock != null ? (
          <button className="capture-date" title="已手动校准拍摄时间" onClick={() => d.edit(s.id)}>
            {wallClock(s.clock, now)}
          </button>
        ) : (
          <button className="calibrate" onClick={() => d.edit(s.id)} title="设置录像的实际拍摄时间">
            <Clock3 size={13} />
            校准时间
          </button>
        )}
      </div>
      <div
        className="seekbar"
        role="slider"
        aria-label="原片进度"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={Math.min(now, total)}
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          dragging.current = true
          pause()
          seek(scrubPosition(e, total))
        }}
        onPointerMove={(e) => {
          const t = scrubPosition(e, total)
          setHover(t)
          if (dragging.current) seek(t)
        }}
        onPointerLeave={() => setHover(undefined)}
        onLostPointerCapture={() => {
          dragging.current = false
        }}
        onPointerUp={() => {
          dragging.current = false
        }}
      >
        <div className="rail">
          <div className="played" style={{ width: pct(now) }} />
          {s.gaps.map(([l, r], i) => (
            <div key={i} className="gap-marker" style={{ left: pct(l), width: pct(r - l) }} />
          ))}
          <i className="knob" style={{ left: pct(now) }} />
        </div>
        {hover !== undefined && (
          <div className="timeline-hover" style={{ left: `clamp(45px,${pct(hover)},calc(100% - 45px))` }}>
            {time(hover, true)}
          </div>
        )}
        <div className="timeline-highlights">
          {spans.map((h) => (
            <button
              tabIndex={-1}
              key={h.id}
              title={h.labels.map((n) => names[n]).join('、') + ' ' + time(h.shot, true)}
              className={cn('marker', h.star && 'star', h.id === d.selected?.id && 'chosen')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                d.openHit(h)
              }}
              style={{ left: pct(h.start), width: pct(Math.max(0.08, h.end - h.start)) }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function Canvas({
  children,
  zoom,
  pos,
  pan,
  seek,
  changeZoom,
  resetZoom,
}: {
  children: ReactNode
  zoom: number
  pos: number[]
  pan: (v: number[]) => void
  seek: () => void
  changeZoom: (dir: number) => void
  resetZoom: () => void
}) {
  const d = useDesk()
  const ref = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(16 / 9)
  const videoRatio = d.active?.meta ? d.active.meta.width / d.active.meta.height : 16 / 9
  const [drag, setDrag] = useState<Box>()
  const start = useRef<number[]>([])
  useLayoutEffect(() => {
    const el = ref.current!
    const observer = new ResizeObserver(() => setRatio(el.clientWidth / Math.max(el.clientHeight, 1)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const coords = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)]
  }
  const make = (e: PointerEvent<HTMLDivElement>): Box => {
    const [x, y] = coords(e),
      [a, b] = start.current
    return [Math.min(x, a), Math.min(y, b), Math.max(x, a), Math.max(y, b)]
  }
  const show = d.areas ? drag || d.view.area?.rect : undefined
  return (
    <div
      ref={ref}
      className={cn('stage', d.areas && 'drawing', zoom > 1 && 'pannable')}
      onWheel={(e) => {
        if (d.areas || Math.abs(e.deltaY) < 2) return
        changeZoom(e.deltaY < 0 ? 1 : -1)
      }}
    >
      <div
        className="media-region"
        style={{
          aspectRatio: videoRatio,
          width: videoRatio > ratio ? '100%' : undefined,
          height: videoRatio <= ratio ? '100%' : undefined,
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          start.current = d.areas ? coords(e) : [e.clientX, e.clientY, ...pos]
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          if (d.areas) setDrag(make(e))
          else if (zoom > 1) {
            const [x, y, u, v] = start.current
            const limit = (zoom - 1) / 2
            pan([
              clamp(u + (e.clientX - x) / e.currentTarget.clientWidth, -limit, limit),
              clamp(v + (e.clientY - y) / e.currentTarget.clientHeight, -limit, limit),
            ])
          }
        }}
        onPointerCancel={() => {
          setDrag(undefined)
          start.current = []
        }}
        onPointerUp={(e) => {
          if (!start.current.length || e.button !== 0) return
          if (d.areas) {
            const box = make(e)
            setDrag(undefined)
            if (box[2] - box[0] < 0.02 || box[3] - box[1] < 0.02) {
              d.message('请按住鼠标拖出一个更大的范围。')
              return
            }
            d.change({ area: { source: d.active!.id, rect: box }, source: d.active!.id }, true)
            d.setAreas(false)
            d.setTheater(false)
            d.message('已按选区筛选，经过这一区域的目标会保留。')
          } else if (Math.abs(e.clientX - start.current[0]) + Math.abs(e.clientY - start.current[1]) < 4)
            seek()
          start.current = []
        }}
      >
        <div
          className="transform"
          style={{ transform: `translate(${pos[0] * 100}%,${pos[1] * 100}%) scale(${zoom})` }}
        >
          {children}
        </div>
        {show && (
          <div
            className="roi"
            style={{
              left: show[0] * 100 + '%',
              top: show[1] * 100 + '%',
              width: (show[2] - show[0]) * 100 + '%',
              height: (show[3] - show[1]) * 100 + '%',
            }}
          />
        )}
      </div>
      {d.areas ? (
        <div className="draw-prompt">
          在画面上拖出要查的范围<button onClick={() => d.setAreas(false)}>取消</button>
        </div>
      ) : zoom > 1 ? (
        <button className="zoom-tag" onClick={resetZoom}>
          {Math.round(zoom * 100)}%　还原
        </button>
      ) : null}
    </div>
  )
}

function Review({ item }: { item: Hit }) {
  const d = useDesk()
  const [note, set] = useState(item.note)
  const original = useRef(item.note)
  function flush() {
    if (original.current === note) return
    original.current = note
    void d.mark([item.id], { note })
  }
  const latest = useRef(flush)
  latest.current = flush
  useEffect(() => {
    const timer = setTimeout(() => latest.current(), 350)
    return () => clearTimeout(timer)
  }, [note])
  useEffect(
    () => () => {
      latest.current()
      if (d.pendingNote.current?.id === item.id) d.pendingNote.current = undefined
    },
    [],
  )
  const mark = (m: Parameters<typeof d.mark>[1]) => void d.mark([item.id], m)
  const uncertain = needsCheck(item)
  const possible = alternatives(item)
  const d0 = d.selected!.start,
    d1 = d.selected!.end
  const s = d.active!
  return (
    <div className="review">
      <div className="review-line">
        <button className="review-thumb" title="定位到抓拍画面" onClick={() => d.controller.current?.shot()}>
          <Still item={item} />
        </button>
        <div className="review-summary">
          <div className="row labels">
            {item.manual && <span className="manual">手动</span>}
            {item.labels.map((l) => (
              <span key={l}>
                <LabelIcon n={l} />
                {names[l]}
              </span>
            ))}
            <IconButton title="修正目标类别" onClick={() => d.sheet('classify')}>
              <PencilLine size={14} />
            </IconButton>
          </div>
          <button
            className="review-time digits"
            title="跳到这一段的开始"
            onClick={() => d.go(s.id, d0, false, item.id)}
          >
            {time(d0, true)} {d1 > d0 && ' — ' + time(d1, true)}
          </button>
        </div>
        <div className="grow" />
        <IconButton title="导出这一条" onClick={() => d.delivery([item.id])}>
          <Download />
        </IconButton>
        <IconButton
          title={item.dismissed ? '恢复这条记录' : '排除此条（X）'}
          onClick={() => void d.mark([item.id], { dismissed: !item.dismissed }, true)}
        >
          {item.dismissed ? <RotateCcw /> : <EyeOff />}
        </IconButton>
      </div>
      {uncertain && !item.original && (
        <div className="warning-line">
          <CircleAlert size={13} />
          {possible.length
            ? '部分画面疑似' + possible.map((k) => names[k]).join('或') + '，请核对后用铅笔修正。'
            : '这条线索的类别或移动情况需要人工确认。'}
        </div>
      )}
      <div className="review-actions">
        <button
          className={cn(item.review === 'seen' && 'toggled')}
          onClick={() => mark({ review: item.review === 'seen' ? 'new' : 'seen' })}
          title="已看或未看（V）"
        >
          <CheckCircle2 />
          {item.review === 'seen' ? '已看' : '标为已看'}
        </button>
        <button
          className={cn(item.star && 'starred')}
          onClick={() => mark({ star: !item.star })}
          title="重点（S）"
        >
          <Star fill={item.star ? 'currentColor' : 'none'} />
          重点
        </button>
        <button
          className={cn(item.review === 'check' && 'flagged')}
          onClick={() => mark({ review: item.review === 'check' ? 'new' : 'check' })}
          title="待核实（R）"
        >
          <Flag />
          待核实
        </button>
      </div>
      <label className="note">
        <NotebookPen size={15} />
        <textarea
          placeholder="写下备注，自动保存…"
          aria-label="复查备注"
          value={note}
          maxLength={2000}
          rows={2}
          onChange={(e) => {
            d.pendingNote.current = { id: item.id, note: e.target.value }
            set(e.target.value)
          }}
          onBlur={flush}
        />
      </label>
    </div>
  )
}

export function Viewer() {
  const d = useDesk()
  const s = d.active!
  const hit = d.selected?.source === s.id ? d.selected : undefined
  const video = useRef<HTMLVideoElement>(null)
  const [playing, playState] = useState(false)
  const [now, setNow] = useState(0)
  const [duration, setDuration] = useState(0)
  const [missing, setMissing] = useState(false)
  const [bad, setBad] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [pos, pan] = useState([0, 0])
  const [saving, savingSet] = useState(false)
  const [cut, cutSet] = useState<number>()
  const total = s.meta?.duration || duration || 0.01
  const latest = useRef({ s, hit, d, total })
  latest.current = { s, hit, d, total }
  const stepping = useRef(Promise.resolve())
  const seq = useRef(0)
  const preview = d.proxies[s.id]
  const lastPaint = useRef(0)
  const endAction = useRef(false)
  const watching = useRef(false)
  const framePTS = useRef(0)
  const resetZoom = () => {
    setZoom(1)
    pan([0, 0])
  }
  function finishSegment() {
    const { d } = latest.current
    if (!d.reel || endAction.current) return
    endAction.current = true
    video.current?.pause()
    d.move(1, true)
  }
  function changeZoom(by: number) {
    const z = clamp(zoom + by * 0.5, 1, 6)
    setZoom(z)
    pan(pos.map((p) => clamp(p, -(z - 1) / 2, (z - 1) / 2)))
  }
  function report(t: number, force = false) {
    d.clock.current = t
    const current = performance.now()
    if (force || current - lastPaint.current >= 55) {
      lastPaint.current = current
      setNow(t)
    }
  }
  function seek(t: number, exact = false) {
    const player = video.current
    if (!player) return
    const dest = clamp(t, 0, Math.max(0, total - 0.0001))
    player.currentTime = dest + (exact ? 0.00001 : 0)
    framePTS.current = dest
    report(dest, true)
    d.later()
  }
  function play() {
    const player = video.current
    if (!player || missing || bad) return
    void player.play().catch((e) => {
      if (e.name !== 'AbortError' && e.name !== 'NotSupportedError') d.fail(e)
    })
  }
  const pause = () => {
    video.current?.pause()
  }
  function toggle() {
    if (!video.current) return
    if (!video.current.paused) {
      pause()
      return
    }
    if (hit && endAction.current && d.prefs.loop !== 'full') seek(hit.start - d.prefs.pre)
    endAction.current = false
    play()
  }
  function step(direction: 1 | -1) {
    pause()
    endAction.current = false
    const token = seq.current
    stepping.current = stepping.current
      .then(async () => {
        if (token !== seq.current) return
        const t = await api.step(s.id, d.clock.current, direction)
        if (token === seq.current) seek(t, true)
      })
      .catch(d.fail)
  }
  function shot() {
    if (!hit) return
    pause()
    seek(hit.shot, true)
    watching.current = true
    endAction.current = false
  }
  async function pin(start = d.clock.current, end?: number) {
    if (saving) return
    pause()
    savingSet(true)
    try {
      const item = await api.pin(s.id, start, end)
      if (latest.current.s.id !== s.id) return
      cutSet(undefined)
      d.go(s.id, item.shot, false, item.id)
      d.message(end ? '已保存选段并标为重点。' : '已手动保存当前帧并标为重点。', '查看手动记录', () =>
        d.change(
          {
            mode: 'manual',
            target: [],
            begin: '',
            end: '',
            source: s.id,
            query: '',
            area: undefined,
            direction: undefined,
            clockBegin: undefined,
            clockEnd: undefined,
          },
          true,
        ),
      )
    } catch (e) {
      d.fail(e)
    } finally {
      savingSet(false)
    }
  }
  d.controller.current = {
    toggle,
    step,
    skip: (by) => {
      endAction.current = false
      seek(d.clock.current + by)
    },
    pin: () => void pin(),
    shot,
    jump: () => d.sheet('jump'),
    pause,
  }
  useEffect(() => {
    const p = video.current
    if (!p) return
    p.volume = d.prefs.volume
    p.muted = d.prefs.muted
    p.defaultPlaybackRate = d.prefs.speed
    p.playbackRate = d.prefs.speed
  }, [d.prefs.speed, d.prefs.volume, d.prefs.muted, s.id, s.revision])
  useEffect(() => {
    setBad(false)
    setMissing(false)
    setDuration(0)
    resetZoom()
    cutSet(undefined)
    let ignore = false
    api
      .check(s.id)
      .then((ok) => {
        if (!ignore) setMissing(!ok)
      })
      .catch(d.fail)
    return () => {
      ignore = true
    }
  }, [s.id, s.revision])
  useEffect(() => {
    const p = video.current!
    const n = ++seq.current
    let token = 0
    const action = d.launch
    const direct = !!action && action.id === s.id
    const t = direct ? action.t : 0
    endAction.current = false
    watching.current = !!(
      direct &&
      hit &&
      (action.play || (t >= hit.start - d.prefs.pre && t < hit.end + d.prefs.tail))
    )
    p.pause()
    resetZoom()
    report(t, true)
    const load = () => {
      if (n !== seq.current) return
      setDuration(p.duration)
      seek(t)
      if (direct && action.play) play()
    }
    if (p.readyState >= 1) load()
    else p.addEventListener('loadedmetadata', load, { once: true })
    const callback: VideoFrameRequestCallback = (_, meta) => {
      if (n !== seq.current) return
      token = p.requestVideoFrameCallback(callback)
      if (p.seeking) return
      framePTS.current = meta.mediaTime
      if (!p.paused) report(meta.mediaTime)
      else if (Math.abs(p.currentTime - meta.mediaTime) < 0.0005) report(meta.mediaTime, true)
      const { hit, d, total } = latest.current
      if (d.segment && !p.paused && meta.mediaTime >= d.segment.end - 0.0001) {
        finishSegment()
        return
      }
      if (
        hit &&
        watching.current &&
        !p.paused &&
        d.prefs.loop !== 'full' &&
        meta.mediaTime >= Math.min(total, hit.end + d.prefs.tail) - 0.0001
      ) {
        if (d.prefs.loop === 'loop') seek(hit.start - d.prefs.pre)
        else {
          p.pause()
          endAction.current = true
          if (d.prefs.loop === 'next') d.move(1, true)
        }
      }
    }
    token = p.requestVideoFrameCallback(callback)
    return () => {
      p.cancelVideoFrameCallback(token)
      p.removeEventListener('loadedmetadata', load)
      seq.current++
    }
  }, [s.id, s.revision, d.launch])
  useLayoutEffect(() => {
    if (d.areas) {
      pause()
      resetZoom()
    }
  }, [d.areas])
  const guide = d.prefs.showTarget && !d.areas ? focusBox(hit, now) : undefined
  const button = (title: string, icon: ReactNode, fn: () => void, disabled = false, cls = '') => (
    <IconButton title={title} onClick={fn} disabled={disabled} className={cls}>
      {icon}
    </IconButton>
  )
  const showIssue = missing || bad || preview !== undefined
  return (
    <section className={cn('player', d.theater && 'expanded')}>
      <div className="player-heading">
        <span className="original-label">{s.proxy ? '兼容回放' : '原片'}</span>
        <button className="file-title" onClick={() => d.edit(s.id)} title={s.path}>
          <span className="truncate">{titleOf(s)}</span>
        </button>
        <div className="grow" />
        {button('录像详情与时间校准', <Info />, () => d.edit(s.id))}
        {hit &&
          !hit.manual &&
          button(
            d.prefs.showTarget ? '隐藏目标提示框（H）' : '显示目标提示框（H）',
            <Focus />,
            () => d.apply({ showTarget: !d.prefs.showTarget }),
            false,
            d.prefs.showTarget ? 'toggled' : '',
          )}
        {button('圈选查找区域', <Scan />, () => d.setAreas(!d.areas), showIssue, d.areas ? 'toggled' : '')}
        {button('缩小画面', <ZoomOut />, () => changeZoom(-1), zoom <= 1 || d.areas)}
        {button('放大画面，可滚轮缩放、拖动画面', <ZoomIn />, () => changeZoom(1), zoom >= 6 || d.areas)}
        {button(d.theater ? '退出大屏（F）' : '大屏回看（F）', d.theater ? <Minimize /> : <Maximize />, () =>
          d.setTheater(!d.theater),
        )}
      </div>
      <div className="player-picture">
        <Canvas zoom={zoom} pos={pos} pan={pan} seek={toggle} changeZoom={changeZoom} resetZoom={resetZoom}>
          <video
            ref={video}
            src={videoURL(s)}
            poster={posterURL(s)}
            style={turnStyle(s.turn, s.meta ? s.meta.width / s.meta.height : 16 / 9)}
            playsInline
            preload="auto"
            disablePictureInPicture
            onPlay={() => playState(true)}
            onPause={(e) => {
              playState(false)
              if (!e.currentTarget.seeking) {
                report(e.currentTarget.currentTime, true)
                d.later()
              }
            }}
            onLoadedData={() => {
              setBad(false)
              setMissing(false)
            }}
            onEnded={() => {
              playState(false)
              if (d.reel) {
                finishSegment()
                return
              }
              if (endAction.current || !hit || !watching.current || d.prefs.loop === 'full') return
              endAction.current = d.prefs.loop !== 'loop'
              if (hit && watching.current && d.prefs.loop === 'next') d.move(1, true)
              if (hit && watching.current && d.prefs.loop === 'loop') {
                seek(hit.start - d.prefs.pre)
                play()
              }
            }}
            onError={() => {
              setBad(true)
              api
                .check(s.id)
                .then((ok) => {
                  if (latest.current.s.id === s.id) setMissing(!ok)
                })
                .catch(d.fail)
            }}
            onSeeked={(e) => {
              if (e.currentTarget.paused) report(e.currentTarget.currentTime, true)
            }}
          />
          {guide && <BoxOutline box={guide} />}
        </Canvas>
        {showIssue && (
          <div className="video-issue">
            {preview !== undefined ? (
              <>
                <Busy />
                <strong>正在生成兼容回放　{Math.floor((preview / total) * 100)}%</strong>
                <button className="soft" onClick={() => void api.stopProxy(s.id)}>
                  停止
                </button>
              </>
            ) : missing ? (
              <>
                <Link2 />
                <strong>原片已移动或有变化</strong>
                <span>请重新指定原片，核对通过后才能回放。</span>
                <button className="primary" onClick={() => void api.relink(s.id).catch(d.fail)}>
                  重新定位原片
                </button>
              </>
            ) : (
              <>
                <CircleAlert />
                <strong>当前系统无法直接播放此录像</strong>
                <span>可在本机生成兼容副本，原片不变。</span>
                <button className="primary" onClick={() => void d.startProxy(s.id)}>
                  生成兼容回放
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="player-tools">
        <Timeline
          s={s}
          total={total}
          now={now}
          pause={pause}
          seek={(t) => {
            if (d.segment && (t < d.segment.start || t >= d.segment.end)) d.stopReel()
            endAction.current = false
            watching.current = false
            seek(t)
          }}
        />
        <div className="transport">
          {button(
            d.reel ? '上一段（↑）' : '上一条抓拍（↑）',
            <SkipBack />,
            () => d.move(-1),
            d.reel ? !d.reel.index : !d.filtered.length || d.index === 0,
          )}
          {button('上一帧（←）', <StepBack />, () => step(-1), showIssue)}
          {button(
            playing ? '暂停（空格）' : '播放（空格）',
            playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />,
            toggle,
            showIssue,
            'play-control',
          )}
          {button('下一帧（→）', <StepForward />, () => step(1), showIssue)}
          {button(
            d.reel ? '下一段（↓）' : '下一条抓拍（↓）',
            <SkipForward />,
            () => d.move(1),
            d.reel
              ? d.reel.index + 1 >= d.reel.segments.length
              : !d.filtered.length || d.index === d.filtered.length - 1,
          )}
          <div className="grow" />
          {d.reel ? (
            <IconButton title="结束跳空连播" className="toggled" onClick={d.stopReel}>
              <SkipForward />
            </IconButton>
          ) : (
            <Popover
              title="片段播放方式"
              buttonClass="icon"
              label={
                d.prefs.loop === 'loop' ? (
                  <Repeat />
                ) : d.prefs.loop === 'next' ? (
                  <SkipForward />
                ) : d.prefs.loop === 'full' ? (
                  <FileVideo />
                ) : (
                  <Timer />
                )
              }
              width={176}
            >
              {(close) => (
                <>
                  {(Object.keys(behavior) as Preferences['loop'][]).map((v) => (
                    <button
                      className="menu-line"
                      key={v}
                      onClick={() => {
                        d.apply({ loop: v })
                        watching.current = !!hit
                        close()
                      }}
                    >
                      {behavior[v]}
                      <div className="grow" />
                      {d.prefs.loop === v && <Check />}
                    </button>
                  ))}
                </>
              )}
            </Popover>
          )}
          <Popover title="播放速度" buttonClass="plain speed" label={d.prefs.speed + '×'} width={106}>
            {(close) => (
              <>
                {[0.25, 0.5, 0.75, 1, 1.5, 2, 4, 8].map((v) => (
                  <button
                    className="menu-line"
                    key={v}
                    onClick={() => {
                      d.apply({ speed: v })
                      close()
                    }}
                  >
                    {v}×<div className="grow" />
                    {d.prefs.speed === v && <Check />}
                  </button>
                ))}
              </>
            )}
          </Popover>
          <div className="volume">
            {button(
              !s.meta?.audio ? '录像没有音轨' : d.prefs.muted ? '开启声音' : '静音',
              d.prefs.muted || !d.prefs.volume ? <VolumeX /> : <Volume2 />,
              () => d.apply({ muted: !d.prefs.muted, volume: d.prefs.volume || 0.6 }),
              !s.meta?.audio,
            )}
            {s.meta?.audio && (
              <div className="volume-slider">
                <input
                  type="range"
                  min="0"
                  max="1"
                  step=".02"
                  aria-label="音量"
                  value={d.prefs.muted ? 0 : d.prefs.volume}
                  onChange={(e) => d.apply({ volume: +e.target.value, muted: !Number(e.target.value) })}
                />
              </div>
            )}
          </div>
          {button(
            '手动保存当前帧（C）',
            saving ? <Busy /> : <Camera />,
            () => void pin(),
            showIssue || saving,
          )}
          {button(
            cut === undefined ? '设定选段起点' : '将当前帧设为终点并保存',
            <Scissors />,
            () => {
              pause()
              if (cut === undefined) cutSet(d.clock.current)
              else if (d.clock.current <= cut) d.message('请把播放位置移到起点之后。')
              else void pin(cut, d.clock.current)
            },
            showIssue || saving,
            cut !== undefined ? 'toggled' : '',
          )}
        </div>
        {cut !== undefined && (
          <div className="clip-guide">
            起点 {time(cut, true)}　移到终点，再点剪刀保存。
            <button className="plain" onClick={() => cutSet(undefined)}>
              取消
            </button>
          </div>
        )}
      </div>
      <div className="player-detail">
        <div className="detail-top">
          <strong>{d.reel ? '跳过空白连播' : hit ? '抓拍复查' : '原片回看'}</strong>
          {d.reel && (
            <span className="fine digits">
              {d.reel.index + 1} / {d.reel.segments.length} 段
            </span>
          )}
          {hit && d.index >= 0 && (
            <span className="fine digits">
              {d.index + 1} / {d.filtered.length}
            </span>
          )}
          <span className="grow" />
          {d.reel && (
            <button className="plain accent" onClick={d.stopReel}>
              停止连播
            </button>
          )}
          {hit && (
            <>
              <button className="plain" onClick={() => d.openHit(hit)}>
                <RotateCcw />
                重看片段
              </button>
              <button className="plain accent" onClick={shot}>
                <Crosshair />
                抓拍帧
              </button>
            </>
          )}
        </div>
        {d.segment && d.reel ? (
          <div className="file-overview reel-overview">
            <div className="digits">
              {time(d.segment.start, true)} — {time(d.segment.end, true)}　{d.segment.ids.length} 条抓拍
            </div>
            <p>只连播开始时已筛出的片段，重叠的时间只播一次。点抓拍可以单独复查，不会自动标为已看。</p>
            <button className="soft small" onClick={() => d.playReel(d.reel!.index, d.reel!.segments)}>
              <RotateCcw />
              重播这一段
            </button>
          </div>
        ) : hit ? (
          <Review key={hit.id} item={hit} />
        ) : (
          <div className="file-overview">
            <div>
              {s.meta?.width} × {s.meta?.height}　{(s.meta?.codec || '').toUpperCase()}　
              {s.meta?.fps.toFixed(2)} 帧/秒
            </div>
            <p>{s.error || '选择一张抓拍即可回看前后经过，也可以在原片里手动截取画面和片段。'}</p>
            <button className="soft small" onClick={() => d.edit(s.id)}>
              查看录像详情
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
