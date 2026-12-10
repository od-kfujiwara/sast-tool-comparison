import type { priceLabels, supportLabels } from './tool-labels';
import { executionMethodLabels } from './matching-options.ts';
import type { Delivery, Integration, ScanScope, Trigger } from './matching-options';

export type Status = keyof typeof supportLabels;
export type Evidence = {
  status: Status;
  note: string;
  source?: string;
  cardNote?: string;
};
type Scan = {
  event: Evidence;
  scopes?: Partial<Record<ScanScope, Evidence & { languageOffering?: string }>>;
};
type Scans = Partial<Record<Trigger, Scan>>;
type TransferEvidence = {
  transfer?: 'none' | 'findings' | 'code';
  transferDestination?: 'github';
  evidence: Evidence;
  transferCondition?: Evidence;
};
type Customization = Partial<Record<'customRules' | 'customExtensions', Evidence>>;

export type Route = TransferEvidence & {
  delivery: Delivery;
  integration?: Integration;
  method?: string;
  scans?: Scans;
  editor?: TransferEvidence;
  editorOnly?: boolean;
  features?: Readonly<Record<string, Evidence | undefined>>;
  customization?: Customization;
};

type MatchingConfiguration = {
  id?: string;
  name?: string;
  shortName?: string;
  edition?: string;
  contract?: string;
  documentation?: string;
  routes: readonly Route[];
  languages?: { names?: string[]; note?: string; source: string };
  customization?: Customization;
  additionalOfferings?: readonly string[];
  pricingModel?: keyof typeof priceLabels;
  contractVariant?: { label: string; href: string };
  relatedFeature?: { name: string; note: string; href: string };
};

const supported = (note: string, source?: string): Evidence => ({
  status: 'supported',
  note,
  source,
});
const conditional = (note: string, source: string, cardNote?: string): Evidence => ({
  status: 'conditional',
  note,
  source,
  cardNote,
});
const unverified = (note: string, source?: string): Evidence => ({
  status: 'unverified',
  note,
  source,
});
const unsupported = (note: string, source?: string): Evidence => ({
  status: 'unsupported',
  note,
  source,
});
const scan = (event: Evidence, scopes?: Scan['scopes']): Scan => ({ event, scopes });

function integratedRoutes(route: Route, ...integrations: Integration[]): Route[] {
  return integrations.map((integration) => ({
    ...route,
    integration,
    evidence: {
      ...route.evidence,
      note: `${executionMethodLabels[integration]}します。${route.evidence.note}`,
    },
  }));
}

const ciEvents = {
  push: scan(supported('CI側でPushイベントをスキャンジョブの起動条件に設定できます。', 'workflow')),
  schedule: scan(supported('CI側のスケジューラーでスキャンジョブを定期起動できます。', 'workflow')),
} satisfies Scans;

const sonarqubeEditor: TransferEvidence = {
  transfer: 'none',
  evidence: conditional(
    'VS CodeのSonarQube for IDEを自社管理のSonarQubeに接続します。編集中の解析は開いているファイルが対象で、データフローを追跡する脆弱性はサーバーでの解析結果を表示します。',
    'https://docs.sonarsource.com/sonarqube-for-vs-code/using/rules',
    'IDEで解析するのは開いているファイルのみ',
  ),
};
const sonarqubeEditorRoute: Route = {
  ...sonarqubeEditor,
  delivery: 'self-hosted',
  method: 'VS Code · SonarQube for IDEの接続モード',
  editor: sonarqubeEditor,
  editorOnly: true,
};
const sonarqubeLocal = conditional(
  'スキャナーとサーバーを自社管理環境に置く構成です。CIランナーも自社管理にし、外部連携を使わない前提です。',
  'https://docs.sonarsource.com/sonarqube-server/instance-administration/system-functions/telemetry',
  '自社管理のスキャナー・サーバーが必要',
);
const sonarqubePR =
  'https://docs.sonarsource.com/sonarqube-server/2025.1/analyzing-source-code/pull-request-analysis/setting-up-the-pull-request-analysis';
const sonarqubeJenkins =
  'https://docs.sonarsource.com/sonarqube-server/2025.6/analyzing-source-code/ci-integration/jenkins-integration/add-analysis-to-job';
const sonarqubeFeatures = {
  'repo-dashboard': supported('SonarQube上で解析結果を確認できます。', 'findingManagement'),
};
const sonarqubeFull = supported(
  'SonarScannerで対象ブランチのプロジェクト全体を解析するようCIを設定します。',
  'fullScan',
);
const sonarqubeCI = {
  push: scan(ciEvents.push.event, { full: sonarqubeFull }),
  schedule: scan(ciEvents.schedule.event, { full: sonarqubeFull }),
  manual: scan(supported('SonarScannerを呼び出すCIジョブを手動で起動できます。', 'workflow'), {
    full: sonarqubeFull,
  }),
};
const sonarqubeDeveloper: Route = {
  delivery: 'self-hosted',
  transfer: 'none',
  evidence: sonarqubeLocal,
  editor: sonarqubeEditor,
  features: {
    ...sonarqubeFeatures,
    'pr-report': supported(
      'Developer Editionのリポジトリ連携でPRに品質ゲートと指摘を表示できます。',
      'prScan',
    ),
  },
};

const codeqlWorkflow =
  'https://docs.github.com/en/code-security/reference/code-scanning/workflow-configuration-options';
const codeqlCli =
  'https://docs.github.com/en/code-security/concepts/code-scanning/codeql/codeql-cli';
const codeqlFull = supported(
  'CodeQLのワークフローで、対象のリポジトリを全体解析できます。',
  codeqlWorkflow,
);
const codeqlActions: Scans = {
  push: scan(supported('CodeQLのワークフローをPushで起動できます。', codeqlWorkflow), {
    full: codeqlFull,
  }),
  pull: scan(supported('CodeQLのワークフローをPRで起動できます。', codeqlWorkflow), {
    full: codeqlFull,
  }),
  schedule: scan(supported('CodeQLのワークフローを定期実行できます。', codeqlWorkflow), {
    full: codeqlFull,
  }),
};
const codeqlReporting = {
  'pr-report': supported('コードスキャンに取り込んだ結果をPR上で確認できます。', 'prScan'),
  'repo-dashboard': supported(
    'コードスキャンのアラートをリポジトリ単位で追跡できます。',
    'findingManagement',
  ),
};
const codeqlOrgScan =
  'コードスキャンを利用できる組織内のアクティブなリポジトリに、CodeQLの既定セットアップを一括適用できます。';
