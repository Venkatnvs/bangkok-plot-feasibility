import { distPointSegment, pointInRing, type Pt } from '../engine/geometry'
import type { Station } from '../engine/analyze'

export interface Building {
  ring: Pt[]
  h: number
  est: boolean
  x0: number
  y0: number
  x1: number
  y1: number
}
export interface Road {
  pts: Pt[]
  w: number
  k: string
  name: string
}
export interface Site {
  buildings: Building[]
  roads: Road[]
  stations: Station[]
  bbox: { s: number; w: number; n: number; e: number }
  attribution: string
  counts: { measured: number; estimated: number }
}

interface Raw {
  buildings: { p: number[]; h: number; e: number }[]
  roads: { k: string; w: number; p: number[]; n: string }[]
  stations: { x: number; y: number; n: string }[]
  bbox: { s: number; w: number; n: number; e: number }
  attribution: string
}

const pairs = (p: number[]): Pt[] => {
  const out: Pt[] = []
  for (let i = 0; i < p.length; i += 2) out.push([p[i], p[i + 1]])
  return out
}

export async function loadSite(): Promise<Site> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/site.json`)
  if (!res.ok) throw new Error(`Could not load site data (${res.status})`)
  const raw: Raw = await res.json()
  let measured = 0
  const buildings: Building[] = raw.buildings.map((b) => {
    const ring = pairs(b.p)
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const q of ring) {
      if (q[0] < x0) x0 = q[0]
      if (q[0] > x1) x1 = q[0]
      if (q[1] < y0) y0 = q[1]
      if (q[1] > y1) y1 = q[1]
    }
    if (!b.e) measured++
    return { ring, h: b.h, est: !!b.e, x0, y0, x1, y1 }
  })
  return {
    buildings,
    roads: raw.roads.map((r) => ({ pts: pairs(r.p), w: r.w, k: r.k, name: r.n })),
    stations: raw.stations.map((s) => ({ x: s.x, y: s.y, n: s.n })),
    bbox: raw.bbox,
    attribution: raw.attribution,
    counts: { measured, estimated: buildings.length - measured },
  }
}

/** Nearest OSM road to a point, within maxDist metres. */
export function nearestRoad(site: Site, p: Pt, maxDist = 14): { road: Road; dist: number } | null {
  let best: { road: Road; dist: number } | null = null
  for (const r of site.roads) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i]
      const b = r.pts[i + 1]
      if (Math.min(a[0], b[0]) - maxDist > p[0] || Math.max(a[0], b[0]) + maxDist < p[0]) continue
      if (Math.min(a[1], b[1]) - maxDist > p[1] || Math.max(a[1], b[1]) + maxDist < p[1]) continue
      const d = distPointSegment(p, a, b)
      if (d <= maxDist && (!best || d < best.dist)) best = { road: r, dist: d }
    }
  }
  return best
}

/**
 * The road a plot edge most plausibly fronts: sample several points along the edge and pick the mapped road
 * with the smallest average distance (a single midpoint can sit nearer to a side street).
 */
export function roadForEdge(site: Site, a: Pt, b: Pt, maxMean = 18): { road: Road; dist: number } | null {
  const samples: Pt[] = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  const reach = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 + maxMean + 10
  const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  let best: { road: Road; dist: number } | null = null
  for (const r of site.roads) {
    let near = false
    for (const q of r.pts) {
      if (Math.abs(q[0] - mid[0]) < reach && Math.abs(q[1] - mid[1]) < reach) {
        near = true
        break
      }
    }
    if (!near) continue
    let sum = 0
    for (const sp of samples) {
      let d = Infinity
      for (let i = 0; i < r.pts.length - 1; i++) d = Math.min(d, distPointSegment(sp, r.pts[i], r.pts[i + 1]))
      sum += d
    }
    const mean = sum / samples.length
    if (mean <= maxMean && (!best || mean < best.dist)) best = { road: r, dist: mean }
  }
  return best
}

/** Indices of buildings that overlap the plot (they are treated as demolished). */
export function overlappingBuildings(site: Site, ring: Pt[]): Set<number> {
  const out = new Set<number>()
  if (ring.length < 3) return out
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const q of ring) {
    x0 = Math.min(x0, q[0])
    x1 = Math.max(x1, q[0])
    y0 = Math.min(y0, q[1])
    y1 = Math.max(y1, q[1])
  }
  site.buildings.forEach((b, i) => {
    if (b.x1 < x0 || b.x0 > x1 || b.y1 < y0 || b.y0 > y1) return
    const c: Pt = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]
    if (pointInRing(c, ring) || b.ring.some((q) => pointInRing(q, ring)) || ring.some((q) => pointInRing(q, b.ring))) out.add(i)
  })
  return out
}

export function insideBbox(site: Site, toLonLat: (x: number, y: number) => [number, number], ring: Pt[]): boolean {
  return ring.every((p) => {
    const [lon, lat] = toLonLat(p[0], p[1])
    return lat >= site.bbox.s && lat <= site.bbox.n && lon >= site.bbox.w && lon <= site.bbox.e
  })
}

/** Small ways that can legitimately lie inside private land. */
const MINOR = new Set(['service', 'footway', 'path', 'pedestrian', 'steps', 'cycleway', 'corridor', 'track'])

/**
 * A mapped street that runs through the inside of the plot, or null.
 * Counts centre-line length at least `inset` metres inside the boundary, so a road that a side merely touches is ignored.
 */
export function roadThroughPlot(site: Site, ring: Pt[], inset = 2, minLength = 6): Road | null {
  if (ring.length < 3) return null
  const deep = (p: Pt) => pointInRing(p, ring) && ring.every((a, i) => distPointSegment(p, a, ring[(i + 1) % ring.length]) > inset)
  for (const r of site.roads) {
    if (MINOR.has(r.k)) continue
    let inside = 0
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i]
      const b = r.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const n = Math.max(1, Math.ceil(len))
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n
        if (deep([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])) inside += len / n
      }
      if (inside >= minLength) return r
    }
  }
  return null
}
