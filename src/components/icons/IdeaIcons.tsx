import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

/** Houxue (厚雪) geometric snowflake × Git-node emblem */
export function HouxueLogoIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" {...props}>
      <defs>
        <linearGradient id="hx-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#162847" />
          <stop offset="55%" stopColor="#0D192E" />
          <stop offset="100%" stopColor="#070E1B" />
        </linearGradient>
        <linearGradient id="hx-crystal" x1="16" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="50%" stopColor="#BAE6FD" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
        <linearGradient id="hx-accent" x1="32" y1="14" x2="32" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
      </defs>
      {/* Rounded deep-space badge */}
      <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#hx-bg)" stroke="#38BDF8" strokeOpacity="0.32" strokeWidth="1.5" />
      {/* Subtle layered hexagonal snow aura */}
      <polygon
        points="32,12 49.3,22 49.3,42 32,52 14.7,42 14.7,22"
        fill="#38BDF8"
        fillOpacity="0.08"
        stroke="url(#hx-accent)"
        strokeOpacity="0.38"
        strokeWidth="1.5"
      />
      {/* 3 crisp crystalline axes (snowflake + Git branch paths) */}
      <g stroke="url(#hx-crystal)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="32" y1="13" x2="32" y2="51" />
        <line x1="15.5" y1="22.5" x2="48.5" y2="41.5" />
        <line x1="48.5" y1="22.5" x2="15.5" y2="41.5" />
        {/* Crystalline chevrons on vertical & diagonal branches */}
        <polyline points="27.5,18.5 32,22.5 36.5,18.5" strokeWidth="2.4" />
        <polyline points="27.5,45.5 32,41.5 36.5,45.5" strokeWidth="2.4" />
      </g>
      {/* 6 Git-node crystal tips */}
      <circle cx="32" cy="13" r="3" fill="#FFFFFF" />
      <circle cx="32" cy="51" r="3" fill="#7DD3FC" />
      <circle cx="15.5" cy="22.5" r="2.8" fill="#E0F2FE" />
      <circle cx="48.5" cy="22.5" r="2.8" fill="#E0F2FE" />
      <circle cx="15.5" cy="41.5" r="2.8" fill="#38BDF8" />
      <circle cx="48.5" cy="41.5" r="2.8" fill="#38BDF8" />
      {/* Core crystal diamond */}
      <polygon points="32,25.5 37.6,32 32,38.5 26.4,32" fill="#0D192E" stroke="#FFFFFF" strokeWidth="2.4" />
    </svg>
  );
}

/** @deprecated Alias kept for compatibility */
export const IdeaLogoIcon = HouxueLogoIcon;

/** Classic IntelliJ filled gray folder */
export function IdeaFolderIcon({ size = 16, open = false, excluded = false, ...props }: IconProps & { open?: boolean; excluded?: boolean }) {
  const fill = excluded ? "#BDB58E" : "#9AA7B0";
  const tabFill = excluded ? "#A59C73" : "#7F8B91";
  if (open) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
        <path d="M1.5 3.5C1.5 2.95 1.95 2.5 2.5 2.5H6.1L7.5 4H13.5C14.05 4 14.5 4.45 14.5 5V6H2.8L1.5 12.2V3.5Z" fill={tabFill} />
        <path d="M2.6 6.2H14.8L13.4 13H1.4L2.6 6.2Z" fill={fill} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M1.5 3.5C1.5 2.95 1.95 2.5 2.5 2.5H6.1L7.6 4.1H13.5C14.05 4.1 14.5 4.55 14.5 5.1V12.5C14.5 13.05 14.05 13.5 13.5 13.5H2.5C1.95 13.5 1.5 13.05 1.5 12.5V3.5Z" fill={fill} />
      <path d="M2.5 2.5H6.1L7.6 4.1H13.5C14.05 4.1 14.5 4.55 14.5 5.1V5.6H1.5V3.5C1.5 2.95 1.95 2.5 2.5 2.5Z" fill={tabFill} opacity="0.45" />
    </svg>
  );
}

