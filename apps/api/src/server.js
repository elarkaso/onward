import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { runMigrations } from './db/migrations.js';
import { connectMongo, ensureIndexes } from './db/mongo.js';

const config = loadConfig();
const mongo = await connectMongo(config.mongoUrl);
const app = await buildApp({ mongo, config, logger: { level: config.logLevel } });

// TS19: nejdřív migrace dat, potom indexy (nový unikátní index může potřebovat opravená data).
// Obojí před `listen`, API běží v jedné instanci.
await runMigrations(mongo.db, { log: app.log });
await ensureIndexes(mongo.db);

// TS4: otevřená registrace na veřejném serveru = účet si založí kdokoli.
if (config.production && config.registration === 'open') {
  app.log.warn(
    'Registration is open to anyone (REGISTRATION=open). Use REGISTRATION_CODE or REGISTRATION=closed unless this is intended.',
  );
}

// Korektní ukončení (docker stop, Ctrl+C): dokončit požadavky, zavřít DB.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    await app.close();
    await mongo.client.close();
    process.exit(0);
  });
}

await app.listen({ port: config.port, host: config.host });
