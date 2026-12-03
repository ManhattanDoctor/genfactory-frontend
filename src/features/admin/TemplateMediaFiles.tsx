import { SectionHeading } from '../../components/SectionHeading';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { CardPreview } from '../../components/CardPreview';
import { UploadSurface } from '../../components/UploadSurface';
import { SelectControl } from '../../components/SelectControl';
import type { GenfactoryClient, MediaRole, MediaUpload } from './GenfactoryClient';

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

export function validTemplateFiles(rows: TemplateFile[], hasMain = false): boolean {
  return (
    rows.length === 0 ||
    ((hasMain || rows.some((row) => row.role === 'main')) &&
      rows.every((row) => row.role && rows.filter((other) => other.role === row.role).length === 1))
  );
}

export function useTemplateUploads(client: GenfactoryClient, id: string, initialFiles: TemplateFile[]) {
  const [rows, setRows] = useState(initialFiles);
  const requests = useRef(new Set<AbortController>());
  useEffect(() => {
    const active = requests.current;
    return () => {
      for (const controller of active) controller.abort();
    };
  }, []);
  async function upload(row: TemplateFile): Promise<string> {
    if (row.upload) return row.upload.id;
    if (!row.role) throw new Error('Выберите назначение файла.');
    const controller = new AbortController();
    requests.current.add(controller);
    function patch(values: Partial<TemplateFile>) {
      if (!controller.signal.aborted)
        setRows((previous) =>
          previous.map((entry) => (entry.key === row.key ? { ...entry, ...values } : entry)),
        );
    }
    patch({ percent: 0, error: undefined });
    try {
      const uploaded = await client.uploadMedia(
        id,
        row.role,
        row.file,
        (percent) => patch({ percent }),
        controller.signal,
      );
      patch({ upload: uploaded, percent: undefined });
      return uploaded.id;
    } catch (error) {
      patch({ percent: undefined, error: error instanceof Error ? error.message : 'Ошибка загрузки.' });
      throw error;
    } finally {
      requests.current.delete(controller);
    }
  }
  async function uploadFiles(): Promise<string[]> {
    const results = await Promise.allSettled(rows.map(upload));
    return results.map((result) => {
      if (result.status === 'rejected') throw result.reason;
      return result.value;
    });
  }
  return { rows, setRows, uploadFiles };
}

export function TemplateMediaFiles({
  kind,
  hasMain = false,
  disabled,
  rows,
  setRows,
}: {
  kind: 'image' | 'video';
  hasMain?: boolean;
  disabled: boolean;
  rows: TemplateFile[];
  setRows: Dispatch<SetStateAction<TemplateFile[]>>;
}) {
  const input = useRef<HTMLInputElement>(null);
  function add(files: File[]) {
    setRows((previous) => {
      const next = [...previous];
      for (const file of files) {
        const choices = roles(file, kind);
        const role = choices.find((choice) => !next.some((r) => r.role === choice));
        next.push({ key: crypto.randomUUID(), file, role });
      }
      return next;
    });
  }
  function patch(key: string, values: Partial<TemplateFile>) {
    setRows((previous) => previous.map((row) => (row.key === key ? { ...row, ...values } : row)));
  }
  return (
    <UploadSurface onFiles={add} disabled={disabled}>
      <div className="template-upload-controls">
        <SectionHeading>Файлы шаблона</SectionHeading>
        <p className="template-help">
          {kind === 'video'
            ? 'Выберите MP4 с примером результата. Можно добавить обложку и отдельный MP4 для генерации.'
            : 'Выберите JPG, PNG или WebP с примером результата. Обложка создаётся автоматически.'}
        </p>
        <input
          hidden
          ref={input}
          type="file"
          multiple
          accept={
            kind === 'video' ? 'video/mp4,image/jpeg,image/png,image/webp' : 'image/jpeg,image/png,image/webp'
          }
          onChange={(e) => {
            add(Array.from(e.target.files || []));
            e.target.value = '';
          }}
        />
        <button className="button" type="button" onClick={() => input.current?.click()}>
          Выбрать файлы
        </button>
      </div>
      {rows.map((row) => {
        const choices = roles(row.file, kind);
        return (
          <div key={row.key} className="template-upload-file">
            {choices.length > 0 && <SelectedFilePreview file={row.file} />}
            <label>
              <span title={row.file.name}>{row.file.name}</span>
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
              className="icon-button template-upload-remove"
              type="button"
              aria-label={'Убрать файл ' + row.file.name}
              title="Убрать файл"
              onClick={() => {
                setRows((previous) => previous.filter((r) => r.key !== row.key));
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      {rows.length > 0 && !hasMain && !rows.some((row) => row.role === 'main') && (
        <p role="alert">Выберите основной пример результата.</p>
      )}
    </UploadSurface>
  );
}
