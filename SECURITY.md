# Security

Found a way to break this, or to see something you shouldn't? Please tell us privately first.

**[Report it here](https://github.com/aramisjlopez/gotta-go-nyc/security/advisories/new).** Only the maintainers can read it. You need a GitHub account.

Say what you found, how to repeat it, and what someone could do with it. Please don't test against the live site in a way that
gets in the way of people using it. `npm run preview` runs the whole thing on your own machine.

A person reads every report. We fix what is real and credit you if you like. There is no bounty.

Only the newest version is supported: the one at <https://gottagonyc.pages.dev>.

## What there is to protect

- **There are no accounts, no passwords and no payments.**
- **Your location stays on your phone.** The page works out the nearest bathroom by itself. Two things are sent elsewhere, and only
  when you use them: the map asks OpenFreeMap for the tiles around the spot you look at, and a street address you type goes to the
  city's address search.
- **Reports are anonymous.** To stop one person from flooding the list, the server keeps a scrambled form of the network address
  for a day. The key it is scrambled with is random, new every day and deleted after two, so nobody can turn it back, us included.
- **The open data feed** is checked before the app uses it. A broken or older file is ignored.
