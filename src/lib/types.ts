import type { ITaskFailure, IManagementTaskFailure } from '../../.gnosis-client/api/task/ITaskFailure';
export type ManagementTaskFailure = Omit<IManagementTaskFailure, 'createdDate'> & { createdDate: string };
export type TaskFailure = Omit<ITaskFailure, 'createdDate'> & { createdDate: string };
import type { IApplicationContext } from '../../.gnosis-client/application';
import type { IGroupGetDtoResponse } from '../../.gnosis-client/api/group';
export enum FileReferenceType {
  FILE = 'FILE',
  URL = 'URL',
}
export interface IFileReference {
  type: FileReferenceType;
  id?: number;
  url?: string;
  mime?: string;
}

export type MediaKind = 'image' | 'video';
export interface ISchema {
  'x-videoInput'?: {
    autoRatio?: boolean;
    frameRatio?: 'source' | 'crop';
    referenceDurations?: number[];
  };
  'x-referenceLimits'?: Record<
    string,
    {
      maxItems: number;
      maxBytes?: number;
      minPixels?: number;
      minSide?: number;
      maxSide?: number;
      maxAspectRatio?: number;
      minDuration?: number;
      maxTotalDuration?: number;
      maxCombinedDuration?: number;
      mimeTypes?: string[];
    }
  >;
  type?: string;
  description?: string;
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  properties?: Record<string, ISchema>;
  items?: ISchema;
  required?: string[];
  additionalProperties?: boolean | ISchema;
  allOf?: ISchema[];
  anyOf?: ISchema[];
  [key: string]: unknown;
}
export interface IModelDescription {
  id?: number;
  status?: 'ACTIVE' | 'HIDDEN' | 'DISABLED';
  sortOrder?: number;
  reference: { provider: string; model: string };
  name: string;
  schema: ISchema;
  capabilities?: string[];
}
export interface IPreviewMedia {
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
  url?: string;
  mime?: string;
  width?: number;
  height?: number;
  size?: number;
  duration?: number;
}
export interface IPreview {
  image?: IPreviewMedia;
  video?: IPreviewMedia;
}
export interface IFileOutputSettings {
  groupId?: number | null;
  directory?: string | null;
  tags?: string[];
}
export interface IFileGeneration {
  referenceMode?: 'frames' | 'references';
  references?: IFileReference[];
  model: IModelDescription['reference'];
  prompt: string;
  options: Record<string, unknown>;
  maskFileId?: number;
}
export interface IGnosisFile {
  origin?: {
    application?: IApplicationContext;
    kind: 'UPLOAD' | 'GENERATION' | 'PROCESSING';
    generation?: IFileGeneration;
    videoWarnings?: {
      aspectRatio?: { expected: string; actual: string; sourceFrame?: boolean };
      duration?: { expected: number; actual: number; supportedDurations?: number[] };
    };
    operationId?: string;
    sourceFileIds?: number[];
    groupFallback?: boolean;
    directoryFallback?: boolean;
  };
  directory?: string | null;
  linkTo?: number;
  size?: number;
  preview?: IPreview;
  id: number;
  uid: string;
  name: string;
  path: string;
  type: string;
  mime: string;
  userId: number;
  groupId?: number;
  createdDate: string;
  tags?: string[];
}
export type ISessionGroup = Pick<
  IGroupGetDtoResponse,
  'id' | 'name' | 'ownerId' | 'coinId' | 'budget' | 'createdDate'
> & {
  members?: IGroupGetDtoResponse['members'];
  memberCount?: number;
  member?: Pick<NonNullable<IGroupGetDtoResponse['member']>, 'role' | 'limit'>;
};

export interface IInitResponse {
  user: { id: number; preferences?: { name?: string; email?: string; picture?: string } };
  /** Minor units (kopecks/cents), including fractional minor units. */
  balances: Record<string, string>;
}
export interface IPagination<T> {
  items: T[];
  total: number;
  pageIndex: number;
  pageSize: number;
  pages: number;
}
// The same model request is validated against the catalog and submitted to /task.
export interface ITaskExecution {
  sourceFileIds?: number[];
  id: string;
  parentTaskId?: string;
  session?: string;
  model: string;
  createdDate: string;
}
export interface ITaskFinished {
  id: string;
  item: ITaskExecution;
  result: 'COMPLETED' | 'FAILED' | 'CANCELLED';
  fileIds?: number[];
  error?: IPublicError;
}
interface IPublicError {
  code: string;
  message: string;
  details?:
    | string
    | { issues: Array<{ field: string; allowedValues?: string[]; minimum?: number; maximum?: number }> }
    | {
        code: string;
        message?: string;
        status?: number;
        requestId?: string;
        generationId?: string;
        provider?: string;
        providerCode?: string | number;
        finishReason?: string;
        blockReason?: string;
        blockedCategories?: string[];
        maxPromptCharacters?: number;
        minReferenceSidePixels?: number;
      };
}
export interface ITaskRequest {
  traceId?: string;
  application?: IApplicationContext;
  payer?: import('../../.gnosis-client/group/Payer').IPayer;
  model: string;
  task: {
    references?: IFileReference[];
    referenceMode?: 'frames' | 'references';
    session?: string;
    prompt?: string;
    text?: string;
    file?: number;
  };
  options: Record<string, unknown>;
  isSaveResult?: boolean;
  fileOutput?: IFileOutputSettings;
}
export type TaskEstimate =
  { status: 'FIXED' | 'ESTIMATED'; total: { amount: string; coinId: string } } | { status: 'UNAVAILABLE' };

