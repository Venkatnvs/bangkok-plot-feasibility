import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { MapView } from './components/MapView'
import { Scene3DView } from './components/Scene3DView'
import { Panel } from './components/Panel'
import { Designs } from './components/Designs'
import { analyze, buildRules } from './engine/analyze'
import { ALL_ON, TYPES, type BuildingType, type Toggles } from './engine/rules'
import type { Frontage } from './engine/envelope'
import { centroid, type Pt } from './engine/geometry'
import { fmt } from './engine/designs'
import { loadSite, roadForEdge, insideBbox, type Site } from './lib/site'
import { toLonLat } from './lib/proj'
import { DEFAULT_PLOT, DEFAULT_ROAD_WIDTH, insertVertex, orientCCW, placePreset, removeVertex, type PresetId } from './lib/plotops'
import { decode, encode } from './lib/urlstate'

const clampW = (w: number) => Math.min(40, Math.max(6, Math.round(w * 2) / 2))

export function App() {
  const init = useMemo(() => decode(window.location.hash), [])
  const [site, setSite] = useState<Site | null>(null)
  const [siteErr, setSiteErr] = useState('')
  const [plot, setPlot] = useState<Pt[]>(init?.plot ?? DEFAULT_PLOT)
  const [frontage, setFrontage] = useState<Frontage[]>(init?.frontage ?? [{ edge: 0, width: DEFAULT_ROAD_WIDTH }])
  const [type, setType] = useState<BuildingType>(init?.type ?? 'condo')
  const [toggles, setToggles] = useState<Toggles>(init?.toggles ?? ALL_ON)
  const [mode, setMode] = useState<'edit' | 'draw'>('edit')
  const [selected, setSelected] = useState('tower')
  const [floorAdj, setFloorAdj] = useState<Record<string, number>>({})
  const [showEnv, setShowEnv] = useState(true)
  const [showSurr, setShowSurr] = useState(true)
  const [focusKey, setFocusKey] = useState(1)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    loadSite().then(setSite).catch((e) => setSiteErr(String(e.message || e)))
  }, [])

  // deferred values keep dragging responsive while the heavier analysis catches up
  const dPlot = useDeferredValue(plot)
  const dFront = useDeferredValue(frontage)
  const dType = useDeferredValue(type)
  const dToggles = useDeferredValue(toggles)
  const stale = dPlot !== plot || dFront !== frontage || dType !== type || dToggles !== toggles

  const an = useMemo(
    () => analyze({ plot: dPlot, frontage: dFront, type: dType, toggles: dToggles, stations: site?.stations ?? [], floorAdj }),
    [dPlot, dFront, dType, dToggles, site, floorAdj],
  )

  const design = an.designs.find((d) => d.id === selected) ?? an.designs[0] ?? null
  const rules = useMemo(() => buildRules(an, dToggles, design ?? undefined), [an, dToggles, design])
  const env = an.valid ? (design ? (design.regime === 'high' ? an.high : an.low) : an.high && an.high.maxFloors ? an.high : an.low) : null

  // ---- shareable URL
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        window.history.replaceState(null, '', '#s=' + encodeURIComponent(encode({ plot, frontage, type, toggles })))
      } catch {
        /* ignore */
      }
    }, 400)
    return () => clearTimeout(t)
  }, [plot, frontage, type, toggles])

  // ---- road hints from OSM
  const roadHints = useMemo(() => {
    const out: Record<number, string> = {}
    if (!site) return out
    for (const f of frontage) {
      const a = plot[f.edge]
      const b = plot[(f.edge + 1) % plot.length]
      if (!a || !b) continue
      const hit = roadForEdge(site, a, b)
      out[f.edge] = hit
        ? `OpenStreetMap shows ${hit.road.name || 'an unnamed road'} (${hit.road.k}) here, drawn about ${fmt(hit.road.w, 0)} m wide. OSM has no legal right-of-way width, so confirm yours.`
        : 'No mapped road found next to this edge. Enter the real right-of-way width.'
    }
    return out
  }, [site, plot, frontage])

  const suggestWidth = useCallback(
    (ring: Pt[], edge: number) => {
      if (!site) return DEFAULT_ROAD_WIDTH
      const a = ring[edge]
      const b = ring[(edge + 1) % ring.length]
      const hit = roadForEdge(site, a, b)
      return hit ? clampW(hit.road.w) : DEFAULT_ROAD_WIDTH
    },
    [site],
  )

  // ---- handlers
  const resetAdj = () => setFloorAdj({})
  const onChange = useCallback((r: Pt[]) => setPlot(r), [])
  const onInsert = useCallback(
    (edge: number, pt: Pt) => {
      const r = insertVertex(plot, frontage, edge, pt)
      setPlot(r.plot)
      setFrontage(r.frontage)
    },
    [plot, frontage],
  )
  const onRemove = useCallback(
    (v: number) => {
      const r = removeVertex(plot, frontage, v)
      setPlot(r.plot)
      setFrontage(r.frontage)
    },
    [plot, frontage],
  )
  const onToggleEdge = useCallback(
    (edge: number) => {
      setFrontage((fs) =>
        fs.some((f) => f.edge === edge)
          ? fs.filter((f) => f.edge !== edge)
          : [...fs, { edge, width: fs[0]?.width ?? suggestWidth(plot, edge) }],
      )
    },
    [plot, suggestWidth],
  )
  const onDraw = useCallback(
    (ring: Pt[]) => {
      const o = orientCCW(ring, [])
      // choose the edge closest to a mapped road as the frontage, else the longest edge
      let best = -1
      let bestD = Infinity
      o.plot.forEach((a, i) => {
        const b = o.plot[(i + 1) % o.plot.length]
        const hit = site ? roadForEdge(site, a, b, 22) : null
        if (hit && hit.dist < bestD) {
          bestD = hit.dist
          best = i
        }
      })
      if (best < 0) {
        let L = -1
        o.plot.forEach((a, i) => {
          const b = o.plot[(i + 1) % o.plot.length]
          const l = Math.hypot(b[0] - a[0], b[1] - a[1])
          if (l > L) {
            L = l
            best = i
          }
        })
      }
      setPlot(o.plot)
      setFrontage([{ edge: best, width: suggestWidth(o.plot, best) }])
      setMode('edit')
      resetAdj()
      setFocusKey((k) => k + 1)
    },
    [site, suggestWidth],
  )
  const onPreset = (id: PresetId) => {
    const ring = placePreset(id, plot)
    setPlot(ring)
    setFrontage([{ edge: 0, width: frontage[0]?.width ?? DEFAULT_ROAD_WIDTH }])
    setMode('edit')
    resetAdj()
    setFocusKey((k) => k + 1)
  }
  const reset = () => {
    setPlot(DEFAULT_PLOT)
    setFrontage([{ edge: 0, width: DEFAULT_ROAD_WIDTH }])
    setType('condo')
    setToggles(ALL_ON)
    setFloorAdj({})
    setMode('edit')
    setFocusKey((k) => k + 1)
  }
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      /* ignore */
    }
  }

  const roadEdges = useMemo(() => frontage.map((f) => f.edge), [frontage])
  const roadWidths = useMemo(() => Object.fromEntries(frontage.map((f) => [f.edge, f.width])), [frontage])
  const center = useMemo<Pt>(() => (plot.length >= 3 ? (centroid(plot as [number, number][]) as Pt) : [0, 0]), [plot])
  const outside = !!site && an.valid ? !insideBbox(site, toLonLat, plot) : false
  const designView = design && an.valid ? { footprint: design.footprint, floors: design.floors, floorH: design.floorH, color: design.color } : null

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden>▦</span>
          <div>
            <h1>What can I build here?</h1>
            <p>Bangkok · zone ย.9 (Thonglor / Watthana) · plot feasibility in 3D</p>
          </div>
        </div>
        <div className="top-actions">
          <button className="btn ghost" onClick={share}>{copied ? 'Link copied' : 'Copy share link'}</button>
          <button className="btn ghost" onClick={reset}>Reset</button>
        </div>
      </header>

      <main className={'main' + (stale ? ' stale' : '')}>
        <Panel
          area={an.area}
          error={an.error}
          mode={mode}
          onMode={setMode}
          onPreset={onPreset}
          frontage={frontage}
          edgeLen={an.edgeLen}
          roadHints={roadHints}
          onWidth={(edge, w) => setFrontage((fs) => fs.map((f) => (f.edge === edge ? { ...f, width: w } : f)))}
          onRemoveEdge={(edge) => setFrontage((fs) => fs.filter((f) => f.edge !== edge))}
          type={type}
          onType={(t) => {
            setType(t)
            resetAdj()
          }}
          rules={rules}
          toggles={toggles}
          onToggle={(k) => setToggles((t) => ({ ...t, [k]: !t[k] }))}
          outsideData={outside}
        />

        <section className="stage">
          <div className="views">
            <div className="pane">
              <div className="pane-title">Plan · edit plot</div>
              <MapView
                plot={plot}
                roadEdges={roadEdges}
                roadWidths={roadWidths}
                mode={mode}
                invalid={!an.valid && plot.length >= 3}
                stations={site?.stations ?? []}
                focusKey={focusKey}
                onChange={onChange}
                onInsert={onInsert}
                onRemove={onRemove}
                onToggleEdge={onToggleEdge}
                onDraw={onDraw}
                onCancelDraw={() => setMode('edit')}
              />
              {mode === 'draw' && <div className="banner">Click to place corners. Click the first corner or press Enter to finish. Esc cancels.</div>}
              {!an.valid && an.error && <div className="banner bad">{an.error}</div>}
            </div>

            <div className="pane">
              <div className="pane-title">3D · allowed space</div>
              <Scene3DView
                site={site}
                plot={plot}
                valid={an.valid}
                roadEdges={roadEdges}
                envelope={env?.slices ?? null}
                envFloorH={TYPES[dType].floorH}
                showEnvelope={showEnv}
                design={designView}
                showSurroundings={showSurr}
                focusKey={focusKey}
                center={center}
              />
              {!site && !siteErr && <div className="loading">Loading the surrounding buildings…</div>}
              {siteErr && <div className="banner bad">{siteErr}</div>}
              <div className="overlay">
                <label><input type="checkbox" checked={showEnv} onChange={(e) => setShowEnv(e.target.checked)} /> Allowed space</label>
                <label><input type="checkbox" checked={showSurr} onChange={(e) => setShowSurr(e.target.checked)} /> Neighbours</label>
                <button className="mini" onClick={() => setFocusKey((k) => k + 1)}>Re-centre</button>
              </div>
              {env && env.maxFloors > 0 && an.valid && (
                <div className="envstat">
                  <b>{env.regime === 'high' ? 'High-rise' : 'Low-rise'} envelope</b>
                  <span>up to {env.maxFloors} floors · {fmt(env.maxHeight, 1)} m</span>
                  <span>footprint after setbacks {fmt(env.baseArea)} m²</span>
                </div>
              )}
              <div className="legend">
                <i className="g1" /> existing building <i className="g2" /> height estimated <i className="g3" /> allowed space
                {site && <span> · {site.counts.measured} of {site.counts.measured + site.counts.estimated} buildings have a mapped height</span>}
              </div>
            </div>
          </div>

          <div className="designs-wrap">
            <div className="dw-head">
              <h2>Concept designs that fit</h2>
              <p>Each design is checked against the rules independently. Use + and − to test what breaks.</p>
            </div>
            <Designs
              designs={an.designs}
              selected={design?.id ?? ''}
              noDesignReason={an.noDesignReason}
              onSelect={setSelected}
              onAdjust={(id, d) => setFloorAdj((a) => ({ ...a, [id]: (a[id] ?? 0) + d }))}
              adj={floorAdj}
              onResetAdj={(id) => setFloorAdj((a) => ({ ...a, [id]: 0 }))}
            />
            <footer className="foot">
              Rules read from the Bangkok Comprehensive Plan 2556 (zone ย.9, Cl.16) and Building Control Ministerial Regulations 33 (2535) and 55 (2543). Surroundings © OpenStreetMap contributors. An informal study, not legal or architectural advice.
            </footer>
          </div>
        </section>
      </main>
    </div>
  )
}
