import { Filters } from './filters.tsx';
import { Keys, Menu } from './menu.tsx';
import { Point } from './point.tsx';

/** Everything that opens over a screen, in one file to download. */
export function Dialogs() {
  return (
    <>
      <Filters />
      <Menu />
      <Keys />
      <Point />
    </>
  );
}
