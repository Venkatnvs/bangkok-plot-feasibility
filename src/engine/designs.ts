// Concept designs: straight prisms generated inside the envelope, then checked independently.
import type { MultiPolygon } from 'polygon-clipping'
import { difference, multiArea, polygonArea, type Pt } from './geometry'
import { erode } from './setbacks'
import type { Envelope, Frontage } from './envelope'
import {
  ZONE,
  SRC,
  regimeOf,
  requiredOpenSpace,
  type OpenSpaceReq,
  type Regime,
  type Toggles,
  type TypeSpec,
} from './rules'

export interface Access {
  /** longest frontage edge on a road that is wide enough */
  frontageLen: number
  roadWidth: number
  okStandard: boolean // 12 m on a >= 10 m road
  okLarge: boolean // 12 m on a >= 18 m road (GFA over 30,000 m2)
}

export interface Ctx {
  A: number
  ring: Pt[]
  frontage: Frontage[]
  edgeLen: number[]
  type: TypeSpec
  tg: Toggles
  low: Envelope
  high: Envelope
  access: Access
  stationNear: boolean
  stationDist: number
}

export interface Check {
  id: string
  label: string
  requirement: string
  actual: string
  pass: boolean
  off?: boolean
  source: string
}

export interface Design {
  id: string
  name: string
  blurb: string
  color: string
  footprint: MultiPolygon
  floors: number
  floorH: number
  height: number
  floorAreas: number[]
  gfa: number
  far: number
  coverage: number
  regime: Regime
  open: OpenSpaceReq & { provided: number }
  checks: Check[]
  compliant: boolean
}

export const fmt = (n: number, d = 0) =>
  n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })

export function accessOf(ring: Pt[], frontage: Frontage[], edgeLen: number[]): Access {
  let frontageLen = 0
  let roadWidth = 0
  for (const f of frontage) {
    const len = edgeLen[f.edge] ?? 0
    if (f.width > roadWidth || (f.width === roadWidth && len > frontageLen)) {
      roadWidth = f.width
      frontageLen = len
    }
  }
  // the best single frontage edge for the test: longest edge on a qualifying road
  const best = (minRoad: number) =>
    frontage.some((f) => f.width >= minRoad && (edgeLen[f.edge] ?? 0) >= ZONE.accessFrontage)
  return { frontageLen, roadWidth, okStandard: best(ZONE.accessRoadMin), okLarge: best(ZONE.accessRoadLarge) }
}

/** Maximum GFA the rules allow for a regime (before the envelope's own limits). */
export function gfaCap(ctx: Ctx, regime: Regime): number {
  let cap = Infinity
  if (ctx.tg.far) cap = Math.min(cap, ZONE.far * ctx.A)
  if (regime === 'high') cap = Math.min(cap, ZONE.hrFarCap * ctx.A)
  if (regime === 'low') cap = Math.min(cap, ZONE.extraLargeGfa - 0.01)
  if (!ctx.type.residential && !(ctx.access.roadWidth >= ZONE.officeRoadMin || ctx.stationNear))
    cap = Math.min(cap, ZONE.officeCapGfa)
  if (regime === 'high' && !ctx.access.okLarge) cap = Math.min(cap, ZONE.accessLargeGfa)
  return cap
}

