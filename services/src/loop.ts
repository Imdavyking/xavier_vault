export function loop(name: string, seconds: number, step: () => Promise<void>) {
  const run = async () => {
    try {
      await step();
    } catch (error) {
      console.error(`[${name}]`, (error as Error).message);
    }
    setTimeout(run, seconds * 1000);
  };
  console.log(`[${name}] running every ${seconds}s`);
  void run();
}
