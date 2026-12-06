import { copyFile, cp } from 'node:fs/promises';

const path = (relative) => new URL(relative, import.meta.url);
await cp(path('./public/'), path('./dist/'), { recursive: true });
for (const extension of ['mjs', 'wasm']) {
  await copyFile(
    path(`./node_modules/highs/build/highs.${extension}`),
    path(`./dist/optimizer/highs-1.16.0.${extension}`),
  );
}
await copyFile(path('./node_modules/highs/LICENSE'), path('./dist/optimizer/highs-LICENSE.txt'));
