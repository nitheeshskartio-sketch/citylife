# Heights for the land beyond the city (Ponmudi, Neyyar, Varkala): Terrarium elevation tiles (AWS Open Data "elevation-tiles-prod", from SRTM and others),
# zoom 13 (about 19 m a pixel), stitched into work/dem/dem.json: metres above sea level on a grid in game coordinates.
import math, os, io, json, sys, urllib.request
from PIL import Image
# usage: python3 -I dem_fetch.py [NAME S W N E]   (no arguments: the Ponmudi box, into work/dem/dem.json)
S, W, N, E = 8.60, 76.97, 8.80, 77.18
OUT = 'work/dem/dem.json'
if len(sys.argv) > 5: S, W, N, E = map(float, sys.argv[2:6]); OUT = 'work/dem/dem_%s.json' % sys.argv[1]
Z = 13
def tile(lat, lon):
    n = 2 ** Z; x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y
x0, y0 = tile(N, W); x1, y1 = tile(S, E)
os.makedirs('work/dem', exist_ok=True)
tiles = {}
for tx in range(int(x0), int(x1) + 1):
    for ty in range(int(y0), int(y1) + 1):
        f = 'work/dem/%d_%d_%d.png' % (Z, tx, ty)
        if not os.path.exists(f):
            req = urllib.request.Request('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png' % (Z, tx, ty), headers={'User-Agent': 'three-js-demo/1.0'})
            open(f, 'wb').write(urllib.request.urlopen(req, timeout=60).read())
        tiles[(tx, ty)] = Image.open(f).convert('RGB').load()
print('tiles', len(tiles))
def height(lat, lon):  # bilinear in the tiles
    x, y = tile(lat, lon); px, py = x * 256 - .5, y * 256 - .5
    ix, iy = math.floor(px), math.floor(py); fx, fy = px - ix, py - iy
    def h(i, j):
        r, g, b = tiles[(i // 256, j // 256)][i % 256, j % 256]
        return r * 256 + g + b / 256 - 32768
    return (h(ix, iy) * (1 - fx) + h(ix + 1, iy) * fx) * (1 - fy) + (h(ix, iy + 1) * (1 - fx) + h(ix + 1, iy + 1) * fx) * fy
LAT0, LON0 = 8.4935, 76.949
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
D = 20  # grid step in metres
gx0 = round((W - LON0) * KX); gz0 = round(-(N - LAT0) * KZ); gx1 = round((E - LON0) * KX); gz1 = round(-(S - LAT0) * KZ)
nx = (gx1 - gx0) // D + 1; nz = (gz1 - gz0) // D + 1
H = []
for j in range(nz):
    z = gz0 + j * D; lat = LAT0 - z / KZ
    for i in range(nx):
        x = gx0 + i * D; lon = LON0 + x / KX
        H.append(round(max(0, height(lat, lon)), 1))  # the sea is at sea level, not its bed
json.dump({'x0': gx0, 'z0': gz0, 'd': D, 'nx': nx, 'nz': nz, 'h': H}, open(OUT, 'w'), separators=(',', ':'))
print('grid', nx, 'x', nz, 'min', min(H), 'max', max(H))
# spot checks
for nm, la, lo in [('Nedumangad', 8.6033, 77.0020), ('Ponmudi', 8.7597, 77.1163), ('Kattakada', 8.5071, 77.0800), ('Neyyar Dam', 8.5326, 77.1428), ('Amboori', 8.5040, 77.1920), ('Varkala cliff', 8.7333, 76.7050)]:
    if S <= la <= N and W <= lo <= E: print(nm, round(height(la, lo)))
