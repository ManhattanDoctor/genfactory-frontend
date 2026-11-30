import { getGnosisApiUrl } from '../../lib/runtimeConfig';
import { type ITransportCommandOptions, type ITransportHttpRequest, LoggerLevel } from '@ts-core/common';
import { Client } from '../../../.gnosis-client/api/Client';
import { sessionService } from '../../lib/SessionService';
import type { IPagination } from '../../lib/types';

import type { TemplateFields } from '../content-studio/materials';

const path = 'genfactory/api/admin/template';
export type Kind = 'image' | 'video' | 'presentation';
export type TemplateStatus = 'ACTIVE' | 'HIDDEN' | 'DELETED';
export interface TemplateItem {
  id: string;
  title: string;
  kind: Kind;
  lockVersion: number;
  status: TemplateStatus;
}
export interface TemplateForm {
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
    private readonly session: string,
    origin: string,
  ) {
    super(console, sessionService.token, origin, LoggerLevel.NONE);
  }

  public override async call<V = any, U = any>(
    path: string,
    request?: ITransportHttpRequest<U>,
    options?: ITransportCommandOptions,
  ): Promise<V> {
    const url = path.startsWith('api/') ? (await getGnosisApiUrl()) + path.slice('api'.length) : path;
    return super.call<V, U>(url, request, options);
  }

  protected async checkRefreshable(): Promise<void> {
    await sessionService.access(this.session);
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
