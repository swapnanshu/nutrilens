export interface MacroRingSvgProps {
  percent: number;
  valueLabel: string;
  subLabel: string;
  ariaLabel: string;
  tone?: 'emerald' | 'saffron' | 'coral';
}

const RADIUS = 40;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function MacroRingSvg({
  percent,
  valueLabel,
  subLabel,
  ariaLabel,
  tone = 'emerald',
}: MacroRingSvgProps) {
  const clamped = Math.min(Math.max(percent, 0), 100);
  const dashOffset = CIRCUMFERENCE * (1 - clamped / 100);

  return (
    <div className="macro-ring-wrap" role="img" aria-label={ariaLabel}>
      <svg className="macro-ring-svg" viewBox="0 0 100 100" aria-hidden="true">
        <circle className="macro-ring-track" cx="50" cy="50" r={RADIUS} />
        <circle
          className="macro-ring-fill"
          data-tone={tone}
          cx="50"
          cy="50"
          r={RADIUS}
          strokeDasharray={CIRCUMFERENCE.toFixed(2)}
          strokeDashoffset={dashOffset.toFixed(2)}
        />
      </svg>
      <div className="macro-ring-center">
        <span className="macro-ring-value tnum">{valueLabel}</span>
        <span className="macro-ring-label">{subLabel}</span>
      </div>
    </div>
  );
}
