import type { ComponentChildren } from 'preact';
import { isPlain, REPO } from '../app/links.ts';
import { go, link, open, type View } from '../app/router.ts';
import { keysOn, mapMode, setKeys, setMapMode, setTheme, type Theme, theme } from '../app/store.ts';
import { language, languages, nameOf, setLanguage, t } from '../i18n/index.ts';
import type { MapMode } from '../map/index.ts';
import { Dialog } from './dialog.tsx';
import { Switch } from './filters.tsx';
import { Icon, type IconName } from './icons.tsx';

function Item({ icon, to, children }: { icon: IconName; to: View; children: ComponentChildren }) {
  return (
    <a
      class="item"
      href={link({ view: to, id: null })}
      onClick={(event) => {
        if (!isPlain(event)) return;
        event.preventDefault();
        go({ view: to, id: null });
      }}
    >
      <Icon name={icon} />
      <span>{children}</span>
      <Icon name="caret-right" size={18} />
    </a>
  );
}

interface ChoiceProps<T extends string> {
  name: string;
  legend: string;
  icon: IconName;
  now: T;
  options: [T, string][];
  onChange(next: T): void;
}

/** A few options side by side. Real radio buttons underneath, so arrow keys and screen readers work as usual. */
function Choice<T extends string>({ name, legend, icon, now, options, onChange }: ChoiceProps<T>) {
  return (
    <fieldset class="choice">
      <legend>
        <Icon name={icon} />
        <span>{legend}</span>
      </legend>
      <div class="choice__options">
        {options.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name={name} value={value} checked={now === value} onChange={() => onChange(value)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Menu() {
  const m = t();
  const themes = Object.entries(m.settings.themes) as [Theme, string][];
  // The lite map is something the app falls back to, not something to pick.
  const maps = Object.entries(m.settings.maps) as [MapMode, string][];
  const map = mapMode.value === '3d' || mapMode.value === 'lite' ? 'auto' : mapMode.value;
  return (
    <Dialog name="menu" title={m.menu}>
      <nav class="items">
        <Item icon="map-pin-plus" to="add">
          {m.add.title}
        </Item>
        <Item icon="info" to="about">
          {m.about.title}
        </Item>
        <a class="item" href={REPO} target="_blank" rel="noopener">
          <Icon name="github-logo" />
          <span>{m.about.code}</span>
          <Icon name="arrow-square-out" size={18} />
        </a>
        <button type="button" class="item only-keys" onClick={() => open('keys')}>
          <Icon name="keyboard" />
          <span>{m.settings.keys}</span>
          <Icon name="caret-right" size={18} />
        </button>
      </nav>
      <div class="settings">
        <Choice
          name="language"
          legend={m.settings.language}
          icon="translate"
          now={language.value}
          options={languages.map((tag) => [tag, nameOf(tag)])}
          onChange={(tag) => void setLanguage(tag)}
        />
        <Choice
          name="theme"
          legend={m.settings.theme}
          icon="circle-half"
          now={theme.value}
          options={themes}
          onChange={setTheme}
        />
        <Choice name="map" legend={m.settings.map} icon="cube" now={map} options={maps} onChange={setMapMode} />
      </div>
    </Dialog>
  );
}

const KEYS = ['search', 'nearest', 'next', 'directions', 'move', 'open', 'back', 'help'] as const;
const LETTERS: Record<(typeof KEYS)[number], string> = {
  search: '/',
  nearest: 'f',
  next: 'n',
  directions: 'd',
  move: '',
  open: 'Enter',
  back: 'Esc',
  help: '?',
};

export function Keys() {
  const m = t().keys;
  return (
    <Dialog name="keys" title={m.title}>
      <dl class="keys">
        {KEYS.map((key) => (
          <div key={key}>
            <dt>{m.list[key]}</dt>
            <dd>{LETTERS[key] ? <kbd>{LETTERS[key]}</kbd> : m.arrows}</dd>
          </div>
        ))}
      </dl>
      <div class="switches">
        <Switch icon="keyboard" label={m.use} on={keysOn.value} onChange={setKeys} />
      </div>
    </Dialog>
  );
}
