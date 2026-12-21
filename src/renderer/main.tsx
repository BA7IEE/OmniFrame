import { Component, useState, useEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  Check,
  ChevronRight,
  CircleCheck,
  Download,
  HelpCircle,
  Keyboard,
  MonitorCheck,
  Play,
  ScanSearch,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react'
import { Busy, cn, IconButton, Logo, api } from './common'
import { Desk, useDesk, useStudio, errorText } from './studio'
import { Header, Welcome } from './Home'
import { Dialogs } from './Dialogs'
import { Library } from './Library'
import { Results } from './Results'
import { Viewer } from './Player'
import './base.css'
import './workspace.css'
import './dialogs.css'

function Work() {
  const d = useDesk()
  const [width, set] = useState<number>()
  return (
    <main
      className={cn('work', d.theater && 'theater', d.prefs.hideLibrary && 'library-hidden')}
      key={d.data.current}
    >
      {!d.prefs.hideLibrary && <Library />}
      <div
        className="work-center"
        style={{ '--player-width': (width || d.prefs.playerWidth) + '%' } as React.CSSProperties}
      >
        <Results />
        <div
          className="grip"
          role="separator"
          aria-orientation="vertical"
          aria-label="调整回放区宽度"
          onDoubleClick={() => d.apply({ playerWidth: 45 })}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const r = e.currentTarget.parentElement!.getBoundingClientRect()
            set(Math.min(65, Math.max(32, ((r.right - e.clientX) / r.width) * 100)))
          }}
          onLostPointerCapture={() => {
            if (width) d.apply({ playerWidth: width })
            set(undefined)
          }}
        />
        {d.active && <Viewer />}
      </div>
    </main>
  )
}
function Status() {
  const d = useDesk()
  const pending = d.data.sources.filter((f) => f.status === 'running' || f.status === 'queued')
  const stopped = d.data.sources.filter((f) => f.status === 'paused' || f.status === 'cancelled')
  const problems = d.data.sources.filter((f) => f.status === 'failed' || f.gaps.length)
  const other = d.data.running && d.data.running.batch !== d.data.current ? d.data.running : null
  return (
    <footer>
      <span>
        <ShieldCheck size={14} />
        本机处理
      </span>
      <i />
      {problems.length > 0 && (
        <button className="warning" onClick={() => d.edit(problems[0].id)}>
          <AlertCircle size={14} />
          {problems.length} 份需检查
        </button>
      )}
      {pending.length ? (
        <button onClick={() => d.apply({ hideLibrary: false })}>
          <span className="live-dot" />
          分析中，剩余 {pending.length} 份
        </button>
      ) : stopped.length ? (
        <button onClick={() => d.command('continue')}>
          <Play />
          {stopped.length} 份未完成，继续
        </button>
      ) : (
        <span>已分析 {d.data.sources.filter((s) => s.status === 'done').length} 份</span>
      )}
      <span>
        已看 {d.seen} / {d.data.hits.filter((h) => !h.dismissed).length} 条
      </span>
      {other && <button onClick={() => d.sheet('projects')}>后台分析　{other.name}</button>}
      <div className="grow" />
      {d.exporting ? (
        <div className="export-progress">
          <Download size={14} />
          <span>{d.exporting.detail}</span>
          <progress value={d.exporting.done} max={d.exporting.total} />
          <button onClick={() => void api.stopExport()}>停止导出</button>
        </div>
      ) : (
        <button className="shortcuts-link" onClick={() => d.sheet('help')}>
          <Keyboard size={14} /> 快捷键
        </button>
      )}
    </footer>
  )
}
function Feedback() {
  const d = useDesk()
  const [dragging, drag] = useState(false)
  useEffect(() => {
    let timer: number
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      drag(true)
      clearTimeout(timer)
      timer = window.setTimeout(() => drag(false), 300)
    }
    const end = () => drag(false)
    window.addEventListener('dragover', enter)
    window.addEventListener('drop', end)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('dragover', enter)
      window.removeEventListener('drop', end)
    }
  }, [])
  const toast = d.toast
  const [host, setHost] = useState<Element>(document.body)
  useEffect(() => {
    setHost(document.querySelector('dialog[open]:last-of-type') || document.body)
  }, [d.dialog, d.scan, toast])
  return (
    <>
      {dragging && (
        <div className="file-drop">
          <UploadCloud size={40} />
          松开以导入录像或文件夹
        </div>
      )}
      {toast &&
        createPortal(
          <div className={cn('toast', toast.warn && 'warn')} role="status">
            {toast.warn ? <AlertCircle /> : <CircleCheck />}
            <span>{toast.text}</span>
            {toast.action && (
              <button
                onClick={() => {
                  toast.action?.()
                  d.toastSet(undefined)
                }}
              >
                {toast.label}
              </button>
            )}
            <IconButton title="关闭提示" onClick={() => d.toastSet(undefined)}>
              <X />
            </IconButton>
          </div>,
          host,
        )}
    </>
  )
}
function App() {
  const desk = useStudio()
  useEffect(() => {
    document.documentElement.dataset.theme = desk.prefs.theme
  }, [desk.prefs.theme])
  if (!desk.ready)
    return (
      <main className="welcome">
        <Logo size={42} />
      </main>
    )
  return (
    <Desk.Provider value={desk}>
      <Header />
      {desk.project ? (
        <>
          <Work />
          <Status />
        </>
      ) : (
        <Welcome />
      )}
      <Dialogs />
      <Feedback />
    </Desk.Provider>
  )
}
class Recover extends Component<{ children: ReactNode }, { failed: string }> {
  state = { failed: '' }
  static getDerivedStateFromError(e: unknown) {
    return { failed: errorText(e) }
  }
  render() {
    if (this.state.failed)
      return (
        <div className="blank">
          <Logo size={42} />
          <h3>界面暂时无法显示</h3>
          <p>本机分析任务独立运行。重新加载后可以继续查看。</p>
          <button className="primary" onClick={() => location.reload()}>
            重新加载
          </button>
          <small>{this.state.failed}</small>
        </div>
      )
    return this.props.children
  }
}
createRoot(document.getElementById('root')!).render(
  <Recover>
    <App />
  </Recover>,
)
