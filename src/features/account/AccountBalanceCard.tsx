import type { ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { SectionHeading } from '../../components/SectionHeading';
import { currencyLabel } from '../../lib/money';

export function AccountBalanceCard({
  title,
  balances,
  topUpLabel,
  onTopUp,
  refresh,
  children,
}: {
  title: string;
  balances: [string, string][];
  topUpLabel: string;
  onTopUp?: () => void;
  refresh?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="account-card balance-card">
      <div className="balance-head">
        <div className="balance-label-row">
          <span className="wallet-ico" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="3" y="6" width="18" height="13" rx="2" />
              <path d="M3 10h18" />
              <circle cx="16.5" cy="14.5" r="1.2" />
            </svg>
          </span>
          <SectionHeading primary>{title}</SectionHeading>
        </div>
        <div className="account-balance-actions">
          {refresh}
          {onTopUp && (
            <button
              type="button"
              className="btn-plus"
              aria-label={topUpLabel}
              title={topUpLabel}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                onTopUp();
              }}
            >
              <Plus aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {balances.map(([currency, value]) => (
        <div className="balance-row" key={currency}>
          <strong>{value}</strong>
          <span>{currencyLabel(currency)}</span>
        </div>
      ))}
      {children && <p className="muted">{children}</p>}
    </section>
  );
}
