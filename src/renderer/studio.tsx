import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './common'
import {
  defaults,
  initialView,
  type Hit,
  type Label,
  type Mark,
  type Source,
  type Preferences,
  type Workspace,
  type View,
  type Tick,
  type Draft,
  type Command,
  type Staged,
} from '../shared/types'
import { filterHits, playWindows, type WindowSegment } from '../shared/logic'

export type Sheet =
  | 'import'
  | 'projects'
  | 'settings'
  | 'help'
  | 'about'
  | 'export'
  | 'filters'
  | 'edit'
  | 'new'
  | 'classify'
  | 'jump'
  | 'cancel'
  | null
type Launch = { id: string; t: number; play: boolean; hit?: string; sequence: number }
export type PlayerActions = {
  toggle: () => void
  step: (d: 1 | -1) => void
  skip: (by: number) => void
  pin: () => void
  shot: () => void
  jump: () => void
  pause: () => void
}
export type ExportProgress = Extract<Tick, { type: 'export' }>
type ScanProgress = Extract<Tick, { type: 'scan' }>
const empty: Workspace = { projects: [], sources: [], hits: [], current: '', prefs: defaults, version: '' }
export const errorText = (error: unknown) =>
  String(error instanceof Error ? error.message : error).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )
export function makeName() {
  const t = new Date(),
    two = (n: number) => String(n).padStart(2, '0')
  return `${t.getMonth() + 1} 月 ${t.getDate()} 日 ${two(t.getHours())}:${two(t.getMinutes())} 录像`
}
export function useStudio() {
  const [ready, setReady] = useState(false)
  const [data, dataSet] = useState<Workspace>(empty)
  const [view, viewSet] = useState<View>(initialView)
  const [dialog, sheetSet] = useState<Sheet>(null)
  const [busy, setBusy] = useState('')
  const [toast, toastSet] = useState<{ text: string; action?: () => void; label?: string; warn?: boolean }>()
  const [draft, setDraft] = useState<Draft[]>([])
  const [skipped, setSkipped] = useState(0)
  const [scan, setScan] = useState<ScanProgress>()
  const [append, setAppend] = useState('')
  const [target, setTarget] = useState<Label[]>([])
  const [editId, setEditId] = useState('')
  const [launch, setLaunch] = useState<Launch>()
  const [reel, setReel] = useState<{ segments: WindowSegment[]; index: number }>()
  const [areas, setAreas] = useState(false)
  const [theater, setTheater] = useState(false)
  const [multi, setMulti] = useState(false)
  const [picks, pickSet] = useState<Set<string>>(new Set())
  const [exporting, setExporting] = useState<ExportProgress>()
  const [exportIds, setExportIds] = useState<string[]>([])
  const [fullscreen, setFullscreen] = useState(false)
  const [cancelId, setCancelId] = useState('')
  const [proxies, setProxies] = useState<Record<string, number>>({})
  const controller = useRef<PlayerActions | null>(null)
  const pendingNote = useRef<{ id: string; note: string } | undefined>(undefined)
  const clock = useRef(0),
    offset = useRef(0),
    persistTimer = useRef<number>(0)
  const current = useRef(''),
    vref = useRef(view),
    revision = useRef(0),
    toastTimer = useRef<number>(0)
  const dataRef = useRef(data)
  const update = (fn: (prev: Workspace) => Workspace) => {
    dataRef.current = fn(dataRef.current)
    dataSet(dataRef.current)
  }
  const project = data.projects.find((p) => p.id === data.current)
  const prefs = data.prefs
  const sourceMap = useMemo(() => new Map(data.sources.map((s) => [s.id, s])), [data.sources])
  const selected = useMemo(() => data.hits.find((h) => h.id === view.selected), [data.hits, view.selected])
  const active =
    sourceMap.get(view.active) ||
    sourceMap.get(selected?.source || '') ||
    sourceMap.get(view.source) ||
    data.sources[0]
  const seen = useMemo(() => data.hits.filter((h) => !h.dismissed && h.review === 'seen').length, [data.hits])
  const filtered = useMemo(() => filterHits(data.hits, data.sources, view), [data.hits, data.sources, view])
  const windows = useMemo(
    () => playWindows(filtered, data.sources, prefs.pre, prefs.tail),
    [filtered, data.sources, prefs.pre, prefs.tail],
  )
  const segment = reel?.segments[reel.index]
  const index = useMemo(() => filtered.findIndex((h) => h.id === selected?.id), [filtered, selected])
  const message = (text: string, label?: string, action?: () => void, warn = false) => {
    clearTimeout(toastTimer.current)
    toastSet({ text, label, action, warn })
    toastTimer.current = window.setTimeout(() => toastSet(undefined), action ? 7000 : 4200)
  }
  const fail = (e: unknown) => {
    const text = errorText(e)
    if (!text.includes('操作已停止')) message(text, undefined, undefined, true)
  }
  function save() {
    window.clearTimeout(persistTimer.current)
    if (current.current)
      void api
        .remember(current.current, { ...vref.current, at: clock.current, offset: offset.current })
        .catch(fail)
  }
  function flush() {
    if (current.current)
      api.flush(
        current.current,
        { ...vref.current, at: clock.current, offset: offset.current },
        pendingNote.current,
      )
  }
  function later() {
    clearTimeout(persistTimer.current)
    persistTimer.current = window.setTimeout(save, 240)
  }
  function change(part: Partial<View>, reset = false) {
    if (reset) {
      if (reel) stopReel()
      part.offset = 0
      offset.current = 0
    }
    const next = { ...vref.current, ...part }
    if (part.target && !Object.hasOwn(part, 'movement')) next.movement = undefined
    if (reset) {
      const hit = dataRef.current.hits.find((h) => h.id === next.selected)
      if (hit && !filterHits([hit], dataRef.current.sources, next).length) {
        controller.current?.pause()
        next.selected = ''
      }
      // Never keep a hidden selection when the operator changes the scope.
      pickSet(new Set())
    }
    vref.current = next
    viewSet(next)
    later()
  }
  function apply(p: Partial<Preferences>) {
    const next = { ...dataRef.current.prefs, ...p }
    update((d) => ({ ...d, prefs: next }))
    void api.preferences(next).catch(fail)
  }
  function sheet(s: Sheet) {
    if (s) controller.current?.pause()
    sheetSet(s)
  }
  const close = () => sheetSet(null)
  const load = async (id?: string) => {
    const generation = ++revision.current
    if (current.current) save()
    const result = await api.workspace(id)
    if (generation !== revision.current) return
    const next = { ...(result.projects.find((p) => p.id === result.current)?.view || initialView) }
    if (!result.sources.some((s) => s.id === next.active)) {
      next.active = result.sources[0]?.id || ''
      next.at = 0
    }
    if (next.selected && !result.hits.some((h) => h.id === next.selected)) next.selected = ''
    current.current = result.current
    setReel(undefined)
    clock.current = next.at
    offset.current = next.offset
    vref.current = next
    viewSet(next)
    setTheater(false)
    setMulti(false)
    setAreas(false)
    pickSet(new Set())
    update(() => result)
    setReady(true)
    close()
    setLaunch({ id: next.active, t: next.at, play: false, sequence: Date.now(), hit: next.selected })
  }
  function go(source: string, t: number, play: boolean, hit = '', autoReveal = true) {
    setReel(undefined)
    clock.current = t
    change({ active: source, selected: hit, at: t })
    setAreas(false)
    setLaunch({ id: source, t, play, sequence: Date.now(), hit: autoReveal ? hit : undefined })
  }
  function openHit(h: Hit, play = true) {
    go(h.source, play ? Math.max(0, h.start - prefs.pre) : h.shot, play, h.id)
  }
  function stopReel() {
    controller.current?.pause()
    setReel(undefined)
  }
  function playReel(index = 0, segments = windows) {
    const next = segments[index]
    if (!next) {
      stopReel()
      if (index >= segments.length) message('连播已结束。播放过的抓拍没有自动标为已看。')
      return
    }
    go(next.source, next.start, true)
    setReel({ segments, index })
  }
  function move(step: 1 | -1, auto = false) {
    if (reel) {
      if (step === -1 && !reel.index) return
      playReel(reel.index + step, reel.segments)
      return
    }
    if (!filtered.length) return
    const to = index === -1 ? (step > 0 ? 0 : filtered.length - 1) : index + step
    if (to < 0 || to >= filtered.length) {
      if (!auto) message(to < 0 ? '已经是第一条' : '已经是最后一条')
      return
    }
    openHit(filtered[to])
  }
  function openSource(s: Source, filter = true) {
    if (filter) change({ source: s.id, area: view.area?.source === s.id ? view.area : undefined }, true)
    go(s.id, 0, false)
  }
  function clearFilters(order = initialView.order) {
    change(
      {
        source: '',
        area: undefined,
        movement: undefined,
        direction: undefined,
        clockBegin: undefined,
        clockEnd: undefined,
        mode: 'all',
        query: '',
        begin: '',
        end: '',
        target: [],
        order,
      },
      true,
    )
  }
  function edit(id: string) {
    setEditId(id)
    sheet('edit')
  }
  function handleData(incoming: Staged) {
    setScan(undefined)
    if (!incoming.rows.length) {
      message(
        incoming.skipped
          ? '文件无法读取，请检查文件夹权限。'
          : '没有找到录像，请选择视频文件或包含录像的文件夹。',
      )
      return
    }
    if (dialog !== 'import') {
      setAppend('')
      if (dialog !== 'new' && project) setTarget([])
    }
    setSkipped(incoming.skipped)
    setDraft((prev) => {
      const known = new Set(prev.map((d) => d.path))
      const duplicate = incoming.rows.filter((r) => known.has(r.path))
      if (duplicate.length) void api.unstage(duplicate.map((x) => x.id))
      return [...prev, ...incoming.rows.filter((r) => !known.has(r.path))]
    })
    sheet('import')
  }
  async function choose(what: 'files' | 'folder', addTo?: string) {
    if (busy || scan) return
    if (dialog !== 'import') {
      setAppend(addTo || '')
      if (addTo) setTarget(view.target)
      else if (dialog !== 'new' && project) setTarget([])
    }
    try {
      const data = await api.choose(what)
      if (data) {
        handleData(data)
        if (addTo) {
          setAppend(addTo)
          setTarget(view.target)
        }
      }
    } catch (e) {
      fail(e)
    } finally {
      setScan(undefined)
    }
  }
  function cancelDraft() {
    void api.unstage(draft.map((d) => d.id))
    setDraft([])
    setAppend('')
    close()
  }
  async function start(
    ids: string[],
    name: string,
    rate: Source['rate'],
    batch?: string,
    turns?: Record<string, number>,
  ) {
    if (busy) return
    setBusy('建立任务')
    try {
      const id = await api.import({ ids, name, rate, batch, target, turns })
      cancelDraft()
      await load(id)
      if (batch) message('已加入当前任务，原有结果和标记已保留。')
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }
  function command(action: Command, id?: string) {
    void api.command({ id: id || data.current, all: !id, action }).catch(fail)
  }
  function cancel(id = '') {
    setCancelId(id)
    sheet('cancel')
  }
  async function remove(id: string, source?: string) {
    try {
      save()
      if (await api.remove(id, source)) {
        clearTimeout(persistTimer.current)
        current.current = ''
        await load()
        message('已清理本机记录，原始录像已保留。')
      }
    } catch (e) {
      fail(e)
    }
  }
  async function mark(ids: string[], patch: Mark, undo = false) {
    if (!ids.length) return
    const chosen = new Set(ids)
    const previous = undo ? dataRef.current.hits.filter((h) => chosen.has(h.id)) : []
    try {
      await api.mark(ids, patch)
      if (undo && previous.length) {
        const groups = new Map<string, string[]>()
        for (const h of previous) {
          const value = JSON.stringify(
            Object.fromEntries(Object.keys(patch).map((k) => [k, h[k as keyof Hit]])),
          )
          if (!groups.has(value)) groups.set(value, [])
          groups.get(value)!.push(h.id)
        }
        message(
          patch.dismissed ? '已排除，可在「已排除」中恢复' : '已更新 ' + previous.length + ' 条记录',
          '撤销',
          () => {
            void Promise.all(Array.from(groups, ([value, ids]) => api.mark(ids, JSON.parse(value)))).catch(
              fail,
            )
          },
        )
      }
    } catch (e) {
      fail(e)
    }
  }
  function multiMode(on: boolean) {
    setMulti(on)
    pickSet(new Set())
  }
  function pick(id: string) {
    pickSet((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function delivery(ids?: string[]) {
    const def = ids || (multi && picks.size ? Array.from(picks) : filtered.map((h) => h.id))
    if (!def.length && !data.hits.length) {
      message('还没有可导出的抓拍。可以在原片里手动保存一条。')
      return
    }
    if (exporting) {
      message('导出正在进行，请查看窗口下方的进度。')
      return
    }
    setExportIds(def)
    sheet('export')
  }
  async function startProxy(id: string) {
    setProxies((p) => ({ ...p, [id]: 0 }))
    try {
      await api.proxy(id)
      message('兼容回放已生成，原片保留不变。')
    } catch (e) {
      fail(e)
    } finally {
      setProxies((p) => {
        const copy = { ...p }
        delete copy[id]
        return copy
      })
    }
  }
  function newProject() {
    setTarget([])
    setAppend('')
    sheet('new')
  }
  function shortcut(key: string) {
    if (key === 'enterFull' || key === 'leaveFull') {
      setFullscreen(key === 'enterFull')
      return
    }
    if (dialog || scan || busy) return
    if (key === 'files' || key === 'folder') void choose(key, project?.id)
    if (key === 'new') newProject()
    if (key === 'help' || key === 'about' || key === 'settings' || key === 'projects') sheet(key)
    if (key === 'library') sheet('projects')
    if (key === 'sidebar') apply({ hideLibrary: !prefs.hideLibrary })
    if (key === 'export' && project) delivery()
  }
  function receive(tick: Tick) {
    switch (tick.type) {
      case 'source': {
        const s = tick.source
        update((prev) => {
          const p = prev.projects.find((x) => x.id === s.batch)
          const running =
            s.status === 'running'
              ? { batch: s.batch, name: p?.name || '' }
              : prev.running?.batch === s.batch
                ? undefined
                : prev.running
          return {
            ...prev,
            running,
            sources:
              s.batch === prev.current ? prev.sources.map((f) => (f.id === s.id ? s : f)) : prev.sources,
          }
        })
        break
      }
      case 'events':
        update((prev) => {
          const next = new Map(tick.hits.filter((h) => h.batch === prev.current).map((h) => [h.id, h]))
          if (!next.size) return prev
          const hits = prev.hits.map((h) => {
            const hit = next.get(h.id)
            next.delete(h.id)
            return hit || h
          })
          return { ...prev, hits: hits.concat(Array.from(next.values())) }
        })
        break
      case 'message':
        message(tick.text)
        setScan(undefined)
        break
      case 'drop':
        handleData(tick)
        break
      case 'scan':
        setScan(tick)
        break
      case 'shortcut':
        shortcut(tick.key)
        break
      case 'reload':
        void load().catch(fail)
        break
      case 'export':
        setExporting(tick)
        break
      case 'proxy':
        setProxies((p) => ({ ...p, [tick.id]: tick.at }))
        break
    }
  }
  const tickRef = useRef(receive)
  tickRef.current = receive
  useEffect(() => {
    const off = api.on((e) => tickRef.current(e))
    void load().catch((e) => {
      setReady(true)
      fail(e)
    })
    const timer = setInterval(save, 4500)
    window.addEventListener('beforeunload', flush)
    const onLock = api.licenseChanged((value) => {
      if (!value.active) flush()
    })
    return () => {
      off()
      onLock()
      clearInterval(timer)
      window.removeEventListener('beforeunload', flush)
    }
  }, [])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        dialog ||
        scan ||
        busy ||
        document.querySelector('.popover,dialog[open]')
      )
        return
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]')) return
      const cmd = e.metaKey || e.ctrlKey,
        k = e.key.toLowerCase()
      if (cmd) {
        if (k === 'f' && project) {
          e.preventDefault()
          sheet('filters')
        } else if (k === ',') {
          e.preventDefault()
          sheet('settings')
        } else if (k === 'a' && multi) {
          e.preventDefault()
          pickSet(new Set(filtered.map((h) => h.id)))
        }
        return
      }
      if (k === '?') {
        e.preventDefault()
        sheet('help')
        return
      }
      if (!project) return
      const p = controller.current
      if (k === 'escape') {
        if (areas) setAreas(false)
        else if (multi) multiMode(false)
        else if (theater) setTheater(false)
        else if (reel) stopReel()
        else return
      } else if (e.code === 'Space') {
        p?.toggle()
      } else if (k === 'arrowleft' || k === 'arrowright') {
        const n = k === 'arrowleft' ? -1 : 1
        if (e.shiftKey) p?.skip(n * 5)
        else p?.step(n)
      } else if (k === 'arrowup' || k === 'k') move(-1)
      else if (k === 'arrowdown' || k === 'j') move(1)
      else if (k === 'f' && active) setTheater(!theater)
      else if (k === 'g') p?.jump()
      else if (k === 'c') p?.pin()
      else if (k === '0') change({ target: [] }, true)
      else if (k === '1') change({ target: [1] }, true)
      else if (k === '2') change({ target: [2, 4, 3, 6, 8, 9] }, true)
      else if (selected) {
        if (k === 'h' && !selected.manual) apply({ showTarget: !prefs.showTarget })
        else if (k === 's') void mark([selected.id], { star: !selected.star })
        else if (k === 'v') void mark([selected.id], { review: selected.review === 'seen' ? 'new' : 'seen' })
        else if (k === 'r')
          void mark([selected.id], { review: selected.review === 'check' ? 'new' : 'check' })
        else if (k === 'enter') p?.shot()
        else if (k === 'x') void mark([selected.id], { dismissed: !selected.dismissed }, true)
        else return
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return {
    data,
    view,
    ready,
    project,
    prefs,
    sourceMap,
    selected,
    active,
    seen,
    filtered,
    windows,
    segment,
    reel,
    playReel,
    stopReel,
    index,
    controller,
    clock,
    offset,
    launch,
    save,
    later,
    change,
    apply,
    load,
    go,
    openHit,
    openSource,
    move,
    clearFilters,
    mark,
    edit,
    sheet,
    close,
    dialog,
    message,
    fail,
    toast,
    toastSet,
    editId,
    pendingNote,
    exporting,
    setExporting,
    delivery,
    exportIds,
    areas,
    setAreas,
    theater,
    setTheater,
    fullscreen,
    choose,
    draft,
    skipped,
    append,
    setAppend,
    scan,
    cancelDraft,
    target,
    setTarget,
    start,
    command,
    cancel,
    cancelId,
    remove,
    newProject,
    busy,
    setBusy,
    multi,
    multiMode,
    picks,
    pick,
    pickSet,
    proxies,
    startProxy,
  }
}
export type Studio = ReturnType<typeof useStudio>
export const Desk = createContext<Studio>(null!)
export const useDesk = () => useContext(Desk)
