import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
  color?: string;
}

const base = (size = 15, className?: string, color?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 16 16',
  fill: 'none',
  className,
  style: color ? { color, flexShrink: 0 } : { flexShrink: 0 },
});

export const IconChevronRight: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconChevronDown: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M3.5 6L8 10.5L12.5 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconChevronLeft: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconSearch: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.35" />
    <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const IconPlus: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M8 3V13M3 8H13" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const IconClose: React.FC<IconProps> = ({ size = 13, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const IconTrash: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M2.5 4.5H13.5M5.5 4.5V3C5.5 2.45 5.95 2 6.5 2H9.5C10.05 2 10.5 2.45 10.5 3V4.5M4 4.5L4.7 13C4.75 13.55 5.2 14 5.75 14H10.25C10.8 14 11.25 13.55 11.3 13L12 4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconRefresh: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M13 8A5 5 0 1 1 11.4 4.3M13 2.5V5.5H10" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Diagonal pull/update arrow (↙) matching IntelliJ IDEA 2025.3 New UI */
export const IconPull: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M12.5 3.5L3.5 12.5M3.5 7V12.5H9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Diagonal fetch arrow (↙ over tray line) matching IntelliJ IDEA 2025.3 New UI */
export const IconFetch: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M12.2 2.5L4.2 10.5M4.2 5.8V10.5H8.9M3 13.5H13" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Diagonal push arrow (↗) matching IntelliJ IDEA 2025.3 New UI */
export const IconPush: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M3.5 12.5L12.5 3.5M7 3.5H12.5V9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconCompare: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M3 5.5H12.5M12.5 5.5L9.5 2.5M12.5 5.5L9.5 8.5M13 10.5H3.5M3.5 10.5L6.5 7.5M3.5 10.5L6.5 13.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconStar: React.FC<IconProps & { filled?: boolean }> = ({ size = 14, className, color, filled }) => (
  <svg {...base(size, className, color)}>
    <path
      d="M8 2L9.8 5.7L14 6.3L11 9.2L11.7 13.3L8 11.4L4.3 13.3L5 9.2L2 6.3L6.2 5.7L8 2Z"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconTarget: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.3" />
    <path d="M8 1.5V3.5M8 12.5V14.5M1.5 8H3.5M12.5 8H14.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    <circle cx="8" cy="8" r="1.4" fill="currentColor" />
  </svg>
);

export const IconSettings: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <circle cx="8" cy="8" r="2.3" stroke="currentColor" strokeWidth="1.3" />
    <path d="M8 2V3.5M8 12.5V14M2 8H3.5M12.5 8H14M3.7 3.7L4.8 4.8M11.2 11.2L12.3 12.3M12.3 3.7L11.2 4.8M4.8 11.2L3.7 12.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

export const IconEye: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M1.5 8C3 4.8 5.2 3.5 8 3.5C10.8 3.5 13 4.8 14.5 8C13 11.2 10.8 12.5 8 12.5C5.2 12.5 3 11.2 1.5 8Z" stroke="currentColor" strokeWidth="1.3" />
    <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export const IconDiff: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <rect x="2" y="2.5" width="5" height="11" rx="1" stroke="currentColor" strokeWidth="1.25" />
    <rect x="9" y="2.5" width="5" height="11" rx="1" stroke="currentColor" strokeWidth="1.25" />
    <path d="M3.5 6H5.5M10.5 6H12.5M11.5 5V7" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
  </svg>
);

export const IconRevert: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M5.5 4L2.5 7L5.5 10M3 7H10C12 7 13.5 8.5 13.5 10.3C13.5 12 12 13.2 10 13.2H7" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconCherryPick: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <circle cx="5" cy="11.5" r="2.3" stroke="currentColor" strokeWidth="1.25" />
    <circle cx="11" cy="11.5" r="2.3" stroke="currentColor" strokeWidth="1.25" />
    <path d="M5.5 9.2C6 6.5 7.2 4.5 8.5 2.5C9.5 4.8 10.5 7 10.8 9.2" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    <path d="M8.5 2.5C10.5 2.5 12 3.2 12.8 4.2" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
  </svg>
);

