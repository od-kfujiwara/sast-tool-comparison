import type { capabilityLabels, integrationLabels } from './tool-labels';
import { assessCoverage } from './coverage.ts';
import type { Coverage } from './coverage';
import type { Evidence, Route, Status } from './matching-evidence';
import {
  editorChoice,
  pushOrPullChoice,
  scanScopeAvailability,
  scopeChoices,
  triggerChoices,
  triggerLabels,
} from './matching-options.ts';
import type { Delivery, Integration, Question, ScanScope, Trigger } from './matching-options';

export type Candidate = {
  key: string;
  coverage: Coverage;
  capabilities: Record<
    keyof typeof capabilityLabels,
    { status: Status; text: string; source?: string; cardNote?: string }
  >;
  languageNotes: string;
  languageSource?: string;
  referenceUrls?: Record<string, string>;
  additionalCoverage?: Record<string, { coverage: Coverage; source: string }>;
  routes?: readonly Route[];
};

type CheckEvidence = Evidence & {
  summary?: string;
  badgeLabel?: string | null;
  timings?: readonly Trigger[];
  scope?: ScanScope;
};
export type Check = CheckEvidence & { label: string; question?: string };
type RouteEvaluation = { route?: Route; checks: Check[] };
type ConfirmedRoute = RouteEvaluation & { route: Route };
export type Match = RouteEvaluation & {
  key: string;
  alternatives: ConfirmedRoute[];
  group: 'matches' | 'review' | 'mismatch';
};
export type Answers = Record<string, string[]>;
type Criterion = {
  question: Question;
  value: string;
  label: string;
  scan?: { triggers: readonly Trigger[]; scope?: ScanScope };
};

const customCapabilities: Record<string, 'customRules' | 'customExtensions'> = {
  rules: 'customRules',
  extensions: 'customExtensions',
};
const coverageIntegration: Record<Integration, keyof typeof integrationLabels> = {
  'actions-runner': 'actions',
  'actions-remote': 'actions',
  'github-app': 'github',
  jenkins: 'jenkins',
};
const statusOrder: Record<Status, number> = {
  supported: 0,
  conditional: 1,
  unverified: 2,
  unsupported: 3,
};
const transferStatusLabels: Record<Status, string> = {
  supported: '条件内',
  conditional: '条件付き',
  unverified: '要確認',
  unsupported: '条件外',
};
const scanTimingPhrases: Record<Trigger, string> = {
  push: `${triggerLabels.push}に`,
  pull: `${triggerLabels.pull}に`,
  schedule: '定期的に',
  manual: '手動で',
};
const noEvidence: Evidence = {
  status: 'unverified',
  note: 'この実行経路での対応は公開資料から確認できていません。',
};
const resultLocations = [
  { id: 'pr-report', label: 'PR上', action: 'PR上に解析結果を表示' },
  {
    id: 'repo-dashboard',
    label: 'リポジトリのダッシュボード',
    action: 'リポジトリのダッシュボードで解析結果を確認',
  },
  {
    id: 'org-dashboard',
    label: '組織横断のダッシュボード',
    action: '組織横断のダッシュボードで解析結果を確認',
  },
] as const;
const scanScopeLabels = { full: 'リポジトリ全体', diff: '差分スキャン' };

export function getConfigurationDetails(candidate: Candidate, route?: Route) {
  const transfer = checkTransfer('code', route);
  const scans: Check[] = [];
  const scopes = new Map<string, { evidence: Evidence; scope: ScanScope; triggers: Trigger[] }>();
  for (const trigger of Object.keys(triggerLabels) as Trigger[]) {
    const scan = route?.scans?.[trigger];
    if (!scan) continue;
    scans.push({ ...scan.event, label: triggerLabels[trigger] });
    for (const scope of Object.keys(scanScopeLabels) as ScanScope[]) {
      const evidence = scan.scopes?.[scope];
      if (!evidence) continue;
      const key = JSON.stringify([scope, evidence.status, evidence.note, evidence.source]);
      const group = scopes.get(key);
      if (group) group.triggers.push(trigger);
      else scopes.set(key, { evidence, scope, triggers: [trigger] });
    }
  }
  if (route?.editor) scans.push({ ...route.editor.evidence, label: editorChoice.label });
  const scanScopes: Check[] = [...scopes.values()].map(({ evidence, scope, triggers }) => ({
    ...evidence,
    label: `${scanScopeLabels[scope]}（${triggers.map((trigger) => triggerLabels[trigger]).join('・')}）`,
  }));
  const organizationScan = route?.features?.['org-scan'];
  if (organizationScan) {
    scanScopes.push({ ...organizationScan, label: '組織内の全リポジトリをスキャン' });
  }

  const results = resultLocations.flatMap(({ id, label, action }) => {
    const evidence = route?.features?.[id];
    if (!evidence && id === 'org-dashboard') return [];
    return [{ ...describeAbility(evidence ?? noEvidence, action), label }];
  });
  return {
    transfer: {
      ...transfer,
      summary:
        route?.transfer === 'code' && route.transferDestination === 'github'
          ? 'ソースコードと解析結果はGitHubの環境内で扱います。'
          : transfer.summary,
      note: route?.transferCondition?.note ?? (transfer.summary ? '' : transfer.note),
      source: route?.transferCondition?.source ?? transfer.source,
      label: 'コード・解析結果の送信',
      badgeLabel: null,
    },
    scans,
    scanScopes,
    results,
    customization: [
      {
        ...describeAbility(
          checkCustomization(candidate, 'customRules', route),
          '独自の検出ルールを追加',
        ),
        label: '独自の検出ルール',
      },
      {
        ...describeAbility(
          checkCustomization(candidate, 'customExtensions', route),
          '独自の拡張子のファイルを解析',
        ),
        label: '独自の拡張子',
      },
    ],
  };
}

