import type { ToolProposal } from '../../domain/models/ToolProposal';
import { Repository } from '../../domain/ports/Repository';

/** The tools agents proposed, and what the user decided on each, per floor. */
export abstract class ToolProposalsRepository extends Repository<ToolProposal> {}
