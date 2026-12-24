import { ListEmpty } from '../../components/ListEmpty';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MathUtil } from '@ts-core/common';
import type { CoinRate } from '../../../.gnosis-client/coin/CoinRate';
import { Modal, ModalFooter } from '../../components/Modal';
import { SectionHeading } from '../../components/SectionHeading';
import { Pagination } from '../../components/Pagination';
import { LoadError } from '../../components/LoadError';
import { LoadingRows } from '../../components/Skeleton';
import { showNotification } from '../../components/Notification';
import { formatDecimalAmount } from '../../lib/formatNumber';
import type { GenfactoryClient } from './GenfactoryClient';

type RateSource = { session: string; client: GenfactoryClient };

function useRates({ session, client }: RateSource, pageIndex = 0) {
  return useQuery({
    queryKey: ['coin-rates', session, pageIndex],
    queryFn: () => client.coinRateList({ pageIndex, pageSize: 10 }),
  });
}

function date(rate: CoinRate) {
  return new Date(rate.createdDate).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }) + '\u00a0МСК';
}

function quote(value: string) {
  return '1 USD = ' + formatDecimalAmount(value) + ' ₽';
}

function RateHistory(props: RateSource & { onClose: () => void }) {
  const [page, setPage] = useState(0);
  const rates = useRates(props, page);
  return (
    <Modal title="История курса USD" onClose={props.onClose} className="account-form-dialog">
      <div className="file-form">
        {rates.isPending ? (
          <LoadingRows label="Загружаем историю курса…" />
        ) : rates.isError ? (
          <LoadError title="Не удалось загрузить историю" onRetry={() => void rates.refetch()} />
        ) : !rates.data.items.length ? (
          <ListEmpty title="История курса пока пуста" />
        ) : (
          <>
            {rates.data.items.map((row, i) => (
              <div className={i ? 'pricing-rule' : 'pricing-summary'} key={row.id}>
                <div>
                  <strong>{quote(row.value)}</strong>
                  <time className="small muted" dateTime={new Date(row.createdDate).toISOString()}>
                    {date(row)} · {row.actorId ? 'Администратор №' + row.actorId : 'Автор неизвестен'}
                  </time>
                  {row.description && (
                    <p className="form-description">
                      {!row.actorId && row.description === 'The value the code used to have hardcoded'
                        ? 'Начальный курс'
                        : row.description}
                    </p>
                  )}
                </div>
              </div>
            ))}
            <Pagination page={page} pages={rates.data.pages} setPage={setPage} />
          </>
        )}
      </div>
    </Modal>
  );
}

function RateEditor({
  client,
  session,
  current,
  onClose,
}: RateSource & { current?: CoinRate; onClose: () => void }) {
  const cache = useQueryClient();
  const [value, setValue] = useState(current?.value ?? '');
  const [description, setDescription] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const normalized = value.trim().replace(',', '.');
  const valid =
    /^(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?$/.test(normalized) && MathUtil.greaterThan(normalized, '0');
  const changed = valid && (!current || !MathUtil.equals(current.value, normalized));
  const back = () => {
    setConfirm(false);
    setError('');
  };
  async function save() {
    if (!changed || busy || !confirm) return;
    setBusy(true);
    try {
      await client.coinRateAdd({
        previousId: current?.id ?? 0,
        value: normalized,
        description: description.trim(),
      });
      showNotification('Курс доллара сохранён');
      onClose();
      void cache.invalidateQueries({ queryKey: ['task-estimate'] });
    } catch (reason) {
      setError(
        (reason as { code?: number })?.code === 409
          ? 'Курс уже изменился. Закройте окно и проверьте новое значение.'
          : 'Не удалось сохранить курс. Закройте окно и проверьте актуальное значение.',
      );
    } finally {
      void cache.invalidateQueries({ queryKey: ['coin-rates', session] });
      setBusy(false);
    }
  }
  return (
    <Modal
      title={confirm ? 'Сохранить курс?' : 'Курс доллара'}
      className="account-form-dialog"
      closeDisabled={busy}
      onClose={onClose}
    >
      {!confirm ? (
        <form
          className="file-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (changed) setConfirm(true);
          }}
        >
          <div className="setting-field">
            <label className="setting-field">
              <span>Рублей за 1 USD</span>
              <input
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                aria-describedby="rate-hint"
              />
            </label>
            <p id="rate-hint" className="form-description">
              Введите число больше нуля. До 6 знаков после запятой.
            </p>
          </div>
          <label className="setting-field">
            <span>Комментарий</span>
            <input maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <ModalFooter className="account-form-actions">
            <button type="button" className="button" onClick={onClose}>
              Отмена
            </button>
            <button className="button primary" disabled={!changed}>
              Далее
            </button>
          </ModalFooter>
        </form>
      ) : (
        <div className="file-form">
          <strong>
            {current ? formatDecimalAmount(current.value) + ' ₽ → ' : ''}
            {formatDecimalAmount(normalized)} ₽ за 1 USD
          </strong>
          <p className="form-description">
            Новый курс будет использоваться при следующих расчётах. Проведённые операции сохранят прежний
            курс.
          </p>
          {description.trim() && <p className="form-description rate-comment">{description.trim()}</p>}
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <ModalFooter className="account-form-actions">
            <button className="button" disabled={busy} onClick={back}>
              Назад
            </button>
            <button className="button primary" disabled={busy || !!error} onClick={() => void save()}>
              Сохранить
            </button>
          </ModalFooter>
        </div>
      )}
    </Modal>
  );
}

export function CoinRatePanel(props: RateSource & { canAdd: boolean }) {
  const rates = useRates(props);
  const current = rates.data?.items[0];
  const [history, setHistory] = useState(false);
  const [editing, setEditing] = useState<{ current?: CoinRate }>();
  return (
    <>
      <div className="template-panel">
        {rates.isPending ? (
          <LoadingRows label="Загружаем курс…" />
        ) : rates.isError ? (
          <LoadError title="Не удалось загрузить курс" onRetry={() => void rates.refetch()} />
        ) : (
          <div className="pricing-summary">
            <div>
              <SectionHeading primary>
                {current ? quote(current.value) : 'Курс доллара не задан'}
              </SectionHeading>
              <small>
                {current ? 'Курс доллара · ' + date(current) : 'Используется для расчёта стоимости в рублях.'}
              </small>
            </div>
            <div className="pricing-actions">
              {current && (
                <button className="button" onClick={() => setHistory(true)}>
                  История курса
                </button>
              )}
              {props.canAdd && (
                <button className="button" onClick={() => setEditing({ current })}>
                  {current ? 'Изменить курс' : 'Задать курс'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {history && <RateHistory {...props} onClose={() => setHistory(false)} />}
      {editing && <RateEditor {...props} current={editing.current} onClose={() => setEditing(undefined)} />}
    </>
  );
}
