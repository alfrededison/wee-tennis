# Ping Swing

Games you play by swinging and pointing your phone. They are shown on a TV or PC monitor; the
Android phone is the paddle, the pointer and the button.

| Game | How it is played |
| --- | --- |
| Table Tennis | Swing the phone like a paddle and beat the bot, or each other, to 11 |
| Bowling | Swing your arm as if rolling a ball down the lane: ten frames, strikes and spares |
| Splash Run | Jog on the spot to run, stand still to stop at fire, spikes and falling rocks, jump the gaps; at each stage's boss lean to dodge and shake to shoot. Endless |
| Fruit Slash | Sweep the pointer fast through tossed fruit; never cut the spiked firecrackers |
| Balloon Pop | Aim the crosshair, pop rising balloons with darts, spare birds and spiky ones |
| Gift Catch | Slide the sack under falling presents; let the coal drop past |
| Saucer Attack | Point to fly the ship, which fires by itself, and shoot down swooping saucers |
| Road Racer | Twist the phone to steer through traffic; hold Boost to burn nitro |
| Sky Glider | Tip the phone up and down to fly through rings and dodge storms |
| Goalie | Point the gloves at each penalty to save it; let wide ones go |

## How it works

- The **phone app** reads its motion sensors, runs a small web server, and streams the motion
  over Wi‑Fi. Nothing is installed on the TV.