export const IconGraphSort: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M5 3V13M5 13L2.8 10.8M5 13L7.2 10.8M11 13V3M11 3L8.8 5.2M11 3L13.2 5.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconBranch: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <circle cx="4.5" cy="3.5" r="1.7" stroke="currentColor" strokeWidth="1.3" />
    <circle cx="11.5" cy="5.5" r="1.7" stroke="currentColor" strokeWidth="1.3" />
    <circle cx="4.5" cy="12.5" r="1.7" stroke="currentColor" strokeWidth="1.3" />
    <path d="M4.5 5.2V10.8M11.5 7.2C11.5 9.2 9.5 10 6.2 10H4.5" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

/** Iconic JetBrains IDEA angled bookmark/tag badge icon for branch chips */
export const IconRefTag: React.FC<IconProps & { secondColor?: string; outlined?: boolean }> = ({
  size = 12,
  className,
  color,
  secondColor,
  outlined,
}) => (
  <svg width={size} height={size} viewBox="0 0 14 14" fill="none" className={className} style={{ flexShrink: 0 }}>
    {outlined ? (
      <>
        <path
          d="M2.2 2.4H6.9L11.8 7.3L7.3 11.8L2.2 6.7V2.4Z"
          stroke={color || 'currentColor'}
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
        <circle cx="4.9" cy="5.1" r="0.95" fill={color || 'currentColor'} />
      </>
    ) : (
      <>
        <path
          d="M2.2 2.2H7.2L12.2 7.2L7.2 12.2L2.2 7.2V2.2Z"
          fill={color || 'currentColor'}
          fillOpacity={secondColor ? '0.9' : '0.88'}
        />
        {secondColor && (
          <path d="M7.2 2.2L12.2 7.2L7.2 12.2V2.2Z" fill={secondColor} />
        )}
        <circle cx="5" cy="5" r="1.15" fill="var(--ig-bg)" />
      </>
    )}
  </svg>
);

export const IconFolder: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M2 4C2 3.45 2.45 3 3 3H6.4L7.8 4.5H13C13.55 4.5 14 4.95 14 5.5V12C14 12.55 13.55 13 13 13H3C2.45 13 2 12.55 2 12V4Z" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
  </svg>
);

export const IconFile: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M4 2H9.2L12.5 5.3V13C12.5 13.55 12.05 14 11.5 14H4C3.45 14 3 13.55 3 13V3C3 2.45 3.45 2 4 2Z" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
    <path d="M9 2V5.5H12.5" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
  </svg>
);

