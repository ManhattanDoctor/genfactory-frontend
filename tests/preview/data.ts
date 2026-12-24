import { mockTokens } from '../e2e/session';
import { audioModels } from '../fixtures/audioModels';
import agent from '../fixtures/agent.json';
import catalog from '../fixtures/catalog.json';
import banana from '../fixtures/banana-catalog.json';
import { isListedModel } from '../../src/lib/modelPolicy';
import type { IModelDescription } from '../../src/lib/types';

export { checkPreviewMedia } from './media';
export { checkPreviewCatalog } from './catalog';
export const id = 'local-preview';
export const token = mockTokens(id);
export const models = (
  [
    ...catalog,
    ...banana,
    agent,
    ...audioModels,
    {
      reference: { provider: 'OPEN_ROUTER_TEXT', model: 'google/gemini-2.5-pro' },
      capabilities: ['VIDEO_INPUT', 'TEXT_OUTPUT'],
      name: 'Gemini',
      schema: {},
    },
  ] as IModelDescription[]
).filter(isListedModel);
