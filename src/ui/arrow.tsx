import { useEffect, useRef, useState } from 'preact/hooks';

/** Turning from 350 to 10 degrees is 20 degrees to the right, not 340 to the left. */
export function shortest(from: number, to: number): number {
  return from + ((((to - from) % 360) + 540) % 360) - 180;
}

export const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the needle swings while the phone looks for itself. It ends; nothing here loops. */
const HUNT = [64, -28, 118, 42, 152, 96, 14, 58, -12, 36, 0];

interface Props {
  /** Degrees clockwise from straight up. */
  turn?: number;
  /** Swing like a compass needle that has not settled yet. */
  hunting?: boolean;
  class?: string;
}

/** The airport arrow: thick, with the barbs cut parallel to the shaft. */
export function Arrow({ turn = 0, hunting = false, class: name }: Props) {
  const shown = useRef(turn);
  const [swing, setSwing] = useState<number | null>(null);

  useEffect(() => {
    if (!hunting || calm()) {
      setSwing(null);
      return;
    }
    let step = 0;
    const timer = setInterval(() => {
      const next = HUNT[step];
      step += 1;
      if (next === undefined) clearInterval(timer);
      else setSwing(next);
    }, 950);
    setSwing(-20);
    return () => clearInterval(timer);
  }, [hunting]);

  shown.current = shortest(shown.current, swing ?? turn);

  return (
    <svg
      class={`arrow${hunting ? ' arrow--hunting' : ''}${name ? ` ${name}` : ''}`}
      viewBox="0 0 96 96"
      style={{ transform: `rotate(${shown.current.toFixed(1)}deg)` }}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M48 3 90 45v23.5L56.5 35v58h-17V35L6 68.5V45z" />
    </svg>
  );
}
