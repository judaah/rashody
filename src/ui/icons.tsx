// Простые контурные иконки 24×24, цвет берут из currentColor.

type IconProps = { size?: number };

const svg = (path: preact.ComponentChildren, { size = 24 }: IconProps) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {path}
  </svg>
);

export const IconHome = (p: IconProps) =>
  svg(
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20h5v-6h4v6h5V9.5" />
    </>,
    p,
  );

export const IconList = (p: IconProps) =>
  svg(
    <>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <circle cx="3.5" cy="6" r="1" />
      <circle cx="3.5" cy="12" r="1" />
      <circle cx="3.5" cy="18" r="1" />
    </>,
    p,
  );

export const IconSettings = (p: IconProps) =>
  svg(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>,
    p,
  );

export const IconChart = (p: IconProps) =>
  svg(
    <>
      <path d="M21 12a9 9 0 1 1-9-9v9z" />
      <path d="M15 3.5A9 9 0 0 1 20.5 9H15z" />
    </>,
    p,
  );

export const IconQr = (p: IconProps) =>
  svg(
    <>
      <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" />
      <rect x="7" y="7" width="4" height="4" rx="0.5" />
      <rect x="13" y="13" width="4" height="4" rx="0.5" />
      <path d="M13 7h4v2M7 15v2h2" />
    </>,
    p,
  );

export const IconPlus = (p: IconProps) => svg(<path d="M12 5v14M5 12h14" />, p);

export const IconBack = (p: IconProps) => svg(<path d="M15 18l-6-6 6-6" />, p);

export const IconChevron = (p: IconProps) => svg(<path d="M9 18l6-6-6-6" />, p);

export const IconBackspace = (p: IconProps) =>
  svg(
    <>
      <path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z" />
      <path d="M17 9l-5 6M12 9l5 6" />
    </>,
    p,
  );

export const IconTrash = (p: IconProps) =>
  svg(
    <>
      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
      <path d="M10 11v6M14 11v6" />
    </>,
    p,
  );

export const IconCalendar = (p: IconProps) =>
  svg(
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18" />
    </>,
    p,
  );

export const IconSearch = (p: IconProps) =>
  svg(
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </>,
    p,
  );

export const IconUp = (p: IconProps) => svg(<path d="M18 15l-6-6-6 6" />, p);
export const IconDown = (p: IconProps) => svg(<path d="M6 9l6 6 6-6" />, p);

export const IconGlobe = (p: IconProps) =>
  svg(
    <>
      <circle cx="12" cy="12" r="9.25" />
      <ellipse cx="12" cy="12" rx="4" ry="9.25" />
      <path d="M3 12h18" />
    </>,
    p,
  );

export const IconPartner = (p: IconProps) =>
  svg(
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20v-1a6.5 5 0 0 1 13 0v1M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5q3.5 1 3.5 5" />
    </>,
    p,
  );

export const IconWallet = (p: IconProps) =>
  svg(
    <>
      <path d="M20 8H4a2 2 0 0 1-.4-4L16 2v6M2 6v12a3 3 0 0 0 3 3h14a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2" />
      <path d="M21 12h-4a2.5 2.5 0 0 0 0 5h4" />
    </>,
    p,
  );
export const IconExchange = (p: IconProps) => svg(<path d="M3 8h17l-4-4M21 16H4l4 4" />, p);
export const IconRefresh = (p: IconProps) =>
  svg(
    <>
      <path d="M20.5 10A9 9 0 0 0 5 6L3 9m0-5v5h5M3.5 14A9 9 0 0 0 19 18l2-3m0 5v-5h-5" />
    </>,
    p,
  );

export const IconPerson = (p: IconProps) =>
  svg(
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 5.5 0 0 1 15 0" />
    </>,
    p,
  );
export const IconTrend = (p: IconProps) => svg(<path d="M3 17l6-6 4 4 8-9M15 6h6v6" />, p);
export const IconTemplate = (p: IconProps) =>
  svg(
    <>
      <rect x="3" y="3" width="7" height="7" rx="2" />
      <rect x="14" y="3" width="7" height="7" rx="2" />
      <rect x="3" y="14" width="7" height="7" rx="2" />
      <path d="M17.5 14v7M14 17.5h7" />
    </>,
    p,
  );
export const IconClock = (p: IconProps) =>
  svg(
    <>
      <path d="M3.5 9a9 9 0 1 1 .6 7M3 4v5h5M12 7v5l3.5 2" />
    </>,
    p,
  );
export const IconImport = (p: IconProps) => svg(<path d="M12 3v12m-5-5 5 5 5-5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" />, p);
export const IconBudget = (p: IconProps) =>
  svg(
    <>
      <circle cx="12" cy="12" r="9.5" />
      <circle cx="12" cy="12" r="5.5" />
      <circle cx="12" cy="12" r="1.5" />
    </>,
    p,
  );
