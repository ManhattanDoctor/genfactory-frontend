import { ResourceScope, ResourceType } from '../../.gnosis-client/Permission';
import { VideoResultNotice } from './VideoResultNotice';
import { formatNumber } from '../lib/formatNumber';
import { showNotification } from './Notification';
import { LoadingIndicator } from './LoadingIndicator';
import { api } from '../lib/api';
import type { ReactElement } from 'react';
import { Copy, FileImage, ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { ModalFooter } from './Modal';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../features/auth/AuthProvider';
import { modelTitle } from '../features/catalog/presentation';
import { catalogQuery } from '../features/catalog/catalogQuery';
import type { IGnosisFile } from '../lib/types';
import './file-generation.css';

function useGenerationModelName(file: Pick<IGnosisFile, 'origin'>): string {
  const { user } = useAuth();
  const model = file.origin?.generation?.model;
  const catalog = useQuery({
    ...catalogQuery(user?.id, model?.provider),
  });
  if (!model) return '';
  const match = catalog.data?.find(
    (item) => item.reference.provider === model.provider && item.reference.model === model.model,
  );
  return modelTitle(match || { reference: model, name: model.model });
}

export function GenerationSummary({ file }: { file: Pick<IGnosisFile, 'origin'> }): ReactElement | null {
  const modelName = useGenerationModelName(file);
  const generation = file.origin?.generation;
  if (!generation) return null;
  const options = generation.options;
  const values = [
    modelName,
    typeof options.duration === 'number' ? `${formatNumber(options.duration)} с` : undefined,
    options.resolution,
    options.size,
    options.quality,
  ];
  return (
    <span className="file-generation-summary">
      {values.filter((value) => typeof value === 'string' && value).join(' · ')}
    </span>
  );
}

function SourceFile({
  id,
  mask,
  management,
  onOpen,
}: {
  id: number;
  mask: boolean;
  management: boolean;
  onOpen: (file: IGnosisFile) => void;
}): ReactElement {
  const { user, hasPermission } = useAuth();
  const canRead = management && hasPermission(ResourceType.FILE, ResourceScope.READ);
  const source = useQuery({
    queryKey: ['generation-source', user?.id, id, canRead],
    queryFn: () => api.file(id),
    enabled: !!user,
    retry: false,
  });
  const file = canRead || source.data?.userId === user?.id ? source.data : undefined;
  return (
    <li>
      {source.isPending ? (
        <LoadingIndicator label="Загружаем исходник" />
      ) : file ? (
        <button type="button" onClick={() => onOpen(file)}>
          <FileImage size={16} aria-hidden="true" />
          <span>
            {mask && <small>Маска · </small>}
            {file.name}
          </span>
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      ) : (
        `Исходник №${id} недоступен`
      )}
    </li>
  );
}

export function GenerationDetails({
  file,
  management = false,
  onOpen,
}: {
  file: IGnosisFile;
  management?: boolean;
  onOpen: (file: IGnosisFile) => void;
}): ReactElement | null {
  const modelName = useGenerationModelName(file);
  const [notice, setNotice] = useState('');
  const generation = file.origin?.generation;
  if (!generation) return null;
  const labels: Record<string, string> = {
    duration: 'Длительность, с',
    resolution: 'Разрешение',
    size: 'Размер',
    quality: 'Качество',
    aspectRatio: 'Соотношение сторон',
    generateAudio: 'Звук',
    seed: 'Seed',
  };
  const sources = [
    ...new Set([
      ...(file.origin?.sourceFileIds || []),
      ...(generation.references ?? []).flatMap((ref) =>
        management && ref.type === 'FILE' && ref.id && ref.id > 0 ? [ref.id] : [],
      ),
      ...(generation.maskFileId ? [generation.maskFileId] : []),
    ]),
  ];
  return (
    <>
      <section className="file-generation" aria-label="Параметры генерации">
        <VideoResultNotice file={file} />
        <div className="file-generation-model">
          <span className="file-generation-label">Модель</span>
          <strong>{modelName}</strong>
        </div>
        <dl className="file-generation-options">
          {Object.entries(generation.options).map(([key, value]) => (
            <div className="file-generation-row" key={key}>
              <dt>{labels[key] || key}</dt>
              <dd>
                {typeof value === 'boolean'
                  ? value
                    ? 'Да'
                    : 'Нет'
                  : typeof value === 'object'
                    ? JSON.stringify(value)
                    : String(value)}
              </dd>
            </div>
          ))}
        </dl>
        <h3>Промпт</h3>
        <p className="file-generation-prompt">{generation.prompt}</p>
        {notice && (
          <p className="file-generation-notice" role="status">
            {notice}
          </p>
        )}
        {!!sources.length && (
          <>
            <h3>Исходные файлы</h3>
            <ol>
              {sources.map((id) => (
                <SourceFile
                  management={management}
                  key={id}
                  id={id}
                  mask={id === generation.maskFileId}
                  onOpen={onOpen}
                />
              ))}
            </ol>
          </>
        )}
      </section>
      {generation.prompt && (
        <ModalFooter>
          <button
            type="button"
            className="button"
            aria-label="Копировать промпт"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(generation.prompt);
                setNotice('');
                showNotification('Промпт скопирован');
              } catch {
                setNotice('Не удалось скопировать. Выделите текст промпта вручную.');
              }
            }}
          >
            <Copy size={14} aria-hidden="true" />
            Копировать
          </button>
        </ModalFooter>
      )}
    </>
  );
}
