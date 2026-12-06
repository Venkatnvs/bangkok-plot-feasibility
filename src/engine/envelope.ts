// Buildable envelope = setback footprint, then sliced per floor by the height rule (MR 55 Cl.44-46).
import type { MultiPolygon, Pair } from 'polygon-clipping'
import { applySetbacks } from './setbacks'
import { halfPlane, intersection, multiArea, isEmpty, ccw, type Pt } from './geometry'
import { roadSetbackFor, sideSetbackFor, ZONE, type Regime, type Toggles } from './rules'

export interface Frontage {
  edge: number
  width: number // public road right-of-way width in metres
}

export interface Slice {
  k: number // 1-based floor number
  zTop: number
  geom: MultiPolygon
  area: number
}

export interface Envelope {
  regime: Regime
  floorH: number
  setbacks: number[]
  /** footprint after setbacks only (no height rule) */
  base: MultiPolygon
  baseArea: number
  /** per-floor allowed footprint after the height rule */
  slices: Slice[]
  maxFloors: number
  maxHeight: number
  governing: Frontage | null
}

/** Inward unit normal and start point for edge i of a CCW ring. */
export function edgeFrame(ring: Pt[], i: number): { a: Pt; n: Pt; d: Pt; len: number } {
  const a = ring[i]
  const b = ring[(i + 1) % ring.length]
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = Math.hypot(dx, dy) || 1
  const d: Pt = [dx / len, dy / len]
  return { a, n: [-d[1], d[0]], d, len }
}

export function setbacksFor(ring: Pt[], frontage: Frontage[], regime: Regime, tg: Toggles): number[] {
  const n = ring.length
  const s = new Array(n).fill(0)
  const road = new Map<number, number>()
  for (const f of frontage) if (f.edge >= 0 && f.edge < n) road.set(f.edge, f.width)
  for (let i = 0; i < n; i++) {
    if (road.has(i)) s[i] = tg.roadSetback ? roadSetbackFor(regime, road.get(i)!) : 0
    else s[i] = tg.sideSetback ? sideSetbackFor(regime) : 0
  }
  return s
}

/** Cl.46: where two roads of different width front the plot, the wider road governs the height rule. */
export function governingRoad(frontage: Frontage[]): Frontage | null {
  if (frontage.length === 0) return null
  return frontage.reduce((best, f) => (f.width > best.width ? f : best))
}

const HIGH_CAP = 90

export function computeEnvelope(
  plot: Pt[],
  frontage: Frontage[],
  floorH: number,
  regime: Regime,
  tg: Toggles,
): Envelope {
  const ring = ccw(plot as Pair[]) as Pt[]
  const setbacks = setbacksFor(ring, frontage, regime, tg)
  const base = applySetbacks(ring, setbacks)
  const baseArea = multiArea(base)
  const gov = governingRoad(frontage)

  const kLimit =
    regime === 'low'
      ? Math.max(0, Math.floor((ZONE.highRiseHeight - 1e-6) / floorH))
      : tg.height && gov
        ? HIGH_CAP
        : 60

  const slices: Slice[] = []
  if (baseArea > 0.5) {
    const fr = gov ? edgeFrame(ring, gov.edge) : null
    for (let k = 1; k <= kLimit; k++) {
      const zTop = k * floorH
      let g: MultiPolygon = base
      if (tg.height && fr && gov) {
        const t = zTop / 2 - gov.width
        if (t > -200) g = intersection(base, halfPlane(fr.a, fr.n, t))
      }
      if (isEmpty(g, 1)) break
      slices.push({ k, zTop, geom: g, area: multiArea(g) })
    }
  }
  return {
    regime,
    floorH,
    setbacks,
    base,
    baseArea,
    slices,
    maxFloors: slices.length,
    maxHeight: slices.length * floorH,
    governing: gov,
  }
}
