import { useEffect } from 'preact/hooks';
import { access, distance, status } from '../app/format.ts';
import { compass, heading } from '../app/point.ts';
import { close, overlay, route } from '../app/router.ts';
import { choice, clock, fix, lookAt, origin, placeOf } from '../app/store.ts';
import { t } from '../i18n/index.ts';
import { walkBetween } from '../lib/rank.ts';
import { Arrow } from './arrow.tsx';
import { Dialog } from './dialog.tsx';
import { Icon } from './icons.tsx';

/** Close enough that the door matters more than the direction. A phone can't place itself better than this. */
const ARRIVED = 30;

/** Keep the screen on while they walk by it. */
function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const take = () => {
      if (document.hidden) return;
      navigator.wakeLock.request('screen').then(
        (got) => {
          if (done) void got.release();
          else lock = got;
        },
        () => {},
      );
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', take);
      void lock?.release();
    };
  }, [on]);
}

/** The phone is the sign: hold it up and follow the arrow. Needs no connection. */
export function Point() {
  const on = overlay.value === 'point';
  useAwake(on);
  const m = t();
  const place = placeOf(route.value.view === 'place' ? route.value.id : (choice.value.main?.place.id ?? null));
  const here = fix.value ?? origin.value;
  if (!place || !here) return null;

  const { open } = lookAt(place);
  const walk = walkBetween(here, place);
  const facing = heading.value;
  const said = status(open, clock.value, walk);
  const there = walk.meters < ARRIVED;
  const note = place.find ?? place.accessNote;
  return (
    <Dialog name="point" title={m.point.title(place.name)} class="point" bare>
      <button type="button" class="tool tool--sign point__close" aria-label={m.close} onClick={close}>
        <Icon name="x" size={28} />
      </button>
      <div class="point__dial">
        {there ? <Icon name="map-pin" size={160} /> : <Arrow turn={walk.bearing - (facing ?? 0)} />}
      </div>
      <div class="point__words">
        <p class="point__far" role="status">
          {there ? m.point.arrived : distance(walk.meters, { fine: true })}
        </p>
        <h2 class="point__name">{place.name}</h2>
        <p class="status" data-tone={said.tone}>
          <Icon name={said.icon} size={22} />
          <span>{said.text}</span>
        </p>
        <p class="point__hint">
          {there
            ? (note ?? access(place).text)
            : compass.value === 'none'
              ? m.point.still
              : facing === null
                ? m.point.waiting
                : m.point.hint}
        </p>
      </div>
    </Dialog>
  );
}
