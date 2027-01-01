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

4. **Copy them into the game.** This also writes `../regions/index.json`.

   ```bash
   python3 -I make_index.py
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

After any area file changes, run `python3 tools/build_citymap.py` to rebuild `regions/city.json` (places and main roads of the whole city, used for search, teleport and directions). `build_single.py` packs it into the single file.
