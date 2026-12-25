// Runs the API, keeper, strategist and Sentinel, each as its own process.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const children = ['api', 'keeper', 'sentinel', 'strategist'].map((name) =>
  spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL(`./${name}.ts`, import.meta.url))], {
    stdio: 'inherit',
  }),
);
const stop = () => children.forEach((c) => c.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
children.forEach((c) => c.on('exit', (code) => { if (code) { stop(); process.exitCode = code; } }));
