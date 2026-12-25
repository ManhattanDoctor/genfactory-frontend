import { BalanceRate } from '../components/BalanceRate';
import { formatNumber } from '../lib/formatNumber';
import { Link, NavLink } from 'react-router-dom';
import { topUpAmounts } from '../lib/money';
import privacyPolicy from './legal/privacy-policy.html?raw';
import personalDataConsent from './legal/personal-data-consent.html?raw';
import advertisingConsent from './legal/advertising-consent.html?raw';
import './customer-info.css';

const seller = 'ООО «Новые Технологии Интеллекта»';
const pages = {
  '/pricing': 'Услуги и цены',
  '/terms': 'Пользовательское соглашение',
  '/privacy_policy': 'Политика обработки персональных данных',
  '/personal_data_consent': 'Согласие на обработку персональных данных',
  '/advertising_consent': 'Согласие на получение рекламных сообщений',
} as const;

const documents = {
  '/privacy_policy': privacyPolicy,
  '/personal_data_consent': personalDataConsent,
  '/advertising_consent': advertisingConsent,
} as const;

const footerPages = {
  '/pricing': pages['/pricing'],
  '/terms': pages['/terms'],
  '/privacy_policy': pages['/privacy_policy'],
  '/company': 'О компании',
};

export function CustomerLinks() {
  return (
    <nav className="customer-links" aria-label="Информация для покупателей">
      {Object.entries(footerPages).map(([path, title]) => (
        <NavLink key={path} to={path}>
          {title}
        </NavLink>
      ))}
    </nav>
  );
}

const services = [
  {
    title: 'Генерация изображений',
    path: '/image',
    covers: ['/media/images.jpg'],
    description:
      'Создайте изображение по описанию, шаблону или своему фото. Готовый файл можно скачать из библиотеки.',
  },
  {
    title: 'Генерация видео',
    path: '/video',
    covers: ['/media/video.jpg'],
    description:
      'Создайте ролик по описанию или оживите фотографию. Задайте движение в кадре и скачайте готовое видео.',
  },
  {
    title: 'Студия контента',
    path: '/chat',
    covers: ['/media/studio.jpg'],
    description:
      'Развивайте идею в одной беседе: загрузите фото, обсудите сцену и превратите выбранный кадр в ролик.',
  },
  {
    title: 'Работа в группах',
    path: '/account',
    covers: ['/media/gallery-1.jpg', '/media/gallery-2.jpg', '/media/gallery-3.jpg'],
    description:
      'Делитесь файлами с коллегами, оплачивайте генерации с баланса команды и задавайте лимиты расходов для участников.',
  },
];

function Pricing() {
  return (
    <>
      <div className="customer-services">
        {services.map((service) => (
          <section className="customer-card" key={service.path}>
            <Link to={service.path} className="customer-service-link">
              <div className="customer-service-cover">
                {service.covers.map((src) => (
                  <img src={src} key={src} alt="" width="360" height="180" />
                ))}
              </div>
              <h2>{service.title}</h2>
            </Link>
            <p>{service.description}</p>
          </section>
        ))}
      </div>
      <section className="customer-card">
        <h2>Пополнение баланса</h2>
        <p>
          <BalanceRate />
          <br />
          Стоимость генерации зависит от модели и выбранных параметров.
        </p>
        <table>
          <caption className="sr-only">Суммы пополнения баланса GenFactory</caption>
          <thead>
            <tr>
              <th scope="col">К оплате</th>
              <th scope="col">На баланс</th>
            </tr>
          </thead>
          <tbody>
            {topUpAmounts.map((amount) => (
              <tr key={amount}>
                <td>{formatNumber(amount)} ₽</td>
                <td>{formatNumber(amount)} GF</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2 id="delivery">Как получить результат</h2>
        <p>
          После подтверждения оплаты проверьте баланс в разделе <Link to="/account">«Мой аккаунт»</Link>.
          Выберите модель и запустите генерацию. Готовое изображение или видео появится в
          <Link to="/library"> библиотеке вашего аккаунта</Link>, откуда его можно скачать.
        </p>
      </section>
    </>
  );
}

function Terms() {
  return (
    <section className="customer-terms">
      <h2>Услуги сервиса</h2>
      <p>
        {seller} предоставляет пользователю GenFactory доступ к генерации цифровых изображений и видеороликов.
        Пользователь выбирает модель, задаёт параметры и запускает обработку в своём аккаунте.
      </p>
      <h2>Аккаунт и материалы</h2>
      <p>
        Пользователь отвечает за сохранность доступа к аккаунту и загружает материалы, которые вправе
        использовать. При работе с изображениями людей пользователь должен иметь необходимые разрешения.
        Готовый файл доступен в библиотеке, а доступ команды определяется настройками пользователя.
      </p>
      <h2>Оплата</h2>
      <p>
        Баланс учитывается в GF по курсу 1 GF за 1 рубль. При пополнении пользователь выбирает сумму в рублях.
        Расходы за генерации отражаются в истории операций. Суммы пополнения опубликованы в разделе{' '}
        <Link to="/pricing">«Услуги и цены»</Link>.
      </p>
      <h2>Получение результата</h2>
      <p>
        Услуга предоставляется онлайн. Содержание результата зависит от запроса, исходных материалов и
        выбранной модели. Порядок получения файла описан в разделе{' '}
        <Link to="/pricing#delivery">«Как получить результат»</Link>.
      </p>
      <h2>Обращения по платежам</h2>
      <p>
        Если платёж не появился на балансе, результат недоступен или вы хотите запросить возврат, укажите
        сумму, дату платежа и аккаунт, в котором возникла проблема. Реквизиты исполнителя приведены в разделе{' '}
        <Link to="/company#contacts">«Контакты и реквизиты продавца»</Link>.
      </p>
    </section>
  );
}

export function SellerDetails() {
  return (
    <section className="seller-details" id="contacts" aria-labelledby="seller-title">
      <h2 id="seller-title">Контакты и реквизиты продавца</h2>
      <dl>
        {[
          ['Продавец услуг GenFactory', seller],
          ['ИНН', '9701332593'],
          ['ОГРН', '1267700317521'],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <div>
          <dt>Телефон</dt>
          <dd>
            <a href="tel:+79937000024">+7 (993) 700-00-24</a>
          </dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>
            <a href="mailto:support@ntiai.ru">support@ntiai.ru</a>
          </dd>
        </div>
        <div className="seller-address">
          <dt>Юридический адрес</dt>
          <dd>
            105094, г. Москва, вн. тер. г. муниципальный округ Басманный, наб. Семёновская, д. 2/1, стр. 2,
            кв. 172
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function CustomerInfo({ path }: { path: keyof typeof pages }) {
  return (
    <article className="page-content customer-info">
      <h1>{pages[path]}</h1>
      {path === '/pricing' ? (
        <Pricing />
      ) : path === '/terms' ? (
        <Terms />
      ) : (
        <section
          className="customer-terms customer-legal"
          dangerouslySetInnerHTML={{ __html: documents[path] }}
        />
      )}
      {path === '/privacy_policy' && (
        <nav className="customer-links" aria-label="Согласия">
          <Link to="/personal_data_consent">{pages['/personal_data_consent']}</Link>
          <Link to="/advertising_consent">{pages['/advertising_consent']}</Link>
        </nav>
      )}
      <footer className="customer-footer">
        <CustomerLinks />
      </footer>
    </article>
  );
}

export const customerSections = Object.fromEntries(
  Object.entries(pages).map(([path, title]) => [
    path,
    [title, <CustomerInfo path={path as keyof typeof pages} />] as [string, React.ReactElement],
  ]),
);
