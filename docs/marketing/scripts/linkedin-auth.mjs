// Signs the maintainer in to the LinkedIn API once (OAuth 2.0 authorization code flow with a loopback redirect) and
// keeps the member token in the macOS Keychain. Prints only who signed in and until when the token is valid.
//
//   node docs/marketing/scripts/linkedin-auth.mjs
//
// Needs the keychain items linkedin-client-id and linkedin-client-secret (see docs/marketing/PUBLISHING.md) and the
// redirect URL http://127.0.0.1:8788/callback on the LinkedIn app's Auth tab.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { requireSecret, writeSecret } from './keychain.mjs';

const PORT = 8788;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = 'openid profile w_member_social';
const hint = 'See docs/marketing/PUBLISHING.md, LinkedIn step 5.';

const clientId = requireSecret('linkedin-client-id', hint);
const clientSecret = requireSecret('linkedin-client-secret', hint);
const state = randomBytes(24).toString('hex');

const authUrl = new URL('https://www.linkedin.com/oauth/v2/authorization');
authUrl.search = new URLSearchParams({
  response_type: 'code',
  client_id: clientId,
  redirect_uri: REDIRECT,
  state,
  scope: SCOPES,
}).toString();

const code = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => {
    server.close();
    reject(new Error('No answer from LinkedIn within 10 minutes.'));
  }, 600_000);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', REDIRECT);
    if (url.pathname !== '/callback') {
      res.writeHead(404).end();
      return;
    }
    const finish = (status, text, outcome) => {
      res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(text);
      clearTimeout(timer);
      server.close();
      outcome();
    };
    if (url.searchParams.get('state') !== state) {
      finish(400, 'State did not match. Close this tab and run the sign-in again.', () =>
        reject(new Error('OAuth state mismatch')),
      );
      return;
    }
    const error = url.searchParams.get('error');
    if (error) {
      finish(400, 'LinkedIn did not allow access. You can close this tab.', () =>
        reject(new Error(`LinkedIn refused: ${error}`)),
      );
      return;
    }
    finish(200, 'Signed in. You can close this tab and go back to Cubo.', () => resolve(url.searchParams.get('code')));
  });
  server.listen(PORT, '127.0.0.1', () => {
    execFileSync('open', [authUrl.toString()]);
    console.log('Opened LinkedIn in your browser: choose Allow.');
  });
});

const tokenResponse = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    code: code ?? '',
    redirect_uri: REDIRECT,
    client_id: clientId,
    client_secret: clientSecret,
  }),
});
if (!tokenResponse.ok) throw new Error(`Token exchange failed with HTTP ${tokenResponse.status}`);
const token = await tokenResponse.json();
const expiresAt = new Date(Date.now() + Number(token.expires_in) * 1000).toISOString();

const me = await (
  await fetch('https://api.linkedin.com/v2/userinfo', { headers: { authorization: `Bearer ${token.access_token}` } })
).json();
if (!me.sub) throw new Error('Could not read the signed-in member.');

writeSecret('linkedin-access-token', token.access_token);
writeSecret('linkedin-token-expires', expiresAt);
writeSecret('linkedin-person-urn', `urn:li:person:${me.sub}`);
console.log(`Signed in to LinkedIn as ${me.name}; the token is valid until ${expiresAt.slice(0, 10)}.`);
