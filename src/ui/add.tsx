import { signal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { closest } from '../app/answer.ts';
import { addLink, isPlain } from '../app/links.ts';
import { back, go, link } from '../app/router.ts';
import { read, write } from '../app/storage.ts';
import { file, mapOn, picking, say } from '../app/store.ts';
import { t } from '../i18n/index.ts';
import { locate } from '../lib/device.ts';
import { sendSuggestion } from '../lib/reports.ts';
import type { LatLon, Place } from '../lib/types.ts';
import { Icon } from './icons.tsx';
import { newPin } from './map.tsx';

interface Draft {
  name: string;
  how: string;
  sure: boolean;
}

const BLANK: Draft = { name: '', how: '', sure: false };

const saved = read<(Draft & { pin?: LatLon | null }) | null>('draft', null);
const draft = signal<Draft>({ ...BLANK, ...(saved && { name: saved.name, how: saved.how, sure: saved.sure }) });
if (saved?.pin && !newPin.peek()) newPin.value = saved.pin;

/** A pin this close to one of ours is most likely the same door. */
const SAME_DOOR = 60;
/** Any farther and "near" stops being true. */
const NEAR = 800;

type Problem = 'pin' | 'name' | 'how' | 'sure';
const problems = signal<Problem[]>([]);
const state = signal<'writing' | 'sending' | 'sent' | 'queued' | 'failed'>('writing');

function change(part: Partial<Draft>): void {
  draft.value = { ...draft.value, ...part };
  if (problems.value.length) problems.value = check();
}

function check(): Problem[] {
  const { name, how, sure } = draft.value;
  const wrong: (Problem | false)[] = [
    !newPin.value && 'pin',
    name.trim().length < 2 && 'name',
    how.trim().length < 4 && 'how',
    !sure && 'sure',
  ];
  return wrong.filter((one) => one !== false);
}

async function send(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  // People never see this field. Programs that fill in every form they find do.
  const website = String(new FormData(event.currentTarget as HTMLFormElement).get('website') ?? '');
  problems.value = check();
  const pin = newPin.value;
  if (problems.value.length || !pin) {
    // The list of what is missing gets the focus, and each line of it leads to its field.
    requestAnimationFrame(() => document.getElementById('add-problems')?.focus());
    return;
  }
  state.value = 'sending';
  const { name, how } = draft.value;
  const suggestion = { lat: pin.lat, lon: pin.lon, name: name.trim(), how: how.trim(), ...(website && { website }) };
  state.value = await sendSuggestion(suggestion).catch(() => 'failed' as const);
  if (state.value !== 'failed') {
    draft.value = BLANK;
    newPin.value = null;
    write('draft', null);
  }
}

/** Better a "that one is here already" now than a duplicate for someone to sort out later. */
function SameOne({ place }: { place: Place }) {
  const m = t().add;
  return (
    <p class="where__same">
      <span>{m.already(place.name)}</span>
      <a
        href={link({ view: 'place', id: place.id })}
        onClick={(event) => {
          if (!isPlain(event)) return;
          event.preventDefault();
          go({ view: 'place', id: place.id });
        }}
      >
        {m.seeIt}
      </a>
    </p>
  );
}

function Oops({ of }: { of: Problem }) {
  if (!problems.value.includes(of)) return null;
  return (
    <p class="oops" id={`add-${of}-oops`}>
      <Icon name="warning-circle" size={20} />
      <span>{t().add.errors[of]}</span>
    </p>
  );
}

export function Add({ top }: { top: RefObject<HTMLDivElement | null> }) {
  const m = t().add;
  const pin = newPin.value;
  const [finding, setFinding] = useState(false);

  // While this page is open, a tap on the map puts the pin there.
  useEffect(() => {
    if (state.value !== 'failed') state.value = 'writing';
    picking.value = 'pin';
    return () => {
      picking.value = null;
    };
  }, []);

  useEffect(() => {
    const { name, how, sure } = draft.value;
    if (name || how || sure || pin) write('draft', { name, how, sure, pin });
  }, [draft.value, pin]);

  if (state.value === 'sent' || state.value === 'queued') {
    return (
      <div class="peek" ref={top}>
        <div class="leaf leaf--done">
          <Icon name="check-circle" size={48} />
          <h1 id="add-title" tabIndex={-1}>
            {m[state.value]}
          </h1>
          <div class="leaf__acts">
            <button
              type="button"
              class="btn"
              onClick={() => {
                state.value = 'writing';
              }}
            >
              {m.another}
            </button>
            <button type="button" class="btn btn--ink" onClick={back}>
              {m.done}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const bad = (which: Problem) => problems.value.includes(which);
  const useHere = async () => {
    setFinding(true);
    try {
      const { lat, lon } = await locate();
      newPin.value = { lat, lon };
    } catch {
      say(t().locate.problems.unavailable.title);
    } finally {
      setFinding(false);
    }
  };
  const near = pin && closest(file.value?.places ?? [], pin);

  return (
    <form class="leaf form" noValidate onSubmit={(event) => void send(event)}>
      <div class="peek" ref={top}>
        <h1 id="add-title" tabIndex={-1}>
          {m.title}
        </h1>
        <p class="form__intro">{m.intro}</p>

        {problems.value.length > 0 && (
          <div class="problems" id="add-problems" tabIndex={-1} role="alert">
            <p>{m.errors.title}</p>
            <ul>
              {problems.value.map((one) => (
                <li key={one}>
                  <a
                    href={`#add-${one}`}
                    onClick={(event) => {
                      event.preventDefault();
                      document.getElementById(`add-${one}`)?.focus();
                    }}
                  >
                    {m.errors[one]}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div class="where" data-set={pin ? '' : undefined}>
          <Icon name={pin ? 'check-circle' : 'map-pin-plus'} />
          <div>
            <p class="where__title">
              {pin ? (near && near.meters < NEAR ? m.setNear(near.place.name) : m.set) : m.where}
            </p>
            <p class="where__hint">{pin && mapOn.value ? m.move : mapOn.value ? m.whereHint : m.whereHintNoMap}</p>
          </div>
          <button type="button" class="btn" id="add-pin" disabled={finding} onClick={useHere}>
            {finding ? t().locate.busy : m.here}
          </button>
        </div>
        {near && near.meters < SAME_DOOR && <SameOne place={near.place} />}
        <Oops of="pin" />
      </div>

      <div class="input">
        <label for="add-name">{m.name}</label>
        <input
          id="add-name"
          type="text"
          value={draft.value.name}
          maxLength={120}
          autocomplete="off"
          aria-describedby={`add-name-hint${bad('name') ? ' add-name-oops' : ''}`}
          aria-invalid={bad('name')}
          onInput={(event) => change({ name: event.currentTarget.value })}
        />
        <p class="input__hint" id="add-name-hint">
          {m.nameHint}
        </p>
        <Oops of="name" />
      </div>

      <div class="input">
        <label for="add-how">{m.how}</label>
        <textarea
          id="add-how"
          rows={3}
          maxLength={500}
          value={draft.value.how}
          aria-describedby={`add-how-hint${bad('how') ? ' add-how-oops' : ''}`}
          aria-invalid={bad('how')}
          onInput={(event) => change({ how: event.currentTarget.value })}
        />
        <p class="input__hint" id="add-how-hint">
          {m.howHint}
        </p>
        <Oops of="how" />
      </div>

      <label class="tick">
        <input
          id="add-sure"
          type="checkbox"
          checked={draft.value.sure}
          aria-invalid={bad('sure')}
          aria-describedby={bad('sure') ? 'add-sure-oops' : undefined}
          onChange={(event) => change({ sure: event.currentTarget.checked })}
        />
        <span>{m.sure}</span>
      </label>
      <Oops of="sure" />
      <input class="trap" type="text" name="website" tabIndex={-1} autocomplete="off" aria-hidden="true" />

      {state.value === 'failed' && (
        <p class="oops" role="alert">
          <Icon name="warning-circle" size={20} />
          <span>{m.failed}</span>
        </p>
      )}
      <button type="submit" class="btn btn--ink form__send" disabled={state.value === 'sending'}>
        {state.value === 'sending' ? m.sending : m.send}
      </button>
      <p class="fine">{m.draft}</p>
      <a class="form__other" href={addLink({ ...draft.value, pin })} target="_blank" rel="noopener">
        <Icon name="github-logo" size={20} />
        <span>{m.github}</span>
      </a>
    </form>
  );
}
