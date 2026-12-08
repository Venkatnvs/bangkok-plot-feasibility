import { Briefcase, Building2, ChevronRight, PenLine, SlidersHorizontal, TriangleAlert, X } from 'lucide-react'
import { fmt } from '../engine/designs'
import { TYPES, ZONE, type BuildingType, type Toggles } from '../engine/rules'
import type { RuleRow } from '../engine/analyze'
import type { Frontage } from '../engine/envelope'
import { PRESETS, type PresetId } from '../lib/plotops'
import { Button, Eyebrow, ShapeGlyph, Switch, cx } from './ui'

interface Props {
  area: number
  error?: string
  mode: 'edit' | 'draw'
  onMode: (m: 'edit' | 'draw') => void
  onPreset: (id: PresetId) => void
  frontage: Frontage[]
  edgeLen: number[]
  roadHints: Record<number, string>
  onWidth: (edge: number, w: number) => void
  onRemoveEdge: (edge: number) => void
  type: BuildingType
  onType: (t: BuildingType) => void
  outsideData: boolean
  onRules: () => void
  className?: string
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-2.5 flex gap-2 rounded-lg bg-warn/10 px-2.5 py-2 text-[12.5px] text-warn">
    <TriangleAlert size={14} className="mt-0.5 shrink-0" />
    <span>{children}</span>
  </p>
)

