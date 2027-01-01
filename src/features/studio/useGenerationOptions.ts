import type { IGnosisFile, IModelDescription, MediaKind } from '../../lib/types';
import { VideoInputPolicy } from '../catalog/VideoInputPolicy';
import { optionFields } from '../catalog/schema';
import { normalizeImageFileOptions } from '../catalog/imageFileOptions';
import { ratioSizes } from '../content-studio/controls';
import { VideoGenerationIntent } from '../content-studio/VideoGenerationIntent';
import { useVideoEditing } from './useVideoEditing';

type Source = Pick<IGnosisFile, 'type' | 'path'>;

interface GenerationOptions {
  kind: MediaKind;
  model?: IModelDescription;
  options: Record<string, unknown>;
  files: Source[];
  frames: boolean;
  loading: boolean;
  changed: () => void;
}

export function useGenerationOptions({
  kind,
  model,
  options,
  files,
  frames,
  loading,
  changed,
}: GenerationOptions) {
  const video = kind === 'video' && !!model;
  const policy = new VideoInputPolicy(model);
  const referenceMode = video ? policy.mode(files.length, frames) : undefined;
  const editing = useVideoEditing(video ? model : undefined, files, loading, changed);
  const timing =
    video && !editing.control?.active
      ? policy.referenceTiming(files.length, options.duration, referenceMode)
      : undefined;
  const duration = editing.settings?.duration ?? timing?.duration ?? options.duration;
  const referenceRatio = video && policy.followsFrameRatio(files.length, referenceMode);
  const automatic =
    video && !editing.settings && policy.omitRatio(options.aspectRatio, files.length, referenceMode);
  const sizes = ratioSizes(model);
  const visible = new Set(model ? optionFields(model).map(([field]) => field) : []);
  const selected = Object.fromEntries(
    Object.entries(options).filter(
      ([field, value]) =>
        (visible.has(field) || (field === 'aspectRatio' && sizes.size)) &&
        value !== undefined &&
        value !== '',
    ),
  );
  if (timing) selected.duration = timing.duration;
  if (automatic || selected.aspectRatio) delete selected.size;
  if (automatic) delete selected.aspectRatio;
  if (editing.settings) {
    delete selected.size;
    Object.assign(selected, editing.settings);
  }
  if (selected.aspectRatio && sizes.size) {
    const size = sizes.get(String(selected.aspectRatio));
    if (size) {
      selected.size = size;
      delete selected.aspectRatio;
    }
  }
  const values =
    kind === 'image' ? normalizeImageFileOptions(model?.schema.properties?.options, selected) : selected;
  const update = (key: string, value: unknown): Record<string, unknown> => {
    const size = key === 'aspectRatio' && sizes.get(String(value));
    const next: Record<string, unknown> = size ? { ...options, size } : { ...options, [key]: value };
    if (size) delete next.aspectRatio;
    return kind === 'image' ? normalizeImageFileOptions(model?.schema.properties?.options, next) : next;
  };
  const intent = video
    ? new VideoGenerationIntent(
        duration,
        editing.settings?.aspectRatio ?? (options.aspectRatio || options.size),
        automatic,
      )
    : undefined;
  // The dialog resolver reapplies model defaults, so it needs the explicit auto choice.
  const pickerOptions = automatic ? { ...values, aspectRatio: options.aspectRatio } : values;
  return {
    policy,
    values,
    editing,
    duration,
    input: { values: pickerOptions, referenceMode, intent },
    picker: {
      kind,
      model,
      update,
      options: pickerOptions,
      editing: editing.control,
      referenceDurations: timing?.values,
      referenceRatio,
    },
  };
}

export type GenerationPicker = ReturnType<typeof useGenerationOptions>['picker'];
export type GenerationInput = ReturnType<typeof useGenerationOptions>['input'];