const codeqlOrgDashboard =
  'GitHubの組織セキュリティ画面で複数リポジトリのコードスキャンアラートを確認できます。';

const gitlabAdvanced =
  'https://docs.gitlab.com/user/application_security/sast/gitlab_advanced_sast/';
const gitlabSast = 'https://docs.gitlab.com/user/application_security/sast/';
const gitlabReviewPipeline =
  'https://docs.gitlab.com/user/application_security/detect/security_configuration/#use-security-scanning-tools-with-merge-request-pipelines';
const gitlabSchedules = 'https://docs.gitlab.com/ci/pipelines/schedules/';
const gitlabDashboards = 'https://docs.gitlab.com/user/application_security/security_dashboard/';
const gitlabRules = 'https://docs.gitlab.com/user/application_security/sast/customize_rulesets/';
const gitlabOrgScan = supported(
  'Ultimateのスキャン実行ポリシーを使い、グループ配下のプロジェクトにSASTを適用できます。',
  'https://docs.gitlab.com/user/application_security/policies/scan_execution_policies/',
);
const gitlabReview = supported(
  '標準のCI/CD設定でレビュー用パイプラインにSASTジョブを追加できます。',
  gitlabReviewPipeline,
);
const gitlabScheduled = supported(
  '対象ブランチのパイプラインを定期実行し、SASTジョブを含めます。',
  gitlabSchedules,
);
const gitlabAdvancedFull = supported(
  '標準SASTに加え、Advanced SASTも対応言語でリポジトリ全体を解析できます。',
  gitlabAdvanced,
);
const gitlabStandardFull = supported(
  '対象ブランチのリポジトリ全体から、標準アナライザーの対応ファイルを解析します。',
  'fullScan',
);
const gitlabStandardScopes = {
  full: gitlabStandardFull,
  diff: unsupported('この構成では差分スキャンを実行できません。', gitlabAdvanced),
};
const gitlabPush = supported('Push時のブランチパイプラインでSASTを実行できます。', gitlabSast);
const gitlabReviewResults = supported(
  'SASTレポートを生成すると、レビュー画面に指摘を表示できます。新規・解消済みの指摘を比較するには対象ブランチ側のレポートも必要です。',
  'https://docs.gitlab.com/user/project/merge_requests/reports/#security-scan-report',
);
const gitlabAdvancedDiff = {
  ...conditional(
    'Advanced SASTの対応言語で差分モードを有効にすると、変更ファイルとその変更に直接依存するファイルを解析します。' +
      'Push時のブランチパイプラインは、紐づくオープンなレビューが1件のときだけ差分解析になり、それ以外は全体解析になります。',
    `${gitlabAdvanced}#diff-based-scanning`,
    'Push時の差分解析は、紐づく未完了レビューが1件の場合のみ',
  ),
  languageOffering: 'advanced-sast',
};
const gitlabLicensing = 'https://docs.gitlab.com/subscriptions/choosing_subscription/';
const gitlabOffline = `${gitlabSast}#running-sast-in-an-offline-environment`;
const gitlabSelfManagedCondition = '自社管理ランナーで実行し、外部連携を無効化';
const gitlabDeployments = [
  {
    id: 'gitlab-com',
    name: 'GitLab.com',
    delivery: 'saas',
    transfer: 'code',
    contract: gitlabLicensing,
    tiers: ['Free', 'Premium', 'Ultimate'],
    evidence: supported('GitLab.comのリポジトリをGitLab CI/CDで解析します。', gitlabSast),
  },
  {
    id: 'self-managed',
    name: 'GitLab Self-Managed',
    delivery: 'self-hosted',
    transfer: 'none',
    contract: gitlabLicensing,
    tiers: ['Free', 'Premium', 'Ultimate'],
    evidence: conditional(
      '自社管理のGitLabとランナーでGitLab CI/CDを実行します。',
      gitlabOffline,
      gitlabSelfManagedCondition,
    ),
    transferCondition: conditional(
      'コードや解析結果を外部に送る連携を使わない構成です。',
      gitlabOffline,
      gitlabSelfManagedCondition,
    ),
  },
  {
    id: 'dedicated',
    name: 'GitLab Dedicated',
    delivery: 'saas',
    transfer: 'code',
    contract: 'https://docs.gitlab.com/subscriptions/gitlab_dedicated/',
    tiers: ['Ultimate'],
    contractVariant: {
      label: '米国公共部門向けのGitLab Dedicated for Government',
      href: 'https://docs.gitlab.com/subscriptions/gitlab_dedicated_for_government/',
    },
    evidence: supported(
      'GitLabが運用する専用環境のリポジトリをGitLab CI/CDで解析します。',
      gitlabSast,
    ),
  },
] as const;
const gitlabBasicFeatures = {
  'pr-report': unsupported('', gitlabSast),
  'repo-dashboard': unsupported('', gitlabDashboards),
  'org-dashboard': unsupported('', gitlabDashboards),
  'org-scan': unsupported(
    'この構成ではスキャン実行ポリシーを使って一括で適用できません。',
    gitlabOrgScan.source,
  ),
};

const gitlabUltimateFeatures = {
  'pr-report': gitlabReviewResults,
  'repo-dashboard': supported(
    'プロジェクト単位のセキュリティダッシュボードを利用できます。',
    gitlabDashboards,
  ),
  'org-scan': gitlabOrgScan,
  'org-dashboard': supported(
    'グループなど複数プロジェクトのセキュリティダッシュボードを利用できます。',
    gitlabDashboards,
  ),
};
const gitlabPricingModels = {
  Free: 'free-private',
  Premium: 'published',
  Ultimate: 'quote',
} as const;

