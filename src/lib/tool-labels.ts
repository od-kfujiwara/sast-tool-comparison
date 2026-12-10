export const integrationLabels = {
  github: 'GitHub連携',
  jenkins: 'Jenkins連携',
  actions: 'GitHub Actions',
  gitlab: 'GitLab CI/CD',
  cli: 'CLI',
} as const;

export const priceLabels = {
  'free-private': '非公開でも使える無料枠・無料版',
  'free-public': '公開リポジトリ向け無料',
  published: '公開価格あり',
  usage: '従量課金あり',
  quote: '要見積もり・問い合わせ',
} as const;

export const supportLabels = {
  supported: '対応',
  conditional: '条件付き',
  unverified: '要確認',
  unsupported: '非対応',
} as const;

export const capabilityLabels = {
  fullScan: '既存コードの全体スキャン',
  prScan: 'PR・MRでの検知',
  crossFile: 'ファイル間データフロー解析',
  customExtensions: '独自拡張子',
  customRules: '独自ルール・フレームワーク',
  findingManagement: '検出結果の管理',
} as const;
