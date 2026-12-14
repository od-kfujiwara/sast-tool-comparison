# Project Structure

- 選択した条件に基づき、SASTの導入候補と判断根拠を表示する静的サイトです。
- Astro、TypeScript、CSSを使用し、GitHub Pagesで公開します。

# Code Style Guidelines

## Product Data

- 製品固有の仕様と根拠は `src/data/tools/` のYAMLに記載します。公式資料は `sources`、確認日は `verifiedOn` に記録します。
- 機能や料金の適用範囲が異なる場合は `offerings` を分けます。
- `offerings[].diagnosis` に候補と実行経路を記載します。同じ機能の候補には固有の `id` を付けます。既定の候補1件は `id` を省略できます。参照専用の機能には `diagnosis: []` を指定します。
- 各判定に根拠を添えます。`source` には公式資料のHTTPS URLか、同じ機能の `facts` または `capabilities` のキーを指定します。キーを指定すると、その項目の最初の出典が使われます。
- 通常の設定や公式連携で使える機能は「対応」とします。制約のある機能は「条件付き」とし、その条件を記載します。公開資料で確認できない場合は「要確認」とし、理由を記載します。料金には通貨・単位・適用条件を添えます。

## UI

- サイト内リンクと画像パスには `sitePath()` を使います。操作アイコンはSVGを使い、追加した製品ロゴの出典はREADMEに記載します。
- 既存のコンポーネントとスタイルを使います。Tailwind Preflightは読み込んでいません。クラス文字列を変数にまとめる場合は、ESLintで検査できるよう変数名を `Classes` で終えます。

# Testing Instructions

- コード変更後は `npm run check` と `npm run build` を実行します。診断ロジックの変更後は `npm test` も実行します。
- 診断UIの変更後は、回答から結果表示までの操作、候補詳細、出典リンクをブラウザで確認します。

# Git Workflow

- コミットタイトルは日本語でConventional Commits形式に従い、本文は省略します。
