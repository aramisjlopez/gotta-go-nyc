/**
 * The two data forms in `.github/ISSUE_TEMPLATE`, as a script sees them.
 *
 * GitHub turns a filled-in form into Markdown: each label becomes a `###` heading with the answer under it. That text comes
 * from strangers. It is only ever read as data, and never passed to a shell.
 */

export const ADD_FORM = '1-add-a-bathroom.yml';
export const FIX_FORM = '2-closed-or-wrong.yml';

/** Field id to label. A test compares this with the forms themselves. */
export const ADD_FIELDS = {
  name: 'Name of the place',
  where: 'Address or cross streets',
  pin: 'Latitude and longitude',
  kind: 'Kind of place',
  access: 'What do you have to do to get in?',
  how: 'How do you find it once you are there?',
  hours: 'When is it open?',
  facts: 'What did you see there?',
  proof: 'How do we know?',
  free: 'Is it free?',
} as const;

export const FIX_FIELDS = {
  place: 'Which bathroom?',
  place_id: 'Place ID',
  problem: 'What is wrong?',
  details: 'What did you see, and when?',
  correct: 'What should it say instead?',
  proof: 'Is there a link or a photo?',
} as const;

export type AddAnswers = Record<keyof typeof ADD_FIELDS, string>;
export type FixAnswers = Record<keyof typeof FIX_FIELDS, string>;

/** Answers by field id. A field nobody filled in is an empty string. */
export function readForm<T extends Record<string, string>>(body: string, fields: T): Record<keyof T, string> {
  const byLabel = new Map(Object.entries(fields).map(([id, label]) => [label, id]));
  const answers: Record<string, string[]> = {};
  let current: string | undefined;
  for (const line of body.replaceAll('\r\n', '\n').split('\n')) {
    const heading = line.match(/^### (.+?)\s*$/)?.[1];
    // An answer may contain a heading of its own. Only our labels, and only the first time, start a new field.
    const id = heading === undefined ? undefined : byLabel.get(heading);
    if (id && !answers[id]) {
      current = id;
      answers[id] = [];
    } else if (current) {
      answers[current]?.push(line);
    }
  }
  return Object.fromEntries(
    Object.keys(fields).map((id) => {
      const text = (answers[id] ?? []).join('\n').trim();
      return [id, text === '_No response_' ? '' : text];
    }),
  ) as Record<keyof T, string>;
}

/** The labels of the boxes that were ticked. */
export function ticked(answer: string): string[] {
  return [...answer.matchAll(/^\s*- \[[xX]\] (.+?)\s*$/gm)].map((match) => match[1] as string);
}

/** Which of the two forms an issue came from, or `null` when it is neither. */
export function whichForm(body: string): 'add' | 'fix' | null {
  const has = (label: string) => body.includes(`### ${label}`);
  if (has(FIX_FIELDS.problem) && has(FIX_FIELDS.place)) return 'fix';
  if (has(ADD_FIELDS.name) && has(ADD_FIELDS.how)) return 'add';
  return null;
}
