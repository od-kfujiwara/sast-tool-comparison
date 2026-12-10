# Project Overview

選択した条件に基づき、SASTの導入候補と判断根拠を表示する静的サイトです。
Astro、TypeScript、CSSを使用し、GitHub Pagesで公開します。

| パス | 役割 |
| --- | --- |
| `src/pages/` | SAST導入診断の入口 |
| `src/data/tools/` | 製品ごとのYAML。プランや解析方式は `offerings` に記載 |
| `src/content.config.ts` | Astro Content CollectionsとZodによる製品データの検証 |
| `src/lib/matching-browser.ts` | 診断の質問進行、候補と詳細の表示 |
| `src/components/`、`src/layouts/`、`src/styles/` | 共通UI、レイアウト、スタイル |
| `public/logos/` | 製品・ベンダーのロゴ |
| `.github/workflows/pages.yml` | CIでの検証とGitHub Pagesへのデプロイ |

# Build & Test Commands

Node.js 24とnpmを使用します。

| コマンド | 用途 |
| --- | --- |
| `npm ci` | ロックファイルに基づく依存関係のインストール |
| `npm run dev` | 開発サーバーの起動 |
| `npm run check` | AstroとTypeScriptの型チェック |
| `npm run build` | `dist/` への静的ビルド |
| `npm run preview` | ビルド済みサイトの確認 |
| `npm run scan` | SemgrepによるTypeScript・JavaScriptの静的セキュリティ解析 |

`npm run scan` にはPATH上のSemgrepと、公開ルールを取得するためのネットワーク接続が必要です。
CIで使用するバージョンはワークフローに記載しています。

# Code Style Guidelines

- 診断結果は製品データと `src/lib/matching-evidence.ts` の構成・判断根拠を参照します。
- サイト内リンクと画像パスには `src/lib/site-path.ts` の `sitePath()` を使います。
- 共通の表示には既存のAstroコンポーネントとCSSを使います。
- 操作アイコンはSVGで統一し、製品ロゴを追加した場合は `README.md` に出典を記載します。

# Testing Instructions

- コードの変更後は型チェックとビルドを実行します。TypeScriptやJavaScriptの変更後はSemgrepも実行します。
- 診断UIの変更後は、質問への回答、診断結果の表示、候補の詳細と出典をブラウザで確認します。

# Git Workflow

- コミットタイトルは日本語で記述し、Conventional Commitsの形式に従います。
- コミット本文は省略します。

# Boundaries

- なし
