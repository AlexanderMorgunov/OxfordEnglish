import type { ReactNode } from 'react';
import { Eyebrow } from '@/shared/ui';
import { useUiLang } from '@/features/i18n/uiLang';
import { BLOB_MAX_BYTES, BLOB_ACCOUNT_MAX_BYTES } from '@/features/account/contract';
import { SELLER } from '@/shared/seller';
import { useBillingCatalog } from '@/features/account/useBillingCatalog';
import { formatPrice } from '@/features/account/billing';

/**
 * Public offer + service terms (`/terms`).
 *
 * Required by the acquirer before a shop is activated: the site must carry contact details, the price,
 * the seller's details and the refund procedure. The offer text below is Robokassa's own template with
 * the blanks filled — deliberately not rewritten, since their moderation is what reads it.
 *
 * The contract itself is Russian-only (§9.3 of the offer says so), so the English view gives a summary
 * and leaves the legal text in Russian rather than publishing an unofficial translation as if binding.
 * This is not legal advice; the owner should have counsel review it.
 */

const { name: OWNER, inn: INN, email: EMAIL, site: SITE } = SELLER;

/** Quotas are stated in the contract, so they must come from the same constants the server enforces. */
const BLOB_PER_BOOK_MB = Math.round(BLOB_MAX_BYTES / (1024 * 1024));
const BLOB_TOTAL_MB = Math.round(BLOB_ACCOUNT_MAX_BYTES / (1024 * 1024));

const PRO_AI_UNITS = 10_000;
const TRIAL_DAYS = 14;
const TRIAL_AI_UNITS = 1_000;

