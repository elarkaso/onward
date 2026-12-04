import { commandHandler, scopes } from './command-route.js';

/** Oddíly: UC-10, UC-12, UC-13. (Založení oddílu je v projects.js.) */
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
  app.delete(
    '/api/sections/:id',
    guarded,
    commandHandler(app, 'section.delete', scope.section('id')),
  );
}
