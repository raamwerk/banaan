// Local development without any Cloudflare account: runs the Worker with a local D1
// (wrangler dev --local, port 8787) and the Angular dev server (port 4200, proxies /api).
import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const procs = [
  spawn('pnpm', ['--filter', '@banaan/server', 'run', 'migrate:local'], { stdio: 'inherit', shell: isWin }),
];
procs[0].on('exit', (code) => {
  if (code !== 0) process.exit(code ?? 1);
  procs.push(spawn('pnpm', ['--filter', '@banaan/server', 'run', 'dev'], { stdio: 'inherit', shell: isWin }));
  procs.push(spawn('pnpm', ['exec', 'ng', 'serve'], { stdio: 'inherit', shell: isWin }));
});
const stop = () => {
  for (const p of procs) p.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
