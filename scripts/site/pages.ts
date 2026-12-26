/**
 * A real page for every place, neighborhood and borough: readable without JavaScript, findable by people who search. When
 * JavaScript runs, the app takes the page over.
 *
 * What is written here stays true until the next build. "Open now" is the app's job; a page says the weekly hours.
 */
import { nearPath, placePath, slug } from '../../src/lib/links.ts';
import { walkBetween } from '../../src/lib/rank.ts';
import type { Borough, LatLon, Place, PlacesFile, Week } from '../../src/lib/types.ts';
import { Html, html, jsonLd } from './html.ts';
import * as words from './words.ts';

export const SITE = 'https://gottagonyc.pages.dev';
export const REPO = 'https://github.com/aramisjlopez/gotta-go-nyc';

export interface Page {
  /** Folder in the site, without slashes around it: `place/bryant-park`. */
  path: string;
  title: string;
  description: string;
  body: Html;
  extra?: Html;
  /** `YYYY-MM-DD`, for the sitemap. */
  updated?: string;
  hidden?: boolean;
  /** A list to read. The app does not take it over: someone who asked for the East Village wants the East Village. */
  plain?: boolean;
}

interface Hood {
  name: string;
  borough: Borough;
  places: Place[];
}

const BOROUGHS: Borough[] = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];
/** The way people say it in a sentence. */
const inThe = (borough: string) => (borough === 'Bronx' ? 'the Bronx' : borough);

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { numeric: true });

const MARK = html`<svg viewBox="0 0 48 60" width="22" height="27" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M23.5 2.5a20 20 0 1 1 0 40 20 20 0 0 1 0-40Zm0 12.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Z"/><path d="M43.5 25v13L24 57.5l-11.5-13a22.5 22.5 0 0 0 11 2.5 22.5 22.5 0 0 0 20-22Z"/></svg>`;

/** The newest of some `YYYY-MM-DD` dates. */
const last = (dates: string[]) => [...dates].sort().at(-1) ?? '';

/** Inside the turnstiles is not free for everybody, so those pages don't say it is. */
const isFree = (place: Place) => place.access !== 'fare';

function howMany(list: Place[]): string {
  const inside = list.filter((place) => !isFree(place)).length;
  const but = inside > 0 && ` ${inside === 1 ? 'One is' : `${inside} are`} inside the subway turnstiles.`;
  return `${words.plural(list.length, 'place')}. Nothing to buy at any of them.${but || ''}`;
}

/** Straight-line meters, good enough to pick candidates. */
function roughly(a: LatLon, b: LatLon): number {
  const x = (b.lon - a.lon) * 84_390;
  const y = (b.lat - a.lat) * 111_050;
  return Math.hypot(x, y);
}

