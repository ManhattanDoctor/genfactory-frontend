import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { api, getSession } from '../../lib/api';
import { isLibraryFile } from '../../lib/files';
import type { IAttachment, IReferenceDraft } from './studioTypes';

export function useDraftReferences(
  draftScope: string,
  userId: number | undefined,
  session: string | null,
  setAttachments: Dispatch<SetStateAction<IAttachment[]>>,
) {
  const [restoringReferences, setRestoringReferences] = useState<{
    scope: string;
    values: Array<IReferenceDraft>;
  }>();
  useEffect(() => {
    if (!restoringReferences || restoringReferences.scope !== draftScope || !userId || !session) return;
    let cancelled = false;
    const sid = session;
    const values = restoringReferences.values.filter((item) => item && typeof item.name === 'string');
    const pending: IAttachment[] = values.map((item) => ({
      id: crypto.randomUUID(),
      name: item.name,
      url: '',
      type: 'image/',
      slot: item.slot === 'start' || item.slot === 'end' ? item.slot : undefined,
      restoreId: item.id,
      isUnavailable: true,
    }));
    setAttachments(pending);
    void Promise.all(
      values.map(async (item, index): Promise<IAttachment> => {
        const slot = item.slot === 'start' || item.slot === 'end' ? item.slot : undefined;
        const id =
          item.userId === userId && Number.isSafeInteger(item.id) && item.id! > 0 ? item.id : undefined;
        if (id) {
          try {
            const file = await api.file(id, sid);
            if (isLibraryFile(file, userId) && (file.type === 'IMAGE' || file.type === 'VIDEO')) {
              return {
                id: pending[index].id,
                name: file.name,
                url: file.path,
                type: file.mime,
                saved: file,
                slot,
              };
            }
          } catch {
            // Keep an unavailable reference visible; never silently generate without it.
          }
        }
        return {
          id: crypto.randomUUID(),
          name: item.name,
          url: '',
          type: 'image/',
          slot,
          restoreId: id,
          isUnavailable: true,
        };
      }),
    ).then((items) => {
      if (cancelled || getSession() !== sid) return;
      // Keep removals made while file metadata was loading.
      setAttachments((previous) =>
        previous.flatMap((item) => {
          const index = pending.indexOf(item);
          return index === -1 ? [item] : [items[index]];
        }),
      );
      setRestoringReferences(undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [restoringReferences, draftScope, session, userId, setAttachments]);
  return [restoringReferences, setRestoringReferences] as const;
}
