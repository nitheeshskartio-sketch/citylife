#!/bin/bash
cd "$(dirname "$0")" && mkdir -p work/osm && cd work/osm
B="(8.46,76.90,8.50,76.94)"
Q="[out:json][timeout:120];(way[\"aeroway\"]$B;relation[\"aeroway\"]$B;node[\"aeroway\"]$B;);out geom;"
curl -s -m 150 -A "three-js-demo/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o air.json
python3 -I -c "
import json,collections;d=json.load(open('air.json'))
c=collections.Counter((e['type'],e.get('tags',{}).get('aeroway')) for e in d['elements']);print(c)
for e in d['elements']:
  t=e.get('tags',{})
  if t.get('aeroway') in ('terminal','aerodrome','runway','hangar'): print(e['type'],e['id'],t.get('aeroway'),t.get('name'),t.get('ref'),len(e.get('geometry',[]) or []))"
