import { useState } from 'react';
import { UserRound } from 'lucide-react';
import './user-avatar.css';

export function UserAvatar({ src }: { src?: string }) {
  const [failedSrc, setFailedSrc] = useState<string>();
  return src && src !== failedSrc ? (
    <img
      className="user-avatar"
      src={src}
      width={24}
      height={24}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
    />
  ) : (
    <UserRound className="user-avatar" size={24} aria-hidden="true" />
  );
}