/** Classic IntelliJ Markdown file icon (white/gray page + cyan-blue M↓ badge) */
export function IdeaMarkdownIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3 1.5H9.5L13 5V14.5H3V1.5Z" fill="#F2F2F2" stroke="#7F8B91" strokeWidth="1" />
      <path d="M9.5 1.5V5H13" fill="#D5DCE0" stroke="#7F8B91" strokeWidth="0.9" />
      <rect x="1.5" y="7.5" width="13" height="6.2" rx="0.8" fill="#40B6E0" />
      <path d="M3.2 12.3V8.9H4.25L5.2 10.55L6.15 8.9H7.2V12.3H6.3V10.15L5.2 11.95L4.1 10.15V12.3H3.2Z" fill="#FFFFFF" />
      <path d="M10.4 8.8H11.4V10.9H12.5L10.9 12.6L9.3 10.9H10.4V8.8Z" fill="#FFFFFF" />
    </svg>
  );
}

/** Classic IntelliJ JSON file icon */
export function IdeaJsonIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3 1.5H9.5L13 5V14.5H3V1.5Z" fill="#F2F2F2" stroke="#7F8B91" strokeWidth="1" />
      <path d="M9.5 1.5V5H13" fill="#D5DCE0" stroke="#7F8B91" strokeWidth="0.9" />
      <text x="8" y="12.2" textAnchor="middle" fontFamily="Consolas, monospace" fontWeight="700" fontSize="7.2" fill="#596369">{`{}`}</text>
    </svg>
  );
}

/** Classic IntelliJ JS file icon (amber/yellow JS badge) */
export function IdeaJsIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3 1.5H9.5L13 5V14.5H3V1.5Z" fill="#F2F2F2" stroke="#7F8B91" strokeWidth="1" />
      <path d="M9.5 1.5V5H13" fill="#D5DCE0" stroke="#7F8B91" strokeWidth="0.9" />
      <rect x="1.5" y="7.5" width="13" height="6.2" rx="0.8" fill="#F4AF3D" />
      <text x="8" y="12.3" textAnchor="middle" fontFamily="Segoe UI, sans-serif" fontWeight="700" fontSize="6.5" fill="#231F20">JS</text>
    </svg>
  );
}

/** Classic IntelliJ TS file icon (blue TS badge) */
export function IdeaTsIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3 1.5H9.5L13 5V14.5H3V1.5Z" fill="#F2F2F2" stroke="#7F8B91" strokeWidth="1" />
      <path d="M9.5 1.5V5H13" fill="#D5DCE0" stroke="#7F8B91" strokeWidth="0.9" />
      <rect x="1.5" y="7.5" width="13" height="6.2" rx="0.8" fill="#389FD6" />
      <text x="8" y="12.3" textAnchor="middle" fontFamily="Segoe UI, sans-serif" fontWeight="700" fontSize="6.5" fill="#FFFFFF">TS</text>
    </svg>
  );
}

/** Classic IntelliJ Image file icon (green mountains + yellow sun + blue sky) */
export function IdeaImageIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" fill="#E8F4FA" stroke="#7F8B91" strokeWidth="1" />
      <circle cx="5.2" cy="5.8" r="1.4" fill="#F4AF3D" />
      <path d="M2.2 12.6L6.1 8.1L8.9 11L10.8 9L13.8 12.6H2.2Z" fill="#62B543" />
    </svg>
  );
}

/** Classic IntelliJ HTML file icon */
export function IdeaHtmlIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3 1.5H9.5L13 5V14.5H3V1.5Z" fill="#F2F2F2" stroke="#7F8B91" strokeWidth="1" />
      <path d="M9.5 1.5V5H13" fill="#D5DCE0" stroke="#7F8B91" strokeWidth="0.9" />
      <rect x="1.5" y="7.5" width="13" height="6.2" rx="0.8" fill="#62B543" />
      <text x="8" y="12.2" textAnchor="middle" fontFamily="Consolas, monospace" fontWeight="700" fontSize="6" fill="#FFFFFF">{`</>`}</text>
    </svg>
  );
}

