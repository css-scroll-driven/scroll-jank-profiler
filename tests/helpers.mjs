import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Load a committed JSON fixture.
 *
 * @param {string} name File name inside `tests/fixtures/`.
 * @returns {unknown} Parsed fixture contents.
 */
export function fixture(name) {
  return JSON.parse(readFileSync(join(here, 'fixtures', name), 'utf8'));
}