export const IconExpandAll: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M4.5 6L8 2.8L11.5 6M4.5 10L8 13.2L11.5 10" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconCollapseAll: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M4.5 3.2L8 6.4L11.5 3.2M4.5 12.8L8 9.6L11.5 12.8" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconArrowUp: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M8 13V3M8 3L4 7M8 3L12 7" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconArrowDown: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M8 3V13M8 13L4 9M8 13L12 9" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Crisp diagonal incoming arrow (↙) matching JetBrains IDEA / JetGit */
export const IconIncomingArrow: React.FC<IconProps> = ({ size = 11, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M12.5 3.5L3.5 12.5M3.5 7.5V12.5H8.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Crisp diagonal outgoing arrow (↗) matching JetBrains IDEA / JetGit */
export const IconOutgoingArrow: React.FC<IconProps> = ({ size = 11, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M3.5 12.5L12.5 3.5M7.5 3.5H12.5V8.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconConsole: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.25" />
    <path d="M4.5 6L7 8L4.5 10M8.2 10H11.2" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconHistory: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M3 8A5 5 0 1 0 4.5 4.5M3 2.5V5.5H6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 5.2V8.2L10.2 9.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

export const IconStash: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M2.5 5H13.5V12.5C13.5 13.05 13.05 13.5 12.5 13.5H3.5C2.95 13.5 2.5 13.05 2.5 12.5V5Z" stroke="currentColor" strokeWidth="1.25" />
    <path d="M2 3H14V5H2V3Z" stroke="currentColor" strokeWidth="1.25" />
    <path d="M6.2 8H9.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

export const IconCopy: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" stroke="currentColor" strokeWidth="1.25" />
    <path d="M10.5 5.5V3.7C10.5 3 10 2.5 9.3 2.5H3.7C3 2.5 2.5 3 2.5 3.7V9.3C2.5 10 3 10.5 3.7 10.5H5.5" stroke="currentColor" strokeWidth="1.25" />
  </svg>
);

export const IconSplitLayout: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.2" stroke="currentColor" strokeWidth="1.25" />
    <path d="M8 2.5V13.5" stroke="currentColor" strokeWidth="1.25" />
  </svg>
);

export const IconUnifiedLayout: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.2" stroke="currentColor" strokeWidth="1.25" />
    <path d="M4.5 6H11.5M4.5 8.5H11.5M4.5 11H9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

export const IconWrap: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M2.5 4H13.5M2.5 8H11C12.4 8 13.5 9 13.5 10.3C13.5 11.5 12.4 12.5 11 12.5H8.5M8.5 12.5L10.3 10.8M8.5 12.5L10.3 14.2M2.5 12H6" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconExternal: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M9.5 2.5H13.5V6.5M13.5 2.5L7.5 8.5M11.5 9V12.5C11.5 13.05 11.05 13.5 10.5 13.5H3.5C2.95 13.5 2.5 13.05 2.5 12.5V5.5C2.5 4.95 2.95 4.5 3.5 4.5H7" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Dual circular arrows refresh icon matching JetBrains Commit toolbar */
export const IconRefreshDual: React.FC<IconProps> = ({ size = 15, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M3.2 7.5A4.8 4.8 0 0 1 11.5 4.3M11.8 2.4V4.7H9.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12.8 8.5A4.8 4.8 0 0 1 4.5 11.7M4.2 13.6V11.3H6.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Shelve / tray download icon matching JetBrains Commit toolbar */
export const IconShelve: React.FC<IconProps> = ({ size = 15, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M8 2.6V10M8 10L5.3 7.3M8 10L10.7 7.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2.6 10.2V12C2.6 12.7 3.15 13.25 3.85 13.25H12.15C12.85 13.25 13.4 12.7 13.4 12V10.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Filled warning triangle with exclamation mark for Rebase / Merge operation banner */
export const IconWarningTriangle: React.FC<IconProps> = ({ size = 15, className, color = '#eab308' }) => (
  <svg {...base(size, className, color)}>
    <path
      d="M7.15 2.55C7.53 1.88 8.47 1.88 8.85 2.55L14.2 12.05C14.57 12.71 14.09 13.5 13.34 13.5H2.66C1.91 13.5 1.43 12.71 1.8 12.05L7.15 2.55Z"
      fill="currentColor"
    />
    <path d="M8 6V9.2" stroke="#1e1f22" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="8" cy="11.4" r="0.85" fill="#1e1f22" />
  </svg>
);

/** Double right chevron (>>) for Continue Rebase/Merge button */
export const IconDoubleChevronRight: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M4 4.2L7.8 8L4 11.8M8.4 4.2L12.2 8L8.4 11.8" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Crisp check icon for popover menus */
export const IconCheck: React.FC<IconProps> = ({ size = 13, className, color }) => (
  <svg {...base(size, className, color)}>
    <path d="M3 8.3L6.3 11.6L13 4.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Linked workspace / Git worktree icon */
export const IconWorktree: React.FC<IconProps> = ({ size = 14, className, color }) => (
  <svg {...base(size, className, color)}>
    <rect x="2" y="2.5" width="5.2" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.25" />
    <rect x="8.8" y="9" width="5.2" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.25" />
    <path d="M4.6 7V10.5C4.6 11.1 5.05 11.5 5.65 11.5H8.8" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