export function getCriteria(questions: Question[], answers: Answers): Criterion[] {
  const selectedTriggers = answers.trigger ?? [];
  const eligibleScopes = scanScopeAvailability(selectedTriggers);
  return questions.flatMap((question): Criterion[] => {
    const choices = question.choices.filter(({ id }) => answers[question.id]?.includes(id));
    if (question.id === 'trigger') {
      return choices.map(({ id, label }) => {
        const trigger = triggerChoices.find((choice) => choice.id === id);
        return { question, value: id, label, scan: trigger && { triggers: trigger.triggers } };
      });
    }
    if (question.id === 'scope') {
      const fullScanTriggers = triggerChoices
        .filter(({ id }) => !selectedTriggers.length || selectedTriggers.includes(id))
        .flatMap(({ triggers }) => [...triggers]);
      return scopeChoices
        .filter(({ id }) => eligibleScopes[id] && choices.some((choice) => choice.id === id))
        .map(({ id, label }) => ({
          question,
          value: id,
          label,
          scan: {
            scope: id,
            triggers: id === 'diff' ? pushOrPullChoice.triggers : fullScanTriggers,
          },
        }));
    }
    return choices.map(({ id, label }) => ({ question, value: id, label }));
  });
}

export function matchCandidate(
  candidate: Candidate,
  criteria: Criterion[],
  routes: readonly Route[] = candidate.routes ?? [],
): Match {
  const transferPolicy = criteria.find(({ question }) => question.id === 'transfer')?.value;
  const editorRequested = criteria.some(
    ({ question, value }) => question.id === 'trigger' && value === editorChoice.id,
  );
  const editorOnly = editorRequested && !criteria.some(({ scan }) => scan);
  const availableRoutes = routes.filter(
    ({ editorOnly: editorRoute }) => !editorRoute || editorOnly,
  );
  const routeOptions = availableRoutes.length ? availableRoutes : [undefined];
  const languages = criteria
    .filter(({ question }) => question.id === 'language')
    .map(({ value }) => value);

  const [best, ...others] = routeOptions
    .map((route): RouteEvaluation => ({
      route,
      checks: criteria.map((criterion) => ({
        ...checkCriterion(candidate, criterion, route, transferPolicy, languages),
        label: criterion.question.id === 'transfer' ? 'データの送信' : criterion.label,
        question: criterion.question.id,
      })),
    }))
    .sort(compareRoutes);

  const group = best.checks.some(({ status }) => status === 'unsupported')
    ? 'mismatch'
    : best.checks.some(({ status }) => status === 'unverified')
      ? 'review'
      : 'matches';
  const alternatives = others.filter(
    (entry): entry is ConfirmedRoute =>
      entry.route !== undefined &&
      statusOrder[entry.route.evidence.status] <= statusOrder.conditional &&
      entry.checks.every(({ status }) => statusOrder[status] <= statusOrder.conditional),
  );
  return { key: candidate.key, ...best, alternatives, group };
}

function compareRoutes(left: RouteEvaluation, right: RouteEvaluation) {
  return (
    compareChecks(left.checks, right.checks) ||
    statusOrder[left.route?.evidence.status ?? 'unverified'] -
      statusOrder[right.route?.evidence.status ?? 'unverified']
  );
}

export function recommendDeliveries(matches: Match[]): Delivery[] {
  const eligible = matches
    .filter(({ group }) => group === 'matches')
    .flatMap((match) =>
      [match, ...match.alternatives].flatMap(({ route, checks }) =>
        route && statusOrder[route.evidence.status] <= statusOrder.conditional
          ? [{ route, checks }]
          : [],
      ),
    )
    .sort(compareRoutes);
  const recommendations = new Set<Delivery>();
  for (const entry of eligible) {
    if (compareRoutes(entry, eligible[0]) !== 0) break;
    recommendations.add(entry.route.delivery);
  }
  return [...recommendations];
}

