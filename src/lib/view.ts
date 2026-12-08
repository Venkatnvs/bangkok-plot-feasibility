// Picks a camera spot from which neighbouring buildings do not hide the plot.
import type { Pt } from '../engine/geometry'
import type { Building } from './site'

type P3 = [number, number, number]

/** True if the straight line from `eye` down to `target` passes through the building. */
function blocks(b: Building, eye: P3, target: P3): boolean {
  if (Math.min(eye[0], target[0]) > b.x1 || Math.max(eye[0], target[0]) < b.x0) return false
  if (Math.min(eye[1], target[1]) > b.y1 || Math.max(eye[1], target[1]) < b.y0) return false
  const dx = target[0] - eye[0]
  const dy = target[1] - eye[1]
  for (let i = 0; i < b.ring.length; i++) {
    const p = b.ring[i]
    const q = b.ring[(i + 1) % b.ring.length]
    const ex = q[0] - p[0]
    const ey = q[1] - p[1]
    const den = dx * ey - dy * ex
    if (Math.abs(den) < 1e-9) continue
    const t = ((p[0] - eye[0]) * ey - (p[1] - eye[1]) * ex) / den
    const u = ((p[0] - eye[0]) * dy - (p[1] - eye[1]) * dx) / den
    // the sight line drops towards the plot, so it is lowest where it leaves the footprint
    if (t > 0 && t < 1 && u >= 0 && u <= 1 && eye[2] + (target[2] - eye[2]) * t < b.h) return true
  }
  return false
}

const TURNS = [0, 35, -35, 70, -70, 110, -110, 145, -145, 180]
const LIFTS = [0.62, 0.95, 1.45]

/**
 * Camera position (east, north, up) looking at `center`. Keeps the usual angle when it is clear,
 * otherwise turns around the plot, then climbs.
 */
export function clearView(buildings: Building[], center: Pt, plot: Pt[], dist: number, hidden = new Set<number>()): P3 {
  const base = Math.atan2(-0.8, 0.55)
  const across = Math.hypot(0.55, 0.8) * dist
  const targets: P3[] = [...plot, center].map((p) => [p[0], p[1], 2])
  targets.push([center[0], center[1], 14])
  let best: P3 | null = null
  let bestScore = Infinity
  for (const lift of LIFTS) {
    for (const turn of TURNS) {
      const a = base + (turn * Math.PI) / 180
      const eye: P3 = [center[0] + Math.cos(a) * across, center[1] + Math.sin(a) * across, lift * dist]
      let score = 0
      for (const t of targets) if (buildings.some((b, i) => !hidden.has(i) && blocks(b, eye, t))) score++
      if (score === 0) return eye
      if (score < bestScore) {
        bestScore = score
        best = eye
      }
    }
  }
  return best!
}
