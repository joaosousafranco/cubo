import type { Provider } from '@nestjs/common';
import { EventRateLimits } from '../../domain/models/EventRateLimits';
import { ProposedPlans } from '../../domain/models/ProposedPlans';
import { AgentTypeNamer } from '../../domain/services/agent-type-namer/AgentTypeNamer';
import { AgentTypesService } from '../../domain/services/agent-types-service/AgentTypesService';
import { Automations } from '../../domain/services/automations/Automations';
import { EventHistory } from '../../domain/services/event-history/EventHistory';
import { EventIntake } from '../../domain/services/event-intake/EventIntake';
import { EventRounds } from '../../domain/services/event-rounds/EventRounds';
import { EventSignature } from '../../domain/services/event-signature/EventSignature';
import { EventSourcesService } from '../../domain/services/event-sources-service/EventSourcesService';
import { EventTriggerProposals } from '../../domain/services/event-trigger-proposals/EventTriggerProposals';
import { FloorDirector } from '../../domain/services/floor-director/FloorDirector';
import { FloorInterview } from '../../domain/services/floor-interview/FloorInterview';
import { FloorLead } from '../../domain/services/floor-lead/FloorLead';
import { FloorsService } from '../../domain/services/floors-service/FloorsService';
import { HarnessesService } from '../../domain/services/harnesses-service/HarnessesService';
import { HireNamer } from '../../domain/services/hire-namer/HireNamer';
import { KeptScriptsService } from '../../domain/services/kept-scripts-service/KeptScriptsService';
import { LibraryProposalsService } from '../../domain/services/library-proposals-service/LibraryProposalsService';
import { NotebookService } from '../../domain/services/notebook-service/NotebookService';
import { PeopleLeaving } from '../../domain/services/people-leaving/PeopleLeaving';
import { PlaybookLibrary } from '../../domain/services/playbook-library/PlaybookLibrary';
import { PlaybookRunner } from '../../domain/services/playbook-runner/PlaybookRunner';
import { RulesService } from '../../domain/services/rules-service/RulesService';
import { SpecChangeService } from '../../domain/services/spec-change-service/SpecChangeService';
import { SpecService } from '../../domain/services/spec-service/SpecService';
import { StaffReservations } from '../../domain/services/staff-reservations/StaffReservations';
import { StaffService } from '../../domain/services/staff-service/StaffService';
import { TaskRepeats } from '../../domain/services/task-repeats/TaskRepeats';
import { TeamworkService } from '../../domain/services/teamwork-service/TeamworkService';
import { TemporaryStaff } from '../../domain/services/temporary-staff/TemporaryStaff';
import { ToolInstalls } from '../../domain/services/tool-installs/ToolInstalls';
import { ToolProposalsService } from '../../domain/services/tool-proposals-service/ToolProposalsService';
import { ToolsService } from '../../domain/services/tools-service/ToolsService';
import { OfficeSessions } from '../../domain/services/visitors-service/OfficeSessions';
import { VisitorsService } from '../../domain/services/visitors-service/VisitorsService';

/** The office's people: its floors, staff, agent types and harnesses, and how they work together. */
export const peopleProviders: Provider[] = [
  AgentTypeNamer,
  AgentTypesService,
  Automations,
  EventHistory,
  EventIntake,
  EventRateLimits,
  EventRounds,
  EventSignature,
  EventTriggerProposals,
  EventSourcesService,
  FloorDirector,
  FloorInterview,
  FloorLead,
  FloorsService,
  HarnessesService,
  HireNamer,
  KeptScriptsService,
  LibraryProposalsService,
  NotebookService,
  SpecChangeService,
  SpecService,
  OfficeSessions,
  PeopleLeaving,
  PlaybookLibrary,
  PlaybookRunner,
  RulesService,
  StaffReservations,
  StaffService,
  TaskRepeats,
  TeamworkService,
  TemporaryStaff,
  // A model that holds the office's key for the digest of a plan, so it is built where its port is given.
  ProposedPlans,
  ToolInstalls,
  ToolProposalsService,
  ToolsService,
  VisitorsService,
];
