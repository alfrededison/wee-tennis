// Makes the pictures in public/ that stand for the site elsewhere: its icons, out of web/icon.svg, and
// the one shown with a link to it (og.jpg). Only to be run when one of them is to change:
//   NODE_PATH=<dir containing playwright> node online/images.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const svg = fs.readFileSync(path.join(here, '../web/icon.svg'), 'utf8');
const menu = fs.readFileSync(path.join(here, '../docs/images/menu.webp')).toString('base64');

// Phones cut these to a shape of their own: no corners, and for Android nothing near the edge.
const square = svg.replace(' rx="14"', '');
const maskable = square.replace('<g id="art">', '<g id="art" transform="translate(32 32) scale(.74) translate(-32 -32)">');

const browser = await chromium.launch();
const page = await browser.newPage();

async function draw(width, height, html, as = { omitBackground: true }) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<style>* { margin: 0; box-sizing: border-box; } svg { display: block; width: 100%; height: 100%; }</style>${html}`);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  return page.screenshot(as);
}
const save = (name, bytes) => fs.writeFileSync(path.join(here, 'public', name), bytes);

save('icon-192.png', await draw(192, 192, svg));
save('icon-512.png', await draw(512, 512, svg));
save('icon-maskable-512.png', await draw(512, 512, maskable));
save('apple-touch-icon.png', await draw(180, 180, square));

// An .ico is a list of pictures, which may be PNGs, with a table of them in front.
const sizes = [16, 32, 48], pngs = [];
for (const size of sizes) pngs.push(await draw(size, size, svg));
const table = Buffer.alloc(6 + 16 * sizes.length);
table.writeUInt16LE(1, 2);
table.writeUInt16LE(sizes.length, 4);
let at = table.length;
sizes.forEach((size, i) => {
  const entry = 6 + 16 * i;
  table.writeUInt8(size, entry);
  table.writeUInt8(size, entry + 1);
  table.writeUInt16LE(1, entry + 4);
  table.writeUInt16LE(32, entry + 6);
  table.writeUInt32LE(pngs[i].length, entry + 8);
  table.writeUInt32LE(at, entry + 12);
  at += pngs[i].length;
});
save('favicon.ico', Buffer.concat([table, ...pngs]));

// The cards of the menu, without what is written above and below them.
save('og.jpg', await draw(1200, 630, `
  <style>
    body { width: 1200px; height: 630px; overflow: hidden; background: #070d22; color: #fff; font-family: Inter, system-ui, sans-serif; }
    header { display: flex; align-items: center; gap: 32px; height: 214px; padding: 0 56px; }
    header svg { flex: none; width: 136px; height: 136px; }
    h1 { color: #ffb347; font-size: 76px; line-height: 1; letter-spacing: -1px; }
    p { margin-top: 16px; color: #c7d3f2; font-size: 32px; font-weight: 600; }
    div { position: absolute; top: 200px; width: 1200px; height: 430px; overflow: hidden; -webkit-mask-image: linear-gradient(transparent, #000 24px); }
    img { position: absolute; left: 0; top: -161px; width: 1200px; }
  </style>
  <header>${svg}<section><h1>Ping Swing</h1><p>Ten games on your TV or PC, played with your phone</p></section></header>
  <div><img src="data:image/webp;base64,${menu}"></div>`, { type: 'jpeg', quality: 86 }));

await browser.close();
