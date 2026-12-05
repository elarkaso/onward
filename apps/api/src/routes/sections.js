import { commandHandler, scopes } from './command-route.js';

/** Oddíly: UC-10, UC-12, UC-13, N16 archivace. (Založení oddílu je v projects.js.) */
export default async function sectionRoutes(app) {
  const scope = scopes(app.mongo.db);
  const guarded = { preHandler: app.requireUser };
  const rename = commandHandler(app, 'section.rename', scope.section('id'));
  const collapse = commandHandler(app, 'section.collapse', scope.section('id'));

  // Jedna cesta, dva příkazy: `{collapsed}` je předvolba, `{name}` přejmenování.
  app.patch('/api/sections/:id', guarded, (request, reply) =>
    request.body && 'collapsed' in request.body ? collapse(request, reply) : rename(request, reply),
  );
  app.post(
    '/api/sections/:id/move',
    guarded,
    commandHandler(app, 'section.move', scope.section('id')),
  );
  // N16: archivace a obnovení oddílu.
  app.post(
    '/api/sections/:id/archive',
    guarded,
    commandHandler(app, 'section.archive', scope.section('id')),
  );
  app.post(
    '/api/sections/:id/restore',
    guarded,
    commandHandler(app, 'section.restore', scope.section('id')),
  );
  app.delete(
    '/api/sections/:id',
    guarded,
    commandHandler(app, 'section.delete', scope.section('id')),
  );
}
