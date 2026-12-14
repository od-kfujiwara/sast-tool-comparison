import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import { parse } from 'yaml';
import {
  getConfigurationDetails,
  getCriteria,
  getPlanDetails,
  matchCandidate,
  recommendDeliveries,
} from '../src/lib/matching.ts';
import { editorChoice, matchingQuestions } from '../src/lib/matching-options.ts';
import { getMatchingCatalog, resolveConfiguration } from '../src/lib/matching-catalog.ts';
import { toolSchema } from '../src/lib/tool-schema.ts';

const tools = new Map();
function readTool(id) {
  const source = readFileSync(new URL(`../src/data/tools/${id}.yaml`, import.meta.url), 'utf8');
  return parse(source, { merge: true });
}

function getMatchingConfigurations(key) {
  const [id, offeringId] = key.split('/');
  if (!tools.has(id)) tools.set(id, toolSchema.parse(readTool(id)));
  const offering = tools.get(id).offerings.find((offering) => offering.id === offeringId);
  assert.ok(offering, `Unknown offering: ${key}`);
  return offering.diagnosis.map(resolveConfiguration);
}

test('prioritizes plan and service labels, appending features only to distinguish candidates', () => {
  const { cards } = getMatchingCatalog(
    ['checkmarx', 'codacy', 'github', 'gitlab', 'sonarqube'].map((id) => ({
      id,
      data: toolSchema.parse(readTool(id)),
    })),
  );
  const byKey = new Map(cards.map((card) => [card.key, card]));
  const cxSast = byKey.get('checkmarx/on-premises-sast');
  assert.equal(cxSast.product, 'Checkmarx');
  assert.equal(cxSast.subtitle, 'CxSAST');
  assert.equal(cxSast.name, 'SAST · CxSAST');
  assert.deepEqual(cxSast.deliveries, ['self-hosted']);
  const checkmarxOne = byKey.get('checkmarx/one-sast');
  assert.equal(checkmarxOne.product, 'Checkmarx');
  assert.equal(checkmarxOne.subtitle, 'Checkmarx One');
  assert.equal(byKey.get('codacy/codacy-team').subtitle, 'Team');
  assert.equal(byKey.get('codacy/codacy-business').subtitle, 'Business');
  assert.equal(byKey.get('github/codeql/team').subtitle, 'GitHub Team');
  assert.equal(byKey.has('github/ai-scan/team'), false);
  assert.equal(byKey.get('github/codeql/enterprise-server').subtitle, 'GitHub Enterprise Server');
  assert.equal(
    byKey.get('gitlab/standard-sast/ultimate-dedicated').subtitle,
    'Ultimate · GitLab Dedicated',
  );
  const sonarCommunity = byKey.get('sonarqube/community-build/community-build');
  assert.equal(sonarCommunity.subtitle, 'Community Build');
  assert.equal(sonarCommunity.name, 'Community Build');
});

test('rejects unknown diagnosis evidence sources', () => {
  const tool = readTool('coverity');
  tool.offerings[0].diagnosis[0].routes[0].evidence.source = 'no-such-source';

  const result = toolSchema.safeParse(tool);
  assert.ok(!result.success);
  assert.deepEqual(result.error.issues[0].path, [
    'offerings',
    0,
    'diagnosis',
    0,
    'routes',
    0,
    'evidence',
    'source',
  ]);
});

test('rejects a scope linking to an analyzer not selected by its configuration', () => {
  const tool = readTool('gitlab');
  const configuration = tool.offerings[0].diagnosis.find(({ additionalOfferings }) =>
    additionalOfferings?.includes('advanced-sast'),
  );
  assert.ok(configuration);
  configuration.additionalOfferings = ['missing-analyzer'];

  const result = toolSchema.safeParse(tool);
  assert.ok(!result.success);
  assert.ok(
    result.error.issues.some(
      ({ path, message }) =>
        path.at(-2) === 'additionalOfferings' && message.includes('missing-analyzer'),
    ),
  );
  assert.ok(
    result.error.issues.some(
      ({ path, message }) =>
        path.at(-1) === 'languageOffering' && message.includes('advanced-sast'),
    ),
  );
});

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
  const { scans, scanScopes, results } = getConfigurationDetails(candidate, org);
  assert.deepEqual(
    scans.map(({ icon, status }) => [icon, status]),
    ['vscode-live', 'push', 'pull', 'schedule', 'manual'].map((icon) => [icon, 'unverified']),
  );
  assert.deepEqual(
    scanScopes.map(({ icon, status }) => [icon, status]),
    ['diff', 'full', 'org-scan'].map((icon) => [icon, 'unverified']),
  );
  assert.deepEqual(
    results.map(({ icon, status }) => [icon, status]),
    [
      ['pr-report', 'unverified'],
      ['repo-dashboard', 'unsupported'],
      ['org-dashboard', 'conditional'],
    ],
  );
});

