// Three.js scene: real OSM surroundings + plot + envelope + selected design.
// Coordinates: engine (x east, y north, z up) -> three (x, z, -y). Renders on demand to stay light on a laptop.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { MultiPolygon, Polygon } from 'polygon-clipping'
import { difference, multiArea, type Pt } from '../engine/geometry'
import type { Slice } from '../engine/envelope'
import { overlappingBuildings, type Site } from './site'

const CELL = 150

class Buf {
  pos: number[] = []
  nor: number[] = []
  col: number[] = []
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c?: THREE.Color) {
    this.pos.push(x, z, -y)
    this.nor.push(nx, nz, -ny)
    if (c) this.col.push(c.r, c.g, c.b)
  }
  geometry(withColor: boolean): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    if (withColor) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.computeBoundingSphere()
    return g
  }
}

function addWalls(b: Buf, ring: Pt[], z0: number, z1: number, c?: THREE.Color) {
  const n = ring.length
  for (let i = 0; i < n; i++) {
    const p = ring[i]
    const q = ring[(i + 1) % n]
    const dx = q[0] - p[0]
    const dy = q[1] - p[1]
    const l = Math.hypot(dx, dy)
    if (l < 1e-6) continue
    const nx = dy / l
    const ny = -dx / l
    b.vert(p[0], p[1], z0, nx, ny, 0, c)
    b.vert(q[0], q[1], z0, nx, ny, 0, c)
    b.vert(q[0], q[1], z1, nx, ny, 0, c)
    b.vert(p[0], p[1], z0, nx, ny, 0, c)
    b.vert(q[0], q[1], z1, nx, ny, 0, c)
    b.vert(p[0], p[1], z1, nx, ny, 0, c)
  }
}

function addCap(b: Buf, poly: Polygon, z: number, c?: THREE.Color) {
  const outer = poly[0].map((p) => new THREE.Vector2(p[0], p[1]))
  const holes = poly.slice(1).map((r) => r.map((p) => new THREE.Vector2(p[0], p[1])))
  const all = [...outer, ...holes.flat()]
  let faces: number[][]
  try {
    faces = THREE.ShapeUtils.triangulateShape(outer, holes)
  } catch {
    return
  }
  for (const f of faces) for (const idx of f) b.vert(all[idx].x, all[idx].y, z, 0, 0, 1, c)
}

function ringsOf(mp: MultiPolygon): Pt[][] {
  const out: Pt[][] = []
  for (const p of mp) for (const r of p) out.push(r as Pt[])
  return out
}

function ribbon(b: Buf, pts: Pt[], width: number, z: number, closed = false) {
  const n = closed ? pts.length : pts.length - 1
  for (let i = 0; i < n; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    const dx = q[0] - p[0]
    const dy = q[1] - p[1]
    const l = Math.hypot(dx, dy)
    if (l < 1e-6) continue
    const nx = (-dy / l) * (width / 2)
    const ny = (dx / l) * (width / 2)
    const a: Pt = [p[0] + nx, p[1] + ny]
    const bb: Pt = [p[0] - nx, p[1] - ny]
    const c: Pt = [q[0] - nx, q[1] - ny]
    const d: Pt = [q[0] + nx, q[1] + ny]
    for (const v of [a, bb, c, a, c, d]) b.vert(v[0], v[1], z, 0, 0, 1)
  }
}

interface Chunk {
  ids: number[]
  mesh: THREE.Mesh | null
  hiddenKey: string
}

export class Scene3D {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private dirty = true
  private raf = 0
  private ro: ResizeObserver
  private site: Site | null = null
  private chunks = new Map<string, Chunk>()
  private plotGroup = new THREE.Group()
  private envGroup = new THREE.Group()
  private designGroup = new THREE.Group()
  private ground: THREE.Mesh
  private disposed = false
  showSurroundings = true

  constructor(private el: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x0a1822)
    el.appendChild(this.renderer.domElement)
    this.renderer.domElement.style.display = 'block'

    this.camera = new THREE.PerspectiveCamera(42, 1, 1, 8000)
    this.camera.position.set(120, 140, 150)
    this.scene.fog = new THREE.Fog(0x0a1822, 500, 2000)

