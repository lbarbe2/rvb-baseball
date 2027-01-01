# Red vs Blue · Baseball

A team guessing game for friends and family. Everyone plays on their own phone.
This is the first of the planned minigames for the Red vs Blue party game.

## How a match goes

1. One person taps **Create a room** and shares the 4-letter code or invite link.
2. Everyone else opens the site, types their name and the code, and joins.
3. Players pick Red or Blue (the host can tap names to move people, or shuffle teams).
4. The host picks the number of rounds and the seconds to pick, then starts.
5. A coin flip in team colours picks who pitches first.
6. Each turn pairs one pitcher with one batter, drawn at random:
   - the **pitcher** drags a ball shadow anywhere inside the box;
   - the **batter** drags a level bat, shaped like a real one (long, slim, taped grip),
     whose green circle must stay inside the box;
   - neither sees the other's pick until the reveal: the pitcher winds up and throws, the
     bat's spot appears, and the camera zooms in on the exact spot where the ball arrived;
   - from round 2 on, a faint mark shows where your opponent put the ball or bat in the
     previous round.
7. Teammates who aren't pitching or batting can send quick tips to their own team with
   the 💬 button. The tips show as chat bubbles on their team's side, and the other team
   never sees them.
8. Sides switch once every player on both teams has had a turn. The smaller team
   repeats random players. Each half and each round draws new random pairs
   (the same rivals can meet again).

## Points

| What happens | Who scores | Points |
|---|---|---|
| Bat misses the ball | Pitcher's team | 3 |
| Most of the ball on the grey part of the bat | Batter's team | 1 |
| Most of the ball on the yellow sweet spot | Batter's team | 3 |
| Most of the ball on the green circle (home run) | Batter's team | 10 |

## Default rules to confirm

These fill gaps in the design and are easy to change in `js/geometry.js` and `js/engine.js`:

- **"Most of the ball"** means more than half of the ball's area. Green counts as part of
  yellow, and yellow as part of the bat, so a ball split between green and yellow still
  counts as a good hit.
- **Foul:** the ball touches the red edge or the red handle (where the hands grip, down to
  the knob) without being mostly on the rest of the bat. A foul gives no points to either
  side, and the next pair is up.
- **Timer:** 15 seconds to pick by default (host can set 5 to 60). If time runs out,
  the game uses where the player last left their shadow, or a random spot if they never moved it.
- The starter team pitches first in every round.
- With random guesses the bat touches the ball about half the time and scores about
  1 time in 4, so pitchers still score more points. Both teams pitch equally often, so it stays fair.

## How phones connect (no accounts)

The site is plain HTML and JavaScript, so it can be hosted for free (for example on GitHub Pages).
For online play it uses [PeerJS](https://peerjs.com): a free public matchmaking server
introduces the phones, then game messages go straight from phone to phone.
The host's phone runs the game, so the host needs to keep the game open during a match.
If the host leaves, the match ends. Other players who drop out can rejoin with the same
link and keep their place. PeerJS also provides free relay servers for networks that block
direct connections.

**Play against bots** works on one phone with no internet needed once the page is open. The host of an online room can also tap **Add a bot** to fill out the teams.

## Run it on a computer

Any static web server works, for example:

```
cd baseball-game
python3 -m http.server 8000
```

Then open http://localhost:8000. (Opening `index.html` directly from disk won't work,
because browsers block JavaScript modules loaded from files.)

## Tests

```
node test/run.mjs          # rules, pairings and full matches with simulated players
node test/online-mock.mjs  # online connection code against a stand-in for PeerJS
JSDOM_DIR=<folder with node_modules/jsdom> node test/ui-smoke.mjs   # plays a practice match through the screens
```

## Files

- `index.html`, `css/style.css`: page and look
- `js/geometry.js`: bat, ball and scoring zones
- `js/engine.js`: match rules and flow (runs on the host)
- `js/protocol.js`: messages between host and phones, and computer players
- `js/net.js`: connections (PeerJS online, in-page for the host and practice)
- `js/render.js`: drawing and animations
- `js/app.js`: screens and controls
- `js/vendor/peerjs.min.js`: PeerJS 1.5.4 (MIT licence)

## Sizes compared with real baseball

A real strike zone is about 17 in wide (the width of home plate) and about 2 ft tall.
A bat is usually 33-34 in long with a barrel up to 2.6 in thick, and the ball is about 2.9 in across.
The game bat follows a real bat's shape: long and slim, with a long straight taper down
to a taped grip and a small knob. Its barrel is kept just wider than the ball so the green
circle fits inside the yellow sweet spot. The box is small next to the bat, as in real life.
