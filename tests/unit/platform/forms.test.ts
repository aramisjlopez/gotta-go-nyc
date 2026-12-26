import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ADD_FIELDS,
  ADD_FORM,
  FIX_FIELDS,
  FIX_FORM,
  readForm,
  ticked,
  whichForm,
} from '../../../scripts/repo/forms.ts';

/** The `id` and `label` of every field, in order. The forms are simple enough to read without a YAML library. */
function fieldsIn(file: string): Record<string, string> {
  const text = readFileSync(new URL(`../../../.github/ISSUE_TEMPLATE/${file}`, import.meta.url), 'utf8');
  const found: Record<string, string> = {};
  let id = '';
  for (const line of text.split('\n')) {
    id = line.match(/^ {4}id: (.+)$/)?.[1] ?? id;
    const label = line.match(/^ {6}label: (.+)$/)?.[1];
    if (label && id) {
      found[id] = label;
      id = '';
    }
  }
  return found;
}

describe('the data forms', () => {
  it('have the ids and labels the scripts read', () => {
    expect(fieldsIn(ADD_FORM)).toEqual(ADD_FIELDS);
    expect(fieldsIn(FIX_FORM)).toEqual(FIX_FIELDS);
  });

  it('only use labels that exist', () => {
    const labels = (
      JSON.parse(readFileSync(new URL('../../../.github/labels.json', import.meta.url), 'utf8')) as { name: string }[]
    ).map(({ name }) => name);
    for (const file of [ADD_FORM, FIX_FORM, '3-bug.yml', '4-idea.yml']) {
      const text = readFileSync(new URL(`../../../.github/ISSUE_TEMPLATE/${file}`, import.meta.url), 'utf8');
      const used = JSON.parse(text.match(/^labels: (\[.+\])$/m)?.[1] ?? '[]') as string[];
      expect(used.length).toBeGreaterThan(0);
      for (const name of used) expect(labels).toContain(name);
    }
  });
});

describe('readForm', () => {
  const body = [
    '### Which bathroom?',
    '',
    'Bryant Park',
    '',
    '### Place ID',
    '',
    'bryant-park',
    '',
    '### What is wrong?',
    '',
    'It is closed for now',
    '',
    '### What did you see, and when?',
    '',
    'Locked at 2 PM.',
    '',
    '### My own heading',
    'It said "back in spring".',
    '',
    '### What should it say instead?',
    '',
    '_No response_',
    '',
    '### Is there a link or a photo?',
    '',
    '_No response_',
  ].join('\r\n');

  it('reads each answer, headings inside it included', () => {
    const answers = readForm(body, FIX_FIELDS);
    expect(answers.place).toBe('Bryant Park');
    expect(answers.place_id).toBe('bryant-park');
    expect(answers.details).toBe('Locked at 2 PM.\n\n### My own heading\nIt said "back in spring".');
    expect(answers.correct).toBe('');
    expect(whichForm(body)).toBe('fix');
  });

  it('does not let an answer overwrite an earlier one by repeating a label', () => {
    const answers = readForm(`${body}\n\n### Place ID\n\nsomewhere-else`, FIX_FIELDS);
    expect(answers.place_id).toBe('bryant-park');
  });

  it('reads ticked boxes', () => {
    expect(ticked('- [X] Changing table\n- [ ] All-gender restroom\n- [x] Step-free from the street')).toEqual([
      'Changing table',
      'Step-free from the street',
    ]);
  });

  it('says when an issue is neither form', () => {
    expect(whichForm('The map is blank on my phone')).toBeNull();
  });
});
