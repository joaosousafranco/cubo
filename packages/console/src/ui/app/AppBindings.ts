import { AppInput } from '@cubo/contract/kernel/AppInput';
import { Attachments } from '@cubo/contract/kernel/Attachments';
import { Autonomy } from '@cubo/contract/kernel/Autonomy';
import { Compaction } from '@cubo/contract/kernel/Compaction';
import { Looks } from '@cubo/contract/kernel/Looks';
import { ManifestText } from '@cubo/contract/kernel/ManifestText';
import { ModelTiers } from '@cubo/contract/kernel/ModelTiers';
import { OfficeClock } from '@cubo/contract/kernel/OfficeClock';
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { Tokens } from '@cubo/contract/kernel/Tokens';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import type { BindingType } from '@jsfsi-core/ts-react';
import type { ResolutionContext } from 'inversify';
import { BrowserStreamSocket } from '../../adapters/browser-stream-socket/BrowserStreamSocket';
import { CanvasFramePainter } from '../../adapters/canvas-frame-painter/CanvasFramePainter';
import { ConsoleSession } from '../../adapters/console-session/ConsoleSession';
import { FileDownload } from '../../adapters/file-download/FileDownload';
import { HttpOfficeClient } from '../../adapters/http-office-client/HttpOfficeClient';
import { LocalStore } from '../../adapters/local-store/LocalStore';
import { OfficeXml } from '../../adapters/pptx/OfficeXml';
import { Pptx } from '../../adapters/pptx/Pptx';
import { PptxColors } from '../../adapters/pptx/PptxColors';
import { PptxPlaceholders } from '../../adapters/pptx/PptxPlaceholders';
import { PptxText } from '../../adapters/pptx/PptxText';
import { ResponseSchemas } from '../../adapters/response-schemas/ResponseSchemas';
import { ServerEventStream } from '../../adapters/server-event-stream/ServerEventStream';
import { SessionStore } from '../../adapters/session-store/SessionStore';
import { WindowTab } from '../../adapters/window-tab/WindowTab';
import { Zip } from '../../adapters/zip/Zip';
import { Answers } from '../../domain/models/Answers';
import { Apps } from '../../domain/models/Apps';
import { Attention } from '../../domain/models/Attention';
import { CatchUpReport } from '../../domain/models/CatchUpReport';
import { ColleagueMessages } from '../../domain/models/ColleagueMessages';
import { CommandTexts } from '../../domain/models/CommandTexts';
import { Designs } from '../../domain/models/Designs';
import { DiffHunks } from '../../domain/models/DiffHunks';
import { FileKinds } from '../../domain/models/FileKinds';
import { FloorLeads } from '../../domain/models/FloorLeads';
import { LineDiff } from '../../domain/models/LineDiff';
import { LivingFloor } from '../../domain/models/LivingFloor';
import { ModelChoices } from '../../domain/models/ModelChoices';
import { NameCards } from '../../domain/models/NameCards';
import { OfficeSelectors } from '../../domain/models/OfficeSelectors';
import { OfficeStateChanges } from '../../domain/models/OfficeStateChanges';
import { Palette } from '../../domain/models/Palette';
import { PersonBubbles } from '../../domain/models/PersonBubbles';
import { PersonCards } from '../../domain/models/PersonCards';
import { PersonContexts } from '../../domain/models/PersonContexts';
import { Repeats } from '../../domain/models/Repeats';
import { Review } from '../../domain/models/Review';
import { SentenceRules } from '../../domain/models/SentenceRules';
import { SnapshotSharing } from '../../domain/models/SnapshotSharing';
import { StartedTasks } from '../../domain/models/StartedTasks';
import { TaskRoom } from '../../domain/models/TaskRoom';
import { TaskTree } from '../../domain/models/TaskTree';
import { TokenUsage } from '../../domain/models/TokenUsage';
import { TrackRecord } from '../../domain/models/TrackRecord';
import { Turns } from '../../domain/models/Turns';
import { WorkSigns } from '../../domain/models/WorkSigns';
import { BuildWatch } from '../../domain/services/build-watch/BuildWatch';
import { DocsService } from '../../domain/services/docs-service/DocsService';
import { DocumentsService } from '../../domain/services/documents-service/DocumentsService';
import { OfficeStore } from '../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../domain/services/preferences-service/PreferencesService';