/** The offer, transcribed from the acquirer's template. Blanks filled, wording otherwise untouched. */
const OFFER: { title: string; paras: string[] }[] = [
  {
    title: '1. Общие положения',
    paras: [
      'В настоящей Публичной оферте содержатся условия заключения Договора об оказании услуг (далее по тексту — «Договор об оказании услуг» и/или «Договор»). Настоящей офертой признается предложение, адресованное одному или нескольким конкретным лицам, которое достаточно определенно и выражает намерение лица, сделавшего предложение, считать себя заключившим Договор с адресатом, которым будет принято предложение.',
      'Совершение указанных в настоящей Оферте действий является подтверждением согласия обеих Сторон заключить Договор об оказании услуг на условиях, в порядке и объеме, изложенных в настоящей Оферте.',
      'Нижеизложенный текст Публичной оферты является официальным публичным предложением Исполнителя, адресованным заинтересованному кругу лиц заключить Договор об оказании услуг в соответствии с положениями пункта 2 статьи 437 Гражданского кодекса РФ.',
      'Договор об оказании услуг считается заключенным и приобретает силу с момента совершения Сторонами действий, предусмотренных в настоящей Оферте, и означающих безоговорочное, а также полное принятие всех условий настоящей Оферты без каких-либо изъятий или ограничений на условиях присоединения.',
      'Термины и определения:',
      '«Договор» — текст настоящей Оферты с Приложениями, являющимися неотъемлемой частью настоящей Оферты, акцептованный Заказчиком путем совершения конклюдентных действий, предусмотренных настоящей Офертой.',
      '«Конклюдентные действия» — поведение, которое выражает согласие с предложением контрагента заключить, изменить или расторгнуть договор. Действия состоят в полном или частичном выполнении условий, которые предложил контрагент.',
      `«Сайт Исполнителя в сети «Интернет»» — совокупность программ для электронных вычислительных машин и иной информации, содержащейся в информационной системе, доступ к которой обеспечивается посредством сети «Интернет» по доменному имени и сетевому адресу: ${SITE}`,
      '«Стороны Договора (Стороны)» — Исполнитель и Заказчик.',
      '«Услуга» — услуга, оказываемая Исполнителем Заказчику в порядке и на условиях, установленных настоящей Офертой.',
    ],
  },
  {
    title: '2. Предмет Договора',
    paras: [
      '2.1. Исполнитель обязуется оказать Заказчику Услуги, а Заказчик обязуется оплатить их в размере, порядке и сроки, установленные настоящим Договором.',
      `2.2. Наименование, количество, порядок и иные условия оказания Услуг определяются на основании сведений Исполнителя при оформлении заявки Заказчиком, либо устанавливаются на сайте Исполнителя в сети «Интернет»: ${SITE}/terms (раздел «Услуга и стоимость» настоящей страницы).`,
      '2.3. Исполнитель оказывает Услуги по настоящему Договору лично, либо с привлечением третьих лиц, при этом за действия третьих лиц Исполнитель отвечает перед Заказчиком как за свои собственные.',
      '2.4. Договор заключается путем акцепта настоящей Оферты через совершение конклюдентных действий, выраженных в:',
      '— действиях, связанных с регистрацией учетной записи на Сайте Исполнителя в сети «Интернет» при наличии необходимости регистрации учетной записи;',
      '— оформлении и направлении Заказчиком заявки в адрес Исполнителя для оказания Услуг;',
      '— действиях, связанных с оплатой Услуг Заказчиком;',
      '— действиях, связанных с оказанием Услуг Исполнителем.',
      'Данный перечень неисчерпывающий, могут быть и другие действия, которые ясно выражают намерение лица принять предложение контрагента.',
    ],
  },
  {
    title: '3. Права и обязанности Сторон',
    paras: [
      '3.1. Права и обязанности Исполнителя:',
      '3.1.1. Исполнитель обязуется оказать Услуги в соответствии с положениями настоящего Договора, в сроки и объеме, указанные в настоящем Договоре и (или) в порядке, указанном на Сайте Исполнителя.',
      '3.1.2. Исполнитель обязуется предоставлять Заказчику доступ к разделам Сайта, необходимым для получения информации, согласно пункту 2.1 Договора.',
      '3.1.3. Исполнитель несет ответственность за хранение и обработку персональных данных Заказчика, обеспечивает сохранение конфиденциальности этих данных и использует их исключительно для качественного оказания Услуг Заказчику.',
      '3.1.4. Исполнитель оставляет за собой право изменять сроки (период) оказания Услуг и условия настоящей Оферты в одностороннем порядке без предварительного уведомления Заказчика, публикуя указанные изменения на Сайте Исполнителя в сети «Интернет». При этом новые / измененные условия, указываемые на Сайте, действуют только в отношении вновь заключаемых Договоров.',
      '3.2. Права и обязанности Заказчика:',
      '3.2.1. Заказчик обязан предоставлять достоверную информацию о себе при получении соответствующих Услуг.',
      '3.2.2. Заказчик обязуется не воспроизводить, не повторять, не копировать, не продавать, а также не использовать в каких бы то ни было целях информацию и материалы, ставшие ему доступными в связи с оказанием Услуг, за исключением личного использования непосредственно самим Заказчиком без предоставления в какой-либо форме доступа каким-либо третьим лицам.',
      '3.2.3. Заказчик обязуется принять Услуги, оказанные Исполнителем.',
      '3.2.4. Заказчик вправе потребовать от Исполнителя вернуть денежные средства за неоказанные услуги, некачественно оказанные услуги, услуги, оказанные с нарушением сроков оказания, а также, если Заказчик решил отказаться от услуг по причинам, не связанным с нарушением обязательств со стороны Исполнителя, исключительно по основаниям, предусмотренным действующим законодательством Российской Федерации. Порядок такого отказа и возврата описан в разделе «Отказ от услуги и возврат денежных средств» настоящей страницы.',
      '3.2.5. Заказчик гарантирует, что все условия Договора ему понятны; Заказчик принимает условия без оговорок, а также в полном объеме.',
    ],
  },
  {
    title: '4. Цена и порядок расчетов',
    paras: [
      `4.1. Стоимость услуг Исполнителя, оказываемых Заказчику, и порядок их оплаты определяются на основании сведений Исполнителя при оформлении заявки Заказчиком либо устанавливаются на Сайте Исполнителя в сети «Интернет»: ${SITE}/terms (раздел «Услуга и стоимость» настоящей страницы).`,
      '4.2. Все расчеты по Договору производятся в безналичном порядке.',
    ],
  },
  {
    title: '5. Конфиденциальность и безопасность',
    paras: [
      '5.1. При реализации настоящего Договора Стороны обеспечивают конфиденциальность и безопасность персональных данных в соответствии с актуальной редакцией ФЗ от 27.07.2006 г. № 152-ФЗ «О персональных данных» и ФЗ от 27.07.2006 г. № 149-ФЗ «Об информации, информационных технологиях и о защите информации».',
      '5.2. Стороны обязуются сохранять конфиденциальность информации, полученной в ходе исполнения настоящего Договора, и принять все возможные меры, чтобы предохранить полученную информацию от разглашения.',
      '5.3. Под конфиденциальной информацией понимается любая информация, передаваемая Исполнителем и Заказчиком в процессе реализации Договора и подлежащая защите, исключения указаны ниже.',
      '5.4. Такая информация может содержаться в предоставляемых Исполнителю локальных нормативных актах, договорах, письмах, отчетах, аналитических материалах, результатах исследований, схемах, графиках, спецификациях и других документах, оформленных как на бумажных, так и на электронных носителях.',
    ],
  },
  {
    title: '6. Форс-мажор',
    paras: [
      '6.1. Стороны освобождаются от ответственности за неисполнение или ненадлежащее исполнение обязательств по Договору, если надлежащее исполнение оказалось невозможным вследствие непреодолимой силы, то есть чрезвычайных и непредотвратимых при данных условиях обстоятельств, под которыми понимаются: запретные действия властей, эпидемии, блокада, эмбарго, землетрясения, наводнения, пожары или другие стихийные бедствия.',
      '6.2. В случае наступления этих обстоятельств Сторона обязана в течение 30 (Тридцати) рабочих дней уведомить об этом другую Сторону.',
      '6.3. Документ, выданный уполномоченным государственным органом, является достаточным подтверждением наличия и продолжительности действия непреодолимой силы.',
      '6.4. Если обстоятельства непреодолимой силы продолжают действовать более 60 (Шестидесяти) рабочих дней, то каждая Сторона вправе отказаться от настоящего Договора в одностороннем порядке.',
    ],
  },
  {
    title: '7. Ответственность Сторон',
    paras: [
      '7.1. В случае неисполнения и/или ненадлежащего исполнения своих обязательств по Договору Стороны несут ответственность в соответствии с условиями настоящей Оферты.',
      '7.2. Исполнитель не несет ответственности за неисполнение и/или ненадлежащее исполнение обязательств по Договору, если такое неисполнение и/или ненадлежащее исполнение произошло по вине Заказчика.',
      '7.3. Сторона, не исполнившая или ненадлежащим образом исполнившая обязательства по Договору, обязана возместить другой Стороне причиненные такими нарушениями убытки.',
    ],
  },
  {
    title: '8. Срок действия настоящей Оферты',
    paras: [
      '8.1. Оферта вступает в силу с момента размещения на Сайте Исполнителя и действует до момента её отзыва Исполнителем.',
      '8.2. Исполнитель оставляет за собой право внести изменения в условия Оферты и/или отозвать Оферту в любой момент по своему усмотрению. Сведения об изменении или отзыве Оферты доводятся до Заказчика по выбору Исполнителя посредством размещения на сайте Исполнителя в сети «Интернет», в Личном кабинете Заказчика, либо путем направления соответствующего уведомления на электронный или почтовый адрес, указанный Заказчиком при заключении Договора или в ходе его исполнения.',
      '8.3. Договор вступает в силу с момента Акцепта условий Оферты Заказчиком и действует до полного исполнения Сторонами обязательств по Договору.',
      '8.4. Изменения, внесенные Исполнителем в Договор и опубликованные на сайте в форме актуализированной Оферты, считаются принятыми Заказчиком в полном объеме.',
    ],
  },
  {
    title: '9. Дополнительные условия',
    paras: [
      '9.1. Договор, его заключение и исполнение регулируется действующим законодательством Российской Федерации. Все вопросы, не урегулированные настоящей Офертой или урегулированные не полностью, регулируются в соответствии с материальным правом Российской Федерации.',
      '9.2. В случае возникновения спора, который может возникнуть между Сторонами в ходе исполнения ими своих обязательств по Договору, заключенному на условиях настоящей Оферты, Стороны обязаны урегулировать спор мирным путем до начала судебного разбирательства. Судебное разбирательство осуществляется в соответствии с законодательством Российской Федерации. Споры или разногласия, по которым Стороны не достигли договоренности, подлежат разрешению в соответствии с законодательством РФ. Досудебный порядок урегулирования спора является обязательным.',
      '9.3. В качестве языка Договора, заключаемого на условиях настоящей Оферты, а также языка, используемого при любом взаимодействии Сторон (включая ведение переписки, предоставление требований / уведомлений / разъяснений, предоставление документов и т. д.), Стороны определили русский язык.',
      '9.4. Все документы, подлежащие предоставлению в соответствии с условиями настоящей Оферты, должны быть составлены на русском языке либо иметь перевод на русский язык, удостоверенный в установленном порядке.',
      '9.5. Бездействие одной из Сторон в случае нарушения условий настоящей Оферты не лишает права заинтересованной Стороны осуществлять защиту своих интересов позднее, а также не означает отказа от своих прав в случае совершения одной из Сторон подобных либо сходных нарушений в будущем.',
      '9.6. Если на Сайте Исполнителя в сети «Интернет» есть ссылки на другие веб-сайты и материалы третьих лиц, такие ссылки размещены исключительно в целях информирования, и Исполнитель не имеет контроля в отношении содержания таких сайтов или материалов. Исполнитель не несет ответственность за любые убытки или ущерб, которые могут возникнуть в результате использования таких ссылок.',
    ],
  },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8 border-t border-line pt-6">
      <h2 className="mb-2 text-lg font-bold tracking-tight">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-pretty text-muted">{children}</div>
    </section>
  );
}

