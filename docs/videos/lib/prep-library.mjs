// node prep-library.mjs : puts an app on the floor's wall, for the library video: the repository's example app, installed
// from its folder with every command on, and hung on the wall.
import { cpSync } from 'node:fs';
import { cmd, snapshot } from '../../marketing/videos/recording/lib.mjs';

// The app is copied next to the demo repository, so the path the Apps page shows is the demo folder's, not a home folder's.
const folder = `${process.env.DEMO_DIR}/demo/project-pulse`;
cpSync(new URL('../../../examples/apps/project-pulse', import.meta.url).pathname, folder, { recursive: true });
const floorId = (await snapshot()).floors[0].id;
const inspected = await cmd('apps.inspect', { folder });
const commands = (inspected?.commands ?? []).map((command) => command.name ?? command.id ?? command);
const app = await cmd('apps.install', {
  floorId,
  folder,
  grants: { page: true, lead: false, tools: false, automations: false, commands },
});
if (app?.id) await cmd('apps.setOnWall', { appId: app.id, floorId, onWall: true });
console.log('app ready:', app?.id ?? 'not installed');
