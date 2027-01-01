# Trivandrum bus ride

A free-roam 3D drive through Thiruvananthapuram, built from real map data
(© OpenStreetMap contributors, ODbL · Google Open Buildings, CC BY 4.0).

North of Nedumangad the road carries on through Vithura and Kallar and up the
ghat road to Ponmudi: real heights, 21 numbered hairpins, dense forest and hill mist
that is thickest at dawn and in the evening, with passing showers.
The forest has wild elephants, gaur, sambar, spotted deer, wild boar, bonnet macaques
and peafowl. Elephant herds sometimes cross the road or stand on it: traffic stops and
waits, and so should you. A horn or a bump near an elephant earns a trumpet and a short charge.

East of the city the road runs on from Kattakada to Neyyar Dam and its reservoir, and from
Kallikkad into the hills at Amboori. North-west, the coast road leaves Kazhakkoottam and
follows the shore through Perumathura, Anchuthengu and Kadakkavoor to Varkala, with its
red cliffs, the beach below them and the Arabian Sea.

## Run it

### Easiest: the single file (no server)

Run `python3 build_single.py`, then double-click **`Trivandrum bus ride.html`**, which it writes next to this folder.
It holds the game and all 113 map areas, and opens in Chrome, Edge or Firefox.
It needs the internet once, to load Three.js and the Malayalam font.

### From this folder (for development)

The browser won't load the map files from `file://`, so serve the folder:

```bash
python3 -m http.server 5500   # from this folder
```

Then open <http://localhost:5500/index.html>.
VS Code's Live Server (port 5500) works too.

After changing `game.js` or the map files, bump `BUILD` near the top of `game.js`
and the `?v=` tag on the `game.js` script in `index.html`, so browsers don't use old cached copies.
If the page still looks old, hard-refresh with Ctrl+Shift+R.

### On the web (GitHub Pages)

In the repository on GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
pick branch `main` and folder `/ (root)`, and save. After a minute or two the game is at
`https://<user>.github.io/<repository>/`.

## Smooth on slower machines

If the frame rate drops, the game cuts back by itself, one step at a time: first distant traffic and walkers
(they leave only out of sight), then far-off parked vehicles and animals, then shadow updates, the glow, the
tilt-shift blur, and last a little sharpness. When it runs smoothly again for a while, it all comes back.

## Controls

| Key | What it does |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake, then reverse |
| A D / ← → | Steer |
| Space | Hand brake (turn with it to slide the back out) |
| H | Horn |
| E | Open / close the door |
| R | Repair and put the bus back on the nearest road |
| C, 1–7 | Camera views |
| P | Autopilot |
| N | Move the clock forward |
| K | Weather (clear, cloudy, monsoon) |
| L | Headlights: on, bright, off |
| O | Place labels |
| U | Sound on / off |
| V | Change vehicle: bus, car, SUV, autorickshaw, bike, lorry |
| M (or G) | Map of the whole city: search or tap a place, then Directions or Teleport |
| Esc / Tab | Pause menu; closes the map |

On a phone, use the on-screen pedals and steering.

## Files

- `index.html`: the page, the menu and the on-screen controls
- `game.js`: the whole game
- `regions/`: one map file per area of the city, plus `index.json`
- `build_single.py`: makes the single-file version
- `tools/`: download the map data and build the area files (see `tools/README.md`).
  The raw downloads go to `tools/work/`, which is not in the repository (too big for GitHub).

## Credits

Map data © OpenStreetMap contributors, under the ODbL; the area files in `regions/` are a derived database under the same licence.
Building outlines from Google Open Buildings, CC BY 4.0. Hill heights from the Terrain Tiles on AWS (Tilezen; SRTM and other public elevation data). 3D engine: Three.js.
