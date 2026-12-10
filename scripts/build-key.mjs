#!/usr/bin/env node
// Cache key for the compiler builds: the lock fields that change build output
// (sources, tools, container). Harness and action pins are deliberately excluded,
// so bumping a test dependency never discards a 70-minute native build.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const lock = JSON.parse(readFileSync(new URL('../lock/inputs.json', import.meta.url), 'utf8'));
console.log(createHash('sha256').update(JSON.stringify([lock.sources, lock.tools, lock.containers])).digest('hex'));
