import { createBrowserRouter } from 'react-router';
import { Login } from '../features/auth/Login.jsx';
import { ArchivePage } from '../features/projects/ArchivePage.jsx';
import { ProjectsPage } from '../features/projects/ProjectsPage.jsx';
import { ProjectPage } from '../features/project/ProjectPage.jsx';
import { AuthGate } from './AuthGate.jsx';
import { NotFound } from './NotFound.jsx';
import { Shell } from './Shell.jsx';

export const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  {
    element: <AuthGate />,
    children: [
      {
        element: <Shell />,
        children: [
          { index: true, element: <ProjectsPage /> },
          { path: 'archiv', element: <ArchivePage /> },
          {
            path: 'p/:projectId',
            element: <ProjectPage />,
            // Detail úkolu je potomek, aby se seznam při otevření detailu nepřekresloval od nuly.
            children: [{ path: 'u/:taskId', element: null }],
          },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);
