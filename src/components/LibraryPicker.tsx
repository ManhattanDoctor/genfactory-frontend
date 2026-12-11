import { formatNumber } from '../lib/formatNumber';
import { useQueries } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { isLibraryFile } from '../lib/files';
import './library-picker.css';
import { useEffect, useState, type ReactElement } from 'react';
import { useAuth } from '../features/auth/AuthProvider';
import type { IGnosisFile } from '../lib/types';
import { Modal, ModalFooter } from './Modal';
import { FileBrowser } from './FileBrowser';

export function LibraryPicker({
  onPick,
  onPickMany,
  onClose,
  selected = [],
  imagesOnly = true,
  acceptedTypes,
  multiple = false,
  maxFiles = 4,
  validateFile,
}: {
  onPick?: (file: IGnosisFile) => void;
  onPickMany?: (files: Array<IGnosisFile>) => void;
  onClose: () => void;
  selected?: Array<number>;
  imagesOnly?: boolean;
  acceptedTypes?: Array<string>;
  multiple?: boolean;
  maxFiles?: number;
  validateFile?: (file: IGnosisFile) => string | undefined;
}): ReactElement {
  const { user } = useAuth();
  const [pending, setPending] = useState<Array<IGnosisFile>>([]);
  const [error, setError] = useState('');
  const [confirmUploads, setConfirmUploads] = useState(false);
  const limit = multiple ? Math.max(0, maxFiles) : 1;
  const showSelection = (multiple && limit > 1) || confirmUploads;
  const types = acceptedTypes || (imagesOnly ? ['IMAGE'] : ['IMAGE', 'DOCUMENT', 'AUDIO']);
  const shared = pending.filter((file) => file.userId !== user?.id);
  const permissions = useQueries({
    queries: shared.map((file) => ({
      queryKey: ['file-preview', user?.id, file.id],
      queryFn: () => api.file(file.id),
      retry: false,
    })),
  });
  const denied = shared
    .filter((_, index) => {
      const error = permissions[index].error;
      return error instanceof ApiError && [403, 404].includes(error.status);
    })
    .map((file) => file.id)
    .join(',');
  useEffect(() => {
    if (!denied) return;
    const ids = new Set(denied.split(',').map(Number));
    setPending((previous) => previous.filter((file) => !ids.has(file.id)));
    setError('Доступ к выбранному файлу закрыт.');
  }, [denied]);
  const files = pending.filter((file) => isLibraryFile(file, user?.id) && !selected.includes(file.id));
  function fileIssue(file: IGnosisFile): string | undefined {
    return types.includes(file.type)
      ? validateFile?.(file)
      : 'Тип выбранного файла не подходит для этого поля.';
  }
  function markUploads(uploaded: IGnosisFile[]): void {
    const next = [...files];
    let message = '';
    for (const file of uploaded) {
      if (file.userId !== user?.id || selected.includes(file.id) || next.some((item) => item.id === file.id))
        continue;
      const issue = fileIssue(file);
      if (issue) {
        message ||= issue;
        continue;
      }
      if (next.length >= limit) {
        message ||= 'Достигнут лимит вложений.';
        break;
      }
      next.push(file);
    }
    if (next.length > files.length) {
      setPending(next);
      setConfirmUploads(true);
    }
    setError(message);
  }
  function pick(file: IGnosisFile): void {
    if (!isLibraryFile(file, user?.id)) return;
    if (showSelection && files.some((item) => item.id === file.id)) {
      setPending(files.filter((item) => item.id !== file.id));
      setError('');
      return;
    }
    const issue = fileIssue(file);
    if (issue) {
      setError(issue);
      return;
    }
    setError('');
    if (multiple && maxFiles < 1) {
      setError('Достигнут лимит вложений. Уберите один из добавленных файлов.');
      return;
    }
    if (!showSelection) {
      if (onPickMany) onPickMany([file]);
      else onPick?.(file);
      onClose();
      return;
    }
    if (limit === 1) setPending([file]);
    else if (files.length >= limit) {
      setError(`Можно добавить ещё файлов: ${formatNumber(limit)}.`);
    } else setPending([...files, file]);
  }
  function confirm(): void {
    if (!files.length || files.length > limit) return;
    for (const file of files) {
      const issue = fileIssue(file);
      if (issue) {
        setError(issue);
        return;
      }
    }
    if (onPickMany) onPickMany(files);
    else files.forEach((file) => onPick?.(file));
    onClose();
  }
  return (
    <Modal title="Библиотека" className="library-picker library-page" onClose={onClose} wide>
      <FileBrowser
        layout="picker"
        key={user?.id}
        selected={selected}
        marked={files.map((file) => file.id)}
        multiple={showSelection}
        acceptedTypes={types}
        onUploaded={markUploads}
        onOpen={pick}
      />
      {error && <p role="alert">{error}</p>}
      {showSelection && (
        <ModalFooter className="library-selection-bar">
          <span role="status">
            Выбрано: {formatNumber(files.length)} из {formatNumber(limit)}
          </span>
          <button
            type="button"
            className="button primary"
            disabled={!files.length || files.length > limit}
            onClick={confirm}
          >
            Добавить ({formatNumber(files.length)})
          </button>
        </ModalFooter>
      )}
    </Modal>
  );
}
