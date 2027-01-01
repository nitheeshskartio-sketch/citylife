#!/bin/bash
# OpenStreetMap for a road beyond the city map, in GxG pieces, and its water, into work/osm_<name>/
# usage: bash fetch_corridor.sh NAME S W N E [G]   (Overpass, one piece at a time, User-Agent three-js-demo/1.0)
NAME=$1; S=$2; W=$3; N=$4; E=$5; G=${6:-2}
cd "$(dirname "$0")" && mkdir -p work/osm_$NAME && cd work/osm_$NAME
DL=$(python3 -c "print(($N-$S)/$G)"); DN=$(python3 -c "print(($E-$W)/$G)")
for ((i=0;i<G;i++)); do for ((j=0;j<G;j++)); do
  f=q$i$j.json; [ -s $f ] && python3 -I -c "import json,sys;json.load(open('$f'))" 2>/dev/null && continue
  s=$(python3 -c "print(round($S+$i*$DL,4))"); n=$(python3 -c "print(round($S+($i+1)*$DL,4))")
  w=$(python3 -c "print(round($W+$j*$DN,4))"); e=$(python3 -c "print(round($W+($j+1)*$DN,4))")
  B="($s,$w,$n,$e)"
  Q="[out:json][timeout:180];(way[\"highway\"~\"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|pedestrian|track)\$\"]$B;way[\"building\"]$B;way[\"landuse\"~\"^(railway|grass|recreation_ground|cemetery|forest|farmland|meadow|plantation|orchard)\$\"]$B;way[\"leisure\"~\"^(park|stadium|pitch|garden)\$\"]$B;way[\"natural\"~\"^(water|wood|scrub|wetland|grassland|bare_rock|beach|sand|coastline|cliff)\$\"]$B;way[\"waterway\"~\"^(river|canal|riverbank|dam)\$\"]$B;way[\"man_made\"~\"^(dam|pier|breakwater|lighthouse)\$\"]$B;way[\"railway\"~\"^(rail)\$\"]$B;way[\"amenity\"]$B;way[\"tourism\"]$B;way[\"shop\"]$B;);out geom;(node[\"shop\"]$B;node[\"amenity\"]$B;node[\"tourism\"]$B;node[\"highway\"~\"^(bus_stop|traffic_signals)\$\"]$B;node[\"railway\"~\"^(station|halt|level_crossing)\$\"]$B;node[\"place\"]$B;node[\"historic\"]$B;node[\"natural\"~\"^(peak|waterfall|viewpoint)\$\"]$B;);out;"
  for try in 1 2 3; do
    curl -s -m 200 -A "three-js-demo/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o $f
    python3 -I -c "import json;d=json.load(open('$f'));print('$f',len(d['elements']))" 2>/dev/null && break
    echo "$f retry $try"; sleep 30
  done
  sleep 6
done; done
B="($S,$W,$N,$E)"
Q="[out:json][timeout:240];(relation[\"natural\"=\"water\"]$B;relation[\"waterway\"=\"riverbank\"]$B;relation[\"waterway\"~\"^(river|canal)\$\"]$B;way[\"waterway\"~\"^(river|stream|canal)\$\"]$B;way[\"natural\"=\"water\"]$B;);out geom;"
for try in 1 2 3; do
  [ -s water.json ] && python3 -I -c "import json;json.load(open('water.json'))" 2>/dev/null && break
  curl -s -m 280 -A "three-js-demo/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o water.json; sleep 10
done
python3 -I -c "import json;print('water.json', len(json.load(open('water.json'))['elements']))"
echo ALL-DONE