function Requisites({ ru }: { ru: boolean }) {
  return (
    <Section title={ru ? 'Реквизиты Исполнителя' : 'Seller details'}>
      <p>
        {ru ? 'Полное наименование: ' : 'Full name: '}
        {OWNER}
        {ru
          ? ', самозанятый (плательщик налога на профессиональный доход).'
          : ', self-employed under the Russian professional income tax regime.'}
      </p>
      <p>ИНН: {INN}</p>
      <p>
        {ru
          ? 'ОГРН/ОГРНИП: не применимо — Исполнитель является физическим лицом, применяющим специальный налоговый режим «Налог на профессиональный доход», и не зарегистрирован в качестве индивидуального предпринимателя.'
          : 'No company registration number: the seller is a private individual under the professional income tax regime, not a registered entrepreneur.'}
      </p>
      <p>
        {ru ? 'Контактный e-mail: ' : 'Contact e-mail: '}
        <a href={`mailto:${EMAIL}`} className="text-teal hover:underline">
          {EMAIL}
        </a>
      </p>
      <p>
        {ru ? 'Сайт: ' : 'Website: '}
        {SITE}
      </p>
    </Section>
  );
}

function Service({ ru }: { ru: boolean }) {
  const { catalog } = useBillingCatalog();
  const prices = catalog.state === 'ready' && catalog.value.available
    ? catalog.value.plans.map(plan => ru
      ? `${formatPrice(plan.priceKopecks)} за ${plan.days} дней`
      : `${formatPrice(plan.priceKopecks)} for ${plan.days} days`).join(', ')
    : '';
  return (
    <Section title={ru ? 'Услуга и стоимость' : 'The service and its price'}>
      <p>
        {ru
          ? 'DayEnglish Pro включает две группы возможностей.'
          : 'DayEnglish Pro covers two groups of capabilities.'}
      </p>
      <p>
        {ru
          ? `1. Функции на основе искусственного интеллекта: разбор грамматики предложения, упрощение текста до уровня изучающего и перевод слова с учётом контекста предложения. Работают на ключе Исполнителя, настройка со стороны Заказчика не требуется.`
          : `1. AI features: sentence grammar explanations, text simplification to a learner's level, and word translation in the context of the sentence. They run on the seller's key; the customer sets nothing up.`}
      </p>
      <p>
        {ru
          ? `2. Синхронизация и резервное копирование: учебный прогресс, словарь и позиции чтения переносятся между устройствами Заказчика и хранятся в виде облачной копии. Сюда же входит синхронизация файлов загруженных книг — до ${BLOB_PER_BOOK_MB} МБ на книгу и до ${BLOB_TOTAL_MB} МБ суммарно на аккаунт.`
          : `2. Sync and backup: learning progress, vocabulary and reading positions move between the customer's devices and are kept as a cloud copy. This includes syncing imported book files — up to ${BLOB_PER_BOOK_MB} MB per book and up to ${BLOB_TOTAL_MB} MB per account in total.`}
      </p>
      <p>
        {ru
          ? `${prices ? 'Актуальная стоимость: ' + prices + '. ' : ''}Действующие цены указаны на странице Pro; итоговая сумма и срок показываются перед оплатой. Бюджет ИИ — ${PRO_AI_UNITS.toLocaleString('ru-RU')} единиц за каждые 30 дней активного Pro; расход зависит от вида и объёма задания, включая новые ответы в звонках и синтез речи. Доступность озвучивания зависит от мощности сервиса; при её временной недоступности возможен текстовый режим. Остаток отображается в настройках аккаунта.`
          : `${prices ? 'Current prices: ' + prices + '. ' : ''}Current prices are shown on the Pro page; the total and period are shown before payment. The AI budget is ${PRO_AI_UNITS.toLocaleString('en-GB')} units per 30 days of active Pro. Usage depends on the task and its size, including new call replies and speech synthesis. Voice availability depends on service capacity; text mode may be available when voice is temporarily unavailable. The balance is shown in account settings.`}
      </p>
      <p>
        {ru
          ? `Пробный период: ${TRIAL_DAYS} дней бесплатно, без привязки карты, с бюджетом в ${TRIAL_AI_UNITS.toLocaleString('ru-RU')} единиц. Бюджет пробного периода разовый и не обновляется.`
          : `Free trial: ${TRIAL_DAYS} days, no card required, with a budget of ${TRIAL_AI_UNITS.toLocaleString('en-GB')} units. The trial budget is one-time and does not reset.`}
      </p>
      <p className="text-content">
        {ru
          ? 'Подписка НЕ продлевается автоматически. Списание происходит только по вашему действию: по окончании оплаченного периода доступ к платным функциям прекращается, и чтобы продолжить, нужно оплатить следующий период вручную.'
          : 'The subscription does NOT renew automatically. You are only charged when you choose to pay: when the paid period ends, the paid features switch off until you pay for the next period yourself.'}
      </p>
      <p>
        {ru
          ? 'Оплата принимается через платёжный сервис Robokassa банковской картой или через СБП. Кассовый чек формируется и направляется Заказчику платёжным сервисом. Услуга считается оказанной с момента открытия доступа к платным функциям, который происходит автоматически сразу после подтверждения оплаты.'
          : 'Payments are taken through the Robokassa payment service by bank card or SBP. The fiscal receipt is issued and sent by the payment service. The service is considered delivered from the moment the paid features are switched on, which happens automatically as soon as the payment is confirmed.'}
      </p>
      {/* The lapse rule is a promise about someone's own learning data, so it belongs in the contract
          and not only in the UI: sync stops, nothing is taken away, and the copy stays retrievable. */}
      <p className="text-content">
        {ru
          ? 'По окончании оплаченного периода синхронизация прекращается, но облачная копия Заказчика не удаляется: её по-прежнему можно загрузить на устройство. Перестаёт работать только отправка новых изменений в облако.'
          : 'When the paid period ends, syncing stops, but the customer\'s cloud copy is not deleted: it can still be downloaded to a device. Only sending new changes to the cloud stops working.'}
      </p>
      <p>
        {ru
          ? 'Всё остальное в приложении — курс, читалка, интервальные повторения, словарь и справочник грамматики — бесплатно и работает без оплаты и без аккаунта, на одном устройстве. Восстановление доступа к аккаунту через приложение-аутентификатор также бесплатно.'
          : 'Everything else in the app — the course, the reader, spaced repetition, the vocabulary and the grammar reference — is free and works with no payment and no account, on a single device. Recovering access to an account with an authenticator app is free as well.'}
      </p>
    </Section>
  );
}

