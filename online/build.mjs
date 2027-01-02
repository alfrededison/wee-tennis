// Puts the site together in dist/: the very page the phone app serves to the TV, with what playing
// it on the web takes on top (public/): the rooms, and the controller for a phone's browser.
// And what search engines and links to the site show of it (head.html, and the games there are).
// Also app.json, that page in one piece, which the app gets from here (PageStore.kt).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, 'dist');
const page = path.join(here, '../web');
// Raise it together with GamePage.LEVEL when the page comes to need something of the app that those out
// there do not have: they then stay with the page they have got.
const NEEDS = 1;

fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(page, dist, { recursive: true });
fs.cpSync(path.join(here, 'public'), dist, { recursive: true });

// The games, as they describe themselves, in the order of their cards.
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
for (const [, src] of fs.readFileSync(path.join(page, 'index.html'), 'utf8').matchAll(/<script src="(js\/(?:vec|physics|games|games\/[\w-]+)\.js)">/g)) {
  require(path.join(page, src));
}
const games = globalThis.PS.GAME_LIST;
if (!games.length) throw new Error('no games found in index.html');

const head = fs.readFileSync(path.join(here, 'head.html'), 'utf8').trim();
const description = /<meta name="description" content="([^"]+)">/.exec(head)[1];
// All else on the page is drawn: this is what it says to those who cannot see that.
const about = ['<h1>Ping Swing</h1>', `<p>${description}</p>`, '<h2>The games</h2>', '<ul>',
  ...games.map((game) => `<li><b>${game.title}</b>: ${game.blurb}</li>`), '</ul>'].join('\n');

function fill(name, parts) {
  const file = path.join(dist, name);
  let html = fs.readFileSync(file, 'utf8');
  for (const [mark, text] of Object.entries(parts)) {
    if (!html.includes(mark)) throw new Error(`${mark} is missing from ${name}`);
    html = html.replace(mark, () => text);
  }
  fs.writeFileSync(file, html);
}
fill('index.html', {
  '<title>Ping Swing</title>': '<title>Ping Swing: motion games on your TV, played with your phone</title>',
  '<!-- online head -->': head,
  '<!-- online about -->': about,
  '<!-- online -->': ['relay', 'room'].map((f) => `<script src="js/${f}.js"></script>`).join('\n'),
});
// A phone that opens the site is sent on to this one, so it is the one that gets shared from there.
fill('pad.html', { '<!-- online head -->': head });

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
