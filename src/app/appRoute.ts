import { parsePath } from 'react-router-dom';
import { templateIdFromPath, templateListPath } from './templateRoute';

const privatePaths = new Set([
  '/admin/finance',
  '/admin/pricing',
  '/admin/credits',
  '/admin/actions',
  '/admin/statistics',
  '/admin/templates',
  '/artifacts',
  '/library',
  '/account',
  '/group/:id',
  '/history',
]);

export function appRoute(pathname: string) {
  const templateId = templateIdFromPath(pathname);
  const teamId = /^\/group\/([1-9]\d*)\/?$/i.exec(pathname)?.[1];
  const path = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const sectionPath = templateId ? templateListPath : teamId ? '/group/:id' : path;
  return { path, sectionPath, templateId, teamId, requiresAccount: privatePaths.has(sectionPath) };
}

const workspacePaths = new Set([
  '/open',
  '/chat',
  '/image',
  '/video',
  '/agent',
  '/prompt',
  '/script',
  '/audio',
  '/templates',
  '/brand',
]);

export function loginDestination(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return;
  const { pathname, search = '', hash = '' } = parsePath(value);
  if (!pathname) return;
  const { path, requiresAccount } = appRoute(pathname);
  if (requiresAccount || workspacePaths.has(path)) return { pathname, search, hash };
}
