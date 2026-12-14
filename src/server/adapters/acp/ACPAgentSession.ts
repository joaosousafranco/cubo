import type * as acp from '@agentclientprotocol/sdk';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { SessionControls } from '#shared/kernel/AgentActivity';

import { AgentRequestFailure } from '../../domain/models/harness/failures/AgentRequestFailure';
import { AgentTurnFailure } from '../../domain/models/harness/failures/AgentTurnFailure';
import type { AgentSession, PromptContent, TurnEnd } from '../../domain/ports/AgentRuntime';
import type { ACPConnection } from './ACPConnection';
import { messageOf } from './ACPErrors';
import { type ControlTargets, tokensOf } from './ACPTranslation';

export type SessionSetup = {
  readonly id: string;
  readonly controls: SessionControls;
  readonly targets: ControlTargets;
  readonly resumed: boolean;
  readonly acceptsImages: boolean;
  readonly preamble?: string;
};

export class ACPAgentSession implements AgentSession {
  readonly id: string;
  readonly resumed: boolean;
  readonly acceptsImages: boolean;
  private current: SessionControls;
  private preamble: string | undefined;

  constructor(
    private readonly connection: ACPConnection,
    private readonly setup: SessionSetup,
    private readonly onClose: () => void,
  ) {
    this.id = setup.id;
    this.current = setup.controls;
    this.resumed = setup.resumed;
    this.acceptsImages = setup.acceptsImages;
    this.preamble = setup.preamble;
  }

  /** The controls as they stand: a successful setMode/setModel updates the current mode or model here too. */
  get controls(): SessionControls {
    return this.current;
  }

  async prompt(content: readonly PromptContent[]): Promise<Result<TurnEnd, AgentTurnFailure>> {
    const blocks = content.map(toContentBlock);
    const prompt = this.preamble ? [{ type: 'text' as const, text: `${this.preamble}\n\n---\n\n` }, ...blocks] : blocks;
    this.preamble = undefined;
    const [response, failure] = await this.connection.prompt({ sessionId: this.id, prompt });
    if (failure) return Fail(new AgentTurnFailure(messageOf(failure.error)));
    const tokens = tokensOf(response);
    return Ok({ stopReason: response.stopReason, ...(tokens ? { tokens } : {}) });
  }

  cancel(): Promise<void> {
    return this.connection.cancel(this.id);
  }

  async setMode(modeId: string): Promise<Result<void, AgentRequestFailure>> {
    const { modeConfigId } = this.setup.targets;
    const [, failure] = modeConfigId
      ? await this.connection.setConfigOption(this.id, modeConfigId, modeId)
      : await this.connection.setMode(this.id, modeId);
    if (failure) return Fail(new AgentRequestFailure(messageOf(failure.error)));
    this.current = { ...this.current, currentModeId: modeId };
    return Ok(undefined);
  }

  async setModel(modelId: string): Promise<Result<void, AgentRequestFailure>> {
    const { modelConfigId } = this.setup.targets;
    if (!modelConfigId) return Fail(new AgentRequestFailure('This agent does not let you choose a model.'));
    const [, failure] = await this.connection.setConfigOption(this.id, modelConfigId, modelId);
    if (failure) return Fail(new AgentRequestFailure(messageOf(failure.error)));
    this.current = { ...this.current, currentModelId: modelId };
    return Ok(undefined);
  }

  async close(): Promise<void> {
    await this.connection.closeSession(this.id);
    this.onClose();
  }
}

function toContentBlock(content: PromptContent): acp.ContentBlock {
  return content.type === 'text'
    ? { type: 'text', text: content.text }
    : { type: 'image', mimeType: content.mimeType, data: content.data };
}