/** Classic IntelliJ CSS file icon */
export function IdeaCssIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3 1.5H9.5L13 5V14.5H3V1.5Z" fill="#F2F2F2" stroke="#7F8B91" strokeWidth="1" />
      <path d="M9.5 1.5V5H13" fill="#D5DCE0" stroke="#7F8B91" strokeWidth="0.9" />
      <rect x="1.5" y="7.5" width="13" height="6.2" rx="0.8" fill="#40B6E0" />
      <text x="8" y="12.2" textAnchor="middle" fontFamily="Segoe UI, sans-serif" fontWeight="700" fontSize="5.8" fill="#FFFFFF">CSS</text>
    </svg>
  );
}

/** Classic IntelliJ Python file icon */
export function IdeaPythonIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M7.9 2C5.4 2 5.6 3.1 5.6 3.1V4.5H8.1V5H4.3C4.3 5 2.5 4.8 2.5 7.5C2.5 10.2 4 10.1 4 10.1H5V8.6C5 8.6 4.9 7.1 6.5 7.1H9.1C9.1 7.1 10.5 7.1 10.5 5.7V3.4C10.5 3.4 10.7 2 7.9 2ZM6.6 3C6.9 3 7.1 3.2 7.1 3.5C7.1 3.8 6.9 4 6.6 4C6.3 4 6.1 3.8 6.1 3.5C6.1 3.2 6.3 3 6.6 3Z" fill="#387EB8" />
      <path d="M8.1 14C10.6 14 10.4 12.9 10.4 12.9V11.5H7.9V11H11.7C11.7 11 13.5 11.2 13.5 8.5C13.5 5.8 12 5.9 12 5.9H11V7.4C11 7.4 11.1 8.9 9.5 8.9H6.9C6.9 8.9 5.5 8.9 5.5 10.3V12.6C5.5 12.6 5.3 14 8.1 14ZM9.4 13C9.1 13 8.9 12.8 8.9 12.5C8.9 12.2 9.1 12 9.4 12C9.7 12 9.9 12.2 9.9 12.5C9.9 12.8 9.7 13 9.4 13Z" fill="#F4AF3D" />
    </svg>
  );
}

/** Classic IntelliJ YAML/Config/Toml file icon */
export function IdeaConfigIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3 1.5H9.5L13 5V14.5H3V1.5Z" fill="#F2F2F2" stroke="#7F8B91" strokeWidth="1" />
      <path d="M9.5 1.5V5H13" fill="#D5DCE0" stroke="#7F8B91" strokeWidth="0.9" />
      <path d="M5 8H11M5 10.2H11M5 12.4H8.8" stroke="#9AA7B0" strokeWidth="1.2" />
    </svg>
  );
}

/** Classic IntelliJ Shell / Script file icon */
export function IdeaShellIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" fill="#F2F2F2" stroke="#7F8B91" strokeWidth="1" />
      <path d="M4.2 6.2L6.8 8.3L4.2 10.4" stroke="#59A869" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 10.4H11.5" stroke="#6E6E6E" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Classic IntelliJ Git / .gitignore file icon */
export function IdeaGitFileIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M8 1.6L14.4 8L8 14.4L1.6 8L8 1.6Z" fill="#7F8B91" opacity="0.2" stroke="#7F8B91" strokeWidth="1" />
      <circle cx="8" cy="6" r="1.2" fill="#6E6E6E" />
      <circle cx="8" cy="10.5" r="1.2" fill="#6E6E6E" />
      <circle cx="10.5" cy="8.2" r="1.2" fill="#6E6E6E" />
      <path d="M8 7.2V9.3M8 7.2L9.7 8" stroke="#6E6E6E" strokeWidth="1.1" />
    </svg>
  );
}

