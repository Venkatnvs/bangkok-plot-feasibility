import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { toLocal, toLonLat, ORIGIN, type Pt } from '../lib/proj'
import type { Station } from '../engine/analyze'

export interface MapProps {
  plot: Pt[]
  roadEdges: number[]
  roadWidths: Record<number, number>
  mode: 'edit' | 'draw'
  invalid: boolean
  stations: Station[]
  focusKey: number
  onChange: (ring: Pt[]) => void
  onInsert: (edge: number, pt: Pt) => void
  onRemove: (vertex: number) => void
  onToggleEdge: (edge: number) => void
  onDraw: (ring: Pt[]) => void
  onCancelDraw: () => void
  /** bump to close the shape being drawn */
  finishKey: number
  onDraftCount: (n: number) => void
}

maplibregl.setWorkerUrl(workerUrl)

const empty = (): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [] })

function plotFc(plot: Pt[], roadEdges: number[], invalid: boolean) {
  const ll = plot.map((p) => toLonLat(p[0], p[1]))
  const poly: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: plot.length >= 3 ? [{ type: 'Feature', properties: { invalid }, geometry: { type: 'Polygon', coordinates: [[...ll, ll[0]]] } }] : [],
  }
  const edges: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: ll.map((a, i) => ({
      type: 'Feature',
      properties: { idx: i, road: roadEdges.includes(i) ? 1 : 0 },
      geometry: { type: 'LineString', coordinates: [a, ll[(i + 1) % ll.length]] },
    })),
  }
  const verts: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: ll.map((a, i) => ({ type: 'Feature', properties: { idx: i }, geometry: { type: 'Point', coordinates: a } })),
  }
  const mids: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: ll.map((a, i) => {
      const b = ll[(i + 1) % ll.length]
      return { type: 'Feature', properties: { idx: i }, geometry: { type: 'Point', coordinates: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] } }
    }),
  }
  return { poly, edges, verts, mids }
}

