import { useInjection } from '@jsfsi-core/ts-react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { OfficeSelectors } from '../../domain/models/OfficeSelectors';
import { PreferencesService } from '../../domain/services/preferences-service/PreferencesService';

import { HarnessesPage } from '../pages/catalog/HarnessesPage';
import { DocsPage } from '../pages/docs/DocsPage';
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
  const preferences = useInjection(PreferencesService);
  const selectors = useInjection(OfficeSelectors);
  const floor = lastFloor(selectors, useSnapshot(), preferences.kept('lastFloor'));
  return floor ? <Navigate to={`/floors/${floor.id}`} replace /> : <EmptyOffice />;
}

/**
 * A floor's old rules address opens the library's rules section, keeping the section the address names (`?rules=`);
 * the shell remembers the floor from the address, so the library shows that floor's rules.
 */
function FloorRules() {
  const search = new URLSearchParams(useLocation().search);
  search.delete('tab');
  const rest = search.toString();
  return <Navigate to={`/library?tab=rules${rest ? `&${rest}` : ''}`} replace />;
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
        <Route path="floors/:floorId/rules" element={<FloorRules />} />
        <Route
          path="floors/:floorId/guard-rails"
          element={<Navigate to="/library?tab=rules" replace />}
        />
        <Route path="review" element={<ReviewPage />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="skills" element={<Navigate to="/library?tab=skills" replace />} />
        <Route path="agent-types" element={<Navigate to="/library?tab=agentTypes" replace />} />
        <Route path="harnesses" element={<HarnessesPage />} />
        <Route path="usage" element={<UsagePage />} />
        <Route path="docs" element={<DocsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