/** Classic IntelliJ Generic Text File icon */
export function IdeaTextFileIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3 1.5H9.5L13 5V14.5H3V1.5Z" fill="#F2F2F2" stroke="#7F8B91" strokeWidth="1" />
      <path d="M9.5 1.5V5H13" fill="#D5DCE0" stroke="#7F8B91" strokeWidth="0.9" />
      <path d="M5 7.8H11M5 10H11M5 12.2H9" stroke="#7F8B91" strokeWidth="1" />
    </svg>
  );
}

/* ==================== Classic Main Toolbar & Action Icons ==================== */

/** Classic green Build Hammer (#59A869) */
export function IdeaBuildHammerIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M8.8 2.2L11.5 4.9L10.3 6.1L7.6 3.4L8.8 2.2Z" fill="#59A869" />
      <path d="M5.4 3.4C6.5 2.3 8.1 2 9.3 2.8L7.2 4.9L9.1 6.8L10.2 5.7L11.3 6.8L9.6 8.5L7.6 6.5L3.2 13.3L1.9 12L6.6 5.5L5.4 4.3V3.4Z" fill="#59A869" />
      <path d="M9.2 7.2L13.4 11.4L12.1 12.7L7.9 8.5L9.2 7.2Z" fill="#59A869" />
    </svg>
  );
}

/** Classic green Run Play Triangle (#59A869 or disabled #BDBDBD) */
export function IdeaRunIcon({ size = 16, disabled = false, ...props }: IconProps & { disabled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M4.5 2.5L13 8L4.5 13.5V2.5Z" fill={disabled ? "#BDBDBD" : "#59A869"} />
    </svg>
  );
}

