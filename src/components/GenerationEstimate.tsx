import { formatNumber } from '../lib/formatNumber';
import { hashKey, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { IFileReference, IModelDescription } from '../lib/types';
import { api } from '../lib/api';
import { currencyLabel } from '../lib/money';
import { useAuth } from '../features/auth/AuthProvider';

const smallPriceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

export type GenerationEstimateRequest = Parameters<typeof api.taskEstimate>[0];

export function mediaEstimateRequest(
  model: IModelDescription,
  options: Record<string, unknown>,
  references: IFileReference[],
  prompt: string,
  referenceMode?: 'frames' | 'references',
  payer?: GenerationEstimateRequest['payer'] | null,
): GenerationEstimateRequest | undefined {
  if (model.status === 'DISABLED' || (references.length && !prompt.trim())) return;
  const gpt = /^openai\/gpt-image-2(?:\.[56]-(?:flare|sunburst))?$/.test(model.reference.model);
  const mai = /^microsoft\/mai-image-2\.[67](?:-flash)?$/.test(model.reference.model);
  const includePrompt =
    model.reference.provider === 'OPEN_ROUTER_IMAGE' &&
    (mai || (gpt && options.quality && options.quality !== 'auto')) &&
    prompt.trim();
  const { frameImages, inputReferences, ...pricingOptions } = options;
  return {
    ...(payer && { payer }),
    model: model.reference.provider,
    options: { ...pricingOptions, model: model.reference.model },
    ...(references.length
      ? { task: { prompt, references, referenceMode } }
      : includePrompt
        ? { task: { prompt } }
        : {}),
  };
}

export function GenerationEstimate({ request }: { request: GenerationEstimateRequest }) {
  const { user } = useAuth();
  const key = hashKey(['task-estimate', user?.id, request]);
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(key), 300);
    return () => clearTimeout(timer);
  }, [key]);
  const estimate = useQuery({
    queryKey: ['task-estimate', user?.id, request],
    queryFn: ({ signal }) => api.taskEstimate(request, signal),
    enabled: !!user && settled === key,
    staleTime: 60_000,
    retry: false,
  });
  const result = estimate.data;
  if (estimate.isError || !result || (result.status !== 'FIXED' && result.status !== 'ESTIMATED'))
    return null;
  const total = result.total;
  if (!total?.coinId || typeof total.amount !== 'string' || !/^\d+(\.\d+)?$/.test(total.amount)) return null;
  const [units, fraction = ''] = total.amount.split('.');
  const whole = BigInt(units);
  const small = whole === 0n && /[1-9]/.test(fraction);
  const amount = small
    ? smallPriceFormat.format(total.amount as `${number}`)
    : formatNumber(whole + (fraction.charAt(0) >= '5' ? 1n : 0n));
  const prefix = result.status === 'ESTIMATED' ? '≈ ' : '';
  const price = small && amount === '0' ? '< 0,1' : prefix + amount;
  return (
    <span className="generation-estimate" title="Предварительная стоимость генерации">
      {price} {currencyLabel(total.coinId)}
    </span>
  );
}
