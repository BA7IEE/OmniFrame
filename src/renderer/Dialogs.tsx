import { useState, useEffect, useMemo } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Download,
  FileImage,
  FilePlus2,
  FileSpreadsheet,
  FileVideo,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2,
  MonitorCheck,
  Play,
  RotateCw,
  Scan,
  Trash2,
} from 'lucide-react'
import { useDesk, makeName, errorText } from './studio'
import { LicenseInfo } from './Activation'
import {
  api,
  Busy,
  cn,
  Hint,
  LabelIcon,
  Logo,
  mac,
  Modal,
  Profiles,
  Targets,
  turnStyle,
  useWidth,
  prefix,
} from './common'
import {
  type View,
  type Preferences,
  defaults,
  rates,
  states,
  directions,
  names,
  labels,
} from '../shared/types'
import {
  parseTime,
  posterURL,
  readable,
  time,
  titleOf,
  wallClock,
  folderOf,
  filterHits,
  playWindows,
} from '../shared/logic'
import { ImportPanel, Projects } from './Home'
import { Still } from './Results'

function Import() {
  const d = useDesk()
  const [name, setName] = useState(makeName)
  const [rate, setRate] = useState(d.append && d.project ? d.project.rate : d.prefs.rate)
  const [ref] = useWidth<HTMLDivElement>()
  const existing = useMemo(
    () => new Set(d.append ? d.data.sources.map((s) => s.path) : []),
    [d.append, d.data.sources],
  )
  const ready = d.draft.filter((r) => r.meta && !r.error && !existing.has(r.path))
  const [omit, set] = useState<Set<string>>(new Set())
  const [turns, rotate] = useState<Record<string, number>>({})
  const picked = ready.filter((r) => !omit.has(r.id))
  const known = picked.reduce((t, r) => t + (r.meta?.duration || 0), 0)
  const [displayAll, flag] = useState(true)
  const rows = displayAll ? d.draft : d.draft.filter((r) => r.error || existing.has(r.path))
  const list = useVirtualizer({
    count: rows.length,
    estimateSize: () => 54,
    getScrollElement: () => ref.current,
    overscan: 6,
  })
  const start = () =>
    void d.start(
      picked.map((r) => r.id),
      name,
      rate,
      d.append || undefined,
      turns,
    )
  return (
    <Modal
      className="import-dialog"
      title={d.append ? '添加录像' : '新建检索任务'}
      width={720}
      close={d.busy ? undefined : d.cancelDraft}
      actions={
        <>
          <span className="muted">
            已选 {picked.length} 份　{time(known)}
            {picked.some((f) => !f.meta?.duration) ? ' + 时长未知' : ''}
          </span>
          <div className="grow" />
          <button className="plain" disabled={!!d.busy} onClick={d.cancelDraft}>
            取消
          </button>
          <button
            className="primary"
            onClick={start}
            disabled={!picked.length || (!d.append && !name.trim()) || !!d.busy}
          >
            {d.busy ? <Busy /> : <Play size={15} fill="currentColor" />}开始分析
          </button>
        </>
      }
    >
      <div className="task-field">
        <label>任务名称</label>
        {d.append ? (
          <strong className="truncate">{d.project?.name}</strong>
        ) : (
          <input
            value={name}
            aria-label="任务名称"
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
        )}
        {d.project && (
          <button className="plain accent" onClick={() => d.setAppend(d.append ? '' : d.data.current)}>
            {d.append ? '另建任务' : '添加到当前任务'}
          </button>
        )}
      </div>
      {!d.append && (
        <div className="task-field">
          <label>这次找</label>
          <Targets compact value={d.target} change={d.setTarget} />
          <span className="muted smalltext">分析后随时可切换</span>
        </div>
      )}
      <div className="row import-summary">
        <label className="choice">
          <input
            type="checkbox"
            checked={!!ready.length && picked.length === ready.length}
            disabled={!ready.length}
            onChange={(e) => set(e.target.checked ? new Set() : new Set(ready.map((r) => r.id)))}
          />
          录像 {d.draft.length}
        </label>
        {d.draft.length > ready.length && (
          <button className="plain warning" onClick={() => flag(!displayAll)}>
            {displayAll ? `${d.draft.length - ready.length} 份不可选` : '显示全部'}
          </button>
        )}
        {!!d.skipped && <span className="warning">跳过 {d.skipped} 个路径</span>}
        <div className="grow" />
        <button className="plain" onClick={() => void d.choose('files', d.append)}>
          <FilePlus2 />
          添加文件
        </button>
        <button className="plain" onClick={() => void d.choose('folder', d.append)}>
          <FolderPlus />
          添加文件夹
        </button>
      </div>
      <div
        className="draft-list"
        ref={ref}
        style={{ height: Math.max(57, Math.min(213, rows.length * 54 + 2)) }}
      >
        <div className="virtual" style={{ height: list.getTotalSize() }}>
          {list.getVirtualItems().map((v) => {
            const row = rows[v.index]
            const turn = turns[row.id] || 0
            const issue = existing.has(row.path) ? '当前任务已包含此录像' : row.error
            return (
              <div
                key={row.id}
                className={cn('draft-row', issue && 'invalid')}
                title={row.path}
                style={{ transform: `translateY(${v.start}px)` }}
              >
                <label className="draft-choice grow">
                  <input
                    type="checkbox"
                    aria-label={row.name}
                    disabled={!!issue}
                    checked={!issue && !omit.has(row.id)}
                    onChange={(e) => {
                      const next = new Set(omit)
                      if (e.target.checked) next.delete(row.id)
                      else next.add(row.id)
                      set(next)
                    }}
                  />
                  {row.meta && !issue && (
                    <div className="draft-picture">
                      <img src={'omni://desk/draft/' + row.id} alt="" style={turnStyle(turn)} />
                    </div>
                  )}
                  <div className="grow">
                    <strong className="truncate">{row.name}</strong>
                    <small className="truncate">
                      {issue ||
                        [
                          folderOf(row.path),
                          turn % 180
                            ? row.meta?.height + ' × ' + row.meta?.width
                            : row.meta?.width + ' × ' + row.meta?.height,
                          turn ? '已顺时针转 ' + turn + '°' : row.path.slice(0, -row.name.length),
                        ].join('　')}
                    </small>
                  </div>
                </label>
                {row.meta && !issue && (
                  <>
                    <button
                      type="button"
                      className={cn('icon draft-rotate', turn !== 0 && 'toggled')}
                      aria-label={'顺时针旋转 ' + row.name}
                      title="顺时针旋转 90°，分析和导出时也会转正，不修改原片"
                      disabled={!!d.busy}
                      onClick={() => rotate((cur) => ({ ...cur, [row.id]: ((cur[row.id] || 0) + 90) % 360 }))}
                    >
                      <RotateCw size={15} />
                    </button>
                    <span>{row.meta.codec.toUpperCase()}</span>
                    <span>{readable(row.size)}</span>
                    <span className="digits">{row.meta.duration ? time(row.meta.duration) : '时长未知'}</span>
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <h4>分析方式</h4>
      <Profiles rate={rate} set={setRate} />
      <Hint>
        {rate === 2
          ? '适合先粗看长录像，可能错过快速经过的目标。'
          : rate === 0
            ? '逐帧分析耗时较长，适合复核短录像。'
            : '同时分析人和各类车辆，选择目标只影响显示。'}{' '}
        静止或被遮挡的目标可能不会出现在抓拍里。
      </Hint>
    </Modal>
  )
}

function Filters() {
  const d = useDesk()
  const [form, set] = useState(d.view)
  const patch = (v: Partial<View>) => set((old) => ({ ...old, ...v }))
  const begin = parseTime(form.begin) ?? 0,
    end = parseTime(form.end) ?? Infinity
  const [byClock, timing] = useState(form.clockBegin != null || form.clockEnd != null)
  const ready = d.data.sources.filter((s) => s.clock != null && (!form.source || form.source === s.id)).length
  const bad =
    !(begin <= end) ||
    (byClock && form.clockBegin != null && form.clockEnd != null && form.clockBegin > form.clockEnd)
  const matches = useMemo(
    () => (bad ? 0 : filterHits(d.data.hits, d.data.sources, form).length),
    [form, d.data.sources, d.data.hits, bad],
  )
  const localValue = (n?: number) => (n == null ? '' : wallClock(n, 0).replace(' ', 'T'))
  const toWall = (v: string) => (v ? Date.parse(v + 'Z') : undefined)
  const apply = () => {
    if (bad) return
    if (form.source && form.source !== d.active?.id) d.openSource(d.sourceMap.get(form.source)!, false)
    const { target, query, begin, end, source, order, area, movement, direction, clockBegin, clockEnd } = form
    d.change(
      { target, query, begin, end, source, order, area, movement, direction, clockBegin, clockEnd },
      true,
    )
    d.close()
  }
  return (
    <Modal
      title="筛选与排序"
      width={572}
      close={d.close}
      actions={
        <>
          <button
            className="plain"
            onClick={() => {
              d.clearFilters()
              d.close()
            }}
          >
            全部重置
          </button>
          <span className="fine">{bad ? '请检查时间' : '当前符合 ' + matches + ' 条'}</span>
          <div className="grow" />
          <button className="secondary" onClick={d.close}>
            取消
          </button>
          <button className="primary" disabled={bad} onClick={apply}>
            应用筛选
          </button>
        </>
      }
    >
      <h4>搜索文件名、类别或备注</h4>
      <input
        autoFocus
        className="block"
        placeholder="例如 北门、红色雨衣"
        value={form.query}
        maxLength={160}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply()
        }}
        onChange={(e) => patch({ query: e.target.value })}
      />
      <h4>目标类别</h4>
      <Targets compact value={form.target} change={(target) => patch({ target, movement: undefined })} />
      <div className="quick-targets">
        <button
          className={cn('soft', form.movement === 'person' && 'toggled')}
          onClick={() => patch({ target: [1], movement: form.movement === 'person' ? undefined : 'person' })}
        >
          只标了人
        </button>
        <button
          className={cn('soft', form.movement === 'rider' && 'toggled')}
          onClick={() => patch({ target: [1], movement: form.movement === 'rider' ? undefined : 'rider' })}
        >
          人和两轮车同框
        </button>
        <button
          className={cn('soft', form.target.join() === '2,4,9' && 'toggled')}
          onClick={() => patch({ target: [2, 4, 9], movement: undefined })}
        >
          两轮车
        </button>
        <button
          className={cn('soft', form.target.join() === '6,8' && 'toggled')}
          onClick={() => patch({ target: [6, 8], movement: undefined })}
        >
          公交与卡车
        </button>
      </div>
      <div className="filter-pair">
        <div>
          <h4>录像来源</h4>
          <select
            className="block"
            aria-label="录像来源"
            value={form.source}
            onChange={(e) =>
              patch({
                source: e.target.value,
                area: form.area?.source === e.target.value ? form.area : undefined,
              })
            }
          >
            <option value="">全部录像</option>
            {d.data.sources.map((s, i) => (
              <option key={s.id} value={s.id}>
                {i + 1}. {titleOf(s)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <h4>画面内移动方向</h4>
          <select
            className="block"
            aria-label="移动方向"
            value={form.direction || ''}
            onChange={(e) => patch({ direction: (e.target.value || undefined) as View['direction'] })}
          >
            <option value="">不限方向</option>
            {Object.entries(directions).map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
        </div>
      </div>
      {form.direction && (
        <p className="smalltext muted">按画面里起点到终点的主要方向估算。折返或方向不清的目标可能被过滤。</p>
      )}
      <div className="row time-type">
        <h4>时间范围</h4>
        <div className="grow" />
        <button
          className={cn('plain', !byClock && 'accent')}
          onClick={() => {
            timing(false)
            patch({ clockBegin: undefined, clockEnd: undefined })
          }}
        >
          片内时间
        </button>
        <button
          className={cn('plain', byClock && 'accent')}
          onClick={() => {
            timing(true)
            patch({ begin: '', end: '', order: 'clock' })
          }}
        >
          拍摄时间
        </button>
      </div>
      {byClock ? (
        <>
          <div className="row wall-inputs">
            <input
              type="datetime-local"
              step="1"
              aria-label="起始拍摄时间"
              value={localValue(form.clockBegin)}
              onChange={(e) => patch({ clockBegin: toWall(e.target.value) })}
            />
            <span className="muted">至</span>
            <input
              type="datetime-local"
              step="1"
              aria-label="结束拍摄时间"
              value={localValue(form.clockEnd)}
              onChange={(e) => patch({ clockEnd: toWall(e.target.value) })}
            />
          </div>
          <p className={cn('smalltext', bad || !ready ? 'warning' : 'muted')}>
            {bad
              ? '结束时间不能早于开始时间。'
              : ready
                ? '范围内有 ' + ready + ' 份已校准录像，填写时间后会排除未校准的录像。'
                : '当前没有已校准的录像。请先在回放区点「校准时间」。'}
          </p>
        </>
      ) : (
        <>
          <div className="row">
            <input
              className="grow"
              aria-label="片内开始"
              value={form.begin}
              onChange={(e) => patch({ begin: e.target.value })}
              placeholder="片头"
            />
            <span className="muted">至</span>
            <input
              className="grow"
              aria-label="片内结束"
              value={form.end}
              onChange={(e) => patch({ end: e.target.value })}
              placeholder="片尾"
            />
          </div>
          <p className={cn('smalltext', bad ? 'warning' : 'muted')}>
            {bad
              ? '请按时分秒填写，结束时间不能早于开始时间。'
              : '支持秒数或 00:01:30，每份原片从零开始计算。'}
          </p>
        </>
      )}
      <h4>排列顺序</h4>
      <select
        className="block"
        aria-label="排列顺序"
        value={form.order}
        onChange={(e) => patch({ order: e.target.value as View['order'] })}
      >
        <option value="source">按录像分组，从早到晚</option>
        <option value="reverse">按录像分组，倒序查看</option>
        <option value="clock">按已校准的拍摄时间合并排序</option>
      </select>
      {form.order === 'clock' && <Hint>只有手动校准过时间的录像会合排，其余按录像分组放在后面。</Hint>}
      <div className="row area-row">
        <button
          className="soft"
          disabled={bad}
          onClick={() => {
            apply()
            d.setAreas(true)
          }}
        >
          <Scan />
          应用并在画面上圈选
        </button>
        {form.area && (
          <button className="plain" onClick={() => patch({ area: undefined })}>
            移除选区
          </button>
        )}
      </div>
    </Modal>
  )
}
function Details() {
  const d = useDesk(),
    s = d.sourceMap.get(d.editId)!
  const meta = s.meta!
  const [alias, setAlias] = useState(s.alias)
  const [relinking, setLink] = useState(false)
  const [t, clock] = useState(s.clock == null ? '' : new Date(s.clock).toISOString().slice(0, 19))
  const [offset, setOffset] = useState('00:00:00')
  const start = parseTime(offset)
  const base = t && start != null ? Date.parse(t + 'Z') - start * 1000 : undefined
  const bad = t && (start == null || !Number.isFinite(base) || start > meta.duration)
  const save = async () => {
    try {
      await api.editSource(s.id, { alias, clock: base })
      d.close()
      d.message('已保存录像信息。片内回放位置保持不变。')
    } catch (e) {
      d.fail(e)
    }
  }
  const relink = async () => {
    setLink(true)
    try {
      if (await api.relink(s.id)) d.message('原片已重新关联。')
    } catch (e) {
      d.fail(e)
    } finally {
      setLink(false)
    }
  }
  return (
    <Modal
      width={568}
      title="录像详情"
      close={d.close}
      actions={
        <>
          <button className="plain danger" onClick={() => void d.remove(s.batch, s.id)}>
            <Trash2 />
            移除记录
          </button>
          <div className="grow" />
          <button className="secondary" onClick={d.close}>
            取消
          </button>
          <button className="primary" disabled={!!bad || relinking} onClick={() => void save()}>
            保存
          </button>
        </>
      }
    >
      <div className="detail-file">
        <div className="detail-poster">
          <img src={posterURL(s)} alt="" style={turnStyle(s.turn)} />
        </div>
        <div className="grow">
          <strong>{s.name}</strong>
          <div className="fine selectable">{s.path}</div>
          <small>
            {meta.width} × {meta.height}　{meta.codec.toUpperCase()}　{meta.fps.toFixed(2)} 帧/秒　
            {readable(s.size)}
          </small>
        </div>
      </div>
      <div className="row">
        <button className="soft" onClick={() => void api.reveal(s.id).catch(d.fail)}>
          <FolderOpen />
          所在文件夹
        </button>
        <button className="soft" disabled={relinking || s.status === 'running'} onClick={() => void relink()}>
          {relinking ? <Busy /> : <Link2 />}重新定位原片
        </button>
      </div>
      <div className="info-block">
        <div className="row">
          <strong>{states[s.status]}</strong>
          <span>{rates[s.rate]}模式</span>
          <div className="grow" />
          <span className="digits">
            {time(s.at, true)} / {time(meta.duration, true)}
          </span>
        </div>
        {s.error && (
          <div className="warning">
            {s.error}{' '}
            <button className="plain" onClick={() => d.command('retry', s.id)}>
              重试
            </button>
          </div>
        )}
        {s.gaps.length > 0 && (
          <div className="warning">
            时间跳跃　{s.gaps.map((g) => g.map((x) => time(x, true)).join(' 至 ')).join('，')}
          </div>
        )}
        <details>
          <summary>查看原片校验值</summary>
          <div className="selectable fine">{s.sha ? 'SHA-256　' + s.sha : '尚未完成原片校验。'}</div>
        </details>
      </div>
      <h4>录像名称</h4>
      <input
        className="block"
        maxLength={80}
        value={alias}
        onChange={(e) => setAlias(e.target.value)}
        placeholder="例如 北门入口，留空则显示文件名"
      />
      <h4>手动校准拍摄时间</h4>
      <div className="row calibration">
        <label>
          片内位置
          <input value={offset} onChange={(e) => setOffset(e.target.value)} />
        </label>
        <label>
          这一帧对应的拍摄时间
          <input
            className="block"
            type="datetime-local"
            step={1}
            value={t}
            onChange={(e) => clock(e.target.value)}
          />
        </label>
      </div>
      <div className="row">
        {d.active?.id === s.id && (
          <button
            className="plain accent"
            onClick={() => {
              const x = d.clock.current
              setOffset(time(x, true))
              if (base != null && Number.isFinite(base))
                clock(new Date(base + x * 1000).toISOString().slice(0, 19))
            }}
          >
            使用当前播放位置
          </button>
        )}
        <div className="grow" />
        {t && (
          <button
            className="plain"
            onClick={() => {
              clock('')
              setOffset('00:00:00')
            }}
          >
            清除校准
          </button>
        )}
      </div>
      <Hint>
        {bad
          ? '请检查片内位置和日期。'
          : base != null
            ? '推算片头时间为 ' + wallClock(base, 0)
            : '对照画面上的时钟填写。校准用于筛选、显示和导出，不修改原片。'}
      </Hint>
    </Modal>
  )
}
function Jump() {
  const d = useDesk()
  const [v, set] = useState(time(d.clock.current, true))
  const t = parseTime(v)
  const valid = t != null && Number.isFinite(t) && t <= (d.active?.meta?.duration || Infinity)
  const go = () => {
    if (valid) {
      // The time shown to the operator is rounded to the nearest millisecond.
      // Include the last microsecond that still rounds to that displayed time.
      d.go(d.active!.id, t === 0 ? 0 : t! + 0.000499, false, d.selected?.id, false)
      d.close()
    }
  }
  return (
    <Modal
      title="跳转到片内位置"
      close={d.close}
      width={396}
      actions={
        <button className="primary" disabled={!valid} onClick={go}>
          跳转
        </button>
      }
    >
      <input
        className="block digits"
        autoFocus
        onFocus={(e) => e.target.select()}
        value={v}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') go()
        }}
      />
      <Hint>
        输入秒数或时分秒，例如 29.267 或 00:00:29.267。全片时长 {time(d.active!.meta?.duration || 0, true)}。
      </Hint>
    </Modal>
  )
}

function Classify() {
  const d = useDesk(),
    item = d.selected!
  const [value, select] = useState(item.labels)
  return (
    <Modal
      width={428}
      title="修正目标类别"
      close={d.close}
      actions={
        <>
          <button
            className="plain"
            disabled={!item.original}
            onClick={() => {
              void d.mark([item.id], { restoreLabels: true })
              d.close()
            }}
          >
            恢复原类别
          </button>
          <div className="grow" />
          <button
            className="primary"
            disabled={!value.length && !item.manual}
            onClick={() => {
              void d.mark([item.id], { labels: value })
              d.close()
            }}
          >
            确认修改
          </button>
        </>
      }
    >
      <div className="class-photo">
        <Still large item={item} />
      </div>
      <h4>可多选，骑行者可以同时选人和车</h4>
      <div className="class-list">
        {labels.map((n) => (
          <button
            key={n}
            className={cn('soft', value.includes(n) && 'toggled')}
            onClick={() => select((keys) => (keys.includes(n) ? keys.filter((k) => k !== n) : [...keys, n]))}
          >
            <LabelIcon n={n} />
            {names[n]}
          </button>
        ))}
      </div>
      <Hint>只修改本条抓拍的类别，修改后可能不在当前筛选范围内。</Hint>
    </Modal>
  )
}
function Export() {
  const d = useDesk()
  const [scope, set] = useState('selection')
  const [images, pics] = useState(true),
    [originalSize, setOriginalSize] = useState(false),
    [mergeClips, merge] = useState(true),
    [clips, video] = useState(false),
    [csv, list] = useState(true)
  const [pre, before] = useState(d.prefs.pre),
    [tail, after] = useState(d.prefs.tail)
  const stars = d.data.hits.filter((h) => h.star && !h.dismissed)
  const ids =
    scope === 'selection'
      ? d.exportIds
      : scope === 'filtered'
        ? d.filtered.map((h) => h.id)
        : stars.map((h) => h.id)
  const summary = useMemo(() => {
    if (!clips || ids.length < 2) return
    const chosen = new Set(ids)
    const segments = playWindows(
      d.data.hits.filter((h) => chosen.has(h.id)),
      d.data.sources,
      pre,
      tail,
    )
    return (
      '合计 ' +
      segments.length +
      ' 段，约 ' +
      time(Math.ceil(segments.reduce((n, w) => n + w.end - w.start, 0)), false, false)
    )
  }, [ids, clips, d.data.hits, d.data.sources, pre, tail])
  const start = async () => {
    d.close()
    d.setExporting({ type: 'export', done: 0, total: ids.length, detail: '选择导出位置' })
    try {
      const result = await api.export({
        images,
        clips,
        csv,
        pre,
        tail,
        ids,
        originalSize: images && originalSize,
        mergeClips: clips && ids.length > 1 && mergeClips,
      })
      if (result)
        d.message(
          `${result.cancelled ? '导出已中止' : '已导出'} ${result.total} 条${result.errors ? '，有 ' + result.errors + ' 个文件未成功，请看说明。' : ''}`,
          '打开文件夹',
          () => void api.showExport().catch(d.fail),
          !!result.errors,
        )
    } catch (e) {
      d.fail(e)
    } finally {
      d.setExporting(undefined)
    }
  }
  return (
    <Modal
      width={495}
      title="导出复查资料"
      close={d.close}
      actions={
        <>
          <button className="secondary" onClick={d.close}>
            取消
          </button>
          <button
            className="primary"
            onClick={() => void start()}
            disabled={
              !ids.length || !(images || clips || csv) || ![pre, tail].every((n) => n >= 0 && n <= 60)
            }
          >
            <Download />
            选择位置并导出
          </button>
        </>
      }
    >
      <h4>导出范围</h4>
      <select className="block" value={scope} onChange={(e) => set(e.target.value)}>
        <option value="selection">当前选择（{d.exportIds.length} 条）</option>
        <option value="filtered">当前筛选的所有抓拍（{d.filtered.length} 条）</option>
        <option value="stars">整个任务的重点（{stars.length} 条）</option>
      </select>
      <h4>保存内容</h4>
      <label className="check-option">
        <input type="checkbox" checked={csv} onChange={(e) => list(e.target.checked)} />
        <FileSpreadsheet />
        <strong>复查清单</strong>
        <span className="fine">CSV，含时间、来源与备注</span>
      </label>
      <label className="check-option">
        <input type="checkbox" checked={images} onChange={(e) => pics(e.target.checked)} />
        <FileImage />
        <strong>抓拍图片</strong>
        <span className="fine">JPG，全景无标框</span>
      </label>
      {images && (
        <label className="check-option nested">
          <input type="checkbox" checked={originalSize} onChange={(e) => setOriginalSize(e.target.checked)} />
          <strong>按原片分辨率抓取</strong>
          <span className="fine">需连接原片，耗时更长</span>
        </label>
      )}
      <label className="check-option">
        <input type="checkbox" checked={clips} onChange={(e) => video(e.target.checked)} />
        <FileVideo />
        <strong>视频片段</strong>
        <span className="fine">MP4，从原片重新编码</span>
      </label>
      {summary && (
        <label className="check-option nested">
          <input type="checkbox" checked={mergeClips} onChange={(e) => merge(e.target.checked)} />
          <strong>合并同一录像的重叠片段</strong>
          <span className="fine">{mergeClips ? summary : '每条单独保存'}</span>
        </label>
      )}
      {clips && (
        <div className="row pads">
          开始前{' '}
          <input type="number" min={0} max={60} value={pre} onChange={(e) => before(+e.target.value)} /> 秒
          <div className="grow" />
          结束后{' '}
          <input type="number" min={0} max={60} value={tail} onChange={(e) => after(+e.target.value)} /> 秒
        </div>
      )}
      <Hint>
        {csv && images
          ? '同时导出清单和图片，会附一份可离线查看、打印的图册。'
          : '另建文件夹保存资料及分析范围说明。'}
        导出资料仅供复核，请保留原片。
      </Hint>
    </Modal>
  )
}
function Settings() {
  const d = useDesk()
  const [form, set] = useState(d.prefs)
  const [stats, info] = useState<Awaited<ReturnType<typeof api.stats>>>()
  const [result, setResult] = useState('')
  const [checking, spin] = useState(false)
  const patch = (p: Partial<Preferences>) => set((f) => ({ ...f, ...p }))
  useEffect(() => {
    api.stats().then(info).catch(d.fail)
  }, [])
  const test = async () => {
    spin(true)
    try {
      setResult(await api.diagnose())
    } catch (e) {
      setResult(errorText(e))
    } finally {
      spin(false)
    }
  }
  return (
    <Modal
      width={556}
      title="设置"
      close={d.close}
      actions={
        <>
          <button className="plain" onClick={() => set(defaults)}>
            恢复默认值
          </button>
          <div className="grow" />
          <button className="plain" onClick={() => d.sheet('about')}>
            关于万帧
          </button>
          <button
            className="primary"
            onClick={() => {
              d.apply(form)
              d.close()
            }}
          >
            保存设置
          </button>
        </>
      }
    >
      <LicenseInfo />
      <div className="setting-row">
        <span>外观</span>
        <div className="switcher">
          {(['dark', 'light', 'system'] as const).map((n) => (
            <button key={n} className={cn(n === form.theme && 'active')} onClick={() => patch({ theme: n })}>
              {{ dark: '深色', light: '浅色', system: '跟随系统' }[n]}
            </button>
          ))}
        </div>
      </div>
      <h4>新任务默认分析方式</h4>
      <Profiles rate={form.rate} set={(rate) => patch({ rate })} />
      {mac && (
        <label className="setting-row">
          <span>
            自动使用 Mac 芯片加速<small>Apple 芯片可用，首次准备期间先用处理器分析</small>
          </span>
          <input
            type="checkbox"
            checked={form.accelerated}
            onChange={(e) => patch({ accelerated: e.target.checked })}
          />
        </label>
      )}
      <div className="setting-row">
        <span>
          处理器线程<small>从下一份录像生效，卡顿时可调低</small>
        </span>
        <select value={form.threads} onChange={(e) => patch({ threads: Number(e.target.value) })}>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <option key={n} value={n}>
              {n} 线程{n === 4 ? '（默认）' : ''}
            </option>
          ))}
        </select>
      </div>
      <div className="setting-row">
        <span>
          片段回放<small>从经过开始前播放到结束后</small>
        </span>
        <div className="row pads">
          前{' '}
          <select
            aria-label="提前播放"
            value={form.pre}
            onChange={(e) => patch({ pre: Number(e.target.value) })}
          >
            {[0, 1, 2, 3, 5, 10, 15, 30].map((n) => (
              <option key={n} value={n}>
                {n} 秒
              </option>
            ))}
          </select>
          后{' '}
          <select
            aria-label="延后播放"
            value={form.tail}
            onChange={(e) => patch({ tail: Number(e.target.value) })}
          >
            {[0, 1, 2, 3, 5, 10, 15, 30].map((n) => (
              <option key={n} value={n}>
                {n} 秒
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="storage">
        <div className="row">
          <HardDrive size={16} />
          <strong>本机存储</strong>
          <span className="grow" />
          <span>
            {stats ? `任务缓存 ${readable(stats.cache)}，可用 ${readable(stats.free)}` : '正在统计…'}
          </span>
        </div>
        <p className="fine selectable">{stats?.location}</p>
        <p>原片只记录位置。要释放空间，请在任务库移除不再需要的任务。</p>
      </div>
      <div className="row">
        <button className="soft" onClick={() => void test()} disabled={checking}>
          {checking ? <Busy /> : <MonitorCheck />}检查本机引擎
        </button>
        <span className="muted smalltext">{result}</span>
      </div>
    </Modal>
  )
}
function Help() {
  const d = useDesk()
  const commands = [
    ['0 / 1 / 2', '全部、找人、找车'],
    ['↑ / ↓', '上一条、下一条'],
    ['空格', '播放或暂停'],
    ['← / →', '按实际画面逐帧看'],
    ['Shift + ← / →', '后退或前进 5 秒'],
    ['Enter', '定位到抓拍帧'],
    ['H', '显示或隐藏目标框，回放位置为估计，导出不带框'],
    ['S / R / V', '重点、待核实、已看'],
    ['X', '排除或恢复'],
    ['G', '跳到片内时间'],
    ['C', '保存当前帧为重点'],
    ['F / Esc', '大屏回看、返回'],
    [prefix + 'F', '筛选与排序'],
    [prefix + 'B', '显示或隐藏录像栏'],
    [prefix + 'E', '导出复查资料'],
  ]
  return (
    <Modal
      width={654}
      title="使用说明与快捷键"
      close={d.close}
      actions={
        <>
          <button className="plain" onClick={() => d.sheet('about')}>
            关于万帧
          </button>
          <div className="grow" />
          <button className="primary" onClick={d.close}>
            知道了
          </button>
        </>
      }
    >
      <div className="help-copy">
        <p>
          <strong>先选目标。</strong>{' '}
          新建任务，选择文件或含子目录的文件夹。一次分析六类目标，换目标无需重跑。找车也包含自行车、摩托车和细类难辨的两轮车。
        </p>
        <p>
          <strong>点抓拍回原片。</strong>{' '}
          用鼠标滚轮放大，按住拖动画面。时间轴下方的标记可直接跳到对应经过。圈选画面区域，只看轨迹中心经过这里的抓拍。
        </p>
        <p>
          <strong>边看边记。</strong>{' '}
          用相机保存当前帧，剪刀点两次保存一段。已看、重点、待核实由你标记。退到任务库可以随时续看，关闭应用会暂停未完成的分析。
        </p>
      </div>
      <div className="help-keys">
        {commands.map(([k, v]) => (
          <div key={k}>
            <kbd>{k}</kbd>
            <span>{v}</span>
          </div>
        ))}
      </div>
      <Hint>
        移动筛选适合固定机位。被遮挡、静止、远处、快速经过或强光下的目标可能漏检或分错。不要仅凭空列表判断没有人，请核查原片和未分析的时段。
      </Hint>
    </Modal>
  )
}
function About() {
  const d = useDesk()
  return (
    <Modal
      title="关于万帧"
      close={d.close}
      actions={
        <button className="primary" onClick={d.close}>
          关闭
        </button>
      }
    >
      <div className="about">
        <Logo size={55} />
        <h2>万帧 OmniFrame</h2>
        <p>本机录像检索与复查工具　{d.data.version}</p>
      </div>
      <div className="help-copy">
        <p>支持人、自行车、摩托车、汽车、公交车和卡车的移动线索。分类结果只供人工复查。</p>
        <p>应用使用 Electron、React、RF-DETR Nano、ONNX Runtime 与 PyAV。组件说明随程序一同提供。</p>
      </div>
    </Modal>
  )
}
export function Dialogs() {
  const d = useDesk()
  let panel = null
  switch (d.dialog) {
    case 'new':
      panel = (
        <Modal width={688} title="新建任务" close={d.close}>
          <ImportPanel mini />
        </Modal>
      )
      break
    case 'import':
      panel = <Import />
      break
    case 'projects':
      panel = <Projects />
      break
    case 'filters':
      panel = <Filters />
      break
    case 'settings':
      panel = <Settings />
      break
    case 'help':
      panel = <Help />
      break
    case 'about':
      panel = <About />
      break
    case 'classify':
      if (d.selected) panel = <Classify />
      break
    case 'jump':
      if (d.active) panel = <Jump />
      break
    case 'edit':
      if (d.sourceMap.has(d.editId)) panel = <Details />
      break
    case 'export':
      panel = <Export />
      break
    case 'cancel':
      panel = (
        <Modal
          title="取消分析？"
          close={d.close}
          actions={
            <>
              <button className="secondary" onClick={d.close}>
                返回
              </button>
              <button
                className="danger-solid"
                onClick={() => {
                  d.command('cancel', d.cancelId)
                  d.close()
                }}
              >
                取消分析
              </button>
            </>
          }
        >
          将停止{d.cancelId ? '这份录像' : '本任务中尚未完成的录像'}
          的分析，保留原片和已生成的结果。之后可从当前进度继续。
        </Modal>
      )
      break
  }
  return (
    <>
      {panel}
      {d.scan && (
        <Modal
          title="正在读取录像"
          width={406}
          actions={
            <button className="soft" onClick={() => void api.stopScan()}>
              停止读取
            </button>
          }
        >
          <div className="row">
            <Busy />
            已读取 {d.scan.done} / {d.scan.total} 份
          </div>
          <progress max={Math.max(d.scan.total, 1)} value={d.scan.done} />
        </Modal>
      )}
    </>
  )
}
