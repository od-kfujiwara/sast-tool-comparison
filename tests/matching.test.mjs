import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getConfigurationDetails,
  getCriteria,
  matchCandidate,
  recommendDeliveries,
} from '../src/lib/matching.ts';
import { editorChoice, matchingQuestions } from '../src/lib/matching-options.ts';
import { getMatchingConfigurations } from '../src/lib/matching-evidence.ts';

const candidate = {
  key: 'example/scanner',
  coverage: { languages: ['Python'], integrations: {} },
  capabilities: {
    customRules: { status: 'unverified', text: '独自ルールの詳細は要確認です。' },
    customExtensions: { status: 'unverified', text: '拡張子の対応は要確認です。' },
  },
  languageNotes: '',
};
const supported = { status: 'supported', note: '構成を確認済みです。' };
const conditional = { status: 'conditional', note: '連携設定が必要です。' };

test('recommends every tied delivery type once, including alternatives from the same product', () => {
  const criteria = getCriteria(matchingQuestions(['Python']), { results: ['dashboard'] });
  const repoResults = { status: 'supported', note: 'リポジトリ単位で結果を確認できます。' };
  const standalone = { delivery: 'standalone', evidence: supported };
  const selfHosted = {
    delivery: 'self-hosted',
    evidence: supported,
    features: { 'repo-dashboard': repoResults },
  };
  const saas = { ...selfHosted, delivery: 'saas' };
  const hybrid = { ...saas, delivery: 'hybrid', features: { 'repo-dashboard': conditional } };

  const recommendations = recommendDeliveries([
    matchCandidate(candidate, criteria, [standalone, hybrid, selfHosted, saas]),
    matchCandidate({ ...candidate, key: 'another/scanner' }, criteria, [saas]),
  ]);

  assert.deepEqual(recommendations, ['self-hosted', 'saas']);
});

test('accepts either dashboard scope and keeps organization-wide scanning out of the diagnosis criteria', () => {
  const questions = matchingQuestions([]);
  assert.deepEqual(
    questions.find(({ id }) => id === 'results').choices.map(({ id }) => id),
    ['pr-report', 'dashboard'],
  );
  const criteria = getCriteria(questions, { results: ['dashboard', 'org-dashboard', 'org-scan'] });
  const unsupported = { status: 'unsupported', note: 'この構成では利用できません。' };
  const repo = { delivery: 'saas', evidence: supported, features: { 'repo-dashboard': supported } };
  const org = {
    ...repo,
    features: { 'repo-dashboard': unsupported, 'org-dashboard': conditional },
  };
  const noDashboard = { ...org, features: { ...org.features, 'org-dashboard': unsupported } };

  assert.equal(criteria.length, 1);
  assert.equal(matchCandidate(candidate, criteria, [repo]).group, 'matches');
  assert.equal(matchCandidate(candidate, criteria, [org]).checks[0].status, 'conditional');
  assert.equal(matchCandidate(candidate, criteria, [noDashboard]).group, 'mismatch');
  const { scans, results } = getConfigurationDetails(candidate, org);
  assert.equal(scans.length, 0);
  assert.deepEqual(
    results.map(({ status }) => status),
    ['unverified', 'unsupported', 'conditional'],
  );
});

test('matches PR reporting alongside a full scan, without requiring a diff scan', () => {
  const criteria = getCriteria(matchingQuestions([]), {
    trigger: ['push-or-pull'],
    scope: ['full'],
    results: ['pr-report', 'dashboard'],
  });
  const route = {
    delivery: 'saas',
    evidence: supported,
    scans: { pull: { event: supported, scopes: { full: supported } } },
    features: { 'pr-report': supported, 'org-dashboard': supported },
  };
  assert.equal(matchCandidate(candidate, criteria, [route]).group, 'matches');
  assert.equal(
    matchCandidate(candidate, criteria, [{ ...route, features: { 'org-dashboard': supported } }])
      .group,
    'review',
  );
});

test('leaves the recommendation empty when the only candidates need review or conflict with the policy', () => {
  const criteria = getCriteria(matchingQuestions(['Python']), { transfer: ['none'] });
  const saas = { delivery: 'saas', transfer: 'code', evidence: supported };
  const selfHosted = { delivery: 'self-hosted', evidence: supported };
  const matches = [
    matchCandidate(candidate, criteria, [saas]),
    matchCandidate({ ...candidate, key: 'another/scanner' }, criteria, [selfHosted]),
  ];
  assert.deepEqual(
    matches.map(({ group }) => group),
    ['mismatch', 'review'],
  );
  assert.deepEqual(recommendDeliveries(matches), []);
});

