# The data

Two kinds of files are written by hand. Everything else is built from public sources by `npm run data`.

| You want to                       | Add a file             | Named after                             |
| --------------------------------- | ---------------------- | --------------------------------------- |
| add a bathroom that is not listed | `data/spots/<id>.json` | the place, like `brookfield-place.json` |
| correct one, or report it closed  | `data/fixes/<id>.json` | the id at the end of the place's link   |

Never edit `public/data/places.json`. It is written again on every build.

## Add a bathroom

`data/spots/brookfield-place.json`:

```json
{
  "$schema": "../schema/spot.schema.json",
  "name": "Brookfield Place",
  "kind": "store",
  "lat": 40.71325,
  "lon": -74.01537,
  "access": "walk-in",
  "find": "Second floor, by the food court.",
  "hours": "Mon-Sat 10 AM-8 PM; Sun 11 AM-6 PM",
  "source": {
    "type": "website",
    "url": "https://example.com/visit",
    "checked": "2026-12-25",
    "says": "Restrooms are on the second level"
  }
}
```

**Needed:** `name`, `kind`, `lat`, `lon`, `access`, `source`.

| Field             | What to write                                                                                                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`            | The name people use. Not all capitals.                                                                                                                                                                                    |
| `kind`            | `park`, `library`, `plaza` (indoor public space in a private building), `transit`, `civic` (museums, courts, visitor centers), `store` (department stores, malls, food halls), `kiosk` (a stand-alone unit on the street) |
| `lat`, `lon`      | Where the door is. In most map apps, press and hold on the spot. In New York, `lat` is about 40.7 and `lon` about -74.0.                                                                                                  |
| `access`          | `walk-in`, `ask` (for a key, a code, or to be let in), `phone` (a phone unlocks the door), `bag-check`, `fare` (inside the subway turnstiles)                                                                             |
| `accessNote`      | What to say or do to get in, in one short sentence.                                                                                                                                                                       |
| `find`            | Where to look once you are inside.                                                                                                                                                                                        |
| `address`         | Street address or cross streets.                                                                                                                                                                                          |
| `hours`           | Plain words: `"Mon-Fri 8 AM-10 PM; Sat-Sun 9 AM-10 PM"`, `"Daily 7 AM-dusk"`, `"Apr-Oct: 8 AM-9 PM; Nov-Mar: 8 AM-5 PM"`, `"24/7"`. Days you leave out are closed. Use `null`, or leave it out, if nobody publishes them. |
| `dates`           | Days that are different: `{"2026-12-25": "closed", "2026-12-31": "9 AM-3 PM"}`                                                                                                                                            |
| `status`          | `open` (the default), `closed` for now, `winter` (shut when it gets cold), `gone` for good                                                                                                                                |
| `statusNote`      | Why it is closed, and until when if known.                                                                                                                                                                                |
| `stepFree`        | `yes`, `partly`, `no`. Can someone in a wheelchair get in and use it?                                                                                                                                                     |
| `changing`        | `yes`, `womens`, `mens`, `all-gender`, `no`. Where the baby changing table is.                                                                                                                                            |
| `gender`          | `all-gender`, `men-women`, `both`                                                                                                                                                                                         |
| `period`          | `true` if there are free period products, `false` if not                                                                                                                                                                  |
| `operator`, `url` | Who runs it, and its own web page.                                                                                                                                                                                        |

**`source`** says how you know, so the next person can check:

| Field     | What to write                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------- |
| `type`    | `website`: the place's own page says so. `visit`: you went and looked. `other`: anything else, explained in `says`. |
| `url`     | The page. Needed for `website`.                                                                                     |
| `checked` | The day you looked, `YYYY-MM-DD`.                                                                                   |
| `says`    | What the page or the sign says, in a few words.                                                                     |

If you do not know something, leave it out. "Not known" is a fine answer and a guess is not.

**What belongs here:** free for anyone who walks in, without buying anything, paying a fee or needing a ticket. A
restaurant or a coffee shop that lets customers use its bathroom does not.

## Correct a bathroom, or report it closed

`data/fixes/stone-avenue-library.json`:

```json
{
  "$schema": "../schema/fix.schema.json",
  "reason": "The library closed for repairs in December.",
  "source": { "type": "visit", "checked": "2026-12-25", "says": "Sign on the door" },
  "until": "2027-03-31",
  "set": {
    "status": "closed",
    "statusNote": "Closed for repairs until spring"
  }
}
```

- `set` holds only the fields that change. They are the same fields as above.
- `until` is optional. After that day the fix is ignored and the build asks for the file to be removed.
- A fix wins over every source. When the source catches up and says the same, the build says so, and the file can go.

To report one closed, `set` is `{"status": "closed", "statusNote": "..."}`. To say it is back,
`{"status": "open"}`.

## Check your work

```
npm run data:check
```

It works offline and takes a second. Every message names the file and the field and says what to write instead. Editors
that understand JSON Schema, such as VS Code, also complete the fields as you type.

## Build the list

```
npm run data                 build from the sources, fetching only what is not in .cache/ yet
npm run data -- --refresh    fetch everything again first
npm run data -- --dry-run    show what would change and write nothing
npm run data -- --accept     write even though a lot changed, after you looked at why
```

It needs Node 24 and no keys. It writes:

| File                                       | What it is                                                                                                |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `public/data/places.json`                  | What the app reads. One place per line. The shape is in `src/lib/types.ts`.                               |
| `public/data/places.geojson`, `places.csv` | The same places for maps and spreadsheets.                                                                |
| `data/ids.json`                            | Every id ever published, so links keep working when a name or a pin is corrected.                         |
| `data/snapshots/`                          | Copies of two sources that are too slow for every build. `node scripts/data/snapshots.ts` refreshes them. |

The build refuses to write when something looks broken: a source that lost a tenth of its rows, a column that went
missing, more than 3 in 100 places about to disappear, or far fewer places open than before. It says why. If the change
is real, use `--accept`.

## Where it comes from

| Source                                                                                                                            | What we take from it                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [Public Restrooms](https://data.cityofnewyork.us/d/i7jb-7jku), NYC Open Data                                                      | The backbone: names, pins, hours, step-free access, changing tables                       |
| [Parks restrooms](https://data.cityofnewyork.us/d/9byw-znpj), inspections, supervisor visits and building outlines, NYC Open Data | Long closures, which ones shut in winter, exact pins, the last inspection                 |
| [Public Computer Centers](https://data.cityofnewyork.us/d/sejx-2gn3), NYC Open Data                                               | A second list of library hours and addresses, to catch typing mistakes                    |
| [Brooklyn Public Library](https://www.bklynlibrary.org/locations)                                                                 | Weekly hours, holidays, branches closed for renovation                                    |
| [Station amenities](https://data.ny.gov/d/6yjv-fk7g), data.ny.gov                                                                 | Bathrooms inside subway stations                                                          |
| [Subway stations](https://data.ny.gov/d/39hk-dx4f), data.ny.gov                                                                   | The nearest stops                                                                         |
| [Neighborhood areas](https://data.cityofnewyork.us/d/9nt8-h7nd), NYC Open Data                                                    | Borough and neighborhood                                                                  |
| [New York](https://www.nypl.org/help/closings) and [Queens](https://www.queenslibrary.org/aux/holiday-schedules) public libraries | The days they announce as closed, typed in by hand in `scripts/data/sources/libraries.ts` |
| [OpenStreetMap](https://www.openstreetmap.org/copyright)                                                                          | A check on our pins, and a hint of what we miss                                           |
| The venue's own website                                                                                                           | For places people add, one file each in `data/spots/`. None yet                           |

The Brooklyn library's website answers a computer at home and turns GitHub's servers away. So the daily refresh keeps the
library's last answer (`data/snapshots/bpl-branches.json`) with the date it was read, and says so in its log. To update it, run
`npm run data -- --refresh` on your own computer and open a pull request.

### What is left out, and why

- **The city's automatic public toilets.** They cost 25 cents, so they are not free, although the city's list says
  "free to use".
- **Restaurants, cafes and hotels**, where the bathroom is for customers.
- **Rows for staff or tenants only.**

### Whether a park bathroom is open

The city publishes four records about its park bathrooms, and they do not always agree. The rules, in order:

1. Closed for good in the Parks Department's list: gone.
2. Closed for construction, repairs or no power, there or on the city's list: closed. If a park supervisor used it
   after that, the note says so.
3. No heat, or listed as seasonal, during the cold months: open only if a supervisor found it open in the last 60 days.
4. Listed as open, but locked on the last two or more visits: closed, with the date.
5. Otherwise open. If the last visit found it locked, the note says so.

They lean one way on purpose. Sending someone in a hurry to a locked door is worse than leaving out one that was open.

### Hours

- Most park bathrooms are listed as "8 AM to 4 PM, open later seasonally". The Parks Department does not publish the
  later closing time or the months. So from April to October the app says "open, probably" between 4 PM and dusk, and in
  the other months it says closed after 4 PM.
- The websites of the New York and Queens libraries turn programs away. Their weekly hours are the city's, and a person
  types in the holidays they announce. A public holiday they have not announced yet counts as closed.
- Hours that a person had to interpret are listed with the reason in `scripts/data/lib/hours-text.ts`.
- Walking times to the subway are the straight line times 1.27, the average detour on a street grid.

## Use it in your own project

The files are open to everyone, no key needed:

- `https://aramisjlopez.github.io/gotta-go-nyc/places.json`
- `https://aramisjlopez.github.io/gotta-go-nyc/places.geojson`
- `https://aramisjlopez.github.io/gotta-go-nyc/places.csv`

The list is offered under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/), the one
OpenStreetMap uses. Credit "Gotta Go NYC and NYC Open Data". Things change: show
your users the `checked` dates.
