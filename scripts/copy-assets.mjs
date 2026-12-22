// Copies the self-hosted engine, hand-tracking runtime and licences out of
// node_modules into public/, so the built site makes no third-party requests.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const MODEL_SHA = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1';
const MODEL = 'public/models/hand_landmarker.task';

const copies = [
  ['node_modules/stockfish/bin/stockfish-19-lite-single.js', 'public/engine/stockfish-19-lite-single.js'],
  ['node_modules/stockfish/bin/stockfish-19-lite-single.wasm', 'public/engine/stockfish-19-lite-single.wasm'],
  ['node_modules/stockfish/Copying.txt', 'public/engine/COPYING.txt'],
  ...['vision_wasm_internal', 'vision_wasm_module_internal'].flatMap((n) =>
    ['js', 'wasm'].map((ext) => [`node_modules/@mediapipe/tasks-vision/wasm/${n}.${ext}`, `public/mediapipe/${n}.${ext}`]),
  ),
  ['node_modules/@mediapipe/tasks-vision/LICENSE', 'public/mediapipe/LICENSE.txt'],
  ['LICENSE', 'public/LICENSE.txt'],
];

await mkdir('public/engine', { recursive: true });
await mkdir('public/mediapipe', { recursive: true });
await mkdir('public/models', { recursive: true });
for (const [from, to] of copies) await cp(from, to);

if (!existsSync(MODEL)) {
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`Could not download the hand model: HTTP ${res.status}`);
  await writeFile(MODEL, Buffer.from(await res.arrayBuffer()));
}
const sha = createHash('sha256').update(await readFile(MODEL)).digest('hex');
if (sha !== MODEL_SHA) throw new Error(`Hand model checksum mismatch: ${sha}`);

// Full licence texts of everything that ships in the build.
const texts = await Promise.all([
  ['Three.js (MIT)', 'node_modules/three/LICENSE'], ['chess.js (BSD-2-Clause)', 'node_modules/chess.js/LICENSE'], ['Trystero (MIT)', 'node_modules/trystero/LICENSE'],
  ['noble-secp256k1 (MIT), used by Trystero', 'node_modules/@noble/secp256k1/LICENSE'], ['MediaPipe Tasks Vision (Apache-2.0)', 'node_modules/@mediapipe/tasks-vision/LICENSE'],
  ['Archivo typeface (OFL-1.1)', 'node_modules/@fontsource-variable/archivo/LICENSE'], ['Stockfish.js (GPL-3.0)', 'node_modules/stockfish/Copying.txt'],
].map(async ([name, file]) => `${'='.repeat(78)}\n${name}\n${'='.repeat(78)}\n\n${await readFile(file, 'utf8')}\n`));
await writeFile('public/THIRD_PARTY.txt', texts.join('\n'));
