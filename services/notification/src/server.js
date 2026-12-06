
import app from "./app.js";
import { config } from "./config.js";

const server = app.listen(config.port, config.host, () => {
  console.log(
    `${config.serviceName} running at http://${config.host}:${config.port}`
  );
});

server.on("error", (error) => {
  console.error("Notification Service startup error:", error);
  process.exit(1);
});

function shutdown(signal) {
  console.log(`${signal} received. Shutting down Notification Service...`);

  server.close((error) => {
    if (error) {
      console.error("Shutdown error:", error);
      process.exitCode = 1;
      return;
    }

    console.log("Notification Service stopped.");
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
