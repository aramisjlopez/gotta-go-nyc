import type { ComponentChildren } from 'preact';
import { access, area, date, timeOfDay, weekday } from '../app/format.ts';
import { directions, fixLink, MAPS_NAMES, mapsApps, share } from '../app/links.ts';
import { route } from '../app/router.ts';
import { clock, file, mine, placeOf, report } from '../app/store.ts';
import { type DayRow, nextDays, sameEveryDay } from '../app/week.ts';
import { locale, t } from '../i18n/index.ts';
import { DAWN, DUSK, type Hours, type Place, type ReportKind, type Span } from '../lib/types.ts';
import { calm } from './arrow.tsx';
import { Icon, type IconName } from './icons.tsx';
import { KIND_ICONS } from './kinds.ts';

function Fact({ icon, off = false, children }: { icon: IconName; off?: boolean; children: ComponentChildren }) {
  return (
    <li class={off ? 'fact fact--off' : 'fact'}>
      <Icon name={icon} />
      <div>{children}</div>
    </li>
  );
}

/** Notes come from the city, the venues and neighbors, and they write in English. */
function Quoted({ text }: { text: string }) {
  return <span lang="en">{text}</span>;
}

function GettingIn({ place }: { place: Place }) {
  const m = t();
  const entry = access(place);
  return (
    <ul class="facts">
      {place.find && (
        <Fact icon="signpost">
          <Quoted text={place.find} />
        </Fact>
      )}
      {(place.accessNote || place.access !== 'walk-in') && (
        <Fact icon={entry.icon}>
          <strong>{entry.text}</strong>
          {place.accessNote && place.accessNote !== place.find && (
            <p>
              <Quoted text={place.accessNote} />
            </p>
          )}
        </Fact>
      )}
      <Fact icon={KIND_ICONS[place.kind]}>
        {m.kindIn(m.kind[place.kind], area(place))}
        {place.address && <p>{place.address}</p>}
      </Fact>
    </ul>
  );
}

function spanText([open, close]: Span): string {
  const m = t().place;
  if (open === 0 && close >= 1440) return m.allDay;
  const say = (minutes: number) => (minutes === DAWN ? m.dawn : minutes === DUSK ? m.dusk : timeOfDay(minutes));
  return m.span(say(open), say(close));
}

function DayText({ row }: { row: DayRow }) {
  const m = t().place;
  if (row.spans === null) return <>{m.dayUnknown}</>;
  if (row.spans.length === 0) return <>{m.closedDay}</>;
  return (
    <>
      {row.spans.map((span) => (
        <span key={span[0]}>{spanText(span)}</span>
      ))}
    </>
  );
}