/**
 * Builds a binding's value the first time it is asked for and hands out that one ever after: the provider builds a new
 * container whenever it draws, and the office's state, its socket and what each part holds on to must outlive that.
 */
const once = <T>(build: (context: ResolutionContext) => T): ((context: ResolutionContext) => T) => {
  let built: { readonly value: T } | undefined;
  return (context) => {
    built ??= { value: build(context) };
    return built.value;
  };
};

/**
 * The console's composition root: the shared vocabulary's classes, every adapter and domain service, each given its
 * collaborators.
 */
export const AppBindings: BindingType<unknown>[] = [
  // Adapters
  { type: LocalStore, dynamicValue: once(() => new LocalStore(window.localStorage)) },
  { type: WindowTab, dynamicValue: once(() => new WindowTab(window.document, window.location)) },
  { type: ResponseSchemas, dynamicValue: once(() => new ResponseSchemas()) },
  { type: SessionStore, dynamicValue: once(() => new SessionStore(window.sessionStorage)) },
  {
    type: ConsoleSession,
    dynamicValue: once(
      (context) =>
        new ConsoleSession(
          window.location,
          window.history,
          context.get(SessionStore),
          window.localStorage,
          new BroadcastChannel('cubo-pairing'),
          (url, init) => window.fetch(url, init),
          window,
        ),
    ),
  },
  {
    type: BrowserStreamSocket,
    dynamicValue: once((context) => new BrowserStreamSocket(context.get(ConsoleSession))),
  },
  { type: CanvasFramePainter, dynamicValue: once(() => new CanvasFramePainter()) },
  {
    type: ServerEventStream,
    dynamicValue: once((context) => new ServerEventStream(context.get(ResponseSchemas))),
  },
  {
    type: HttpOfficeClient,
    dynamicValue: once(
      (context) =>
        new HttpOfficeClient(
          window.location.origin,
          context.get(ConsoleSession),
          context.get(ServerEventStream),
          context.get(ResponseSchemas),
        ),
    ),
  },
  { type: FileDownload, dynamicValue: once(() => new FileDownload(window.document)) },
  { type: Zip, dynamicValue: once(() => new Zip()) },
  { type: OfficeXml, dynamicValue: once(() => new OfficeXml()) },
  { type: PptxColors, dynamicValue: once((context) => new PptxColors(context.get(OfficeXml))) },
  {
    type: PptxPlaceholders,
    dynamicValue: once((context) => new PptxPlaceholders(context.get(OfficeXml))),
  },
  {
    type: PptxText,
    dynamicValue: once(
      (context) =>
        new PptxText(
          context.get(OfficeXml),
          context.get(PptxColors),
          context.get(PptxPlaceholders),
        ),
    ),
  },
  {
    type: Pptx,
    dynamicValue: once(
      (context) =>
        new Pptx(
          context.get(Zip),
          context.get(OfficeXml),
          context.get(PptxColors),
          context.get(PptxPlaceholders),
          context.get(PptxText),
        ),
    ),
  },
  // The shared vocabulary's classes
  { type: Attachments, dynamicValue: once(() => new Attachments()) },
  { type: Autonomy, dynamicValue: once(() => new Autonomy()) },
  { type: Compaction, dynamicValue: once(() => new Compaction()) },
  { type: Looks, dynamicValue: once(() => new Looks()) },
  { type: ManifestText, dynamicValue: once(() => new ManifestText()) },
  { type: ModelTiers, dynamicValue: once(() => new ModelTiers()) },
  { type: OfficeClock, dynamicValue: once(() => new OfficeClock()) },
  { type: OfficeTools, dynamicValue: once(() => new OfficeTools()) },
  { type: PageDocument, dynamicValue: once(() => new PageDocument()) },
  { type: Tokens, dynamicValue: once(() => new Tokens()) },
  // Domain models
  { type: TaskStates, dynamicValue: once(() => new TaskStates()) },
  {
    type: OfficeSelectors,
    dynamicValue: once((context) => new OfficeSelectors(context.get(TaskStates))),
  },
  {
    type: SentenceRules,
    dynamicValue: once((context) => new SentenceRules(context.get(OfficeSelectors))),
  },
  { type: SnapshotSharing, dynamicValue: once(() => new SnapshotSharing()) },
  {
    type: OfficeStateChanges,
    dynamicValue: once((context) => new OfficeStateChanges(context.get(SnapshotSharing))),
  },
  { type: Answers, dynamicValue: once(() => new Answers()) },
  { type: PlainTexts, dynamicValue: once(() => new PlainTexts()) },
  { type: WrittenOutTexts, dynamicValue: once(() => new WrittenOutTexts()) },
  { type: CommandTexts, dynamicValue: once(() => new CommandTexts()) },
  { type: AppInput, dynamicValue: once(() => new AppInput()) },
  { type: Apps, dynamicValue: once((context) => new Apps(context.get(AppInput))) },
  { type: ColleagueMessages, dynamicValue: once(() => new ColleagueMessages()) },
  { type: Designs, dynamicValue: once((context) => new Designs(context.get(PageDocument))) },
  { type: FileKinds, dynamicValue: once(() => new FileKinds()) },
  { type: LineDiff, dynamicValue: once(() => new LineDiff()) },
  { type: DiffHunks, dynamicValue: once((context) => new DiffHunks(context.get(LineDiff))) },
  {
    type: ModelChoices,
    dynamicValue: once((context) => new ModelChoices(context.get(ModelTiers))),
  },
  { type: PersonCards, dynamicValue: once(() => new PersonCards()) },
  { type: Repeats, dynamicValue: once(() => new Repeats()) },
  { type: Review, dynamicValue: once((context) => new Review(context.get(TaskStates))) },
  { type: StartedTasks, dynamicValue: once(() => new StartedTasks()) },
  { type: TaskRoom, dynamicValue: once(() => new TaskRoom()) },
  { type: TokenUsage, dynamicValue: once(() => new TokenUsage()) },
  {
    type: TrackRecord,
    dynamicValue: once(
      (context) => new TrackRecord(context.get(Autonomy), context.get(ModelTiers)),
    ),
  },
  { type: Turns, dynamicValue: once(() => new Turns()) },
  { type: TaskTree, dynamicValue: once((context) => new TaskTree(context.get(OfficeSelectors))) },
  {
    type: Attention,
    dynamicValue: once(
      (context) =>
        new Attention(
          context.get(OfficeSelectors),
          context.get(Review),
          context.get(SentenceRules),
        ),
    ),
  },
  {
    type: CatchUpReport,
    dynamicValue: once(
      (context) =>
        new CatchUpReport(context.get(Attention), context.get(Repeats), context.get(Review)),
    ),
  },
  {
    type: FloorLeads,
    dynamicValue: once((context) => new FloorLeads(context.get(OfficeSelectors))),
  },
  {
    type: LivingFloor,
    dynamicValue: once((context) => new LivingFloor(context.get(OfficeSelectors))),
  },
  {
    type: NameCards,
    dynamicValue: once(
      (context) => new NameCards(context.get(OfficeSelectors), context.get(TaskTree)),
    ),
  },
  {
    type: PersonContexts,
    dynamicValue: once(
      (context) => new PersonContexts(context.get(OfficeSelectors), context.get(Compaction)),
    ),
  },
  {
    type: PersonBubbles,
    dynamicValue: once(
      (context) =>
        new PersonBubbles(
          context.get(OfficeSelectors),
          context.get(TaskTree),
          context.get(PersonContexts),
        ),
    ),
  },
  {
    type: WorkSigns,
    dynamicValue: once(
      (context) => new WorkSigns(context.get(LivingFloor), context.get(NameCards)),
    ),
  },
  { type: Palette, dynamicValue: once((context) => new Palette(context.get(Repeats))) },
  // Domain services
  {
    type: OfficeStore,
    dynamicValue: once(
      (context) =>
        new OfficeStore(
          context.get(HttpOfficeClient),
          context.get(OfficeStateChanges),
          context.get(BrowserStreamSocket),
          context.get(CanvasFramePainter),
        ),
    ),
  },
  {
    type: PreferencesService,
    dynamicValue: once(
      (context) => new PreferencesService(context.get(LocalStore), context.get(HttpOfficeClient)),
    ),
  },
  { type: BuildWatch, dynamicValue: once((context) => new BuildWatch(context.get(WindowTab))) },
  {
    type: DocumentsService,
    dynamicValue: once(
      (context) => new DocumentsService(context.get(Pptx), context.get(FileDownload)),
    ),
  },
  { type: DocsService, dynamicValue: once(() => new DocsService()) },
];
