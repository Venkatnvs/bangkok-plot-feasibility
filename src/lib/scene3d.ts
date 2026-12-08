// Three.js scene: real OSM surroundings + plot + envelope + selected design.
// Coordinates: engine (x east, y north, z up) -> three (x, z, -y). Renders on demand to stay light on a laptop.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { MultiPolygon, Polygon } from 'polygon-clipping'
import { difference, multiArea, type Pt } from '../engine/geometry'
import type { Slice } from '../engine/envelope'
import { overlappingBuildings, type Site } from './site'
import { clearView } from './view'

const CELL = 150

class Buf {
  pos: number[] = []
  nor: number[] = []
  col: number[] = []
  uv: number[] = []
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c?: THREE.Color, u = 0.03, v = 0.03) {
    this.pos.push(x, z, -y)
    this.nor.push(nx, nz, -ny)
    this.uv.push(u, v)
    if (c) this.col.push(c.r, c.g, c.b)
  }
  geometry(withColor: boolean): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    if (withColor) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.computeBoundingSphere()
    return g
  }
}

const WIN_W = 3.6 // metres per window bay
const WIN_H = 3.3 // metres per storey in the facade texture

function addWalls(b: Buf, ring: Pt[], z0: number, z1: number, c?: THREE.Color, textured = false, storey = WIN_H) {
  const n = ring.length
  const top = c
  // darker toward the ground so buildings feel grounded
  const low = c ? c.clone().multiplyScalar(0.72) : undefined
  for (let i = 0; i < n; i++) {
    const p = ring[i]
    const q = ring[(i + 1) % n]
    const dx = q[0] - p[0]
    const dy = q[1] - p[1]
    const l = Math.hypot(dx, dy)
    if (l < 1e-6) continue
    const nx = dy / l
    const ny = -dx / l
    const bays = Math.max(1, Math.round(l / WIN_W))
    const u0 = textured ? 0 : 0.03
    const u1 = textured ? bays : 0.03
    const v0 = textured ? z0 / storey : 0.03
    const v1 = textured ? z1 / storey : 0.03
    b.vert(p[0], p[1], z0, nx, ny, 0, low, u0, v0)
    b.vert(q[0], q[1], z0, nx, ny, 0, low, u1, v0)
    b.vert(q[0], q[1], z1, nx, ny, 0, top, u1, v1)
    b.vert(p[0], p[1], z0, nx, ny, 0, low, u0, v0)
    b.vert(q[0], q[1], z1, nx, ny, 0, top, u1, v1)
    b.vert(p[0], p[1], z1, nx, ny, 0, top, u0, v1)
  }
}

