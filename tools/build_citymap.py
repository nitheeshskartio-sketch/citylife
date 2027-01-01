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
def clip(poly, c): # a polygon cut to the cell (Sutherland-Hodgman)
    for k in range(4):
        out = []
        ins = [lambda q: q[0] >= c[0], lambda q: q[1] >= c[1], lambda q: q[0] <= c[2], lambda q: q[1] <= c[3]][k]
        def cut(a, b):
            if k % 2 == 0: x = c[0] if k == 0 else c[2]; t = (x - a[0]) / ((b[0] - a[0]) or 1e-9); return (x, a[1] + (b[1] - a[1]) * t)
            z = c[1] if k == 1 else c[3]; t = (z - a[1]) / ((b[1] - a[1]) or 1e-9); return (a[0] + (b[0] - a[0]) * t, z)
        for i, q in enumerate(poly):
            pr = poly[i - 1]
            if ins(q):
                if not ins(pr): out.append(cut(pr, q))
                out.append(q)
            elif ins(pr): out.append(cut(pr, q))
        poly = out
        if len(poly) < 3: return []
    return poly
def area(p): return abs(sum(p[i][0] * p[i - 1][1] - p[i - 1][0] * p[i][1] for i in range(len(p)))) / 2
water, rivers, coast = [], [], {}
DX, DZ = .6606, .7507 # the coast runs this way (Varkala to Poovar); the sea lies on its south-west side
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
    box = d.get('box') or c
    for kind, key in ((0, 'sea'), (1, 'water'), (2, 'sand')):
        for f in d.get(key, []):
            p = [(f[i], f[i + 1]) for i in range(0, len(f), 2)]
            if kind == 0: # the shore points, for the open sea beyond every area
                for q in p:
                    if min(abs(q[0] - box[0]), abs(q[0] - box[2]), abs(q[1] - box[1]), abs(q[1] - box[3])) > 3:
                        t = round((q[0] * DX + q[1] * DZ) / 250); o = -q[0] * DZ + q[1] * DX
                        if t not in coast or o > coast[t][0]: coast[t] = (o, q)
            p = clip(p, c)
            if len(p) < 3 or area(p) < (400 if kind == 2 else 2500): continue
            k = max(range(len(p)), key=lambda i: (p[i][0] - p[0][0]) ** 2 + (p[i][1] - p[0][1]) ** 2); s_ = simplify(p[:k + 1], 5)[:-1] + simplify(p[k:] + [p[0]], 5)[:-1] # a ring: simplified as two halves
            if len(s_) >= 3: water.append([kind] + [round(v) for q in s_ for v in q])
    for w, f in d.get('wlines', []):
        if w < 5: continue
        pts = [(f[i], f[i + 1]) for i in range(0, len(f), 2)]; run = []
        for k, q in enumerate(pts):
            if inside(c, *q) or (k > 0 and inside(c, *pts[k - 1])) or (k + 1 < len(pts) and inside(c, *pts[k + 1])): run.append(q)
            elif run:
                if len(run) > 1: rivers.append([round(w)] + [round(v) for q in simplify(run, 4) for v in q])
                run = []
        if len(run) > 1: rivers.append([round(w)] + [round(v) for q in simplify(run, 4) for v in q])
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
water.sort(key=lambda f: f[0])
ocean = []
if coast:
    ks = sorted(coast); pts = [coast[k][1] for k in ks]
    F, E = 60000, 25000; a, b = pts[0], pts[-1]; nx, nz = -DZ, DX # offshore
    ocean = [(a[0] - DX * E, a[1] - DZ * E)] + pts + [(b[0] + DX * E, b[1] + DZ * E), (b[0] + DX * E + nx * F, b[1] + DZ * E + nz * F), (a[0] - DX * E + nx * F, a[1] - DZ * E + nz * F)]
    ocean = [round(v) for q in ocean for v in q]
json.dump({'places': places, 'roads': out_roads, 'water': water, 'rivers': rivers, 'ocean': ocean}, open(os.path.join(R, 'city.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(places), 'places,', len(out_roads), 'roads,', len(water), 'water,', len(rivers), 'rivers,', len(ocean) // 2, 'ocean points,', os.path.getsize(os.path.join(R, 'city.json')) // 1024, 'KB')
