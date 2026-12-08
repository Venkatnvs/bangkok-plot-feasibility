import { useState } from 'react'
import { Check, CircleAlert, LayoutPanelTop, ListChecks, Rows3, RotateCcw } from 'lucide-react'
import { fmt, type Design } from '../engine/designs'
import { Stepper, cx } from './ui'

const failCount = (d: Design) => d.checks.filter((c) => !c.off && !c.pass).length

interface DockProps {
  designs: Design[]
  selected: string
  noDesignReason?: string
  onSelect: (id: string) => void
  className?: string
}

export function DesignDock({ designs, selected, noDesignReason, onSelect, className }: DockProps) {
  if (designs.length === 0) {
    return (
      <div className={cx('glass flex items-start gap-3 rounded-2xl px-4 py-3 text-warn', className)}>
        <CircleAlert size={18} className="mt-0.5 shrink-0" />
        <div>
          <b className="block text-[13.5px]">No design fits this plot yet</b>
          <span className="text-[12.5px] text-warn/85">{noDesignReason}</span>
        </div>
      </div>
    )
  }
  return (
    <div className={cx('flex flex-col items-center', className)}>
      <p className="mb-0.5 flex items-center gap-2 rounded-full bg-mint-400 px-3.5 py-1 text-[12.5px] font-bold text-night-950 shadow-glow">
        <LayoutPanelTop size={14} />
        {designs.length} building designs fit your plot. Click one to compare
      </p>
    <div role="tablist" aria-label="Concept designs" className="scroll-fine flex w-full gap-2.5 overflow-x-auto p-1">
      {designs.map((d) => {
        const f = failCount(d)
        const sel = d.id === selected
        return (
          <button
            key={d.id}
            role="tab"
            aria-selected={sel}
            onClick={() => onSelect(d.id)}
            style={{ ['--dc' as string]: d.color }}
            className={cx(
              'glass group relative flex min-w-[160px] flex-1 items-center gap-3 overflow-hidden rounded-2xl px-3.5 py-2.5 text-left transition duration-150 hover:-translate-y-0.5',
              sel ? 'border-[var(--dc)] shadow-[0_0_0_1px_var(--dc),0_16px_40px_-16px_rgba(0,0,0,.8)]' : 'hover:border-white/30',
            )}
          >
            <span className="absolute inset-y-0 left-0 w-1 bg-[var(--dc)] opacity-80" />
            <span className="min-w-0 flex-1 pl-1">
              <b className="block truncate text-[13px] leading-tight">{d.name.split(' · ')[0]}</b>
              <small className="whitespace-nowrap text-[11.5px] text-mute">{d.floors} floors · {fmt(d.gfa)} m²</small>
            </span>
            <span className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11.5px] font-extrabold', f ? 'bg-bad/20 text-bad' : 'bg-ok/18 text-ok')}>
              {f ? f : <Check size={14} strokeWidth={3} />}
            </span>
          </button>
        )
      })}
    </div>
    </div>
  )
}

interface DetailProps {
  design: Design | null
  adjusted: boolean
  onAdjust: (delta: number) => void
  onReset: () => void
  className?: string
}

const Metric = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="rounded-xl bg-white/5 px-2.5 py-2 ring-1 ring-white/6">
    <dt className="text-[11px] text-mute">{label}</dt>
    <dd className="mt-0.5 text-[14px] font-bold tabular-nums">{children}</dd>
  </div>
)

