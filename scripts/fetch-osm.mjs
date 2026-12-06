// Prefetch OpenStreetMap data for the Thonglor / Ekkamai area (zone ย.9 assumption area)
// and store it as compact static JSON in local metres. Run: npm run fetch-data
// Data (c) OpenStreetMap contributors, ODbL.
import { writeFileSync, mkdirSync } from 'node:fs'

const ORIGIN = { lat: 13.732, lon: 100.578 }
const BBOX = { s: 13.724, w: 100.570, n: 13.740, e: 100.586 }
const UA = 'bangkok-plot-feasibility-prefetch/0.1'
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

const M_LAT = 110574
const M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)
const proj = (lat, lon) => [
  Math.round((lon - ORIGIN.lon) * M_LON * 10) / 10,
  Math.round((lat - ORIGIN.lat) * M_LAT * 10) / 10,
]

const bb = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`
const query = `[out:json][timeout:120];
(
  way["building"](${bb});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](${bb});
  node["railway"="station"](${bb});
  node["public_transport"="station"]["railway"](${bb});
);
out geom tags;`

async function run() {
  let lastErr
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length]
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
      })
      if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`)
      return await res.json()
    } catch (e) {
      lastErr = e
      const wait = 8000 * (attempt + 1)
      console.log(`attempt ${attempt + 1} failed (${e.message}); waiting ${wait / 1000}s`)
      await new Promise((r) => setTimeout(r, wait))
    }
  }
  throw lastErr
}

const ROAD_W = {
  motorway: 22, trunk: 20, primary: 18, secondary: 14, tertiary: 11, residential: 8,
  unclassified: 7, service: 5, living_street: 5, motorway_link: 9, trunk_link: 9,
  primary_link: 8, secondary_link: 8, tertiary_link: 7,
}
const LEVEL_H = 3.2
const num = (v) => {
  if (v == null) return null
  const n = parseFloat(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
function buildingHeight(t) {
  const h = num(t.height)
  if (h && h > 0) return { h, est: 0 }
  const lv = num(t['building:levels'])
  if (lv && lv > 0) return { h: Math.round(lv * LEVEL_H * 10) / 10, est: 0, lv: 1 }
  const b = t.building
  let levels = 3
  if (['apartments', 'dormitory'].includes(b)) levels = 8
  else if (['commercial', 'retail', 'office', 'hotel', 'hospital', 'civic', 'public'].includes(b)) levels = 5
  else if (['house', 'detached', 'semidetached_house', 'terrace', 'bungalow'].includes(b)) levels = 2
  else if (['shed', 'garage', 'garages', 'roof', 'carport', 'hut', 'service'].includes(b)) levels = 1
  else if (b === 'residential') levels = 4
  return { h: Math.round(levels * LEVEL_H * 10) / 10, est: 1 }
}

const data = await run()
const buildings = []
const roads = []
const stations = []
for (const el of data.elements) {
  if (el.type === 'node') {
    const t = el.tags || {}
    const kind = t.station || (t.subway === 'yes' ? 'subway' : t.light_rail === 'yes' ? 'light_rail' : t.railway)
    const [x, y] = proj(el.lat, el.lon)
    stations.push({ x, y, n: t['name:en'] || t.name || 'Station', t: kind || 'station' })
    continue
  }
  if (el.type !== 'way' || !el.geometry) continue
  const t = el.tags || {}
  const pts = el.geometry.map((g) => proj(g.lat, g.lon))
  if (t.building) {
    if (pts.length < 4) continue
    const { h, est } = buildingHeight(t)
    // drop closing duplicate vertex
    const ring = pts.slice(0, -1)
    buildings.push({ p: ring.flat(), h, e: est })
  } else if (t.highway) {
    const w = num(t.width) || (num(t.lanes) ? num(t.lanes) * 3.2 : null) || ROAD_W[t.highway] || 6
    roads.push({ k: t.highway, w, p: pts.flat(), n: t['name:en'] || t.name || '' })
  }
}

const out = {
  origin: ORIGIN,
  bbox: BBOX,
  fetched: new Date().toISOString(),
  attribution: '© OpenStreetMap contributors (ODbL)',
  counts: { buildings: buildings.length, roads: roads.length, stations: stations.length },
  buildings,
  roads,
  stations,
}
mkdirSync('public/data', { recursive: true })
writeFileSync('public/data/site.json', JSON.stringify(out))
const withTag = buildings.filter((b) => !b.e).length
console.log(out.counts, `buildings with measured height/levels: ${withTag}`)
