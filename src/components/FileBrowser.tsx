import { formatNumber } from '../lib/formatNumber';
import { SectionHeading } from './SectionHeading';
import { showNotification } from './Notification';
import { SelectControl } from './SelectControl';
import { LoadingIndicator } from './LoadingIndicator';
import { TypeFilter } from './TypeFilter';
import { LibrarySearch } from './LibrarySearch';
import { Masonry } from './Masonry';
import { HistoryCardBody } from './HistoryCardBody';
import { previewCardStyle } from './previewCardStyle';
import { scheduleRefresh } from '../features/realtime/queryRefresh';
import { AssetCardSkeleton, SkeletonCards } from './Skeleton';
import type { CSSProperties, ReactElement } from 'react';
import './file-browser.css';
import { FileCard } from './FileCard';
import { FileActions } from './FileActions';
import { UploadButtonContent } from './UploadButtonContent';
import type { IUploadProgress } from '../lib/api';
import { FileTagFilter } from './FileTagFilter';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Folder,
  FolderUp,
  RotateCcw,
  X,
  Upload,
  ArrowLeft,
  CircleAlert,
  House,
  LayoutGrid,
  Image as ImageIcon,
  Video,
  FileText,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { api, getSession, MAX_UPLOAD_BYTES } from '../lib/api';
import { validatePhotoUpload } from '../lib/image-upload';
import { directoryPath, folderTrail, mediaType, resolveFile } from '../lib/files';
import type { IGnosisFile } from '../lib/types';
import { useAuth } from '../features/auth/AuthProvider';
import { Modal, ModalFooter } from './Modal';
const libraryGap = 10;

function fileCountLabel(count: number): string {
  switch (new Intl.PluralRules('ru').select(count)) {
    case 'one':
      return 'файл';
    case 'few':
      return 'файла';
    default:
      return 'файлов';
  }
}
const FILE_TAG_FILTER_ENABLED = false;

