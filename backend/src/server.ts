import { env } from "./config/env.js";
import { createApp } from "./app.js";

const app = createApp();
const host = process.env.HOST || "0.0.0.0";

app.listen(env.port, host, () => {
  console.log(`${env.appName} Express API listening on http://${host}:${env.port}`);
});
