#!/usr/bin/env node
import { SHIM_TOKEN_VARIABLE, SHIM_URL_VARIABLE } from './adapters/acp/ACPToolServers';
import { runStdioBridge } from './adapters/mcp/StdioBridge';

const url = process.env[SHIM_URL_VARIABLE];
const token = process.env[SHIM_TOKEN_VARIABLE];
if (!url || !token) {
  process.stderr.write(`The Cubo tools need ${SHIM_URL_VARIABLE} and ${SHIM_TOKEN_VARIABLE}.\n`);
  process.exit(2);
}
void runStdioBridge({ input: process.stdin, output: process.stdout, url, token, fetch });
