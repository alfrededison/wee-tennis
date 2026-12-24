// Plays one of the arcade games in Chrome with the mouse and Space, and records it: the pointer
// goes where the game's own idea of a player (its auto()) points, or wanders if it has none.
//   NODE_PATH=<dir containing playwright> node tests/e2e/play-game.js <game id> <output.webm> [seconds] [dir for two screenshots]
// With ONLY=1 in the environment the page has no other arcade game in it.
// Passes when the game opened from its card in the menu, counted in and scored, made sounds (the
// click on its card is the press that lets the page play them), stood still while paused (P),
// started again after a round ended, and Escape led back to the menu, with no errors on the page.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordInput } = require(path.join(os.homedir(), '.claude/tools/pw_record_input.js'));
const { start } = require('./serve-web.js');

const SIZE = { width: 1280, height: 720 };

(async () => {
  const id = process.argv[2];
  const out = path.resolve(process.argv[3] || `${id}.webm`);
  const seconds = Number(process.argv[4]) || 25;
  const shots = process.argv[5] ? path.resolve(process.argv[5]) : null;
  if (!id) throw new Error('usage: play-game.js <game id> <output.webm> [seconds] [screenshot dir]');
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pingswing-video-'));
  const server = await start(0, process.env.ONLY ? id : null);
  const browser = await chromium.launch({ channel: 'chrome', args: [`--window-size=${SIZE.width},${SIZE.height}`] });
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: videoDir, size: SIZE } });
  await recordInput(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  let failure = null, best = 0, rounds = 0, sounds = 0;
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForTimeout(800);
    // Count the sounds that really go out: those asked for while the page is allowed to play them.
    await page.evaluate(() => {
      window.__sounds = 0;
      for (const name of ['_tone', 'noise']) {
        const was = PS.Sound.prototype[name];
        PS.Sound.prototype[name] = function (...args) {
          if (this.ready()) window.__sounds++;
          return was.apply(this, args);
        };
      }
    });
    // A point of the field, in the page's own pixels.
    const onPage = (px, py) => page.evaluate(([x, y]) => {
      const v = window.pingSwing.view;
      return [(x * v.scale + v.ox) / v.css, (y * v.scale + v.oy) / v.css];
    }, [px, py]);
    const card = await page.evaluate((game) => {
      const at = PS.GAME_LIST.findIndex((def) => def.id === game);
      const b = at < 0 ? null : PS.menuLayout(PS.GAME_LIST.length)[at];
      return b && [b.x + b.w / 2, b.y + b.h / 2];
    }, id);
    if (!card) throw new Error(`there is no game "${id}" in the menu`);
    const [cx, cy] = await onPage(card[0], card[1]);
    await page.mouse.click(cx, cy);
    await page.waitForFunction((game) => window.pingSwing.current() === game, id, { timeout: 3000 });

    const look = () => page.evaluate(() => {
      const ps = window.pingSwing, host = ps.active(), r = ps.round();
      return {
        score: r.score, over: r.over, phase: host.state().phase, paused: host.paused,
        want: !r.over && r.auto ? r.auto() : null,
        banner: document.getElementById('banner').hidden ? '' : document.getElementById('banner-title').textContent,
      };
    });
    if ((await look()).phase !== 'ready') throw new Error('the round did not count in');

    const began = Date.now();
    let firing = false, shot = 0, endedAt = 0;
    while (Date.now() - began < seconds * 1000) {
      const s = await look(), t = (Date.now() - began) / 1000;
      best = Math.max(best, s.score);
      if (s.over) {
        // The round has ended: the next one starts with Enter, a moment later.
        if (firing) { await page.keyboard.up('Space'); firing = false; }
        if (!endedAt) { endedAt = Date.now(); rounds++; }
        if (Date.now() - endedAt > 2000) {
          await page.keyboard.press('Enter');
          await page.waitForTimeout(100);
          if ((await look()).over) throw new Error('Enter did not start a new round');
          endedAt = 0;
        }
      } else {
        const want = s.want || { px: 800 + 700 * Math.sin(t * 1.3), py: 450 + 380 * Math.sin(t * 0.9), fire: Math.sin(t * 5) > -0.5 };
        const [x, y] = await onPage(Math.max(0, Math.min(1600, want.px)), Math.max(0, Math.min(900, want.py)));
        await page.mouse.move(x, y);
        if (!!want.fire !== firing) {
          firing = !!want.fire;
          await (firing ? page.keyboard.down('Space') : page.keyboard.up('Space'));
        }
      }
      if (shots && shot < 2 && t > seconds * (shot + 1) / 3) {
        fs.mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: path.join(shots, `${id}-${++shot}.png`) });
      }
      await page.waitForTimeout(20);
    }
    if (firing) await page.keyboard.up('Space');
    if (best <= 0) throw new Error(`no point was scored in ${seconds} s`);
    sounds = await page.evaluate(() => window.__sounds);
    if (!sounds) throw new Error(`not a sound was made in ${seconds} s of play`);

    // P holds everything where it is, and P again lets it go on.
    let s = await look();
    if (s.over) {
      await page.waitForTimeout(1500);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(3500);
    }
    await page.keyboard.press('p');
    await page.waitForTimeout(300);
    s = await look();
    if (!s.paused || s.banner !== 'Paused') throw new Error(`P did not pause: ${JSON.stringify(s)}`);
    await page.waitForTimeout(700);
    await page.keyboard.press('p');
    await page.waitForTimeout(300);
    if ((await look()).paused) throw new Error('P did not resume');

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.pingSwing.current() === null, null, { timeout: 3000 });
    await page.waitForTimeout(800);
    if (errors.length) throw new Error('page errors: ' + errors.join('; '));
  } catch (e) {
    failure = e;
  }

  const video = page.video();
  await context.close();
  await browser.close();
  server.close();
  const recorded = await video.path();
  if (failure) {
    fs.rmSync(recorded, { force: true });
    console.error('FAILED:', failure.message);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(recorded, out);
  fs.rmSync(videoDir, { recursive: true, force: true });
  console.log(`PASSED: ${id} opened from the menu, scored ${best}${rounds ? ` over ${rounds + 1} rounds` : ''}, made ${sounds} sounds, paused, resumed and closed, video ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
