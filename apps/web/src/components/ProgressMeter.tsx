export interface ProgressMeterProps {
  value: number;
  max: number;
  label: string;
  tone?: 'emerald' | 'saffron' | 'coral';
}

export function ProgressMeter({
  value,
  max,
  label,
  tone = 'emerald',
}: ProgressMeterProps) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.min(Math.max(value, 0), safeMax);

  return (
    <progress
      className="nl-meter"
      value={clamped}
      max={safeMax}
      aria-label={label}
      data-tone={tone}
    />
  );
}