test('keeps distinct timing conditions within a single scope card', () => {
  const source = 'https://example.com/full-scan';
  const { scanScopes } = getConfigurationDetails(candidate, {
    delivery: 'saas',
    evidence: supported,
    scans: {
      push: { event: supported, scopes: { full: { ...supported, source } } },
      pull: { event: conditional, scopes: { full: { ...supported, source } } },
    },
  });

  assert.deepEqual(
    scanScopes.map(({ icon }) => icon),
    ['diff', 'full', 'org-scan'],
  );
  const full = scanScopes.find(({ icon }) => icon === 'full');
  assert.deepEqual(
    full.entries.map(({ label, status, source }) => [label, status, source]),
    [
      ['Push時', 'supported', source],
      ['PR時', 'conditional', source],
    ],
  );
  assert.match(full.entries[1].note, /連携設定が必要/);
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
  const ci = routes.find(({ integration }) => integration === 'actions-runner');
  const managed = routes.find(({ integration }) => integration === 'github-app');
  assert.ok(ci && managed);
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
  assert.match(managedMatch.checks[0].note, /未知の拡張子/);
});

test('normal pull request reporting is supported while restrictions retain their specific reason', () => {
  const [{ routes: checkmarx }] = getMatchingConfigurations('checkmarx/one-sast');
  const githubTool = toolSchema.parse(readTool('github'));
  const { candidates } = getMatchingCatalog([{ id: 'github', data: githubTool }]);
  const githubCodeSecurity = candidates.find(({ key }) => key === 'github/codeql/team');
  const { relatedFeature } = githubCodeSecurity;
  const criteria = getCriteria(matchingQuestions([]), { results: ['pr-report'] });

  assert.equal(matchCandidate(candidate, criteria, checkmarx).checks[0].status, 'supported');
  const [check] = matchCandidate(githubCodeSecurity, criteria).checks;
  assert.equal(check.status, 'supported');
  const pull = getConfigurationDetails(githubCodeSecurity, githubCodeSecurity.routes[1]).scans.find(
    ({ icon }) => icon === 'pull',
  );
  assert.equal(pull.entries[0].label, 'AI Scan（追加機能）');
  assert.equal(pull.entries[0].status, relatedFeature.status);
  assert.match(pull.entries[0].note, /既定・保護ブランチ宛て/);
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
  assert.equal(results.badgeLabel, '条件内');
});

test('shows only transfer destinations established for the selected route', () => {
  const [local, hybrid, hosted] = getMatchingConfigurations('github/codeql')[0].routes;
  const cloud = { delivery: 'saas', transfer: 'code', evidence: supported };
  const dashboard = { ...cloud, features: { 'repo-dashboard': supported } };
  const destinations = (route) => getConfigurationDetails(candidate, route).transfer.destinations;

  assert.deepEqual(destinations(local), { code: '実行環境内', findings: '実行環境にSARIFを保存' });
  assert.deepEqual(destinations(hybrid), { code: '実行環境内', findings: 'GitHubへ送信' });
  assert.deepEqual(destinations(hosted), { code: 'GitHubの環境内', findings: 'GitHubで管理' });
  assert.deepEqual(destinations(dashboard), {
    code: '提供元のサービスへ送信',
    findings: undefined,
  });
  assert.deepEqual(destinations(), { code: undefined, findings: undefined });
  assert.equal(getConfigurationDetails(candidate, cloud).transfer.note, '');
  assert.match(getConfigurationDetails(candidate, hybrid).transfer.note, /SARIF形式/);

  const plan = {
    ...candidate,
    routes: [local, hybrid, hosted],
    serviceFindings: { note: '補足', sources: [] },
  };
  const transfer = getPlanDetails(plan, local).transfer;
  assert.equal(transfer.destinations.findings, '実行方法によって異なります');
  assert.deepEqual(
    transfer.findingsByMethod.map(({ destination }) => destination),
    ['実行環境にSARIFを保存', 'GitHubへ送信', 'GitHubで管理'],
  );
  assert.equal(
    getConfigurationDetails(plan, local).transfer.destinations.findings,
    '実行環境にSARIFを保存',
  );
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
  assert.equal(matchCandidate(candidate, criteria, codeql.routes).group, 'matches');
  const local = semgrep.routes.find(({ delivery }) => delivery === 'standalone');
  const connected = semgrep.routes.filter(({ integration }) => integration);
  assert.ok(local);
  assert.equal(connected.length, 2);
  for (const route of connected) {
    const match = matchCandidate(candidate, criteria, [route]);
    assert.equal(match.group, 'mismatch');
    assert.equal(
      match.checks.find(({ question }) => question === 'transfer').status,
      'unsupported',
    );
  }
  const localMatch = matchCandidate(candidate, criteria, [local]);
  assert.equal(localMatch.group, 'review');
  assert.equal(
    localMatch.checks.find(({ question }) => question === 'transfer').status,
    'conditional',
  );
  assert.equal(
    localMatch.checks.find(({ question }) => question === 'trigger').status,
    'unverified',
  );
  assert.equal(matchCandidate(candidate, criteria, semgrep.routes).group, 'review');
  assert.deepEqual(getMatchingConfigurations('github/ai-scan'), []);
});