export function Panel(p: Props) {
  return (
    <aside className={cx('glass flex flex-col overflow-hidden rounded-2xl', p.className)}>
      <div className="scroll-fine min-h-0 flex-1 overflow-y-auto px-4 pb-2 pt-1">
        <section className="border-b border-white/8 py-3.5">
          <Eyebrow n={1}>Your plot</Eyebrow>
          <div className="mb-2.5 flex items-baseline gap-2">
            {p.error ? (
              <span className="text-[12.5px] text-bad">{p.error}</span>
            ) : (
              <>
                <b className="font-display text-[26px] font-normal leading-none">{fmt(p.area)} m²</b>
                <span className="text-mute">{fmt(p.area / 1600, 2)} rai</span>
              </>
            )}
          </div>
          <Button variant="outline" full active={p.mode === 'draw'} icon={<PenLine size={15} />} onClick={() => p.onMode(p.mode === 'draw' ? 'edit' : 'draw')}>
            {p.mode === 'draw' ? 'Click corners, then Enter' : 'Draw on the map'}
          </Button>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {PRESETS.map((s) => (
              <button
                key={s.id}
                onClick={() => p.onPreset(s.id)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/4 px-2.5 py-1 text-[12px] font-medium text-ink/90 transition hover:border-mint-400/70 hover:bg-mint-400/10 hover:text-mint-400"
              >
                <ShapeGlyph id={s.id} />
                {s.label}
              </button>
            ))}
          </div>
          <p className="mt-2.5 text-[12px] leading-snug text-mute">Drag the white corner dots on the map to reshape the plot.</p>
          {p.outsideData && <Note>Part of this plot is outside our neighbourhood data.</Note>}
        </section>

        <section className="border-b border-white/8 py-3.5">
          <Eyebrow n={2}>Street side</Eyebrow>
          {p.frontage.length === 0 && <Note>Click the side of the plot that faces the street, on the map.</Note>}
          {p.frontage.map((f) => (
            <div key={f.edge} className="rounded-xl border border-signal/25 bg-signal/8 p-3 [border-left:3px_solid_var(--color-signal)]">
              <div className="flex items-center justify-between text-[12.5px] font-semibold">
                <span>Side {f.edge + 1} · {fmt(p.edgeLen[f.edge] ?? 0)} m</span>
                <button onClick={() => p.onRemoveEdge(f.edge)} aria-label="This side is not on a road" className="grid h-5 w-5 place-items-center rounded-md text-mute transition hover:bg-white/10 hover:text-ink">
                  <X size={13} />
                </button>
              </div>
              <label className="mt-2.5 block">
                <span className="text-[12px] text-mute">Road width, kerb to kerb</span>
                <div className="mt-1 flex items-center gap-2.5">
                  <input
                    className="slider"
                    type="range"
                    min={4}
                    max={40}
                    step={0.5}
                    value={f.width}
                    style={{ ['--pct' as string]: `${((f.width - 4) / 36) * 100}%` }}
                    onChange={(e) => p.onWidth(f.edge, Number(e.target.value))}
                    aria-label="Road width in metres"
                  />
                  <span className="flex items-center gap-1 rounded-lg border border-white/12 bg-white/6 px-2 focus-within:border-mint-400">
                    <input
                      className="w-9 bg-transparent py-1 text-right text-[13px] font-semibold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                      type="number"
                      min={3}
                      max={80}
                      step={0.5}
                      value={f.width}
                      onChange={(e) => p.onWidth(f.edge, Math.min(80, Math.max(3, Number(e.target.value) || 3)))}
                    />
                    <small className="text-mute">m</small>
                  </span>
                </div>
              </label>
              {p.roadHints[f.edge] && (
                <details className="group mt-2">
                  <summary className="cursor-pointer list-none text-[12px] text-mute transition hover:text-ink">
                    <span className="inline-flex items-center gap-1"><ChevronRight size={12} className="transition group-open:rotate-90" />About this road</span>
                  </summary>
                  <p className="mt-1.5 text-[12px] leading-snug text-mute">{p.roadHints[f.edge]}</p>
                </details>
              )}
            </div>
          ))}
          {p.frontage.length > 0 && <p className="mt-2.5 text-[12px] leading-snug text-mute">On a corner? Click a second side. The wider road sets the height limit.</p>}
        </section>

        <section className="py-3.5">
          <Eyebrow n={3}>Building</Eyebrow>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(TYPES) as BuildingType[]).map((t) => {
              const on = p.type === t
              const Icon = t === 'condo' ? Building2 : Briefcase
              return (
                <button
                  key={t}
                  onClick={() => p.onType(t)}
                  aria-pressed={on}
                  className={cx(
                    'group flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition',
                    on ? 'border-mint-400 bg-mint-400/12 shadow-[0_0_0_1px_rgba(94,234,212,.4)]' : 'border-white/10 bg-white/4 hover:border-mint-400/50 hover:bg-white/7',
                  )}
                >
                  <Icon size={18} className={cx('transition', on ? 'text-mint-400' : 'text-mute group-hover:text-ink')} />
                  <span className="leading-tight">
                    <b className={cx('block text-[13.5px]', on && 'text-mint-400')}>{TYPES[t].label}</b>
                    <small className="text-[11.5px] text-mute">{t === 'condo' ? 'Homes to live in' : 'Workspace'}</small>
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      </div>

      <div className="border-t border-white/8 p-3">
        <button
          onClick={p.onRules}
          className="group flex w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-left text-[13px] font-semibold transition hover:border-mint-400/60 hover:bg-mint-400/8"
        >
          <SlidersHorizontal size={16} className="text-mint-400" />
          <span className="flex-1">See the rules, try “what if”</span>
          <ChevronRight size={16} className="text-mute transition group-hover:translate-x-0.5 group-hover:text-mint-400" />
        </button>
      </div>
    </aside>
  )
}

interface DrawerProps {
  rules: RuleRow[]
  toggles: Toggles
  onToggle: (k: keyof Toggles) => void
  onClose: () => void
  note: string
}

export function RulesDrawer({ rules, toggles, onToggle, onClose, note }: DrawerProps) {
  const anyOff = Object.values(toggles).some((v) => !v)
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-night-950/55 animate-fadein" onClick={onClose}>
      <aside role="dialog" aria-label="Rules" onClick={(e) => e.stopPropagation()} className="scroll-fine h-full w-[min(440px,100%)] animate-slidein overflow-y-auto border-l border-white/12 bg-night-900/96 p-5 shadow-float backdrop-blur-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-[30px] font-normal leading-none">The rules for this plot</h2>
            <p className="mt-1.5 text-[12px] font-semibold text-mint-400">{ZONE.label}</p>
          </div>
          <Button size="sm" variant="soft" icon={<X size={14} />} onClick={onClose}>Close</Button>
        </div>
        <p className="mt-3 text-[12.5px] leading-snug text-mute">Switch a rule off to see how much more the 3D space grows. This is only for learning, not a legal answer.</p>
        {anyOff && <Note>A rule is switched off. You are looking at a what-if.</Note>}
        <ul className="mt-4 flex flex-col gap-2.5">
          {rules.map((r) => {
            const off = !!r.toggle && !toggles[r.toggle]
            return (
              <li key={r.id} className={cx('rounded-xl border bg-white/3 p-3 transition', r.status === 'warn' ? 'border-warn/40' : 'border-white/10', off && 'opacity-50')}>
                <div className="flex items-center justify-between gap-3">
                  <b className="text-[13.5px]">{r.title}</b>
                  {r.toggle && <Switch checked={toggles[r.toggle]} onChange={() => onToggle(r.toggle!)} label={`Apply ${r.title}`} />}
                </div>
                <div className={cx('mt-1 text-[13px] font-semibold', r.status === 'warn' ? 'text-warn' : 'text-mint-400')}>{r.value}</div>
                <details className="group mt-1.5">
                  <summary className="cursor-pointer list-none text-[12px] text-mute transition hover:text-ink">
                    <span className="inline-flex items-center gap-1"><ChevronRight size={12} className="transition group-open:rotate-90" />Why and where it comes from</span>
                  </summary>
                  <p className="mt-1.5 text-[12px] leading-snug text-ink/80">{r.detail}</p>
                  <small className="mt-1.5 block text-[11px] text-mute">{r.source}</small>
                </details>
              </li>
            )
          })}
        </ul>
        <p className="mt-4 text-[11px] leading-snug text-mute">
          Based on the Bangkok City Plan 2556 (zone ย.9) and building regulations 33 (2535) and 55 (2543). {note} Map © OpenStreetMap contributors. An early study, not legal or architectural advice.
        </p>
      </aside>
    </div>
  )
}
