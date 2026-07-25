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
