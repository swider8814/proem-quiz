// Takt dla symulatora graczy (#162). Timery w Web Workerze nie są tak mocno spowalniane jak w karcie w tle.
const ctx = self as unknown as { postMessage(m: unknown): void };
setInterval(() => ctx.postMessage(0), 50);
