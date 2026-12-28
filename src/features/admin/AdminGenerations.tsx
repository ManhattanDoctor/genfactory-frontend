import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AudioLines, Clapperboard, FileText, Image, Layers } from 'lucide-react';
import type { IManagementGeneration } from '../../../.gnosis-client/api/task/IManagementGeneration';
import { ResourceScope, ResourceType } from '../../../.gnosis-client/Permission';
import { TimePeriod } from '../../../.gnosis-client/coin/TimePeriod';
import { DetailsToggle } from '../../components/DetailsToggle';
import { PreviewPlaceholder } from '../../components/FilePlaceholder';
import { SectionHeading } from '../../components/SectionHeading';
import { SelectControl, DateControl } from '../../components/SelectControl';
import { Pagination } from '../../components/Pagination';
import { LoadingRows } from '../../components/Skeleton';
import { LoadError } from '../../components/LoadError';
import { ListEmpty } from '../../components/ListEmpty';
import { request } from '../../lib/api';
import type { IPagination } from '../../lib/types';
import { useAuth } from '../auth/AuthProvider';
import { transactionAmount } from '../account/transactions';
import { statisticsPeriod } from '../account/statisticsPeriod';
import { AccountTargetFields, type AccountTarget } from './AccountTarget';
import { operationDate } from './OperationDialog';
import { GenerationDialog, GenerationThumbnail } from './GenerationDialog';

export type Generation = Omit<IManagementGeneration, 'createdDate'> & { createdDate: string };
const kinds = { IMAGE: 'Изображение', VIDEO: 'Видео', TEXT: 'Текст', AUDIO: 'Аудио', OTHER: 'Другое' };
const icons = { IMAGE: Image, VIDEO: Clapperboard, TEXT: FileText, AUDIO: AudioLines, OTHER: Layers };
const states = { PROCESSING: 'В работе', SUCCEEDED: 'Завершено', FAILED: 'Ошибка', CANCELLED: 'Отменено' };

function generationLabel(item: Generation) {
  const owner = item.userId ? 'Пользователь №' + item.userId : 'Пользователь удалён';
  return {
    owner: item.groupId ? owner + ' · Команда №' + item.groupId : owner,
    status: states[item.status],
    kind: kinds[item.type],
    amount: item.conversationTransactionId
      ? 'В беседе'
      : item.amount != null && item.coinId
        ? transactionAmount(item.amount, item.coinId)
        : item.status === 'PROCESSING'
          ? '—'
          : 'Нет списания',
  };
}

