import { effect, signal } from '@preact/signals';
import { watchHeading } from '../lib/device.ts';
import { open, overlay } from './router.ts';

/** Which way the phone points, degrees from north. */
export const heading = signal<number | null>(null);
export const compass = signal<'off' | 'waiting' | 'on' | 'none'>('off');

let stop: (() => void) | null = null;

/** Phones and tablets only: a laptop has nothing to point with. */
export function canPoint(): boolean {
  return typeof DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches;
}

/** Call this inside the tap itself: iPhones ask for permission, and only answer to a tap. */
export function startPointing(): void {
  const watching = watchHeading((degrees) => {
    heading.value = degrees;
    compass.value = 'on';
  });
  heading.value = null;
  compass.value = 'waiting';
  open('point');
  void watching.then(
    (stopIt) => {
      stop = stopIt;
      if (!stopIt) compass.value = 'none';
      if (overlay.peek() !== 'point') stopPointing();
    },
    () => {
      compass.value = 'none';
    },
  );
}

function stopPointing(): void {
  stop?.();
  stop = null;
  heading.value = null;
  compass.value = 'off';
}

effect(() => {
  if (overlay.value !== 'point' && compass.peek() !== 'off') stopPointing();
});
