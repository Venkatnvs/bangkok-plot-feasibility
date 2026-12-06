import { describe, it, expect } from 'vitest'
import { analyze } from './analyze'
import { ALL_ON } from './rules'
import { DEFAULT_PLOT, PRESETS, placePreset } from '../lib/plotops'

describe('engine never throws on real plots', () => {
  const plots = [DEFAULT_PLOT, ...PRESETS.map((p) => placePreset(p.id, DEFAULT_PLOT))]
  for (const type of ['condo', 'office'] as const) {
    plots.forEach((plot, i) => {
      it(`${type} · plot ${i}`, () => {
        for (const widthM of [8, 16, 24]) {
          const an = analyze({ plot, frontage: [{ edge: 0, width: widthM }], type, toggles: ALL_ON, stations: [], floorAdj: {} })
          expect(an.valid).toBe(true)
          for (const d of an.designs) expect(d.floors).toBeGreaterThan(0)
        }
      })
    })
  }
})
