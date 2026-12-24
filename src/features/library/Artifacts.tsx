import { CardPreview } from '../../components/CardPreview';
import { HistoryCardBody } from '../../components/HistoryCardBody';
import { LoadError } from '../../components/LoadError';
import { formatNumber } from '../../lib/formatNumber';
import { Masonry } from '../../components/Masonry';
import { groupBy } from 'lodash';
import { LibrarySearch } from '../../components/LibrarySearch';
import { previewCardStyle } from '../../components/previewCardStyle';
import { AssetCardSkeleton, Skeleton } from '../../components/Skeleton';
import { downloadFile } from '../../lib/files';
import { Fragment, useEffect, useRef, useState, type ReactElement } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, LayoutGrid, List, MessageCircle, ShieldAlert } from 'lucide-react';
import { api, getSession } from '../../lib/api';
import type {
  ArtifactType,
  IFileArtifact,
  IConversationArtifact,
  IGnosisFile,
  IModerationArtifact,
} from '../../lib/types';
import { useAuth } from '../auth/AuthProvider';
import { FileActions } from '../../components/FileActions';
import { FileCard } from '../../components/FileCard';
import { Modal, ModalFooter } from '../../components/Modal';
import { historyResult } from '../studio/historyResult';
import { ConversationActions } from '../studio/ConversationActions';
import { ConversationCard, historyDate, historyDay } from '../studio/ConversationCard';
import { MediaPreview } from '../../components/MediaPreview';
import '../../components/file-browser.css';
import '../studio/history.css';
import './artifacts.css';

const loadingCards = Array.from({ length: 8 }, (_, index) => <AssetCardSkeleton history key={index} />);

function ModerationCard({ item }: { item: IModerationArtifact }): ReactElement {
  const title =
    item.reason === 'CONTENT_SIMILARITY'
      ? 'Совпадение с существующим контентом'
      : item.reason === 'ADULT_CONTENT_RESTRICTED'
        ? 'Ограничение контента для взрослых'
        : 'Отклонено модерацией';
  return (
    <article className="generation-card history-card moderation-card">
      <header className="artifact-preview-header">
        <div className="history-visual">
          <CardPreview className="history-cover">
            <div className="file-placeholder file-placeholder-document">
              <div className="file-placeholder-icon">
                <ShieldAlert aria-hidden="true" strokeWidth={1.35} />
              </div>
              <span className="file-placeholder-label">
                {item.workspace === 'VIDEO' ? 'Видео' : 'Изображение'}
              </span>
            </div>
          </CardPreview>
        </div>
      </header>
      <HistoryCardBody
        title={title}
        metadata="Без списания"
        date={<time dateTime={item.createdDate}>{historyDate(item.createdDate)}</time>}
      />
    </article>
  );
}

