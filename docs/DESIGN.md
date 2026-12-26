# Design

Someone opens this page on a sidewalk, on a phone, in a hurry. Every decision here serves that person first.

## The idea: the sign you look for

In an airport, the thing that saves you is a black and yellow sign with an arrow. This app is that sign.

- **Yellow means go.** `--go` marks the way to the bathroom and nothing else: the main button, the arrow, the chosen
  pin. One yellow thing asks for attention at a time. It is never a background, a border or a highlight for its own
  sake.
- **The sign plate** is the one memorable object: a black plate with a yellow arrow that turns to point where you need
  to walk, the minutes in very large numbers, and the name of the place. Everything around it stays quiet.
- **Everything else is ink on white**, and the map.

## What the person sees, in order

1. One yellow button: **Find the nearest bathroom**. It is on screen before the map is.
2. The sign plate: which way, how many minutes, open until when. Under it, how to get in. Then **Directions**.
3. If that one is no good: **Next nearest**. Always one tap, always in the same spot.
4. Only then the list, the filters and the details.

Ten seconds from opening the page to walking is the target. No splash screen, no tour, no cookie banner, no sign-in.

## Layout

Phone: the map fills the screen. The search field and the filters float at the top. The answer lives in a sheet at the
bottom that has three heights: the answer, half, full. The map is always moved so that what matters sits in the
uncovered part.

Desktop: the same content in a 400px panel on the left, the map on the right. Nothing is desktop-only and nothing is
phone-only.

## Type

One family, Atkinson Hyperlegible Next, made by the Braille Institute so that letters are hard to confuse. It is the
reason the page can be read at arm's length while walking. It is served from our own files.

Weights: 400 to read, 600 to act, 800 for the sign. Times and distances use tabular numbers. Sentence case everywhere.
Nothing you need to read is under 16px; labels are 13px or more.

## Color

Tokens live in `src/styles/tokens.css`. No raw color values anywhere else, except in the map style.

- Text meets 7:1 where we can and never drops under 4.5:1. Icons and edges that carry meaning meet 3:1.
- **Status is never color alone.** Open, closing soon, closed and not known each have their own icon and words.
- Dark mode is designed, not inverted. Both themes are checked on every change.

## The map

A clean city model in daylight: white streets, pale buildings with real heights, soft green parks, calm blue water,
crisp dark labels. Its own style, not a copy of anyone's.

- The base stays pale so the pins are the darkest and brightest things on it.
- A pin is a black drop with a yellow ring. Closed ones are gray and hollow. The chosen one is large and yellow, with its
  name beside it.
- It draws only when something changes. Standing still costs nothing. On a slow device it turns flat by itself.

## Motion

Motion explains where something came from: the sheet rises, the arrow turns, the map glides to the pin. 120 to 320 ms,
always interruptible, and gone when the person asks for less motion. Nothing loops.

## Icons

Phosphor, regular weight, as inline SVG. An icon next to words is hidden from screen readers; an icon on its own has a
name. No emoji.

## Words

- Say **bathroom**. It is what people search for.
- Buttons say what happens: "Directions", "Next nearest", "It was closed".
- Say what we know and how we know it: "Open until 10 PM", "City list, checked November 4".
- When we don't know, say so: "Hours not published". Never guess.
- Errors say what to do next. No apologies, no jokes when something is broken.

## Reaching everyone

- Every control is at least 48px, with 8px between neighbors.
- Everything works with a keyboard and with a screen reader, in the order it appears.
- The list is a full replacement for the map.
- The page works at 200% text size, at 320px wide, in landscape, and without a connection.
