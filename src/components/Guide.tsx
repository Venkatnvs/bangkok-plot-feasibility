import { X } from 'lucide-react'
import { Button, cx } from './ui'

export interface GuideAction {
  label: string
  onClick: () => void
  primary?: boolean
}

export interface GuideMessage {
  title: string
  text: string
  actions?: GuideAction[]
  /** position in the walkthrough, shown as dots */
  step?: [number, number]
}

/** Bo, a small building in a hard hat. Drawn inline so there is nothing to download. */
function Bo() {
  return (
    <svg viewBox="0 0 80 96" className="h-full w-full drop-shadow-[0_8px_12px_rgba(0,0,0,.45)]" aria-hidden>
      <rect x="16" y="32" width="48" height="56" rx="12" fill="#2dd4bf" />
      <rect x="16" y="74" width="48" height="14" rx="7" fill="#14b8a6" />
      <path d="M17 30c0-14 10-23 23-23s23 9 23 23z" fill="#f5a524" />
      <rect x="36" y="5" width="8" height="16" rx="3" fill="#ffc45c" />
      <rect x="10" y="28" width="60" height="7" rx="3.5" fill="#f5a524" />
      <g className="bo-eyes">
        <ellipse cx="30" cy="49" rx="7" ry="8" fill="#fff" />
        <ellipse cx="50" cy="49" rx="7" ry="8" fill="#fff" />
        <circle cx="31" cy="50" r="3.6" fill="#06121a" />
        <circle cx="49" cy="50" r="3.6" fill="#06121a" />
      </g>
      <ellipse className="bo-mouth" cx="40" cy="65" rx="7" ry="4" fill="#06121a" />
      <g fill="#8cf3e3">
        <rect x="24" y="76" width="8" height="7" rx="2" />
        <rect x="36" y="76" width="8" height="7" rx="2" />
        <rect x="48" y="76" width="8" height="7" rx="2" />
      </g>
    </svg>
  )
}

interface Props {
  open: boolean
  message: GuideMessage
  onOpen: () => void
  onClose: () => void
  className?: string
}

export function Guide({ open, message, onOpen, onClose, className }: Props) {
  return (
    <div className={cx('pointer-events-none flex flex-col items-end gap-2', className)}>
      {open && (
        <div role="status" className="glass pointer-events-auto relative w-[min(300px,calc(100vw-24px))] animate-popin rounded-2xl rounded-br-md bg-night-900/96 p-3.5">
          <button onClick={onClose} aria-label="Hide the guide" className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-md text-mute transition hover:bg-white/10 hover:text-ink">
            <X size={14} />
          </button>
          <b className="block pr-6 text-[14px] text-mint-400">{message.title}</b>
          <p className="mt-1 text-[13.5px] leading-snug">{message.text}</p>
          {(message.actions || message.step) && (
            <div className="mt-3 flex items-center gap-2">
              {message.step && (
                <span className="mr-auto flex gap-1" aria-label={`Step ${message.step[0] + 1} of ${message.step[1]}`}>
                  {Array.from({ length: message.step[1] }, (_, i) => (
                    <i key={i} className={cx('h-1.5 rounded-full transition-all', i === message.step![0] ? 'w-4 bg-mint-400' : 'w-1.5 bg-white/20')} />
                  ))}
                </span>
              )}
              {message.actions?.map((a) => (
                <Button key={a.label} size="sm" variant={a.primary ? 'solid' : 'soft'} onClick={a.onClick}>
                  {a.label}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      <button
        onClick={open ? onClose : onOpen}
        aria-label={open ? 'Hide the guide' : 'Ask Bo to explain'}
        title={open ? 'Hide the guide' : 'Ask Bo to explain'}
        // remounting on each new message replays the talking mouth
        key={open ? message.title : 'idle'}
        className={cx('pointer-events-auto transition-all duration-200 hover:-translate-y-1', open ? 'bo-talk h-[76px] w-[64px]' : 'h-[56px] w-[47px]')}
      >
        <Bo />
      </button>
    </div>
  )
}
