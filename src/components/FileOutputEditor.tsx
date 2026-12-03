import type { ReactNode } from 'react';
import { SelectControl, SelectDialogButton } from './SelectControl';
import { LoadingIndicator } from './LoadingIndicator';
import { directoryPath } from '../lib/files';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { IFileOutputSettings, IConversation } from '../lib/types';
import { useAuth } from '../features/auth/AuthProvider';
import { FolderPicker } from './FolderPicker';

export function useFileOutputSettings(scope: string, conversation?: IConversation) {
  const [draft, setDraft] = useState<{ scope: string; value: IFileOutputSettings }>();
  const [request, setRequest] = useState<{ scope: string; groupId?: number | null }>();
  const requestGroup = request?.scope === scope ? request.groupId : undefined;
  return {
    requestGroup,
    setRequestGroup: (groupId?: number | null) => setRequest({ scope, groupId }),
    requestSettings: requestGroup === undefined ? {} : { fileOutput: { groupId: requestGroup } },
    value: draft?.scope === scope ? draft.value : conversation?.fileOutput || {},
    changed: draft?.scope === scope,
    onChange: (value: IFileOutputSettings) => setDraft({ scope, value }),
  };
}
export function OutputGroupSelect({
  value,
  onChange,
  disabled,
  request = false,
}: {
  value?: number | null;
  onChange: (groupId?: number | null) => void;
  disabled?: boolean;
  request?: boolean;
}) {
  const { groups } = useAuth();
  const available = Array.isArray(groups.data) ? groups.data : [];
  if (!available.length && value == null) return null;
  return (
    <label className="setting-field">
      <span>{request ? 'Доступ для этого сообщения' : 'Кому доступны результаты'}</span>
      <SelectControl
        value={value ?? (request && value === undefined ? 'inherit' : 'personal')}
        disabled={disabled}
        onChange={(event) => {
          const selected = event.target.value;
          onChange(selected === 'inherit' ? undefined : selected === 'personal' ? null : Number(selected));
        }}
      >
        {request && <option value="inherit">Как в беседе</option>}
        <option value="personal">Только мне</option>
        {value != null && !available.some((group) => group.id === value) && (
          <option value={value} disabled>
            Выбранная команда недоступна
          </option>
        )}
        {available.map((group) => (
          <option key={group.id} value={group.id}>
            {group.name}
          </option>
        ))}
      </SelectControl>
    </label>
  );
}

export function FileOutputFields({
  value,
  onChange,
  disabled = false,
  requestGroup,
  onRequestGroup,
  children,
}: {
  value: IFileOutputSettings;
  onChange: (value: IFileOutputSettings) => void;
  disabled?: boolean;
  children?: ReactNode;
  requestGroup?: number | null;
  onRequestGroup?: (groupId?: number | null) => void;
}) {
  const { user } = useAuth();
  const [tagText, setTagText] = useState<string>();
  const [picker, setPicker] = useState(false);
  const cache = useQueryClient();
  const folder = useQuery({
    queryKey: ['files', user?.id, 'directory-name', value.directory],
    queryFn: () => api.directory(value.directory!),
    enabled: !!user && !!value.directory,
  });
  return (
    <div className="file-form">
      {children}
      <label className="setting-field">
        <span>Папка результатов</span>
        <SelectDialogButton disabled={disabled} aria-expanded={picker} onClick={() => setPicker(true)}>
          {value.directory
            ? folder.data?.name ||
              (folder.isPending ? <LoadingIndicator label="Загружаем папку" /> : 'Выбранная папка недоступна')
            : 'Корень библиотеки'}
        </SelectDialogButton>
      </label>
      <OutputGroupSelect
        value={value.groupId}
        onChange={(groupId) => onChange({ ...value, groupId })}
        disabled={disabled}
      />
      {onRequestGroup && (
        <OutputGroupSelect request value={requestGroup} onChange={onRequestGroup} disabled={disabled} />
      )}
      <label className="setting-field">
        <span>Теги результатов через запятую</span>
        <input
          disabled={disabled}
          value={tagText ?? value.tags?.join(',') ?? ''}
          maxLength={2080}
          placeholder="товар, каталог"
          onBlur={() => setTagText(undefined)}
          onChange={(event) => {
            const text = event.target.value;
            setTagText(text);
            const tags = [
              ...new Set(
                text
                  .split(',')
                  .map((tag) => tag.trim())
                  .filter(Boolean),
              ),
            ];
            if (JSON.stringify(tags) !== JSON.stringify(value.tags ?? [])) onChange({ ...value, tags });
          }}
        />
      </label>
      {picker && (
        <FolderPicker
          title="Папка результатов"
          confirmLabel="Сохранять в эту папку"
          onClose={() => setPicker(false)}
          onSelect={(folder) => {
            const path = folder ? directoryPath(folder) : null;
            if (folder) cache.setQueryData(['files', user?.id, 'directory-name', path], folder);
            onChange({ ...value, directory: path });
            setPicker(false);
          }}
        />
      )}
    </div>
  );
}

export function FileOutputEditor(props: Parameters<typeof FileOutputFields>[0]) {
  return (
    <details className="workspace-details">
      <summary>Куда сохранять результаты</summary>
      <div className="details-content">
        <FileOutputFields {...props} />
      </div>
    </details>
  );
}
