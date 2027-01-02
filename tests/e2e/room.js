// Plays Ping Swing the way it is on the web: a screen that opens a room and phones that come into it by
// its code from their browsers, with the real server between them (wrangler dev on this machine).
//   (cd online && npm install && npm run build)
//   NODE_PATH=<dir containing playwright> node tests/e2e/room.js [<directory for screenshots>]
// Passes when a wrong code is told of; a phone came in, pointed and opened a game; its motion took the
// direct way, and with that way barred, the way through the room; a second phone made it a game for two,
// each playing their own half; a third was turned away; the one who was left could play on alone, be the
// other gone or only locked; in Bowling the buttons were those of the player whose turn it is; in Table
// Tennis the two played each other; a phone that was reloaded, and a screen that was, had their places
// back; a phone that had gone without a word did not keep its place; a phone alone can play by touch,
// its two buttons pressing nothing in the game behind them; and a search engine that looks at the site as a
// phone is not led to the controller.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium, devices } = require('playwright');

const ONLINE = path.join(__dirname, '../../online');
const PORT = 8790 + process.pid % 200;
const BASE = `http://localhost:${PORT}/`;
const shots = process.argv[2] ? path.resolve(process.argv[2]) : null;

function serve() {
  const server = spawn(process.execPath, [path.join(ONLINE, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--port', String(PORT)],
    { cwd: ONLINE, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  return new Promise((resolve, reject) => {
    let said = '';
    const hear = (chunk) => { said += chunk; if (said.includes('Ready on')) resolve(server); };
    server.stdout.on('data', hear);
    server.stderr.on('data', hear);
    server.on('exit', () => reject(new Error('the server did not start:\n' + said)));
  });
}

// A hand for a phone's page: it gives what a phone's sensors would, for a phone that is held flat with its
// top edge turned `yaw` to the right of, and `pitch` above, the screen (radians). The screen is
// somewhere in the world, not where the phone's own zero is.
function hand() {
  window.__pose = { yaw: 0, pitch: 0 };
  if (!window.DeviceMotionEvent) return;       // the empty page before the first one
  setInterval(() => {
    const deg = 180 / Math.PI, p = window.__pose, up = 9.81;
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: (490 - p.yaw * deg) % 360, beta: p.pitch * deg, gamma: 0 }));
    window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
      acceleration: { x: 0, y: 0, z: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, interval: 16,
      accelerationIncludingGravity: { x: 0, y: up * Math.sin(p.pitch), z: up * Math.cos(p.pitch) },
    }));
  }, 16);
}

