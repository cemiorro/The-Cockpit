# The Cockpit 🐓🌵

Rooster brawl party game for 2–8 phones. Dirt fighting pit in the Mexican desert, crowd in the cuck stand.

## Run on Render (free)
1. Upload these files to a new GitHub repo (server.js, package.json, public/ at the top level).
2. Render → New → Web Service → connect the repo.
3. Build command: `npm install` · Start command: `node server.js` · Plan: Free.
4. Share the Render link. One person taps **Create a pit**, everyone else scans the QR code or types the 4-digit code.

## How to play
- Hold your phone upright. Left thumb: drag to move, **flick fast to dodge** (a quick sidestep where hits can't touch you).
- 🐓 **PECK**: tap = quick peck with a little lunge forward (free). Hold = spin attack that hits everyone around you (uses stamina).
- 🪶 **WING**: tap = wing slash toward the nearest rooster. Swipe left or right on it to slash that side. Knocks roosters sideways.
- 🦶 **KICK**: tap = hard kick (uses the leg nearest the closest rooster). Hold = claw dash: launch forward with your wings and rake with your claws. Land on a rooster for a spur kick.
- 🛡️ **BLOCK**: hold to guard (you take a quarter of the damage but barely move). Press it right as a hit lands to **parry**: no damage and the attacker is stunned.
- **Stamina** (yellow bar): wing slashes, kicks, dashes and dodges use it. Blocked hits drain it, and if it runs out while blocking your guard breaks. Pecks are free.
- Numbers pop up showing how much HP each hit took (🛡️ = blocked).
- Keyboard: arrows/WASD move, J peck, R spin, Q/E wing left/right, K kick, Space dash, L block, Shift dodge, F special
- ⭐ **SPECIAL**: the purple meter fills mostly when you GET hit (a little when you land hits), so the rooster that's losing gets a comeback. When it's full, a glowing button appears in the middle of the four. Pick your special in the lobby: 🌪️ Tornado, 🔥 Fireball, ⚡ Thunder Stomp, 🪶 Feather Storm or 👡 La Chancla.
- 😎 **Emotes** (button above the controls): cock-a-doodle-doo, dance, flex, laugh, strut, and take a dump (leaves a pile; step in it and you slip). Works for roosters and for the cuck stand.
- The pit size matches the number of roosters: small for 2, biggest for 7–8.
- Slamming into the pit wall hard hurts.
- 0 HP = plucked. You go sit in the cuck stand and watch.
- After 60 seconds it's ¡CALOR!: the desert sun drains everyone's HP, so rounds always end.
- Points: +1 for every rooster you outlast, +2 for winning the round.
- Joining late or choosing Watch puts you in the cuck stand. Tap "Fight next round" to get in.

## Game modes
- 🏆 **Last standing**: last rooster alive wins the round.
- 🪅 **Piñata Party**: 90-second rounds. A piñata hangs in the middle: +1⭐ per hit, +10⭐ for the hit that breaks it, then grab the candy (+3⭐ each). Knocking out a rooster is +5⭐, and knocked-out roosters respawn after 3 seconds. Most stars wins. A new, tougher piñata appears after each break.

## Your look
In the lobby, pick your rooster's feather colour, tail colour and hat (sombrero, charro, cowboy, crown, top hat, bandana, hard hat, chef, party, propeller, viking, traffic cone or luchador mask). Then on the Mexican tab, pick how you look sitting in the cuck stand: hat, poncho design, colours and skin tone. Your choices are saved on your phone.

## Music
A random mariachi tune (5 originals) plays during each fight. Tap 🎺 at the top to mute.

## Betting from the crowd
- Everyone starts with $100. Anyone in the cuck stand (watchers, late joiners, knocked-out fighters) can bet.
- Tap a rooster in the pit (or on the board in the top-left) to bet on it, then tap the pit to throw $1 at that spot. Hold to keep throwing.
- Every $1 thrown is a $1 bet on the rooster you picked. The board shows the live payout ratio for each rooster, and it moves as money comes in.
- Coins that land on a rooster bonk it a little (no damage). Every coin piles up in the dirt and builds hills that roosters slide down.
- Whoever backed the winner splits the whole pot by how much they put in. If nobody backed the winner, the pot carries over to the next round.
- Broke at the start of a round? You get a $10 bailout.

Run locally: `npm install && npm start`, then open http://localhost:3000
