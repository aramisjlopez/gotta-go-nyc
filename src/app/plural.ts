type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/**
 * `plurals('en-US')(3, { one: '# place', other: '# places' })` is "3 places". `#` is the number, written properly.
 * `zero` is for "No results" and the like, in any language.
 */
export function plurals(locale: string): (count: number, forms: Forms) => string {
  const rules = new Intl.PluralRules(locale);
  const number = new Intl.NumberFormat(locale);
  return (count, forms) => {
    const form = (count === 0 ? forms.zero : undefined) ?? forms[rules.select(count)] ?? forms.other;
    return form.replace('#', number.format(count));
  };
}
