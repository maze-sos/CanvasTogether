import type { SVGProps } from "react";

/**
 * Inline icon set (stroke-based, inherits currentColor) so the UI doesn't
 * depend on emoji rendering, which varies wildly across platforms.
 */
interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

function Svg({ size = 18, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconSelect = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 3l14 8-6.5 1.5L15 19l-3 1.3-2.5-6.6L5 17.5Z" />
  </Svg>
);

export const IconPan = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8.5 11.5V5.8a1.4 1.4 0 0 1 2.8 0v4.9m0-6a1.4 1.4 0 0 1 2.8 0v6m0-4.6a1.4 1.4 0 0 1 2.8 0v6.4" />
    <path d="M16.9 12.5v3.1a5.9 5.9 0 0 1-5.9 5.9c-2.5 0-3.9-1-5-2.9L3.7 14.5c-.9-1.5 1-2.9 2.2-1.7l1.6 1.7V8.7" />
  </Svg>
);

export const IconRect = (p: IconProps) => (
  <Svg {...p}>
    <rect x={4} y={6} width={16} height={12} rx={2} />
  </Svg>
);

export const IconEllipse = (p: IconProps) => (
  <Svg {...p}>
    <ellipse cx={12} cy={12} rx={8} ry={6.5} />
  </Svg>
);

export const IconTriangle = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5.5 20 18.5H4Z" />
  </Svg>
);

export const IconPolygon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.5 20 9.7 17 19H7L4 9.7Z" />
  </Svg>
);

export const IconStar = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.5 14.5 9.6 21 10.2 16 14.4 17.5 20.7 12 17.2 6.5 20.7 8 14.4 3 10.2 9.5 9.6Z" />
  </Svg>
);

export const IconLine = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 19 19 5" />
    <circle cx={5} cy={19} r={1.6} fill="currentColor" stroke="none" />
    <circle cx={19} cy={5} r={1.6} fill="currentColor" stroke="none" />
  </Svg>
);

export const IconArrow = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 19 19 5M19 5H10M19 5V14" />
  </Svg>
);

export const IconConnector = (p: IconProps) => (
  <Svg {...p}>
    <rect x={3.5} y={3.5} width={6} height={6} rx={1.5} />
    <rect x={14.5} y={14.5} width={6} height={6} rx={1.5} />
    <path d="M9 9 15 15" strokeDasharray="2.5 2.5" />
  </Svg>
);

export const IconText = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 7V5h14v2M12 5v14m-3 0h6" />
  </Svg>
);

export const IconSticky = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 5h14v9l-5 5H5Z" />
    <path d="M14 19v-5h5" />
  </Svg>
);

export const IconPhysics = (p: IconProps) => (
  <Svg {...p}>
    <circle cx={12} cy={12} r={8} />
    <circle cx={12} cy={12} r={3.5} />
    <path d="M12 4v2.5M12 17.5V20M4 12h2.5M17.5 12H20" />
  </Svg>
);

export const IconForce = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 4v6a6 6 0 0 0 12 0V4" />
    <path d="M6 4h3.6v5.8H6M18 4h-3.6v5.8H18" />
    <path d="M9.6 20.2c.7-1.6 1.5-2.4 2.4-2.4s1.7.8 2.4 2.4" />
  </Svg>
);

export const IconImage = (p: IconProps) => (
  <Svg {...p}>
    <rect x={4} y={5} width={16} height={14} rx={2} />
    <circle cx={9} cy={10} r={1.6} />
    <path d="m4.5 17 4.7-4.7 3.3 3.3 2.8-2.8 4.2 4.2" />
  </Svg>
);

export const IconMic = (p: IconProps) => (
  <Svg {...p}>
    <rect x={9.4} y={3.5} width={5.2} height={10} rx={2.6} />
    <path d="M6 11.5a6 6 0 0 0 12 0M12 17.5v3" />
  </Svg>
);

export const IconStop = (p: IconProps) => (
  <Svg {...p}>
    <rect x={7} y={7} width={10} height={10} rx={1.5} fill="currentColor" />
  </Svg>
);

export const IconUndo = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8.5 5.5 4.5 9.5l4 4" />
    <path d="M4.5 9.5H14a5 5 0 0 1 0 10h-3" />
  </Svg>
);

