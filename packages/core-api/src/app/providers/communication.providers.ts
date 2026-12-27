import type { Provider, Type } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { AgentTypesController } from '../../communication/controllers/agent-types/agent-types.controller';
import { AppsController } from '../../communication/controllers/apps/apps.controller';
import { AutomationsController } from '../../communication/controllers/automations/automations.controller';
import { BrowserController } from '../../communication/controllers/browser/browser.controller';
import { ChatsController } from '../../communication/controllers/chats/chats.controller';
import { ConnectorsController } from '../../communication/controllers/connectors/connectors.controller';
import { ConsoleController } from '../../communication/controllers/console/console.controller';
import { DepartmentsController } from '../../communication/controllers/departments/departments.controller';
import { DesignsController } from '../../communication/controllers/designs/designs.controller';
import { EventSourcesController } from '../../communication/controllers/event-sources/event-sources.controller';
import { EventTriggerProposalsController } from '../../communication/controllers/event-trigger-proposals/event-trigger-proposals.controller';
import { FileBrowsingController } from '../../communication/controllers/file-browsing/file-browsing.controller';
import { FilesController } from '../../communication/controllers/files/files.controller';
import { FloorsController } from '../../communication/controllers/floors/floors.controller';
import { FoldersController } from '../../communication/controllers/folders/folders.controller';
import { HarnessesController } from '../../communication/controllers/harnesses/harnesses.controller';
import { LibraryProposalsController } from '../../communication/controllers/library-proposals/library-proposals.controller';
import { NotebookController } from '../../communication/controllers/notebook/notebook.controller';
import { NoticesController } from '../../communication/controllers/notices/notices.controller';
import { PairingController } from '../../communication/controllers/pairing/pairing.controller';
import { PlaybooksController } from '../../communication/controllers/playbooks/playbooks.controller';
import { PreferencesController } from '../../communication/controllers/preferences/preferences.controller';
import { ReviewsController } from '../../communication/controllers/reviews/reviews.controller';
import { RulesController } from '../../communication/controllers/rules/rules.controller';
import { ScriptTextController } from '../../communication/controllers/scripts/script-text.controller';
import { ScriptsController } from '../../communication/controllers/scripts/scripts.controller';
import { SettingsController } from '../../communication/controllers/settings/settings.controller';
import { SkillSourcesController } from '../../communication/controllers/skill-sources/skill-sources.controller';
import { SkillsController } from '../../communication/controllers/skills/skills.controller';
import { SnapshotController } from '../../communication/controllers/snapshot/snapshot.controller';
import { SpecController } from '../../communication/controllers/spec/spec.controller';
import { SpeechController } from '../../communication/controllers/speech/speech.controller';
import { StaffController } from '../../communication/controllers/staff/staff.controller';
import { TasksController } from '../../communication/controllers/tasks/tasks.controller';
import { TerminalHistoryController } from '../../communication/controllers/terminal-history/terminal-history.controller';
import { TerminalsController } from '../../communication/controllers/terminals/terminals.controller';
import { ToolsController } from '../../communication/controllers/tools/tools.controller';
import { TranscriptsController } from '../../communication/controllers/transcripts/transcripts.controller';
import { UnknownCommandController } from '../../communication/controllers/unknown-command/unknown-command.controller';
import { UsageController } from '../../communication/controllers/usage/usage.controller';
import { VisitorsController } from '../../communication/controllers/visitors/visitors.controller';
import { WorkshopsController } from '../../communication/controllers/workshops/workshops.controller';
import { BrowserStreamGateway } from '../../communication/gateways/browser/BrowserStreamGateway';
import { EventsGateway } from '../../communication/gateways/events/EventsGateway';
import { OfficeEventHub } from '../../communication/gateways/events/OfficeEventHub';
import { ConsoleKeyGuard } from '../../communication/middlewares/console-key/ConsoleKeyGuard';
import { EventIngress } from '../../communication/middlewares/event-ingress/EventIngress';
import { RemoteEventSenders } from '../../communication/middlewares/event-ingress/RemoteEventSenders';
import { RequestGuard } from '../../communication/middlewares/request-guard/RequestGuard';
import { RequestGuardMiddleware } from '../../communication/middlewares/request-guard/RequestGuardMiddleware';
import { OfficeEvents } from '../../domain/ports/OfficeEvents';

/**
 * The office's edge: the event hub every service publishes to (bound as `OfficeEvents`), the event stream's and browser stream's gateways, and
 * the request guard. `AppModule` applies `RequestGuardMiddleware` to every route.
 */
export const communicationProviders: Provider[] = [
  OfficeEventHub,
  { provide: OfficeEvents, useExisting: OfficeEventHub },
  EventsGateway,
  BrowserStreamGateway,
  RequestGuard,
  RequestGuardMiddleware,
  { provide: APP_GUARD, useClass: ConsoleKeyGuard },
  EventIngress,
  RemoteEventSenders,
];

/**
 * The office's HTTP routes, in the order they are matched. The command controllers come first; the unknown-command
 * fallback after them, so it only answers names they leave; the console last, since it answers every address no route
 * takes. This list goes after every other area's controllers in `AppModule` (the MCP endpoint included).
 */
export const communicationControllers: Type[] = [
  AgentTypesController,
  AppsController,
  AutomationsController,
  BrowserController,
  ChatsController,
  ConnectorsController,
  DepartmentsController,
  DesignsController,
  EventSourcesController,
  EventTriggerProposalsController,
  FilesController,
  FloorsController,
  HarnessesController,
  NotebookController,
  SpecController,
  NoticesController,
  PairingController,
  PlaybooksController,
  PreferencesController,
  LibraryProposalsController,
  ReviewsController,
  RulesController,
  ScriptsController,
  ToolsController,
  SettingsController,
  SkillSourcesController,
  SkillsController,
  SpeechController,
  StaffController,
  TasksController,
  TerminalsController,
  VisitorsController,
  WorkshopsController,
  UnknownCommandController,
  SnapshotController,
  UsageController,
  TranscriptsController,
  ScriptTextController,
  FoldersController,
  FileBrowsingController,
  TerminalHistoryController,
  ConsoleController,
];