    this.scene.add(new THREE.HemisphereLight(0xa9cfe2, 0x16303f, 1.05))
    const sun = new THREE.DirectionalLight(0xfff0d8, 1.05)
    sun.position.set(220, 400, 160)
    this.scene.add(sun)

    const g = new THREE.PlaneGeometry(9000, 9000)
    g.rotateX(-Math.PI / 2)
    this.ground = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x0e2432 }))
    this.ground.position.y = -0.05
    this.scene.add(this.ground)
    this.scene.add(this.plotGroup, this.envGroup, this.designGroup)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.minDistance = 20
    this.controls.maxDistance = 1800
    this.controls.screenSpacePanning = false
    this.controls.addEventListener('change', () => this.invalidate())
    this.focus([0, 0], 60)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(el)
    this.resize()
    const loop = () => {
      if (this.disposed) return
      this.raf = requestAnimationFrame(loop)
      const moved = this.controls.update()
      if (this.dirty || moved) {
        this.dirty = false
        this.renderer.render(this.scene, this.camera)
      }
    }
    loop()
  }

  invalidate() {
    this.dirty = true
  }

  private resize() {
    const w = this.el.clientWidth || 1
    const h = this.el.clientHeight || 1
    this.renderer.setSize(w, h, false)
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.invalidate()
  }

  /** Frame a point on the ground from a pleasant oblique angle. */
  focus(c: Pt, radius: number) {
    const dist = Math.max(120, radius * 3.4)
    this.controls.target.set(c[0], 10, -c[1])
    this.camera.position.set(c[0] + dist * 0.55, dist * 0.62, -c[1] + dist * 0.8)
    this.controls.update()
    this.invalidate()
  }

  // ---------------------------------------------------------------------------------------- site

  setSite(site: Site) {
    this.site = site
    const roads = new Buf()
    for (const r of site.roads) ribbon(roads, r.pts, Math.max(3, r.w), 0.04)
    const rm = new THREE.Mesh(
      roads.geometry(false),
      new THREE.MeshBasicMaterial({ color: 0x1d3a4e, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 }),
    )
    this.scene.add(rm)

    // spatial chunks
    site.buildings.forEach((b, i) => {
      const key = `${Math.floor(((b.x0 + b.x1) / 2) / CELL)},${Math.floor(((b.y0 + b.y1) / 2) / CELL)}`
      let ch = this.chunks.get(key)
      if (!ch) this.chunks.set(key, (ch = { ids: [], mesh: null, hiddenKey: '__none__' }))
      ch.ids.push(i)
    })
    this.rebuildChunks(new Set())
  }

  private buildChunk(ch: Chunk, hidden: Set<number>) {
    const site = this.site!
    const buf = new Buf()
    const cMeasured = new THREE.Color()
    const cEst = new THREE.Color()
    for (const id of ch.ids) {
      if (hidden.has(id)) continue
      const b = site.buildings[id]
      if (b.ring.length < 3) continue
      const shade = 0.72 + Math.min(0.22, b.h / 200)
      cMeasured.setRGB(0.34 * shade + 0.04, 0.45 * shade + 0.05, 0.56 * shade + 0.06)
      cEst.setRGB(0.27 * shade + 0.04, 0.36 * shade + 0.05, 0.45 * shade + 0.06)
      const c = b.est ? cEst : cMeasured
      addWalls(buf, b.ring, 0, b.h, c)
      addCap(buf, [b.ring], b.h, c)
    }
    if (ch.mesh) {
      ch.mesh.geometry.dispose()
      this.scene.remove(ch.mesh)
      ch.mesh = null
    }
    if (buf.pos.length === 0) return
    const mesh = new THREE.Mesh(
      buf.geometry(true),
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    )
    mesh.visible = this.showSurroundings
    ch.mesh = mesh
    this.scene.add(mesh)
  }

  private rebuildChunks(hidden: Set<number>) {
    for (const ch of this.chunks.values()) {
      const key = ch.ids.filter((i) => hidden.has(i)).join(',')
      if (key === ch.hiddenKey) continue
      ch.hiddenKey = key
      this.buildChunk(ch, hidden)
    }
    this.invalidate()
  }

  setSurroundingsVisible(v: boolean) {
    this.showSurroundings = v
    for (const ch of this.chunks.values()) if (ch.mesh) ch.mesh.visible = v
    this.invalidate()
  }

  // ---------------------------------------------------------------------------------------- plot

  setPlot(ring: Pt[], roadEdges: number[]) {
    this.clear(this.plotGroup)
    if (ring.length >= 3 && this.site) this.rebuildChunks(overlappingBuildings(this.site, ring))
    if (ring.length < 3) {
      this.invalidate()
      return
    }
    const fill = new Buf()
    addCap(fill, [ring], 0.12)
    this.plotGroup.add(
      new THREE.Mesh(
        fill.geometry(false),
        new THREE.MeshBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
      ),
    )
    const line = new Buf()
    ribbon(line, ring, 0.7, 0.16, true)
    this.plotGroup.add(new THREE.Mesh(line.geometry(false), new THREE.MeshBasicMaterial({ color: 0x5eead4, side: THREE.DoubleSide })))
    const road = new Buf()
    for (const e of roadEdges) {
      const a = ring[e]
      const b = ring[(e + 1) % ring.length]
      if (a && b) ribbon(road, [a, b], 1.6, 0.2)
    }
    if (road.pos.length)
      this.plotGroup.add(new THREE.Mesh(road.geometry(false), new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })))
    this.invalidate()
  }

  // ------------------------------------------------------------------------------------- envelope

  setEnvelope(slices: Slice[] | null, floorH: number, color = 0x2dd4bf) {
    this.clear(this.envGroup)
    if (!slices || slices.length === 0) {
      this.invalidate()
      return
    }
    const walls = new Buf()
    const roofs = new Buf()
    const lines: number[] = []
    for (let i = 0; i < slices.length; i++) {
      const s = slices[i]
      const z0 = i * floorH
      const z1 = (i + 1) * floorH
      for (const r of ringsOf(s.geom)) {
        addWalls(walls, r, z0, z1)
        for (let k = 0; k < r.length; k++) {
          const p = r[k]
          const q = r[(k + 1) % r.length]
          lines.push(p[0], z1, -p[1], q[0], z1, -q[1])
        }
      }
      let exposed: MultiPolygon = s.geom
      if (i + 1 < slices.length) {
        try {
          exposed = difference(s.geom, slices[i + 1].geom)
        } catch {
          exposed = []
        }
      }
      if (exposed.length && multiArea(exposed) > 0.05) for (const p of exposed) addCap(roofs, p, z1)
    }
    this.envGroup.add(
      new THREE.Mesh(
        walls.geometry(false),
        new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }),
      ),
    )
    this.envGroup.add(
      new THREE.Mesh(
        roofs.geometry(false),
        new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }),
      ),
    )
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3))
    this.envGroup.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x5eead4, transparent: true, opacity: 0.6 })))
    this.invalidate()
  }

  // --------------------------------------------------------------------------------------- design

  setDesign(footprint: MultiPolygon | null, floors: number, floorH: number, color: string) {
    this.clear(this.designGroup)
    if (!footprint || footprint.length === 0 || floors <= 0) {
      this.invalidate()
      return
    }
    const h = floors * floorH
    const body = new Buf()
    const lines: number[] = []
    for (const p of footprint) {
      for (const r of p) addWalls(body, r as Pt[], 0, h)
      addCap(body, p, h)
      for (let f = 1; f <= floors; f++) {
        const z = f * floorH
        for (const r of p) {
          for (let k = 0; k < r.length; k++) {
            const a = r[k]
            const b = r[(k + 1) % r.length]
            lines.push(a[0], z, -a[1], b[0], z, -b[1])
          }
        }
      }
    }
    this.designGroup.add(
      new THREE.Mesh(
        body.geometry(false),
        new THREE.MeshLambertMaterial({ color: new THREE.Color(color), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
      ),
    )
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3))
    this.designGroup.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 })))
    this.invalidate()
  }

  private clear(g: THREE.Group) {
    for (const c of [...g.children]) {
      g.remove(c)
      const m = c as THREE.Mesh
      m.geometry?.dispose()
      const mat = m.material as THREE.Material | THREE.Material[]
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
      else mat?.dispose()
    }
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    this.controls.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