/** Classic green Debug Bug (#59A869 or disabled #BDBDBD) */
export function IdeaDebugIcon({ size = 16, disabled = false, ...props }: IconProps & { disabled?: boolean }) {
  const c = disabled ? "#BDBDBD" : "#59A869";
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <ellipse cx="8" cy="9" rx="3.4" ry="4.2" fill={c} />
      <circle cx="8" cy="4.3" r="1.8" fill={c} />
      <path d="M3 6.5L5 7.5M13 6.5L11 7.5M2.5 9.5H4.8M13.5 9.5H11.2M3.2 12.5L5.2 11.2M12.8 12.5L10.8 11.2" stroke={c} strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/** Classic Stop Square (red #DB5860 or disabled #BDBDBD) */
export function IdeaStopIcon({ size = 16, disabled = false, ...props }: IconProps & { disabled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="3.5" y="3.5" width="9" height="9" rx="0.8" fill={disabled ? "#BDBDBD" : "#DB5860"} />
    </svg>
  );
}

/** Classic Git Update Project / Pull (blue diagonal down-left arrow #389FD6) */
export function IdeaGitUpdateIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M12.2 3.8L4.8 11.2" stroke="#389FD6" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M4.5 6.8V11.5H9.2" stroke="#389FD6" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Classic Git Commit (green checkmark #59A869) */
export function IdeaGitCommitIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3 8.2L6.5 11.8L13.2 4.2" stroke="#59A869" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Classic Git Push (green diagonal up-right arrow #59A869) */
export function IdeaGitPushIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3.8 12.2L11.2 4.8" stroke="#59A869" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M6.8 4.5H11.5V9.2" stroke="#59A869" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Classic Git History (gray clock #6E6E6E) */
export function IdeaHistoryIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <circle cx="8" cy="8" r="5.5" stroke="#6E6E6E" strokeWidth="1.3" />
      <path d="M8 4.8V8.2L10.4 9.6" stroke="#6E6E6E" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Classic Git Rollback (curved undo arrow #6E6E6E) */
export function IdeaRollbackIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M4 6.2H9.5C11.4 6.2 13 7.7 13 9.6C13 11.5 11.4 13 9.5 13H6" stroke="#6E6E6E" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M6.6 3.6L3.8 6.2L6.6 8.8" stroke="#6E6E6E" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Classic Search Everywhere Magnifier (#6E6E6E) */
export function IdeaSearchIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <circle cx="7" cy="7" r="4.5" stroke="#6E6E6E" strokeWidth="1.4" />
      <path d="M10.4 10.4L13.8 13.8" stroke="#6E6E6E" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Classic Refresh icon (blue/gray arrows) */
export function IdeaRefreshIcon({ size = 15, blue = false, ...props }: IconProps & { blue?: boolean }) {
  const c = blue ? "#389FD6" : "#6E6E6E";
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M12.8 6.5A5.2 5.2 0 1 0 13 9.5" stroke={c} strokeWidth="1.4" strokeLinecap="round" />
      <path d="M13 3.2V6.7H9.5" stroke={c} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Classic Settings Gear (#6E6E6E) */
export function IdeaSettingsIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <circle cx="8" cy="8" r="2.3" stroke="#6E6E6E" strokeWidth="1.3" />
      <path d="M8 2V3.6M8 12.4V14M2 8H3.6M12.4 8H14M3.8 3.8L4.9 4.9M11.1 11.1L12.2 12.2M12.2 3.8L11.1 4.9M4.9 11.1L3.8 12.2" stroke="#6E6E6E" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Classic Locate Opened File target (#6E6E6E) */
export function IdeaLocateIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <circle cx="8" cy="8" r="4.3" stroke="#6E6E6E" strokeWidth="1.2" />
      <circle cx="8" cy="8" r="1.4" fill="#6E6E6E" />
      <path d="M8 1.5V3.5M8 12.5V14.5M1.5 8H3.5M12.5 8H14.5" stroke="#6E6E6E" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/** Classic Tool Window icons (13x13) */
export function IdeaToolProjectIcon({ size = 13, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M1.5 3.5C1.5 2.95 1.95 2.5 2.5 2.5H6L7.5 4.2H13.5C14.05 4.2 14.5 4.65 14.5 5.2V12.5C14.5 13.05 14.05 13.5 13.5 13.5H2.5C1.95 13.5 1.5 13.05 1.5 12.5V3.5Z" fill="#6E6E6E" />
    </svg>
  );
}

export function IdeaToolStructureIcon({ size = 13, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="2" y="2" width="4.5" height="4.5" rx="0.6" fill="#6E6E6E" />
      <rect x="9.5" y="2" width="4.5" height="4.5" rx="0.6" fill="#6E6E6E" />
      <rect x="9.5" y="9.5" width="4.5" height="4.5" rx="0.6" fill="#6E6E6E" />
      <path d="M4.2 6.5V11.8H9.5M6.5 4.2H9.5" stroke="#6E6E6E" strokeWidth="1.3" />
    </svg>
  );
}

export function IdeaToolBookmarksIcon({ size = 13, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M4 2.5H12V13.8L8 10.6L4 13.8V2.5Z" stroke="#6E6E6E" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function IdeaToolGitIcon({ size = 13, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <circle cx="4.5" cy="3.8" r="1.8" stroke="#6E6E6E" strokeWidth="1.3" />
      <circle cx="4.5" cy="12.2" r="1.8" stroke="#6E6E6E" strokeWidth="1.3" />
      <circle cx="11.5" cy="5.5" r="1.8" stroke="#6E6E6E" strokeWidth="1.3" />
      <path d="M4.5 5.6V10.4M11.5 7.3C11.5 9.6 8.5 9.8 4.5 10.4" stroke="#6E6E6E" strokeWidth="1.3" />
    </svg>
  );
}

export function IdeaToolTerminalIcon({ size = 13, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.2" stroke="#6E6E6E" strokeWidth="1.3" />
      <path d="M4.2 6L6.8 8.2L4.2 10.4" stroke="#6E6E6E" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 10.4H11.5" stroke="#6E6E6E" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Markdown Mode Switcher icons matching IntelliJ IDEA 2024.3 top-right pill */
export function IdeaMdEditorOnlyIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M2.5 4H13.5M2.5 7H10.5M2.5 10H13.5M2.5 13H9" stroke="#6E6E6E" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function IdeaMdSplitIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1" stroke="#6E6E6E" strokeWidth="1.2" />
      <path d="M8 2.5V13.5" stroke="#6E6E6E" strokeWidth="1.2" />
      <path d="M4 5.5H6.5M4 8H6.5M4 10.5H6" stroke="#6E6E6E" strokeWidth="1.1" />
      <path d="M9.5 10.8L11 8.5L12.5 10.8H9.5Z" fill="#6E6E6E" />
    </svg>
  );
}

export function IdeaMdPreviewOnlyIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1" stroke="#6E6E6E" strokeWidth="1.2" />
      <circle cx="5.5" cy="5.8" r="1.1" fill="#6E6E6E" />
      <path d="M3.2 12L6.8 8.2L9.2 10.5L10.8 8.8L12.8 12H3.2Z" fill="#6E6E6E" />
    </svg>
  );
}

/** IntelliJ Image Viewer: Show Transparency Chessboard */
export function IdeaChessboardIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="2" y="2" width="3" height="3" fill="#6E6E6E" />
      <rect x="8" y="2" width="3" height="3" fill="#6E6E6E" />
      <rect x="5" y="5" width="3" height="3" fill="#6E6E6E" />
      <rect x="11" y="5" width="3" height="3" fill="#6E6E6E" />
      <rect x="2" y="8" width="3" height="3" fill="#6E6E6E" />
      <rect x="8" y="8" width="3" height="3" fill="#6E6E6E" />
      <rect x="5" y="11" width="3" height="3" fill="#6E6E6E" />
      <rect x="11" y="11" width="3" height="3" fill="#6E6E6E" />
    </svg>
  );
}

/** IntelliJ Image Viewer: Show Grid */
export function IdeaGridIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="2" y="2" width="12" height="12" rx="0.8" stroke="#6E6E6E" strokeWidth="1.2" />
      <path d="M6 2V14M10 2V14M2 6H14M2 10H14" stroke="#6E6E6E" strokeWidth="1.1" />
    </svg>
  );
}

