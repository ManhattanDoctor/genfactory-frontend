import type { IGroupGetDtoResponse as Team } from '../../../.gnosis-client/api/group';
import type { QueryClient } from '@tanstack/react-query';
import type {
  IConversation,
  IInitResponse,
  ISessionGroup,
  IPagination,
  ITaskExecution,
  TaskEstimate,
  ITaskFinished,
} from '../../lib/types';
import { transactionAmount } from '../account/transactions';
import { showNotification } from '../../components/Notification';
import { refreshFilePreview } from './filePreviewRefresh';
import { matchesRefresh, refreshTargets, taskConversationId, type RefreshTarget } from './refreshTargets';
import { observeTabReturn } from './tabRefresh';

type RealtimeItem = Partial<Omit<ITaskExecution, 'id'>> &
  Partial<Pick<IConversation, 'name' | 'isFavorite' | 'isArchived'>> & {
    id?: number | string;
    status?: string;
  };

export interface IRealtimeEvent {
  uid?: string;
  name?: string;
  data?: {
    id?: number | string;
    amount?: string;
    coinId?: string;
    groupId?: number;
    session?: string;
    item?: RealtimeItem;
    result?: string;
    fileIds?: number[];
    error?: ITaskFinished['error'] & { status?: number };
  };
}

function isTaskExecution(item: RealtimeItem | undefined): item is ITaskExecution {
  return (
    typeof item?.id === 'string' && typeof item.model === 'string' && typeof item.createdDate === 'string'
  );
}

const modelResources = [
  'model-catalog',
  'models',
  'conversation-models',
  'video-analysis-models',
  'content-studio-models',
  'generation-models',
  'audio-models',
  'audio-tools',
  'retained-model',
];
const resources = [
  ...modelResources,
  'account',
  'groups',
  'conversation',
  'conversations',
  'messages',
  'agent-messages',
  'prompt-messages',
  'active-jobs',
  'active-tasks',
  'files',
  'artifacts',
  'file-preview',
  'transactions',
  'group-transactions',
  'group-invitations',
  'transaction-results',
  'conversation-progress',
];

/** Session-scoped cache updates and reconciliation policy, independent of React. */
export class QueryRefreshService {
  private readonly notifiedMemberships = new Set<number>();
  private readonly recentEvents = new Set<string>();
  private readonly pending = new Map<string, RefreshTarget>();
  private readonly previewRequests = new Set<number>();
  private timer?: ReturnType<typeof setTimeout>;
  private fallback?: ReturnType<typeof setInterval>;
  private nextRefresh = 0;
  private disposed = false;
  private started = false;
  private connected = false;
  private shouldRefreshOnConnect = false;
  private groupsMayBeStale = false;
  private stopObserving?: () => void;

  public constructor(
    private readonly client: QueryClient,
    private readonly userId: number,
    private readonly isCurrent: () => boolean,
    private readonly session?: string,
  ) {}