export function compareChecks(left: Check[], right: Check[]) {
  for (const status of ['unsupported', 'unverified', 'conditional'] as const) {
    const difference =
      left.filter((check) => check.status === status).length -
      right.filter((check) => check.status === status).length;
    if (difference) return difference;
  }
  return 0;
}

function checkCriterion(
  candidate: Candidate,
  { question, value, scan }: Criterion,
  route: Route | undefined,
  transferPolicy: string | undefined,
  languages: string[],
): CheckEvidence {
  if (question.id === 'language') return checkLanguage(candidate, value, route);
  if (question.id === 'transfer') {
    const check = checkTransfer(value, route);
    return { ...check, badgeLabel: value === 'code' ? null : transferStatusLabels[check.status] };
  }
  if (scan) return checkScan(scan, route, candidate, languages);
  if (question.id === 'trigger' && value === editorChoice.id) {
    const editor = route?.editor;
    if (!editor)
      return {
        ...noEvidence,
        note: 'この構成でVS Codeの編集中・保存時に解析できるか確認してください。',
      };
    return !transferPolicy || transferPolicy === 'code'
      ? editor.evidence
      : checkTransfer(transferPolicy, editor);
  }

  let evidence: Evidence | undefined;
  let action: string;
  const capability = customCapabilities[value];
  if (capability) {
    evidence = checkCustomization(candidate, capability, route);
    action = value === 'rules' ? '独自の検出ルールを追加' : '独自の拡張子のファイルを解析';
  } else if (value === 'dashboard') {
    const repository = route?.features?.['repo-dashboard'] ?? noEvidence;
    const organization = route?.features?.['org-dashboard'] ?? noEvidence;
    evidence =
      statusOrder[organization.status] < statusOrder[repository.status] ? organization : repository;
    action = 'ダッシュボードで解析結果を確認';
  } else {
    evidence = route?.features?.[value];
    action = 'PR上に解析結果を表示';
  }
  return describeAbility(evidence ?? noEvidence, action);
}

function describeAbility(check: Evidence, action: string): CheckEvidence {
  return {
    ...check,
    note: check === noEvidence ? '' : check.note,
    summary:
      check.status === 'unsupported'
        ? `この構成では${action}できません。`
        : check.status === 'unverified'
          ? `この構成で${action}できるかは公開資料で確認できません。`
          : undefined,
  };
}

function checkCustomization(
  candidate: Candidate,
  capability: 'customRules' | 'customExtensions',
  route?: Route,
): Evidence {
  const routeEvidence = route?.customization?.[capability];
  if (routeEvidence) return routeEvidence;
  const { status, text, source, cardNote } = candidate.capabilities[capability];
  return { status, note: text, source: source ?? capability, cardNote };
}

function checkLanguage(
  candidate: Candidate,
  language: string,
  route: Route | undefined,
): CheckEvidence {
  const integration = route?.integration && coverageIntegration[route.integration];
  const general = assessCoverage(candidate.coverage, [language]);
  const integrationCoverage = integration && candidate.coverage.integrations[integration];
  let coverage = integrationCoverage
    ? assessCoverage(candidate.coverage, [language], integration)
    : general;
  let source = integrationCoverage ? `integrations/${integration}` : candidate.languageSource;
  for (const additional of Object.values(candidate.additionalCoverage ?? {})) {
    const assessment = assessCoverage(additional.coverage, [language], integration);
    if (statusOrder[assessment.status] < statusOrder[coverage.status]) {
      coverage = assessment;
      source = additional.source;
    }
  }
  if (integration && !integrationCoverage && statusOrder[general.status] < statusOrder.unverified) {
    return {
      ...noEvidence,
      note: `この実行方法で${language}のコードを解析できるかは公開資料で確認できません。`,
      source: candidate.languageSource,
    };
  }
  const summaries: Record<Status, string> = {
    supported: `${language}のコードを解析できます。`,
    conditional: `${language}のコードは条件を満たす場合に解析できます。`,
    unsupported: `この構成では${language}のコードを解析できません。`,
    unverified: `この構成で${language}のコードを解析できるかは公開資料で確認できません。`,
  };
  return {
    status: coverage.status,
    summary: summaries[coverage.status],
    note:
      coverage.notes.join(' ') ||
      (coverage.status === 'conditional' ? candidate.languageNotes : ''),
    source,
  };
}

