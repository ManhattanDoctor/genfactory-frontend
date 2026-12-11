/// <reference lib="es2023.intl" />
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 20 });

export function formatNumber(value: number | bigint | string): string {
  return numberFormat.format(value as number | bigint | `${number}`);
}

// Preserve every fractional digit for amounts whose currency scale is unknown.
export function formatDecimalAmount(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return value;
  const [, sign, units, fraction] = match;
  return sign + formatNumber(BigInt(units)) + (fraction ? ',' + fraction : '');
}
