import './generation-settings.css';
import { GenerationEstimate, type GenerationEstimateRequest } from './GenerationEstimate';
import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Folder, UserRound, UsersRound } from 'lucide-react';
import { formatBalance } from '../lib/money';
import type { IFileOutputSettings, ISessionGroup } from '../lib/types';
import { SelectControl } from './SelectControl';
import { FileOutputFields } from './FileOutputEditor';

export function GenerationSettingsButton({
  teams,
  estimate,
  balance,
  output,
  value,
  disabled,
  onChange,
}: {
  teams: ISessionGroup[];
  estimate?: GenerationEstimateRequest;
  balance?: string;
  output: IFileOutputSettings;
  value?: number;
  disabled: boolean;
  onChange: (payerId: number | undefined, output: IFileOutputSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const settingsTitle = 'Настройки результата';
  const personal = value === undefined;
  const folderOnly = personal && !teams.length;
  const title = folderOnly
    ? 'Папка и теги результата'
    : settingsTitle + (personal ? ' · Личный счёт' : ' · Командный счёт');
  const Icon = folderOnly ? Folder : personal ? UserRound : UsersRound;
  const wallets = teams.filter((team) => team.coinId === 'RUB');
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const panelId = useId();
  const form = trigger.current?.form;
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest('dialog[open]')) return;
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <>
      {estimate && <GenerationEstimate request={estimate} />}
      <button
        type="button"
        ref={trigger}
        className="icon-button generation-settings-trigger"
        disabled={disabled}
        aria-label={title}
        title={title}
        aria-controls={open ? panelId : undefined}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon size={18} aria-hidden="true" />
      </button>
      {open &&
        form &&
        createPortal(
          <section
            ref={panel}
            tabIndex={-1}
            id={panelId}
            aria-label={settingsTitle}
            className="generation-settings-panel"
            onKeyDown={(event) => {
              if ((event.target as Element).closest('dialog')) return;
              if (event.key === 'Escape') {
                event.stopPropagation();
                close();
              }
              if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
            }}
          >
            <div className="panel-scroll">
              <FileOutputFields value={output} disabled={disabled} onChange={(next) => onChange(value, next)}>
                {(wallets.length > 0 || value !== undefined) && (
                  <label className="setting-field">
                    <span>Счёт списания</span>
                    <SelectControl
                      disabled={disabled}
                      value={value ?? 'personal'}
                      onChange={(event) =>
                        onChange(
                          event.target.value === 'personal' ? undefined : Number(event.target.value),
                          output,
                        )
                      }
                    >
                      <option value="personal">
                        Личный счёт · {formatBalance(balance ?? '0', 'RUB')} GF
                      </option>
                      {value !== undefined && !wallets.some((team) => team.id === value) && (
                        <option value={value} disabled>
                          Выбранная команда недоступна
                        </option>
                      )}
                      {wallets.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                          {team.budget != null && ` · ${team.budget} GF`}
                        </option>
                      ))}
                    </SelectControl>
                  </label>
                )}
              </FileOutputFields>
            </div>
          </section>,
          form,
        )}
    </>
  );
}
