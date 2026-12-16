import { useQuery } from '@tanstack/react-query';
import type { IHealthStandCheck, IHealthStandGetDtoResponse } from '../../../.gnosis-client/api/health';
import { LoadingButtonLabel, LoadingIndicator } from '../../components/LoadingIndicator';
import { SectionHeading } from '../../components/SectionHeading';
import { getBrowserReport, getReport } from './standHealth';
import './health.css';

const titles: Record<string, string> = {
  'browser.ready': 'Подключённый Genfactory API',
  'browser.poster': 'Постер главной страницы',
  'browser.image': 'Шаблоны изображений и превью',
  'browser.video': 'Видеошаблоны и превью',
  'frontend.config': 'Адрес API на фронтенде',
  'genfactory.ready': 'Готовность Genfactory',
  'genfactory.config': 'Адрес Gnosis',
  'gnosis.ready': 'Готовность Gnosis',
  'gnosis.config': 'Настройки входа',
  'keycloak.discovery': 'Доступность Keycloak',
  'keycloak.redirect': 'Возврат на /auth/callback',
  'showcase.poster': 'Постер витрины',
  'templates.image': 'Шаблоны изображений',
  'templates.image.preview': 'Превью изображения',
  'templates.video': 'Видеошаблоны',
  'templates.video.preview': 'Превью видео',
  'templates.video.poster': 'Постер видео',
  'models.image': 'Модели изображений',
  'models.video': 'Модели видео',
  'models.conversation': 'Модели диалога',
  'gnosis.websocket': 'Соединение WebSocket',
  postgres: 'PostgreSQL',
  'memory.heap': 'Память приложения',
  'disk.tmp': 'Диск для временных файлов',
  'keycloak.client': 'Авторизация клиента Keycloak',
  'billing.USD:RUB': 'Курс USD/RUB',
  'billing.image': 'Прогноз цены изображения',
  'billing.video': 'Прогноз цены видео',
  's3.private': 'Закрытое хранилище S3',
  's3.yandex': 'Хранилище Яндекса',
  'health.refresh': 'Обновление проверок',
};

const reasons: Record<string, string> = {
  EMPTY_CATALOG: 'Нет опубликованных шаблонов',
  INVALID_RESPONSE: 'Некорректный ответ сервиса',
  INVALID_MEDIA_TYPE: 'Неверный тип файла',
  INVALID_MEDIA_DATA: 'Повреждённый файл',
  INVALID_MEDIA_URL: 'Неожиданный адрес файла',
  MEDIA_UNAVAILABLE: 'Файл не загрузился',
  MEDIA_MISSING: 'Нет ссылки на файл',
  API_UNAVAILABLE: 'API не отвечает или вернул ошибку',
  DEGRADED: 'Есть сбои в зависимостях',
  NO_ACTIVE_MODELS: 'Нет активных моделей',
  NO_SAMPLE_ESTIMATE: 'Не удалось рассчитать стоимость примера',
  WEBSOCKET_UNAVAILABLE: 'Нет соединения с сервером событий',
  ETIMEDOUT: 'Истекло время ожидания',
  MEMORY_LIMIT: 'Приложение использует больше 90% доступной памяти V8',
  DISK_LIMIT: 'Не удалось подтвердить, что на диске свободно хотя бы 5%',
  SHUTTING_DOWN: 'Сервис завершает работу',
  STALE_CHECKS: 'Данные устарели',
  CHECK_CLIENT_AND_REDIRECT_URI: 'Проверьте клиент и адрес возврата',
  GNOSIS_ISSUER_MISMATCH: 'Разные настройки Keycloak',
  GNOSIS_DEGRADED: 'Сбой зависимостей Gnosis',
  S3_PUBLIC_READ: 'Файл доступен без подписи',
  S3_SIGNED_READ_FAILED: 'Не удалось прочитать файл по подписанной ссылке',
  SignatureDoesNotMatch: 'Неверная подпись S3',
  invalid_client: 'Неверные данные клиента',
  unauthorized_client: 'Клиенту запрещён вход',
  EPROTO: 'Ошибка TLS',
};

function label(key: string) {
  return Object.hasOwn(titles, key) ? titles[key] : key;
}

function rowsOf(report: IHealthStandGetDtoResponse) {
  const rows: IHealthStandCheck[] = [];
  for (const item of report.checks) {
    rows.push(item);
    for (const dependency of item.dependencies ?? []) {
      rows.push({ ...dependency, operation: item.operation + '/' + dependency.operation });
    }
    if (item.operation.endsWith('.ready') && !item.skippedBy && !item.dependencies?.length) {
      rows.push({ operation: item.operation + '/details', elapsedMs: 0, skippedBy: item.operation });
    }
  }
  const priority = (item: IHealthStandCheck) => (item.error ? 0 : item.skippedBy ? 1 : 2);
  return rows.sort((a, b) => priority(a) - priority(b) || a.operation.localeCompare(b.operation));
}

