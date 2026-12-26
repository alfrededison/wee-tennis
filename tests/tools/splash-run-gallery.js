// Pictures of everything the art of Splash Run can draw, for looking at:
//   NODE_PATH=<a node_modules with playwright> node tests/tools/splash-run-gallery.js <outdir> [options]
// One PNG of 1600 x 900 for each view of tests/web/splash-run-views.js, drawn in headless Chrome.
//   --only <regex>      only the views whose name matches
//   --scale <s>         smaller (or bigger) pictures: 0.5 makes them 800 x 450
//   --crop x,y,w,h      only that part of the field, at --scale
//   --time              no pictures: how long a draw of each view takes, the slowest first. In
//                       Playwright's own Chromium a canvas is painted by the processor, as on a TV
//                       without a graphics chip, and the time is that of the painting
//   --chrome            in the Chrome that is installed, whose canvas is painted by the graphics chip:
//                       there --time is little more than the script's own time
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '../../app/src/main/assets/web/js');
const SCRIPTS = ['vec.js', 'games.js', 'menu.js', 'games/splash-run-art.js'];
for (const f of SCRIPTS) require(path.join(WEB, f));
const { gallery } = require('../web/splash-run-views.js');

function option(name) {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? null : (process.argv[i + 1] || '');
}

async function main() {
  const out = process.argv[2];
  if (!out || out.startsWith('--')) throw new Error('usage: splash-run-gallery.js <outdir> [--only regex] [--scale s] [--crop x,y,w,h] [--time] [--chrome]');
  const only = option('only') ? new RegExp(option('only')) : null;
  const scale = Number(option('scale')) || 1;
  const crop = option('crop') ? option('crop').split(',').map(Number) : [0, 0, 1600, 900];
  const timed = process.argv.includes('--time');
  const views = gallery(globalThis.PS.SplashRun.art.project).filter((v) => !only || only.test(v.name));
  fs.mkdirSync(out, { recursive: true });

  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.argv.includes('--chrome') ? { channel: 'chrome' } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.setContent('<canvas id="c"></canvas>');
    for (const f of SCRIPTS) await page.addScriptTag({ path: path.join(WEB, f) });

    if (timed) {
      const times = await page.evaluate((list) => {
        const canvas = document.getElementById('c');
        canvas.width = 1600;
        canvas.height = 900;
        const g = canvas.getContext('2d'), art = window.PS.SplashRun.art;
        return list.filter((v) => v.view).map((v) => {
          for (let i = 0; i < 10; i++) art.draw(g, v.view, v.now + i / 60);
          const from = performance.now();
          for (let i = 0; i < 200; i++) art.draw(g, v.view, v.now + i / 60);
          return { name: v.name, ms: (performance.now() - from) / 200 };
        });
      }, views);
      times.sort((a, b) => b.ms - a.ms);
      for (const t of times) console.log(`${t.ms.toFixed(3)} ms  ${t.name}`);
      const mean = times.reduce((sum, t) => sum + t.ms, 0) / times.length;
      console.log(`mean ${mean.toFixed(3)} ms over ${times.length} views, median ${times[times.length >> 1].ms.toFixed(3)} ms, slowest ${times[0].ms.toFixed(3)} ms`);
    } else {
      for (const v of views) {
        const data = await page.evaluate(({ v, scale, crop }) => {
          const canvas = document.getElementById('c');
          canvas.width = Math.round(crop[2] * scale);
          canvas.height = Math.round(crop[3] * scale);
          const g = canvas.getContext('2d'), art = window.PS.SplashRun.art;
          g.setTransform(scale, 0, 0, scale, -crop[0] * scale, -crop[1] * scale);
          if (v.view) {
            art.draw(g, v.view, v.now);
          } else {
            // The card: at each size on a dark page, as the menu shows it.
            g.fillStyle = '#0a1230';
            g.fillRect(0, 0, 1600, 900);
            let x = 40;
            for (const [w, h] of v.card) {
              g.save();
              g.translate(x, 60);
              g.beginPath();
              g.rect(0, 0, w, h);
              g.clip();
              art.card(g, w, h, v.now);
              g.restore();
              x += w + 40;
            }
          }
          return canvas.toDataURL('image/png');
        }, { v, scale, crop });
        fs.writeFileSync(path.join(out, v.name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
      }
      console.log(`${views.length} pictures in ${out}`);
    }
    if (errors.length) throw new Error('the page threw: ' + errors.join('; '));
  } finally {
    await browser.close();
  }
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
