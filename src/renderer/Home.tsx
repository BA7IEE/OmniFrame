import { useState, useEffect } from 'react'
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  FileVideo,
  FolderOpen,
  FolderPlus,
  FolderClock,
  HelpCircle,
  Plus,
  Settings2,
  Download,
  ShieldCheck,
  Trash2,
  PencilLine,
  Search,
  PanelLeft,
  LockKeyhole,
} from 'lucide-react'
import { useDesk } from './studio'
import { api, cn, IconButton, Logo, mac, Modal, Popover, prefix, Targets } from './common'
import { time } from '../shared/logic'
import type { Overview } from '../shared/types'
import { LicenseInfo } from './Activation'

export function Header() {
  const d = useDesk()
  return (
    <header className={cn('topbar', mac && !d.fullscreen && 'mac')}>
      <div className="wordmark">
        <Logo />
        <span>万帧</span>
        <b>OmniFrame</b>
      </div>
      {d.project ? (
        <>
          <div className="divider" />
          {d.theater ? (
            <button className="plain" onClick={() => d.setTheater(false)}>
              <ArrowLeft />
              返回抓拍
            </button>
          ) : (
            <>
              <IconButton
                title={d.prefs.hideLibrary ? '显示录像栏' : '收起录像栏'}
                onClick={() => d.apply({ hideLibrary: !d.prefs.hideLibrary })}
              >
                <PanelLeft />
              </IconButton>
              <button
                className="project-switch plain"
                title="切换或管理任务"
                onClick={() => d.sheet('projects')}
              >
                <span className="truncate">{d.project.name}</span>
                <ChevronDown size={14} />
              </button>
            </>
          )}
        </>
      ) : null}
      <div className="grow" />
      {d.project ? (
        <>
          <button className="soft export-button" onClick={() => d.delivery()} title={prefix + 'E'}>
            <Download />
            导出
          </button>
          <Popover
            title="导入"
            buttonClass="primary"
            label={
              <>
                <Plus size={18} />
                导入
                <ChevronDown size={13} />
              </>
            }
          >
            {(close) => (
              <>
                <div className="menu-title">添加到当前任务</div>
                <button
                  className="menu-line"
                  onClick={() => {
                    close()
                    void d.choose('files', d.project?.id)
                  }}
                >
                  <FileVideo />
                  选择录像<kbd>{prefix}O</kbd>
                </button>
                <button
                  className="menu-line"
                  onClick={() => {
                    close()
                    void d.choose('folder', d.project?.id)
                  }}
                >
                  <FolderOpen />
                  选择文件夹
                </button>
                <hr />
                <button
                  className="menu-line"
                  onClick={() => {
                    close()
                    d.newProject()
                  }}
                >
                  <FolderPlus />
                  新建任务<kbd>{prefix}N</kbd>
                </button>
              </>
            )}
          </Popover>
          <div className="divider" />
        </>
      ) : (
        <span className="local-note">
          <ShieldCheck size={16} />
          本机处理
        </span>
      )}
      <LicenseInfo compact />
      <IconButton title="使用说明与快捷键" onClick={() => d.sheet('help')}>
        <HelpCircle />
      </IconButton>
      <IconButton title="设置" onClick={() => d.sheet('settings')}>
        <Settings2 />
      </IconButton>
    </header>
  )
}
function Artwork() {
  return (
    <svg className="intro-art" viewBox="0 0 260 144" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="film" x2=".85" y2="1">
          <stop stopColor="#3c7885" />
          <stop offset="1" stopColor="#1d3c51" />
        </linearGradient>
        <linearGradient id="road" x1=".6" x2=".35" y2="1">
          <stop stopColor="#83cdd1" />
          <stop offset="1" stopColor="#368893" />
        </linearGradient>
        <linearGradient id="sky" x2=".75" y2="1">
          <stop stopColor="#427e88" />
          <stop offset="1" stopColor="#74b5b7" />
        </linearGradient>
        <clipPath id="picture">
          <rect x="53" y="34" width="154" height="91" rx="8" />
        </clipPath>
      </defs>
      <g opacity=".6" stroke="#578899">
        <path d="M12 84H46M25 67h23M217 86h31m-17-19h-15" strokeDasharray="3 5" />
        <circle cx="25" cy="99" r="2" />
        <circle cx="239" cy="48" r="2" />
      </g>
      <g transform="rotate(-9 130 70)">
        <rect x="50" y="20" width="154" height="92" rx="9" fill="#28495e" stroke="#497c91" />
      </g>
      <g transform="rotate(7 130 70)">
        <rect x="56" y="23" width="154" height="92" rx="9" fill="url(#film)" stroke="#579699" />
      </g>
      <g clipPath="url(#picture)">
        <rect x="53" y="34" width="154" height="91" fill="url(#sky)" />
        <circle cx="171" cy="53" r="11" fill="#addfdb" fillOpacity=".6" />
        <path
          fill="#366370"
          d="M53 79V64h14V48h19v9h11v-4h8v17h12V60h10v-8h19v18h10v-5h15v6h5V60h10v-6h24v25Z"
        />
        <path fill="#274b5f" d="M53 79V50h7v13h14v7h9V58h8v8h18v7h24v-7h16v-7h6v11h14v-3h7v8h13V64h23v15Z" />
        <path d="M53 78h154v52H53z" fill="#255060" />
        <path d="M53 126L142 78h24l31 48Z" fill="url(#road)" />
        <path d="M53 125L142 78m63 44-39-44" stroke="#b0e5df" strokeWidth="1" />
        <path d="M112 126l17-20m4-5 8-10m3-3 4-5" stroke="#d3f6e8" strokeWidth="2" />
        <path d="M53 97l82-19m72 12-38-12" stroke="#5b9a9f" strokeWidth="2" />
        <path d="M86 82V48h13M198 83V60h-8" stroke="#214856" strokeWidth="2" strokeLinecap="round" />
        <path d="M108 97l15-12M84 102l26-12" stroke="#72b8bb" strokeWidth="1.3" />
        <g fill="#183947">
          <rect x="142" y="92" width="31" height="12" rx="4" />
          <path d="M144 94l4-9q1-2 4-2h11q3 0 4 2l4 9Z" />
          <rect x="144" y="100" width="5" height="7" rx="1.8" />
          <rect x="166" y="100" width="5" height="7" rx="1.8" />
        </g>
        <path d="M148 91l2.6-5.4h13.5L167 91Z" fill="#75b3bb" />
        <path d="M145 97h5m15 0h5" stroke="#ffc784" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M154 100h7" stroke="#9fc9d1" strokeWidth="2" />
        <path
          d="M137 86v-8h8m25 0h8v8m0 18v8h-8m-25 0h-8v-8"
          stroke="#a0fff0"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path d="M64 45h21" stroke="#dcfffb" strokeWidth="2" strokeDasharray="4 2" />
      </g>
      <rect x="53" y="34" width="154" height="91" rx="8" stroke="#8dc6c7" strokeWidth="1.2" />
    </svg>
  )
}
export function ImportPanel({ mini = false }: { mini?: boolean }) {
  const d = useDesk()
  return (
    <div className={cn('intro', mini && 'mini')}>
      <h1>这次想找什么？</h1>
      <p>先选关注的目标，分析后可以随时切换。</p>
      <Targets value={d.target} change={d.setTarget} />
      <div className="drop">
        <i />
        <i />
        <i />
        <i />
        <Artwork />
        <h3>把录像或文件夹拖到这里</h3>
        <p>支持 MP4、MOV、MKV 等格式，文件夹会包含子目录</p>
        <div className="intro-buttons">
          <button className="primary large" onClick={() => void d.choose('files')}>
            <FileVideo />
            选择录像
          </button>
          <button className="secondary large" onClick={() => void d.choose('folder')}>
            <FolderOpen />
            选择文件夹
          </button>
        </div>
      </div>
      <div className="intro-note">
        <LockKeyhole size={14} />
        录像和分析记录保存在本机，原片保持不变
      </div>
    </div>
  )
}

