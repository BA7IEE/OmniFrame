import {
  useEffect,
  useRef,
  useLayoutEffect,
  useState,
  type ReactNode,
  type ButtonHTMLAttributes,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import {
  X,
  ScanSearch,
  CarFront,
  Bike,
  BusFront,
  Motorbike,
  Truck,
  PersonStanding,
  Check,
  LoaderCircle,
  ChevronDown,
  SlidersHorizontal,
  Layers3,
  Footprints,
  CircleHelp,
} from 'lucide-react'
import { labels, names, vehicleLabels, type Label, type Rate, rates } from '../shared/types'
import { isVehicles, targetName } from '../shared/logic'

export const cn = (...v: unknown[]) => v.filter(Boolean).join(' ')
export const api = window.omni
export const mac = api.os === 'darwin'
export const prefix = mac ? '⌘' : 'Ctrl+'
export function Logo({ size = 29 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden>
      <path
        d="M3 14V8a5 5 0 0 1 5-5h7m6 0h7a5 5 0 0 1 5 5v6M3 22v6a5 5 0 0 0 5 5h7m6 0h7a5 5 0 0 0 5-5v-6"
        stroke="var(--accent)"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d="M12 10.6c0-1.7 1.4-2.3 2.8-1.5l12 7.1c1.7.9 1.7 2.7 0 3.6l-12 7.1c-1.4.8-2.8.2-2.8-1.5z"
        fill="var(--accent)"
      />
    </svg>
  )
}
export function IconButton({
  children,
  title,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { title: string }) {
  return (
    <button type="button" title={title} aria-label={title} className={cn('icon', className)} {...props}>
      {children}
    </button>
  )
}
export const Busy = () => <LoaderCircle size={16} className="spin" />
export function LabelIcon({ n, size = 16 }: { n: Label; size?: number }) {
  const Glyph = { 1: PersonStanding, 2: Bike, 3: CarFront, 4: Motorbike, 6: BusFront, 8: Truck, 9: Bike }[n]
  return <Glyph size={size} />
}
export function Modal({
  title,
  width = 480,
  children,
  close,
  actions,
  className,
  note,
}: {
  title: string
  width?: number
  children: ReactNode
  close?: () => void
  actions?: ReactNode
  className?: string
  note?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close?.()
      }}
      className={cn('modal', className)}
      style={{ width }}
    >
      <div className="modal-heading">
        <h2>{title}</h2>
        <div className="grow" />
        {note}
        {close && (
          <IconButton title="关闭" onClick={close}>
            <X />
          </IconButton>
        )}
      </div>
      <div className="modal-content">{children}</div>
      {actions && <div className="modal-actions">{actions}</div>}
    </dialog>
  )
}
type PopoverProps = {
  label: ReactNode
  children: (close: () => void) => ReactNode
  title: string
  buttonClass?: string
  align?: 'left' | 'right'
  width?: number
  disabled?: boolean
  className?: string
}
export function Popover({
  label,
  children,
  title,
  buttonClass,
  align = 'right',
  width = 210,
  disabled,
  className,
}: PopoverProps) {
  const [shown, set] = useState(false)
  const button = useRef<HTMLButtonElement>(null),
    body = useRef<HTMLDivElement>(null)
  const [pos, position] = useState<CSSProperties>({})
  const close = () => set(false)
  useLayoutEffect(() => {
    if (!shown) return
    const b = button.current!.getBoundingClientRect()
    const h = body.current!.offsetHeight
    position({
      left: Math.max(
        8,
        Math.min(align === 'right' ? b.right - width : b.left, window.innerWidth - width - 8),
      ),
      top: b.bottom + h + 8 < window.innerHeight ? b.bottom + 6 : Math.max(6, b.top - h - 6),
    })
    const away = (e: Event) => {
      if (!body.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) close()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
        button.current?.focus()
      }
    }
    document.addEventListener('pointerdown', away, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', escape, true)
    document.addEventListener('scroll', away, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', escape, true)
      document.removeEventListener('scroll', away, true)
    }
  }, [shown])
  const host = button.current?.closest('dialog') || document.body
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        className={cn(buttonClass, shown && 'open')}
        aria-label={title}
        title={title}
        aria-expanded={shown}
        onClick={() => set(!shown)}
      >
        {label}
      </button>
      {shown &&
        createPortal(
          <div className={cn('popover', className)} ref={body} style={{ width, ...pos }}>
            {children(close)}
          </div>,
          host,
        )}
    </>
  )
}
export function Targets({
  value,
  change,
  compact = false,
}: {
  value: Label[]
  change: (keys: Label[]) => void
  compact?: boolean
}) {
  const person = value.length === 1 && value[0] === 1,
    vehicle = isVehicles(value)
  const custom = !person && !vehicle && !!value.length
  return (
    <div className={cn('targets', compact && 'compact')} role="group" aria-label="查找目标">
      <button
        className={!value.length ? 'active' : ''}
        aria-pressed={!value.length}
        onClick={() => change([])}
      >
        <Layers3 />
        全部
      </button>
      <button className={person ? 'active' : ''} aria-pressed={person} onClick={() => change([1])}>
        <Footprints />
        找人
      </button>
      <button
        className={vehicle ? 'active' : ''}
        aria-pressed={vehicle}
        onClick={() => change([...vehicleLabels])}
      >
        <CarFront />
        找车
      </button>
      <Popover
        title={custom ? targetName(value) : '细选目标类别'}
        buttonClass={custom ? 'active' : ''}
        width={226}
        label={
          <>
            <SlidersHorizontal />
            {custom ? (value.length === 1 ? names[value[0]] : `已选 ${value.length} 类`) : '细选'}
            <ChevronDown size={13} />
          </>
        }
      >
        {(close) => (
          <TargetEditor
            value={value}
            confirm={(next) => {
              change(next)
              close()
            }}
          />
        )}
      </Popover>
    </div>
  )
}
export function TargetEditor({ value, confirm }: { value: Label[]; confirm: (keys: Label[]) => void }) {
  const [chosen, set] = useState<Label[]>(value)
  return (
    <div>
      <div className="menu-title">目标类别，可多选</div>
      {labels.map((key) => (
        <button
          type="button"
          key={key}
          aria-pressed={chosen.includes(key)}
          className="menu-line"
          onClick={() => set((prev) => (prev.includes(key) ? prev.filter((i) => i !== key) : [...prev, key]))}
        >
          <LabelIcon n={key} />
          {names[key]}
          <span className="grow" />
          {chosen.includes(key) && <Check size={16} className="accent" />}
        </button>
      ))}
      <div className="menu-footer">
        <button className="plain" onClick={() => set([])}>
          清空
        </button>
        <button
          className="primary small"
          onClick={() => confirm(chosen.length === labels.length ? [] : chosen)}
        >
          {chosen.length ? '应用' : '查看全部'}
        </button>
      </div>
    </div>
  )
}
export function Profiles({ rate, set }: { rate: Rate; set: (n: Rate) => void }) {
  return (
    <div className="profiles">
      {([2, 5, 10, 0] as Rate[]).map((r) => (
        <button key={r} className={cn(rate === r && 'active')} onClick={() => set(r)}>
          <span>{rates[r]}</span>
          <small>{r ? `每秒至多 ${r} 帧` : '每帧都查'}</small>
        </button>
      ))}
    </div>
  )
}
export function Blank({
  icon,
  heading,
  children,
  actions,
}: {
  icon?: ReactNode
  heading: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="blank">
      {icon || <ScanSearch size={34} />}
      <h3>{heading}</h3>
      <p>{children}</p>
      {actions && <div className="row">{actions}</div>}
    </div>
  )
}
export const Hint = ({ children }: { children: ReactNode }) => (
  <div className="hint">
    <CircleHelp size={15} />
    <span>{children}</span>
  </div>
)
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, set] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current!
    const observer = new ResizeObserver(() => set(el.clientWidth))
    observer.observe(el)
    set(el.clientWidth)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}
export function useEscape(close: () => void) {
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented) close()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
}
/** The native decoder handles file metadata. This applies only an explicit
 * clockwise correction for a recording saved sideways without metadata. */
export function turnStyle(turn = 0, aspect = 16 / 9): React.CSSProperties | undefined {
  if (!turn) return
  return {
    position: 'absolute',
    inset: '50% auto auto 50%',
    objectFit: 'contain',
    width: turn % 180 ? 100 / aspect + '%' : '100%',
    height: turn % 180 ? 100 * aspect + '%' : '100%',
    transform: `translate(-50%, -50%) rotate(${turn}deg)`,
  }
}
