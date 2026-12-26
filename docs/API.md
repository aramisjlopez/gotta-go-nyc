# Open data and API

Two things: the **list**, which is a file anyone may use, and the **reports**, a small API that the app talks to.

## The list

|             |                                                            |                                          |
| ----------- | ---------------------------------------------------------- | ---------------------------------------- |
| JSON        | https://aramisjlopez.github.io/gotta-go-nyc/places.json    | Everything, in the shape the app uses    |
| GeoJSON     | https://aramisjlopez.github.io/gotta-go-nyc/places.geojson | The same, for maps                       |
| CSV         | https://aramisjlopez.github.io/gotta-go-nyc/places.csv     | The main facts, for spreadsheets         |
| The version | https://aramisjlopez.github.io/gotta-go-nyc/version.json   | `{ "generated": "...", "places": 1100 }` |

The same files are at `https://gottagonyc.pages.dev/data/`. Any page may load them. There is no key and no sign-up.

**Be kind to it.** The list changes once a day at most. Keep a copy, look at `version.json` first, and download the list only
when `generated` is newer than yours.

**License.** [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/), because some rows come from
OpenStreetMap. Use it for anything. Say where it comes from, and share a changed list under the same license.
[data/LICENSE.md](../data/LICENSE.md) has a line you can copy and the terms of each source.

### One place

```json
{
  "id": "example-library",
  "name": "Example Library",
  "kind": "library",
  "lat": 40.73461,
  "lon": -73.99912,
  "borough": "Manhattan",
  "hood": "Greenwich Village",
  "address": "1 Example St",
  "find": "Third floor, past the elevators",
  "access": "ask",
  "status": "open",
  "hours": { "week": [[], [[600, 1080]], [[600, 1080]], [[600, 1200]], [[600, 1200]], [[600, 1020]], [[600, 1020]]] },
  "stepFree": "yes",
  "changing": null,
  "gender": "all-gender",
  "period": null,
  "trust": "verified",
  "sources": [{ "id": "venue", "url": "https://example.org/restrooms", "checked": "2026-12-01" }],
  "updated": "2026-12-01"
}
```

| Field                                      | Values                                                                                                                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                                       | Stable for the life of the place. Its page is `/place/<id>/`                                                                                                                                           |
| `kind`                                     | `park`, `library`, `plaza`, `transit`, `civic`, `store`, `kiosk`                                                                                                                                       |
| `access`                                   | `walk-in`, `ask` (ask staff or for a key), `phone` (the door unlocks with a phone), `bag-check` (security at the entrance), `fare` (inside the turnstiles: only free if you are already in the subway) |
| `status`                                   | `open` (then `hours` decide), `closed` (for repairs or longer), `winter` (until spring), `gone` (kept so that old links can say so)                                                                    |
| `stepFree`                                 | `yes`, `partly`, `no`                                                                                                                                                                                  |
| `changing`                                 | A changing table: `yes`, `womens`, `mens`, `all-gender`, `no`                                                                                                                                          |
| `gender`                                   | `all-gender`, `men-women`, `both`                                                                                                                                                                      |
| `period`                                   | Free menstrual products: `true` or `false`                                                                                                                                                             |
| `trust`                                    | `official` (a city or agency list), `verified` (the place's own site says so), `community` (neighbors say so)                                                                                          |
| `sources`                                  | Where we read it and the day we last looked                                                                                                                                                            |
| `accessNote`, `statusNote`, `find`, `text` | Plain words for people                                                                                                                                                                                 |

**`null` means nobody has published it.** It does not mean no. Please keep that difference in what you build.

The exact types, with comments, are in [`src/lib/types.ts`](../src/lib/types.ts).

### Hours

`hours` is `null` when they are not published. Otherwise `week` has seven days, **Sunday first**. A day is a list of spans in
minutes after midnight, New York time:

| Value                      | Meaning                                                         |
| -------------------------- | --------------------------------------------------------------- |
| `[[480, 1320]]`            | 8 AM to 10 PM                                                   |
| `[[480, 720], [780, 960]]` | Closed for an hour at noon                                      |
| `[[360, 1500]]`            | 6 AM to 1 AM: a close past 1440 runs into the next day          |
| `[[0, 1440]]`              | All day                                                         |
| `[[420, -1]]`              | 7 AM to dusk. `-1` is dusk and `-2` is dawn, worked out per day |
| `[]`                       | Closed                                                          |
| `null`                     | Not published for this day                                      |

`seasons` replaces the week between two dates (`MM-DD`, both included, may run over New Year). `dates` replaces a single day
(`YYYY-MM-DD`) and wins over everything. `atLeast` means that the source promises these hours and stays open later when the
days are long. `src/lib/hours.ts` does all of this and has no dependencies, so you can take it.

### What we promise

- Fields may be added. A field never changes its meaning: if one had to, `version` at the top of the file would become `2`.
- An `id` is never given to another place.
- A place that is gone stays in the list with `"status": "gone"`.

## Reports

People at the door tap "It was closed", without an account. This API is for the app. Its limits are small, because it runs on a
free plan. If you want to build something on it, [open an idea](https://github.com/aramisjlopez/gotta-go-nyc/issues/new?template=4-idea.yml) first.

### `GET /api/reports`

What people said in the last 48 hours, by place id. Up to a minute old.

```json
{ "bryant-park": { "open": 0, "closed": 2, "dirty": 0, "wrong": 0, "last": "2026-12-25T17:00:00.000Z" } }
```

The numbers are people, not taps, after the rules that keep one bored person from closing the city:

1. Two people who say the same thing about a place on the same day count for 48 hours.
2. One person counts for 12 hours, and only while they have said it about at most three places that day.
3. When more than 30 places were called closed by one person each within six hours, single voices stop counting until it is
   calm again.
4. "Open" and "closed" can't both be true. The newest one that counts wins.

### `POST /api/reports`

```json
{ "id": "bryant-park", "kind": "closed", "ago": 25 }
```

`kind` is `open`, `closed`, `dirty` or `wrong`. `ago` is optional: the minutes since the tap, for a phone that had no signal, up
to 12 hours. One person can say the same thing about a place once in three hours, and send 12 reports a day.

### `POST /api/suggestions`

```json
{ "name": "Pier 99 restroom", "how": "By the gate, walk in", "lat": 40.7712, "lon": -73.9949 }
```

A place we don't have. It has to be in the five boroughs. It is shown to nobody but the maintainers, who check it. Five a day
from one person.

### Answers

| Status | Meaning                                                                      |
| ------ | ---------------------------------------------------------------------------- |
| `201`  | Kept                                                                         |
| `200`  | Kept already. Nothing to do                                                  |
| `400`  | Something is missing or makes no sense. `error` says what                    |
| `403`  | The request did not come from the app's own page                             |
| `404`  | We don't know that place                                                     |
| `429`  | Too many. With `Retry-After` it is about this minute, without it about today |
| `501`  | This copy of the site has no storage. Use the forms on GitHub                |
| `503`  | The storage is resting. Try again later                                      |

### What is kept

The place, the kind, the time, and a code that stands for the network address. The code is made with a random key that is new
every day and deleted after two, so after that nobody can turn it back into an address, us included. Reports are deleted after
two days. Only a count per place stays for 30 days, so a door that is always closed gets noticed.

### For maintainers

`GET /api/digest` lists new suggestions and places that several people called closed or wrong. `POST` it back to mark it as read.
Both need `Authorization: Bearer <DIGEST_TOKEN>`. `scripts/repo/digest.ts` does this once a day.
