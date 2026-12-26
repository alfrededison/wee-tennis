// Splash Run: a girl with a water blaster runs down an endless road, a wall of fire behind her.
// The player holds the phone and plays with the whole body:
//   jogs on the spot and she runs; stands still and she stops, to wait out the fire jets, the
//   spikes and the falling rocks; really jumps and she leaps, over the gaps and the low beams.
// The road is cut into stages. At the end of each a fire creature waits: there the player shakes
// the phone to squirt at it and leans to step out of the way of what it throws. Put out, it lets
// her through to the next stage, which is longer and faster. It ends when her three hearts are gone.
//
// Three files make the game (PS.SplashRun):
//   splash-run-body.js   Body: what the player's body does, from the phone's motion
//   splash-run-art.js    art: everything that is drawn, from the view() of a round
//   this one             the rules and the round. Everything that moves is kept here, so that a
//                        pause holds all of it still and a test can play it through.
//
// With the mouse (and in the demo) the button held is jogging, pointing at the top of the screen
// is a jump, and in a fight the mouse is where she goes and the button squirts.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var SR = PS.SplashRun = PS.SplashRun || {};
  var W = 1600;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function number(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }

  // ---- the player this is made for --------------------------------------------------------------
  //
  // Nobody stops, starts or jumps the moment the screen says so. From STOP! to the heroine standing
  // takes a player about REACT_STOP seconds (seeing it, the feet stopping, the phone noticing), a
  // start after GO! about REACT_GO, and a jump is seen about REACT_JUMP after JUMP! (the phone
  // sees it only once the player is well off the ground). Every distance and every call below is
  // laid out for that player, at every speed; tests/web/splash-run.test.js plays her.
  var REACT_STOP = 0.6, REACT_GO = 0.4, REACT_JUMP = 0.5;

  // ---- running ----------------------------------------------------------------------------------

  // m/s at full speed in stage 1, more each stage, and the most: at 11 the road is still readable.
  var TOP = 7.5, TOP_MORE = 0.5, TOP_MOST = 11;
  // Seconds from standing to full speed, and from full speed to standing: it is run or stand, the
  // little in between is only so that she does not jerk.
  var RAMP = 0.25, BRAKE = 0.1;
  // A leap: seconds in the air and metres high. It always carries her on at full speed, from
  // standing too, so in stage 1 it is 5.6 m long: a gap of 3 m with room either side.
  var AIR = 0.75, LEAP = 1.6;
  // A jump seen this long after she reached the edge still counts: the phone sees it late.
  var MERCY = 0.2;
  // Seconds she runs on by herself after landing: the player is landing too, and nobody's phone
  // shows a jog in that moment.
  var COAST = 0.35;
  // Strides a second at stage 1's speed: an easy jog is 2.7 steps a second.
  var STRIDE = 1.35;
  // Hearts; seconds she blinks after a hit, in which nothing else hurts; seconds she cannot move
  // after one, on the road and in a fight (there a stop costs less: she has to get away).
  var HEARTS = 3, BLINK = 1.5, STUN = 0.5, STUN_FIGHT = 0.3;

  // ---- the hazards ------------------------------------------------------------------------------

  // Metres along the road.
  var LEN = { fire: 1.2, spikes: 2.5, rocks: 4, gap: 3, beam: 0.5 };
  // Seconds, as they were asked for: `on` it hurts, `off` it rests, and the last `warn` of the
  // rest is the warning. Rocks warn once, fall once and are rubble for good. timesOf() makes the
  // rests and the warnings as long as the player needs them, which is longer for both that rest.
  var CYCLE = { fire: { on: 1.3, off: 1.7, warn: 0.5 }, spikes: { on: 0.9, off: 1.3, warn: 0.4 }, rocks: { on: 1.5, off: 0, warn: 0.9 } };
  // Each stage the cycles are this much quicker, down to QUICKEST of stage 1's.
  var QUICKER = 0.03, QUICKEST = 0.8;
  // She is hurt this far before and behind a hazard too: she is not a point, about 0.4 m deep.
  var BODY = 0.2;
  // The warning is never shorter than the time she is inside the hazard when she starts from
  // standing at its very edge, and this much. So whoever entered while it was safe and runs on is
  // through before it turns.
  var WARN_SPARE = 0.05;
  // GO! is called only while a start now and a start GO_NOTICE seconds from now both get her
  // through: half as long again as REACT_GO, for the player who is slower than that. The rest of
  // a cycle is never so short that GO! is up for less than GO_SPARE seconds: a call that only
  // flashes is missed, and the next comes a whole cycle later.
  var GO_NOTICE = 0.6, GO_SPARE = 0.4;
  // GO! comes before the hazard has gone out, by as long as she takes to get to it. Some will
  // rather go by what they see: the rest is long enough for who starts SEE_GO seconds after it
  // has gone out, from where STOP! left her. That makes the rest 1.85 s for the fire and 2 s for
  // the spikes in stage 1.
  var SEE_GO = 0.7;
  // STOP! comes up this long before she would be in the hazard: the player's own time, half the
  // braking (the distance it takes), and STOP_SPARE seconds of running between where she then
  // stands and the hazard (5.6 m in stage 1), which is what a player has who is that much slower:
  // one who needs 1.3 s is still not in it. That much, because nobody has measured a stop yet: a
  // jogger finishes the step under way, and the phone notices a moment after the feet.
  var STOP_SPARE = 0.75;
  var STOP_SHOW = REACT_STOP + BRAKE / 2 + STOP_SPARE;
  // A hazard that sleeps until she comes (the rocks, and the ones that teach) is awake this long
  // before STOP! can be called for it. Else a quick player stands before one that still sleeps,
  // is told to run, and at her first step to stop again.
  var WAKE_SPARE = 0.1;
  // The calls are reckoned by formula and she moves in steps: a hazard is taken to hurt this much
  // sooner and longer than it does, so that a call is never wrong by a step.
  var CALL_SPARE = 0.05;
  // READY... is up this long before JUMP!.
  var READY = 0.7;
  // Metres beyond a gap or beam a leap has to come down for her to take off. A jump that is seen
  // while READY... or JUMP! is up, from where the leap would still come down short of that, is
  // held: she runs on by herself and takes off the moment it clears (HOLD seconds at the longest).
  // So a jump can come as soon after the call as it likes (a mouse click), on READY... (the word
  // is read as "jump" by many), or from standing (who stops jogging to jump), and still clears.
  var LAND_SPARE = 0.4, HOLD = 3;
  // A hazard nearer than this many seconds of running is in her way: standing before it the call
  // is WAIT... or GO!, further off it is RUN!.
  var IN_WAY = 2;
  // The hazards of stage 1 that teach wake as she comes, with their clocks set so that she would
  // arrive this many seconds into the danger and has to stop: a fire that happens to rest teaches
  // nothing.
  var TEACH_INTO = 0.35;
  // ... and are named from this many seconds off.
  var TEACH_FOR = 4;
  var TEACH = ['beam', 'fire', 'spikes', 'rocks', 'gap'];
  // They say what is coming and not what to do: "stop" read four seconds early is a stop twenty
  // metres short, and the wall of fire comes for who stands there. STOP! and JUMP! say when.
  var TEACH_TEXT = {
    beam: 'A LOW BEAM AHEAD', fire: 'FIRE JETS AHEAD', spikes: 'SPIKES AHEAD', rocks: 'FALLING ROCKS AHEAD', gap: 'A GAP AHEAD'
  };
  var KINDS = ['fire', 'spikes', 'rocks', 'gap', 'beam'];
  var HIT_TEXT = { fire: 'HOT!', spikes: 'OUCH!', rocks: 'CRASH!', gap: 'MIND THE GAP!', beam: 'BONK!' };

  // ---- the road ---------------------------------------------------------------------------------

  // Metres a stage is long: the first, more each stage, the most (about 35 to 45 seconds of running).
  var STAGE = 260, STAGE_MORE = 40, STAGE_MOST = 420;
  // No hazard in the first FIRST metres of a stage (she has to get going) nor in its last CLEAR_END.
  var FIRST = 35, CLEAR_END = 25;
  // Metres between the teaching hazards: far apart, each gets five seconds to itself.
  var TEACH_GAP = 36;
  // Coins: metres between two of a row, how high they hang, how far off her middle one is still
  // picked up, and the share of gaps and beams that have an arc of them over them.
  var COIN_GAP = 1.6, COIN_Y = 0.8, COIN_REACH = 0.8, COIN_ARCS = 0.7;
  // What is seen of the road: metres ahead and behind.
  var FAR = 60, BEHIND = 5;

  // ---- the wall of fire -------------------------------------------------------------------------

  // Seconds it is behind her: at the start, the most, and after it has had her. Running wins
  // LEAD_WON a second; standing loses by the level (below). It holds off for GRACE seconds at the
  // start of a stage. BLAZE_FROM: nearer than this it shows.
  // Chosen so that the waits at hazards (half a second each on average, two at the worst) are won
  // back by the run to the next one, and standing about for ten seconds is not.
  var LEAD = 5, LEAD_MOST = 6, LEAD_BACK = 3.5, LEAD_WON = 0.35, GRACE = 4, BLAZE_FROM = 4;

  // ---- the score --------------------------------------------------------------------------------

  // A hazard waited out, one jumped, a coin, a squirt that lands, a boss (times the stage).
  var PASSED = 20, JUMPED = 30, COIN = 5, SOAKED = 5, BEATEN = 300;
  // Those three times 1 + a fifth of the hazards passed in a row unhurt, at most 5.
  var TIMES_EVERY = 5, TIMES_MOST = 5;

  // ---- the boss ---------------------------------------------------------------------------------

  // Seconds: it arrives, it is beaten and she cheers, her last moments.
  var INTRO = 3, CLEAR = 3, DOWN = 2;
  // In the arrival she runs on for INTRO_RUN seconds and takes INTRO_BRAKE to stop.
  var INTRO_RUN = 1.1, INTRO_BRAKE = 0.5;
  // The arena: she moves this far to either side, SIDE m/s at a full lean.
  var HALF = 4.2, SIDE = 7;
  // With the mouse she goes to where it points, at full speed until she is 1 / MOUSE_PULL m off.
  var MOUSE_PULL = 2.5;
  // The boss: metres ahead, how far it sways, how high its underside hovers, where it comes from,
  // and how far up it the fireballs leave.
  var BOSS_Z = 14, BOSS_SWAY = 3, BOSS_HOVER = 1.3, BOSS_FROM_Z = 46, BOSS_FROM_Y = 7, BOSS_MOUTH = 2.4;
  // It sways SWAY_RATE radians a second (there and back in 12 s: 1.5 m/s at its fastest, which a
  // lean follows easily), a little more each rank, a quarter of it while it winds up; and bobs
  // BOB metres up and down.
  var SWAY_RATE = 0.5, SWAY_MORE = 0.06, SWAY_CHARGE = 0.25, BOB = 0.25;
  // Its hit points grow by HP_MORE a stage, to HP_MOST: a fight of a quarter of a minute at most
  // for a hand that shakes four times a second.
  var HP_MORE = 6, HP_MOST = 70;
  // Her water: m/s, where it leaves the blaster, how far to the side of the boss's middle it still
  // lands, and how much further off it still bends towards it. Further than that she has to step over.
  var SQUIRT = 45, GUN_Y = 1.25, GUN_Z = 0.5, BOSS_HALF = 1.7, PULL = 1.4;
  // Squirts a second with the button held: what a hand shakes without trying hard.
  var SQUIRTS = 4.5;
  // Seconds of 'charge' before every attack; the first pause of a fight is at least FIRST_PAUSE.
  var CHARGE = 0.6, FIRST_PAUSE = 1.2;
  // Each stage the pause between attacks is this share of the one before, and never under
  // PAUSE_LEAST; every pause is up to PAUSE_VARY longer or shorter, so that it has no beat to learn.
  var PAUSE_LESS = 0.93, PAUSE_LEAST = 1, PAUSE_VARY = 0.15;
  // After ANGRY seconds of a fight the pauses are ANGRY_PAUSE of that: it ends one way or the other.
  var ANGRY = 40, ANGRY_PAUSE = 0.5;
  // Each stage what it throws comes down this much sooner than in the stage before: a fireball is
  // never in the air for less than BALL_LEAST seconds, a zone never warns for less than
  // WARN_LEAST (on the normal level from stage 5). That is what makes a later boss harder for the
  // player who is slow to lean, stage by stage and not all at once; the place to stand is still
  // reached at half a lean (see ZONE_OUT_MOST).
  var SOONER = 0.92, BALL_LEAST = 1.2, WARN_LEAST = 0.8;
  // A fireball hurts this near where it lands, and rises this high on its way: as high as it can
  // without going behind the score at the top of the screen.
  var SPLASH = 0.95, ARC = 3;
  // A zone: metres wide (43% of the floor), seconds it burns, and how far from her its nearer
  // edge is: never further than half a lean covers in the shortest warning less DODGE_REACT.
  var ZONE_W = 3.6, BURN = 0.5, ZONE_OUT = 0.8, ZONE_OUT_MOST = 1.5;
  // With a zone and a fireball together there is STAND metres between the two to stand in, and
  // the zone's edge is no further than ZONE_OUT_BOTH. A lean is no exact thing: who steps out of
  // the zone at half a lean and stops leaning a quarter of a second late is 0.9 m further on.
  var STAND = 1.8, ZONE_OUT_BOTH = 1.4;
  // The second of two fireballs lands this far beside the first; the way out is on the other side.
  var BESIDE = 2.1;
  // What a place to stand is reckoned with: seconds before the player moves, and the share of a
  // full lean she then moves at.
  var DODGE_REACT = 0.3, DODGE_LEAN = 0.5;

  // ---- the demo ---------------------------------------------------------------------------------

  // The demo does what the screen calls as a person does: these many seconds after the call (from,
  // to) for a start, a stop, a jump and a step aside in a fight. The mouse it plays with has no
  // feet to stop and no phone to notice, so these are a little under the player's above.
  var DEMO_GO = [0.2, 0.45], DEMO_STOP = [0.3, 0.62], DEMO_JUMP = [0.25, 0.6], DEMO_DODGE = [0.25, 0.45];
  // Now and then it is this much later still, and that costs it a heart more often than not: one
  // call in twenty in stage 1, DEMO_TIRES more each stage, at most DEMO_LAPSE_MOST. So a demo
  // round ends, after six minutes and in stage 6 or 7 on average.
  var DEMO_LATE = [0.9, 1.4], DEMO_LAPSE = 0.05, DEMO_TIRES = 0.02, DEMO_LAPSE_MOST = 0.3;
  // In a fight it steps back under the boss when it is further than this to the side of it, and
  // stands DEMO_ROOM metres clear of where anything comes down.
  var DEMO_AIM = 1.2, DEMO_ROOM = 0.3;

  // ---- time -------------------------------------------------------------------------------------

  // An update is played in steps no longer than STEP; a frame longer than MAX_DT (a tab that was
  // away) is played as that.
  var STEP = 0.02, MAX_DT = 0.25;
  // The mouse above this (field units) is a jump.
  var JUMP_ABOVE = 260;

  // ---- the rules as numbers: also for the tests ---------------------------------------------------

  function topOf(stage) { return Math.min(TOP_MOST, TOP + TOP_MORE * (stage - 1)); }
  function stageLength(stage) { return Math.min(STAGE_MOST, STAGE + STAGE_MORE * (stage - 1)); }

  // Seconds she is inside a waited hazard at the longest: started from standing at its edge.
  function through(kind, stage) { return (LEN[kind] + 2 * BODY) / topOf(stage) + RAMP / 2; }

  // The clock of a waited hazard in a stage: { on, off, warn } seconds.
  function timesOf(kind, stage) {
    var c = CYCLE[kind], q = Math.max(QUICKEST, 1 - QUICKER * (stage - 1)), most = through(kind, stage);
    // Who goes by eye runs up to it from where STOP! left her, STOP_SPARE seconds of running off.
    var byEye = SEE_GO + STOP_SPARE + most + CALL_SPARE;
    return {
      on: c.on * q,
      off: kind === 'rocks' ? 0 : Math.max(c.off * q, most + GO_NOTICE + GO_SPARE, byEye),
      warn: Math.max(c.warn * q, most + WARN_SPARE)
    };
  }

  // Rocks are set off this many metres before them: who runs on arrives in the middle of the fall
  // (in the late stages, where they fall sooner, a little after it: see WAKE_SPARE).
  function rocksFrom(stage) {
    var t = timesOf('rocks', stage);
    return topOf(stage) * Math.max(t.warn + t.on / 2, STOP_SHOW + WAKE_SPARE) + BODY;
  }

  // Seconds before the edge of a gap or beam from which a leap clears it.
  function jumpFrom(kind, stage) { return AIR - (LEN[kind] + LAND_SPARE) / topOf(stage); }

  // JUMP! comes up this many seconds before she reaches the edge: so early that the player's jump
  // is seen JUMP_SPARE before the first moment a leap clears. It is held until then, so the call
  // cannot be too early for anybody, and one that is seen later still clears until MERCY after
  // the edge: 1.2 s after the call at a gap in stage 1, the least there is.
  var JUMP_SPARE = 0.2;
  function jumpShow(kind, stage) { return REACT_JUMP + jumpFrom(kind, stage) + JUMP_SPARE; }

  // Metres there are at least between two hazards: she may land from the latest jump over the one,
  // run on a moment, and the call for the other still comes in time.
  function reach(stage) {
    return topOf(stage) * (MERCY + AIR + Math.max(COAST + STOP_SHOW, jumpShow('beam', stage)));
  }

  // The hazards and coins of a stage that begins at `from` metres: all of it at once, so that a
  // test can look at a road without running down it.
  function lay(stage, from, env) {
    var rnd = env.random, top = topOf(stage), end = from + stageLength(stage) - CLEAR_END;
    // Metres from one hazard to the next, by the level: from, to. Never less than the reach.
    var lo = env.pick(28, 22, 18), hi = env.pick(40, 34, 28), room = reach(stage);
    var teach = stage === 1 ? TEACH.slice() : [], hazards = [], coins = [];
    var at = from + FIRST, free = from + 8, kind = null, taught, h, t, i, n, start, flight, ahead;

    function row(a, b) {
      // A row on the open road: not near the hazard ahead, where she may have to stop.
      var most = Math.min(6, Math.floor((b - 9 - a) / COIN_GAP) + 1), first;
      if (most < 3) return;
      first = a + rnd() * (b - 9 - a - (most - 1) * COIN_GAP);
      for (i = 0; i < most; i++) coins.push({ at: first + i * COIN_GAP, y: COIN_Y });
    }

    for (;;) {
      taught = teach.length > 0;
      if (taught) {
        kind = teach.shift();
      } else {
        // Any of the five but the one before.
        n = Math.floor(rnd() * (kind ? KINDS.length - 1 : KINDS.length));
        kind = KINDS[KINDS[n] === kind ? KINDS.length - 1 : n];
      }
      if (at + LEN[kind] > end) break;
      t = CYCLE[kind] ? timesOf(kind, stage) : null;
      // at: metres down the road to its near edge. t, clock: its clock and the seconds on it.
      // asleep: its clock stands until she is trig metres off, and then starts from wake.
      // past: she has dealt with it, well or badly. over: when she ran over the edge of a gap or
      // beam without a jump. teach: what it is named as in stage 1; called: a call was made for it.
      h = {
        kind: kind, at: at, len: LEN[kind], seed: rnd(), t: t, clock: 0, asleep: false, trig: 0, wake: 0,
        state: 'safe', u: 0, done: false, hit: false, past: false, over: null, teach: taught ? TEACH_TEXT[kind] : null,
        called: false
      };
      if (kind === 'rocks') {
        h.asleep = true;
        h.trig = rocksFrom(stage);
      } else if (kind === 'fire' || kind === 'spikes') {
        if (taught) {
          // It wakes `ahead` seconds of running off, into its rest.
          ahead = Math.max(t.warn + TEACH_INTO, STOP_SHOW + WAKE_SPARE);
          h.asleep = true;
          h.wake = t.on + t.off + TEACH_INTO - ahead;
          h.trig = top * ahead + BODY;
        } else {
          h.clock = rnd() * (t.on + t.off);
        }
      } else if (rnd() < COIN_ARCS) {
        // An arc over it, along the leap of the player who jumps when the call is made for: she
        // takes off the moment it clears.
        flight = top * AIR;
        start = at - top * jumpFrom(kind, stage);
        for (i = 1; i <= 5; i++) coins.push({ at: start + flight * i / 6, y: COIN_Y + LEAP * 4 * (i / 6) * (1 - i / 6) });
      }
      row(free, at);
      hazards.push(h);
      free = at + LEN[kind] + 7;
      at += LEN[kind] + (taught ? TEACH_GAP : Math.max(room, lo + (hi - lo) * rnd()));
    }
    row(free, from + stageLength(stage) + 9);
    return { hazards: hazards, coins: coins };
  }

  // ---- the round --------------------------------------------------------------------------------

  function play(env) {
    var rnd = env.random, sound = env.sound, art = SR.art;
    function between(a, b) { return a + (b - a) * rnd(); }

    var body = new SR.Body(), byPhone = false;
    var started = false;          // the count in is over: update() has been called
    // env.stage: a round that begins at a later stage, for the tests.
    var stage = env.stage > 1 ? Math.floor(env.stage) : 1, top = topOf(stage);
    var phase = 'run', age = 0;   // 'run' | 'intro' | 'boss' | 'clear' | 'down', and seconds into it
    var clock = 0;                // seconds played
    var pos = 0, from = 0;        // metres run in all, and where this stage began
    var counted = 0;              // ... of which the score has
    var speed = 0, wantRun = false;
    var lead = LEAD, grace = GRACE;
    var loss = env.pick(0.55, 0.8, 1.05);     // seconds of lead a second of standing costs
    // The boss, by the level: its hit points in stage 1, seconds between two attacks there,
    // seconds a fireball is in the air there, and seconds a zone warns before it burns.
    var bossHp = env.pick(18, 26, 34), bossPause = env.pick(2.6, 2.0, 1.5);
    var ballFlies = env.pick(1.8, 1.6, 1.35), zoneWarns = env.pick(1.3, 1.1, 0.9);
    var x = 0, slant = 0;         // in a fight: metres to the right, and how she leans
    var air = -1;                 // seconds into a leap, or -1
    var held = 0, asked = false;  // seconds a jump is still held for; one has come in by motion()
    var stride = 0, coast = 0, hurtT = 0, stun = 0, shotAge = 99, flash = 0, quake = 0;
    var hazards = [], coins = [], shots = [], bombs = [], zones = [], fx = [], words = [];
    var boss = null;
    var streak = 0;               // hazards passed in a row unhurt
    var squirtIn = 0, wasUp = false;          // the mouse: seconds to the next squirt; it was at the top
    var cue = null;               // what the screen calls: see advice()
    var crackle = 0;
    var panel = { jump: 99, shot: 99 };       // seconds since the last of each, for the panel
    var tally = { passed: 0, jumped: 0, missed: 0, hits: 0, caught: 0, coins: 0, leaps: 0, shots: 0, soaked: 0, bosses: 0 };
    // The demo: whether it is jogging, what it is about to change that to and when, the hazard it
    // has made up its mind to jump and when.
    var demo = { run: false, to: null, at: 0, jumped: null, jumpAt: null };

    var road = lay(stage, 0, env);
    hazards = road.hazards;
    coins = road.coins;

    function times() { return Math.min(TIMES_MOST, 1 + Math.floor(streak / TIMES_EVERY)); }
    function height() { return air < 0 ? 0 : LEAP * 4 * (air / AIR) * (1 - air / AIR); }
    function blaze() { return phase === 'run' ? clamp(1 - lead / BLAZE_FROM, 0, 1) : 0; }
    function enter(name) { phase = name; age = 0; }

    function say(text, p, colour, size) {
      words.push({ text: text, x: p.x, y: p.y, colour: colour, size: size || 44, age: 0 });
    }
    // A short effect at p, for `life` seconds: `size` field units from its middle to its edge at its biggest.
    function effect(kind, p, size, life) {
      fx.push({ kind: kind, x: p.x, y: p.y, size: size, age: 0, life: life, seed: rnd() });
    }
    function points(n, p, colour) {
      n *= times();
      round.score += n;
      say('+' + n, p, colour);
    }
    function shake(much) { quake = Math.max(quake, much); }
    // Dust at her feet, `r` metres of it.
    function dust(r) {
      var p = art.project(x, 0, 0);
      effect('dust', p, r * p.k, 0.4);
    }

    // ---- what happens to her

    // A hit. False while she blinks: then nothing hurts.
    function hurt(text) {
      if (hurtT > 0 || phase === 'down' || phase === 'clear') return false;
      var p = art.project(x, 1, 0);
      round.lives--;
      tally.hits++;
      hurtT = BLINK;
      stun = phase === 'boss' ? STUN_FIGHT : STUN;
      streak = 0;
      speed = 0;
      air = -1;
      coast = held = 0;
      flash = 1;
      effect('star', p, 1.1 * p.k, 0.5);
      say(text, { x: p.x, y: p.y - 1.4 * p.k }, '#ff8a5c', 58);
      sound.noise(0.25, 0.3);
      sound.tone(200, 0.25, 'sine', 0.2, 0, 90);
      env.buzz(1);
      if (round.lives <= 0) {
        round.lives = 0;
        shots = [];
        bombs = [];
        zones = [];
        enter('down');
        sound.tone(300, 0.9, 'sawtooth', 0.12, 0.2, 70);
      }
      return true;
    }

    function leap() {
      if (phase !== 'run' || air >= 0 || stun > 0) return;
      tally.leaps++;
      air = 0;
      dust(0.5);
      sound.tone(300, 0.22, 'sine', 0.14, 0, 720);
      env.buzz(0.3);
    }

    function squirt() {
      tally.shots++;
      shotAge = 0;
      shots.push({ x: x, y: GUN_Y, z: GUN_Z });
      sound.noise(0.07, 0.10);
      sound.tone(900, 0.07, 'sine', 0.05, 0, 420);
      env.buzz(0.12);
    }

    // ---- looking ahead
    //
    // The calls on the screen and the demo both come from here, and from the same clocks the
    // hazards run by: nothing is guessed.

    // Seconds until she has gone d metres on, if she runs from now, or stands for `delay` seconds first.
    function timeTo(d, delay) {
      var v = air >= 0 ? top : speed, t = 0, acc = top / RAMP, ta, da;
      if (d <= 0) return 0;
      if (delay > 0 && air < 0) {
        d -= v * v * BRAKE / (2 * top);         // what the braking still carries her
        if (d <= 0) return v * BRAKE / top;
        v = 0;
        t = delay;
      }
      if (air < 0 && stun > t) t = stun;
      ta = (top - v) / acc;
      da = (v + top) / 2 * ta;
      if (d <= da) return t + (Math.sqrt(v * v + 2 * acc * d) - v) / acc;
      return t + ta + (d - da) / top;
    }

    // Whether a waited hazard hurts at some time from t0 to t1 seconds from now.
    function burns(h, t0, t1, delay) {
      var t = h.t, c = h.clock, wake, p, period;
      if (h.asleep) {
        // It wakes as she comes: its clock starts then.
        wake = timeTo(h.at - h.trig - pos, delay);
        if (wake >= t1) return false;
        c = h.wake - wake;
        t0 = Math.max(t0, wake);
      }
      if (h.kind === 'rocks') return !h.done && c + t1 > t.warn && c + t0 < t.warn + t.on;
      period = t.on + t.off;
      p = (c + t0) % period;
      if (p < 0) p += period;
      return p < t.on || p + (t1 - t0) > period;
    }

    // Whether she gets through a waited hazard unhurt if she runs from now (or from `delay` on),
    // with `spare` seconds to spare at either end.
    function clear(h, delay, spare) {
      var into = timeTo(h.at - BODY - pos, delay), out = timeTo(h.at + h.len + BODY - pos, delay);
      return !burns(h, Math.max(0, into - spare), out + spare, delay);
    }

    // The hazard she has to deal with next.
    function ahead() {
      for (var i = 0; i < hazards.length; i++) if (!hazards[i].past) return hazards[i];
      return null;
    }

    // Whether a leap from here would come down too soon to clear this gap or beam.
    function short(h) { return pos + top * AIR < h.at + h.len + LAND_SPARE; }

    function call(text, tone, u, h, jump) { return { text: text, tone: tone, u: clamp(u, 0, 1), h: h || null, jump: !!jump }; }

    // The big call in the middle of the screen while she runs: what the player should do now.
    function advice() {
      var made = calls();
      // A hazard that teaches is named until the first call for it, and not again after.
      if (made && made.h && made.tone !== 'info') made.h.called = true;
      return made;
    }

    function calls() {
      var h = ahead(), running = wantRun || air >= 0 || coast > 0 || held > 0, run = call('RUN!', 'run', Math.max(0.3, blaze()));
      var d, eta, show, name, i, wait;
      if (!h) return running ? null : run;
      name = h.teach && !h.called && h.at - pos < top * TEACH_FOR ? call(h.teach, 'info', 1 - (h.at - pos) / (top * TEACH_FOR), h) : null;

      if (h.kind === 'gap' || h.kind === 'beam') {
        d = h.at - pos;
        // With the jump taken, or in a leap that comes down in it or beyond it, there is nothing left to do.
        if (held > 0 || (air >= 0 && pos + (AIR - air) * top > h.at)) return null;
        if (!running) return short(h) ? run : call('JUMP!', 'jump', 1, h, true);
        eta = h.over !== null ? 0 : timeTo(d, 0);
        show = jumpShow(h.kind, stage);
        if (eta <= show) return call('JUMP!', 'jump', 1, h, true);
        if (eta <= show + READY) return call('READY\u2026', 'jump', 1 - (eta - show) / READY, h);
        return name;
      }

      d = h.at - BODY - pos;
      // Inside it: out, whatever it is doing.
      if (d <= 0) return running ? null : call('GO!', 'go', 1, h);
      if (running) {
        eta = timeTo(d, 0);
        // Once it is too late for the player to stand before it, STOP! is called only for what
        // is sure to hurt: a stop that ends inside it is worse than a near thing.
        if (eta <= STOP_SHOW && !clear(h, 0, eta >= REACT_STOP + BRAKE / 2 ? CALL_SPARE : 0)) {
          return call('STOP!', 'stop', 1 - 0.5 * eta / STOP_SHOW, h);
        }
        return name;
      }
      // One that sleeps has to be woken, and one far off is not in the way yet.
      if (h.asleep || d > top * IN_WAY) return run;
      if (clear(h, 0, CALL_SPARE) && clear(h, GO_NOTICE, CALL_SPARE)) return call('GO!', 'go', Math.max(0.5, blaze()), h);
      // How long the wait still is, for the art to count down with.
      wait = 3;
      for (i = 1; i <= 30; i++) {
        if (clear(h, i * 0.1, CALL_SPARE) && clear(h, i * 0.1 + GO_NOTICE, CALL_SPARE)) { wait = i * 0.1; break; }
      }
      return call('WAIT\u2026', 'wait', 1 - wait / 3, h);
    }

    // ---- the road

    function near(h) { return h.at - pos < 30 && h.at + h.len - pos > -BEHIND; }

    // The state of a waited hazard by its clock, and the noise of its turns.
    function turn(h) {
      var t = h.t, c, was = h.state, period;
      if (h.asleep) { h.state = 'safe'; h.u = 0; return; }
      if (h.kind === 'rocks') {
        c = h.clock;
        if (c < t.warn) { h.state = 'warn'; h.u = c / t.warn; }
        else if (c < t.warn + t.on) { h.state = 'danger'; h.u = (c - t.warn) / t.on; }
        else { h.state = 'safe'; h.u = 1; h.done = true; }
      } else {
        period = t.on + t.off;
        c = h.clock % period;
        if (c < t.on) { h.state = 'danger'; h.u = c / t.on; }
        else if (c < period - t.warn) { h.state = 'safe'; h.u = (c - t.on) / (t.off - t.warn); }
        else { h.state = 'warn'; h.u = (c - (period - t.warn)) / t.warn; }
      }
      h.u = clamp(h.u, 0, 1);
      if (h.state === was || !near(h)) return;
      if (h.state === 'warn') {
        if (h.kind === 'rocks') sound.noise(0.5, 0.09);
        else sound.tone(h.kind === 'fire' ? 520 : 760, 0.06, 'triangle', 0.07);
      } else if (h.state === 'danger') {
        if (h.kind === 'fire') {
          sound.noise(0.45, 0.12);
          sound.tone(180, 0.4, 'sawtooth', 0.05, 0, 110);
        } else if (h.kind === 'spikes') {
          sound.tone(1400, 0.05, 'square', 0.05);
          sound.tone(700, 0.08, 'square', 0.05, 0.04);
        } else {
          sound.noise(0.7, 0.22);
          sound.tone(70, 0.6, 'sine', 0.2, 0, 40);
          env.buzz(0.5);
        }
      }
    }

    function missed(h) {
      h.past = h.hit = true;
      tally.missed++;
      // Into a gap she falls, and is set down beyond it.
      if (h.kind === 'gap') pos = Math.max(pos, h.at + h.len + 1);
      else pos = Math.max(pos, h.at + h.len + 0.3);
      dust(0.8);
      hurt(HIT_TEXT[h.kind]);
      streak = 0;
    }

    function hazard(h, dt, flew) {
      var p;
      if (h.kind === 'gap' || h.kind === 'beam') {
        if (h.past) return;
        if (pos >= h.at + h.len && (flew || air >= 0)) {
          h.past = h.done = true;
          tally.jumped++;
          p = art.project(0, 1.9 + height(), 0);
          points(JUMPED, p, '#a8ff9e');
          streak++;
          sound.tone(880, 0.1, 'triangle', 0.14);
        } else if (air < 0 && pos > h.at) {
          // On the ground beyond the edge: a jump seen within MERCY still counts, a leap that came
          // down in it does not.
          if (h.over === null) {
            if (flew) { missed(h); return; }
            h.over = clock;
          }
          if (clock - h.over >= MERCY) missed(h);
        }
        return;
      }
      if (h.asleep && h.at - pos <= h.trig) {
        h.asleep = false;
        h.clock = h.wake;
      } else if (!h.asleep) {
        h.clock += dt;
      }
      turn(h);
      if (h.kind === 'rocks' && h.state === 'danger' && near(h)) shake(0.7 * clamp(1 - (h.at - pos) / 30, 0.2, 1));
      if (h.state === 'danger' && pos > h.at - BODY && pos < h.at + h.len + BODY && hurt(HIT_TEXT[h.kind])) h.hit = true;
      if (!h.past && pos >= h.at + h.len + BODY) {
        h.past = h.done = true;
        if (!h.hit) {
          tally.passed++;
          points(PASSED, art.project(0, 1.9 + height(), 0), '#ffe066');
          streak++;
          sound.tone(660, 0.08, 'triangle', 0.1);
        }
      }
    }

    // She moves on by her speed: the metres, the coins, what is left behind.
    function move(dt) {
      var before = pos, i, c, m, p;
      pos += speed * dt;
      if (air < 0 && speed > 0) stride += STRIDE * speed / TOP * dt;
      m = Math.floor(pos) - counted;
      if (m > 0) { round.score += m; counted += m; }
      for (i = coins.length - 1; i >= 0; i--) {
        c = coins[i];
        if (c.at > pos) continue;
        if (c.at > before && Math.abs(height() + COIN_Y - c.y) < COIN_REACH) {
          p = art.project(0, c.y, 0);
          tally.coins++;
          round.score += COIN * times();
          effect('spark', p, 0.35 * p.k, 0.35);
          sound.tone(1180 + 60 * (tally.coins % 5), 0.07, 'triangle', 0.09);
          coins.splice(i, 1);
        } else if (c.at < pos - BEHIND - 1) {
          coins.splice(i, 1);
        }
      }
      while (hazards.length && hazards[0].at + hazards[0].len < pos - BEHIND - 3) hazards.shift();
    }

    function wall(dt) {
      var p;
      if (hurtT > 0) return;
      if (air >= 0 || speed > top / 2) lead = Math.min(LEAD_MOST, lead + LEAD_WON * dt);
      else if (grace <= 0) lead -= loss * dt;
      if (lead <= 0) {
        lead = LEAD_BACK;
        tally.caught++;
        p = art.project(0, 0.8, 0);
        effect('burst', p, 1.5 * p.k, 0.5);
        hurt('TOO SLOW!');
      }
      // It is heard before it is felt.
      crackle -= dt;
      if (blaze() > 0.5 && crackle <= 0) {
        crackle = 0.6 - 0.35 * blaze();
        sound.noise(0.08, 0.05 + 0.08 * blaze());
      }
    }

    // Whether a jump now is one for the gap or beam ahead (READY... or JUMP! is up, or would be
    // if she ran) that has come too soon to clear it.
    function early(h) {
      return !!h && (h.kind === 'gap' || h.kind === 'beam') && short(h) &&
        timeTo(h.at - pos, 0) <= jumpShow(h.kind, stage) + READY;
    }

    // Whether a leap from here would carry her into the fire, the spikes or the rocks ahead: she
    // runs on for COAST seconds where she comes down, whatever the player does. Such a jump is
    // not taken. It could only hurt, and it is seldom meant: a hop as the feet stop, a jolt.
    function into(h) {
      return !!h && !!CYCLE[h.kind] && !h.done && h.at - BODY - pos < top * (AIR + COAST + BRAKE / 2);
    }

    function run(dt, jump) {
      var flew = air >= 0, h = ahead(), i;
      if (jump && air < 0 && stun <= 0) {
        // A jump from where the leap would not clear yet is held until it does.
        if (early(h)) held = HOLD;
        else if (!into(h)) leap();
      }
      if (held > 0) {
        held -= dt;
        if (!h || CYCLE[h.kind]) held = 0;
        else if (!short(h)) { held = 0; leap(); }
      }
      flew = flew || air >= 0;
      if (air >= 0) {
        speed = top;
        air += dt;
        if (air >= AIR) {
          air = -1;
          coast = COAST;
          dust(0.6);
        }
      } else if (stun > 0) {
        speed = 0;
      } else if (wantRun || coast > 0 || held > 0) {
        speed = Math.min(top, speed + top / RAMP * dt);
      } else {
        speed = Math.max(0, speed - top / BRAKE * dt);
      }
      coast = Math.max(0, coast - dt);
      grace = Math.max(0, grace - dt);
      move(dt);
      wall(dt);
      for (i = 0; i < hazards.length && phase === 'run'; i++) hazard(hazards[i], dt, flew);
      if (phase === 'run' && pos >= from + stageLength(stage)) meet();
    }

    // ---- the boss

    function meet() {
      var kind = (stage - 1) % 3, rank = Math.floor((stage - 1) / 3) + 1;
      var hp = Math.min(HP_MOST, bossHp + HP_MORE * (stage - 1));
      // sway: where in its swaying it is; wait: seconds to its next attack; fought: seconds the
      // fight has lasted; last, before: its last two attacks.
      boss = {
        kind: kind, rank: rank, x: 0, y: BOSS_FROM_Y, z: BOSS_FROM_Z, hp: hp, full: hp, hurt: 0, mood: 'enter', age: 0,
        sway: 0, wait: 0, fought: 0, last: '', before: ''
      };
      enter('intro');
      sound.tone(110, 0.9, 'sawtooth', 0.16, 0, 70);
      sound.noise(0.8, 0.08, 0.2);
      env.buzz(0.4);
    }

    function pause() {
      var p = Math.max(PAUSE_LEAST, bossPause * Math.pow(PAUSE_LESS, stage - 1));
      return (boss.fought > ANGRY ? ANGRY_PAUSE : 1) * p * between(1 - PAUSE_VARY, 1 + PAUSE_VARY);
    }

    // She runs on into the arena and stops, while it comes in.
    function arrive(dt) {
      var u = smooth(age / (INTRO * 0.8));
      if (air >= 0) {
        if ((air += dt) >= AIR) air = -1;
      } else if (age < INTRO_RUN) {
        speed = Math.min(top, speed + top / RAMP * dt);
      } else {
        speed = Math.max(0, speed - top / INTRO_BRAKE * dt);
      }
      move(dt);
      boss.z = lerp(BOSS_FROM_Z, BOSS_Z, u);
      boss.y = lerp(BOSS_FROM_Y, BOSS_HOVER, u);
      boss.age += dt;
      if (age < INTRO) return;
      speed = 0;
      air = -1;
      boss.mood = 'idle';
      boss.age = 0;
      boss.wait = Math.max(FIRST_PAUSE, pause() * 0.6);
      enter('boss');
    }

    function ball(tx) {
      var fly = Math.max(BALL_LEAST, ballFlies * Math.pow(SOONER, stage - 1));
      bombs.push({ fx: boss.x, fy: boss.y + BOSS_MOUTH, fz: boss.z, tx: clamp(tx, -HALF, HALF), age: 0, fly: fly });
    }
    // A strip with her in it, whose edge on the side `s` is `out` metres from her.
    function strip(s, out) {
      var edge = x + s * out, other = clamp(edge - s * ZONE_W, -HALF - 0.6, HALF + 0.6);
      var warn = Math.max(WARN_LEAST, zoneWarns * Math.pow(SOONER, stage - 1));
      zones.push({ x0: Math.min(edge, other), x1: Math.max(edge, other), age: 0, warn: warn, on: false });
    }
    // The side (-1, 1) on which there are `room` metres of floor from her: either, if both have it.
    function open(room) {
      var s = rnd() < 0.5 ? -1 : 1;
      return Math.abs(x + s * room) <= HALF ? s : -s;
    }

    // One attack: always with a place to stand that half a lean reaches in time.
    function attack() {
      var kinds = stage >= 3 ? ['ball', 'zone', 'balls', 'both'] : (stage === 2 ? ['ball', 'zone', 'balls'] : ['ball', 'zone']);
      var kind = kinds[Math.floor(rnd() * kinds.length)], s, out;
      // Not the same three times running.
      if (kind === boss.last && kind === boss.before) kind = kinds[(kinds.indexOf(kind) + 1) % kinds.length];
      boss.before = boss.last;
      boss.last = kind;
      if (kind === 'ball') {
        ball(x);
      } else if (kind === 'balls') {
        // One at her, one beside: the way out is on the other side, where there is floor.
        s = -open(SPLASH + 0.5);
        ball(x);
        ball(x + s * BESIDE);
      } else if (kind === 'zone') {
        out = between(ZONE_OUT, ZONE_OUT_MOST);
        strip(open(out + 0.6), out);
      } else {
        // The fireball lands beyond the zone's edge, with room between the two.
        out = between(ZONE_OUT, ZONE_OUT_BOTH);
        s = open(out + STAND + SPLASH);
        strip(s, out);
        ball(x + s * (out + STAND + SPLASH));
      }
      sound.tone(640, 0.15, 'sine', 0.07, 0, 380);
    }

    function soak(s) {
      var p = art.project(s.x, boss.y + 2, boss.z);
      boss.hp--;
      boss.hurt = 1;
      tally.soaked++;
      round.score += SOAKED;
      effect('splash', p, 2.2 * p.k, 0.35);
      sound.noise(0.06, 0.12);
      if (boss.hp > 0) return;
      // Put out.
      boss.hp = 0;
      boss.mood = 'beaten';
      boss.age = 0;
      tally.bosses++;
      shots = [];
      bombs = [];
      zones = [];
      enter('clear');
      round.score += BEATEN * stage;
      say('+' + BEATEN * stage, { x: p.x, y: p.y - 1.5 * p.k }, '#ffe066', 72);
      effect('star', p, 6 * p.k, 0.7);
      effect('ring', p, 9 * p.k, 0.8);
      effect('splash', p, 5 * p.k, 0.9);
      shake(0.8);
      if (round.lives < HEARTS) {
        round.lives++;
        p = art.project(x, 2.2, 0);
        say('+1 HEART', p, '#ff7a9c', 54);
      }
      sound.noise(0.9, 0.2);
      sound.tone(160, 0.8, 'sawtooth', 0.14, 0, 50);
      sound.tone(523, 0.14, 'triangle', 0.16, 0.5);
      sound.tone(659, 0.14, 'triangle', 0.16, 0.64);
      sound.tone(784, 0.14, 'triangle', 0.16, 0.78);
      sound.tone(1047, 0.3, 'triangle', 0.18, 0.92);
      env.buzz(0.8);
    }

    function fight(dt, side, shoot) {
      var i, o, p, pull;
      if (stun <= 0) x = clamp(x + side * SIDE * dt, -HALF, HALF);
      slant += ((stun > 0 ? 0 : side) - slant) * (1 - Math.exp(-dt / 0.08));
      squirtIn -= dt;
      if (shoot && squirtIn <= 0) { squirtIn = 1 / SQUIRTS; squirt(); }

      boss.fought += dt;
      boss.age += dt;
      // It holds nearly still while it winds up.
      boss.sway += dt * (SWAY_RATE + SWAY_MORE * Math.min(boss.rank, 5)) * (boss.mood === 'charge' ? SWAY_CHARGE : 1);
      boss.x = BOSS_SWAY * Math.sin(boss.sway);
      boss.y = BOSS_HOVER + BOB * Math.sin(boss.fought * 1.7);
      if (boss.mood === 'charge') {
        if (boss.age >= CHARGE) {
          attack();
          boss.mood = 'idle';
          boss.age = 0;
          boss.wait = pause();
        }
      } else if (!bombs.length && !zones.length && (boss.wait -= dt) <= 0) {
        // One attack at a time: the pause runs from the end of the one before.
        boss.mood = 'charge';
        boss.age = 0;
        sound.tone(240, CHARGE, 'sawtooth', 0.08, 0, 520);
      }

      // Her water flies straight ahead, and bends to the boss if it is nearly in front of it.
      for (i = shots.length - 1; i >= 0 && phase === 'boss'; i--) {
        o = shots[i];
        pull = Math.abs(boss.x - o.x) < BOSS_HALF + PULL;
        if (pull) {
          p = Math.min(1, SQUIRT * dt / Math.max(1, boss.z - o.z));
          o.x += (boss.x - o.x) * p;
          o.y += (boss.y + 2 - o.y) * p;
        }
        o.z += SQUIRT * dt;
        if (o.z >= boss.z && Math.abs(boss.x - o.x) < BOSS_HALF) { shots.splice(i, 1); soak(o); }
        else if (o.z > BOSS_Z + 16) shots.splice(i, 1);
      }

      for (i = bombs.length - 1; i >= 0 && phase === 'boss'; i--) {
        o = bombs[i];
        o.age += dt;
        if (o.age < o.fly) continue;
        bombs.splice(i, 1);
        p = art.project(o.tx, 0.2, 0);
        effect('burst', p, SPLASH * p.k, 0.45);
        effect('ring', p, 1.6 * SPLASH * p.k, 0.4);
        shake(0.5);
        sound.noise(0.16, 0.18);
        sound.tone(120, 0.2, 'sine', 0.16, 0, 60);
        if (Math.abs(o.tx - x) < SPLASH) hurt('BOOM!');
      }
      for (i = zones.length - 1; i >= 0 && phase === 'boss'; i--) {
        o = zones[i];
        o.age += dt;
        if (!o.on && o.age >= o.warn) {
          o.on = true;
          shake(0.4);
          sound.noise(BURN, 0.16);
          sound.tone(150, BURN, 'sawtooth', 0.07, 0, 90);
        }
        if (o.on && x > o.x0 && x < o.x1) hurt('HOT!');
        if (zones[i] === o && o.age >= o.warn + BURN) zones.splice(i, 1);
      }
    }

    // It is beaten: she cheers, walks back to the middle, and the next stage begins.
    function cheer(dt) {
      x += (0 - x) * (1 - Math.exp(-dt / 0.5));
      slant += (0 - slant) * (1 - Math.exp(-dt / 0.1));
      boss.age += dt;
      boss.y = BOSS_HOVER * (1 - smooth(boss.age / 1.2));
      if (age < CLEAR) return;
      stage++;
      top = topOf(stage);
      from = pos;
      var next = lay(stage, from, env);
      hazards = next.hazards;
      coins = next.coins;
      boss = null;
      x = slant = speed = 0;
      lead = LEAD_MOST;
      grace = GRACE;
      demo.run = false;
      demo.to = null;
      enter('run');
    }

    // ---- time

    function step(dt, jump, side, shoot) {
      var i;
      clock += dt;
      age += dt;
      hurtT = Math.max(0, hurtT - dt);
      stun = Math.max(0, stun - dt);
      flash = Math.max(0, flash - dt / 0.35);
      quake = Math.max(0, quake - dt / 0.5);
      shotAge += dt;
      panel.jump += dt;
      panel.shot += dt;
      if (boss) boss.hurt = Math.max(0, boss.hurt - dt / 0.25);
      for (i = fx.length - 1; i >= 0; i--) if ((fx[i].age += dt) >= fx[i].life) fx.splice(i, 1);
      for (i = words.length - 1; i >= 0; i--) if ((words[i].age += dt) >= 1) words.splice(i, 1);
      if (phase === 'run') run(dt, jump);
      else if (phase === 'intro') arrive(dt);
      else if (phase === 'boss') fight(dt, side, shoot);
      else if (phase === 'clear') cheer(dt);
      else if (age >= DOWN) round.over = true;
    }

    function update(dt, input) {
      var jump = false, shoot = false, side = 0, mid, up, n, i;
      if (!(dt > 0)) return;
      if (!started) {
        // Whatever she did in the count in is over.
        started = true;
        air = -1;
        stride = 0;
      }
      byPhone = !!input.phone;
      if (byPhone) {
        // Shakes have come in by motion() already, and a jump waits here.
        wantRun = !!body.running;
        side = clamp(number(body.lean), -1, 1);
        jump = asked;
      } else {
        wantRun = !!input.fire;
        shoot = !!input.fire;
        up = input.py < JUMP_ABOVE;
        jump = up && !wasUp;
        wasUp = up;
        mid = art.project(0, 0, 0);
        side = clamp((clamp((input.px - mid.x) / mid.k, -HALF, HALF) - x) * MOUSE_PULL, -1, 1);
      }
      asked = false;
      dt = Math.min(dt, MAX_DT);
      n = Math.max(1, Math.ceil(dt / STEP));
      for (i = 0; i < n && !round.over; i++) step(dt / n, jump && i === 0, side, shoot);
      cue = phase === 'run' ? advice() : null;
    }

    // The phone's motion. While the round counts in nothing is updated: she answers to the player
    // all the same, jogging on the spot and hopping, so that the moves can be tried.
    function motion(s, counting) {
      // While a boss arrives the phone is taken up another way: that is practice too.
      var got = body.feed(s, counting || phase === 'intro') || {}, dt;
      byPhone = true;
      if (got.jump) {
        panel.jump = 0;
        if (!counting) asked = true;
        else if (air < 0) { air = 0; sound.tone(300, 0.22, 'sine', 0.14, 0, 720); env.buzz(0.3); }
      }
      if (got.shot) {
        panel.shot = 0;
        if (counting) shotAge = 0;
        else if (phase === 'boss') squirt();
      }
      if (counting && s && s.dt > 0) {
        dt = Math.min(s.dt, 0.05);
        panel.jump += dt;
        panel.shot += dt;
        shotAge += dt;
        if (body.running) stride += STRIDE * dt;
        if (air >= 0 && (air += dt) >= AIR) air = -1;
      }
    }

    // ---- the demo, and the test
    //
    // It plays by the calls on the screen as a person does: a little late, and now and then a lot
    // too late, more often the further it has come. So it loses a heart here and there, and a
    // demo round ends.

    function lapse() {
      return rnd() < Math.min(DEMO_LAPSE_MOST, DEMO_LAPSE + DEMO_TIRES * (stage - 1)) ? between(DEMO_LATE[0], DEMO_LATE[1]) : 0;
    }
    // Whether x is a place to stand among the threats in `list` (fireballs and zones).
    function shelter(at, list) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].tx !== undefined ? Math.abs(at - list[i].tx) < SPLASH + DEMO_ROOM : (at > list[i].x0 - DEMO_ROOM && at < list[i].x1 + DEMO_ROOM)) return false;
      }
      return Math.abs(at) <= HALF;
    }

    function auto() {
      var out = { px: W / 2, py: 600, fire: false }, tone = cue ? cue.tone : null, want, seen = [], all, i, d, to;
      if (phase === 'run') {
        want = tone === 'stop' || tone === 'wait' ? false : (tone === 'jump' ? demo.run : true);
        // Once it has made up its mind it does not change it: a call may be gone again by then.
        if (want !== demo.run && demo.to === null) {
          demo.to = want;
          demo.at = clock + (want ? between(DEMO_GO[0], DEMO_GO[1]) : between(DEMO_STOP[0], DEMO_STOP[1]) + lapse());
        }
        if (demo.to !== null && clock >= demo.at) { demo.run = demo.to; demo.to = null; }
        if (cue && cue.jump && demo.jumped !== cue.h) {
          demo.jumped = cue.h;
          demo.jumpAt = clock + between(DEMO_JUMP[0], DEMO_JUMP[1]) + lapse();
        }
        if (demo.jumpAt !== null && clock >= demo.jumpAt && air < 0 && stun <= 0) { demo.jumpAt = null; out.py = 100; }
        out.fire = demo.run;
      } else if (phase === 'boss') {
        all = bombs.concat(zones);
        for (i = 0; i < all.length; i++) {
          if (all[i].seen === undefined) all[i].seen = clock + between(DEMO_DODGE[0], DEMO_DODGE[1]) + lapse();
          if (clock >= all[i].seen) seen.push(all[i]);
        }
        to = x;
        if (seen.length && !shelter(x, seen)) {
          // To the nearest place to stand.
          for (d = 0.1; d < 2 * HALF; d += 0.1) {
            if (shelter(x + d, seen)) { to = x + d; break; }
            if (shelter(x - d, seen)) { to = x - d; break; }
          }
        } else if (!seen.length && Math.abs(boss.x - x) > DEMO_AIM) {
          // Nothing coming: over to where the water lands.
          to = clamp(boss.x, -HALF, HALF);
        }
        out.px = art.project(to, 0, 0).x;
        out.fire = true;
      }
      return out;
    }

    // ---- what the art draws

    function view() {
      var seen = [], money = [], water = [], balls = [], strips = [], bits = [], said = [], i, o, u, z, prompt = null, how = null;
      for (i = 0; i < hazards.length; i++) {
        o = hazards[i];
        z = o.at - pos;
        if (z > FAR || z + o.len < -BEHIND) continue;
        seen.push({ kind: o.kind, z: z, len: o.len, state: o.state, u: o.u, done: o.done, hit: o.hit, seed: o.seed });
      }
      for (i = 0; i < coins.length; i++) {
        z = coins[i].at - pos;
        if (z <= FAR && z >= -BEHIND) money.push({ x: 0, y: coins[i].y, z: z });
      }
      for (i = 0; i < shots.length; i++) water.push({ x: shots[i].x, y: shots[i].y, z: shots[i].z });
      for (i = 0; i < bombs.length; i++) {
        o = bombs[i];
        u = clamp(o.age / o.fly, 0, 1);
        balls.push({ x: lerp(o.fx, o.tx, u), y: lerp(o.fy, 0, u) + ARC * 4 * u * (1 - u), z: lerp(o.fz, 0, u), tx: o.tx, u: u });
      }
      for (i = 0; i < zones.length; i++) {
        o = zones[i];
        strips.push({ x0: o.x0, x1: o.x1, u: clamp(o.on ? (o.age - o.warn) / BURN : o.age / o.warn, 0, 1), on: o.on });
      }
      for (i = 0; i < fx.length; i++) {
        o = fx[i];
        bits.push({ kind: o.kind, x: o.x, y: o.y, size: o.size, u: clamp(o.age / o.life, 0, 1), seed: o.seed });
      }
      for (i = 0; i < words.length; i++) {
        o = words[i];
        said.push({ text: o.text, x: o.x, y: o.y, size: o.size, colour: o.colour, u: clamp(o.age, 0, 1) });
      }

      if (!started) {
        how = byPhone ? [
          { text: 'JOG on the spot to run', tone: 'run' }, { text: 'STAND STILL to stop', tone: 'stop' },
          { text: 'JUMP over gaps and beams', tone: 'jump' }
        ] : [
          { text: 'HOLD the button to run', tone: 'run' }, { text: 'LET GO to stop', tone: 'stop' },
          { text: 'POINT at the top to jump', tone: 'jump' }
        ];
      } else if (phase === 'run' && cue) {
        prompt = { text: cue.text, tone: cue.tone, u: cue.u };
      } else if (phase === 'intro') {
        prompt = { text: byPhone ? 'LEAN to dodge \u00b7 SHAKE to shoot' : 'MOVE to dodge \u00b7 HOLD to shoot', tone: 'info', u: clamp(age / INTRO, 0, 1) };
      }

      return {
        phase: phase, age: age, len: phase === 'intro' ? INTRO : (phase === 'clear' ? CLEAR : (phase === 'down' ? DOWN : 0)),
        stage: stage, gone: pos, speed: speed, top: top,
        runner: {
          x: x, y: height(), stride: stride,
          moving: started ? air >= 0 || speed > 0.1 * top : byPhone && !!body.running,
          slant: clamp(slant, -1, 1), air: air >= 0, hurt: clamp(hurtT / BLINK, 0, 1), shot: Math.min(99, shotAge),
          mood: phase === 'down' ? 'down' : (phase === 'clear' ? 'cheer' : 'run')
        },
        blaze: blaze(),
        hazards: seen, coins: money,
        boss: boss ? {
          kind: boss.kind, rank: boss.rank, x: boss.x, y: boss.y, z: boss.z, hp: clamp(boss.hp / boss.full, 0, 1),
          hurt: boss.hurt, mood: boss.mood, age: boss.age
        } : null,
        shots: water, bombs: balls, zones: strips, fx: bits, words: said,
        prompt: prompt,
        panel: byPhone ? {
          mode: phase === 'run' || phase === 'down' ? 'run' : 'boss',
          pace: Math.max(0, number(body.pace)), running: !!body.running, jump: Math.min(99, panel.jump), shot: Math.min(99, panel.shot),
          lean: clamp(number(body.lean), -1, 1), jumps: number(body.jumps), shots: number(body.shakes)
        } : null,
        hints: how,
        hearts: round.lives, flash: flash, quake: quake
      };
    }

    // How things stand, for the tests: the phase and stage, metres run, m/s, where she is in the
    // arena, seconds into a leap (-1: none), seconds the wall of fire is behind, hearts, seconds
    // until she is at the next gap or beam if she runs (below 0: she is past its edge, and a jump
    // still counts), whether running on from now gets her through the next hazard unhurt (with the
    // moment to spare that the calls are made with), the
    // hazards (at: metres down the road), the boss, and what it has thrown (left: seconds until
    // it hurts).
    function look() {
      var h = ahead(), due = Infinity, i, o, balls = [], strips = [];
      for (i = 0; i < hazards.length; i++) {
        o = hazards[i];
        if (!o.past && (o.kind === 'gap' || o.kind === 'beam')) {
          due = o.over !== null ? o.over - clock : timeTo(o.at - pos, 0);
          break;
        }
      }
      for (i = 0; i < bombs.length; i++) balls.push({ tx: bombs[i].tx, left: bombs[i].fly - bombs[i].age });
      for (i = 0; i < zones.length; i++) {
        o = zones[i];
        strips.push({ x0: o.x0, x1: o.x1, on: o.on, left: o.on ? 0 : o.warn - o.age });
      }
      return {
        phase: phase, stage: stage, dist: pos, speed: speed, x: x, air: air, lead: lead, hearts: round.lives,
        jumpDue: due, safe: !h || h.kind === 'gap' || h.kind === 'beam' || clear(h, 0, CALL_SPARE),
        hazards: hazards, boss: boss, bombs: balls, zones: strips
      };
    }

    var round = {
      score: 0,
      lives: HEARTS,
      over: false,
      won: false,                 // it is endless: the host says "New best!" or "Game over"
      update: update,
      draw: function (g, now) { art.draw(g, view(), now); },
      motion: motion,
      auto: auto,
      status: function () {
        return 'Stage ' + stage + ' \u00b7 ' + Math.floor(pos) + ' m' + (times() > 1 ? ' \u00b7 x' + times() : '');
      },
      view: view,
      look: look,
      body: body,
      tally: tally
    };
    return round;
  }

  // The numbers of the rules, for the tests and the tools.
  SR.rules = {
    top: topOf, stageLength: stageLength, times: timesOf, through: through, rocksFrom: rocksFrom, jumpFrom: jumpFrom, jumpShow: jumpShow,
    reach: reach, lay: lay,
    LEN: LEN, BODY: BODY, RAMP: RAMP, BRAKE: BRAKE, AIR: AIR, LEAP: LEAP, MERCY: MERCY, COAST: COAST,
    REACT_STOP: REACT_STOP, REACT_GO: REACT_GO, REACT_JUMP: REACT_JUMP, STOP_SHOW: STOP_SHOW, GO_NOTICE: GO_NOTICE,
    WARN_SPARE: WARN_SPARE, GO_SPARE: GO_SPARE, FIRST: FIRST, CLEAR_END: CLEAR_END,
    HEARTS: HEARTS, BLINK: BLINK, LEAD: LEAD, LEAD_MOST: LEAD_MOST, LEAD_BACK: LEAD_BACK, GRACE: GRACE,
    INTRO: INTRO, CLEAR: CLEAR, DOWN: DOWN, HALF: HALF, SIDE: SIDE, SPLASH: SPLASH, BURN: BURN, CHARGE: CHARGE,
    BOSS_Z: BOSS_Z, BOSS_SWAY: BOSS_SWAY, BEATEN: BEATEN, DODGE_REACT: DODGE_REACT, DODGE_LEAN: DODGE_LEAN,
    SEE_GO: SEE_GO, STOP_SPARE: STOP_SPARE, CALL_SPARE: CALL_SPARE, READY: READY, STAND: STAND,
    BALL_LEAST: BALL_LEAST, WARN_LEAST: WARN_LEAST
  };

  PS.registerGame({
    id: 'splash-run',
    title: 'Splash Run',
    blurb: 'Jog, stop and jump your way out of the fire, and soak the boss.',
    controls: 'JOG on the spot to run, STAND STILL to stop, JUMP to jump. At a boss LEAN to dodge, SHAKE to shoot',
    keys: 'Hold the button to run, let go to stop, point at the top to jump. At a boss the mouse dodges, the button shoots',
    grip: true,
    countIn: 7,
    art: function (g, w, h, t) { SR.art.card(g, w, h, t); },
    play: play
  });
})(typeof window !== 'undefined' ? window : globalThis);