/** Numbered steps, so the path a buyer has to walk is literally a list and not a paragraph to parse. */
function Steps({ items }: { items: string[] }) {
  return (
    <ol className="ml-4 list-decimal space-y-2 marker:font-mono marker:text-teal">
      {items.map((s, i) => (
        <li key={i}>{s}</li>
      ))}
    </ol>
  );
}

function Order({ ru }: { ru: boolean }) {
  return (
    <Section title={ru ? 'Как оформить заказ и когда услуга оказана' : 'Ordering, and when the service is delivered'}>
      <p>
        {ru
          ? 'Услуга оказывается дистанционно через сайт и приложение. Физической доставки нет: доступ к платным функциям открывается в том же аккаунте, в котором была произведена оплата.'
          : 'The service is delivered online through the site and the app. There is nothing to ship: the paid features switch on inside the same account that paid for them.'}
      </p>
      <Steps
        items={
          ru
            ? [
                'Создайте аккаунт в приложении или войдите в существующий аккаунт.',
                'Откройте страницу «Pro», выберите срок и проверьте полную сумму.',
                'Перейдите к оплате на стороне платёжного сервиса Robokassa — банковской картой или через СБП.',
                'Доступ к платным функциям открывается автоматически сразу после подтверждения оплаты платёжным сервисом — обычно в течение минуты, но не позднее одного рабочего дня.',
                'Оплаченный период — 30, 90 или 365 дней. При продлении активного Pro дни добавляются к текущему сроку; остаток пробного периода не прибавляется. Срок окончания показан в «Настройках» → «Подписка».',
              ]
            : [
                'Create an account in the app or sign in to your existing account.',
                'Open the Pro page, choose a period and review the full total.',
                'Continue to Robokassa checkout and pay by bank card or SBP.',
                'The paid features switch on automatically as soon as the payment service confirms the payment — usually within a minute, and no later than one working day.',
                'The paid period is 30, 90 or 365 days. When renewing active Pro, days are added to the current period; remaining trial days are not added. The end date is shown in Settings → Subscription.',
              ]
        }
      />
      <p>
        {ru
          ? `Если оплата прошла, а доступ не открылся, нажмите «Я уже оплатил(а)» в «Настройках» → «Подписка»: приложение само найдёт платёж по аккаунту. Если это не помогло — напишите на ${EMAIL}, мы откроем доступ вручную.`
          : `If the payment went through but access did not open, press "I have already paid" in Settings → Subscription: the app looks the payment up by account. If that does not help, write to ${EMAIL} and we will open it by hand.`}
      </p>
    </Section>
  );
}

