import { restoreGenerationTemplates } from '../content-studio/templateCatalog';
import type { VideoEditingControl } from './useVideoEditing';
import { VideoResultNotice } from '../../components/VideoResultNotice';
import { VideoInputPolicy, type VideoReferenceMode } from '../catalog/VideoInputPolicy';
import { formatNumber } from '../../lib/formatNumber';
import { observeComposerPanelRoom } from '../../components/observeComposerPanelRoom';
import { showNotification } from '../../components/Notification';
import { GROUP_FALLBACK_NOTICE } from '../../lib/files';
import { GenerationPendingCard } from '../../components/GenerationPendingCard';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import savedVideoGenerations from './savedVideoGenerations.json';
import { ComposerTextarea } from '../../components/ComposerTextarea';
import { LazyImage } from '../../components/LazyImage';
import { MessageAction } from '../../components/MessageAction';
import { GenerationOptionsPicker } from './GenerationOptionsPicker';
import { DesignFeed, generationsByKind, type FeedCard, type FeedTab } from './DesignFeed';
import {
  prepareComposerTemplate,
  rebaseComposerTemplate,
  updateComposerField,
} from '../content-studio/templateComposer';
import { PromptTemplate } from '../content-studio/PromptTemplate';
import type { VideoComposerTemplate } from './variants';
import { RequiredPhotoSlots } from '../../components/RequiredPhotoSlots';
import { MediaModelPicker } from '../catalog/MediaModelPicker';
import { useEventCallback } from '../../lib/useEventCallback';
import { FileActions } from '../../components/FileActions';
import type { TemplatePublicReference } from '../content-studio/templatePublicReference';
import { fitTemplateDuration, resolveTemplateDuration } from '../content-studio/templateDuration';
import { useTemplateSelection } from '../content-studio/useTemplateSelection';
import { UploadButtonContent } from '../../components/UploadButtonContent';
import type { IUploadProgress } from '../../lib/api';
import { Skeleton } from '../../components/Skeleton';
import { supportsVideoReferences } from '../catalog/videoInputs';
import { templateVariables, templateTimingError, updateFeedDuration } from '../content-studio/templateRecipe';
import { ComposerAttachment, ComposerAttachmentRow } from '../../components/ComposerAttachment';
import { GenerationElapsed } from '../../components/GenerationElapsed';
import { ModelPickerList } from '../catalog/ModelPickerList';
import { useComposerMenu } from '../../components/useComposerMenu';
import { referenceLimit } from '../catalog/schema';
import './banana-workspace.css';
import './seedance-workspace.css';
import '../catalog/model-favorites.css';
import { readFileRecipe, readRecipes, variantGroups, type IGenerationRecipe } from './variants';
import {
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowUp, Plus, Pencil, Expand, ChevronLeft, ChevronRight, ChevronDown, Info } from 'lucide-react';
import { api, getSession } from '../../lib/api';
import type { IConversation, IGnosisFile, IModelDescription, MediaKind } from '../../lib/types';
import { favoritesFirst, findTemplateModel, modelKey, modelTitle } from '../catalog/presentation';
import { useConversationError } from './useConversationError';
import { modelRatios, ratioSizes, sizeRatio } from '../content-studio/controls';
import { usePublishedTemplates } from '../content-studio/publishedTemplates';
import type { ITemplate, ITemplateCard } from '../content-studio/materials';

import { useAuth } from '../auth/AuthProvider';
import { usePreferences } from '../workspace/preferences';
import { Media, MediaPreview } from '../../components/MediaPreview';
import { Modal } from '../../components/Modal';
import { SelectControl } from '../../components/SelectControl';
import { Masonry } from '../../components/Masonry';
import { useNavigate } from 'react-router-dom';
import { conversationFrameRatio, displayMessageText } from './conversations';
import { useConversationRoom } from '../realtime/RealtimeProvider';
import { useConversationProgress } from './useConversationProgress';
import { toolLabel } from './progress';
import './image-workspace.css';
import { AppliedTemplate } from '../../components/AppliedTemplate';

