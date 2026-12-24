import type { IModelDescription } from '../../src/lib/types';

export const audioModels: IModelDescription[] = ['TTS', 'STT'].map((kind): IModelDescription => ({
    reference: { provider: `OPEN_ROUTER_${kind}`, model: `test-${kind.toLowerCase()}` },
    name: `Catalog ${kind}`,
    schema: {
      type: 'object',
      required: ['model', 'task', 'options'],
      properties: {
        model: { const: `OPEN_ROUTER_${kind}` },
        task:
          kind === 'TTS'
            ? {
                type: 'object',
                required: ['text'],
                properties: { text: { type: 'string', minLength: 4, maxLength: 100 } },
              }
            : { type: 'object', required: ['file'], properties: { file: { type: 'integer', minimum: 1 } } },
        options: {
          type: 'object',
          required: ['model'],
          properties: {
            model: { const: `test-${kind.toLowerCase()}` },
            ...(kind === 'TTS'
              ? {
                  voice: {
                    type: 'string',
                    enum: ['catalog-voice', 'second-voice'],
                    default: 'catalog-voice',
                  },
                  format: { type: 'string', enum: ['mp3', 'flac'], default: 'mp3' },
                }
              : { language: { type: 'string', minLength: 2 } }),
          },
        },
      },
    },
  }));
