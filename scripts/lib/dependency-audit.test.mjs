import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ACCEPTED_FILE,
  AUDIT_TIMEOUT_MS,
  findingsOf,
  judge,
  main,
  readAccepted,
  readReport,
  summaryOf,
} from './dependency-audit.mjs';

const SCRIPT = fileURLToPath(new URL('./dependency-audit.mjs', import.meta.url));

const advisory = (id, fields = {}) => ({
  source: 1,
  title: `Problem ${id}`,
  url: `https://github.com/advisories/${id}`,
  severity: 'high',
  ...fields,
});

const vulnerability = (name, via, nodes = [`node_modules/${name}`]) => ({ name, via, nodes });

const reportOf = (...vulnerabilities) => ({
  auditReportVersion: 2,
  vulnerabilities: Object.fromEntries(vulnerabilities.map((each) => [each.name, each])),
  metadata: { dependencies: { total: 1122 } },
});

const lockfile = {
  packages: {
    'node_modules/express': {},
    'node_modules/vite': { dev: true },
    'node_modules/tar': { dev: true },
    'node_modules/express/node_modules/tar': {},
    'node_modules/shared': { devOptional: true },
    'node_modules/electron': { dev: true },
    'packages/desktop/node_modules/electron': { dev: true },
    'node_modules/electron-builder': { dev: true },
    'node_modules/@types/electron': { dev: true },
  },
};

const ran = (report, status) => ({ status, stdout: JSON.stringify(report), stderr: '' });