export function MediaWorkspace({
  kind,
  variant,
  shape = 'single',
  onShape,
  models,
  catalogLoading,
  model,
  options,
  prompt,
  templateId,
  composerTemplate,
  onComposerTemplate,
  onResetComposerTemplate,
  templateText,
  onTemplateText,
  onTemplate,
  references,
  editing,
  referenceMode,
  referenceDurations,
  templateReference,
  onRemoveTemplateReference,
  conversation,
  contextError,
  busy,
  pendingCount = 0,
  pendingTasks = [],
  unavailable,
  missingPhotos = 0,
  retryCatalog,
  error,
  onPrompt,
  onModel,
  onOptions,
  onReferences,
  onPrepareTemplate,
  templateUploadProgress,
  onLibrary,
  onSubmit,
  onRepeat,
  promptInput,
  payerButton,
  children,
}: {
  kind: MediaKind;
  variant?: 'banana' | 'seedance';
  shape?: string;
  onShape?: (value: string) => void;
  models: IModelDescription[];
  catalogLoading: boolean;
  model?: IModelDescription;
  options: Record<string, unknown>;
  prompt: string;
  templateId: string;
  composerTemplate?: VideoComposerTemplate;
  onComposerTemplate: (value: VideoComposerTemplate) => void;
  onResetComposerTemplate: () => void;
  templateText: string;
  onTemplateText: (value: string) => void;
  onTemplate: (value: string) => void;
  references: IGnosisFile[];
  editing?: VideoEditingControl;
  referenceMode?: VideoReferenceMode;
  referenceDurations?: number[];
  templateReference?: TemplatePublicReference;
  onRemoveTemplateReference?: () => void;
  conversation?: IConversation;
  contextError?: string;
  busy: boolean;
  pendingCount?: number;
  pendingTasks?: Array<{ id: string; createdDate: string; localRequest?: boolean }>;
  unavailable?: boolean;
  missingPhotos?: number;
  retryCatalog?: () => void;
  error: string;
  onPrompt: (value: string) => void;
  onModel: (model: Pick<IModelDescription, 'reference'>, templateOptions?: Record<string, unknown>) => void;
  onOptions: (value: Record<string, unknown>) => void;
  onReferences: (value: IGnosisFile[]) => void;
  onPrepareTemplate: (item: ITemplate) => Promise<boolean>;
  templateUploadProgress?: IUploadProgress | null;
  onLibrary: (photosOnly?: boolean) => void;
  onSubmit: (onStarted: () => void) => void;
  onRepeat: (file: IGnosisFile, input?: IGenerationRecipe['workspaceInput']) => void;
  promptInput: RefObject<HTMLTextAreaElement | null>;
  payerButton?: ReactNode;
  children?: ReactNode;
}): ReactElement {
  const navigate = useNavigate();
  const video = kind === 'video';
  const banana = variant === 'banana';
  const seedance = variant === 'seedance';
  const outputType = video ? 'VIDEO' : 'IMAGE';
  const generating = busy || pendingCount > 0;
  const gallery = usePublishedTemplates(video ? 'video' : 'image');
  const imageTemplates = useMemo(
    () =>
      (gallery.data ?? []).filter(
        (item) => !item.model || findTemplateModel(models, item.model.model, item.modelTitle || ''),
      ),
    [gallery.data, models],
  );
  useConversationRoom(conversation?.id);
  const { user, session, signIn } = useAuth();
  const prepareTemplate = useTemplateSelection([
    kind,
    conversation?.id,
    session,
    prompt,
    options.duration,
    model?.reference.model,
  ]);
  const prefs = usePreferences();
  const root = useRef<HTMLDivElement>(null);
  const wall = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const element = root.current;
    if (!viewport || !element) return;
    const fit = (): void => {
      element.style.setProperty('--media-viewport-height', `${viewport.height}px`);
      element.style.setProperty('--media-viewport-top', `${viewport.offsetTop}px`);
    };
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, []);
  const tabKey = `genfactory.feed-tab.${user?.id ?? 'guest'}.${kind}`;
  const [feedTab, setFeedTab] = useState<FeedTab>(() => {
    const saved = sessionStorage.getItem(tabKey);
    if (conversation || saved === 'generations') return 'generations';
    return saved === 'shuffle' ? 'shuffle' : 'templates';
  });
  const restoreVideoHistory = useRef(video && !seedance && !conversation && feedTab === 'generations');
  useEffect(() => {
    sessionStorage.setItem(tabKey, feedTab);
  }, [tabKey, feedTab]);
  useEffect(() => {
    if (conversation?.id) setFeedTab('generations');
  }, [conversation?.id]);
  const showHistory = banana || seedance || feedTab === 'generations';

  const [mobileImageWall, setMobileImageWall] = useState(false);
  const [bottom, setBottom] = useState(234);
  const selected = imageTemplates.find((item) => item.id === templateId);
  const templateCard = composerTemplate && imageTemplates.find((item) => item.id === composerTemplate.id);
  const boundTemplate = useMemo(
    () => composerTemplate && rebaseComposerTemplate(composerTemplate, prompt),
    [composerTemplate, prompt],
  );
  const recipe = useMemo(
    () => new PromptTemplate(boundTemplate?.slots.map((slot) => slot.expression).join(' ') || ''),
    [boundTemplate],
  );
  const missingFields = recipe.variables.some((key) => !boundTemplate?.values[key]?.trim());
  const feed = video ? savedVideoGenerations : generationsByKind.image;
  const feedTemplate = composerTemplate && feed.find((item) => item.id === composerTemplate.id);
  const mediaComposer = !seedance && !banana;
  const appliedCard = templateCard || feedTemplate;
  const appliedCardId = appliedCard?.id;
  useEffect(() => {
    const input = promptInput.current;
    if (!appliedCardId || !input) return;
    input.setSelectionRange(0, 0);
    input.scrollTop = 0;
  }, [appliedCardId, promptInput]);
  const needsTemplateImages = missingPhotos > 0;
  const [notice, setNotice] = useState('');
  const conversationError = useConversationError(conversation);
  const conversationNotice = contextError || (!video && conversationError);
  const [answerView, setAnswerView] = useState<string>();
  useEffect(() => setAnswerView(undefined), [conversation?.id]);
  const [preview, setPreview] = useState<IGnosisFile>();
  const [page, setPage] = useState(0);
  useEffect(() => {
    setPage(0);
  }, [conversation?.id, busy]);
  const messages = useQuery({
    queryKey: ['messages', conversation?.userId, conversation?.id, page],
    queryFn: ({ signal }) => api.messages(conversation!.id, page, signal),
    enabled: !!conversation,
  });
  const latestMessage = useMemo(
    () =>
      [...(messages.data?.items || [])]
        .filter((message) => message.role !== 'COMMAND')
        .sort((a, b) => b.id - a.id)[0],
    [messages.data],
  );
  const startedAt = latestMessage?.role === 'USER' ? latestMessage.createdDate : undefined;
  const history = useInfiniteQuery({
    queryKey: ['files', user?.id, `${kind}-wall`],
    enabled: !!user && showHistory,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.mediaFiles(outputType, pageParam, signal),
    getNextPageParam: (last) => (last.pageIndex + 1 < last.pages ? last.pageIndex + 1 : undefined),
  });
  const files = useMemo(() => {
    const historicalFiles =
      history.data?.pages
        .flatMap((page) => page.items)
        .filter(
          (file) =>
            file.userId === user?.id &&
            file.type === outputType &&
            file.origin?.kind === 'GENERATION' &&
            (!banana || /gemini.*(image|banana)/i.test(file.origin.generation?.model.model || '')) &&
            (!seedance || /seedance/i.test(file.origin.generation?.model.model || '')),
        ) || [];
    return [
      ...new Map(
        [
          ...historicalFiles,
          ...(messages.data?.items || [])
            .filter((message) => message.role === 'ASSISTANT')
            .flatMap((message) => message.files || [])
            .filter((file) => file.type === outputType && file.userId === user?.id),
        ].map((file) => [file.id, file]),
      ).values(),
    ].sort((a, b) => Date.parse(b.createdDate) - Date.parse(a.createdDate) || b.id - a.id);
  }, [history.data, messages.data, user?.id, outputType, banana, seedance]);
  useEffect(() => {
    if (!restoreVideoHistory.current) return;
    if (conversation || generating || files.length || history.isError) {
      restoreVideoHistory.current = false;
      return;
    }
    if ((!user || (history.isSuccess && !history.hasNextPage)) && imageTemplates.length) {
      restoreVideoHistory.current = false;
      setFeedTab('templates');
    }
  }, [
    conversation,
    generating,
    files.length,
    history.isError,
    history.isSuccess,
    history.hasNextPage,
    user,
    imageTemplates.length,
  ]);
  const cardRatios = useMemo(() => {
    const cardRatios = new Map<string, number>();
    for (const item of imageTemplates) {
      const [w, h] = (item.previewRatio || '1 / 1').split(/[:/]/).map(Number);
      if (w > 0 && h > 0) cardRatios.set(item.id, h / w);
    }
    for (const file of files) {
      const preview = file.preview?.image;
      if (preview?.width && preview.height) cardRatios.set(`file:${file.id}`, preview.height / preview.width);
    }
    return cardRatios;
  }, [imageTemplates, files]);
  const repeatInput = (file: IGnosisFile) => {
    if (user) {
      const recipe = readFileRecipe(user.id, file.id);
      if (recipe?.workspaceInput) return recipe.workspaceInput;
    }
    if (!user || !conversation) return;
    const group = variantGroups(
      [...(messages.data?.items || [])].sort((a, b) => a.id - b.id),
      user.id,
    ).find((group) => group.outputs.some((output) => output.id === file.id));
    if (!group) return;
    const input =
      readRecipes(user.id, conversation.id)[group.request.id]?.workspaceInput ||
      readRecipes(user.id, conversation.id)[group.request.id]?.imageInput;
    return input &&
      typeof input.idea === 'string' &&
      typeof input.templateId === 'string' &&
      typeof input.templateText === 'string'
      ? input
      : undefined;
  };
  const [nextPage, setNextPage] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!nextPage || !history.hasNextPage || history.isFetchingNextPage || history.error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void history.fetchNextPage();
      },
      { root: root.current?.querySelector('.img-wall'), rootMargin: '400px' },
    );
    observer.observe(nextPage);
    return () => observer.disconnect();
  }, [history.hasNextPage, history.isFetchingNextPage, history.error, nextPage]);

  const latestAnswer = latestMessage?.role === 'ASSISTANT' ? latestMessage : undefined;
  const text =
    generating || latestAnswer?.files?.some((file) => file.type === outputType)
      ? undefined
      : latestAnswer?.text;
  useEffect(() => {
    const measure = () => {
      const compact = window.matchMedia('(max-width: 780px)').matches;
      setMobileImageWall(compact);

      const dockOffset = dock.current ? Number.parseFloat(getComputedStyle(dock.current).bottom) : 72;
      setBottom((dock.current?.offsetHeight || 146) + dockOffset + 16);
    };
    const stopMeasuringRoom = observeComposerPanelRoom(dock.current);
    const observer = new ResizeObserver(measure);
    if (root.current) observer.observe(root.current);
    if (dock.current) observer.observe(dock.current);
    measure();
    return () => {
      observer.disconnect();
      stopMeasuringRoom?.();
    };
  }, []);
  const fields = model?.schema.properties?.options?.properties || {};
  const sizes = ratioSizes(model);
  const videoPolicy = new VideoInputPolicy(model);
  const referenceRatio = videoPolicy.followsFrameRatio(references.length, referenceMode);
  const ratio = referenceRatio ? '' : String(options.aspectRatio || sizeRatio(String(options.size || '')));
  const photoCount = references.filter((file) => file.type === 'IMAGE').length;
  const photoHint = video && photoCount ? videoPolicy.photoHint() : undefined;
  const [templateGlowActive, setTemplateGlowActive] = useState(false);
  const templateGlowTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(templateGlowTimer.current), []);
  const applyTemplateText = async (item: ITemplate, text: string): Promise<void> => {
    const prepared = prepareComposerTemplate(text, (item.references?.min ?? 0) > 0, item.fields);
    const target = item.model
      ? models.find((candidate) => modelKey(candidate) === modelKey({ reference: item.model! }))
      : model;
    const duration = resolveTemplateDuration(item, options.duration, target);
    const ratio = item.ratio && modelRatios(target).includes(item.ratio) ? item.ratio : undefined;
    const size = ratio && ratioSizes(target).get(ratio);
    const timingError = item.kind === 'video' ? templateTimingError(text, duration) : undefined;
    if (timingError) {
      setNotice(timingError);
      return;
    }
    if (!(await onPrepareTemplate(item))) return;
    if (target)
      onModel(target, {
        ...(duration !== undefined ? { duration } : {}),
        ...(size ? { size } : ratio ? { aspectRatio: ratio } : {}),
      });
    clearTimeout(templateGlowTimer.current);
    setTemplateGlowActive(true);
    templateGlowTimer.current = setTimeout(() => setTemplateGlowActive(false), 1000);

    onTemplate('');
    onTemplateText('');
    onComposerTemplate({ ...prepared, id: item.id, version: item.version });
    onPrompt(prepared.text);
    setNotice('');
  };
  const applyTemplate = async (card: ITemplateCard, savedText?: string): Promise<void> => {
    if (busy) return;
    try {
      if (!user) {
        await signIn();
        return;
      }
      const loaded = await prepareTemplate(card);
      if (!loaded) return;
      const target = loaded.model
        ? models.find((candidate) => modelKey(candidate) === modelKey({ reference: loaded.model! }))
        : model;
      if (loaded.model && !target) {
        setNotice('Модель шаблона сейчас недоступна.');
        return;
      }
      const item = fitTemplateDuration(loaded, options.duration, target);
      await applyTemplateText(item, savedText || item.prompt);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Не удалось загрузить шаблон.');
    }
  };
  const submitTemplate = (): void => {
    if (missingPhotos || missingFields || unavailable) return;
    let incomplete = !templateText.trim();
    try {
      incomplete ||= templateVariables(templateText).length > 0;
    } catch {
      incomplete = true;
    }
    if (selected && incomplete) {
      void applyTemplate(selected, templateText);
      return;
    }
    onSubmit((): void => {
      setFeedTab('generations');
      wall.current?.scrollTo({ top: 0, behavior: 'instant' });
    });
  };
  const repeatFile = useEventCallback(async (file: IGnosisFile) => {
    if (!file.origin?.application?.data) return onRepeat(file, repeatInput(file));
    if (!session) return;
    try {
      const current = await api.file(file.id, session);
      const repeat = await restoreGenerationTemplates(current.origin?.application, kind, imageTemplates);
      if (session !== getSession()) return;
      onRepeat(
        current,
        repeat?.editor && !repeat.picked.length
          ? {
              idea: repeat.originalPrompt,
              videoTemplate: repeat.editor,
              videoTemplateMinimum: repeat.inline.references?.min,
              templateId: '',
              templateText: '',
            }
          : undefined,
      );
    } catch {
      if (session === getSession()) setNotice('Результат недоступен. Обновите список файлов.');
    }
  });
  function applyFeedCard(card: FeedCard) {
    if (busy) return;
    const target = findTemplateModel(models, card.modelId, card.modelTitle);
    if (!target) {
      setNotice('Модель «' + card.modelTitle + '» сейчас недоступна.');
      return;
    }
    onModel(target);
    setNotice('');
    promptInput.current?.focus();
  }
  const fileCards = useMemo(
    () =>
      files.map((file) => (
        <article className={`img-tile image-result ${video ? 'video-result' : ''}`} key={`file:${file.id}`}>
          <button
            type="button"
            className="image-result-open"
            aria-label={`Открыть ${file.name}`}
            onClick={(e) => {
              e.currentTarget.focus({ preventScroll: true });
              setPreview(file);
            }}
          >
            <Media file={file} />
          </button>
          <VideoResultNotice file={file} />
          {file.origin?.groupFallback && <p role="status">{GROUP_FALLBACK_NOTICE}</p>}
          <FileActions file={file} repeatDisabled={busy} onRepeat={() => repeatFile(file)} />
        </article>
      )),
    [files, video, busy, repeatFile],
  );
  const statusCards: ReactElement[] = [
    ...Array.from(
      { length: Math.max(pendingCount, generating || conversation?.status === 'LOADING' ? 1 : 0) },
      (_, index) => (
        <GenerationPendingCard
          key={`pending:${pendingTasks[index]?.id || index}`}
          taskId={pendingTasks[index]?.id}
          ratio={
            (conversation && !pendingTasks[index] && conversationFrameRatio(conversation, kind)) ||
            ratio ||
            '1:1'
          }
        >
          {conversation && !pendingTasks[index] ? (
            <ImageProgress conversation={conversation} kind={kind} startedAt={startedAt} />
          ) : (
            <span>
              {video ? 'Создаём видео…' : 'Создаём изображение…'}
              <GenerationElapsed startedAt={pendingTasks[index]?.createdDate} />
            </span>
          )}
        </GenerationPendingCard>
      ),
    ),
    ...(showHistory && user && history.isPending
      ? Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={`loading:${index}`} className="img-tile media-card-skeleton" />
        ))
      : []),
    ...(text?.trim()
      ? [
          <article className="img-tile media-answer-card" key={`answer:${latestAnswer!.id}`}>
            <button
              type="button"
              className="media-answer-open"
              aria-label="Открыть ответ по запросу"
              onClick={() => setAnswerView(displayMessageText(text))}
            >
              <span className="media-answer-heading">
                <Info size={18} aria-hidden="true" />
                <strong>Ответ по запросу</strong>
                <Expand size={16} aria-hidden="true" />
              </span>
              <span className="media-answer-excerpt">{displayMessageText(text)}</span>
            </button>
          </article>,
        ]
      : []),
    ...(video && !text && !generating && conversation?.status === 'ERROR'
      ? [
          <article key="failed" className="img-tile video-result-failed" role="alert">
            <LazyImage src="/media/prototype/content/video/fail-cry.jpg" alt="Ролик не собрался" />
            <p className="video-failure-note">{conversationError || 'Ролик не собрался.'}</p>
          </article>,
        ]
      : []),
  ];
  const galleryCards: ReactElement[] = [
    ...(showHistory && history.hasNextPage
      ? [
          <div key="next-page" ref={setNextPage} className="image-history-loader">
            {history.error ? (
              <button type="button" onClick={() => void history.fetchNextPage()}>
                Загрузить ещё
              </button>
            ) : history.isFetchingNextPage ? (
              <LoadingIndicator label={video ? 'Загружаем видео' : 'Загружаем изображения'} />
            ) : null}
          </div>,
        ]
      : []),
  ];
  const compactTools = mobileImageWall && !banana;
  const visibleFiles = showHistory ? fileCards : [];
  const imageFeed = mediaComposer && !video;
  const feedUsesMasonry = mediaComposer && feedTab === 'generations';
  const generationCards = [...statusCards, ...visibleFiles, ...galleryCards];
  const retryHistory = !error && !notice && !prefs.error && !retryCatalog && history.isLoadingError;
  const retry = retryCatalog || (retryHistory ? () => void history.refetch() : undefined);
  const templateAttachments = (selected || templateReference || references.length > 0) && (
    <>
      {templateReference && (
        <ComposerAttachment
          file={templateReference}
          disabled={busy}
          onRemove={() => onRemoveTemplateReference?.()}
        />
      )}
      {references.map((file) => (
        <ComposerAttachment
          key={file.id}
          file={file}
          disabled={busy}
          onRemove={() => onReferences(references.filter((f) => f.id !== file.id))}
        />
      ))}
      {selected && (
        <div className="composer-template">
          <ComposerAttachment
            file={{
              name: selected.title,
              path: selected.src,
              type: video ? 'VIDEO' : 'IMAGE',
              mime: video ? 'video/mp4' : 'image/jpeg',
            }}
            caption={`Шаблон: ${selected.title}`}
            disabled={busy}
            onRemove={() => {
              onTemplate('');
              onTemplateText('');
              onReferences([]);
              onRemoveTemplateReference?.();
              promptInput.current?.focus();
            }}
          />
          {
            <button
              type="button"
              className="img-file-edit"
              aria-label="Редактировать шаблон"
              disabled={busy}
              onClick={() => {
                void applyTemplate(selected, templateText);
              }}
            >
              <Pencil size={13} />
            </button>
          }
        </div>
      )}
    </>
  );
  return (
    <section
      className={`image-workspace ${video ? 'video-workspace' : ''} ${banana ? 'banana-workspace' : seedance ? 'seedance-workspace' : ''}`}
      ref={root}
      aria-label={seedance ? 'Seedance Studio' : banana ? 'Nano Banana' : video ? 'Видео' : 'Изображения'}
    >
      <div
        className="img-wall"
        ref={wall}
        aria-label={
          seedance
            ? 'Ролики Seedance'
            : banana
              ? 'Кадры Nano Banana'
              : video
                ? 'Шаблоны и видео'
                : 'Шаблоны и изображения'
        }
      >
        {(banana || seedance) && !files.length && !generating && (
          <div className={seedance ? 'banana-brand seedance-brand' : 'banana-brand'} aria-hidden="true">
            <LazyImage
              src={seedance ? '/media/prototype/seedance.webp' : '/media/prototype/banana.webp'}
              alt=""
            />
            <span>{seedance ? 'Seedance Studio' : 'Nano Banana'}</span>
          </div>
        )}
        {(conversationNotice || messages.error || (!busy && (messages.data?.pages || 0) > 1)) && (
          <div className="image-conversation-note">
            {conversationNotice && <p role="alert">{conversationNotice}</p>}
            {messages.error && (
              <p role="alert">
                Не удалось загрузить результаты.{' '}
                <MessageAction onClick={() => void messages.refetch()}>Повторить</MessageAction>
              </p>
            )}
            {!busy && (messages.data?.pages || 0) > 1 && (
              <nav aria-label="Страницы результатов">
                <button aria-label="Предыдущая страница" disabled={!page} onClick={() => setPage(page - 1)}>
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <span>{formatNumber(page + 1)}</span>
                <button
                  aria-label="Следующая страница"
                  disabled={page + 1 >= messages.data!.pages}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </nav>
            )}
          </div>
        )}
        {!imageFeed && !feedUsesMasonry && (
          <div className="img-masonry" style={{ paddingBottom: banana || seedance ? bottom : 0 }}>
            {generationCards.length > 0 && (
              <Masonry
                scrollRoot={wall}
                estimateHeight={(key, width) =>
                  key === 'next-page'
                    ? 40
                    : width * (cardRatios.get(key) ?? 0.75) + (key.startsWith(kind + ':') ? 44 : 0)
                }
              >
                {generationCards}
              </Masonry>
            )}
          </div>
        )}
        {gallery.isError && <p role="alert">{gallery.error.message}</p>}
        {!banana && !seedance && (
          <DesignFeed
            archive={imageTemplates}
            loadingTemplates={gallery.isPending}
            onApplyArchive={(card) => void applyTemplate(card)}
            models={models}
            key={kind}
            tab={feedTab}
            onTab={(tab) => {
              restoreVideoHistory.current = false;
              setFeedTab(tab);
              wall.current?.scrollTo({ top: 0, behavior: 'instant' });
            }}
            kind={video ? 'video' : 'image'}
            busy={busy || (!!user && catalogLoading)}
            onApply={applyFeedCard}
            layout={{
              scrollRoot: wall,
              estimateHeight: (key, width) =>
                key === 'next-page' ? 40 : width * (cardRatios.get(key) ?? (video ? 9 / 16 : 1)),
            }}
          >
            {imageFeed || feedUsesMasonry ? generationCards : undefined}
          </DesignFeed>
        )}
      </div>
      <form
        className={mediaComposer ? 'img-dock design-media-composer' : 'img-dock'}
        ref={dock}
        onSubmit={(e) => {
          e.preventDefault();
          if (mediaComposer && !prompt.trim() && !selected && !(video && references.length)) {
            showNotification(video ? 'Опишите сцену ролика' : 'Напишите, что нарисовать');
            promptInput.current?.focus();
            return;
          }
          if (appliedCard && missingPhotos) {
            dock.current?.querySelector<HTMLButtonElement>('.feed-photo-tile > button')?.focus();
            return;
          }
          submitTemplate();
        }}
      >
        <div className={appliedCard ? 'cw-field feed-template-fields' : 'cw-field'}>
          {appliedCard ? (
            <AppliedTemplate
              title={appliedCard.title}
              key={appliedCard.id}
              fields={
                composerTemplate && boundTemplate
                  ? {
                      recipe: recipe,
                      fields: boundTemplate.fields,
                      values: boundTemplate.values,
                      onChange: (key, value) => {
                        const next = updateComposerField(boundTemplate, key, value);
                        onComposerTemplate({
                          ...next,
                          id: composerTemplate.id,
                          version: composerTemplate.version,
                        });
                        onPrompt(next.text);
                      },
                    }
                  : undefined
              }
              disabled={busy}
              photoDisabled={busy || !!unavailable}
              photoCount={photoCount}
              missingPhotos={missingPhotos}
              onReset={onResetComposerTemplate}
              onAdd={() => onLibrary(true)}
            >
              {templateAttachments}
            </AppliedTemplate>
          ) : (
            (templateAttachments || missingPhotos > 0) && (
              <ComposerAttachmentRow>
                {templateAttachments}
                <RequiredPhotoSlots
                  count={photoCount + missingPhotos}
                  filled={photoCount}
                  disabled={busy || !!unavailable}
                  onAdd={() => onLibrary(true)}
                />
              </ComposerAttachmentRow>
            )
          )}
          <ComposerTextarea
            inputRef={promptInput}
            id={seedance ? 'sd-draft' : banana ? 'nb-draft' : video ? 'vd-draft' : 'img-draft'}
            aria-label={video ? 'Идея ролика' : 'Идея'}
            rows={mediaComposer ? 2 : 3}
            value={prompt}
            disabled={busy}
            onChange={(e) => {
              const text = e.target.value;
              if (composerTemplate && boundTemplate)
                onComposerTemplate({
                  ...rebaseComposerTemplate(boundTemplate, text),
                  id: composerTemplate.id,
                  version: composerTemplate.version,
                });
              onPrompt(text);
            }}
            placeholder={
              video
                ? 'Что происходит в ролике? Кто в кадре, куда едет камера.'
                : 'Опишите, что нарисовать. Если нужно своё фото - приложите его ниже.'
            }
          />
        </div>
        <div className={compactTools ? 'img-tools image-mobile-tools' : 'img-tools'}>
          <div className="img-settings" aria-label="Параметры генерации">
            {(!video || !model || referenceLimit(model) > 0) && (
              <button
                className={`cw-plus ${needsTemplateImages ? `needs-template-images${templateGlowActive ? ' template-glow-active' : ''}` : ''}`}
                type="button"
                aria-label={
                  video && supportsVideoReferences(model)
                    ? 'Добавить фото или видео'
                    : video
                      ? 'Добавить кадр'
                      : 'Добавить изображение'
                }
                disabled={busy || (!!user && !model)}
                aria-busy={templateUploadProgress !== undefined}
                onClick={() => onLibrary()}
              >
                <UploadButtonContent
                  compact
                  busy={templateUploadProgress !== undefined}
                  progress={templateUploadProgress || undefined}
                >
                  {mediaComposer ? (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M12 5v14M5 12h14"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    </svg>
                  ) : (
                    <Plus size={20} />
                  )}
                </UploadButtonContent>
              </button>
            )}
            <div className="model-settings-control" role="group" aria-label="Модель и настройки">
              <MediaModelPicker
                label={
                  model
                    ? modelTitle(model)
                    : banana
                      ? 'Nano Banana 2'
                      : seedance
                        ? 'Seedance 2.5'
                        : 'Выбрать модель'
                }
                name="Модель"
                disabled={busy}
                models={models}
                kind={kind}
                mobile={mobileImageWall && !mediaComposer}
                composer={mediaComposer}
                selected={model && modelKey(model)}
                favorites={prefs.value.favoriteModels}
                onFavorite={prefs.toggleFavoriteModel}
                onSelect={(key) => {
                  const chosen = models.find((m) => modelKey(m) === key);
                  if (chosen) onModel(chosen);
                }}
              />
              <GenerationOptionsPicker
                model={model}
                kind={kind}
                options={options}
                disabled={busy}
                editing={editing}
                referenceDurations={referenceDurations}
                referenceRatio={referenceRatio}
                describe={!references.length && !templateReference && !templateCard && !selected}
                shape={shape}
                onShape={(value) => onShape?.(value)}
                onChange={(key, value) => {
                  if (
                    key === 'duration' &&
                    typeof value === 'number' &&
                    feedTemplate &&
                    'prompt' in feedTemplate &&
                    boundTemplate &&
                    composerTemplate
                  ) {
                    const text = updateFeedDuration(
                      prompt,
                      feedTemplate.prompt,
                      Number(options.duration),
                      value,
                    );
                    if (text !== prompt) {
                      onPrompt(text);
                      onComposerTemplate({
                        ...rebaseComposerTemplate(boundTemplate, text),
                        id: composerTemplate.id,
                        version: composerTemplate.version,
                      });
                    }
                  }
                  if (key === 'aspectRatio' && !fields.aspectRatio)
                    onOptions({ ...options, size: sizes.get(String(value)) ?? options.size });
                  else onOptions({ ...options, [key]: value });
                }}
              />
            </div>
          </div>
          {payerButton}
          <button
            className="cw-send"
            type="submit"
            aria-label={video ? 'Собрать видео' : 'Собрать изображение'}
            disabled={
              busy ||
              unavailable ||
              (missingPhotos > 0 && !appliedCard) ||
              missingFields ||
              (!mediaComposer &&
                !prompt.trim() &&
                !selected &&
                !(video && references.length) &&
                !((video || banana) && references.length))
            }
          >
            {busy ? (
              <span className="spinner" />
            ) : mediaComposer ? (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            ) : (
              <ArrowUp size={20} />
            )}
          </button>
        </div>
        {photoHint && !error && !notice && !prefs.error && !history.error && (
          <p className="img-guard" role="status">
            {photoHint}
          </p>
        )}
        {(error || notice || prefs.error || history.error) && (
          <p className="img-guard" role="alert">
            {error ||
              notice ||
              prefs.error ||
              (history.error ? `Не удалось загрузить историю ${video ? 'видео' : 'изображений'}.` : '')}
            {retry && (
              <MessageAction onClick={retry} disabled={retryHistory && history.isFetching}>
                Загрузить снова
              </MessageAction>
            )}
          </p>
        )}
      </form>
      {answerView && (
        <Modal
          title="Ответ по запросу"
          className="media-answer-modal"
          onClose={() => setAnswerView(undefined)}
        >
          <div className="media-answer-body">{answerView}</div>
        </Modal>
      )}
      {preview && (
        <MediaPreview
          key={preview.id}
          file={preview}
          files={files}
          onClose={() => setPreview(undefined)}
          onAnalyze={(file) => navigate('/prompt', { state: { reference: file, userId: user?.id } })}
          onUse={(file) => {
            setPreview(undefined);
            navigate('/image', { state: { reference: file, userId: user?.id } });
          }}
          onAnimate={(file) => navigate('/video', { state: { reference: file, userId: user?.id } })}
        />
      )}
      {children}
    </section>
  );
}

