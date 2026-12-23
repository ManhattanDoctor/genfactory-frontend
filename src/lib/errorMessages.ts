import { formatNumber } from './formatNumber';
export const userBalanceError = 'Недостаточно средств на балансе. Пополните баланс перед новым запуском.';
export function needsPersonalTopUp(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === 'INSUFFICIENT_FUNDS' &&
    'details' in error &&
    error.details === 'USER'
  );
}

export const serviceError = 'Не удалось выполнить запрос. Сервис временно недоступен.';
export const videoModerationError =
  'Видео отклонено модерацией провайдера. Точная причина отказа не указана.';

const vendorErrorMessages = new Map<string, string>([
  [
    'IMAGE_RESULT_EMPTY',
    'Модель не вернула изображение. Попробуйте изменить запрос или выбрать другую модель.',
  ],
  [
    'IMAGE_SETTINGS_UNSUPPORTED',
    'Эта модель не поддерживает выбранные настройки. Проверьте размер, формат кадра и референсы.',
  ],
  [
    'INPUT_IMAGE_TOO_SMALL',
    'Референс слишком маленький для этой модели. Загрузите изображение большего размера.',
  ],
  ['PROMPT_TOO_LONG', 'Описание слишком длинное для этой модели. Сократите текст и попробуйте снова.'],
  [
    'CONTENT_MODERATION',
    'Провайдер отклонил запрос при модерации и не указал точную причину. Попробуйте изменить описание или референс.',
  ],
  ['VIDEO_CONTENT_MODERATION', videoModerationError],
  [
    'ADULT_CONTENT_RESTRICTED',
    'Провайдер остановил генерацию по правилам для сексуально откровенного контента. Измените запрос или референс.',
  ],
  [
    'CONTENT_SIMILARITY',
    'Модель остановила генерацию из-за возможного совпадения с существующим контентом. Опишите оригинальный результат своими словами.',
  ],
  [
    'PROVIDER_QUOTA_EXCEEDED',
    'На стороне провайдера исчерпан лимит генерации. Попробуйте выбрать другую модель.',
  ],
  ['PROVIDER_RATE_LIMITED', 'Провайдер ограничил частоту запросов. Попробуйте через несколько минут.'],
  ['PROVIDER_TIMEOUT', 'Провайдер не ответил вовремя. Проверьте результат перед повторным запуском.'],
  ['PROVIDER_ACCESS_DENIED', 'Сервису временно недоступна эта модель. Попробуйте выбрать другую.'],
  ['PROVIDER_UNAVAILABLE', 'Провайдер временно недоступен. Попробуйте позже или выберите другую модель.'],
  ['PROVIDER_ERROR', 'Провайдер не выполнил запрос. Попробуйте изменить запрос или выбрать другую модель.'],
]);

const moderationCategories = new Map<string, string>([
  ['copyright', 'авторские права'],
  ['intellectual_property', 'интеллектуальная собственность'],
  ['likeness', 'сходство с реальным человеком'],
  ['public_figure', 'изображение публичного лица'],
  ['violence', 'насилие'],
  ['violence/graphic', 'сцены жестокости'],
  ['sexual', 'сексуальный контент'],
  ['sexual/minors', 'сексуальный контент с участием несовершеннолетних'],
  ['hate', 'разжигание ненависти'],
  ['hate/threatening', 'угрозы на почве ненависти'],
  ['harassment', 'травля'],
  ['harassment/threatening', 'травля с угрозами'],
  ['self-harm', 'самоповреждение'],
  ['self-harm/intent', 'намерение причинить себе вред'],
  ['self-harm/instructions', 'инструкции по самоповреждению'],
  ['illicit', 'незаконные действия'],
  ['illicit/violent', 'насильственные преступления'],
  ['HARM_CATEGORY_HARASSMENT', 'травля'],
  ['HARM_CATEGORY_HATE_SPEECH', 'разжигание ненависти'],
  ['HARM_CATEGORY_DANGEROUS_CONTENT', 'опасный контент'],
  ['HARM_CATEGORY_CIVIC_INTEGRITY', 'вмешательство в общественные процессы'],
]);

