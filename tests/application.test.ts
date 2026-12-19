import { expect, it } from 'vitest';
import { generationContext } from '../src/lib/application';

it('keeps only the selected template identity and version', () => {
  const item = { id: '305', version: 7, prompt: 'private', references: [2] };
  expect(generationContext(item)).toEqual({ id: 'genfactory', source: { id: '305', version: 7 } });
});

it('does not invent a revision for an older draft', () => {
  expect(generationContext({ id: '305' })).toEqual({ id: 'genfactory', source: { id: '305' } });
});

it('omits missing and invalid sources', () => {
  expect(generationContext()).toEqual({ id: 'genfactory' });
  expect(generationContext({ id: 'unknown' })).toEqual({ id: 'genfactory' });
});
