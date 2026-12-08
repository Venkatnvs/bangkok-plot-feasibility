import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { MapView } from './components/MapView'
import { Scene3DView } from './components/Scene3DView'
import { Box, Building2, Check, Crosshair, Layers, LayoutGrid, Map as MapIcon, Move, RotateCcw, Share2, CircleHelp } from 'lucide-react'
import { Button, cx } from './components/ui'
import { Guide, type GuideMessage } from './components/Guide'
import { Panel, RulesDrawer } from './components/Panel'
import { DesignDock, DesignDetail } from './components/Designs'
import { analyze, buildRules } from './engine/analyze'
import { ALL_ON, TYPES, ZONE, type BuildingType, type Toggles } from './engine/rules'
import type { Frontage } from './engine/envelope'
import { centroid, type Pt } from './engine/geometry'
import { fmt, gfaCap } from './engine/designs'
import { fitSlices, floorsWithinCap, maxPlate, openBand } from './engine/limits'
import { loadSite, roadForEdge, roadThroughPlot, insideBbox, type Site } from './lib/site'
import { toLonLat } from './lib/proj'
import { DEFAULT_PLOT, DEFAULT_ROAD_WIDTH, insertVertex, orientCCW, removeVertex } from './lib/plotops'
import { decode, encode } from './lib/urlstate'

const clampW = (w: number) => Math.min(40, Math.max(6, Math.round(w * 2) / 2))