export function DesignDetail({ design: d, adjusted, onAdjust, onReset, className }: DetailProps) {
  const [all, setAll] = useState(false)
  const [table, setTable] = useState(false)
  if (!d) return null
  const applicable = d.checks.filter((c) => !c.off)
  const failing = applicable.filter((c) => !c.pass)
  const list = all ? d.checks : failing
  const bad = failing.length > 0
  return (
    <section style={{ ['--dc' as string]: d.color }} className={cx('glass scroll-fine overflow-y-auto rounded-2xl p-4', className)}>
      <header>
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 shrink-0 rounded bg-[var(--dc)] shadow-[0_0_12px_var(--dc)]" />
          <h3 className="font-display text-[24px] font-normal leading-none">{d.name}</h3>
        </div>
        <p className="mt-1.5 text-[12px] leading-snug text-mute">{d.blurb}</p>
      </header>

      <div className={cx('mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold', bad ? 'bg-bad/13 text-bad' : 'bg-ok/12 text-ok')}>
        {bad ? <CircleAlert size={16} /> : <Check size={16} strokeWidth={3} />}
        {bad ? `${failing.length} of ${applicable.length} checks fail` : `Passes all ${applicable.length} checks`}
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-1.5">
        <Metric label="Floors"><Stepper value={d.floors} onMinus={() => onAdjust(-1)} onPlus={() => onAdjust(1)} /></Metric>
        <Metric label="Height">{fmt(d.height, 1)} m</Metric>
        <Metric label="Floor area">{fmt(d.gfa)} m²</Metric>
        <Metric label="FAR">{fmt(d.far, 2)}</Metric>
        <Metric label="Footprint">{fmt(d.floorAreas[0] ?? 0)} m²</Metric>
        <Metric label="Open space">{fmt(d.open.provided)} m²</Metric>
      </dl>
      {adjusted && (
        <button onClick={onReset} className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] font-semibold text-mint-400 hover:underline">
          <RotateCcw size={12} /> Undo my floor changes
        </button>
      )}

      {list.length > 0 && (
        <ul className="mt-3.5 flex flex-col gap-2.5">
          {list.map((c) => (
            <li key={c.id} className="flex items-start gap-2.5">
              <span className={cx('mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full', c.off ? 'bg-white/10 text-mute' : c.pass ? 'bg-ok/18 text-ok' : 'bg-bad/20 text-bad')}>
                {c.off ? <span className="text-[10px]">○</span> : c.pass ? <Check size={11} strokeWidth={3.5} /> : <span className="text-[10px] font-black">✕</span>}
              </span>
              <div className="min-w-0">
                <b className="block text-[12.5px]">{c.label}</b>
                <small className="block text-[11.5px] text-mute">{c.requirement}</small>
                <em className={cx('block text-[12px] not-italic', !c.pass && !c.off && 'font-semibold text-bad')}>{c.off ? 'Rule switched off (what-if)' : c.actual}</em>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3.5 flex flex-wrap gap-2 border-t border-white/8 pt-3">
        <button onClick={() => setAll(!all)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[12px] font-semibold transition hover:border-mint-400/60 hover:text-mint-400">
          <ListChecks size={13} /> {all ? 'Only problems' : 'Every check'}
        </button>
        <button onClick={() => setTable(!table)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[12px] font-semibold transition hover:border-mint-400/60 hover:text-mint-400">
          <Rows3 size={13} /> {table ? 'Hide floors' : 'Floor areas'}
        </button>
      </div>
      {table && (
        <table className="mt-2.5 w-full border-collapse text-[11.5px] tabular-nums">
          <thead>
            <tr className="text-mute">
              <th className="py-1 pr-1 text-left font-semibold">Floor</th>
              <th className="px-1 py-1 text-right font-semibold">Top (m)</th>
              <th className="px-1 py-1 text-right font-semibold">Area (m²)</th>
              <th className="py-1 pl-1 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody>
            {d.floorAreas.map((a, i) => (
              <tr key={i} className="border-t border-white/6 even:bg-white/3">
                <td className="py-1 pr-1">{i + 1}</td>
                <td className="px-1 py-1 text-right">{fmt((i + 1) * d.floorH, 1)}</td>
                <td className="px-1 py-1 text-right">{fmt(a, 1)}</td>
                <td className="py-1 pl-1 text-right">{fmt(d.floorAreas.slice(0, i + 1).reduce((s, v) => s + v, 0), 1)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-mint-600 font-bold">
              <td colSpan={2} className="py-1.5">Total</td>
              <td className="px-1 py-1.5 text-right">{fmt(d.gfa, 1)}</td>
              <td className="py-1.5 pl-1 text-right">FAR {fmt(d.far, 3)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  )
}
