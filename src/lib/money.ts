/// <reference lib="es2023.intl" />
import { formatDecimalAmount } from './formatNumber';
import { LanguageLocale } from '@ts-core/language';
import type { ISessionGroup } from './types';

const balanceFormat = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// The team budget is already a decimal amount in major units.
export function formatTeamBudget(budget: string): string {
  return balanceFormat.format(budget as `${number}`);
}

export function teamWalletLabel(team: ISessionGroup): string {
  return team.budget == null ? team.name : `${team.name} · ${formatTeamBudget(team.budget)} GF`;
}

// Gnosis account balances and payment transactions are in minor currency units.
// Provider cost amounts use major units and must not use this formatter.
export function formatBalance(amount: string | undefined, currency: string): string {
  if (amount === undefined) return '-';
  if (!['RUB', 'USD'].includes(currency)) return formatDecimalAmount(amount);
  const value = Number(amount);
  return Number.isFinite(value) ? balanceFormat.format(value / 100) : '-';
}

export function currencyLabel(currency: string): string {
  return currency === 'RUB' ? 'GF' : currency;
}

const language = new LanguageLocale('ru', {
  memberCount: '{count, plural, one {# участник} few {# участника} many {# участников} other {# участника}}',
});

export function teamSummary(team: ISessionGroup): string {
  const count = team.memberCount ?? (team.members?.length || undefined);
  return [
    team.budget != null && `${formatTeamBudget(team.budget)} ${currencyLabel(team.coinId)}`,
    count !== undefined && language.translate('memberCount', { count }),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function minorUnits(input: string): string | undefined {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(input.trim());
  if (!match) return;
  const amount = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
  if (amount > 0n && amount <= Number.MAX_SAFE_INTEGER) return amount.toString();
}

export const groupLimitPeriods = {
  total: 'За всё время',
  day: 'В день',
  week: 'В неделю',
  month: 'В месяц',
  quarter: 'В квартал',
  year: 'В год',
};

export const topUpAmounts = [500, 1000, 3000, 5000] as const;
