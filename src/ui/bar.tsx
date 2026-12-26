import { computed, signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { active, type Toggle } from '../app/answer.ts';
import { date } from '../app/format.ts';
import { isPlain } from '../app/links.ts';
import { go, link, open, overlay, route } from '../app/router.ts';
import { wide } from '../app/sheet.ts';
import { filters, mapMode, mapStatus, online, setFilters, staleSince, updateReady } from '../app/store.ts';
import { t } from '../i18n/index.ts';
import { BRAND, Lockup } from './brand.tsx';
import { Icon, type IconName } from './icons.tsx';
import { mapSlow, retryMap } from './map.tsx';
import { SearchField } from './search.tsx';

export const TOGGLE_ICONS: Record<Toggle, IconName> = {
  openNow: 'clock',
  stepFree: 'wheelchair',
  changing: 'baby',
  allGender: 'gender-intersex',
  period: 'drop',
};

function Chips() {
  const m = t().filters;
  const now = filters.value;
  const count = active(now) + (now.insideFare ? 1 : 0);
  const all = (
    <button
      type="button"
      class="chip chip--all"
      aria-pressed={count > 0}
      aria-haspopup="dialog"
      onClick={() => open('filters')}
    >
      <Icon name="sliders-horizontal" size={20} />
      <span>{m.title}</span>
      {count > 0 && (
        <span class="chip__count">
          <span aria-hidden="true">{count}</span>
          <span class="sr">{m.on(count)}</span>
        </span>
      )}
    </button>
  );
  return (
    <fieldset class="chips" aria-label={m.title}>
      {!wide.value && all}
      {(Object.keys(TOGGLE_ICONS) as Toggle[]).map((key) => (
        <button
          type="button"
          key={key}
          class="chip"
          aria-pressed={now[key]}
          onClick={() => setFilters({ [key]: !now[key] })}
        >
          <Icon name={now[key] ? 'check' : TOGGLE_ICONS[key]} size={20} />
          <span>{m[key]}</span>
        </button>
      ))}
      {wide.value && all}
    </fieldset>
  );
}

interface Notice {
  key: string;
  icon: IconName;
  text: string;
  action?: { label: string; run(): void };
}

const dismissed = signal<readonly string[]>([]);

/** One at a time, the most pressing first. */
const notice = computed<Notice | null>(() => {
  const m = t();
  const all: (Notice | false | null | undefined)[] = [
    !online.value && { key: 'offline', icon: 'wifi-slash', text: m.notices.offline },
    updateReady.value && {
      key: 'update',
      icon: 'arrow-clockwise',
      text: m.notices.update,
      action: { label: m.notices.reload, run: updateReady.value },
    },
    mapStatus.value === 'failed' &&
      mapMode.value !== 'off' && {
        key: 'map',
        icon: 'map-trifold',
        text: m.notices.mapFailed,
        action: { label: m.tryAgain, run: retryMap },
      },
    mapSlow.value && { key: 'slow', icon: 'map-trifold', text: m.notices.mapSlow },
    staleSince.value !== null && { key: 'stale', icon: 'info', text: m.notices.stale(date(staleSince.value)) },
  ];
  return all.find((one): one is Notice => Boolean(one) && !dismissed.value.includes((one as Notice).key)) ?? null;
});

function NoticeLine() {
  const now = notice.value;
  return (
    <div class="notices" role="status">
      {now && (
        <p class="notice" key={now.key}>
          <Icon name={now.icon} size={20} />
          <span>{now.text}</span>
          {now.action && (
            <button type="button" class="quiet" onClick={now.action.run}>
              {now.action.label}
            </button>
          )}
          <button
            type="button"
            class="tool"
            aria-label={t().notices.dismiss}
            onClick={() => {
              dismissed.value = [...dismissed.value, now.key];
            }}
          >
            <Icon name="x" size={18} />
          </button>
        </p>
      )}
    </div>
  );
}

export function Bar() {
  const m = t();
  const bar = useRef<HTMLElement>(null);
  const home = route.value.view === 'home';
  const searching = overlay.value === 'search';

  // The sheet starts where this ends, whatever the text size and however many lines it takes.
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const size = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--bar', `${el.offsetHeight}px`);
    });
    size.observe(el);
    return () => size.disconnect();
  }, []);

  return (
    <header class="bar" ref={bar} data-searching={searching || undefined}>
      <a
        class="brand"
        href={link({ view: 'home', id: null })}
        aria-label={BRAND}
        onClick={(event) => {
          if (!isPlain(event)) return;
          event.preventDefault();
          if (!home) go({ view: 'home', id: null });
        }}
      >
        <Lockup />
      </a>
      <SearchField />
      <button type="button" class="menu-button" aria-label={m.menu} aria-haspopup="dialog" onClick={() => open('menu')}>
        <Icon name="list" />
      </button>
      {home && !searching && <Chips />}
      <NoticeLine />
    </header>
  );
}
