import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { MapView } from './components/MapView'
import { Scene3DView } from './components/Scene3DView'
import { Box, Building2, Check, Crosshair, Layers, LayoutGrid, Map as MapIcon, Move, MousePointerClick, RotateCcw, Share2, CircleHelp } from 'lucide-react'
import { Button, cx } from './components/ui'
import { Panel, RulesDrawer } from './components/Panel'
import { DesignDock, DesignDetail } from './components/Designs'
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
  const [view, setView] = useState<'3d' | 'map'>('3d')
  const is3d = view === '3d'
  const [rulesOpen, setRulesOpen] = useState(false)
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
  const hasAnswer = !!env && an.valid && env.maxFloors > 0

  const stage = 'absolute inset-0 transition-opacity duration-300 bg-night-800'
  const show = (on: boolean) => (on ? 'opacity-100' : 'pointer-events-none opacity-0')
  const toolBtn = (on: boolean) =>
    cx(
      'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold transition',
      on ? 'border-mint-400/50 bg-mint-400/12 text-mint-400' : 'border-white/10 bg-white/4 text-mute hover:text-ink',
    )

  return (
    <div className={cx('relative h-full overflow-hidden max-lg:flex max-lg:h-auto max-lg:min-h-full max-lg:flex-col max-lg:gap-3 max-lg:overflow-visible max-lg:p-3', stale && '[&_.scene-host]:opacity-95')}>
      <div className="absolute inset-0 z-[1] overflow-hidden max-lg:relative max-lg:inset-auto max-lg:order-2 max-lg:h-[62vh] max-lg:rounded-2xl">
        <div className={cx(stage, show(is3d))}>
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
          {!site && !siteErr && (
            <div className="absolute inset-0 z-[4] grid place-items-center bg-night-900/80 text-[13px] font-semibold text-mute">
              <span className="flex items-center gap-2.5"><span className="h-4 w-4 animate-spin rounded-full border-2 border-mint-400 border-t-transparent" />Loading the neighbourhood…</span>
            </div>
          )}
          {siteErr && <div className="absolute inset-x-3 bottom-3 z-[6] rounded-xl bg-red-900/90 px-3 py-2 text-[12.5px]">{siteErr}</div>}
        </div>

        <div className={cx(stage, show(!is3d))}>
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
          {!is3d && mode === 'draw' && <div className="pointer-events-none absolute inset-x-2.5 bottom-3 z-[6] mx-auto max-w-[520px] rounded-xl border border-mint-400/40 bg-night-900/95 px-3 py-2 text-center text-[12.5px]">Click each corner of your plot. Press Enter or click the first corner to finish. Esc cancels.</div>}
          {!is3d && mode === 'edit' && an.valid && (
            <div className="glass pointer-events-none absolute inset-x-2.5 bottom-3 z-[6] mx-auto flex max-w-[560px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-[12.5px] text-mute lg:left-[330px] lg:mx-0 lg:max-w-none lg:justify-start">
              <Move size={14} className="shrink-0 text-mint-400" /> Drag the white dots to reshape the plot. Click a side of the plot to mark it as the street side.
            </div>
          )}
          {!an.valid && an.error && <div className="pointer-events-none absolute inset-x-2.5 bottom-3 z-[6] rounded-xl bg-red-900/90 px-3 py-2 text-[12.5px]">{an.error}</div>}
        </div>
      </div>

      <header className="z-10 flex flex-wrap items-center gap-3 lg:absolute lg:inset-x-3.5 lg:top-3.5 max-lg:order-1">
        <div className="glass flex items-center gap-2.5 rounded-2xl py-1.5 pl-1.5 pr-4">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-mint-300 to-mint-600 text-night-950 shadow-glow"><Building2 size={19} strokeWidth={2.2} /></span>
          <div className="leading-none">
            <h1 className="font-display text-[22px] font-normal">What can I build here?</h1>
            <p className="mt-1 text-[11.5px] text-mute">Thonglor, Bangkok</p>
          </div>
        </div>

        <div role="tablist" aria-label="View" className="glass relative flex items-center rounded-2xl p-1 lg:absolute lg:left-1/2 lg:-translate-x-1/2 max-lg:order-last max-lg:basis-full">
          <span aria-hidden className={cx('absolute inset-y-1 w-[calc(50%-4px)] rounded-xl bg-mint-400 shadow-glow transition-transform duration-300 ease-out', is3d ? 'translate-x-[calc(100%+0px)]' : 'translate-x-0')} />
          {([['map', 'Plot map', MapIcon], ['3d', '3D model', Box]] as const).map(([k, label, Icon]) => (
            <button
              key={k}
              role="tab"
              aria-selected={view === k}
              onClick={() => setView(k)}
              className={cx('relative z-[1] inline-flex h-9 w-[132px] items-center justify-center gap-2 rounded-xl text-[13px] font-semibold transition-colors max-lg:flex-1', view === k ? 'text-night-950' : 'text-mute hover:text-ink')}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>

        <div className="glass ml-auto flex items-center gap-1 rounded-2xl p-1.5">
          <Button size="sm" variant="ghost" icon={<CircleHelp size={14} />} onClick={() => setWelcome(true)}>How it works</Button>
          <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={reset}>Start over</Button>
          <Button size="sm" variant="solid" icon={copied ? <Check size={14} strokeWidth={3} /> : <Share2 size={14} />} onClick={share}>{copied ? 'Copied' : 'Share'}</Button>
        </div>
      </header>

        <div aria-live="polite" className="glass z-10 flex min-h-[50px] items-center justify-center rounded-2xl px-5 py-1.5 lg:absolute lg:left-1/2 lg:top-[70px] lg:-translate-x-1/2 max-lg:order-3">
          {hasAnswer ? (
            <div className="flex items-center divide-x divide-white/10">
              <div className="flex items-baseline gap-2.5 pr-5">
                <span className="text-[12px] text-mute">You can build up to</span>
                <strong className="font-display text-[34px] font-normal leading-none text-mint-400">{env!.maxFloors} floors</strong>
              </div>
              {[
                [`${fmt(env!.maxHeight, 0)} m`, 'tall'],
                [`${cap > 0 && isFinite(cap) ? fmt(cap) : '–'} m²`, 'floor area'],
                [`${fmt(env!.baseArea)} m²`, 'footprint'],
              ].map(([v, l]) => (
                <div key={l} className="flex flex-col px-4 leading-tight">
                  <b className="text-[15px] tabular-nums">{v}</b>
                  <span className="text-[11px] text-mute">{l}</span>
                </div>
              ))}
            </div>
          ) : (
            <span className="text-[13px] text-mute">{an.error ?? 'Click the street side of your plot on the map'}</span>
          )}
        </div>


      <Panel
        className="z-10 lg:absolute lg:bottom-3.5 lg:left-3.5 lg:top-[70px] lg:w-[292px] max-lg:order-4"
        area={an.area}
        error={an.error}
        mode={mode}
        onMode={(m) => {
          setMode(m)
          if (m === 'draw') setView('map')
        }}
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
        outsideData={outside}
        onRules={() => setRulesOpen(true)}
      />

      {is3d && <DesignDetail
        className="z-10 animate-slidein lg:absolute lg:right-3.5 lg:top-[70px] lg:max-h-[calc(100%-132px)] lg:w-[330px] max-lg:order-6"
        design={design}
        adjusted={!!design && (floorAdj[design.id] ?? 0) !== 0}
        onAdjust={(d) => design && setFloorAdj((a) => ({ ...a, [design.id]: (a[design.id] ?? 0) + d }))}
        onReset={() => design && setFloorAdj((a) => ({ ...a, [design.id]: 0 }))}
      />}

      {is3d && <div className="glass z-10 flex items-center gap-1.5 rounded-2xl p-1.5 lg:absolute lg:bottom-3.5 lg:right-3.5 max-lg:order-3 max-lg:flex-wrap">
        <button aria-pressed={showEnv} className={toolBtn(showEnv)} onClick={() => setShowEnv(!showEnv)}><Layers size={13} />Allowed space</button>
        <button aria-pressed={showSurr} className={toolBtn(showSurr)} onClick={() => setShowSurr(!showSurr)}><LayoutGrid size={13} />Neighbours</button>
        <button className={toolBtn(false)} onClick={() => setFocusKey((k) => k + 1)}><Crosshair size={13} />Re-centre</button>
      </div>}

      {is3d && <DesignDock className="z-10 lg:absolute lg:bottom-3.5 lg:left-[318px] lg:right-[356px] max-lg:order-5" designs={an.designs} selected={design?.id ?? ''} noDesignReason={an.noDesignReason} onSelect={setSelected} />}

      {rulesOpen && <RulesDrawer rules={rules} toggles={toggles} onToggle={(k) => setToggles((t) => ({ ...t, [k]: !t[k] }))} onClose={() => setRulesOpen(false)} />}

      {welcome && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-night-950/65 p-4 backdrop-blur-sm animate-fadein" onClick={closeWelcome}>
          <div role="dialog" aria-label="How it works" onClick={(e) => e.stopPropagation()} className="glass w-[min(440px,100%)] animate-popin rounded-3xl bg-night-900/95 p-7">
            <h2 className="font-display text-[34px] font-normal leading-[1.05]">What can you build on this plot?</h2>
            <ol className="mt-5 flex flex-col gap-4">
              {[
                [Move, 'Shape your plot', 'Use the Plot map to drag the corners, or draw your own.'],
                [MousePointerClick, 'Click the street side', 'The side facing the road turns orange.'],
                [Building2, 'Choose condo or office', 'Switch to the 3D model to see what fits.'],
              ].map(([Icon, t, d]) => {
                const I = Icon as typeof Move
                return (
                  <li key={t as string} className="flex gap-3.5">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-mint-400/12 text-mint-400 ring-1 ring-mint-400/30"><I size={17} /></span>
                    <span className="leading-snug">
                      <b className="block text-[14px]">{t as string}</b>
                      <span className="text-[13px] text-mute">{d as string}</span>
                    </span>
                  </li>
                )
              })}
            </ol>
            <Button variant="solid" full className="mt-6 !h-11 !text-[14px]" onClick={closeWelcome}>Start exploring</Button>
            <p className="mt-4 text-[11px] leading-snug text-mute">
              Based on the Bangkok City Plan 2556 (zone ย.9) and building regulations 33 (2535) and 55 (2543).
              {site ? ` ${site.counts.measured} of ${site.counts.measured + site.counts.estimated} neighbouring buildings have a surveyed height; the rest are estimated.` : ''} Map © OpenStreetMap contributors. An early study, not legal or architectural advice.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