function checkScan(
  { triggers, scope }: NonNullable<Criterion['scan']>,
  route: Route | undefined,
  candidate: Candidate,
  languages: string[],
): CheckEvidence {
  const choices = triggers.map((trigger) => ({
    trigger,
    evidence: checkScanAt(trigger, scope, route, candidate, languages),
  }));
  const best = choices.reduce(
    (best, { evidence }) =>
      statusOrder[evidence.status] < statusOrder[best.status] ? evidence : best,
    choices[0].evidence,
  );
  const confirmed = choices.filter(
    ({ evidence }) => statusOrder[evidence.status] <= statusOrder.conditional,
  );
  const action =
    scope === 'full' ? 'リポジトリ全体を解析' : scope === 'diff' ? '差分を解析' : 'スキャンを実行';
  const summary = choices.map(({ trigger, evidence }) => {
    const timing = scanTimingPhrases[trigger];
    const messages: Record<Status, string> = {
      supported: `${timing}${action}できます。`,
      conditional: `条件を満たせば${timing}${action}できます。`,
      unsupported: `${timing}${action}できません。`,
      unverified: `${timing}${action}できるかは公開資料で確認できません。`,
    };
    return messages[evidence.status];
  });
  const notes = new Set(
    choices.map(({ evidence }) => evidence.note).filter((note) => note !== noEvidence.note),
  );
  const includeTimings = confirmed.length > 0 && (scope !== undefined || choices.length > 1);
  return {
    ...best,
    summary: summary.join(' '),
    note: [...notes].join(' '),
    scope: includeTimings ? scope : undefined,
    timings: includeTimings ? confirmed.map(({ trigger }) => trigger) : undefined,
  };
}

function checkScanAt(
  trigger: Trigger,
  scope: ScanScope | undefined,
  route: Route | undefined,
  candidate: Candidate,
  languages: string[],
): Evidence {
  const evidence = route?.scans?.[trigger];
  if (!evidence) return { ...noEvidence, source: 'workflow' };
  if (!scope || evidence.event.status === 'unsupported') return evidence.event;
  const scopeEvidence = evidence.scopes?.[scope];
  if (!scopeEvidence) {
    return {
      ...noEvidence,
      note: 'この実行経路とタイミングで、指定した範囲を解析できるか確認してください。',
      source: evidence.event.source,
    };
  }
  const limitingEvidence =
    statusOrder[scopeEvidence.status] >= statusOrder[evidence.event.status]
      ? scopeEvidence
      : evidence.event;
  const note =
    scopeEvidence.note === evidence.event.note
      ? scopeEvidence.note
      : `${evidence.event.note} ${scopeEvidence.note}`;
  const languageOffering = scopeEvidence.languageOffering;
  const languageCoverage = languageOffering && candidate.additionalCoverage?.[languageOffering];
  if (languageCoverage && languages.length) {
    const assessment = assessCoverage(languageCoverage.coverage, languages);
    if (statusOrder[assessment.status] > statusOrder[limitingEvidence.status]) {
      const outsideScope = languages.filter(
        (language) =>
          assessCoverage(languageCoverage.coverage, [language]).status === assessment.status,
      );
      const explanation =
        assessment.status === 'unsupported'
          ? `${outsideScope.join('、')}はこのスキャン範囲の対象外です。`
          : assessment.notes.join(' ');
      return {
        status: assessment.status,
        note: `${note} ${explanation}`,
        source: scopeEvidence.source ?? languageCoverage.source,
      };
    }
  }
  return { ...limitingEvidence, note, source: scopeEvidence.source ?? evidence.event.source };
}

function checkTransfer(
  value: string,
  route:
    Pick<Route, 'transfer' | 'transferDestination' | 'evidence' | 'transferCondition'> | undefined,
): CheckEvidence {
  if (!route?.transfer) {
    return {
      status: value === 'code' ? 'supported' : 'unverified',
      note: 'この構成で外部サービスに送るデータと送信先は、公開資料で確認できません。',
      source: route?.evidence.source ?? 'delivery',
    };
  }
  const fits =
    route.transferDestination === 'github' ||
    route.transfer === 'none' ||
    (value === 'findings' && route.transfer === 'findings');
  const evidence = (value === 'code' ? undefined : route.transferCondition) ?? route.evidence;
  const description = {
    none: 'ソースコードと解析結果をGitHub以外の外部サービスに送らずに利用できます。',
    findings:
      route.transferDestination === 'github'
        ? '解析結果（SARIF）をGitHubに送信します。'
        : '解析結果を提供元のクラウドに送信します。',
    code:
      route.transferDestination === 'github'
        ? 'GitHubの環境でソースコードを解析し、解析結果をGitHubで管理します。'
        : 'ソースコードまたは解析用の成果物を提供元のサービスに送ります。',
  };
  return {
    ...evidence,
    status: value === 'code' ? 'supported' : fits ? evidence.status : 'unsupported',
    cardNote: value === 'code' ? undefined : evidence.cardNote,
    summary: description[route.transfer],
    source: evidence.source ?? 'delivery',
  };
}
