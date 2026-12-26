import { useMemo } from 'preact/hooks';
import { active, countAll, TOGGLES } from '../app/answer.ts';
import { number } from '../app/format.ts';
import { close } from '../app/router.ts';
import { clearFilters, clock, file, filters, setFilters } from '../app/store.ts';
import { t } from '../i18n/index.ts';
import type { PlaceKind } from '../lib/types.ts';
import { TOGGLE_ICONS } from './bar.tsx';
import { Dialog } from './dialog.tsx';
import { Icon, type IconName } from './icons.tsx';
import { KIND_ICONS, KINDS } from './kinds.ts';

interface SwitchProps {
  icon: IconName;
  label: string;
  hint?: string;
  count?: number;
  on: boolean;
  onChange(on: boolean): void;
}

export function Switch({ icon, label, hint, count, on, onChange }: SwitchProps) {
  return (
    <label class="switch">
      <Icon name={icon} />
      <span class="switch__label">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {count !== undefined && <span class="switch__count">{number(count)}</span>}
      <input
        type="checkbox"
        role="switch"
        checked={on}
        aria-checked={on}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span class="switch__track" aria-hidden="true" />
    </label>
  );
}

function Body() {
  const m = t();
  const now = filters.value;
  const places = file.value?.places ?? [];
  const counts = useMemo(() => countAll(places, now, clock.value), [places, now, clock.value]);
  const toggleKind = (kind: PlaceKind) => {
    const kinds = now.kinds ?? [];
    setFilters({ kinds: kinds.includes(kind) ? kinds.filter((one) => one !== kind) : [...kinds, kind] });
  };
  return (
    <>
      <div class="switches">
        {TOGGLES.map((key) => (
          <Switch
            key={key}
            icon={TOGGLE_ICONS[key]}
            label={m.filters[key]}
            count={counts.toggles[key]}
            on={now[key]}
            onChange={(on) => setFilters({ [key]: on })}
          />
        ))}
        <Switch
          icon="train-simple"
          label={m.filters.insideFare}
          hint={m.filters.insideFareHint}
          on={now.insideFare}
          onChange={(insideFare) => setFilters({ insideFare })}
        />
      </div>
      <fieldset class="kinds">
        <legend>{m.filters.kind}</legend>
        {KINDS.filter((kind) => counts.kinds[kind] !== undefined).map((kind) => (
          <button
            type="button"
            class="chip"
            key={kind}
            aria-pressed={now.kinds?.includes(kind) ?? false}
            onClick={() => toggleKind(kind)}
          >
            <Icon name={now.kinds?.includes(kind) ? 'check' : KIND_ICONS[kind]} size={20} />
            <span>{m.kinds[kind]}</span>
            <small>{number(counts.kinds[kind])}</small>
          </button>
        ))}
      </fieldset>
    </>
  );
}

export function Filters() {
  const m = t();
  const now = filters.value;
  const places = file.value?.places ?? [];
  const total = useMemo(() => countAll(places, now, clock.value).total, [places, now, clock.value]);
  const on = active(now) > 0 || now.insideFare;
  return (
    <Dialog
      name="filters"
      title={m.filters.title}
      foot={
        <>
          <button type="button" class="btn" disabled={!on} onClick={clearFilters}>
            {m.clear}
          </button>
          <button type="button" class="btn btn--ink" disabled={total === 0} onClick={close}>
            {m.filters.show(total)}
          </button>
        </>
      }
    >
      <Body />
    </Dialog>
  );
}
