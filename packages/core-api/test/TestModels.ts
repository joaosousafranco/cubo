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
import { AccessRefusalCheck } from '../src/domain/models/AccessRefusalCheck';
import { AgentManifest } from '../src/domain/models/AgentManifest';
import { AgentTypeRules } from '../src/domain/models/AgentTypeRules';
import { AppRules } from '../src/domain/models/AppRules';
import { Browser } from '../src/domain/models/Browser';
import { BuiltInAgentTypes } from '../src/domain/models/BuiltInAgentTypes';
import { BuiltInHarnesses } from '../src/domain/models/BuiltInHarnesses';
import { CommandLine } from '../src/domain/models/CommandLine';
import { CommandReadings } from '../src/domain/models/CommandReadings';
import { ConnectorRules } from '../src/domain/models/ConnectorRules';
import { DeckExport } from '../src/domain/models/DeckExport';
import { DepartmentFit } from '../src/domain/models/DepartmentFit';
import { DesignRules } from '../src/domain/models/DesignRules';
import { EventBlock } from '../src/domain/models/EventBlock';
import { EventFilter } from '../src/domain/models/EventFilter';
import { EventLogs } from '../src/domain/models/EventLogs';
import { EventPayload } from '../src/domain/models/EventPayload';
import { EventPin } from '../src/domain/models/EventPin';
import { ExactRequests } from '../src/domain/models/ExactRequests';
import { Files } from '../src/domain/models/Files';
import { Fingerprint } from '../src/domain/models/Fingerprint';
import { FloorChatPersona } from '../src/domain/models/FloorChatPersona';
import { FloorChatText } from '../src/domain/models/FloorChatText';
import { FloorDial } from '../src/domain/models/FloorDial';
import { FloorLibrary } from '../src/domain/models/FloorLibrary';
import { FloorRules } from '../src/domain/models/FloorRules';
import { FloorSpec } from '../src/domain/models/FloorSpec';
import { FolderAgentTypeFormat } from '../src/domain/models/FolderAgentTypeFormat';
import { FolderDeletion } from '../src/domain/models/FolderDeletion';
import { HarnessRules } from '../src/domain/models/HarnessRules';
import { HireNames } from '../src/domain/models/HireNames';
import { HttpApi } from '../src/domain/models/HttpApi';
import { InstallerOutput } from '../src/domain/models/InstallerOutput';
import { InstallPlans } from '../src/domain/models/InstallPlans';
import { Instructions } from '../src/domain/models/Instructions';
import { IntendedChanges } from '../src/domain/models/IntendedChanges';
import { Interview } from '../src/domain/models/Interview';
import { KeptScripts } from '../src/domain/models/KeptScripts';
import { LeadAnswerText } from '../src/domain/models/LeadAnswerText';
import { LeadWatch } from '../src/domain/models/LeadWatch';
import { LibraryProposals } from '../src/domain/models/LibraryProposals';
import { LineMerge } from '../src/domain/models/LineMerge';
import { LookAlikes } from '../src/domain/models/LookAlikes';
import { MaterializedIds } from '../src/domain/models/MaterializedIds';
import { ModelChoice } from '../src/domain/models/ModelChoice';
import { Naming } from '../src/domain/models/Naming';
import { NotebookEntries } from '../src/domain/models/NotebookEntries';
import { OracleText } from '../src/domain/models/OracleText';
import { OutsideText } from '../src/domain/models/OutsideText';
import { PackageIds } from '../src/domain/models/PackageIds';
import { PayloadSecrets } from '../src/domain/models/PayloadSecrets';
import { PermissionPolicy } from '../src/domain/models/PermissionPolicy';
import { PlaybookRules } from '../src/domain/models/PlaybookRules';
import { ProposedPlans } from '../src/domain/models/ProposedPlans';
import { RegistryPage } from '../src/domain/models/RegistryPage';
import { Repeat } from '../src/domain/models/Repeat';
import { RepositorySkills } from '../src/domain/models/RepositorySkills';
import { RequestKinds } from '../src/domain/models/RequestKinds';
import { Review } from '../src/domain/models/Review';
import { ReviewRedaction } from '../src/domain/models/ReviewRedaction';
import { Rewind } from '../src/domain/models/Rewind';
import { RuleMatching } from '../src/domain/models/RuleMatching';
import { RuleReviewing } from '../src/domain/models/RuleReviewing';
import { SecretSigns } from '../src/domain/models/SecretSigns';
import { SettingsRules } from '../src/domain/models/SettingsRules';
import { SkillAdvice } from '../src/domain/models/SkillAdvice';
import { SkillFiles } from '../src/domain/models/SkillFiles';
import { SkillSourceRefs } from '../src/domain/models/SkillSourceRefs';
import { Slots } from '../src/domain/models/Slots';
import { SpecChangeText } from '../src/domain/models/SpecChangeText';
import { SpecText } from '../src/domain/models/SpecText';
import { Staffing } from '../src/domain/models/Staffing';
import { StaffingPolicies } from '../src/domain/models/StaffingPolicies';
import { StaffMemberRules } from '../src/domain/models/StaffMemberRules';
import { StillScreens } from '../src/domain/models/StillScreens';
import { StoredToolProposals } from '../src/domain/models/StoredToolProposals';
import { TaskCards } from '../src/domain/models/TaskCard';
import { TaskCopyMerge } from '../src/domain/models/TaskCopyMerge';
import { TaskLifecycle } from '../src/domain/models/TaskLifecycle';
import { TaskOverlaps } from '../src/domain/models/TaskOverlaps';
import { TaskRepeatRounds } from '../src/domain/models/TaskRepeatRounds';
import { Teamwork } from '../src/domain/models/Teamwork';
import { TemporaryAgentType } from '../src/domain/models/TemporaryAgentType';
import { Terminal } from '../src/domain/models/Terminal';
import { ToolCatalogue } from '../src/domain/models/ToolCatalogue';
import { ToolDecisionMessages } from '../src/domain/models/ToolDecisionMessages';
import { ToolNames } from '../src/domain/models/ToolNames';
import { ToolProposalStates } from '../src/domain/models/ToolProposalStates';
import { ToolProposalViews } from '../src/domain/models/ToolProposalViews';
import { Triage } from '../src/domain/models/Triage';
import { TurnReading } from '../src/domain/models/TurnReading';
import { TypeIdentityReading } from '../src/domain/models/TypeIdentityReading';
import { TypeMover } from '../src/domain/models/TypeMover';
import { UsageEntries } from '../src/domain/models/UsageEntries';
import { UsageReport } from '../src/domain/models/UsageReport';
import { Visitors } from '../src/domain/models/Visitors';
import { Wav } from '../src/domain/models/Wav';
import { WorkshopRules } from '../src/domain/models/WorkshopRules';
import { WorktreeNames } from '../src/domain/models/WorktreeNames';
import { FakeHostPlatform } from './FakeHostPlatform';
import { FixedProposalKey } from './FixedProposalKey';