export function Artifacts(): ReactElement {
  const { user, session } = useAuth();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [editing, setEditing] = useState<IConversationArtifact>();
  const [name, setName] = useState('');
  const [acting, setActing] = useState<number>();
  const actionLock = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const close = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) return;
      document.querySelectorAll<HTMLDetailsElement>('.artifacts-page details[open]').forEach((menu) => {
        if (!menu.contains(event.target as Node)) menu.open = false;
      });
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  async function act(
    conversation: IConversationArtifact,
    action: 'rename' | 'archive' | 'download',
  ): Promise<void> {
    const sid = getSession();
    if (!sid || actionLock.current) return;
    actionLock.current = true;
    setActing(conversation.id);
    setError('');
    const current = (): boolean => alive.current && getSession() === sid;
    try {
      if (action === 'archive')
        await api.patchConversation(conversation.id, { isArchived: !conversation.isArchived }, sid);
      else {
        const full = await api.conversation(conversation.id, undefined, sid);
        if (!current()) return;
        if (action === 'rename') await api.editConversation(full, { name: name.trim() }, sid);
        else {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 30000);
          try {
            const file = await historyResult(full, sid, controller.signal);
            if (!current()) return;
            await downloadFile(file, sid);
          } finally {
            clearTimeout(timer);
          }
        }
      }
      if (!current()) return;
      setEditing(undefined);
      if (action !== 'download')
        await Promise.all(
          ['artifacts', 'conversation', 'conversations'].map((key) =>
            cache.invalidateQueries({ queryKey: [key] }),
          ),
        );
    } catch (error) {
      if (current()) setError(error instanceof Error ? error.message : 'Не удалось выполнить действие.');
    } finally {
      actionLock.current = false;
      if (current()) setActing(undefined);
    }
  }
  const [view, setView] = useState<'grid' | 'list' | 'chat'>('grid');
  const type: ArtifactType | undefined = view === 'chat' ? 'CONVERSATION' : undefined;
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState<IGnosisFile>();
  const [opening, setOpening] = useState<number>();
  const [error, setError] = useState('');
  const openRequest = useRef(0);
  useEffect(() => {
    setPage(0);
    setPreview(undefined);
    setEditing(undefined);
    setActing(undefined);
    setOpening(undefined);
    setError('');
    return () => {
      openRequest.current++;
    };
  }, [session]);
  useEffect(() => {
    if (search.trim() === query) return;
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, query]);
  const list = useQuery({
    queryKey: ['artifacts', user?.id, type, query, page],
    enabled: !!user && !!session,
    queryFn: ({ signal }) =>
      api.artifacts(
        { pageIndex: page, pageSize: 24, search: query, conditions: type ? { type } : undefined },
        signal,
      ),
  });
  useEffect(() => {
    if (list.data && page > 0 && page >= list.data.pages) setPage(Math.max(0, list.data.pages - 1));
  }, [list.data, page]);
  async function openFile(file: IFileArtifact): Promise<void> {
    if (!session) return;
    const sid = session;
    const request = ++openRequest.current;
    setOpening(file.id);
    setError('');
    try {
      const value = await api.file(file.id, sid);
      if (request === openRequest.current && getSession() === sid) {
        cache.setQueryData(['file-preview', value.userId, value.id], value);
        setPreview(value);
      }
    } catch (error) {
      if (request === openRequest.current && getSession() === sid)
        setError(error instanceof Error ? error.message : 'Не удалось открыть файл.');
    } finally {
      if (request === openRequest.current && getSession() === sid) setOpening(undefined);
    }
  }
  return (
    <div className="page-content page-enter work-history library-page artifacts-page">
      <h1 className="sr-only">История</h1>
      {user && (
        <>
          <div className="library-toolbar">
            <div className="file-toolbar">
              <LibrarySearch
                aria-label="Поиск по истории"
                placeholder="Поиск по названию и запросу"
                maxLength={512}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {search && (
                <button className="text-button" onClick={() => setSearch('')}>
                  Сбросить
                </button>
              )}
            </div>
            <div className="chips" aria-label="Тип записей истории">
              {(
                [
                  { value: 'grid', name: 'Сетка', icon: LayoutGrid },
                  { value: 'list', name: 'Список', icon: List },
                  { value: 'chat', name: 'Только беседы', icon: MessageCircle },
                ] as const
              ).map((item) => (
                <button
                  key={item.name}
                  className={`chip ${view === item.value ? 'active' : ''}`}
                  aria-label={item.name}
                  aria-pressed={view === item.value}
                  onClick={() => {
                    setView(item.value);
                    setPage(0);
                  }}
                >
                  <item.icon size={18} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
          {list.error && (
            <LoadError
              title="Не удалось загрузить историю"
              action="Обновить"
              onRetry={() => void list.refetch()}
            />
          )}
          {error && <p role="alert">{error}</p>}
          {list.data && !list.data.items.length && (
            <div className="empty-state">
              <h2>{query ? 'Ничего не найдено' : 'История пока пуста'}</h2>
            </div>
          )}
          <div
            className={'asset-feed history-list file-browser history-view-' + view}
            aria-label="История"
            aria-busy={list.isPending}
          >
            {user && list.isPending && (
              <>
                <div
                  className="history-day history-day-loading"
                  role="status"
                  aria-label="Загружаем историю…"
                >
                  <Skeleton />
                </div>
                {view === 'list' ? (
                  loadingCards
                ) : (
                  <Masonry gap={10} ordered>
                    {loadingCards}
                  </Masonry>
                )}
              </>
            )}
            {Object.entries(groupBy(list.data?.items ?? [], (item) => historyDay(item.activityDate))).map(
              ([day, items]) => {
                const cards = items.map((item) =>
                  item.type === 'FILE' ? (
                    <article
                      style={previewCardStyle(item.preview)}
                      className="file-entry"
                      key={`file:${item.id}`}
                      aria-busy={opening === item.id}
                    >
                      <FileCard
                        compact
                        source={item.workspace === 'CONTENT_STUDIO' ? 'Студия контента' : undefined}
                        file={{
                          ...item,
                          type: item.fileType,
                          origin: item.generation
                            ? { kind: 'GENERATION', generation: item.generation }
                            : undefined,
                        }}
                        disabled={opening === item.id}
                        onOpen={() => void openFile(item)}
                      />
                      <FileActions file={{ id: item.id, name: item.name, type: item.fileType }} />
                    </article>
                  ) : item.type === 'MODERATION' ? (
                    <ModerationCard key={`moderation:${item.id}`} item={item} />
                  ) : (
                    <ConversationCard
                      key={`conversation:${item.id}`}
                      sourceBelowTitle
                      conversation={{
                        ...item,
                        lastMessageDate: item.activityDate,
                        tags: item.workspace
                          ? [
                              item.workspace === 'CONTENT_STUDIO'
                                ? 'content-studio'
                                : item.workspace.toLowerCase(),
                            ]
                          : undefined,
                      }}
                      onOpen={() => navigate(`/open?conversation=${item.id}`)}
                    >
                      <ConversationActions
                        conversation={{
                          ...item,
                          tags: item.workspace === 'CONTENT_STUDIO' ? ['content-studio'] : undefined,
                        }}
                        busy={acting !== undefined}
                        onDownload={() => void act(item, 'download')}
                        onArchive={() => void act(item, 'archive')}
                        onRename={() => {
                          setEditing(item);
                          setName(item.name);
                          setError('');
                        }}
                      />
                    </ConversationCard>
                  ),
                );
                return (
                  <Fragment key={day}>
                    <h3 className="history-day">{day}</h3>
                    {view !== 'list' ? (
                      <Masonry gap={10} ordered>
                        {cards}
                      </Masonry>
                    ) : (
                      cards
                    )}
                  </Fragment>
                );
              },
            )}
          </div>
          {list.data && list.data.pages > 1 && (
            <div className="pagination">
              <button
                className="button"
                aria-label="Предыдущая страница"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={18} />
              </button>
              <span>
                {formatNumber(page + 1)} / {formatNumber(list.data.pages)}
              </span>
              <button
                className="button"
                aria-label="Следующая страница"
                disabled={page + 1 >= list.data.pages}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </>
      )}
      {editing && (
        <Modal
          title="Переименовать"
          onClose={() => {
            if (!actionLock.current) setEditing(undefined);
          }}
        >
          <form
            className="rename-form"
            onSubmit={(event) => {
              event.preventDefault();
              void act(editing, 'rename');
            }}
          >
            <input
              aria-label="Новое название"
              minLength={2}
              maxLength={64}
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            {error && <p role="alert">{error}</p>}
            <ModalFooter>
              <button className="button" disabled={acting !== undefined || name.trim().length < 2}>
                Сохранить
              </button>
              <button
                className="button"
                type="button"
                disabled={acting !== undefined}
                onClick={() => setEditing(undefined)}
              >
                Отмена
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}
      {user && preview && (
        <MediaPreview file={preview} files={[preview]} onClose={() => setPreview(undefined)} />
      )}
    </div>
  );
}
