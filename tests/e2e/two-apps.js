// The page as the app serves it, with a second phone that has come in by the code of the app's own server:
//   NODE_PATH=<dir containing playwright> node tests/e2e/two-apps.js [<directory for screenshots>]
// Both phones are made up, and so is the server between them (its real one: GameServerTest.kt).
// Passes when the page showed the way in only while there is one, and only in the menu; the second phone was
// told the games, had a pointer of its own and could open one for two; table tennis was between the two, each
// with their own settings and calibration; a game for one was the player's who chose it; and the first
// played on alone when the second had gone.
const path = require('node:path');
const { chromium } = require('playwright');
const { start } = require('./serve-web.js');
const { phoneSocket, Hand } = require('./fake-phone.js');

const shots = process.argv[2] ? path.resolve(process.argv[2]) : null;
const REST = { yaw: 0, pitch: 0, hand: [0, 0, 0] };

(async () => {
  const server = await start(0);
  const one = phoneSocket(server);
  // What the server passes on for the second phone, and the messages that are for it.
  const two = { got: one.gotSecond, send: (obj) => one.sendText('2' + JSON.stringify(obj)) };
  const here = (on) => one.sendText('!' + JSON.stringify({ t: 'peer', slot: 2, here: on }));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const until = async (what, check) => {
    for (let i = 0; i < 160; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('timed out waiting for ' + what);
  };
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };
  const last = (phone) => phone.got.filter((m) => m.t === 'state').pop() || {};
  const cmd = (phone, c, v) => phone.send({ t: 'cmd', c, v });
  const inviting = () => page.evaluate(() => { const box = document.getElementById('room'); return !!box && !box.hidden; });
  const at = (n) => page.evaluate((i) => window.pingSwing.players[i].input.x, n - 1);
  const press = async (phone) => { cmd(phone, 'act', 1); await page.waitForTimeout(120); cmd(phone, 'act', 0); };

  let failure = null, holding = true;
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await until('the page to connect', () => one.socket);
    if (await inviting()) throw new Error('there was no code to show yet');
    const hands = [new Hand(one, { ...REST }), new Hand(two, { ...REST })];
    // Both hold their phones all along, the second one only while it is here.
    let second = false;
    const keep = async (hand, on) => { while (holding) { if (on()) await hand.hold(50); else await new Promise((r) => setTimeout(r, 50)); hand.began = Date.now() - hand.t; } };
    const kept = [keep(hands[0], () => true), keep(hands[1], () => second)];
    one.sendText('!{"t":"room","code":"042137"}');
    await until('the way in', inviting);
    if (await page.textContent('#room-code') !== '042 137') throw new Error('another code: ' + await page.textContent('#room-code'));
    await until('the first phone', () => page.evaluate(() => window.pingSwing.controller.aimed));
    await page.waitForTimeout(300);
    await shot('app-menu-one');
    cmd(one, 'game', 'balloon-pop');
    await until('the way in to be out of the way', async () => !(await inviting()));
    await until('a round for one', () => last(one).game === 'balloon-pop' && last(one).player === 1 && !last(one).watching);

    // ---- the second phone ----
    here(true);
    second = true;
    await until('the second to be told the games', () => two.got.some((m) => m.t === 'games'));
    await until('the second to be told it only looks on', () => last(two).watching === true && last(two).player === 2);
    cmd(two, 'app', 1); cmd(two, 'app', 2);           // may not have the page reload itself
    cmd(two, 'restart');
    await until('a round for two', () => page.evaluate(() => !!window.pingSwing.active().duo));
    cmd(two, 'menu');
    await until('the menu', () => last(one).game === 'menu');
    if (await inviting()) throw new Error('nobody else can come in');
    if (await page.textContent('#link') !== '2 phones connected') throw new Error('it says: ' + await page.textContent('#link'));
    hands[0].pose = { ...REST, yaw: -0.25 };
    hands[1].pose = { ...REST, yaw: 0.2 };
    await until('both to point', async () => Math.abs(await at(1) + 0.5) < 0.03 && Math.abs(await at(2) - 0.4) < 0.03);
    // Settings are each player's own.
    two.send({ t: 'cmd', c: 'tune', k: 'pointer', v: 2 });
    await until('the pointer of the second alone to go further', async () => Math.abs(await at(2) - 0.8) < 0.03);
    if (Math.abs(await at(1) + 0.5) > 0.03) throw new Error('the setting of the second changed the pointer of the first');
    await shot('app-menu-two');
    await press(two);
    await until('the second to open a game', async () => await page.evaluate(() => window.pingSwing.current()) !== null);

    // ---- against each other ----
    hands[0].pose = { ...REST }; hands[1].pose = { ...REST };
    cmd(one, 'game', 'tennis');
    await until('a match between the two', () => last(one).rival === 'Player 2' && last(two).rival === 'Player 1' && last(two).phase === 'serve');
    two.send({ t: 'cmd', c: 'tune', k: 'hitRadius', v: 0.4 });
    await until('the hit zone of the second alone', () => page.evaluate(() => window.pingSwing.game.rival.tuning.hitRadius === 0.4 && window.pingSwing.game.player.tuning.hitRadius === PS.TUNING.hitRadius));
    cmd(two, 'calibrate');
    await until('the calibration of the second', () => last(two).cal === 0);
    if (last(one).cal !== -1) throw new Error('the first was told of the calibration of the second');
    cmd(two, 'calibrate');
    await shot('app-versus');

    // ---- a game for one, and one who goes ----
    cmd(two, 'game', 'splash-run');
    await until('the first to look on', () => last(one).watching === true && last(one).game === 'splash-run');
    second = false;
    here(false);
    await until('the second to have gone', () => page.evaluate(() => !window.pingSwing.players[1].here));
    await page.waitForTimeout(1600);
    cmd(one, 'restart');
    await until('the first to have the game', () => last(one).watching === false && last(one).game === 'splash-run');
    cmd(one, 'menu');
    await until('the way in again', inviting);
    if (errors.length) throw new Error('page errors: ' + errors.join('; '));
    holding = false;
    await Promise.all(kept);
  } catch (e) {
    failure = e;
  }
  await browser.close();
  if (failure) { console.error('FAILED:', failure.message, errors.join('; ')); process.exit(1); }
  console.log('ok');
  process.exit(0);
})();
