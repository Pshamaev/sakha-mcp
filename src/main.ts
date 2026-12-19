import { closeMcp, server } from "./http.js";
import { getStore } from "./data.js";
import { suggest } from "./words.js";
import { loadMetrics, saveMetrics, snapshot } from "./metrics.js";
import { SERVER_NAME, SERVER_VERSION } from "./server.js";

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "0.0.0.0";

const METRICS_FILE = process.env.METRICS_FILE?.trim() || undefined;
loadMetrics(METRICS_FILE);

const t0 = Date.now();
getStore();
suggest("саха");
console.log(`data loaded in ${Date.now() - t0} ms`);

server.listen(PORT, HOST, () => console.log(`${SERVER_NAME} ${SERVER_VERSION} listening on http://${HOST}:${PORT}/mcp`));
setInterval(() => console.log("counters", JSON.stringify(snapshot().counters)), 60 * 60_000).unref();
setInterval(() => saveMetrics(METRICS_FILE), 5 * 60_000).unref();

const stop = () => {
  saveMetrics(METRICS_FILE);
  server.close();
  void closeMcp().finally(() => process.exit(0));
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
