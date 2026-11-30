import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { CardPreview } from '../../components/CardPreview';
import { UploadSurface } from '../../components/UploadSurface';
import { SelectControl } from '../../components/SelectControl';
import type { GenfactoryClient, MediaRole, MediaUpload, TemplateDetails } from './GenfactoryClient';

export interface TemplateFile {
  key: string;
  file: File;
  role?: MediaRole;
  percent?: number;
  upload?: MediaUpload;
  error?: string;
}

const labels: Record<MediaRole, string> = {
  main: 'Пример результата',
  cover: 'Обложка',
  reference: 'Видеореференс для генерации',
};

function roles(file: File, kind: string): MediaRole[] {
  if (file.type === 'video/mp4' && kind === 'video') return ['main', 'reference'];
  if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    return kind === 'image' ? ['main', 'cover'] : ['cover'];
  return [];
}

function SelectedFilePreview({ file }: { file: File }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!src) return null;
  const video = file.type === 'video/mp4';
  return (
    <CardPreview isVideo={video} className="template-upload-preview">
      {video ? <video src={src} preload="metadata" muted playsInline /> : <img src={src} alt={file.name} />}
    </CardPreview>
  );
}

export function TemplateMediaFiles({
  item,
  client,
  rows,
  setRows,
}: {
  item: TemplateDetails;
  client: GenfactoryClient;
  rows: TemplateFile[];
  setRows: Dispatch<SetStateAction<TemplateFile[]>>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const requests = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const active = requests.current;
    return () => {
      for (const operation of active.values()) operation.abort();
    };
  }, []);
  function add(files: File[]) {
    setRows((previous) => {
      const next = [...previous];
      for (const file of files) {
        const choices = roles(file, item.kind);
        const role = choices.find((choice) => !next.some((r) => r.role === choice));
        next.push({ key: crypto.randomUUID(), file, role });
      }
      return next;
    });
  }
  function patch(key: string, values: Partial<TemplateFile>) {
    setRows((previous) => previous.map((row) => (row.key === key ? { ...row, ...values } : row)));
  }
  async function upload(row: TemplateFile) {
    if (!row.role || requests.current.has(row.key)) return;
    const controller = new AbortController();
    requests.current.set(row.key, controller);
    patch(row.key, { percent: 0, error: undefined });
    try {
      const uploaded = await client.uploadMedia(
        item.id,
        row.role,
        row.file,
        (percent) => patch(row.key, { percent }),
        controller.signal,
      );
      patch(row.key, { upload: uploaded, percent: undefined });
    } catch (error) {
      if (!controller.signal.aborted)
        patch(row.key, {
          error: error instanceof Error ? error.message : 'Ошибка загрузки.',
          percent: undefined,
        });
    } finally {
      requests.current.delete(row.key);
    }
  }
  const valid = rows.every((row) => row.role && rows.filter((other) => other.role === row.role).length === 1);
  const pending = rows.filter((row) => !row.upload && row.percent === undefined);
  return (
    <UploadSurface onFiles={add}>
      <h2>Файлы шаблона</h2>
      <p className="template-help">
        {item.kind === 'video'
          ? 'Выберите MP4 с примером результата. Можно добавить обложку и отдельный MP4 для генерации.'
          : 'Выберите JPG, PNG или WebP с примером результата. Обложка создаётся автоматически.'}
      </p>
      <input
        hidden
        ref={input}
        type="file"
        multiple
        accept={
          item.kind === 'video'
            ? 'video/mp4,image/jpeg,image/png,image/webp'
            : 'image/jpeg,image/png,image/webp'
        }
        onChange={(e) => {
          add(Array.from(e.target.files || []));
          e.target.value = '';
        }}
      />
      <button className="button" type="button" onClick={() => input.current?.click()}>
        Выбрать файлы
      </button>
      {rows.map((row) => {
        const choices = roles(row.file, item.kind);
        return (
          <div key={row.key} className="template-panel">
            {choices.length > 0 && <SelectedFilePreview file={row.file} />}
            <label>
              {row.file.name}
              <SelectControl
                aria-label={'Назначение: ' + row.file.name}
                value={row.role || ''}
                disabled={row.percent !== undefined}
                onChange={(e) =>
                  patch(row.key, { role: e.target.value as MediaRole, upload: undefined, error: undefined })
                }
              >
                <option value="" disabled>
                  Выберите назначение
                </option>
                {choices.map((role) => (
                  <option key={role} value={role}>
                    {labels[role]}
                  </option>
                ))}
              </SelectControl>
            </label>
            {!choices.length && <p role="alert">Этот формат не подходит для выбранного типа шаблона.</p>}
            {row.role && rows.some((r) => r.key !== row.key && r.role === row.role) && (
              <p role="alert">Для этого назначения выберите один файл.</p>
            )}
            {row.percent !== undefined && (
              <p role="status">
                {row.percent === 100 ? 'Обработка файла…' : 'Загрузка: ' + row.percent + '%'}
              </p>
            )}
            {row.upload && <span role="status">Готов к сохранению</span>}
            {row.error && <p role="alert">{row.error}</p>}
            <button
              className="button"
              type="button"
              onClick={() => {
                requests.current.get(row.key)?.abort();
                setRows((previous) => previous.filter((r) => r.key !== row.key));
              }}
            >
              Убрать файл
            </button>
          </div>
        );
      })}
      {rows.length > 0 && !item.content.media.src && !rows.some((row) => row.role === 'main') && (
        <p role="alert">Выберите основной пример результата.</p>
      )}
      {pending.length > 0 && (
        <button
          className="button"
          type="button"
          disabled={!valid || rows.some((r) => r.percent !== undefined)}
          onClick={() => {
            void Promise.all(pending.map(upload));
          }}
        >
          Загрузить файлы
        </button>
      )}
    </UploadSurface>
  );
}
