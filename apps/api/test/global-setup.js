import { randomBytes } from 'node:crypto';
import { MongoDBContainer } from '@testcontainers/mongodb';

/**
 * Spustí skutečnou MongoDB v Dockeru (single-node replica set, takže fungují
 * transakce) a předá adresu testům přes `inject('mongoUrl')`.
 * TS8: MongoDB běží s přístupovými právy (uživatel root, heslo nové pro každý běh; kontejner
 * dostane `--keyFile`), takže testy ověřují stejné připojení s přihlášením jako produkce.
 * @param {import('vitest/node').TestProject} project
 */
export default async function setup(project) {
  const password = randomBytes(16).toString('hex');
  const container = await new MongoDBContainer('mongo:8.0')
    .withUsername('root')
    .withPassword(password)
    .start();
  // Bez databáze a parametrů: testy přidají `/<db>?directConnection=true&authSource=admin` (helpers.js).
  project.provide(
    'mongoUrl',
    `mongodb://root:${password}@${container.getHost()}:${container.getMappedPort(27017)}`,
  );
  // TS5: test záloh pouští kontejner `ops/backup` ve stejné síti (localhost:27017 = tahle MongoDB).
  project.provide('mongoContainerId', container.getId());
  return async () => container.stop();
}
