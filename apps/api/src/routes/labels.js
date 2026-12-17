import { commandHandler, scopes } from './command-route.js';
import { labelSummaries } from '../read-models/views.js';

/** F3: štítky účtu (seznam s počty), přejmenování a smazání napříč projekty. */
export default async function labelRoutes(app) {
  const { db } = app.mongo;
  const scope = scopes(db);
  const guarded = { preHandler: app.requireUser };

  app.get('/api/labels', guarded, async (request) => ({
    labels: await labelSummaries(db, request.userId),
  }));
  // `:name` = štítek (Unicode v cestě); nový název v těle (`newName`).
  app.patch('/api/labels/:name', guarded, commandHandler(app, 'label.rename', scope.label));
  app.delete('/api/labels/:name', guarded, commandHandler(app, 'label.delete', scope.label));
}
