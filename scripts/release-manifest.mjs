import { readFile } from 'node:fs/promises';
import { signUpdate } from './sign-update.mjs';
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const { UPDATE_PUBLIC_KEY } = await import('../src/main/updates/public-key.ts');
await signUpdate('release', version, process.env.SUIJIAN_UPDATE_SIGNING_KEY, UPDATE_PUBLIC_KEY);
