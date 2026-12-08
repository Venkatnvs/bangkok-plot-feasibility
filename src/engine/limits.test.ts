import { describe, expect, it } from 'vitest'
import { analyze } from './analyze'
import { gfaCap } from './designs'
import { multiArea, type Pt } from './geometry'
import { fitSlices, floorsWithinCap, maxPlate, openBand } from './limits'
import { ALL_ON, type Toggles } from './rules'
import { DEFAULT_PLOT } from '../lib/plotops'

const rect = (w: number, d: number): Pt[] => [[0, 0], [w, 0], [w, d], [0, d]]
const run = (plot: Pt[], toggles: Toggles = ALL_ON, type: 'condo' | 'office' = 'condo') =>
  analyze({ plot, frontage: [{ edge: 0, width: 16 }], type, toggles, stations: [], floorAdj: {} })

describe('at least two designs', () => {
  const plots: [number, number][] = [[14, 72], [16, 60], [72, 14], [20, 20], [60, 60], [150, 150], [200, 200]]
  for (const [w, d] of plots)
    for (const type of ['condo', 'office'] as const)
      it(`${w} x ${d} ${type}`, () => {
        const an = run(rect(w, d), ALL_ON, type)
        expect(an.designs.length).toBeGreaterThanOrEqual(2)
        for (const x of an.designs) expect(x.compliant).toBe(true)
      })
})

describe('floor area and open space show on the allowed space', () => {
  for (const type of ['condo', 'office'] as const) {
    it(`${type}: switching floor area ratio off fills more floors`, () => {
      const count = (tg: Toggles) => {
        const an = run(DEFAULT_PLOT, tg, type)
        return floorsWithinCap(an.high!.slices, gfaCap(an.ctx!, 'high'))
      }
      expect(count({ ...ALL_ON, far: false })).toBeGreaterThan(count(ALL_ON))
    })
    it(`${type}: open space keeps part of the ground clear`, () => {
      const area = (tg: Toggles) => {
        const an = run(DEFAULT_PLOT, tg, type)
        return multiArea(openBand(DEFAULT_PLOT, an.ctx!.A - maxPlate(an.ctx!, 'high')))
      }
      expect(area(ALL_ON)).toBeGreaterThan(100)
      expect(area({ ...ALL_ON, openSpace: false })).toBe(0)
    })
  }
  it('cuts back floors that would cover too much ground', () => {
    const an = run(rect(60, 60))
    const limit = maxPlate(an.ctx!, 'high')
    for (const s of fitSlices(an.high!.slices, limit)) expect(s.area).toBeLessThanOrEqual(limit + 1)
  })
})
