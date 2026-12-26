import { describe, expect, it } from 'vitest';
import { SourceError } from '../../../scripts/data/lib/fetch.ts';
import { type BrooklynAnswer, orLastAnswer } from '../../../scripts/data/sources/libraries.ts';

const last: BrooklynAnswer = { checked: '2026-12-25', closed: ['2027-01-01'], branches: [] };
const no = () => Promise.reject(new SourceError('bpl-map.json: could not read it (it answered 403).'));

describe('when the Brooklyn library site turns us away', () => {
  it('uses the last answer, keeps its date and says so', async () => {
    const { answer, refused } = await orLastAnswer(no, last);
    expect(answer).toEqual(last);
    expect(refused).toContain('403');
  });

  it('uses the new answer when there is one', async () => {
    const fresh = { ...last, checked: '2026-12-26' };
    expect(await orLastAnswer(() => Promise.resolve(fresh), last)).toEqual({ answer: fresh });
  });

  it('stops when there is no last answer, or when the fault is ours', async () => {
    await expect(orLastAnswer(no, null)).rejects.toThrow('403');
    await expect(orLastAnswer(() => Promise.reject(new TypeError('our bug')), last)).rejects.toThrow('our bug');
  });
});
