#!/bin/bash
# every river, lake, pond, canal, stream and drain of the district (water relations included), into work/osm/water.json
cd "$(dirname "$0")" && mkdir -p work/osm && cd work/osm
B="(8.38,76.86,8.63,77.10)"
Q="[out:json][timeout:240];(relation[\"natural\"=\"water\"]$B;relation[\"waterway\"=\"riverbank\"]$B;relation[\"waterway\"~\"^(river|canal)\$\"]$B;way[\"waterway\"~\"^(stream|drain|ditch)\$\"]$B;way[\"natural\"=\"water\"]$B;);out geom;"
curl -s -m 280 -A "three-js-demo/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o water.json
python3 -I -c "import json;print('water.json', len(json.load(open('water.json'))['elements']))"
