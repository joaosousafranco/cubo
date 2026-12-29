import { AgentActivities } from '@cubo/contract/kernel/AgentActivities';
import { AppInput } from '@cubo/contract/kernel/AppInput';
import { Attachments } from '@cubo/contract/kernel/Attachments';
import { Autonomy } from '@cubo/contract/kernel/Autonomy';
import { Compaction } from '@cubo/contract/kernel/Compaction';
import { FolderAccess } from '@cubo/contract/kernel/FolderAccess';
import { KeptScriptNames } from '@cubo/contract/kernel/KeptScripts';
import { Looks } from '@cubo/contract/kernel/Looks';
import { ManifestText } from '@cubo/contract/kernel/ManifestText';
import { ModelTiers } from '@cubo/contract/kernel/ModelTiers';
import { OfficeClock } from '@cubo/contract/kernel/OfficeClock';
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import { Tokens } from '@cubo/contract/kernel/Tokens';
import { ToolVersionTexts } from '@cubo/contract/kernel/ToolsForScripts';
import { Transcript } from '@cubo/contract/kernel/Transcript';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import type { Provider } from '@nestjs/common';

import { AccessRefusalCheck } from '../../domain/models/AccessRefusalCheck';
import { AgentManifest } from '../../domain/models/AgentManifest';
import { AgentTypeRules } from '../../domain/models/AgentTypeRules';
import { AppRules } from '../../domain/models/AppRules';
import { Browser } from '../../domain/models/Browser';
import { BuiltInAgentTypes } from '../../domain/models/BuiltInAgentTypes';
import { BuiltInHarnesses } from '../../domain/models/BuiltInHarnesses';
import { CommandLine } from '../../domain/models/CommandLine';
import { CommandReadings } from '../../domain/models/CommandReadings';
import { ConnectorRules } from '../../domain/models/ConnectorRules';
import { DeckExport } from '../../domain/models/DeckExport';
import { DepartmentFit } from '../../domain/models/DepartmentFit';
import { DesignRules } from '../../domain/models/DesignRules';
import { EventBlock } from '../../domain/models/EventBlock';
import { EventFilter } from '../../domain/models/EventFilter';
import { EventLogs } from '../../domain/models/EventLogs';
import { EventPayload } from '../../domain/models/EventPayload';
import { EventPin } from '../../domain/models/EventPin';
import { Fingerprint } from '../../domain/models/Fingerprint';
import { FloorChatPersona } from '../../domain/models/FloorChatPersona';
import { FloorChatText } from '../../domain/models/FloorChatText';
import { FloorDial } from '../../domain/models/FloorDial';
import { FloorLibrary } from '../../domain/models/FloorLibrary';
import { FloorRules } from '../../domain/models/FloorRules';
import { FloorSpec } from '../../domain/models/FloorSpec';
import { FolderAgentTypeFormat } from '../../domain/models/FolderAgentTypeFormat';
import { FolderDeletion } from '../../domain/models/FolderDeletion';
import { HarnessRules } from '../../domain/models/HarnessRules';
import { HireNames } from '../../domain/models/HireNames';
import { HttpApi } from '../../domain/models/HttpApi';
import { InstallerOutput } from '../../domain/models/InstallerOutput';
import { InstallPlans } from '../../domain/models/InstallPlans';
import { Instructions } from '../../domain/models/Instructions';
import { IntendedChanges } from '../../domain/models/IntendedChanges';
import { Interview } from '../../domain/models/Interview';
import { KeptScripts } from '../../domain/models/KeptScripts';
import { LeadAnswerText } from '../../domain/models/LeadAnswerText';
import { LeadWatch } from '../../domain/models/LeadWatch';
import { LibraryProposals } from '../../domain/models/LibraryProposals';
import { LineMerge } from '../../domain/models/LineMerge';
import { LookAlikes } from '../../domain/models/LookAlikes';
import { MaterializedIds } from '../../domain/models/MaterializedIds';
import { ModelChoice } from '../../domain/models/ModelChoice';
import { Naming } from '../../domain/models/Naming';
import { NotebookEntries } from '../../domain/models/NotebookEntries';
import { OracleText } from '../../domain/models/OracleText';
import { OutsideText } from '../../domain/models/OutsideText';
import { PackageIds } from '../../domain/models/PackageIds';
import { PayloadSecrets } from '../../domain/models/PayloadSecrets';
import { PermissionPolicy } from '../../domain/models/PermissionPolicy';
import { PlaybookRules } from '../../domain/models/PlaybookRules';
import { ProgramEnvironment } from '../../domain/models/ProgramEnvironment';
import { RegistryPage } from '../../domain/models/RegistryPage';
import { Repeat } from '../../domain/models/Repeat';
import { RepositorySkills } from '../../domain/models/RepositorySkills';
import { RequestKinds } from '../../domain/models/RequestKinds';
import { Review } from '../../domain/models/Review';
import { ReviewRedaction } from '../../domain/models/ReviewRedaction';
import { Rewind } from '../../domain/models/Rewind';
import { RuleMatching } from '../../domain/models/RuleMatching';
import { RuleReviewing } from '../../domain/models/RuleReviewing';
import { SecretSigns } from '../../domain/models/SecretSigns';
import { SettingsRules } from '../../domain/models/SettingsRules';
import { SkillAdvice } from '../../domain/models/SkillAdvice';
import { SkillFiles } from '../../domain/models/SkillFiles';
import { SkillSourceRefs } from '../../domain/models/SkillSourceRefs';
import { Slots } from '../../domain/models/Slots';
import { SpecChangeText } from '../../domain/models/SpecChangeText';
import { SpecText } from '../../domain/models/SpecText';
import { Staffing } from '../../domain/models/Staffing';
import { StaffingPolicies } from '../../domain/models/StaffingPolicies';
import { StaffMemberRules } from '../../domain/models/StaffMemberRules';
import { StillScreens } from '../../domain/models/StillScreens';
import { StoredIds } from '../../domain/models/StoredIds';
import { StoredToolProposals } from '../../domain/models/StoredToolProposals';
import { SystemPrograms } from '../../domain/models/SystemPrograms';
import { TaskCards } from '../../domain/models/TaskCard';
import { TaskCopyMerge } from '../../domain/models/TaskCopyMerge';
import { TaskLifecycle } from '../../domain/models/TaskLifecycle';
import { TaskOverlaps } from '../../domain/models/TaskOverlaps';
import { TaskRepeatRounds } from '../../domain/models/TaskRepeatRounds';
import { Teamwork } from '../../domain/models/Teamwork';
import { TemporaryAgentType } from '../../domain/models/TemporaryAgentType';
import { Terminal } from '../../domain/models/Terminal';
import { TestedInstalls } from '../../domain/models/TestedInstalls';
import { ToolCatalogue } from '../../domain/models/ToolCatalogue';
import { ToolDecisionMessages } from '../../domain/models/ToolDecisionMessages';
import { ToolNames } from '../../domain/models/ToolNames';
import { ToolProposalStates } from '../../domain/models/ToolProposalStates';
import { ToolProposalViews } from '../../domain/models/ToolProposalViews';
import { Triage } from '../../domain/models/Triage';
import { TrustedToolFolders } from '../../domain/models/TrustedToolFolders';
import { TurnReading } from '../../domain/models/TurnReading';
import { TypeIdentityReading } from '../../domain/models/TypeIdentityReading';
import { TypeMover } from '../../domain/models/TypeMover';
import { UsageEntries } from '../../domain/models/UsageEntries';
import { UsageReport } from '../../domain/models/UsageReport';
import { Visitors } from '../../domain/models/Visitors';
import { Wav } from '../../domain/models/Wav';
import { WorkshopRules } from '../../domain/models/WorkshopRules';
import { WorktreeNames } from '../../domain/models/WorktreeNames';

