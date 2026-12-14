export type Choice = { id: string; label: string };
export type Question = {
  id: string;
  title: string;
  choices: readonly Choice[];
  mode?: 'one';
};

export const commonLanguages = [
  'JavaScript',
  'TypeScript',
  'Python',
  'PHP',
  'Java',
  'C#',
  'Go',
  'Ruby',
  'C',
  'C++',
  'Kotlin',
  'Rust',
];

export const executionMethodLabels = {
  'actions-runner': 'GitHub Actionsのランナーで解析',
  'actions-remote': 'GitHub Actionsから外部サービスに解析を依頼',
  'github-app': 'GitHubと直接連携し、外部サービスで解析',
  jenkins: 'Jenkinsのジョブから実行',
} as const;

export const triggerLabels = {
  push: 'Push時',
  pull: 'PR時',
  schedule: '定期実行',
  manual: '手動実行',
} as const;

export const editorChoice = { id: 'vscode-live', label: 'IDEで編集中・保存時' } as const;

export const pushOrPullChoice = {
  id: 'push-or-pull',
  label: 'Push・PR時',
  triggers: ['push', 'pull'],
} as const;

export const triggerChoices = [
  pushOrPullChoice,
  { id: 'schedule', label: triggerLabels.schedule, triggers: ['schedule'] },
  { id: 'manual', label: triggerLabels.manual, triggers: ['manual'] },
] as const satisfies readonly (Choice & { triggers: readonly Trigger[] })[];

export const scopeChoices = [
  { id: 'full', label: 'リポジトリ全体' },
  { id: 'diff', label: 'Push・PRの差分' },
] as const;

export function scanScopeAvailability(selectedTriggers: readonly string[]) {
  return {
    full:
      !selectedTriggers.length || triggerChoices.some(({ id }) => selectedTriggers.includes(id)),
    diff: selectedTriggers.includes(pushOrPullChoice.id),
  };
}

export const deliveryLabels = {
  standalone: 'スタンドアロン型',
  'self-hosted': 'セルフホスト型',
  saas: 'SaaS型',
  hybrid: 'ハイブリッド型',
} as const;

export type Integration = keyof typeof executionMethodLabels;
export type Trigger = keyof typeof triggerLabels;
export type ScanScope = (typeof scopeChoices)[number]['id'];
export type Delivery = keyof typeof deliveryLabels;

export function matchingQuestions(languages: string[]): Question[] {
  return [
    {
      id: 'language',
      title: 'どの言語を解析したいですか？',
      choices: languages.map((label) => ({ id: label, label })),
    },
    {
      id: 'transfer',
      title: 'GitHub 以外の外部サービスにコードを送信してよいですか？',
      mode: 'one',
      choices: [
        { id: 'code', label: 'ソースコードも送信してよい' },
        { id: 'findings', label: '解析結果のみ送信してよい' },
        { id: 'none', label: 'どちらも送信できない' },
      ],
    },
    {
      id: 'trigger',
      title: '何をきっかけにスキャンを開始したいですか？',
      choices: [editorChoice, ...triggerChoices],
    },
    {
      id: 'scope',
      title: 'どの範囲をスキャンしたいですか？',
      choices: scopeChoices,
    },
    {
      id: 'results',
      title: 'どこで結果を確認したいですか？',
      choices: [
        { id: 'pr-report', label: 'PR上' },
        { id: 'dashboard', label: 'ダッシュボード' },
      ],
    },
    {
      id: 'customization',
      title: '解析をカスタマイズしたいですか？',
      choices: [
        { id: 'rules', label: '検出ルールを追加したい' },
        { id: 'extensions', label: '独自の拡張子のファイルも解析したい' },
      ],
    },
    {
      id: 'budget',
      title: '有料プランも候補に含めますか？',
      mode: 'one',
      choices: [
        { id: 'free-only', label: '無料で使えるものだけ' },
        { id: 'prefer-free', label: '無料を優先する' },
        { id: 'include-paid', label: '有料も含めて比較する' },
      ],
    },
  ];
}
