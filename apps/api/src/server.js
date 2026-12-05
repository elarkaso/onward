import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { connectMongo, ensureIndexes } from './db/mongo.js';

const config = loadConfig();
const mongo = await connectMongo(config.mongoUrl);
await ensureIndexes(mongo.db);

const app = await buildApp({ mongo, config, logger: { level: config.logLevel } });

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
