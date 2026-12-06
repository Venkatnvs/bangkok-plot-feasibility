// One entry point: plot + road + type + toggles -> rules, envelope, designs, checklists.
import type { Pair } from 'polygon-clipping'
import { ccw, ringSignedArea, validatePlot, pointInRing, distPointSegment, type Pt } from './geometry'
import { computeEnvelope, type Envelope, type Frontage } from './envelope'
import { accessOf, generateDesigns, evaluate, fmt, gfaCap, type Access, type Ctx, type Design } from './designs'
import {
  ZONE,
  SRC,
  TYPES,
  roadSetbackFor,
  sideSetbackFor,
  requiredOpenSpace,
  type BuildingType,
  type Toggles,
} from './rules'

export interface Station {
  x: number
  y: number
  n: string
}

export interface AnalysisInput {
  plot: Pt[] // local metres, any winding
  frontage: Frontage[]
  type: BuildingType
  toggles: Toggles
  stations: Station[]
  /** per-design manual floor adjustments (stepper in the UI) */
  floorAdj: Record<string, number>
}

export interface Analysis {
  valid: boolean
  error?: string
  ring: Pt[]
  area: number
  edgeLen: number[]
  low: Envelope | null
  high: Envelope | null
  ctx: Ctx | null
  designs: Design[]
  stationDist: number
  nearestStation?: string
  noDesignReason?: string
}

function stationInfo(ring: Pt[], stations: Station[]): { dist: number; name?: string } {
  let best = Infinity
  let name: string | undefined
  for (const s of stations) {
    let d: number
    if (pointInRing([s.x, s.y], ring as Pair[])) d = 0
    else {
      d = Infinity
      for (let i = 0; i < ring.length; i++) d = Math.min(d, distPointSegment([s.x, s.y], ring[i], ring[(i + 1) % ring.length]))
    }
    if (d < best) {
      best = d
      name = s.n
    }
  }
  return { dist: best, name }
}

export function analyze(input: AnalysisInput): Analysis {
  const empty: Analysis = {
    valid: false,
    ring: [],
    area: 0,
    edgeLen: [],
    low: null,
    high: null,
    ctx: null,
    designs: [],
    stationDist: Infinity,
  }
  if (input.plot.length < 3) return { ...empty, error: 'Draw a plot with at least 3 corners.' }
  const v = validatePlot(input.plot as Pair[])
  if (!v.ok) return { ...empty, ring: input.plot, error: v.reason }

  const ring = ccw(input.plot as Pair[]) as Pt[]
  const A = Math.abs(ringSignedArea(ring))
  const edgeLen = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]
    return Math.hypot(q[0] - p[0], q[1] - p[1])
  })
  // Plot is stored CCW by the app, but if a caller passes CW we must remap frontage edge indices.
  const flipped = ringSignedArea(input.plot as Pair[]) < 0
  const n = ring.length
  const frontage = input.frontage
    .map((f) => ({ ...f, edge: flipped ? n - 2 - f.edge < 0 ? n - 1 : n - 2 - f.edge : f.edge }))
    .filter((f) => f.edge >= 0 && f.edge < n)

  const type = TYPES[input.type]
  const low = computeEnvelope(ring, frontage, type.floorH, 'low', input.toggles)
  const high = computeEnvelope(ring, frontage, type.floorH, 'high', input.toggles)
  const st = stationInfo(ring, input.stations)
  const ctx: Ctx = {
    A,
    ring,
    frontage,
    edgeLen,
    type,
    tg: input.toggles,
    low,
    high,
    access: accessOf(ring, frontage, edgeLen),
    stationNear: st.dist <= ZONE.stationRadius,
    stationDist: st.dist,
  }

  let designs = generateDesigns(ctx)
  designs = designs.map((d) => {
    const adj = input.floorAdj[d.id] ?? 0
    if (!adj) return d
    const floors = Math.max(1, d.floors + adj)
    return evaluate(ctx, { id: d.id, name: d.name, blurb: d.blurb, color: d.color }, d.footprint, floors)
  })

  let noDesignReason: string | undefined
  if (designs.length === 0) {
    if (frontage.length === 0 && input.toggles.height) noDesignReason = 'Click a plot edge on the map to mark it as the road frontage.'
    else if (low.baseArea < 100) noDesignReason = `After setbacks only ${fmt(low.baseArea)} m² is left, too small for a building. Try a bigger or wider plot.`
    else if (!ctx.access.okStandard && high.baseArea > 0) noDesignReason = 'No compliant low-rise massing fits with the open-space and setback rules.'
    else noDesignReason = 'No compliant design fits this plot with the current rules.'
  }

  return {
    valid: true,
    ring,
    area: A,
    edgeLen,
    low,
    high,
    ctx,
    designs,
    stationDist: st.dist,
    nearestStation: st.name,
    noDesignReason,
  }
}

// ---------------------------------------------------------------------------------------------
// Rules table for the side panel

export interface RuleRow {
  id: string
  title: string
  value: string
  detail: string
  source: string
  toggle?: keyof Toggles
  status?: 'ok' | 'warn' | 'info'
}

