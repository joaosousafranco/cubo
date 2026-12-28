import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ACCEPTED_FILE,
  findingsOf,
  judge,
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
      ['the report has another format', ran({ auditReportVersion: 3 }, 0), /not an audit report/],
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
        () => findingsOf(reportOf(vulnerability('vite', ['gone'])), lockfile),
        /names no advisory/,
      );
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
  });
});
