import { localDateString } from '@onward/domain';
import { z } from 'zod';
import { fromDb } from '../db/mapping.js';
import { DomainError, parseInputWith } from '../http/parse.js';
import { projectSummaries } from '../read-models/project-summaries.js';
import { commandHandler, scopes } from './command-route.js';

const listQuery = z.object({
  status: z.enum(['active', 'archived']).default('active'),
  today: z.iso.date().optional(),
  include: z.literal('sections').optional(),
});

/** Projekty: čtení (S1, S2, S4, D3) a příkazy UC-01, UC-02, UC-11, UC-12, N14, N16. */
export default async function projectRoutes(app) {
  const { db } = app.mongo;
  const scope = scopes(db);
  const guarded = { preHandler: app.requireUser };

  app.get('/api/projects', guarded, async (request) => {
    const query = parseInputWith(listQuery, request.query);
    const projects = await projectSummaries(db, {
      ownerId: request.userId,
      status: query.status,
      today: query.today ?? localDateString(),
      includeSections: query.include === 'sections',
    });
    return { projects };
  });

  app.get('/api/projects/:id', guarded, async (request) => {
    const ownerId = request.userId;
    const { id } = request.params;
    const project = await db.collection('projects').findOne({ _id: id, ownerId });
    if (!project) throw new DomainError('NOT_FOUND');
    const [sections, tasks] = await Promise.all([
      db.collection('sections').find({ ownerId, projectId: id }).toArray(),
      db.collection('tasks').find({ ownerId, projectId: id }).toArray(),
    ]);
    return {
      project: fromDb(project),
      sections: sections.map(fromDb),
      tasks: tasks.map(fromDb),
    };
  });

  app.post('/api/projects', guarded, commandHandler(app, 'project.create', scope.allProjects));
  // Jedna cesta, dva příkazy: `{view}` je předvolba rozvržení (N14), `{name}` přejmenování.
  const rename = commandHandler(app, 'project.rename', scope.project('id'));
  const setView = commandHandler(app, 'project.view', scope.project('id'));
  app.patch('/api/projects/:id', guarded, (request, reply) =>
    request.body && 'view' in request.body ? setView(request, reply) : rename(request, reply),
  );
  // N16: oddíl pro dokončené `{ sectionId }` (`null` = žádný); potřebuje oddíly projektu.
  app.put(
    '/api/projects/:id/done-section',
    guarded,
    commandHandler(app, 'project.doneSection', scope.project('id')),
  );
  app.post(
    '/api/projects/:id/move',
    guarded,
    commandHandler(app, 'project.move', scope.allProjects),
  );
  app.post(
    '/api/projects/:id/archive',
    guarded,
    commandHandler(app, 'project.archive', scope.project('id')),
  );
  app.post(
    '/api/projects/:id/restore',
    guarded,
    commandHandler(app, 'project.restore', scope.project('id')),
  );
  app.delete(
    '/api/projects/:id',
    guarded,
    commandHandler(app, 'project.delete', scope.project('id')),
  );
  app.post(
    '/api/projects/:projectId/sections',
    guarded,
    commandHandler(app, 'section.create', scope.project('projectId')),
  );
}
