import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { PresetId } from '../lib/plotops'

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')

type Variant = 'solid' | 'outline' | 'soft' | 'ghost'
const VARIANT: Record<Variant, string> = {
  solid: 'bg-mint-400 text-night-950 font-semibold shadow-glow hover:bg-mint-300 hover:-translate-y-px active:translate-y-0',
  outline: 'border border-mint-400/45 bg-mint-400/6 text-mint-400 font-semibold hover:border-mint-400 hover:bg-mint-400/15',
  soft: 'border border-white/10 bg-white/5 font-medium hover:border-white/20 hover:bg-white/10',
  ghost: 'text-mute font-medium hover:bg-white/7 hover:text-ink',
}

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md'
  icon?: ReactNode
  active?: boolean
  full?: boolean
}

export function Button({ variant = 'soft', size = 'md', icon, active, full, className, children, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={cx(
        'inline-flex select-none items-center justify-center whitespace-nowrap transition duration-150 disabled:opacity-40',
        size === 'sm' ? 'h-8 gap-1.5 rounded-lg px-3 text-[12.5px]' : 'h-9 gap-2 rounded-xl px-3.5 text-[13px]',
        active ? 'border border-mint-400 bg-mint-400 font-semibold text-night-950 shadow-glow' : VARIANT[variant],
        full && 'w-full',
        className,
      )}
    >
      {icon}
      {children}
    </button>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <label className="relative inline-flex h-[22px] w-10 shrink-0 cursor-pointer">
      <input type="checkbox" className="peer sr-only" aria-label={label} checked={checked} onChange={onChange} />
      <span className="absolute inset-0 rounded-full bg-night-600/70 ring-1 ring-white/10 transition peer-checked:bg-mint-600 peer-checked:ring-mint-400/50 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-mint-400" />
      <span className="absolute left-[3px] top-[3px] h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-[18px]" />
    </label>
  )
}

export function Eyebrow({ n, children }: { n: number; children: ReactNode }) {
  return (
    <h2 className="mb-2.5 flex items-center gap-2.5 font-display text-[21px] font-normal leading-none">
      <span className="grid h-[22px] w-[22px] place-items-center rounded-full border border-mint-400/70 bg-mint-400/10 font-sans text-[11.5px] font-bold text-mint-400">{n}</span>
      {children}
    </h2>
  )
}

export function Stepper({ value, onMinus, onPlus }: { value: number; onMinus: () => void; onPlus: () => void }) {
  const b = 'grid h-6 w-6 place-items-center rounded-lg border border-white/12 bg-white/8 text-[15px] leading-none transition hover:border-mint-400 hover:text-mint-400 active:scale-90'
  return (
    <span className="inline-flex items-center gap-2">
      <button className={b} aria-label="Remove a floor" onClick={onMinus}>−</button>
      <b className="min-w-5 text-center text-[15px] tabular-nums">{value}</b>
      <button className={b} aria-label="Add a floor" onClick={onPlus}>+</button>
    </span>
  )
}

const GLYPH: Record<PresetId, string> = {
  rect: '2,4 14,4 14,12 2,12',
  trap: '4.5,4 11.5,4 14,12 2,12',
  ell: '2,2 8,2 8,8 14,8 14,14 2,14',
  tri: '8,2.5 14,13.5 2,13.5',
  strip: '1,6.5 15,6.5 15,9.5 1,9.5',
}

export function ShapeGlyph({ id }: { id: PresetId }) {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden className="shrink-0">
      <polygon points={GLYPH[id]} fill="currentColor" fillOpacity=".22" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  )
}
