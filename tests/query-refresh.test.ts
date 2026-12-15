import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { QueryRefreshService } from '../src/features/realtime/QueryRefreshService';
import { refreshTargets } from '../src/features/realtime/refreshTargets';
import { ApiError, retryQuery } from '../src/lib/api';

describe('generation refresh queue', () => {
  const cleanup: Array<() => void> = [];
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup.splice(0).forEach((dispose) => dispose());
    vi.useRealTimers();
  });
  function observe(client: QueryClient, key: readonly unknown[], queryFn = vi.fn(async () => 'fresh')) {
    client.setQueryData(key, 'initial');
    const observer = new QueryObserver(client, { queryKey: key, queryFn, staleTime: Infinity });
    cleanup.push(observer.subscribe(() => {}));
    return queryFn;
  }
  function setup(isCurrent = (): boolean => true) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const queue = new QueryRefreshService(client, 7, isCurrent);
    cleanup.push(() => {
      queue.dispose();
      client.clear();
    });
    return { client, queue };
  }
  it('refreshes only video estimates using the processed source file in this account', async () => {
    const { client, queue } = setup();
    const key = (id: number, userId = 7, referenceMode = 'references', model = 'OPEN_ROUTER_VIDEO') => [
      'task-estimate',
      userId,
      { model, task: { referenceMode, references: [{ type: 'FILE', id }] } },
    ];
    const estimate = observe(client, key(12));
    const unrelated = [
      observe(client, key(13)),
      observe(client, key(12, 8)),
      observe(client, key(12, 7, 'frames')),
      observe(client, key(12, 7, 'references', 'OPEN_ROUTER_IMAGE')),
    ];
    queue.receive({ name: 'FilePreviewChangedEvent', data: { id: 12 } });
    queue.receive({ name: 'FilePreviewChangedEvent', data: { id: 12 } });
    await vi.advanceTimersByTimeAsync(250);
    expect(estimate).toHaveBeenCalledTimes(1);
    for (const other of unrelated) expect(other).not.toHaveBeenCalled();
  });

  it('rechecks an unavailable estimate if the file became ready during the first request', async () => {
    const { client, queue } = setup();
    const queryKey = [
      'task-estimate',
      7,
      {
        model: 'OPEN_ROUTER_VIDEO',
        task: { references: [{ type: 'FILE', id: 12 }] },
      },
    ];
    let finish!: (value: { status: string }) => void;
    const queryFn = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue({ status: 'ESTIMATED', total: { amount: '43', coinId: 'RUB' } });
    const observer = new QueryObserver(client, { queryKey, queryFn, staleTime: 60_000 });
    cleanup.push(observer.subscribe(() => {}));
    queue.receive({ name: 'FilePreviewChangedEvent', data: { id: 12 } });
    await vi.advanceTimersByTimeAsync(250);
    expect(queryFn).toHaveBeenCalledTimes(1);
    finish({ status: 'UNAVAILABLE' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.getQueryData(queryKey)).toMatchObject({ status: 'ESTIMATED' });
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('processes the same transport event once across rooms and accepts subsequent events', () => {
    const { queue } = setup();
    const schedule = vi.spyOn(queue, 'schedule');
    const event = { uid: 'first', name: 'FileAddedEvent', data: { id: 12 } };
    queue.receive(event);
    queue.receive({ ...event });
    queue.receive({ ...event, uid: 'second' });
    expect(schedule).toHaveBeenCalledTimes(2);
  });
  it('refreshes active jobs on a rename only when the conversation is in the running list', async () => {
    const { client, queue } = setup();
    const jobs = observe(client, ['active-jobs', 7]);
    client.setQueryData(['active-jobs', 7], { items: [{ id: 15 }] });
    const messages = observe(client, ['messages', 7, 12]);
    const item = { name: 'Новое название' };
    queue.receive({ name: 'ConversationChangedEvent', data: { id: 12, item } });
    await vi.advanceTimersByTimeAsync(250);
    expect(jobs).not.toHaveBeenCalled();
    expect(messages).not.toHaveBeenCalled();
    queue.receive({ name: 'ConversationChangedEvent', data: { id: 15, item } });
    await vi.advanceTimersByTimeAsync(5000);
    expect(jobs).toHaveBeenCalledTimes(1);
  });

  it('merges hundreds of events and all completion sources into one refresh per query', async () => {
    const { client, queue } = setup();
    const files = observe(client, ['files', 7, 0]);
    const artifacts = observe(client, ['artifacts', 7, 0]);
    for (let i = 0; i < 300; i++) queue.enqueue(refreshTargets(['files', 'artifacts']));
    await vi.advanceTimersByTimeAsync(250);
    expect(files).toHaveBeenCalledTimes(1);
    expect(artifacts).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 300; i++) queue.enqueue(refreshTargets(['files', 'artifacts']));
    await vi.advanceTimersByTimeAsync(4999);
    expect(files).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(files).toHaveBeenCalledTimes(2);
    expect(artifacts).toHaveBeenCalledTimes(2);
  });
  it('preserves changes to different conversations without fetching unrelated messages', async () => {
    const { client, queue } = setup();
    const first = observe(client, ['messages', 7, 101]);
    const second = observe(client, ['messages', 7, 102]);
    const unrelated = observe(client, ['messages', 7, 103]);
    queue.enqueue(refreshTargets(['messages'], 101));
    queue.enqueue(refreshTargets(['messages'], 102));
    await vi.advanceTimersByTimeAsync(250);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(unrelated).not.toHaveBeenCalled();
  });
  it('keeps a slow request alive and reconciles events received while it was fetching', async () => {
    const { client, queue } = setup();
    let resolve!: (value: string) => void;
    let aborted = false;
    const queryFn = vi.fn(({ signal }: { signal: AbortSignal }): Promise<string> => {
      signal.addEventListener('abort', () => {
        aborted = true;
      });
      return new Promise<string>((done) => {
        resolve = done;
      });
    });
    client.setQueryData(['files', 7], 'old');
    const observer = new QueryObserver(client, { queryKey: ['files', 7], queryFn });
    cleanup.push(observer.subscribe(() => {}));
    queue.enqueue(refreshTargets(['files']));
    await vi.advanceTimersByTimeAsync(250);
    expect(aborted).toBe(false);
    expect(queryFn).toHaveBeenCalledTimes(1);
    resolve('snapshot before event');
    await vi.advanceTimersByTimeAsync(5000);
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(aborted).toBe(false);
    resolve('snapshot after event');
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.getQueryData(['files', 7])).toBe('snapshot after event');
    expect(queryFn).toHaveBeenCalledTimes(2);
  });
  it('applies a group snapshot to the detail and list without refreshing unrelated resources', async () => {
    const { client, queue } = setup();
    const group = {
      id: 4,
      name: 'Team',
      ownerId: 7,
      coinId: 'RUB',
      budget: '0',
      member: { userId: 7 },
      members: [],
    };
    const queries = [
      ['groups', 7, 4],
      ['groups', 7],
      ['files', 7],
      ['messages', 7, 5],
    ].map((key) => observe(client, key));
    client.setQueryData(['groups', 7], [group]);
    const item = { ...group, memberCount: 3, budget: '15.50' };
    queue.receive({ name: 'GroupChangedEvent', data: { id: 4, item } });
    await vi.advanceTimersByTimeAsync(250);
    expect(client.getQueryData(['groups', 7, 4])).toEqual(item);
    const { members, ...summary } = item;
    expect(client.getQueryData(['groups', 7])).toEqual([summary]);
    queries.forEach((query) => expect(query).not.toHaveBeenCalled());
  });

  it('applies membership additions and removals without fetching the list or other team details', async () => {
    const { client, queue } = setup();
    const list = observe(client, ['groups', 7]);
    const other = observe(client, ['groups', 7, 9]);
    client.setQueryData(['groups', 7], []);
    const group = {
      id: 4,
      name: 'Team',
      ownerId: 7,
      budget: '10',
      coinId: 'RUB',
      members: [],
      member: { userId: 7 },
    };
    queue.receive({ name: 'GroupAddedEvent', data: group });
    queue.receive({ name: 'GroupAddedEvent', data: group });
    const { members, ...summary } = group;
    expect(client.getQueryData(['groups', 7])).toEqual([summary]);
    queue.receive({ name: 'GroupRemovedEvent', data: { id: 4 } });
    expect(client.getQueryData(['groups', 7])).toEqual([]);
    await vi.advanceTimersByTimeAsync(250);
    expect(list).not.toHaveBeenCalled();
    expect(other).not.toHaveBeenCalled();
  });

  it('reconciles an incomplete group event only for the affected team and list', async () => {
    const { client, queue } = setup();
    const list = observe(client, ['groups', 7]);
    const detail = observe(client, ['groups', 7, 4]);
    const other = observe(client, ['groups', 7, 5]);
    const files = observe(client, ['files', 7]);
    queue.receive({ name: 'GroupChangedEvent', data: { id: 4 } });
    await vi.advanceTimersByTimeAsync(250);
    expect(list).toHaveBeenCalledTimes(1);
    expect(detail).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    expect(files).not.toHaveBeenCalled();
  });

  it('marks inactive pages stale without loading them in the background', async () => {
    const { client, queue } = setup();
    client.setQueryData(['files', 7, 1], 'cached page');
    const files = observe(client, ['files', 7, 0]);
    queue.enqueue(refreshTargets(['files']));
    await vi.advanceTimersByTimeAsync(250);
    expect(files).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(['files', 7, 1])?.isInvalidated).toBe(true);
    expect(client.isFetching()).toBe(0);
  });
  it('drops queued refreshes on logout and disposal', async () => {
    let current = true;
    const { client, queue } = setup(() => current);
    const files = observe(client, ['files', 7]);
    queue.enqueue(refreshTargets(['files']));
    current = false;
    await vi.advanceTimersByTimeAsync(250);
    expect(files).not.toHaveBeenCalled();
    current = true;
    queue.enqueue(refreshTargets(['files']));
    queue.dispose();
    await vi.advanceTimersByTimeAsync(10000);
    expect(files).not.toHaveBeenCalled();
  });
  it('does not retry rate limits or access errors and keeps one retry for transient read errors', () => {
    for (const status of [401, 403, 429])
      expect(retryQuery(0, new ApiError('unavailable', status))).toBe(false);
    expect(retryQuery(0, new ApiError('unavailable', 503))).toBe(true);
    expect(retryQuery(1, new ApiError('unavailable', 503))).toBe(false);
  });
});
