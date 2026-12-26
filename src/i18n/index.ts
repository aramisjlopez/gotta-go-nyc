import { signal } from '@preact/signals';
import { read, write } from '../app/storage.ts';
import en, { type Messages } from './en.ts';

/**
 * Adding a language is one file: copy `en.ts` to `<tag>.ts` (`fr.ts`, `ru.ts`, `bn.ts`), translate the words, done.
 * It is found here, named by the browser itself, and offered in the menu. Each one loads only when it is chosen.
 */
const others = import.meta.glob<Messages>(['./*.ts', '!./en.ts', '!./index.ts'], { import: 'default' });

const files = new Map(Object.entries(others).map(([path, load]) => [path.slice(2, -3), load]));

export const languages = ['en', ...[...files.keys()].sort()];

export const language = signal('en');
const messages = signal<Messages>(en);

/** Every word on screen. Reading it in a component keeps that component in the right language. */
export function t(): Messages {
  return messages.value;
}

/** For `Intl`: the language, as it is written in the United States. */
export function locale(): string {
  return messages.value.locale;
}

function shape(tag: string): { language: string; script?: string } | null {
  try {
    const { language, script } = new Intl.Locale(tag).maximize();
    return { language, ...(script && { script }) };
  } catch {
    return null;
  }
}

/** The first language the person asks for that we have. `es-MX` gets `es`; `zh-TW` doesn't get simplified characters. */
export function choose(wanted: readonly string[], have: readonly string[] = languages): string {
  for (const tag of wanted) {
    const want = shape(tag);
    if (!want) continue;
    const match = have.find((option) => {
      const offer = shape(option);
      return offer?.language === want.language && offer.script === want.script;
    });
    if (match) return match;
  }
  return 'en';
}

/** What a language calls itself: "Español", "简体中文". */
export function nameOf(tag: string): string {
  try {
    const name = new Intl.DisplayNames([tag], { type: 'language' }).of(tag) ?? tag;
    return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
  } catch {
    return tag;
  }
}

export async function setLanguage(tag: string, { save = true } = {}): Promise<void> {
  const load = files.get(tag);
  const next = load ? await load().catch(() => null) : en;
  if (!next) return;
  messages.value = next;
  language.value = load ? tag : 'en';
  if (save) write('lang', language.value);
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language.value;
  document.documentElement.dir = isRightToLeft(tag) ? 'rtl' : 'ltr';
}

function isRightToLeft(tag: string): boolean {
  const script = shape(tag)?.script ?? 'Latn';
  return ['Arab', 'Hebr', 'Syrc', 'Thaa', 'Nkoo'].includes(script);
}

/** The saved choice, or whatever the phone is set to. */
export function startLanguage(): Promise<void> {
  const saved = read<string | null>('lang', null);
  const tag = saved && languages.includes(saved) ? saved : choose(navigator.languages ?? [navigator.language]);
  return tag === 'en' ? Promise.resolve() : setLanguage(tag, { save: false });
}