export function buildRules(an: Analysis, tg: Toggles, design?: Design): RuleRow[] {
  const ctx = an.ctx
  if (!an.valid || !ctx) return []
  const { A, type } = ctx
  const rows: RuleRow[] = []

  rows.push({
    id: 'far',
    title: 'Floor area ratio (FAR)',
    value: `≤ ${ZONE.far} : 1  →  ≤ ${fmt(ZONE.far * A)} m²`,
    detail: `Total floor area ÷ land area (${fmt(A, 1)} m²). A high-rise is also capped at ${ZONE.hrFarCap}:1.`,
    source: SRC.zoneFar,
    toggle: 'far',
  })

  const gfaForOs = design ? design.gfa : Math.min(ZONE.far * A, 1e9)
  const larg = design ? design.floorAreas[0] ?? 0 : 0
  const regime = design ? design.regime : 'high'
  const os = requiredOpenSpace(type, regime, A, gfaForOs, larg, { ...tg, openSpace: true })
  rows.push({
    id: 'open',
    title: 'Open space',
    value: `≥ ${fmt(os.required)} m²  (${fmt((os.required / A) * 100, 1)}% of land)`,
    detail: `Largest of: 4.5% of floor area = ${fmt(os.zone)} m² · ${Math.round(type.osLandHigh * 100)}% of land (high-rise) = ${fmt(os.land)} m² · ${Math.round(type.osLargestFloor * 100)}% of largest floor = ${fmt(os.floor)} m². At least half must be planted. ${design ? `Shown for “${design.name}”.` : ''}`,
    source: `${SRC.zoneOsr}; ${SRC.hrOpen}; ${SRC.openLow}`,
    toggle: 'openSpace',
  })

  const roads = ctx.frontage
  const roadTxt = roads.length
    ? roads
        .map((f) => `${fmt(f.width, 1)} m road: ${fmt(roadSetbackFor('low', f.width), 1)} m (low-rise) · ${fmt(roadSetbackFor('high', f.width), 1)} m (high-rise)`)
        .join('  |  ')
    : 'Choose a road edge'
  rows.push({
    id: 'road',
    title: 'Setback from the road',
    value: roadTxt,
    detail:
      'Roads under 10 m: 6 m from the road centre line. 10–20 m: one-tenth of the road width. Over 20 m: 2 m. High-rise: at least 6 m.',
    source: `${SRC.roadSetback}; ${SRC.hrSetback}`,
    toggle: 'roadSetback',
    status: roads.length ? undefined : 'warn',
  })

  rows.push({
    id: 'side',
    title: 'Setback from side and rear boundaries',
    value: `${sideSetbackFor('low')} m (low-rise) · ${sideSetbackFor('high')} m (high-rise)`,
    detail: 'Walls with windows 9–23 m tall stay 3 m from the boundary. A high-rise stays 6 m clear above and below ground.',
    source: `${SRC.side}; ${SRC.hrSetback}`,
    toggle: 'sideSetback',
  })

  const g = ctx.high.governing
  rows.push({
    id: 'height',
    title: 'Height limit',
    value: g ? `≤ 2 × distance to the far side of the ${fmt(g.width, 1)} m road` : 'Needs a road edge',
    detail: g
      ? `At the road edge: ${fmt(2 * g.width, 1)} m. Every metre further from the road allows 2 m more height, so the top of the envelope slopes. Where two roads front the plot the wider one governs.`
      : 'The limit is measured from the opposite side of the road, so mark which edge faces it.',
    source: `${SRC.height}; ${SRC.heightTwo}`,
    toggle: 'height',
    status: g ? undefined : 'warn',
  })

  const acc = ctx.access
  rows.push({
    id: 'access',
    title: 'High-rise site access',
    value: acc.okStandard
      ? `OK: ${fmt(acc.frontageLen, 1)} m edge on a ${fmt(acc.roadWidth, 1)} m road`
      : 'Not met: no 12 m edge on a road of 10 m or more',
    detail: `A building of 23 m or more, or 10,000 m² or more, needs a plot edge of at least 12 m on a road of at least 10 m (18 m if over 30,000 m²). Without it only a low-rise (< 23 m, < 10,000 m²) is allowed.`,
    source: SRC.hrAccess,
    status: acc.okStandard ? 'ok' : 'warn',
  })

  if (!type.residential) {
    const ok = acc.roadWidth >= ZONE.officeRoadMin || ctx.stationNear
    rows.push({
      id: 'use',
      title: 'Office size limit',
      value: ok
        ? 'Large offices allowed here'
        : `Offices capped at ${fmt(ZONE.officeCapGfa)} m²`,
      detail: `Over 10,000 m² only on a road of 16 m or more, or within 500 m of a station platform. Road: ${fmt(acc.roadWidth, 1)} m. Nearest station: ${ctx.stationDist < 1e5 ? `${an.nearestStation ?? 'station'}, ${fmt(ctx.stationDist)} m` : 'none in the data'}.`,
      source: SRC.zoneUse,
      status: ok ? 'ok' : 'warn',
    })
  }

  rows.push({
    id: 'cap',
    title: 'Largest floor area allowed',
    value: `${fmt(gfaCap(ctx, 'high') === Infinity ? 0 : gfaCap(ctx, 'high'))} m² high-rise · ${fmt(gfaCap(ctx, 'low'))} m² low-rise`,
    detail: 'The smallest of the FAR limit, the high-rise ceiling and any use limit.',
    source: `${SRC.zoneFar}; ${SRC.hrFar}`,
    status: 'info',
  })

  return rows
}
