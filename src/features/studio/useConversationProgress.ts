import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { useConversationRoom, useRealtime } from '../realtime/RealtimeProvider';
import type { IConversation } from '../../lib/types';
import { readTools } from './progress';

export function useConversationProgress(conversation: IConversation) {
  const client = useQueryClient();
  const { session } = useAuth();
  const { connected } = useRealtime();
  useConversationRoom(conversation.id);
  const running = conversation.status === 'LOADING';
  const progress = useQuery({
    queryKey: ['conversation-progress', conversation.userId, conversation.id],
    enabled: running && !!session,
    queryFn: async ({ signal }) => ({
      value: await api.progress(`conversation${conversation.id}`, signal),
      at: Date.now(),
    }),
    retry: false,
  });
  const runningConversation = useRef<string | null>(null);
  useEffect(() => {
    const key = `${conversation.userId}:${conversation.id}`;
    if (!running && runningConversation.current === key) {
      client.setQueryData(['conversation-progress', conversation.userId, conversation.id], {
        value: null,
        at: Date.now(),
      });
    }
    runningConversation.current = running ? key : null;
  }, [client, running, conversation.userId, conversation.id]);
  return {
    tools: running ? readTools(progress.data?.value?.data?.tools) : [],
    unavailable: running && !!progress.error && !connected,
  };
}
