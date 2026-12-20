/**
 * Runs the minds that live outside the tick, side by side: the designer
 * (designer.mjs) and the thinker (thinker.mjs). If either stops, this stops
 * too, so the platform restarts both.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

for (const name of ['designer.mjs', 'thinker.mjs']) {
  const child = spawn(process.execPath, [fileURLToPath(new URL(name, import.meta.url))], { stdio: 'inherit' });
  child.on('exit', (code) => {
    console.error(`[minds] ${name} stopped (code ${code}): stopping`);
    process.exit(code ?? 1);
  });
}
