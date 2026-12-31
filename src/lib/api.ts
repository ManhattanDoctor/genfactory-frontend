import { generationContext } from './application';
import type { IConfigGetDtoResponse } from '../../.gnosis-client/api/config';
import type { PaymentTransactionStatistics } from '../../.gnosis-client/api/payment';
import { networkErrorMessage, throwNetworkError } from './networkError';
import { openConversationTopUp } from './topUp';
import { getGnosisApiUrl } from './runtimeConfig';
import { AI_CLIENT_TIMEOUT } from '../../vendor/gnosis-common/ai/requestTimeout.json';
import { sessionService, SESSION_KEY } from './SessionService';
export { SESSION_KEY };
export { sessionService } from './SessionService';
import {
  DEFAULT_ASSISTANT,
  isAllowedProvider,
  isListedModel,
  assertAllowedProvider,
  effectiveTools,
  prepareAllowedTools,
} from './modelPolicy';
import { apiErrorMessage, needsPersonalTopUp, serviceError } from './errorMessages';
import { isHeicUpload, prepareImageUpload } from './image-upload';
import type {
  IGnosisFile,
  IArtifact,
  IArtifactListRequest,
  TaskFailure,
  IFileBatchRemoveResponse,
  IFileOutputSettings,
  IPreview,
  IPaymentTransaction,
  IInitResponse,
  IModelDescription,
  IPagination,
  IConversation,
  IConversationCreate,
  IConversationMessage,
  IMessageCreate,
  IConversationProgress,
  IToolDescription,
  ITaskRequest,
  ITaskResponse,
  TaskEstimate,
  ITaskExecution,
} from './types';
// Leave room for multipart headers under the existing nginx 1 GiB request limit.
export const MAX_UPLOAD_BYTES = 1_000_000_000;

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?: unknown,
    public code?: string,
  ) {
    super(message);
  }
}
export class RequestOutcomeError extends ApiError {}

export function retryQuery(failureCount: number, error: Error): boolean {
  return failureCount < 1 && !(error instanceof ApiError && [401, 403, 429].includes(error.status));
}
export function getSession(): string | null {
  return sessionService.getSession();
}
export function setSession(_value: null): void {
  sessionService.clear();
}
let pendingWrites = 0;
export const hasPendingWrites = () => pendingWrites > 0;
function notifyWrites(): void {
  window.dispatchEvent(new Event('genfactory:pending-writes'));
}
function generationBody(body: ITaskRequest | IMessageCreate) {
  let traceId = body.traceId;
  try {
    traceId ??= globalThis.crypto?.randomUUID?.();
  } catch {
    // The server can generate the trace ID if Web Crypto is unavailable.
  }
  return { traceId, body: JSON.stringify({ ...body, traceId }) };
}

