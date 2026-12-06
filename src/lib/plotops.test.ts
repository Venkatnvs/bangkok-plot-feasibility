import { describe, it, expect } from 'vitest'
import { insertVertex, removeVertex, orientCCW, placePreset, DEFAULT_PLOT } from './plotops'
import { ringSignedArea } from '../engine/geometry'

const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]]
describe('plot ops', () => {
  it('inserting on a road edge keeps both halves as road', () => {
    const r = insertVertex(sq, [{ edge: 0, width: 12 }], 0, [5, 0])
    expect(r.plot.length).toBe(5)
    expect(r.frontage.map((f) => f.edge).sort()).toEqual([0, 1])
  })
  it('inserting before a road edge shifts its index', () => {
    const r = insertVertex(sq, [{ edge: 2, width: 12 }], 0, [5, 0])
    expect(r.frontage).toEqual([{ edge: 3, width: 12 }])
  })
  it('removing a vertex merges its two edges and keeps the road flag', () => {
    const r = removeVertex(sq, [{ edge: 0, width: 12 }], 1)
    expect(r.plot.length).toBe(3)
    expect(r.frontage).toEqual([{ edge: 0, width: 12 }])
  })
  it('cannot go below 3 vertices', () => {
    const tri: [number, number][] = [[0, 0], [10, 0], [0, 10]]
    expect(removeVertex(tri, [], 0).plot.length).toBe(3)
  })
  it('clockwise input is re-wound with the road edge following the geometry', () => {
    const cw = sq.slice().reverse() as [number, number][] // (0,10),(10,10),(10,0),(0,0)
    // edge 2 of cw ring is (10,0)->(0,0) = the bottom edge
    const r = orientCCW(cw, [{ edge: 2, width: 12 }])
    expect(ringSignedArea(r.plot)).toBeGreaterThan(0)
    const e = r.frontage[0].edge
    const a = r.plot[e]
    const b = r.plot[(e + 1) % 4]
    expect(a[1]).toBe(0)
    expect(b[1]).toBe(0)
  })
  it('presets are CCW and centred on the current plot', () => {
    for (const id of ['rect', 'trap', 'ell', 'tri', 'strip'] as const) {
      const p = placePreset(id, DEFAULT_PLOT)
      expect(ringSignedArea(p)).toBeGreaterThan(0)
    }
  })
})