const gitlabConfigurations = gitlabDeployments.flatMap((deployment) => {
  const { id, name, contract, tiers, ...route } = deployment;
  return tiers.map((tier): MatchingConfiguration => {
    const isUltimate = tier === 'Ultimate';
    const scopes = isUltimate
      ? { full: gitlabAdvancedFull, diff: gitlabAdvancedDiff }
      : gitlabStandardScopes;
    return {
      id: `${tier.toLowerCase()}-${id}`,
      name,
      edition: tier,
      contract,
      contractVariant: 'contractVariant' in deployment ? deployment.contractVariant : undefined,
      pricingModel: gitlabPricingModels[tier],
      additionalOfferings: isUltimate ? ['advanced-sast'] : undefined,
      routes: [
        {
          delivery: route.delivery,
          transfer: route.transfer,
          evidence: route.evidence,
          transferCondition: 'transferCondition' in route ? route.transferCondition : undefined,
          method: 'GitLab CI/CD',
          scans: {
            push: scan(gitlabPush, scopes),
            pull: scan(gitlabReview, scopes),
            schedule: scan(gitlabScheduled, { full: scopes.full }),
          },
          features: isUltimate ? gitlabUltimateFeatures : gitlabBasicFeatures,
        },
      ],
      customization: {
        customRules: isUltimate
          ? supported(
              'Advanced SASTやSemgrepベースの標準アナライザーで独自ルールを追加できます。',
              gitlabRules,
            )
          : unsupported('', gitlabRules),
      },
    };
  });
});

const semgrepManaged =
  'https://semgrep.dev/blog/2024/rapidly-deploy-code-scans-with-semgrep-managed-scanning/';
const semgrepCI = 'https://docs.semgrep.dev/semgrep-ci/sample-ci-configs';
const semgrepManagedFull = supported(
  'マネージドスキャンでリポジトリ全体を定期解析します。',
  'https://semgrep.dev/products/product-updates/semgrep-managed-scans-is-now-generally-available/',
);
const semgrepManagedDiff = supported('マネージドスキャンでPRの差分を解析します。', semgrepManaged);
const semgrepCloudResults = {
  'pr-report': supported('連携したGitHubのPRにSemgrepの指摘をコメント表示できます。', semgrepCI),
  'repo-dashboard': supported(
    'クラウドのダッシュボードで結果を管理できます。',
    'findingManagement',
  ),
  'org-dashboard': supported(
    'Semgrep AppSec Platformで複数プロジェクトの検出件数や未対応の傾向を確認できます。',
    'https://semgrep.dev/blog/2024/new-insight-into-backlogs-developer-engagement-and-security-posture/',
  ),
};
const semgrepLocal = conditional(
  '自社管理環境でSemgrep CLIを実行し、ローカルルールを使います。メトリクスと結果のアップロードを無効にします。',
  'https://github.com/semgrep/semgrep/blob/develop/metrics.md',
  'ローカルルールを使い、メトリクスと結果の送信を無効化',
);
const semgrepLocalResults = {
  'org-scan': unsupported(
    'CLIは指定した対象を解析します。組織内のリポジトリを列挙して実行するには、別途ジョブを組む必要があります。',
    'https://docs.semgrep.dev/cli-reference',
  ),
  'repo-dashboard': unsupported(
    'この構成の出力はCLI、JSON、SARIFなどです。継続管理には別の基盤が必要です。',
    'findingManagement',
  ),
  'org-dashboard': unsupported(
    '組織横断のダッシュボードには別の基盤が必要です。',
    'findingManagement',
  ),
};
const semgrepLocalFull = supported('ローカルのCLIでリポジトリ全体をスキャンします。', 'fullScan');

const codacyRoute: Route = {
  delivery: 'saas',
  integration: 'github-app',
  transfer: 'code',
  evidence: supported('GitHubに接続し、Codacyのクラウドで解析する構成です。', 'workflow'),
  scans: { pull: scan(supported('GitHubのPRでスキャンが実行されます。', 'workflow')) },
  features: {
    'pr-report': supported('PRへの指摘を設定できます。', 'prScan'),
    'repo-dashboard': supported('リポジトリの解析結果を確認できます。', 'findingManagement'),
    'org-scan': conditional(
      'リポジトリへの管理権限があれば、Codacy APIで組織内のリポジトリをまとめて登録し、解析対象にできます。',
      'https://docs.codacy.com/codacy-api/examples/adding-repositories-to-codacy-programmatically/',
    ),
    'org-dashboard': supported(
      '組織のダッシュボードでリポジトリ横断の傾向を確認できます。',
      'https://docs.codacy.com/organizations/organization-overview/',
    ),
  },
};

const checkmarxCI: Route = {
  delivery: 'saas',
  transfer: 'code',
  evidence: supported(
    'CIからCheckmarx Oneのスキャナーを呼び出し、パッケージ化したコードを解析します。',
    'workflow',
  ),
  scans: ciEvents,
  features: {
    'repo-dashboard': supported('Checkmarx One上で検出結果を確認できます。', 'findingManagement'),
    'org-dashboard': supported(
      '複数プロジェクトをアプリケーションにまとめると、脆弱性件数やリスクを横断して確認できます。',
      'https://docs.checkmarx.com/en/34965-166163-application-details-page.html',
    ),
  },
};
const checkmarxGitHubApp =
  'https://docs.checkmarx.com/en/34965-466709-code-repository-integration-using-github-app.html';
const checkmarxActions =
  'https://docs.checkmarx.com/en/34965-68702-checkmarx-one-github-actions.html';

