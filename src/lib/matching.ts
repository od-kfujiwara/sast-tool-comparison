import type { capabilityLabels, integrationLabels } from './tool-labels';
import { assessCoverage } from './coverage.ts';
import type { Coverage } from './coverage';
import type {
  CustomizationEvidence,
  Evidence,
  ExecutionMethod,
  RelatedFeature,
  Route,
  Status,
} from './matching-schema';
import {
  deliveryLabels,
  executionMethodLabels,
  editorChoice,
  pushOrPullChoice,
  scanScopeAvailability,
  scopeChoices,
  triggerChoices,
  triggerLabels,
} from './matching-options.ts';
import type { Delivery, Integration, Question, ScanScope, Trigger } from './matching-options';

type ReferenceLink = { title: string; url: string };

export type Candidate = {
  key: string;
  isFree?: boolean;
  coverage: Coverage;
  capabilities: Record<
    keyof typeof capabilityLabels,
    Omit<CustomizationEvidence, 'note'> & { text: string }
  >;
  languageNotes: string;
  languageSource?: string;
  referenceLinks?: Record<string, ReferenceLink>;
  additionalCoverage?: Record<string, { coverage: Coverage; source: string }>;
  routes?: readonly Route[];
  relatedFeature?: RelatedFeature;
  serviceFindings?: { note: string; sources: ReferenceLink[] };
  executionMethods?: (Omit<ExecutionMethod, 'sources'> & { sources: ReferenceLink[] })[];
};

type CheckEvidence = Evidence & {
  partialLanguageSupport?: boolean;
  summary?: string;
  badgeLabel?: string | null;
  timings?: readonly Trigger[];
  scope?: ScanScope;
};
export type Check = CheckEvidence & { label: string; question?: string };
export type DetailCard = Check & { icon: (typeof detailCardIcons)[number]; entries?: Check[] };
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
  note: 'この実行方法での対応は、公開資料では確認できません。',
};
const resultLocations = [
  { id: 'pr-report', label: 'PR上' },
  { id: 'repo-dashboard', label: 'リポジトリ単位のダッシュボード' },
  { id: 'org-dashboard', label: '組織全体のダッシュボード' },
] as const;
const scanScopeLabels = { diff: '差分スキャン', full: 'リポジトリ全体' };
const organizationScan = { id: 'org-scan', label: '組織内の全リポジトリをスキャン' } as const;
const scanTriggers = Object.keys(triggerLabels) as Trigger[];
const scanScopeIds = Object.keys(scanScopeLabels) as ScanScope[];

function unverifiedDetail(topic: string): Evidence {
  return {
    status: 'unverified',
    note: `この構成で「${topic}」に対応するか、公開資料では確認できません。`,
  };
}
const unknownTransfer = 'この構成で外部サービスに送るデータと送信先は、公開資料で確認できません。';
export const detailCardIcons = [
  editorChoice.id,
  ...scanTriggers,
  ...scanScopeIds,
  organizationScan.id,
  ...resultLocations.map(({ id }) => id),
  'custom-rules',
  'custom-extensions',
];

function editorLanguageRestriction(
  editor: Route['editor'],
  languages: string[],
): Evidence | undefined {
  if (!editor?.languages) return;
  const supported = editor.languages;
  const unsupported = languages.filter((language) => !supported.includes(language));
  if (!unsupported.length) return;
  return {
    ...editor.evidence,
    status: 'unsupported',
    note: `${unsupported.join('、')}はIDEでのリアルタイム解析の対象外です。${editor.evidence.note}`,
  };
}

