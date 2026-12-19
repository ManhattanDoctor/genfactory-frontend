import { readFileSync } from 'node:fs';

const prompts: Record<string, string> = JSON.parse(
  readFileSync(new URL('./legacy-templates/template-prompts/video.json', import.meta.url), 'utf8'),
);

const model = { provider: 'OPEN_ROUTER_VIDEO', model: 'alibaba/wan-3.0' };
export const videoBaselines = [
  {
    id: '305',
    title: 'Трейлер Формулы-1',
    recommendedDuration: 30,
    prompt: prompts['video:2026-11-13:09'],
  },
  {
    id: '322',
    title: 'Остановить время',
    recommendedDuration: 15,
    prompt: prompts['video:2026-11-13:26'],
  },
].map((item) => ({ ...item, model, ratio: '16:9', references: { min: 1 } }));
