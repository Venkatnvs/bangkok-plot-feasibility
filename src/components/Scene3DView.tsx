import { useEffect, useRef } from 'react'
import type { MultiPolygon } from 'polygon-clipping'
import { Scene3D } from '../lib/scene3d'
import type { Site } from '../lib/site'
import type { Slice } from '../engine/envelope'
import type { Pt } from '../engine/geometry'

interface Props {
  site: Site | null
  plot: Pt[]
  valid: boolean
  roadEdges: number[]
  envelope: Slice[] | null
  envFloorH: number
  solidFloors: number
  openGround: MultiPolygon
  showEnvelope: boolean
  design: { footprint: MultiPolygon; floors: number; floorH: number; color: string } | null
  showSurroundings: boolean
  focusKey: number
  center: Pt
  /** how much to fit in view: bigger plots and taller buildings need a wider shot */
  radius: number
}

export function Scene3DView(p: Props) {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene3D | null>(null)

  useEffect(() => {
    const s = new Scene3D(host.current!)
    scene.current = s
    return () => {
      s.dispose()
      scene.current = null
    }
  }, [])

  useEffect(() => {
    if (p.site && scene.current) scene.current.setSite(p.site)
  }, [p.site])

  useEffect(() => {
    scene.current?.setPlot(p.valid ? p.plot : [], p.roadEdges)
  }, [p.plot, p.valid, p.roadEdges, p.site])

  useEffect(() => {
    scene.current?.setEnvelope(p.showEnvelope ? p.envelope : null, p.envFloorH, p.solidFloors, p.openGround)
  }, [p.envelope, p.envFloorH, p.showEnvelope, p.solidFloors, p.openGround])

  useEffect(() => {
    const d = p.design
    scene.current?.setDesign(d ? d.footprint : null, d ? d.floors : 0, d ? d.floorH : 3, d ? d.color : '#0f9d8a')
  }, [p.design])

  useEffect(() => {
    scene.current?.setSurroundingsVisible(p.showSurroundings)
  }, [p.showSurroundings])

  useEffect(() => {
    if (p.focusKey > 0) scene.current?.focus(p.center, p.radius, p.valid ? p.plot : [])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.focusKey, p.site])

  return <div ref={host} className="scene-host" />
}