export function evaluate(
  ctx: Ctx,
  meta: { id: string; name: string; blurb: string; color: string },
  footprint: MultiPolygon,
  floors: number,
): Design {
  const { A, type, tg } = ctx
  const a = multiArea(footprint)
  const floorH = type.floorH
  const height = floors * floorH
  const floorAreas = Array.from({ length: floors }, () => a)
  const gfa = floorAreas.reduce((s, v) => s + v, 0)
  const far = gfa / A
  const regime = regimeOf(height, gfa)
  const env = regime === 'high' ? ctx.high : ctx.low
  const provided = Math.max(0, A - a)
  const req = requiredOpenSpace(type, regime, A, gfa, a, tg)
  const checks: Check[] = []
  const push = (c: Check) => checks.push(c)

  push({
    id: 'regime',
    label: 'Building class',
    requirement: 'High-rise if height ≥ 23 m or floor area ≥ 10,000 m²',
    actual: `${fmt(height, 1)} m, ${fmt(gfa)} m² → ${regime === 'high' ? 'high-rise rules' : 'low-rise rules'}`,
    pass: true,
    source: SRC.hr,
  })

  const farLimit = ZONE.far
  push({
    id: 'far',
    label: 'Floor area ratio (FAR)',
    requirement: `≤ ${farLimit}:1 → ≤ ${fmt(farLimit * A)} m²`,
    actual: `${fmt(far, 2)}:1 (${fmt(gfa)} m²)`,
    pass: !tg.far || far <= farLimit + 1e-6,
    off: !tg.far,
    source: SRC.zoneFar,
  })
  if (regime === 'high') {
    push({
      id: 'hrfar',
      label: 'High-rise FAR ceiling',
      requirement: `≤ ${ZONE.hrFarCap}:1`,
      actual: `${fmt(far, 2)}:1`,
      pass: far <= ZONE.hrFarCap + 1e-6,
      source: SRC.hrFar,
    })
  }

  const outside = env.base.length ? multiArea(difference(footprint, env.base)) : a
  const setbackOff = !tg.roadSetback && !tg.sideSetback
  push({
    id: 'setbacks',
    label: 'Setbacks respected',
    requirement:
      regime === 'high'
        ? '6 m clear of neighbours and roads, above and below ground'
        : 'Road setback by road width; 3 m from side/rear boundaries',
    actual: outside < 0.05 ? 'Every floor stays inside the setback line' : `${fmt(outside, 1)} m² of the footprint breaks a setback`,
    pass: outside < 0.05,
    off: setbackOff,
    source: regime === 'high' ? SRC.hrSetback : `${SRC.roadSetback}, ${SRC.side}`,
  })

  // Height rule: the top floor's footprint must sit inside the top floor's allowed slice
  let heightPass = true
  let heightActual = 'Within the sloped height limit'
  if (tg.height && ctx.frontage.length > 0) {
    if (floors > env.slices.length) {
      heightPass = false
      const lim = env.slices.length
      heightActual = `Floor ${lim + 1} (${fmt((lim + 1) * floorH, 1)} m) is above the limit anywhere on the plot`
    } else if (floors > 0) {
      const slice = env.slices[floors - 1].geom
      const over = multiArea(difference(footprint, slice))
      if (over > 0.05) {
        heightPass = false
        heightActual = `${fmt(over, 1)} m² of the top floor is too high for its distance from the road`
      }
    }
  } else if (tg.height && ctx.frontage.length === 0) {
    heightActual = 'No road edge chosen, so the height rule cannot be applied'
    heightPass = false
  }
  push({
    id: 'height',
    label: 'Height limit',
    requirement: 'Height ≤ 2 × distance to the opposite road boundary',
    actual: heightActual,
    pass: heightPass,
    off: !tg.height,
    source: `${SRC.height}; ${SRC.heightTwo}`,
  })

  push({
    id: 'open',
    label: 'Open space',
    requirement: `≥ ${fmt(req.required)} m² (${req.governing === 'zone' ? '4.5% of floor area' : req.governing === 'land' ? `${Math.round(type.osLandHigh * 100)}% of land` : `${Math.round(type.osLargestFloor * 100)}% of largest floor`})`,
    actual: `${fmt(provided)} m² (${fmt((provided / A) * 100, 1)}% of land)`,
    pass: !tg.openSpace || provided + 1e-6 >= req.required,
    off: !tg.openSpace,
    source: `${SRC.zoneOsr}; ${SRC.hrOpen}; ${SRC.openLow}`,
  })

  push({
    id: 'planted',
    label: 'Planted open space',
    requirement: '≥ 50% of open space permeable and planted',
    actual: `${fmt(provided * ZONE.permeableShare)} m² must be planted (assumed in this concept, not drawn)`,
    pass: true,
    source: SRC.zoneOsr,
  })

  if (regime === 'high') {
    const okAccess = gfa > ZONE.accessLargeGfa ? ctx.access.okLarge : ctx.access.okStandard
    const need = gfa > ZONE.accessLargeGfa ? ZONE.accessRoadLarge : ZONE.accessRoadMin
    push({
      id: 'access',
      label: 'Site access for fire engines',
      requirement: `A ≥ ${ZONE.accessFrontage} m plot edge on a road with ≥ ${need} m right-of-way`,
      actual: ctx.frontage.length
        ? `${fmt(ctx.access.frontageLen, 1)} m edge on a ${fmt(ctx.access.roadWidth, 1)} m road`
        : 'No road edge chosen',
      pass: okAccess,
      source: SRC.hrAccess,
    })
  }

  if (!type.residential) {
    const ok = gfa <= ZONE.officeCapGfa || ctx.access.roadWidth >= ZONE.officeRoadMin || ctx.stationNear
    push({
      id: 'use',
      label: 'Office size in this zone',
      requirement: `Over ${fmt(ZONE.officeCapGfa)} m² only on a road ≥ ${ZONE.officeRoadMin} m or within ${ZONE.stationRadius} m of a station`,
      actual: `${fmt(gfa)} m²; road ${fmt(ctx.access.roadWidth, 1)} m; station ${ctx.stationDist < 1e5 ? fmt(ctx.stationDist) + ' m away' : 'none nearby'}`,
      pass: ok,
      source: SRC.zoneUse,
    })
  }

  const sum = floorAreas.reduce((s, v) => s + v, 0)
  push({
    id: 'reconcile',
    label: 'Floor areas add up',
    requirement: 'Σ floor areas = total = FAR × land',
    actual: `${floors} × ${fmt(a, 1)} = ${fmt(sum, 1)} m²; ${fmt(far, 3)} × ${fmt(A, 1)} = ${fmt(far * A, 1)} m²`,
    pass: Math.abs(sum - gfa) < 0.01 && Math.abs(far * A - gfa) < 0.01,
    source: 'Arithmetic',
  })

  const compliant = checks.every((c) => c.pass || c.off)
  return {
    ...meta,
    footprint,
    floors,
    floorH,
    height,
    floorAreas,
    gfa,
    far,
    coverage: a / A,
    regime,
    open: { ...req, provided },
    checks,
    compliant,
  }
}

