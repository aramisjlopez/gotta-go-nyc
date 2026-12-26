import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { TOO_FAR } from '../app/answer.ts';
import { access, ago, area, away, distance, opens, status, walkParts } from '../app/format.ts';
import { directions, isPlain } from '../app/links.ts';
import { canPoint, startPointing } from '../app/point.ts';
import { go, link, open, route } from '../app/router.ts';
import { snapTo } from '../app/sheet.ts';
import {
  answerVisit,
  askAbout,
  choice,
  clock,
  file,
  findNearest,
  firstToOpen,
  following,
  leaveFor,
  loadList,
  locating,
  lookAt,
  mapBearing,
  mapOn,
  nextNearest,
  openCount,
  openFar,
  origin,
  phase,
  picking,
  placeOf,
  previous,
  skipped,
  warning,
} from '../app/store.ts';
import { t } from '../i18n/index.ts';
import type { OpenNow, Place, Walk } from '../lib/types.ts';
import { Arrow, calm } from './arrow.tsx';
import { BRAND, Mark } from './brand.tsx';
import { Icon, type IconName } from './icons.tsx';
import { KIND_ICONS } from './kinds.ts';
import { DropFilters } from './list.tsx';

/** Where the yellow button's arrow was when it was pressed, so the big one can grow out of it. */
let pressedAt: DOMRect | null = null;

function press(event: MouseEvent): void {
  const arrow = (event.currentTarget as HTMLElement).querySelector('.arrow');
  pressedAt = arrow?.getBoundingClientRect() ?? null;
  void findNearest();
}

