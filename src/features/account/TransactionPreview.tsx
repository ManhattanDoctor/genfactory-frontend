import { formatNumber } from '../../lib/formatNumber';
import type { ReactElement } from 'react';
import { useState } from 'react';
import {
  ArrowRightLeft,
  AudioLines,
  ImagePlus,
  Mic,
  Video,
  Bot,
  ClipboardList,
  Gift,
  MessageCircle,
  ReceiptText,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Wallet,
  Wrench,
  ScanEye,
  FileText,
} from 'lucide-react';
import type { IGnosisFile, IPaymentTransaction } from '../../lib/types';
import { PreviewPlaceholder } from '../../components/FilePlaceholder';
import type { PaymentTransactionType } from '../../../.gnosis-client/payment/PaymentTransaction';
import { transactionTitle } from './transactions';
import { Media, MediaPreview } from '../../components/MediaPreview';

const operationIcons = {
  PURCHASE: Wallet,
  GROUP_TOP_UP: Wallet,
  GROUP_TOP_UP_PERSONAL: ArrowRightLeft,
  GROUP_WITHDRAWAL: ArrowRightLeft,
  CORRECTION: SlidersHorizontal,
  REGISTRATION_BONUS: Gift,
  REFUND: RotateCcw,
  TOOL_PURCHASE: Wrench,
  GROUP_TOOL_PURCHASE: Wrench,
  AGENT_PURCHASE: Bot,
  GROUP_AGENT_PURCHASE: Bot,
  TASK_PURCHASE: ClipboardList,
  GROUP_TASK_PURCHASE: ClipboardList,
} satisfies Record<PaymentTransactionType, typeof Wallet>;

const taskIcons: Partial<Record<string, typeof Wallet>> = {
  VIDEO_RECOGNITION: ScanEye,
  DOCUMENT_READ: FileText,
  VIDEO: Video,
  IMAGE: ImagePlus,
  STT: Mic,
  TTS: AudioLines,
  AUDIO: AudioLines,
  YANDEX: Search,
  CONVERSATION: MessageCircle,
  TEXT: MessageCircle,
  DOCUMENT: FileText,
};

function transactionIcon(transaction: IPaymentTransaction, resultType?: string) {
  if (transaction.type === 'TASK_PURCHASE' || transaction.type === 'GROUP_TASK_PURCHASE') {
    const tools = transaction.details?.consumption?.tools ?? [];
    for (const tool of tools) {
      if (tool.pending?.length && tool.amounts?.length === 0) continue;
      if (taskIcons[tool.type]) return taskIcons[tool.type]!;
    }
    const model = transaction.details?.model ?? '';
    const kind = Object.keys(taskIcons).find((type) => model.includes(type));
    return taskIcons[resultType ?? ''] ?? taskIcons[kind ?? ''] ?? ClipboardList;
  }
  return Object.hasOwn(operationIcons, transaction.type)
    ? operationIcons[transaction.type as PaymentTransactionType]
    : ReceiptText;
}

export function TransactionPreview({
  transaction,
  account,
}: {
  transaction: IPaymentTransaction;
  account?: 'PR-00' | 'GR-00';
}): ReactElement | null {
  const files = (transaction.results || []).filter((file) => file.userId === transaction.userId);
  const file = files[0];
  const preview = (
    <PreviewPlaceholder
      icon={transactionIcon(transaction, file?.type)}
      label={transactionTitle(transaction)}
    />
  );
  if (!file || account === 'GR-00') return <div className="transaction-preview">{preview}</div>;
  return <TransactionThumbnail file={file} files={files} preview={preview} />;
}

export function TransactionThumbnail({
  file,
  files,
  count = files?.length ?? 1,
  preview,
  management = false,
}: {
  file: IGnosisFile;
  files?: IGnosisFile[];
  count?: number;
  preview: ReactElement;
  management?: boolean;
}): ReactElement {
  const [opened, setOpened] = useState(false);
  const videoFrame = management && file.type === 'VIDEO';
  const hasPreview =
    videoFrame ||
    file.type === 'IMAGE' ||
    file.mime?.startsWith('image/') ||
    (file.preview?.image?.status === 'READY' && file.preview.image.url);
  return (
    <>
      <button
        type="button"
        className="transaction-preview"
        aria-label={`Открыть результат: ${file.name}`}
        onClick={() => setOpened(true)}
      >
        {hasPreview ? (
          <Media
            file={file}
            className="transaction-thumbnail"
            autoPlay={false}
            isPlaybackDisabled={!videoFrame}
          />
        ) : (
          preview
        )}
        {count > 1 && <span className="transaction-preview-count">+{formatNumber(count - 1)}</span>}
      </button>
      {opened && (
        <MediaPreview file={file} files={files} management={management} onClose={() => setOpened(false)} />
      )}
    </>
  );
}
