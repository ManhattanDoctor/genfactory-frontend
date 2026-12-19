import { describe, expect, it } from 'vitest';
import type { IModelDescription, ISchema } from '../src/lib/types';
import type { ITemplate } from '../src/features/content-studio/materials';
import {
  fitTemplateDuration,
  resolveTemplateDuration,
} from '../src/features/content-studio/templateDuration';
import { syncTemplateDuration, templateTimingError } from '../src/features/content-studio/templateRecipe';
const item: ITemplate = {
  id: '305',
  title: 'Test',
  src: '/test.mp4',
  ratio: '9:16',
  kind: 'video',
  prompt:
    'Duration: 12-second video. 0-3 seconds: begin. 3-12 seconds: finish. Flash at 6 seconds. Camera clock 3:15 AM, 16:9, 360-degree turn.',
};
const untimed = { ...item, prompt: 'A slow pan over a city.' };
const model = (field: ISchema): IModelDescription => ({
  name: 'Test',
  reference: { provider: 'TEST', model: 'test' },
  schema: { properties: { options: { properties: { duration: field } } } },
});
describe('template duration policy', () => {
  it('uses the duration of each newly selected template before the current form value', () => {
    const target = model({ type: 'integer', enum: [8, 12] });
    const card = { ...item, recommendedDuration: 12 };
    expect(resolveTemplateDuration(card, 8, target)).toBe(12);
    expect(fitTemplateDuration(card, 8, target).prompt).toBe(card.prompt);
    expect(resolveTemplateDuration({ ...card, recommendedDuration: 8 }, 12, target)).toBe(8);
    expect(() => resolveTemplateDuration(card, 8, model({ const: 8 }))).toThrow('12 с');
  });
  it('preserves the timeline if a migration drops the duration and rejects conflicting metadata', () => {
    const target = model({ type: 'integer', enum: [8, 12] });
    expect(resolveTemplateDuration(item, 8, target)).toBe(12);
    expect(fitTemplateDuration(item, 8, target).prompt).toBe(item.prompt);
    expect(() => fitTemplateDuration({ ...item, recommendedDuration: 8 }, 8, target)).toThrow('не совпадает');
    expect(resolveTemplateDuration(untimed, 8, target)).toBe(8);
  });
  it('adapts scenes and event points after a manual duration change', () => {
    const prompt = syncTemplateDuration(item.prompt, 8);
    expect(prompt).toBe(
      'Duration: 8-second video. 0-2 seconds: begin. 2-8 seconds: finish. Flash at 4 seconds. Camera clock 3:15 AM, 16:9, 360-degree turn.',
    );
    expect(templateTimingError(prompt, 8)).toBeUndefined();
  });
  it('uses model defaults when neither the template nor the form supplies a duration', () => {
    expect(
      resolveTemplateDuration(untimed, undefined, model({ type: 'integer', enum: [8, 12], default: 12 })),
    ).toBe(12);
    expect(() => resolveTemplateDuration(untimed, 0, model({ type: 'integer', enum: [8, 12] }))).toThrow();
  });
  it.each([0, -1, 3, 4.5, NaN, Infinity, '4'])(
    'rejects unsupported values without silently clamping %s',
    (value) => {
      expect(() =>
        resolveTemplateDuration(untimed, value, model({ type: 'integer', enum: [4, 6, 8] })),
      ).toThrow();
    },
  );
  it('uses the existing JSON schema validator for const, boundaries and multiples', () => {
    expect(resolveTemplateDuration(untimed, 8, model({ const: 8 }))).toBe(8);
    expect(() => resolveTemplateDuration(untimed, 6, model({ const: 8 }))).toThrow();
    expect(
      resolveTemplateDuration(
        untimed,
        10,
        model({ type: 'integer', minimum: 4, maximum: 12, multipleOf: 2 }),
      ),
    ).toBe(10);
    expect(() =>
      resolveTemplateDuration(untimed, 7, model({ type: 'integer', minimum: 4, maximum: 12, multipleOf: 2 })),
    ).toThrow();
    expect(() => resolveTemplateDuration(untimed, 8, undefined)).toThrow();
  });
  it('synchronizes only catalogue timing and detects conflicts before sending', () => {
    expect(syncTemplateDuration('My own 12-second idea', 8)).toBe('My own 12-second idea');
    expect(templateTimingError(item.prompt, 8)).toBeTruthy();
    expect(templateTimingError(item.prompt.replace('3-12', '3-14'), 12)).toBeTruthy();
    expect(syncTemplateDuration(syncTemplateDuration(item.prompt, 8), 12)).toBe(item.prompt);
  });
});