const readPref = () => {
  try {
    return localStorage.getItem('guide')
  } catch {
    return null
  }
}
const writePref = (v: 'seen') => {
  try {
    localStorage.setItem('guide', v)
  } catch {
    /* ignore */
  }
}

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
  // ---- the guide: greets first-time visitors, then explains whatever is on screen
  const [guideOpen, setGuideOpen] = useState(() => readPref() === null)
  const [intro, setIntro] = useState(() => readPref() === null)
  const [tour, setTour] = useState<number | null>(null)
  const [draftCount, setDraftCount] = useState(0)
  const [finishKey, setFinishKey] = useState(0)
  const drawn = useRef<Pt[] | null>(null)
  const closeGuide = () => {
    setGuideOpen(false)
    setIntro(false)
    setTour(null)
    writePref('seen')
  }
  const openGuide = () => {
    setGuideOpen(true)
    writePref('seen')
  }
  const startTour = () => {
    openGuide()
    setIntro(false)
    setView('3d')
    setTour(0)
    setFocusKey((k) => k + 1)
  }
  const startDraw = () => {
    openGuide()
    setIntro(false)
    setTour(null)
    setView('map')
    setMode('draw')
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

  useEffect(() => {
    if (!drawn.current || dPlot !== drawn.current) return
    drawn.current = null
    // a shape over a street or with crossed sides stays on the map so it can be fixed
    if (an.valid && !(site && roadThroughPlot(site, dPlot))) startTour()
    else openGuide()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dPlot, an])

  const crossing = useMemo(() => (site && an.valid ? roadThroughPlot(site, dPlot) : null), [site, an, dPlot])
  const crossingName = crossing ? crossing.name || 'A street' : ''

  // floor area and open space also shape what is drawn
  const limits = useMemo(() => {
    if (!an.ctx || !env) return { slices: null, solid: 0, open: [] }
    const plate = maxPlate(an.ctx, env.regime)
    const slices = fitSlices(env.slices, plate)
    return { slices, solid: floorsWithinCap(slices, gfaCap(an.ctx, env.regime)), open: openBand(an.ctx.ring, an.ctx.A - plate) }
  }, [an, env])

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
      drawn.current = o.plot
      setPlot(o.plot)
      setFrontage([{ edge: best, width: suggestWidth(o.plot, best) }])
      setMode('edit')
      resetAdj()
      setFocusKey((k) => k + 1)
    },
    [site, suggestWidth],
  )
  const reset = () => {
    setTour(null)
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

  const touring = guideOpen && tour !== null && is3d && an.valid
  const road = frontage.length ? Math.max(...frontage.map((f) => f.width)) : 0
  const passed = design ? design.checks.filter((c) => !c.off && c.pass).length : 0
  const total = design ? design.checks.filter((c) => !c.off).length : 0
  const TOUR: GuideMessage[] = [
    design
      ? { title: 'Your quick answer', text: crossing ? 'A street runs through this shape, so these numbers are not usable. Draw only your own land.' : `You could build this: ${design.floors} floors and ${fmt(design.gfa)} m² of floor space. Now let me show you why.` }
      : { title: 'Your quick answer', text: 'No building fits yet. Let me show you why.' },
    { title: 'This is your land', text: `${fmt(an.area)} m², shown among the real buildings around it. The orange side faces a ${fmt(road, 1)} m road.` },
    hasAnswer
      ? { title: 'The teal shape is your limit', text: `Build inside it, never outside, up to ${env!.maxFloors} floors. The solid part is how much floor area you actually get.` }
      : { title: 'Nothing fits yet', text: an.error ?? 'Mark the street side, or try a bigger plot.' },
    { title: 'Why it has that shape', text: 'The rules keep gaps from your edges, the green ground stays open, and a wider road lets you go higher.' },
    design
      ? { title: `It follows the rules`, text: `This is the ${design.name.split(' · ')[0].toLowerCase()} design. It passes ${passed} of ${total} checks; the full list shows when you finish.` }
      : { title: 'No design fits', text: an.noDesignReason ?? 'Try a bigger plot or a wider road.' },
    { title: 'Your turn', text: 'Pick another design below, switch condo or office, or draw a different plot.' },
  ]

  let guide: GuideMessage
  if (intro) {
    guide = { title: 'Hi, I am Bo!', text: 'I will show you what you can build on a plot in Thonglor, Bangkok.', actions: [{ label: 'Draw my plot', onClick: startDraw }, { label: 'Show me', onClick: startTour, primary: true }] }
  } else if (!is3d && mode === 'draw') {
    guide =
      draftCount < 3
        ? { title: 'Draw your land', text: 'Click on the map at each corner, one by one.' }
        : { title: 'Looking good', quiet: true, text: 'Add more corners, or finish the shape.', actions: [{ label: 'Finish', onClick: () => setFinishKey((k) => k + 1), primary: true }] }
  } else if (!an.valid) {
    guide = { title: 'That shape will not work', text: an.error ?? 'Make sure the sides do not cross.', actions: [{ label: 'Draw again', onClick: startDraw, primary: true }] }
  } else if (crossing && tour === null) {
    guide = { title: 'That is on a road!', text: `${crossingName} runs through your shape. You cannot build on a street, so draw only your land.`, actions: [{ label: 'Draw again', onClick: startDraw, primary: true }] }
  } else if (frontage.length === 0) {
    guide = { title: 'Where is the road?', text: 'On the plot map, click the side that faces the street.', actions: is3d ? [{ label: 'Open map', onClick: () => setView('map'), primary: true }] : undefined }
  } else if (!is3d) {
    guide = { title: 'Check your plot', text: 'The orange side is the street. Click another side to change it, or drag the dots.', actions: [{ label: 'Show it in 3D', onClick: startTour, primary: true }] }
  } else if (tour !== null) {
    const last = tour === TOUR.length - 1
    guide = {
      ...TOUR[tour],
      step: [tour, TOUR.length],
      actions: [
        ...(tour > 0 ? [{ label: 'Back', onClick: () => setTour(tour - 1) }] : []),
        { label: last ? 'Done' : 'Next', onClick: () => (last ? closeGuide() : setTour(tour + 1)), primary: true },
      ],
    }
  } else {
    guide = { title: 'Need a walkthrough?', text: 'I can explain this building in a few short steps.', actions: [{ label: 'Start', onClick: startTour, primary: true }] }
  }

  const stage = 'absolute inset-0 transition-opacity duration-300 bg-night-800'
  const show = (on: boolean) => (on ? 'opacity-100' : 'pointer-events-none opacity-0')
  const toolBtn = (on: boolean) =>
    cx(
      'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold transition',
      on ? 'border-mint-400/50 bg-mint-400/12 text-mint-400' : 'border-white/10 bg-white/4 text-mute hover:text-ink',
    )

  return (
    <div className={cx('relative h-full overflow-hidden max-lg:flex max-lg:h-auto max-lg:min-h-full max-lg:flex-col max-lg:gap-2 max-lg:overflow-visible max-lg:p-2 max-lg:pb-24', stale && '[&_.scene-host]:opacity-95')}>
      <div className="absolute inset-0 z-[1] overflow-hidden max-lg:relative max-lg:inset-auto max-lg:order-3 max-lg:h-[48vh] max-lg:shrink-0 max-lg:rounded-2xl">
        <div className={cx(stage, show(is3d))}>
          <Scene3DView
            site={site}
            plot={plot}
            valid={an.valid}
            roadEdges={roadEdges}
            envelope={limits.slices}
            solidFloors={limits.solid}
            openGround={limits.open}
            envFloorH={TYPES[dType].floorH}
            showEnvelope={touring ? tour >= 2 : showEnv}
            design={touring && tour >= 1 && tour <= 3 ? null : designView}
            showSurroundings={showSurr}
            focusKey={focusKey}
            center={center}
            radius={Math.min(100, Math.max((env?.maxHeight ?? 0) * 0.75, Math.sqrt(an.area || 0) * 1.6))}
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
            finishKey={finishKey}
            onDraftCount={setDraftCount}
          />
          {!guideOpen && !an.valid && an.error && <div className="pointer-events-none absolute inset-x-2.5 bottom-3 z-[6] rounded-xl bg-red-900/90 px-3 py-2 text-[12.5px]">{an.error}</div>}
        </div>
      </div>

      <header className="z-10 flex flex-wrap items-center gap-3 max-lg:gap-2 lg:absolute lg:inset-x-3.5 lg:top-3.5 max-lg:order-1">
        <div className="glass flex items-center gap-2.5 rounded-2xl py-1.5 pl-1.5 pr-4 max-sm:min-w-0 max-sm:flex-1 max-sm:gap-2 max-sm:pr-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-mint-300 to-mint-600 text-night-950 shadow-glow"><Building2 size={19} strokeWidth={2.2} /></span>
          <div className="leading-none">
            <h1 className="font-display text-[22px] font-normal max-sm:text-[17px]">What can I build here?</h1>
            <p className="mt-1 text-[11.5px] text-mute max-sm:text-[10.5px]">Thonglor, Bangkok · <span className="font-semibold text-mint-400" title={ZONE.label}>Zone ย.9</span></p>
          </div>
        </div>

        <div role="tablist" aria-label="View" className="glass relative flex items-center rounded-2xl p-1 lg:absolute lg:left-1/2 lg:-translate-x-1/2 max-lg:order-last max-lg:basis-full">
          <span aria-hidden className={cx('absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-xl bg-mint-400 shadow-glow transition-transform duration-300 ease-out', is3d ? 'translate-x-[calc(100%+0px)]' : 'translate-x-0')} />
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

        <div className="glass ml-auto flex items-center gap-1 rounded-2xl p-1.5 max-sm:gap-0 max-sm:p-1">
          <Button size="sm" variant="ghost" icon={<CircleHelp size={14} />} onClick={() => { setTour(null); setIntro(true); openGuide() }} aria-label="How it works"><span className="max-sm:hidden">How it works</span></Button>
          <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={reset} aria-label="Start over"><span className="max-sm:hidden">Start over</span></Button>
          <Button size="sm" variant="solid" icon={copied ? <Check size={14} strokeWidth={3} /> : <Share2 size={14} />} onClick={share} aria-label="Share"><span className="max-sm:hidden">{copied ? 'Copied' : 'Share'}</span></Button>
        </div>
      </header>

        <div aria-live="polite" className="glass z-10 flex min-h-[50px] items-center justify-center rounded-2xl px-5 py-1.5 lg:absolute lg:left-1/2 lg:top-[70px] lg:-translate-x-1/2 max-lg:order-2 max-lg:px-2">
          {crossing ? (
            <span className="text-[13px] font-semibold text-warn">{crossingName} runs through your plot. Draw only your own land.</span>
          ) : hasAnswer ? (
            <div className="flex items-center divide-x divide-white/10 max-sm:w-full max-sm:flex-wrap max-sm:justify-center max-sm:divide-x-0">
              <div className="flex items-baseline gap-2.5 pr-5 max-sm:w-full max-sm:justify-center max-sm:pr-0">
                <span className="text-[12px] text-mute">Tallest allowed</span>
                <strong className="font-display text-[34px] font-normal leading-none text-mint-400">{env!.maxFloors} floors</strong>
              </div>
              {[
                [`${fmt(env!.maxHeight, 0)} m`, 'tall'],
                [`${cap > 0 && isFinite(cap) ? fmt(cap) : '–'} m²`, 'max floor area'],
                [`${fmt(limits.slices?.[0]?.area ?? env!.baseArea)} m²`, 'max footprint'],
              ].map(([v, l]) => (
                <div key={l} className="flex flex-col px-4 leading-tight max-sm:flex-1 max-sm:items-center max-sm:whitespace-nowrap max-sm:px-1">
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
        className="z-10 lg:absolute lg:bottom-3.5 lg:left-3.5 lg:top-[70px] lg:w-[292px] max-lg:order-7"
        area={an.area}
        error={an.error}
        mode={mode}
        onMode={(m) => {
          setMode(m)
          if (m === 'draw') {
            setView('map')
            setTour(null)
            setIntro(false)
            openGuide()
          }
        }}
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

      {is3d && !guideOpen && <DesignDetail
        className="z-10 animate-slidein lg:absolute lg:right-3.5 lg:top-[70px] lg:max-h-[calc(100%-204px)] lg:w-[330px] max-lg:order-6"
        design={design}
        adjusted={!!design && (floorAdj[design.id] ?? 0) !== 0}
        onAdjust={(d) => design && setFloorAdj((a) => ({ ...a, [design.id]: (a[design.id] ?? 0) + d }))}
        onReset={() => design && setFloorAdj((a) => ({ ...a, [design.id]: 0 }))}
      />}

      {is3d && <div className="glass z-10 flex items-center gap-1.5 rounded-2xl p-1.5 lg:absolute lg:bottom-3.5 lg:right-3.5 max-lg:order-4 max-lg:justify-center">
        <button aria-pressed={showEnv} className={toolBtn(showEnv)} onClick={() => setShowEnv(!showEnv)}><Layers size={13} />Allowed space</button>
        <button aria-pressed={showSurr} className={toolBtn(showSurr)} onClick={() => setShowSurr(!showSurr)}><LayoutGrid size={13} />Neighbours</button>
        <button className={toolBtn(false)} onClick={() => setFocusKey((k) => k + 1)}><Crosshair size={13} />Re-centre</button>
      </div>}

      {is3d && showEnv && hasAnswer && !crossing && (
        <div className="glass z-10 flex items-center gap-3 rounded-full px-3 py-1 text-[11px] text-mute lg:absolute lg:left-1/2 lg:top-[126px] lg:-translate-x-1/2 lg:whitespace-nowrap max-lg:order-4 max-lg:flex-wrap max-lg:justify-center max-lg:rounded-2xl">
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-mint-600" />Solid: floor area you may build</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm border border-mint-600/70 bg-mint-600/20" />Faint: where it may go</span>
          {limits.open.length > 0 && <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-green-400" />Ground to keep open (you choose where)</span>}
        </div>
      )}

      {is3d && <DesignDock className="z-10 lg:absolute lg:bottom-3.5 lg:left-[318px] lg:right-[356px] max-lg:order-5 max-lg:min-w-0" designs={an.designs} selected={design?.id ?? ''} noDesignReason={an.noDesignReason} onSelect={setSelected} />}

      {rulesOpen && <RulesDrawer note={site ? `${site.counts.measured} of ${site.counts.measured + site.counts.estimated} neighbouring buildings have a surveyed height; the rest are estimated.` : ''} rules={rules} toggles={toggles} onToggle={(k) => setToggles((t) => ({ ...t, [k]: !t[k] }))} onClose={() => setRulesOpen(false)} />}

      <Guide
        className={cx('fixed right-3 z-30 max-lg:bottom-2 max-lg:right-2 lg:right-3.5', is3d ? 'lg:bottom-[76px]' : 'lg:bottom-[118px]')}
        open={guideOpen}
        message={guide}
        onAuto={tour !== null && is3d && !intro && an.valid && tour < TOUR.length - 1 ? () => setTour(tour + 1) : undefined}
        onOpen={openGuide}
        onClose={closeGuide}
      />
    </div>
  )
}
