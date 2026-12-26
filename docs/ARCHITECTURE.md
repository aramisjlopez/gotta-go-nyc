# How it fits together

One page. Everything here serves one moment: someone on a sidewalk, on a phone, in a hurry, maybe without a signal.

So the answer is worked out **on the phone**. There is no server to ask and nothing to wait for. The site is a folder of
files, and the list of bathrooms is one of them.

```mermaid
flowchart LR
  S["City, MTA, libraries,<br/>OpenStreetMap"] --> D["scripts/data"]
  P["data/spots, data/fixes<br/>(people)"] --> D
  D --> J["public/data/places.json"]
  J --> F["Open data feed<br/>GitHub Pages"]
  J --> B["npm run build"]
  B --> W["The site<br/>Cloudflare Pages"]
  W --> A["The app on the phone"]
  F -- "a newer list?" --> A
  A -- "it was closed" --> R["/api/reports"]
  R -- "in the last two days" --> A
  R -- "once a day" --> I["One issue for<br/>the maintainers"]
  I --> P
```

## Where things live

| Folder                            | What is in it                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `src/app`, `src/ui`, `src/styles` | The app: state, screens, looks. Start at `src/main.tsx`. How it should feel: [DESIGN.md](DESIGN.md)        |
| `src/map`                         | The map. A separate download that comes after the answer is on screen                                      |
| `src/lib`                         | The thinking, without any screen: hours, ranking, walking time, search, loading, reports. `types.ts` first |
| `src/sw`                          | The offline worker, and the page's side of it                                                              |
| `scripts/data`, `data/`           | Reads the sources, joins and checks them. How, and which source wins: [DATA.md](DATA.md)                   |
| `scripts/geo`                     | Makes the search index and the simple map that works offline                                               |
| `scripts/site`                    | Everything after Vite: a page for every place, the sitemap, the worker, the size budget, the local preview |
| `scripts/repo`                    | What the workflows run: forms to pull requests, the daily refresh, the digest                              |
| `functions/`, `workers/reports`   | The only code that runs on a server: reports from people at the door. [API.md](API.md)                     |
| `tests/unit`, `tests/e2e`         | Fast tests of the thinking, and a few in a real browser                                                    |
| `.github/`                        | Forms, checks, and the robots                                                                              |

## What happens when someone opens it

1. The page arrives with its styles and asks for the code and the list at the same time. The yellow button is there first.
2. The phone finds itself. `src/lib/rank.ts` walks through the list, asks `src/lib/hours.ts` which ones will still be open on
   arrival, and the sign shows the best one.
3. Only then the map loads.
4. Quietly, after that: is there a newer list, did anyone report a locked door, is there a new version of the app.
5. The offline worker keeps all of it. The next visit starts from the phone, with or without a signal.

## Decisions, and why

**One file for the whole city.** About a thousand places are a small download. It means every question can be answered offline,
nobody's location is ever sent to us, and anyone can take the data.

**The list travels apart from the app.** The app changes when we release it. The list changes when a door closes. Phones look
at a tiny `version.json` and fetch a newer list from the site or from the open data feed, whichever is newest. It is checked
before it is used (`src/lib/validate.ts`): a broken or older file changes nothing.

**A version of the app is sealed.** The worker keeps the page and its code as one set and never mixes two. A new version waits
until the person says yes or closes the page.

**Every place is a real page.** `/place/<id>/` and `/near/<neighborhood>/` are written at build time. They can be read without
JavaScript, found by people who search, and opened on any phone. They never say "open now", because they were written
yesterday. The app does.

**Corrections live in the repo.** A new place or a fix is one small file with its proof, reviewed like code. That is slower
than a database and much harder to vandalize, and the history says who knew what and when.

**A tap at the door is different.** "It was closed" has to reach the next person now, and it stops mattering tomorrow. So
reports go through a small API, count for hours, and disappear after two days. One bored person must not be able to close the
city: the rules are at the top of `workers/reports/src/store.ts`.

**Nothing depends on the server.** Without it, reports wait on the phone or lead to the GitHub form. A fork works on any host
that can serve files.

**The size is a test.** `scripts/site/budget.ts` fails the build when a download grows past its limit.
