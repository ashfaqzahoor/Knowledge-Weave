import { createApp } from "./app/create-app.js";
import { parseEnvironment } from "./config/env.js";

const environment = parseEnvironment(process.env);
const app = await createApp({ environment });

const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
  app.log.info({ signal }, "Shutting down");
  await app.close();
  process.exit(0);
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ host: environment.API_HOST, port: environment.API_PORT });
} catch (error) {
  app.log.fatal({ err: error }, "API failed to start");
  process.exit(1);
}