function Timetable({ hours }: { hours: Hours }) {
  const m = t().place;
  const days = nextDays(hours, clock.value);
  const first = days[0];
  const same = sameEveryDay(days);
  return (
    <>
      <table class="hours">
        <tbody>
          {same && first ? (
            <tr data-today>
              <th scope="row">{m.everyDay}</th>
              <td>
                <DayText row={first} />
              </td>
            </tr>
          ) : (
            days.map((row) => (
              <tr key={row.ymd} data-today={row.today || undefined} data-shut={row.spans?.length === 0 || undefined}>
                <th scope="row">
                  {row.today ? m.today : weekday(row.ymd)}
                  {row.special && <small>{date(row.ymd, clock.value)}</small>}
                </th>
                <td>
                  <DayText row={row} />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      {hours.atLeast && <p class="fine">{m.atLeast}</p>}
    </>
  );
}

function Inside({ place }: { place: Place }) {
  const m = t().place;
  const missing = [
    place.stepFree === null && m.things.stepFree,
    place.changing === null && m.things.changing,
    place.gender === null && m.things.gender,
    place.period === null && m.things.period,
  ].filter((thing) => typeof thing === 'string');
  return (
    <section class="part">
      <h2>{m.rooms}</h2>
      <ul class="facts">
        {place.stepFree && (
          <Fact icon="wheelchair" off={place.stepFree === 'no'}>
            {m.stepFree[place.stepFree]}
          </Fact>
        )}
        {place.changing && (
          <Fact icon="baby" off={place.changing === 'no'}>
            {m.changing[place.changing]}
          </Fact>
        )}
        {place.gender && <Fact icon="gender-intersex">{m.gender[place.gender]}</Fact>}
        {place.period !== null && (
          <Fact icon="drop" off={!place.period}>
            {place.period ? m.period.yes : m.period.no}
          </Fact>
        )}
        {place.inspection && (
          <Fact icon="clipboard-text">
            {(place.inspection.pass ? m.passed : m.failed)(date(place.inspection.date, clock.value))}
          </Fact>
        )}
        {missing.length > 0 && (
          <Fact icon="question" off>
            {m.notKnown(new Intl.ListFormat(locale(), { type: 'conjunction' }).format(missing))}
          </Fact>
        )}
      </ul>
    </section>
  );
}

function Subway({ stations }: { stations: NonNullable<Place['subway']> }) {
  const m = t().place;
  return (
    <section class="part">
      <h2>{m.subway}</h2>
      <ul class="stations">
        {stations.map((station) => (
          <li key={`${station.name} ${station.lines.join('')}`}>
            <strong>{station.name}</strong>
            <span class="stations__walk">{m.walk(Math.max(1, Math.round(station.walk / 80)))}</span>
            <span class="stations__lines">{m.trains(station.lines.join(' '))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const REPORTS: [ReportKind, IconName][] = [
  ['open', 'door-open'],
  ['closed', 'lock-simple'],
  ['dirty', 'broom'],
  ['wrong', 'flag'],
];

function Report({ place }: { place: Place }) {
  const m = t().reports;
  const { id } = place;
  const sent = mine.value[id];
  const answer = sent && sent.result !== 'sending' ? m[sent.result] : null;
  return (
    <section class="part" aria-labelledby="report-title">
      <h2 id="report-title" tabIndex={-1}>
        {m.title}
      </h2>
      <p class="part__hint">{m.hint}</p>
      <div class="report">
        {REPORTS.map(([kind, icon]) => {
          const on = sent?.kind === kind && sent.result !== 'failed';
          return (
            <button
              type="button"
              class="btn"
              key={kind}
              aria-pressed={on}
              disabled={sent?.result === 'sending'}
              onClick={() => void report(id, kind)}
            >
              <Icon name={on ? 'check' : icon} />
              <span>{m[kind]}</span>
            </button>
          );
        })}
      </div>
      <p class="report__said" role="status">
        {answer}
      </p>
      {sent?.result === 'failed' && (
        <p class="report__else">
          <a href={fixLink(place)} target="_blank" rel="noopener">
            {m.github}
          </a>
        </p>
      )}
    </section>
  );
}

function Sources({ place }: { place: Place }) {
  const m = t().place;
  const names = new Map(file.value?.sources.map((source) => [source.id, source.name]));
  return (
    <section class="part part--source">
      <h2>{m.source}</h2>
      <p>
        {m.trust[place.trust]}
        {place.operator && ` ${m.runBy(place.operator)}.`}
      </p>
      <ul class="sources">
        {place.sources.map((source) => (
          <li key={source.id}>
            {source.url ? (
              <a href={source.url} target="_blank" rel="noopener">
                {names.get(source.id) ?? place.operator ?? source.id}
              </a>
            ) : (
              (names.get(source.id) ?? place.operator ?? source.id)
            )}
            <span>{m.checked(date(source.checked, clock.value))}</span>
          </li>
        ))}
      </ul>
      <p class="part__links">
        {place.url && (
          <a href={place.url} target="_blank" rel="noopener">
            {m.website}
          </a>
        )}
        <a href={fixLink(place)} target="_blank" rel="noopener">
          {m.fix}
        </a>
      </p>
    </section>
  );
}

/** Down to the four buttons, for anyone who came here to say it was shut. */
function toReports(): void {
  const title = document.getElementById('report-title');
  title?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
  title?.focus({ preventScroll: true });
}

/** Everything about one place, below the sign. */
export function Details() {
  const m = t();
  const place = placeOf(route.value.id);
  if (!place) return null;
  const other = mapsApps()[1];
  return (
    <article class="details" aria-label={place.name}>
      <div class="ways">
        <a href={directions(place, other)} target="_blank" rel="noopener">
          <Icon name="map-trifold" />
          <span>{MAPS_NAMES[other]}</span>
        </a>
        <button type="button" onClick={() => void share(place)}>
          <Icon name="share-network" />
          <span>{m.place.share}</span>
        </button>
        <button type="button" onClick={toReports}>
          <Icon name="flag" />
          <span>{m.place.report}</span>
        </button>
      </div>

      <GettingIn place={place} />

      <section class="part">
        <h2>{m.place.hours}</h2>
        {place.status !== 'open' && (
          <p class="part__hint">{place.statusNote ? <Quoted text={place.statusNote} /> : m.status.closed}</p>
        )}
        {place.hours ? <Timetable hours={place.hours} /> : <p class="part__hint">{m.place.hoursUnknown}</p>}
      </section>

      <Report place={place} />
      <Inside place={place} />
      {place.subway && place.subway.length > 0 && <Subway stations={place.subway} />}
      <Sources place={place} />
    </article>
  );
}