describe('dependency-audit', () => {
  describe('readReport', () => {
    it('reads a report without findings, and one with findings', () => {
      // Arrange
      const clean = reportOf();
      const found = reportOf(vulnerability('vite', [advisory('GHSA-a')]));

      // Act & Assert
      assert.deepEqual(readReport(ran(clean, 0)), clean);
      assert.deepEqual(readReport(ran(found, 1)), found);
    });

    const failures = [
      ['npm did not start', { error: new Error('spawn npm ENOENT'), status: null }, /ENOENT/],
      [
        'npm was stopped',
        { status: null, signal: 'SIGTERM', stdout: '', stderr: '' },
        /stopped by SIGTERM/,
      ],
      ['there is no output', { status: 1, stdout: '', stderr: 'npm error x' }, /not JSON.*error x/],
      ['the output is not JSON', { status: 0, stdout: '<html>', stderr: '' }, /not JSON/],
      ['the output is JSON null', ran(null, 0), /not an audit report/],
      [
        'the registry is down',
        ran({ message: 'connect ECONNREFUSED', error: { summary: '', detail: '' } }, 1),
        /ECONNREFUSED/,
      ],
      [
        'there is no lockfile',
        ran({ error: { code: 'ENOLOCK', summary: 'This command requires a lockfile.' } }, 1),
        /requires a lockfile/,
      ],
      [
        'the report is of another version',
        ran({ ...reportOf(), auditReportVersion: 3 }, 0),
        /not an audit report/,
      ],
      [
        'the vulnerabilities are not a list by package',
        ran({ ...reportOf(), vulnerabilities: 'none' }, 0),
        /not an audit report/,
      ],
      [
        'no dependency was checked',
        ran({ ...reportOf(), metadata: { dependencies: { total: 0 } } }, 0),
        /no dependencies/,
      ],
      ['npm failed without a finding', ran(reportOf(), 1), /exit code 1/],
    ];
    for (const [when, result, message] of failures)
      it(`fails when ${when}`, () => {
        // Act & Assert
        assert.throws(() => readReport(result), message);
      });
  });

  describe('findingsOf', () => {
    it('gives one finding per package and advisory, worst first', () => {
      // Arrange
      const report = reportOf(
        vulnerability('express', ['tar']),
        vulnerability('vite', [advisory('GHSA-low', { severity: 'low' })]),
        vulnerability('tar', [advisory('GHSA-a'), advisory('GHSA-a', { source: 2 })]),
      );

      // Act
      const findings = findingsOf(report, lockfile);

      // Assert
      assert.deepEqual(
        findings.map((each) => [each.package, each.id, each.severity]),
        [
          ['tar', 'GHSA-a', 'high'],
          ['vite', 'GHSA-low', 'low'],
        ],
      );
    });

    const shipping = [
      ['a runtime dependency ships', 'express', ['node_modules/express'], true],
      ['a dev dependency is a build tool', 'vite', ['node_modules/vite'], false],
      [
        'a package with one shipped copy ships',
        'tar',
        ['node_modules/tar', 'node_modules/express/node_modules/tar'],
        true,
      ],
      ['a dev package an optional one also needs ships', 'shared', ['node_modules/shared'], true],
      [
        'electron ships, though it is a dev dependency',
        'electron',
        ['node_modules/electron'],
        true,
      ],
      [
        'electron ships from a workspace of its own too',
        'electron',
        ['packages/desktop/node_modules/electron'],
        true,
      ],
      [
        'a dev package with electron in its name is a build tool',
        'electron-builder',
        ['node_modules/electron-builder', 'node_modules/@types/electron'],
        false,
      ],
      ['a copy the lockfile does not know counts as shipped', 'new', ['node_modules/new'], true],
    ];
    for (const [rule, name, nodes, ships] of shipping)
      it(rule, () => {
        // Act
        const [finding] = findingsOf(
          reportOf(vulnerability(name, [advisory('GHSA-a')], nodes)),
          lockfile,
        );

        // Assert
        assert.equal(finding.ships, ships);
      });

    it('fails when a vulnerable package leads to no advisory', () => {
      // Act & Assert
      assert.throws(
        () =>
          findingsOf(
            reportOf(vulnerability('vite', ['tar']), vulnerability('tar', ['vite'])),
            lockfile,
          ),
        /names no advisory/,
      );
    });

    it('fails when a package is affected through one the report leaves out', () => {
      // Arrange
      const report = reportOf(
        vulnerability('vite', [advisory('GHSA-a')]),
        vulnerability('express', ['gone']),
      );

      // Act & Assert
      assert.throws(() => findingsOf(report, lockfile), /express.*gone.*not in the report/);
    });

    it('fails on an advisory with neither an address nor a number', () => {
      // Arrange
      const report = reportOf(
        vulnerability('vite', [advisory('GHSA-a', { url: undefined, source: undefined })]),
      );

      // Act & Assert
      assert.throws(() => findingsOf(report, lockfile), /neither.*vite/);
    });
  });

  describe('accepted findings', () => {
    const entry = { id: 'GHSA-a', reason: 'Not reached.', until: '2027-01-31' };
    const findings = findingsOf(reportOf(vulnerability('vite', [advisory('GHSA-a')])), lockfile);

    it('accepts a finding up to and including its end date, then fails it again', () => {
      // Act
      const onTheDay = judge(findings, [entry], '2027-01-31');
      const dayAfter = judge(findings, [entry], '2027-02-01');

      // Assert
      assert.equal(onTheDay.open.length, 0);
      assert.equal(onTheDay.accepted[0].until, '2027-01-31');
      assert.equal(dayAfter.open.length, 1);
      assert.equal(dayAfter.open[0].expired, '2027-01-31');
      assert.equal(dayAfter.accepted.length, 0);
    });

    it('names the entries that match no finding any more', () => {
      // Act
      const { open, unused } = judge(findings, [{ ...entry, id: 'GHSA-old' }], '2027-01-01');

      // Assert
      assert.equal(open.length, 1);
      assert.deepEqual(unused, ['GHSA-old']);
    });

    const invalid = [
      ['not JSON', '[', /not JSON/],
      ['not a list', '{}', /must be a list/],
      ['without an id', JSON.stringify([{ ...entry, id: '' }]), /entry 1.*"id"/],
      ['without a reason', JSON.stringify([{ ...entry, reason: ' ' }]), /entry 1.*"reason"/],
      ['without an end date', JSON.stringify([{ ...entry, until: undefined }]), /entry 1.*"until"/],
      [
        'with a date that does not exist',
        JSON.stringify([{ ...entry, until: '2027-02-31' }]),
        /entry 1.*"until"/,
      ],
      ['with the same id twice', JSON.stringify([entry, entry]), /entry 2.*twice/],
    ];
    for (const [what, text, message] of invalid)
      it(`refuses a list ${what}`, () => {
        // Act & Assert
        assert.throws(() => readAccepted(text), message);
      });

    it('can read the list in the repository', async () => {
      // Act & Assert
      assert.doesNotThrow(readAccepted.bind(null, await readFile(ACCEPTED_FILE, 'utf8')));
    });
  });

  describe('summaryOf', () => {
    it('keeps text from an advisory inside its table cell', () => {
      // Arrange
      const report = reportOf(
        vulnerability('vite', [
          advisory('GHSA-a', { title: 'a | b\n<img src=x> [x](http://evil)', url: 'javascript:1' }),
        ]),
      );

      // Act
      const summary = summaryOf(judge(findingsOf(report, lockfile), [], '2027-01-01'));

      // Assert
      const row = summary.split('\n').find((line) => line.startsWith('| vite'));
      assert.equal(
        row,
        '| vite | high | npm-1: a \\| b &lt;img src=x&gt; \\[x\\](http://evil) | Build tool only |',
      );
    });

    it('escapes a backslash, a backtick and an ampersand', () => {
      // Arrange
      const report = reportOf(
        vulnerability('vite', [advisory('GHSA-a', { title: 'a \\ `b` &lt;' })]),
      );

      // Act
      const summary = summaryOf(judge(findingsOf(report, lockfile), [], '2027-01-01'));

      // Assert
      assert.ok(summary.includes(': a \\\\ \\`b\\` &amp;lt; |'), summary);
    });
  });

  describe('the command', () => {
    let folder;
    beforeEach(async () => {
      folder = await mkdtemp(join(tmpdir(), 'cubo-audit-'));
    });
    afterEach(() => rm(folder, { recursive: true, force: true }));

    const run = async (text) => {
      const reportFile = join(folder, 'report.json');
      const summaryFile = join(folder, 'summary.md');
      await writeFile(reportFile, text);
      const { status, stdout } = spawnSync(process.execPath, [SCRIPT, reportFile], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_STEP_SUMMARY: summaryFile },
      });
      return { status, stdout, summary: await readFile(summaryFile, 'utf8') };
    };

    it('passes on a report without findings', async () => {
      // Act
      const { status, summary } = await run(JSON.stringify(reportOf()));

      // Assert
      assert.equal(status, 0);
      assert.match(summary, /No known problems/);
    });

    it('fails on a finding, and lists it in the run summary', async () => {
      // Act
      const { status, stdout, summary } = await run(
        JSON.stringify(reportOf(vulnerability('electron', [advisory('GHSA-a')]))),
      );

      // Assert
      assert.equal(status, 1);
      assert.match(stdout, /^::error.*1 known problem/m);
      assert.match(
        summary,
        /\| electron \| high \| \[GHSA-a\]\(https:\/\/github\.com\/advisories\/GHSA-a\): Problem GHSA-a \| \*\*Ships with the app\*\* \|/,
      );
    });

    it('fails apart from findings when the audit could not run', async () => {
      // Act
      const { status, stdout, summary } = await run('<html>\n::notice::x</html>');

      // Assert
      assert.equal(status, 2);
      assert.match(stdout, /^::error.*could not run/m);
      assert.doesNotMatch(stdout, /^::notice/m);
      assert.match(summary, /This is not a clean result/);
    });

    it('runs when it is started through a link', async () => {
      // Arrange
      const link = join(folder, 'link');
      await symlink(dirname(SCRIPT), link, 'junction');
      const reportFile = join(folder, 'report.json');
      await writeFile(reportFile, '<html>');

      // Act
      const { status, stdout } = spawnSync(
        process.execPath,
        [join(link, 'dependency-audit.mjs'), reportFile],
        { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } },
      );

      // Assert
      assert.equal(status, 2);
      assert.match(stdout, /could not run/);
    });

    it('asks the registry even when npm is set to work offline', () => {
      // Act
      const { status, stdout } = spawnSync(process.execPath, [SCRIPT], {
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_STEP_SUMMARY: '',
          npm_config_cache: join(folder, 'cache'),
          npm_config_fetch_retries: '0',
          npm_config_offline: 'true',
          npm_config_registry: 'http://127.0.0.1:1/',
        },
      });

      // Assert
      assert.equal(status, 2);
      assert.match(stdout, /could not run.*127\.0\.0\.1:1/);
    });
  });

  describe('main', () => {
    let folder;
    let log;
    beforeEach(async () => {
      folder = await mkdtemp(join(tmpdir(), 'cubo-audit-'));
      log = mock.method(console, 'log', () => {});
    });
    afterEach(async () => {
      log.mock.restore();
      await rm(folder, { recursive: true, force: true });
    });

    const printed = () => log.mock.calls.map((call) => call.arguments[0]);
    const found = ran(reportOf(vulnerability('vite', [advisory('GHSA-a')])), 1);

    const lists = [
      ['passes a finding that is accepted', '9999-12-31', 0, /### Accepted for now/],
      ['fails a finding accepted until a past date', '2000-01-01', 1, /2000-01-01, now over/],
    ];
    for (const [rule, until, exitCode, message] of lists)
      it(rule, async () => {
        // Arrange
        const acceptedFile = join(folder, 'accepted.json');
        await writeFile(
          acceptedFile,
          JSON.stringify([{ id: 'GHSA-a', reason: 'Not reached.', until }]),
        );

        // Act
        const result = main({ acceptedFile, spawn: () => found, summaryFile: '' });

        // Assert
        assert.equal(result, exitCode);
        assert.match(printed()[0], message);
      });

    it('audits the lockfile alone, dev dependencies included, online and for a limited time', () => {
      // Arrange
      const spawn = mock.fn(() => found);

      // Act
      main({ spawn, summaryFile: '' });

      // Assert
      const [command, args, options] = spawn.mock.calls[0].arguments;
      assert.equal(command, 'npm');
      assert.deepEqual(args, [
        'audit',
        '--json',
        '--package-lock-only',
        '--include=dev',
        '--offline=false',
      ]);
      assert.equal(options.timeout, AUDIT_TIMEOUT_MS);
      assert.equal(AUDIT_TIMEOUT_MS, 5 * 60 * 1000);
    });

    it('fails with the reason when the audit takes too long', () => {
      // Arrange
      const error = new Error('spawnSync npm ETIMEDOUT');

      // Act
      const result = main({
        spawn: () => ({ error, status: null, signal: 'SIGTERM', stdout: '', stderr: '' }),
        summaryFile: '',
      });

      // Assert
      assert.equal(result, 2);
      assert.match(printed()[0], /ETIMEDOUT/);
    });

    it('keeps the error annotation on one line, with its percent signs escaped', () => {
      // Arrange
      const error = new Error('50%\n::notice::x');

      // Act
      main({ spawn: () => ({ error }), summaryFile: '' });

      // Assert
      assert.equal(
        printed()[1],
        '::error title=Dependency check::The audit could not run, so nothing was checked: npm audit did not run: 50%25 ::notice::x',
      );
    });
  });
});
