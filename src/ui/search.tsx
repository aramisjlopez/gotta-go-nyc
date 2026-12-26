import { computed, effect, signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { back, close, open, overlay, route } from '../app/router.ts';
import { wide } from '../app/sheet.ts';
import { read, write } from '../app/storage.ts';
import { chooseHit, file, findNearest, forgetOrigin, mapOn, online, origin, picking } from '../app/store.ts';
import { t } from '../i18n/index.ts';
import type { PlacesFile, SearchHit } from '../lib/types.ts';
import { Icon, type IconName } from './icons.tsx';
import { HIT_ICONS } from './kinds.ts';
import { newPin } from './map.tsx';

const typed = signal('');
const found = signal<{ query: string; hits: SearchHit[] } | null>(null);
const recent = signal<SearchHit[]>(read<SearchHit[]>('recent', []));
const cursor = signal(-1);

const searching = computed(() => overlay.value === 'search');
/** On the page for adding a bathroom, a search says where it is. */
const adding = computed(() => route.value.view === 'add');

/** What the field says when nobody is typing: the place they are looking around, if they chose one. */
const resting = computed(() => (origin.value?.from === 'search' ? (origin.value.label ?? '') : ''));

interface Option {
  id: string;
  icon: IconName;
  label: string;
  detail?: string;
  run(): void;
}

function pick(hit: SearchHit): void {
  recent.value = [hit, ...recent.value.filter((one) => one.id !== hit.id)].slice(0, 6);
  write('recent', recent.value);
  leave();
  if (adding.value && hit.type !== 'place') {
    newPin.value = { lat: hit.lat, lon: hit.lon };
    close();
  } else chooseHit(hit);
}

function leave(): void {
  typed.value = '';
  found.value = null;
  cursor.value = -1;
  (document.activeElement as HTMLElement | null)?.blur?.();
}

const options = computed<Option[]>(() => {
  const m = t();
  const asOption = (hit: SearchHit, icon: IconName): Option => ({
    id: hit.id,
    icon,
    label: hit.label,
    detail: hit.detail?.replaceAll(' · ', ', ') ?? m.search.types[hit.type],
    run: () => pick(hit),
  });
  if (typed.value.trim()) return (found.value?.hits ?? []).map((hit) => asOption(hit, HIT_ICONS[hit.type]));
  const asRecent = (hit: SearchHit) => asOption(hit, 'clock-counter-clockwise');
  if (adding.value) return recent.value.filter((hit) => hit.type !== 'place').map(asRecent);
  const ways: Option[] = [
    {
      id: 'use-mine',
      icon: 'crosshair-simple',
      label: m.locate.useMine,
      run: () => {
        leave();
        close();
        void findNearest();
      },
    },
  ];
  if (mapOn.value) {
    ways.push({
      id: 'tap-map',
      icon: 'hand-tap',
      label: m.locate.tapMap,
      run: () => {
        leave();
        close();
        picking.value = 'here';
      },
    });
  }
  return [...ways, ...recent.value.map(asRecent)];
});

/** The search code and its list of stations load the first time someone goes near the field. */
let handedOver: PlacesFile | null = null;
async function load() {
  const code = await import('../lib/search.ts');
  const list = file.peek();
  if (list && list !== handedOver) {
    handedOver = list;
    code.setSearchPlaces(list.places);
  }
  return code;
}

// Ask a moment after the last key, and drop answers that arrive after the question changed.
effect(() => {
  const query = typed.value.trim();
  cursor.value = -1;
  if (!query) {
    found.value = null;
    return;
  }
  const show = (hits: SearchHit[]) => {
    if (typed.peek().trim() === query) found.value = { query, hits };
  };
  const near = origin.peek();
  const timer = setTimeout(async () => {
    const hits = await load()
      .then(({ search }) => search(query, 8, { onLocal: show, ...(near && { near }) }))
      .catch(() => []);
    show(hits);
  }, 90);
  return () => clearTimeout(timer);
});

function onKeyDown(event: KeyboardEvent): void {
  const last = options.value.length - 1;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = cursor.value + step;
    cursor.value = next > last ? 0 : next < 0 ? last : next;
  } else if (event.key === 'Enter') {
    event.preventDefault();
    // Enter with nothing picked takes the best match, but never one of the standing choices.
    const index = cursor.value >= 0 ? cursor.value : typed.value.trim() ? 0 : -1;
    options.value[index]?.run();
  } else if (event.key === 'Escape') {
    event.stopPropagation();
    if (typed.value) typed.value = '';
    else {
      leave();
      close();
    }
  }
}

