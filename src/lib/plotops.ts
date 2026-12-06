import type { Frontage } from '../engine/envelope'
import { ccw, centroid, ringSignedArea, type Pt } from '../engine/geometry'
import type { Pair } from 'polygon-clipping'

/** The default plot: a slightly skewed quadrilateral on Soi Sukhumvit 55 (Thonglor), edge 0 faces the road. */
export const DEFAULT_PLOT: Pt[] = [
  [438.3, 4.9],
  [426.9, -31.4],
  [483.3, -49.9],
  [487.8, -10.7],
]
export const DEFAULT_ROAD_WIDTH = 16

export function insertVertex(plot: Pt[], frontage: Frontage[], edge: number, pt: Pt) {
  const p = plot.map((q) => [q[0], q[1]] as Pt)
  p.splice(edge + 1, 0, pt)
  const f: Frontage[] = []
  for (const fr of frontage) {
    if (fr.edge < edge) f.push(fr)
    else if (fr.edge === edge) {
      f.push(fr, { edge: edge + 1, width: fr.width })
    } else f.push({ ...fr, edge: fr.edge + 1 })
  }
  return { plot: p, frontage: f }
}

export function removeVertex(plot: Pt[], frontage: Frontage[], v: number) {
  const n = plot.length
  if (n <= 3) return { plot, frontage }
  const p = plot.filter((_, i) => i !== v).map((q) => [q[0], q[1]] as Pt)
  const prevEdge = (v - 1 + n) % n
  // new edge index of the merged edge in the reduced polygon
  const merged = v === 0 ? n - 2 : v - 1
  const out: Frontage[] = []
  for (const fr of frontage) {
    let e = fr.edge
    if (e === prevEdge || e === v) e = merged
    else if (e > v) e -= 1
    if (v === 0 && e !== merged) e = fr.edge - 1
    if (!out.some((o) => o.edge === e)) out.push({ edge: e, width: fr.width })
  }
  return { plot: p, frontage: out.filter((f) => f.edge >= 0 && f.edge < p.length) }
}

/** Orient a ring counter-clockwise, remapping frontage edge indices to match. */
export function orientCCW(plot: Pt[], frontage: Frontage[]) {
  if (ringSignedArea(plot as Pair[]) >= 0) return { plot, frontage }
  const n = plot.length
  const r = ccw(plot as Pair[]) as Pt[]
  return { plot: r, frontage: frontage.map((f) => ({ ...f, edge: (n - 2 - f.edge + n) % n })) }
}

export type PresetId = 'rect' | 'trap' | 'ell' | 'tri' | 'strip'
export const PRESETS: { id: PresetId; label: string; pts: Pt[] }[] = [
  { id: 'rect', label: 'Rectangle', pts: [[0, 0], [38, 0], [38, 55], [0, 55]] },
  { id: 'trap', label: 'Trapezoid', pts: [[0, 0], [46, 0], [38, 58], [8, 58]] },
  { id: 'ell', label: 'L-shape', pts: [[0, 0], [58, 0], [58, 30], [28, 30], [28, 64], [0, 64]] },
  { id: 'tri', label: 'Triangle', pts: [[0, 0], [62, 0], [20, 54]] },
  { id: 'strip', label: 'Narrow strip', pts: [[0, 0], [14, 0], [14, 72], [0, 72]] },
]

/** Place a preset so its edge 0 is parallel to the current plot's edge 0 and it is centred on the current plot. */
export function placePreset(id: PresetId, current: Pt[]): Pt[] {
  const preset = PRESETS.find((p) => p.id === id)!.pts
  const c = current.length >= 3 ? centroid(current as Pair[]) : ([0, 0] as Pt)
  let ux = 1
  let uy = 0
  if (current.length >= 2) {
    const a = current[0]
    const b = current[1]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    ux = (b[0] - a[0]) / l
    uy = (b[1] - a[1]) / l
  }
  const nx = -uy
  const ny = ux
  const pc = centroid(preset as Pair[])
  return preset.map(([x, y]) => {
    const dx = x - pc[0]
    const dy = y - pc[1]
    return [Math.round((c[0] + ux * dx + nx * dy) * 10) / 10, Math.round((c[1] + uy * dx + ny * dy) * 10) / 10] as Pt
  })
}