export const IconRedo = (p: IconProps) => (
  <Svg {...p}>
    <path d="m15.5 5.5 4 4-4 4" />
    <path d="M19.5 9.5H10a5 5 0 0 0 0 10h3" />
  </Svg>
);

export const IconClock = (p: IconProps) => (
  <Svg {...p}>
    <circle cx={12} cy={12} r={8.5} />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);

export const IconExport = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4v10m0 0 4-4m-4 4-4-4" />
    <path d="M5 17v2a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2" />
  </Svg>
);

export const IconShare = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.5 13.5 17 7m0 0h-4.5M17 7v4.5" />
    <path d="M19 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4.5" />
  </Svg>
);

export const IconPlus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const IconMinus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12h14" />
  </Svg>
);

export const IconFit = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
    <rect x={9} y={9.5} width={6} height={5} rx={1} />
  </Svg>
);

export const IconPlay = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 5.5v13l11-6.5Z" fill="currentColor" />
  </Svg>
);

export const IconPause = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8.5 5.5v13M15.5 5.5v13" strokeWidth={2.6} />
  </Svg>
);

export const IconReplayRestart = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.5 8A8.5 8.5 0 1 1 4 13.5" />
    <path d="M4.5 3.5V8H9" />
  </Svg>
);

export const IconClose = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 6 12 12M18 6 6 18" />
  </Svg>
);

export const IconAudioNote = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 10v4M8.5 7.5v9M12 5v14M15.5 8.5v7M19 10.5v3" />
  </Svg>
);

// --- dashboard, account and layers ----------------------------------------

export const IconFolder = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h7A1.5 1.5 0 0 1 19 10v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 3 17Z" />
  </Svg>
);

export const IconFile = (p: IconProps) => (
  <Svg {...p}>
    <path d="M13 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V8.5Z" />
    <path d="M13 3v5.5h5.5" />
  </Svg>
);

export const IconUsers = (p: IconProps) => (
  <Svg {...p}>
    <path d="M15.5 20v-1.6a3.4 3.4 0 0 0-3.4-3.4H6.4A3.4 3.4 0 0 0 3 18.4V20" />
    <circle cx="9.25" cy="7.6" r="3.4" />
    <path d="M21 20v-1.6a3.4 3.4 0 0 0-2.6-3.3M15.6 4.4a3.4 3.4 0 0 1 0 6.5" />
  </Svg>
);

export const IconSettings = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1v.2a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.8-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7h-.2a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9.3a1.6 1.6 0 0 0 1-1.5v-.2a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1h.2a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z" />
  </Svg>
);

export const IconLogout = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9.5 21H5.5A1.5 1.5 0 0 1 4 19.5v-15A1.5 1.5 0 0 1 5.5 3h4" />
    <path d="m15.5 16.5 4.5-4.5-4.5-4.5M20 12H9.5" />
  </Svg>
);

export const IconTrash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 6.5h16M9.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v1.5" />
    <path d="M6.5 6.5 7.4 19a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4l.9-12.5" />
    <path d="M10.5 10.5v6M13.5 10.5v6" />
  </Svg>
);

export const IconLink = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 13.8a4 4 0 0 0 6 .5l2.5-2.5a4 4 0 1 0-5.7-5.7l-1.4 1.4" />
    <path d="M14 10.2a4 4 0 0 0-6-.5L5.5 12.2a4 4 0 1 0 5.7 5.7l1.4-1.4" />
  </Svg>
);

export const IconEye = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

export const IconEyeOff = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.6 6.1A8.5 8.5 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-2.6 3.3M6.4 7.6A16 16 0 0 0 2.5 12S6 18 12 18a8.9 8.9 0 0 0 3.6-.7" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" />
  </Svg>
);

export const IconLock = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </Svg>
);

export const IconUnlock = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 7.5-2" />
  </Svg>
);

export const IconChevronRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="m9.5 5.5 7 6.5-7 6.5" />
  </Svg>
);

export const IconChevronDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5.5 9.5 6.5 7 6.5-7" />
  </Svg>
);

export const IconCheck = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5 12.5 4.5 4.5L19 7" />
  </Svg>
);