const snykEditor: TransferEvidence = {
  transfer: 'code',
  evidence: supported(
    'VS CodeのSnyk Code拡張機能は、対応ファイルの保存時に解析を起動します。',
    'https://github.com/snyk/user-docs/blob/main/developer-tools/snyk-ide-plugins-and-extensions/visual-studio-code-extension/run-an-analysis-with-visual-studio-code-extension.md',
  ),
};
const snykCloud: Route = {
  delivery: 'saas',
  transfer: 'code',
  editor: snykEditor,
  evidence: supported(
    '標準のSnyk Code構成では、Snykがソースコードにアクセスして解析します。',
    'https://docs.snyk.io/snyk-data-and-governance/how-snyk-handles-your-data',
  ),
};
const snykImport =
  'https://github.com/snyk/user-docs/blob/main/scan-fix-and-prevent/scan-with-snyk/snyk-code/import-project-with-snyk-code.md';
const snykCode =
  'https://github.com/snyk/user-docs/blob/main/scan-fix-and-prevent/scan-with-snyk/snyk-code/README.md';
const snykCI: Route = {
  ...snykCloud,
  scans: ciEvents,
};
const veracodeCI: Route = {
  delivery: 'saas',
  transfer: 'code',
  scans: ciEvents,
  evidence: conditional(
    'パッケージ化したコードや成果物をVeracodeにアップロードして解析します。言語によって実行方式に制約があります。',
    'https://docs.veracode.com/r/veracode_package',
  ),
};
const veracodeGitHubWorkflow =
  'https://docs.veracode.com/r/GitHub_Workflow_Integration_for_Repo_Scanning';
const veracodePlatformResults = conditional(
  'Veracode Platformに結果を残すには、Platformへの送信を有効にし、Sandbox ScanまたはPolicy Scanを使います。Pipeline Scanの結果はGitHub上で確認します。',
  veracodeGitHubWorkflow,
  'ダッシュボードへの結果保存にはSandbox ScanかPolicy Scanが必要',
);
const codeqlServer =
  'https://docs.github.com/en/enterprise-server@3.23/code-security/how-tos/secure-at-scale/configure-enterprise-security/configure-specific-tools/configuring-code-scanning-for-your-appliance';

const githubCloudPlans = [
  { id: 'team', edition: 'GitHub Team' },
  { id: 'enterprise-cloud', edition: 'GitHub Enterprise Cloud' },
];
const githubAiPr =
  'https://docs.github.com/en/code-security/concepts/code-scanning/ai-powered-security-detections';
const githubAiRepositories =
  'https://docs.github.com/en/code-security/concepts/code-scanning/ai-scan-for-repositories';
const githubAiApplications = {
  name: 'Scan for AI Applications',
  note: 'AIアプリやエージェントの間接プロンプトインジェクションをPRで検出する公開プレビューです。GitHub Advanced Securityライセンスが必要で、組織で個別に有効化し、AIクレジットを消費します。',
  href: 'https://docs.github.com/en/enterprise-cloud@latest/code-security/concepts/code-scanning/ai-applications-scanning-for-pull-requests',
};
const githubCodeqlReporting = {
  ...codeqlReporting,
  'org-scan': conditional(
    codeqlOrgScan,
    'https://docs.github.com/en/code-security/how-tos/secure-at-scale/configure-organization-security/configure-specific-tools/code-scanning-at-scale',
  ),
  'org-dashboard': supported(
    codeqlOrgDashboard,
    'https://docs.github.com/en/code-security/how-tos/view-and-interpret-data/analyze-organization-data/assessing-code-security-risk',
  ),
};
const githubCloudCodeqlRoutes: readonly Route[] = [
  {
    delivery: 'standalone',
    method: 'CodeQL CLI',
    transfer: 'none',
    evidence: conditional(
      '自社管理環境でCodeQL CLIを実行し、結果はファイルに保存します。組織の非公開リポジトリではGitHub Code Securityの有効化が必要です。',
      codeqlCli,
    ),
    scans: {
      manual: scan(supported('CodeQL CLIで解析を起動できます。', codeqlCli), {
        full: supported('CodeQL CLIでコードベースのデータベースを作成し、解析します。', codeqlCli),
      }),
    },
    features: {
      'pr-report': unsupported(
        'CLIの結果をPRに表示するにはコードスキャンなどへの取り込みが必要です。',
        'workflow',
      ),
      'repo-dashboard': unsupported(
        'CLIの結果をダッシュボードで管理するには別途取り込みが必要です。',
        'workflow',
      ),
      'org-dashboard': unsupported(
        'CLIのローカル出力を組織で横断管理するには、別途結果を集約する仕組みが必要です。',
        codeqlCli,
      ),
    },
  },
  {
    delivery: 'hybrid',
    integration: 'actions-runner',
    method: 'GitHub Actions · 自社管理ランナー',
    transfer: 'findings',
    transferDestination: 'github',
    scans: codeqlActions,
    features: githubCodeqlReporting,
    evidence: conditional(
      'GitHub Actionsの自社管理ランナーでCodeQLを実行します。',
      'https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/integrate-with-existing-tools/upload-sarif-file',
      'この構成では自社管理ランナーが必要',
    ),
  },
  {
    delivery: 'saas',
    integration: 'actions-runner',
    method: 'GitHub Actions · GitHubホステッドランナー',
    transfer: 'code',
    transferDestination: 'github',
    scans: codeqlActions,
    features: githubCodeqlReporting,
    evidence: supported(
      'GitHub ActionsのGitHubホステッドランナーでCodeQLを実行します。',
      'https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/configure-code-scanning/configure-code-scanning',
    ),
  },
];
const githubServerCodeql: MatchingConfiguration = {
  id: 'enterprise-server',
  edition: 'GitHub Enterprise Server',
  documentation: codeqlServer,
  contract:
    'https://docs.github.com/en/enterprise-server@3.23/billing/concepts/product-billing/github-advanced-security',
  pricingModel: 'quote',
  routes: [
    {
      delivery: 'self-hosted',
      integration: 'actions-runner',
      method: '自社管理ランナーで解析',
      transfer: 'none',
      scans: codeqlActions,
      features: {
        ...codeqlReporting,
        'org-scan': conditional(
          codeqlOrgScan,
          'https://docs.github.com/en/enterprise-server@3.23/code-security/how-tos/secure-at-scale/configure-organization-security/configure-specific-tools/code-scanning-at-scale',
        ),
        'org-dashboard': supported(
          codeqlOrgDashboard,
          'https://docs.github.com/en/enterprise-server@3.23/code-security/how-tos/view-and-interpret-data/analyze-organization-data/assessing-code-security-risk',
        ),
      },
      evidence: conditional(
        '自社管理のGitHub Enterprise Serverとランナーで、GitHub ActionsからCodeQLを実行します。',
        codeqlServer,
        '自社管理ランナーが必要',
      ),
    },
  ],
};
const githubAiPrRoute: Route = {
  delivery: 'saas',
  method: 'GitHubのマネージド解析',
  evidence: supported(
    '有効化された非公開リポジトリの対象PRをGitHubのマネージド環境で検査します。',
    githubAiPr,
  ),
  scans: {
    push: scan(unsupported('対象PRへのコミット追加時に再実行します。', githubAiPr)),
    pull: scan(
      conditional(
        '既定または保護ブランチ宛てのPRが対象です。フォーク由来やDependabotが作成したPRは対象外です。',
        `${githubAiPr}#limitations`,
        '既定・保護ブランチ宛ての対象PRのみ',
      ),
      {
        diff: supported('対象に該当するPRの変更を検査します。', 'analysis'),
        full: unsupported('検査対象はPRの変更です。', 'fullScan'),
      },
    ),
    schedule: scan(unsupported('', githubAiPr)),
    manual: scan(unsupported('', githubAiPr)),
  },
  features: {
    'pr-report': conditional(
      '既定または保護ブランチ宛ての対象PRでは、会話と変更ファイルの画面に指摘が出ます。',
      githubAiPr,
      '既定・保護ブランチ宛ての対象PRのみ',
    ),
    'repo-dashboard': unsupported('検出結果は対象PRで確認できます。', 'findingManagement'),
    'org-dashboard': unsupported(
      '組織のセキュリティ概要では検出件数などの傾向を確認できます。個別の指摘は対象PRに表示されます。',
      `${githubAiPr}#enabling-ai-scan`,
    ),
  },
};
const githubAiRepositoryRoute: Route = {
  delivery: 'saas',
  method: 'GitHubのマネージド解析',
  evidence: conditional(
    'GitHubのマネージド環境で既定ブランチを検査する公開プレビューです。',
    'delivery',
  ),
  scans: {
    push: scan(unsupported('', githubAiRepositories)),
    pull: scan(unsupported('', githubAiRepositories)),
    schedule: scan(unsupported('', githubAiRepositories)),
    manual: scan(
      conditional(
        '公開プレビューで、既定ブランチの検査をオンデマンドで起動できます。',
        'workflow',
        '既定ブランチのみ（公開プレビュー）',
      ),
      {
        full: conditional(
          '既定ブランチ全体を探索対象とし、エージェントが選んだファイルや関数を検査します。',
          'fullScan',
          '既定ブランチのみ（公開プレビュー）',
        ),
      },
    ),
  },
  features: {
    'pr-report': unsupported(
      '結果はコードスキャンのバックログに表示されます。',
      'findingManagement',
    ),
    'repo-dashboard': supported('コードスキャンのバックログで管理できます。', 'findingManagement'),
  },
};

