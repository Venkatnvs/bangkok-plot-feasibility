import { describe, it, expect } from 'vitest'
import { analyze, type AnalysisInput } from './analyze'
import { ALL_ON, roadSetbackLow } from './rules'
import { multiArea } from './geometry'

const rect = (w: number, d: number): [number, number][] => [[0, 0], [w, 0], [w, d], [0, d]]
const base = (over: Partial<AnalysisInput> = {}): AnalysisInput => ({
  plot: rect(40, 60),
  frontage: [{ edge: 0, width: 16 }],
  type: 'condo',
  toggles: { ...ALL_ON },
  stations: [],
  floorAdj: {},
  ...over,
})

describe('road setback (MR55 Cl.41)', () => {
  it('matches the three bands, measured from the plot edge', () => {
    expect(roadSetbackLow(6)).toBeCloseTo(3, 6)   // 6 - 6/2
    expect(roadSetbackLow(8)).toBeCloseTo(2, 6)   // 6 - 8/2
    expect(roadSetbackLow(10)).toBeCloseTo(1, 6)  // w/10
    expect(roadSetbackLow(16)).toBeCloseTo(1.6, 6)
    expect(roadSetbackLow(20)).toBeCloseTo(2, 6)
    expect(roadSetbackLow(24)).toBeCloseTo(2, 6)
  })
})

describe('analyze', () => {
  it('produces compliant designs whose floor areas add up', () => {
    const t0 = performance.now()
    const an = analyze(base())
    const ms = performance.now() - t0
    expect(an.valid).toBe(true)
    expect(an.area).toBeCloseTo(2400, 6)
    expect(an.designs.length).toBeGreaterThanOrEqual(2)
    for (const d of an.designs) {
      expect(d.compliant).toBe(true)
      const sum = d.floorAreas.reduce((s, v) => s + v, 0)
      expect(sum).toBeCloseTo(d.gfa, 6)
      expect(d.gfa / an.area).toBeCloseTo(d.far, 9)
      expect(d.far).toBeLessThanOrEqual(7 + 1e-9)
      expect(d.open.provided).toBeGreaterThanOrEqual(d.open.required - 1e-6)
    }
    console.log('analyze ms', ms.toFixed(1), an.designs.map((d) => `${d.id}:${d.floors}f ${d.gfa.toFixed(0)}m2 FAR ${d.far.toFixed(2)} ${d.regime}`))
  })

  it('a road under 10 m rules out the high-rise (access) but still gives low-rise', () => {
    const an = analyze(base({ frontage: [{ edge: 0, width: 8 }] }))
    expect(an.ctx!.access.okStandard).toBe(false)
    expect(an.designs.every((d) => d.regime === 'low')).toBe(true)
    expect(an.designs.length).toBeGreaterThanOrEqual(1)
    for (const d of an.designs) expect(d.height).toBeLessThan(23)
  })

  it('the height limit is a sloped surface: higher floors lose area near the road', () => {
    const an = analyze(base({ frontage: [{ edge: 0, width: 12 }] }))
    const s = an.high!.slices
    expect(s.length).toBeGreaterThan(10)
    expect(s[s.length - 1].area).toBeLessThan(s[0].area)
    // monotone non-increasing
    for (let i = 1; i < s.length; i++) expect(s[i].area).toBeLessThanOrEqual(s[i - 1].area + 1e-6)
  })

  it('turning off the height rule lets the envelope grow', () => {
    const on = analyze(base({ frontage: [{ edge: 0, width: 12 }] }))
    const off = analyze(base({ frontage: [{ edge: 0, width: 12 }], toggles: { ...ALL_ON, height: false } }))
    expect(off.high!.maxFloors).toBeGreaterThan(on.high!.maxFloors)
  })

  it('turning off side setbacks enlarges the base footprint', () => {
    const on = analyze(base())
    const off = analyze(base({ toggles: { ...ALL_ON, sideSetback: false } }))
    expect(off.high!.baseArea).toBeGreaterThan(on.high!.baseArea)
  })

  it('adding a floor beyond the limits makes a check fail honestly', () => {
    const an0 = analyze(base())
    const id = an0.designs.find((d) => d.id === 'lowrise')!.id
    const an = analyze(base({ floorAdj: { [id]: 3 } }))
    const d = an.designs.find((x) => x.id === id)!
    expect(d.compliant).toBe(false)
    expect(d.checks.some((c) => !c.pass && !c.off)).toBe(true)
  })

  it('handles an L-shaped and a triangular plot', () => {
    const L: [number, number][] = [[0, 0], [60, 0], [60, 30], [30, 30], [30, 70], [0, 70]]
    const a1 = analyze(base({ plot: L, frontage: [{ edge: 0, width: 14 }] }))
    expect(a1.valid).toBe(true)
    expect(a1.designs.length).toBeGreaterThan(0)
    const T: [number, number][] = [[0, 0], [70, 0], [10, 60]]
    const a2 = analyze(base({ plot: T, frontage: [{ edge: 0, width: 14 }] }))
    expect(a2.valid).toBe(true)
    expect(multiArea(a2.low!.base)).toBeGreaterThan(0)
  })

  it('a too-narrow plot reports no design instead of NaN', () => {
    const an = analyze(base({ plot: rect(9, 60) }))
    expect(an.valid).toBe(true)
    expect(an.designs.length).toBe(0)
    expect(an.noDesignReason).toBeTruthy()
  })

  it('rejects a self-intersecting outline', () => {
    const an = analyze(base({ plot: [[0, 0], [40, 40], [40, 0], [0, 40]] }))
    expect(an.valid).toBe(false)
    expect(an.error).toMatch(/crosses/)
  })

  it('office type uses different rules (floor height, open space, use cap)', () => {
    const c = analyze(base())
    const o = analyze(base({ type: 'office' }))
    expect(o.ctx!.type.floorH).toBe(4)
    expect(o.designs.length).toBeGreaterThan(0)
    expect(o.designs[0].floorH).toBe(4)
    expect(c.designs[0].floorH).toBe(3.2)
    const big = analyze(base({ type: 'office', plot: rect(80, 120), frontage: [{ edge: 0, width: 12 }] }))
    for (const d of big.designs) expect(d.gfa).toBeLessThanOrEqual(10000 + 1e-6)
  })

  it('a large office is allowed on a 16 m road', () => {
    const big = analyze(base({ type: 'office', plot: rect(80, 120), frontage: [{ edge: 0, width: 18 }] }))
    expect(Math.max(...big.designs.map((d) => d.gfa))).toBeGreaterThan(10000)
  })

  it('works when the plot is drawn clockwise', () => {
    const cw = rect(40, 60).slice().reverse() as [number, number][]
    const an = analyze(base({ plot: cw, frontage: [{ edge: 2, width: 16 }] }))
    expect(an.valid).toBe(true)
    expect(an.designs.length).toBeGreaterThan(0)
  })
})
