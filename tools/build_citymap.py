# Makes regions/city.json: the places and main roads of the whole city, for the big map (search, teleport and directions to anywhere).
# Each area only contributes what lies in its own cell, so the overlapping areas are not counted twice.
import json, os, re
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); R = os.path.join(here, 'regions')
index = json.load(open(os.path.join(R, 'index.json')))
PUB = re.compile(r'temple|kshetr|devi|church|mosque|masjid|juma|school|college|university|hospital|clinic|office|station|bhavan|library|museum|stadium|court|police|post|bank|hall|park|market|sabha|palace|fort|zoo|gallery|institute|centre|center|beach|airport|mall|lake', re.I)
MAIN = {'trunk': 0, 'primary': 0, 'primary_link': 0, 'secondary': 1, 'secondary_link': 1, 'tertiary': 2}
def inside(c, x, z): return c[0] <= x <= c[2] and c[1] <= z <= c[3]
def simplify(pts, tol):
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]; dx, dz = b[0] - a[0], b[1] - a[1]; L = (dx * dx + dz * dz) ** .5 or 1e-9
    i, dm = 0, -1
    for k in range(1, len(pts) - 1):
        d = abs((pts[k][0] - a[0]) * dz - (pts[k][1] - a[1]) * dx) / L
        if d > dm: i, dm = k, d
    if dm <= tol: return [a, b]
    return simplify(pts[:i + 1], tol)[:-1] + simplify(pts[i:], tol)
places, seen, roads = [], {}, []
def add(en, ml, x, z, k):
    key = re.sub(r'[^a-z]', '', en.lower())
    if not key: return
    for (px, pz) in seen.get(key, []):
        if abs(px - x) < 400 and abs(pz - z) < 400: return
    seen.setdefault(key, []).append((x, z)); places.append([en, ml or '', round(x), round(z), k])
for r in index:
    d = json.load(open(os.path.join(R, r['id'] + '.json'))); c = r['cell']; T = d['types']
    for p in d.get('places', []):
        if inside(c, p[2], p[3]): add(p[0], p[1], p[2], p[3], p[4])
    for l in d.get('labels', []):
        if inside(c, l[1], l[2]): add(l[0], '', l[1], l[2], 4)
    for b in d.get('buildings', []):
        if len(b) > 5 and b[5] and PUB.search(b[5]):
            f = b[3]; n = len(f) // 2
            if not n: continue
            x = sum(f[0::2]) / n; z = sum(f[1::2]) / n
            if inside(c, x, z): add(b[5], b[6] if len(b) > 6 else '', x, z, 4)
    for rd in d['roads']:
        t = T[int(rd[0])]
        if t not in MAIN: continue
        f = rd[5]; pts = [(f[i], f[i + 1]) for i in range(0, len(f), 2)]
        run = []
        for k, q in enumerate(pts): # keep the parts in this cell (with one point beyond, so pieces join)
            keep = inside(c, *q) or (k > 0 and inside(c, *pts[k - 1])) or (k + 1 < len(pts) and inside(c, *pts[k + 1]))
            if keep: run.append(q)
            elif run:
                if len(run) > 1: roads.append([MAIN[t], run])
                run = []
        if len(run) > 1: roads.append([MAIN[t], run])
out_roads = []
for cls, pts in roads:
    s = simplify(pts, 4); flat = []
    for q in s: flat += [round(q[0]), round(q[1])]
    out_roads.append([cls] + flat)
json.dump({'places': places, 'roads': out_roads}, open(os.path.join(R, 'city.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(places), 'places,', len(out_roads), 'roads,', os.path.getsize(os.path.join(R, 'city.json')) // 1024, 'KB')
