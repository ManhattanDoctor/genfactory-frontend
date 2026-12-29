import { VideoGenerationIntent } from '../src/features/content-studio/VideoGenerationIntent';
import { VideoInputPolicy } from '../src/features/catalog/VideoInputPolicy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { videoInputOptions, validateVideoReferenceMetadata } from '../src/features/catalog/videoInputs';
import { createMessageBody } from '../src/features/studio/conversations';
import type { IModelDescription, IGnosisFile } from '../src/lib/types';
const seedance: IModelDescription = {
  name: 'Seedance 2.5',
  reference: { provider: 'OPEN_ROUTER_VIDEO', model: 'bytedance/seedance-2.5' },
  schema: {
    properties: {
      options: {
        properties: {
          frameImages: { type: 'array', maxItems: 2 },
          inputReferences: { type: 'array', maxItems: 30 },
        },
      },
    },
  },
};
const files = [4, 1, 9, 2].map((id) => ({
  id,
  path: `https://example.test/${id}.jpg`,
  type: 'IMAGE',
})) as IGnosisFile[];
describe('video selected references', () => {
  it('sends all four Seedance images in order through reference mode', () => {
    const mode = new VideoInputPolicy(seedance).mode(files.length);
    expect(mode).toBe('references');
    const options = videoInputOptions(seedance, files, mode);
    expect(options).toEqual({ inputReferences: files.map((file) => ({ url: file.path, type: 'image' })) });
    const body = createMessageBody(
      'Анимируй',
      'video',
      { uid: 'VIDEO' },
      files.map((file) => file.id),
      false,
      undefined,
      mode,
    );
    expect(body.references).toEqual([4, 1, 9, 2].map((id) => ({ type: 'FILE', id })));
    expect(body.settings.tools[0].input).toEqual({
      references: [4, 1, 9, 2].map((id) => ({ type: 'FILE', id })),
      referenceMode: 'references',
    });
  });
  it('pins an empty selection to avoid silently using an old conversation image', () => {
    expect(createMessageBody('Видео', 'video', { uid: 'VIDEO' }, []).settings.tools[0].input).toEqual({
      references: [],
    });
  });
  it('keeps explicit start/end frames separate', () => {
    const mode = new VideoInputPolicy(seedance).mode(2, true);
    expect(mode).toBe('frames');
    expect(
      videoInputOptions(seedance, files.slice(0, 2), mode).frameImages?.map((file) => file.type),
    ).toEqual(['first_frame', 'last_frame']);
    expect(() => videoInputOptions(seedance, files, mode)).toThrow();
  });
  it('rejects excessive photos for single-frame models', () => {
    const single = {
      ...seedance,
      schema: { properties: { options: { properties: { frameImages: { type: 'array', maxItems: 1 } } } } },
    } as IModelDescription;
    expect(() => videoInputOptions(single, files, new VideoInputPolicy(single).mode(files.length))).toThrow();
  });
});

it('Wan treats history and ordinary photos as references and only explicit slots as frames', () => {
  const wan = structuredClone(seedance);
  wan.reference.model = 'alibaba/wan-3.0';
  wan.schema.properties!.options!['x-videoInput'] = { autoRatio: true, frameRatio: 'source' };
  const policy = new VideoInputPolicy(wan);
  expect(policy.followsFrameRatio(1, 'frames')).toBe(true);
  expect(policy.mode(0)).toBe('references');
  expect(policy.mode(1)).toBe('references');
  expect(policy.mode(1, true)).toBe('frames');
  expect(policy.mode(2, true)).toBe('frames');
  expect(policy.followsFrameRatio(4)).toBe(false);
  expect(policy.followsFrameRatio(2, 'frames')).toBe(true);
});

