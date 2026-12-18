export interface SlidingGlassOption<T extends string> {
  value: T;
  label: string;
}

export interface SlidingGlassTrackProps<T extends string> {
  ariaLabel: string;
  options: readonly SlidingGlassOption<T>[];
  value: T;
  onChange: (next: T) => void;
  variant?: 'neutral' | 'emerald';
}

export function SlidingGlassTrack<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  variant = 'neutral',
}: SlidingGlassTrackProps<T>) {
  const activeIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );
  const stops = options.length;

  return (
    <div
      className="glass-track"
      role="radiogroup"
      aria-label={ariaLabel}
      data-stops={stops}
      data-active-index={activeIndex}
      data-variant={variant}
    >
      <div className="glass-thumb" aria-hidden="true" />
      {options.map((opt) => {
        const checked = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={checked}
            className="glass-stop"
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
