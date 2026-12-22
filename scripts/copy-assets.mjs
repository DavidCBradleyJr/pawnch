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
