import type { QueryClient } from '@tanstack/react-query';
import { api, getSession, RequestOutcomeError } from '../../lib/api';
import type {
  IConversationMessage,
  IFileOutputSettings,
  IMessageCreate,
  IPagination,
  IToolConnection,
} from '../../lib/types';
import { scheduleRefresh } from '../realtime/queryRefresh';
import { messageReferences } from './studioAgent';
import { prepareStudioConversation } from './prepareStudioConversation';

interface Entry {
  id: string;
  title: string;
  body: IMessageCreate;
  tools: IToolConnection[];
  fileOutput?: IFileOutputSettings;
}

interface State {
  waiting: Entry[];
  sending?: Entry & { afterMessageId: number };
  pause?: string;
}

export class ConversationQueue {
  // --------------------------------------------------------------------------
  //
  //  Static Methods
  //
  // --------------------------------------------------------------------------

  public static matches(
    message: IConversationMessage,
    request: Pick<IMessageCreate, 'text' | 'references'>,
    afterMessageId: number,
  ): boolean {
    if (message.role !== 'USER' || message.id <= afterMessageId || message.text !== request.text)
      return false;
    const references = request.references ?? [];
    const savedReferences = messageReferences(message) ?? [];
    return (
      savedReferences.length === references.length &&
      references.every((reference, index) => {
        const saved = savedReferences[index];
        return saved?.type === reference.type && saved.id === reference.id && saved.url === reference.url;
      })
    );
  }

  // --------------------------------------------------------------------------
  //
  //  Properties
  //
  // --------------------------------------------------------------------------

  private state: State = { waiting: [] };
  private running: boolean = false;
  private allowPreviousError: boolean = false;
  private readonly listeners: Set<() => void> = new Set();
  private readonly key: string;

  // --------------------------------------------------------------------------
  //
  //  Constructor
  //
  // --------------------------------------------------------------------------

  public constructor(
    private client: QueryClient,
    private user: number,
    private id: number,
    private sid: string,
  ) {
    this.key = `genfactory.chat.queue.${user}.${id}`;
    const saved = sessionStorage.getItem(this.key);
    if (saved) {
      this.state = JSON.parse(saved);
      this.state.pause = this.state.sending
        ? 'Проверьте последнее сообщение в истории перед продолжением.'
        : 'Очередь приостановлена после возвращения.';
    }
  }

  // --------------------------------------------------------------------------
  //
  //  Public Methods
  //
  // --------------------------------------------------------------------------

  public get occupied(): boolean {
    return !!(this.state.waiting.length || this.state.sending || this.state.pause);
  }

  public pauseAfterFailure(): void {
    if (this.occupied)
      this.save({ ...this.state, pause: 'Предыдущий запрос прерван. Проверьте результат в истории.' });
  }

  public readonly snapshot = (): State => this.state;
  public readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public add(
    title: string,
    body: IMessageCreate,
    tools: IToolConnection[],
    fileOutput?: IFileOutputSettings,
  ): void {
    const entry = structuredClone({ id: crypto.randomUUID(), title, body, tools, fileOutput });
    this.save({ ...this.state, waiting: [...this.state.waiting, entry] });
    void this.run();
  }

  public remove(id: string): void {
    const waiting = this.state.waiting.filter((item) => item.id !== id);
    this.save({
      ...this.state,
      waiting,
      pause: waiting.length || this.state.sending ? this.state.pause : undefined,
    });
  }

  public async checkHistory(firstPage?: IPagination<IConversationMessage>): Promise<void> {
    const item = this.state.sending;
    if (!item || !this.state.pause || getSession() !== this.sid) return;
    try {
      for (let page = 0; ; page++) {
        const messages =
          page === 0 && firstPage ? firstPage : await api.messages(this.id, page, undefined, this.sid);
        if (getSession() !== this.sid || this.state.sending !== item) return;
        const accepted = messages.items.some((message) =>
          ConversationQueue.matches(message, item.body, item.afterMessageId),
        );
        if (accepted) {
          this.save({
            waiting: this.state.waiting,
            pause: this.state.waiting.length
              ? 'Сообщение с этим текстом и вложениями есть в истории.'
              : undefined,
          });
          return;
        }
        if (
          page + 1 >= messages.pages ||
          !messages.items.length ||
          messages.items.some((message) => message.id <= item.afterMessageId)
        )
          break;
      }
      if (firstPage) return;
      this.save({
        ...this.state,
        pause: 'Подтверждения в истории пока нет. Можно проверить ещё раз или пропустить запрос.',
      });
    } catch {
      if (!firstPage && getSession() === this.sid && this.state.sending === item)
        this.save({ ...this.state, pause: 'Не удалось проверить историю беседы.' });
    }
  }