/** IntelliJ Image Viewer: Zoom In (+) */
export function IdeaZoomInIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <circle cx="7.5" cy="7.5" r="5.2" stroke="#6E6E6E" strokeWidth="1.3" />
      <path d="M7.5 5V10M5 7.5H10" stroke="#6E6E6E" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M11.4 11.4L14.2 14.2" stroke="#6E6E6E" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** IntelliJ Image Viewer: Zoom Out (-) */
export function IdeaZoomOutIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <circle cx="7.5" cy="7.5" r="5.2" stroke="#6E6E6E" strokeWidth="1.3" />
      <path d="M5 7.5H10" stroke="#6E6E6E" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M11.4 11.4L14.2 14.2" stroke="#6E6E6E" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** IntelliJ Image Viewer: Actual Size (1:1) */
export function IdeaActualSizeIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M3.2 5.4L4.6 4.2H5.4V11.8H4.2V5.7L3.2 6.4V5.4Z" fill="#595959" />
      <rect x="7.4" y="5.8" width="1.3" height="1.3" rx="0.2" fill="#595959" />
      <rect x="7.4" y="9.1" width="1.3" height="1.3" rx="0.2" fill="#595959" />
      <path d="M10.4 5.4L11.8 4.2H12.6V11.8H11.4V5.7L10.4 6.4V5.4Z" fill="#595959" />
    </svg>
  );
}

/** IntelliJ Image Viewer: Fit Zoom to Window */
export function IdeaFitToWindowIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1" stroke="#6E6E6E" strokeWidth="1.2" />
      <path d="M4.5 7V4.8H6.7M11.5 9V11.2H9.3" stroke="#6E6E6E" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4.8 5.1L7 7.3M11.2 10.9L9 8.7" stroke="#6E6E6E" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

/** IntelliJ Image Viewer: Canvas Background Contrast Toggle */
export function IdeaCanvasBgIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...props}>
      <circle cx="8" cy="8" r="5.5" stroke="#6E6E6E" strokeWidth="1.2" />
      <path d="M8 2.5A5.5 5.5 0 0 1 8 13.5V2.5Z" fill="#6E6E6E" />
    </svg>
  );
}
