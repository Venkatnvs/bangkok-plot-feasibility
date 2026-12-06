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
  outsideData: boolean
  onRules: () => void
}

export function Panel(p: Props) {
  return (
    <aside className="hud left glass">
      <section className="blk">
        <h2><span className="n">1</span> Your plot</h2>
        <div className="arealine">
          {p.error ? <span className="bad">{p.error}</span> : <><b>{fmt(p.area)} m²</b><span>{fmt(p.area / 1600, 2)} rai</span></>}
        </div>
        <button className={'btn line wide' + (p.mode === 'draw' ? ' on' : '')} onClick={() => p.onMode(p.mode === 'draw' ? 'edit' : 'draw')}>
          {p.mode === 'draw' ? 'Click corners, then press Enter' : 'Draw on the map'}
        </button>
        <div className="chips">
          {PRESETS.map((s) => (
            <button key={s.id} className="chip" onClick={() => p.onPreset(s.id)}>{s.label}</button>
          ))}
        </div>
        <p className="tip">Drag the white corner dots on the map to reshape the plot.</p>
        {p.outsideData && <p className="note warn">Part of this plot is outside our neighbourhood data.</p>}
      </section>

      <section className="blk">
        <h2><span className="n">2</span> Street side</h2>
        {p.frontage.length === 0 && <p className="note warn">Click the side of the plot that faces the street on the map.</p>}
        {p.frontage.map((f) => (
          <div className="road" key={f.edge}>
            <div className="road-top">
              <span>Side {f.edge + 1} · {fmt(p.edgeLen[f.edge] ?? 0)} m</span>
              <button className="x" onClick={() => p.onRemoveEdge(f.edge)}>Remove</button>
            </div>
            <label className="wl">
              <span>Road width, kerb to kerb</span>
              <div className="wi">
                <input type="range" min={4} max={40} step={0.5} value={f.width} onChange={(e) => p.onWidth(f.edge, Number(e.target.value))} aria-label="Road width in metres" />
                <input className="num" type="number" min={3} max={80} step={0.5} value={f.width} onChange={(e) => p.onWidth(f.edge, Math.min(80, Math.max(3, Number(e.target.value) || 3)))} />
                <small>m</small>
              </div>
            </label>
            {p.roadHints[f.edge] && (
              <details className="hint">
                <summary>About this road</summary>
                <p>{p.roadHints[f.edge]}</p>
              </details>
            )}
          </div>
        ))}
        {p.frontage.length > 0 && <p className="tip">On a corner? Click a second side. The wider road sets the height limit.</p>}
      </section>

      <section className="blk">
        <h2><span className="n">3</span> Building</h2>
        <div className="types">
          {(Object.keys(TYPES) as BuildingType[]).map((t) => (
            <button key={t} className={'type' + (p.type === t ? ' on' : '')} onClick={() => p.onType(t)}>
              <b>{TYPES[t].label}</b>
              <small>{t === 'condo' ? 'Homes' : 'Workspace'}</small>
            </button>
          ))}
        </div>
      </section>

      <button className="rules-btn" onClick={p.onRules}>
        <span>See the rules and try “what if”</span>
        <span aria-hidden>›</span>
      </button>
    </aside>
  )
}

interface DrawerProps {
  rules: RuleRow[]
  toggles: Toggles
  onToggle: (k: keyof Toggles) => void
  onClose: () => void
}

export function RulesDrawer({ rules, toggles, onToggle, onClose }: DrawerProps) {
  const anyOff = Object.values(toggles).some((v) => !v)
  return (
    <div className="drawer-wrap" onClick={onClose}>
      <aside className="drawer glass" role="dialog" aria-label="Rules" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <h2>The rules for this plot</h2>
            <p>{ZONE.label}</p>
          </div>
          <button className="btn line" onClick={onClose}>Close</button>
        </div>
        <p className="tip">Switch a rule off to see how much more the 3D space grows. This is only for learning, not a legal answer.</p>
        {anyOff && <p className="note warn">A rule is switched off. You are looking at a what-if.</p>}
        <ul className="rules">
          {rules.map((r) => (
            <li key={r.id} className={(r.status ?? '') + (r.toggle && !toggles[r.toggle] ? ' offrule' : '')}>
              <div className="rt">
                <b>{r.title}</b>
                {r.toggle && (
                  <label className="sw">
                    <input type="checkbox" aria-label={`Apply ${r.title}`} checked={toggles[r.toggle]} onChange={() => onToggle(r.toggle!)} />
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
      </aside>
    </div>
  )
}
