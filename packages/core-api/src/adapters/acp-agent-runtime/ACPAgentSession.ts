import type * as acp from '@agentclientprotocol/sdk';
import type { SessionControls } from '@cubo/contract/kernel/AgentActivity';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { AgentRequestFailure } from '../../domain/models/AgentRequestFailure';
import { AgentTurnFailure } from '../../domain/models/AgentTurnFailure';
import { HarnessAuthenticationFailure } from '../../domain/models/HarnessAuthenticationFailure';
import type {
  AgentSession,
  PromptContent,
  TurnEnd,
  TurnFailure,
} from '../../domain/ports/AgentRuntime';
import type { ACPConnection } from '../acp-connection/ACPConnection';
import type { ACPErrors } from '../acp-errors/ACPErrors';
import type { ACPTranslation, ControlTargets } from '../acp-translation/ACPTranslation';

export type SessionSetup = {
  readonly id: string;
  /** The harness the session runs on, which a sign-in it asks for belongs to. */
  readonly harnessId: string;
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
  private readonly harnessId: string;
  private current: SessionControls;
  private targets: ControlTargets;
  private preamble: string | undefined;

  constructor(
    private readonly connection: ACPConnection,
    setup: SessionSetup,
    private readonly onClose: () => void,
    private readonly errors: ACPErrors,
    private readonly translation: ACPTranslation,
    private readonly onTurnEnd: () => void,
  ) {
    this.id = setup.id;
    this.harnessId = setup.harnessId;
    this.current = setup.controls;
    this.targets = setup.targets;
    this.resumed = setup.resumed;
    this.acceptsImages = setup.acceptsImages;
    this.preamble = setup.preamble;
  }

  /**
   * The controls as they stand: a successful setMode/setModel/setEffort updates them here too, and a model change brings
   * the efforts that model offers.
   */
  get controls(): SessionControls {
    return this.current;
  }

  async prompt(content: readonly PromptContent[]): Promise<Result<TurnEnd, TurnFailure>> {
    const blocks = content.map((each) => this.toContentBlock(each));
    const prompt = this.preamble
      ? [{ type: 'text' as const, text: `${this.preamble}\n\n---\n\n` }, ...blocks]
      : blocks;
    this.preamble = undefined;
    const [response, failure] = await this.connection.prompt({ sessionId: this.id, prompt });
    this.onTurnEnd();
    if (failure) {
      // An agent whose sign-in ran out opens sessions but asks for a sign-in on the first prompt: that stays a sign-in.
      const message = this.errors.messageOf(failure.error);
      return Fail(
        this.errors.isAuthRequired(failure.error)
          ? new HarnessAuthenticationFailure(this.harnessId, message)
          : new AgentTurnFailure(message),
      );
    }
    const tokens = this.translation.tokensOf(response);
    return Ok({ stopReason: response.stopReason, ...(tokens ? { tokens } : {}) });
  }

  cancel(): Promise<void> {
    return this.connection.cancel(this.id);
  }

  /** The controls then hold the mode the harness says it is in, or else the one asked for. */
  async setMode(modeId: string): Promise<Result<void, AgentRequestFailure>> {
    const { modeConfigId } = this.targets;
    let kept: string | undefined;
    if (modeConfigId) {
      const [response, failure] = await this.connection.setConfigOption(
        this.id,
        modeConfigId,
        modeId,
      );
      if (failure) return Fail(new AgentRequestFailure(this.errors.messageOf(failure.error)));
      kept = this.translation.controlsFrom(null, response.configOptions).currentModeId;
    } else {
      const [, failure] = await this.connection.setMode(this.id, modeId);
      if (failure) return Fail(new AgentRequestFailure(this.errors.messageOf(failure.error)));
    }
    this.current = { ...this.current, currentModeId: kept ?? modeId };
    return Ok(undefined);
  }

  async setModel(modelId: string): Promise<Result<void, AgentRequestFailure>> {
    const { modelConfigId } = this.targets;
    if (!modelConfigId)
      return Fail(new AgentRequestFailure('This agent does not let you choose a model.'));
    const [response, failure] = await this.connection.setConfigOption(
      this.id,
      modelConfigId,
      modelId,
    );
    if (failure) return Fail(new AgentRequestFailure(this.errors.messageOf(failure.error)));
    this.takeEfforts(response.configOptions);
    this.current = { ...this.current, currentModelId: modelId };
    return Ok(undefined);
  }

  async setEffort(effortId: string): Promise<Result<void, AgentRequestFailure>> {
    const { effortConfigId } = this.targets;
    if (!effortConfigId)
      return Fail(new AgentRequestFailure('This agent does not let you choose an effort.'));
    const [, failure] = await this.connection.setConfigOption(this.id, effortConfigId, effortId);
    if (failure) return Fail(new AgentRequestFailure(this.errors.messageOf(failure.error)));
    this.current = { ...this.current, currentEffortId: effortId };
    return Ok(undefined);
  }

  /** The efforts the agent offers now, and the option that sets them: a model has levels of its own, or none. */
  private takeEfforts(configOptions: readonly acp.SessionConfigOption[]): void {
    const { efforts, currentEffortId } = this.translation.controlsFrom(null, configOptions);
    const { effortConfigId } = this.translation.controlTargets(configOptions);
    const { efforts: _efforts, currentEffortId: _current, ...controls } = this.current;
    const { effortConfigId: _target, ...targets } = this.targets;
    this.current = {
      ...controls,
      ...(efforts ? { efforts } : {}),
      ...(currentEffortId ? { currentEffortId } : {}),
    };
    this.targets = { ...targets, ...(effortConfigId ? { effortConfigId } : {}) };
  }

  async close(): Promise<void> {
    await this.connection.closeSession(this.id);
    this.onClose();
  }

  private toContentBlock(content: PromptContent): acp.ContentBlock {
    return content.type === 'text'
      ? { type: 'text', text: content.text }
      : { type: 'image', mimeType: content.mimeType, data: content.data };
  }
}
