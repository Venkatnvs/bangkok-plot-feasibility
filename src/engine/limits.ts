// What floor area and open space do to the allowed space, so every rule can be seen in 3D.
import type { MultiPolygon } from 'polygon-clipping'
import { difference, multiArea, type Pt } from './geometry'
import { erode } from './setbacks'
import { gfaCap, type Ctx } from './designs'
import { requiredOpenSpace, type Regime } from './rules'
import type { Slice } from './envelope'

/** Largest ground floor that still leaves the required open space. */
export function maxPlate(ctx: Ctx, regime: Regime): number {
  const cap = gfaCap(ctx, regime)
  let lo = 0
  let hi = ctx.A
  for (let i = 0; i < 30; i++) {
    const a = (lo + hi) / 2
    const need = requiredOpenSpace(ctx.type, regime, ctx.A, isFinite(cap) ? cap : 0, a, ctx.tg).required
    if (ctx.A - a >= need) lo = a
    else hi = a
  }
  return lo
}

/** Shrink a shape inwards until it is no bigger than `target`. */
function shrinkTo(geom: MultiPolygon, target: number): MultiPolygon {
  let lo = 0
  let hi = Math.sqrt(multiArea(geom))
  for (let i = 0; i < 14; i++) {
    const r = (lo + hi) / 2
    if (multiArea(erode(geom, r)) > target) lo = r
    else hi = r
  }
  return erode(geom, hi)
}

/** Floors cut back so none covers more ground than open space allows. */
export function fitSlices(slices: Slice[], limit: number): Slice[] {
  const done = new Map<MultiPolygon, MultiPolygon>()
  return slices.map((s) => {
    if (s.area <= limit + 0.5) return s
    let geom = done.get(s.geom)
    if (!geom) done.set(s.geom, (geom = shrinkTo(s.geom, limit)))
    return { ...s, geom, area: multiArea(geom) }
  })
}

/** How many floors, filled from the ground up, the floor area limit pays for. */
export function floorsWithinCap(slices: Slice[], cap: number): number {
  let sum = 0
  let n = 0
  for (const s of slices) {
    sum += s.area
    if (sum > cap + 0.5) break
    n++
  }
  return n
}

/** A strip around the edge of the plot as large as the ground that must stay open. */
export function openBand(ring: Pt[], area: number): MultiPolygon {
  if (ring.length < 3 || area < 1) return []
  const plot: MultiPolygon = [[[...ring, ring[0]]]]
  const total = multiArea(plot)
  const inner = shrinkTo(plot, Math.max(0, total - area))
  return inner.length ? difference(plot, inner) : plot
}
