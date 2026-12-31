#!/bin/bash
# fetch the wider Trivandrum area from Overpass in 4x4 pieces
cd "$(dirname "$0")" && mkdir -p work/osm && cd work/osm
S=8.38; W=76.86; DL=0.0625; DN=0.06
for i in 0 1 2 3; do for j in 0 1 2 3; do
  f=p$i$j.json; [ -s $f ] && python3 -I -c "import json,sys;json.load(open('$f'))" 2>/dev/null && continue
  s=$(python3 -c "print(round($S+$i*$DL,4))"); n=$(python3 -c "print(round($S+($i+1)*$DL,4))")
  w=$(python3 -c "print(round($W+$j*$DN,4))"); e=$(python3 -c "print(round($W+($j+1)*$DN,4))")
  B="($s,$w,$n,$e)"
  Q="[out:json][timeout:180];(way[\"highway\"~\"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|pedestrian)\$\"]$B;way[\"building\"]$B;way[\"railway\"~\"^(rail|platform)\$\"]$B;way[\"landuse\"~\"^(railway|grass|recreation_ground|cemetery|forest|farmland|meadow)\$\"]$B;way[\"leisure\"~\"^(park|stadium|pitch|garden|golf_course)\$\"]$B;way[\"natural\"~\"^(water|beach|sand|wood|scrub|coastline|wetland)\$\"]$B;way[\"waterway\"~\"^(river|canal|riverbank)\$\"]$B;way[\"amenity\"]$B;way[\"tourism\"]$B;way[\"shop\"]$B;);out geom;(node[\"shop\"]$B;node[\"amenity\"]$B;node[\"tourism\"]$B;node[\"highway\"~\"^(bus_stop|traffic_signals)\$\"]$B;node[\"place\"]$B;node[\"historic\"]$B;node[\"office\"]$B;);out;"
  for try in 1 2 3; do
    curl -s -m 200 -A "three-js-demo/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o $f
    python3 -I -c "import json;d=json.load(open('$f'));print('$f',len(d['elements']))" 2>/dev/null && break
    echo "$f retry $try"; sleep 30
  done
  sleep 6
done; done
echo ALL-DONE
