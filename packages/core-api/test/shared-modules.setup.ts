// Test files of the `unit` project share their worker's modules (test/vitest-projects.mts), and the services import each
// other in a cycle (TaskTerminalAccess, PermissionDesk, FloorLead, StaffService, TaskRunner, KeptScriptsService). The
// order a cycle is first loaded in decides which class a service's constructor metadata sees as undefined, and Nest then
// cannot inject it. A file that was the first of its worker to import a part of the cycle would leave every later file
// that boots the office with a broken graph. So the graph is always first loaded the way `main.ts` loads it: from the
// composition root.
import '../src/app/app.module';