// ---------------------------------------------------------------------------------------------
// Generation

// the large steps let very big plots shrink their floor plates enough to meet the floor area caps
const R_GRID = [0, 1.5, 3, 4.5, 6, 8, 10, 13, 17, 22, 28, 35, 43, 52, 62, 75, 90, 110, 135, 165]

function cleanPieces(mp: MultiPolygon, minArea = 100): MultiPolygon {
  return mp.filter((p) => polygonArea(p) >= minArea)
}

interface Found {
  floors: number
  r: number
  footprint: MultiPolygon
  gfa: number
}

function search(
  ctx: Ctx,
  env: Envelope,
  o: { minFloors: number; maxFloors: number; maxGfa: number; maxCoverage: number },
): Found | null {
  let best: Found | null = null
  const top = Math.min(o.maxFloors, env.maxFloors)
  for (let N = top; N >= o.minFloors; N--) {
    const slice = env.slices[N - 1]
    if (best && N * slice.area <= best.gfa) continue
    for (const r of R_GRID) {
      const T = cleanPieces(erode(slice.geom, r))
      const a = multiArea(T)
      if (a < 100) break
      const gfa = N * a
      if (gfa > o.maxGfa + 1e-6) continue
      if (a / ctx.A > o.maxCoverage + 1e-9) continue
      const req = requiredOpenSpace(ctx.type, env.regime, ctx.A, gfa, a, ctx.tg)
      if (ctx.A - a < req.required - 1e-6) continue
      if (multiArea(erode(T, 2.9)) < 1) continue // plate at least ~6 m wide
      if (!best || gfa > best.gfa) best = { floors: N, r, footprint: T, gfa }
      break
    }
  }
  return best
}

