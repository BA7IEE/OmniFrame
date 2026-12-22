import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  Copy,
  FileKey2,
  KeyRound,
  LockKeyhole,
  Monitor,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import type { Activation } from '../shared/activation'
import { version } from '../../package.json'
import { api, Busy, Logo, Modal, cn, mac } from './common'
import { errorText } from './studio'
import qr from '../../resources/contact/wechat.jpg'
import wechatText from '../../resources/contact/wechat.txt?raw'
import './activation.css'
const contact = wechatText.trim()

type Auth = { value: Activation; refresh: (next: Activation) => void }
const LicenseContext = createContext<Auth | null>(null)
function date(value: string) {
  return value.replace(/(\d+)-0?(\d+)-0?(\d+)/, '$1年$2月$3日')
}

function Contact({ inline = false }: { inline?: boolean }) {
  const [open, toggle] = useState(false)
  const [copied, update] = useState(false)
  const copy = async () => {
    try {
      await api.copyWechat()
      update(true)
      setTimeout(() => update(false), 2100)
    } catch {
      update(false)
    }
  }
  const line = (
    <div className="wechat-number">
      微信号 <strong>{contact}</strong>
      <button className="plain" onClick={copy} title="复制微信号" aria-label="复制微信号">
        {copied ? (
          <>
            <Check />
            已复制
          </>
        ) : (
          <>
            <Copy />
            复制
          </>
        )}
      </button>
    </div>
  )
  return (
    <div className={cn('activation-contact', inline && 'compact-contact')}>
      <button
        className="qr-open"
        onClick={() => toggle(true)}
        aria-label="放大微信二维码"
        title="点击放大二维码"
      >
        <img src={qr} alt="微信联系授权方" draggable={false} />
      </button>
      <div>
        <span className="contact-title">微信扫码{inline ? '办理续期' : '申请授权'}</span>
        {line}
      </div>
      {open && (
        <Modal title="微信联系授权方" width={438} close={() => toggle(false)} className="zoom-contact">
          <img className="qr-large" src={qr} alt="放大的微信二维码" draggable={false} />
          {line}
          <p>添加微信后，发送机器码即可。无需提供录像。</p>
        </Modal>
      )}
    </div>
  )
}
function Form({ value, refresh, close }: Auth & { close?: () => void }) {
  const [text, change] = useState('')
  const [copied, copy] = useState(false)
  const [busy, spin] = useState(false)
  const [problem, fail] = useState('')
  const copyCode = async () => {
    fail('')
    copy(false)
    try {
      await api.copyMachine()
      copy(true)
      window.setTimeout(() => copy(false), 2000)
    } catch {
      fail('请选中机器码手动复制。')
    }
  }
  const fromFile = async () => {
    fail('')
    try {
      const code = await api.licenseFile()
      if (code) change(code)
    } catch (e) {
      fail(errorText(e))
    }
  }
  const install = async () => {
    if (!text.trim() || busy) return
    spin(true)
    fail('')
    try {
      const next = await api.activate(text)
      refresh(next)
      close?.()
    } catch (e) {
      fail(errorText(e))
    } finally {
      spin(false)
    }
  }
  return (
    <div className="activate-form">
      <div className="lic-field">
        <Monitor size={16} />
        本机机器码
        {value.backup && <span className="backup-label">备用码</span>}
      </div>
      <div className="machine-id">
        <code>{value.machine || '未能读取'}</code>
        <button className="plain" disabled={!value.machine} onClick={copyCode} aria-label="复制机器码">
          {copied ? <Check /> : <Copy />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <p>
        {value.backup
          ? '照常复制给授权方即可。此码仅限本机当前 Windows 账户，换账户后需重新申请。'
          : '将机器码发给授权方，获取这台电脑的注册码。'}
      </p>
      <div className="lic-field">
        <KeyRound size={16} />
        <label htmlFor="activation-code">{value.active ? '新注册码' : '注册码'}</label>
        <div className="grow" />
        <button className="plain" onClick={fromFile}>
          <FileKey2 />
          导入授权文件
        </button>
      </div>
      <textarea
        id="activation-code"
        maxLength={4096}
        placeholder="粘贴完整的注册码，或从上方导入授权文件"
        value={text}
        onChange={(e) => {
          change(e.target.value)
          fail('')
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void install()
        }}
      />
      <div className="license-issue" role="alert">
        {problem}
      </div>
      <button disabled={busy || !text.trim() || !value.machine} className="primary large" onClick={install}>
        {busy ? <Busy /> : null}
        {value.active ? '确认续期' : value.validThrough ? '续期并进入' : '激活并进入'}
        <ArrowRight />
      </button>
    </div>
  )
}
function Locked({ value, refresh }: Auth) {
  const expired = value.issue === 'expired'
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState('')
  const retry = async () => {
    if (checking) return
    setChecking(true)
    setResult('')
    try {
      const next = await api.recheckLicense()
      refresh(next)
      if (next.issue === value.issue) setResult('检查后问题仍然存在。')
    } catch {
      setResult('检查未完成，请稍后再试。')
    } finally {
      setChecking(false)
    }
  }
  const recheck = (
    <button className={value.machine ? 'secondary' : 'primary large'} disabled={checking} onClick={retry}>
      {checking ? <Busy /> : <RefreshCw />}
      {checking ? '正在检查…' : '重新检查'}
    </button>
  )
  return (
    <div className="locked-screen">
      <div className={cn('lock-head', mac && 'mac')}>
        <Logo />
        <span>万帧</span> OmniFrame
        <small>v{version}</small>
      </div>
      <main className="lock-main">
        <div className="lock-layout">
          <section className="lock-intro">
            <h1>{expired ? '授权已到期' : value.issue === 'missing' ? '激活万帧' : '检查本机授权'}</h1>
            {value.validThrough && <p>有效期至 {date(value.validThrough)}</p>}
            <p className={cn(!expired && value.issue !== 'missing' && 'warning')}>
              {value.issue === 'missing' ? '授权绑定本机。激活和日常使用均可离线完成。' : value.message}
            </p>
            {['clock', 'storage'].includes(value.issue) && (
              <>
                {recheck}
                <p role="status">{result}</p>
              </>
            )}
            <Contact />
            <div className="lock-meta">
              <ShieldCheck size={16} />
              机器码不含录像、路径和用户名
            </div>
          </section>
          {value.machine ? (
            <Form value={value} refresh={refresh} />
          ) : (
            <div className="activate-form device-help">
              <h2>未能读取机器码</h2>
              <p>
                先点下方按钮重试。如果仍然失败，请把版本号和故障号发给左侧微信。无需发送电脑编号、录像或截图。
              </p>
              <div className="device-reference">
                万帧 {version}　故障号 {value.fault}
              </div>
              {recheck}
              <div role="status">{result}</div>
            </div>
          )}
        </div>
        <div className="license-foot">
          <LockKeyhole size={14} />
          有效期含到期日当天，按北京时间计算。更换电脑需重新申请。
        </div>
      </main>
    </div>
  )
}
export function LicenseInfo({ compact = false }: { compact?: boolean }) {
  const ctx = useContext(LicenseContext)
  const [open, setOpen] = useState(false)
  if (!ctx) return null
  const v = ctx.value,
    soon = v.remaining <= 7
  if (compact && !soon) return null
  return (
    <>
      {compact ? (
        <button className="renew-soon plain" onClick={() => setOpen(true)}>
          <KeyRound />
          {v.remaining === 1 ? '授权今天到期' : '授权剩 ' + v.remaining + ' 天'}
        </button>
      ) : (
        <div className="renew-summary">
          <ShieldCheck size={20} />
          <div>
            <b title={v.recipient} className="truncate">
              {v.recipient}
            </b>
            <span className={cn(soon && 'warning')}>有效期至 {date(v.validThrough)}（北京时间）</span>
          </div>
          <button className="secondary small" onClick={() => setOpen(true)}>
            授权与续期
          </button>
        </div>
      )}
      {open && (
        <Modal title="授权与续期" width={770} close={() => setOpen(false)}>
          <div className="renew-owner">
            {v.recipient} <small>编号 {v.serial}</small>
          </div>
          <p className="renew-tip">
            当前有效期至 {date(v.validThrough)} 结束（北京时间）。新注册码需延长当前有效期。
          </p>
          <div className="renew-layout">
            <Contact inline />
            <Form {...ctx} close={() => setOpen(false)} />
          </div>
        </Modal>
      )}
    </>
  )
}
export function Access({ children }: { children: ReactNode }) {
  const [value, set] = useState<Activation>()
  const [problem, fail] = useState('')
  useEffect(() => {
    const off = api.licenseChanged(set)
    api
      .license()
      .then(set)
      .catch((e) => fail(errorText(e)))
    return off
  }, [])
  if (!value)
    return (
      <main className="blank">
        <Logo size={44} />
        {problem && (
          <>
            <p>{problem}</p>
            <button className="secondary" onClick={() => location.reload()}>
              重新加载
            </button>
          </>
        )}
      </main>
    )
  if (!value.active) return <Locked value={value} refresh={set} />
  return <LicenseContext.Provider value={{ value, refresh: set }}>{children}</LicenseContext.Provider>
}
