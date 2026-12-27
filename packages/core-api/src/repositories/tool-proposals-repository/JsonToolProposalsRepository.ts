import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { ToolProposal } from '../../domain/models/ToolProposal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { ToolProposalsRepository } from './ToolProposalsRepository';

/** The proposals and the declines of each floor, in the floor's own `tools.json`, which goes when the floor closes. */
@Injectable()
export class JsonToolProposalsRepository
  extends FloorSplitRepository<ToolProposal>
  implements ToolProposalsRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'tools.json', false);
  }

  protected placeOf(proposal: ToolProposal): string {
    return proposal.floorId;
  }
}
