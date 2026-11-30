import { vi } from 'vitest';

vi.mock('../src/lib/runtimeConfig', () => ({ getGnosisApiUrl: async () => '/api' }));
