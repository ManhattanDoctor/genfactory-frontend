import { MathUtil } from '@ts-core/common';
import { formatDecimalAmount } from '../../lib/formatNumber';

export const pricingScopes = ['Общая наценка', 'Личный кошелёк', 'Команда', 'Участник команды'];

export function billingRuleTitle(userId?: number, groupId?: number): string {
  if (groupId) return 'Команда №' + groupId + (userId ? ' · участник №' + userId : '');
  return userId ? 'Личный кошелёк №' + userId : pricingScopes[0];
}

export function signedPercent(value: string): string {
  return (MathUtil.greaterThan(value, '0') ? '+' : '') + formatDecimalAmount(value) + '%';
}
