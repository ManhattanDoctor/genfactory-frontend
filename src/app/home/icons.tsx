import { ChartColumn, PanelsTopLeft, Wallet } from 'lucide-react';
export const icons = {
  statistics: <ChartColumn aria-hidden="true" />,
  templates: <PanelsTopLeft aria-hidden="true" />,
  wallet: <Wallet aria-hidden="true" />,
  home: (
    <svg viewBox="0 0 24 24">
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5z" />
    </svg>
  ),
  studio: (
    <svg viewBox="0 0 24 24">
      <path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
    </svg>
  ),
  image: (
    <svg viewBox="0 0 24 24">
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m7 16 3.5-3.5L14 15l2-2 3 3" />
    </svg>
  ),
  video: (
    <svg viewBox="0 0 24 24">
      <rect x="3.5" y="6" width="13" height="12" rx="2" />
      <path d="m16.5 10 4-2.5v9L16.5 14" />
    </svg>
  ),
  library: (
    <svg viewBox="0 0 24 24">
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H12l2 2h3.5A2.5 2.5 0 0 1 20 9.5v7A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-9z" />
    </svg>
  ),
  history: (
    <svg viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l2.5 2.5" />
    </svg>
  ),
  jobs: (
    <svg viewBox="0 0 24 24">
      <rect x="4" y="7" width="16" height="12" rx="2" />
      <path d="M9 7V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1" />
    </svg>
  ),
  account: (
    <svg viewBox="0 0 24 24">
      <circle cx="12" cy="9" r="3.2" />
      <path d="M5.5 19a6.5 6.5 0 0 1 13 0" />
    </svg>
  ),
  company: (
    <svg viewBox="0 0 24 24">
      <path d="M4 20V9l8-5 8 5v11" />
      <path d="M9 20v-6h6v6" />
    </svg>
  ),
  toggle: (
    <svg
      className="gf-sidebar-toggle-icon"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" stroke="currentColor" strokeWidth="1.5" />
      <g className="gf-sidebar-toggle-rail">
        <path d="M9 7.5v9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </g>
    </svg>
  ),
};
