import { useRef, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { ResourceScope, ResourceType } from '../../../.gnosis-client/Permission';
import { Modal, ModalFooter } from '../../components/Modal';
import { Media, MediaPreview } from '../../components/MediaPreview';
import { useMediaVisibility } from '../../components/useMediaVisibility';
import { TransactionThumbnail } from '../account/TransactionPreview';
import type { ReactElement } from 'react';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { LoadError } from '../../components/LoadError';
import { api, request } from '../../lib/api';
import type { IPagination, IPaymentTransaction } from '../../lib/types';
import { useAuth } from '../auth/AuthProvider';
import { failureTitles } from '../account/FailureOperation';
import { Fact, OperationDialog } from './OperationDialog';
import type { Generation } from './AdminGenerations';

function generationFileQuery(session: string, id?: number, enabled = true) {
  return {
    queryKey: ['generation-result', session, id],
    enabled: enabled && !!id,
    queryFn: () => api.file(id!, session),
    staleTime: 60000,
    retry: false,
  };
}

export function GenerationThumbnail({
  session,
  ids,
  preview,
}: {
  session: string;
  ids?: number[];
  preview: ReactElement;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const id = ids?.[0];
  const { seen } = useMediaVisibility(frame, !!id, String(id), true);
  const result = useQuery(generationFileQuery(session, id, seen));
  if (!id || !result.data)
    return (
      <div ref={frame} className="transaction-preview">
        {preview}
      </div>
    );
  return <TransactionThumbnail file={result.data} count={ids?.length} preview={preview} management />;
}

export function GenerationDialog({
  session,
  item,
  labels,
  canReadFiles,
  onClose,
}: {
  session: string;
  item: Generation;
  labels: { status: string; owner: string };
  canReadFiles: boolean;
  onClose: () => void;
}) {
  const { hasPermission, canViewStatistics } = useAuth();
  const canRefund = hasPermission(ResourceType.PAYMENT_TRANSACTION, ResourceScope.EXECUTE);
  const canRead = hasPermission(ResourceType.BILLING_RULE, ResourceScope.READ);
  const [open, setOpen] = useState(false);
  const ids = canReadFiles ? (item.fileIds ?? []) : [];
  const results = useQueries({ queries: ids.map((id) => generationFileQuery(session, id)) });
  const files = results.flatMap((result) => (result.data ? [result.data] : []));
  const [previewId, setPreviewId] = useState<number>();
  const preview = files.find((file) => file.id === previewId);
  const covered = !!preview || open;
  const transactionId = item.transactionId ?? item.conversationTransactionId;
  const transaction = useQuery({
    queryKey: ['generation-operation', session, transactionId, canRefund, canRead],
    enabled: open && !!transactionId && canViewStatistics,
    queryFn: async ({ signal }) => {
      const search = new URLSearchParams({
        pageIndex: '0',
        pageSize: '1',
        conditions: JSON.stringify({ id: transactionId }),
      });
      const data = await request<IPagination<IPaymentTransaction>>(
        '/paymentTransaction?' + search,
        { signal },
        session,
      );
      const record = data.items.find((row) => row.id === transactionId);
      if (!record) throw new Error('OPERATION_UNAVAILABLE');
      return record;
    },
    retry: false,
  });
  return (
    <>
      <Modal title="Детали генерации" className="operation-dialog" onClose={onClose}>
        <div className="operation-body">
          <dl className="operation-facts">
            <Fact label="Модель" value={item.model} />
            <Fact label="Статус" value={labels.status} />
            {item.reason && <Fact label="Причина" value={failureTitles[item.reason] ?? 'Ошибка генерации'} />}
            <Fact label="Владелец" value={labels.owner} />
          </dl>
          {canReadFiles ? (
            ids.length ? (
              results.map((result, index) => {
                const id = ids[index];
                if (result.isPending) return <LoadingIndicator key={id} label="Загружаем результат" />;
                if (result.isError)
                  return (
                    <LoadError
                      key={id}
                      title={'Файл №' + id + ' недоступен'}
                      onRetry={() => void result.refetch()}
                    />
                  );
                return (
                  <section key={id} className="operation-calculation">
                    <Media
                      file={result.data}
                      controls
                      muted
                      autoPlay={index === 0 && !covered}
                      isPlaybackDisabled={covered}
                      className="generation-result"
                    />
                  </section>
                );
              })
            ) : (
              <p className="small muted">
                {item.status === 'PROCESSING' ? 'Генерация ещё выполняется.' : 'Сохранённого файла нет.'}
              </p>
            )
          ) : (
            <p className="small muted">Для просмотра результата и промпта нужны права на чтение файлов.</p>
          )}
          {open && transaction.isError && (
            <LoadError title="Не удалось загрузить операцию" onRetry={() => void transaction.refetch()} />
          )}
        </div>
        {(files.length > 0 || !!transactionId) && (
          <ModalFooter className="account-form-actions">
            {files.map((file, index) => (
              <button key={file.id} type="button" className="button" onClick={() => setPreviewId(file.id)}>
                {files.length === 1 ? 'Результат' : 'Результат ' + (index + 1)}
              </button>
            ))}
            {transactionId && (
              <button
                type="button"
                className="button primary"
                disabled={transaction.isFetching}
                onClick={() => setOpen(true)}
              >
                {item.conversationTransactionId ? 'Оплата беседы' : 'Операция'}
              </button>
            )}
          </ModalFooter>
        )}
      </Modal>
      {preview && (
        <MediaPreview file={preview} files={files} management onClose={() => setPreviewId(undefined)} />
      )}
      {open && transaction.data && (
        <OperationDialog
          session={session}
          canRefund={canRefund}
          canRead={canRead}
          item={transaction.data}
          conversationPayment={!!item.conversationTransactionId}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
