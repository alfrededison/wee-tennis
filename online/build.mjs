// Puts the site together in dist/: the very page the phone app serves to the TV, with what playing
// it on the web takes on top (public/): the rooms, and the controller for a phone's browser.
// Also app.json, that page in one piece, which the app gets from here (PageStore.kt).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, 'dist');
const page = path.join(here, '../web');
const MARK = '<!-- online -->';
// Raise it together with GamePage.LEVEL when the page comes to need something of the app that those out
// there do not have: they then stay with the page they have got.
const NEEDS = 1;

fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(page, dist, { recursive: true });
fs.cpSync(path.join(here, 'public'), dist, { recursive: true });
fs.copyFileSync(createRequire(import.meta.url).resolve('qrcode-generator'), path.join(dist, 'js/qrcode.js'));

const index = path.join(dist, 'index.html');
const html = fs.readFileSync(index, 'utf8');
if (!html.includes(MARK)) throw new Error(`${MARK} is missing from index.html`);
fs.writeFileSync(index, html.replace(MARK, ['qrcode', 'relay', 'room'].map((f) => `<script src="js/${f}.js"></script>`).join('\n')));

const files = {};
for (const name of fs.readdirSync(page, { recursive: true }).sort()) {
  const file = path.join(page, name);
  if (path.basename(name).startsWith('.') || !fs.statSync(file).isFile()) continue;
  const bytes = fs.readFileSync(file), text = bytes.toString('utf8');
  if (!Buffer.from(text).equals(bytes)) throw new Error(`${name} is not text, and app.json holds nothing else`);
  files[name.split(path.sep).join('/')] = text;
}
const version = crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16);
fs.writeFileSync(path.join(dist, 'app.json'), JSON.stringify({ version, needs: NEEDS, files }));
console.log('built', path.relative(process.cwd(), dist) || dist);
