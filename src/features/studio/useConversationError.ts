import { useQuery } from '@tanstack/react-query';
import type { IConversation } from '../../lib/types';
import { useEffect, useRef } from 'react';
import { openConversationTopUp } from '../../lib/topUp';
import { needsPersonalTopUp, apiErrorMessage } from '../../lib/errorMessages';

/** The saved error is authoritative; keep socket-only support for older API versions. */
export function useConversationError(conversation?: IConversation) {
  const error = useQuery<(NonNullable<IConversation['error']> & { status?: number }) | null>({
    queryKey: ['conversation-error', conversation?.userId, conversation?.id],
    queryFn: async () => null,
    enabled: false,
  });
  const reason = conversation?.status === 'ERROR' ? (conversation.error ?? error.data) : undefined;
  const needsFunds = needsPersonalTopUp(reason);
  const previous = useRef<{ id?: number; needsFunds: boolean; date?: string } | null>(null);
  useEffect(() => {
    const last = previous.current;
    previous.current = { id: conversation?.id, needsFunds, date: conversation?.lastMessageDate };
    if (
      needsFunds &&
      last &&
      last.id === conversation?.id &&
      (!last.needsFunds || last.date !== conversation?.lastMessageDate)
    )
      openConversationTopUp(conversation!.id);
  }, [conversation?.id, conversation?.lastMessageDate, needsFunds]);
  return reason ? apiErrorMessage(reason, conversation?.error ? 400 : error.data?.status || 500) : undefined;
}