test('does not inherit CLI extension support on the Semgrep managed scan route', () => {
  const [{ routes }] = getMatchingConfigurations('semgrep/semgrep-code');
  const [ci, managed] = routes;
  const criteria = getCriteria(matchingQuestions([]), { customization: ['extensions'] });
  const offering = {
    ...candidate,
    capabilities: {
      customExtensions: { status: 'conditional', text: '対象ファイルをCLIに直接渡します。' },
    },
  };
  assert.equal(matchCandidate(offering, criteria, [ci]).checks[0].status, 'conditional');
  const managedMatch = matchCandidate(offering, criteria, [managed]);
  assert.equal(managedMatch.group, 'review');
  assert.match(managedMatch.checks[0].note, /マネージドスキャン/);
});

test('normal pull request reporting is supported while restrictions retain their specific reason', () => {
  const [{ routes: checkmarx }] = getMatchingConfigurations('checkmarx/one-sast');
  const [{ routes: githubAI }] = getMatchingConfigurations('github/ai-scan');
  const criteria = getCriteria(matchingQuestions([]), { results: ['pr-report'] });

  assert.equal(matchCandidate(candidate, criteria, checkmarx).checks[0].status, 'supported');
  const [check] = matchCandidate(candidate, criteria, githubAI).checks;
  assert.equal(check.status, 'conditional');
  assert.match(check.note, /既定または保護ブランチ/);
  assert.equal(check.cardNote, '既定・保護ブランチ宛ての対象PRのみ');
});

test('describes the transfer of the selected route without grading permission to send code', () => {
  const questions = matchingQuestions([]);
  const [permitted] = getCriteria(questions, { transfer: ['code'] });
  const [restricted] = getCriteria(questions, { transfer: ['none'] });
  const route = { delivery: 'saas', transfer: 'code', evidence: supported };
  const [description] = matchCandidate(candidate, [permitted], [route]).checks;
  assert.equal(description.label, 'データの送信');
  assert.equal(description.badgeLabel, null);
  assert.match(description.summary, /提供元のサービスに送ります/);
  assert.equal(matchCandidate(candidate, [restricted], [route]).checks[0].badgeLabel, '条件外');

  const [, github] = getMatchingConfigurations('github/codeql')[0].routes;
  const [results] = matchCandidate(candidate, [restricted], [github]).checks;
  assert.match(results.summary, /解析結果（SARIF）をGitHubに送信/);
  assert.equal(results.badgeLabel, '条件付き');
});

test('states what each selected trigger can do and leaves undocumented behavior unconfirmed', () => {
  const criteria = getCriteria(matchingQuestions(['Python']), {
    language: ['Python'],
    trigger: ['push-or-pull'],
  });
  const route = { delivery: 'saas', evidence: supported, scans: { push: { event: supported } } };
  const [language, undocumented] = matchCandidate(candidate, criteria, [route]).checks;
  assert.equal(language.summary, 'Pythonのコードを解析できます。');
  assert.match(undocumented.summary, /Push時にスキャンを実行できます。/);
  assert.match(undocumented.summary, /PR時にスキャンを実行できるかは公開資料で確認できません。/);
  const noPull = {
    ...route,
    scans: {
      ...route.scans,
      pull: { event: { status: 'unsupported', note: 'PRは対象外です。' } },
    },
  };
  const [, scan] = matchCandidate(candidate, criteria, [noPull]).checks;
  assert.equal(scan.status, 'supported');
  assert.match(scan.summary, /PR時にスキャンを実行できません。/);
  assert.match(scan.note, /PRは対象外です。/);
});

test('applies Coverity transfer conditions only when the answer restricts external transfer', () => {
  const [{ routes }] = getMatchingConfigurations('coverity/coverity-analysis');
  const questions = matchingQuestions([]);
  const unrestricted = getCriteria(questions, { transfer: ['code'] });
  const restricted = getCriteria(questions, { transfer: ['none'] });

  const [unrestrictedCheck] = matchCandidate(candidate, unrestricted, routes).checks;
  assert.equal(unrestrictedCheck.status, 'supported');
  assert.equal(unrestrictedCheck.cardNote, undefined);
  const [check] = matchCandidate(candidate, restricted, routes).checks;
  assert.equal(check.status, 'conditional');
  assert.match(check.note, /自社のCoverity Connectに限定/);
  assert.equal(check.cardNote, '結果の送信先を自社のCoverity Connectに限定');
});

