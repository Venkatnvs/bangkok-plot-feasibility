// Planar geometry helpers. All coordinates are local metres (x east, y north).
import polygonClipping from 'polygon-clipping'
import type { Pair, Ring, MultiPolygon, Polygon } from 'polygon-clipping'

export type Pt = [number, number]
export type { Ring, Polygon, MultiPolygon }

export const EPS = 1e-9

/** Signed area of a ring (positive when counter-clockwise). */
export function ringSignedArea(r: ArrayLike<Pair>): number {
  let a = 0
  const n = r.length
  for (let i = 0; i < n; i++) {
    const p = r[i]
    const q = r[(i + 1) % n]
    a += p[0] * q[1] - q[0] * p[1]
  }
  return a / 2
}

/** Area of a polygon (outer ring minus holes). */
export function polygonArea(p: Polygon): number {
  let a = Math.abs(ringSignedArea(p[0]))
  for (let i = 1; i < p.length; i++) a -= Math.abs(ringSignedArea(p[i]))
  return a
}

export function multiArea(mp: MultiPolygon): number {
  let a = 0
  for (const p of mp) a += polygonArea(p)
  return a
}

/** Strip a closing duplicate vertex if present. */
export function openRing(r: Pair[]): Pair[] {
  const n = r.length
  if (n > 1 && r[0][0] === r[n - 1][0] && r[0][1] === r[n - 1][1]) return r.slice(0, n - 1)
  return r
}

/** Return the ring wound counter-clockwise (interior on the left). */
export function ccw(r: Pair[]): Pair[] {
  const o = openRing(r)
  return ringSignedArea(o) < 0 ? o.slice().reverse() : o
}

/** Normalise a multipolygon: outer rings CCW, holes CW, no closing duplicate. */
export function normalise(mp: MultiPolygon): MultiPolygon {
  return mp.map((poly) =>
    poly.map((ring, i) => {
      const o = openRing(ring)
      const s = ringSignedArea(o)
      if (i === 0) return s < 0 ? o.slice().reverse() : o
      return s > 0 ? o.slice().reverse() : o
    }),
  )
}

export function centroid(r: Pair[]): Pt {
  let a = 0
  let cx = 0
  let cy = 0
  const n = r.length
  for (let i = 0; i < n; i++) {
    const p = r[i]
    const q = r[(i + 1) % n]
    const f = p[0] * q[1] - q[0] * p[1]
    a += f
    cx += (p[0] + q[0]) * f
    cy += (p[1] + q[1]) * f
  }
  if (Math.abs(a) < EPS) {
    let sx = 0
    let sy = 0
    for (const p of r) {
      sx += p[0]
      sy += p[1]
    }
    return [sx / n, sy / n]
  }
  return [cx / (3 * a), cy / (3 * a)]
}

export function pointInRing(pt: Pt, ring: Pair[]): boolean {
  let inside = false
  const n = ring.length
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function orient(a: Pair, b: Pair, c: Pair): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function segmentsCross(a: Pair, b: Pair, c: Pair, d: Pair): boolean {
  const o1 = orient(a, b, c)
  const o2 = orient(a, b, d)
  const o3 = orient(c, d, a)
  const o4 = orient(c, d, b)
  return o1 * o2 < 0 && o3 * o4 < 0
}

export interface Validity {
  ok: boolean
  reason?: string
}

/** A plot must be a simple polygon: >= 3 vertices, no self-intersection, no duplicate points. */
export function validatePlot(ring: Pair[], minArea = 20): Validity {
  const n = ring.length
  if (n < 3) return { ok: false, reason: 'A plot needs at least 3 corners.' }
  for (let i = 0; i < n; i++) {
    const p = ring[i]
    const q = ring[(i + 1) % n]
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05) return { ok: false, reason: 'Two corners are on top of each other.' }
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue
      if (segmentsCross(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) {
        return { ok: false, reason: 'The outline crosses itself. Drag a corner so edges do not cross.' }
      }
    }
  }
  if (Math.abs(ringSignedArea(ring)) < minArea) return { ok: false, reason: 'The plot is too small to build on (under 20 m²).' }
  return { ok: true }
}

/** Polygon covering the half-plane {p : (p - a) . n >= t}, bounded by a very large box. */
export function halfPlane(a: Pt, n: Pt, t: number, big = 20000): Polygon {
  const bx = a[0] + n[0] * t
  const by = a[1] + n[1] * t
  const ux = -n[1]
  const uy = n[0]
  return [
    [
      [bx - ux * big, by - uy * big],
      [bx + ux * big, by + uy * big],
      [bx + ux * big + n[0] * big, by + uy * big + n[1] * big],
      [bx - ux * big + n[0] * big, by - uy * big + n[1] * big],
    ],
  ]
}

export function isEmpty(mp: MultiPolygon, minArea = 0.5): boolean {
  return mp.length === 0 || multiArea(mp) < minArea
}

type Geom = Polygon | MultiPolygon

/** Round every coordinate to a grid (metres). Removes the near-coincident vertices that trip up clipping. */
function snap<T>(g: T, step: number): T {
  if (Array.isArray(g)) {
    if (typeof g[0] === 'number') return g.map((v) => Math.round((v as number) / step) * step) as unknown as T
    return g.map((x) => snap(x, step)) as unknown as T
  }
  return g
}

/**
 * polygon-clipping can throw on near-degenerate input ("Unable to complete output ring").
 * Retry on progressively coarser grids; as a last resort fall back to `fallback`.
 */
function robust(run: (snapStep: number) => MultiPolygon, fallback: MultiPolygon): MultiPolygon {
  for (const step of [0, 1e-6, 1e-4, 1e-3, 1e-2]) {
    try {
      return normalise(run(step))
    } catch {
      /* try a coarser grid */
    }
  }
  return fallback
}

export function union(...g: Geom[]): MultiPolygon {
  if (g.length === 0) return []
  return robust(
    (st) => {
      const gs = st ? g.map((x) => snap(x, st)) : g
      const [first, ...rest] = gs
      return polygonClipping.union(first, ...rest)
    },
    [],
  )
}

export function intersection(a: Geom, b: Geom): MultiPolygon {
  return robust((st) => (st ? polygonClipping.intersection(snap(a, st), snap(b, st)) : polygonClipping.intersection(a, b)), [])
}

export function difference(a: Geom, ...b: Geom[]): MultiPolygon {
  const asMulti: MultiPolygon = Array.isArray(a[0][0][0]) ? (a as MultiPolygon) : [a as Polygon]
  if (b.length === 0) return normalise(asMulti)
  return robust((st) => (st ? polygonClipping.difference(snap(a, st), ...b.map((x) => snap(x, st))) : polygonClipping.difference(a, ...b)), asMulti)
}

export function ringLength(ring: Pair[]): number {
  let l = 0
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]
    const q = ring[(i + 1) % ring.length]
    l += Math.hypot(q[0] - p[0], q[1] - p[1])
  }
  return l
}

export function bbox(ring: Pair[]): [number, number, number, number] {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of ring) {
    if (p[0] < x0) x0 = p[0]
    if (p[0] > x1) x1 = p[0]
    if (p[1] < y0) y0 = p[1]
    if (p[1] > y1) y1 = p[1]
  }
  return [x0, y0, x1, y1]
}

export function distPointSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const l2 = dx * dx + dy * dy
  let t = l2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}