export function getConfigurationDetails(
  candidate: Candidate,
  route?: Route,
  languages: string[] = [],
) {
  const feature = candidate.relatedFeature;
  const pullScanStatus = route?.scans?.pull?.event.status;
  const pullScanAvailable = pullScanStatus === 'supported' || pullScanStatus === 'conditional';
  const scans: DetailCard[] = [
    {
      ...(editorLanguageRestriction(route?.editor, languages) ??
        route?.editor?.evidence ??
        unverifiedDetail('VS Codeでの編集中・保存時の解析')),
      icon: editorChoice.id,
      label: editorChoice.label,
    },
    ...scanTriggers.map<DetailCard>((trigger) => {
      const scan = route?.scans?.[trigger];
      const event = scan?.event ?? unverifiedDetail(`${triggerLabels[trigger]}の解析`);
      const noteAlsoInScope = Object.values(scan?.scopes ?? {}).some(
        (scope) => scope.note === event.note && scope.source === event.source,
      );
      return {
        ...event,
        note: noteAlsoInScope ? '' : event.note,
        icon: trigger,
        label: triggerLabels[trigger],
        entries:
          trigger === 'pull' && feature && pullScanAvailable
            ? [
                {
                  status: feature.status ?? 'conditional',
                  label: feature.name,
                  note: feature.note,
                  source: feature.href,
                  badgeLabel: null,
                },
              ]
            : undefined,
      };
    }),
  ];
  const scanScopes: DetailCard[] = [
    ...scanScopeIds.map((scope) => describeScanScope(scope, route)),
    {
      ...(route?.features?.[organizationScan.id] ??
        unverifiedDetail('組織内リポジトリへの一括設定')),
      icon: organizationScan.id,
      label: organizationScan.label,
    },
  ];
  const results: DetailCard[] = resultLocations.map(({ id, label }) => ({
    ...(route?.features?.[id] ?? unverifiedDetail(`${label}での結果確認`)),
    icon: id,
    label,
  }));
  const customization: DetailCard[] = [
    {
      ...describeAbility(
        checkCustomization(candidate, 'customRules', languages, route),
        '独自の検出ルールを追加',
      ),
      icon: 'custom-rules',
      label: '独自の検出ルール',
    },
    {
      ...describeAbility(
        checkCustomization(candidate, 'customExtensions', languages, route),
        '独自の拡張子のファイルを解析',
      ),
      icon: 'custom-extensions',
      label: '独自の拡張子',
    },
  ];
  return {
    transfer: {
      destinations: describeTransferDestinations(route),
      findingsByMethod: [] as {
        label: string;
        destination: string | undefined;
        note: string;
        source?: string;
      }[],
      note:
        route?.transferCondition?.note ??
        route?.transferNote ??
        (route?.transfer ? '' : unknownTransfer),
      source: route?.transferCondition?.source ?? route?.evidence.source ?? 'delivery',
      label: '解析結果の保存・送信先',
    },
    scans,
    scanScopes,
    results,
    customization,
  };
}

export function getPlanDetails(candidate: Candidate, route?: Route, languages: string[] = []) {
  const selected = getConfigurationDetails(candidate, route, languages);
  const routes = (candidate.routes ?? []).filter(
    ({ evidence }) => evidence.status === 'supported' || evidence.status === 'conditional',
  );
  if (routes.length < 2) return selected;

  const configurations = routes.map((configuration) => ({
    label:
      configuration.method ??
      (configuration.integration && executionMethodLabels[configuration.integration]) ??
      deliveryLabels[configuration.delivery],
    status: configuration.evidence.status,
    details: getConfigurationDetails(candidate, configuration, languages),
  }));

  const findingsByMethod = configurations.map(({ label, details: { transfer } }) => ({
    label,
    destination: transfer.destinations.findings,
    note: transfer.note,
    source: transfer.source,
  }));
  if (new Set(findingsByMethod.map(({ destination }) => destination)).size > 1) {
    selected.transfer.destinations.findings = '実行方法によって異なります';
    selected.transfer.findingsByMethod = findingsByMethod;
  }

  for (const section of ['scans', 'scanScopes', 'results', 'customization'] as const) {
    selected[section] = selected[section].map(({ icon, label }) => {
      const entries: Check[] = [];
      const seen = new Set<string>();
      let status: Status = 'unsupported';
      for (const configuration of configurations) {
        const detail = configuration.details[section].find((card) => card.icon === icon);
        if (!detail) continue;
        const routeStatus =
          configuration.status === 'conditional' && detail.status === 'supported'
            ? 'conditional'
            : detail.status;
        if (statusOrder[routeStatus] < statusOrder[status]) status = routeStatus;
        const append = (entry: Check) => {
          const key = JSON.stringify([entry.label, entry.status, entry.note, entry.source]);
          if (seen.has(key)) return;
          seen.add(key);
          entries.push(entry);
        };
        append({ ...detail, label: configuration.label, status: routeStatus });
        for (const entry of detail.entries ?? []) {
          append({
            ...entry,
            label:
              section === 'scanScopes' ? `${configuration.label}（${entry.label}）` : entry.label,
          });
        }
      }
      return { icon, label, status, note: '', entries };
    });
  }
  return selected;
}