function Refund({ ru }: { ru: boolean }) {
  return (
    <Section title={ru ? 'Отказ от услуги и возврат денежных средств' : 'Cancelling and refunds'}>
      <p className="text-content">
        {ru
          ? 'Отказаться можно и до начала пользования услугой, и в любой день оплаченного периода.'
          : 'You can cancel before you start using the service, and on any day of a paid period.'}
      </p>
      <p>
        {ru
          ? 'До открытия доступа. Если оплата прошла, но доступ к платным функциям ещё не открыт, услуга не считается оказанной и оплата возвращается полностью.'
          : 'Before access opens. If the payment went through but the paid features have not switched on yet, the service has not been delivered and the payment is refunded in full.'}
      </p>
      <p>
        {ru
          ? 'В процессе оказания услуги. Отказаться можно в любой день оплаченного периода. Возвращается сумма за неиспользованную часть — пропорционально количеству полных дней, оставшихся до конца периода. Специально отменять ничего не нужно: подписка не продлевается автоматически, и чтобы просто перестать пользоваться, достаточно не оплачивать следующий период.'
          : 'While the service is being provided. You may cancel on any day of the paid period. The unused part is refunded, pro-rated by the whole days remaining. There is nothing to switch off: the subscription never renews by itself, so to simply stop, do not pay for the next period.'}
      </p>
      <p className="pt-1 font-mono text-2xs uppercase tracking-[0.08em] text-teal">
        {ru ? 'как вернуть деньги' : 'how to get a refund'}
      </p>
      <Steps
        items={
          ru
            ? [
                `Направьте обращение на e-mail ${EMAIL} с темой «Возврат». Укажите дату и сумму платежа, номер счёта (InvId — он показан на странице после оплаты и в письме от Robokassa) и идентификатор вашего аккаунта из «Настроек».`,
                'Мы подтверждаем получение обращения в течение 1 (одного) рабочего дня.',
                'Обращение рассматривается в срок не более 10 (десяти) рабочих дней с даты получения.',
                'При положительном решении денежные средства возвращаются тем же способом, которым была произведена оплата — на ту же банковскую карту или счёт, — в срок не более 10 (десяти) рабочих дней с даты принятия решения.',
                'Если в возврате отказано, вы получите мотивированный письменный ответ на тот же адрес, с которого поступило обращение.',
              ]
            : [
                `Send a request to ${EMAIL} with the subject "Refund". Include the date and amount of the payment, the invoice number (InvId — shown on the page after payment and in the e-mail from Robokassa) and your account id from Settings.`,
                'We confirm receipt within 1 working day.',
                'The request is reviewed within 10 working days of receipt.',
                'If approved, the money is returned by the same means it was paid — to the same card or account — within 10 working days of the decision.',
                'If a refund is refused, you receive a written, reasoned answer at the same address the request came from.',
              ]
        }
      />
      <p className="text-content">
        {ru
          ? 'Возврат производится в полном объёме рассчитанной суммы. Комиссия платёжного сервиса, банка или иные расходы Исполнителя из суммы возврата не удерживаются.'
          : 'The calculated amount is refunded in full. No payment-service fee, bank fee or other cost of the seller is deducted from it.'}
      </p>
      <p>
        {ru
          ? 'Если платные функции были недоступны по причинам, зависящим от Исполнителя, оплата за соответствующий период возвращается полностью, независимо от того, сколько дней периода прошло.'
          : 'If the paid features were unavailable for reasons on the seller’s side, the payment for that period is refunded in full, no matter how much of the period has passed.'}
      </p>
    </Section>
  );
}