const COLORS = { tower: '#0f9d8a', slender: '#7c5cd6', low: '#e2933c', compact: '#c4577a' }

export function generateDesigns(ctx: Ctx): Design[] {
  const out: Design[] = []
  const h = ctx.type.floorH
  const minHigh = Math.ceil(ZONE.highRiseHeight / h)
  // High-rise designs need the access conditions; without them only low-rise is legal.
  const canHigh = ctx.access.okStandard && ctx.high.maxFloors >= minHigh

  let tower: Found | null = null
  if (canHigh) {
    tower = search(ctx, ctx.high, {
      minFloors: minHigh,
      maxFloors: 90,
      maxGfa: gfaCap(ctx, 'high'),
      maxCoverage: 1,
    })
    if (tower) {
      out.push(
        evaluate(
          ctx,
          {
            id: 'tower',
            name: 'Tower · maximum yield',
            blurb: 'Tallest, largest floor area the rules allow.',
            color: COLORS.tower,
          },
          tower.footprint,
          tower.floors,
        ),
      )
      const cov = tower.footprint.length ? multiArea(tower.footprint) / ctx.A : 0.4
      const slender = search(ctx, ctx.high, {
        minFloors: minHigh,
        maxFloors: 90,
        maxGfa: gfaCap(ctx, 'high'),
        maxCoverage: Math.min(0.3, cov * 0.7),
      })
      if (slender && (slender.floors !== tower.floors || Math.abs(slender.gfa - tower.gfa) > 50)) {
        out.push(
          evaluate(
            ctx,
            {
              id: 'slender',
              name: 'Slender tower · more open space',
              blurb: 'Smaller floor plates, more garden at ground level.',
              color: COLORS.slender,
            },
            slender.footprint,
            slender.floors,
          ),
        )
      }
    }
  }

  const lowCap = gfaCap(ctx, 'low')
  const low = search(ctx, ctx.low, { minFloors: 2, maxFloors: 40, maxGfa: lowCap, maxCoverage: 1 })
  if (low) {
    out.push(
      evaluate(
        ctx,
        {
          id: 'lowrise',
          name: 'Low-rise block · under 23 m',
          blurb: 'Stays below the high-rise threshold: lighter setback rules.',
          color: COLORS.low,
        },
        low.footprint,
        low.floors,
      ),
    )
  }
  if (out.length < 2) {
    const compact = search(ctx, ctx.low, {
      minFloors: 2,
      maxFloors: 4,
      maxGfa: lowCap,
      maxCoverage: Math.min(0.5, low ? (multiArea(low.footprint) / ctx.A) * 0.8 : 0.5),
    })
    if (compact && (!low || compact.floors !== low.floors || Math.abs(compact.gfa - low.gfa) > 50)) {
      out.push(
        evaluate(
          ctx,
          {
            id: 'compact',
            name: 'Compact low-rise · courtyard feel',
            blurb: 'Fewer floors, smaller footprint, generous open space.',
            color: COLORS.compact,
          },
          compact.footprint,
          compact.floors,
        ),
      )
    }
  }
  // The owner should always have a choice: add shorter versions of what fits until there are two.
  const base = out[0]
  if (out.length === 1 && base) {
    for (const share of [0.6, 0.75, 0.5, 0.35]) {
      const floors = Math.max(1, Math.round(base.floors * share))
      if (floors === base.floors) continue
      const alt = evaluate(
        ctx,
        { id: 'shorter', name: 'Shorter option · lower build cost', blurb: 'Same floor plate with fewer floors.', color: COLORS.compact },
        base.footprint,
        floors,
      )
      if (alt.compliant) {
        out.push(alt)
        break
      }
    }
  }
  return out
}