function moderationMessage(categories: unknown, blockReason: unknown, finishReason: unknown) {
  const labels = new Set<string>();
  if (Array.isArray(categories)) {
    for (const category of categories) {
      const label = moderationCategories.get(category);
      if (label) labels.add(label);
    }
  }
  if (labels.size)
    return `Провайдер отклонил запрос при модерации. Отмечено ${[...labels].map((label) => `«${label}»`).join(', ')}. Измените описание или референс.`;
  if ([blockReason, finishReason].some((reason) => reason === 'BLOCKLIST' || reason === 'IMAGE_BLOCKLIST'))
    return 'Провайдер сообщил о совпадении со списком запрещённых выражений. Переформулируйте описание.';
  return vendorErrorMessages.get('CONTENT_MODERATION')!;
}

const validationFieldNames = new Map<string, string>([
  ['options.format', 'формат файла'],
  ['options.output_format', 'формат файла'],
  ['options.size', 'размер'],
  ['options.resolution', 'разрешение'],
  ['options.aspectRatio', 'пропорции кадра'],
  ['options.aspect_ratio', 'пропорции кадра'],
  ['options.quality', 'качество'],
  ['options.duration', 'длительность'],
  ['options.compression', 'сжатие'],
  ['options.output_compression', 'сжатие'],
  ['options.background', 'фон'],
  ['options.seed', 'seed'],
  ['options.stream', 'потоковую генерацию'],
  ['options.provider', 'провайдера'],
  ['task.prompt', 'описание'],
  ['task.message', 'сообщение'],
  ['task.references', 'количество референсов'],
  ['task.fileIds', 'количество референсов'],
]);

const videoIntentFields = new Map([
  ['videoIntent.isEditing', 'режим редактирования'],
  ['videoIntent.duration', 'длительность'],
  ['videoIntent.aspectRatio', 'формат'],
  ['videoIntent.model', 'модель'],
  ['videoIntent.referenceMode', 'режим вложений'],
]);

function modelValidationMessage(details: unknown): string {
  const issues = details && typeof details === 'object' && 'issues' in details ? details.issues : undefined;
  if (!Array.isArray(issues)) return 'Проверьте настройки выбранной модели.';
  const changed = issues.map((issue) => videoIntentFields.get(issue?.field)).filter(Boolean);
  if (changed.length)
    return `Генерация не запущена. Запрос не совпадает с выбранными настройками (${changed.join(', ')}).`;
  const messages = issues.slice(0, 3).flatMap((issue: unknown) => {
    if (!issue || typeof issue !== 'object') return [];
    const { field, allowedValues, minimum, maximum } = issue as {
      field?: unknown;
      allowedValues?: unknown;
      minimum?: unknown;
      maximum?: unknown;
    };
    const name = typeof field === 'string' ? validationFieldNames.get(field) : undefined;
    if (!name) return [];
    const values: string[] = Array.isArray(allowedValues)
      ? allowedValues.filter(
          (item): item is string => typeof item === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,31}$/i.test(item),
        )
      : [];
    if (values.length) {
      const choices =
        values.length <= 12
          ? `Допустимые значения: ${values.join(', ')}`
          : `Например: ${values.slice(0, 5).join(', ')}`;
      return [`Проверьте ${name}. ${choices}.`];
    }
    if (
      typeof minimum === 'number' &&
      typeof maximum === 'number' &&
      Number.isFinite(minimum) &&
      Number.isFinite(maximum)
    )
      return [`Проверьте ${name}. Допустимо от ${formatNumber(minimum)} до ${formatNumber(maximum)}.`];
    if (typeof maximum === 'number' && Number.isFinite(maximum))
      return [`Проверьте ${name}. Допустимо не больше ${formatNumber(maximum)}.`];
    if (typeof minimum === 'number' && Number.isFinite(minimum))
      return [`Проверьте ${name}. Допустимо не меньше ${formatNumber(minimum)}.`];
    return [`Проверьте ${name} для выбранной модели.`];
  });
  return [...new Set(messages)].join('\n') || 'Проверьте настройки выбранной модели.';
}

