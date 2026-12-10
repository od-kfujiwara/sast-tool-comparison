# SAST導入診断

言語や実行方法、データの扱いなどの条件を選び、公開資料に基づいてSASTの導入候補を確認できます。

## ローカルでの起動

```sh
npm ci
npm run dev
```

```sh
npm run check
npm run build
npm run preview
```

静的セキュリティ解析はPython環境にSemgrepをインストールし、`npm run scan` で実行します。CIではSemgrep 1.188.0を使います。ルールの取得にはネットワーク接続が必要です。

コミット前のローカル確認には、`npm run lint`（ESLint）と `npm run format:check`（Prettier）を使います。自動整形は `npm run format` で実行できます。

言語やバージョンの対応判定は `npm test` で確認できます。

`npm run lint:code` ではFallowで未使用コード・重複・複雑度の指摘を確認します。しきい値超過で終了コードが `1` になる場合は、出力を見て対応の要否を判断します。ESLint、Prettier、FallowはCIでは実行しません。

## 製品データの更新

`src/data/tools/` に製品ごとのYAMLがあります。診断対象の製品・機能を `offerings` に追加し、公式資料を `sources` に登録します。`name` は対象機能の名称、`edition` は機能を限定する契約プラン・版、`facts.eligibility` は契約・利用条件です。解析方法と検出範囲は `facts.analysis`、提供形態は `facts.delivery`、CLIやCI/CDなどの連携・実行経路は `integrations` に記載します。機能や料金の適用範囲が異なる場合は `offerings` の項目を分けます。診断で使う構成と判断根拠は `src/lib/matching-evidence.ts` に記載します。公開仕様をレビューした日を `verifiedOn` に記録します。商用製品の料金は通貨・単位・条件を明記し、公開資料から判断できない項目は確認が必要と記載します。

## GitHub Pages

初回にリポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を指定します。`main` へのプッシュで型チェック、ビルド、Semgrepが実行され、通過後に `dist/` が公開されます。プロジェクトURLのベースパスはGitHub Actionsのリポジトリ情報から設定されます。

## ロゴ

Checkmarx、Codacy、CodeRabbit、GitHub、GitLab、OpenText、Snyk、SonarQubeのロゴには [Simple Icons](https://simpleicons.org/) の素材を使用しています。Coverityの提供元である [Black Duck](https://www.blackduck.com/static-analysis-tools-sast/coverity.html)、[Veracode](https://docs.veracode.com/)、[Semgrep](https://semgrep.dev/) のロゴには各公式サイトのアイコンを使用しています。商標は各権利者に帰属します。
