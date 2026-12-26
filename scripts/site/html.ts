/** A small tagged template that escapes everything it is given, so a place name can never become markup. */

export class Html {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
  toString(): string {
    return this.text;
  }
}

type Value = Html | string | number | false | null | undefined | Value[];

export const esc = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function show(value: Value): string {
  if (value === false || value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(show).join('');
  return value instanceof Html ? value.text : esc(String(value));
}

export function html(parts: TemplateStringsArray, ...values: Value[]): Html {
  return new Html(parts.reduce((out, part, i) => out + show(values[i - 1]) + part));
}

/** Structured data for search engines. A browser never runs it. */
export const jsonLd = (data: unknown) =>
  new Html(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);

/** The page with something else inside `<div id="app">`. */
export function fillApp(page: string, inside: Html): string {
  const open = page.match(/<div id="app"[^>]*>/);
  if (open?.index === undefined) throw new Error('index.html has no <div id="app">');
  const start = open.index + open[0].length;
  let depth = 1;
  for (const tag of page.slice(start).matchAll(/<(\/?)div\b[^>]*>/g)) {
    depth += tag[1] ? -1 : 1;
    if (depth === 0) return page.slice(0, start) + inside.text + page.slice(start + (tag.index ?? 0));
  }
  throw new Error('index.html never closes <div id="app">');
}

export interface Head {
  title: string;
  description: string;
  /** The one address this page should be known by. */
  canonical: string;
  /** Goes at the end of the head. */
  extra?: Html;
  /** Keep it out of search results. */
  hidden?: boolean;
}

/** The page with its own title and description. Fails when the template no longer has the tag it is looking for. */
export function withHead(page: string, { title, description, canonical, extra, hidden }: Head): string {
  let out = page;
  const swap = (pattern: RegExp, text: string) => {
    if (!pattern.test(out)) throw new Error(`index.html has nothing that matches ${pattern}`);
    out = out.replace(pattern, () => text);
  };
  const t = esc(title);
  const d = esc(description);
  const c = esc(canonical);
  swap(/<title>[^<]*<\/title>/, `<title>${t}</title>`);
  swap(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, `<meta name="description" content="${d}" />`);
  swap(/<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${c}" />`);
  swap(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${t}" />`);
  swap(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:description" content="${d}" />`,
  );
  swap(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${c}" />`);
  const more = (hidden ? '<meta name="robots" content="noindex" />' : '') + (extra?.text ?? '');
  if (more) swap(/<\/head>/, `${more}</head>`);
  return out;
}

/** The page without the app: no code, and none of the downloads that only the app needs. The theme and the styles stay. */
export const withoutApp = (page: string) =>
  page
    .replace(/<script type="module"[^>]*><\/script>\n?/g, '')
    .replace(/<link[^>]*rel="modulepreload"[^>]*>\n?/g, '')
    .replace(/<link[^>]*as="fetch"[^>]*>\n?/g, '');

/** Comments and indentation are for people who read the source, not for a phone on one bar. */
export const squeeze = (page: string) =>
  page
    .replace(/<!--(?!\[if)[\s\S]*?-->/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
