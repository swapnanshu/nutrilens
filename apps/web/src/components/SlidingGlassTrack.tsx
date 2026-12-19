import { useRef, type KeyboardEvent } from 'react';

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
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );
  const stops = options.length;

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIdx: number) {
    if (stops <= 1) return;
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIdx = (currentIdx + 1) % stops;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIdx = (currentIdx - 1 + stops) % stops;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = stops - 1;
    }
    if (nextIdx === null) return;
    const nextOpt = options[nextIdx];
    if (!nextOpt) return;
    event.preventDefault();
    onChange(nextOpt.value);
    buttonRefs.current[nextIdx]?.focus();
  }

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
      {options.map((opt, idx) => {
        const checked = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className="glass-stop"
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
