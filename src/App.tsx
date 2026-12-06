import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { MapView } from './components/MapView'
import { Scene3DView } from './components/Scene3DView'
import { Panel } from './components/Panel'
import { Designs } from './components/Designs'
import { analyze, buildRules } from './engine/analyze'
import { ALL_ON, TYPES, type BuildingType, type Toggles } from './engine/rules'
import type { Frontage } from './engine/envelope'
import { centroid, type Pt } from './engine/geometry'
import { fmt, gfaCap } from './engine/designs'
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
  const [view, setView] = useState<'both' | 'map' | '3d'>('both')
  const [welcome, setWelcome] = useState(() => {
    try {
      return localStorage.getItem('welcomed') !== '1'
    } catch {
      return true
    }
  })
  const closeWelcome = () => {
    setWelcome(false)
    try {
      localStorage.setItem('welcomed', '1')
    } catch {
      /* ignore */
    }
  }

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

  const cap = an.ctx && env ? gfaCap(an.ctx, env.regime) : 0
  const openReq = design?.open.required ?? 0
  const hasAnswer = !!env && an.valid && env.maxFloors > 0

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M4 20V9l5-3v14M9 20V4l7 3v13M16 20v-8l4 2v6M3 20h18" /></svg>
          </span>
          <div>
            <h1>What can I build here?</h1>
            <p>Thonglor, Bangkok · check a plot in minutes</p>
          </div>
        </div>
        <div className="top-actions">
          <button className="btn ghost" onClick={() => setWelcome(true)}>How it works</button>
          <button className="btn ghost" onClick={reset}>Start over</button>
          <button className="btn solid" onClick={share}>{copied ? 'Link copied' : 'Share this plot'}</button>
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
          <div className="answer" aria-live="polite">
            {hasAnswer ? (
              <>
                <div className="a-lead">
                  <span>On this plot you can build up to</span>
                  <strong>{env!.maxFloors} floors</strong>
                </div>
                <div className="a-item"><b>{fmt(env!.maxHeight, 0)} m</b><span>tallest point</span></div>
                <div className="a-item"><b>{cap > 0 && isFinite(cap) ? fmt(cap) : '–'} m²</b><span>total floor area</span></div>
                <div className="a-item"><b>{openReq > 0 ? fmt(openReq) : '–'} m²</b><span>open space to keep</span></div>
                <div className="a-item"><b>{fmt(env!.baseArea)} m²</b><span>buildable footprint</span></div>
              </>
            ) : (
              <div className="a-lead"><span>{an.error ?? 'Pick the street side to see what you can build.'}</span></div>
            )}
            <div className="viewsw" role="group" aria-label="Layout">
              {(['map', 'both', '3d'] as const).map((v) => (
                <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{v === 'map' ? 'Map' : v === 'both' ? 'Both' : '3D'}</button>
              ))}
            </div>
          </div>

          <div className={'views v-' + view}>
            <div className="pane pane-map">
              <div className="pane-title">Your plot</div>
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
              {mode === 'draw' && <div className="banner">Click each corner of your plot. Press Enter or click the first corner to finish. Esc cancels.</div>}
              {!an.valid && an.error && <div className="banner bad">{an.error}</div>}
              {welcome && (
                <div className="welcome" role="dialog" aria-label="How it works">
                  <h2>Find out what you can build</h2>
                  <ol>
                    <li><b>Shape your plot.</b> Drag the corners on this map, or draw your own.</li>
                    <li><b>Click the side facing the street.</b> It turns orange.</li>
                    <li><b>Pick condo or office.</b> The 3D view and designs update instantly.</li>
                  </ol>
                  <button className="btn solid" onClick={closeWelcome}>Got it, let me try</button>
                </div>
              )}
            </div>

            <div className="pane pane-3d">
              <div className="pane-title">3D view</div>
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
              {!site && !siteErr && <div className="loading">Loading the neighbourhood…</div>}
              {siteErr && <div className="banner bad">{siteErr}</div>}
              <div className="overlay">
                <label><input type="checkbox" checked={showEnv} onChange={(e) => setShowEnv(e.target.checked)} /> Allowed space</label>
                <label><input type="checkbox" checked={showSurr} onChange={(e) => setShowSurr(e.target.checked)} /> Neighbours</label>
                <button className="mini" onClick={() => setFocusKey((k) => k + 1)}>Re-centre</button>
              </div>
              <div className="legend">
                <span><i className="g3" /> Space you may build in</span>
                <span><i className="g1" /> Existing building</span>
                {design && <span><i className="g4" style={{ background: design.color }} /> {design.name}</span>}
              </div>
            </div>
          </div>

          <div className="designs-wrap">
            <div className="dw-head">
              <h2>Designs that fit your plot</h2>
              <p>Tap a design to see it in 3D. Use + and − on the floors to find the limit.</p>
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
              Based on the Bangkok City Plan 2556 (zone ย.9) and building regulations 33 (2535) and 55 (2543).
              {site ? ` ${site.counts.measured} of ${site.counts.measured + site.counts.estimated} neighbouring buildings have a surveyed height; the rest are estimated.` : ''} Map data © OpenStreetMap contributors. An early study, not legal or architectural advice.
            </footer>
          </div>
        </section>
      </main>
    </div>
  )
}
