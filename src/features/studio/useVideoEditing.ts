import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { IGnosisFile, IModelDescription } from '../../lib/types';
import { VideoInputPolicy } from '../catalog/VideoInputPolicy';
import { readVideoMetadata } from '../catalog/videoInputs';

export function useVideoEditing(
  model: IModelDescription | undefined,
  files: Pick<IGnosisFile, 'type' | 'path'>[],
  loadingReference: boolean,
  onChange: () => void,
) {
  const policy = new VideoInputPolicy(model);
  const videos = files.filter((file) => file.type === 'VIDEO');
  const source = policy.supportsEditing && videos.length === 1 ? videos[0] : undefined;
  const key = source && JSON.stringify([model?.reference, source.path]);
  // A restored template can still be loading. Bind the mode to its first resolved source only.
  const [selected, setSelected] = useState<string>();
  const restoring = selected === 'restoring';
  const active = !!key && (restoring || key === selected);
  useEffect(() => {
    if (restoring && !loadingReference) setSelected(key);
    else if (!restoring && selected && key !== selected) setSelected(undefined);
  }, [key, selected, restoring, loadingReference]);
  const metadata = useQuery({
    queryKey: ['editing-source', key],
    enabled: active,
    retry: false,
    staleTime: Infinity,
    queryFn: async () => policy.editingOptions(await readVideoMetadata(source!)),
  });
  const settings = active ? metadata.data : undefined;
  const issue = active && !settings ? metadata.error?.message || 'Проверяем исходное видео…' : undefined;
  return {
    settings,
    issue,
    restore: (value: boolean) => setSelected(value ? 'restoring' : undefined),
    control: source
      ? {
          active,
          select: (value: boolean) => {
            onChange();
            setSelected(value ? key : undefined);
          },
          title: settings
            ? `Исходное видео · ${settings.duration} с · ${settings.aspectRatio}`
            : 'Исходное видео',
          issue,
        }
      : undefined,
  };
}

export type VideoEditingControl = ReturnType<typeof useVideoEditing>['control'];
