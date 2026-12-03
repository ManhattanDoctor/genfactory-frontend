import { api } from '../../lib/api';
import type { IFileOutputSettings, IConversation, IMessageCreate, IToolConnection } from '../../lib/types';
import { studioSystem } from './studioPrompt';

export function prepareStudioConversation(
  conversation: IConversation,
  body: IMessageCreate,
  tools: IToolConnection[],
  session: string,
  fileOutput?: IFileOutputSettings,
): Promise<IConversation> {
  return api.editConversation(
    conversation,
    {
      fileOutput,
      system: studioSystem(conversation.system),
      ...(body.settings.isToolsDisabled ? {} : { options: { ...conversation.options, tools } }),
    },
    session,
  );
}