function CheckRow({ item }: { item: IHealthStandCheck }) {
  const { operation, error, skippedBy, count, status, elapsedMs } = item;
  const [parent, child] = operation.split('/');
  const details = child === 'details';
  const title = details ? 'Подробности зависимостей' : label(child || parent);
  const reason = error && Object.hasOwn(reasons, error) ? reasons[error] : undefined;
  const service = parent === 'gnosis.ready' ? 'Gnosis' : 'Genfactory';
  return (
    <li data-state={error ? 'fail' : skippedBy ? 'skip' : 'ok'}>
      <div>
        {child && service + ' · '}
        {title}
        {count !== undefined && ' · ' + count}
        <code>
          {details
            ? 'Бэкенд не передал данные'
            : skippedBy
              ? 'Зависит от проверки «' + label(skippedBy) + '»'
              : operation}
        </code>
        {error && (
          <code>
            {error}
            {status ? ' · HTTP ' + status : ''}
          </code>
        )}
      </div>
      <span>{error ? reason || 'Ошибка' : skippedBy ? 'Не проверено' : 'В норме'}</span>
      <time>{skippedBy ? '—' : elapsedMs + ' мс'}</time>
    </li>
  );
}

function ProblemSummary({
  browser,
  stand,
}: {
  browser?: IHealthStandGetDtoResponse;
  stand?: IHealthStandGetDtoResponse;
}) {
  const issues = [browser, stand].flatMap((report, index) => {
    if (!report) return [];
    return rowsOf(report)
      .filter(
        (row) => row.error && !(row.error === 'DEGRADED' && row.dependencies?.some((child) => child.error)),
      )
      .map((row) => {
        const [parent, child] = row.operation.split('/');
        const service = parent === 'gnosis.ready' ? 'Gnosis' : 'Genfactory';
        const name = child ? service + ' · ' + label(child) : label(parent);
        return (
          <li key={index + row.operation}>
            {index ? 'Стенд' : 'Браузер'} · {name} <code>{row.error}</code>
          </li>
        );
      });
  });
  if (!issues.length) return null;
  return (
    <section className="account-card health-issues" role="alert">
      <SectionHeading>Обнаруженные проблемы</SectionHeading>
      <ul>{issues}</ul>
    </section>
  );
}

function Report({
  report,
  title,
  stale,
}: {
  report: IHealthStandGetDtoResponse;
  title: string;
  stale: boolean;
}) {
  const rows = rowsOf(report);
  const failed = rows.filter((item) => item.error).length;
  const skipped = rows.filter((item) => item.skippedBy).length;
  const checkedAt = new Date(report.checkedAt);
  return (
    <section className="account-card account-list-card" aria-label={title}>
      <div className="account-list-header">
        <div>
          <SectionHeading>{title}</SectionHeading>
          <p>{report.site}</p>
        </div>
        <time dateTime={checkedAt.toISOString()}>
          {stale && 'Последний отчёт · '}
          {checkedAt.toLocaleString('ru-RU')}
        </time>
      </div>
      <p className="health-summary" role="status">
        Пройдено {rows.length - failed - skipped} из {rows.length}
        {failed > 0 && <strong>Ошибок {failed}</strong>}
        {skipped > 0 && <span>Не проверено {skipped}</span>}
      </p>
      <ul className="stand-checks">
        {rows.map((item) => (
          <CheckRow item={item} key={item.operation} />
        ))}
      </ul>
    </section>
  );
}

export function HealthPage() {
  const stand = useQuery({ queryKey: ['stand-health'], queryFn: getReport, retry: false });
  const browser = useQuery({
    queryKey: ['browser-health'],
    queryFn: getBrowserReport,
    retry: false,
    staleTime: 60000,
  });
  const busy = stand.isFetching || browser.isFetching;
  return (
    <div className="gf-home stand-health">
      <main className="gf-section-main">
        <div className="page-content account-page">
          <a className="gf-sidebar-brand" href="/">
            GenFactory
          </a>
          <header>
            <h1>Состояние сервисов</h1>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => {
                void stand.refetch();
                void browser.refetch();
              }}
            >
              <LoadingButtonLabel busy={busy}>Обновить</LoadingButtonLabel>
            </button>
          </header>
          {stand.isError && (
            <p className="error" role="alert">
              Нет отчёта стенда. Проверьте адрес API в /config.json и доступность /health/stand.
            </p>
          )}
          {browser.isError && (
            <p className="error" role="alert">
              Не удалось завершить проверку в браузере.
            </p>
          )}
          <ProblemSummary browser={browser.data} stand={stand.data} />
          {browser.data && <Report title="В этом браузере" report={browser.data} stale={browser.isError} />}
          {stand.data && <Report title="Публичный стенд" report={stand.data} stale={stand.isError} />}
          {busy && (!stand.data || !browser.data) && <LoadingIndicator centered label="Проверяем сервисы" />}
          <p>
            Сервер хранит отчёт стенда одну минуту. «Обновить» повторяет проверку в браузере и запрашивает
            последний отчёт.
          </p>
        </div>
      </main>
    </div>
  );
}