function describeTransferDestinations(route?: Route) {
  const github = route?.transferDestination === 'github';
  const destination = route?.findingsDestination;
  switch (route?.transfer) {
    case 'none': {
      const environment = route.delivery === 'self-hosted' ? '自社環境内' : '実行環境内';
      return {
        code: environment,
        findings:
          destination ??
          (route.delivery === 'self-hosted' ? '自社管理環境に保存' : '実行環境に出力'),
      };
    }
    case 'findings':
      return {
        code: '実行環境内',
        findings: destination ?? (github ? 'GitHubへ送信' : '提供元のサービスへ送信'),
      };
    case 'code':
      return github
        ? { code: 'GitHubの環境内', findings: destination ?? 'GitHubで管理' }
        : { code: '提供元のサービスへ送信', findings: destination };
    default:
      return { code: undefined, findings: undefined };
  }
}

function describeScanScope(scope: ScanScope, route?: Route): DetailCard {
  const label = scanScopeLabels[scope];
  const groups = new Map<string, { evidence: Evidence; timings: string[] }>();
  for (const trigger of scanTriggers) {
    const scan = route?.scans?.[trigger];
    const scopeEvidence = scan?.scopes?.[scope];
    if (!scan || !scopeEvidence) continue;
    const { event } = scan;
    const evidence =
      statusOrder[event.status] > statusOrder[scopeEvidence.status]
        ? {
            ...event,
            note: [...new Set([event.note, scopeEvidence.note])].filter(Boolean).join(' '),
            source: scopeEvidence.source ?? event.source,
          }
        : scopeEvidence;
    const key = JSON.stringify([evidence.status, evidence.note, evidence.source]);
    const group = groups.get(key);
    if (group) group.timings.push(triggerLabels[trigger]);
    else groups.set(key, { evidence, timings: [triggerLabels[trigger]] });
  }
  const entries = [...groups.values()].map(({ evidence, timings }) => ({
    ...evidence,
    label: timings.join('・'),
  }));
  if (!entries.length)
    return {
      ...unverifiedDetail(`${label}`),
      icon: scope,
      label,
    };
  if (entries.length === 1) {
    const [entry] = entries;
    return { ...entry, icon: scope, label: `${label}（${entry.label}）` };
  }
  const status = entries.reduce(
    (best, entry) => (statusOrder[entry.status] < statusOrder[best] ? entry.status : best),
    entries[0].status,
  );
  return { status, note: '', icon: scope, label, entries };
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

  const allowAiPr =
    !editorRequested &&
    criteria.every(
      ({ scan }) =>
        !scan || ((!scan.scope || scan.scope === 'diff') && scan.triggers.includes('pull')),
    );
  const allowAiRepository =
    !editorRequested &&
    criteria.every(({ scan }) => !scan || (!scan.scope && scan.triggers.includes('manual')));

  const [best, ...others] = routeOptions
    .map((route): RouteEvaluation => ({
      route,
      checks: criteria.map((criterion) => ({
        ...(criterion.question.id === 'language'
          ? checkLanguage(candidate, criterion.value, route, allowAiPr, allowAiRepository)
          : checkCriterion(candidate, criterion, route, transferPolicy, languages)),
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
    return (
      editorLanguageRestriction(editor, languages) ??
      (!transferPolicy || transferPolicy === 'code'
        ? editor.evidence
        : checkTransfer(transferPolicy, editor))
    );
  }

  let evidence: CheckEvidence | undefined;
  let action: string;
  const capability = customCapabilities[value];
  if (capability) {
    evidence = checkCustomization(candidate, capability, languages, route);
    action = value === 'rules' ? '独自の検出ルールを追加' : '独自の拡張子のファイルを解析';
  } else if (value === 'dashboard') {
    const repository = route?.features?.['repo-dashboard'] ?? noEvidence;
    const organization = route?.features?.['org-dashboard'] ?? noEvidence;
    evidence =
      statusOrder[organization.status] < statusOrder[repository.status] ? organization : repository;
    action = 'ダッシュボードで解析結果を確認';
  } else {
    evidence = Object.entries(route?.features ?? {}).find(([feature]) => feature === value)?.[1];
    action = 'PR上に解析結果を表示';
  }
  return describeAbility(evidence ?? noEvidence, action);
}

function describeAbility(check: CheckEvidence, action: string): CheckEvidence {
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
  languages: string[],
  route?: Route,
): CheckEvidence {
  const { text, source, ...fallback } = candidate.capabilities[capability];
  const { byLanguage, ...evidence } = route?.customization?.[capability] ?? {
    ...fallback,
    note: text,
    source: source ?? capability,
  };
  if (!byLanguage || !languages.length) return evidence;

  const supported = languages.filter((language) => byLanguage[language] === 'supported');
  const unsupported = languages.filter((language) => byLanguage[language] === 'unsupported');
  const unknown = languages.filter((language) => !Object.hasOwn(byLanguage, language));
  const partialLanguageSupport = supported.length > 0 && unsupported.length > 0;
  let status: Status = 'conditional';
  if (unknown.length) status = 'unverified';
  else if (supported.length === languages.length) status = 'supported';
  else if (unsupported.length === languages.length) status = 'unsupported';

  return {
    ...evidence,
    status,
    note: [
      evidence.note,
      supported.length ? `${supported.join('、')} では利用できます。` : '',
      unsupported.length ? `${unsupported.join('、')} では利用できません。` : '',
      unknown.length ? `${unknown.join('、')} の対応は公開資料で確認できません。` : '',
    ]
      .filter(Boolean)
      .join(' '),
    partialLanguageSupport,
    cardNote:
      partialLanguageSupport && status === 'conditional'
        ? '独自ルールは選択言語の一部で利用できます'
        : undefined,
  };
}

function checkLanguage(
  candidate: Candidate,
  language: string,
  route: Route | undefined,
  allowAiPr: boolean,
  allowAiRepository: boolean,
): CheckEvidence {
  const integration = route?.integration && coverageIntegration[route.integration];
  const general = assessCoverage(candidate.coverage, [language]);
  const integrationCoverage = integration && candidate.coverage.integrations[integration];
  let coverage = integrationCoverage
    ? assessCoverage(candidate.coverage, [language], integration)
    : general;
  let source = integrationCoverage ? `integrations/${integration}` : candidate.languageSource;
  for (const [id, additional] of Object.entries(candidate.additionalCoverage ?? {})) {
    if (id === 'ai-scan' && (!allowAiPr || route?.delivery !== 'saas')) continue;
    if (id === 'ai-scan-repository' && (!allowAiRepository || route?.delivery !== 'saas')) continue;

    const assessment = assessCoverage(additional.coverage, [language], integration);
    if (statusOrder[assessment.status] < statusOrder[coverage.status]) {
      coverage =
        id === 'ai-scan-repository'
          ? {
              ...assessment,
              notes: [
                'AI Scan for Repositories（公開プレビュー）で、既定ブランチの一部を手動で解析できます。書き込み権限、機能の有効化、AIクレジットが必要です。',
              ],
            }
          : assessment;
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
    choices.map(({ evidence }) => evidence.note).filter((note) => note && note !== noEvidence.note),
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
  const note = [...new Set([evidence.event.note, scopeEvidence.note])].filter(Boolean).join(' ');
  const excluded = languages.filter((language) =>
    scopeEvidence.excludedLanguages?.includes(language),
  );
  if (excluded.length) {
    return {
      status: 'unsupported',
      note: [note, `${excluded.join('、')}はこのスキャン範囲の対象外です。`].join(' ').trim(),
      source: scopeEvidence.source ?? evidence.event.source,
    };
  }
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
        note: [note, explanation].filter(Boolean).join(' '),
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
      note: unknownTransfer,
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
