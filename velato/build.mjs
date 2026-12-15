// node velato/build.mjs [motif id]  → velato/midi/<ジャンル>.mid を書き出す
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const { compile } = await server.ssrLoadModule('/velato/velato.ts');
const { STYLES } = await server.ssrLoadModule('/src/data.ts');
mkdirSync('velato/midi', { recursive: true });
for (const style of Object.keys(STYLES)) {
  const { midi, notes } = compile(style, process.argv[2]);
  writeFileSync(`velato/midi/${style}.mid`, midi);
  console.log(`velato/midi/${style}.mid  ${notes.length} 音`);
}
await server.close();
