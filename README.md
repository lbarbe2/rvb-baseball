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
   - the **batter** drags a level bat whose green circle must stay inside the box;
   - neither sees the other's pick until the reveal animation.
7. Sides switch once every player on both teams has had a turn. The smaller team
   repeats random players. Each half and each round draws new random pairs
   (the same rivals can meet again).

## Points

| What happens | Who scores | Points |
|---|---|---|
| Bat misses the ball | Pitcher's team | 3 |
| Most of the ball on the grey bat | Batter's team | 1 |
| Most of the ball on the yellow sweet spot | Batter's team | 3 |
| Most of the ball on the green circle (home run) | Batter's team | 10 |

## Default rules to confirm

These fill gaps in the design and are easy to change in `js/geometry.js` and `js/engine.js`:

- **"Most of the ball"** means more than half of the ball's area. Green counts as part of
  yellow, and yellow as part of the bat, so a ball split between green and yellow still
  counts as a good hit.
- **Foul:** the ball touches the red edge (or the bat) without being mostly on the bat.
  The same pair goes again. **Two fouls in a row count as a miss** (pitcher's team +3).
- **Timer:** 15 seconds to pick by default (host can set 5 to 60). If time runs out,
  the game uses where the player last left their shadow, or a random spot if they never moved it.
- The starter team pitches first in every round.
- With random guesses the bat misses about 4 times in 5 and scores about 1 time in 15,
  so pitchers score most points. Both teams pitch equally often, so it stays fair.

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
