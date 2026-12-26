# Help more people find a bathroom

There are three ways in. The first two need no code.

1. [Add a bathroom](#1-add-a-bathroom)
2. [Say one is closed or wrong](#2-say-one-is-closed-or-wrong)
3. [Build something](#3-build-something)

Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).

## 1. Add a bathroom

**[Fill in this form](https://github.com/aramisjlopez/gotta-go-nyc/issues/new?template=1-add-a-bathroom.yml).** It takes about two
minutes. You can also press and hold a spot on the map in the app.

**It counts if**

- it is in one of the five boroughs,
- anyone can use it, today, without buying anything, paying a fee or holding a ticket,
- you can walk in, or staff let anyone in who asks.

**It doesn't count if**

- it is for customers, guests, members, students or patients only,
- the code is printed on a receipt,
- it works only because one kind person let you in once.

Restrooms inside the subway turnstiles are welcome. The app shows them only to people who say they are already inside.

**What we need as proof.** One of these is enough:

| Proof                                                                                        | How it is shown in the app |
| -------------------------------------------------------------------------------------------- | -------------------------- |
| The city, the MTA, a library system or another agency lists it                               | Official                   |
| The place's own website, or a sign at the door that you photographed, says anyone may use it | Verified                   |
| You used it yourself. Tell us the day                                                        | Neighbors say so           |

If you don't know the hours, say so. "Hours not published" helps people. A guess sends someone to a locked door.

## 2. Say one is closed or wrong

**In the app:** open the place and tap what you found. No account. The next person sees it.

**Here:** [fill in this form](https://github.com/aramisjlopez/gotta-go-nyc/issues/new?template=2-closed-or-wrong.yml) when something is wrong for
longer than a day or two: closed for construction, gone for good, wrong hours, wrong pin, not free after all.

## What happens to your report

1. A person reads it and checks the proof. If something is missing, they ask.
2. They add the label `approved`. A small script turns the form into a file in `data/`, runs the checks and opens a pull
   request that names you.
3. The pull request is merged, and the open data feed and the app pick it up the same day.

The rest of the list comes straight from the city, the MTA and the libraries. The city's and the MTA's data is refreshed every
day. Library closings need a person: run `npm run data -- --refresh` on your own computer and open a pull request.
[docs/DATA.md](docs/DATA.md) says how, and which source wins when two of them disagree.

## 3. Build something

You need [Node 24](https://nodejs.org) or newer. There are no keys and no accounts.

```sh
git clone https://github.com/aramisjlopez/gotta-go-nyc.git
cd gotta-go-nyc
npm install
npm run dev
```

| Command              | What it does                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`        | The app, reloading as you type                                                             |
| `npm run check`      | Formatting, linting and types. `npm run fix` repairs most of it                            |
| `npm test`           | Unit tests                                                                                 |
| `npm run build`      | The whole site in `dist/`: the app, a page for every place, the offline worker             |
| `npm run preview`    | That site on your machine, with the same headers as the real one and a working reports API |
| `npm run test:e2e`   | A real browser. The first time, run `npx playwright install chromium`                      |
| `npm run data:check` | Checks every place in the list                                                             |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) is one page and tells you where everything lives.

**Looking for something to do?** Start with [what is still missing](README.md#what-is-still-missing). For anything bigger
than an afternoon, [open an idea](https://github.com/aramisjlopez/gotta-go-nyc/issues/new?template=4-idea.yml) first, so nobody builds the same thing twice.

**What makes a pull request easy to merge**

- It does one thing, and says what changed for the person looking for a bathroom.
- `npm run check`, `npm test` and `npm run build` pass. The same checks run on the pull request.
- If it changes what people see, it has a picture of the phone layout, in light and dark.
- New behavior has a test.

**Lines we hold**

- **True first.** Nothing is shown that we can't point to a source for.
- **Free means free.** No sponsored places, no "customers only".
- **Light.** The page has to open fast on an old phone with one bar. The build fails when the budget is passed.
- **Private.** No sign-in, no cookies, no analytics that follow people, no location sent to us.
- **For everyone.** Keyboard, screen reader, 200% text, both themes. [docs/DESIGN.md](docs/DESIGN.md) has the details.

### Editing the data by hand

Every place people added or corrected is one small file, so two people never collide:

- `data/spots/<id>.json` adds a place,
- `data/fixes/<id>.json` corrects one that came from an official list.

[docs/DATA.md](docs/DATA.md) shows both. Run `npm run data` to rebuild the list and `npm run data:check` to check it.

## For maintainers

- Add `approved` to a data issue and the pull request writes itself. If the script can't read the form, it says what is
  missing in a comment and takes the label off. Edit the issue and add the label again.
- Once a day the taps people made in the app are gathered into one issue labeled `digest`. Nothing in it goes live by itself.
- If a daily refresh would change too much at once, it stops and opens an issue. Read it before you run it again.
- Setting up your own copy of the site: [docs/HOSTING.md](docs/HOSTING.md).

By contributing you agree that your code is under the [MIT license](LICENSE) and your data under the
[Open Database License](data/LICENSE.md).
