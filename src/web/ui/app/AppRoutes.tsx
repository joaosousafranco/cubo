import { Navigate, Route, Routes } from 'react-router';

import { HarnessesPage } from '../pages/catalog/HarnessesPage';
import { EmptyOffice } from '../pages/EmptyOffice';
import { FilesPage } from '../pages/files/FilesPage';
import { FloorPage } from '../pages/floor/FloorPage';
import { LibraryPage } from '../pages/library/LibraryPage';
import { ReviewPage } from '../pages/review/ReviewPage';
import { TaskRoomPage } from '../pages/room/TaskRoomPage';
import { UsagePage } from '../pages/usage/UsagePage';
import { TasksPage } from '../pages/work/TasksPage';
import { lastFloor } from './LastFloor';
import { useSnapshot } from './OfficeHooks';
import { AppShell } from './shell/AppShell';

function Home() {
  const floor = lastFloor(useSnapshot());
  return floor ? <Navigate to={`/floors/${floor.id}`} replace /> : <EmptyOffice />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Home />} />
        <Route path="floors/:floorId" element={<FloorPage />} />
        <Route path="floors/:floorId/tasks" element={<TasksPage />} />
        <Route path="floors/:floorId/tasks/:taskId" element={<TaskRoomPage />} />
        <Route path="floors/:floorId/files" element={<FilesPage />} />
        <Route path="floors/:floorId/rules" element={<Navigate to="/library?tab=rules" replace />} />
        <Route path="floors/:floorId/guard-rails" element={<Navigate to="/library?tab=rules" replace />} />
        <Route path="review" element={<ReviewPage />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="skills" element={<Navigate to="/library?tab=skills" replace />} />
        <Route path="agent-types" element={<Navigate to="/library?tab=agentTypes" replace />} />
        <Route path="harnesses" element={<HarnessesPage />} />
        <Route path="usage" element={<UsagePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
