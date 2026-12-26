/** The mark: a map pin that is also a roll of toilet paper. The same shapes as `public/brand/mark.svg`. */
export function Mark({ small = false }: { small?: boolean }) {
  return (
    <svg class="mark" viewBox="0 0 48 60" fill="currentColor" aria-hidden="true" focusable="false">
      {small ? (
        <path
          fill-rule="evenodd"
          d="M24 2a20 20 0 0 1 20 20v14.5L24 57.5C15.5 48 4 35 4 22A20 20 0 0 1 24 2Zm0 12a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z"
        />
      ) : (
        <>
          <path
            fill-rule="evenodd"
            d="M23.5 2.5a20 20 0 1 1 0 40 20 20 0 0 1 0-40Zm0 12.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Z"
          />
          <path d="M43.5 25v13L24 57.5l-11.5-13a22.5 22.5 0 0 0 11 2.5 22.5 22.5 0 0 0 20-22Z" />
        </>
      )}
    </svg>
  );
}

export const BRAND = 'Gotta Go NYC';

/** The mark on its plate, then the name. */
export function Lockup() {
  return (
    <>
      <span class="plate">
        <Mark small />
      </span>
      <span class="wordmark">{BRAND}</span>
    </>
  );
}
