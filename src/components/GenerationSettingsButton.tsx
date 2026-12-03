import './generation-settings.css';
import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { UserRound, UsersRound } from 'lucide-react';
import { formatBalance, groupLimitPeriods } from '../lib/money';
import type { IFileOutputSettings, ISessionGroup } from '../lib/types';
import { SelectControl } from './SelectControl';
import { FileOutputFields } from './FileOutputEditor';

export function GenerationSettingsButton({
  teams,
  balance,
  output,
  value,
  disabled,
  onChange,
}: {
  teams: ISessionGroup[];
  balance?: string;
  output: IFileOutputSettings;
  value?: number;
  disabled: boolean;
  onChange: (payerId: number | undefined, output: IFileOutputSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const title = value === undefined ? 'Счёт списания: личный' : 'Счёт списания: командный';
  const settingsTitle = 'Настройки генерации';
  const Icon = value === undefined ? UserRound : UsersRound;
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
      <button
        type="button"
        ref={trigger}
        className="icon-button"
        disabled={disabled}
        aria-label={settingsTitle + '. ' + title}
        title={settingsTitle + '. ' + title}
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
                {(teams.length > 0 || value !== undefined) && (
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
                      {value !== undefined && !teams.some((team) => team.id === value) && (
                        <option value={value} disabled>
                          Выбранная команда недоступна
                        </option>
                      )}
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                          {team.budget != null && ' · ' + team.budget + ' GF'}
                          {team.member?.limit != null &&
                            ' · Ваш лимит: ' +
                              team.member.limit +
                              ' GF ' +
                              groupLimitPeriods[team.member.limitPeriod ?? 'total'].toLowerCase()}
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
