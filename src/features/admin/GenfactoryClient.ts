import { getGenfactoryApiUrl, getGnosisApiUrl } from '../../lib/runtimeConfig';
import { type ITransportCommandOptions, type ITransportHttpRequest, LoggerLevel } from '@ts-core/common';
import { Client } from '../../../.gnosis-client/api/Client';
import { sessionService } from '../../lib/SessionService';
import type { IPagination } from '../../lib/types';

import type { TemplateFields } from '../content-studio/materials';

const path = 'admin/template';
export type Kind = 'image' | 'video' | 'presentation';
export type TemplateStatus = 'ACTIVE' | 'HIDDEN' | 'DELETED';
export interface TemplateItem {
  id: string;
  title: string;
  kind: Kind;
  lockVersion: number;
  status: TemplateStatus;
}
export type MediaRole = 'main' | 'cover' | 'reference';
export interface MediaUpload {
  id: string;
  role: MediaRole;
  media: TemplateDetails['content']['media'];
}
export interface TemplateForm {
  uploads?: { ids: string[] };
  status?: TemplateStatus;
  title: string;
  prompt: string;
  settings: {
    tags?: string[];
    model?: { provider: string; model: string };
    modelTitle?: string;
    ratio?: string;
    recommendedDuration?: number;
    addedAt?: string;
    references?: { min: number; max?: number };
  };
  fields: TemplateFields;
  position: number | null;
  refreshMedia?: boolean;
}
export type TemplateCreateContent = Pick<TemplateForm, 'prompt' | 'settings' | 'fields'>;

export interface TemplateDetails extends TemplateItem {
  position: number | null;
  content: Pick<TemplateForm, 'prompt' | 'settings' | 'fields'> & {
    mediaPrefix: string | null;
    media: { src?: string; viewSrc?: string; poster?: string; previewSrc?: string; previewRatio?: string };
  };
}

export class GenfactoryClient extends Client {
  public constructor(
    private readonly session: string | null,
    origin: string,
  ) {
    super(console, session ? sessionService.token : null, origin, LoggerLevel.NONE);
  }

  protected override get healthUrl(): string {
    return 'health';
  }

  public override async call<V = any, U = any>(
    path: string,
    request?: ITransportHttpRequest<U>,
    options?: ITransportCommandOptions,
  ): Promise<V> {
    const url = path.startsWith('api/')
      ? (await getGnosisApiUrl()) + path.slice('api'.length)
      : (await getGenfactoryApiUrl()) + '/' + path;
    return super.call<V, U>(path, { ...request, url }, options);
  }

  protected async checkRefreshable(): Promise<void> {
    if (!this.session) throw new Error('Session required');
    await sessionService.access(this.session);
  }

  public async uploadMedia(
    id: string,
    role: MediaRole,
    file: File,
    progress: (percent: number) => void,
    signal: AbortSignal,
  ): Promise<MediaUpload> {
    if (!this.session) throw new Error('Session required');
    const token = await sessionService.access(this.session);
    const base = await getGenfactoryApiUrl();
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const abort = () => xhr.abort();
      xhr.open('POST', base + '/' + path + '/' + encodeURIComponent(id) + '/media/' + role);
      xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.responseType = 'json';
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) progress(Math.round((event.loaded * 100) / event.total));
      };
      xhr.onload = () => {
        if (xhr.status === 201 && xhr.response?.id) resolve(xhr.response);
        else
          reject(
            new Error(
              xhr.status === 413
                ? 'Файл слишком большой.'
                : xhr.status === 422
                  ? file.type.startsWith('video/')
                    ? 'Для видео нужен файл MP4 с кодеком H.264.'
                    : 'Не удалось обработать медиафайл.'
                  : xhr.response?.message === 'TEMPLATE_PREVIEW_UNAVAILABLE'
                    ? 'Сервис превью временно недоступен. Повторите загрузку.'
                    : 'Не удалось загрузить файл.',
            ),
          );
      };
      xhr.onerror = () => reject(new Error('Не удалось подключиться к серверу.'));
      xhr.onabort = () => reject(new Error('Загрузка отменена.'));
      xhr.onloadend = () => signal.removeEventListener('abort', abort);
      signal.addEventListener('abort', abort, { once: true });
      xhr.send(file);
    });
  }

  public templateList(
    pageIndex: number,
    status?: TemplateStatus,
    search?: string,
    kind?: string,
  ): Promise<IPagination<TemplateItem>> {
    return this.call(path, {
      data: {
        pageIndex,
        pageSize: 20,
        ...(status ? { status } : {}),
        ...(search ? { search } : {}),
        ...(kind ? { kind } : {}),
      },
    });
  }

  public templateTags(search: string): Promise<{ items: string[] }> {
    return this.call(`${path}/tags`, { data: { search } });
  }

  public templateGet(id: string): Promise<TemplateDetails> {
    return this.call(`${path}/${encodeURIComponent(id)}`);
  }

  public templateCreate(
    kind: 'image' | 'video',
    title: string,
    content?: TemplateCreateContent,
  ): Promise<TemplateDetails> {
    return this.call(path, { method: 'post', data: { kind, title, ...(content && { content }) } });
  }

  public templateEdit(item: TemplateDetails, form: TemplateForm): Promise<TemplateDetails> {
    return this.call(`${path}/${encodeURIComponent(item.id)}`, {
      method: 'put',
      data: { ...form, lockVersion: item.lockVersion },
    });
  }

  public templateStatus(id: string, lockVersion: number, status: TemplateStatus): Promise<TemplateDetails> {
    return this.call(`${path}/${encodeURIComponent(id)}/status`, {
      method: 'post',
      data: { lockVersion, status },
    });
  }
}
