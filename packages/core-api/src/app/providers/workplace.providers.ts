import type { Provider } from '@nestjs/common';

import { AppsService } from '../../domain/services/apps-service/AppsService';
import { BrowserStreams } from '../../domain/services/browser-streams/BrowserStreams';
import { ConnectorsService } from '../../domain/services/connectors-service/ConnectorsService';
import { DeckExports } from '../../domain/services/deck-exports/DeckExports';
import { DesignStudio } from '../../domain/services/design-studio/DesignStudio';
import { FilesService } from '../../domain/services/files-service/FilesService';
import { FloorBrowsers } from '../../domain/services/floor-browsers/FloorBrowsers';
import { FloorChats } from '../../domain/services/floor-chats/FloorChats';
import { FloorLibraryService } from '../../domain/services/floor-library-service/FloorLibraryService';
import { FloorTerminals } from '../../domain/services/floor-terminals/FloorTerminals';
import { FolderSkills } from '../../domain/services/folder-skills/FolderSkills';
import { HarnessFolderSync } from '../../domain/services/harness-folder-sync/HarnessFolderSync';
import { OfficeWorkshopLibrary } from '../../domain/services/office-workshop-library/OfficeWorkshopLibrary';
import { SidePaneTestBrowsers } from '../../domain/services/side-pane-test-browsers/SidePaneTestBrowsers';
import { SkillAdvisor } from '../../domain/services/skill-advisor/SkillAdvisor';
import { SkillLibrary } from '../../domain/services/skill-library/SkillLibrary';
import { SkillSources } from '../../domain/services/skill-sources/SkillSources';
import { SpeechService } from '../../domain/services/speech-service/SpeechService';
import { TaskBrowserWatches } from '../../domain/services/task-browser-watches/TaskBrowserWatches';
import { Workshops } from '../../domain/services/workshops/Workshops';

/** The floors' workplace: their libraries, browsers, terminals, chats, workshops, apps, designs, files and speech. */
export const workplaceProviders: Provider[] = [
  AppsService,
  BrowserStreams,
  ConnectorsService,
  DeckExports,
  DesignStudio,
  FilesService,
  FloorBrowsers,
  FloorChats,
  FloorLibraryService,
  FloorTerminals,
  FolderSkills,
  HarnessFolderSync,
  OfficeWorkshopLibrary,
  SidePaneTestBrowsers,
  SkillAdvisor,
  SkillLibrary,
  SkillSources,
  SpeechService,
  TaskBrowserWatches,
  Workshops,
];
