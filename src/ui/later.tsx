import type { ComponentType } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';

const waiting: (() => Promise<void>)[] = [];

/** A part of the page that most visits never open. It loads when it is asked for, or quietly before that. */
export function later<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let Loaded: ComponentType<P> | null = null;
  const ready = () =>
    load().then(
      (component) => {
        Loaded = component;
      },
      // No connection, and it was never fetched before. The next try is the next time it is opened.
      () => {},
    );
  waiting.push(ready);
  return (props: P) => {
    const [, redraw] = useState(0);
    useLayoutEffect(() => {
      if (!Loaded) void ready().then(() => redraw((n) => n + 1));
    }, []);
    return Loaded ? <Loaded {...props} /> : null;
  };
}

/** Once the first screen is done. */
export function loadTheRest(): void {
  for (const ready of waiting.splice(0)) void ready();
}
