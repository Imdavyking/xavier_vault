// Turns the browser recording into a 720p MP4, fast-forwarding the long waits and adding the voice.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';

export type Span = [start: number, end: number];
/** A voice clip and the moment in the recording where it starts. */
export interface Voice { file: string; at: number }
const SPEED = 8;

/** The stretches to speed up: short waits play normally, long ones keep a second either side. */
const fast = (waits: Span[]): Span[] => waits.filter(([a, b]) => b - a >= 6).map(([a, b]) => [a + 1, b - 1]);

/** Where a moment of the recording lands in the finished video. */
export function outputTime(t: number, waits: Span[]) {
  return fast(waits).reduce((out, [a, b]) => out - Math.max(0, Math.min(t, b) - a) * (1 - 1 / SPEED), t);
}

const ffmpeg = (args: string[]) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });

export function encode(source: string, out: string, waits: Span[], voices: Voice[] = []) {
  const parts: string[] = [];
  let from = 0;
  const cut = (start: number, end: number | null, speed: number) => {
    if (end !== null && end - start < 0.1) return;
    const range = `trim=start=${start.toFixed(2)}${end === null ? '' : `:end=${end.toFixed(2)}`}`;
    parts.push(`[0:v]${range},setpts=(PTS-STARTPTS)/${speed}[v${parts.length}]`);
  };
  for (const [start, end] of fast(waits)) {
    cut(from, start, 1);
    cut(start, end, SPEED);
    from = end;
  }
  cut(from, null, 1);
  const graph = `${parts.join(';')};${parts.map((_, i) => `[v${i}]`).join('')}concat=n=${parts.length}:v=1,fps=30,scale=1280:720,format=yuv420p[v]`;
  const silent = voices.length ? `${out}.silent.mp4` : out;
  ffmpeg(['-i', source, '-filter_complex', graph, '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-movflags', '+faststart', silent]);
  if (!voices.length) return;

  // A second pass lays the voice over the finished picture; ffmpeg fails if one graph does both.
  const seconds = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', silent], { encoding: 'utf8' }).trim();
  const mix = voices.map((v, i) => `[${i + 1}:a]aresample=48000,adelay=${Math.round(outputTime(v.at, waits) * 1000)}:all=1[a${i}]`).join(';')
    + `;${voices.map((_, i) => `[a${i}]`).join('')}amix=inputs=${voices.length}:normalize=0,apad=whole_dur=${seconds},atrim=end=${seconds}[a]`;
  ffmpeg([
    '-i', silent, ...voices.flatMap((v) => ['-i', v.file]), '-filter_complex', mix,
    '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out,
  ]);
  rmSync(silent);
}
