// Puts the site together in dist/: the very page the phone app serves to the TV, with what playing
// it on the web takes on top (public/): the rooms, and the controller for a phone's browser.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, 'dist');
const page = path.join(here, '../app/src/main/assets/web');
const MARK = '<!-- online -->';

fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(page, dist, { recursive: true });
fs.cpSync(path.join(here, 'public'), dist, { recursive: true });
fs.copyFileSync(createRequire(import.meta.url).resolve('qrcode-generator'), path.join(dist, 'js/qrcode.js'));

const index = path.join(dist, 'index.html');
const html = fs.readFileSync(index, 'utf8');
if (!html.includes(MARK)) throw new Error(`${MARK} is missing from index.html`);
fs.writeFileSync(index, html.replace(MARK, ['qrcode', 'relay', 'room'].map((f) => `<script src="js/${f}.js"></script>`).join('\n')));
console.log('built', path.relative(process.cwd(), dist) || dist);
