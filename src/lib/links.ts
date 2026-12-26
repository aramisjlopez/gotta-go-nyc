/**
 * Addresses inside the app. The page builder writes a real page at each of them, and the app reads the same ones back, so
 * both use these functions.
 *
 *   /                      the app
 *   /?now                  the app, looking for the nearest bathroom straight away
 *   /place/bryant-park/    one place
 *   /near/east-village/    a neighborhood or a borough
 *   /near/                 all of them
 */

/** `Bedford-Stuyvesant` to `bedford-stuyvesant`, `St. George` to `st-george`. */
export function slug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’.]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const placePath = (id: string, base = '/') => `${base}place/${id}/`;

/** `name` is a neighborhood or a borough. Two neighborhoods with one name (Murray Hill) share a page. */
export const nearPath = (name: string, base = '/') => `${base}near/${slug(name)}/`;

export type Address = { page: 'place'; id: string } | { page: 'near'; slug: string } | { page: 'home' };

/** What an address asks for. Anything we don't know is the home page. */
export function readPath(pathname: string, base = '/'): Address {
  const path = pathname.startsWith(base) ? pathname.slice(base.length) : pathname.replace(/^\//, '');
  const [first, second] = path.split('/');
  if (first === 'place' && second) return { page: 'place', id: decodeURIComponent(second) };
  if (first === 'near' && second) return { page: 'near', slug: decodeURIComponent(second) };
  return { page: 'home' };
}
