import { effect, signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { relax } from '../app/answer.ts';
import { factLine, number, status, walkText } from '../app/format.ts';
import { isPlain } from '../app/links.ts';
import { go, link } from '../app/router.ts';
import {
  clearFilters,
  clock,
  file,
  filters,
  findNearest,
  groups,
  mapBearing,
  sorted as near,
  origin,
  setFilters,
  total,
} from '../app/store.ts';
import { t } from '../i18n/index.ts';
import type { OpenNow, Place, Walk } from '../lib/types.ts';
import { Arrow } from './arrow.tsx';
import { Icon } from './icons.tsx';
import { KIND_ICONS } from './kinds.ts';

const PAGE = 40;

/**
 * How many rows exist so far. The rest are made as the reader gets near them, so 1,100 places open like 40. It
 * outlives the list, so coming back from a place finds the same rows at the same height.
 */
const rowsShown = signal(PAGE);

let sorted = '';
effect(() => {
  const here = origin.value;
  const key = `${JSON.stringify(filters.value)} ${here ? here.from : ''}`;
  if (key !== sorted) rowsShown.value = PAGE;
  sorted = key;
});

interface RowProps {
  place: Place;
  open: OpenNow;
  walk?: Walk;
}

function Row({ place, open, walk }: RowProps) {
  const said = status(open, clock.value, walk);
  const what = factLine(place);
  return (
    <li class="row" data-tone={said.tone}>
      <a
        class="row__link"
        id={`row-${place.id}`}
        href={link({ view: 'place', id: place.id })}
        onClick={(event) => {
          if (!isPlain(event)) return;
          event.preventDefault();
          go({ view: 'place', id: place.id });
        }}
      >
        <span class="row__lead">
          {walk ? <Arrow turn={walk.bearing - mapBearing.value} /> : <Icon name={KIND_ICONS[place.kind]} />}
        </span>
        <span class="row__name">{place.name}</span>
        <span class="row__walk">{walk ? walkText(walk) : ''}</span>
        <span class="row__status status" data-tone={said.tone}>
          <Icon name={said.icon} size={18} />
          <span>{said.text}</span>
        </span>
        {!walk && place.hood !== place.borough && <span class="row__area">{place.hood}</span>}
        {what && <span class="row__facts">{what}</span>}
      </a>
    </li>
  );
}

/** Nothing matched. Which filter to drop, the most useful first, one tap each. */
export function DropFilters({ class: look }: { class: string }) {
  const m = t();
  const ways = relax(file.value?.places ?? [], filters.value, clock.value).slice(0, 3);
  return (
    <>
      {ways.map(({ key, count }) => (
        <button
          type="button"
          class={look}
          key={key}
          onClick={() => setFilters({ [key]: key === 'kinds' ? null : false })}
        >
          <Icon name="x" size={20} />
          <span>{m.list.drop(key === 'kinds' ? m.filters.kind : m.filters[key], count)}</span>
        </button>
      ))}
      <button type="button" class={look} onClick={clearFilters}>
        <span>{m.list.clearAll}</span>
      </button>
    </>
  );
}

export function List() {
  const m = t();
  const more = useRef<HTMLDivElement>(null);
  const all = groups.value;
  const count = total.value;
  const here = near.value;
  const rest = here ? all.reduce((sum, group) => sum + group.rows.length, 0) : count;
  let left = rowsShown.value;

  // Make the next rows a couple of screens before they are needed.
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const near = new IntersectionObserver(
      (seen) => {
        if (seen.some((one) => one.isIntersecting)) rowsShown.value += PAGE;
      },
      { root: document.getElementById('main'), rootMargin: '1200px 0px' },
    );
    near.observe(el);
    return () => near.disconnect();
  }, [rest > rowsShown.value, rowsShown.value]);

  if (!file.value) {
    return (
      <section class="list" id="list" aria-busy="true">
        {[0, 1, 2, 3].map((row) => (
          <div class="row row--bone" key={row}>
            <span class="bone bone--title" />
            <span class="bone" />
          </div>
        ))}
      </section>
    );
  }

  return (
    <section class="list" id="list" aria-labelledby="list-title">
      <header class="list__head">
        <h2 id="list-title">{here ? m.list.more : m.list.all}</h2>
        {here ? (
          <p>{m.list.total(rest)}</p>
        ) : (
          <button type="button" class="quiet" onClick={() => void findNearest()}>
            {m.list.byDistance}
          </button>
        )}
      </header>
      {count === 0 && !here && (
        <div class="list__empty">
          <p class="list__empty-title">{m.list.emptyTitle}</p>
          <p>{m.list.emptyHint}</p>
          <DropFilters class="btn" />
        </div>
      )}
      {all.map((group) => {
        if (left <= 0) return null;
        const rows = group.rows.slice(0, left);
        left -= rows.length;
        return (
          <section key={group.borough ?? 'near'} aria-label={group.borough ? m.boroughs[group.borough] : undefined}>
            {group.borough && (
              <h3 class="list__group">
                <span>{m.boroughs[group.borough]}</span>
                <small>{number(group.rows.length)}</small>
              </h3>
            )}
            <ul>
              {rows.map((row) => (
                <Row key={row.place.id} {...row} />
              ))}
            </ul>
          </section>
        );
      })}
      {rest > rowsShown.value && (
        <div class="list__more" ref={more}>
          <button
            type="button"
            class="btn"
            onClick={() => {
              rowsShown.value += PAGE;
            }}
          >
            {m.list.showMore}
          </button>
        </div>
      )}
      <footer class="list__foot">
        <p>{m.list.end}</p>
        <a
          class="btn"
          href={link({ view: 'add', id: null })}
          onClick={(event) => {
            if (!isPlain(event)) return;
            event.preventDefault();
            go({ view: 'add', id: null });
          }}
        >
          <Icon name="map-pin-plus" />
          <span>{m.add.title}</span>
        </a>
      </footer>
    </section>
  );
}
