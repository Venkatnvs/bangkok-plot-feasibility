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

export function Panel(p: Props) {
  const anyOff = Object.values(p.toggles).some((v) => !v)
  return (
    <aside className="panel">
      <section>
        <h2><i>1</i> Plot</h2>
        <div className="row">
          <button className={'btn' + (p.mode === 'draw' ? ' on' : '')} onClick={() => p.onMode(p.mode === 'draw' ? 'edit' : 'draw')}>
            {p.mode === 'draw' ? 'Drawing… (Enter to finish)' : 'Draw a new plot'}
          </button>
        </div>
        <div className="chips">
          {PRESETS.map((s) => (
            <button key={s.id} className="chip" onClick={() => p.onPreset(s.id)}>{s.label}</button>
          ))}
        </div>
        {p.error ? (
          <p className="msg bad">{p.error}</p>
        ) : (
          <p className="stat">
            <b>{fmt(p.area, 1)} m²</b> <span>· {fmt(p.area / 1600, 2)} rai</span>
          </p>
        )}
        <p className="hint">Drag a corner to move it. Drag a small round handle on an edge to add a corner. Double-click a corner to remove it. Click an edge to mark it as the road.</p>
        {p.outsideData && <p className="msg warn">Part of this plot is outside the area with surrounding building data.</p>}
      </section>

      <section>
        <h2><i>2</i> Road it faces</h2>
        {p.frontage.length === 0 && <p className="msg warn">Click a plot edge on the map to mark it as facing a road.</p>}
        {p.frontage.map((f) => (
          <div className="road" key={f.edge}>
            <div className="road-top">
              <span>Edge {f.edge + 1} · {fmt(p.edgeLen[f.edge] ?? 0, 1)} m long</span>
              <button className="x" aria-label="Not a road edge" onClick={() => p.onRemoveEdge(f.edge)}>✕</button>
            </div>
            <label className="wl">
              <span>Road width (boundary to boundary)</span>
              <div className="wi">
                <input type="range" min={4} max={40} step={0.5} value={f.width} onChange={(e) => p.onWidth(f.edge, Number(e.target.value))} />
                <input className="num" type="number" min={3} max={80} step={0.5} value={f.width} onChange={(e) => p.onWidth(f.edge, Math.min(80, Math.max(3, Number(e.target.value) || 3)))} />
                <small>m</small>
              </div>
            </label>
            {p.roadHints[f.edge] && <p className="hint">{p.roadHints[f.edge]}</p>}
          </div>
        ))}
      </section>

      <section>
        <h2><i>3</i> Building type</h2>
        <div className="seg">
          {(Object.keys(TYPES) as BuildingType[]).map((t) => (
            <button key={t} className={p.type === t ? 'on' : ''} onClick={() => p.onType(t)}>{TYPES[t].label}</button>
          ))}
        </div>
        <p className="hint">{TYPES[p.type].blurb}</p>
      </section>

      <section>
        <h2><i>4</i> Rules that apply</h2>
        <p className="zone">{ZONE.label}</p>
        <ul className="rules">
          {p.rules.map((r) => (
            <li key={r.id} className={(r.status ?? '') + (r.toggle && !p.toggles[r.toggle] ? ' offrule' : '')}>
              <div className="rt">
                <b>{r.title}</b>
                {r.toggle && (
                  <label className="sw" title="Switch this rule off to see what it does to the envelope">
                    <input type="checkbox" checked={p.toggles[r.toggle]} onChange={() => p.onToggle(r.toggle!)} />
                    <span />
                  </label>
                )}
              </div>
              <div className="rv">{r.value}</div>
              <p>{r.detail}</p>
              <small>{r.source}</small>
            </li>
          ))}
        </ul>
        {anyOff && <p className="msg warn">A rule is switched off: this is a what-if view, not a legal answer.</p>}
      </section>
    </aside>
  )
}