const fortifyHosted = 'https://www.opentext.com/solutions/application-security-hosted';
const fortifyOnDemandContract =
  'https://www.opentext.com/media/documentation/opentext-core-application-security-standard-service-fortify-on-demand-service-description-documentation-en.pdf';
const fortifyOnDemandGuide =
  'https://www.microfocus.com/documentation/fortify-on-demand/264/core-appsec-ugd-26.4-en.pdf';
const fortifyHostedCustomization = {
  customExtensions: {
    status: 'unverified',
    note: 'ホスト型のスキャンで独自拡張子の割り当てを変更できるかは提供元に確認してください。',
  },
  customRules: {
    status: 'unverified',
    note: 'ホスト型のスキャンで独自ルールを追加できるかは提供元に確認してください。',
  },
} satisfies MatchingConfiguration['customization'];
const snykReports =
  'https://github.com/snyk/user-docs/blob/main/scan-fix-and-prevent/scan-with-snyk/snyk-api-web/review-and-fix/overview-reports/README.md';

function snykConfigurations(routes: readonly Route[]) {
  return {
    variants: [
      {
        edition: 'Free / Team',
        contract: 'https://snyk.io/plans/',
        routes: routes.map((route) => ({
          ...route,
          features: {
            ...route.features,
            ...(route.features?.['org-scan'] && {
              'org-scan': conditional(
                '組織のリポジトリをまとめて登録できます。Free／Teamにはプロジェクト数と月間検査回数の上限があります。',
                'https://snyk.io/plans/',
              ),
            }),
            'org-dashboard': unsupported('', snykReports),
          },
        })),
      },
      {
        id: 'enterprise',
        edition: 'Enterprise',
        contract: 'https://snyk.io/plans/',
        routes,
      },
    ],
  };
}

const matchingProfiles: Readonly<
  Record<string, readonly Route[] | { variants: readonly MatchingConfiguration[] } | undefined>
