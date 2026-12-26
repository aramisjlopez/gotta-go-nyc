import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fillApp, html, squeeze, withHead } from '../../../scripts/site/html.ts';
import { openingHours, pages, placeData } from '../../../scripts/site/pages.ts';
import * as words from '../../../scripts/site/words.ts';
import { nearPath, placePath, readPath, slug } from '../../../src/lib/links.ts';
import { DAWN, DUSK, type Span, type Week } from '../../../src/lib/types.ts';
import { place, placesFile } from './fakes.ts';

const week = (weekday: Span[] | null, weekend = weekday): Week => [
  weekend,
  weekday,
  weekday,
  weekday,
  weekday,
  weekday,
  weekend,
];

const FILE = placesFile('2026-12-25T10:00:00Z', [
  place('bryant-park', { name: 'Bryant Park', hours: { week: week([[480, 1320]]) }, stepFree: 'yes', changing: 'yes' }),
  place('grand-central', { name: 'Grand <Central>', kind: 'transit', lat: 40.7527, lon: -73.9772 }),
  place('murray-hill-m', { hood: 'Murray Hill', lat: 40.7479, lon: -73.9757 }),
  place('murray-hill-q', { hood: 'Murray Hill', borough: 'Queens', lat: 40.7627, lon: -73.8138 }),
  place('no-hood', { hood: 'Brooklyn', borough: 'Brooklyn', lat: 40.65, lon: -73.95 }),
  place('shut', { status: 'closed', statusNote: 'Closed for repairs', lat: 40.7537, lon: -73.9833 }),
  place('gone', { status: 'gone' }),
]);
const all = new Map(pages(FILE, '/', new Date('2026-12-25T12:00:00Z')).map((page) => [page.path, page]));
const text = (path: string) => all.get(path)?.body.text ?? '';

