import type { ReactElement } from 'react';
import { formatNumber } from '../lib/formatNumber';
import type { IGnosisFile } from '../lib/types';
import './file-generation.css';

export function VideoResultNotice({ file }: { file: Pick<IGnosisFile, 'origin'> }): ReactElement | null {
  const { aspectRatio, duration } = file.origin?.videoWarnings ?? {};
  if (!aspectRatio && !duration) return null;
  const seconds = duration && formatNumber(Number(duration.actual.toFixed(2)));
  const values = duration?.supportedDurations;
  const allowed =
    values?.length && values.length > 3 && values.every((value, i) => value === values[0] + i)
      ? `от ${values[0]} до ${values[values.length - 1]}`
      : values?.join(' или ');
  return (
    <div role="status" className="video-result-notice" aria-label="Отличия от настроек видео">
      {aspectRatio && (
        <p>
          Формат видео {aspectRatio.actual} вместо {aspectRatio.expected}.{' '}
          {aspectRatio.sourceFrame
            ? 'Модель сохраняет пропорции первого кадра. Подберите кадр нужного формата.'
            : 'Точная причина неизвестна.'}
        </p>
      )}
      {duration && (
        <p>
          Длительность видео {seconds} с вместо {formatNumber(duration.expected)} с. Точная причина
          неизвестна.{allowed && ` Для этого режима доступно ${allowed} с.`}
        </p>
      )}
    </div>
  );
}
