import { useState } from 'react'
import { fmt, type Design } from '../engine/designs'

function failCount(d: Design) {
  return d.checks.filter((c) => !c.off && !c.pass).length
}

interface DockProps {
  designs: Design[]
  selected: string
  noDesignReason?: string
  onSelect: (id: string) => void
}

export function DesignDock({ designs, selected, noDesignReason, onSelect }: DockProps) {
  if (designs.length === 0) {
    return (
      <div className="dock glass empty">
        <b>No design fits yet</b>
        <span>{noDesignReason}</span>
      </div>
    )
  }
  return (
    <div className="dock" role="tablist" aria-label="Concept designs">
      {designs.map((d) => {
        const f = failCount(d)
        return (
          <button key={d.id} role="tab" aria-selected={d.id === selected} className={'dchip glass' + (d.id === selected ? ' sel' : '')} style={{ ['--dc' as string]: d.color }} onClick={() => onSelect(d.id)}>
            <span className="dot" />
            <span className="dn">
              <b>{d.name}</b>
              <small>{d.floors} floors · {fmt(d.gfa)} m²</small>
            </span>
            <span className={'tick ' + (f ? 'bad' : 'good')}>{f ? f : '✓'}</span>
          </button>
        )
      })}
    </div>
  )
}

interface DetailProps {
  design: Design | null
  adjusted: boolean
  onAdjust: (delta: number) => void
  onReset: () => void
}

export function DesignDetail({ design: d, adjusted, onAdjust, onReset }: DetailProps) {
  const [all, setAll] = useState(false)
  const [table, setTable] = useState(false)
  if (!d) return null
  const applicable = d.checks.filter((c) => !c.off)
  const failing = applicable.filter((c) => !c.pass)
  const list = all ? d.checks : failing
  return (
    <section className="hud detail glass" style={{ ['--dc' as string]: d.color }}>
      <header>
        <span className="swatch" />
        <div>
          <h3>{d.name}</h3>
          <p>{d.blurb}</p>
        </div>
      </header>

      <div className={'verdict ' + (failing.length ? 'bad' : 'good')}>
        <span className="vi" aria-hidden>{failing.length ? '!' : '✓'}</span>
        {failing.length ? `${failing.length} of ${applicable.length} checks fail` : `Passes all ${applicable.length} checks`}
      </div>

      <dl className="metrics">
        <div className="m-floors">
          <dt>Floors</dt>
          <dd>
            <span className="stepper">
              <button aria-label="Remove a floor" onClick={() => onAdjust(-1)}>−</button>
              <b>{d.floors}</b>
              <button aria-label="Add a floor" onClick={() => onAdjust(1)}>+</button>
            </span>
          </dd>
        </div>
        <div><dt>Height</dt><dd>{fmt(d.height, 1)} m</dd></div>
        <div><dt>Floor area</dt><dd>{fmt(d.gfa)} m²</dd></div>
        <div><dt>FAR</dt><dd>{fmt(d.far, 2)}</dd></div>
        <div><dt>Footprint</dt><dd>{fmt(d.floorAreas[0] ?? 0)} m²</dd></div>
        <div><dt>Open space</dt><dd>{fmt(d.open.provided)} m²</dd></div>
      </dl>
      {adjusted && <button className="linkbtn" onClick={onReset}>Undo my floor changes</button>}

      {list.length > 0 && (
        <ul className="checks">
          {list.map((c) => (
            <li key={c.id} className={c.off ? 'off' : c.pass ? 'ok' : 'no'}>
              <span className="ico" aria-hidden>{c.off ? '○' : c.pass ? '✓' : '✕'}</span>
              <div>
                <b>{c.label}</b>
                <small>{c.requirement}</small>
                <em>{c.off ? 'Rule switched off (what-if)' : c.actual}</em>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="actions">
        <button className="linkbtn" onClick={() => setAll(!all)}>{all ? 'Show only problems' : 'Show every check'}</button>
        <button className="linkbtn" onClick={() => setTable(!table)}>{table ? 'Hide floor areas' : 'Floor areas'}</button>
      </div>
      {table && (
        <table className="floors">
          <thead>
            <tr><th>Floor</th><th>Top (m)</th><th>Area (m²)</th><th>Total</th></tr>
          </thead>
          <tbody>
            {d.floorAreas.map((a, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{fmt((i + 1) * d.floorH, 1)}</td>
                <td>{fmt(a, 1)}</td>
                <td>{fmt(d.floorAreas.slice(0, i + 1).reduce((s, v) => s + v, 0), 1)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={2}>Total</td><td>{fmt(d.gfa, 1)}</td><td>FAR {fmt(d.far, 3)}</td></tr>
          </tfoot>
        </table>
      )}
    </section>
  )
}