const mixedModel: IModelDescription = {
  ...seedance,
  schema: {
    properties: {
      options: {
        properties: {
          inputReferences: {
            type: 'array',
            maxItems: 40,
            items: { properties: { type: { enum: ['image', 'video'] } } },
            'x-referenceLimits': {
              image: { maxItems: 30 },
              video: {
                maxItems: 10,
                maxBytes: 200 * 1024 * 1024,
                mimeTypes: ['video/mp4', 'video/quicktime'],
              },
            },
          },
          frameImages: { type: 'array', maxItems: 2 },
        },
      },
    },
  },
};
it('keeps image and video reference order and rejects incompatible selections', () => {
  const clip = {
    id: 77,
    type: 'VIDEO',
    path: 'https://files.test/clip.mp4',
    mime: 'video/mp4',
    size: 1024,
  } as IGnosisFile;
  expect(videoInputOptions(mixedModel, [clip, files[0]], 'references').inputReferences).toEqual([
    { url: clip.path, type: 'video' },
    { url: files[0].path, type: 'image' },
  ]);
  expect(() => videoInputOptions(seedance, [clip], 'references')).toThrow();
  expect(() => videoInputOptions(mixedModel, [clip], 'frames')).toThrow();
  expect(() => videoInputOptions(mixedModel, Array(11).fill(clip), 'references')).toThrow();
  expect(() => videoInputOptions(mixedModel, [{ ...clip, size: 201 * 1024 * 1024 }], 'references')).toThrow();
});

it('accepts one Grok first-frame image without reference mode support', () => {
  const grok = {
    ...seedance,
    schema: { properties: { options: { properties: { frameImages: { type: 'array', maxItems: 1 } } } } },
  } as IModelDescription;
  expect(videoInputOptions(grok, files.slice(0, 1), new VideoInputPolicy(grok).mode(1)).frameImages).toEqual([
    { url: files[0].path, type: 'first_frame' },
  ]);
});

describe('video metadata limits before a paid request', () => {
  afterEach(() => vi.unstubAllGlobals());
  const wan: IModelDescription = structuredClone(mixedModel);
  wan.schema.properties!.options!.properties!.inputReferences!['x-referenceLimits']!.video = {
    maxItems: 5,
    minSide: 240,
    maxSide: 4096,
    maxAspectRatio: 8,
    minDuration: 1,
    maxTotalDuration: 15,
    maxCombinedDuration: 30,
  };
  const clip = { type: 'VIDEO', path: 'https://files.test/video.mp4' } as IGnosisFile;
  it.each([
    [1280, 720, 2, 1, 4, undefined],
    [1280, 720, 3, 5, 15, undefined],
    [1280, 720, 4, 4, 4, 'Общая длительность'],
    [1280, 720, 10, 1, 21, 'Сумма длительности'],
    [1280, 720, 0.5, 1, 4, 'не меньше 1 с'],
    [1280, 200, 2, 1, 4, 'не меньше 240'],
    [5000, 720, 2, 1, 4, 'не больше 4\u00a0096'],
    [3000, 240, 2, 1, 4, '8:1'],
    [1280, 720, Infinity, 1, 4, 'Не удалось прочитать'],
  ])('validates %sx%s, %ss × %s with output %ss', async (width, height, duration, count, output, error) => {
    const released = vi.fn();
    vi.stubGlobal('document', {
      createElement: () => {
        const video = {
          videoWidth: width,
          videoHeight: height,
          duration,
          onloadedmetadata: undefined as (() => void) | undefined,
          onerror: undefined as (() => void) | undefined,
          set src(_value: string) {
            queueMicrotask(() => this.onloadedmetadata?.());
          },
          removeAttribute: released,
          load: vi.fn(),
        };
        return video;
      },
    });
    const result = validateVideoReferenceMetadata(wan, Array(count).fill(clip), output);
    if (error) await expect(result).rejects.toThrow(error);
    else await expect(result).resolves.toBeUndefined();
    expect(released).toHaveBeenCalledWith('src');
  });
});

it.each(['bytedance/seedance-2.5', 'google/veo-3.1'])(
  '%s keeps ordinary photos from history as references',
  (id) => {
    const model = { ...seedance, reference: { provider: 'OPEN_ROUTER_VIDEO', model: id } };
    expect(new VideoInputPolicy(model).mode(0)).toBe('references');
    expect(new VideoInputPolicy(model).mode(1)).toBe('references');
    expect(new VideoInputPolicy(model).mode(1, true)).toBe('frames');
  },
);

