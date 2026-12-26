<p align="center">
  <a href="https://gottagonyc.pages.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp" />
      <img src="docs/images/hero-light.webp" width="960" alt="Gotta Go NYC on a phone and on a laptop: a 3D map of New York with a black sign that says how many minutes to walk and which way" />
    </picture>
  </a>
</p>

<h1 align="center">Gotta Go NYC</h1>

<p align="center">
  <strong>The nearest free bathroom in New York City.</strong><br />
  No purchase. No account. Works without a signal.
</p>

<p align="center">
  <a href="https://gottagonyc.pages.dev"><strong>Open the map: gottagonyc.pages.dev</strong></a>
</p>

## Help keep it true

The first two take a minute and need no code.

|                                                 |                                                                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **You know one we're missing**                  | [Add a bathroom](https://github.com/aramisjlopez/gotta-go-nyc/issues/new?template=1-add-a-bathroom.yml)    |
| **You found one closed, or something is wrong** | [Report a problem](https://github.com/aramisjlopez/gotta-go-nyc/issues/new?template=2-closed-or-wrong.yml) |
| **You want to build something**                 | [What is still missing](#what-is-still-missing) and the [contributing guide](CONTRIBUTING.md)              |

## What it does

- **One button.** It finds where you are, picks the nearest bathroom that will still be open when you get there, and
  shows a sign with an arrow, the minutes on foot and how to get in.
- **Only free ones.** Nothing that needs a purchase, a ticket or a fee. Bathrooms past the turnstiles stay hidden unless
  you say you are already in the subway.
- **Honest about closed.** Winter shutdowns and long repairs come from Parks Department records, and holidays from the
  libraries. When the hours are not published, it says so.
- **Works underground.** After one visit, the list, the search and a simple map work with no connection.
- **A 3D map that stays cool.** It draws only when something moves, and it turns itself flat on a slow phone.
- **For everyone.** Filter by step-free access, changing tables, all-gender rooms and free period products. Keyboard,
  screen reader and large text all work. English, Spanish and Chinese.
- **Private.** Your location never leaves your phone. No accounts and no trackers.

## Where the information comes from

| Source                                                                                                                            | What we take from it                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [NYC Open Data: Public Restrooms](https://data.cityofnewyork.us/d/i7jb-7jku)                                                      | The city's list: places, hours, access, amenities                                     |
| [NYC Parks records](https://data.cityofnewyork.us/d/9byw-znpj)                                                                    | Which park bathrooms are shut for winter or repairs, and how the last inspection went |
| [Brooklyn Public Library](https://www.bklynlibrary.org/locations)                                                                 | Hours of each branch, holidays, branches shut for repairs                             |
| [New York](https://www.nypl.org/help/closings) and [Queens](https://www.queenslibrary.org/aux/holiday-schedules) public libraries | The holidays they announce. Their weekly hours come from the city's list              |
| [MTA station amenities](https://data.ny.gov/d/6yjv-fk7g)                                                                          | Bathrooms inside subway stations                                                      |
| [OpenStreetMap](https://www.openstreetmap.org/copyright)                                                                          | The map itself, and a second opinion on our pins                                      |
| People like you                                                                                                                   | New places, closings and corrections                                                  |

A robot reads the city's, the Parks Department's and the MTA's open data every day and refuses to publish when something
looks off. The library websites turn robots away, so library closings are updated by a person. How it all fits together:
[docs/DATA.md](docs/DATA.md).

## What is still missing

Each of these is a good place to start.

- **Indoor places the city does not list:** stores, food halls, museums and atriums that let anyone in. Each needs a link
  or a visit as proof. None are in yet.
- **Live hours for the New York and Queens libraries.** Theirs are the city's list from November 2026.
- **Hours for the places that publish none.** The app says so on each of them.
- **A closer look on real phones,** old ones above all.

## Use the data

Free to use, updated daily:
[JSON](https://aramisjlopez.github.io/gotta-go-nyc/places.json) ·
[GeoJSON](https://aramisjlopez.github.io/gotta-go-nyc/places.geojson) ·
[CSV](https://aramisjlopez.github.io/gotta-go-nyc/places.csv).
The fields are described in [docs/API.md](docs/API.md).

## Run it

You need [Node](https://nodejs.org) 24 or newer. No keys, no accounts.

```sh
git clone https://github.com/aramisjlopez/gotta-go-nyc.git
cd gotta-go-nyc
npm install
npm run dev
```

| Command              | What it does                                              |
| -------------------- | --------------------------------------------------------- |
| `npm run dev`        | The app at `http://localhost:5173`, reloading as you type |
| `npm run check`      | Formatting, linting and types                             |
| `npm test`           | Unit tests                                                |
| `npm run data`       | Rebuilds the list from the public sources                 |
| `npm run data:check` | Checks the places you added or fixed by hand              |
| `npm run build`      | The finished site in `dist/`                              |

## Find your way around

```
data/        places and fixes added by people, one small file each
scripts/     the data pipeline, the search index, the static pages
src/app      the state and the addresses
src/ui       what you see
src/map      the 3D map and its flat, offline cousin
src/lib      opening hours, walking, search, reports
functions/   the small server side for reports
docs/        how it works and why
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) is one page, and [docs/DESIGN.md](docs/DESIGN.md) explains why it looks the way it does.

## Licenses

The code is [MIT](LICENSE). The data is under the [Open Database License](data/LICENSE.md), the one OpenStreetMap uses, so
places can move between the two. Map by [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://openmaptiles.org), data from
[OpenStreetMap](https://www.openstreetmap.org/copyright). Type: Atkinson Hyperlegible Next, from the Braille Institute.
Icons: [Phosphor](https://phosphoricons.com).

Independent, and not run by the City of New York or the MTA. Always check the door.