export async function request<T>(
  path: string,
  {
    outcomeHint,
    readOnly,
    traceId,
    ...init
  }: RequestInit & { outcomeHint?: string; readOnly?: boolean; traceId?: string } = {},
  sid: string | null = getSession(),
  responseType: 'json' | 'blob' = 'json',
  getBase: () => Promise<string> = getGnosisApiUrl,
): Promise<T> {
  const writing = !readOnly && !['GET', 'HEAD'].includes((init.method || 'GET').toUpperCase());
  if (writing) {
    pendingWrites++;
    notifyWrites();
  }
  let dispatched = false;
  let timing: { start: number; status?: number } | undefined;
  try {
    const base = await getBase();
    const headers = new Headers(init.headers);
    if (sid) headers.set('Authorization', `Bearer ${await sessionService.access(sid)}`);
    if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
    if (traceId) {
      try {
        timing = { start: performance.now() };
      } catch {
        // Timing is optional.
      }
    }
    dispatched = true;
    const res = await fetch(`${base}${path}`, { ...init, headers });
    if (timing) timing.status = res.status;
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) || {};
      // A model provider can reject its own API key while the user session is valid.
      if (res.status === 401 && data?.code !== 'AI_VENDOR_ERROR' && sid === getSession())
        window.dispatchEvent(new Event('genfactory:unauthorized'));
      if (data.code === 'GENERATION_DRAINING') window.dispatchEvent(new Event('genfactory:maintenance'));
      const message = apiErrorMessage(data, res.status);
      const unknownOutcome =
        (res.status === 408 || res.status >= 500) &&
        data.code !== 'AI_VENDOR_ERROR' &&
        (message === serviceError || res.status === 408);
      const ErrorType = outcomeHint && unknownOutcome ? RequestOutcomeError : ApiError;
      throw new ErrorType(
        outcomeHint && unknownOutcome ? `${message} ${outcomeHint}` : message,
        res.status,
        data.details,
        data.code,
      );
    }
    if (res.status === 204) return undefined as T;
    if (responseType === 'blob') return (await res.blob()) as T;
    const text = await res.text();
    return text ? (JSON.parse(text) as T) : (undefined as T);
  } catch (error) {
    if (dispatched && outcomeHint && !(error instanceof ApiError))
      throw new RequestOutcomeError(
        `${networkErrorMessage(error) ?? 'Не удалось получить ответ от сервера.'} ${outcomeHint}`,
        0,
        error,
      );
    return throwNetworkError(error);
  } finally {
    if (timing) {
      try {
        const { start, status } = timing;
        performance.clearMeasures('genfactory.generation');
        performance.measure('genfactory.generation', { start, detail: { traceId, status } });
      } catch {
        // Older browsers may not support User Timing Level 3.
      }
    }
    if (writing) {
      pendingWrites--;
      notifyWrites();
    }
  }
}
export interface IUploadProgress {
  loaded: number;
  total?: number;
  phase: 'uploading' | 'processing';
  fileName: string;
}
async function uploadFile(
  file: File,
  sid?: string,
  context?: IFileOutputSettings & { groupId?: number },
  onProgress?: (progress: IUploadProgress) => void,
): Promise<IGnosisFile> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('Максимальный размер загружаемого файла - 1 ГБ.');
  const session = sid ?? getSession();
  pendingWrites++;
  notifyWrites();
  try {
    if (isHeicUpload(file)) {
      onProgress?.({ loaded: 0, total: file.size, phase: 'processing', fileName: file.name });
      file = await prepareImageUpload(file);
      if (session !== getSession())
        throw new DOMException('Загрузка отменена после смены аккаунта.', 'AbortError');
    }
    const data = new FormData();
    data.append('file', file);
    if (context?.groupId !== undefined) data.append('groupId', String(context.groupId));
    if (context?.directory) data.append('directory', context.directory);
    if (context?.tags !== undefined) data.append('tags', JSON.stringify(context.tags));
    const base = await getGnosisApiUrl();
    const access = session ? await sessionService.access(session) : null;
    return await new Promise<IGnosisFile>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${base}/file`);
      xhr.responseType = 'json';
      if (access) xhr.setRequestHeader('Authorization', `Bearer ${access}`);
      const progress = (loaded: number, total: number | undefined, phase: IUploadProgress['phase']) =>
        onProgress?.({ loaded, total, phase, fileName: file.name });
      xhr.upload.onprogress = (event) =>
        progress(event.loaded, event.lengthComputable ? event.total : undefined, 'uploading');
      xhr.upload.onload = () => progress(file.size, file.size, 'processing');
      xhr.onerror = () =>
        reject(
          new ApiError(
            'Соединение прервалось. Проверьте интернет. Если файла нет в библиотеке, повторите загрузку.',
            0,
          ),
        );
      xhr.onabort = () => reject(new DOMException('Загрузка отменена.', 'AbortError'));
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          if (!xhr.response || typeof xhr.response.id !== 'number')
            return reject(new ApiError('Сервер не вернул загруженный файл.', xhr.status));
          resolve(xhr.response);
          return;
        }
        if (xhr.status === 401 && session === getSession())
          window.dispatchEvent(new Event('genfactory:unauthorized'));
        const response = xhr.response;
        const message =
          xhr.status === 413
            ? 'Сервер отклонил загрузку из-за размера файла. Максимальный размер - 1 ГБ.'
            : apiErrorMessage(response, xhr.status);
        reject(new ApiError(message, xhr.status, response?.details));
      };
      progress(0, file.size, 'uploading');
      xhr.send(data);
    });
  } finally {
    pendingWrites--;
    notifyWrites();
  }
}
let pendingConfig: Promise<IConfigGetDtoResponse> | undefined;

export const api = {
  artifacts: (params: IArtifactListRequest, signal?: AbortSignal): Promise<IPagination<IArtifact>> => {
    const query = new URLSearchParams({
      pageIndex: String(params.pageIndex),
      pageSize: String(params.pageSize),
      sort: JSON.stringify(params.sort || { activityDate: false }),
    });
    if (params.from) query.set('from', params.from.toISOString());
    if (params.to) query.set('to', params.to.toISOString());
    if (params.model) query.set('model', params.model);
    if (params.search) query.set('search', params.search);
    if (params.conditions) query.set('conditions', JSON.stringify(params.conditions));
    return request<IPagination<IArtifact>>(`/artifact?${query}`, { signal });
  },

  tasks: (signal?: AbortSignal, sid?: string) =>
    request<ITaskExecution[]>('/task', { signal }, sid).then((items) => {
      if (!Array.isArray(items)) throw new Error('Не удалось прочитать список задач.');
      return items;
    }),
  taskEstimate: (
    body: Pick<ITaskRequest, 'model' | 'options'> & Partial<Pick<ITaskRequest, 'task' | 'payer'>>,
    signal: AbortSignal,
  ) =>
    request<TaskEstimate>('/task/estimate', {
      method: 'POST',
      signal,
      body: JSON.stringify(body),
      readOnly: true,
    }),
  task: async (body: ITaskRequest, sid: string) => {
    assertAllowedProvider(body.model);
    const tools = await prepareAllowedTools(
      body.options.tools as IConversation['options']['tools'],
      (provider) => api.catalog(provider, undefined, sid),
    );
    return request<ITaskResponse>(
      '/task',
      {
        method: 'POST',
        signal: AbortSignal.timeout(AI_CLIENT_TIMEOUT),
        outcomeHint: 'Проверьте результат перед повторной отправкой.',
        ...generationBody({
          ...body,
          application: body.application ?? generationContext(),
          options: { ...body.options, ...(tools ? { tools } : {}) },
        }),
      },
      sid,
    );
  },
  taskFailures: (page: number, since: string, signal: AbortSignal) => {
    const params = new URLSearchParams({ pageIndex: String(page), pageSize: '20' });
    if (since) params.set('from', since);
    return request<IPagination<TaskFailure>>(`/task/failure?${params}`, { signal });
  },
  transactions: (
    page: number,
    filter: { direction: string; currency: string; since: string },
    signal?: AbortSignal,
    groupId?: number,
  ) => {
    const params = new URLSearchParams({ pageIndex: String(page), pageSize: '20' });
    if (groupId === undefined) {
      params.set('scope', 'mine');
      if (filter.direction !== 'all') params.set('direction', filter.direction);
      if (filter.currency) params.set('coinId', filter.currency);
      if (filter.since) params.set('from', filter.since);
      return request<IPagination<IPaymentTransaction>>(`/paymentTransaction?${params}`, { signal });
    }
    const account = 'GR-00';
    const either = { condition: 'EQUAL', value: account, union: 'OR' };
    const conditions = {
      ...(filter.direction === 'expense'
        ? { credit: account }
        : filter.direction === 'income'
          ? { debet: account }
          : { debet: either, credit: either }),
      ...(filter.currency ? { coinId: filter.currency } : {}),
      ...(filter.since
        ? { createdDate: { condition: 'MORE_OR_EQUAL', value: Date.parse(filter.since), type: 'DATE' } }
        : {}),
    };
    params.set('sort', JSON.stringify({ createdDate: false, id: false }));
    params.set('conditions', JSON.stringify(conditions));
    return request<IPagination<IPaymentTransaction>>(`/group/${groupId}/paymentTransaction?${params}`, {
      signal,
    });
  },
  paymentStatistics: (params: string, signal: AbortSignal, groupId?: number) => {
    const path = groupId === undefined ? '/paymentTransaction' : `/group/${groupId}/paymentTransaction`;
    return request<PaymentTransactionStatistics[]>(`${path}/statistics?${params}`, { signal });
  },
  managementStatistics: (params: string, signal: AbortSignal, session: string) =>
    request<PaymentTransactionStatistics[]>(
      `/management/paymentTransaction/statistics?${params}`,
      { signal },
      session,
    ),
  init: () => request<IInitResponse>('/init', { signal: AbortSignal.timeout(15_000) }),
  config: () =>
    (pendingConfig ??= request<IConfigGetDtoResponse>(
      '/config',
      { signal: AbortSignal.timeout(10_000), cache: 'no-store' },
      null,
    ).finally(() => {
      pendingConfig = undefined;
    })),
  login: (code: string, redirectUri: string) =>
    request<{ token: import('@ts-core/openid-common').IOpenIdTokenRefreshable }>(
      '/login',
      {
        method: 'POST',
        body: JSON.stringify({ resource: 'KEYCLOAK', data: { codeOrToken: code, redirectUri } }),
        signal: AbortSignal.timeout(15_000),
      },
      null,
    ),
  logout: (token?: string) =>
    token
      ? request<void>(
          '/openId/logoutByRefreshToken',
          { method: 'POST', body: JSON.stringify({ token }), signal: AbortSignal.timeout(10_000) },
          null,
        )
      : Promise.resolve(),
  fileDownload: (id: number, sid = getSession()): Promise<{ url?: string }> =>
    request<{ url?: string }>(`/file/${id}/download`, {}, sid),
  downloadFile: (id: number, sid = getSession()): Promise<Blob> =>
    request<Blob>(`/file/${id}/content`, {}, sid, 'blob'),
  fileText: (id: number, signal?: AbortSignal) => request<{ text: string }>(`/file/${id}/text`, { signal }),
  catalog: async (provider: string, signal?: AbortSignal, sid?: string) => {
    if (!isAllowedProvider(provider)) return [];
    const items: IModelDescription[] = [];
    for (let pageIndex = 0; ; pageIndex++) {
      const page = await request<IPagination<IModelDescription>>(
        `/aimodels?${new URLSearchParams({
          conditions: JSON.stringify({ provider, status: 'ACTIVE' }),
          pageSize: '500',
          pageIndex: String(pageIndex),
        })}`,
        { signal },
        sid,
      );
      items.push(...page.items.filter(isListedModel));
      if (pageIndex + 1 >= page.pages) return items;
    }
  },
  conversationModels: async (signal?: AbortSignal) => {
    const models = await api.catalog('OPEN_ROUTER_CONVERSATION', signal);
    return [...models].sort(
      (a, b) =>
        Number(b.reference.model === DEFAULT_ASSISTANT.model) -
        Number(a.reference.model === DEFAULT_ASSISTANT.model),
    );
  },
  modelDescription: (reference: IModelDescription['reference'], signal?: AbortSignal, sid?: string) =>
    request<IModelDescription>(`/aimodels/details?${new URLSearchParams(reference)}`, { signal }, sid),
  details: (provider: string, signal?: AbortSignal) =>
    request<{ tools?: IToolDescription[] }>(`/aimodel/${encodeURIComponent(provider)}`, { signal }),
  editConversation: async (
    conversation: IConversation,
    changes: {
      fileOutput?: IFileOutputSettings;
      name?: string;
      model?: string;
      options?: IConversation['options'];
      system?: string;
    },
    sid: string,
  ) => {
    const tools = await prepareAllowedTools(changes.options?.tools, (provider) =>
      api.catalog(provider, undefined, sid),
    );
    return request<IConversation>(
      `/conversation/${conversation.id}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          ...changes,
          ...(tools ? { options: { ...changes.options, tools } } : {}),
          model: changes.model ?? conversation.model,
          files: (conversation.files || []).map((f) => f.id),
        }),
      },
      sid,
    );
  },
  progress: async (session: string, signal?: AbortSignal) => {
    try {
      return await request<IConversationProgress | null>(`/task/${encodeURIComponent(session)}`, { signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  conversations: (
    userId: number,
    page: number,
    signal?: AbortSignal,
    status?: string,
    tags?: Array<string>,
    search?: string,
    flags?: Pick<IConversation, 'isFavorite' | 'isArchived'>,
  ) =>
    request<IPagination<IConversation>>(
      `/conversation?${new URLSearchParams({
        pageSize: '24',
        pageIndex: String(page),
        ...(search?.trim() ? { search: search.trim() } : {}),
        sort: JSON.stringify({ createdDate: false, id: false }),
        conditions: JSON.stringify({
          userId,
          ...flags,
          ...(status ? { status } : {}),
          ...(tags?.length ? { tags: { condition: 'INCLUDES_ALL', value: tags } } : {}),
        }),
      })}`,
      { signal },
    ),
  patchConversation: (id: number, flags: Pick<IConversation, 'isFavorite' | 'isArchived'>, sid: string) =>
    request<IConversation>(`/conversation/${id}`, { method: 'PATCH', body: JSON.stringify(flags) }, sid),
  conversation: (id: number, signal?: AbortSignal, sid?: string) =>
    request<IConversation>(`/conversation/${id}`, { signal }, sid),
  createConversation: async (body: IConversationCreate, sid: string) => {
    const tools = await prepareAllowedTools(body.options.tools, (provider) =>
      api.catalog(provider, undefined, sid),
    );
    return request<IConversation>(
      '/conversation',
      {
        method: 'POST',
        body: JSON.stringify({ ...body, options: { ...body.options, ...(tools ? { tools } : {}) } }),
      },
      sid,
    );
  },
  messages: (id: number, page: number, signal?: AbortSignal, sid?: string) =>
    request<IPagination<IConversationMessage>>(
      `/conversation/${id}/message?${new URLSearchParams({
        pageSize: '20',
        pageIndex: String(page),
        conditions: JSON.stringify({ conversationId: id }),
        sort: JSON.stringify({ createdDate: false, id: false }),
      })}`,
      { signal },
      sid,
    ),
  sendMessage: async (id: number, body: IMessageCreate, sid: string) => {
    const conversation = await api.conversation(id, undefined, sid);
    const tools = body.settings?.isToolsDisabled
      ? []
      : await prepareAllowedTools(
          effectiveTools(conversation.options.tools, body.settings?.tools),
          (provider) => api.catalog(provider, undefined, sid),
        );
    return request<IConversationMessage>(
      `/conversation/${id}/message`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(AI_CLIENT_TIMEOUT),
        outcomeHint: 'Проверьте историю перед повторной отправкой.',
        ...generationBody({
          ...body,
          application: body.application ?? generationContext(),
          settings: { ...body.settings, tools: tools ?? [] },
        }),
      },
      sid,
    ).catch((error) => {
      if (sid === getSession() && needsPersonalTopUp(error)) openConversationTopUp(id);
      throw error;
    });
  },
  editGenerationSettings: (
    id: number,
    payer: IConversation['payer'],
    fileOutput: IFileOutputSettings,
    sid: string,
  ) =>
    request<IConversation>(
      `/conversation/${id}`,
      { method: 'PUT', body: JSON.stringify({ payer, fileOutput }) },
      sid,
    ),
  editFileOutput: (id: number, fileOutput: IFileOutputSettings, sid: string) =>
    request<IConversation>(
      `/conversation/${id}`,
      { method: 'PUT', body: JSON.stringify({ fileOutput }) },
      sid,
    ),
  directory: async (path: string) => {
    const result = await request<IPagination<IGnosisFile>>(
      `/file?${new URLSearchParams({ pageSize: '1', pageIndex: '0', conditions: JSON.stringify({ uid: path.split('/').at(-1), type: 'DIRECTORY' }) })}`,
    );
    if (!result.items[0]) throw new Error('Папка недоступна');
    return result.items[0];
  },
  fileTags: (search: string, page: number) =>
    request<IPagination<{ tag: string; count: number }>>(
      `/fileTag?${new URLSearchParams({
        conditions: JSON.stringify(
          search.trim()
            ? {
                tag: {
                  condition: 'CONTAINS',
                  value:
                    search
                      .trim()
                      .normalize('NFC')
                      .replace(/[\\%_]/g, '\\$&') + '%',
                },
              }
            : {},
        ),
        pageIndex: String(page),
        pageSize: '20',
      })}`,
    ),
  mediaFiles: (type: 'IMAGE' | 'VIDEO', page: number, signal?: AbortSignal) =>
    request<IPagination<IGnosisFile>>(
      `/file?${new URLSearchParams({ pageSize: '24', pageIndex: String(page), sort: JSON.stringify({ createdDate: false, id: false }), conditions: JSON.stringify({ type }) })}`,
      { signal },
    ),
  imageFiles: (page: number, signal?: AbortSignal) =>
    request<IPagination<IGnosisFile>>(
      `/file?${new URLSearchParams({ pageSize: '24', pageIndex: String(page), sort: JSON.stringify({ createdDate: false, id: false }), conditions: JSON.stringify({ type: 'IMAGE' }) })}`,
      { signal },
    ),
  fileGroups: async () => {
    const groups = await request<import('../../.gnosis-client/api/group').IGroupListDtoResponse>('/group');
    if (!Array.isArray(groups)) throw new Error('Не удалось получить список команд.');
    return groups;
  },
  fileGroupAdd: (id: number, groupId: number, sid: string) =>
    request<void>(`/file/${id}/group/${groupId}`, { method: 'PUT' }, sid),
  fileGroupRemove: (id: number, groupId: number, sid: string) =>
    request<void>(`/file/${id}/group/${groupId}`, { method: 'DELETE' }, sid),
  browseFiles: (
    page: number,
    directory: string | null,
    search = '',
    type = '',
    tags: string[] = [],
    tagMatch: 'all' | 'any' = 'all',
    signal?: AbortSignal,
    pageSize = 24,
    library?: { groupId?: number; userId?: number },
  ) => {
    const conditions: Record<string, unknown> = {};
    if (library?.groupId) conditions.groupId = library.groupId;
    if (library?.userId) conditions.userId = library.userId;
    if (!search && !tags.length && !library?.groupId)
      conditions.directory = directory || { condition: 'NULL', type: 'STRING', value: null };
    if (search)
      conditions.name = {
        condition: 'CONTAINS',
        type: 'STRING',
        value: `%${search.replace(/[\\%_]/g, '\\$&')}%`,
      };
    if (tags.length)
      conditions.tags = {
        type: 'ARRAY',
        condition: tagMatch === 'all' ? 'INCLUDES_ALL' : 'INCLUDES_ONE_OF',
        value: tags,
      };
    if (type === 'DOCUMENT')
      conditions.mime = [
        'text/plain',
        'text/markdown',
        'text/csv',
        'application/pdf',
        'application/msword',
        'application/json',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ];
    else if (type)
      conditions.mime = { condition: 'CONTAINS', type: 'STRING', value: `${type.toLowerCase()}/%` };

    return request<IPagination<IGnosisFile>>(
      `/file?${new URLSearchParams({ pageSize: String(pageSize), pageIndex: String(page), foldersFirst: 'true', ...(library ? { includeGroupFiles: 'true' } : {}), sort: JSON.stringify({ createdDate: false, id: false }), conditions: JSON.stringify(conditions) })}`,
      { signal },
    );
  },
  createDirectory: (name: string, directory: string | null) =>
    request<IGnosisFile>('/fileDirectory', { method: 'POST', body: JSON.stringify({ name, directory }) }),
  createFileLink: (to: number, directory: string | null) =>
    request<IGnosisFile>('/fileLink', {
      method: 'POST',
      body: JSON.stringify({ to, ...(directory ? { directory } : {}) }),
    }),
  editFile: (
    id: number,
    changes: { name?: string; tags?: string[]; directory?: string | null },
    sid = getSession(),
  ): Promise<IGnosisFile> =>
    request<IGnosisFile>(`/file/${id}`, { method: 'PUT', body: JSON.stringify(changes) }, sid),
  removeFiles: (ids: Array<number>, sid: string): Promise<IFileBatchRemoveResponse> =>
    request<IFileBatchRemoveResponse>(
      '/file/batch-delete',
      { method: 'POST', body: JSON.stringify({ ids }) },
      sid,
    ),
  removeFile: (id: number, sid = getSession()): Promise<void> =>
    request<void>(`/file/${id}`, { method: 'DELETE' }, sid),
  file: (id: number, sid?: string) => request<IGnosisFile>(`/file/${id}`, {}, sid),
  createPreview: (id: number) => request<IPreview>(`/file/${id}/preview`, { method: 'POST' }),
  upload: uploadFile,
};
export function safeMediaUrl(value?: string): string | undefined {
  if (!value) return undefined;
  if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(value)) return value;
  try {
    const u = new URL(value, location.origin);
    return ['http:', 'https:', 'blob:'].includes(u.protocol) ? u.href : undefined;
  } catch {
    return undefined;
  }
}
