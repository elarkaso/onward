import { MongoDBContainer } from '@testcontainers/mongodb';

/**
 * Spustí skutečnou MongoDB v Dockeru (single-node replica set, takže fungují
 * transakce) a předá adresu testům přes `inject('mongoUrl')`.
 * @param {import('vitest/node').TestProject} project
 */
export default async function setup(project) {
  const container = await new MongoDBContainer('mongo:8.0').start();
  project.provide('mongoUrl', container.getConnectionString());
  return async () => container.stop();
}
