# Developing Ping Swing

How to play is in the [README](../README.md). This is how it works, and how to change, build and release it.

## How it works

- The **phone app** reads its motion sensors, runs a small web server, and streams the motion
  over Wi‑Fi. Nothing is installed on the TV.
- A **second phone** with the app can join in by the QR code on the TV, and play against the first:
  see [Two players](../README.md#two-players).
- The **games** are not in the app: it downloads them from the web site and keeps them, so the internet is
  needed the first time only. Each time it is opened it looks for newer ones.
- That is **Standalone**, one of the two modes the app opens with. The other is **Join room**: it goes into
  a room of the web site by its QR code, and then serves nothing: see
  [On the web](#the-web-site).
- The **TV or PC** opens the address shown on the phone in its browser. That page shows the
  games to pick from, draws the one that is on and runs all of its logic (physics, rules, the bot).

```
phone (app)  ── http://<phone>:8080 ──▶  TV / PC browser (game page)
   sensors   ── WebSocket /ws: motion, buttons ──▶
             ◀── the games there are, the score, "the paddle hit the ball" (the phone buzzes)

second phone (app)  ── WebSocket /ws/<code>: the same, passed on by the first ──▶  phone (app)
```

## How the paddle follows the phone

A phone knows exactly how it is turned but only roughly where it is. Quick movement (a push
towards the net, a swing) comes from the accelerometer and is shown as it happens, then let go of
within about a second; where the paddle rests depends a little on which way the top of the phone
points. To make up for that, the bot plays the ball towards where you hold the paddle (a lot on
Easy, little on Hard), and the ball is hit when it comes near the paddle however the paddle is
turned.

Calibrating makes up for it another way. An arm that reaches somewhere also turns the hand, so at
each calibration position the game notes how the phone is turned there, and how far the hand
travelled to get there. Afterwards a phone turned as in your left reach puts the paddle at the
left edge of the table and keeps it there for as long as you hold the reach, and a quick move of
the hand carries the paddle in proportion to your own range. It all starts from the phone lying
flat and pointing at the screen, because every reach is told from that by how the phone has turned
since: started from a phone held upright, forward and up have nowhere left to turn to. A reach
during which the phone does not turn at all can only be followed for a moment, as before.

**Settings** on the phone has a slider for every number behind this (how far the paddle moves, how
long a move is held, the size of the hit zone, the swing speed for full power, how much the ball
comes to you, and so on). Changes apply on the TV as the slider moves and are remembered. The same
values can be set from the address, e.g. `?tune=translation:2,feed:0`; the names are in
`web/tuning.json`.

## Two players on one page

In all but table tennis both start out with the same traffic, presents and penalties, and the higher score
wins. Splash Run is for one: whoever picks it plays. When a player comes in while a round is on, the
TV says so, and **New game** on either phone starts one for both; when one has gone or locked their phone,
the other taps it to play on alone.
(With the app a phone may be locked: it goes on. **Change mode** is the way out.)

In table tennis each sees the table from their own end, on half of the screen. A ball goes the way it
is aimed, but is drawn towards where the other player holds the paddle: a lot on Easy, little on
Hard, by the same measure as the bot's. How hard it is hit, and whether it goes long or into the net, is
left as it was. Each player has their own calibration and their own Settings.

The second phone needs the app: a browser gives a phone's motion only to a page with `https://`, which one
served by a phone is not. For phones without the app there is the web site.

## The web site

`online/` puts the same games on a web site, in rooms that phones join with a code, with the app or with
nothing but a browser: see [Without the app](../README.md#without-the-app).

The app is still the better controller, in a room too: it goes on with the phone's screen off, reads the
sensors about 100 times a second (a browser gives about 60), has the volume keys and always buzzes (an
iPhone's browser cannot). In its other mode, **Standalone**, it serves the page itself, over Wi-Fi.

The phone and the screen do not have to be on the same Wi-Fi. A browser's motion goes straight from one to
the other where their networks let it (WebRTC), and through the server where they do not. The app's always
goes through the server, which takes a little longer; and at 100 messages a second one phone uses up the
day's share of Cloudflare's free plan in about five and a half hours.

### Deploying it

It runs on Cloudflare Workers; the free plan is enough to begin with. Phones give their motion only to a page with
`https://`, which it has there.

```bash
cd online && npm install
```

```bash
npx wrangler login
```

```bash
npm run deploy
```

The last one prints the address. `npm run dev` runs it on this machine instead, for a look at the screen's
side (`http://localhost:8787`).

`online/build.mjs` copies the page out of `web/` and adds `online/public/` to it. `online/src/worker.js`
holds the rooms.

What search engines and links to the site show is in `online/head.html`, which the build puts into both pages
together with a list of the games. The address of the site is in there, in `online/public/robots.txt` and in
`online/public/sitemap.xml`: change it in all three if the site moves. The icon is `web/icon.svg`. After a change to
it, `NODE_PATH=<dir containing playwright> node online/images.mjs` makes the site's other icons and the picture shown
with a link (`online/public/og.jpg`) anew.

The page as it is in `web/` is also put into one file, `app.json`, which is where the app gets it
(`PageStore.kt`). So a change to a game takes one deploy, and no new app: a TV on Standalone has it when the page
is loaded the next time, or as soon as it shows the menu. The app needs a new version only for what the phone
itself does. If the page comes to need that, raise `NEEDS` in `online/build.mjs` and `GamePage.LEVEL`
together: older apps then stay with the page they have.

## Adding a game

A game is one file in `web/js/games/` that calls `PS.registerGame`, plus a
`<script>` line for it in `index.html`; the phone needs nothing new. (A big one may keep parts of
itself in files named after it, loaded before it: Splash Run has `splash-run-body.js`, what the
player's body does, and `splash-run-art.js`, the drawing.) `js/games.js` says what a
game has to provide. An arcade game is a `play(env)` that returns one round: a score, an
`update(dt, input)` and a `draw(g, now)` in a field of 1600 × 900 units. Counting in, pausing,
levels, the best score, the HUD, the phone's buttons and the mouse and keyboard all come with
the host.

`duo: 'split'` makes a game one for two players as well, with nothing more to do: each gets a round of
their own, on half of the screen. `duo: 'turns'` has them play one after the other, and needs the round to
have a `turns()`. `duo: 'versus'` is for a game with a `create(ctx)` of its own that lets the two
play each other, as `tennis.js` does.

A game played by moving the phone about (`splash-run.js`, `bowling.js`) also has a `motion(sample)`, which
gets every motion sample, and `grip: true`, which has the phone
ignore the touches of a hand that is swinging it.
`tests/web/hand.js` is a made-up hand to test one with, and
`node tests/tools/record-motion.js 60 motion.json <phone>:8080` records a real one.

## Trying it without a phone

`node tests/e2e/serve-web.js` serves the page on this machine. Every game can be played with the mouse and the
keyboard: Escape leads back to the cards. In table tennis the mouse moves the paddle, Space pushes it forward
through the ball and the arrow keys angle its face.

What can be added to the address:

| | |
| --- | --- |
| `#tennis` | opens that game |
| `?auto#tennis` | plays a demo of it (most pictures in `README.md` are of these) |
| `?level=hard` | the level every game starts at |
| `?tune=translation:2,feed:0` | sets values of `web/tuning.json`, those of **Settings** on the phone |

## Building

Needs the Android SDK (platform 36) and JDK 17 or newer.

```bash
./gradlew :app:assembleDebug
```

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

### Release

[`.github/workflows/release.yml`](../.github/workflows/release.yml) builds, signs and releases the app on GitHub
each time something that goes into it changes on `main`: `app/` (but for its tests) and the Gradle files. A change to
the games, the web site, the tests or the documents releases nothing: the games reach the app by a
[deploy](#deploying-it). It can also be started by hand: Actions, *Release APK*, *Run workflow*.

The version is `versionName` in `app/build.gradle.kts` and the number of the run, `3.0.7` say; the version code goes up by
one with each run as well. So there is nothing to raise before a release, but `versionName` when it is a bigger one.

#### The key

A release is signed with a key of its own, which stays out of the project. Make it once, choosing a
password (at least six characters), then put the same password in the Keychain; both commands ask for it:

```bash
keytool -genkeypair -keystore ~/.android/ping-swing-release.jks -alias ping-swing -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Ping Swing"
```

```bash
security add-generic-password -U -a ping-swing -s ping-swing-release -w
```

Keep a copy of the keystore and its password somewhere safe: an update has to be signed with the same key.

GitHub needs both as secrets of the repository. Without them the workflow stops before it builds anything:

```bash
base64 -i ~/.android/ping-swing-release.jks | gh secret set PING_SWING_KEYSTORE_BASE64 -R alfrededison/wee-tennis
```

```bash
security find-generic-password -s ping-swing-release -w | gh secret set PING_SWING_KEYSTORE_PASSWORD -R alfrededison/wee-tennis
```

#### By hand

`./gradlew :app:assembleRelease` gives `dist/ping-swing-<version>.apk`. On another system than macOS, set
`PING_SWING_KEYSTORE` (the path of the keystore) and `PING_SWING_KEYSTORE_PASSWORD` instead of using the Keychain.

A phone that has a release from GitHub refuses one made by hand, whose version code is lower. Give it a higher number
than the last run's: `PING_SWING_BUILD=8 ./gradlew :app:assembleRelease`.

## Tests

Game logic. Table tennis (physics, rules, recenter maths, phone motion to paddle, calibration,
the range test, the paddle meeting the ball, whole simulated matches), the library (the pointer,
the menu, the arcade host) and every arcade game played for minutes on end at each level:

```bash
node --test tests/web/*.test.js
```

The phone's web server, a second phone that comes in to it, and the link to a room:

```bash
./gradlew :app:testDebugUnitTest
```

`tests/e2e/keyboard-play.js` plays table tennis in Chrome; `tests/e2e/calibrate.js` and
`tests/e2e/range-test.js` take it through a calibration and a range test with a made-up phone;
`tests/e2e/library.js` picks games from the menu with a made-up phone and with the keyboard;
`tests/e2e/play-game.js <game>` plays an arcade game with the mouse;
`tests/e2e/move-game.js bowling <output.webm>` plays Bowling by the motion of a made-up phone alone;
`tests/e2e/two-apps.js` plays with two made-up phones on the page as the app serves it;
`tests/e2e/room.js` plays with two phones over the web's own server, run on this machine;
`tests/e2e/phone-link.js` drives the app on an emulator and the page together. All of them need
Playwright on `NODE_PATH`.

## Layout

| Path | What |
| --- | --- |
| `app/src/main/java/dev/pingswing/app/` | The phone app: sensors, web server, the service that keeps them running, controller and settings screen |
| `web/` | The page the TV loads, from the web site or from the app |
| `app/src/main/java/dev/pingswing/app/PageStore.kt` | Gets that page from the web site for the app, and keeps it |
| `app/src/main/java/dev/pingswing/app/RoomLink.kt` | The app's place in a room, of the web site or of another phone's `GameServer.kt`, in place of its own server |
| `web/js/shell.js` | The link to the phone, who is playing and with what, the game that is on |
| `web/js/invite.js` | The QR code for a phone that could still join (drawn by `qrcode.js`, Kazuhiko Arase's, MIT licence) |
| `online/` | The web site: rooms (`src/worker.js`), the screen's end of one (`public/js/room.js`), the controller for a phone's browser (`public/pad.html`) |
| `web/js/games.js` | What a game is, where the phone points, the host of the arcade games |
| `web/js/menu.js` | The cards to pick a game from |
| `web/js/games/` | The games, one file each; `tennis.js` is table tennis's match, HUD, calibrating and range test |
| `web/js/physics.js` | Table tennis: ball flight, bounces, shot solvers, level settings |
| `web/js/game.js` | Table tennis: rules, serving, the bot, the paddle meeting the ball |
| `web/js/controller.js` | Phone motion to where the paddle is and how it is turned |
| `web/js/calibrate.js` | Calibration: taking the player's reach, and the paddle's place for a phone turned like it |
| `web/js/rangetest.js` | Range test: spots to take the paddle to, and which of them it got to |
| `web/js/render.js` | Table tennis: drawing |
| `.github/workflows/release.yml` | Releases the app when it changes |