it('uses catalog rules for an unfamiliar video model without changing its duration', () => {
  const model = structuredClone(seedance);
  model.reference.model = 'test/new-video-model';
  model.schema.properties!.options!['x-videoInput'] = {
    autoRatio: true,
    frameRatio: 'source',
    referenceDurations: [5, 9],
  };
  const policy = new VideoInputPolicy(model);
  expect(policy.referenceTiming(0, 8)).toBeUndefined();
  expect(policy.referenceTiming(1, 8, 'frames')).toBeUndefined();
  expect(policy.referenceTiming(1, 8)).toEqual({ values: [5, 9], duration: 5 });
  expect(policy.referenceTiming(2, 9)?.duration).toBe(9);
  expect(policy.supportsAutoRatio).toBe(true);
  expect(policy.omitRatio('auto', 1)).toBe(true);
  expect(policy.omitRatio('16:9', 1, 'references')).toBe(false);
  expect(policy.omitRatio('16:9', 1, 'frames')).toBe(true);
  const options = { inputReferences: [{ type: 'image' }], duration: 8 };
  expect(policy.durationError(options)).toContain('5 или 9');
  expect(options.duration).toBe(8);
  expect(policy.durationError({ ...options, duration: 5 })).toBeUndefined();
  expect(policy.durationError({ frameImages: [{}], duration: 4 })).toBeUndefined();
  expect(policy.durationError({ inputReferences: [], duration: 4 })).toBeUndefined();
});

it('does not advertise automatic ratios or a crop warning without a catalog rule', () => {
  const policy = new VideoInputPolicy(seedance);
  expect(policy.referenceTiming(1, 4)).toBeUndefined();
  expect(policy.supportsAutoRatio).toBe(false);
  expect(policy.photoHint()).toBeUndefined();
  expect(policy.durationError({ inputReferences: [{}], duration: 3 })).toBeUndefined();
});

describe('video selection at submission', () => {
  it('rejects duration and aspect changes independently and respects manual overrides', () => {
    const selection = new VideoGenerationIntent(30, '16:9', false);
    expect(selection.error({ duration: 8, aspectRatio: '16:9' })).toContain('Длительность');
    expect(selection.error({ duration: 30, aspectRatio: '16:9', size: '720x1280' })).toContain('Формат');
    expect(selection.error({ duration: 30, size: '1280x720' })).toBeUndefined();
    expect(new VideoGenerationIntent(8, 'auto', true).error({ duration: 8 })).toBeUndefined();
    expect(new VideoGenerationIntent(8, 'auto', true).error({ duration: 8, aspectRatio: '9:16' })).toContain(
      'Формат',
    );
  });
});

describe('Редактирование исходного видео', () => {
  it('нельзя включить только по наличию видеореференса', () => {
    expect(new VideoInputPolicy(seedance).supportsEditing).toBe(false);
  });
  it('использует размеры оригинала и отклоняет несовместимые исходники', () => {
    const model = structuredClone(seedance);
    Object.assign(model.schema.properties!.options!.properties!, {
      isEditing: { type: 'boolean' },
      duration: { enum: [4, 5, 6] },
      aspectRatio: { enum: ['9:16', '16:9'] },
    });
    const policy = new VideoInputPolicy(model);
    expect(policy.editingOptions({ duration: 4, width: 854, height: 480 })).toEqual({
      isEditing: true,
      duration: 4,
      aspectRatio: '16:9',
    });
    expect(policy.editingOptions({ duration: 5, width: 480, height: 854 }).aspectRatio).toBe('9:16');
    expect(() => policy.editingOptions({ duration: 3, width: 854, height: 480 })).toThrow();
    expect(() => policy.editingOptions({ duration: 4, width: 500, height: 500 })).toThrow();
  });
});
