import { describe, it, expect } from 'vitest'
import { applySetbacks, erode } from './setbacks'
import { multiArea, validatePlot } from './geometry'

const square: [number, number][] = [[0, 0], [40, 0], [40, 40], [0, 40]]
// L-shape: 60x60 with a 30x30 corner removed (area 2700)
const L: [number, number][] = [[0, 0], [60, 0], [60, 30], [30, 30], [30, 60], [0, 60]]
const tri: [number, number][] = [[0, 0], [40, 0], [0, 30]]

describe('setbacks', () => {
  it('square with uniform 5 m setback leaves a 30x30 square', () => {
    const r = applySetbacks(square, [5, 5, 5, 5])
    expect(multiArea(r)).toBeCloseTo(900, 3)
  })
  it('square with different per-edge setbacks (front 6, others 3)', () => {
    // edge0 is the bottom edge y=0
    const r = applySetbacks(square, [6, 3, 3, 3])
    expect(multiArea(r)).toBeCloseTo((40 - 6) * 0 + (40 - 3 - 3) * (40 - 6 - 3), 3)
  })
  it('zero setbacks returns the plot', () => {
    expect(multiArea(applySetbacks(square, [0, 0, 0, 0]))).toBeCloseTo(1600, 6)
  })
  it('L-shape uniform 3 m: reflex corner is rounded, area ~ exact offset', () => {
    const r = applySetbacks(L, [3, 3, 3, 3, 3, 3])
    const a = multiArea(r)
    // exact inward offset area of an L with one reflex corner:
    // perimeter*3 trimmed ... polygon offset: A - P*d + (convex corners) ... compute analytic
    // A=2700, P=240, offset d=3: area = A - P*d + d^2 * sum(tan(theta_i/2)) (convex) - reflex rounded part
    // 5 convex 90deg corners add 5*d^2*1 = 45 ; reflex corner contributes -(d^2 * (1 - pi/4)) correction => handled by fan
    const expected = 2700 - 240 * 3 + 5 * 9 + (9 * (1 - Math.PI / 4)) * 0 // convex part
    // reflex quarter-circle: region within 3 of the reflex vertex is removed => area removed beyond strips
    // inner offset of L = 54x54 minus a 36x36... compare against brute force grid sampling
    let inside = 0
    const step = 0.25
    for (let x = 0; x < 60; x += step) for (let y = 0; y < 60; y += step) {
      const px = x + step / 2, py = y + step / 2
      const inL = (px < 60 && py < 30) || (px < 30 && py < 60)
      if (!inL) continue
      // distance to boundary >= 3 ?
      let dmin = Infinity
      for (let i = 0; i < L.length; i++) {
        const A = L[i], B = L[(i + 1) % L.length]
        const dx = B[0] - A[0], dy = B[1] - A[1]
        const t = Math.max(0, Math.min(1, ((px - A[0]) * dx + (py - A[1]) * dy) / (dx * dx + dy * dy)))
        dmin = Math.min(dmin, Math.hypot(px - (A[0] + t * dx), py - (A[1] + t * dy)))
      }
      if (dmin >= 3) inside += step * step
    }
    expect(a).toBeCloseTo(inside, -1) // within ~5 m2 of brute force
    expect(expected).toBeGreaterThan(0)
  })
  it('triangle 3 m setback matches inradius scaling', () => {
    // 3-4-5 right triangle scaled x10: legs 30,40 hyp 50, area 600, inradius r = A/s = 600/60 = 10
    const t: [number, number][] = [[0, 0], [40, 0], [0, 30]]
    const a = multiArea(applySetbacks(t, [3, 3, 3]))
    const k = (10 - 3) / 10
    expect(a).toBeCloseTo(600 * k * k, 2)
  })
  it('narrow plot: setbacks that consume the width leave nothing', () => {
    const narrow: [number, number][] = [[0, 0], [10, 0], [10, 60], [0, 60]]
    expect(multiArea(applySetbacks(narrow, [3, 6, 3, 6]))).toBeLessThan(1e-6)
    expect(multiArea(applySetbacks(narrow, [3, 3, 3, 3]))).toBeCloseTo(4 * 54, 3)
  })
  it('erode shrinks a square by r on each side', () => {
    expect(multiArea(erode([[square]], 5))).toBeCloseTo(900, 3)
  })
  it('detects self-intersecting plots', () => {
    const bow: [number, number][] = [[0, 0], [40, 40], [40, 0], [0, 40]]
    expect(validatePlot(bow).ok).toBe(false)
    expect(validatePlot(square).ok).toBe(true)
  })
})
