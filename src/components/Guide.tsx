import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Volume2, VolumeX, X } from 'lucide-react'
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
  /** shown but not read aloud, so it does not interrupt what the person is doing */
  quiet?: boolean
}

const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window

const readMuted = () => {
  try {
    return localStorage.getItem('muted') === '1'
  } catch {
    return false
  }
}

/** Browsers do not say which voices are female, so match the common names, best first. */
const FEMALE = [/Google UK English Female/i, /Aria|Jenny|Sonia|Libby/i, /Zira|Hazel|Susan|Heera/i, /Samantha|Karen|Moira|Tessa|Veena/i, /female/i, /Google US English/i]
function femaleVoice() {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'))
  for (const name of FEMALE) {
    const hit = voices.find((v) => name.test(v.name))
    if (hit) return hit
  }
  return null
}
// the list loads lazily; asking once early means it is ready for the first line
if (canSpeak) window.speechSynthesis.getVoices()

/** units read badly aloud, so spell them out */
const spoken = (s: string) => s.replace(/m²/g, 'square metres').replace(/(\d) m\b/g, '$1 metres').replace(/\.0 metres/g, ' metres')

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
  /** set while the walkthrough can move on by itself */
  onAuto?: () => void
  className?: string
}

export function Guide({ open, message, onOpen, onClose, onAuto, className }: Props) {
  const [muted, setMuted] = useState(readMuted)
  const [paused, setPaused] = useState(false)
  const [talking, setTalking] = useState(false)
  const next = useRef(onAuto)
  next.current = onAuto
  const auto = !!onAuto && !paused
  const line = `${message.title}. ${message.text}`
  // reading time, used for the timer bar and when there is no voice
  const readMs = Math.max(5000, line.split(' ').length * 350)

  const toggleMute = () => {
    setMuted((m) => {
      try {
        localStorage.setItem('muted', m ? '0' : '1')
      } catch {
        /* ignore */
      }
      return !m
    })
  }

  useEffect(() => {
    if (!open) return
    let live = true
    let timer = 0
    const advance = (ms: number) => {
      window.clearTimeout(timer)
      if (auto) timer = window.setTimeout(() => live && next.current?.(), ms)
    }
    if (message.quiet) {
      setTalking(false)
      return
    }
    setTalking(true)
    if (canSpeak && !muted) {
      const u = new SpeechSynthesisUtterance(spoken(line))
      u.lang = 'en-US'
      const voice = femaleVoice()
      if (voice) u.voice = voice
      u.rate = 1.2
      u.pitch = 1.1
      u.onend = () => {
        if (!live) return
        setTalking(false)
        advance(1200)
      }
      window.speechSynthesis.speak(u)
      // browsers can block or drop speech, so never wait for it forever
      advance(readMs + 5000)
    } else {
      advance(readMs)
    }
    const quiet = window.setTimeout(() => live && setTalking(false), readMs)
    return () => {
      live = false
      window.clearTimeout(timer)
      window.clearTimeout(quiet)
      if (canSpeak) window.speechSynthesis.cancel()
    }
  }, [open, line, muted, auto, readMs, message.quiet])

  const iconBtn = 'grid h-6 w-6 place-items-center rounded-md text-mute transition hover:bg-white/10 hover:text-ink'

  return (
    <div className={cx('pointer-events-none flex flex-col items-end gap-2 max-lg:flex-row max-lg:gap-1.5', className)}>
      {open && (
        <div role="status" className={cx('glass pointer-events-auto relative w-[min(300px,calc(100vw-24px))] max-lg:w-[min(360px,calc(100vw-72px))] max-lg:p-3 animate-popin overflow-hidden rounded-2xl rounded-br-md bg-night-900/96 p-3.5 transition-colors', talking && '!border-mint-400 !shadow-[0_0_0_2px_rgba(94,234,212,.35),0_18px_50px_-12px_rgba(45,212,191,.55)]')}>
          <div className="absolute right-2 top-2 flex">
            {onAuto && (
              <button onClick={() => setPaused(!paused)} aria-label={paused ? 'Play the walkthrough' : 'Pause the walkthrough'} title={paused ? 'Play' : 'Pause'} className={iconBtn}>
                {paused ? <Play size={13} /> : <Pause size={13} />}
              </button>
            )}
            {canSpeak && (
              <button onClick={toggleMute} aria-label={muted ? 'Turn voice on' : 'Mute voice'} title={muted ? 'Turn voice on' : 'Mute'} aria-pressed={muted} className={iconBtn}>
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
            )}
            <button onClick={onClose} aria-label="Hide the guide" className={iconBtn}>
              <X size={14} />
            </button>
          </div>
          {auto && <i key={line + muted} aria-hidden className="bo-timer absolute bottom-0 left-0 h-[3px] bg-mint-400" style={{ animationDuration: `${readMs + 1200}ms` }} />}
          <b className="block pr-[76px] text-[14px] text-mint-400">{message.title}</b>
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
        className={cx('pointer-events-auto relative transition-all duration-200 hover:-translate-y-1', open ? 'h-[84px] w-[70px] max-lg:h-[54px] max-lg:w-[45px] max-lg:self-end' : 'h-[56px] w-[47px]', open && talking && 'bo-talk')}
      >
        {open && talking && <span aria-hidden className="bo-halo absolute inset-[-10px] rounded-full" />}
        <span className="relative block h-full w-full">
          <Bo />
        </span>
      </button>
    </div>
  )
}
