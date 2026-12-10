import { commandHandler, scopes } from './command-route.js';

/** Úkoly: UC-03 až UC-09, N29 kopie úkolu, F4 hromadné akce (`/api/tasks/bulk/…`). */
export default async function taskRoutes(app) {
  const scope = scopes(app.mongo.db);
  const guarded = { preHandler: app.requireUser };

  app.post('/api/tasks', guarded, commandHandler(app, 'task.create', scope.section('sectionId')));
  app.patch('/api/tasks/:id', guarded, commandHandler(app, 'task.update', scope.task));
  app.post('/api/tasks/:id/complete', guarded, commandHandler(app, 'task.complete', scope.task));
  app.post('/api/tasks/:id/reopen', guarded, commandHandler(app, 'task.reopen', scope.task));
  app.post('/api/tasks/:id/move', guarded, commandHandler(app, 'task.move', scope.taskMove));
  app.delete('/api/tasks/:id', guarded, commandHandler(app, 'task.delete', scope.task));
  app.post('/api/tasks/:id/duplicate', guarded, commandHandler(app, 'task.duplicate', scope.task));

  const bulk = (path, type, resolve) =>
    app.post(`/api/tasks/bulk/${path}`, guarded, commandHandler(app, type, resolve));
  bulk('complete', 'task.completeMany', scope.tasks);
  bulk('update', 'task.updateMany', scope.tasks);
  bulk('move', 'task.moveMany', scope.tasksMove);
  bulk('delete', 'task.deleteMany', scope.tasks);
}
