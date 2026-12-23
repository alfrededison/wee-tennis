# Ping Swing

Table tennis you play by swinging your phone. The game is shown on a TV or PC monitor; the
Android phone is the paddle.

## How it works

- The **phone app** reads its motion sensors, runs a small web server, and streams the motion
  over Wi‑Fi. Nothing is installed on the TV.
- The **TV or PC** opens the address shown on the phone in its browser. That page draws the game
  and runs all of its logic (physics, rules, the bot).

```
phone (app)  ── http://<phone>:8080 ──▶  TV / PC browser (game page)
   sensors   ── WebSocket /ws: motion, buttons ──▶
             ◀── score, "the paddle hit the ball" (the phone buzzes)
```

## Playing

1. Put the phone and the TV/PC on the same Wi‑Fi (or join the PC to the phone's hotspot).
2. Open Ping Swing on the phone, and type the address it shows into the TV's or PC's browser.
3. Hold the phone flat like a remote, point its top edge at the screen and tap **Recenter**
   (or press Volume up). Do it again whenever the paddle on screen drifts off.
4. Hold the phone like a paddle: the screen is the face of the blade and the top edge its tip.
   The paddle on the TV moves and turns the way the phone does.
   - Point the phone to the right and the paddle goes out to the right; raise the tip and it
     goes up; move your hand and it moves with it.
   - The ball is hit only when the paddle actually passes through it, as hard as the paddle was
     moving. It goes the way the face that met it was looking: tilted up sends it long, tilted
     down into the net, edge-on sends it sideways.
   - To serve, swing the paddle through the ball waiting in front of you.
   - Games are to 11, two serves each.

A phone knows exactly how it is turned but only roughly where it is. Quick movement (a push
towards the net, a swing) comes from the accelerometer and is shown as it happens, then let go of
within about a second; where the paddle rests depends a little on which way the top of the phone
points. To make up for that, the bot plays the ball towards where you hold the paddle (a lot on
Easy, little on Hard), and the ball is hit when it comes near the paddle however the paddle is
turned.

**Settings** on the phone has a slider for every number behind this (how far the paddle moves, how
long a move is held, the size of the hit zone, the swing speed for full power, how much the ball
comes to you, and so on). Changes apply on the TV as the slider moves and are remembered. The same
values can be set from the address, e.g. `?tune=translation:2,feed:0`; the names are in
`app/src/main/assets/web/tuning.json`.

The paddle keeps working with the phone's screen off (a notification shows while it runs, with a
Stop button). Leaving the app with the screen on stops it.

Volume down pauses. The phone also has Pause, Level (Easy / Normal / Hard) and New game buttons.

No phone handy? Open the page and press Enter: the mouse moves the paddle, Space pushes it
forward through the ball and the arrow keys angle its face.
Add `?auto` to the address to watch a demo.

## Building

Needs the Android SDK (platform 36) and JDK 17 or newer.

```bash
./gradlew :app:assembleDebug
```

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## Tests

Game logic (physics, rules, recenter maths, phone motion to paddle, the paddle meeting the ball,
whole simulated matches):

```bash
node --test tests/web/game.test.js
```

The phone's web server:

```bash
./gradlew :app:testDebugUnitTest
```

`tests/e2e/keyboard-play.js` plays the page in Chrome; `tests/e2e/phone-link.js` drives the app on
an emulator and the page together. Both need Playwright on `NODE_PATH`.

## Layout

| Path | What |
| --- | --- |
| `app/src/main/java/dev/pingswing/app/` | The phone app: sensors, web server, the service that keeps them running, controller and settings screen |
| `app/src/main/assets/web/` | The game page the TV loads |
| `app/src/main/assets/web/js/physics.js` | Ball flight, bounces, shot solvers, level settings |
| `app/src/main/assets/web/js/game.js` | Rules, serving, the bot, the paddle meeting the ball |
| `app/src/main/assets/web/js/controller.js` | Phone motion to where the paddle is and how it is turned |
| `app/src/main/assets/web/js/render.js` | Drawing |