export function pages(file: PlacesFile, base: string, now = new Date()): Page[] {
  const today = now.toISOString().slice(0, 10);
  const listed = file.places.filter((place) => place.status !== 'gone');
  const places = [...listed].sort(byName);

  const hoods = new Map<string, Hood>();
  for (const place of places) {
    // Where the neighborhood is not known, `hood` holds the borough, which has a page of its own.
    if (place.hood === place.borough) continue;
    const key = `${slug(place.hood)} ${place.borough}`;
    const hood = hoods.get(key) ?? { name: place.hood, borough: place.borough, places: [] };
    hood.places.push(place);
    hoods.set(key, hood);
  }
  const bySlug = new Map<string, Hood[]>();
  for (const hood of hoods.values()) {
    const key = slug(hood.name);
    bySlug.set(key, [...(bySlug.get(key) ?? []), hood]);
  }
  const hoodsIn = (borough: Borough) => [...hoods.values()].filter((hood) => hood.borough === borough).sort(byName);

  const url = (path: string) => `${SITE}/${path ? `${path}/` : ''}`;

  // ---- pieces ----------------------------------------------------------------------------------------------------------

  /** A time never breaks over two lines. */
  const steady = ({ text }: Html) => new Html(text.replace(/(\d) (AM|PM)\b/g, '$1\u00a0$2'));

  const frame = (body: Html) => html`<div class="page">
<header class="page-top"><a href="${base}">${MARK}<span>Gotta Go NYC</span></a></header>
<main>${steady(body)}</main>
<footer class="page-foot">
<p><a href="${base}near/">All neighborhoods</a> <a href="${base}add/">Add a bathroom</a> <a href="${base}about/">About</a> <a href="${REPO}">Source and open data</a></p>
<p>Independent and free. Not run by the City of New York or the MTA.</p>
</footer>
</div>`;

  const crumbs = (trail: { name: string; path?: string }[]) =>
    html`<nav class="page-crumbs" aria-label="Where this is"><ol>${trail.map(({ name, path }) =>
      path === undefined
        ? html`<li aria-current="page">${name}</li>`
        : html`<li><a href="${base}${path}">${name}</a></li>`,
    )}</ol></nav>`;

  const crumbData = (trail: { name: string; path?: string }[], self: string) => ({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(({ name, path }, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: path === undefined ? self : `${SITE}/${path}`,
    })),
  });

  /** Yellow is for the one thing to do next. Where that is something else, this one is quiet. */
  const nearest = (quiet = false) =>
    html`<p class="page-next"><a class="page-go${quiet && ' page-go-quiet'}" href="${base}?now">Find the nearest bathroom</a></p>`;

  const row = (place: Place, after?: string) => html`<li>
<a href="${placePath(place.id, base)}">${place.name}</a>
<p>${after && html`${after}. `}${words.sentence(words.hoursLine(place))}</p>
<p>${words.ACCESS[place.access]}${place.stepFree === 'yes' && ' Step-free.'}${
    place.changing && place.changing !== 'no' && ' Changing table.'
  }</p>
</li>`;

  /** The closest others you can walk to: not the one across the river. */
  const others = (place: Place) =>
    places
      .filter((other) => other.id !== place.id && other.status === 'open' && isFree(other))
      .map((other) => ({ other, meters: roughly(place, other) }))
      .sort((a, b) => a.meters - b.meters)
      .slice(0, 12)
      .map(({ other }) => ({ other, walk: walkBetween(place, other) }))
      .filter(({ walk }) => !walk.acrossWater)
      .sort((a, b) => a.walk.meters - b.walk.meters)
      .slice(0, 5);

  // ---- one place -------------------------------------------------------------------------------------------------------

  const placePage = (place: Place): Page => {
    const path = `place/${place.id}`;
    const gone = place.status === 'gone';
    const area = place.hood === place.borough ? inThe(place.borough) : `${place.hood}, ${inThe(place.borough)}`;
    const trail = [
      { name: 'New York City', path: 'near/' },
      { name: inThe(place.borough).replace(/^t/, 'T'), path: nearPath(place.borough, '') },
      ...(place.hood === place.borough ? [] : [{ name: place.hood, path: nearPath(place.hood, '') }]),
      { name: place.name },
    ];
    const newest = last(place.sources.map(({ checked }) => checked));
    const status = {
      open: null,
      closed: place.statusNote ?? 'Closed for now',
      winter: place.statusNote ?? 'Closed for the winter',
      gone: place.statusNote ?? 'This bathroom no longer exists',
    }[place.status];
    const spot = `${place.lat},${place.lon}`;
    const way = words.wayIn(place);
    const form = `${REPO}/issues/new?${new URLSearchParams({
      template: '2-closed-or-wrong.yml',
      title: `Fix: ${place.name}`,
      place: place.name,
      place_id: place.id,
    })}`;

    const body = html`${crumbs(trail)}
<h1>${place.name}</h1>
<p class="page-lead">${isFree(place) ? 'Free public' : 'Public'} bathroom ${words.WHERE[place.kind]}, ${area}.</p>
${status && html`<p class="page-status"><strong>${words.sentence(status)}</strong>${newest && ` As of ${words.date(newest)}.`}</p>${nearest()}`}
${
  !gone &&
  html`<section class="page-sign" aria-label="How to get in">
<p>${way.first}</p>
${way.note && html`<p>${way.note}</p>`}
${place.find && html`<p>${words.sentence(place.find)}</p>`}
${place.address && html`<p>${place.address}</p>`}
<p><a class="${!status && 'page-go'}" href="https://www.google.com/maps/dir/?api=1&destination=${spot}&travelmode=walking">Directions</a> <a href="https://maps.apple.com/?daddr=${spot}&dirflg=w">Apple Maps</a></p>
</section>
<section><h2>Hours</h2>
${place.hours ? words.hoursBlocks(place.hours, today).map(({ title, rows }) => html`${title && html`<h3>${title}</h3>`}<table>${rows.map(({ days, text }) => html`<tr><th scope="row">${days}</th><td>${text}</td></tr>`)}</table>`) : html`<p>Not published.</p>`}
${place.hours?.atLeast && html`<p>These are the shortest hours of the year. It stays open later when the days are long.</p>`}
${!status && place.statusNote && html`<p>${words.sentence(place.statusNote)}</p>`}
</section>
<section><h2>What is there</h2>
<dl>${words.facts(place).map(({ name, value }) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl>
${
  place.subway?.length
    ? html`<p>Subway: ${place.subway.map(({ name, lines }) => `${name} (${lines.join(' ')})`).join(', ')}.</p>`
    : null
}
</section>`
}
<section><h2>${gone ? 'The nearest ones now' : 'If this one is closed'}</h2>
<ul class="page-list">${others(place).map(({ other, walk }) => row(other, `About ${words.plural(walk.minutes, 'minute')} on foot`))}</ul>
${!status && nearest(true)}
</section>
<section><h2>How we know</h2>
<ul>${place.sources.map(({ id, url: link, checked }) => html`<li>${link ? html`<a href="${link}" rel="nofollow">${words.SOURCE[id] ?? id}</a>` : (words.SOURCE[id] ?? id)}, checked ${words.date(checked)}</li>`)}</ul>
${place.url && html`<p><a href="${place.url}" rel="nofollow">The place's own page</a></p>`}
<p><a href="${form}">Tell us if something is wrong</a></p>
</section>`;

    const known = words
      .facts(place)
      .filter(({ name, value }) => (name === 'Step-free' || name === 'Changing table') && value === 'Yes')
      .map(({ name }) => name);
    return {
      path,
      title: gone
        ? `${place.name}: closed for good`
        : `${place.name}: ${isFree(place) ? 'free public bathroom' : 'bathroom inside the station'}, ${place.hood}`,
      description: gone
        ? `This bathroom no longer exists. The nearest free ones to ${place.name}, with hours and how to get in.`
        : `${words.sentence(words.hoursLine(place))} ${way.first}${known.map((name) => ` ${name}.`).join('')} Directions, and the nearest others in ${area}.`,
      body: frame(body),
      extra: html`${jsonLd(placeData(place, url(path)))}${jsonLd(crumbData(trail, url(path)))}`,
      updated: place.updated || undefined,
      hidden: gone,
    };
  };

  // ---- neighborhoods and boroughs --------------------------------------------------------------------------------------

  const listData = (name: string, list: Place[], self: string) => ({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    url: self,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: list.length,
      itemListElement: list.map((place, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: place.name,
        url: url(`place/${place.id}`),
      })),
    },
  });

  const latest = (list: Place[]) => last(list.map(({ updated }) => updated)) || undefined;

  const hoodPage = (key: string, group: Hood[]): Page => {
    const first = group[0] as Hood;
    const many = group.length > 1;
    const list = group.flatMap((hood) => hood.places);
    const where = many ? first.name : `${first.name}, ${inThe(first.borough)}`;
    const trail = [
      { name: 'New York City', path: 'near/' },
      ...(many ? [] : [{ name: inThe(first.borough).replace(/^t/, 'T'), path: nearPath(first.borough, '') }]),
      { name: first.name },
    ];
    const path = `near/${key}`;
    return {
      path,
      title: `Free public bathrooms in ${where}`,
      description: `${words.plural(list.length, 'free bathroom')} in ${where}, with hours, how to get in, step-free access and changing tables. No purchase needed.`,
      body: frame(html`${crumbs(trail)}
<h1>Free bathrooms in ${where}</h1>
<p class="page-lead">${howMany(list)}</p>
${nearest()}
${group.map((hood) => html`${many && html`<h2>${hood.name}, ${inThe(hood.borough)}</h2>`}<ul class="page-list">${hood.places.map((place) => row(place))}</ul>`)}`),
      extra: html`${jsonLd(listData(`Free public bathrooms in ${where}`, list, url(path)))}${jsonLd(crumbData(trail, url(path)))}`,
      updated: latest(list),
      plain: true,
    };
  };

  const hoodLinks = (borough: Borough) =>
    html`<ul class="page-columns">${hoodsIn(borough).map(
      (hood) => html`<li><a href="${nearPath(hood.name, base)}">${hood.name}</a> ${hood.places.length}</li>`,
    )}</ul>`;

  const boroughPage = (borough: Borough): Page => {
    const list = places.filter((place) => place.borough === borough);
    const rest = list.filter((place) => place.hood === place.borough);
    const trail = [{ name: 'New York City', path: 'near/' }, { name: inThe(borough).replace(/^t/, 'T') }];
    const path = `near/${slug(borough)}`;
    return {
      path,
      title: `Free public bathrooms in ${inThe(borough)}, by neighborhood`,
      description: `${words.plural(list.length, 'free bathroom')} in ${inThe(borough)}, New York City: parks, libraries, plazas and stations, with hours and how to get in. No purchase needed.`,
      body: frame(html`${crumbs(trail)}
<h1>Free bathrooms in ${inThe(borough)}</h1>
<p class="page-lead">${howMany(list)}</p>
${nearest()}
${hoodLinks(borough)}
${rest.length > 0 && html`<ul class="page-list">${rest.map((place) => row(place))}</ul>`}`),
      extra: html`${jsonLd(crumbData(trail, url(path)))}`,
      updated: latest(list),
      plain: true,
    };
  };

  const indexPage = (): Page => {
    const trail = [{ name: 'New York City' }];
    return {
      path: 'near',
      title: 'Free public bathrooms in New York City, by neighborhood',
      description: `${words.plural(listed.length, 'free bathroom')} in the five boroughs, sorted by neighborhood. Hours, how to get in, step-free access and changing tables. No purchase needed.`,
      body: frame(html`<h1>Free bathrooms in New York City</h1>
<p class="page-lead">${howMany(listed)}</p>
${nearest()}
${BOROUGHS.map((borough) => {
  const count = places.filter((place) => place.borough === borough).length;
  return (
    count > 0 &&
    html`<section><h2><a href="${nearPath(borough, base)}">${inThe(borough).replace(/^t/, 'T')}</a> ${count}</h2>${hoodLinks(borough)}</section>`
  );
})}`),
      extra: html`${jsonLd(crumbData(trail, url('near')))}`,
      updated: latest(listed),
      plain: true,
    };
  };

  // ---- the rest --------------------------------------------------------------------------------------------------------

  const addPage = (): Page => ({
    path: 'add',
    title: 'Add a free bathroom to the map',
    description:
      'Know a bathroom in New York City that anyone can use without buying anything? Tell us where it is. It takes two minutes.',
    body: frame(html`<h1>Add a bathroom</h1>
<p class="page-lead">Know one that anyone can use without buying anything? Tell us where it is.</p>
<p><a class="page-go" href="${REPO}/issues/new?template=1-add-a-bathroom.yml">Fill in the form</a></p>
<h2>It counts if</h2>
<ul><li>it is in the five boroughs,</li><li>there is nothing to buy, no fee and no ticket,</li><li>you can walk in, or staff let in anyone who asks.</li></ul>
<h2>What happens then</h2>
<p>A person checks it. Then it goes on the map, with a note that says how we know.</p>`),
  });

  const aboutPage = (): Page => ({
    path: 'about',
    title: 'About Gotta Go NYC',
    description:
      'Who makes this map of free bathrooms in New York City, where the list comes from, and what happens to your location (nothing).',
    body: frame(html`<h1>About</h1>
<p class="page-lead">Gotta Go NYC finds the nearest bathroom in New York City that anyone can use without buying anything.</p>
<h2>Where the list comes from</h2>
<p>From these public lists, and from people who add or correct a place. Every bathroom has a page that says which, and when it was last checked.</p>
<ul>${file.sources.map(({ name, url: link, updated }) => html`<li><a href="${link}" rel="nofollow">${name}</a>, updated ${words.date(updated)}</li>`)}</ul>
<h2>Your location</h2>
<p>It stays on your phone. There is no sign-in, there are no cookies and no ads.</p>
<p>When you search for an address, the words go to the city's own address search. The map comes from OpenFreeMap, which can tell which part of the city it is asked for, as any map can.</p>
<h2>Free to use, free to improve</h2>
<p>The code and the list are open. <a href="${REPO}">See them on GitHub</a>, or <a href="${base}data/places.json">take the data</a>.</p>
<p>This is an independent project. It is not run by the City of New York or the MTA.</p>`),
  });

  const missingPage = (): Page => ({
    path: '404',
    title: 'Page not found: Gotta Go NYC',
    description: 'This page is not here, but the nearest free bathroom is one tap away.',
    body: frame(html`<h1>This page is not here</h1>
<p class="page-lead">The place may have moved or closed. The nearest free bathroom is one tap away.</p>
${nearest()}
<ul class="page-columns">${BOROUGHS.map((borough) => html`<li><a href="${nearPath(borough, base)}">${inThe(borough).replace(/^t/, 'T')}</a></li>`)}</ul>`),
    hidden: true,
  });

  return [
    ...[...file.places].map(placePage),
    ...[...bySlug].map(([key, group]) => hoodPage(key, group)),
    ...BOROUGHS.map(boroughPage),
    indexPage(),
    addPage(),
    aboutPage(),
    missingPage(),
  ];
}

/** What the home page says to a search engine, and to someone without JavaScript. */
export function home(file: PlacesFile, base: string): { noscript: Html; extra: Html } {
  const count = file.places.filter((place) => place.status !== 'gone').length;
  return {
    noscript: html`<noscript><div class="page"><main>
<h1>Free bathrooms in New York City</h1>
<p class="page-lead">${words.plural(count, 'place')} in the five boroughs. No purchase, no account.</p>
<p>Finding the nearest one needs JavaScript. Without it, pick your neighborhood.</p>
<ul class="page-columns">${BOROUGHS.map((borough) => html`<li><a href="${nearPath(borough, base)}">${inThe(borough).replace(/^t/, 'T')}</a></li>`)}<li><a href="${base}near/">All neighborhoods</a></li></ul>
</main></div></noscript>`,
    extra: jsonLd([
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'Gotta Go NYC',
        url: `${SITE}/`,
        description: 'The nearest free bathroom in New York City. No purchase, no account.',
      },
      {
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: 'Gotta Go NYC',
        url: `${SITE}/`,
        applicationCategory: 'TravelApplication',
        operatingSystem: 'Any',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'Dataset',
        name: 'Free public bathrooms in New York City',
        description:
          'Location, hours, access and facilities of free public bathrooms in New York City, with the source and date of each.',
        url: `${SITE}/about/`,
        license: 'https://opendatacommons.org/licenses/odbl/1-0/',
        isAccessibleForFree: true,
        dateModified: file.generated,
        spatialCoverage: 'New York City',
        distribution: ['json', 'geojson', 'csv'].map((ending) => ({
          '@type': 'DataDownload',
          encodingFormat: { json: 'application/json', geojson: 'application/geo+json', csv: 'text/csv' }[ending],
          contentUrl: `${SITE}/data/places.${ending}`,
        })),
      },
    ]),
  };
}

const SCHEMA_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const time = (minutes: number) => {
  const m = minutes % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Opening hours the way search engines want them. Days that end at dusk have no clock time, so they are left out. */
export function openingHours(week: Week): unknown[] {
  const specs = new Map<string, { opens: string; closes: string; days: string[] }>();
  week.forEach((day, index) => {
    for (const [open, close] of day ?? []) {
      if (open < 0 || close < 0) continue;
      const allDay = open === 0 && close >= 1439;
      const spec = { opens: time(open), closes: allDay ? '23:59' : time(close) };
      const key = `${spec.opens} ${spec.closes}`;
      const entry = specs.get(key) ?? { ...spec, days: [] };
      entry.days.push(`https://schema.org/${SCHEMA_DAYS[index]}`);
      specs.set(key, entry);
    }
  });
  return [...specs.values()].map(({ opens, closes, days }) => ({
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: days,
    opens,
    closes,
  }));
}

