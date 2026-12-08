import { describe, expect, it } from 'vitest'
import { roadThroughPlot, type Site } from './site'
import type { Pt } from '../engine/geometry'

const site = (k: string, pts: Pt[]) => ({ roads: [{ k, pts, w: 8, name: 'Test road' }] }) as unknown as Site
const plot: Pt[] = [[0, 0], [30, 0], [30, 30], [0, 30]]

describe('roadThroughPlot', () => {
  it('finds a street crossing the plot', () => {
    expect(roadThroughPlot(site('residential', [[15, -20], [15, 50]]), plot)?.name).toBe('Test road')
  })
  it('ignores a street along or just inside a boundary', () => {
    expect(roadThroughPlot(site('residential', [[-20, 1], [50, 1]]), plot)).toBeNull()
    expect(roadThroughPlot(site('residential', [[-20, -5], [50, -5]]), plot)).toBeNull()
  })
  it('ignores private service lanes and footpaths', () => {
    expect(roadThroughPlot(site('service', [[15, -20], [15, 50]]), plot)).toBeNull()
  })
})
