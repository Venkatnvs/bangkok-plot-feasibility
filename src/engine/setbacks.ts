// Per-edge setbacks for arbitrary simple polygons (convex or concave).
//
// Method: for each edge build a "strip" = the band between the edge and its inward offset line,
// mitred at convex corners (so a sharp or obtuse corner is trimmed exactly like a half-plane) and
// capped with a circular fan at reflex corners (so a re-entrant corner keeps true distance-to-boundary
// semantics). The buildable footprint is the plot minus the union of all strips.
// This never over-trims a concave plot the way intersecting half-planes does.
import type { Pair, MultiPolygon, Polygon } from 'polygon-clipping'
import polygonClipping from 'polygon-clipping'
import { ccw, normalise, EPS } from './geometry'

type V = [number, number]

interface EdgeInfo {
  a: V
  b: V
  d: V // unit direction
  n: V // inward unit normal (left of d for a CCW ring)
  len: number
}

function edgesOf(ring: V[]): EdgeInfo[] {
  const n = ring.length
  const out: EdgeInfo[] = []
  for (let i = 0; i < n; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % n]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy) || 1
    const d: V = [dx / len, dy / len]
    out.push({ a, b, d, n: [-d[1], d[0]], len })
  }
  return out
}

const cross = (u: V, v: V) => u[0] * v[1] - u[1] * v[0]

/** Intersection of offset line of the incoming edge and offset line of the outgoing edge at vertex v. */
function miter(v: V, ein: EdgeInfo, sin: number, eout: EdgeInfo, sout: number): V | null {
  // v + n_in*sin + t*d_in = v + n_out*sout + u*d_out
  const rx = eout.n[0] * sout - ein.n[0] * sin
  const ry = eout.n[1] * sout - ein.n[1] * sin
  const det = -cross(ein.d, eout.d)
  if (Math.abs(det) < 1e-9) return null
  const u = (ein.d[0] * ry - ein.d[1] * rx) / det
  return [v[0] + eout.n[0] * sout + u * eout.d[0], v[1] + eout.n[1] * sout + u * eout.d[1]]
}

function fan(v: V, nFrom: V, sFrom: number, nTo: V, sTo: number): Pair[] {
  const a0 = Math.atan2(nFrom[1], nFrom[0])
  let a1 = Math.atan2(nTo[1], nTo[0])
  let da = a1 - a0
  while (da > Math.PI) da -= 2 * Math.PI
  while (da < -Math.PI) da += 2 * Math.PI
  const steps = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 12)))
  const pts: Pair[] = [[v[0], v[1]]]
  for (let k = 0; k <= steps; k++) {
    const t = k / steps
    const ang = a0 + da * t
    const r = sFrom + (sTo - sFrom) * t
    pts.push([v[0] + Math.cos(ang) * r, v[1] + Math.sin(ang) * r])
  }
  a1 = 0
  return pts
}

/**
 * Strips to subtract for a region whose interior is on the LEFT of the ring direction
 * (CCW outer ring, CW hole ring). s[i] is the setback for edge i (edge i runs ring[i] -> ring[i+1]).
 */
export function setbackStrips(ring: V[], s: number[]): Pair[][] {
  const n = ring.length
  const E = edgesOf(ring)
  const shapes: Pair[][] = []
  for (let i = 0; i < n; i++) {
    const si = s[i] ?? 0
    const prev = (i - 1 + n) % n
    const next = (i + 1) % n
    const sp = s[prev] ?? 0
    const sn = s[next] ?? 0
    const e = E[i]
    if (si > EPS) {
      // end at A
      let mA: V = [e.a[0] + e.n[0] * si, e.a[1] + e.n[1] * si]
      const cA = cross(E[prev].d, e.d)
      if (cA > 1e-9) mA = miter(e.a, E[prev], sp, e, si) ?? mA
      // end at B
      let mB: V = [e.b[0] + e.n[0] * si, e.b[1] + e.n[1] * si]
      const cB = cross(e.d, E[next].d)
      if (cB > 1e-9) mB = miter(e.b, e, si, E[next], sn) ?? mB
      shapes.push([e.a, e.b, mB, mA])
    }
    // reflex vertex at A (between prev edge and this edge): add a round fan
    const cA = cross(E[prev].d, e.d)
    if (cA < -1e-9 && (sp > EPS || si > EPS)) shapes.push(fan(e.a, E[prev].n, sp, e.n, si))
  }
  return shapes
}

/** Plot (CCW ring) minus its per-edge setback strips. */
export function applySetbacks(plot: Pair[], s: number[]): MultiPolygon {
  const ring = ccw(plot) as V[]
  const base: Polygon = [ring]
  if (!s.some((v) => v > EPS)) return [base]
  const strips = setbackStrips(ring, s).map((p) => [p] as Polygon)
  if (strips.length === 0) return [base]
  try {
    return normalise(polygonClipping.difference(base, ...strips))
  } catch {
    // Extremely degenerate input (e.g. collinear overlaps): fall back to a tiny nudge.
    const nudged = strips.map((p) => [p[0].map(([x, y]) => [x + 1e-7, y - 1e-7] as Pair)] as Polygon)
    return normalise(polygonClipping.difference(base, ...nudged))
  }
}

/** Uniform inward erosion of any multipolygon (used to size towers inside the envelope). */
export function erode(mp: MultiPolygon, r: number): MultiPolygon {
  if (r <= EPS) return mp
  const out: Polygon[] = []
  for (const poly of mp) {
    const strips: Polygon[] = []
    for (const ring of poly) {
      const sArr = new Array(ring.length).fill(r)
      for (const sh of setbackStrips(ring as V[], sArr)) strips.push([sh])
    }
    try {
      const res = polygonClipping.difference(poly, ...strips)
      for (const p of normalise(res)) out.push(p)
    } catch {
      /* skip piece */
    }
  }
  return out
}