  public start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.stopObserving = observeTabReturn(this.refreshVisible, () => this.connected);
    window.addEventListener('online', this.refreshVisible);
    window.addEventListener('pageshow', this.onPageShow);
    this.setConnected(false);
  }

  public setConnected(connected: boolean): void {
    if (this.disposed) return;
    const reconnected = connected && !this.connected && this.shouldRefreshOnConnect;
    if (!connected && this.connected) this.groupsMayBeStale = true;
    this.connected = connected;
    if (connected) {
      clearInterval(this.fallback);
      this.fallback = undefined;
      if (reconnected) this.schedule([...resources, 'task-estimate']);
      this.groupsMayBeStale = false;
      this.shouldRefreshOnConnect = true;
    } else if (this.started && !this.fallback) {
      this.fallback = setInterval(() => {
        this.shouldRefreshOnConnect = true;
        this.refreshVisible();
      }, 15000);
    }
  }

  public roomJoined(room: string): void {
    const id = taskConversationId(room);
    if (id)
      this.schedule(
        ['conversation', 'messages', 'agent-messages', 'prompt-messages', 'conversation-progress'],
        id,
      );
  }

  public schedule(keys = resources, conversationId?: unknown, fileId?: unknown): void {
    const affected = keys.includes('files') || keys.includes('conversations') ? [...keys, 'artifacts'] : keys;
    this.enqueue(refreshTargets(affected, conversationId, fileId));
  }

  private updateGroup(id: unknown, snapshot: unknown, added = false): void {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
      this.schedule(['groups']);
      return;
    }
    const group = snapshot as Partial<Team> | undefined;
    const complete =
      group?.id === id &&
      typeof group.name === 'string' &&
      typeof group.budget === 'string' &&
      typeof group.coinId === 'string' &&
      typeof group.ownerId === 'number' &&
      group.member?.userId === this.userId &&
      Array.isArray(group.members);
    const detailKey = ['groups', this.userId, id];
    const listKey = ['groups', this.userId];
    const detail = this.client.getQueryState<Team>(detailKey);
    const list = this.client.getQueryState<ISessionGroup[]>(listKey);
    if (
      added &&
      group?.member?.userId === this.userId &&
      group.ownerId !== this.userId &&
      group.name &&
      !(Array.isArray(list?.data) && list.data.some((team) => team.id === id)) &&
      !this.notifiedMemberships.has(id)
    ) {
      this.notifiedMemberships.add(id);
      showNotification(`Вас добавили в команду «${group.name}»`);
    }
    if (!added && (!complete || detail?.data?.budget !== group.budget))
      this.enqueue([{ resource: 'group-transactions', id }]);
    if (detail) {
      if (complete && detail.fetchStatus === 'idle') this.client.setQueryData(detailKey, group);
      else this.enqueue([{ resource: 'groups', id }]);
    }
    if (list) {
      if (
        complete &&
        list.fetchStatus === 'idle' &&
        !list.isInvalidated &&
        Array.isArray(list.data) &&
        (added || list.data.some((item) => item.id === id))
      ) {
        const { members, ...summary } = group;
        summary.memberCount ??= members?.length || undefined;
        this.client.setQueryData(
          listKey,
          list.data.some((item) => item.id === id)
            ? list.data.map((item) => (item.id === id ? summary : item))
            : [...list.data, summary],
        );
      } else this.enqueue([{ resource: 'group-list' }]);
    }
  }

  private removeGroup(id: unknown): void {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
      this.schedule(['groups']);
      return;
    }
    this.notifiedMemberships.delete(id);
    const key = ['groups', this.userId];
    const list = this.client.getQueryState<Team[]>(key);
    if (Array.isArray(list?.data) && list.fetchStatus === 'idle' && !list.isInvalidated)
      this.client.setQueryData(
        key,
        list.data.filter((team) => team.id !== id),
      );
    else this.enqueue([{ resource: 'group-list' }]);
    this.enqueue([{ resource: 'groups', id }]);
  }

  private updateAccountBalance(data: unknown): void {
    const balances = Object.fromEntries(
      Object.entries(data && typeof data === 'object' && !Array.isArray(data) ? data : {}).filter(
        ([coin, value]) =>
          /^[A-Z][A-Z0-9_]*$/.test(coin) && typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value),
      ),
    ) as Record<string, string>;
    const key = ['account', this.session];
    const account = this.client.getQueryState<IInitResponse>(key);
    if (!Object.keys(balances).length || !account?.data || account.fetchStatus === 'fetching') {
      this.schedule(['account', 'transactions']);
      return;
    }
    this.client.setQueryData<IInitResponse>(key, {
      ...account.data,
      balances: { ...account.data.balances, ...balances },
    });
    this.schedule(['transactions']);
  }

  public receive(event: IRealtimeEvent): void {
    if (this.disposed || !this.isCurrent()) return;
    const { uid, name = '', data = {} } = event || {};
    // The same transport event can arrive through both the user room and the conversation room.
    if (uid) {
      if (this.recentEvents.has(uid)) return;
      this.recentEvents.add(uid);
      if (this.recentEvents.size > 256) this.recentEvents.delete(this.recentEvents.values().next().value!);
    }
    if (
      name === 'ConversationErroredEvent' &&
      typeof data.id === 'number' &&
      Number.isSafeInteger(data.id) &&
      data.id > 0
    ) {
      this.client.setQueryData(['conversation-error', this.userId, data.id], data.error ?? null);
    }
    if (
      (name === 'ConversationChangedEvent' && ['LOADING', 'LOADED'].includes(data.item?.status || '')) ||
      name === 'ConversationClearedEvent' ||
      name === 'ConversationRemovedEvent'
    ) {
      this.client.setQueryData(['conversation-error', this.userId, data.id], null);
    }
    const progressId = name === 'TaskProgressedEvent' ? taskConversationId(data.session) : undefined;
    if (progressId) {
      this.client.setQueryData(['conversation-progress', this.userId, progressId], {
        value: data,
        at: Date.now(),
      });
      return;
    }
    const item = data.item;
    const taskKey = ['active-tasks', this.userId];
    const taskState = this.client.getQueryState<ITaskExecution[]>(taskKey);
    const hasTaskSnapshot = taskState?.data !== undefined && taskState.fetchStatus === 'idle';
    if (name === 'TaskStartedEvent' && isTaskExecution(item) && item.id === data.id) {
      this.client.setQueryData<ITaskExecution[]>(taskKey, (previous) => [
        ...(previous || []).filter((previousItem) => previousItem.id !== data.id),
        item,
      ]);
    }
    if (name === 'TaskFinishedEvent' && typeof data.id === 'string') {
      this.client.setQueryData<ITaskExecution[]>(taskKey, (previous) =>
        (previous || []).filter((item) => item.id !== data.id),
      );
      const result = data.result;
      if (
        isTaskExecution(item) &&
        item.id === data.id &&
        (result === 'COMPLETED' || result === 'FAILED' || result === 'CANCELLED')
      ) {
        const notice: ITaskFinished = {
          id: data.id,
          item,
          result,
          fileIds: data.fileIds,
          error: data.error,
        };
        this.client.setQueryData<ITaskFinished[]>(['task-notices', this.userId], (previous) =>
          [notice, ...(previous || []).filter((previousItem) => previousItem.id !== notice.id)].slice(0, 8),
        );
      }
    }
    if (name === 'AiModelChangedEvent') this.schedule(modelResources);
    else if (
      name === 'ConversationChangedEvent' &&
      item &&
      Object.keys(item).length > 0 &&
      Object.keys(item).every((key) => ['name', 'isFavorite', 'isArchived'].includes(key))
    ) {
      const jobs = this.client.getQueryState<IPagination<IConversation>>(['active-jobs', this.userId]);
      // A metadata edit cannot move a conversation into the list filtered by LOADING.
      const refreshJobs =
        jobs &&
        (jobs.fetchStatus !== 'idle' ||
          jobs.isInvalidated ||
          !jobs.data ||
          typeof data.id !== 'number' ||
          jobs.data.items.some((job) => job.id === data.id));
      this.schedule(['conversation', 'conversations', ...(refreshJobs ? ['active-jobs'] : [])], data.id);
    } else if (name.startsWith('Conversation'))
      this.schedule(
        ['conversation', 'conversations', 'messages', 'agent-messages', 'prompt-messages', 'active-jobs'],
        data.id,
      );
    else if (
      name === 'FilePreviewChangedEvent' &&
      typeof data.id === 'number' &&
      Number.isSafeInteger(data.id) &&
      data.id > 0
    )
      this.schedule(
        ['file-preview-update', 'task-estimate', 'conversation-covers', 'artifacts'],
        undefined,
        data.id,
      );
    else if (name === 'GroupInvitationsChangedEvent' && typeof data.id === 'number')
      this.enqueue([{ resource: 'group-invitations', id: data.id }]);
    else if (name === 'GroupChangedEvent') this.updateGroup(data.id, item);
    else if (name === 'GroupAddedEvent' || name === 'GroupRemovedEvent' || name === 'FileGroupChangedEvent') {
      if (name === 'GroupAddedEvent') this.updateGroup(data.id, data, true);
      if (name === 'GroupRemovedEvent') this.removeGroup(data.id);
      this.schedule(
        [
          'files',
          'file-preview',
          'messages',
          'agent-messages',
          'prompt-messages',
          'conversation',
          'conversation-covers',
        ],
        undefined,
        name === 'FileGroupChangedEvent' ? data.id : undefined,
      );
    } else if (name === 'FileAddedEvent') this.schedule(['files']);
    else if (name.startsWith('File'))
      this.schedule(['files', 'file-preview', 'conversation-covers'], undefined, data.id);
    else if (name === 'PaymentRefundedEvent') {
      this.schedule([
        'account',
        'transactions',
        'groups',
        'group-transactions',
        'management-statistics',
        'admin-operations',
      ]);
      if (data.amount && data.coinId) {
        const wallet = data.groupId ? 'счёт команды №' + data.groupId : 'личный счёт';
        showNotification('Вернули ' + transactionAmount(data.amount, data.coinId, true) + ' на ' + wallet);
      }
    } else if (name === 'CoinBalanceChangedEvent') this.updateAccountBalance(data);
    else if (name === 'TaskStartedEvent' || name === 'TaskFinishedEvent') {
      const conversationId = taskConversationId(data.session ?? data.item?.session);
      const canUpdateTask = hasTaskSnapshot && isTaskExecution(item) && item.id === data.id;
      this.schedule(
        [
          ...(conversationId
            ? [
                'conversation',
                'messages',
                'agent-messages',
                'prompt-messages',
                'conversation-progress',
                'conversations',
                'active-jobs',
              ]
            : []),
          ...(canUpdateTask ? [] : ['active-tasks']),
          ...(name === 'TaskFinishedEvent' ? ['transactions', 'transaction-results', 'files'] : []),
        ],
        conversationId,
      );
    }
  }

  public enqueue = (targets: RefreshTarget[]): void => {
    if (this.disposed || !this.isCurrent()) return;
    for (const target of targets) this.pending.set(`${target.resource}:${target.id ?? '*'}`, target);
    if (this.timer || !this.pending.size) return;
    this.timer = setTimeout(this.flush, Math.max(250, this.nextRefresh - Date.now()));
  };

  private flush = (): void => {
    this.timer = undefined;
    if (this.disposed || !this.isCurrent()) {
      this.pending.clear();
      return;
    }
    this.nextRefresh = Date.now() + 5000;
    const queued = [...this.pending.values()];
    this.pending.clear();
    const targets = queued.filter((target) => target.resource !== 'file-preview-update');
    for (const target of queued.filter((target) => target.resource === 'file-preview-update')) {
      if (!this.session || !target.id) continue;
      if (this.previewRequests.has(target.id) || this.previewRequests.size >= 3) {
        this.enqueue([target]);
        continue;
      }
      const id = target.id;
      this.previewRequests.add(id);
      void refreshFilePreview(
        this.client,
        this.userId,
        id,
        this.session,
        () => !this.disposed && this.isCurrent(),
      )
        .then((updated) => {
          if (!updated) this.enqueue([target]);
        })
        .catch(() =>
          this.enqueue(
            refreshTargets(
              ['files', 'file-preview', 'messages', 'agent-messages', 'prompt-messages'],
              undefined,
              id,
            ),
          ),
        )
        .finally(() => this.previewRequests.delete(id));
    }
    const fetching = this.client.getQueryCache().findAll({
      predicate: (query) =>
        query.state.fetchStatus === 'fetching' && matchesRefresh(query.queryKey, targets, this.userId),
    });
    // A change received during a fetch must be reconciled after it finishes.
    // Do not cancel the fetch, or discard the event when that fetch succeeds.
    this.enqueue(
      targets.filter((target) =>
        fetching.some((query) => matchesRefresh(query.queryKey, [target], this.userId)),
      ),
    );
    void this.client.invalidateQueries(
      {
        predicate: (query) =>
          !fetching.includes(query) && matchesRefresh(query.queryKey, targets, this.userId),
      },
      { cancelRefetch: false },
    );
  };

  private refreshVisible = (): void => {
    if (this.disposed || !this.isCurrent() || document.hidden || !navigator.onLine) return;
    if (!this.connected) {
      const estimates = refreshTargets(['task-estimate']);
      void this.client.refetchQueries(
        {
          type: 'active',
          queryKey: ['task-estimate', this.userId],
          predicate: (query) => {
            const estimate = query.state.data as TaskEstimate | undefined;
            return (
              query.state.fetchStatus === 'idle' &&
              estimate?.status === 'UNAVAILABLE' &&
              matchesRefresh(query.queryKey, estimates, this.userId)
            );
          },
        },
        { cancelRefetch: false },
      );
    }
    this.schedule(
      resources.filter((key) => (key !== 'groups' || this.groupsMayBeStale) && !modelResources.includes(key)),
    );
    this.groupsMayBeStale = false;
  };

  private onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted) this.refreshVisible();
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.recentEvents.clear();
    clearTimeout(this.timer);
    clearInterval(this.fallback);
    this.pending.clear();
    this.stopObserving?.();
    if (this.started) {
      window.removeEventListener('online', this.refreshVisible);
      window.removeEventListener('pageshow', this.onPageShow);
    }
  }
}