test('allows uploading CodeQL results to GitHub when transfers to other services are disallowed', () => {
  const criteria = getCriteria(matchingQuestions([]), {
    transfer: ['none'],
    trigger: ['push-or-pull'],
  });
  const [codeql] = getMatchingConfigurations('github/codeql');
  const [semgrep] = getMatchingConfigurations('semgrep/semgrep-code');
  const [aiScan] = getMatchingConfigurations('github/ai-scan');

  assert.equal(matchCandidate(candidate, criteria, codeql.routes).group, 'matches');
  assert.equal(matchCandidate(candidate, criteria, semgrep.routes).group, 'mismatch');
  assert.equal(matchCandidate(candidate, criteria, aiScan.routes).group, 'review');
});

test('lists GitHub Code Security by plan and feature for private repositories', () => {
  const [team, cloud, server] = getMatchingConfigurations('github/codeql');
  const pullRequestScans = getMatchingConfigurations('github/ai-scan');
  const repositoryScans = getMatchingConfigurations('github/ai-scan-repository');
  assert.deepEqual(
    [team.id, cloud.id, server.id],
    ['team', 'enterprise-cloud', 'enterprise-server'],
  );
  assert.deepEqual(
    pullRequestScans.map(({ id }) => id),
    ['team', 'enterprise-cloud'],
  );
  assert.deepEqual(
    repositoryScans.map(({ id }) => id),
    ['team', 'enterprise-cloud'],
  );
  assert.equal(pullRequestScans[0].relatedFeature, undefined);
  assert.equal(pullRequestScans[1].relatedFeature.name, 'Scan for AI Applications');
  assert.ok(repositoryScans.every(({ relatedFeature }) => !relatedFeature));

  const criteria = getCriteria(matchingQuestions([]), { transfer: ['none'] });
  const cloudMatch = matchCandidate({ ...candidate, routes: cloud.routes }, criteria);
  const serverMatch = matchCandidate({ ...candidate, routes: server.routes }, criteria);

  assert.deepEqual(
    [cloudMatch.route, ...cloudMatch.alternatives.map(({ route }) => route)].map(
      ({ delivery }) => delivery,
    ),
    ['saas', 'standalone', 'hybrid'],
  );
  assert.match(cloudMatch.checks[0].summary, /GitHubの環境でソースコードを解析/);
  assert.equal(serverMatch.route.delivery, 'self-hosted');
  assert.deepEqual(serverMatch.alternatives, []);
  const { scans, scanScopes, results } = getConfigurationDetails(candidate, cloud.routes[1]);
  assert.ok(scans.some(({ label }) => label === '定期実行'));
  assert.ok(scanScopes.some(({ label }) => label === 'リポジトリ全体（Push時・PR時・定期実行）'));
  assert.equal(scanScopes.filter(({ label }) => label.startsWith('リポジトリ全体')).length, 1);
  assert.ok(results.some(({ label, status }) => label === 'PR上' && status === 'supported'));
});

test('lists GitLab by contract and evaluates dashboards against the subscription tier', () => {
  const configurations = getMatchingConfigurations('gitlab/standard-sast');
  const criteria = getCriteria(matchingQuestions([]), { results: ['dashboard'] });

  assert.deepEqual(
    configurations.map(({ id, routes, pricingModel }) => [
      id,
      routes[0].delivery,
      pricingModel,
      matchCandidate({ ...candidate, routes }, criteria).group,
    ]),
    [
      ['free-gitlab-com', 'saas', 'free-private', 'mismatch'],
      ['premium-gitlab-com', 'saas', 'published', 'mismatch'],
      ['ultimate-gitlab-com', 'saas', 'quote', 'matches'],
      ['free-self-managed', 'self-hosted', 'free-private', 'mismatch'],
      ['premium-self-managed', 'self-hosted', 'published', 'mismatch'],
      ['ultimate-self-managed', 'self-hosted', 'quote', 'matches'],
      ['ultimate-dedicated', 'saas', 'quote', 'matches'],
    ],
  );
  assert.deepEqual(getMatchingConfigurations('gitlab/advanced-sast'), []);
});