export function MapView(props: MapProps) {
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const ready = useRef(false)
  const P = useRef(props)
  P.current = props
  const draft = useRef<Pt[]>([])
  const drag = useRef<{ idx: number } | null>(null)
  const raf = useRef(0)
  const pending = useRef<Pt[] | null>(null)
  const labels = useRef<maplibregl.Marker[]>([])
  const stationMarkers = useRef<maplibregl.Marker[]>([])
  const userMoved = useRef(false)
  const finishRef = useRef<() => void>(() => {})

  // ---- create map once
  useEffect(() => {
    const map = new maplibregl.Map({
      container: host.current!,
      center: [ORIGIN.lon, ORIGIN.lat],
      zoom: 17,
      maxZoom: 19,
      minZoom: 12,
      doubleClickZoom: false,
      attributionControl: { compact: true },
      style: {
        version: 8,
        sources: {
          base: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            maxzoom: 19,
            attribution: '© OpenStreetMap contributors',
          },
        },
        layers: [{ id: 'base', type: 'raster', source: 'base' }],
      },
    })
    mapRef.current = map
    const ro = new ResizeObserver(() => {
      map.resize()
      if (!userMoved.current && ready.current) fit(false)
    })
    ro.observe(host.current!)
    map.on('dragstart', () => (userMoved.current = true))
    map.on('wheel', () => (userMoved.current = true))
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')

    map.on('load', () => {
      for (const id of ['plot', 'edges', 'verts', 'mids', 'draft']) map.addSource(id, { type: 'geojson', data: empty() })
      map.addLayer({
        id: 'plot-fill',
        type: 'fill',
        source: 'plot',
        paint: { 'fill-color': ['case', ['get', 'invalid'], '#ef4444', '#14b8a6'], 'fill-opacity': 0.22 },
      })
      map.addLayer({
        id: 'edges-line',
        type: 'line',
        source: 'edges',
        layout: { 'line-cap': 'round' },
        paint: {
          'line-color': ['case', ['==', ['get', 'road'], 1], '#f59e0b', '#0f766e'],
          'line-width': ['case', ['==', ['get', 'road'], 1], 6, 3],
        },
      })
      map.addLayer({ id: 'edges-hit', type: 'line', source: 'edges', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 18 } })
      map.addLayer({
        id: 'mids',
        type: 'circle',
        source: 'mids',
        paint: { 'circle-radius': 4.5, 'circle-color': '#ffffff', 'circle-stroke-color': '#0f766e', 'circle-stroke-width': 1.5, 'circle-opacity': 0.9 },
      })
      map.addLayer({
        id: 'verts',
        type: 'circle',
        source: 'verts',
        paint: { 'circle-radius': 7, 'circle-color': '#ffffff', 'circle-stroke-color': '#0f766e', 'circle-stroke-width': 3 },
      })
      map.addLayer({ id: 'draft-line', type: 'line', source: 'draft', filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#0f766e', 'line-width': 3, 'line-dasharray': [2, 1.5] } })
      map.addLayer({
        id: 'draft-pts',
        type: 'circle',
        source: 'draft',
        filter: ['==', '$type', 'Point'],
        paint: { 'circle-radius': 6, 'circle-color': '#14b8a6', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
      })

      const flush = () => {
        raf.current = 0
        if (pending.current) {
          P.current.onChange(pending.current)
          pending.current = null
        }
      }
      const queue = (ring: Pt[]) => {
        pending.current = ring
        if (!raf.current) raf.current = requestAnimationFrame(flush)
      }

      const startDrag = (idx: number) => {
        drag.current = { idx }
        map.dragPan.disable()
        map.getCanvas().style.cursor = 'grabbing'
      }
      map.on('mousedown', 'verts', (e) => {
        if (P.current.mode !== 'edit') return
        e.preventDefault()
        startDrag(e.features![0].properties!.idx as number)
      })
      map.on('mousedown', 'mids', (e) => {
        if (P.current.mode !== 'edit') return
        e.preventDefault()
        const edge = e.features![0].properties!.idx as number
        const pt = toLocal(e.lngLat.lng, e.lngLat.lat)
        const a = P.current.plot[edge]
        const b = P.current.plot[(edge + 1) % P.current.plot.length]
        P.current.onInsert(edge, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
        void pt
        startDrag(edge + 1)
      })
      map.on('mousemove', (e) => {
        if (!drag.current) return
        const ring = P.current.plot.map((p) => [p[0], p[1]] as Pt)
        ring[drag.current.idx] = toLocal(e.lngLat.lng, e.lngLat.lat)
        queue(ring)
      })
      const endDrag = () => {
        if (!drag.current) return
        drag.current = null
        map.dragPan.enable()
        map.getCanvas().style.cursor = ''
      }
      map.on('mouseup', endDrag)

      // fingers: the same dragging as the mouse, with a bigger area to catch a dot
      const dotAt = (pt: maplibregl.Point, layer: string) =>
        map.queryRenderedFeatures([[pt.x - 16, pt.y - 16], [pt.x + 16, pt.y + 16]], { layers: [layer] })[0]
      map.on('touchstart', (e) => {
        if (P.current.mode !== 'edit' || e.points.length !== 1) return
        const v = dotAt(e.point, 'verts')
        const m = v ? null : dotAt(e.point, 'mids')
        if (!v && !m) return
        e.preventDefault()
        if (v) return startDrag(v.properties!.idx as number)
        const edge = m!.properties!.idx as number
        const a = P.current.plot[edge]
        const b = P.current.plot[(edge + 1) % P.current.plot.length]
        P.current.onInsert(edge, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
        startDrag(edge + 1)
      })
      map.on('touchmove', (e) => {
        if (!drag.current) return
        e.preventDefault()
        const ring = P.current.plot.map((p) => [p[0], p[1]] as Pt)
        ring[drag.current.idx] = toLocal(e.lngLat.lng, e.lngLat.lat)
        queue(ring)
      })
      map.on('touchend', endDrag)
      map.on('touchcancel', endDrag)
      map.getCanvas().addEventListener('mouseleave', endDrag)

      map.on('dblclick', 'verts', (e) => {
        if (P.current.mode !== 'edit') return
        e.preventDefault()
        P.current.onRemove(e.features![0].properties!.idx as number)
      })
      map.on('click', 'edges-hit', (e) => {
        if (P.current.mode !== 'edit') return
        const hitV = map.queryRenderedFeatures(e.point, { layers: ['verts', 'mids'] })
        if (hitV.length) return
        P.current.onToggleEdge(e.features![0].properties!.idx as number)
      })
      for (const l of ['verts', 'mids', 'edges-hit']) {
        map.on('mouseenter', l, () => {
          if (P.current.mode === 'edit' && !drag.current) map.getCanvas().style.cursor = l === 'edges-hit' ? 'pointer' : 'grab'
        })
        map.on('mouseleave', l, () => {
          if (!drag.current) map.getCanvas().style.cursor = ''
        })
      }

      // ---- drawing mode
      const finish = () => {
        const d = draft.current
        if (d.length >= 3) P.current.onDraw(d.map((p) => [p[0], p[1]] as Pt))
        draft.current = []
        renderDraft()
      }
      finishRef.current = finish
      const renderDraft = () => {
        P.current.onDraftCount(draft.current.length)
        const d = draft.current.map((p) => toLonLat(p[0], p[1]))
        const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
        if (d.length >= 2) fc.features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: d } })
        d.forEach((c) => fc.features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } }))
        ;(map.getSource('draft') as maplibregl.GeoJSONSource).setData(fc)
      }
      map.on('click', (e) => {
        if (P.current.mode !== 'draw') return
        const pt = toLocal(e.lngLat.lng, e.lngLat.lat)
        const d = draft.current
        if (d.length >= 3) {
          const f = map.project(toLonLat(d[0][0], d[0][1]))
          if (Math.hypot(f.x - e.point.x, f.y - e.point.y) < 14) return finish()
        }
        d.push(pt)
        renderDraft()
      })
      map.on('dblclick', (e) => {
        if (P.current.mode !== 'draw') return
        e.preventDefault()
        const d = draft.current
        if (d.length >= 2) {
          const a = d[d.length - 1]
          const b = d[d.length - 2]
          if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5) d.pop()
        }
        finish()
      })
      const onKey = (ev: KeyboardEvent) => {
        if (P.current.mode !== 'draw') return
        if (ev.key === 'Enter') finish()
        if (ev.key === 'Escape') {
          draft.current = []
          renderDraft()
          P.current.onCancelDraw()
        }
        if (ev.key === 'Backspace') {
          draft.current.pop()
          renderDraft()
        }
      }
      window.addEventListener('keydown', onKey)
      ;(map as unknown as { _kd: () => void })._kd = () => window.removeEventListener('keydown', onKey)

      ready.current = true
      sync()
      fit()
    })

    return () => {
      ;(map as unknown as { _kd?: () => void })._kd?.()
      cancelAnimationFrame(raf.current)
      ro.disconnect()
      map.remove()
      mapRef.current = null
      finishRef.current = () => {}
      ready.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function fit(animate = true) {
    const map = mapRef.current
    const pl = P.current.plot
    if (!map || pl.length < 3) return
    const ll = pl.map((p) => toLonLat(p[0], p[1]))
    const b = new maplibregl.LngLatBounds(ll[0], ll[0])
    ll.forEach((c) => b.extend(c))
    map.fitBounds(b, { padding: { top: 150, bottom: 90, left: window.innerWidth >= 1024 ? 340 : 40, right: 40, ...(window.innerWidth >= 1024 ? {} : { top: 40, bottom: 50 }) }, maxZoom: 18, duration: animate ? 500 : 0 })
  }

  function sync() {
    const map = mapRef.current
    if (!map || !ready.current) return
    const p = P.current
    // hide the old plot while a new one is being drawn
    const fc = plotFc(p.mode === 'draw' ? [] : p.plot, p.roadEdges, p.invalid)
    ;(map.getSource('plot') as maplibregl.GeoJSONSource).setData(fc.poly)
    ;(map.getSource('edges') as maplibregl.GeoJSONSource).setData(fc.edges)
    ;(map.getSource('verts') as maplibregl.GeoJSONSource).setData(p.mode === 'edit' ? fc.verts : empty())
    ;(map.getSource('mids') as maplibregl.GeoJSONSource).setData(p.mode === 'edit' ? fc.mids : empty())
    // edge labels
    const n = p.mode === 'draw' ? 0 : p.plot.length
    while (labels.current.length > n) labels.current.pop()!.remove()
    while (labels.current.length < n) {
      const el = document.createElement('div')
      el.classList.add('edge-label')
      labels.current.push(new maplibregl.Marker({ element: el }).setLngLat([ORIGIN.lon, ORIGIN.lat]).addTo(map))
    }
    p.plot.slice(0, n).forEach((a, i) => {
      const b = p.plot[(i + 1) % n]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const m = labels.current[i]
      const [lon, lat] = toLonLat((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
      m.setLngLat([lon, lat])
      const el = m.getElement()
      const road = p.roadEdges.includes(i)
      el.classList.toggle('road', road)
      el.textContent = road ? `ROAD ${p.roadWidths[i] ?? ''} m · ${len.toFixed(1)} m` : `${len.toFixed(1)} m`
      el.style.display = p.mode === 'draw' || n < 3 ? 'none' : ''
    })
  }

  useEffect(() => {
    sync()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.plot, props.roadEdges, props.roadWidths, props.mode, props.invalid])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    map.getCanvas().style.cursor = props.mode === 'draw' ? 'crosshair' : ''
    if (props.mode !== 'draw') {
      draft.current = []
      P.current.onDraftCount(0)
      if (ready.current) (map.getSource('draft') as maplibregl.GeoJSONSource).setData(empty())
    }
  }, [props.mode])

  useEffect(() => {
    if (props.focusKey > 0) {
      userMoved.current = false
      fit()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focusKey])

  useEffect(() => {
    if (props.finishKey > 0) finishRef.current()
  }, [props.finishKey])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    stationMarkers.current.forEach((m) => m.remove())
    stationMarkers.current = props.stations.map((s) => {
      const el = document.createElement('div')
      el.className = 'station-pin'
      el.title = s.n
      el.textContent = 'M'
      const [lon, lat] = toLonLat(s.x, s.y)
      return new maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(map)
    })
  }, [props.stations])

  return <div ref={host} className="map-host" />
}