export function TermsPage() {
  const ru = useUiLang((s) => s.lang) === 'ru';
  return (
    <article className="reading-column">
      <Eyebrow className="mb-3.5">{ru ? 'условия и оферта' : 'terms and offer'}</Eyebrow>
      <h1 className="text-2xl font-bold tracking-tight text-balance">
        {ru ? 'Условия оказания услуг' : 'Terms of service'}
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-pretty text-muted">
        {ru
          ? `Коротко: приложение бесплатное. Платная подписка DayEnglish Pro на 30, 90 или 365 дней открывает ИИ-функции, не продлевается сама и возвращается за неиспользованный период.`
          : `In short: the app is free. The optional DayEnglish Pro subscription for 30, 90 or 365 days unlocks the AI features, never renews by itself, and is refundable for the unused period.`}
      </p>

      <Service ru={ru} />
      <Order ru={ru} />
      <Refund ru={ru} />
      <Requisites ru={ru} />

      <Section title={ru ? 'Публичная оферта' : 'Public offer'}>
        <p>
          {ru
            ? 'Настоящая Публичная оферта о заключении договора об оказании услуг является официальным предложением Исполнителя. Оплата услуги означает полное и безоговорочное принятие её условий.'
            : 'The public offer below is the binding contract. It is published in Russian only, as §9.3 of the offer itself provides; paying for the service means accepting it in full.'}
        </p>
      </Section>

      {OFFER.map((s) => (
        <section key={s.title} className="mt-6">
          <h3 className="mb-2 text-sm font-bold tracking-tight">{s.title}</h3>
          <div className="space-y-2 text-sm leading-relaxed text-pretty text-muted">
            {s.paras.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </section>
      ))}

      <section className="mt-6">
        <h3 className="mb-2 text-sm font-bold tracking-tight">10. Реквизиты Исполнителя</h3>
        <div className="space-y-2 text-sm leading-relaxed text-pretty text-muted">
          <p>Полное наименование: {OWNER}, самозанятый (плательщик налога на профессиональный доход).</p>
          <p>ИНН: {INN}</p>
          <p>
            ОГРН/ОГРНИП: не применимо — Исполнитель является физическим лицом, применяющим специальный
            налоговый режим «Налог на профессиональный доход».
          </p>
          <p>Контактный e-mail: {EMAIL}</p>
        </div>
      </section>
    </article>
  );
}