/** The big arrow. The first time it appears it comes from the button that was pressed. */
function BigArrow({ turn = 0, hunting = false }: { turn?: number; hunting?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const from = pressedAt;
    pressedAt = null;
    const el = box.current;
    if (!from || !el || calm()) return;
    const to = el.getBoundingClientRect();
    if (!to.width) return;
    el.animate(
      [
        {
          transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`,
          color: 'var(--on-go)',
        },
        { transform: 'none' },
      ],
      { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
  }, []);
  return (
    <span class="sign__arrow" ref={box}>
      <Arrow turn={turn} hunting={hunting} />
    </span>
  );
}

function Status({ open: now, walk }: { open: OpenNow; walk?: Walk }) {
  const said = status(now, clock.value, walk);
  return (
    <p class="status" data-tone={said.tone}>
      <Icon name={said.icon} size={22} />
      <span>{said.text}</span>
    </p>
  );
}

// ---------------------------------------------------------------- the faces of the sign

function Arrival() {
  const m = t();
  return (
    <section class="sign sign--arrival">
      <p class="sign__brand">
        <Mark />
        <span>{BRAND}</span>
      </p>
      <p class="sign__line">{m.arrive.tagline}</p>
      <button type="button" class="go go--big" onClick={press}>
        <Arrow />
        <span>{m.arrive.find}</span>
      </button>
      <div class="sign__foot">
        <p class="sign__count">{file.value ? m.arrive.openNow(openCount.value) : '\u00a0'}</p>
        <button type="button" class="quiet quiet--sign only-sheet" onClick={() => snapTo('half')}>
          {m.arrive.browse}
          <Icon name="caret-up" size={18} />
        </button>
      </div>
    </section>
  );
}

/** "I'm not at my phone's idea of where I am": the two other ways to say it. */
function OtherWays({ again = false }: { again?: boolean }) {
  const m = t().locate;
  return (
    <div class="sign__ways">
      {again && (
        <button type="button" class="btn btn--sign" onClick={() => void findNearest()}>
          <Icon name="arrow-clockwise" />
          <span>{t().tryAgain}</span>
        </button>
      )}
      <button type="button" class="btn btn--sign" onClick={() => open('search')}>
        <Icon name="magnifying-glass" />
        <span>{m.search}</span>
      </button>
      {mapOn.value && (
        <button
          type="button"
          class="btn btn--sign"
          onClick={() => {
            picking.value = 'here';
          }}
        >
          <Icon name="hand-tap" />
          <span>{m.tapMap}</span>
        </button>
      )}
    </div>
  );
}

function Locating() {
  const m = t();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4500);
    return () => clearTimeout(timer);
  }, []);
  const waitingForList = origin.value !== null;
  return (
    <section class="sign">
      <div class="sign__top">
        <BigArrow hunting />
        <div class="sign__say">
          <h2 class="sign__title">{waitingForList ? m.arrive.loading : m.locate.busy}</h2>
          <p class="sign__line">{slow ? m.locate.slowHint : m.locate.busyHint}</p>
        </div>
      </div>
      <OtherWays />
    </section>
  );
}

function Problem() {
  const m = t().locate;
  const what = locating.value;
  const words = m.problems[what === 'idle' || what === 'busy' ? 'unavailable' : what];
  return (
    <section class="sign">
      <div class="sign__top sign__top--words">
        <span class="sign__glyph">
          <Icon name="gps-slash" size={40} />
        </span>
        <div class="sign__say">
          <h2 class="sign__title">{words.title}</h2>
          <p class="sign__line">{words.hint}</p>
        </div>
      </div>
      <OtherWays again={what !== 'outside'} />
    </section>
  );
}

function Plain({ icon, title, hint, children }: Words) {
  return (
    <section class="sign">
      <div class="sign__top sign__top--words">
        <span class="sign__glyph">
          <Icon name={icon} size={40} />
        </span>
        <div class="sign__say">
          <h2 class="sign__title">{title}</h2>
          {hint && <p class="sign__line">{hint}</p>}
        </div>
      </div>
      {children && <div class="sign__ways">{children}</div>}
    </section>
  );
}

interface Words {
  icon: IconName;
  title: string;
  hint?: string;
  children?: ComponentChildren;
}

function NoneOpen() {
  const m = t().answer;
  const first = firstToOpen.value;
  const far = openFar.value;
  const when = first?.open.opensAt ? opens(first.open.opensAt, clock.value, 'short') : null;
  return (
    <Plain icon="clock" title={m.noneOpen} {...(first && when && { hint: m.opensFirst(first.place.name, when) })}>
      {first && (
        <button type="button" class="btn btn--sign btn--row" onClick={() => go({ view: 'place', id: first.place.id })}>
          <span>{first.place.name}</span>
          <Icon name="caret-right" size={18} />
        </button>
      )}
      {far && (
        <button type="button" class="btn btn--sign btn--row" onClick={() => go({ view: 'place', id: far.place.id })}>
          <span>{m.openFar(far.place.name, distance(far.walk.meters))}</span>
          <Icon name="caret-right" size={18} />
        </button>
      )}
      <button type="button" class="btn btn--sign" onClick={() => snapTo('half')}>
        <span>{m.showAnyway}</span>
      </button>
    </Plain>
  );
}

interface Subject {
  place: Place;
  open: OpenNow;
  walk?: Walk;
}

/** The name on the sign: a link to the details, or the title of the page when we are already there. */
function Name({ place, linked }: { place: Place; linked: boolean }) {
  if (!linked) {
    return (
      <h1 class="sign__name" id="place-title" tabIndex={-1}>
        {place.name}
      </h1>
    );
  }
  return (
    <h2 class="sign__name">
      <a
        class="sign__link"
        id="answer"
        href={link({ view: 'place', id: place.id })}
        onClick={(event) => {
          if (!isPlain(event)) return;
          event.preventDefault();
          go({ view: 'place', id: place.id });
        }}
      >
        <span>{place.name}</span>
        <Icon name="caret-right" size={20} />
      </a>
    </h2>
  );
}

/** A small choice at the end of the sign: a pictogram with one word under it. */
function Aside({ icon, name, short, onClick }: { icon: IconName; name: string; short: string; onClick(): void }) {
  return (
    <button type="button" class="aside" aria-label={name} onClick={onClick}>
      <Icon name={icon} size={26} />
      <span>{short}</span>
    </button>
  );
}

/** "0.2 mi uptown", and from where when that isn't here. */
function Away({ place, walk }: { place: Place; walk: Walk }) {
  const m = t().answer;
  const here = origin.value;
  const text = away(walk, place.borough);
  return <>{here && here.from !== 'phone' ? m.awayFrom(text, here.label ?? m.thePin) : text}</>;
}

/** Which way, how long, what, and until when. */
function Answer({ place, open: now, walk, linked }: Subject & { linked: boolean }) {
  const m = t();
  if (!walk) {
    return (
      <section class="sign sign--place">
        <p class="sign__kind">
          <Icon name={KIND_ICONS[place.kind]} />
          <span>{m.kindIn(m.kind[place.kind], area(place))}</span>
        </p>
        <Name place={place} linked={linked} />
        <Status open={now} />
      </section>
    );
  }
  const { value, unit } = walkParts(walk);
  const pointing = canPoint();
  return (
    <section class="sign">
      <div class="sign__top">
        <BigArrow turn={walk.bearing - mapBearing.value} />
        <div class="sign__say" key={place.id}>
          <p class="sign__walk">
            <span class="sign__num">{value}</span>
            <span class="sign__unit">{unit}</span>
          </p>
          <p class="sign__away">{walk.minutes >= TOO_FAR ? m.answer.farAway : <Away place={place} walk={walk} />}</p>
        </div>
        <div class="sign__side">
          {pointing && (
            <Aside icon="compass" name={m.answer.pointMe} short={m.answer.pointMeShort} onClick={startPointing} />
          )}
          {linked && skipped.value.length > 0 && (
            <Aside icon="arrow-u-up-left" name={m.answer.previous} short={m.answer.previousShort} onClick={previous} />
          )}
        </div>
      </div>
      <div class="sign__what">
        <Name place={place} linked={linked} />
        <Status open={now} walk={walk} />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- under the sign: getting in, and going

/** What others found at the door: people today, and otherwise the city's own supervisors. */
function Heard({ place }: { place: Place }) {
  const m = t().reports;
  const what = warning(place.id);
  if (what) {
    return (
      <p class="warn" data-kind={what.kind}>
        <Icon name="warning-circle" />
        <span>{m.when(m.said[what.kind](what.count), ago(what.last, clock.value))}</span>
      </p>
    );
  }
  if (!place.statusNote) return null;
  return (
    <p class="note">
      <Icon name="info" />
      <span lang="en">{place.statusNote}</span>
    </p>
  );
}

/** How to get in. On the place's own page the way to the door has its own line further down. */
function Entry({ place, alone }: { place: Place; alone: boolean }) {
  const { icon, text } = access(place);
  const note = alone ? place.accessNote : (place.find ?? place.accessNote);
  return (
    <div class="entry">
      <Icon name={icon} />
      <p>
        <strong>{text}</strong>
        {note && (
          <span class={alone ? 'entry__note' : 'entry__note entry__note--short'} lang="en">
            {note}
          </span>
        )}
      </p>
    </div>
  );
}

/** Shown when they come back from the maps app. It is the best moment to learn that a place was shut. */
function DidYou() {
  const m = t().answer;
  return (
    <fieldset class="ask">
      <legend>{m.returned}</legend>
      <button type="button" class="btn" onClick={() => answerVisit(true)}>
        {m.gotIn}
      </button>
      <button type="button" class="btn" onClick={() => answerVisit(false)}>
        {m.wasClosed}
      </button>
    </fieldset>
  );
}

function Actions({ place }: { place: Place }) {
  const m = t().answer;
  const next = following.value;
  const parts = next && walkParts(next.walk);
  return (
    <div class="acts">
      <a
        class="go"
        id="directions"
        href={directions(place)}
        target="_blank"
        rel="noopener"
        onClick={() => leaveFor(place.id)}
      >
        <Icon name="person-simple-walk" />
        <span>{m.directions}</span>
      </a>
      {next && parts && (
        <button type="button" class="btn btn--next" id="next" onClick={nextNearest}>
          <span>{m.next}</span>
          <small>{`${parts.value} ${parts.unit}`}</small>
        </button>
      )}
    </div>
  );
}

function Under({ place, walk, alone }: Subject & { alone: boolean }) {
  const m = t();
  const here = origin.value;
  const rough = here?.from === 'phone' && (here.accuracy ?? 0) > 250;
  return (
    <div class="under">
      <Heard place={place} />
      {walk?.acrossWater && (
        <p class="note">
          <Icon name="info" />
          <span>{m.answer.across}</span>
        </p>
      )}
      {askAbout.value === place.id ? <DidYou /> : <Entry place={place} alone={alone} />}
      <Actions place={place} />
      {rough && walk && <p class="fine">{m.locate.rough(distance(here?.accuracy ?? 0))}</p>}
    </div>
  );
}

/** The top of the sheet: what someone in a hurry needs, and nothing else. */
export function Sign() {
  const m = t();
  if (route.value.view === 'place') {
    const place = placeOf(route.value.id);
    if (!place) {
      if (!file.value) return <Skeleton />;
      return (
        <Plain icon="question" title={m.place.missing} hint={m.place.missingHint}>
          <button type="button" class="btn btn--sign" onClick={() => go({ view: 'home', id: null }, { replace: true })}>
            <span>{m.arrive.browse}</span>
          </button>
        </Plain>
      );
    }
    const subject = lookAt(place);
    return (
      <>
        <Answer {...subject} linked={false} />
        <Under {...subject} alone />
      </>
    );
  }

  switch (phase.value) {
    case 'idle':
      return <Arrival />;
    case 'picking':
      return (
        <Plain icon="hand-tap" title={m.locate.tapMapNow}>
          <button
            type="button"
            class="btn btn--sign"
            onClick={() => {
              picking.value = null;
            }}
          >
            <span>{m.back}</span>
          </button>
        </Plain>
      );
    case 'locating':
      return <Locating />;
    case 'problem':
      return <Problem />;
    case 'none':
      return <NoneOpen />;
    case 'empty':
      return (
        <Plain icon="sliders-horizontal" title={m.list.emptyTitle} hint={m.list.emptyHint}>
          <DropFilters class="btn btn--sign" />
        </Plain>
      );
    case 'failed':
      return (
        <Plain icon="wifi-slash" title={m.list.failed} hint={m.list.failedHint}>
          <button type="button" class="btn btn--sign" onClick={() => void loadList()}>
            <Icon name="arrow-clockwise" />
            <span>{m.tryAgain}</span>
          </button>
        </Plain>
      );
    case 'answer': {
      const { main } = choice.value;
      if (!main) return null;
      return (
        <>
          <Answer {...main} linked />
          <Under {...main} alone={false} />
        </>
      );
    }
  }
}

/** Holds the space while the list loads, so nothing jumps when it does. */
function Skeleton() {
  return (
    <section class="sign sign--place" aria-busy="true">
      <span class="bone bone--short" />
      <span class="bone bone--title" />
      <span class="bone" />
    </section>
  );
}
