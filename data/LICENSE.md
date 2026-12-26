# License for the data

The list of places (`public/data/places.*`, everything in `data/`, and the open data feed) is made available under the
**[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/)** (ODbL). Any rights in individual contents of the database are
licensed under the [Database Contents License 1.0](https://opendatacommons.org/licenses/dbcl/1-0/).

We use this license because part of the list comes from OpenStreetMap, which has the same one. The code is separate: it is
under the [MIT license](../LICENSE).

## What that means

You may use the list for anything, a business included. In return:

- **Say where it came from**, somewhere your readers can see it:

  > Bathroom data from [Gotta Go NYC](https://gottagonyc.pages.dev), under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). Contains data from NYC Open Data and
  > © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

- **Share what you improve.** If you publish a changed version of the list, publish it under the same license.
- **Keep it open.** Don't lock the list itself behind technical measures without also offering an open copy.

This is a summary. The license is what counts.

## The sources and their own terms

Every place names its sources in `sources`. If you only want one of them, filter on `sources[].id` or go to the original.

| `id` | Source | Its terms |
|---|---|---|
| `nyc-restrooms`, `nyc-parks` | [NYC Open Data](https://opendata.cityofnewyork.us/) | "There are no restrictions on the use of Open Data", says the city's [FAQ](https://www.nyc.gov/opendata/get-started/FAQs) |
| `mta` | Metropolitan Transportation Authority | Facts from the agency's public pages and open data. [Its terms](https://www.mta.info/developers/terms-and-conditions) |
| `nypl`, `bpl`, `qpl` | The New York, Brooklyn and Queens public libraries | Facts (addresses, hours, closings) from their public websites |
| `osm` | [OpenStreetMap](https://www.openstreetmap.org) | [ODbL 1.0](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors |
| `venue` | The place's own website | Facts, with a link to the page |
| `community` | People who sent in a correction | ODbL 1.0, given by the contributor |

Gotta Go NYC is independent. It is not run or endorsed by the City of New York, the MTA, the libraries or OpenStreetMap.

## No promises

The list is checked with care and still gets things wrong: doors break and hours change. It comes without any warranty. If you
build on it, please keep the `sources[].checked` dates, so people can judge for themselves.
