import React from 'react';

interface FileTypeIconProps {
  fileName: string;
  size?: number;
  className?: string;
}

/**
 * Crisp IDE-style file-type icons (Go, TS, JS, Python, Java, Rust, JSON, YAML, CSS, HTML, SQL,
 * Markdown, Shell, Text/Sum lines, etc.) modeled after JetBrains New UI & modern dark/light themes.
 */
export const FileTypeIcon: React.FC<FileTypeIconProps> = ({ fileName, size = 15, className }) => {
  const baseName = fileName.split('/').pop()?.toLowerCase() ?? '';
  const dotIdx = baseName.lastIndexOf('.');
  const ext = dotIdx > 0 ? baseName.slice(dotIdx + 1) : '';

  const svgProps = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    className,
    style: { flexShrink: 0 },
  };

  // Go (.go) — iconic cyan GO monogram matching GoLand / JetBrains UI
  if (ext === 'go') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path
          d="M6.8 6.4C6.55 5.45 5.65 4.9 4.55 4.9C3.05 4.9 1.9 6.08 1.9 7.95C1.9 9.85 3.02 11.05 4.58 11.05C5.98 11.05 6.95 10.12 7.05 8.75V7.95H4.55V9.12H5.68C5.58 9.65 5.18 9.95 4.6 9.95C3.78 9.95 3.25 9.25 3.25 7.95C3.25 6.68 3.82 6.0 4.6 6.0C5.18 6.0 5.55 6.26 5.72 6.68L6.8 6.4Z"
          fill="#00b7d6"
        />
        <path
          d="M11.35 4.9C9.68 4.9 8.45 6.12 8.45 7.98C8.45 9.84 9.68 11.05 11.35 11.05C13.02 11.05 14.25 9.84 14.25 7.98C14.25 6.12 13.02 4.9 11.35 4.9ZM11.35 6.05C12.22 6.05 12.85 6.78 12.85 7.98C12.85 9.18 12.22 9.9 11.35 9.9C10.48 9.9 9.85 9.18 9.85 7.98C9.85 6.78 10.48 6.05 11.35 6.05Z"
          fill="#00b7d6"
        />
      </svg>
    );
  }

  // TypeScript (.ts, .mts, .cts, .d.ts) — crisp blue TS monogram
  if (ext === 'ts' || ext === 'mts' || ext === 'cts') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text
          x="8"
          y="11.6"
          textAnchor="middle"
          fill="#3b8eea"
          fontSize="9.6"
          fontWeight="800"
          fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
          letterSpacing="-0.4"
        >
          TS
        </text>
      </svg>
    );
  }

  // TSX / JSX — React atom icon in bright cyan
  if (ext === 'tsx' || ext === 'jsx') {
    const color = ext === 'tsx' ? '#38bdf8' : '#61dafb';
    return (
      <svg {...svgProps} aria-hidden="true">
        <circle cx="8" cy="8" r="1.45" fill={color} />
        <ellipse cx="8" cy="8" rx="6" ry="2.35" stroke={color} strokeWidth="1.15" />
        <ellipse cx="8" cy="8" rx="6" ry="2.35" stroke={color} strokeWidth="1.15" transform="rotate(60 8 8)" />
        <ellipse cx="8" cy="8" rx="6" ry="2.35" stroke={color} strokeWidth="1.15" transform="rotate(120 8 8)" />
      </svg>
    );
  }

  // JavaScript (.js, .mjs, .cjs) — crisp warm yellow JS monogram
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text
          x="8"
          y="11.6"
          textAnchor="middle"
          fill="#e5c046"
          fontSize="9.6"
          fontWeight="800"
          fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
          letterSpacing="-0.3"
        >
          JS
        </text>
      </svg>
    );
  }

  // Python (.py, .pyi)
  if (ext === 'py' || ext === 'pyi') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path
          d="M7.9 2.2C5.6 2.2 5.8 3.2 5.8 3.2V4.5H8.2V5H4.6C4.6 5 2.7 4.8 2.7 7.4C2.7 9.9 4.3 9.8 4.3 9.8H5.3V8.4C5.3 8.4 5.2 6.8 6.8 6.8H9.3C9.3 6.8 10.6 6.8 10.6 5.5V3.5C10.6 3.5 10.8 2.2 7.9 2.2ZM6.6 3.1C6.9 3.1 7.1 3.3 7.1 3.6C7.1 3.9 6.9 4.1 6.6 4.1C6.3 4.1 6.1 3.9 6.1 3.6C6.1 3.3 6.3 3.1 6.6 3.1Z"
          fill="#4b9ce2"
        />
        <path
          d="M8.1 13.8C10.4 13.8 10.2 12.8 10.2 12.8V11.5H7.8V11H11.4C11.4 11 13.3 11.2 13.3 8.6C13.3 6.1 11.7 6.2 11.7 6.2H10.7V7.6C10.7 7.6 10.8 9.2 9.2 9.2H6.7C6.7 9.2 5.4 9.2 5.4 10.5V12.5C5.4 12.5 5.2 13.8 8.1 13.8ZM9.4 12.9C9.1 12.9 8.9 12.7 8.9 12.4C8.9 12.1 9.1 11.9 9.4 11.9C9.7 11.9 9.9 12.1 9.9 12.4C9.9 12.7 9.7 12.9 9.4 12.9Z"
          fill="#f2c94c"
        />
      </svg>
    );
  }

  // Rust (.rs)
  if (ext === 'rs') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text
          x="8"
          y="11.5"
          textAnchor="middle"
          fill="#de7b52"
          fontSize="9.2"
          fontWeight="800"
          fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
          letterSpacing="-0.3"
        >
          RS
        </text>
      </svg>
    );
  }

  // Java (.java)
  if (ext === 'java') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text
          x="8"
          y="11.8"
          textAnchor="middle"
          fill="#e26d5a"
          fontSize="10.2"
          fontWeight="800"
          fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        >
          J
        </text>
      </svg>
    );
  }

  // Kotlin (.kt, .kts)
  if (ext === 'kt' || ext === 'kts') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path d="M3 3H13L8 8L13 13H3V3Z" fill="#9c6ade" />
      </svg>
    );
  }

  // C / C++ / C# / Swift / Ruby / PHP / Dart
  if (ext === 'c' || ext === 'h') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text x="8" y="11.7" textAnchor="middle" fill="#5b9bd5" fontSize="10" fontWeight="800" fontFamily="sans-serif">
          C
        </text>
      </svg>
    );
  }
  if (ext === 'cpp' || ext === 'cc' || ext === 'cxx' || ext === 'hpp') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text x="8" y="11.4" textAnchor="middle" fill="#5b9bd5" fontSize="8.2" fontWeight="800" fontFamily="sans-serif" letterSpacing="-0.5">
          C++
        </text>
      </svg>
    );
  }
  if (ext === 'cs') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text x="8" y="11.5" textAnchor="middle" fill="#68b56b" fontSize="9.2" fontWeight="800" fontFamily="sans-serif" letterSpacing="-0.3">
          C#
        </text>
      </svg>
    );
  }
  if (ext === 'rb') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path d="M5 3.2H11L13.5 6.4L8 13L2.5 6.4L5 3.2Z" stroke="#e05d67" strokeWidth="1.35" strokeLinejoin="round" />
      </svg>
    );
  }
  if (ext === 'swift') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text x="8" y="11.5" textAnchor="middle" fill="#f07148" fontSize="8.8" fontWeight="800" fontFamily="sans-serif">
          SW
        </text>
      </svg>
    );
  }
  if (ext === 'php') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text x="8" y="11.3" textAnchor="middle" fill="#8e82d8" fontSize="7.6" fontWeight="800" fontFamily="sans-serif" letterSpacing="-0.4">
          PHP
        </text>
      </svg>
    );
  }
  if (ext === 'vue') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path d="M2.5 3.5H5.2L8 8.3L10.8 3.5H13.5L8 13L2.5 3.5Z" fill="#42b883" />
        <path d="M5.2 3.5H7L8 5.2L9 3.5H10.8L8 8.3L5.2 3.5Z" fill="#35495e" />
      </svg>
    );
  }
  if (ext === 'svelte') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <text x="8" y="11.6" textAnchor="middle" fill="#ff5a26" fontSize="9.2" fontWeight="800" fontFamily="sans-serif">
          SV
        </text>
      </svg>
    );
  }

  // JSON (.json, .jsonc) — crisp yellow curly braces {}
  if (ext === 'json' || ext === 'jsonc') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path
          d="M6.2 3.2C5.1 3.2 4.6 3.8 4.6 4.9V6.5C4.6 7.3 4.1 7.8 3.3 8C4.1 8.2 4.6 8.7 4.6 9.5V11.1C4.6 12.2 5.1 12.8 6.2 12.8"
          stroke="#e5c046"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d="M9.8 3.2C10.9 3.2 11.4 3.8 11.4 4.9V6.5C11.4 7.3 11.9 7.8 12.7 8C11.9 8.2 11.4 8.7 11.4 9.5V11.1C11.4 12.2 10.9 12.8 9.8 12.8"
          stroke="#e5c046"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // YAML / TOML / INI
  if (ext === 'yml' || ext === 'yaml' || ext === 'toml' || ext === 'ini') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path d="M3 4.5H5.5M7.5 4.5H13M4.5 8H7M9 8H13M4.5 11.5H7M9 11.5H11.5" stroke="#c77ddb" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  // HTML / XML / SVG
  if (ext === 'html' || ext === 'htm' || ext === 'xml') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path d="M5.6 4.8L2.4 8L5.6 11.2M10.4 4.8L13.6 8L10.4 11.2M9 3.8L7 12.2" stroke="#e47952" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // CSS / SCSS / SASS / LESS
  if (ext === 'css' || ext === 'scss' || ext === 'sass' || ext === 'less') {
    const color = ext === 'scss' || ext === 'sass' ? '#d972a6' : '#589df6';
    return (
      <svg {...svgProps} aria-hidden="true">
        <path d="M6.2 3L4.8 13M11.2 3L9.8 13M3.2 6.2H13M2.8 9.8H12.6" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  // Markdown (.md, .mdx)
  if (ext === 'md' || ext === 'mdx') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path d="M2.5 11V5L5.3 8.2L8.1 5V11" stroke="#68a2e8" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M11.8 5V11M11.8 11L9.8 9M11.8 11L13.8 9" stroke="#68a2e8" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // SQL (.sql)
  if (ext === 'sql') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <ellipse cx="8" cy="4.4" rx="4.6" ry="1.8" stroke="#4bc0b0" strokeWidth="1.3" />
        <path d="M3.4 4.4V11.6C3.4 12.6 5.46 13.4 8 13.4C10.54 13.4 12.6 12.6 12.6 11.6V4.4" stroke="#4bc0b0" strokeWidth="1.3" />
        <path d="M3.4 8C3.4 9 5.46 9.8 8 9.8C10.54 9.8 12.6 9 12.6 8" stroke="#4bc0b0" strokeWidth="1.2" />
      </svg>
    );
  }

  // Shell scripts (.sh, .bash, .zsh, .fish, .ps1)
  if (ext === 'sh' || ext === 'bash' || ext === 'zsh' || ext === 'fish' || ext === 'ps1') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path d="M3.2 5.2L6.6 8L3.2 10.8M8.2 10.8H12.8" stroke="#6aab73" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Dockerfile
  if (baseName === 'dockerfile' || baseName.startsWith('dockerfile.') || ext === 'dockerfile') {
    return (
      <svg {...svgProps} aria-hidden="true">
        <rect x="2.5" y="7.5" width="3" height="2.6" rx="0.4" fill="#3a9be8" />
        <rect x="6.2" y="7.5" width="3" height="2.6" rx="0.4" fill="#3a9be8" />
        <rect x="9.9" y="7.5" width="3" height="2.6" rx="0.4" fill="#3a9be8" />
        <rect x="6.2" y="4.2" width="3" height="2.6" rx="0.4" fill="#3a9be8" />
        <path d="M2 11.3H14C13.6 12.9 11.5 13.6 8 13.6C4.5 13.6 2.4 12.9 2 11.3Z" fill="#3a9be8" />
      </svg>
    );
  }

  // Images (.svg, .png, .jpg, .jpeg, .gif, .webp, .ico)
  if (['svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico'].includes(ext)) {
    return (
      <svg {...svgProps} aria-hidden="true">
        <rect x="2.5" y="3" width="11" height="10" rx="1.5" stroke="#7bc47f" strokeWidth="1.25" />
        <circle cx="5.8" cy="6.2" r="1.1" fill="#7bc47f" />
        <path d="M3.2 11.4L6.4 8.4L8.6 10.4L10.6 8.6L13 11.4" stroke="#7bc47f" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Checksum / Lock / Plain text / Config / Env / Mod / Sum / License — clean 3-bar lines icon matching atlas.sum in screenshot
  if (
    ['sum', 'mod', 'lock', 'txt', 'log', 'env', 'conf', 'cfg', 'properties', 'csv', 'patch', 'diff'].includes(ext) ||
    baseName.startsWith('.git') ||
    baseName.startsWith('.env') ||
    baseName === 'makefile' ||
    baseName === 'license' ||
    baseName === 'readme'
  ) {
    return (
      <svg {...svgProps} aria-hidden="true">
        <path d="M3 4.8H13M3 8H13M3 11.2H10.2" stroke="var(--ig-fg-muted, #868a91)" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  // Generic crisp file outline fallback
  return (
    <svg {...svgProps} aria-hidden="true">
      <path
        d="M4 2.2H9.2L12.5 5.5V12.8C12.5 13.35 12.05 13.8 11.5 13.8H4C3.45 13.8 3 13.35 3 12.8V3.2C3 2.65 3.45 2.2 4 2.2Z"
        stroke="var(--ig-fg-muted, #868a91)"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path d="M9 2.2V5.7H12.5" stroke="var(--ig-fg-muted, #868a91)" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
};
