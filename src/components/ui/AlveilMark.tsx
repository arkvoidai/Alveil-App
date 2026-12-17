export interface AlveilMarkProps {
  size?: number;
  surface?: 'light' | 'dark';
  className?: string;
}

/**
 * Two overlapping offset squares — outlined base + lime offset square.
 */
export function AlveilMark({
  size = 24,
  surface = 'light',
  className = '',
}: AlveilMarkProps) {
  const strokeColor =
    surface === 'dark' ? 'var(--text-on-dark)' : 'var(--ink)';
  const innerStroke = surface === 'dark' ? 'var(--ink)' : 'var(--ink)';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="4"
        y="9"
        width="15"
        height="15"
        rx="3"
        stroke={strokeColor}
        strokeWidth="2.2"
      />
      <rect
        x="13"
        y="6"
        width="15"
        height="15"
        rx="3"
        fill="var(--lime)"
        stroke={innerStroke}
        strokeWidth="1.5"
      />
    </svg>
  );
}
