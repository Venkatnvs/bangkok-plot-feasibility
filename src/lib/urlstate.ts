import type { Frontage } from '../engine/envelope'
import type { BuildingType, Toggles } from '../engine/rules'
import { ALL_ON } from '../engine/rules'
import type { Pt } from '../engine/geometry'

export interface Shared {
  plot: Pt[]
  frontage: Frontage[]
  type: BuildingType
  toggles: Toggles
}

export function encode(s: Shared): string {
  const o = {
    p: s.plot.map((q) => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]),
    f: s.frontage.map((f) => [f.edge, f.width]),
    t: s.type,
    g: Object.entries(s.toggles).filter(([, v]) => !v).map(([k]) => k),
  }
  return btoa(JSON.stringify(o))
}

export function decode(hash: string): Shared | null {
  try {
    const m = hash.match(/s=([^&]+)/)
    if (!m) return null
    const o = JSON.parse(atob(decodeURIComponent(m[1])))
    if (!Array.isArray(o.p) || o.p.length < 3 || o.p.length > 60) return null
    const plot = o.p.map((q: number[]) => [Number(q[0]), Number(q[1])] as Pt)
    if (plot.some((q: Pt) => !Number.isFinite(q[0]) || !Number.isFinite(q[1]))) return null
    const frontage: Frontage[] = (o.f ?? [])
      .map((f: number[]) => ({ edge: Number(f[0]), width: Number(f[1]) }))
      .filter((f: Frontage) => f.edge >= 0 && f.edge < plot.length && f.width >= 3 && f.width <= 80)
    const type: BuildingType = o.t === 'office' ? 'office' : 'condo'
    const toggles: Toggles = { ...ALL_ON }
    for (const k of o.g ?? []) if (k in toggles) (toggles as unknown as Record<string, boolean>)[k] = false
    return { plot, frontage, type, toggles }
  } catch {
    return null
  }
}