test('treats normal GitLab CI setup as supported and distinguishes actual limitations', () => {
  const questions = matchingQuestions([]);
  const basic = getMatchingConfigurations('gitlab/standard-sast').find(
    ({ id }) => id === 'free-self-managed',
  );
  const ultimate = getMatchingConfigurations('gitlab/standard-sast').find(
    ({ id }) => id === 'ultimate-self-managed',
  );
  const run = getCriteria(questions, {
    trigger: ['push-or-pull', 'schedule'],
    scope: ['full'],
  });

  assert.deepEqual(
    matchCandidate(candidate, run, basic.routes).checks.map(({ status }) => status),
    ['supported', 'supported', 'supported'],
  );
  const diff = getCriteria(questions, { trigger: ['push-or-pull'], scope: ['diff'] });
  assert.equal(matchCandidate(candidate, diff, basic.routes).group, 'mismatch');
  const differential = matchCandidate(candidate, diff, ultimate.routes).checks[1];
  assert.equal(differential.status, 'conditional');
  assert.deepEqual(differential.timings, ['push', 'pull']);
  assert.match(differential.note, /レビューが1件のときだけ差分解析/);
  assert.match(differential.cardNote, /Push時の差分解析/);

  const transfer = getCriteria(questions, { transfer: ['none'] });
  const restriction = matchCandidate(candidate, transfer, ultimate.routes).checks[0];
  assert.equal(restriction.status, 'conditional');
  assert.match(restriction.note, /コードや解析結果を外部に送る連携を使わない/);
});

test('counts both GitLab Ultimate analyzers for language coverage and limits diffs to Advanced SAST', () => {
  const configurations = getMatchingConfigurations('gitlab/standard-sast');
  const free = configurations.find(({ id }) => id === 'free-gitlab-com');
  const ultimate = configurations.find(({ id }) => id === 'ultimate-gitlab-com');
  const advancedCoverage = {
    'advanced-sast': {
      coverage: { languages: ['PHP', 'Rust'], integrations: {} },
      source: 'https://docs.gitlab.com/user/application_security/sast/gitlab_advanced_sast/',
    },
  };
  const standard = { ...candidate, coverage: { languages: ['Apex', 'PHP'], integrations: {} } };
  const combined = { ...standard, routes: ultimate.routes, additionalCoverage: advancedCoverage };
  const questions = matchingQuestions(['Apex', 'PHP', 'Rust']);
  const run = (language, scope) =>
    getCriteria(questions, { language, trigger: ['push-or-pull'], scope: [scope] });

  assert.deepEqual(ultimate.additionalOfferings, ['advanced-sast']);
  assert.equal(matchCandidate(standard, run(['Rust'], 'full'), free.routes).group, 'mismatch');
  assert.equal(matchCandidate(combined, run(['Apex', 'Rust'], 'full')).group, 'matches');
  assert.equal(matchCandidate(combined, run(['PHP'], 'diff')).group, 'matches');
  const mixedDiff = matchCandidate(combined, run(['Apex', 'PHP'], 'diff'));
  assert.equal(mixedDiff.group, 'mismatch');
  assert.match(
    mixedDiff.checks.find(({ question }) => question === 'scope').note,
    /Apexはこのスキャン範囲の対象外/,
  );
});

test('offers all verified execution methods for the selected conditions, including conditional routes', () => {
  const criteria = getCriteria(matchingQuestions([]), {
    transfer: ['none'],
    trigger: ['schedule'],
  });
  const local = {
    delivery: 'self-hosted',
    transfer: 'none',
    evidence: supported,
    scans: { schedule: { event: supported } },
  };
  const build = { ...local, integration: 'jenkins', evidence: conditional };
  const actions = { ...local, integration: 'actions-runner' };
  const external = { ...local, integration: 'actions-remote', transfer: 'code' };
  const unknown = { ...local, integration: 'github-app', transfer: undefined };
  const match = matchCandidate(candidate, criteria, [build, actions, external, unknown]);

  assert.equal(match.route.integration, 'actions-runner');
  assert.deepEqual(
    match.alternatives.map(({ route }) => route.integration),
    ['jenkins'],
  );
});

test('matches Push or PR on the selected route only when that timing supports the requested scope', () => {
  const criteria = getCriteria(matchingQuestions([]), {
    trigger: ['push-or-pull'],
    scope: ['diff'],
  });
  const pullDiff = {
    delivery: 'saas',
    evidence: supported,
    scans: { push: { event: supported }, pull: { event: supported, scopes: { diff: supported } } },
  };
  const pushDiff = {
    ...pullDiff,
    scans: { push: { event: supported, scopes: { diff: supported } } },
  };

  const pullMatch = matchCandidate(candidate, criteria, [pullDiff]);
  assert.equal(pullMatch.group, 'matches');
  assert.equal(pullMatch.checks[1].label, 'Push・PRの差分');
  assert.deepEqual(pullMatch.checks[1].timings, ['pull']);
  assert.deepEqual(matchCandidate(candidate, criteria, [pushDiff]).checks[1].timings, ['push']);

  const both = { ...pullDiff, scans: { ...pullDiff.scans, push: pushDiff.scans.push } };
  assert.deepEqual(matchCandidate(candidate, criteria, [both]).checks[1].timings, ['push', 'pull']);

  const unknownScope = {
    ...pullDiff,
    scans: { push: { event: supported }, pull: { event: supported } },
  };
  assert.equal(matchCandidate(candidate, criteria, [unknownScope]).group, 'review');
});

