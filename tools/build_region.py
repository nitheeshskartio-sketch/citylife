import json, math, sys, heapq, hashlib, collections
# one area of the wider map: build_region.py OUT south,west,north,east cellx0,cellz0,cellx1,cellz1 outer(4 flags) NAME raw...
out = sys.argv[1]; CELLB = [float(v) for v in sys.argv[3].split(',')]; OUTER = [int(c) for c in sys.argv[4]]; RNAME = sys.argv[5]
E = []
for f in sys.argv[6:]: E += json.load(open(f))['elements']
import os
WATERF = os.environ.get('WATERF') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work', 'osm', 'water.json')
if os.path.exists(WATERF): E += json.load(open(WATERF))['elements']  # every river, lake, pond, canal, stream and drain of the district
src = sys.argv[6]
LAT0, LON0 = 8.4935, 76.949
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
def P(lat, lon): return (round((lon - LON0) * KX, 1), round(-(lat - LAT0) * KZ, 1))
BB = [float(v) for v in sys.argv[2].split(',')]  # south,west,north,east of the mapped area: everything is cut at a wall around it
BX0, BZ1 = P(BB[0], BB[1]); BX1, BZ0 = P(BB[2], BB[3]); BOX = [BX0, BZ0, BX1, BZ1]
def inside(p, m=0): return BX0 + m < p[0] < BX1 - m and BZ0 + m < p[1] < BZ1 - m
def cross(a, b, m):  # point where segment a(inside) -> b(outside) leaves the box shrunk by m
    t = 1.0
    for k, lo, hi in ((0, BX0 + m, BX1 - m), (1, BZ0 + m, BZ1 - m)):
        d = b[k] - a[k]
        if d > 0 and b[k] > hi: t = min(t, (hi - a[k]) / d)
        if d < 0 and b[k] < lo: t = min(t, (lo - a[k]) / d)
    return (round(a[0] + (b[0] - a[0]) * t, 1), round(a[1] + (b[1] - a[1]) * t, 1))
def runs(g, m, ids=None):  # split a polyline into the stretches inside the box, ending exactly at its edge
    out = []; cur = []; cid = []
    for i, p in enumerate(g):
        if inside(p, m):
            if not cur and i > 0: cur.append(cross(p, g[i - 1], m)); cid.append(None)
            cur.append(p); cid.append(ids[i] if ids else None)
        elif cur:
            cur.append(cross(g[i - 1], p, m)); cid.append(None); out.append((cur, cid)); cur = []; cid = []
    if cur: out.append((cur, cid))
    return [(c, d) for c, d in out if len(c) > 1]
def clip_poly(g, m=2):  # a polygon cut to the box (rivers and lakes that run on into the next area)
    x0, z0, x1, z1 = BX0 + m, BZ0 + m, BX1 - m, BZ1 - m
    def cl(pts, inside_, inter):
        out = []
        for i in range(len(pts)):
            a, b = pts[i - 1], pts[i]
            if inside_(b):
                if not inside_(a): out.append(inter(a, b))
                out.append(b)
            elif inside_(a): out.append(inter(a, b))
        return out
    def ix(xv):
        return lambda a, b: (xv, round(a[1] + (b[1] - a[1]) * (xv - a[0]) / ((b[0] - a[0]) or 1e-9), 1))
    def iz(zv):
        return lambda a, b: (round(a[0] + (b[0] - a[0]) * (zv - a[1]) / ((b[1] - a[1]) or 1e-9), 1), zv)
    pts = list(g)
    for ins, it in ((lambda q: q[0] >= x0, ix(x0)), (lambda q: q[0] <= x1, ix(x1)), (lambda q: q[1] >= z0, iz(z0)), (lambda q: q[1] <= z1, iz(z1))):
        if len(pts) < 3: return []
        pts = cl(pts, ins, it)
    return pts if len(pts) >= 3 else []
def rings(members):  # join the outer ways of a multipolygon into closed rings
    segs = [[P(q['lat'], q['lon']) for q in m['geometry'] if q] for m in members if m.get('type') == 'way' and m.get('role', 'outer') in ('outer', '') and m.get('geometry')]
    out = []
    while segs:
        ring = segs.pop(0)
        changed = True
        while changed and math.dist(ring[0], ring[-1]) > 1:
            changed = False
            for k, sg in enumerate(segs):
                if math.dist(ring[-1], sg[0]) < 1: ring += sg[1:]
                elif math.dist(ring[-1], sg[-1]) < 1: ring += sg[::-1][1:]
                elif math.dist(ring[0], sg[-1]) < 1: ring = sg[:-1] + ring
                elif math.dist(ring[0], sg[0]) < 1: ring = sg[::-1][:-1] + ring
                else: continue
                segs.pop(k); changed = True; break
        if len(ring) > 3: out.append(ring)
    return out
WLW = {'river': 22, 'canal': 9, 'stream': 3.5, 'drain': 2.4}
wlines = []

TYPES = ['trunk','primary','secondary','tertiary','unclassified','residential','living_street','service','primary_link','secondary_link']
WIDTH = {'trunk':15,'primary':13,'secondary':10,'tertiary':8,'unclassified':6,'residential':5,'living_street':4,'service':3.5,'primary_link':7,'secondary_link':6}
MAIN = {'trunk','primary','secondary','primary_link','secondary_link','tertiary'}

seen = set(); roads = []; blds = []; rails = []; parks = []; water = []; woods = []; fields = []; sand = []; coast = []; aero = {'runway': [], 'taxiway': [], 'apron': [], 'stand': []}; nodes_named = []; shopsN = []; stopsN = []; areaPolys = {}; dams = []; cliffs = []
nodepos = {}; node_use = collections.Counter(); drive_ways = []
def h01(s): return int(hashlib.md5(str(s).encode()).hexdigest()[:8], 16) / 0xffffffff

