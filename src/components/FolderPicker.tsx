import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { IGnosisFile } from '../lib/types';
import { FileBrowser } from './FileBrowser';
import { MediaPreview } from './MediaPreview';
import { Modal, ModalFooter } from './Modal';

interface FolderPickerProps {
  title: string;
  confirmLabel: string;
  disabled?: boolean;
  error?: string;
  onSelect: (folder: IGnosisFile | null, trail: IGnosisFile[]) => void;
  onClose: () => void;
}

export function FolderPicker({ title, confirmLabel, disabled, error, onSelect, onClose }: FolderPickerProps) {
  const [trail, setTrail] = useState<IGnosisFile[]>([]);
  const [preview, setPreview] = useState<IGnosisFile>();
  return createPortal(
    <>
      <Modal
        title={title}
        onClose={() => {
          if (!disabled) onClose();
        }}
        wide
        className="file-move-dialog"
      >
        <div className="file-form">
          <FileBrowser folderPicker onOpen={setPreview} onTrailChange={setTrail} />
          {error && <p role="alert">{error}</p>}
          <ModalFooter className="file-form-buttons">
            <button type="button" className="button" disabled={disabled} onClick={onClose}>
              Отмена
            </button>
            <button
              type="button"
              className="button primary"
              disabled={disabled}
              onClick={() => onSelect(trail.at(-1) ?? null, trail)}
            >
              {confirmLabel}
            </button>
          </ModalFooter>
        </div>
      </Modal>
      {preview && <MediaPreview file={preview} onClose={() => setPreview(undefined)} />}
    </>,
    document.body,
  );
}
