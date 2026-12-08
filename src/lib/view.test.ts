import { describe, expect, it } from 'vitest'
import type { Pt } from '../engine/geometry'
import type { Building } from './site'
import { clearView } from './view'

const box = (x0: number, y0: number, x1: number, y1: number, h: number): Building => ({
  ring: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
  h,
  est: true,
  x0,
  y0,
  x1,
  y1,
})
const plot: Pt[] = [[-10, -10], [10, -10], [10, 10], [-10, 10]]

describe('clearView', () => {
  const usual = clearView([], [0, 0], plot, 115)

  it('keeps the usual angle when nothing is in the way', () => {
    expect(usual[0]).toBeCloseTo(63.25)
    expect(usual[1]).toBeCloseTo(-92)
    expect(usual[2]).toBeCloseTo(71.3)
  })

  it('moves when a tall building stands between the camera and the plot', () => {
    const eye = clearView([box(15, -50, 50, -20, 90)], [0, 0], plot, 115)
    expect(Math.hypot(eye[0] - usual[0], eye[1] - usual[1])).toBeGreaterThan(20)
  })

  it('climbs when boxed in on every side', () => {
    const ring = [box(-60, 25, 60, 40, 45), box(-60, -40, 60, -25, 45), box(25, -25, 40, 25, 45), box(-40, -25, -25, 25, 45)]
    expect(clearView(ring, [0, 0], plot, 115)[2]).toBeGreaterThan(usual[2])
  })
})
