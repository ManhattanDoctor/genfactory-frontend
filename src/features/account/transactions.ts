import { formatDecimalAmount, formatNumber } from '../../lib/formatNumber';
import { modelKey, modelTitle } from '../catalog/presentation';
import type { IModelDescription, IPaymentTransaction } from '../../lib/types';
const scale = 10n ** 12n;
function decimal(value: unknown): bigint | undefined {
  if (typeof value !== 'string' || !/^\d+(\.\d{1,12})?$/.test(value)) return;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * scale + BigInt(fraction.padEnd(12, '0'));
}
function serial(value: bigint) {
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(12, '0').replace(/0+$/, '');
  return `${whole}${fraction ? '.' + fraction : ''}`;
}
export function transactionAmount(
  amount: string,
  currency: string,
  precise = false,
  unit = currency === 'RUB' ? 'GF' : '$',
): string {
  if (typeof amount === 'string' && /^-\d+(\.\d+)?$/.test(amount))
    return '−' + transactionAmount(amount.slice(1), currency, precise, unit);
  if (typeof amount !== 'string' || !/^\d+(\.\d+)?$/.test(amount)) return '-';
  if (!['RUB', 'USD'].includes(currency)) return `${formatDecimalAmount(amount)} ${currency}`;
  const [whole, fraction = ''] = amount.split('.');
  let cents = BigInt(whole);
  if (!precise && cents === 0n && /[1-9]/.test(fraction)) {
    return unit ? `< 0,01 ${unit}` : '< 0,01';
  }
  if (!precise && fraction.charAt(0) >= '5') cents += 1n;
  const units = formatNumber(cents / 100n);
  const decimals = (cents % 100n).toString().padStart(2, '0');
  const formatted = `${units},${decimals}${precise ? fraction.replace(/0+$/, '') : ''}`;
  return unit ? `${formatted} ${unit}` : formatted;
}
export function isGroupCharge(t: IPaymentTransaction) {
  return (
    t.credit === 'GR-00' &&
    ['GROUP_TOOL_PURCHASE', 'GROUP_TASK_PURCHASE', 'GROUP_AGENT_PURCHASE'].includes(t.type)
  );
}

export function transactionBalance(t: IPaymentTransaction) {
  const team = t.group?.name
    ? `Команда «${t.group.name}»`
    : t.groupId
      ? `Команда № ${t.groupId}`
      : 'Баланс команды';
  if (t.type === 'GROUP_TOP_UP_PERSONAL') return `Личный баланс → ${team}`;
  if (t.type === 'GROUP_WITHDRAWAL') return `${team} → Личный баланс`;
  return isGroupCharge(t) || (t.type === 'REFUND' && t.debet === 'GR-00') ? team : undefined;
}

export function direction(t: IPaymentTransaction, account: 'PR-00' | 'GR-00' = 'PR-00') {
  return t.credit === account && t.debet !== account
    ? 'expense'
    : t.debet === account && t.credit !== account
      ? 'income'
      : 'other';
}
const toolNames: Record<string, string> = {
  IMAGE: 'Изображение',
  VIDEO: 'Видео',
  VIDEO_RECOGNITION: 'Анализ видео',
  DOCUMENT_READ: 'Чтение документа',
  TTS: 'Озвучка',
  STT: 'Распознавание речи',
  YANDEX: 'Поиск',
};
export function toolName(type: string) {
  return toolNames[type] || type;
}
export function transactionTitle(t: IPaymentTransaction) {
  const types: Record<string, string> = {
    REFUND: 'Возврат',
    PURCHASE: 'Пополнение',
    CORRECTION: 'Корректировка баланса',
    REGISTRATION_BONUS: 'Приветственный бонус',
    GROUP_TOP_UP: 'Пополнение баланса команды',
    GROUP_TOOL_PURCHASE: 'Работа инструмента',
    GROUP_AGENT_PURCHASE: 'Работа агента',
    GROUP_TOP_UP_PERSONAL: 'Перевод на баланс группы',
    GROUP_WITHDRAWAL: 'Вывод с баланса команды',
    TOOL_PURCHASE: 'Работа инструмента',
    AGENT_PURCHASE: 'Работа агента',
  };
  if (types[t.type]) return types[t.type];
  const tools = (t.details?.consumption?.tools || []).filter(
    (tool) => !(tool.pending?.length && tool.amounts?.length === 0),
  );
  if (tools.length) return [...new Set(tools.map((t) => toolName(t.type)))].join(' + ');
  const provider = t.details?.model || '';
  if (provider.includes('CONVERSATION') || provider.includes('TEXT')) return 'Работа ассистента';
  if (provider.includes('IMAGE')) return 'Создание изображения';
  if (provider.includes('VIDEO')) return 'Создание видео';
  return t.type === 'TASK_PURCHASE' || t.type === 'GROUP_TASK_PURCHASE' ? 'Выполнение задачи' : t.type;
}
export function conversationLink(t: IPaymentTransaction) {
  const source = t.details?.source;
  if (
    source?.type !== 'CONVERSATION' ||
    !/^\d+$/.test(String(source.id)) ||
    Number(source.id) <= 0 ||
    !Number.isSafeInteger(Number(source.id))
  )
    return;
  return `/open?conversation=${source.id}`;
}
export function breakdown(t: IPaymentTransaction): { label: string; amount: string }[] | undefined {
  const details = t.details;
  const tools = details?.consumption?.tools;
  if (
    !details?.amounts?.length ||
    !Array.isArray(tools) ||
    !details.model?.includes('CONVERSATION') ||
    !['RUB', 'USD'].includes(t.coinId)
  )
    return;
  const convert = (amounts: { amount: string; coinId: string }[]) => {
    let sum = 0n;
    for (const a of amounts) {
      const value = decimal(a.amount);
      if (value === undefined) return;
      const rate =
        a.coinId === t.coinId
          ? scale
          : decimal(details.rates?.find((r) => r.from === a.coinId && r.to === t.coinId)?.value);
      if (rate === undefined) return;
      sum += (value * rate * 100n) / scale;
    }
    return sum;
  };
  const total = convert(details.amounts);
  const charged = decimal(t.amount);
  if (total === undefined || charged === undefined || total !== charged) return;
  let toolTotal = 0n;
  const rows: { label: string; amount: string }[] = [];
  for (const tool of tools) {
    if (!Array.isArray(tool.amounts) || (tool.status && tool.status !== 'FINAL')) return;
    const value = convert(tool.amounts);
    if (value === undefined) return;
    toolTotal += value;
    rows.push({ label: toolName(tool.type), amount: serial(value) });
  }
  if (toolTotal > total) return;
  return [{ label: 'Ассистент', amount: serial(total - toolTotal) }, ...rows];
}

