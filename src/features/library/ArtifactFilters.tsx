import { useState, type ReactElement } from 'react';
import { Modal, ModalFooter } from '../../components/Modal';
import { DateControl, SelectControl } from '../../components/SelectControl';
import type { IFileArtifact } from '../../lib/types';
import '../account/account-form-dialog.css';

export interface IArtifactFilters {
  from?: string;
  to?: string;
  model?: string;
  fileType?: IFileArtifact['fileType'];
}

export function ArtifactFilters({
  value,
  onApply,
  onClose,
}: {
  value: IArtifactFilters;
  onApply: (value: IArtifactFilters) => void;
  onClose: () => void;
}): ReactElement {
  const [filters, setFilters] = useState(value);
  const { from, to, fileType, model } = filters;
  return (
    <Modal title="Фильтры" className="account-form-dialog" onClose={onClose}>
      <form
        className="file-form"
        onSubmit={(event) => {
          event.preventDefault();
          onApply({ ...filters, model: model?.trim() || undefined });
        }}
      >
        <label className="setting-field">
          <span>Дата начала</span>
          <DateControl
            className="input"
            value={from || ''}
            max={to}
            onChange={(e) => setFilters({ ...filters, from: e.target.value || undefined })}
          />
        </label>
        <label className="setting-field">
          <span>Дата окончания</span>
          <DateControl
            className="input"
            value={to || ''}
            min={from}
            onChange={(e) => setFilters({ ...filters, to: e.target.value || undefined })}
          />
        </label>
        <label className="setting-field">
          <span>Тип файла</span>
          <SelectControl
            value={fileType || ''}
            onChange={(e) =>
              setFilters({
                ...filters,
                fileType: (e.target.value || undefined) as IArtifactFilters['fileType'],
              })
            }
          >
            <option value="">Все типы</option>
            <option value="IMAGE">Изображение</option>
            <option value="VIDEO">Видео</option>
            <option value="AUDIO">Аудио</option>
            <option value="DOCUMENT">Документ</option>
          </SelectControl>
        </label>
        <label className="setting-field">
          <span>Модель</span>
          <input
            type="search"
            className="input"
            maxLength={128}
            placeholder="Название модели"
            value={model || ''}
            onChange={(e) => setFilters({ ...filters, model: e.target.value })}
          />
        </label>
        <ModalFooter>
          <button type="button" className="button" onClick={() => onApply({})}>
            Сбросить
          </button>
          <button type="submit" className="button primary">
            Применить
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
