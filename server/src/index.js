import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { createDatabase } from "./db/database.js";

const env = loadEnv();
const db = createDatabase(env.dbPath);
const app = createApp({ db, env });

app.listen(env.port, () => {
  console.log(`Server running on port ${env.port}`);
});