- A **second phone** with the app can join in by the QR code on the TV, and play against the first:
  see [Two players](#two-players).
- The **games** are not in the app: it downloads them from the web site and keeps them, so the internet is
  needed the first time only. Each time it is opened it looks for newer ones.
- That is **Standalone**, one of the two modes the app opens with. The other is **Join room**: it goes into
  a room of the web site by its QR code, and then serves nothing: see
  [On the web](#on-the-web-no-app-a-room-code).
- The **TV or PC** opens the address shown on the phone in its browser. That page shows the
  games to pick from, draws the one that is on and runs all of its logic (physics, rules, the bot).

```
phone (app)  ── http://<phone>:8080 ──▶  TV / PC browser (game page)
   sensors   ── WebSocket /ws: motion, buttons ──▶
             ◀── the games there are, the score, "the paddle hit the ball" (the phone buzzes)

second phone (app)  ── WebSocket /ws/<code>: the same, passed on by the first ──▶  phone (app)
```

## Playing

1. Put the phone and the TV/PC on the same Wi‑Fi (or join the PC to the phone's hotspot).
2. Open Ping Swing on the phone, pick **Standalone**, and type the address it shows into the TV's or PC's browser.
   If that page says "Sound is off", press OK on the TV remote (or any key) once: a browser plays
   no sound until something has been pressed on the page itself.
3. Hold the phone flat like a remote, point its top edge at the screen and tap **Recenter**
   (or press Volume up). Do it again whenever the pointer or the paddle on screen drifts off.
4. Pick a game: point the phone at its card on the TV and tap **PLAY**, or tap **Games** on the
   phone and choose from the list. **Games** is also the way to another game, or back to the cards.

Volume down pauses. The phone also has Pause, Level (Easy / Normal / Hard) and New game buttons.

No phone handy? Click a game, or choose one with the arrow keys and Enter: every game can be
played with the mouse and the keyboard, and Escape leads back to the cards. A game can also be
opened by its address, e.g. `http://<phone>:8080/#tennis`.

### The arcade games

All but table tennis, Bowling and Splash Run are played with the phone held flat like a remote,
pointing at the screen.
Turning it left, right, up and down moves a pointer (or a basket, a car, a ship) across the
screen; some games also take a twist of the phone, like a steering wheel. Where a game has a use
for a button, a big one appears on the phone under Recenter, named for what it does there. A
round counts in from three while the TV says how the game is played, and the best score of each
game at each level is kept by the TV's browser. **Settings** has a Pointer reach slider for how
far a turn of the phone carries the pointer.

### The games that make you move

Bowling and Splash Run are played with the arms and the whole body, not by pointing. Make some room,
hold the phone firmly from start to end, and stand facing the screen.

1. Point the phone at the screen and tap **Recenter**, as for the other games, then open the game.
2. While it counts in, take the phone up the way the TV says and try a few moves: they are shown,
   but not counted yet.
3. The buttons on the phone are the same as in the other games. A touch that comes while the phone
   is being swung or shaken is taken for the hand around it, and presses nothing.
   Volume up does not recenter while a round is on, for the same reason: use the button.

- **Bowling**: let the arm hang, swing it back, then forward past your leg. The ball leaves by itself
  at the front of the swing: **do not let go of the phone**. A harder swing rolls faster, the ball
  goes the way you swing, and a twist of the wrist curves it. To aim, hold the arm back for a moment
  and turn it: the line on the lane follows, and the ball will go where it points. The two big buttons ◀ ▶ on the
  phone take the ball to where you want to start from: then bowl straight on, or right across the
  lane.
- **Splash Run**: an endless run from a wall of fire. Hold the phone as you like and jog on the
  spot: she runs while you jog and stops when you stand still. Jets of fire and spears from the
  floor come and go, and rocks fall where the road is marked: stop in front of them, and run on
  when the TV says GO. Gaps and low beams are jumped: really jump. Do not stand about, the fire
  behind catches up. At the end of each stage a boss waits: stand, lean to a side (or tilt the
  phone like a wheel) to step out of the way of its fire, and shake the phone to squirt it, straight
  ahead: there is no aiming. Beat it and the next stage begins, a little faster. A panel on the TV
  shows what the game makes of your moves.

If moves are missed, or seen when you made none, **Settings** has a slider for each game: Bowling:
swing, and Splash Run: jog, lean and shake.

### Table tennis

1. Tap **Calibrate** and follow the five steps on the TV: hold the phone flat with its top edge
   pointing at the screen, as for Recenter (you get three seconds to take that up), then reach
   forward, up, left and right as far as you would in play, holding still at each until the
   phone buzzes. From then on those reaches of
   yours span the table. Once is enough: the phone remembers it (tap **Calibrated ✓** to redo or
   remove it). To see that the paddle goes where you mean it to, tap **Test range**: the TV shows
   eight spots, one after another, to take the paddle into and hold it at, and says at the end
   which ones it did not get to, how long holding it there took, and how soon it was near enough
   to have met a ball there.
2. Hold the phone like a paddle: the screen is the face of the blade and the top edge its tip.
   The paddle on the TV moves and turns the way the phone does.
   - Point the phone to the right and the paddle goes out to the right; raise the tip and it
     goes up; move your hand and it moves with it.
   - The ball is hit only when the paddle actually passes through it, as hard as the paddle was
     moving. It goes the way the face that met it was looking: tilted up sends it long, tilted
     down into the net, edge-on sends it sideways.
   - To serve, flick the phone to toss the ball, then hit it as it comes down, like any other
     ball. It bounces on your own half first and goes as fast as you swung. Miss it and you
     simply toss again.
   - Games are to 11, two serves each.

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

The paddle keeps working with the phone's screen off (a notification shows while it runs, with a
Stop button). Leaving the app with the screen on stops it. For this the app asks, when opened, to be
left out of battery optimisation: say yes, or a Samsung phone freezes it two minutes after
the screen goes off.

With the mouse and the keyboard, the mouse moves the paddle, Space pushes it forward through the
ball and the arrow keys angle its face.

Add `?auto` to the address to watch a demo of a game, e.g. `http://<phone>:8080/?auto#tennis`.

## Two players

The first player's app serves the page as ever. While the menu is on the TV, a QR code is in its corner:

1. On the second phone, on the same Wi-Fi, open Ping Swing, pick **Join room** and scan that code. (Scanned
   with the phone's own camera, it leads to a page with a button that opens the app.)
2. Aim it with **Recenter** too, and pick a game. Those marked **2P** are for both:

| | |
| --- | --- |
| Side by side, at the same time | Gift Catch, Road Racer, Saucer Attack, Balloon Pop, Fruit Slash, Sky Glider, Goalie |
| A frame each, in turns | Bowling |
| Against each other | Table Tennis |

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

## On the web: no app, a room code

`online/` puts the same games on a web site, for one player or two, and for phones on which nothing is
installed (an iPhone too):

1. Open the site on the TV or PC. It shows a six-digit room code and a QR code.
2. On the phone scan the QR code, or open `<site>/pad` and type the code. Tap **JOIN** and allow the
   motion sensors. The phone is now the controller, with the buttons of the app.
   With the app, pick **Join room** and scan the same QR code, or **Type the code instead** (or tap *Join
   with it* on that page).
3. A second phone comes in with the same code, and the games are for both as [above](#two-players).

With no TV or PC at hand, the site can also be played on the phone itself, by touch.

The app is still the better controller, in a room too: it goes on with the phone's screen off, reads the
sensors about 100 times a second (a browser gives about 60), has the volume keys and always buzzes (an
iPhone's browser cannot). In its other mode, **Standalone**, it serves the page itself, over Wi-Fi.
**Change mode**, or Back, leads to the choice between the two.

The phone and the screen do not have to be on the same Wi-Fi. A browser's motion goes straight from one to
the other where their networks let it (WebRTC), and through the server where they do not. The app's always
goes through the server, which takes a little longer; and at 100 messages a second one phone uses up the
day's share of Cloudflare's free plan in about five and a half hours.

### Putting it on the web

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

## Building

Needs the Android SDK (platform 36) and JDK 17 or newer.

```bash
./gradlew :app:assembleDebug
```

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

### Release

A release is signed with a key of its own, which stays out of the project. Make it once, choosing a
password (at least six characters), then put the same password in the Keychain; both commands ask for it:

```bash
keytool -genkeypair -keystore ~/.android/ping-swing-release.jks -alias ping-swing -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Ping Swing"
security add-generic-password -U -a ping-swing -s ping-swing-release -w
```

Then `./gradlew :app:assembleRelease` gives `dist/ping-swing-<version>.apk`. Keep a
copy of the keystore and its password somewhere safe: an update has to be signed with the same key.
On another system, set `PING_SWING_KEYSTORE` and `PING_SWING_KEYSTORE_PASSWORD` instead.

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
