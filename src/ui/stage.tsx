import { useLayoutEffect, useRef } from 'preact/hooks';
import { describeWith, restored, route, type View } from '../app/router.ts';
import { attach, layout, measure, type Snap, settleAt, snap, step, whereIsIt } from '../app/sheet.ts';
import { phase } from '../app/store.ts';
import { t } from '../i18n/index.ts';
import { later } from './later.tsx';
import { List } from './list.tsx';
import { MapControls } from './map.tsx';
import { Details } from './place.tsx';
import { Sign } from './sign.tsx';

const About = later(() => import('./about.tsx').then((module) => module.About));
const Add = later(() => import('./add.tsx').then((module) => module.Add));

/** The bar at the top of the sheet: drag it, tap it, or press it. */
function Handle() {
  const m = t().list;
  const up = snap.value === 'full';
  return (
    <button
      type="button"
      class="handle"
      aria-expanded={snap.value !== 'peek'}
      aria-label={up ? m.collapse : m.expand}
      onClick={step}
    />
  );
}

const STOPS: Record<View, Snap> = { home: 'peek', place: 'half', add: 'half', about: 'full' };

export function Stage() {
  const stage = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const { view, id } = route.value;
  const answered = view === 'home' && phase.value === 'answer';

  useLayoutEffect(() => {
    const [stageElement, sheetElement] = [stage.current, sheet.current];
    if (!stageElement || !sheetElement) return;
    describeWith(() => {
      const focus = document.activeElement?.id;
      return { ...whereIsIt(), ...(focus && { focus }) };
    });
    return attach(stageElement, sheetElement);
  }, []);

  // How tall the sheet is at rest: the sign and what is under it, plus the top of what comes next.
  useLayoutEffect(() => {
    const el = top.current;
    if (!el) return;
    const read = () => measure(el.offsetHeight + (el.dataset.more === undefined ? 0 : 46));
    read();
    const size = new ResizeObserver(read);
    size.observe(el);
    return () => size.disconnect();
  }, [view, answered]);

  useLayoutEffect(() => {
    const spot = restored.peek();
    if (first.current) {
      first.current = false;
      if (view !== 'home') settleAt(null, STOPS[view]);
      return;
    }
    settleAt(spot, STOPS[view]);
    // "Next nearest" keeps the thumb, and the focus, where it is.
    if (document.activeElement?.id === 'next') return;
    const target = spot?.focus
      ? document.getElementById(spot.focus)
      : document.getElementById(view === 'place' ? 'place-title' : `${view}-title`);
    target?.focus({ preventScroll: true });
  }, [view, id]);

  return (
    <main id="main" class="stage" ref={stage} tabIndex={-1} data-view={view}>
      <div class="stage__gap" aria-hidden="true">
        <div class="stage__half" />
      </div>
      <div class="sheet" ref={sheet}>
        <MapControls />
        {layout.value === 'sheet' && <Handle />}
        {view === 'home' && <h1 class="sr">{t().heading}</h1>}
        {view === 'home' || view === 'place' ? (
          <div class="peek" ref={top} data-more={answered || undefined}>
            <Sign />
          </div>
        ) : null}
        {view === 'home' && <List />}
        {view === 'place' && <Details />}
        {view === 'about' && (
          <div class="peek" ref={top}>
            <About />
          </div>
        )}
        {view === 'add' && <Add top={top} />}
      </div>
    </main>
  );
}