export function placeData(place: Place, self: string): unknown {
  const feature = (name: string, value: boolean) => ({ '@type': 'LocationFeatureSpecification', name, value });
  const features = [
    place.stepFree && feature('Wheelchair accessible', place.stepFree === 'yes'),
    place.changing && feature('Changing table', place.changing !== 'no'),
    place.gender && feature('All-gender restroom', place.gender !== 'men-women'),
    place.period && feature('Free menstrual products', true),
  ].filter(Boolean);
  const hours = place.status === 'open' && place.hours ? openingHours(place.hours.week) : [];
  return {
    '@context': 'https://schema.org',
    '@type': 'PublicToilet',
    '@id': self,
    name: place.name,
    url: self,
    description: words.ACCESS[place.access],
    isAccessibleForFree: isFree(place),
    publicAccess: isFree(place),
    geo: { '@type': 'GeoCoordinates', latitude: place.lat, longitude: place.lon },
    address: {
      '@type': 'PostalAddress',
      ...(place.address && { streetAddress: place.address }),
      addressLocality: place.borough === 'Manhattan' ? 'New York' : place.borough,
      addressRegion: 'NY',
      addressCountry: 'US',
    },
    ...(hours.length > 0 && { openingHoursSpecification: hours }),
    ...(features.length > 0 && { amenityFeature: features }),
    ...(place.url && { sameAs: place.url }),
  };
}