describe('pages', () => {
  it('has one for every place, neighborhood and borough, an index and the rest', () => {
    expect([...all.keys()].sort()).toEqual([
      '404',
      'about',
      'add',
      'near',
      'near/bronx',
      'near/brooklyn',
      'near/manhattan',
      'near/midtown',
      'near/murray-hill',
      'near/queens',
      'near/staten-island',
      'place/bryant-park',
      'place/gone',
      'place/grand-central',
      'place/murray-hill-m',
      'place/murray-hill-q',
      'place/no-hood',
      'place/shut',
    ]);
  });

  it('says what does not go stale: the weekly hours and how to get in', () => {
    expect(text('place/bryant-park')).toContain('Every day');
    expect(text('place/bryant-park')).toContain('8\u00a0AM to 10\u00a0PM');
    expect(text('place/bryant-park')).toContain('Walk in. Nothing to buy.');
    expect(text('place/bryant-park')).toContain('checked November 4, 2026');
    expect(text('place/shut')).toContain('<strong>Closed for repairs.</strong> As of November 4, 2026.');
    expect(text('place/bryant-park')).not.toMatch(/open now|closes in|closed now/i);
  });

  it('has one yellow button, and it never leads to a closed door', () => {
    const yellow = (path: string) =>
      [...text(path).matchAll(/class="page-go" href="([^"]+)"/g)].map((match) => match[1]);
    expect(yellow('place/bryant-park')).toEqual([expect.stringContaining('destination=40.7536,-73.9832')]);
    expect(yellow('place/shut')).toEqual(['/?now']);
    expect(yellow('near/midtown')).toEqual(['/?now']);
  });

  it('does not call a bathroom behind the turnstiles free', () => {
    const fare = pages(placesFile(FILE.generated, [place('platform', { access: 'fare', kind: 'transit' })]), '/');
    const page = fare.find(({ path }) => path === 'place/platform');
    expect(`${page?.title} ${page?.body.text}`).not.toMatch(/free public/i);
    expect(page?.extra?.text).toContain('"isAccessibleForFree":false');
    expect(fare.find(({ path }) => path === 'near/midtown')?.body.text).toContain(
      'One is inside the subway turnstiles.',
    );
  });

  it('never sends anyone to a closed one from another page', () => {
    const nearby = text('place/bryant-park').split('If this one is closed')[1] ?? '';
    expect(nearby).toContain('grand-central');
    expect(nearby).not.toContain('/place/shut/');
    expect(nearby).not.toContain('/place/gone/');
  });

  it('puts two neighborhoods with one name on one page', () => {
    expect(text('near/murray-hill')).toContain('Murray Hill, Manhattan');
    expect(text('near/murray-hill')).toContain('Murray Hill, Queens');
  });

  it('keeps places that are gone out of lists and out of search results', () => {
    expect(all.get('place/gone')?.hidden).toBe(true);
    expect(text('near/midtown')).not.toContain('/place/gone/');
    expect(all.get('near')?.description).toContain('6 free bathrooms');
  });

  it('cannot be broken by a name', () => {
    expect(text('place/grand-central')).toContain('Grand &lt;Central&gt;');
    expect(text('place/grand-central')).not.toContain('<Central>');
    expect(all.get('place/grand-central')?.extra?.text).not.toContain('<Central>');
  });

  it('only links to pages that exist', () => {
    for (const { path, body } of all.values()) {
      for (const [, link] of body.text.matchAll(/href="(\/[^"?#]*)/g)) {
        const target = (link as string).replace(/^\/|\/$/g, '');
        if (target === '' || target.startsWith('data/')) continue;
        expect(all.has(target), `${path} links to ${link}`).toBe(true);
      }
    }
  });

  it('works in a folder', () => {
    const [first] = pages(FILE, '/gotta-go-nyc/');
    expect(first?.body.text).toContain('href="/gotta-go-nyc/near/midtown/"');
    expect(first?.body.text).not.toMatch(/href="\/(?!gotta-go-nyc\/)/);
  });
});

describe('structured data', () => {
  it('describes a free public toilet', () => {
    const data = placeData(
      FILE.places[0] as (typeof FILE.places)[0],
      'https://gottagonyc.pages.dev/place/bryant-park/',
    );
    expect(data).toMatchObject({
      '@type': 'PublicToilet',
      isAccessibleForFree: true,
      geo: { latitude: 40.7536, longitude: -73.9832 },
      amenityFeature: [
        { name: 'Wheelchair accessible', value: true },
        { name: 'Changing table', value: true },
      ],
    });
  });

  it('gives clock times only where there are any', () => {
    expect(openingHours(week([[480, 1320]], [[0, 1440]]))).toEqual([
      expect.objectContaining({
        opens: '00:00',
        closes: '23:59',
        dayOfWeek: ['https://schema.org/Sunday', 'https://schema.org/Saturday'],
      }),
      expect.objectContaining({ opens: '08:00', closes: '22:00' }),
    ]);
    expect(openingHours(week([[DAWN, DUSK]]))).toEqual([]);
    expect(openingHours(week([[360, 1500]]))[0]).toMatchObject({ opens: '06:00', closes: '01:00' });
  });
});

describe('words', () => {
  it('says hours the way people do', () => {
    expect(words.week(week([[480, 1320]]))).toEqual([{ days: 'Every day', text: '8 AM to 10 PM' }]);
    expect(words.week(week([[570, 720]], []))).toEqual([
      { days: 'Monday to Friday', text: '9:30 AM to noon' },
      { days: 'Saturday and Sunday', text: 'Closed' },
    ]);
    expect(words.week(week([[360, 1500]]))[0]?.text).toBe('6 AM to 1 AM');
    expect(words.week(week([[360, 1440]]))[0]?.text).toBe('6 AM to midnight');
    expect(words.week(week([[0, 1440]]))[0]?.text).toBe('Open 24 hours');
    expect(words.week(week([[DAWN, DUSK]]))[0]?.text).toBe('dawn to dusk');
    expect(words.week(week(null))[0]?.text).toBe('Not published');
  });

  it('shows seasons and the days that are different soon', () => {
    const blocks = words.hoursBlocks(
      {
        week: week([[480, 960]]),
        seasons: [{ from: '04-01', to: '10-31', week: week([[480, 1200]]) }],
        dates: { '2026-12-31': [[480, 900]], '2027-01-01': [], '2026-11-26': [], '2027-07-04': [] },
      },
      '2026-12-25',
    );
    expect(blocks.map(({ title }) => title)).toEqual([
      undefined,
      'From April 1 to October 31',
      'Different on these days',
    ]);
    expect(blocks[2]?.rows).toEqual([
      { days: 'December 31, 2026', text: '8 AM to 3 PM' },
      { days: 'January 1, 2027', text: 'Closed' },
    ]);
  });

  it('says not known when it is not known', () => {
    expect(
      words
        .facts(place('a'))
        .slice(0, 3)
        .map(({ value }) => value),
    ).toEqual(['Not known', 'Not known', 'Not known']);
    expect(words.hoursLine(place('a'))).toBe('Hours not published');
  });
});

describe('addresses', () => {
  it('are the same for the pages and the app', () => {
    expect(slug('Bedford-Stuyvesant')).toBe('bedford-stuyvesant');
    expect(slug("St. George / Hell's Kitchen & Co")).toBe('st-george-hells-kitchen-and-co');
    expect(readPath(placePath('bryant-park'))).toEqual({ page: 'place', id: 'bryant-park' });
    expect(readPath(nearPath('East Village', '/x/'), '/x/')).toEqual({ page: 'near', slug: 'east-village' });
    expect(readPath('/')).toEqual({ page: 'home' });
    expect(readPath('/whatever')).toEqual({ page: 'home' });
  });
});

describe('the template', () => {
  const source = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');

  it('has every tag the pages change', () => {
    const page = withHead(source, { title: 'A "b" <c>', description: 'D', canonical: 'https://x.test/', hidden: true });
    expect(page).toContain('<title>A &quot;b&quot; &lt;c&gt;</title>');
    expect(page).toContain('<meta name="robots" content="noindex" />');
    expect(page.match(/https:\/\/x\.test\//g)?.length).toBe(2);
  });

  it('swaps what is inside the app, however deep it is', () => {
    const page = '<body><div id="app"><div><div>old</div></div><p>old</p></div><script></script></body>';
    expect(fillApp(page, html`<p>${'<new>'}</p>`)).toBe(
      '<body><div id="app"><p>&lt;new&gt;</p></div><script></script></body>',
    );
    expect(() => fillApp('<body></body>', html``)).toThrow();
  });

  it('loses its comments and its indentation', () => {
    expect(squeeze('<!-- why -->\n  <p>\n    a\n  </p>\n')).toBe('<p>\na\n</p>');
  });
});
