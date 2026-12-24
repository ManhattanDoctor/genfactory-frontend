import { ListEmpty } from '../../components/ListEmpty';
import { MessageAction } from '../../components/MessageAction';
import { LoadError } from '../../components/LoadError';
import { SectionHeading } from '../../components/SectionHeading';
import { showNotification } from '../../components/Notification';
import {
  TemplateMediaFiles,
  useTemplateUploads,
  validTemplateFiles,
  type TemplateFile,
} from './TemplateMediaFiles';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { TemplateChip } from '../../components/TemplateChip';
import { useNavigate } from 'react-router-dom';
import { templateListPath } from '../../app/templateRoute';
import { useAuth } from '../auth/AuthProvider';
import { catalogQuery } from '../catalog/catalogQuery';
import { modelKey, modelTitle } from '../catalog/presentation';
import { modelRatios } from '../content-studio/controls';
import { templateLocale, templateVariableLabel } from '../content-studio/templateRecipe';
import { LibrarySearch } from '../../components/LibrarySearch';
import { TypeFilter } from '../../components/TypeFilter';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Copy,
  Film,
  LayoutGrid,
  Video,
  Image as ImageIcon,
  Plus,
  Presentation,
} from 'lucide-react';
import { Modal, ModalFooter } from '../../components/Modal';
import { SelectControl } from '../../components/SelectControl';
import { CardPreview } from '../../components/CardPreview';
import { PromptParts, PromptSource } from '../content-studio/PromptText';
import { PromptTemplate, type IPromptPart } from '../content-studio/PromptTemplate';
import {
  GenfactoryClient,
  type TemplateDetails,
  type TemplateItem,
  type TemplateStatus,
  type TemplateForm,
  type TemplateCreateContent,
} from './GenfactoryClient';
import { Masonry } from '../../components/Masonry';
import { FeedPreview } from '../content-studio/FeedPreview';
import { TemplateFavoriteButton, TemplateGalleryFilters } from '../content-studio/TemplateGalleryFilters';
import { savedTemplateId, templateTagKey, templateTags } from '../content-studio/templateCatalog';
import { usePublishedTemplates } from '../content-studio/publishedTemplates';
import { toggleItem, usePreferences } from '../workspace/preferences';
import '../../components/file-browser.css';
import './admin.css';

function templateTagLabel(input: string): string {
  return input
    .trim()
    .normalize('NFC')
    .replace(/^./u, (first) => first.toUpperCase());
}

const statuses = { ACTIVE: 'Активный', HIDDEN: 'Скрытый', DELETED: 'Удалённый' };
const kinds = { image: 'Изображение', video: 'Видео', presentation: 'Презентация' };
const fieldErrors = {
  INVALID_TEMPLATE_TITLE: ['title', 'Введите название шаблона.'],
  INVALID_TEMPLATE_KIND: ['kind', 'Публиковать можно шаблоны изображений и видео.'],
  INVALID_TEMPLATE_PROMPT: ['prompt', 'Введите промпт и проверьте фигурные скобки и имена параметров.'],
  INVALID_TEMPLATE_FIELD: ['fields', 'Проверьте имена параметров и переводы подписей.'],
  INVALID_TEMPLATE_REFERENCES: [
    'references',
    'Минимум и максимум должны быть целыми числами от нуля. Максимум должен быть не меньше минимума.',
  ],
  INVALID_TEMPLATE_POSITION: [
    'position',
    'Введите целое число от 0 до 2 147 483 647 или оставьте поле пустым.',
  ],
  INVALID_TEMPLATE_DURATION: ['duration', 'Введите целое число секунд больше нуля.'],
  INVALID_TEMPLATE_MEDIA_ROLE: ['media', 'Проверьте назначение каждого файла.'],
  INVALID_TEMPLATE_UPLOAD: ['media', 'Загрузите файл повторно.'],
  TEMPLATE_MAIN_MEDIA_REQUIRED: ['media', 'Выберите основной пример результата.'],
  INVALID_TEMPLATE_MEDIA: ['media', 'Загрузите основной пример результата.'],
  INVALID_TEMPLATE_FOLDER_MEDIA: [
    'media',
    'В папке должен быть один основной файл указанного типа. Проверьте его имя.',
  ],
  INVALID_TEMPLATE_FOLDER: ['media', 'Проверьте папку этого шаблона и подключите файлы ещё раз.'],
  TEMPLATE_STORAGE_UNCONFIGURED: ['media', 'Хранилище шаблонов не настроено.'],
  TEMPLATE_STORAGE_UNAVAILABLE: ['media', 'Не удалось прочитать папку. Проверьте доступ к файлам.'],
} as const;