export function Welcome() {
  return (
    <main className="welcome">
      <ImportPanel />
    </main>
  )
}

export function Projects() {
  const d = useDesk()
  const [list, set] = useState(d.data.projects)
  const [key, search] = useState('')
  const [renaming, rename] = useState<string>()
  const [name, change] = useState('')
  const current = d.project
  const refresh = () =>
    api
      .workspace()
      .then((ws) => set(ws.projects))
      .catch(d.fail)
  useEffect(() => {
    void refresh()
  }, [])
  const visible = list.filter((p) => p.name.toLowerCase().includes(key.toLowerCase()))
  const submit = async (p: Overview) => {
    if (!name.trim()) {
      rename(undefined)
      return
    }
    try {
      await api.rename(p.id, name)
      if (p.id === current?.id) {
        await d.load()
        return
      }
      rename(undefined)
      void refresh()
    } catch (e) {
      d.fail(e)
    }
  }
  return (
    <Modal
      width={630}
      title="任务库"
      close={d.close}
      note={
        <button className="primary small" onClick={d.newProject}>
          <Plus />
          新建任务
        </button>
      }
    >
      <label className="search">
        <Search size={16} />
        <input autoFocus value={key} onChange={(e) => search(e.target.value)} placeholder="搜索任务名称" />
      </label>
      <div className="project-list">
        {visible.map((p) => (
          <div key={p.id} className={cn('project-line', current?.id === p.id && 'current')}>
            <FolderClock size={22} />
            {renaming === p.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void submit(p)
                }}
                className="row grow"
              >
                <input autoFocus value={name} maxLength={80} onChange={(e) => change(e.target.value)} />
                <button className="primary small" type="submit">
                  保存
                </button>
              </form>
            ) : (
              <>
                <button
                  className="project-name"
                  onClick={() => {
                    if (p.id === current?.id) d.close()
                    else void d.load(p.id).catch(d.fail)
                  }}
                >
                  <strong className="truncate">{p.name}</strong>
                  <small>
                    {new Date(p.created).toLocaleDateString('zh-CN')}　{p.count} 份录像　{time(p.duration)}　
                    {p.hits} 条抓拍　{p.starred} 条重点
                  </small>
                </button>
                <IconButton
                  title="重命名"
                  onClick={() => {
                    change(p.name)
                    rename(p.id)
                  }}
                >
                  <PencilLine />
                </IconButton>
                <IconButton title="删除任务" onClick={() => void d.remove(p.id)}>
                  <Trash2 />
                </IconButton>
              </>
            )}
          </div>
        ))}
        {!visible.length && <p className="muted centered">{key ? '没有符合条件的任务' : '还没有任务'}</p>}
      </div>
      <div className="footnote">
        <Archive size={14} />
        每个任务独立保存录像位置、筛选条件、标记和播放进度。
      </div>
    </Modal>
  )
}
