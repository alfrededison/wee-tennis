// Takes the game library's menu through its paces in Chrome with a made-up phone, and records it.
//   NODE_PATH=<dir containing playwright> node tests/e2e/library.js <output.webm>
// Passes when an address that names no game opened the menu, the page told the phone its games,
// the first Enter with the phone playing (a TV remote's OK) turned the sound on and did nothing else, the phone's pointer chose the card it was turned
// towards and its action button opened that game, the phone's Games list opened another and led
// back to the menu, the level chosen in one game was still the level on coming back to it, the
// arrow keys with Enter, then Escape, did the same from the keyboard, and a game that cannot start
// left the menu standing.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordInput } = require(path.join(os.homedir(), '.claude/tools/pw_record_input.js'));
const { start } = require('./serve-web.js');
const { phoneSocket, Hand } = require('./fake-phone.js');

const SIZE = { width: 1280, height: 720 };

(async () => {
  const out = path.resolve(process.argv[2] || 'library.webm');
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pingswing-video-'));
  const server = await start(0);
  const phone = phoneSocket(server);
  const browser = await chromium.launch({ channel: 'chrome', args: [`--window-size=${SIZE.width},${SIZE.height}`] });
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: videoDir, size: SIZE } });
  await recordInput(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  let failure = null, games = [];
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/#constructor`);
    for (let i = 0; i < 50 && !phone.socket; i++) await page.waitForTimeout(100);
    if (!phone.socket) throw new Error('the page did not connect to the phone');
    const current = () => page.evaluate(() => window.pingSwing.current());
    const lastState = () => phone.got.filter((m) => m.t === 'state').pop();
    const until = async (what, check) => {
      for (let i = 0; i < 40; i++) {
        if (await check()) return;
        await page.waitForTimeout(50);
      }
      throw new Error(`timed out waiting for ${what}`);
    };

    await until('the list of games', () => phone.got.some((m) => m.t === 'games'));
    games = phone.got.find((m) => m.t === 'games').v;
    if (!games.length || !games.every((it) => it.id && it.title)) throw new Error('bad list of games: ' + JSON.stringify(games));
    await until('the menu to be reported', () => lastState() && lastState().game === 'menu' && lastState().action === 'Play');

    // The phone, held flat and pointing at the screen, then turned towards the last card.
    const hand = new Hand(phone, { yaw: 0, pitch: 0, hand: [0, 0, 0] });
    await hand.hold(700);
    // The page has had no press yet, so it asks for one; with the phone playing, that press is
    // for the sound alone and opens nothing.
    const hidden = () => page.evaluate(() => document.getElementById('sound').hidden);
    if (!(await hidden())) {
      await page.keyboard.press('Enter');
      await hand.hold(500);
      if (await current() !== null) throw new Error('the press that turns the sound on opened ' + await current());
      if (!(await hidden())) throw new Error('a key press did not turn the sound on');
    }
    const target = games.length - 1;
    const turn = await page.evaluate((i) => {
      const b = PS.menuLayout(PS.GAME_LIST.length)[i];
      return { yaw: ((b.x + b.w / 2) / PS.FIELD.W * 2 - 1) * 0.5, pitch: (1 - (b.y + b.h / 2) / PS.FIELD.H * 2) * 0.32 };
    }, target);
    await hand.moveTo({ yaw: turn.yaw, pitch: turn.pitch, hand: [0, 0, 0] }, 1);
    await hand.hold(500);
    const chosen = await page.evaluate(() => window.pingSwing.active().sel);
    if (chosen !== target) throw new Error(`the pointer chose card ${chosen}, not ${target}`);
    phone.send({ t: 'cmd', c: 'act', v: 1 });
    await hand.hold(120);
    phone.send({ t: 'cmd', c: 'act', v: 0 });
    await hand.hold(1200);
    if (await current() !== games[target].id) throw new Error(`the action button opened ${await current()}, not ${games[target].id}`);
    await until('the game to be reported', () => lastState().game === games[target].id);

    // The phone's own list: another game, and back to the menu.
    phone.send({ t: 'cmd', c: 'game', v: games[0].id });
    await hand.hold(1200);
    if (await current() !== games[0].id) throw new Error('the Games list did not open ' + games[0].id);
    phone.send({ t: 'cmd', c: 'level', v: 'hard' });
    phone.send({ t: 'cmd', c: 'game', v: 'no-such-game' });
    phone.send({ t: 'cmd', c: 'menu' });
    await hand.hold(800);
    if (await current() !== null) throw new Error('the phone could not get back to the menu');
    // The level is the player's: it is still theirs when the game is opened again.
    phone.send({ t: 'cmd', c: 'game', v: games[0].id });
    await hand.hold(800);
    if (lastState().game !== games[0].id || lastState().level !== 'hard') {
      throw new Error('the level was forgotten: ' + JSON.stringify(lastState()));
    }
    phone.send({ t: 'cmd', c: 'menu' });
    await hand.hold(500);

    // No phone now (its motion stops): the keyboard picks.
    await page.waitForTimeout(1800);
    for (let i = 0; i < games.length; i++) await page.keyboard.press('ArrowLeft');
    if (games.length > 1) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    const byKeys = games[Math.min(1, games.length - 1)].id;
    if (await current() !== byKeys) throw new Error(`Enter opened ${await current()}, not ${byKeys}`);
    if (await page.evaluate(() => window.pingSwing.mode()) !== 'keys') throw new Error('a game opened with Enter is not played with the keyboard');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    if (await current() !== null) throw new Error('Escape did not lead back to the menu');
    if (errors.length) throw new Error('page errors: ' + errors.join('; '));

    // A game that breaks as it starts: its error is reported, and the menu is what is on.
    await page.evaluate(() => {
      PS.registerGame({ id: 'broken', title: 'Broken', play() { throw new Error('broken on purpose'); } });
      window.pingSwing.show('broken');
    });
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => ({
      current: window.pingSwing.current(), menu: window.pingSwing.active() instanceof PS.Menu,
      hud: document.getElementById('arcade').hidden, footer: document.getElementById('footer').textContent,
    }));
    if (after.current !== null || !after.menu || !after.hud || !/Broken could not start/.test(after.footer)) {
      throw new Error('a game that cannot start was not recovered from: ' + JSON.stringify(after));
    }
    if (errors.length !== 1 || !/broken on purpose/.test(errors[0])) throw new Error('page errors: ' + errors.join('; '));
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
  console.log(`PASSED: ${games.length} games listed; picked by pointing, from the phone's list and with the keyboard; video ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