export function AdminGenerations({ session }: { session: string }) {
  const { hasPermission, canViewStatistics } = useAuth();
  const canRead = hasPermission(ResourceType.FILE, ResourceScope.READ);
  const [target, setTarget] = useState<AccountTarget>({});
  const empty = { from: '', to: '', model: '', operationId: '', status: '', type: '' };
  const [filters, setFilters] = useState(empty);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Generation>();
  function change(key: keyof typeof empty, value: string) {
    setFilters({ ...filters, [key]: value });
    setPage(0);
  }
  const { from, to, model, operationId, status, type } = filters;
  const error =
    from && to && from > to
      ? 'Дата окончания должна быть не раньше даты начала.'
      : target.user?.input.trim() && !target.user.id
        ? 'Выберите пользователя.'
        : target.group?.input.trim() && !target.group.id
          ? 'Выберите команду.'
          : '';
  const search = new URLSearchParams({ pageIndex: String(page), pageSize: '20' });
  for (const [key, value] of Object.entries({
    userId: target.user?.id,
    groupId: target.group?.id,
    model: model.trim(),
    operationId: operationId.trim(),
    status,
    type,
  })) {
    if (value) search.set(key, String(value));
  }
  for (const key of ['from', 'to'] as const) {
    if (filters[key])
      search.set(
        key,
        statisticsPeriod(TimePeriod.DAY, 0, new Date(filters[key] + 'T12:00:00Z'))[key].toISOString(),
      );
  }
  const query = useQuery({
    queryKey: ['admin-generations', session, canRead, search.toString()],
    enabled: canViewStatistics && !error,
    queryFn: ({ signal }) =>
      request<IPagination<Generation>>('/management/generation?' + search, { signal }, session),
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => item.status === 'PROCESSING') ? 10000 : false,
  });
  const filtered = Object.values(filters).some(Boolean) || !!target.user?.input || !!target.group?.input;
  const current =
    selected &&
    (query.data?.items.find((i) => i.operationId === selected.operationId && i.userId === selected.userId) ??
      selected);
  if (!canViewStatistics) return null;
  return (
    <>
      <section className="account-card account-list-card balance-history admin-operations admin-generations">
        <header className="account-list-header">
          <SectionHeading>Генерации</SectionHeading>
          <button
            className="button"
            disabled={!filtered}
            onClick={() => {
              setFilters(empty);
              setTarget({});
              setPage(0);
            }}
          >
            Сбросить фильтры
          </button>
        </header>
        <div className="action-filters">
          <AccountTargetFields
            history
            session={session}
            value={target}
            onChange={(v) => {
              setTarget(v);
              setPage(0);
            }}
          />
          <label className="setting-field">
            <span>Модель</span>
            <input
              type="search"
              className="input"
              placeholder="Название модели"
              value={model}
              maxLength={128}
              onChange={(e) => change('model', e.target.value)}
            />
          </label>
          <label className="setting-field">
            <span>Номер операции</span>
            <input
              type="search"
              className="input"
              value={operationId}
              maxLength={160}
              onChange={(e) => change('operationId', e.target.value)}
            />
          </label>
          <label className="setting-field">
            <span>Тип</span>
            <SelectControl value={type} onChange={(e) => change('type', e.target.value)}>
              <option value="">Все типы</option>
              {Object.entries(kinds).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </SelectControl>
          </label>
          <label className="setting-field">
            <span>Статус</span>
            <SelectControl value={status} onChange={(e) => change('status', e.target.value)}>
              <option value="">Все статусы</option>
              {Object.entries(states).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </SelectControl>
          </label>
          <label className="setting-field">
            <span>Дата начала</span>
            <DateControl className="input" value={from} onChange={(e) => change('from', e.target.value)} />
          </label>
          <label className="setting-field">
            <span>Дата окончания</span>
            <DateControl className="input" value={to} onChange={(e) => change('to', e.target.value)} />
          </label>
        </div>
        {error ? (
          <p role="alert" className="inline-error">
            {error}
          </p>
        ) : query.isPending ? (
          <LoadingRows label="Загружаем генерации…" />
        ) : query.isError ? (
          <LoadError title="Не удалось загрузить генерации" onRetry={() => void query.refetch()} />
        ) : !query.data.items.length ? (
          <ListEmpty title={filtered ? 'Ничего не найдено' : 'Пока нет генераций'} />
        ) : (
          <>
            <ol className="transaction-list">
              {query.data.items.map((item) => {
                const { kind, owner, amount, status } = generationLabel(item);
                return (
                  <li className="transaction-row" key={item.userId + ':' + item.operationId}>
                    <div className="transaction-main">
                      <DetailsToggle
                        id={item.operationId}
                        label={'Детали генерации ' + item.operationId}
                        dialog
                        onClick={() => setSelected(item)}
                      />
                      <GenerationThumbnail
                        session={session}
                        ids={canRead ? item.fileIds : undefined}
                        preview={<PreviewPlaceholder icon={icons[item.type]} label={kind} />}
                      />
                      <div className="transaction-info">
                        <div>
                          <h3>{item.model}</h3>
                          <p className="small muted">
                            {kind} · <time dateTime={item.createdDate}>{operationDate(item)}</time>
                          </p>
                          <p className="small muted">{owner}</p>
                        </div>
                      </div>
                      <div className="transaction-amount">
                        <strong>{amount}</strong>
                        <span>{status}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            <Pagination page={page} pages={query.data.pages} setPage={setPage} />
          </>
        )}
      </section>
      {current && (
        <GenerationDialog
          session={session}
          item={current}
          labels={generationLabel(current)}
          canReadFiles={canRead}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
