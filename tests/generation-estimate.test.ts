import { expect, it } from 'vitest';
import { mediaEstimateRequest } from '../src/components/GenerationEstimate';
import type { IModelDescription } from '../src/lib/types';

it('includes the prompt for token-priced GPT images with selected quality', () => {
  const request = (model: string, quality = 'medium', prompt = 'Illustration') =>
    mediaEstimateRequest(
      { reference: { provider: 'OPEN_ROUTER_IMAGE', model } } as IModelDescription,
      { quality },
      [],
      prompt,
    );
  for (const model of ['openai/gpt-image-2', 'openai/gpt-image-2.5-flare', 'openai/gpt-image-2.6-sunburst']) {
    expect(request(model)?.task).toEqual({ prompt: 'Illustration' });
    expect(request(model, 'auto')?.task).toBeUndefined();
    expect(request(model, 'medium', '  ')?.task).toBeUndefined();
  }
  expect(request('microsoft/mai-image-2.7-flash', 'auto')?.task).toEqual({ prompt: 'Illustration' });
  expect(request('google/gemini-3-pro-image')?.task).toBeUndefined();
});