export const IconGroup = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.5" y="3.5" width="8" height="8" rx="1.5" />
    <rect x="12.5" y="12.5" width="8" height="8" rx="1.5" />
    <path d="M12.5 7.5h4a1.5 1.5 0 0 1 1.5 1.5v3.5" />
  </Svg>
);

export const IconLayers = (p: IconProps) => (
  <Svg {...p}>
    <path d="m12 3 9 5-9 5-9-5Z" />
    <path d="m3.5 12.5 8.5 4.7 8.5-4.7M3.5 16.8l8.5 4.7 8.5-4.7" />
  </Svg>
);

export const IconDownload = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.5v11m0 0 4-4m-4 4-4-4" />
    <path d="M4.5 16.5v2A2 2 0 0 0 6.5 20.5h11a2 2 0 0 0 2-2v-2" />
  </Svg>
);

export const IconRecord = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconCrop = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.5 2.5v13a1.5 1.5 0 0 0 1.5 1.5h13" />
    <path d="M2.5 6.5h13a1.5 1.5 0 0 1 1.5 1.5v13" />
  </Svg>
);

export const IconSun = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6" />
  </Svg>
);

export const IconMoon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20.5 14.3A8.6 8.6 0 0 1 9.7 3.5a8.6 8.6 0 1 0 10.8 10.8Z" />
  </Svg>
);

export const IconSystem = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2.5" y="4" width="19" height="13" rx="2" />
    <path d="M8.5 20.5h7M12 17v3.5" />
  </Svg>
);

export const IconRotateHandle = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 12a8 8 0 1 1-2.6-5.9" />
    <path d="M20.5 4v4.5H16" />
  </Svg>
);

export const IconBold = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.5 4h6a3.5 3.5 0 0 1 0 7h-6Zm0 7h7a3.5 3.5 0 0 1 0 7h-7Z" />
  </Svg>
);

export const IconItalic = (p: IconProps) => (
  <Svg {...p}>
    <path d="M11 4h6M7 20h6M14 4 10 20" />
  </Svg>
);

export const IconUnderline = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 4v7a6 6 0 0 0 12 0V4M5 20h14" />
  </Svg>
);

export const IconAlignLeft = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 6h16M4 12h10M4 18h13" />
  </Svg>
);

export const IconAlignCenter = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 6h16M7 12h10M5.5 18h13" />
  </Svg>
);

export const IconAlignRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 6h16M10 12h10M7 18h13" />
  </Svg>
);

export const IconThought = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 6.5h16v9H10.5L6 19v-3.5H4Z" />
    <circle cx={9} cy={11} r={0.9} fill="currentColor" stroke="none" />
    <circle cx={12} cy={11} r={0.9} fill="currentColor" stroke="none" />
    <circle cx={15} cy={11} r={0.9} fill="currentColor" stroke="none" />
  </Svg>
);

export const IconComment = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 5.5h16v10.5H9l-4 3.5v-3.5H4Z" />
  </Svg>
);

export const IconAt = (p: IconProps) => (
  <Svg {...p}>
    <circle cx={12} cy={12} r={4} />
    <path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-4 7.5" />
  </Svg>
);

// Object-alignment icons: a guide line with two rects aligned to it —
// distinct from the text-paragraph IconAlign* set above.
export const IconAlignObjLeft = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 3v18" />
    <rect x={7} y={5} width={7} height={5} />
    <rect x={7} y={14} width={11} height={5} />
  </Svg>
);

export const IconAlignObjCenterH = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3v18" />
    <rect x={8.5} y={5} width={7} height={5} />
    <rect x={6.5} y={14} width={11} height={5} />
  </Svg>
);

export const IconAlignObjRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 3v18" />
    <rect x={9} y={5} width={7} height={5} />
    <rect x={5} y={14} width={11} height={5} />
  </Svg>
);

export const IconAlignObjTop = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 4h18" />
    <rect x={5} y={7} width={5} height={7} />
    <rect x={14} y={7} width={5} height={11} />
  </Svg>
);

export const IconAlignObjMiddleV = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 12h18" />
    <rect x={5} y={8.5} width={5} height={7} />
    <rect x={14} y={6.5} width={5} height={11} />
  </Svg>
);

export const IconAlignObjBottom = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 20h18" />
    <rect x={5} y={9} width={5} height={7} />
    <rect x={14} y={5} width={5} height={11} />
  </Svg>
);