export function ImageMenu({
  asField,
  label,
  name,
  values = [],
  models,
  selection,
  disabled,
  onSelect,
  favorites = [],
  note,
  descriptions,
  allowedValues,
  ratioIcons,
  onFavorite,
  autoOption,
}: {
  asField?: boolean;
  label: string;
  name: string;
  values?: string[];
  models?: IModelDescription[];
  selection?: string;
  disabled?: boolean;
  onSelect: (value: string) => void;
  favorites?: string[];
  note?: string;
  descriptions?: Record<string, string>;
  allowedValues?: string[];
  ratioIcons?: boolean;
  onFavorite?: (value: string) => void;
  autoOption?: { selected: boolean; onSelect: () => void };
}): ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useComposerMenu(open, root, true);
  useLayoutEffect(() => {
    if (!open || !note) return;
    const menu = root.current?.querySelector<HTMLElement>('.cw-model-menu');
    if (!menu) return;
    const fit = () => {
      menu.style.transform = '';
      const box = menu.getBoundingClientRect();
      const offset = Math.min(0, innerWidth - 16 - box.right) + Math.max(0, 16 - box.left);
      menu.style.transform = `translateX(${offset}px)`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [open, note]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const choose = (value: string) => {
    onSelect(value);
    setOpen(false);
    root.current?.querySelector('button')?.focus();
  };
  const sorted =
    models && [...models].sort((a, b) => modelTitle(a).localeCompare(modelTitle(b), 'ru', { numeric: true }));
  const visible = sorted && favoritesFirst(sorted, favorites, modelKey);
  if (asField) {
    const value = selection && values.includes(selection) ? selection : '';
    return (
      <label className="setting-field">
        <span>{name}</span>
        <SelectControl
          aria-label={name}
          disabled={disabled}
          value={value}
          onChange={(event) => onSelect(event.target.value)}
        >
          {!value && (
            <option value="" disabled>
              По умолчанию
            </option>
          )}
          {values.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </SelectControl>
      </label>
    );
  }
  return (
    <div
      className={`image-menu ${note ? 'video-setting-menu' : ''} ${models ? 'image-model-menu' : ''}`}
      ref={root}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          setOpen(false);
          root.current?.querySelector('button')?.focus();
        }
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
          event.preventDefault();
          setOpen(true);
          requestAnimationFrame(() => {
            const items = [...(root.current?.querySelectorAll<HTMLElement>('[role=option]') || [])];
            const index = items.indexOf(document.activeElement as HTMLElement);
            items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
          });
        }
      }}
    >
      <button
        type="button"
        className="cw-chip"
        aria-label={name}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {models ? <span className="gf-model-trigger-name">{label}</span> : label}
        {models && <ChevronDown size={12} />}
      </button>
      {open && (
        <div
          className={models ? 'cw-model-menu panel-scroll' : 'cw-model-menu'}
          role="listbox"
          aria-label={name}
        >
          {note && <p className="image-menu-note">{note}</p>}
          {autoOption && (
            <button
              type="button"
              className="image-option"
              role="option"
              aria-selected={autoOption.selected}
              onClick={() => {
                autoOption.onSelect();
                setOpen(false);
              }}
            >
              Авто
            </button>
          )}
          {visible && (
            <ModelPickerList
              items={visible.map((m) => ({ id: modelKey(m), title: modelTitle(m) }))}
              selected={selection}
              favorites={favorites}
              onFavorite={onFavorite}
              onSelect={choose}
            />
          )}
          {!models &&
            values.map((value) => (
              <button
                className={`image-option ${ratioIcons ? 'banana-ratio-option' : ''}`}
                type="button"
                role="option"
                aria-selected={value === selection}
                aria-label={value}
                disabled={allowedValues && !allowedValues.includes(value)}
                key={value}
                onClick={() => {
                  choose(value);
                }}
              >
                {ratioIcons && (
                  <span className="banana-ratio-frame" aria-hidden="true">
                    <i
                      style={{
                        width: Math.max(
                          3,
                          Math.round(
                            Math.min(32 / Number(value.split(':')[0]), 24 / Number(value.split(':')[1])) *
                              Number(value.split(':')[0]),
                          ),
                        ),
                        height: Math.max(
                          3,
                          Math.round(
                            Math.min(32 / Number(value.split(':')[0]), 24 / Number(value.split(':')[1])) *
                              Number(value.split(':')[1]),
                          ),
                        ),
                      }}
                    />
                  </span>
                )}
                {descriptions ? (
                  <span className="video-option-copy">
                    <strong>{value}</strong>
                    {descriptions[value] && <small>{descriptions[value]}</small>}
                  </span>
                ) : (
                  <span className="menu-label">{value}</span>
                )}
                <i className="image-choice-mark" aria-hidden="true" />
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

function ImageProgress({
  conversation,
  kind,
  startedAt,
}: {
  conversation: IConversation;
  kind: MediaKind;
  startedAt?: string;
}): ReactElement {
  const [now, setNow] = useState(Date.now);
  const start = startedAt ? Date.parse(startedAt) : NaN;
  useEffect(() => {
    if (!Number.isFinite(start)) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [start]);
  const progress = useConversationProgress(conversation);
  return (
    <span>
      {kind === 'video' && Number.isFinite(start) && now - start >= 15 * 60 * 1000
        ? 'Видео ещё создаётся…'
        : progress.tools.length
          ? progress.tools.map((tool, index) => <span key={index}>{toolLabel(tool)}</span>)
          : kind === 'video'
            ? 'Создаём видео…'
            : 'Создаём изображение…'}
      <GenerationElapsed startedAt={startedAt} />
    </span>
  );
}