  public resume(): void {
    this.save({ waiting: this.state.waiting });
    this.allowPreviousError = true;
    void this.run();
  }

  // --------------------------------------------------------------------------
  //
  //  Private Methods
  //
  // --------------------------------------------------------------------------

  private save(state: State): void {
    if (state.waiting.length || state.sending || state.pause)
      sessionStorage.setItem(this.key, JSON.stringify(state));
    else sessionStorage.removeItem(this.key);
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }

  private async run(): Promise<void> {
    if (this.running || this.state.pause) return;
    this.running = true;
    const current = () => getSession() === this.sid;
    try {
      while (current() && this.state.waiting.length && !this.state.pause) {
        const item = this.state.waiting[0];
        const fresh = await api.conversation(this.id, undefined, this.sid);
        if (!current() || this.state.waiting[0] !== item || this.state.pause) continue;
        if (fresh.userId !== this.user) throw new Error('Беседа недоступна.');
        if (
          fresh.status === 'LOADING' ||
          this.client.isMutating({
            mutationKey: ['send-message', this.user],
            predicate: (mutation) => (mutation.state.variables as { id?: number })?.id === this.id,
          })
        ) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }
        if (fresh.status === 'ERROR' && !this.allowPreviousError)
          throw new Error('Предыдущий запрос завершился ошибкой.');
        this.allowPreviousError = false;
        const history = await api.messages(this.id, 0, undefined, this.sid);
        if (!current() || this.state.waiting[0] !== item || this.state.pause) continue;
        const afterMessageId = Math.max(0, ...history.items.map((message) => message.id));
        const active = () => current() && this.state.waiting[0] === item && !this.state.pause;
        const edited = await prepareStudioConversation(
          fresh,
          item.body,
          item.tools,
          this.sid,
          item.fileOutput,
        );
        if (!active()) continue;
        this.client.setQueryData(['conversation', this.user, this.id], edited);
        this.save({ waiting: this.state.waiting.slice(1), sending: { ...item, afterMessageId } });
        try {
          await this.client
            .getMutationCache()
            .build(this.client, {
              mutationKey: ['send-message', this.user],
              retry: false,
              mutationFn: ({ id, body, sid }: { id: number; body: IMessageCreate; sid: string }) =>
                api.sendMessage(id, body, sid),
            })
            .execute({ id: this.id, body: item.body, sid: this.sid });
        } finally {
          if (current())
            scheduleRefresh(
              this.client,
              this.user,
              this.sid,
              [
                'conversation',
                'messages',
                'conversations',
                'files',
                'account',
                'active-jobs',
                'active-tasks',
              ],
              this.id,
            );
        }
        if (current()) this.save({ waiting: this.state.waiting });
      }
    } catch (error) {
      if (current()) {
        const sending = error instanceof RequestOutcomeError ? this.state.sending : undefined;
        this.save({
          waiting: this.state.waiting,
          sending,
          pause: error instanceof Error ? error.message : 'Не удалось отправить запрос.',
        });
      }
    } finally {
      this.running = false;
    }
  }
}

const queues = new Map<number, ConversationQueue>();
let session: string | undefined;
export function conversationQueue(
  client: QueryClient,
  user: number,
  id: number,
  sid: string,
): ConversationQueue {
  if (session !== sid) {
    queues.clear();
    session = sid;
  }
  let queue = queues.get(id);
  if (!queue) {
    queue = new ConversationQueue(client, user, id, sid);
    queues.set(id, queue);
  }
  return queue;
}
