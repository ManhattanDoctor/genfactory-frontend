import { expect, it, vi } from 'vitest';
import axios from 'axios';
import { GenfactoryClient } from '../src/features/admin/GenfactoryClient';
import { sessionService } from '../src/lib/SessionService';

it('uses the Genfactory prefix, encodes IDs and sends the expected publication version', async () => {
  const client = new GenfactoryClient('session', 'https://example.test');
  const access = vi.spyOn(sessionService, 'access').mockResolvedValue('access');
  const original = axios.defaults.adapter;
  const adapter = vi.fn(async () => ({ status: 200, statusText: 'OK', data: {}, headers: {}, config: {} }));
  axios.defaults.adapter = adapter as typeof original;
  try {
    await client.templateList(2, 'ACTIVE', 'тов', 'image');
    await client.templateTags('тов');
    await client.templateGet('10');
    await client.templateCreate('image', 'Тест');
    await client.templateStatus('10', 3, 'HIDDEN');
    expect(access).toHaveBeenCalledTimes(5);
    expect(adapter.mock.calls.map((call) => (call as unknown as [object])[0])).toMatchObject([
      {
        baseURL: 'https://example.test',
        url: 'genfactory/api/admin/template',
        params: { pageIndex: 2, pageSize: 20, status: 'ACTIVE', search: 'тов', kind: 'image' },
      },
      { url: 'genfactory/api/admin/template/tags', params: { search: 'тов' } },
      { url: 'genfactory/api/admin/template/10' },
      { method: 'post', data: JSON.stringify({ kind: 'image', title: 'Тест' }) },
      {
        method: 'post',
        url: 'genfactory/api/admin/template/10/status',
        data: '{"lockVersion":3,"status":"HIDDEN"}',
      },
    ]);
  } finally {
    axios.defaults.adapter = original;
    access.mockRestore();
    client.destroy();
  }
});

it('sends the draft lock when saving and publishing', async () => {
  const client = new GenfactoryClient('session', 'https://example.test');
  const item = {
    id: '7',
    title: 'Редакция',
    kind: 'image' as const,
    lockVersion: 2,
    status: 'HIDDEN' as const,
    position: null,
    content: { prompt: '', mediaPrefix: null, media: {}, fields: {}, settings: {} },
  };
  const form = { title: 'Правка', prompt: '{NAME}', position: null, fields: {}, settings: {} };
  const call = vi.spyOn(client, 'call').mockResolvedValue(item);
  try {
    await client.templateEdit(item, form);
    await client.templateStatus(item.id, item.lockVersion, 'ACTIVE');
    expect(call.mock.calls).toEqual([
      ['genfactory/api/admin/template/7', { method: 'put', data: { ...form, lockVersion: 2 } }],
      [
        'genfactory/api/admin/template/7/status',
        { method: 'post', data: { lockVersion: 2, status: 'ACTIVE' } },
      ],
    ]);
  } finally {
    call.mockRestore();
    client.destroy();
  }
});
