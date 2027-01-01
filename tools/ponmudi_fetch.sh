#!/bin/bash
# the road up to Ponmudi: OpenStreetMap north of the city map (lat 8.625-8.785, lon 76.99-77.16) in 2x2 pieces, and its water, into work/osm_pon/
cd "$(dirname "$0")" && mkdir -p work/osm_pon && cd work/osm_pon
S=8.625; W=76.99; DL=0.08; DN=0.085
for i in 0 1; do for j in 0 1; do
  f=q$i$j.json; [ -s $f ] && python3 -I -c "import json,sys;json.load(open('$f'))" 2>/dev/null && continue
  s=$(python3 -c "print(round($S+$i*$DL,4))"); n=$(python3 -c "print(round($S+($i+1)*$DL,4))")
  w=$(python3 -c "print(round($W+$j*$DN,4))"); e=$(python3 -c "print(round($W+($j+1)*$DN,4))")
  B="($s,$w,$n,$e)"
  Q="[out:json][timeout:180];(way[\"highway\"~\"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|pedestrian|track)\$\"]$B;way[\"building\"]$B;way[\"landuse\"~\"^(railway|grass|recreation_ground|cemetery|forest|farmland|meadow|plantation|orchard)\$\"]$B;way[\"leisure\"~\"^(park|stadium|pitch|garden)\$\"]$B;way[\"natural\"~\"^(water|wood|scrub|wetland|grassland|bare_rock)\$\"]$B;way[\"waterway\"~\"^(river|canal|riverbank)\$\"]$B;way[\"amenity\"]$B;way[\"tourism\"]$B;way[\"shop\"]$B;);out geom;(node[\"shop\"]$B;node[\"amenity\"]$B;node[\"tourism\"]$B;node[\"highway\"~\"^(bus_stop|traffic_signals)\$\"]$B;node[\"place\"]$B;node[\"historic\"]$B;node[\"natural\"~\"^(peak|waterfall|viewpoint)\$\"]$B;);out;"
  for try in 1 2 3; do
    curl -s -m 200 -A "three-js-demo/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o $f
    python3 -I -c "import json;d=json.load(open('$f'));print('$f',len(d['elements']))" 2>/dev/null && break
    echo "$f retry $try"; sleep 30
  done
  sleep 6
done; done
B="(8.625,76.99,8.785,77.16)"
Q="[out:json][timeout:240];(relation[\"natural\"=\"water\"]$B;relation[\"waterway\"=\"riverbank\"]$B;relation[\"waterway\"~\"^(river|canal)\$\"]$B;way[\"waterway\"~\"^(river|stream|canal)\$\"]$B;way[\"natural\"=\"water\"]$B;);out geom;"
[ -s water.json ] || curl -s -m 280 -A "three-js-demo/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o water.json
python3 -I -c "import json;print('water.json', len(json.load(open('water.json'))['elements']))"
echo ALL-DONE
