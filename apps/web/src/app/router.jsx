import { createBrowserRouter } from 'react-router';
import { AccountPage } from '../features/account/AccountPage.jsx';
import { Login } from '../features/auth/Login.jsx';
import { Register } from '../features/auth/Register.jsx';
import { ArchivePage } from '../features/projects/ArchivePage.jsx';
import { ProjectsPage } from '../features/projects/ProjectsPage.jsx';
import { ProjectPage } from '../features/project/ProjectPage.jsx';
import { SearchPage } from '../features/views/SearchPage.jsx';
import { TrashPage } from '../features/trash/TrashPage.jsx';
import { LabelsPage } from '../features/labels/LabelsPage.jsx';
import { LabelPage, NoDuePage, TodayPage, UpcomingPage } from '../features/views/ViewPages.jsx';
import { AuthGate } from './AuthGate.jsx';
import { NotFound } from './NotFound.jsx';
import { Shell } from './Shell.jsx';

export const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  { path: '/registrace', element: <Register /> },
  {
    element: <AuthGate />,
    children: [
      {
        element: <Shell />,
        children: [
          { index: true, element: <ProjectsPage /> },
          { path: 'archiv', element: <ArchivePage /> },
          { path: 'dnes', element: <TodayPage /> },
          { path: 'nadchazejici', element: <UpcomingPage /> },
          { path: 'bez-terminu', element: <NoDuePage /> },
          { path: 'stitky', element: <LabelsPage /> },
          { path: 'stitky/:name', element: <LabelPage /> },
          { path: 'hledat', element: <SearchPage /> },
          { path: 'kos', element: <TrashPage /> },
          { path: 'ucet', element: <AccountPage /> },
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
