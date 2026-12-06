// Local metric projection around the data origin (equirectangular; error is negligible over ~2 km).
export const ORIGIN = { lat: 13.732, lon: 100.578 }
const M_LAT = 110574
const M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)

export type Pt = [number, number]

export const toLocal = (lon: number, lat: number): Pt => [(lon - ORIGIN.lon) * M_LON, (lat - ORIGIN.lat) * M_LAT]
export const toLonLat = (x: number, y: number): [number, number] => [ORIGIN.lon + x / M_LON, ORIGIN.lat + y / M_LAT]
