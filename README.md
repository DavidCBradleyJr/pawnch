# Pawnch

3D chess in the browser, where every capture is a fight. Pick up the pieces with your hand in front of a webcam, or with a mouse, a finger or the keyboard. Play the computer, or a friend over a direct peer-to-peer connection.

It is a static site. There is no server to run, no account and no API key.

## Run it

You need Node 22.12 or newer.

```sh
npm install
npm run dev        # http://localhost:5173
```

```sh
npm test           # rules, input, hand tracking, computer opponent, fights, online play
npm run e2e        # the real game in Chrome, including two windows playing each other
npm run build      # the finished site, in dist/
```

`npm run e2e` uses Playwright's browser (`npx playwright install chromium`) or the Chrome named in `CHROME_PATH`.

The hand camera needs `https` or `localhost`. To try it on a phone, deploy the site first.

## Deploy it for free

**GitHub Pages.** In the repository, open Settings > Pages and set the source to **GitHub Actions**. The workflow in `.github/workflows/ci.yml` tests, builds and publishes every push to `main`. Run it once by hand from the Actions tab if you switched Pages on after the last push.

**Anywhere else.** Upload `dist/` to any static host, such as Cloudflare Pages or Netlify. Build command `npm run build`, output folder `dist`. Paths are relative, so a subfolder works too.

## Play

| | Pick up and put down | Also |
|---|---|---|
| Hand | Pinch, move, open your fingers. Rest your elbow on the desk. | Three grab styles and a 15-second calibration, in settings |
| Mouse | Drag, or click a piece and then a square | Drag empty space to orbit, scroll to zoom |
| Touch | Drag, or tap a piece and then a square | Two fingers to zoom |
| Keyboard | Arrow keys and Enter, Escape to let go | Any key skips a fight |

In the last moment of a fight, swipe to land the blow yourself. It is only for show. A tap, a key or a pinch skips the fight.

Press the `` ` `` key for the debug panel: frame rate, tracking rate, pinch value and connection state.

## Your camera

The camera starts only when you choose hand mode, and stops when you leave it. Frames are read on your device and thrown away. In an online game your opponent receives 21 points describing your hand, never a picture. Saved clips film the board only.

## Playing online

One player creates a room and shares the link. [Trystero](https://github.com/dmotz/trystero) introduces the two browsers through public Nostr relays, and after that they talk to each other directly. Each side checks every move with the rules, and compares positions afterward. A refresh or a dropped connection picks the game up where it was.

About one pair of networks in ten blocks direct connections. A TURN relay fixes that, and it is optional:

1. In the Cloudflare dashboard, create a TURN key under Realtime.
2. Deploy the small function in `serverless/turn-worker.js`:
   ```sh
   npx wrangler deploy serverless/turn-worker.js --name pawnch-turn --compatibility-date 2026-01-01 --var ALLOWED_ORIGIN:https://YOUR-SITE
   npx wrangler secret put TURN_KEY_ID --name pawnch-turn
   npx wrangler secret put TURN_KEY_API_TOKEN --name pawnch-turn
   ```
3. Build with `VITE_TURN_ENDPOINT` set to the function's address. For GitHub Pages, add it as a repository variable.

The function hands out credentials that expire after two hours. The secret stays inside it. Any other TURN service works if your endpoint returns `{"iceServers": [...]}`.

## How the code is laid out

| Folder | Job |
|---|---|
| `src/core` | The game, on top of chess.js, plus clocks and settings. The only source of truth. |
| `src/input` | One stream of hover, grab, move, release and cancel, from every device |
| `src/hand` | Camera, tracking worker, smoothing, pinch, calibration, silhouette |
| `src/render` | Three.js stage, board, pieces, markers, effects |
| `src/anim` | Fights: the parts, how they are chosen, and the camera |
| `src/npc` | Stockfish worker and how each level picks its move |
| `src/net` | Online protocol and rooms |
| `src/audio`, `src/clip`, `src/ui` | Sound, video clips, screens |

Animations read the game and never write to it. Skipping or turning off fights changes nothing else.

**Swap in your own models.** Put a rigged GLB in `public/models/` and name it in `GLB_OVERRIDES` in `src/render/pieces/factory.ts`. The comment there lists what it needs.

## Licenses

Pawnch is free software under the [GNU General Public License, version 3](LICENSE) or later.

| Library | Version | License |
|---|---|---|
| [Stockfish.js](https://github.com/nmrugg/stockfish.js), lite single-threaded build of [Stockfish](https://stockfishchess.org) | 19.0.2 | GPL-3.0 |
| [Three.js](https://github.com/mrdoob/three.js) | 0.188.0 | MIT |
| [chess.js](https://github.com/jhlywa/chess.js) | 1.4.0 | BSD-2-Clause |
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) and its hand landmark model | 1.5.0 | Apache-2.0 |
| [Trystero](https://github.com/dmotz/trystero) | 0.27.0 | MIT |
| [noble-secp256k1](https://github.com/paulmillr/noble-secp256k1), used by Trystero | see lockfile | MIT |
| [Archivo](https://github.com/Omnibus-Type/Archivo) typeface | 5.3.1 | OFL-1.1 |

Full texts ship with the game in `THIRD_PARTY.txt`. The figures, arena, animations and sounds are generated by this project's own code.
