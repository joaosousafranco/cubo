// Secrets for the marketing integrations live in the macOS Keychain (account "cubo-marketing"), never in the
// repository, the Cubo app, logs or command lines. Values go in and out through stdin/stdout of the `security` tool,
// so they never appear in the process list.
import { execFileSync } from 'node:child_process';

const ACCOUNT = 'cubo-marketing';
const NAME = /^[a-z0-9-]{1,64}$/;

function checkName(service) {
  if (!NAME.test(service)) throw new Error(`Bad keychain item name: ${service}`);
}

export function readSecret(service) {
  checkName(service);
  try {
    return execFileSync('security', ['find-generic-password', '-a', ACCOUNT, '-s', service, '-w'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

export function writeSecret(service, value) {
  checkName(service);
  if (/[\r\n"\\]/.test(value)) throw new Error(`Refusing to store a value with quotes or line breaks in ${service}`);
  // `security -i` reads its command from stdin, so the value is not on any command line.
  execFileSync('security', ['-i'], {
    input: `add-generic-password -U -a ${ACCOUNT} -s ${service} -w "${value}"\n`,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
}

export function requireSecret(service, hint) {
  const value = readSecret(service);
  if (!value) throw new Error(`Missing keychain item "${service}". ${hint}`);
  return value;
}
