# Google Open Buildings v3 (CC BY 4.0 / ODbL): keep the footprints inside the Trivandrum district box.
# usage: curl ...3b1_buildings.csv.gz | gunzip | python3 -I ob_filter.py work/osm/openbuildings.csv [S W N E [--skip-city]]
# (the box defaults to the district; --skip-city leaves out what the city file already has)
import csv, sys
csv.field_size_limit(10 ** 8)
S, W, N, E = 8.37, 76.85, 8.64, 77.11
CITY = (S, W, N, E)
if len(sys.argv) >= 6: S, W, N, E = map(float, sys.argv[2:6])
SKIP = '--skip-city' in sys.argv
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
        if S < la < N and W < lo < E and float(row[ic]) >= MINCONF and not (SKIP and CITY[0] < la < CITY[2] and CITY[1] < lo < CITY[3]):
            w.writerow([row[ia], row[io], row[iar], row[ic], row[ig]]); kept += 1
        if n % 2000000 == 0: print('read', n, 'kept', kept, flush=True)
print('DONE read', n, 'kept', kept, flush=True)
