import { showNotification } from './Notification';
import { useActionMenuPosition } from './useActionMenuPosition';
import { FileShareButton } from './FileShareButton';
import { GenerationDetails } from './FileGeneration';
import { MediaPreview, type PreviewFile } from './MediaPreview';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { scheduleRefresh } from '../features/realtime/queryRefresh';
import { useAuth } from '../features/auth/AuthProvider';
import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { ChevronDown, ExternalLink, MoreHorizontal } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IGnosisFile } from '../lib/types';
import { api, getSession, safeMediaUrl } from '../lib/api';
import { directoryPath, resolveFile, downloadFile, readFileText } from '../lib/files';
import { Modal, ModalFooter } from './Modal';
import { FolderPicker } from './FolderPicker';

/** Shared file actions for cards and the viewer; incomplete metadata is loaded on opening. */
export function FileActions({
  file,
  disabled = false,
  variant = 'menu',
  onRepeat,
  repeatDisabled = false,
  onDeleted,
  onNotice,
  onUse,
  onAnimate,
  onNavigate,
  onOpenFile,
}: {
  file: Pick<PreviewFile, 'name' | 'type'> & Partial<PreviewFile>;
  disabled?: boolean;
  variant?: 'menu' | 'preview-menu';
  onRepeat?: () => void;
  repeatDisabled?: boolean;
  onDeleted?: () => void;
  onNotice?: (message: string) => void;
  onUse?: (file: IGnosisFile) => void;
  onAnalyze?: (file: IGnosisFile) => void;
  onAnimate?: (file: IGnosisFile) => void;
  onNavigate?: () => void;
  onOpenFile?: (file: IGnosisFile) => void;
}): ReactElement {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const menu = useRef<HTMLDetailsElement>(null);
  const groupName = useId();
  const [open, setOpen] = useState(false);
  const closeMenu = (): void => {
    if (menu.current) {
      menu.current.open = false;
      menu.current.querySelectorAll('details').forEach((group) => {
        group.open = false;
      });
    }
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent): void => {
      if (!menu.current?.contains(event.target as Node)) closeMenu();
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !menu.current?.open) return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      menu.current.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  useActionMenuPosition(menu, open, 260);
  const { user, groups } = useAuth();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const detail = useQuery({
    queryKey: ['file-preview', user?.id, file.id],
    enabled: open && typeof file.id === 'number' && !file.isExternal && !file.path,
    queryFn: () => api.file(file.id!),
  });
  const current: PreviewFile = { mime: '', ...file, ...detail.data };
  const saved = typeof current.id === 'number' && !current.isExternal;
  const manageable = saved && !!user && (current.userId === undefined || current.userId === user.id);
  const teams = Array.isArray(groups.data) ? groups.data : [];
  const folder = current.type === 'DIRECTORY';
  const notify = onNotice ?? showNotification;
  const [generationOpen, setGenerationOpen] = useState(false);
  const [source, setSource] = useState<IGnosisFile>();
  const mime = current.mime?.split(';')[0].trim().toLowerCase();
  const textFile = useQuery({
    queryKey: ['file-text', user?.id, current.id],
    enabled: open && saved && (mime === 'text/plain' || mime === 'text/markdown'),
    retry: false,
    staleTime: 300000,
    queryFn: ({ signal }) => readFileText(current as IGnosisFile, signal),
  });
  const [working, setBusy] = useState(false);
  const busy = disabled || working;
  const [action, setAction] = useState<'edit' | 'move' | 'delete'>();
  const [name, setName] = useState('');
  const [tags, setTags] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  async function changeGroup(groupId: number, publish: boolean): Promise<void> {
    const sid = getSession();
    if (!sid || !user || !current.id || busy || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    closeMenu();
    try {
      if (publish) await api.fileGroupAdd(current.id, groupId, sid);
      else await api.fileGroupRemove(current.id, groupId, sid);
      if (getSession() === sid) {
        scheduleRefresh(cache, user.id, sid, ['files', 'file-preview']);
        showNotification(publish ? 'Файл открыт команде' : 'Файл убран из команды');
      }
    } catch (error) {
      if (alive.current && getSession() === sid)
        setError(error instanceof Error ? error.message : 'Не удалось изменить доступ к файлу.');
    } finally {
      lock.current = false;
      if (alive.current && getSession() === sid) setBusy(false);
    }
  }
  async function edit(): Promise<void> {
    const sid = getSession();
    if (!sid || !manageable || busy || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const value = await api.file(file.id!, sid);
      if (!alive.current || getSession() !== sid) return;
      setName(value.name);
      setTags(value.tags?.join(', ') || '');
      setAction('edit');
    } catch (error) {
      if (alive.current && getSession() === sid)
        setError(error instanceof Error ? error.message : 'Не удалось открыть файл.');
    } finally {
      lock.current = false;
      if (alive.current && getSession() === sid) setBusy(false);
    }
  }
  async function save(folder?: IGnosisFile | null, destination?: IGnosisFile[]): Promise<void> {
    const sid = getSession();
    if (!sid || !manageable || !action || busy || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (action === 'delete') await api.removeFile(file.id!, sid);
      else
        await api.editFile(
          file.id!,
          action === 'move'
            ? { directory: folder ? directoryPath(folder) : null }
            : {
                name: name.trim(),
                tags: [
                  ...new Set(
                    tags
                      .split(',')
                      .map((tag) => tag.trim())
                      .filter(Boolean),
                  ),
                ],
              },
          sid,
        );
      if (!alive.current || getSession() !== sid) return;
      setAction(undefined);
      if (user)
        scheduleRefresh(
          cache,
          user.id,
          sid,
          ['files', 'file-preview', 'messages', 'conversation', 'conversations'],
          undefined,
          file.id,
        );
      if (action === 'move') {
        onNavigate?.();
        navigate('/library', {
          state: { userId: user?.id, destination, movedFile: { id: file.id, name: current.name } },
        });
      }
      if (action === 'delete') onDeleted?.();
    } catch (error) {
      if (alive.current && getSession() === sid)
        setError(error instanceof Error ? error.message : 'Не удалось выполнить действие.');
    } finally {
      lock.current = false;
      if (alive.current && getSession() === sid) setBusy(false);
    }
  }
  const downloadLock = useRef(false);
  async function download(): Promise<void> {
    const sid = getSession();
    if ((!sid && saved) || busy || downloadLock.current) return;
    downloadLock.current = true;
    setBusy(true);
    setError('');
    try {
      if (!saved) {
        const url = safeMediaUrl(current.path);
        if (!url) return;
        const link = document.createElement('a');
        link.href = url;
        link.download = current.name;
        link.click();
        return;
      }
      if (!sid) return;
      const original = await resolveFile(
        'uid' in current ? (current as IGnosisFile) : await api.file(current.id!, sid),
        sid,
      );
      if (!alive.current || getSession() !== sid) return;
      await downloadFile(original, sid);
    } catch (error) {
      if (alive.current && getSession() === sid)
        setError(error instanceof Error ? error.message : 'Не удалось скачать файл.');
    } finally {
      downloadLock.current = false;
      if (alive.current && getSession() === sid) setBusy(false);
    }
  }
  const useFile = (path: string, callback?: (file: IGnosisFile) => void): void => {
    closeMenu();
    if (callback) callback(current as IGnosisFile);
    else {
      onNavigate?.();
      navigate(path, { state: { reference: current, userId: user?.id } });
    }
  };
  const remove = (): void => {
    closeMenu();
    setError('');
    setAction('delete');
  };
  const itemClass = 'preview-menu-item';
  return (
    <>
      <details
        ref={menu}
        className={variant === 'preview-menu' ? 'preview-menu' : 'file-actions'}
        name="file-card-actions"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.preventDefault();
            event.stopPropagation();
            closeMenu();
            event.currentTarget.querySelector('summary')?.focus();
          }
        }}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary
          className="icon-button"
          aria-label={variant === 'preview-menu' ? 'Действия с файлом' : `Действия с «${file.name}»`}
        >
          <MoreHorizontal size={18} />
        </summary>
        <div data-action-panel className="preview-menu-panel" aria-label="Действия с текущим файлом">
          {!folder && (
            <button
              type="button"
              className={itemClass}
              disabled={busy}
              onClick={() => {
                closeMenu();
                void download();
              }}
            >
              <span className="menu-label">Скачать файл</span>
            </button>
          )}
          {manageable &&
            current.userId === user?.id &&
            !folder &&
            current.type !== 'LINK' &&
            current.groupId == null &&
            teams.length > 0 && (
              <details className="file-menu-group" name={groupName}>
                <summary className={itemClass}>
                  <span className="menu-label">Открыть команде</span> <ChevronDown size={16} />
                </summary>
                <div className="file-menu-group-items">
                  {teams.map((group) => (
                    <button
                      key={group.id}
                      type="button"
                      className={itemClass}
                      disabled={busy}
                      onClick={() => void changeGroup(group.id, true)}
                    >
                      <span className="menu-label">{group.name}</span>
                    </button>
                  ))}
                </div>
              </details>
            )}
          {current.groupId != null &&
            (manageable ||
              teams.some((group) => group.id === current.groupId && group.ownerId === user?.id)) && (
              <button
                type="button"
                className={itemClass}
                disabled={busy}
                onClick={() => void changeGroup(current.groupId!, false)}
              >
                <span className="menu-label">Убрать из команды</span>
              </button>
            )}
          {onRepeat && (
            <button
              type="button"
              className={itemClass}
              aria-label={`Переделать ${file.name}`}
              disabled={busy || repeatDisabled}
              onClick={() => {
                closeMenu();
                onRepeat();
              }}
            >
              <span className="menu-label">Переделать</span>
            </button>
          )}
          {!folder && safeMediaUrl(current.path) && (
            <>
              {(['link', 'file'] as const).map((mode) => (
                <FileShareButton
                  key={`${current.id}:${current.path}:${mode}`}
                  file={current}
                  mode={mode}
                  onNotice={notify}
                  onShared={closeMenu}
                />
              ))}
            </>
          )}

          {((saved && current.type === 'IMAGE') || textFile.data !== undefined) && (
            <details className="file-menu-group" name={groupName}>
              <summary className={itemClass}>
                <span className="menu-label">Использовать в…</span> <ChevronDown size={16} />
              </summary>
              <div className="file-menu-group-items">
                {saved && current.type === 'IMAGE' && (
                  <button type="button" className={itemClass} onClick={() => useFile('/image', onUse)}>
                    <span className="menu-label">Как референс</span>
                  </button>
                )}
                {saved && current.type === 'IMAGE' && (
                  <>
                    <button type="button" className={itemClass} onClick={() => useFile('/video', onAnimate)}>
                      <span className="menu-label">Анимировать</span>
                    </button>
                  </>
                )}
                {textFile.data !== undefined && (
                  <>
                    <button
                      type="button"
                      className={itemClass}
                      onClick={async () => {
                        closeMenu();
                        try {
                          await navigator.clipboard.writeText(textFile.data!);
                          onNotice?.('');
                          showNotification('Текст скопирован.');
                        } catch {
                          notify('Не удалось скопировать текст.');
                        }
                      }}
                    >
                      <span className="menu-label">Копировать текст</span>
                    </button>
                    <button
                      type="button"
                      className={itemClass}
                      onClick={() => {
                        closeMenu();
                        onNavigate?.();
                        navigate('/audio', { state: { prompt: textFile.data, userId: user?.id } });
                      }}
                    >
                      <span className="menu-label">Озвучить текст</span>
                    </button>
                    <button
                      type="button"
                      className={itemClass}
                      onClick={() => {
                        closeMenu();
                        onNavigate?.();
                        navigate('/prompt', { state: { prompt: textFile.data, userId: user?.id } });
                      }}
                    >
                      <span className="menu-label">В описание задачи</span>
                    </button>
                  </>
                )}
              </div>
            </details>
          )}
          {(manageable || current.origin?.generation || (!folder && safeMediaUrl(current.path))) && (
            <details className="file-menu-group" name={groupName}>
              <summary className={itemClass}>
                <span className="menu-label">Дополнительно</span> <ChevronDown size={16} />
              </summary>
              <div className="file-menu-group-items">
                {!folder && safeMediaUrl(current.path) && (
                  <a
                    className={itemClass}
                    href={safeMediaUrl(current.path)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={closeMenu}
                  >
                    <span className="menu-label">Открыть оригинал</span> <ExternalLink size={16} />
                  </a>
                )}
                {manageable && (
                  <button
                    type="button"
                    className={itemClass}
                    disabled={busy}
                    onClick={() => {
                      closeMenu();
                      void edit();
                    }}
                  >
                    <span className="menu-label">Название и теги</span>
                  </button>
                )}
                {manageable && !folder && (
                  <button
                    type="button"
                    className={itemClass}
                    disabled={busy}
                    onClick={() => {
                      closeMenu();
                      setError('');
                      setAction('move');
                    }}
                  >
                    <span className="menu-label">Переместить</span>
                  </button>
                )}
                {current.origin?.generation && (
                  <button
                    type="button"
                    className={itemClass}
                    onClick={() => {
                      closeMenu();
                      setGenerationOpen(true);
                    }}
                  >
                    <span className="menu-label">Параметры генерации</span>
                  </button>
                )}
              </div>
            </details>
          )}
          {manageable && (
            <button
              type="button"
              className={`${itemClass} file-menu-delete danger`}
              disabled={busy}
              onClick={remove}
            >
              <span className="menu-label">Удалить</span>
            </button>
          )}
          {detail.isError && <p role="alert">Не удалось загрузить сведения о файле.</p>}
        </div>
      </details>
      {generationOpen &&
        createPortal(
          <Modal title="Параметры генерации" onClose={() => setGenerationOpen(false)}>
            <GenerationDetails
              file={current as IGnosisFile}
              onClose={() => setGenerationOpen(false)}
              onOpen={(value) => {
                setGenerationOpen(false);
                if (onOpenFile) onOpenFile(value);
                else setSource(value);
              }}
            />
          </Modal>,
          document.body,
        )}
      {source &&
        createPortal(<MediaPreview file={source} onClose={() => setSource(undefined)} />, document.body)}
      {error && !action && <p role="alert">{error}</p>}
      {action === 'move' && (
        <FolderPicker
          title="Переместить файл"
          confirmLabel={working ? 'Перемещение…' : 'Переместить сюда'}
          disabled={busy}
          error={error}
          onSelect={save}
          onClose={() => setAction(undefined)}
        />
      )}
      {action &&
        action !== 'move' &&
        createPortal(
          <Modal
            title={action === 'edit' ? 'Название и теги' : 'Удалить файл'}
            onClose={() => {
              if (!busy) setAction(undefined);
            }}
          >
            <form
              className="file-form"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              {action === 'edit' && (
                <>
                  <label>
                    Название
                    <input
                      ref={(input) => {
                        if (input) input.autofocus = true;
                      }}
                      required
                      minLength={3}
                      maxLength={124}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <label>
                    Теги через запятую
                    <input value={tags} onChange={(event) => setTags(event.target.value)} disabled={busy} />
                  </label>
                </>
              )}
              {action === 'delete' && (
                <p>
                  {folder
                    ? 'Папка и всё её содержимое будут удалены без возможности восстановления.'
                    : file.type === 'LINK'
                      ? 'Будет удалена только ссылка. Оригинал останется.'
                      : current.groupId != null
                        ? 'Файл будет удалён у вас и у всех участников команды.'
                        : 'Файл и его превью будут удалены без возможности восстановления. Он станет недоступен в задачах, где использовался.'}{' '}
                  «{file.name}»
                </p>
              )}
              {error && <p role="alert">{error}</p>}
              <ModalFooter className="file-form-buttons">
                <button type="button" className="button" disabled={busy} onClick={() => setAction(undefined)}>
                  Отмена
                </button>
                <button
                  type="submit"
                  className="button primary"
                  aria-busy={working}
                  disabled={busy || (action === 'edit' && name.trim().length < 3)}
                >
                  {busy
                    ? action === 'delete'
                      ? 'Удаление…'
                      : 'Сохраняем…'
                    : action === 'delete'
                      ? 'Удалить'
                      : 'Сохранить'}
                </button>
              </ModalFooter>
            </form>
          </Modal>,
          document.body,
        )}
    </>
  );
}
