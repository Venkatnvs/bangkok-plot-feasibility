# Bangkok plot feasibility: what can I build here?

**Live:** https://venkatnvs.github.io/bangkok-plot-feasibility/

A browser tool for a Bangkok plot owner. Draw a plot on the map (any shape), mark the road it faces, pick a building type, and see:

- the rules that apply (FAR, open space, setbacks, height), each with its legal source and an on/off switch;
- the buildable envelope in 3D, following the real plot outline, with each rule visibly changing it;
- at least two concept designs, each with a pass/fail checklist, shown among the real surrounding buildings and roads.

Zone covered: **ย.9 (very-high-density residential, Thonglor / Watthana)**. Building types: **condominium** and **office**.

## Run it

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # 61 unit tests for the rules and geometry engine
npm run build     # static site in dist/
```

It is a static site with no backend, login or API keys. Serve `dist/` from any static host (nginx, Netlify, Vercel, GitHub Pages).

## Stack

| Concern | Choice |
|---|---|
| App | React 18 + TypeScript + Vite, Tailwind CSS, lucide icons |
| 2D plan | MapLibre GL JS, custom draw/drag/insert/remove corners, click an edge to mark the road |
| 3D | Three.js, rendered on demand |
| Geometry | `polygon-clipping` (union/intersection/difference), local metric projection |
| Rules engine | Pure TypeScript in `src/engine/`, unit-tested with Vitest |
| Surroundings | OpenStreetMap, fetched once into `public/data/site.json` by `scripts/fetch-osm.mjs` |
| Base map | OpenStreetMap raster tiles |

A guide character, Bo, explains each step in plain words. After you draw a plot the app moves to 3D and shows the resulting building first, then explains the land, the allowed space, why it has that shape and the checks it passes. The walkthrough speaks (browser speech, with a mute button) and moves on by itself, with a pause button.

Everything updates live as you drag a corner; the shareable link stores the whole state in the URL hash.

## How the rules combine

See `RESEARCH.md` for clause-by-clause sources. In short:

- **FAR** at most 7:1 (zone), and at most 10:1 for a high-rise.
- **High-rise** means 23 m or taller, or 10,000 m² or more of floor area. Otherwise the low-rise rules apply.
- **Setbacks** are per edge. Road edges follow the road width (under 10 m: 6 m from the centre line; 10–20 m: one-tenth of the width; over 20 m: 2 m). Side and rear edges are 2 m (up to 9 m tall) or 3 m (9–23 m). A high-rise needs 6 m from every boundary.
- **Height** is at most twice the distance to the opposite road boundary, so the top of the envelope slopes. The wider road governs where two roads front the plot.
- **Open space** is the largest of 4.5% of floor area, 30% (residential high-rise) or 10% (non-residential) of the land, and 30% / 10% of the largest floor. At least half must be planted.
- **High-rise access** needs a plot edge of at least 12 m on a road of at least 10 m.
- **Offices** over 10,000 m² need a road of 16 m or more, or a station within 500 m.

The envelope is computed floor by floor: each floor slice is the plot minus the setback strips, clipped by the height slope. Concept designs are searched over floor count and footprint inset, then evaluated by an independent checker, so the +/− floor steppers can make a check fail honestly.

Floor area and open space show on the same shape: floors the floor area limit pays for are drawn solid and the rest faint, the ground that must stay open is green, and floors are cut back if they would cover it. Where fewer than two massings fit, a shorter version of the best one is added.

## Assumptions and limits (stated, not hidden)

- The green strip shows **how much** ground must stay open, not where. The rules fix the amount; it is drawn around the edge because setbacks already keep that ground clear.
- Concept floor plates are at least about 6 m wide, enough for one row of rooms and a corridor. This is a design assumption, not a legal minimum, and it lets narrow plots get an option.
- If a mapped street runs through the drawn plot, the answer is replaced by a warning. Private lanes and footpaths are ignored, and OSM can be incomplete, so this is not a title or boundary check.
- No official ย.9 zone-map polygons were available, so the whole data area is treated as ย.9. The zone is a fixed assumption, not detected from the drawn plot.
- The road width is a user input (default taken from the OpenStreetMap drawn width). OSM carries no legal right-of-way width. Confirm it on site.
- Building heights from OSM are mostly estimated (only about 3% have a mapped height) and are labelled as estimates.
- FAR bonuses (for example public benefit) and the BMA Building Control Ordinance B.E. 2544 details are not modelled.
- The station position approximates the platform.
- This is a feasibility sketch, not legal advice or a permit check.

## Layout

```
src/engine/   rules, setbacks, envelope, designs, analysis (pure TS + tests)
src/lib/      projection, site data, plot operations, URL state, 3D scene
src/components/  MapView, Scene3DView, Panel, Designs, Guide
scripts/      fetch-osm.mjs (one-off OSM prefetch)
RESEARCH.md   verified rules with sources and open questions
```

Map data © OpenStreetMap contributors.
