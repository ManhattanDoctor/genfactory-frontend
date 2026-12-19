import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tests/audit/video-catalog.test.ts'], testTimeout: 300_000 },
});