for e in E:
    k = (e['type'], e['id'])
    if k in seen: continue
    seen.add(k)
    if e['type'] == 'node':
        t = e.get('tags', {}); q = P(e['lat'], e['lon'])
        if not inside(q, 8): continue
        if t.get('highway') == 'bus_stop': stopsN.append((t.get('name', ''), t.get('name:ml', ''), q))
        elif t.get('shop') and t.get('name') and 'brand' not in t and 'brand:wikidata' not in t and t['shop'] not in ('ticket', 'vacant', 'yes') and len(t['name']) < 32: shopsN.append((t['name'][:34], t.get('name:ml', '')[:30], t['shop'], q))
        nodes_named.append((t, q))
        continue
    if e['type'] == 'relation':
        t = e.get('tags', {})
        if t.get('natural') == 'water' or t.get('waterway') == 'riverbank':
            for rg in rings(e.get('members', [])):
                c_ = clip_poly(rg, 3)
                if c_: water.append(c_)
        continue
    if e['type'] != 'way' or 'geometry' not in e: continue
    t = e.get('tags', {}); g = [P(p['lat'], p['lon']) for p in e['geometry'] if p]
    if t.get('name') and len(g) > 2: areaPolys[e['id']] = (t, g)
    aw = t.get('aeroway')
    if aw in ('runway', 'taxiway'):
        wd = {'runway': 45, 'taxiway': 18}[aw]
        try: wd = float(t.get('width', wd))
        except: pass
        aero[aw] += [[round(wd, 1), [c for q in gg for c in q]] for gg, _ in runs(g, 4)]
        continue
    if aw == 'apron':
        if all(inside(q, 3) for q in g): aero['apron'].append(g)
        continue
    if aw == 'parking_position':
        if inside(g[0], 10): aero['stand'].append([round(c, 1) for c in g[0] + g[-1]])
        continue
    if t.get('natural') == 'coastline':
        coast.append(e); continue
    if t.get('natural') in ('beach', 'sand'):
        if all(inside(q, 3) for q in g): sand.append(g)
        continue
    if t.get('natural') in ('wood', 'scrub', 'wetland') or t.get('landuse') in ('forest',):
        if all(inside(q, 3) for q in g) and len(g) < 400: woods.append(g)
        continue
    if t.get('landuse') in ('farmland', 'meadow'):
        if all(inside(q, 3) for q in g) and len(g) < 400: fields.append(g)
        continue
    hw = t.get('highway')
    if hw in WIDTH:
        nm = t.get('name','')
        br = 1 if (('Flyover' in nm or 'Upas' in nm or 'flyover' in nm) and t.get('bridge') == 'yes') else 0
        w = WIDTH[hw]
        if 'lanes' in t:
            try: w = max(w*0.6, min(18, float(t['lanes'].split(';')[0]) * 3.4))
            except: pass
        if t.get('oneway') == 'yes' and hw in MAIN: w *= 0.65
        for gg, ids in runs(g, 6, e['nodes']):
            roads.append({'t': TYPES.index(hw), 'w': round(w,1), 'b': br, 'n': t.get('name',''), 'ml': t.get('name:ml',''), 'p': gg, 'ow': 1 if t.get('oneway')=='yes' else 0})
            nn = [n for n in ids if n is not None]
            for nid, p in zip(ids, gg):
                if nid is not None: nodepos[nid] = p; node_use[nid] += 1
            if hw not in ('service','living_street') and not br and len(nn) > 1:
                drive_ways.append((nn, hw, t.get('oneway') == 'yes'))
        continue
    if t.get('waterway') == 'dam' or t.get('man_made') == 'dam':  # dam walls (Neyyar): the line of the crest
        dams += [gg for gg, _ in runs(g, 2)]; continue
    if t.get('natural') == 'cliff':  # sea cliffs (Varkala): the line of the edge, the drop on its right
        cliffs += [gg for gg, _ in runs(g, 2)]; continue
    if t.get('railway') == 'rail':
        rails += [gg for gg, _ in runs(g, 4)]; continue
    if 'building' in t:
        lv = None
        for key in ('building:levels',):
            if key in t:
                try: lv = float(t[key].split(';')[0])
                except: pass
        hgt = None
        if 'height' in t:
            try: hgt = float(t['height'].replace('m','').strip())
            except: pass
        pts = []
        for p in g:
            if not pts or math.dist(p, pts[-1]) > 0.4: pts.append(p)
        if len(pts) > 1 and math.dist(pts[0], pts[-1]) < 0.5: pts.pop()
        if len(pts) < 3 or not all(inside(q, 5) for q in pts) or (e.get('nodes') and e['nodes'][0] != e['nodes'][-1]): continue
        blds.append({'id': e['id'], 'p': pts, 'lv': lv, 'h': hgt, 'kind': t.get('building'), 'name': t.get('name',''), 'am': t.get('amenity',''), 'rel': t.get('religion',''), 't': t})
        continue
    if t.get('leisure') in ('park','stadium','pitch') or t.get('landuse') in ('grass','recreation_ground') or 'Garden' in t.get('name','') or 'Stadium' in t.get('name','') or 'Ground' in t.get('name',''):
        if all(inside(q, 3) for q in g): parks.append(g)
        continue
    if t.get('natural') == 'water' or t.get('waterway') == 'riverbank':
        c_ = g if all(inside(q, 3) for q in g) else clip_poly(g, 3)
        if c_ and len(c_) > 2: water.append(c_)
        continue
    if t.get('waterway') in WLW and t.get('tunnel') not in ('yes', 'culvert') and t.get('layer', '0')[:1] != '-':
        wd = WLW[t['waterway']]
        try: wd = min(60, float(t.get('width', wd)))
        except: pass
        wlines.extend([round(wd, 1), [c for q in gg for c in q]] for gg, _ in runs(g, 3))
        continue

