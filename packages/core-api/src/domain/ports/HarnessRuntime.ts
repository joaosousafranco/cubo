import { AgentRuntime } from './AgentRuntime';

/** The runtime that talks to the harnesses directly, before the office adds what it does around every session. */
export abstract class HarnessRuntime extends AgentRuntime {}
