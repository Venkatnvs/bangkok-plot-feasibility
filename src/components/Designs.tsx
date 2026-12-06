import { useState } from 'react'
import { fmt, type Design } from '../engine/designs'

interface Props {
  designs: Design[]
  selected: string
  noDesignReason?: string
  onSelect: (id: string) => void
  onAdjust: (id: string, delta: number) => void
  adj: Record<string, number>
  onResetAdj: (id: string) => void
}

export function Designs({ designs, selected, noDesignReason, onSelect, onAdjust, adj, onResetAdj }: Props) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [tables, setTables] = useState<Record<string, boolean>>({})
  if (designs.length === 0) {
    return (
      <div className="designs-empty">
        <strong>No design fits this plot yet</strong>
        <span>{noDesignReason}</span>
      </div>
    )
  }
  return (
    <div className="designs">
      {designs.map((d) => {
        const applicable = d.checks.filter((c) => !c.off)
        const failing = applicable.filter((c) => !c.pass)
        const fails = failing.length
        const isSel = d.id === selected
        const changed = (adj[d.id] ?? 0) !== 0
        const list = open[d.id] ? d.checks : failing.length ? failing : []
        return (
          <article key={d.id} className={'design' + (isSel ? ' sel' : '') + (fails ? ' failing' : '')} style={{ ['--dc' as string]: d.color }} onClick={() => onSelect(d.id)}>
            <header>
              <span className="swatch" />
              <div className="dh">
                <h3>{d.name}</h3>
                <p>{d.blurb}</p>
              </div>
            </header>

            <div className={'verdict ' + (fails ? 'bad' : 'good')}>
              <span className="vi" aria-hidden>{fails ? '!' : '✓'}</span>
              <span>{fails ? `${fails} of ${applicable.length} checks fail` : `Passes all ${applicable.length} checks`}</span>
            </div>

            <dl className="metrics">
              <div className="m-floors">
                <dt>Floors</dt>
                <dd>
                  <span className="stepper" onClick={(e) => e.stopPropagation()}>
                    <button aria-label="Remove a floor" onClick={() => onAdjust(d.id, -1)}>−</button>
                    <b>{d.floors}</b>
                    <button aria-label="Add a floor" onClick={() => onAdjust(d.id, +1)}>+</button>
                  </span>
                </dd>
              </div>
              <div><dt>Height</dt><dd>{fmt(d.height, 1)} m</dd></div>
              <div><dt>Floor area</dt><dd>{fmt(d.gfa)} m²</dd></div>
              <div><dt>FAR</dt><dd>{fmt(d.far, 2)}</dd></div>
              <div><dt>Footprint</dt><dd>{fmt(d.floorAreas[0] ?? 0)} m²</dd></div>
              <div><dt>Open space</dt><dd>{fmt(d.open.provided)} m²</dd></div>
            </dl>
            {changed && (
              <button className="linkbtn" onClick={(e) => { e.stopPropagation(); onResetAdj(d.id) }}>
                Undo my floor changes
              </button>
            )}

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
              <button className="linkbtn" onClick={(e) => { e.stopPropagation(); setOpen((o) => ({ ...o, [d.id]: !o[d.id] })) }}>
                {open[d.id] ? 'Hide the checklist' : 'Show the full checklist'}
              </button>
              <button className="linkbtn" onClick={(e) => { e.stopPropagation(); setTables((o) => ({ ...o, [d.id]: !o[d.id] })) }}>
                {tables[d.id] ? 'Hide floor areas' : 'Show floor areas'}
              </button>
            </div>
            {tables[d.id] && (
              <table className="floors">
                <thead>
                  <tr><th>Floor</th><th>Top (m)</th><th>Area (m²)</th><th>Running total</th></tr>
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
          </article>
        )
      })}
    </div>
  )
}