export function transactionModels(t: IPaymentTransaction) {
  const rows: { label: string; reference: IModelDescription['reference'] }[] = [];
  const confirmed = new Set<string>();
  for (const tool of t.details?.consumption?.tools || []) {
    for (const reference of tool.models || []) {
      if (!reference?.provider || !reference.model) continue;
      confirmed.add(tool.type);
      rows.push({ label: `Модель вызова · ${toolName(tool.type)}`, reference });
    }
  }
  const used = new Set(t.details?.consumption?.tools?.map((tool) => tool.type));
  for (const tool of t.details?.options?.tools || []) {
    if (typeof tool !== 'object' || !tool || !used.has(tool.uid) || confirmed.has(tool.uid)) continue;
    const reference = tool.settings?.model;
    if (!reference?.provider || !reference.model) continue;
    rows.push({ label: `Выбранная модель · ${toolName(tool.uid)}`, reference });
  }
  const seen = new Set(rows.map(({ reference }) => modelKey({ reference })));
  const selected = t.details?.options?.model;
  if (selected && t.details?.model) {
    seen.add(modelKey({ reference: { provider: t.details.model, model: selected } }));
  }
  for (const file of t.results || []) {
    if (file.userId !== t.userId) continue;
    const reference = file.origin?.generation?.model;
    if (!reference?.provider || !reference.model) continue;
    const key = modelKey({ reference });
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ label: 'Модель результата', reference });
  }
  return rows;
}

export function transactionFacts(t: IPaymentTransaction) {
  const facts: { label: string; value: string }[] = [];
  if (t.details?.refund) facts.push({ label: 'Списание', value: '№' + t.details.refund.transactionId });
  const order = t.details?.refund?.operationId ?? t.operationId;
  if (order && (t.details?.refund || t.type.endsWith('_PURCHASE')))
    facts.push({ label: 'Заказ', value: order });
  const details = t.details;
  if (details?.options?.model) {
    const model = details.options.model;
    facts.push({
      label: details.model?.includes('CONVERSATION') ? 'Модель ассистента' : 'Модель',
      value: modelTitle({ reference: { provider: details.model || '', model }, name: model }),
    });
  }
  for (const { label, reference } of transactionModels(t)) {
    facts.push({ label, value: modelTitle({ reference, name: reference.model }) });
  }
  const tokens = details?.consumption?.model;
  if (tokens?.input != null) facts.push({ label: 'Входящие токены', value: formatNumber(tokens.input) });
  if (tokens?.output != null) facts.push({ label: 'Исходящие токены', value: formatNumber(tokens.output) });
  const source = details?.source;
  if (source?.type && source.type !== 'CONVERSATION' && source.id != null) {
    const type =
      source.type === 'FILE' ? 'Файл' : source.type === 'AGENT_GRAPH_RUN' ? 'Запуск агента' : source.type;
    facts.push({ label: 'Источник', value: `${type} №${source.id}` });
  }
  return facts;
}