test('lists GitHub Code Security by contract and keeps AI Scan as supplementary coverage', () => {
  const [team, cloud, server] = getMatchingConfigurations('github/codeql');
  assert.deepEqual(
    [team.id, cloud.id, server.id],
    ['team', 'enterprise-cloud', 'enterprise-server'],
  );
  assert.deepEqual(team.additionalOfferings, ['ai-scan', 'ai-scan-repository']);
  assert.deepEqual(cloud.additionalOfferings, ['ai-scan', 'ai-scan-repository']);
  assert.equal(server.additionalOfferings, undefined);
  assert.equal(team.relatedFeature.status, 'conditional');
  assert.equal(cloud.relatedFeature.status, 'conditional');
  assert.equal(server.relatedFeature.status, 'unverified');
  assert.match(server.relatedFeature.note, /設定API/);
  assert.match(server.relatedFeature.note, /PRスキャン/);
  assert.deepEqual(getMatchingConfigurations('github/ai-scan'), []);
  assert.deepEqual(getMatchingConfigurations('github/ai-scan-repository'), []);

  const githubTool = toolSchema.parse(readTool('github'));
  const { cards, candidates } = getMatchingCatalog([{ id: 'github', data: githubTool }]);
  assert.equal(cards.length, 3);
  const teamCandidate = candidates.find(({ key }) => key === 'github/codeql/team');
  const cloudCandidate = candidates.find(({ key }) => key === 'github/codeql/enterprise-cloud');
  const serverCandidate = candidates.find(({ key }) => key === 'github/codeql/enterprise-server');
  const teamCard = cards.find(({ key }) => key === teamCandidate.key);
  const cloudCard = cards.find(({ key }) => key === cloudCandidate.key);
  const serverCard = cards.find(({ key }) => key === serverCandidate.key);
  assert.ok(
    teamCard.priceRows.some(
      ({ heading, label }) => heading === '基本料金' && label === '$4 / ユーザー / 月',
    ),
  );
  assert.ok(cloudCard.priceRows.some(({ label }) => label === '$21 / ユーザー / 月'));
  assert.ok(serverCard.priceRows.some(({ label }) => label === '要問い合わせ'));
  assert.ok(teamCard.priceRows.some(({ label }) => label === '$30 / アクティブコミッター / 月'));
  assert.match(teamCard.japaneseSupport.note, /要確認/);
  assert.match(cloudCard.japaneseSupport.note, /9:00〜17:00/);
  assert.match(serverCard.japaneseSupport.note, /9:00〜17:00/);
  assert.match(teamCard.japaneseSupport.sources[0].url, /\/ja\//);
  assert.equal(teamCandidate.routes[1].scans.pull.scopes.diff.status, 'supported');
  assert.equal(teamCandidate.routes[3].scans.pull.scopes.diff.status, 'conditional');
  assert.equal(serverCandidate.routes[1].scans.pull.scopes.diff.status, 'conditional');
  const teamDetails = getConfigurationDetails(teamCandidate, teamCandidate.routes[1]);
  const cloudDetails = getConfigurationDetails(cloudCandidate, cloudCandidate.routes[1]);
  assert.equal(
    teamDetails.scans.find(({ icon }) => icon === 'pull').entries[0].status,
    'conditional',
  );
  assert.equal(
    getConfigurationDetails(teamCandidate, teamCandidate.routes[0]).scans.find(
      ({ icon }) => icon === 'pull',
    ).entries,
    undefined,
  );
  assert.equal(
    cloudDetails.scans.find(({ icon }) => icon === 'pull').entries[0].source,
    cloudCandidate.relatedFeature.href,
  );

  const criteria = getCriteria(matchingQuestions([]), { transfer: ['none'] });
  const cloudMatch = matchCandidate(cloudCandidate, criteria);
  const serverMatch = matchCandidate(serverCandidate, criteria);
  assert.equal(cloudMatch.group, 'matches');
  assert.ok(
    [cloudMatch.route, ...cloudMatch.alternatives.map(({ route }) => route)].some(
      ({ delivery }) => delivery === 'saas',
    ),
  );
  assert.ok(
    [cloudMatch.route, ...cloudMatch.alternatives.map(({ route }) => route)].some(
      ({ delivery }) => delivery === 'hybrid',
    ),
  );
  assert.equal(serverMatch.group, 'matches');
  assert.ok(
    [serverMatch.route, ...serverMatch.alternatives.map(({ route }) => route)].some(
      ({ delivery }) => delivery === 'self-hosted',
    ),
  );
  const languageCriteria = getCriteria(matchingQuestions(['PHP']), { language: ['PHP'] });
  assert.equal(matchCandidate(teamCandidate, languageCriteria).checks[0].status, 'conditional');
  assert.equal(matchCandidate(cloudCandidate, languageCriteria).checks[0].status, 'conditional');
  assert.equal(matchCandidate(serverCandidate, languageCriteria).checks[0].status, 'unsupported');

  const { scans, scanScopes, results } = getConfigurationDetails(
    cloudCandidate,
    cloudCandidate.routes[1],
  );
  assert.ok(scans.some(({ label }) => label === '定期実行'));
  assert.ok(scanScopes.some(({ label }) => label === 'リポジトリ全体'));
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
  assert.equal(differential.status, 'supported');
  assert.deepEqual(differential.timings, ['push', 'pull']);
  assert.match(differential.note, /オープンなPRが1件の場合/);
  assert.match(differential.note, /差分モードを有効にすると/);

  const transfer = getCriteria(questions, { transfer: ['none'] });
  const restriction = matchCandidate(candidate, transfer, ultimate.routes).checks[0];
  assert.equal(restriction.status, 'supported');
  assert.match(restriction.note, /自社管理のGitLabに保存/);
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
  const rustDiff = matchCandidate(combined, run(['Rust'], 'diff'));
  assert.equal(rustDiff.group, 'mismatch');
  assert.match(
    rustDiff.checks.find(({ question }) => question === 'scope').note,
    /Rustはこのスキャン範囲の対象外/,
  );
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

test('limits Checkmarx realtime editor scanning to the languages supported by Developer Assist', () => {
  const [{ routes }] = getMatchingConfigurations('checkmarx/one-sast');
  const { languages, integrations } = tools.get('checkmarx').offerings[0];
  const checkmarx = { ...candidate, coverage: { languages, integrations } };
  const questions = matchingQuestions(languages);
  const matches = (language, trigger) =>
    matchCandidate(checkmarx, getCriteria(questions, { language: [language], trigger }), routes);

  assert.equal(matches('Python', [editorChoice.id, 'push-or-pull']).group, 'matches');
  assert.equal(matches('PHP', ['push-or-pull']).group, 'matches');
  const php = matches('PHP', [editorChoice.id]);
  assert.equal(php.group, 'mismatch');
  const { scans } = getConfigurationDetails(checkmarx, php.route, ['PHP']);
  assert.equal(scans[0].status, 'unsupported');
  assert.match(scans[0].note, /PHPはIDEでのリアルタイム解析の対象外/);
});

test('uses the editor-only route for the editor timing and leaves it out of CI-only matching', () => {
  const questions = matchingQuestions([]);
  const [{ routes }] = getMatchingConfigurations('snyk/snyk-code');
  const editorRoute = routes.find(({ editorOnly }) => editorOnly);
  assert.ok(editorRoute);
  const editorCriteria = getCriteria(questions, { trigger: ['vscode-live'] });
  const editorMatch = matchCandidate(candidate, editorCriteria, routes);
  assert.equal(editorMatch.group, 'matches');
  assert.equal(editorMatch.route, editorRoute);
  assert.equal(
    editorMatch.alternatives.some(({ route }) => route.editorOnly),
    false,
  );

  const ciCriteria = getCriteria(questions, {
    trigger: ['push-or-pull'],
  });
  const ciMatch = matchCandidate(candidate, ciCriteria, routes);
  assert.equal(ciMatch.group, 'matches');
  assert.notEqual(ciMatch.route, editorRoute);
  assert.ok(ciMatch.checks[0].timings.includes('push'));
  assert.ok(ciMatch.alternatives.every(({ route }) => route !== editorRoute));
  assert.ok(ciMatch.alternatives.some(({ route }) => route.integration === 'jenkins'));
});