test('requires both selected scopes on the same route and only considers selected timings', () => {
  const questions = matchingQuestions([]);
  const scopes = ['full', 'diff'];
  const criteria = getCriteria(questions, {
    trigger: ['push-or-pull', 'schedule'],
    scope: scopes,
  });
  const route = {
    delivery: 'saas',
    evidence: supported,
    scans: {
      pull: { event: supported, scopes: { diff: supported } },
      schedule: { event: supported, scopes: { full: supported } },
    },
  };
  const match = matchCandidate(candidate, criteria, [route]);
  assert.equal(match.group, 'matches');
  assert.deepEqual(
    match.checks.filter(({ scope }) => scope).map(({ scope, timings }) => [scope, timings]),
    [
      ['full', ['schedule']],
      ['diff', ['pull']],
    ],
  );

  const pushOrPull = getCriteria(questions, { trigger: ['push-or-pull'], scope: scopes });
  assert.equal(matchCandidate(candidate, pushOrPull, [route]).group, 'review');

  const splitRoutes = [
    { ...route, scans: { ...route.scans, schedule: { event: supported } } },
    { ...route, scans: { ...route.scans, pull: { event: supported } } },
  ];
  assert.equal(matchCandidate(candidate, criteria, splitRoutes).group, 'review');
});

test('ignores unavailable scopes and lets an unanswered timing match a full scan at any timing', () => {
  const questions = matchingQuestions([]);
  const scope = ['full', 'diff'];
  const editorOnly = getCriteria(questions, { trigger: [editorChoice.id], scope });
  assert.deepEqual(
    editorOnly.map(({ label }) => label),
    [editorChoice.label],
  );

  const scheduleOnly = getCriteria(questions, { trigger: ['schedule'], scope });
  assert.deepEqual(scheduleOnly[1].scan, { scope: 'full', triggers: ['schedule'] });
  assert.equal(scheduleOnly.length, 2);

  const anyTiming = getCriteria(questions, { scope });
  const route = {
    delivery: 'standalone',
    evidence: supported,
    scans: { manual: { event: supported, scopes: { full: supported } } },
  };
  const match = matchCandidate(candidate, anyTiming, [route]);
  assert.equal(match.group, 'matches');
  assert.deepEqual(
    match.checks.map(({ scope, timings }) => [scope, timings]),
    [['full', ['manual']]],
  );
});

test('checks the VS Code transfer policy separately when both editor and CI scans are selected', () => {
  const criteria = getCriteria(matchingQuestions([]), {
    transfer: ['none'],
    trigger: ['vscode-live', 'push-or-pull'],
  });
  assert.equal(criteria[1].label, editorChoice.label);
  assert.equal(criteria[1].scan, undefined);

  const route = {
    delivery: 'hybrid',
    transfer: 'none',
    evidence: supported,
    scans: { push: { event: supported } },
    editor: { transfer: 'code', evidence: conditional },
  };
  const blocked = matchCandidate(candidate, criteria, [route]);
  assert.equal(blocked.group, 'mismatch');
  assert.deepEqual(
    blocked.checks.map(({ status }) => status),
    ['supported', 'unsupported', 'supported'],
  );

  const localEditor = { ...route, editor: { ...route.editor, transfer: 'none' } };
  assert.equal(matchCandidate(candidate, criteria, [localEditor]).group, 'matches');
});

test('uses the editor-only route for the editor timing and leaves it out of CI-only matching', () => {
  const questions = matchingQuestions([]);
  const [{ routes: sonarqube }] = getMatchingConfigurations('sonarqube/community-build');
  const editorCriteria = getCriteria(questions, { trigger: ['vscode-live'] });
  const editorMatch = matchCandidate(candidate, editorCriteria, sonarqube);
  assert.equal(editorMatch.group, 'matches');
  assert.match(editorMatch.route.method, /VS Code/);
  assert.equal(
    editorMatch.alternatives.some(({ route }) => route.editorOnly),
    false,
  );

  const ciCriteria = getCriteria(questions, {
    trigger: ['push-or-pull'],
  });
  const ciMatch = matchCandidate(candidate, ciCriteria, sonarqube);
  assert.equal(ciMatch.group, 'matches');
  assert.equal(ciMatch.route.editorOnly, undefined);
  assert.deepEqual(ciMatch.checks[0].timings, ['push']);
  assert.ok(ciMatch.alternatives.some(({ route }) => route.integration === 'jenkins'));
});
