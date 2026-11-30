import { afterEach, expect, it, vi } from 'vitest';
import { FileReferenceType } from '../src/lib/types';
import {
  loadReference,
  referenceTemplateId,
  resolvePublicReference,
} from '../src/features/content-studio/templatePublicReference';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['03', 'references/03', '299'],
  ['05', '05', '301'],
  ['08', 'references/08', '304'],
])('restores saved video %s by ID and by its historical URL', async (suffix, path, id) => {
  vi.stubGlobal('window', { location: { origin: 'http://localhost:5173' } });
  const media = 'https://media.example/templates/' + id + '/reference.mp4';
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ referenceVideoSrc: media, referenceVideoSize: 123 }));
  vi.stubGlobal('fetch', fetch);
  expect(referenceTemplateId({ source: 'public', templateId: 'video:2026-11-13:' + suffix })).toBe(id);
  for (const origin of [
    'https://genfactory.ru',
    'https://genfactory.gnosisai.ru',
    'https://external.example',
  ]) {
    const url = origin + '/media/templates/2026-11-13/video/' + path + '.mp4';
    const saved = {
      source: 'public' as const,
      reference: { type: FileReferenceType.URL, url, mime: 'video/mp4' },
    };
    expect(referenceTemplateId(saved)).toBe(origin.endsWith('.example') ? undefined : id);
  }
  expect(resolvePublicReference(await loadReference(id))).toMatchObject({ path: media, size: 123 });
  expect(fetch).toHaveBeenCalledWith('/genfactory/api/template/' + id, expect.anything());
});