/** One window bay per tile: pale wall, a glazed opening, a slab line. Roofs sample the plain corner. */
function facadeTexture(): THREE.CanvasTexture {
  const S = 128
  const cv = document.createElement('canvas')
  cv.width = cv.height = S
  const g = cv.getContext('2d')!
  g.fillStyle = '#f4f6f6'
  g.fillRect(0, 0, S, S)
  // glazing
  const grad = g.createLinearGradient(0, 22, 0, 108)
  grad.addColorStop(0, '#8fa7b6')
  grad.addColorStop(1, '#b9ccd8')
  g.fillStyle = grad
  g.fillRect(14, 22, 100, 86)
  // mullion
  g.fillStyle = 'rgba(255,255,255,0.55)'
  g.fillRect(62, 22, 4, 86)
  // slab edge
  g.fillStyle = 'rgba(0,0,0,0.10)'
  g.fillRect(0, S - 6, S, 6)
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function skyTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = 8
  cv.height = 256
  const g = cv.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, '#7fa9cc')
  grad.addColorStop(0.55, '#cfe0ea')
  grad.addColorStop(1, '#eef2ee')
  g.fillStyle = grad
  g.fillRect(0, 0, 8, 256)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return t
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
  private facade: THREE.CanvasTexture
  private sun = new THREE.DirectionalLight(0xfff1dc, 2.6)
  showSurroundings = true

  constructor(private el: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    el.appendChild(this.renderer.domElement)
    this.renderer.domElement.style.display = 'block'

    this.facade = facadeTexture()
    this.scene.background = skyTexture()
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 8000)
    this.camera.position.set(120, 140, 150)
    this.scene.fog = new THREE.Fog(0xdde8ee, 650, 2300)

    this.scene.add(new THREE.HemisphereLight(0xdcecf7, 0xb9b2a4, 1.25))
    this.sun.position.set(-160, 260, 140)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    const sc = this.sun.shadow.camera
    sc.left = sc.bottom = -260
    sc.right = sc.top = 260
    sc.near = 10
    sc.far = 900
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.6
    this.scene.add(this.sun, this.sun.target)

    const g = new THREE.PlaneGeometry(9000, 9000)
    g.rotateX(-Math.PI / 2)
    this.ground = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xcfd5d1 }))
    this.ground.position.y = -0.05
    this.ground.receiveShadow = true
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
        // keep the shadow frustum centred on whatever the user is looking at
        const t = this.controls.target
        this.sun.target.position.copy(t)
        this.sun.position.set(t.x - 160, 260, t.z + 140)
        this.sun.target.updateMatrixWorld()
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

  /** Frame the plot from an oblique angle that neighbouring buildings do not block. */
  focus(c: Pt, radius: number, plot: Pt[] = []) {
    const dist = Math.max(115, radius * 3.4)
    this.controls.target.set(c[0], 10, -c[1])
    const near = this.showSurroundings && this.site && plot.length >= 3 ? this.site : null
    const eye = clearView(near?.buildings ?? [], c, plot, dist, near ? overlappingBuildings(near, plot) : undefined)
    this.camera.position.set(eye[0], eye[2], -eye[1])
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
      new THREE.MeshLambertMaterial({ color: 0x7f898e, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 }),
    )
    rm.receiveShadow = true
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
    const c = new THREE.Color()
    // a handful of calm, warm-to-cool neutrals, picked per building so blocks read as separate
    const TONES = [0xf1ece4, 0xe9e6e1, 0xdfe5ea, 0xece4da, 0xe3e3df, 0xd9e0e4]
    for (const id of ch.ids) {
      if (hidden.has(id)) continue
      const b = site.buildings[id]
      if (b.ring.length < 3) continue
      c.setHex(TONES[(id * 7 + 3) % TONES.length])
      if (b.est) c.multiplyScalar(0.94)
      const roof = c.clone().multiplyScalar(0.88)
      addWalls(buf, b.ring, 0, b.h, c, true)
      addCap(buf, [b.ring], b.h, roof)
    }
    if (ch.mesh) {
      ch.mesh.geometry.dispose()
      this.scene.remove(ch.mesh)
      ch.mesh = null
    }
    if (buf.pos.length === 0) return
    const mesh = new THREE.Mesh(
      buf.geometry(true),
      new THREE.MeshLambertMaterial({ vertexColors: true, map: this.facade, side: THREE.DoubleSide }),
    )
    mesh.castShadow = true
    mesh.receiveShadow = true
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
        new THREE.MeshBasicMaterial({ color: 0x14b8a6, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }),
      ),
    )
    const line = new Buf()
    ribbon(line, ring, 0.7, 0.16, true)
    this.plotGroup.add(new THREE.Mesh(line.geometry(false), new THREE.MeshBasicMaterial({ color: 0x0d9488, side: THREE.DoubleSide })))
    const road = new Buf()
    for (const e of roadEdges) {
      const a = ring[e]
      const b = ring[(e + 1) % ring.length]
      if (a && b) ribbon(road, [a, b], 3, 0.7)
    }
    if (road.pos.length)
      this.plotGroup.add(new THREE.Mesh(road.geometry(false), new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })))
    this.invalidate()
  }

  // ------------------------------------------------------------------------------------- envelope

  /**
   * Floors paid for by the floor area limit are drawn solid; the rest of the allowed shape stays faint.
   * `open` is the ground that must be left clear.
   */
  setEnvelope(slices: Slice[] | null, floorH: number, solidFloors = Infinity, open: MultiPolygon = [], color = 0x14b8a6) {
    this.clear(this.envGroup)
    if (!slices || slices.length === 0) {
      this.invalidate()
      return
    }
    const walls = new Buf()
    const faint = new Buf()
    const roofs = new Buf()
    const lines: number[] = []
    const capLine: number[] = []
    const ground = new Buf()
    for (const p of open) addCap(ground, p, 0.3)
    if (ground.pos.length)
      this.envGroup.add(new THREE.Mesh(ground.geometry(false), new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.75, side: THREE.DoubleSide })))
    for (let i = 0; i < slices.length; i++) {
      const s = slices[i]
      const z0 = i * floorH
      const z1 = (i + 1) * floorH
      for (const r of ringsOf(s.geom)) {
        addWalls(i < solidFloors ? walls : faint, r, z0, z1)
        for (let k = 0; k < r.length; k++) {
          const p = r[k]
          const q = r[(k + 1) % r.length]
          lines.push(p[0], z1, -p[1], q[0], z1, -q[1])
          if (i === solidFloors - 1 && solidFloors < slices.length) capLine.push(p[0], z1 + 0.2, -p[1], q[0], z1 + 0.2, -q[1])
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
        new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }),
      ),
    )
    this.envGroup.add(
      new THREE.Mesh(
        faint.geometry(false),
        new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }),
      ),
    )
    const cg = new THREE.BufferGeometry()
    cg.setAttribute('position', new THREE.Float32BufferAttribute(capLine, 3))
    this.envGroup.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0xffffff })))
    this.envGroup.add(
      new THREE.Mesh(
        roofs.geometry(false),
        new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }),
      ),
    )
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3))
    this.envGroup.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x0f766e, transparent: true, opacity: 0.75 })))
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
    const roof = new Buf()
    const crown: number[] = []
    for (const p of footprint) {
      for (const r of p) {
        addWalls(body, r as Pt[], 0, h, undefined, true, floorH)
        for (let k = 0; k < r.length; k++) {
          const a = r[k]
          const b = r[(k + 1) % r.length]
          crown.push(a[0], h + 0.05, -a[1], b[0], h + 0.05, -b[1])
        }
      }
      addCap(roof, p, h)
    }
    const tint = new THREE.Color(color)
    const walls = new THREE.Mesh(
      body.geometry(false),
      new THREE.MeshStandardMaterial({ color: tint, map: this.facade, roughness: 0.38, metalness: 0.12, side: THREE.DoubleSide }),
    )
    walls.castShadow = true
    walls.receiveShadow = true
    this.designGroup.add(walls)
    const top = new THREE.Mesh(roof.geometry(false), new THREE.MeshStandardMaterial({ color: tint.clone().multiplyScalar(0.8), roughness: 0.7, side: THREE.DoubleSide }))
    top.castShadow = true
    this.designGroup.add(top)
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(crown, 3))
    this.designGroup.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff })))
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
