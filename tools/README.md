# Building the map areas

The game loads one area of the city at a time from `../regions/`. These scripts make those files from OpenStreetMap data. Run every command from this `tools` folder.

1. **Download the OpenStreetMap data** (about 3 minutes, 159 MB, into `work/osm/`). Skip this if `work/osm/` already has `p00.json` … `p33.json` and `air.json`.

   ```bash
   ./big_fetch.sh && ./big_air.sh
   ```

   Then the water (rivers, lakes, ponds, canals, streams and drains) into `work/osm/water.json`, with the Overpass query in `water_fetch.sh`:

   ```bash
   ./water_fetch.sh
   ```

   Then the real building outlines from Google Open Buildings v3 (tile `3b1`, a 1.6 GB stream, about 10 minutes). Only the district is kept, in `work/osm/openbuildings.csv` (about 100 MB, 695,000 buildings):

   ```bash
   curl -s -A "three-js-demo/1.0" https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_4_gzip/3b1_buildings.csv.gz | gunzip | python3 -I ob_filter.py work/osm/openbuildings.csv
   ```

2. **Plan the areas.** This splits the map (lat 8.38–8.63, lon 76.86–77.10) into areas of about 30,000 buildings each (counting a 400 m margin), names them, and cuts the data for each one into `work/areas/raw/`.

   ```bash
   python3 -I plan_regions.py
   ```

3. **Build the areas** (about 4 minutes, 4 at a time). To build just one area, use `python3 -I run_region.py a35`.

   ```bash
   ./run_all.sh
   ```

4. **Copy them into the game.** This also writes `../regions/index.json`. `--city` is needed to copy the city areas: without it only the areas beyond the city are copied, so a rebuild in `work/areas` never overwrites the released city files by accident (they carry later touches, such as town names).

   ```bash
   python3 -I make_index.py --city
   ```

5. **Rebuild the single file**, from the CityLife folder:

   ```bash
   python3 trivandrum-bus/build_single.py
   ```

## The scripts

- **`build_region.py`:** builds one area. It produces:
  - roads and buildings: OpenStreetMap's, then Google Open Buildings outlines wherever OpenStreetMap has none (nothing is invented);
  - rivers, lakes, ponds, canals, streams and drains;
  - the sea from the coastline, the beach, fields and woods;
  - the airport (runways, taxiways, aprons and stands);
  - real shop names (chain brands left out), bus stops and labels.
- **`post_lm.py`:** adds the outlines of the hand-built landmarks: the station, KSRTC terminal, Napier Museum, zoo, palaces and the Assembly. It also removes the generic blocks standing on them.
- **`zoo/zoo.json`:** extra zoo data used by `post_lm.py`.

The data comes from © OpenStreetMap contributors, under the ODbL licence, and Google Open Buildings, under CC BY 4.0.

## City map for the big map

After any area file changes, run `python3 tools/build_citymap.py` to rebuild `regions/city.json`: places and main roads of the whole city (search, teleport and directions), plus its water for the big map: sea, lakes and sand polygons cut to each area's cell, rivers 5 m or wider, and one open-ocean polygon built from the most seaward shore point every 250 m along the coast. `build_single.py` packs it into the single file.

## Areas beyond the city (Ponmudi, Neyyar Dam and Amboori, Varkala)

These areas follow real roads out of the city: a75–a89 up to Ponmudi, then Kattakada to Neyyar Dam and on to Amboori, and the coast road to Varkala. They carry a height grid, so the game bends the ground, roads and everything on them over the real land.

1. OpenStreetMap for the corridor, into `work/osm_<name>/`:
   - Ponmudi: `bash tools/ponmudi_fetch.sh`
   - others: `bash tools/fetch_corridor.sh neyyar 8.45 77.06 8.60 77.26 2` and `bash tools/fetch_corridor.sh varkala 8.55 76.66 8.80 76.92 3`
2. Heights (Terrain Tiles on AWS), a 20 m grid: `python3 -I tools/dem_fetch.py` for Ponmudi (`work/dem/dem.json`); `python3 -I tools/dem_fetch.py neyyar 8.42 77.05 8.63 77.29` and `... varkala 8.52 76.63 8.83 76.94` for the others (`work/dem/dem_<name>.json`). The sea is kept at sea level.
3. `python3 -I tools/ob_filter.py S W N E --skip-city`: Google Open Buildings outside the city box, into `work/osm/openbuildings_wide.csv` (it covers all three corridors).
4. `python3 -I tools/plan_extra.py <name>`, in the order ponmudi, neyyar, varkala: finds the roads, lays 3 km areas along them on whichever side of the city they leave (never over an area already there), cuts the data for each, adds the height grid (relative to where the road leaves the city, eased in over the first 2 km) and any hairpin bends. Writes `work/areas/plan_<name>.json`.
5. `run_region.py` for each new area, then `make_index.py` (it sets every area's wall flags from the whole list) and `build_citymap.py`.

A new road is a new entry in `CORR` in `plan_extra.py`, with its own fetch box and elevation box. Dams (`waterway=dam`) and cliffs (`natural=cliff`) are kept by `build_region.py` and drawn by the game.
