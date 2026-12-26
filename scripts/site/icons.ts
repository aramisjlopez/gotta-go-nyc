/**
 * Draws every icon size and the picture that shows up when someone shares a link, from the marks in `public/brand/`.
 *
 *   node scripts/site/icons.ts
 *
 * Run it when a mark changes, look at the results, and commit them. It needs a browser: `npx playwright install chromium`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const brand = (name: string) => readFileSync(join(root, 'public/brand', name), 'utf8');
const font = readFileSync(
  join(
    root,
    'node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2',
  ),
).toString('base64');

/** The same arrow as on the sign in the app (`src/ui/arrow.tsx`). */
const ARROW = 'M48 3 90 45v23.5L56.5 35v58h-17V35L6 68.5V45z';
const BLACK = '#121316';
const YELLOW = '#ffc91f';

const icon = brand('icon.svg');
const square = icon.replace(/ rx="\d+"/, '');
const now = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="22" fill="${BLACK}"/><path transform="translate(48 48) rotate(45) scale(.62) translate(-48 -48)" fill="${YELLOW}" d="${ARROW}"/></svg>`;

const ICONS: { file: string; size: number; svg: string }[] = [
  { file: 'icons/icon-192.png', size: 192, svg: icon },
  { file: 'icons/icon-512.png', size: 512, svg: icon },
  { file: 'icons/maskable-192.png', size: 192, svg: brand('icon-maskable.svg') },
  { file: 'icons/maskable-512.png', size: 512, svg: brand('icon-maskable.svg') },
  // iPhones round the corners themselves.
  { file: 'icons/apple-touch-icon.png', size: 180, svg: square },
  { file: 'icons/shortcut-now-96.png', size: 96, svg: now },
];

/** The sign, for link previews. It names no place and no time, because it is the same for every link. */
const sign = `<style>
@font-face { font-family: Atkinson; src: url(data:font/woff2;base64,${font}); font-weight: 200 800; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; background: ${BLACK}; color: #fff; font-family: Atkinson; overflow: hidden; }
main { display: grid; grid-template-columns: 360px 1fr; height: 100%; padding: 64px 64px 60px; column-gap: 52px; }
.arrow { align-self: center; width: 372px; margin-left: -8px; }
h1 { align-self: center; font-size: 100px; font-weight: 800; line-height: 1.06; letter-spacing: -0.02em; white-space: nowrap; }
footer { grid-column: 1 / -1; display: flex; align-items: center; gap: 20px; font-size: 38px; font-weight: 600; }
footer svg { width: 44px; height: 55px; color: ${YELLOW}; }
footer span { margin-left: auto; color: #bcc2ca; font-weight: 400; }
</style>
<main>
<svg class="arrow" viewBox="0 0 96 96"><path transform="rotate(45 48 48)" fill="${YELLOW}" d="${ARROW}"/></svg>
<h1>The nearest<br>free bathroom<br>in New York</h1>
<footer>${brand('mark.svg')}<b style="font-weight:600">Gotta Go NYC</b><span>No purchase. No account.</span></footer>
</main>`;

/** A `.ico` is a list of sizes followed by the pictures. */
function ico(pictures: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * pictures.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pictures.length, 4);
  let offset = header.length;
  pictures.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size, at);
    header.writeUInt8(size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...pictures.map(({ png }) => png)]);
}

const browser = await chromium.launch({
  args: process.platform === 'win32' ? ['--use-angle=d3d11', '--force_low_power_gpu'] : [],
});
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  const draw = async (svg: string, size: number): Promise<Buffer> => {
    await page.setViewportSize({ width: size, height: size });
    const uri = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    await page.setContent(
      `<style>*{margin:0}img{display:block;width:${size}px;height:${size}px}</style><img src="${uri}">`,
    );
    await page.waitForFunction(() => document.images[0]?.complete);
    return page.screenshot({ omitBackground: true });
  };
  const save = (file: string, data: Buffer) => {
    const path = join(root, 'public', file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
    console.log(`${file}  ${(data.length / 1024).toFixed(1)} KB`);
  };

  for (const { file, size, svg } of ICONS) save(file, await draw(svg, size));
  const small = brand('favicon.svg');
  const sizes = [16, 32, 48];
  const pictures: { size: number; png: Buffer }[] = [];
  for (const size of sizes) pictures.push({ size, png: await draw(small, size) });
  save('favicon.ico', ico(pictures));

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(sign);
  await page.evaluate(() => document.fonts.ready);
  save('og.png', await page.screenshot());
} finally {
  await browser.close();
}
