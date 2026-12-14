# Stick Havoc

**Created by Mehul** · [github.com/MehulK-techie/stick-havoc](https://github.com/MehulK-techie/stick-havoc) ·
v2.0.0 · MIT License

Built as a zero-dependency LAN entertainment module for the
[Fedora Workstation Config](https://github.com/MehulK-techie/fedora-workstation-config) ecosystem
(🐧 MK Linux Workstation). The lobby's creator badge links both repos.

A stick-figure party brawler for 2 to 15 players (plus spectators). Play on
one Wi-Fi with no internet at all, or online with friends anywhere through a
room code and an invite link. Everyone else plays in a browser (Chrome,
Firefox, Safari, Edge; Windows, macOS, Linux, Android, iOS): open the link,
tap, play. Nothing to install on the players' side, and the page can be added
to a phone's home screen as an app.

## Three ways to play

| | How | Who can join |
|---|---|---|
| **Desktop app** | Install from [Releases](https://github.com/MehulK-techie/stick-havoc/releases) (Windows `.exe`/`.msi`, macOS `.dmg`, Linux `.AppImage`/`.rpm`/`.deb`) and double-click. Pick **Host LAN Room**, **Host Online Room** or **Join by Code**. It updates itself. | Anyone on your Wi-Fi, or anyone online through your relay |
| **LAN host (Node)** | `npm start` (below). No internet needed. | Anyone on the same Wi-Fi or hotspot |
| **Online relay** | Deploy once to Render or Fly.io (below), then share `https://your-app/join/HVX-492`. | Anyone, anywhere |

Every room has a 6-character code like `HVX-492`. The chip at the top of the
screen shows it: tap it to copy the invite link (`…/join/HVX-492`), or tap ▦
for a QR code a phone can scan. The lobby's wall screen shows the same QR code.

## Host a game on your Wi-Fi

The easy way: double-click **`run.sh`** (Linux, macOS) or **`run.bat`**
(Windows). It checks for Node.js 18+, installs what's missing the first time,
starts the server and opens the game in your browser.

Or by hand:

```sh
npm install      # once (express, ws, qrcode-terminal: plain JavaScript)
npm start        # or: node server.js   (PORT=4000 npm start for another port)
```

The terminal prints the address to join (`http://192.168.x.x:3000`) and a QR
code; the lobby's wall screen shows them too. Everyone must be on the same
Wi-Fi or phone hotspot. If nobody can connect, the host's firewall is
blocking the port: on Fedora, `sudo firewall-cmd --add-port=3000/tcp`.

## Host online (a permanent link for friends and family)

The same server runs as an online relay with `HOST_MODE=online` (switched on
by itself on Render and Fly.io). Online, the home page shows **Host Online
Room** and **Join by Code**; each room is separate, up to 15 fighters and 10
spectators, and an empty room closes after 10 minutes.

- **Render**: New → Blueprint → pick this repo. [`render.yaml`](render.yaml)
  sets everything up. The free plan sleeps when idle (the first visit wakes it
  in about 30 s).
- **Fly.io**: `fly launch --copy-config --no-deploy`, then `fly deploy`
  ([`fly.toml`](fly.toml), [`Dockerfile`](Dockerfile)). Keep one machine:
  rooms live in its memory.
- **Any Docker host**: `docker build -t stick-havoc . && docker run -p 8080:8080 stick-havoc`.

HTTPS hosts get `wss://` automatically. Set `PUBLIC_URL` if invite links
should use a custom domain. To let the desktop app host online rooms, paste
your relay's address into the launcher's **Online relay** box once.

| Setting | Default | |
|---|---|---|
| `PORT` | 3000 (8080 in Docker) | |
| `HOST_MODE` | `lan` (`online` on Render/Fly) | `online`: rooms by code, no default room |
| `PUBLIC_URL` | from the request | base of invite links and QR codes |
| `RECONNECT_GRACE` | 30 | seconds a dropped player's stickman waits for them |
| `MAX_ROOMS`, `ROOM_IDLE_MIN` | 300, 10 | |

### Updating

If you cloned the repo, **`./update.sh`** brings it up to date (Linux,
macOS; on Windows, `git pull` then `npm install`). It pulls `main`, then
runs `npm install`. Any changes you've made to the files are set aside first
(as a stash named `update.sh: your changes before updating`, and only if
there are some) and put back afterwards; if one clashes with the update, it
stops and says so, and your version stays in `git stash list` until you
drop it. It won't touch a branch other than `main`, nor any stash of your
own. Your `feedback.json` isn't tracked by git, so it's never touched.

## The lobby

You arrive in a locker room you can walk around in, with everyone else who
has joined (their names over their heads). Three stations:

- **Wardrobe** (left, under a pulsing neon `CUSTOMIZE` sign with an arrow
  blinking down at it): stand at it and press `E`. The drawer opens on a
  live mirror: your fighter in the colour and headgear you've picked,
  idling, then running back and forth to show your dash trail. While the drawer is open
  you're a see-through ghost: nobody can hit, grab or push you, and any
  number of people can customize at once. Name; sixteen colours, one per
  player, like Among Us (a colour someone wears is locked, with their
  initial on it; change or leave and it's free again); headgear (Ninja
  Bandana with trailing ribbons, Cyber Visor, Samurai Kasa, Golden Crown,
  Bandit Eyepatch, Chef Hat, Cat Ears, Cyber Beanie, Viking Horns) and a
  dash trail (ghost afterimages, neon sparkles, shadow smoke, rainbow prism,
  pixel dust). Everyone sees the change at once; your look is remembered on
  that device. If your remembered colour is already being worn when you
  come back (a second tab, or someone took it), you keep the free colour
  you were given and get a notice (`Notice: Saved color was taken,
  assigned Lime!`); that becomes your remembered colour.
- **Dojo** (right of the console), or `P` anywhere in the lobby: spar the
  practice bot, alone, in your own browser (nothing anyone else does is
  affected; to the room you're a ghost meanwhile). It guards your strings
  and rolls away before its guard breaks, jumps grabs and projectiles, and
  strings J, J, uppercut into a dive spike. `B` switches Medium / Hard
  (Hard reacts in about 60 ms and parries). `Esc` or `P` stops. When the
  host starts a match, sparring ends at once and you're in.
- **The ball**: punch it, kick it, dash into it: lobby football, with a
  goal against the right wall. A punch drives it low and hard; a kick or a
  launcher lofts it; it bounces lively off floors and walls. A goal sets off
  confetti, fireworks over the net, an air horn and a chime, `GOAL!`, and counts on `LOBBY BALL: X GOALS` (for the session); the ball
  drops back in the middle 1.5 s later.
- **Parkour tower** (top right): up to four can climb at once, each on
  their own clock. Step on `START ▲ CLIMB` and yours runs, over your head
  (`Mehul: 2.34s`) and at the top right of your screen (`CLIMB: 0.00s`);
  a fifth climber is told to wait. Reach `FINISH` for gold fireworks and
  your time (the pad wears a pulsing green `🏁 FINISH` badge, clear of the
  ceiling lamp). Drop back to the floor, or wander off the tower to the left,
  and your clock resets. The `LOBBY CLIMB RECORD` billboard beside the
  tower lists the five best runs, one per climber, for the session.
- **Host console** (middle): the stadium screen high on the wall shows the
  room's settings, `PLAYERS READY` (up to 15) and the join QR. The room host (a lit
  `👑 ROOM HOST` badge and a gold ring at their feet; the first to join, and
  if they leave the next one, with a notice to everyone) presses `E` here for
  the **match settings**: a preset, the game mode (Winner Stays On, Last Stick Standing, Crown Hunt, King of the Hill, Juggernaut, Bomb Tag,
  Floor Is Lava, Team Brawl, Chrono Shift, Random, or **Banger Shuffle**: one
  setting that deals a fresh mode and map together every round, weighted,
  never the last round's mode or map again and never a pairing from the
  last two rounds), first to 3, 5 or 7, a round timer (45, 60, 90 s or none),
  weapons on or off, a player limit (2-15), **Surprises** (a new arena every
  round and a twist after the first; see Fighting) and the map (or Random;
  under Banger Shuffle the map row steps aside). The drawer is in three
  groups: Banger Shuffle (one switch); Arena (mode, map, series) and Rules;
  and **Bots** (`− N +`: that many computer fighters join the match, up to
  the player limit) beside Start. Changes
  show on everyone's screen at once; anyone else at the console sees them
  read-only ("Waiting for Host to start..."). `Enter` starts: everyone is on
  the stage at once (`GET READY` for half a second while it loads), then one
  countdown, run by the server: `3`, `2`, `1` (a rising chime each), `FIGHT!`
  (a gong). Every browser plays them on the same server tick, and nobody can
  move until `FIGHT!`. Every round starts the same way. Random and Banger
  Shuffle are settled by the server the moment the host presses start. (`Q` / `Tab` cycle mode and map without the
  drawer.)
- **1P Solo** (the host: `O` anywhere in the lobby, or the settings
  drawer's `🎮 1P Solo` button; `P` is the quick spar) opens a window with
  two choices:
  - **Arcade Ladder**: five computer opponents in a row, one round each, on
    the arenas in turn: Rookie Stick (slow, basic), Acrobat (jumps and dive
    kicks), Brawler (relentless strings, dash cancels), Ninja (guards and
    parries, wall kicks, picks up weapons) and the boss, **Shadow Mehul** (a
    dark figure with red eyes: juggles, grabs, parries). `STAGE CLEAR! Time:
    XXs` between stages, with your health restored; lose once and it's over.
    Anyone else in the room watches.
  - **Custom Sandbox** (only when you're the only one in the room): any of
    the six arenas; 1v1 Duel, FFA vs bots, Bomb Tag or Floor Is Lava; 1 to 3
    bots; Easy (casual), Medium (strings and combos), Hard (guards, parries
    and techs: the practice bot's defence) or Demon (30 ms reactions,
    parries, techs and juggles, and never lets up); weapons Off, On or
    Frequent (crates three times as often); first to 3, 5 or 7. The bots it
    would bring are listed by name: click one to rename it (`Kazuya`,
    `Dorm Rival`); the names are kept in that browser
    (`stick_havoc_bot_names`) and used whenever you start a sandbox.

  In either, `R` restarts the round at once (after the last round, the
  whole match; after an arcade run, the ladder from the bottom). `Esc`
  pauses: the match holds still behind a menu (Resume, Restart, Controls,
  Move list, Back to lobby).

- **Esc in any match** opens the same menu (with others in the room the
  match goes on behind it; Back to lobby is the host's), with links to both
  repos: ⚡ Stick Havoc and 🐧 Fedora Workstation. The winner's card carries
  the same two links, the stadium screen shows them as two lit pills, and
  the host's terminal prints both when the server starts.
- **Feedback & Bugs** (bottom right of the lobby): a bug report, a feature
  request or general feedback, up to 1000 characters. It's saved on the
  host's computer in `feedback.json` next to `server.js` (author, category,
  text, time; not in git), and the host's terminal prints it
  (`[Feedback] Received Bug Report from Ana: ...`). One note every 15 s from
  each computer and one every 2 s for the whole room; the file keeps up to
  5000 (the host reads it into memory once, and again only if it changes on
  disk). If the file can't be read it's set
  aside (`feedback.unreadable-<time>.json`) and a new one started.
- **Training dummy** (right): it springs back from every hit and pops the
  damage (`5 DMG`, `BOOM!`, `CRIT!`); three hits into a combo it starts
  talking back (`OOF!`, `NICE COMBO!`, `OKAY, OKAY!`, `I YIELD!`). Players can knock each other about in
  the lobby too, but nobody loses health there.

## Controls

| | Keyboard | Phone |
|---|---|---|
| Move | `A` `D` or `←` `→` | ◀ ▶ |
| Jump, double jump, wall kick | `W`, `Space` or `↑` | ⤒ |
| Punch string: jab, body hook, straight | `J` or `Z` (press again for the next) | J |
| Uppercut launcher | `K`, or `↑` + `J` | K |
| Lunging straight (opens the string; long reach) | `→` (towards them) + `J` | stick forward + J |
| Low sweep: knocks them down | `↓` + `J` | stick down + J |
| Flying kick (air) · 45° dive kick (air) · ground pound (air) | `K` · `↓`+`→`+`K` · `↓`+`K` | K · stick down-forward + K · stick down + K |
| Breakfall: tap just before you hit the floor after a launch or throw | `L` | L |
| Dash: 10 frames invulnerable, cancels a punch's recovery | `L` or `C` | L |
| Drop through a ledge | `↓` + jump | ▼ + ⤒ |
| Hanging from a ledge: climb · hop kick · let go | `W`/`↑` · `J` · `S`/`↓` | ⤒ · J · ▼ |
| Guard (hold; just in time: parry) | `S` or `↓` | joystick down |
| Grab & throw (goes through a guard) | `G` | G |
| Use a station · pick up / throw a weapon | `E` | E |
| Move list | `Shift` (or ? Moves) | ? (top right) |
| Practice bot (lobby) · its difficulty · 1P Solo window (host) | `P` · `B` · `O` | |
| Rage Art (meter full, or under 25 %) | `J` + `K`, or `V` | RAGE pill |
| Balcony (out of the round): stamps · call the winner | `9` `0` `-` · `1` `2` | |
| 1P: restart the round · pause (menu) | `R` · `Esc` | |
| Menu: controls, move list, back to lobby, repo links | `Esc` (in a match) | |
| Punch where you point | left click | |
| Emojis 🔥 💀 🤡 🚀 · vote | `5`–`8` · `1` `2` | the buttons |

**Local 2P** (`👥 Local 2P`, lobby, top right): a second fighter on the same
keyboard, no second browser. Both keep a floating `▼ P1` / `▼ P2` tag and a
ring at their feet.

| | Move | Attack | Jump | Dash | Rage | Grab | Use |
|---|---|---|---|---|---|---|---|
| P1 | `W` `A` `S` `D` | `F` | `Space` | `G` | `R` | `T` | `E` |
| P2 | `←` `↑` `↓` `→` | `K` | `L` | `;` | `O` | `'` | `/` |

`↑` + attack launches, `↓` + attack sweeps, `→` + attack lunges, `↓` guards.
The guest is a full player (it counts toward the player limit, plays King of
the Hill, Team Brawl, everything); `Local 2P` again removes it.

**Rebinding**: `⌨️ Controls` (top right; in a match, beside `? Moves`) lists
every action with its keys. Click one and press the new key; `+` adds a
second or third key, right-click removes one, `Reset to defaults` puts them
back. A key moves to its new action (unless it's another action's only key),
and the game keeps `Esc`, `Shift`, `Enter`, `Tab`, `P`, `B`, `Q`, `R` and the
number keys for its own menus. The bar along the bottom and the input feed
show your own keys. Saved in this browser (`localStorage`,
`stick_havoc_keys`), with your name and look (`sh-look`).

On a phone: a joystick appears wherever your left thumb lands (sideways
moves, down guards, up aims the launcher); J, K, L and W sit on the right
thumb's arc with E and G beside them, and every press gives a short buzz
(where the browser allows vibration). Held upright, the game asks you to turn
the phone sideways.

The bar along the bottom lists the keys; the feed at bottom left shows your
last four inputs (`↑ + J  LAUNCH`, `L  DASH`, …). Attacks turn you to face the
nearest opponent close by, as in Tekken.

## Fighting

- The jab comes out on frame 4; the hook pulls them in; the straight
  launches them a little. The uppercut sends them up for a juggle: two or
  three punches keep them there. The dive spikes someone in the air, or
  bounces off someone standing.
- Heavy hits freeze both fighters for 60 ms, shake the screen along the
  blow, and ragdoll the victim until they land. Hard hits bounce off walls.
  A ragdoll lands flat on the top of whatever it meets (the highest
  platform it crosses, moving ones included), with no bounce: a 120 ms
  landing crouch, then back on its feet.
- Fall just past a ledge and you catch it (a second of invulnerability),
  your hands gripping the corner and your body swinging gently below them.
  Jump or up: a 220 ms mantle (chest up to the lip, a knee hooked over,
  weight forward, standing). `J`: a **ledge hop kick**, up over the lip boot
  first (16 damage to whoever is standing there), landing on top. Down: let
  go, with a small push, and that ledge won't catch you again until you
  land. Jump while holding away from the wall: leap off backwards.
- Hanging is no place to stall: once the second of invulnerability is up, a
  hit on the hands (a punch, a sweep, a stomp) does 1.3x damage
  (`LEDGE PUNISH!`) and knocks you off and down.
- The ground pound lands with a shockwave that pops up anyone standing
  close. The breakfall rolls you up with 8 invulnerable frames instead of
  bouncing on the floor.
- **Guard** (hold down on the ground): a fifth of the damage and no launch;
  the third blocked hit in a row breaks the guard. Raise it just as a punch
  lands and it's a **PARRY**: the attacker reels. A **grab** goes straight
  through a guard and throws them the other way.
- Hitting someone in the middle of their own attack is a **COUNTER** (+25%).
  The combo counter at the left edge counts your hits and damage; callouts
  pop over the fighters: `UPPERCUT!`, `PARRY!`, `GUARD BREAK!`, `THROW!`,
  `3x COMBO!`, and `CLUTCH REVERSAL!` when a fighter under 25% lands the K.O.
- **Health**: with two on the stage, the bars run across the top. With
  three or more, every fighter carries a small bar under their name: green
  over half, amber down to a quarter, crimson below (in Team Brawl its
  border is the team's colour).
- **Weapons** (when on): every 14-20 s a crate parachutes onto a platform.
  Walk over it (or `E`) to take the weapon; `J` uses it, `E` throws it.
  No need to wait for it to land: jump up to a falling crate and press `E`,
  or hit it with an aerial attack, and the parachute pops, the weapon is in
  your hands and you bounce up a little.
  Katana (5 fast, long slashes), Home-Run Bat (3 slow swings that send them
  across the arena), Laser Blaster (3 shots, with recoil), Bouncy Bomb
  (thrown: bounces twice, then blows everyone back).
- **Rage meter**: a thin gold line under every health bar fills as you hit (1.5x the damage) and get hit (1x). Full, or under 25 % health, and the Rage Art is ready (`J` + `K`, `V`, or `R` in Local 2P). A rare golden orb drops with the crates (about 1 in 8): touch it, in the air or on the ground, and the meter is full.
- **Series that never repeat** (the host's `Surprises: On`, the default): every round is a different arena (never one of the last two), with the spawn pairs dealt in a new order, and every round after the first brings a twist, shown top centre: **SHUFFLING LAVA** (any map's platforms alternate safe and molten every 4 s), **VOLATILE CRATES** (a drop every 4 s, weapon hits 1.4x harder), **OVERCHARGE** (1.3x speed, the Rage meter twice as fast), **PINBALL HAVOC** (violet bumpers in the middle: touch one and you're fired off it). Turn Surprises off to keep the chosen arena.
- **The balcony**: when you're out of a round you watch from a strip at the top, 55 px from the next fighter, out of the fight. Stamp the action: `9` CLUTCH, `0` PARRY, `-` CALCULATED. When two are left, `1` / `2` calls the winner; after the round it says who called it.
- **The Rage Art**: under 25 % health a fighter burns with red and gold
  wisps (RAGE: everything they land hits 15 % harder). `J` + `K` together
  (on a phone, the `RAGE` pill) unleashes it once a round: a flash, a surge
  of about 140 px (untouchable through it), and if it connects the two of
  them freeze while the camera closes in on three blows and an uppercut
  (35 damage, flat) that sends them flying. Everyone else fights on.
- **The climax clash**: both fighters under 25 % (or under 50 % when both
  are at match point), facing each other close up, attacking within 80 ms
  of each other: the game drops to 0.15x and the camera closes in. The
  first blow to connect wins it (the one whose hitbox went live first, not
  the one pressed first): a 100 ms freeze, a gold starburst and a deep
  stinger, and the loser flies backwards into the K.O. at full speed. If
  neither lands within 1.6 s, the moment passes.
- **The knockout.** Only the K.O. that decides it gets the cinematic: the
  last one standing (or the last team), and in a match only the blow that
  wins it (in the arcade, every stage's). Any other K.O. (one of several
  in a Last Stick Standing round, or a round that doesn't settle the match) is a 50 ms
  freeze for the two fighters involved, a burst and a floating `K.O.`,
  and everyone else fights on at full speed. With more than two fighters
  on the stage, ordinary hit-stop is local the same way, so nobody's fight
  stutters for someone else's. The deciding K.O., in order and never on
  top of each other: a 120 ms freeze with sparks, 1.2 s at 0.2x while the
  loser crumples (one
  bounce, dust, then lying still), letterbox bars slide in and the HUD
  steps aside, `K.O.!` springs onto the screen, then the round's result.
  When it ends the match: the **winner's card**, their figure in a victory
  loop, their name in their colour, `Rounds`, `Highest combo` and
  `Finishing move`, and `Returning to lobby in 3s...`.

## Modes and maps

| Mode | |
|---|---|
| **Winner Stays On** | Two fight, the rest queue (and vote on hazards, and send emojis). The loser goes to the back; the next comes in with a 2.5 s shield. First to 5 wins takes the match. Alone, you spar with a training bot. |
| **Last Stick Standing** | Everyone at once; last one standing wins the round. |
| **Crown Hunt** | A glowing crown: grab it and hold it for 1 point a second (first to 25). The carrier is marked and a step slower; any hit knocks it loose. Nobody loses health; fall off and you're back in 2 s. |
| **King of the Hill** | A capture zone that moves to a new platform every 15 s (it flashes a 3 s warning). Stand in it alone to score (first to 20); share it and it's contested. |
| **Juggernaut** | One player becomes a giant armoured boss (more health the more players there are, half the knockback); everyone else teams up against them. The role rotates every round. |
| **Team Brawl** | Red against Blue: everyone is dealt onto a side (again when the line-up changes), with the team's colour on their glow, name and health bar. No friendly fire (punches, throws, shots and bombs pass through teammates). The last side standing takes the round, and every member scores. If the sides are uneven (3 v 2, 2 v 1), the smaller one gets **Overdrive**: a gold aura, +30 % max health for each teammate it's short, a Rage meter that fills 25 % faster and 15 % less knockback. The winning squad stands on the podium together (`VICTORY: BLUE SQUAD — MK // FRIEND2`), figures pumping in step. |
| **Chrono Shift** | Everyone at once, while the stage's clock shifts: normal (4 s), then the matrix (6 s at 0.45x, with floaty jumps), then hyper drive (6 s at 1.45x), and round again, each announced (`⚡ CHRONO SHIFT: HYPER DRIVE!`). |
| **Floor Is Lava** | Everyone at once; every 30 s (3 s warning) every platform glows hot for 8 s: touch it and you're thrown up and burned. Stay up: double jumps, wall kicks, and landing a hit in the air gives your jump and air dash back. |
| **Bomb Tag** | One player carries a ticking bomb (20 s). Punch someone to pass it on. At zero it explodes: the carrier is out and everyone near is blown away. A new bomb goes to a survivor, until one is left. No health in this mode, only the bomb and the pit. |

| Map | |
|---|---|
| **Neon Rooftops** | Three rooftops over a drop. The middle bridge gives way after 4 s stood on, and comes back after 8. |
| **The Reactor Core** | Tiers above a floor that a beam sweeps every 18 s: three beeps and red stripes first. Get off the floor. |
| **Low-Gravity Asteroid** | 0.55x gravity, big floaty jumps, bumpers on both edges that fling you back across. A drop below. |
| **The Magma Foundry** | Two hover plates (one sliding, one rising and falling) over a pool of lava that rises and sinks; touch it and it throws you up, burning (12 damage), but in control: your double jump and air dash come back, and for 1.5 s you steer hard in the air (1.8x acceleration, 1.5x speed) to get back onto a platform. Hot platforms in Floor Is Lava throw you the same way. |
| **Magma Shuffle** | Nine platforms over a lava pool. Every 4 s half of them (never more than all but three) turn to lava: a 1.2 s warning first (pulsing amber border, sparks), then molten orange, which burns and launches you; the rest cool to safe basalt. Nothing shuffles during the countdown. |
| **Kinetic Foundry** | Two conveyor belts on the floor carry you towards the middle (150 px/s), where a violet pinball pillar throws back anyone slammed into it. The side walls break and regrow after 6 s, shown as a cyan wireframe blueprint with a scan line first. |
| **Fracture Sanctum** | Ten timber islands over an abyss: stand on one for 1.5 s and it shakes, breaks, and forms again 3 s later (fading in). Not during the countdown. |
| **Cyber Sky Train** | The roof of a speeding train: in the air the slipstream drags you backwards, and every 15 s (a flashing signal first) a tunnel mouth sweeps the roof at head height: guard (duck) under it or be knocked off. |
| **The Colosseum** | Flat and fair, with a stone pillar each side to bounce people off. Each pillar breaks after three bounces (and is rebuilt after 14 s). |

In the elimination modes the crowd votes every 45 s on a hazard for the next
15 s: Slippery Ice, Anvil Rain, Low Gravity or Giant Boxing Gloves (the host
can turn this off).

### Twist Cards, presets and the bleachers

- **Twist Cards**: between rounds, everyone (spectators too) gets 5 seconds
  to vote on one of three cards for the next round: Crate Rain, Low Gravity,
  One-Hit Golden Weapons, Bouncy Walls, Speed Boost, Shrinking Storm or
  Mystery Loadout. Tap a card, or press 1, 2, 3.
- **Host presets** (top of the match settings): **Family Chill** (gentler
  knockback, lots of crates, Twist Cards on), **Squad Brawl** (the balanced
  default) and **Competitive** (no weapons, hazards or twists).
- **Knocked out, or watching?** Call the winner of the last two (right calls
  in a row earn an 🔮 Oracle streak badge), and use **Bleacher Drop** every
  12 s to throw a crate or a banana peel onto the arena.
- A room that's full lets newcomers in as spectators. When a match ends, everyone goes back to the lobby; the host can
also end it early (Back to lobby).

## Netcode: built for bad college Wi-Fi

- The server simulates every room at a fixed **60 Hz** (the same step every
  time) and sends snapshots at 30 Hz. Fast bodies move in sub-steps of at most
  12 px, so a launch can never pass through a floor, pillar or wall.
- Snapshots go to the page as **binary deltas**: a keyframe, then only the
  fields that changed, quantized to 0.1 px. In a 9-fighter match that is
  about 2.5-3 KB/s per player instead of about 45 KB/s of JSON (94% less;
  `test/netcode.js` measures it). A phone whose connection is backed up is
  skipped and resynced with a fresh keyframe instead of falling further behind.
- Other players are drawn 60-120 ms in the past, adapting to how jittery the
  connection is, and extrapolated briefly if a packet is late, so 100-250 ms
  spikes look smooth. Your own fighter is drawn from the newest snapshot,
  predicted forward by half your ping and eased into place.
- **Silent reconnection**: each browser keeps a player token
  (`mk_player_token`). If the Wi-Fi drops or a phone locks, the page
  reconnects by itself and you're the same stickman with the same score
  (for up to 30 s). The dot at the top shows the connection: green, amber,
  red; hover or look beside it for the ping.
- The server pings every socket and drops ones that stopped answering, so
  vanished phones don't pile up.

## The desktop app

`src-tauri/` is a Tauri v2 app. It bundles the server and a Node runtime:
on launch it starts the server on a free port (3000 if it's free), shows the
game, and stops the server when you quit. The server also watches the app's
process, so it never outlives it, even if the app is killed.

```sh
npm run desktop:dev      # run it from source (needs Rust and the Tauri prerequisites)
npm run desktop:build    # build installers for this computer
```

**Releases and auto-updates.** Push a tag (`git tag v2.0.0 && git push --tags`)
and [`.github/workflows/release.yml`](.github/workflows/release.yml) builds
Windows, macOS and Linux installers into a draft GitHub Release with a signed
`latest.json`; installed apps check it on start and offer the update. One-time
setup:

1. `npx tauri signer generate -w ~/.tauri/stick-havoc.key` (keep the private key safe: never commit it).
2. In the repo's **Settings → Secrets and variables → Actions**, add
   `TAURI_SIGNING_PRIVATE_KEY` (the private key file's contents),
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, and `TAURI_UPDATER_PUBKEY` (the `.pub` file's contents).
3. Publish the draft release when the builds finish.

macOS builds are unsigned until Apple signing secrets are added, so the
first launch needs right-click → Open.

## Adding content

Modes, Twist Cards, maps and weapons are declarative registries, so new
content is one file:

| To add | Put | Shape |
|---|---|---|
| A game mode | a file in `shared/modes/` | `{key, name, blurb, goal?, respawn?, noDamage?, teams?, setup(ctx), tick(ctx, dt), hit(ctx, e), state(ctx)}` (see `crown.js`) |
| A Twist Card | a file in `shared/twists/` | `{key, name, icon, blurb, apply(world), tick?(world, dt)}` |
| A host preset | an entry in `shared/presets.js` | room settings plus world multipliers |
| A map | an entry in `MAPS` and `ARENAS` in `public/physics.js` | platforms, spawns, hazards (re-exported by `shared/maps/`) |
| A weapon | an entry in `KINDS` in `public/weapons.js` | frame data or a shot, and its drawing |

The server loads the registry folders when it starts; the page gets the names
from the server. Physics constants live in one place (`public/physics.js`),
shared by the server and the page.

## How it's built

| File | Does |
|---|---|
| `server.js` | The room manager: Express (the page, `/join/CODE`, `/api/rooms`, `/info`, `/healthz`), the WebSocket hub, heartbeats, the fixed 60 Hz clock, LAN or online mode, clean shutdown. |
| `server/room.js` | One room: its lobby and stations, matches and rounds, the queue, Bomb Tag, the votes and Twist Cards, registry modes, bots, the 1P arcade and sandbox, reconnection, spectators, and the binary delta snapshots. |
| `server/codes.js`, `server/feedback.js` | Room codes; the feedback box. |
| `shared/` | The wire codec and deltas (used by server and page), and the content registries: `modes/`, `twists/`, `presets.js`, `maps/`, `weapons/`. |
| `public/net.js`, `public/launcher.js`, `public/modes.js`, `public/pwa.js` | The connection (tokens, reconnect, ping); the launcher and room chip; the mode/Twist Card/bleacher HUD; the installable app and gesture lock. |
| `src-tauri/` | The desktop app. |
| `public/physics.js` | The simulation, shared with the browser: the maps, movement, platforms (one-way, crumbling, solid pillars), the moves and their frame data, juggles, wall bounces, ledges (the grip, the mantle, the hop kick), landing clamps, hit-stop, the climax clash, crates, the reactor beam, bumpers, explosions; and the stick-figure rig with its headgear. |
| `public/engine.js` | The browser: draws at 60 fps, interpolating between snapshots; the camera; particles, trails, ribbons, banners; keyboard, mouse and touch input. |
| `public/lobby.js` | The lobby room and its stations, the console's wall screen, the dummy's damage pops. |
| `public/hud.js`, `public/style.css` | The command bar, the input feed, the wardrobe drawer, the match panels, the vote. |
| `public/weapons.js` | The weapons: what each does, and how crates, weapons and shots look. |
| `public/bot.js` | The computer fighters: one brain, five styles (the arcade ladder, the training bot). |
| `public/touch.js` | The phone controls: the floating joystick, the thumb-arc buttons, vibration. |
| `public/audio.js` | Every sound made with the Web Audio API: no audio files. |
| `run.sh`, `run.bat` | One-click start for Linux/macOS and Windows. |

Nothing is loaded from the internet: the QR code is made by the server.

## Tests

```sh
npm test                    # the simulation, the key bindings, a whole session, then rooms/reconnects/bandwidth (test/netcode.js)
node test/shot.js OUT_DIR   # screenshots in headless Firefox, driven with real key presses
```
