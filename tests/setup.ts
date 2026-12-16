import { vi } from 'vitest';

vi.mock('../src/lib/runtimeConfig', () => ({
  getGenfactoryApiUrl: async () => '/genfactory/api',
  getGnosisApiUrl: async () => '/api',
}));
