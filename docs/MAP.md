# The map

The map answers one question: where is the bathroom from here? It has to look sharp, start at once, work without a
connection, and never heat up a phone.

## Two maps behind one handle

`createMap` in `src/map/index.ts` runs two maps and shows one of them.

- **The simple map** (`lite.ts`) is a plain canvas: the shore, the parks, the names and the pins. It needs no graphics
  chip and no connection, and it draws in the first frame.
- **The full map** (`gl.ts`) is [MapLibre](https://maplibre.org) with our own style: streets, buildings, stations. It
  loads behind the simple one and fades in when its first picture is complete.

So there is never a blank screen. If the full map can't start, or its tiles don't come, or the graphics chip gives up,
the simple one is still there with the same pins and the same place chosen, and the full one comes back when it can.

| File         | What it does                                                                       |
| ------------ | ---------------------------------------------------------------------------------- |
| `index.ts`   | The handle the app uses. Decides which map is on screen.                           |
| `config.ts`  | Tile source, credits, zoom limits, tilt, flight times, how pins are grouped.       |
| `palette.ts` | Every color, day and night.                                                        |
| `style.ts`   | The layers of the full map, built from the palette.                                |
| `pins.ts`    | The pins and other marks, drawn in code from the shape of the brand mark.          |
| `names.ts`   | Boroughs, neighborhoods, landmarks, stations, rivers and bays.                     |
| `camera.ts`  | The arithmetic: tilt, city limits, where to stand to see a place beside the sheet. |
| `pace.ts`    | Watches frame times and gives things up on a slow device.                          |
| `gl.ts`      | The full map: MapLibre, taps, pins, tiles that fail.                               |
| `lite.ts`    | The simple map.                                                                    |

The element you hand to `createMap` has to be positioned (`relative`, `absolute` or `fixed`): the map fills it.

## Modes

| Mode   | What you get                                                                                       |
| ------ | -------------------------------------------------------------------------------------------------- |
| `auto` | The full map, stepping down by itself on a slow device. Simple if data is saved or the line is 2G. |
| `3d`   | The full map, always at its best.                                                                  |
| `flat` | Streets from straight above, no buildings.                                                         |
| `lite` | The simple map. Nothing is asked from the tile server.                                             |
| `off`  | No map at all.                                                                                     |

`?map=lite` in the address (or any other mode) wins over `auto`. A browser driven by a test (`navigator.webdriver`) gets
the simple map in `auto`, so tests never need the network. Use `?map=3d` to test the full one.

`onStatus` says what is on screen: `loading` (the simple map is there and works, the full one is on its way), `ready`
(the full map), `lite` (the simple map, for now or for good), `failed` (only for `off`).

## Reading the pins

The pin is the brand mark: a roll of toilet paper that is also a map pin. Its state is in its shape as well as its color.

| Pin                                     | Meaning                   |
| --------------------------------------- | ------------------------- |
| Black with a full yellow ring           | Open now                  |
| Black, a quarter of the ring, in orange | Closes soon               |
| Black, the ring in four pieces          | Probably open             |
| Gray outline, hollow                    | Closed                    |
| Gray, small                             | Hours not known           |
| Large and yellow, name beside it        | The one that is chosen    |
| Circle with a number                    | That many, close together |

A chosen place that is closed is large but white and gray. Yellow always means you can go.

Pins are drawn after the buildings, so no tower ever hides one. The dots from the person to the chosen place show the
direction, not a route. They run straight through the blocks on purpose.

## Changing colors

Edit `src/map/palette.ts`. `DAY` and `NIGHT` have the same names in both, and both maps, the pins and the labels follow.
The colors that also exist in `src/styles/tokens.css` (`ink`, `paper`, `go`, `you`...) must stay equal to it, and
`tests/unit/map/style.test.ts` fails if they don't. It also fails if a label gets hard to read on its background, or if
anything except the chosen pin turns yellow.

Buildings take their brightness from a light in the southwest: `sun` and `sunIntensity` for the side it reaches, `shade`
and `shadeIntensity` for everything. Roofs should stay a little darker than the streets, or the streets disappear.

## Changing the tile source

Set `TILES` in `config.ts` to another TileJSON address with the [OpenMapTiles](https://openmaptiles.org/schema/) layers,
and `CREDITS` to what that source asks for. Point it at the TileJSON and never at a tile path: tile paths carry a date and
stop working after a few weeks. If the source lives somewhere else, add it to `connect-src` in `public/_headers`.

We ask the tile server for tiles and nothing else. Labels use the typeface that the page already has, and icons are drawn
in code, so there are no font or icon files to fetch.

## What it is allowed to cost

Measured on 25 December 2026 on a laptop's built-in graphics (AMD Radeon 780M).

| What                                         | Budget       | Measured                                |
| -------------------------------------------- | ------------ | --------------------------------------- |
| Frames drawn while nothing moves             | 0            | 0, also with the person's dot on screen |
| Phone, 390 x 844 at 2x, panning over Midtown | under 20 ms  | 16.6 ms, 95% under 18.7 ms              |
| Laptop, 1280 x 800, panning over Midtown     | under 20 ms  | 16.7 ms, 95% under 20.3 ms              |
| First full picture after `createMap`         | under 2 s    | about 1 s                               |
| Simple map, code                             | under 12 KB  | 9 KB                                    |
| Full map, our code                           | under 12 KB  | 8.4 KB                                  |
| MapLibre and its worker                      | under 420 KB | 406 KB                                  |
| Shore, parks and names                       | under 80 KB  | 69 KB                                   |
| Tiles: first picture                         | under 0.5 MB | 0.23 MB                                 |
| Tiles: find, choose and look around          | under 1.5 MB | 1.3 MB                                  |

File sizes are from a production build, compressed (gzip). 16.7 ms is one frame at 60 a second, the most this screen
shows.

How it stays that way. Please keep these:

- **Nothing loops.** No pulsing dot, no animated line, no render loop. When the map is still, it draws nothing.
- **The low-power chip.** The map asks for it, and draws at most 3.6 million pixels a frame, 2 for each point.
- **Buildings only up close**, in a single pass, with no shadows, terrain or sky.
- **Tiles up to zoom 14**, and a small cache.
- **It steps down, never up.** In `auto`, two slow stretches in a row while a person moves the map cost one level: first
  sharpness, then small buildings, then all of them. The level is kept until the tab closes.
- **A hidden tab does no work.**

To check for yourself, open the app with `?map=3d` and run this in the console. It counts what the graphics chip is asked to
draw for two seconds, and should say 0 when you leave the map alone:

```js
let drawn = 0;
const { drawElements } = WebGL2RenderingContext.prototype;
WebGL2RenderingContext.prototype.drawElements = function (...args) {
  drawn++;
  return drawElements.apply(this, args);
};
setTimeout(() => console.log(drawn), 2000);
```

## Names

Neighborhoods, landmarks and (on the simple map) stations come from `public/data/search.json`, the same list the search box
uses. A higher weight there means the name shows from farther away. Boroughs and the big waters are at the top of `config.ts`
and `names.ts`. Streets, parks and the towns around the city come from the tiles.

The shore and the parks of the simple map come from `public/data/land.json`.

## Good to know

- The soft shade at the foot of the walls uses a MapLibre setting that is still marked experimental
  (`fill-extrusion-ambient-occlusion-wall-*` in `style.ts`). If an update drops it, the style test says so, and the two
  lines can go.
- Tilt follows the zoom: flat from far away, 50 degrees up close. Once a person tilts the map, theirs is kept.
- The middle of the map stays inside the city. The edges may go past it, so the shore is never stuck to the side of the
  screen.
- `focus` and `fit` aim for the part of the screen that the panel, the sheet and the search bar leave free.
- Tiles that fail are asked for again every 12 seconds and when the connection returns. Until then the shore and parks fill
  the gap.
- For people who can't see the map it has a name, "Map of free bathrooms. The list has the same places.", and nothing else.
  The list does the work.