export interface ITaskResponse {
  result: unknown;
  cost: {
    status: 'FINAL' | 'PENDING' | 'UNAVAILABLE';
    amounts: Array<{ amount: string; coinId: string }>;
    pending?: Array<{ operationId: string }>;
  };
  files?: IGnosisFile[];
}
export interface IToolConnection {
  input?: Record<string, unknown>;
  uid: string;
  isRequired?: boolean;
  settings?: {
    model: IModelDescription['reference'];
    options?: Record<string, unknown>;
    isLockSelection?: boolean;
    referenceMode?: 'frames' | 'references';
  };
}
export interface IToolDescription {
  uid: string;
  name?: string;
  isDeprecated?: boolean;
  providers?: string[];
}
export interface IConversation {
  payer?: ITaskRequest['payer'] | null;
  history?: number;
  isConsiderHistory?: boolean;
  historyResetDate?: string | null;
  isFavorite?: boolean;
  isArchived?: boolean;
  previewFileId?: number;
  previewMode?: 'AUTO' | 'MANUAL' | 'NONE';
  fileOutput?: IFileOutputSettings;
  preview?: IPreview;
  id: number;
  userId: number;
  name: string;
  status: 'LOADED' | 'LOADING' | 'ERROR';
  error?: IPublicError;
  model: string;
  options: { model: string; tools?: (IToolConnection | string)[]; [key: string]: unknown };
  tags?: string[];
  createdDate: string;
  lastMessageDate?: string;
  files?: IGnosisFile[];
  system?: string;
}
export interface IConversationMessage {
  references?: IFileReference[] | null;
  settings?: IMessageCreate['settings'];
  id: number;
  role: 'USER' | 'ASSISTANT' | 'COMMAND';
  text?: string;
  files?: IGnosisFile[];
  createdDate: string;
}
export interface IConversationCreate {
  payer?: ITaskRequest['payer'] | null;
  fileOutput?: IFileOutputSettings;
  name: string;
  model: string;
  options: IConversation['options'];
  tags: string[];
  system: string;
  history: number;
  isConsiderHistory: boolean;
}
export interface IMessageCreate {
  traceId?: string;
  application?: IApplicationContext;
  role: 'USER';
  text: string;
  references: IFileReference[];
  settings: {
    payer?: ITaskRequest['payer'] | null;
    fileOutput?: IFileOutputSettings;
    tools: IToolConnection[];
    isToolsDisabled?: boolean;
    instructions?: string;
  };
}

export interface IToolProgress {
  uid: string;
  name?: string;
  status?: 'STARTED' | 'FINISHED' | 'ERRORED';
}
export interface IConversationProgress {
  data?: { tools?: IToolProgress[]; value?: string };
}

export interface IPaymentTransaction {
  refundTransaction?: IPaymentTransaction;
  results?: IGnosisFile[];
  operationId?: string | null;
  id: number;
  type: string;
  debet: string;
  credit: string;
  amount: string;
  coinId: string;
  userId: number;
  groupId?: number | null;
  group?: { id: number; name: string } | null;
  createdDate: string;
  activatedDate?: string | null;
  details?: {
    refund?: import('../../.gnosis-client/payment/PaymentTransaction').IPaymentRefund;
    billing?: import('../../.gnosis-client/api/coin/IBillingRuleDto').IBillingCalculation;
    model?: string;
    options?: { model?: string; tools?: (IToolConnection | string)[] };
    source?: { type: string; id: number | string };
    amounts?: { amount: string; coinId: string }[];
    rates?: { from: string; to: string; value: string }[];
    consumption?: {
      model?: { input?: number; output?: number };
      tools?: {
        models?: Array<IModelDescription['reference']>;
        pending?: Array<{ operationId: string }>;
        type: string;
        amounts?: { amount: string; coinId: string }[];
        status?: string;
        value?: string;
      }[];
    };
  };
}

export interface IFileBatchRemoveResponse {
  items: Array<{
    id: number;
    status: 'DELETED' | 'ERROR';
    code?: 'NOT_FOUND' | 'FORBIDDEN' | 'DIRECTORY_NOT_SUPPORTED' | 'DELETE_FAILED';
    message?: string;
  }>;
}

export type ArtifactType = 'FILE' | 'CONVERSATION';
export type ArtifactWorkspace = 'CONTENT_STUDIO' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'PROMPT' | 'SCRIPT' | 'CHAT';
interface IArtifactBase {
  id: number;
  userId: number;
  name: string;
  description?: string;
  createdDate: string;
  activityDate: string;
  preview?: IPreview;
  workspace?: ArtifactWorkspace;
}
export interface IFileArtifact extends IArtifactBase {
  type: 'FILE';
  fileType: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT';
  mime: string;
  size: number;
  generation?: IFileGeneration;
}
export interface IConversationArtifact extends IArtifactBase {
  messageCount: number;
  type: 'CONVERSATION';
  status: IConversation['status'];
  isFavorite: boolean;
  isArchived: boolean;
}
export type IArtifact = IFileArtifact | IConversationArtifact;
export interface IArtifactListRequest {
  pageIndex: number;
  pageSize: number;
  search?: string;
  from?: Date;
  to?: Date;
  model?: string;
  conditions?: { type?: ArtifactType; fileType?: IFileArtifact['fileType'] };
  sort?: { activityDate: boolean };
}
