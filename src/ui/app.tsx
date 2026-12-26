import { computed, signal, useSignalEffect } from '@preact/signals';
import { useEffect, useLayoutEffect } from 'preact/hooks';
import { access, away, status, walkText } from '../app/format.ts';
import { listenToKeys } from '../app/keys.ts';
import { route } from '../app/router.ts';
import { layout } from '../app/sheet.ts';
import { choice, clock, phase, placeOf, toast } from '../app/store.ts';
import { t } from '../i18n/index.ts';
import { Bar } from './bar.tsx';
import { later, loadTheRest } from './later.tsx';
import { MapView } from './map.tsx';
import { Hits } from './search.tsx';
import { Stage } from './stage.tsx';

const Dialogs = later(() => import('./dialogs.tsx').then((module) => module.Dialogs));

const title = computed(() => {
  const m = t();
  const { view, id } = route.value;
  if (view === 'place') return m.titleOf(placeOf(id)?.name ?? m.place.missing);
  if (view === 'add') return m.titleOf(m.add.title);
  if (view === 'about') return m.titleOf(m.about.title);
  return m.title;
});

const spoken = signal('');

/** Reads the answer aloud once when it changes, and stays quiet while only the minutes tick. */
function Announcer() {
  const { main } = choice.value;
  const id = route.value.view === 'home' && phase.value === 'answer' ? (main?.place.id ?? null) : null;
  useEffect(() => {
    if (!id || !main) return;
    const m = t().answer;
    const { place, open, walk } = main;
    spoken.value = m.said(
      place.name,
      walkText(walk),
      away(walk, place.borough),
      status(open, clock.peek(), walk).text,
      access(place).text,
    );
  }, [id]);
  return (
    <p class="sr" role="status">
      {spoken.value}
    </p>
  );
}

export function App() {
  const m = t();

  useSignalEffect(() => {
    document.title = title.value;
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.layout = layout.value;
  }, [layout.value]);
  useEffect(() => {
    // Fetched while nothing else is going on, so every page opens at once and works underground.
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 1500));
    idle(loadTheRest);
    return listenToKeys();
  }, []);

  return (
    <>
      <button type="button" class="skip" onClick={() => document.getElementById('main')?.focus()}>
        {m.skip}
      </button>
      <Bar />
      <Stage />
      <Hits />
      <MapView />
      <Announcer />
      <p class="toast" role="status" data-on={toast.value ? '' : undefined}>
        {toast.value}
      </p>
      <Dialogs />
    </>
  );
}
