import type {
  IHealthDependency,
  IHealthStandCheck,
  IHealthStandGetDtoResponse,
} from '../../../.gnosis-client/api/health';
import { modeMedia } from '../../lib/modeMedia';
import { showcase } from '../../lib/storefrontImage';
import { GenfactoryClient } from '../admin/GenfactoryClient';
import { publishedTemplatePage } from '../content-studio/publishedTemplates';

const client = new GenfactoryClient(null, location.origin);

function validCheck(item: IHealthDependency) {
  return (
    typeof item?.operation === 'string' &&
    item.operation.length > 0 &&
    Number.isFinite(item.elapsedMs) &&
    item.elapsedMs >= 0 &&
    (item.error === undefined || (typeof item.error === 'string' && item.error.length > 0)) &&
    (item.status === undefined || Number.isInteger(item.status))
  );
}

export async function getReport({ signal }: { signal: AbortSignal }): Promise<IHealthStandGetDtoResponse> {
  const data = await client.healthStandGet(signal);
  if (
    typeof data?.site !== 'string' ||
    !Number.isFinite(data.checkedAt) ||
    !Number.isFinite(new Date(data.checkedAt).getTime()) ||
    !Array.isArray(data.checks) ||
    !data.checks.length ||
    !data.checks.every(
      (item) =>
        validCheck(item) &&
        (item.skippedBy === undefined || typeof item.skippedBy === 'string') &&
        (item.count === undefined || Number.isInteger(item.count)) &&
        (item.dependencies === undefined ||
          (Array.isArray(item.dependencies) && item.dependencies.every(validCheck))),
    )
  )
    throw new Error('Invalid report');
  return data;
}

function loadMedia(url: string, video: boolean, signal: AbortSignal): Promise<void> {
  const media = video ? document.createElement('video') : new Image();
  const event = video ? 'loadedmetadata' : 'load';
  const listeners = new AbortController();
  const options = { once: true, signal: listeners.signal };
  return new Promise<void>((resolve, reject) => {
    const fail = () => reject(new Error('MEDIA_UNAVAILABLE'));
    signal.throwIfAborted();
    signal.addEventListener('abort', fail, options);
    media.addEventListener(event, () => resolve(), options);
    media.addEventListener('error', fail, options);
    if (media instanceof HTMLVideoElement) media.preload = 'metadata';
    media.src = url;
  }).finally(() => {
    listeners.abort();
    media.removeAttribute('src');
    if (media instanceof HTMLVideoElement) media.load();
  });
}

async function probe(
  operation: string,
  signal: AbortSignal,
  action: (item: IHealthStandCheck, signal: AbortSignal) => Promise<void>,
) {
  const item: IHealthStandCheck = { operation, elapsedMs: 0 };
  const started = performance.now();
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  try {
    await action(item, deadline);
  } catch (error) {
    signal.throwIfAborted();
    const code = error instanceof Error ? error.message : '';
    item.error = deadline.aborted
      ? 'ETIMEDOUT'
      : ['MEDIA_UNAVAILABLE', 'EMPTY_CATALOG', 'MEDIA_MISSING'].includes(code)
        ? code
        : 'API_UNAVAILABLE';
  }
  item.elapsedMs = Math.round(performance.now() - started);
  return item;
}

async function checkTemplate(kind: 'image' | 'video', item: IHealthStandCheck, signal: AbortSignal) {
  const page = await publishedTemplatePage(kind, 0, 1, signal);
  const template = page.items[0];
  if (!template || !page.total) throw new Error('EMPTY_CATALOG');
  item.count = page.total;
  const preview = template.previewSrc || template.src;
  if (!preview) throw new Error('MEDIA_MISSING');
  await loadMedia(preview, kind === 'video', signal);
}

export async function getBrowserReport({
  signal,
}: {
  signal: AbortSignal;
}): Promise<IHealthStandGetDtoResponse> {
  const checks = await Promise.all([
    probe('browser.ready', signal, async (item, deadline) => {
      const ready = await client.healthReadyGet(deadline);
      if (ready.status !== 'ok') item.error = ready.status === 'degraded' ? 'DEGRADED' : 'API_UNAVAILABLE';
      if (ready.checks !== undefined) {
        if (!Array.isArray(ready.checks) || !ready.checks.every(validCheck)) {
          item.error = 'INVALID_RESPONSE';
          return;
        }
        item.dependencies = ready.checks;
        if (ready.status === 'ok' && ready.checks.some((check) => check.error))
          item.error = 'INVALID_RESPONSE';
      }
    }),
    probe('browser.poster', signal, (_, deadline) =>
      loadMedia(modeMedia(showcase, 'studio').poster, false, deadline),
    ),
    probe('browser.image', signal, (item, deadline) => checkTemplate('image', item, deadline)),
    probe('browser.video', signal, (item, deadline) => checkTemplate('video', item, deadline)),
  ]);
  return { site: location.origin, checks, checkedAt: Date.now() };
}