/**
 * The domain's model classes: the behaviour of its models, which services, adapters and tools receive; first the shared
 * vocabulary's classes from the contract, which take no collaborators.
 */
export const modelsProviders: Provider[] = [
  AgentActivities,
  AppInput,
  Attachments,
  Autonomy,
  Compaction,
  FolderAccess,
  Looks,
  ManifestText,
  ModelTiers,
  OfficeClock,
  PlainTexts,
  WrittenOutTexts,
  OfficeTools,
  PageDocument,
  Tokens,
  KeptScriptNames,
  ToolVersionTexts,
  ToolCatalogue,
  PackageIds,
  ToolNames,
  InstallPlans,
  LookAlikes,
  ToolProposalStates,
  TestedInstalls,
  InstallerOutput,
  ToolDecisionMessages,
  ToolProposalViews,
  StoredToolProposals,
  SystemPrograms,
  ProgramEnvironment,
  TrustedToolFolders,
  Transcript,
  AccessRefusalCheck,
  AgentManifest,
  AgentTypeRules,
  AppRules,
  Browser,
  BuiltInAgentTypes,
  BuiltInHarnesses,
  ConnectorRules,
  DeckExport,
  DepartmentFit,
  DesignRules,
  EventBlock,
  EventFilter,
  EventLogs,
  EventPayload,
  EventPin,
  Fingerprint,
  FloorChatPersona,
  FloorChatText,
  FloorDial,
  FloorLibrary,
  FloorRules,
  FolderAgentTypeFormat,
  FolderDeletion,
  HarnessRules,
  HireNames,
  HttpApi,
  Instructions,
  Interview,
  LeadAnswerText,
  LeadWatch,
  LineMerge,
  MaterializedIds,
  ModelChoice,
  Naming,
  NotebookEntries,
  FloorSpec,
  IntendedChanges,
  SpecText,
  SpecChangeText,
  KeptScripts,
  LibraryProposals,
  OracleText,
  OutsideText,
  PayloadSecrets,
  PermissionPolicy,
  RequestKinds,
  PlaybookRules,
  RegistryPage,
  Repeat,
  RepositorySkills,
  Review,
  Rewind,
  RuleMatching,
  CommandLine,
  CommandReadings,
  RuleReviewing,
  ReviewRedaction,
  SettingsRules,
  SkillAdvice,
  SkillFiles,
  SecretSigns,
  SkillSourceRefs,
  Slots,
  StaffMemberRules,
  Staffing,
  StaffingPolicies,
  StillScreens,
  StoredIds,
  TaskCopyMerge,
  TaskCards,
  TaskOverlaps,
  TaskLifecycle,
  TaskRepeatRounds,
  Teamwork,
  TemporaryAgentType,
  Terminal,
  Triage,
  TurnReading,
  TypeIdentityReading,
  TypeMover,
  UsageEntries,
  UsageReport,
  Visitors,
  Wav,
  WorkshopRules,
  WorktreeNames,
];