/** Only the application's explicit error code confirms a user balance problem. */
export function apiErrorMessage(data: unknown, status: number): string {
  const value =
    data && typeof data === 'object'
      ? (data as { code?: unknown; message?: unknown; details?: unknown })
      : {};
  const paymentErrors: Record<string, string> = {
    PAYMENT_NOT_CONFIGURED: 'Оплата для этого аккаунта пока недоступна.',
    PAYMENT_CONFLICT: 'Данные попытки оплаты изменились. Откройте платёж ещё раз.',
    PAYMENT_ATTEMPT_EXPIRED: 'Срок оплаты истёк. Создайте новый платёж.',
    PAYMENT_MISMATCH: 'Не удалось подтвердить данные платежа.',
    PAYMENT_BILLING_UNAVAILABLE: 'Сервис баланса временно недоступен. Повторите попытку.',
    PAYMENT_PROVIDER_UNAVAILABLE: 'Платёжный сервис временно недоступен. Повторите попытку.',
  };
  for (const field of [value.code, value.message]) {
    if (typeof field === 'string' && Object.hasOwn(paymentErrors, field)) return paymentErrors[field];
  }
  const referenceErrors: Record<string, string> = {
    GROUP_INVITATION_NOT_FOUND: 'Приглашение уже принято или отозвано.',
    GROUP_FORBIDDEN: 'Недостаточно прав для этой группы.',
    FILE_REFERENCES_REQUIRED: 'Обновите страницу: запрос использует устаревший формат вложений.',
    FILE_REFERENCES_INVALID: 'Некорректный список вложений.',
    FILE_REFERENCE_INVALID: 'Выберите файл или укажите ссылку на референс.',
    FILE_REFERENCE_UNAVAILABLE: 'Исходный файл недоступен. Выберите его заново в библиотеке.',
    FILE_REFERENCE_DUPLICATE: 'Один референс выбран несколько раз.',
    FILE_REFERENCE_URL_INVALID: 'Укажите корректную HTTP или HTTPS ссылку.',
    FILE_REFERENCE_MIME_UNKNOWN: 'Не удалось определить формат референса по ссылке.',
    VIDEO_REFERENCE_EDIT_SOURCE:
      'Для редактирования выберите одно видео и модель с поддержкой редактирования.',
    VIDEO_REFERENCE_EDIT_SETTINGS: 'Проверьте длительность и формат исходного видео.',
    VIDEO_REFERENCE_VEO_DURATION: 'Для референсов Veo выберите длительность 8 секунд.',
    VIDEO_REFERENCE_MODE_INVALID: 'Выберите доступный режим референсов.',
    VIDEO_REFERENCE_MODES_MIXED: 'Не смешивайте опорные кадры и обычные референсы.',
    VIDEO_REFERENCE_TYPE_UNSUPPORTED: 'Модель или режим не поддерживает этот тип вложения.',
    VIDEO_REFERENCE_FILE_INVALID: 'Для видео выберите MP4 или MOV размером до 200 МБ.',
    VIDEO_REFERENCE_LIMIT_EXCEEDED: 'Превышено допустимое количество референсов модели.',
    VIDEO_REFERENCE_UNAVAILABLE: 'Исходный файл недоступен. Выберите его заново в библиотеке.',
  };
  const referenceCode = (
    ['VIDEO_REFERENCE_INVALID', 'FILE_REFERENCE_INVALID'].includes(String(value.code)) ? [value.details] : []
  ).find((item) => typeof item === 'string' && referenceErrors[item]);
  if (typeof referenceCode === 'string') return referenceErrors[referenceCode];
  if (value.code === 'GENERATION_DRAINING')
    return 'Идёт обновление. Попробуйте запустить генерацию после его завершения.';
  if (value.code === 'AI_MODEL_DISABLED') return 'Модель отключена администратором. Выберите другую модель.';
  if (value.code === 'AI_MODEL_HIDDEN') return 'Модель недоступна для нового выбора. Выберите другую модель.';
  if (value.code === 'GROUP_MEMBER_LIMIT_EXCEED') return 'Ваш лимит расходов команды исчерпан.';
  if (value.code === 'GROUP_FINANCIAL_HISTORY')
    return 'Команду нельзя удалить: у неё есть финансовые операции или история запусков.';
  if (value.code === 'GROUP_FORBIDDEN') return 'Недостаточно прав для этой команды.';
  if (needsPersonalTopUp(value)) return 'Недостаточно средств на личном счёте.';
  if (value.code === 'INSUFFICIENT_FUNDS' && value.details === 'GROUP')
    return 'Недостаточно доступных средств команды. Проверьте баланс команды и лимит участника.';
  if (value.code === 'INSUFFICIENT_FUNDS') return userBalanceError;
  if (value.code === 'AI_IMAGE_NOT_DELIVERED') {
    if (value.details === 'SAVE_FAILED')
      return 'Не удалось сохранить изображение. Кредиты не списаны. Проверьте Библиотеку перед повторным запуском.';
    return 'Модель не вернула изображение. Кредиты не списаны.';
  }
  if (value.code === 'AI_TASK_COST_EXCEED') return 'Превышен лимит стоимости одной задачи.';
  if (value.code === 'FILE_AMOUNT_EXCEED')
    return 'Достигнут лимит количества файлов в библиотеке. Удалите ненужные файлы или обратитесь к администратору.';
  if (value.code === 'AI_TASK_ABORTED' || value.code === 'TASK_CANCELLED') return 'Запрос отменён.';
  if (value.code === 'AI_MODEL_NOT_SUPPORT_FILE') return 'Выбранная модель не поддерживает этот файл.';
  if (value.code === 'AI_MODEL_PARAMETERS_INVALID') return modelValidationMessage(value.details);
  if (value.code === 'FILE_NOT_FOUND') return 'Файл недоступен или удалён. Выберите его заново.';
  if (value.code === 'FILE_MIME_INVALID') return 'Формат файла не поддерживается.';
  if (value.code === 'FILE_SIZE_INVALID') return 'Размер файла не поддерживается.';
  if (value.code === 'REQUEST_INVALID' && value.message === 'REQUEST_INVALID') return serviceError;
  if (value.code === 'AI_VENDOR_ERROR') {
    if (value.details && typeof value.details === 'object') {
      const {
        code,
        maxPromptCharacters,
        minReferenceSidePixels,
        blockedCategories,
        blockReason,
        finishReason,
      } = value.details as {
        blockedCategories?: unknown;
        blockReason?: unknown;
        finishReason?: unknown;
        code?: unknown;
        maxPromptCharacters?: unknown;
        minReferenceSidePixels?: unknown;
      };
      if (
        code === 'PROMPT_TOO_LONG' &&
        typeof maxPromptCharacters === 'number' &&
        Number.isSafeInteger(maxPromptCharacters) &&
        maxPromptCharacters > 0
      )
        return `Сократите описание. Эта модель принимает до ${formatNumber(maxPromptCharacters)} символов.`;
      if (
        code === 'INPUT_IMAGE_TOO_SMALL' &&
        typeof minReferenceSidePixels === 'number' &&
        Number.isSafeInteger(minReferenceSidePixels) &&
        minReferenceSidePixels > 0
      )
        return `Референс слишком маленький. Загрузите изображение со сторонами не меньше ${formatNumber(minReferenceSidePixels)} пикселей.`;
      if (code === 'CONTENT_MODERATION')
        return moderationMessage(blockedCategories, blockReason, finishReason);
      if (typeof code === 'string') return vendorErrorMessages.get(code) || serviceError;
    }
    let reason =
      typeof value.details === 'string'
        ? value.details
        : typeof value.message === 'string'
          ? value.message
          : '';
    const savedStatus = /^HTTP (\d{3}):\s*/.exec(reason);
    if (savedStatus) {
      status = Number(savedStatus[1]);
      reason = reason.slice(savedStatus[0].length);
    }
    reason = reason
      .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]')
      .replace(/\bsk-[a-zA-Z0-9_-]+/g, '[redacted]')
      .replace(
        /(["']?(?:authorization|api[_-]?key|key|token|password|secret)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;}]+)/gi,
        '$1[redacted]',
      )
      .replace(/([?&](?:key|token|signature|credential|x-amz-[^= &]+)=)[^&\s"']+/gi, '$1[redacted]')
      .replace(/data:[^;,]+;base64,[a-zA-Z0-9+/=]+/g, '[binary]')
      .trim()
      .slice(0, 6000);
    if (reason === serviceError || reason === 'AI_VENDOR_ERROR') return serviceError;
    if (/^Generated video rejected by content moderation\.?$/i.test(reason)) return videoModerationError;
    let explanation = 'Провайдер отклонил запрос.';
    if (/^Unsupported image settings for [a-z0-9._/-]+:/i.test(reason))
      explanation =
        'Выбранное сочетание настроек недоступно для этой модели. Проверьте размер, формат кадра и референсы.';
    else if (/^(?:400\s+)?Gemini could not generate an image \(STOP\)\.?(?:\n|$)/i.test(reason))
      explanation =
        'Gemini завершила ответ, но не вернула изображение. По этому ответу причина отсутствия изображения не определена.';
    else if (/^(the response has no image|Image stream ended without a completed image)$/.test(reason))
      explanation =
        'Модель завершила запрос без изображения. Попробуйте изменить описание или выбрать другую модель.';
    else if (
      status === 402 ||
      /insufficient[_\s-]*(?:funds|credits|quota|balance)|(?:balance|quota|credits).*(?:empty|insufficient|exceeded)|billing[_-]hard[_-]limit/i.test(
        reason,
      )
    )
      explanation = 'На стороне провайдера исчерпаны средства или лимит генерации.';
    else if (status === 429) explanation = 'Провайдер ограничил частоту запросов или достиг лимита нагрузки.';
    else if (status === 401 || status === 403) explanation = 'Провайдер отказал сервису в доступе к модели.';
    else if (status === 408 || status === 504)
      explanation = 'Истекло время ожидания ответа провайдера. Проверьте результат перед повторным запуском.';
    else if (status >= 500) explanation = 'Ошибка на стороне провайдера генерации.';
    const details =
      reason && !/^(AiVendorError|AI_VENDOR_ERROR)$/.test(reason)
        ? `\nПричина: ${reason}`
        : '\nПровайдер не передал подробную причину.';
    return `${explanation} HTTP ${status}.${details}`;
  }
  const message = typeof value.message === 'string' ? value.message : '';
  if (
    status === 402 ||
    status >= 500 ||
    /InsufficientFundsError|insufficient[_\s-]*(?:funds|credits|quota|balance)|(?:credit|billing|spend)[_\s-]*(?:hard[_\s-]*)?(?:balance|limit|quota)|payment[_\s-]*required|недостаточн\S*\s+(?:средств|баланс|кредит)|не\s*хватает\s+(?:средств|денег)|баланс.*(?:провайдер|openrouter|openai)/i.test(
      message,
    )
  )
    return serviceError;
  return message || `Запрос не выполнен (${status})`;
}
