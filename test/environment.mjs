import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const readSource = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

globalThis.hashwasm = createRequire(import.meta.url)('../vendor/argon2.umd.min.js');

const SERVER = process.env.SERVER || 'http://localhost:8099';

const PASSWORD = 'correct horse battery staple';

export { PASSWORD, SERVER, readSource };