> = {
  'checkmarx/one-sast': [
    {
      ...checkmarxCI,
      integration: 'github-app',
      evidence: supported(
        'GitHub Appに接続し、ライセンス済みのSASTスキャナーを有効にしてCheckmarx Oneで解析します。',
        checkmarxGitHubApp,
      ),
      scans: {
        push: scan(
          supported('連携したリポジトリでPush時のスキャンを設定できます。', checkmarxGitHubApp),
        ),
        pull: scan(
          supported('連携したリポジトリでPR時のスキャンを設定できます。', checkmarxGitHubApp),
        ),
      },
      features: {
        ...checkmarxCI.features,
        'pr-report': supported('PRにスキャン結果の概要を表示できます。', checkmarxGitHubApp),
        'org-scan': supported(
          'GitHub Appに全リポジトリへのアクセスを許可し、対象をまとめて取り込んで解析を設定できます。',
          checkmarxGitHubApp,
        ),
      },
    },
    {
      ...checkmarxCI,
      integration: 'actions-remote',
      evidence: supported(
        'GitHub Actionsでスキャナーを呼び出し、Checkmarx Oneに解析を依頼します。',
        checkmarxActions,
      ),
      scans: {
        ...ciEvents,
        pull: scan(
          supported('GitHub ActionsのPRイベントでスキャンを起動できます。', checkmarxActions),
        ),
      },
      features: {
        ...checkmarxCI.features,
        'pr-report': supported(
          'GitHub Actions連携でPRにスキャン結果を表示できます。',
          checkmarxActions,
        ),
      },
    },
    ...integratedRoutes(checkmarxCI, 'jenkins'),
    {
      ...checkmarxCI,
      method: 'Checkmarx One CLI',
      evidence: supported('Checkmarx One CLIからサービス側の解析を起動できます。', 'workflow'),
      scans: {
        manual: scan(supported('CLIから全体スキャンを起動できます。', 'fullScan'), {
          full: supported('CLIで全体スキャンを指定します。', 'fullScan'),
        }),
      },
    },
  ],
  'codacy/codacy-team': [codacyRoute],
  'codacy/codacy-business': [codacyRoute],
  'coderabbit/secure': [
    {
      delivery: 'saas',
      integration: 'github-app',
      transfer: 'code',
      evidence: supported(
        'GitHubと連携し、CodeRabbitのサービスでリポジトリを解析します。',
        'workflow',
      ),
      scans: {
        schedule: scan(supported('スケジュールでDeep Scanを起動できます。', 'workflow'), {
          full: supported(
            '定期的にコードベース全体を検査します。スキャンに応じた料金がかかります。',
            'fullScan',
          ),
        }),
        manual: scan(supported('オンデマンドでDeep Scanを起動できます。', 'workflow'), {
          full: supported(
            'オンデマンドでコードベース全体を検査します。スキャンに応じた料金がかかります。',
            'fullScan',
          ),
        }),
        pull: scan(unsupported('PR向けのセキュリティレビューは別の構成です。', 'prScan')),
      },
      features: {
        'repo-dashboard': supported(
          'Deep Scanの結果を確認し、CSVやSARIFに書き出せます。',
          'findingManagement',
        ),
      },
    },
  ],
  'coderabbit/security-review': [
    {
      delivery: 'saas',
      integration: 'github-app',
      transfer: 'code',
      evidence: supported(
        'GitHub連携でAdvancedまたは対象のEnterprise契約のPRを解析します。',
        'eligibility',
      ),
      scans: {
        pull: scan(supported('PRを開くとセキュリティレビューを実行できます。', 'workflow'), {
          diff: supported('PRの変更を起点にセキュリティレビューします。', 'analysis'),
          full: unsupported('リポジトリ全体の検査はDeep Scanの提供範囲です。', 'fullScan'),
        }),
      },
      features: {
        'pr-report': supported(
          'セキュリティレビューの指摘をPR上で確認できます。',
          'findingManagement',
        ),
      },
    },
  ],
  'coverity/coverity-analysis': [
    {
      delivery: 'self-hosted',
      method: 'Coverity CLI',
      transfer: 'none',
      evidence: supported(
        'Coverity CLIで解析し、Coverity Connectで結果を管理できます。',
        'delivery',
      ),
      transferCondition: conditional(
        'Coverity CLIとCoverity Connectを自社で運用し、結果の送信先を自社のCoverity Connectに限定します。',
        'https://docs.blackduck.com/r/coverity/latest/coverity-documentation/coverity-commit.html',
        '結果の送信先を自社のCoverity Connectに限定',
      ),
      scans: {
        manual: scan(supported('Coverity CLIでスキャンを実行できます。', 'workflow'), {
          full: supported('Coverity Analysisでコードベース全体を解析できます。', 'fullScan'),
        }),
      },
      features: {
        'repo-dashboard': supported(
          'Coverityの管理画面で解析結果を確認できます。',
          'findingManagement',
        ),
      },
    },
  ],
  'fortify/fortify-sast': {
    variants: [
      {
        edition: 'セルフホスト',
        contract: 'https://www.opentext.com/products/static-application-security-testing',
        routes: [
          {
            delivery: 'self-hosted',
            integration: 'jenkins',
            transfer: 'none',
            scans: ciEvents,
            evidence: supported(
              '公式Jenkinsプラグインで解析し、Software Security Centerで結果を管理できます。',
              'https://plugins.jenkins.io/fortify/',
            ),
            transferCondition: conditional(
              'Jenkins上のスキャナーと結果を保存するSoftware Security Centerを自社で運用し、コードや結果を外部へ送る連携を使わない構成です。',
              'https://plugins.jenkins.io/fortify/',
              'スキャナーと結果管理サーバーを自社で運用',
            ),
            features: {
              'repo-dashboard': supported(
                'ダッシュボードで解析結果を管理できます。',
                'findingManagement',
              ),
              'org-dashboard': supported(
                'Fortify Software Security Centerに集約した検出結果を、複数のアプリケーション版にわたって確認できます。',
                'https://dlm.microfocus.com/documentation/fortify-software-security-center/2520/ssc-ugd-25.2.0.pdf#page=182',
              ),
            },
          },
        ],
      },
      {
        id: 'hosted',
        name: 'Fortify Hosted',
        edition: 'OpenText Private Cloud',
        contract: fortifyHosted,
        documentation: fortifyHosted,
        languages: {
          note: '専用環境に導入される版の言語対応表を、提供元に確認してください。',
          source: fortifyHosted,
        },
        customization: fortifyHostedCustomization,
        routes: [
          {
            delivery: 'saas',
            method: 'OpenTextの専用環境で解析',
            transfer: 'code',
            evidence: supported(
              'OpenTextが運用する専用環境のScanCentral SASTで解析します。',
              fortifyHosted,
            ),
            features: {
              'repo-dashboard': supported(
                '専用環境のSoftware Security Centerで解析結果を確認できます。',
                fortifyHosted,
              ),
              'org-dashboard': supported(
                'Software Security Centerで複数プロジェクトの結果を管理できます。',
                fortifyHosted,
              ),
            },
          },
        ],
      },
      {
        id: 'on-demand',
        name: 'Fortify on Demand',
        edition: 'Static Assessment',
        contract: fortifyOnDemandContract,
        documentation: 'https://www.opentext.com/products/fortify-on-demand',
        languages: {
          names: [
            'ABAP',
            'ActionScript',
            'Apex',
            'ASP',
            'Bicep',
            'C',
            'C++',
            'C#',
            'COBOL',
            'ColdFusion',
            'Dart',
            'Dockerfile',
            'Flex',
            'Flutter',
            'Go',
            'HCL',
            'HTML',
            'Java',
            'JavaScript',
            'JSON',
            'JSP',
            'Kotlin',
            'Objective-C',
            'Objective-C++',
            'PHP',
            'PL/SQL',
            'Python',
            'Ruby',
            'Scala',
            'Solidity',
            'Swift',
            'T-SQL',
            'TypeScript',
            'VB.NET',
            'VB6',
            'VBScript',
            'XML',
            'YAML',
          ],
          source: `${fortifyOnDemandGuide}#page=42`,
        },
        customization: {
          customRules: {
            ...fortifyHostedCustomization.customRules,
            source: fortifyOnDemandContract,
          },
          customExtensions: {
            ...fortifyHostedCustomization.customExtensions,
            source: `${fortifyOnDemandGuide}#page=73`,
          },
        },
        routes: [
          {
            delivery: 'saas',
            method: 'ポータルから静的検査を依頼',
            transfer: 'code',
            evidence: supported(
              'ポータルから静的検査を依頼し、OpenTextのサービス側で解析します。',
              `${fortifyOnDemandGuide}#page=72`,
            ),
            scans: {
              manual: scan(
                supported(
                  'ポータルから静的検査を開始できます。',
                  `${fortifyOnDemandGuide}#page=72`,
                ),
              ),
            },
            features: {
              'repo-dashboard': supported(
                'ポータルのアプリケーション・リリース単位で検出結果を確認できます。',
                `${fortifyOnDemandGuide}#page=140`,
              ),
            },
          },
        ],
      },
    ],
  },
  'github/codeql': {
    variants: [
      ...githubCloudPlans.map((plan): MatchingConfiguration => ({
        ...plan,
        pricingModel: 'published',
        routes: githubCloudCodeqlRoutes,
      })),
      githubServerCodeql,
    ],
  },
  'github/ai-scan': {
    variants: githubCloudPlans.map((plan) => ({
      ...plan,
      shortName: 'AI Scan（PR）',
      routes: [githubAiPrRoute],
      relatedFeature: plan.id === 'enterprise-cloud' ? githubAiApplications : undefined,
    })),
  },
  'github/ai-scan-repository': {
    variants: githubCloudPlans.map((plan) => ({
      ...plan,
      shortName: 'AI Scan（リポジトリ）',
      routes: [githubAiRepositoryRoute],
    })),
  },
  'gitlab/standard-sast': { variants: gitlabConfigurations },
  'gitlab/advanced-sast': { variants: [] },
  'semgrep/community-edition': [
    {
      delivery: 'standalone',
      method: 'Semgrep CLI',
      transfer: 'none',
      evidence: semgrepLocal,
      features: semgrepLocalResults,
      scans: { manual: scan(semgrepLocalFull, { full: semgrepLocalFull }) },
    },
    {
      delivery: 'standalone',
      integration: 'actions-runner',
      method: 'GitHub Actions · 自社管理ランナー',
      transfer: 'none',
      evidence: {
        ...semgrepLocal,
        note: 'GitHub Actionsの自社管理ランナーでSemgrep CLIを実行し、ローカルルールを使います。メトリクスと結果のアップロードを無効にします。',
      },
      features: semgrepLocalResults,
      scans: {
        ...ciEvents,
        schedule: scan(ciEvents.schedule.event, { full: semgrepLocalFull }),
        pull: scan(supported('CIのPRイベントでCLIを起動できます。', 'workflow'), {
          diff: conditional(
            '比較元のコミットをCIで取得し、CLIのベースラインに指定します。',
            'https://docs.semgrep.dev/cli-reference',
            '差分解析にはCIで比較元コミットの取得が必要',
          ),
        }),
        manual: scan(supported('CLIを実行するワークフローを手動で起動できます。', 'workflow'), {
          full: semgrepLocalFull,
        }),
      },
    },
  ],
  'semgrep/semgrep-code': [
    {
      delivery: 'hybrid',
      integration: 'actions-runner',
      transfer: 'findings',
      evidence: conditional(
        'GitHub Actionsの自社管理ランナーで解析します。コード断片を送るAI機能は無効にし、送信項目を確認してください。',
        'https://semgrep.dev/pricing/',
        '自社管理ランナーで実行し、コードを送るAI機能を無効化',
      ),
      scans: {
        ...ciEvents,
        schedule: scan(ciEvents.schedule.event, {
          full: supported('定期ワークフローでリポジトリ全体をスキャンします。', 'fullScan'),
        }),
        pull: scan(supported('GitHub ActionsのPRイベントでSemgrep CIを実行できます。', semgrepCI), {
          diff: supported('Semgrep CIがPRの変更を対象にスキャンします。', semgrepCI),
        }),
      },
      features: semgrepCloudResults,
    },
    {
      delivery: 'saas',
      integration: 'github-app',
      transfer: 'code',
      evidence: supported(
        'GitHubと連携し、Semgrepのマネージドスキャンでリポジトリを解析します。',
        semgrepManaged,
      ),
      customization: {
        customExtensions: unverified(
          'マネージドスキャンで独自拡張子のファイルを解析できるかは、公開資料で確認できていません。',
          semgrepManaged,
        ),
      },
      scans: {
        schedule: scan(semgrepManagedFull, { full: semgrepManagedFull }),
        pull: scan(semgrepManagedDiff, { diff: semgrepManagedDiff }),
      },
      features: {
        ...semgrepCloudResults,
        'org-scan': conditional(
          '全リポジトリへのアクセスを許可し、プランの上限に収まる必要があります。Free Editionは最大10リポジトリです。',
          'https://semgrep.dev/pricing/',
        ),
      },
    },
  ],
  'snyk/snyk-code': snykConfigurations([
    {
      ...snykEditor,
      delivery: 'saas',
      method: 'VS Code · Snyk Code',
      editor: snykEditor,
      editorOnly: true,
    },
    {
      ...snykCloud,
      integration: 'github-app',
      evidence: supported('GitHubとリポジトリを連携し、Snykの環境でコードを解析します。', snykCode),
      scans: {
        pull: scan(supported('GitHubとのリポジトリ連携でPRチェックを実行できます。', snykCode)),
      },
      features: {
        'repo-dashboard': supported(
          'インポートしたプロジェクトのコード解析結果をSnyk上で確認できます。',
          snykImport,
        ),
        'pr-report': supported(
          'GitHubのPRにSnyk Codeの指摘をインラインコメントで表示できます。',
          'https://updates.snyk.io/pr-experience-for-github-and-bitbucket-is-now-generally-available-314587/',
        ),
        'org-scan': supported(
          'アクセス権を付与した組織内のリポジトリをまとめて登録・解析できます。',
          snykImport,
        ),
        'org-dashboard': supported(
          'Enterpriseのレポートで組織やグループ単位の指摘と修正状況を確認できます。',
          snykReports,
        ),
      },
    },
    ...integratedRoutes(snykCI, 'actions-remote', 'jenkins'),
    {
      ...snykCI,
      method: 'Snyk CLI',
      evidence: supported('Snyk CLIからSnyk Codeの解析を起動します。', snykCode),
      scans: {
        manual: scan(
          supported('CLIから対象リポジトリのSnyk Code解析を起動できます。', 'workflow'),
          { full: supported('CLIでリポジトリを解析します。', 'fullScan') },
        ),
      },
    },
  ]),
  'sonarqube/community-build': [
    sonarqubeEditorRoute,
    ...integratedRoutes(
      {
        delivery: 'self-hosted',
        transfer: 'none',
        evidence: sonarqubeLocal,
        editor: sonarqubeEditor,
        scans: {
          ...sonarqubeCI,
          pull: scan(unsupported('Community Buildの解析対象はメインブランチです。', 'prScan')),
        },
        features: {
          ...sonarqubeFeatures,
          'pr-report': unsupported('Community BuildではPR解析が提供範囲に含まれません。', 'prScan'),
        },
      },
      'actions-runner',
      'jenkins',
    ),
  ],
  'sonarqube/server-developer': [
    sonarqubeEditorRoute,
    ...integratedRoutes(
      {
        ...sonarqubeDeveloper,
        scans: {
          ...sonarqubeCI,
          pull: scan(
            supported('Developer EditionのPR解析をGitHub Actionsで起動できます。', sonarqubePR),
          ),
        },
      },
      'actions-runner',
    ),
    ...integratedRoutes(
      {
        ...sonarqubeDeveloper,
        scans: {
          ...sonarqubeCI,
          pull: scan(
            conditional(
              'JenkinsのMultibranch PipelineとBranch SourceプラグインでPR解析を設定します。',
              sonarqubeJenkins,
              'JenkinsのMultibranch PipelineとBranch Sourceが必要',
            ),
          ),
        },
      },
      'jenkins',
    ),
  ],
  'veracode/static-analysis': [
    {
      ...veracodeCI,
      integration: 'actions-remote',
      evidence: {
        ...veracodeCI.evidence,
        note: 'GitHub ActionsからVeracodeの解析を起動します。言語によって実行方式に制約があります。',
        source: veracodeGitHubWorkflow,
      },
      scans: {
        ...ciEvents,
        pull: scan(
          conditional(
            'GitHub Workflow IntegrationのSASTは対応言語とビルド条件が限られます。たとえばPHPはこの経路のSAST対象外です。',
            veracodeGitHubWorkflow,
            'GitHub連携のPR解析には言語・ビルド条件あり',
          ),
        ),
      },
      features: {
        'pr-report': conditional(
          '対象ブランチ宛てのPRでPipeline Scanを動かし、Checksや変更ファイルの画面に結果を表示します。',
          veracodeGitHubWorkflow,
          '対象ブランチ宛てのPRでPipeline Scanが必要',
        ),
        'repo-dashboard': veracodePlatformResults,
        'org-scan': conditional(
          '対応する言語とパッケージのリポジトリに対し、GitHub Workflow Integrationを組織全体に適用できます。',
          veracodeGitHubWorkflow,
        ),
        'org-dashboard': conditional(
          'Platformへの送信を有効にしたSandbox ScanやPolicy Scanの結果を、Repository Scanで複数リポジトリにわたって確認できます。',
          veracodeGitHubWorkflow,
        ),
      },
    },
    ...integratedRoutes(veracodeCI, 'jenkins'),
    {
      ...veracodeCI,
      method: 'Upload and Scan',
      evidence: {
        ...veracodeCI.evidence,
        note: 'ポータルのUpload and Scanで解析を起動します。言語によって実行方式に制約があります。',
      },
      scans: {
        manual: scan(supported('Upload and Scanで手動起動できます。', 'workflow'), {
          full: conditional(
            '対象アプリ全体を、言語ごとの要件に沿ってビルドまたはパッケージ化する必要があります。',
            'https://docs.veracode.com/r/Veracode_Upload_and_Scan',
            '全体解析にはアプリのビルド・パッケージ化が必要',
          ),
        }),
      },
      features: {
        'repo-dashboard': supported(
          'Upload and Scanの結果をVeracode Platformで継続管理できます。',
          'https://docs.veracode.com/r/Access_results_in_the_Veracode_Platform',
        ),
      },
    },
  ],
};

export function getMatchingConfigurations(key: string): readonly MatchingConfiguration[] {
  const profile = matchingProfiles[key];
  return profile && 'variants' in profile ? profile.variants : [{ routes: profile ?? [] }];
}
