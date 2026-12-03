import type { ReactNode } from 'react';

export function SectionHeading({ children, primary = false }: { children: ReactNode; primary?: boolean }) {
  return (
    <h2 className={primary ? 'section-heading section-heading-primary' : 'section-heading'}>{children}</h2>
  );
}