/** The domain's model classes, composed by hand as the office module composes them, for tests that need real ones. */
export class TestModels {
  readonly agentActivities = new AgentActivities();
  readonly attachments = new Attachments();
  readonly autonomy = new Autonomy();
  readonly compaction = new Compaction();
  readonly folderAccess = new FolderAccess();
  readonly looks = new Looks();
  readonly manifestText = new ManifestText();
  readonly modelTiers = new ModelTiers();
  readonly officeClock = new OfficeClock();
  readonly officeTools = new OfficeTools();
  readonly pageDocument = new PageDocument();
  readonly tokens = new Tokens();
  readonly transcript = new Transcript();
  readonly accessRefusalCheck = new AccessRefusalCheck();
  readonly skillFiles = new SkillFiles();
  readonly agentManifest = new AgentManifest(this.skillFiles);
  readonly oracleText = new OracleText();
  readonly typeIdentityReading = new TypeIdentityReading(this.oracleText);
  readonly agentTypeRules = new AgentTypeRules(this.typeIdentityReading, this.officeTools);
  readonly appInput = new AppInput();
  readonly appRules = new AppRules(this.skillFiles, this.appInput, new WrittenOutTexts());
  readonly browser = new Browser();
  readonly fingerprint = new Fingerprint();
  readonly builtInAgentTypes = new BuiltInAgentTypes(this.fingerprint);
  readonly builtInHarnesses = new BuiltInHarnesses();
  readonly secretSigns = new SecretSigns();
  readonly connectorRules = new ConnectorRules(this.skillFiles, this.secretSigns);
  readonly designRules = new DesignRules();
  readonly deckExport = new DeckExport(this.designRules, this.pageDocument);
  readonly departmentFit = new DepartmentFit(this.oracleText);
  readonly hostPlatform = new FakeHostPlatform();
  readonly files = new Files(this.hostPlatform);
  readonly floorChatPersona = new FloorChatPersona();
  readonly floorChatText = new FloorChatText();
  readonly floorDial = new FloorDial(this.autonomy);
  readonly floorLibrary = new FloorLibrary();
  readonly floorRules = new FloorRules();
  readonly folderAgentTypeFormat = new FolderAgentTypeFormat(this.skillFiles);
  readonly folderDeletion = new FolderDeletion();
  readonly harnessRules = new HarnessRules(this.skillFiles, this.secretSigns);
  readonly hireNames = new HireNames(this.looks);
  readonly httpApi = new HttpApi();
  readonly teamwork = new Teamwork();
  readonly instructions = new Instructions(this.skillFiles, this.teamwork);
  readonly interview = new Interview(this.oracleText, this.autonomy);
  readonly turnReading = new TurnReading(this.oracleText);
  readonly leadAnswerText = new LeadAnswerText(this.oracleText, this.turnReading);
  readonly leadWatch = new LeadWatch();
  readonly lineMerge = new LineMerge();
  readonly materializedIds = new MaterializedIds();
  readonly modelChoice = new ModelChoice(this.modelTiers);
  readonly naming = new Naming(this.oracleText);
  readonly notebookEntries = new NotebookEntries();
  readonly floorSpec = new FloorSpec();
  readonly intendedChanges = new IntendedChanges(this.floorSpec);
  readonly specText = new SpecText();
  readonly specChangeText = new SpecChangeText(this.intendedChanges, this.oracleText);
  readonly keptScripts = new KeptScripts(new KeptScriptNames());
  readonly toolCatalogue = new ToolCatalogue();
  readonly packageIds = new PackageIds();
  readonly toolNames = new ToolNames();
  readonly installPlans = new InstallPlans(this.packageIds);
  readonly lookAlikes = new LookAlikes(this.toolCatalogue);
  readonly toolProposalStates = new ToolProposalStates();
  readonly toolDecisionMessages = new ToolDecisionMessages();
  readonly toolProposalViews = new ToolProposalViews();
  readonly proposedPlans = new ProposedPlans(
    this.installPlans,
    this.toolCatalogue,
    new FixedProposalKey(),
  );
  readonly storedToolProposals = new StoredToolProposals(
    this.toolCatalogue,
    this.toolNames,
    this.packageIds,
  );
  readonly libraryProposals = new LibraryProposals(this.officeTools);
  readonly eventPin = new EventPin();
  readonly outsideText = new OutsideText();
  readonly payloadSecrets = new PayloadSecrets();
  readonly eventBlock = new EventBlock(this.payloadSecrets, this.outsideText);
  readonly toolVersionTexts = new ToolVersionTexts();
  readonly installerOutput = new InstallerOutput(new PlainTexts(), this.payloadSecrets);
  readonly eventFilter = new EventFilter();
  readonly eventPayload = new EventPayload();
  readonly eventLogs = new EventLogs();
  readonly requestKinds = new RequestKinds();
  readonly permissionPolicy = new PermissionPolicy(this.autonomy, this.eventPin, this.requestKinds);
  readonly playbookRules = new PlaybookRules(this.skillFiles);
  readonly registryPage = new RegistryPage();
  readonly taskRepeatRounds = new TaskRepeatRounds();
  readonly taskCards = new TaskCards();
  readonly taskOverlaps = new TaskOverlaps();
  readonly taskLifecycle = new TaskLifecycle(this.naming, this.taskRepeatRounds, this.compaction);
  readonly repeat = new Repeat(this.taskLifecycle, this.taskRepeatRounds, this.officeClock);
  readonly repositorySkills = new RepositorySkills(this.agentManifest, this.skillFiles);
  readonly review = new Review();
  readonly rewind = new Rewind();
  readonly commandReadings = new CommandReadings();
  readonly ruleReviewing = new RuleReviewing(
    this.payloadSecrets,
    new ReviewRedaction(this.payloadSecrets, new WrittenOutTexts()),
  );
  readonly ruleMatching = new RuleMatching(
    new CommandLine(),
    this.commandReadings,
    this.requestKinds,
    this.ruleReviewing,
  );
  readonly settingsRules = new SettingsRules();
  readonly skillAdvice = new SkillAdvice();
  readonly skillSourceRefs = new SkillSourceRefs();
  readonly slots = new Slots();
  readonly staffMemberRules = new StaffMemberRules(this.looks);
  readonly staffing = new Staffing(this.taskLifecycle);
  readonly staffingPolicies = new StaffingPolicies();
  readonly stillScreens = new StillScreens();
  readonly taskCopyMerge = new TaskCopyMerge(this.lineMerge);
  readonly temporaryAgentType = new TemporaryAgentType();
  readonly terminal = new Terminal();
  readonly triage = new Triage(this.oracleText);
  readonly typeMover = new TypeMover();
  readonly usageEntries = new UsageEntries();
  readonly usageReport = new UsageReport(this.usageEntries);
  readonly visitors = new Visitors();
  readonly wav = new Wav();
  readonly workshopRules = new WorkshopRules(this.permissionPolicy, this.skillFiles);
  readonly worktreeNames = new WorktreeNames();
  readonly exactRequests = new ExactRequests(
    this.ruleReviewing,
    this.payloadSecrets,
    new FixedProposalKey(),
    this.requestKinds,
  );
}
