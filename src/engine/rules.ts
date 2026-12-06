// Rule constants for zone ย.9 and building types. Every number cites its source clause.
// Verified against Royal Gazette / official-hosted text (see RESEARCH.md).

export type BuildingType = 'condo' | 'office'
export type Regime = 'low' | 'high'

export const SRC = {
  zoneFar: 'BMA Plan 2556, Cl.16(1)',
  zoneOsr: 'BMA Plan 2556, Cl.16(2)',
  zoneUse: 'BMA Plan 2556, Cl.16 (prohibited uses)',
  hr: 'MR 33 (2535), Cl.1',
  hrAccess: 'MR 33 (2535), Cl.2',
  hrFire: 'MR 33 (2535), Cl.3',
  hrSetback: 'MR 33 (2535), Cl.4',
  hrFar: 'MR 33 (2535), Cl.5',
  hrOpen: 'MR 33 (2535), Cl.6',
  roadSetback: 'MR 55 (2543), Cl.41',
  height: 'MR 55 (2543), Cl.44',
  heightTwo: 'MR 55 (2543), Cl.45-46',
  side: 'MR 55 (2543), Cl.50',
  openLow: 'MR 55 (2543), Cl.33',
} as const

export const ZONE = {
  id: 'ย.9',
  label: 'Zone ย.9 · Very-high-density residential',
  far: 7,
  osrOfGfa: 0.045,
  permeableShare: 0.5,
  hrFarCap: 10,
  highRiseHeight: 23,
  extraLargeGfa: 10000,
  accessFrontage: 12,
  accessRoadMin: 10,
  accessRoadLarge: 18,
  accessLargeGfa: 30000,
  highRiseSetback: 6,
  lowRiseSideSetback: 3,
  officeCapGfa: 10000, // Cl.16(10): offices > 10,000 m2 need road >= 16 m or station within 500 m
  officeRoadMin: 16,
  stationRadius: 500,
} as const

export interface TypeSpec {
  id: BuildingType
  label: string
  residential: boolean
  floorH: number
  /** MR 33 Cl.6 share of land kept open for a high-rise of this use */
  osLandHigh: number
  /** MR 55 Cl.33 share of the largest floor kept open */
  osLargestFloor: number
  blurb: string
}

export const TYPES: Record<BuildingType, TypeSpec> = {
  condo: {
    id: 'condo',
    label: 'Condominium',
    residential: true,
    floorH: 3.2,
    osLandHigh: 0.3,
    osLargestFloor: 0.3,
    blurb: 'Residential: 30% open space, 3.2 m floors',
  },
  office: {
    id: 'office',
    label: 'Office',
    residential: false,
    floorH: 4.0,
    osLandHigh: 0.1,
    osLargestFloor: 0.1,
    blurb: 'Non-residential: 10% open space, 4.0 m floors, use limits',
  },
}

/** MR 55 Cl.41: setback from the plot edge (assumed = road boundary) for a road of ROW width w metres. */
export function roadSetbackLow(w: number): number {
  if (w < 10) return Math.max(0, 6 - w / 2) // 6 m from the road centre line
  if (w <= 20) return w / 10 // 1/10 of the road width
  return 2
}

export function roadSetbackFor(regime: Regime, w: number): number {
  const base = roadSetbackLow(w)
  return regime === 'high' ? Math.max(ZONE.highRiseSetback, base) : base
}

export function sideSetbackFor(regime: Regime): number {
  return regime === 'high' ? ZONE.highRiseSetback : ZONE.lowRiseSideSetback
}

export interface Toggles {
  roadSetback: boolean
  sideSetback: boolean
  height: boolean
  far: boolean
  openSpace: boolean
}
export const ALL_ON: Toggles = { roadSetback: true, sideSetback: true, height: true, far: true, openSpace: true }

export interface OpenSpaceReq {
  zone: number
  land: number
  floor: number
  required: number
  governing: 'zone' | 'land' | 'floor'
}

/** Required open space = the largest of the three applicable floors. */
export function requiredOpenSpace(
  type: TypeSpec,
  regime: Regime,
  landArea: number,
  gfa: number,
  largestFloor: number,
  tg: Toggles,
): OpenSpaceReq {
  const zone = tg.openSpace ? ZONE.osrOfGfa * gfa : 0
  const land = tg.openSpace && regime === 'high' ? type.osLandHigh * landArea : 0
  const floor = tg.openSpace ? type.osLargestFloor * largestFloor : 0
  const required = Math.max(zone, land, floor)
  const governing = required === zone ? 'zone' : required === land ? 'land' : 'floor'
  return { zone, land, floor, required, governing }
}

export function regimeOf(heightM: number, gfa: number): Regime {
  return heightM >= ZONE.highRiseHeight - 1e-9 || gfa >= ZONE.extraLargeGfa - 1e-9 ? 'high' : 'low'
}