function templateFieldError(error: unknown) {
  const code = (error as Error | null)?.message?.match(
    /\b(?:INVALID_TEMPLATE_|TEMPLATE_STORAGE_|TEMPLATE_MAIN_)[A-Z_]+/,
  )?.[0];
  return code && Object.hasOwn(fieldErrors, code) ? fieldErrors[code as keyof typeof fieldErrors] : undefined;
}

function errorMessage(error: unknown) {
  const code = (error as { code?: number })?.code;
  if (code === 409) return 'Шаблон изменился. Скопируйте нужные правки и откройте шаблон заново.';
  if (code === 404) return 'Шаблон не найден.';
  if (code === 403) return 'Нет права редактировать шаблоны.';
  if (code === 422) return 'Проверьте промпт, поля и источник медиа.';
  return 'Не удалось выполнить операцию. Проверьте данные и соединение.';
}

export default function AdminTemplates({ session, id }: { session: string; id?: string }) {
  const client = useMemo(() => new GenfactoryClient(session, location.origin), [session]);
  const cache = useQueryClient();
  const nextPage = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  function select(next?: string) {
    if (next !== id) navigate(next ? `${templateListPath}/${next}` : templateListPath);
  }
  const [creating, setCreating] = useState(false);
  const [createFiles, setCreateFiles] = useState<TemplateFile[]>([]);
  const handoff = useRef<{ id: string; files: TemplateFile[] } | undefined>(undefined);
  useEffect(() => {
    if (id === handoff.current?.id) handoff.current = undefined;
  }, [id]);
  const [copyContent, setCopyContent] = useState<TemplateCreateContent>();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'image' | 'video'>('image');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<TemplateStatus | ''>('');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const prefs = usePreferences();
  const favoriteIds = useMemo(
    () =>
      [...new Set(prefs.value.favoriteTemplates.map(savedTemplateId))].filter((key) =>
        /^[1-9]\d*$/.test(key),
      ),
    [prefs.value.favoriteTemplates],
  );
  const published = usePublishedTemplates('studio', !id);
  const tags = useMemo(() => templateTags(published.data ?? []), [published.data]);
  function toggleFavorite(key: string) {
    prefs.update((current) => ({
      ...current,
      favoriteTemplates: toggleItem([...new Set(current.favoriteTemplates.map(savedTemplateId))], key),
    }));
  }
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 200);
    return () => clearTimeout(timer);
  }, [search]);
  const listKey = ['admin-templates', session];
  const detailKey = (key: string) => ['admin-template', session, key];
  async function loadTemplate(key: string, version?: number) {
    const queryKey = detailKey(key);
    const cached = cache.getQueryData<TemplateDetails>(queryKey);
    try {
      return await cache.fetchQuery({
        queryKey,
        queryFn: () => client.templateGet(key),
        staleTime: cached && cached.lockVersion === version ? Infinity : 0,
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 404) return undefined;
      throw error;
    }
  }
  const normalizedTag = templateTagKey(tag);
  const normalizedSearch = templateTagKey(query);
  const list = useInfiniteQuery({
    queryKey: [...listKey, statusFilter, filter, query, normalizedTag, favoritesOnly ? favoriteIds : null],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      if (favoritesOnly) {
        const pageSize = 20;
        const ids = [...favoriteIds].reverse().slice(pageParam * pageSize, (pageParam + 1) * pageSize);
        const details = await Promise.all(ids.map((key) => loadTemplate(key)));
        const items = details.filter((item): item is TemplateDetails => {
          if (!item || (statusFilter ? item.status !== statusFilter : item.status === 'DELETED'))
            return false;
          if (filter && item.kind !== filter) return false;
          return (
            !normalizedSearch ||
            item.id.includes(normalizedSearch) ||
            templateTagKey(item.title).includes(normalizedSearch) ||
            !!item.content.settings.tags?.some((value) => templateTagKey(value).includes(normalizedSearch))
          );
        });
        return {
          items,
          pageIndex: pageParam,
          pageSize,
          total: favoriteIds.length,
          pages: Math.ceil(favoriteIds.length / pageSize),
        };
      }
      const page = await client.templateList(pageParam, statusFilter || undefined, query || tag, filter);
      if (!normalizedTag) return page;
      const details = await Promise.all(
        page.items.map(({ id, lockVersion }) => loadTemplate(id, lockVersion)),
      );
      return {
        ...page,
        items: page.items.filter((_, index) =>
          details[index]?.content.settings.tags?.some((value) => templateTagKey(value) === normalizedTag),
        ),
      };
    },
    getNextPageParam: (page) => (page.pageIndex + 1 < page.pages ? page.pageIndex + 1 : undefined),
    enabled: !id,
  });
  const { fetchNextPage, hasNextPage, isFetching, isError } = list;
  useEffect(() => {
    const marker = nextPage.current;
    if (id || !marker || !hasNextPage || isFetching || isError) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void fetchNextPage({ cancelRefetch: false });
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(marker);
    return () => observer.disconnect();
  }, [id, fetchNextPage, hasNextPage, isFetching, isError, list.data]);
  const visible = list.data?.pages.flatMap((page) => page.items) ?? [];
  const detail = useQuery({
    queryKey: detailKey(id || ''),
    queryFn: () => client.templateGet(id!),
    enabled: !!id,
    refetchOnWindowFocus: false,
  });
  function accept(item: TemplateDetails) {
    cache.setQueryData(detailKey(item.id), item);
    void cache.invalidateQueries({ queryKey: listKey });
    void cache.invalidateQueries({ queryKey: ['admin-template-tags', session] });
    void cache.invalidateQueries({ queryKey: ['published-templates'] });
    select(item.id);
  }
  const create = useMutation({
    mutationFn: () => client.templateCreate(kind, title.trim(), copyContent),
    onSuccess: (item) => {
      handoff.current = { id: item.id, files: createFiles };
      setCreateFiles([]);
      setCreating(false);
      setTitle('');
      accept(item);
    },
  });
  function openCreate(title: string, kind: 'image' | 'video', content?: TemplateCreateContent) {
    create.reset();
    setCreateFiles([]);
    setTitle(title);
    setKind(kind);
    setCopyContent(content);
    setCreating(true);
  }
  const canCreate = !create.isPending && !!title.trim() && validTemplateFiles(createFiles);
  function closeCreate() {
    if (create.isPending) return;
    setCreateFiles([]);
    setCreating(false);
  }
  return (
    <section className={id ? 'template-admin' : 'template-admin page-content library-page'}>
      {!id && (
        <header className="file-browser" aria-label="Шаблоны">
          <h1 className="sr-only">Шаблоны</h1>
          <div className="file-controls">
            <div className="file-toolbar">
              <LibrarySearch
                type="search"
                aria-label="Поиск шаблонов"
                placeholder="Название, тег или ID"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <button
                type="button"
                className="button"
                aria-label="Создать шаблон"
                title="Создать шаблон"
                onClick={() => openCreate('', 'image')}
              >
                <Plus size={16} aria-hidden="true" />
                <span className="file-action-label">Создать</span>
              </button>
            </div>
            <div className="file-filters">
              <SelectControl
                aria-label="Статус шаблона"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as TemplateStatus | '')}
              >
                <option value="">Все кроме удалённых</option>
                {Object.entries(statuses).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </SelectControl>
              <TypeFilter
                label="Тип шаблона"
                value={filter}
                onChange={setFilter}
                options={[
                  ['', 'Все', LayoutGrid],
                  ['image', 'Изображения', ImageIcon],
                  ['video', 'Видео', Video],
                  ['presentation', 'Презентации', Presentation],
                ]}
              />
            </div>
          </div>
          <TemplateGalleryFilters
            tag={tag}
            setTag={setTag}
            tags={tags}
            favoritesOnly={favoritesOnly}
            setFavoritesOnly={setFavoritesOnly}
          />
          {prefs.error && <p role="alert">{prefs.error}</p>}
          {published.isError && (
            <p role="status">
              Не удалось загрузить теги.{' '}
              <MessageAction onClick={() => void published.refetch()}>Повторить</MessageAction>
            </p>
          )}
        </header>
      )}
      {creating && (
        <Modal
          className="template-create-dialog"
          title="Создать шаблон"
          closeDisabled={create.isPending}
          onClose={closeCreate}
        >
          <form
            className="file-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (canCreate) create.mutate();
            }}
          >
            <div className="template-create-body">
              <fieldset className="file-form template-create-fields" disabled={create.isPending}>
                <label>
                  Название
                  <input
                    autoFocus
                    required
                    maxLength={512}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label>
                  Тип
                  <SelectControl
                    aria-label="Тип"
                    disabled={!!copyContent || createFiles.length > 0}
                    value={kind}
                    onChange={(e) => setKind(e.target.value as typeof kind)}
                  >
                    <option value="image">Изображение</option>
                    <option value="video">Видео</option>
                  </SelectControl>
                </label>
                {copyContent && (
                  <p className="template-help">
                    Промпт, теги и настройки будут скопированы. Для копии выберите её файлы.
                  </p>
                )}
                <TemplateMediaFiles
                  kind={kind}
                  rows={createFiles}
                  setRows={setCreateFiles}
                  disabled={create.isPending}
                />
              </fieldset>
              {create.isError && (
                <p className="error" role="alert">
                  {errorMessage(create.error)}
                </p>
              )}
            </div>
            <ModalFooter className="file-form-buttons">
              <button className="button" type="button" disabled={create.isPending} onClick={closeCreate}>
                Отмена
              </button>
              <button className="button primary" disabled={!canCreate}>
                Создать
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}
      {id ? (
        detail.data ? (
          <Editor
            key={JSON.stringify([id, detail.data.lockVersion, detail.data.status])}
            initialFiles={handoff.current?.id === id ? handoff.current.files : []}
            item={detail.data}
            client={client}
            accept={accept}
            duplicate={openCreate}
            close={() => select(undefined)}
          />
        ) : (
          <>
            <header className="template-editor-head">
              <button
                type="button"
                className="icon-button"
                aria-label="К списку"
                title="К списку"
                onClick={() => select(undefined)}
              >
                <ArrowLeft size={18} aria-hidden="true" />
              </button>
            </header>
            {!detail.isError && <LoadingIndicator centered label="Загружаем шаблон" />}
            {detail.isError && <p role="alert">{errorMessage(detail.error)}</p>}
          </>
        )
      ) : (
        <>
          {list.isPending ? (
            <LoadingIndicator centered label="Загружаем шаблоны" />
          ) : !list.data ? (
            <p role="alert">{errorMessage(list.error)}</p>
          ) : (
            <>
              <div className="design-feed template-gallery">
                <Masonry ordered>
                  {visible.map((item) => (
                    <AdminTemplateTile
                      key={item.id}
                      item={item}
                      client={client}
                      session={session}
                      favorite={favoriteIds.includes(item.id)}
                      onFavorite={() => toggleFavorite(item.id)}
                      onOpen={() => select(item.id)}
                    />
                  ))}
                </Masonry>
              </div>
              {!visible.length && !list.hasNextPage && (
                <ListEmpty
                  title={
                    query || filter || tag || statusFilter
                      ? 'Ничего не найдено'
                      : favoritesOnly
                        ? 'В избранном пока ничего нет.'
                        : 'Шаблонов пока нет.'
                  }
                />
              )}
              {list.hasNextPage && (
                <div ref={nextPage} className="template-load-marker">
                  {list.isFetchingNextPage && <LoadingIndicator label="Загружаем шаблоны" />}
                </div>
              )}
              {list.isFetchNextPageError && (
                <LoadError title="Не удалось загрузить ещё шаблоны" onRetry={() => void fetchNextPage()} />
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

function AdminTemplateTile({
  item,
  client,
  session,
  favorite,
  onFavorite,
  onOpen,
}: {
  item: TemplateItem;
  client: GenfactoryClient;
  session: string;
  favorite: boolean;
  onFavorite: () => void;
  onOpen: () => void;
}) {
  const detail = useQuery({
    queryKey: ['admin-template', session, item.id],
    queryFn: () => client.templateGet(item.id),
    staleTime: (query) => {
      const cached = query.state.data;
      return cached?.lockVersion === item.lockVersion ? Infinity : 0;
    },
  });
  const revision = detail.data?.content;
  const media = revision?.media;
  const src = media?.src || media?.previewSrc;
  const ratio = media?.previewRatio || (item.kind === 'video' ? '16:9' : '1');
  const Icon = { image: ImageIcon, video: Film, presentation: Presentation }[item.kind];
  const title = item.title || 'Без названия';
  return (
    <article className="card" data-kind="template">
      <FeedPreview
        item={src ? { ...media, kind: item.kind, src } : undefined}
        aspectRatio={ratio.replace(':', ' / ')}
        title={title}
        action="Редактировать"
        label={`Редактировать шаблон: ${title}`}
        onOpen={onOpen}
        fallback={
          <span className="template-cover-fallback">
            <Icon aria-label={kinds[item.kind]} />
          </span>
        }
      />
      <TemplateFavoriteButton title={title} favorite={favorite} onToggle={onFavorite} />
      <button type="button" className="template-tile-caption" onClick={onOpen}>
        <strong>{title}</strong>
        <small>{kinds[item.kind]}</small>
        <small>{statuses[item.status]}</small>
      </button>
    </article>
  );
}

function FolderPath({ label, path }: { label: string; path: string }) {
  const [notice, setNotice] = useState('');
  return (
    <div className="template-folder">
      <label>
        {label}
        <input readOnly value={path} onFocus={(event) => event.target.select()} />
      </label>
      <button
        className="button"
        type="button"
        title="Скопировать путь"
        aria-label={`Скопировать: ${label}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(path);
            setNotice('');
            showNotification('Скопировано');
          } catch {
            setNotice('Выделите путь и скопируйте его вручную.');
          }
        }}
      >
        <Copy size={16} aria-hidden="true" />
      </button>
      {notice && <small role="status">{notice}</small>}
    </div>
  );
}

function Editor({
  initialFiles,
  item,
  client,
  accept,
  duplicate,
  close,
}: {
  initialFiles: TemplateFile[];
  item: TemplateDetails;
  client: GenfactoryClient;
  accept: (item: TemplateDetails) => void;
  duplicate: (title: string, kind: 'image' | 'video', content: TemplateCreateContent) => void;
  close: () => void;
}) {
  const { rows: files, setRows: setFiles, uploadFiles } = useTemplateUploads(client, item.id, initialFiles);
  const [title, setTitle] = useState(item.title);
  const [status, setStatus] = useState(item.status);
  const [prompt, setPrompt] = useState(item.content.prompt);
  const [position, setPosition] = useState(item.position?.toString() ?? '');
  const [settings, setSettings] = useState(item.content.settings);
  const { user, session } = useAuth();
  const provider =
    item.kind === 'image' ? 'OPEN_ROUTER_IMAGE' : item.kind === 'video' ? 'OPEN_ROUTER_VIDEO' : undefined;
  const catalog = useQuery(catalogQuery(user?.id, provider));
  const models = catalog.data ?? [];
  const selectedKey = settings.model ? modelKey({ reference: settings.model }) : '';
  const selectedModel = models.find((model) => modelKey(model) === selectedKey);
  const ratios = modelRatios(selectedModel);
  const [tagInput, setTagInput] = useState('');
  const [tagFocus, setTagFocus] = useState(false);
  const tagQuery = tagInput.trim().normalize('NFC');
  const suggestions = useQuery({
    queryKey: ['admin-template-tags', session, tagQuery.toLowerCase()],
    queryFn: () => client.templateTags(tagQuery),
    enabled: tagFocus && item.status !== 'DELETED',
    staleTime: 60_000,
  });
  const tags = settings.tags ?? [];
  const matching = (suggestions.data?.items ?? []).filter(
    (tag) => !tags.some((value) => value.toLowerCase() === tag.toLowerCase()),
  );
  function withTag(input: string): string[] {
    const value = templateTagLabel(input);
    if (!value || tags.some((tag) => tag.toLowerCase() === value.toLowerCase())) return tags;
    return [...tags, matching.find((tag) => tag.toLowerCase() === value.toLowerCase()) ?? value];
  }
  function addTag(value: string) {
    setSettings({ ...settings, tags: withTag(value) });
    setTagInput('');
  }
  const [fields, setFields] = useState(item.content.fields);
  const [language, setLanguage] = useState('ru');
  const [addingLanguage, setAddingLanguage] = useState(false);
  const [newLanguage, setNewLanguage] = useState('');
  const newLocale = templateLocale(newLanguage);
  const languages = Array.from(
    new Set(['ru', 'en', language, ...Object.values(fields).flatMap((field) => Object.keys(field.labels))]),
  );
  const languageNames = new Intl.DisplayNames(['ru'], { type: 'language' });
  const [values, setValues] = useState<Record<string, string>>({});
  const dirty =
    files.length > 0 ||
    status !== item.status ||
    title !== item.title ||
    prompt !== item.content.prompt ||
    position !== (item.position?.toString() ?? '') ||
    !!tagQuery ||
    JSON.stringify(settings) !== JSON.stringify(item.content.settings) ||
    JSON.stringify(fields) !== JSON.stringify(item.content.fields);
  const mutation = useMutation({
    mutationFn: async (action: 'attach' | 'save' | 'reload') => {
      if (action === 'save' || action === 'attach') {
        if (item.status === 'DELETED') return client.templateStatus(item.id, item.lockVersion, status);
        const references = settings.references;
        if (
          position &&
          (!Number.isInteger(Number(position)) || Number(position) < 0 || Number(position) > 2147483647)
        )
          throw new Error('INVALID_TEMPLATE_POSITION');
        if (
          settings.recommendedDuration !== undefined &&
          (!Number.isInteger(settings.recommendedDuration) || settings.recommendedDuration < 1)
        )
          throw new Error('INVALID_TEMPLATE_DURATION');
        if (
          references &&
          (!Number.isInteger(references.min) ||
            references.min < 0 ||
            (references.max !== undefined &&
              (!Number.isInteger(references.max) || references.max < references.min)))
        )
          throw new Error('INVALID_TEMPLATE_REFERENCES');
        const form: TemplateForm = {
          status,
          title,
          position: position === '' ? null : Number(position),
          ...draftContent(),
          ...(files.length ? { uploads: { ids: await uploadFiles() } } : {}),
          ...(action === 'attach' ? { refreshMedia: true } : {}),
        };
        return client.templateEdit(item, form);
      }
      return client.templateGet(item.id);
    },
    onSuccess: accept,
  });
  const parsed = useMemo(() => {
    try {
      return new PromptTemplate(prompt);
    } catch {
      return null;
    }
  }, [prompt]);
  function draftContent(): TemplateCreateContent {
    return {
      prompt,
      settings: tagQuery ? { ...settings, tags: withTag(tagQuery) } : settings,
      fields: Object.fromEntries(
        Object.entries(fields).flatMap(([key, field]) => {
          if (parsed && !parsed.variables.includes(key)) return [];
          const labels = Object.fromEntries(
            Object.entries(field.labels)
              .map(([lang, label]) => [lang, label.trim()])
              .filter(([, label]) => label),
          );
          return Object.keys(labels).length ? [[key, { labels }]] : [];
        }),
      ),
    };
  }
  let preview: IPromptPart[];
  try {
    preview = parsed?.parts(values) ?? [{ text: 'Проверьте синтаксис промпта.', highlighted: false }];
  } catch {
    preview = [{ text: 'Проверьте значения параметров.', highlighted: false }];
  }
  const issue = templateFieldError(mutation.error);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const element = errorRef.current;
    if (!element || !issue) return;
    const details = element.closest('details');
    if (details) details.open = true;
    element.scrollIntoView({ block: 'nearest' });
  }, [issue, mutation.error]);
  function fieldError(field: string) {
    return (
      issue?.[0] === field && (
        <p className="error" role="alert" ref={errorRef}>
          {issue[1]}
        </p>
      )
    );
  }
  const mainMedia = files.find((row) => row.role === 'main')?.upload?.media;
  const cover = files.find((row) => row.role === 'cover')?.upload?.media;
  const media = { ...(mainMedia || item.content.media), ...cover };
  const src = item.kind === 'video' ? media.src : media.previewSrc || media.viewSrc || media.src;
  const leave = () => !dirty || window.confirm('Закрыть редактор без сохранения изменений?');
  return (
    <fieldset
      disabled={mutation.isPending}
      className="admin-template-editor"
      onChange={() => {
        if (issue) mutation.reset();
      }}
    >
      <header className="template-editor-head">
        <button
          className="icon-button"
          aria-label="К списку"
          title="К списку"
          onClick={() => leave() && close()}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <h1>{item.title || 'Без названия'}</h1>
      </header>
      <div className="template-editor-columns">
        <div className="template-editor-fields">
          <section className="template-panel">
            <label>
              Название
              <input
                disabled={item.status === 'DELETED'}
                maxLength={512}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            {fieldError('title')}
            <div className="template-editor-properties">
              <label>
                Тип
                <input readOnly value={kinds[item.kind]} />
                {fieldError('kind')}
              </label>
              <label>
                Статус
                <SelectControl value={status} onChange={(e) => setStatus(e.target.value as TemplateStatus)}>
                  {Object.entries(statuses).map(([value, label]) => (
                    <option
                      key={value}
                      value={value}
                      disabled={item.status === 'DELETED' && value === 'ACTIVE'}
                    >
                      {label}
                    </option>
                  ))}
                </SelectControl>
              </label>
              <label>
                Порядок в каталоге
                <input
                  disabled={item.status === 'DELETED'}
                  type="number"
                  min={0}
                  step={1}
                  value={position}
                  placeholder="В конце списка"
                  onChange={(e) => setPosition(e.target.value)}
                />
                {fieldError('position')}
              </label>
            </div>
            <div
              className="template-tag-editor"
              onFocus={() => setTagFocus(true)}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setTagFocus(false);
              }}
            >
              <label htmlFor="template-tag-input">Теги</label>
              {!!tags.length && (
                <div className="feed-template-chips" aria-label="Теги шаблона">
                  {tags.map((tag) => (
                    <TemplateChip
                      key={tag}
                      text={tag}
                      disabled={item.status === 'DELETED'}
                      removeLabel={`Удалить тег ${tag}`}
                      onClick={() =>
                        setSettings({ ...settings, tags: tags.filter((value) => value !== tag) })
                      }
                    />
                  ))}
                </div>
              )}
              <input
                id="template-tag-input"
                disabled={item.status === 'DELETED'}
                placeholder="Найти или добавить тег"
                value={tagInput}
                onChange={(event) => setTagInput(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.key === 'Enter' || event.key === ',') && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (tagQuery) addTag(tagQuery);
                  }
                }}
              />
              {tagFocus && (
                <div className="feed-template-chips" aria-label="Подсказки тегов">
                  {matching.map((tag) => (
                    <TemplateChip key={tag} text={tag} onClick={() => addTag(tag)} />
                  ))}
                  {tagQuery &&
                    ![...matching, ...tags].some((tag) => tag.toLowerCase() === tagQuery.toLowerCase()) && (
                      <TemplateChip
                        text={`Добавить «${templateTagLabel(tagQuery)}»`}
                        onClick={() => addTag(tagQuery)}
                      />
                    )}
                </div>
              )}
              {tagFocus && suggestions.isError && (
                <MessageAction onClick={() => void suggestions.refetch()}>
                  Повторить загрузку тегов
                </MessageAction>
              )}
            </div>
            <div className="template-prompt-field">
              <label htmlFor="template-admin-prompt">Промпт</label>
              <PromptSource
                id="template-admin-prompt"
                label="Промпт"
                rows={5}
                disabled={item.status === 'DELETED'}
                value={prompt}
                onChange={setPrompt}
              />
              {fieldError('prompt')}
            </div>
          </section>
          <section className="template-panel template-editor-files" inert={item.status === 'DELETED'}>
            {item.kind !== 'presentation' && (
              <TemplateMediaFiles
                kind={item.kind}
                hasMain={!!item.content.media.src}
                disabled={mutation.isPending}
                rows={files}
                setRows={setFiles}
              />
            )}
            <details>
              <summary>Подключить файлы из существующей папки S3</summary>
              {item.content.mediaPrefix && <FolderPath label="Папка в S3" path={item.content.mediaPrefix} />}
              <p className="template-help">
                {item.kind === 'video'
                  ? 'Загрузите в эту папку видео с именем video.mp4.'
                  : item.kind === 'presentation'
                    ? 'Загрузите в эту папку файл с именем image.svg.'
                    : 'Загрузите в эту папку одно изображение с именем image.jpg, image.png или image.webp.'}
              </p>
              <button
                className="button"
                disabled={files.length > 0}
                onClick={() => mutation.mutate('attach')}
              >
                {dirty ? 'Сохранить правки и подключить файлы из S3' : 'Подключить файлы из S3'}
              </button>
            </details>
            {fieldError('media')}
          </section>
          <section className="template-panel" inert={item.status === 'DELETED'}>
            <SectionHeading>Подписи параметров</SectionHeading>
            {fieldError('fields')}
            {!parsed?.variables.length ? (
              <p className="template-help">
                {parsed
                  ? 'Добавьте параметр в промпт, например {BRAND}, чтобы задать ему подписи на разных языках.'
                  : 'Проверьте синтаксис промпта, чтобы редактировать подписи.'}
              </p>
            ) : (
              <>
                <label>
                  Язык перевода
                  <SelectControl
                    value={addingLanguage ? 'add-language' : language}
                    onChange={(e) => {
                      const value = e.target.value;
                      setAddingLanguage(value === 'add-language');
                      if (value !== 'add-language') setLanguage(value);
                    }}
                  >
                    {languages.map((code) => {
                      const name = languageNames.of(code) ?? code;
                      return (
                        <option key={code} value={code}>
                          {name.charAt(0).toLocaleUpperCase('ru') + name.slice(1)} ({code})
                        </option>
                      );
                    })}
                    <option value="add-language">Добавить язык…</option>
                  </SelectControl>
                </label>
                {addingLanguage && (
                  <div className="template-add-language">
                    <label>
                      Код нового языка
                      <input
                        value={newLanguage}
                        placeholder="Например, fr"
                        onChange={(e) => setNewLanguage(e.target.value)}
                      />
                    </label>
                    <button
                      className="button"
                      disabled={!newLocale}
                      onClick={() => {
                        if (!newLocale) return;
                        setLanguage(newLocale);
                        setAddingLanguage(false);
                        setNewLanguage('');
                      }}
                    >
                      Выбрать язык
                    </button>
                  </div>
                )}
              </>
            )}
            {!addingLanguage &&
              parsed?.variables.map((key) => (
                <label key={key}>
                  Подпись для {key}
                  <input
                    value={fields[key]?.labels[language] || ''}
                    placeholder={key}
                    onChange={(e) =>
                      setFields({
                        ...fields,
                        [key]: { labels: { ...fields[key]?.labels, [language]: e.target.value } },
                      })
                    }
                  />
                </label>
              ))}
          </section>
          <section className="template-panel" inert={item.status === 'DELETED'}>
            <details>
              <summary>Параметры генерации и каталога</summary>
              {provider && (
                <>
                  <label>
                    Модель
                    <SelectControl
                      value={selectedKey}
                      disabled={!catalog.isSuccess}
                      onChange={(e) => {
                        const model = models.find((candidate) => modelKey(candidate) === e.target.value);
                        setSettings({
                          ...settings,
                          model: model?.reference,
                          modelTitle: model && modelTitle(model),
                          ratio:
                            settings.ratio && modelRatios(model).includes(settings.ratio)
                              ? settings.ratio
                              : undefined,
                        });
                      }}
                    >
                      <option value="">По умолчанию</option>
                      {selectedKey && !selectedModel && (
                        <option value={selectedKey}>{settings.modelTitle || selectedKey}</option>
                      )}
                      {models.map((model) => (
                        <option key={modelKey(model)} value={modelKey(model)}>
                          {modelTitle(model)}
                        </option>
                      ))}
                    </SelectControl>
                  </label>
                  {catalog.isError && (
                    <MessageAction onClick={() => void catalog.refetch()}>
                      Повторить загрузку моделей
                    </MessageAction>
                  )}
                  <label>
                    Пропорции результата
                    <SelectControl
                      value={settings.ratio && ratios.includes(settings.ratio) ? settings.ratio : ''}
                      disabled={!ratios.length}
                      onChange={(e) => setSettings({ ...settings, ratio: e.target.value || undefined })}
                    >
                      <option value="">По умолчанию</option>
                      {ratios.map((ratio) => (
                        <option key={ratio} value={ratio}>
                          {ratio}
                        </option>
                      ))}
                    </SelectControl>
                  </label>
                </>
              )}
              {(item.kind === 'video' || settings.recommendedDuration !== undefined) && (
                <label>
                  Длительность, с
                  <input
                    type="number"
                    min={1}
                    value={settings.recommendedDuration ?? ''}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        recommendedDuration: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                  />
                </label>
              )}
              {fieldError('duration')}
              {(
                [
                  ['min', 'Минимум вложений'],
                  ['max', 'Максимум вложений'],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min={0}
                    value={settings.references?.[key] ?? ''}
                    onChange={(e) => {
                      const values = {
                        ...settings.references,
                        [key]: e.target.value ? Number(e.target.value) : undefined,
                      };
                      const references =
                        values.min === undefined && values.max === undefined
                          ? undefined
                          : { ...values, min: values.min ?? 0 };
                      setSettings({ ...settings, references });
                    }}
                  />
                </label>
              ))}
              {fieldError('references')}
            </details>
          </section>
        </div>
        <div className="template-editor-fields">
          <aside className="template-panel template-preview" inert={item.status === 'DELETED'}>
            {src && (
              <CardPreview>
                {item.kind === 'video' ? (
                  <video src={src} poster={media.poster} controls />
                ) : (
                  <img src={src} alt={title} />
                )}
              </CardPreview>
            )}
            {parsed?.variables.map((key) => (
              <label key={key}>
                {templateVariableLabel(key, fields, language)}
                <input
                  value={values[key] || ''}
                  onChange={(e) => setValues({ ...values, [key]: e.target.value })}
                />
              </label>
            ))}
            <p className="template-preview-text">
              <PromptParts parts={preview} />
            </p>
          </aside>
          <footer className="template-editor-footer">
            {item.kind !== 'presentation' && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  if (item.kind !== 'presentation')
                    duplicate((title.trim() + ' (копия)').slice(0, 512), item.kind, draftContent());
                }}
              >
                Дублировать
              </button>
            )}
            <button
              className="button primary"
              disabled={!dirty || !validTemplateFiles(files, !!item.content.media.src)}
              onClick={() => mutation.mutate('save')}
            >
              Сохранить
            </button>
          </footer>
        </div>
      </div>
      {mutation.isError && !issue && (
        <div className="error" role="alert">
          {errorMessage(mutation.error)}{' '}
          <button className="button" onClick={() => leave() && mutation.mutate('reload')}>
            Перечитать шаблон
          </button>
        </div>
      )}
    </fieldset>
  );
}
