# Research notes: Bangkok plot feasibility tool

Status: legal core verified against Royal Gazette / official-hosted text (2026-12-06/07).
Primary text was downloaded and read directly; secondary sources were used only to find it.

## Verified rules (primary text)

### Zone ย.9 (Very-high-density residential, inner city, mass-transit catchment)
Source: Ministerial Regulation enforcing the Bangkok Comprehensive Plan B.E. 2556,
Royal Gazette vol. 130 part 41 ก, 16 May 2556, **Clause 16**
(https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf, Gazette p.35).
- FAR (total floor area / land) **≤ 7 : 1**. Applies to the parcel family: if the land was
  subdivided or transferred, the combined FAR of all resulting parcels must still be ≤ 7:1.
- Open space **≥ 4.5% of total floor area** (NOTE: relative to GFA, not land), and never below
  the minimum open space under the building-control law. **≥ 50% of that open space must be
  permeable for planting.**
- For comparison (same document): ย.8 = 6:1 and 5%; ย.10 = 8:1.
- Clause 36: where a use is allowed only "on a road", road ROW minimums apply (10/12/16/30 m)
  with a 12 m (or 16, 30) frontage requirement, within 200/300/500 m of the junction.
- Clause 37: "within 500 m of a station" is measured from the platform boundary.
- No height limit appears in the zoning clause itself; height comes from the building-control rules.

### Building Control: high-rise rules (MR No. 33, B.E. 2535, as amended)
Source: https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf
- High-rise = occupiable building **≥ 23.00 m** (ground to roof slab; gable: to wall top of top floor).
- Extra-large building = **≥ 10,000 m²** GFA.
- Cl.2 site access: a side of the plot **≥ 12 m** wide touching a public road with ROW **≥ 10 m**,
  continuous to another ≥ 10 m road, for total GFA ≤ 30,000 m². Over 30,000 m²: **18 m** ROW.
- Cl.3: **≥ 6 m** wide clear paved fire-access around the building.
- Cl.4: outermost part of the building, **above and below ground**, **≥ 6 m** from neighbour
  boundary and from public road (foundations excluded).
- Cl.5: FAR **≤ 10 : 1** (on the site used for the building).
- Cl.6: residential high-rise open space **≥ 30% of the site area**; non-residential 10%;
  mixed uses with residential follow 30%.
- Cl.1 definitions: "open space" = area free of roof/structure (may include pools, parking
  outside buildings, structures not over 1.20 m high with no cover above).

### Building Control: general rules (MR No. 55, B.E. 2543)
Source: https://thaicondo.or.th/wp-content/uploads/2019/05/5_กฎกระทรวง-ฉบับที่-55-พ.ศ.-2543.pdf
- Cl.41 road setback (buildings > 2 storeys or > 8 m, and commercial etc.):
  - road < 10 m wide: **≥ 6 m from road centre line**
  - 10 to 20 m: **≥ 1/10 of road width from the road boundary**
  - > 20 m: **≥ 2 m from the road boundary**
  - road < 6 m (any building): ≥ 3 m from centre line.
- Cl.44 height: at any point, height **≤ 2 x horizontal distance** to the nearest opposite road
  boundary (perpendicular). Height measured vertically from road/ground level to the highest part.
- Cl.45: building between two roads of different width, roads ≤ 60 m apart and frontage on the
  wider road ≤ 60 m: use the **wider** road for the 2x rule.
- Cl.46: corner building on two unequal roads: 2x rule against the wider road; length along
  the narrower road ≤ 60 m.
- Cl.50 side/rear: wall with windows/doors/vents/balcony: ≤ 9 m tall → **≥ 2 m** from boundary;
  9 to < 23 m → **≥ 3 m**. Taller (≥ 23 m) is governed by MR 33 Cl.4 (6 m).
- Cl.33(1): residential building must have open space ≥ 30% of its largest floor.
- Cl.43: canopy/projections over setback zones ≥ 3.25 m above pavement.

## How the rules combine (design decisions to record in the one-pager)
1. A tall condo (≥ 23 m) is a "high-rise": **6 m setback all round** wins over the 2/3 m side
   rule and over the road setback unless the road setback is larger.
   Road setback = max(MR 33 Cl.4 6 m from road line, MR 55 Cl.41 value).
2. **Open space has two floors:** 30% of land (MR 33) vs 4.5% of GFA (zone). At FAR 7 the zone
   rule is 0.045 x 7 = **31.5% of land**, so the zone rule governs at full FAR; at lower FAR the
   30% building-law floor governs. The tool must compute max of the two, and ≥ 50% of it permeable.
3. **Height cap is geometric:** h(x) ≤ 2 x distance to the opposite road boundary, so the
   envelope top is a sloped surface, not a flat cap. Road width + which edge fronts it drives it.
4. FAR 7 and the 10:1 high-rise ceiling both apply; the lower governs (7).
5. Site-access conditions (12 m frontage on ≥ 10 m ROW) are a pass/fail check, not a geometry rule.

## Unresolved (state as assumptions)
- Exact ย.9 parcels: the zone map (ย.9-1 to ย.9-30) is a GIS layer; I have not obtained it.
  Zone must be an explicit user/zone-area assumption unless the map polygons are sourced.
- BMA Building Control Ordinance B.E. 2544: not read. May add local rules; flag in one-pager.
- A 4th revision of the plan is reported to be in public posting (to 9 Nov 2026); unconfirmed.
  Tool targets the 2556 plan currently in force.
- FAR bonuses (e.g. public-benefit exchanges): not researched; exclude and say so.
- Road ROW width is a user input; real ROW data is not available from OSM reliably.
- Whether "road width" in Cl.41/44 means ROW (boundary to boundary): taken as ROW width.

## Site data finding
- OSM, ~1.2 km box around Thonglor (13.724-13.734 N, 100.573-100.585 E):
  **1,363 buildings; only 4 have `height`, 49 have `building:levels`** (~4%).
- Consequence: building heights must be estimated and labelled as estimates (or supplemented
  from another open dataset), never presented as measured.
- Overpass needs an honest User-Agent and backoff (rate-limited, returned 406/502 otherwise).
  Prefetch once into static GeoJSON; do not call it at demo time.

## Access notes
- webportal.bangkok.go.th returned 403 to scripted download; did not circumvent. The Gazette copy
  hosted on download.asa.or.th is the same published text and downloaded normally.

## Other candidates' public repos
Several public GitHub repos solving the same brief exist. Not opened, not used.
