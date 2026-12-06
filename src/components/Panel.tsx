import { useState, type ReactNode } from 'react'
import { fmt } from '../engine/designs'
import { TYPES, ZONE, type BuildingType, type Toggles } from '../engine/rules'
import type { RuleRow } from '../engine/analyze'
import type { Frontage } from '../engine/envelope'
import { PRESETS, type PresetId } from '../lib/plotops'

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
  rules: RuleRow[]
  toggles: Toggles
  onToggle: (k: keyof Toggles) => void
  outsideData: boolean
}

function Step(props: { n: number; title: string; summary: string; open: boolean; done?: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className={'step' + (props.open ? ' open' : '')}>
      <button className="step-head" onClick={props.onToggle} aria-expanded={props.open}>
        <span className={'step-n' + (props.done ? ' done' : '')}>{props.done ? '✓' : props.n}</span>
        <span className="step-t">
          <b>{props.title}</b>
          {!props.open && <small>{props.summary}</small>}
        </span>
        <span className="chev" aria-hidden>{props.open ? '–' : '+'}</span>
      </button>
      {props.open && <div className="step-body">{props.children}</div>}
    </section>
  )
}

export function Panel(p: Props) {
  const [open, setOpen] = useState<number>(1)
  const go = (n: number) => setOpen((o) => (o === n ? 0 : n))
  const anyOff = Object.values(p.toggles).some((v) => !v)
  const road = p.frontage[0]

  return (
    <aside className="panel">
      <Step n={1} title="Draw your plot" summary={p.error ? 'Needs fixing' : `${fmt(p.area)} m² · ${fmt(p.area / 1600, 2)} rai`} done={!p.error} open={open === 1} onToggle={() => go(1)}>
        <button className={'btn primary wide' + (p.mode === 'draw' ? ' on' : '')} onClick={() => p.onMode(p.mode === 'draw' ? 'edit' : 'draw')}>
          {p.mode === 'draw' ? 'Click corners on the map, then press Enter' : 'Draw my own plot on the map'}
        </button>
        <p className="lead">or start from a shape</p>
        <div className="chips">
          {PRESETS.map((s) => (
            <button key={s.id} className="chip" onClick={() => p.onPreset(s.id)}>{s.label}</button>
          ))}
        </div>
        {p.error ? (
          <p className="msg bad">{p.error}</p>
        ) : (
          <p className="tip">Drag a corner on the map to move it. Drag the small dot on a side to add a corner. Double-click a corner to delete it.</p>
        )}
        {p.outsideData && <p className="msg warn">Part of this plot is outside the area where we have neighbouring buildings.</p>}
      </Step>

      <Step n={2} title="Pick the street side" summary={road ? `Side ${road.edge + 1} · road ${fmt(road.width, 0)} m wide` : 'Not chosen yet'} done={!!road} open={open === 2} onToggle={() => go(2)}>
        {p.frontage.length === 0 && <p className="msg warn">Click the side of your plot that faces the street, on the map.</p>}
        {p.frontage.map((f) => (
          <div className="road" key={f.edge}>
            <div className="road-top">
              <span>Side {f.edge + 1} · {fmt(p.edgeLen[f.edge] ?? 0, 1)} m long</span>
              <button className="x" aria-label="This side is not on a road" onClick={() => p.onRemoveEdge(f.edge)}>Remove</button>
            </div>
            <label className="wl">
              <span>How wide is the road, kerb to kerb?</span>
              <div className="wi">
                <input type="range" min={4} max={40} step={0.5} value={f.width} onChange={(e) => p.onWidth(f.edge, Number(e.target.value))} />
                <input className="num" type="number" min={3} max={80} step={0.5} value={f.width} onChange={(e) => p.onWidth(f.edge, Math.min(80, Math.max(3, Number(e.target.value) || 3)))} />
                <small>m</small>
              </div>
            </label>
            {p.roadHints[f.edge] && <p className="tip">{p.roadHints[f.edge]}</p>}
          </div>
        ))}
        {p.frontage.length > 0 && <p className="tip">Plots on two streets: click a second side to add it. The wider road sets the height limit.</p>}
      </Step>

      <Step n={3} title="Choose the building" summary={TYPES[p.type].label} done open={open === 3} onToggle={() => go(3)}>
        <div className="types">
          {(Object.keys(TYPES) as BuildingType[]).map((t) => (
            <button key={t} className={'type' + (p.type === t ? ' on' : '')} onClick={() => p.onType(t)}>
              <b>{TYPES[t].label}</b>
              <small>{t === 'condo' ? 'Homes to sell or rent' : 'Workspace for companies'}</small>
            </button>
          ))}
        </div>
        <p className="tip">{TYPES[p.type].blurb}</p>
      </Step>

      <Step n={4} title="See the rules, try “what if”" summary={`${p.rules.length} rules from the zoning law`} open={open === 4} onToggle={() => go(4)}>
        <p className="zone">{ZONE.label}</p>
        <p className="tip">Switch a rule off to watch the 3D space grow. This is only for learning, not a legal answer.</p>
        <ul className="rules">
          {p.rules.map((r) => (
            <li key={r.id} className={(r.status ?? '') + (r.toggle && !p.toggles[r.toggle] ? ' offrule' : '')}>
              <div className="rt">
                <b>{r.title}</b>
                {r.toggle && (
                  <label className="sw" title="Switch this rule off to see what it does">
                    <input type="checkbox" aria-label={`Apply ${r.title}`} checked={p.toggles[r.toggle]} onChange={() => p.onToggle(r.toggle!)} />
                    <span />
                  </label>
                )}
              </div>
              <div className="rv">{r.value}</div>
              <details>
                <summary>Why and where it comes from</summary>
                <p>{r.detail}</p>
                <small>{r.source}</small>
              </details>
            </li>
          ))}
        </ul>
        {anyOff && <p className="msg warn">A rule is switched off. This is a what-if view.</p>}
      </Step>
    </aside>
  )
}
