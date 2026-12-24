import { defineConfig } from '@playwright/test';
import base from './playwright.config';

export default defineConfig({
  ...base,
  testDir: './tests/preview',
  workers: 1,
  use: { ...base.use, channel: 'chrome', baseURL: 'http://127.0.0.1:5188' },
  webServer: {
    command: 'npm run dev:local',
    wait: { stdout: /Каталог локального стенда проверен/ },
    reuseExistingServer: false,
  },
});
