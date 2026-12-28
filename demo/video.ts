// Turns the browser recording into a 720p MP4, fast-forwarding the long waits.
import { execFileSync } from 'node:child_process';

export type Span = [start: number, end: number];
const SPEED = 8;

export function encode(source: string, out: string, waits: Span[]) {
  const parts: string[] = [];
  let from = 0;
  const cut = (start: number, end: number | null, speed: number) => {
    if (end !== null && end - start < 0.1) return;
    const range = `trim=start=${start.toFixed(2)}${end === null ? '' : `:end=${end.toFixed(2)}`}`;
    parts.push(`[0:v]${range},setpts=(PTS-STARTPTS)/${speed}[v${parts.length}]`);
  };
  for (const [start, end] of waits) {
    // Short waits play at normal speed, and long ones keep a second either side.
    if (end - start < 6) continue;
    cut(from, start + 1, 1);
    cut(start + 1, end - 1, SPEED);
    from = end - 1;
  }
  cut(from, null, 1);
  const graph = `${parts.join(';')};${parts.map((_, i) => `[v${i}]`).join('')}concat=n=${parts.length}:v=1,fps=30,scale=1280:720,format=yuv420p[v]`;
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', source, '-filter_complex', graph, '-map', '[v]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-movflags', '+faststart', out,
  ], { stdio: 'inherit' });
}
