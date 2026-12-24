// Plays the game in Chrome with the mouse + Space stand-in for the phone and records it: the
// pointer carries the paddle to where the ball is coming and Space pushes it through the ball.
//   NODE_PATH=<dir containing playwright> node tests/e2e/keyboard-play.js <output.webm>
// Passes when the paddle on screen followed the pointer, it met the ball several times (serves
// and returns), and points have been scored.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordInput } = require(path.join(os.homedir(), '.claude/tools/pw_record_input.js'));
const { start } = require('./serve-web.js');

const SIZE = { width: 1280, height: 720 };
const POINTS_TO_PLAY = 3;

(async () => {
  const out = path.resolve(process.argv[2] || 'keyboard-play.webm');
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pingswing-video-'));
  const server = await start(0);
  const browser = await chromium.launch({ channel: 'chrome', args: [`--window-size=${SIZE.width},${SIZE.height}`] });
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: videoDir, size: SIZE } });
  await recordInput(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  let failure = null;
  let swings = 0;         // Space presses
  let seen = { contacts: 0, returns: 0, you: 0, bot: 0 };
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/#tennis`);
    await page.evaluate(() => {
      // Count what the game itself reports: the player's paddle meeting the ball, and the bot's hits.
      const game = window.pingSwing.game, events = game.events;
      const push = events.push.bind(events);
      window.__seen = { contacts: 0, returns: 0, botHits: 0 };
      events.push = (e) => {
        if (e.type === 'paddle' && e.who === 'ai') window.__seen.botHits++;
        if (e.type === 'paddle' && e.who === 'player') {
          window.__seen.contacts++;
          if (!game.rally.isServe) window.__seen.returns++;
        }
        return push(e);
      };
    });
    await page.waitForTimeout(1200);
    await page.keyboard.press('Enter');

    // The paddle is wherever the pointer is: put the pointer in two places and look.
    const paddle = () => page.evaluate(() => window.pingSwing.game.player.pos.slice());
    await page.mouse.move(SIZE.width * 0.3, SIZE.height * 0.55, { steps: 12 });
    await page.waitForTimeout(250);
    const left = await paddle();
    await page.mouse.move(SIZE.width * 0.7, SIZE.height * 0.75, { steps: 12 });
    await page.waitForTimeout(250);
    const right = await paddle();
    if (!(left[0] < -0.2 && right[0] > 0.2 && right[1] < left[1] - 0.1)) {
      throw new Error(`the paddle did not follow the pointer: ${left} then ${right}`);
    }

    const deadline = Date.now() + 90_000;
    let swungFor = null;
    while (Date.now() < deadline) {
      const s = await page.evaluate(() => {
        const ps = window.pingSwing, g = ps.game, keys = ps.keys;
        // Where the paddle has to be: at the waiting ball for a serve, otherwise where the bot's
        // shot will come through, part-way along the paddle's stroke.
        let aim = null, inMs = null;
        if (g.phase === 'serve' && g.server === 'player') {
          // One push tosses the ball, the next hits it as it comes back down.
          aim = g.toss ? [g.ball.p[0], g.toss.y] : g.ball.p;
          inMs = g.toss ? (g.toss.at + g.tossTime() - g.time) / g.level().timeScale * 1000 : (g.time >= g.serveReadyAt + 0.3 ? 0 : 1000);
        } else if (g.phase === 'rally' && g.rally.lastHitter === 'ai') {
          const bounced = g.playerCanHit();
          const meet = PS.predict(g.ball, 3, (ball, bounces) =>
            (bounced || bounces.some((b) => b.side === 'player')) && ball.p[2] >= keys.z - 0.22);
          if (meet) { aim = meet.p; inMs = meet.t / g.level().timeScale * 1000; }
        }
        const at = aim ? ps.renderer.project([aim[0], Math.max(aim[1], PS.TABLE.H + 0.08), keys.z]) : null;
        return Object.assign({
          phase: g.phase, toss: g.toss ? g.toss.at : null, you: g.score.player, bot: g.score.ai, x: at && at[0], y: at && at[1], inMs
        }, window.__seen);
      });
      seen = s;
      if (s.you + s.bot >= POINTS_TO_PLAY && s.phase !== 'rally') break;
      if (s.x !== null) {
        await page.mouse.move(s.x, s.y);
        // One push per ball: as it arrives, or to toss it once the serve is allowed.
        const key = `${s.you + s.bot}:${s.botHits}:${s.toss}`;
        if (s.inMs <= 160 && key !== swungFor) {
          swungFor = key;
          swings++;
          await page.keyboard.press('Space');
        }
      }
      await page.waitForTimeout(10);
    }
    await page.waitForTimeout(1500);

    if (errors.length) throw new Error('page errors: ' + errors.join('; '));
    if (seen.contacts < 4 || seen.returns < 2) {
      throw new Error(`the paddle met the ball only ${seen.contacts} times (${seen.returns} returns) in ${swings} swings`);
    }
    if (seen.you + seen.bot < POINTS_TO_PLAY) throw new Error(`only ${seen.you + seen.bot} points played`);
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
  console.log(`PASSED: paddle followed the pointer and met the ball ${seen.contacts} times (${seen.returns} returns), score ${seen.you}-${seen.bot}, video ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