(async () => {
  const server = await serve();
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page, name) => page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  const until = async (what, check) => {
    for (let i = 0; i < 160; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('timed out waiting for ' + what);
  };
  const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };

  const newPhone = async (name, { bare = false } = {}) => {
    const context = await browser.newContext({ ...devices['Pixel 7'], permissions: ['accelerometer', 'gyroscope'] });
    await context.addInitScript(hand);
    if (bare) await context.addInitScript(() => { delete window.RTCPeerConnection; });
    const page = await context.newPage();
    watch(page, name);
    page.join = async (code) => {
      await page.goto(`${BASE}pad#${code}`);
      await page.click('#join button');
    };
    page.pose = (yaw, pitch) => page.evaluate((p) => { window.__pose = p; }, { yaw, pitch });
    page.press = async (button) => { await page.tap(button); await page.waitForTimeout(120); };
    return page;
  };

  let failure = null;
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const screen = await context.newPage();
    watch(screen, 'screen');
    await screen.goto(BASE);
    const codeOf = async () => (await screen.textContent('#room-code')).replace(/\D/g, '');
    await until('a room', async () => /^Room/.test(await screen.textContent('#link')));
    const code = await codeOf();
    const here = (n) => screen.evaluate((i) => window.pingSwing.players[i].here && window.pingSwing.players[i].connected(), n - 1);
    const current = () => screen.evaluate(() => window.pingSwing.current());
    const at = (n) => screen.evaluate((i) => { const p = window.pingSwing.players[i].input; return [p.x, p.y]; }, n - 1);

    // A room of its own with a phone that never says a word after it came in: see the end.
    const ghost = await context.newPage();
    await ghost.goto(BASE + 'pad.html');
    const ghostCode = String(Number(code) + 1).padStart(6, '0').slice(-6), ghostCame = Date.now();
    const comeIn = (id, role) => ghost.evaluate(([to, me, as]) => new Promise((resolve) => {
      const ws = new WebSocket(`ws://${location.host}/ws/${to}?role=${as}&id=${me.repeat(16)}`), said = [];
      (window.kept = window.kept || []).push(ws);
      ws.onmessage = (e) => said.push(e.data);
      ws.onopen = () => setTimeout(() => resolve(said.join()), 300);
    }), [ghostCode, id, role]);
    await comeIn('s', 'screen');
    await comeIn('a', 'pad');

    // The page in one piece, for the app: as it is in the source, without what the site adds.
    const app = await (await fetch(new URL('/app.json', screen.url()))).json(), web = path.join(__dirname, '../../web');
    const inWeb = fs.readdirSync(web, { recursive: true }).filter((f) => fs.statSync(path.join(web, f)).isFile() && !path.basename(f).startsWith('.'));
    if (inWeb.sort().join() !== Object.keys(app.files).sort().join()) throw new Error('app.json has other files than the page: ' + Object.keys(app.files));
    for (const f of inWeb) if (app.files[f] !== fs.readFileSync(path.join(web, f), 'utf8')) throw new Error('app.json has another ' + f);

    // ---- one phone ----
    const one = await newPhone('phone 1');
    await one.join(code === '000000' ? '000001' : '000000');
    await until('the wrong code to be told of', async () => /no room/.test(await one.textContent('#complaint')));
    await one.join(code);
    await until('the first phone', () => here(1));
    await shot(screen, 'menu-one');
    await one.press('#recenter');
    await one.pose(0.25, 0.16);
    await until('the pointer', async () => { const [x, y] = await at(1); return Math.abs(x - 0.5) < 0.03 && Math.abs(y - 0.5) < 0.03; });
    await until('the direct way', () => one.evaluate(() => window.pingPad.direct()));
    await one.pose(-0.25, 0);
    await until('the pointer by the direct way', async () => Math.abs((await at(1))[0] + 0.5) < 0.03);
    const point = async (phone, game) => {
      const turn = await screen.evaluate((id) => {
        const b = PS.menuLayout(PS.GAME_LIST.length)[PS.GAME_LIST.findIndex((g) => g.id === id)];
        return [((b.x + b.w / 2) / PS.FIELD.W * 2 - 1) * 0.5, (1 - (b.y + b.h / 2) / PS.FIELD.H * 2) * 0.32];
      }, game);
      await phone.pose(...turn);
      await phone.waitForTimeout(400);
      await phone.press('#action');
      await until(game + ' to open', async () => await current() === game);
    };
    await point(one, 'balloon-pop');
    if (await screen.evaluate(() => window.pingSwing.active().duo)) throw new Error('one phone made a game for two');
    await shot(one, 'phone-game');
    const inCorner = () => screen.evaluate(() => { const b = document.getElementById('room').getBoundingClientRect(); return b.width > 0 && b.left > innerWidth / 2; });
    await until('the QR code in the corner of the game', inCorner);
    await shot(screen, 'game-one');

    // ---- two, the second without the direct way ----
    const two = await newPhone('phone 2', { bare: true });
    await two.join(code);
    await until('the second phone', () => here(2));
    await until('the QR code to go from a full room', async () => !await inCorner() && await screen.isVisible('#link'));
    if (await two.textContent('#who') !== 'PLAYER 2') throw new Error('the second phone is not player 2');
    await two.press('#recenter');
    if (await two.evaluate(() => window.pingPad.direct())) throw new Error('there was to be no direct way');
    const three = await newPhone('phone 3');
    await three.join(code);
    await until('the third phone to be turned away', async () => /Two players/.test(await three.textContent('#complaint')));
    await three.context().close();

    // The round of the first goes on, and both are told how to play together.
    await until('the screen to say that the second player is here', async () => /Player 2 is here/.test(await screen.textContent('#banner-title')) && await screen.isVisible('#banner'));
    await until('the second phone to say how to come in', async () => /Tap New game to play together/.test(await two.textContent('#hint')));
    if (await screen.evaluate(() => window.pingSwing.active().duo)) throw new Error('the round of the first player was taken away');
    await shot(screen, 'come-in');

    // The second player asks for a new round: it is for both.
    await two.press('#restart');
    await until('a round for two', () => screen.evaluate(() => !!window.pingSwing.active().duo));
    await one.pose(-0.3, 0.1);
    await two.pose(0.3, -0.1);
    await until('both to point', async () => (await at(1))[0] < -0.5 && (await at(2))[0] > 0.5);
    await until('the count in to end', () => screen.evaluate(() => window.pingSwing.active().countdown <= 0));
    const darts = () => screen.evaluate(() => window.pingSwing.active().rounds.map((r) => r.look().popped + r.look().wasted + r.look().blunders));
    const before = await darts();
    await two.press('#action');
    await until('the dart of the second player', async () => (await darts())[1] === before[1] + 1);
    if ((await darts())[0] !== before[0]) throw new Error('the first player threw it too');
    await screen.waitForTimeout(3000);
    await shot(screen, 'split');
    await shot(two, 'phone-two');

    // One of them goes; the other plays on alone.
    await two.press('#leave');
    await until('the banner', async () => /Player 2 has gone/.test(await screen.textContent('#banner-title')));
    await one.press('#restart');
    await until('a round for one', () => screen.evaluate(() => !window.pingSwing.active().duo));

    await two.click('#join button');
    await until('the second phone again', () => here(2));
    await one.press('#restart');
    await until('a round for two again', () => screen.evaluate(() => !!window.pingSwing.active().duo));
    // A phone that is locked is out of it, though its page is still there; and back when it is woken.
    const look = (phone, state) => phone.evaluate((to) => {
      Object.defineProperty(document, 'visibilityState', { value: to, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    await look(two, 'hidden');
    await until('the banner for a locked phone', async () => /Player 2 has gone/.test(await screen.textContent('#banner-title')));
    await one.press('#restart');
    await until('a round for one again', () => screen.evaluate(() => !window.pingSwing.active().duo));
    await look(two, 'visible');
    await until('the locked phone back', async () => await here(2) && await two.textContent('#who') === 'PLAYER 2');

    // ---- taking turns, and coming back ----
    await one.press('#games');
    await one.click('#list-items button:has-text("Bowling")');
    await until('bowling', async () => await current() === 'bowling' && await screen.evaluate(() => !!window.pingSwing.active().duo));
    await until('the buttons to be for player 1', async () => await one.isVisible('#sides') && !(await two.isVisible('#sides')));
    if (!/next/.test(await two.textContent('#hint'))) throw new Error('player 2 is not told to wait: ' + await two.textContent('#hint'));
    await screen.waitForTimeout(500);
    await shot(screen, 'turns');
    await one.reload();
    await until('the first phone to have gone', async () => !(await here(1)));
    await one.click('#join button');
    await until('the first phone back in its place', async () => await here(1) && await one.textContent('#who') === 'PLAYER 1');

    // The two play each other. The hands are the game's own idea of a player's.
    await two.press('#games');
    await two.click('#list-items button:has-text("Table Tennis")');
    await until('tennis for two', async () => await current() === 'tennis' && await screen.evaluate(() => !!window.pingSwing.game.rival));
    if (await one.textContent('#recenter') && await screen.evaluate(() => !window.pingSwing.players[0].ready())) await one.press('#recenter');
    await until('the match', () => screen.evaluate(() => window.pingSwing.game.phase === 'serve'));
    await until('both paddles to be held', () => screen.evaluate(() => window.pingSwing.game.hands.every((h) => h.held)));
    await two.press('#calibrate');
    await until('the calibration of the second player', async () => /Player 2 . Calibrate/.test(await screen.textContent('#banner-title')));
    if (await one.textContent('#calibrate') === 'Stop calibrating') throw new Error('the first player was told of the calibration of the second');
    await two.press('#calibrate');
    await screen.evaluate(() => {
      const players = window.pingSwing.players, sides = ['player', 'ai'];
      players.forEach((player, i) => {
        const auto = new PS.AutoPlayer();
        player.controller.control = () => auto.control(window.pingSwing.game.seenBy(sides[i]));
      });
    });
    const hits = { player: 0, ai: 0 };
    await until('a rally between the two', async () => {
      const r = await screen.evaluate(() => { const g = window.pingSwing.game; return g.phase === 'rally' ? g.rally.lastHitter : ''; });
      if (r) hits[r]++;
      return hits.player > 3 && hits.ai > 3;
    });
    await shot(screen, 'versus');
    await shot(two, 'phone-versus');
    // The first stops playing, and so loses the point.
    await screen.evaluate(() => { window.pingSwing.players[0].controller.control = () => ({ pos: [1.3, 0.8, 2.6], q: [0, 0, 0, 1], spin: 0 }); });
    await until('a point', () => screen.evaluate(() => { const s = window.pingSwing.game.score; return s.player + s.ai > 0; }));
    const [mine, theirs] = await Promise.all([one, two].map((p) => p.textContent('#score')));
    const flip = (t) => t.replace(/^YOU (\d+) : (\d+) PLAYER \d$/, '$2 $1');
    if (!/ PLAYER 2$/.test(mine) || !/ PLAYER 1$/.test(theirs) || flip(mine) !== flip(theirs).split(' ').reverse().join(' ')) throw new Error(`the scores do not go together: ${mine} / ${theirs}`);
    await screen.waitForTimeout(300);
    await shot(screen, 'versus-point');

    // A game for one is the player's who chose it.
    await two.press('#games');
    await two.click('#list-items button:has-text("Splash Run")');
    await until('a game for one', async () => await current() === 'splash-run');
    await until('the first to be told', async () => /Player 2 is playing/.test(await one.textContent('#hint')));
    await one.evaluate(() => document.getElementById('games').click());
    await one.click('#list-items button:has-text("Show all")');
    await until('the menu', async () => await current() === null);
    await screen.waitForTimeout(300);
    await shot(screen, 'menu-two');

    // The screen is reloaded: the same room, and the phones find it by themselves.
    await screen.reload();
    await until('both phones after a reload', async () => await here(1) && await here(2));
    if (await codeOf() !== code) throw new Error('the code changed over a reload');

    // ---- a phone alone ----
    const alone = await (await browser.newContext({ ...devices['iPhone 13 landscape'], defaultBrowserType: undefined })).newPage();
    watch(alone, 'phone alone');
    await alone.goto(BASE);
    await until('a phone to be led to the controller', async () => /\/pad$/.test(alone.url()));
    await alone.click('a[href*=solo]');
    const engine = await (await browser.newContext({ ...devices['Pixel 7'], userAgent: devices['Pixel 7'].userAgent + ' (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' })).newPage();
    await engine.goto(BASE);
    await until('a search engine to be shown the games', () => engine.evaluate(() => !!window.pingSwing && /Table Tennis/.test(document.getElementById('scene').textContent)));
    await engine.context().close();
    await until('the page on the phone', () => alone.evaluate(() => !!window.pingSwing));
    const card = await alone.evaluate(() => {
      const b = PS.menuLayout(PS.GAME_LIST.length)[1], v = window.pingSwing.view;
      return { x: ((b.x + b.w / 2) * v.scale + v.ox) / v.css, y: ((b.y + b.h / 2) * v.scale + v.oy) / v.css };
    });
    await alone.touchscreen.tap(card.x, card.y);
    await until('a game by touch', () => alone.evaluate(() => window.pingSwing.current() !== null && window.pingSwing.mode() === 'keys'));
    await alone.waitForTimeout(500);
    await shot(alone, 'alone');
    await alone.evaluate(() => window.pingSwing.show('tennis'));
    await until('the match', () => alone.evaluate(() => window.pingSwing.game.phase === 'serve'));
    await alone.waitForTimeout(1200);
    await alone.tap('#touch-pause');
    await alone.waitForTimeout(200);
    if (!await alone.evaluate(() => window.pingSwing.game.paused && window.pingSwing.keys.strokeAt === -Infinity)) throw new Error('the Pause button swung the paddle');
    await alone.tap('#touch-games');
    await until('the way back', () => alone.evaluate(() => window.pingSwing.current() === null));

    // The one who said nothing for so long has lost the first place to the next who came.
    await ghost.waitForTimeout(Math.max(0, 21000 - (Date.now() - ghostCame)));
    const place = await comeIn('b', 'pad');
    if (!/"welcome","slot":1/.test(place)) throw new Error('a phone that has gone kept its place: ' + place);

    if (errors.length) throw new Error('page errors: ' + errors.join('; '));
  } catch (e) {
    failure = e;
  }
  await browser.close();
  server.removeAllListeners('exit');
  server.kill('SIGINT');
  if (failure) { console.error('FAILED:', failure.message, errors.join('; ')); process.exit(1); }
  console.log('ok');
  process.exit(0);
})();
