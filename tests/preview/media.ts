import assets from '../../src/lib/modeAssets.json';
import { showcase, storefrontImage } from '../../src/lib/storefrontImage';
import content from '../../src/app/home/content.json';

async function checkFile(url: URL, video = false): Promise<void> {
  try {
    const response = await fetch(url, {
      method: video ? 'GET' : 'HEAD',
      headers: video ? { Range: 'bytes=0-11' } : undefined,
      signal: AbortSignal.timeout(10000),
    });
    try {
      const type = response.headers.get('content-type')?.split(';')[0];
      if (response.status !== (video ? 206 : 200) || type !== (video ? 'video/mp4' : 'image/webp')) {
        throw new Error('HTTP ' + response.status + ', ' + type);
      }
      if (video && (await response.arrayBuffer()).byteLength !== 12)
        throw new Error('Неполный ответ на запрос диапазона');
    } finally {
      if (!response.bodyUsed) await response.body?.cancel();
    }
  } catch (cause) {
    throw new Error(
      'Не удалось загрузить ' + url + '. Проверьте VITE_SHOWCASE_URL и доступность хранилища.',
      { cause },
    );
  }
}

export async function checkPreviewMedia(origin: string): Promise<void> {
  const base = new URL(showcase + '/modes/', origin);
  await Promise.all(
    Object.values(assets).map(async (mode) => {
      await checkFile(new URL(mode.video, base), true);
      for (const poster of mode.posters) await checkFile(new URL(poster.file, base));
    }),
  );
  await checkFile(new URL(storefrontImage(content.wall[0].src, 640), origin));
}
