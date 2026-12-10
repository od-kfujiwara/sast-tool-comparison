import assert from 'node:assert/strict';
import test from 'node:test';
import { assessCoverage } from '../src/lib/coverage.ts';

const versions = {
  Python: {
    ranges: [{ from: '3.9', through: '3.12' }],
    text: 'Python 3.9–3.12',
  },
};

test('rejects an unavailable integration even when the language is supported', () => {
  assert.deepEqual(assessCoverage({ languages: ['Python'], integrations: {} }, ['Python'], 'cli'), {
    status: 'unsupported',
    notes: [],
  });
});

test('keeps the most restrictive status and preserves the order of unique notes', () => {
  const coverage = {
    languages: ['Python'],
    languageScope: 'partial',
    languageRules: [{ languages: ['Python'], status: 'conditional', note: '追加設定が必要' }],
    integrations: {
      cli: {
        languageRules: [{ languages: ['Python'], status: 'unsupported', note: 'CLI対象外' }],
        text: 'CLIの条件',
      },
    },
  };
  assert.deepEqual(assessCoverage(coverage, ['Python', 'Ruby', 'Python'], 'cli'), {
    status: 'unsupported',
    notes: [
      'Python 追加設定が必要',
      'Python CLI対象外',
      'Ruby の対応は要確認',
      'Ruby とこの実行方式の組み合わせは要確認',
      'CLIの条件',
    ],
  });
});

test('includes version range endpoints and prefers a narrower route-specific range', () => {
  const coverage = {
    languages: ['Python'],
    versions,
    integrations: {
      cli: {
        coverage: 'supported',
        versions: {
          Python: { ranges: [{ from: '3.10', through: '3.11' }], text: 'CLIでは Python 3.10–3.11' },
        },
        text: 'CLIの条件',
      },
    },
  };
  for (const version of ['3.9', '3.12']) {
    assert.deepEqual(assessCoverage(coverage, ['Python'], undefined, version), {
      status: 'supported',
      notes: ['Python 3.9–3.12'],
    });
  }
  assert.deepEqual(assessCoverage(coverage, ['Python'], 'cli', '3.9'), {
    status: 'unverified',
    notes: ['CLIでは Python 3.10–3.11', 'CLIの条件'],
  });
});

test('requires confirmation of general version ranges on routes without general coverage', () => {
  const coverage = {
    languages: ['Python'],
    versions,
    integrations: {
      cli: {
        languageRules: [{ languages: ['Python'], status: 'supported', note: 'CLIで対応' }],
        text: 'CLIの条件',
      },
    },
  };
  assert.deepEqual(assessCoverage(coverage, ['Python'], 'cli', '3.11'), {
    status: 'unverified',
    notes: ['Python CLIで対応', 'Python 3.9–3.12', 'Python 3.11 の対応範囲は要確認', 'CLIの条件'],
  });
});
