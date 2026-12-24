# Adding a new game to the Pookie homepage

Follow these steps whenever you add a new game. Change only what a step asks for.

## Project layout
    pookie/
      index.html          homepage (carousel, filters, grid)
      games.js            list of games the homepage reads
      hub-three.min.js    three.js r149, do not edit
      <game-folder>/      index.html, style.css, game scripts

## Rules
- The site runs offline by double-click (file://): no CDNs, web fonts, `fetch` of local files or ES modules.
- Every game page needs a back link to `../index.html`.
- Do not redesign `index.html`, rename its ids or edit other games' entries.

## 1. Add the entry in games.js
Open `games.js`, copy an existing entry and keep the same field names and structure. Set:
- title and a one or two sentence description
- the play path, relative to the homepage, e.g. `my-game/index.html`
- players
- tags, which choose the game type (see below)
- status: copy a playable game's value. A status containing "soon", "next", "lock" or "plan" hides the game.

## 2. Check the game type
The homepage tests tags + title in this order and takes the first match:

| Type   | Matches                    |
|--------|----------------------------|
| racing | rac, airborne, driv        |
| cards  | card, trick, bluff         |
| dice   | dice                       |
| board  | board, tile, chess, ludo   |
| arcade | everything else            |

These are plain substring matches ("brace" counts as racing), so check the result.

For a new type, add one line to `W` in `index.html`, above `arcade` (which must stay last):
`puzzle:['Puzzle','#ff9df0','🧩',/puzzle/],`

## 3. Give the game its own 3D model
Inside `model(g)` in `index.html`, add a branch before the generic ones, matched by title:

    if(/my game/.test(n)){ /* shapes */ base=0; }
    else if(cards){ ...existing code... }

Helpers (they add to the floating `toy` group):
- `slab(width,height,depth,radius,colour,x,y,z)`: rounded box
- `ball(radius,colour,x,y,z)`
- `cyl(topRadius,bottomRadius,height,colour,x,y,z)`
- `card(face(rank,suit), position)`: position is -1, 0 or 1
- `add(geometry,colour,x,y,z)`: any three.js geometry

Use the game's own colours from its `style.css`. Keep the model within about 1.8 wide and 1.3 tall, centred on 0,0,0. Use rounded shapes and smooth segment counts. `base` is the resting turn in radians; do not add continuous spinning.

Grid thumbnails are rendered automatically from this model. To give the game its own thumbnail background, add a case to `backdrop(g)` in `index.html`.

## 4. Test
Double-click `index.html` and confirm that the game shows in the carousel and grid, its type filter and search find it, Play opens it, the back link returns, and the browser console has no errors.
