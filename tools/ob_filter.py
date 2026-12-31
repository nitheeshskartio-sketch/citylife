# Google Open Buildings v3 (CC BY 4.0 / ODbL): keep the footprints inside the Trivandrum district box.
# usage: curl ...3b1_buildings.csv.gz | gunzip | python3 -I ob_filter.py work/osm/openbuildings.csv
import csv, sys
csv.field_size_limit(10 ** 8)
S, W, N, E = 8.37, 76.85, 8.64, 77.11
MINCONF = 0.70
r = csv.reader(sys.stdin)
head = next(r)
ia, io, iar, ic, ig = head.index('latitude'), head.index('longitude'), head.index('area_in_meters'), head.index('confidence'), head.index('geometry')
n = kept = 0
with open(sys.argv[1], 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['lat', 'lon', 'area', 'conf', 'wkt'])
    for row in r:
        n += 1
        try:
            la, lo = float(row[ia]), float(row[io])
        except ValueError:
            continue
        if S < la < N and W < lo < E and float(row[ic]) >= MINCONF:
            w.writerow([row[ia], row[io], row[iar], row[ic], row[ig]]); kept += 1
        if n % 2000000 == 0: print('read', n, 'kept', kept, flush=True)
print('DONE read', n, 'kept', kept, flush=True)