# --- minor roads that run into a large building (a mall's drop-off lane, a campus drive) stop at its wall, so the building keeps its real outline
def _pip(x, z, p):
    ins = False; j = len(p) - 1
    for i in range(len(p)):
        xi, zi = p[i]; xj, zj = p[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: ins = not ins
        j = i
    return ins
def _area(p): return abs(sum(p[i][0]*p[(i+1)%len(p)][1]-p[(i+1)%len(p)][0]*p[i][1] for i in range(len(p))))/2
big = []
for b in blds:
    if _area(b['p']) > 1500:
        xs = [q[0] for q in b['p']]; zs = [q[1] for q in b['p']]; big.append((min(xs) - 3, min(zs) - 3, max(xs) + 3, max(zs) + 3, b['p']))
MINOR = {'service', 'living_street', 'residential', 'unclassified'}
newroads = []; trimmed = 0
for r in roads:
    if TYPES[r['t']] not in MINOR or r['b']: newroads.append(r); continue
    xs = [q[0] for q in r['p']]; zs = [q[1] for q in r['p']]
    hits = [bp for bx0, bz0, bx1, bz1, bp in big if bx0 < max(xs) and bx1 > min(xs) and bz0 < max(zs) and bz1 > min(zs)]
    if not hits: newroads.append(r); continue
    def inb(q): return any(_pip(q[0], q[1], bp) for bp in hits)
    cur = []
    pts = []  # densify so the cut lands near the wall
    for a_, b_ in zip(r['p'], r['p'][1:]):
        L = math.dist(a_, b_); n = max(1, int(L // 2))
        for k in range(n): pts.append((a_[0] + (b_[0] - a_[0]) * k / n, a_[1] + (b_[1] - a_[1]) * k / n))
    pts.append(r['p'][-1])
    parts = []
    for q in pts:
        if inb(q) or any(inb(((q[0] + c[0]) / 2, (q[1] + c[1]) / 2)) for c in cur[-1:]):
            if len(cur) > 1: parts.append(cur)
            cur = []
        else: cur.append(q)
    if len(cur) > 1: parts.append(cur)
    if len(parts) == 1 and len(parts[0]) == len(pts): newroads.append(r); continue
    trimmed += 1
    for c in parts:
        if len(c) > 2 and math.dist(c[0], c[-1]) > 6:
            # pull back 1.5 m from the wall at the cut ends, and thin the densified points out again
            keep = [c[0]] + [q for i, q in enumerate(c[1:-1]) if i % 4 == 3] + [c[-1]]
            newroads.append(dict(r, p=[(round(q[0], 1), round(q[1], 1)) for q in keep]))
roads = newroads
print('roads cut back at big buildings', trimmed)

sea = []
if coast:
    chains = [[P(p['lat'], p['lon']) for p in e['geometry']] for e in coast]
    merged = True
    while merged:
        merged = False
        for i in range(len(chains)):
            for j in range(len(chains)):
                if i != j and math.dist(chains[i][-1], chains[j][0]) < .5:
                    chains[i] += chains[j][1:]; chains.pop(j); merged = True; break
            if merged: break
    BOXC = [(BX0, BZ0), (BX1, BZ0), (BX1, BZ1), (BX0, BZ1)]
    W_ = BX1 - BX0; H_ = BZ1 - BZ0; L_ = 2 * (W_ + H_)
    def perim(p):  # distance along the box edge, clockwise on screen (x east, z south) from the north-west corner
        x, z = p
        ds = [(abs(z - BZ0), x - BX0), (abs(x - BX1), W_ + z - BZ0), (abs(z - BZ1), W_ + H_ + BX1 - x), (abs(x - BX0), 2 * W_ + H_ + BZ1 - z)]
        return min(ds)[1]
    for c in chains:
        for part, _ in runs(c, 0):
            if len(part) < 2: continue
            a, b = part[0], part[-1]
            pa, pb = perim(a), perim(b)
            # OSM coastlines keep the land on the left, so from where it leaves the box walk the edge back round to where it came in, on the sea side
            walk = [q for pc, q in sorted(((perim(q), q) for q in BOXC), key=lambda u: (u[0] - pb) % L_) if 0 < (pc - pb) % L_ < (pa - pb) % L_]
            sea.append(list(part) + walk)
# --- the streets OpenStreetMap has not finished: where a road runs past empty frontage, a house (on main roads, a shop building) faces it,
#     the way Trivandrum's roads are lined end to end. Never on mapped buildings, roads, water, parks, beach, fields or the railway.
GC = 20
bgrid = collections.defaultdict(list)
for b in blds:
    xs = [q[0] for q in b['p']]; zs = [q[1] for q in b['p']]; bb = (min(xs), min(zs), max(xs), max(zs))
    for i in range(int(bb[0] // GC), int(bb[2] // GC) + 1):
        for j in range(int(bb[1] // GC), int(bb[3] // GC) + 1): bgrid[(i, j)].append(bb)
rgrid = collections.defaultdict(list)
for r in roads:
    for a_, b_ in zip(r['p'], r['p'][1:]):
        x0_, z0_, x1_, z1_ = min(a_[0], b_[0]) - 12, min(a_[1], b_[1]) - 12, max(a_[0], b_[0]) + 12, max(a_[1], b_[1]) + 12
        for i in range(int(x0_ // GC), int(x1_ // GC) + 1):
            for j in range(int(z0_ // GC), int(z1_ // GC) + 1): rgrid[(i, j)].append((a_, b_, r['w'] / 2))
for g_ in rails:
    for a_, b_ in zip(g_, g_[1:]):
        for i in range(int((min(a_[0], b_[0]) - 12) // GC), int((max(a_[0], b_[0]) + 12) // GC) + 1):
            for j in range(int((min(a_[1], b_[1]) - 12) // GC), int((max(a_[1], b_[1]) + 12) // GC) + 1): rgrid[(i, j)].append((a_, b_, 5))
for w_, f in wlines:
    pts_ = list(zip(f[0::2], f[1::2]))
    for a_, b_ in zip(pts_, pts_[1:]):
        for i in range(int((min(a_[0], b_[0]) - 15) // GC), int((max(a_[0], b_[0]) + 15) // GC) + 1):
            for j in range(int((min(a_[1], b_[1]) - 15) // GC), int((max(a_[1], b_[1]) + 15) // GC) + 1): rgrid[(i, j)].append((a_, b_, w_ / 2 + 1.5))
def _segd(q, a_, b_):
    dx, dz = b_[0] - a_[0], b_[1] - a_[1]; L = dx * dx + dz * dz or 1; t = max(0, min(1, ((q[0] - a_[0]) * dx + (q[1] - a_[1]) * dz) / L))
    return math.hypot(q[0] - a_[0] - dx * t, q[1] - a_[1] - dz * t)
openp = []
for poly in parks + water + sand + fields:
    xs = [q[0] for q in poly]; zs = [q[1] for q in poly]; openp.append((min(xs), min(zs), max(xs), max(zs), poly))
for poly in sea + aero['apron']:
    xs = [q[0] for q in poly]; zs = [q[1] for q in poly]; openp.append((min(xs), min(zs), max(xs), max(zs), poly))
for w_, f in aero['runway'] + aero['taxiway']:
    pts_ = list(zip(f[0::2], f[1::2]))
    for a_, b_ in zip(pts_, pts_[1:]):
        for i in range(int((min(a_[0], b_[0]) - 40) // GC), int((max(a_[0], b_[0]) + 40) // GC) + 1):
            for j in range(int((min(a_[1], b_[1]) - 40) // GC), int((max(a_[1], b_[1]) + 40) // GC) + 1): rgrid[(i, j)].append((a_, b_, w_ / 2 + 25))
def free(rect, cx, cz):
    xs = [q[0] for q in rect]; zs = [q[1] for q in rect]; bb = (min(xs) - 1.5, min(zs) - 1.5, max(xs) + 1.5, max(zs) + 1.5)
    if not inside((cx, cz), 25): return False
    for i in range(int(bb[0] // GC), int(bb[2] // GC) + 1):
        for j in range(int(bb[1] // GC), int(bb[3] // GC) + 1):
            for o in bgrid.get((i, j), ()):
                if o[0] < bb[2] and o[2] > bb[0] and o[1] < bb[3] and o[3] > bb[1]: return False
            for a_, b_, hw in rgrid.get((i, j), ()):
                for q in rect + [(cx, cz)]:
                    if _segd(q, a_, b_) < hw + 1.6: return False
    for x0_, z0_, x1_, z1_, poly in openp:
        if x0_ < cx < x1_ and z0_ < cz < z1_ and _pip(cx, cz, poly): return False
    return True
# --- real footprints from Google Open Buildings (CC BY 4.0 / ODbL), traced from satellite images, wherever OpenStreetMap has no building.
#     Each one is kept clear of the mapped buildings, roads, railway, water and the airport; buildings by a main road are shop buildings.
OBF = src[:-5] + '_ob.json'; ob_n = 0; rej = {}
if os.path.exists(OBF):
    _soft = set(map(id, parks + fields)); wetp = [o for o in openp if id(o[4]) not in _soft]  # houses do stand in fields and big compounds, never in water, sand or on the apron
    mainseg = collections.defaultdict(list)
    for r in roads:
        if TYPES[r['t']] in MAIN and not r['b']:
            for a_, b_ in zip(r['p'], r['p'][1:]):
                for i in range(int((min(a_[0], b_[0]) - 16) // GC), int((max(a_[0], b_[0]) + 16) // GC) + 1):
                    for j in range(int((min(a_[1], b_[1]) - 16) // GC), int((max(a_[1], b_[1]) + 16) // GC) + 1): mainseg[(i, j)].append((a_, b_, r['w'] / 2))
    for k, f in enumerate(json.load(open(OBF))):
        pts = []
        for i in range(0, len(f), 2):
            q = P(f[i + 1], f[i])
            if not pts or math.dist(q, pts[-1]) > .4: pts.append(q)
        if len(pts) > 2 and math.dist(pts[0], pts[-1]) < .5: pts.pop()
        if len(pts) < 3 or not all(inside(q, 5) for q in pts): rej['box'] = rej.get('box', 0) + 1; continue
        A = abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))) / 2
        if A < 14 or A > 6000: rej['size'] = rej.get('size', 0) + 1; continue
        cx = sum(q[0] for q in pts) / len(pts); cz = sum(q[1] for q in pts) / len(pts)
        xs = [q[0] for q in pts]; zs = [q[1] for q in pts]; bb = (min(xs) + .3, min(zs) + .3, max(xs) - .3, max(zs) - .3)
        ok = True; nearMain = False
        for i in range(int(bb[0] // GC), int(bb[2] // GC) + 1):
            for j in range(int(bb[1] // GC), int(bb[3] // GC) + 1):
                for o in bgrid.get((i, j), ()):
                    ox = min(o[2], bb[2]) - max(o[0], bb[0]); oz = min(o[3], bb[3]) - max(o[1], bb[1])
                    if ox > 0 and oz > 0 and ox * oz > .25 * min(A, (o[2] - o[0]) * (o[3] - o[1])): ok = False; rej['bld'] = rej.get('bld', 0) + 1; break
                if not ok: break
                for a_, b_, hw in rgrid.get((i, j), ()):
                    if _segd((cx, cz), a_, b_) < hw + .4 or any(_segd(q, a_, b_) < hw - .3 for q in pts): ok = False; rej['road'] = rej.get('road', 0) + 1; break
                if not ok: break
            if not ok: break
        if not ok: continue
        if any(x0_ < cx < x1_ and z0_ < cz < z1_ and _pip(cx, cz, poly) for x0_, z0_, x1_, z1_, poly in wetp): continue
        ci, cj = int(cx // GC), int(cz // GC)
        nearMain = any(_segd((cx, cz), a_, b_) < hw + 14 for a_, b_, hw in mainseg.get((ci, cj), ()))
        hh = h01(('ob', k))
        kind = 'retail' if nearMain and A < 900 else 'house' if A < 260 else 'yes'
        lv = (2 + int(hh * 2.2)) if kind == 'retail' else (1 + int(hh * (1.7 if A < 120 else 2.3))) if kind == 'house' else (2 + int(hh * 3))
        blds.append({'id': 'ob%d' % k, 'p': [(round(q[0], 1), round(q[1], 1)) for q in pts], 'lv': lv, 'h': None, 'kind': kind, 'name': '', 'am': '', 'rel': '', 't': {'building': kind}})
        for i in range(int(bb[0] // GC), int(bb[2] // GC) + 1):
            for j in range(int(bb[1] // GC), int(bb[3] // GC) + 1): bgrid[(i, j)].append(bb)
        ob_n += 1
print('open buildings added', ob_n, rej)
FILL_T = {'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'primary_link', 'secondary_link'}
fill_n = 0; FMAX = 0 if os.path.exists(OBF) else 9000  # with the real footprints, nothing is invented
for ri, r in enumerate(roads):
    tn = TYPES[r['t']]
    if tn not in FILL_T or r['b'] or fill_n >= FMAX: continue
    main = tn in MAIN
    pts_ = r['p']
    for side in (-1, 1):
        acc = h01(('fs', ri, side)) * 10
        for a_, b_ in zip(pts_, pts_[1:]):
            L = math.dist(a_, b_)
            if L < 1: continue
            tx, tz = (b_[0] - a_[0]) / L, (b_[1] - a_[1]) / L; nx, nz = -tz * side, tx * side
            t = acc
            while t < L - 3:
                key = (ri, side, round(a_[0]), round(t))
                rr = h01(key); W = (7 + rr * 5) if not main else (9 + rr * 6); Dd = (8 + h01(key + ('d',)) * 5) if not main else (12 + h01(key + ('d',)) * 8)
                off = r['w'] / 2 + (2.2 if main else 2.6) + h01(key + ('o',)) * (1.0 if main else 2.5)
                cx = a_[0] + tx * (t + W / 2) + nx * (off + Dd / 2); cz = a_[1] + tz * (t + W / 2) + nz * (off + Dd / 2)
                rect = [(a_[0] + tx * t + nx * off, a_[1] + tz * t + nz * off), (a_[0] + tx * (t + W) + nx * off, a_[1] + tz * (t + W) + nz * off),
                        (a_[0] + tx * (t + W) + nx * (off + Dd), a_[1] + tz * (t + W) + nz * (off + Dd)), (a_[0] + tx * t + nx * (off + Dd), a_[1] + tz * t + nz * (off + Dd))]
                if h01(key + ('k',)) < (.93 if main else .8) and free(rect, cx, cz):
                    rect = [(round(q[0], 1), round(q[1], 1)) for q in rect]
                    lv = (1 + int(h01(key + ('l',)) * 3)) if main else (1 + int(h01(key + ('l',)) * 1.8))
                    blds.append({'id': 'fill%d_%d_%d' % key[:3] + str(key[3]), 'p': rect, 'lv': lv, 'h': None, 'kind': 'retail' if main else 'house', 'name': '', 'am': '', 'rel': '', 't': {'building': 'retail' if main else 'house'}})
                    xs = [q[0] for q in rect]; zs = [q[1] for q in rect]; bb = (min(xs), min(zs), max(xs), max(zs))
                    for i in range(int(bb[0] // GC), int(bb[2] // GC) + 1):
                        for j in range(int(bb[1] // GC), int(bb[3] // GC) + 1): bgrid[(i, j)].append(bb)
                    fill_n += 1
                    t += W + (0.6 if main else 2 + h01(key + ('g',)) * 5)
                else: t += 4
            acc = max(0, t - L)
print('filler buildings', fill_n)

# --- segment grid of main roads for distance queries
CELL = 25
grid = collections.defaultdict(list)
for r in roads:
    if TYPES[r['t']] not in MAIN or r['b']: continue
    p = r['p']
    for i in range(len(p)-1):
        a, b = p[i], p[i+1]
        for s in range(0, int(math.dist(a,b)//10)+2):
            f = min(1, s*10/max(0.01, math.dist(a,b)))
            x = a[0]+(b[0]-a[0])*f; z = a[1]+(b[1]-a[1])*f
            grid[(int(x//CELL), int(z//CELL))].append((a, b, r['w']))
def segd(p, a, b):
    ax, az = a; bx, bz = b; dx, dz = bx-ax, bz-az
    L = dx*dx+dz*dz
    f = 0 if L == 0 else max(0, min(1, ((p[0]-ax)*dx+(p[1]-az)*dz)/L))
    return math.hypot(p[0]-ax-dx*f, p[1]-az-dz*f)
def near_main(p):
    cx, cz = int(p[0]//CELL), int(p[1]//CELL); best = 1e9; bw = 0
    for i in (-1,0,1):
        for j in (-1,0,1):
            for a, b, w in grid.get((cx+i, cz+j), ()):
                d = segd(p, a, b) - w/2
                if d < best: best = d; bw = w
    return best

outb = []
for b in blds:
    p = b['p']; n = len(p)
    cx = sum(q[0] for q in p)/n; cz = sum(q[1] for q in p)/n
    area = abs(sum(p[i][0]*p[(i+1)%n][1]-p[(i+1)%n][0]*p[i][1] for i in range(n)))/2
    dm = near_main((cx, cz))
    r = h01(b['id'])
    if b['h']: H = b['h']
    elif b['lv']: H = b['lv']*3.3 + 0.6
    else:
        if dm < 30: lv = 2 + int(r*3.6)
        elif dm < 80: lv = 1 + int(r*3.2)
        else: lv = 1 + int(r*2.4)
        if area < 60: lv = min(lv, 2)
        if area > 1500: lv = max(lv, 3)
        H = lv*3.3 + 0.6
    # shop edges: edges facing main road within 12m
    shops = []
    if dm < 25 and b['kind'] not in ('house','residential','roof','hut') and not b['rel']:
        for i in range(n):
            a, c = p[i], p[(i+1)%n]
            L = math.dist(a, c)
            if L < 4: continue
            m = ((a[0]+c[0])/2, (a[1]+c[1])/2)
            if near_main(m) < 9: shops.append(i)
    kind = 0
    if b['rel'] == 'hindu' or (b['am']=='place_of_worship' and b['rel']=='hindu'): kind = 1
    elif b['rel'] == 'christian': kind = 2
    elif b['rel'] == 'muslim': kind = 3
    elif b['kind'] in ('house','residential','detached','hut'): kind = 4
    elif b['kind'] in ('commercial','retail','office','hotel'): kind = 5
    elif b['kind'] in ('university','college','school','public','government','civic'): kind = 6
    flat = [c for q in p for c in q]
    # what the building is (for its look) and, for public buildings only, the name on its board
    t = b['t']; am = t.get('amenity', ''); bk = b['kind'] or ''; tour = t.get('tourism', '')
    sub = 0
    if am in ('school', 'kindergarten', 'music_school') or bk in ('school', 'kindergarten'): sub = 1
    elif am in ('college', 'university') or bk in ('college', 'university'): sub = 2
    elif am in ('hospital', 'clinic', 'doctors') or bk == 'hospital': sub = 3
    elif bk in ('apartments', 'dormitory') or t.get('tourism') == 'apartment': sub = 4
    elif tour in ('hotel', 'guest_house', 'hostel') or bk == 'hotel': sub = 5
    elif bk in ('government', 'civic', 'public') or t.get('office') == 'government' or am in ('police', 'post_office', 'townhall', 'courthouse', 'fire_station', 'library'): sub = 6
    elif bk == 'stadium' or t.get('leisure') == 'stadium': sub = 7
    elif am in ('cinema', 'theatre'): sub = 8
    elif bk in ('commercial', 'retail', 'office') or t.get('shop') or t.get('office'): sub = 9
    nm = ''
    PUBLIC_AM = ('school', 'college', 'university', 'hospital', 'clinic', 'library', 'place_of_worship', 'police', 'post_office', 'townhall', 'courthouse', 'fire_station', 'music_school', 'kindergarten')
    KW = ('Block', 'Office', 'Bhavan', 'Treasury', 'Court', 'Hall', 'College', 'School', 'Hospital', 'Library', 'Station', 'Temple', 'Church', 'Cathedral', 'Masjid', 'Mosque', 'Government', 'Department', 'Corporation', 'Museum', 'Stadium', 'Secretariat', 'Assembly', 'University', 'Kshetram', 'Devi', 'Mandiram')
    if b['name'] and 'brand' not in t and not t.get('shop') and bk not in ('house', 'residential', 'detached', 'apartments', 'hotel') and not tour:
        if am in PUBLIC_AM or bk in ('school', 'college', 'university', 'hospital', 'government', 'civic', 'public', 'temple', 'church', 'mosque') or t.get('office') == 'government' or tour == 'museum' or (not am and not t.get('office') and any(k in b['name'] for k in KW)):
            nm = b['name'][:60]
    ml = (t.get('name:ml') or '')[:50] if nm else ''
    if not b['h'] and not b['lv']:  # no height in the map: typical floor counts for what it is
        r2 = h01(str(b['id']) + 'h')
        if sub in (1, 2): H = (2 + int(r2 * 2)) * 3.6 + .6          # schools, colleges: 2-3 tall floors
        elif sub == 3 and area > 250: H = max(H, (4 + int(r2 * 3)) * 3.3 + .6)  # hospitals
        elif sub == 4 and area > 120: H = max(H, (6 + int(r2 * 5)) * 3.0 + .6)  # apartment blocks
        elif sub == 5: H = max(H, (4 + int(r2 * 4)) * 3.3 + .6)    # hotels
        elif sub == 6: H = max(H, (2 + int(r2 * 3)) * 3.6 + .6)    # government offices
        elif sub == 7: H = 9.0
        elif sub == 8: H = max(H, 12.0)
    rec = [round(H,1), kind, shops, flat]
    if sub or nm: rec += [sub]
    if nm: rec += [nm, ml]
    outb.append(rec)

# --- drivable graph
adj = collections.defaultdict(list); dadj = collections.defaultdict(list)
for nodes, hw, ow in drive_ways:
    cost = {'trunk':1,'primary':1,'secondary':1.3,'primary_link':1.5,'secondary_link':1.5,'tertiary':2}.get(hw, 4)
    for a, b in zip(nodes, nodes[1:]):
        d = math.dist(nodepos[a], nodepos[b])
        adj[a].append((b, d*cost)); adj[b].append((a, d*cost))
        dadj[a].append((b, d*cost))
        if not ow: dadj[b].append((a, d*cost))
mainnodes = set()
for nodes, hw, ow in drive_ways:
    if hw in ('trunk','primary','secondary'): mainnodes.update(nodes)
if len(mainnodes) < 20:
    for nodes, hw, ow in drive_ways:
        if hw in ('tertiary', 'unclassified', 'residential'): mainnodes.update(nodes)
comp = {}; best = None
for st in mainnodes:
    if st in comp: continue
    stack = [st]; comp[st] = st; c = [st]
    while stack:
        u = stack.pop()
        for v, w in adj[u]:
            if v not in comp: comp[v] = st; stack.append(v); c.append(v)
    if best is None or len(c) > len(best): best = c
bigc = set(best) & mainnodes
def nearest(lat, lon):
    q = P(lat, lon)
    return min(bigc, key=lambda n: math.dist(nodepos[n], q))
def dij(s, t, adj=dadj):
    D = {s: 0}; prev = {}; pq = [(0, s)]
    while pq:
        d, u = heapq.heappop(pq)
        if u == t: break
        if d > D[u]: continue
        for v, w in adj[u]:
            nd = d + w
            if nd < D.get(v, 1e18): D[v] = nd; prev[v] = u; heapq.heappush(pq, (nd, v))
    path = [t]
    while path[-1] != s: path.append(prev[path[-1]])
    return path[::-1]
wps = [(8.48230, 76.94808), (8.48941, 76.94738), (8.49722, 76.94834), (8.50053, 76.94933), (8.50404, 76.95059)]
def build_route(wl):
    # waypoint → the nearest node from which the next waypoint is reachable without breaking one-way rules
    out = []
    ns = [nearest(*w) for w in wl]
    for a, b in zip(ns, ns[1:]):
        if out: a = out[-1]
        seg = dij(a, b)
        out += seg if not out else seg[1:]
    return out
def plen(r): return sum(math.dist(nodepos[a], nodepos[b]) for a, b in zip(r, r[1:]))
# intermediate waypoints are matched to whichever carriageway gives the shorter legal path
import itertools
def best_route(wl):
    cands = [build_route(wl), build_route([wl[0], wl[-1]])]
    return min(cands, key=plen)
def far_from(s, adj):
    D = {s: 0}; pq = [(0, s)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > D[u]: continue
        for v, w in adj[u]:
            nd = d + w
            if nd < D.get(v, 1e18): D[v] = nd; heapq.heappush(pq, (nd, v))
    cand = [n for n in D if n in bigc and inside(nodepos[n], 60)]
    return max(cand, key=lambda n: math.dist(nodepos[n], nodepos[s]))
if all(inside(P(*w), 40) for w in wps):
    routeN = best_route(wps); routeS = best_route(wps[::-1])
else:
    cx0 = (CELLB[0] + CELLB[2]) / 2; cz0 = (CELLB[1] + CELLB[3]) / 2
    c0 = min(bigc, key=lambda n: math.dist(nodepos[n], (cx0, cz0)))
    a0 = far_from(c0, adj); b0 = far_from(a0, dadj)
    try: routeN = dij(a0, b0)
    except KeyError: routeN = []
    if len(routeN) < 8: b0 = far_from(a0, adj); routeN = dij(a0, b0, adj)
    routeS = routeN[::-1]
print('north', round(plen(routeN)), 'south', round(plen(routeS)))
route = routeN
rpts = [nodepos[n] for n in route]
def turn(a, b, c):
    u = (b[0]-a[0], b[1]-a[1]); v = (c[0]-b[0], c[1]-b[1]); return abs(math.atan2(u[0]*v[1]-u[1]*v[0], u[0]*v[0]+u[1]*v[1]))
while len(rpts) > 4 and turn(*rpts[:3]) > .9: rpts.pop(0)
while len(rpts) > 4 and turn(*rpts[-3:]) > .9: rpts.pop()
# the return trip: follow the opposite one-way carriageway where MG Road is divided, else the same road
def resample(pts, step=8):
    out = [pts[0]]; acc = 0
    for a, b in zip(pts, pts[1:]):
        L = math.dist(a, b); t = step - acc
        while t <= L: out.append((a[0] + (b[0]-a[0])*t/L, a[1] + (b[1]-a[1])*t/L)); t += step
        acc = (acc + L) % step if L else acc
    out.append(pts[-1]); return out
segs = []
for r in roads:
    if r['b'] or TYPES[r['t']] not in ('trunk','primary','secondary','tertiary','primary_link','secondary_link'): continue
    for a, b in zip(r['p'], r['p'][1:]): segs.append((a, b, r['ow']))
def proj(p, a, b):
    dx, dz = b[0]-a[0], b[1]-a[1]; L = dx*dx + dz*dz or 1; t = max(0, min(1, ((p[0]-a[0])*dx + (p[1]-a[1])*dz)/L))
    q = (a[0] + dx*t, a[1] + dz*t); return math.dist(p, q), q, (dx, dz)
rs = resample(rpts); spts = []
for i, p in enumerate(rs):
    j = min(i+1, len(rs)-1); k = max(i-1, 0); tx, tz = rs[j][0]-rs[k][0], rs[j][1]-rs[k][1]; tl = math.hypot(tx, tz) or 1; tx /= tl; tz /= tl
    best = None
    for a, b, ow in segs:
        if not ow: continue
        d, q, (dx, dz) = proj(p, a, b)
        if d < 2 or d > 32: continue
        dl = math.hypot(dx, dz) or 1
        if (dx*tx + dz*tz)/dl > -.85: continue          # must run the opposite way (southbound)
        if (q[0]-p[0])*(-tz) + (q[1]-p[1])*tx < 0: continue  # and lie to the right of northbound traffic
        if best is None or d < best[0]: best = (d, q)
    spts.append(best[1] if best else p)
sm = []
for i in range(len(spts)):
    w = spts[max(0, i-3):i+4]; sm.append((sum(q[0] for q in w)/len(w), sum(q[1] for q in w)/len(w)))
sm[0] = spts[0]; sm[-1] = spts[-1]; spts = sm
print('south pts', len(spts), 'divided samples', sum(1 for a, b in zip(spts, rs) if math.dist(a, b) > 3))
rlen = sum(math.dist(a, b) for a, b in zip(rpts, rpts[1:]))
print('route pts', len(rpts), 'len m', round(rlen))

# AI network: links between junctions (nodes used by >1 drivable way or ends)
deg = collections.Counter()
for nodes, hw, ow in drive_ways:
    for n in nodes: deg[n] += 1
    deg[nodes[0]] += 2; deg[nodes[-1]] += 2
links = []
for nodes, hw, ow in drive_ways:
    if hw not in MAIN and hw != 'unclassified': continue
    cur = [nodes[0]]
    for n in nodes[1:]:
        cur.append(n)
        if deg[n] > 1:
            links.append([cur[0], cur[-1], 1 if ow else 0, WIDTH[hw], [c for m in cur for c in nodepos[m]]]); cur = [n]
jid = {}
for l in links:
    for k in (0, 1):
        if l[k] not in jid: jid[l[k]] = len(jid)
        l[k] = jid[l[k]]

# ---- crop to corridor around the route (miniature, low memory)
CR = 1e9  # no corridor crop: the whole area is drivable
def droute(p):
    return min(segd(p, a, b) for a, b in zip(rpts, rpts[1:]))
def keep_poly(flat, lim):
    pts = list(zip(flat[0::2], flat[1::2]))
    step = max(1, len(pts)//6)
    return any(droute(q) < lim for q in pts[::step] + [pts[-1]])
outb = [b for b in outb if keep_poly(b[3], CR)]
for b in outb:
    b[2] = b[2][:2]
    b[3] = [round(c) if abs(c) > 0 else 0 for c in b[3]] if False else b[3]
roads = [r for r in roads if keep_poly([c for q in r['p'] for c in q], CR + 60)]
rails = [g for g in rails if keep_poly([c for q in g for c in q], CR + 60)]
parks = [g for g in parks if keep_poly([c for q in g for c in q], CR + 60)]
water = [g for g in water if keep_poly([c for q in g for c in q], CR + 60)]
links = [l for l in links if keep_poly(l[4], CR + 40)]
jid2 = {}
for l in links:
    for k in (0, 1):
        if l[k] not in jid2: jid2[l[k]] = len(jid2)
        l[k] = jid2[l[k]]

stops = [("East Fort", 8.48230, 76.94808), ("Overbridge", 8.48941, 76.94738), ("Ayurveda College", 8.49150, 76.94727),
         ("Statue", 8.49722, 76.94834), ("Spencer Junction", 8.50053, 76.94933), ("VJT Hall", 8.50267, 76.94929), ("Palayam", 8.50404, 76.95059)]
cum = [0]
for a, b in zip(rpts, rpts[1:]): cum.append(cum[-1] + math.dist(a, b))
def route_s(q):
    best = (1e9, 0)
    for i, (a, b) in enumerate(zip(rpts, rpts[1:])):
        d = segd(q, a, b)
        if d < best[0]: best = (d, cum[i] + math.dist(a, q))
    return best
stopsXZ = [(n, *P(a, b)) for n, a, b in stops if inside(P(a, b), 20)]
if len(stopsXZ) < 3:
    cand = []
    for nm, ml, q in stopsN:
        d, sq = route_s(q)
        if d < 30 and nm: cand.append((sq, nm, q))
    cand.sort(); stopsXZ = []; lastS = -1e9
    for sq, nm, q in cand:
        if sq - lastS > 350 and all(nm != o[0] for o in stopsXZ): stopsXZ.append((nm[:28], q[0], q[1])); lastS = sq
labels = [("Sree Padmanabhaswamy Temple", 8.48280, 76.94440), ("East Fort", 8.48300, 76.94760), ("Pazhavangadi", 8.48440, 76.94720),
          ("Thampanoor Railway Station", 8.48700, 76.95100), ("Overbridge", 8.48941, 76.94738), ("Secretariat", 8.49720, 76.94950),
          ("Statue Junction", 8.49766, 76.94845), ("Central Stadium", 8.49700, 76.95070), ("University College", 8.50180, 76.94840),
          ("Palayam", 8.50305, 76.95010), ("Kerala University", 8.50330, 76.94730), ("Palayam Juma Masjid", 8.50357, 76.95055),
          ("St. Joseph's Cathedral", 8.50425, 76.95162), ("Bakery Junction", 8.50047, 76.95424), ("Thampanoor Bus Stand", 8.48781, 76.95188)]
labels = [l for l in labels if inside(P(l[1], l[2]), 30)]
LAB_T = {'aerodrome', 'zoo', 'museum', 'attraction', 'stadium', 'mall', 'university', 'beach', 'palace'}
def labkind(t):
    nm = (t.get('name:en') or t.get('name', '')).strip()
    if t.get('tourism') in ('hotel', 'guest_house', 'hostel', 'motel', 'apartment') or nm.lower().startswith(('hotel', 'oyo', 'the ')) or nm in ('Trivandrum', 'Thiruvananthapuram'): return None
    if t.get('shop') and t.get('shop') != 'mall': return None
    if 'building' in t and t.get('tourism') not in ('museum', 'attraction') and t.get('shop') != 'mall' and t.get('aeroway') is None and not nm.lower().endswith(('palace', 'museum')): return None
    for k in ('aeroway', 'tourism', 'leisure', 'amenity', 'shop', 'historic', 'natural'):
        if t.get(k) in LAB_T: return t[k]
    if t.get('name', '').lower().endswith(('technopark', 'beach', 'palace', 'mall', 'medical college')): return 'x'
    return None
seenl = {l[0].lower() for l in labels}
for t, g in list(areaPolys.values()) + [(t, [q]) for t, q in nodes_named]:
    nm = t.get('name:en') or t.get('name', '')
    if not nm or not labkind(t) or nm.lower() in seenl or len(nm) > 40: continue
    n = len(g); cx = sum(q[0] for q in g) / n; cz = sum(q[1] for q in g) / n
    if not inside((cx, cz), 30): continue
    if len(g) > 2:
        ar = abs(sum(g[i][0]*g[(i+1)%n][1]-g[(i+1)%n][0]*g[i][1] for i in range(n)))/2
        if ar < 4000 and labkind(t) not in ('aerodrome', 'zoo', 'museum', 'palace', 'x'): continue
    seenl.add(nm.lower()); labels.append((nm, cx, cz, 'xz'))
# area names (suburbs, neighbourhoods, quarters) and named junctions, straight from OpenStreetMap
import os
places = []
PL_ELEMS = [{'tags': t, '_q': q} for t, q in nodes_named if t.get('place') or t.get('highway') in ('traffic_signals',)]
if PL_ELEMS:
    seenp = set()
    for e in PL_ELEMS:
        t = e.get('tags', {}); nm = t.get('name', '')
        if not nm: continue
        q = e['_q']
        if not inside(q, 20): continue
        kind = 3 if t.get('place') in ('city', 'town', 'municipality') else 2 if t.get('place') in ('village', 'hamlet', 'isolated_dwelling') else 0 if t.get('place') in ('suburb', 'neighbourhood', 'quarter', 'locality') else 1 if (any(k in nm.lower() for k in ('junction', ' jn', 'jct', 'signal')) or t.get('highway') in ('traffic_signals', 'mini_roundabout') or t.get('junction')) else -1
        if kind < 0 or t.get('highway') == 'bus_stop': continue
        key = nm.lower().replace('jn', 'junction')
        if key in seenp: continue
        seenp.add(key); places.append([nm[:40], t.get('name:ml', '')[:40], q[0], q[1], kind])
data = {
    'origin': [LAT0, LON0],
    'box': BOX,
    'types': TYPES,
    'roads': [[r['t'], r['w'], r['b'], r['ow'], r['n'], [c for q in r['p'] for c in q]] + ([r['ml']] if r['ml'] else []) for r in roads],
    'places': places,
    'buildings': outb,
    'route': [c for q in rpts for c in q], 'routeS': [round(c, 1) for q in spts for c in q],
    'stops': [[n, x, z] for n, x, z in stopsXZ],
    'labels': [[l[0], l[1], l[2]] if len(l) > 3 else [l[0], *P(l[1], l[2])] for l in labels],
    'rails': [[c for q in g for c in q] for g in rails],
    'dams': [[c for q in g for c in q] for g in dams],
    'cliffs': [[c for q in g for c in q] for g in cliffs],
    'parks': [[c for q in g for c in q] for g in parks],
    'water': [[c for q in g for c in q] for g in water],
    'wlines': wlines,
    'sea': [[c for q in g for c in q] for g in sea],
    'sand': [[c for q in g for c in q] for g in sand],
    'woods': [[c for q in g for c in q] for g in woods],
    'fields': [[c for q in g for c in q] for g in fields],
    'aero': {'runway': aero['runway'], 'taxiway': aero['taxiway'], 'apron': [[c for q in g for c in q] for g in aero['apron']], 'stand': aero['stand']},
    'shops': [[nm, ml, k, round(q[0], 1), round(q[1], 1)] for nm, ml, k, q in shopsN],
    'region': {'name': RNAME, 'cell': CELLB, 'outer': OUTER},
    'links': links,
    'lm': {k: v for k, v in {'gopuram': P(8.48282, 76.94478), 'templeTank': P(8.48282, 76.94530), 'fortGate': P(8.48278, 76.94728),
           'secretariat': P(8.49717, 76.94957), 'statue': P(8.49766, 76.94850), 'mosque': P(8.50357, 76.95055),
           'cathedral': P(8.50425, 76.95162), 'basilica': P(8.50295, 76.94977), 'station': P(8.48700, 76.95100)}.items() if inside(v, 60) and (k not in ('gopuram', 'templeTank') or (inside(P(8.48282, 76.94478), 90) and inside(P(8.48282, 76.94530), 90)))}
}
s = json.dumps(data, separators=(',', ':'), ensure_ascii=False)
open(out, 'w').write(s)
print('buildings', len(outb), 'roads', len(roads), 'links', len(links), 'shops', sum(len(b[2]) for b in outb), 'size KB', len(s)//1024)
