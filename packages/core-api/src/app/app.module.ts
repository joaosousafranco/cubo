import { appConfigModuleSetup } from '@jsfsi-core/ts-nestjs';
import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { RequestGuardMiddleware } from '../communication/middlewares/request-guard/RequestGuardMiddleware';
import { DataFolderProblem } from './data-folder-problem/DataFolderProblem';
import { configOfficeModuleSetup } from './office-configuration.service';
import { OfficeDataFolder } from './office-data-folder/OfficeDataFolder';
import { OfficeLifecycle } from './office-lifecycle/OfficeLifecycle';
import { OfficeLoading } from './office-loading/OfficeLoading';
import { OfficeRoutines } from './office-routines/OfficeRoutines';
import { adaptersProviders } from './providers/adapters.providers';
import {
  communicationControllers,
  communicationProviders,
} from './providers/communication.providers';
import { modelsProviders } from './providers/models.providers';
import { peopleProviders } from './providers/people.providers';
import { tasksProviders } from './providers/tasks.providers';
import { toolsControllers, toolsProviders } from './providers/tools.providers';
import { workplaceProviders } from './providers/workplace.providers';

@Module({
  imports: [appConfigModuleSetup(), configOfficeModuleSetup()],
  controllers: [...toolsControllers, ...communicationControllers],
  providers: [
    OfficeDataFolder,
    DataFolderProblem,
    OfficeLoading,
    OfficeRoutines,
    OfficeLifecycle,
    ...modelsProviders,
    ...adaptersProviders,
    ...tasksProviders,
    ...peopleProviders,
    ...workplaceProviders,
    ...toolsProviders,
    ...communicationProviders,
  ],
})
export class AppModule implements NestModule {
  // Every address, the unmatched ones too, answers only the office's own host and token.
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestGuardMiddleware).forRoutes('*');
  }
}