interface IFileBrowserProps {
  layout?: 'page' | 'picker';
  allowBatchRemove?: boolean;
  onOpen?: (file: IGnosisFile, files: IGnosisFile[]) => void;
  onUploaded?: (files: IGnosisFile[]) => void;
  selected?: number[];
  marked?: Array<number>;
  multiple?: boolean;
  acceptedTypes?: string[];
  folderPicker?: boolean;
  onTrailChange?: (trail: IGnosisFile[]) => void;
  initialTrail?: IGnosisFile[];
  movedFile?: Pick<IGnosisFile, 'id' | 'name'>;
}
export function FileBrowser({
  allowBatchRemove = false,
  onOpen,
  onUploaded,
  selected = [],
  marked = [],
  multiple = false,
  acceptedTypes,
  folderPicker = false,
  layout,
  onTrailChange,
  initialTrail = [],
  movedFile,
}: IFileBrowserProps): ReactElement {
  const { user, groups } = useAuth();
  const cache = useQueryClient();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const closeMenus = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      const menus = document.querySelectorAll<HTMLDetailsElement>('.file-actions[open]');
      if (event instanceof KeyboardEvent && menus.length) event.preventDefault();
      menus.forEach((menu) => {
        if (event instanceof KeyboardEvent || !menu.contains(event.target as Node)) menu.open = false;
      });
    };
    document.addEventListener('click', closeMenus);
    document.addEventListener('keydown', closeMenus);
    return () => {
      document.removeEventListener('click', closeMenus);
      document.removeEventListener('keydown', closeMenus);
    };
  }, []);
  const [trail, setTrail] = useState<IGnosisFile[]>(initialTrail);
  const directory = trail.length ? directoryPath(trail[trail.length - 1]) : null;
  const [library, setLibrary] = useState('all');
  const [page, setPage] = useState(0);
  const [type, setType] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMatch, setTagMatch] = useState<'all' | 'any'>('all');
  const setTagFilter = (tags: string[]): void => {
    setSelectedTags(tags);
    setPage(0);
  };
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [action, setAction] = useState<{ kind: 'create' }>();
  const [selecting, setSelecting] = useState(false);
  const [batch, setBatch] = useState<Array<IGnosisFile>>([]);
  const [confirmBatch, setConfirmBatch] = useState(false);
  const batchLock = useRef(false);
  const batchFiles = batch.filter((file) => file.userId === user?.id);
  const selectionMode = multiple || selecting;
  const markedIds = selecting ? batchFiles.map((file) => file.id) : marked;
  function toggleBatch(file: IGnosisFile): void {
    if (busy || batchLock.current || file.type === 'DIRECTORY' || file.userId !== user?.id) return;
    setError('');
    if (batchFiles.some((item) => item.id === file.id))
      setBatch(batchFiles.filter((item) => item.id !== file.id));
    else if (batchFiles.length >= 100) setError('За один раз можно удалить до 100 файлов.');
    else setBatch([...batchFiles, file]);
  }
  async function removeBatch(): Promise<void> {
    const sid = getSession();
    if (!sid || busy || batchLock.current || !batchFiles.length) return;
    const requested = batchFiles;
    batchLock.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await api.removeFiles(
        requested.map((file) => file.id),
        sid,
      );
      if (!alive.current || getSession() !== sid) return;
      const results = new Map(response.items.map((item) => [item.id, item]));
      const deleted = requested.filter((file) => results.get(file.id)?.status === 'DELETED');
      const failed = requested.filter((file) => results.get(file.id)?.status !== 'DELETED');
      setBatch(failed);
      setConfirmBatch(false);
      if (!failed.length) setSelecting(false);
      showNotification(`Удалено: ${formatNumber(deleted.length)} из ${formatNumber(requested.length)}`);
      if (failed.length)
        setError(
          failed
            .map((file) => `${file.name}: ${results.get(file.id)?.message || 'Удаление не подтверждено.'}`)
            .join('\n'),
        );
      if (user)
        scheduleRefresh(cache, user.id, sid, [
          'files',
          'file-preview',
          'messages',
          'conversation',
          'conversations',
        ]);
    } catch (error) {
      if (alive.current && getSession() === sid)
        setError(
          `${error instanceof Error ? error.message : 'Не удалось удалить файлы.'} Обновите библиотеку перед повторной попыткой: часть файлов могла быть удалена.`,
        );
    } finally {
      batchLock.current = false;
      if (alive.current && getSession() === sid) setBusy(false);
    }
  }
  const [name, setName] = useState('');
  const upload = useRef<HTMLInputElement>(null);
  const [uploadProgress, setUploadProgress] = useState<IUploadProgress>();
  const [uploadBatch, setUploadBatch] = useState<{ index: number; total: number }>();
  const uploadLock = useRef(false);
  const [failedUploads, setFailedUploads] = useState<
    Array<{
      file: File;
      directory: string | null;
      sid: string;
      message: string;
    }>
  >([]);
  const visibleFailures = failedUploads.filter(
    (item) => item.sid === getSession() && item.directory === directory,
  );
  async function uploadFiles(selectedFiles: File[]): Promise<void> {
    const sid = getSession();
    if (!selectedFiles.length || !sid || busy || uploadLock.current) return;
    uploadLock.current = true;
    setBusy(true);
    setError('');
    const uploaded: IGnosisFile[] = [];

    try {
      for (const [index, file] of selectedFiles.entries()) {
        if (!alive.current || getSession() !== sid) break;
        setUploadBatch({ index: index + 1, total: selectedFiles.length });
        setUploadProgress(undefined);
        try {
          if (file.size <= MAX_UPLOAD_BYTES) await validatePhotoUpload(file);
          if (!alive.current || getSession() !== sid) break;
          const saved = await api.upload(file, sid, { directory }, (progress) => {
            if (alive.current && getSession() === sid) setUploadProgress(progress);
          });
          if (alive.current && getSession() === sid)
            setFailedUploads((current) =>
              current.filter(
                (item) => item.file !== file || item.directory !== directory || item.sid !== sid,
              ),
            );
          uploaded.push(saved);
        } catch (e) {
          if (!alive.current || getSession() !== sid) break;
          const message = e instanceof Error ? e.message : 'Не удалось загрузить файл. Попробуйте ещё раз.';
          setFailedUploads((current) => [
            ...current.filter(
              (item) => item.file !== file || item.directory !== directory || item.sid !== sid,
            ),
            { file, directory, sid, message },
          ]);
        }
      }
      if (alive.current && getSession() === sid) {
        refresh();
        if (uploaded.length) onUploaded?.(uploaded);
        showNotification(
          selectedFiles.length === 1 && uploaded.length === 1
            ? 'Файл загружен'
            : `Загружено: ${formatNumber(uploaded.length)} из ${formatNumber(selectedFiles.length)}`,
        );
      }
    } finally {
      uploadLock.current = false;
      if (alive.current && getSession() === sid) {
        setBusy(false);
        setUploadProgress(undefined);
        setUploadBatch(undefined);
      }
    }
  }
  const files = useQuery({
    queryKey: [
      'files',
      user?.id,
      'browser',
      library,
      directory,
      query,
      page,
      folderPicker,
      type,
      selectedTags,
      tagMatch,
    ],
    queryFn: ({ signal }) =>
      api.browseFiles(
        page,
        directory,
        query,
        type,
        selectedTags,
        tagMatch,
        signal,
        24,
        folderPicker
          ? undefined
          : {
              groupId: Number(library) || undefined,
              userId: library === 'mine' ? user?.id : undefined,
            },
      ),
    enabled: !!user,
  });
  useEffect(() => {
    onTrailChange?.(trail);
  }, [trail, onTrailChange]);
  useEffect(() => {
    if (search.trim() === query) return;
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, query]);
  useEffect(() => {
    if (files.data && page > 0 && page >= files.data.pages) setPage(Math.max(0, files.data.pages - 1));
  }, [files.data, page]);
  const refresh = (): void => {
    const sid = getSession();
    if (user && sid) scheduleRefresh(cache, user.id, sid, ['files']);
  };
  async function run(work: () => Promise<unknown>, message = ''): Promise<void> {
    const sid = getSession();
    if (busy || !sid) return;
    setBusy(true);
    setError('');
    try {
      await work();
      if (!alive.current || getSession() !== sid) return;
      setAction(undefined);
      showNotification(message);
    } catch (e) {
      if (alive.current && getSession() === sid)
        setError(e instanceof Error ? e.message : 'Не удалось выполнить действие.');
    } finally {
      if (alive.current && getSession() === sid) setBusy(false);
    }
  }
  function navigate(items: IGnosisFile[]): void {
    setTrail(items);
    setSelectedTags([]);
    setType('');
    setSearch('');
    setQuery('');
    setPage(0);
  }
  async function open(file: IGnosisFile): Promise<void> {
    const sid = getSession();
    if (!sid || busy) return;
    if (file.type === 'DIRECTORY') {
      if (query || selectedTags.length)
        await run(async () => {
          const folders = await folderTrail(file);
          if (alive.current && getSession() === sid) navigate(folders);
        });
      else navigate([...trail, file]);
      return;
    }
    if (selecting) {
      toggleBatch(file);
      return;
    }
    await run(async () => {
      const original = await resolveFile(file, sid);
      if (acceptedTypes && !acceptedTypes.includes(original.type))
        throw new Error('Этот тип файла не подходит для выбранной задачи.');
      if (selected.includes(original.id)) throw new Error('Этот файл уже добавлен.');
      if (!alive.current || getSession() !== sid) return;
      onOpen?.(original, [
        original,
        ...(files.data?.items || []).filter(
          (item) => item.type !== 'DIRECTORY' && item.type !== 'LINK' && item.id !== original.id,
        ),
      ]);
    });
  }
  const sectionTitle = trail.at(-1)?.name;
  const parentCard = !!trail.length && !query && !selectedTags.length && (
    <article className="file-entry file-parent" key="parent">
      <button
        type="button"
        className="library-card"
        aria-label="На уровень выше"
        disabled={busy}
        onClick={() => navigate(trail.slice(0, -1))}
      >
        <div className="library-media">
          <div className="file-folder-icon">
            <FolderUp size={44} />
          </div>
        </div>
        {layout ? (
          <HistoryCardBody title="Наверх" metadata="Папка" date={trail.at(-2)?.name || 'Библиотека'} />
        ) : (
          <div>
            <b>Наверх</b>
            <span>Папка</span>
            <span className="file-generation-summary">{trail.at(-2)?.name || 'Библиотека'}</span>
          </div>
        )}
      </button>
    </article>
  );
  const fileCards =
    files.data?.items.map((file) => {
      const folder = file.type === 'DIRECTORY';
      const incompatible = !folder && !!acceptedTypes && !acceptedTypes.includes(mediaType(file));
      const already = selected.includes(file.linkTo ?? file.id);
      const checked = markedIds.includes(selecting ? file.id : (file.linkTo ?? file.id));
      return (
        <article
          style={previewCardStyle(file.preview)}
          className={`file-entry${incompatible ? ' is-incompatible' : ''}`}
          key={file.id}
        >
          <FileCard
            compact={!!layout}
            file={file}
            onOpen={() => void open(file)}
            disabled={busy}
            incompatible={incompatible}
            already={already}
            checked={checked}
            selectionMode={selectionMode}
          />
          {incompatible && (
            <button
              type="button"
              className="file-incompatible"
              aria-label="Почему файл не подходит"
              title="Не подходит для этой задачи"
            >
              <CircleAlert size={18} aria-hidden="true" />
            </button>
          )}
          {!folderPicker && FILE_TAG_FILTER_ENABLED && !!file.tags?.length && (
            <div className="file-tag-chips" aria-label={`Теги файла ${file.name}`}>
              {file.tags.map((tag) => (
                <button
                  type="button"
                  className="chip"
                  key={tag}
                  disabled={!FILE_TAG_FILTER_ENABLED}
                  onClick={() => setTagFilter([tag.trim().toLocaleLowerCase('ru')])}
                  aria-label={`Файлы с тегом ${tag}`}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
          {!folderPicker && (file.userId === user?.id || file.groupId != null) && (
            <FileActions file={file} disabled={busy} />
          )}
        </article>
      );
    }) ?? [];
  const cards = parentCard ? [parentCard, ...fileCards] : fileCards;

  return (
    <section
      className={folderPicker || layout === 'picker' ? 'file-browser panel-scroll' : 'file-browser'}
      style={layout ? ({ '--library-card-gap': `${libraryGap}px` } as CSSProperties) : undefined}
      aria-label={folderPicker ? 'Выбор папки' : 'Файлы'}
    >
      <nav className="file-breadcrumbs" aria-label="Путь к папке">
        {!!trail.length && (
          <button
            type="button"
            className="icon-button file-back"
            aria-label="Назад в родительскую папку"
            disabled={busy}
            onClick={() => navigate(trail.slice(0, -1))}
          >
            <ArrowLeft size={18} />
          </button>
        )}
        {(!!trail.length || !!query || !!selectedTags.length) && (
          <button
            type="button"
            className="icon-button file-back"
            aria-label="Корень библиотеки"
            disabled={busy}
            onClick={() => navigate([])}
          >
            <House size={18} />
          </button>
        )}
        {!query &&
          !selectedTags.length &&
          trail.map((folder, index) => (
            <span key={folder.id}>
              {' '}
              /{' '}
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => navigate(trail.slice(0, index + 1))}
              >
                {folder.name}
              </button>
            </span>
          ))}
        {(query || !!selectedTags.length) && <span> / Результаты поиска во всех папках</span>}
      </nav>
      {folderPicker && files.isPending && user && (
        <LoadingIndicator centered label="Загружаем содержимое папки" />
      )}
      {movedFile &&
        trail === initialTrail &&
        !query &&
        !type &&
        !selectedTags.length &&
        files.data &&
        files.data.pages > 1 &&
        !files.data.items.some((item) => item.id === movedFile.id) && (
          <button
            type="button"
            className="text-button"
            onClick={() =>
              void run(async () => {
                const sid = getSession();
                if (!sid) return;
                const file = await api.file(movedFile.id, sid);
                if (!alive.current || getSession() !== sid) return;
                if (file.userId !== user?.id || (file.directory ?? null) !== directory)
                  throw new Error('Файл больше не находится в этой папке.');
                const original = await resolveFile(file, sid);
                if (alive.current && getSession() === sid) onOpen?.(original, [original]);
              })
            }
          >
            Открыть перемещённый файл «{movedFile.name}»
          </button>
        )}
      {!folderPicker && (
        <div className="file-controls">
          <div className="file-toolbar">
            {allowBatchRemove && (
              <button
                type="button"
                className="button"
                disabled={busy}
                aria-pressed={selecting}
                onClick={() => {
                  setSelecting(!selecting);
                  setBatch([]);
                  setError('');
                }}
              >
                {selecting ? 'Отменить выбор' : 'Выбрать для удаления'}
              </button>
            )}
            <LibrarySearch
              aria-label="Поиск по всем файлам"
              placeholder="Поиск по всем файлам"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              className="button"
              disabled={busy || !!query || !!selectedTags.length}
              aria-label="Новая папка"
              onClick={() => {
                setName('');
                setAction({ kind: 'create' });
                setError('');
              }}
            >
              <Folder size={16} />
              <span className="file-action-label">Новая папка</span>
            </button>
            <button
              type="button"
              className="button"
              disabled={busy || !!query || !!selectedTags.length}
              aria-label="Загрузить файл"
              aria-busy={!!uploadBatch}
              onClick={() => upload.current?.click()}
            >
              <UploadButtonContent busy={!!uploadBatch} progress={uploadProgress}>
                <Upload size={16} />
                <span className="file-action-label">Загрузить файл</span>
              </UploadButtonContent>
              {uploadBatch && uploadBatch.total > 1 && (
                <span className="file-upload-count">
                  {formatNumber(uploadBatch.index)}/{formatNumber(uploadBatch.total)}
                </span>
              )}
            </button>
            <input
              hidden
              ref={upload}
              type="file"
              multiple
              onChange={(e) => {
                const selectedFiles = Array.from(e.target.files || []);
                e.target.value = '';
                void uploadFiles(selectedFiles);
              }}
            />
          </div>
          <div className="file-filters">
            {!folderPicker && Array.isArray(groups.data) && groups.data.length > 0 && (
              <SelectControl
                aria-label="Библиотека"
                value={library}
                onChange={(event) => {
                  setLibrary(event.target.value);
                  setTrail([]);
                  setPage(0);
                }}
              >
                <option value="all">Все файлы</option>
                <option value="mine">Мои файлы</option>
                {groups.data.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </SelectControl>
            )}
            <TypeFilter
              label="Тип файлов"
              value={type}
              options={[
                ['', 'Все', LayoutGrid],
                ['IMAGE', 'Изображения', ImageIcon],
                ['VIDEO', 'Видео', Video],
                ['DOCUMENT', 'Документы', FileText],
              ]}
              onChange={(value) => {
                setType(value);
                setPage(0);
              }}
            />
            {FILE_TAG_FILTER_ENABLED && (
              <FileTagFilter
                tags={selectedTags}
                match={tagMatch}
                onChange={setTagFilter}
                onMatch={(value) => {
                  setTagMatch(value);
                  setPage(0);
                }}
              />
            )}
          </div>
        </div>
      )}
      {!action && error && <p role="alert">{error}</p>}
      {!!visibleFailures.length && (
        <div className="file-upload-failures" role="alert">
          {visibleFailures.map((item) => (
            <div key={failedUploads.indexOf(item)}>
              <CircleAlert size={18} className="file-upload-warning" aria-hidden="true" />
              <div className="file-upload-details">
                <strong>{item.file.name}</strong>
                <span>{item.message}</span>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Повторить"
                aria-description={item.file.name}
                title="Повторить загрузку"
                disabled={busy}
                onClick={() => void uploadFiles([item.file])}
              >
                <RotateCcw size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Удалить из списка ошибок: ${item.file.name}`}
                title="Удалить из списка ошибок"
                disabled={busy}
                onClick={() => {
                  setFailedUploads((current) => current.filter((failure) => failure !== item));
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
      {files.error && (
        <p role="alert">
          {files.error.message}{' '}
          <button type="button" className="text-button" onClick={() => void files.refetch()}>
            Повторить
          </button>
        </p>
      )}
      {layout && sectionTitle && (
        <header className="library-section-heading">
          <SectionHeading>{sectionTitle}</SectionHeading>
          {!!files.data?.total && (
            <span>
              {formatNumber(files.data.total)} {fileCountLabel(files.data.total)}
            </span>
          )}
        </header>
      )}
      {user && !folderPicker && files.isPending && !layout && (
        <SkeletonCards
          label="Загружаем файлы…"
          className={layout ? 'library-grid asset-feed' : 'library-grid'}
          assets={!!layout}
        />
      )}
      <div
        role={layout && user && files.isPending ? 'status' : undefined}
        aria-label={layout && user && files.isPending ? 'Загружаем файлы…' : undefined}
        className={
          folderPicker
            ? 'file-folder-list'
            : layout
              ? 'library-grid asset-feed library-masonry'
              : 'library-grid'
        }
      >
        {layout && !folderPicker && (cards.length > 0 || (user && files.isPending)) ? (
          <Masonry gap={libraryGap} ordered>
            {files.isPending
              ? Array.from({ length: 8 }, (_, index) => <AssetCardSkeleton key={index} />)
              : cards}
          </Masonry>
        ) : (
          cards
        )}
      </div>
      {selecting && (
        <div className="file-batch-bar">
          <span role="status">Выбрано: {formatNumber(batchFiles.length)} из 100</span>
          <button
            type="button"
            className="button"
            disabled={busy || !batchFiles.length}
            onClick={() => {
              setError('');
              setConfirmBatch(true);
            }}
          >
            Удалить выбранные ({formatNumber(batchFiles.length)})
          </button>
        </div>
      )}
      {confirmBatch && (
        <Modal
          title="Удалить выбранные файлы"
          closeDisabled={busy}
          onClose={() => {
            if (!batchLock.current) setConfirmBatch(false);
          }}
        >
          <p>
            Будет удалено файлов: {formatNumber(batchFiles.length)}. Файлы и их превью станут недоступны в
            задачах, где использовались. Это действие нельзя отменить. Для ссылок удаляется только ссылка,
            оригинал остаётся.
          </p>
          <ul>
            {batchFiles.map((file) => (
              <li key={file.id}>{file.name}</li>
            ))}
          </ul>
          {error && <p role="alert">{error}</p>}
          <ModalFooter className="file-form-buttons">
            <button type="button" className="button" disabled={busy} onClick={() => setConfirmBatch(false)}>
              Отмена
            </button>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              aria-busy={busy}
              onClick={() => void removeBatch()}
            >
              Удалить безвозвратно
            </button>
          </ModalFooter>
        </Modal>
      )}
      {files.data && !files.data.items.length && (
        <p className="empty-state">
          {query || selectedTags.length
            ? 'По вашему запросу ничего не найдено.'
            : folderPicker
              ? 'Папка пуста. Можно выбрать текущую.'
              : type === 'DOCUMENT'
                ? 'Документов пока нет. Загрузите первый файл.'
                : type === 'VIDEO'
                  ? 'Видео пока нет.'
                  : type === 'IMAGE'
                    ? 'Изображений пока нет.'
                    : 'В этой папке пока пусто. Загрузите файлы или создайте папку, чтобы держать материалы под рукой.'}
        </p>
      )}
      {files.data && files.data.pages > 1 && (
        <div className="pagination">
          <button
            type="button"
            className="button"
            aria-label="Предыдущая страница"
            disabled={!page || busy}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <span>
            {formatNumber(page + 1)} / {formatNumber(files.data.pages)}
          </span>
          <button
            type="button"
            className="button"
            aria-label="Следующая страница"
            disabled={page + 1 >= files.data.pages || busy}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      )}
      {action && (
        <Modal
          title="Новая папка"
          className="folder-create-dialog"
          closeDisabled={busy}
          onClose={() => setAction(undefined)}
        >
          <form
            className="file-form"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await api.createDirectory(name.trim(), directory);
                await refresh();
              }, 'Папка создана');
            }}
          >
            <label>
              Название
              <input
                ref={(input) => {
                  if (input) input.autofocus = true;
                }}
                required
                minLength={3}
                placeholder="Например, Референсы"
                maxLength={124}
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={busy}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <ModalFooter className="file-form-buttons">
              <button type="button" className="button" disabled={busy} onClick={() => setAction(undefined)}>
                Отмена
              </button>
              <button
                type="submit"
                className="button primary"
                aria-busy={busy}
                disabled={busy || name.trim().length < 3}
              >
                Создать
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}
    </section>
  );
}