export function SearchField() {
  const m = t();
  const input = useRef<HTMLInputElement>(null);
  const on = searching.value;
  const deep = route.value.view !== 'home';

  // Opened from a button elsewhere on the page: the keyboard should be ready.
  useEffect(() => {
    if (on) {
      load()
        .then((code) => code.loadSearch())
        .catch(() => {});
      if (document.activeElement !== input.current) input.current?.focus();
    } else typed.value = '';
  }, [on]);

  const value = on ? typed.value : resting.value;
  return (
    <search class="field">
      {(on && !wide.value) || (deep && !on) ? (
        <button
          type="button"
          class="field__lead tool"
          aria-label={m.back}
          onClick={() => {
            if (on) {
              leave();
              close();
            } else back();
          }}
        >
          <Icon name="arrow-left" />
        </button>
      ) : (
        <span class="field__lead">
          <Icon name="magnifying-glass" />
        </span>
      )}
      <input
        ref={input}
        id="search"
        class="field__input"
        type="text"
        role="combobox"
        aria-label={m.search.label}
        aria-expanded={on}
        aria-controls="hits"
        aria-autocomplete="list"
        aria-activedescendant={cursor.value >= 0 ? `hit-${cursor.value}` : undefined}
        placeholder={m.search.label}
        autocomplete="off"
        autocorrect="off"
        spellcheck={false}
        inputmode="search"
        enterkeyhint="search"
        value={value}
        onFocus={() => open('search', { step: !wide.peek() })}
        onBlur={(event) => {
          const to = event.relatedTarget as HTMLElement | null;
          if (wide.peek() && !to?.closest('.hits')) close();
        }}
        onInput={(event) => {
          typed.value = event.currentTarget.value;
        }}
        onKeyDown={onKeyDown}
      />
      {(on ? typed.value : resting.value) && (
        <button
          type="button"
          class="tool"
          aria-label={m.clear}
          // Keep the focus in the field: this empties it, it doesn't leave it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (on) {
              typed.value = '';
              input.current?.focus();
            } else forgetOrigin();
          }}
        >
          <Icon name="x" size={20} />
        </button>
      )}
    </search>
  );
}

/** The matches, over everything below the field. */
export function Hits() {
  const m = t().search;
  if (!searching.value) return null;
  const query = typed.value.trim();
  const list = options.value;
  const answered = found.value?.query === query;
  return (
    <div class="hits">
      <p class="sr" role="status">
        {query && answered ? m.results(list.length) : ''}
      </p>
      {/* Pressing a row must not take the focus out of the field, or the list would close under the finger. */}
      <div role="listbox" id="hits" aria-label={m.label} onMouseDown={(event) => event.preventDefault()}>
        {list.map((option, index) => (
          <div
            key={option.id}
            id={`hit-${index}`}
            class="hit"
            role="option"
            tabIndex={-1}
            aria-selected={cursor.value === index}
            onClick={option.run}
            onKeyDown={(event) => event.key === 'Enter' && option.run()}
          >
            <Icon name={option.icon} />
            <span class="hit__label">{option.label}</span>
            {option.detail && <span class="hit__detail">{option.detail}</span>}
          </div>
        ))}
      </div>
      {query && answered && list.length === 0 && (
        <div class="hits__none">
          <p>
            <strong>{m.none(query)}</strong>
          </p>
          <p>{m.noneHint}</p>
        </div>
      )}
      {!online.value && <p class="fine hits__fine">{m.offline}</p>}
      {!query && recent.value.length > 0 && (
        <button
          type="button"
          class="quiet hits__forget"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            recent.value = [];
            write('recent', null);
          }}
        >
          {m.forget}
        </button>
      )}
    </div>
  );
}
