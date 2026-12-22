# model-benchmark-202612 設計書（docs/architecture.md）

最終更新: 2026-12-22 / 対象: RYO-81〜87

## 1. 概要（目的・スコープ）

- 目的: 5つのモデルに同じ要件の「3D 軌道防衛シミュレーション＆ミニゲーム」を作らせ、同じ条件で比べる。
- 対象範囲: 共通仕様、5つの実装、比較トップ、起動・計測・統合・検証の手順、検証レポート、GitHub Pages への配信。
- 対象外: ゲーム本体の不具合の修正。見つけた不具合は直さずレポートに書く。
- 関連する issue: Linear RYO-81〜87

## 2. 全体構成・処理フロー

```mermaid
flowchart TD
  Base[統合ブランチ<br>SPEC.md と準備中ページ] --> W1[モデル別 worktree ×5]
  W1 --> Impl[担当ディレクトリに実装<br>RUN.md に時刻を記録]
  Impl --> Merge[統合ブランチに取り込み]
  Orca[Orca の Dispatch 記録] --> Runs[benchmark/runs.md]
  Log[ローカルのセッション記録] --> Usage[benchmark/usage.py] --> Runs
  Merge --> Runs
  Merge --> Top[比較トップ index.html]
  Top --> Games[5つの index.html]
  Games --> Verify[benchmark/verify/]
  Top --> Verify
  Verify --> Raw[results/ と screenshots/]
  Raw --> Report[benchmark/REPORT.md]
  Runs --> Report
  Top --> Pages[GitHub Pages<br>main への push で配信]
```

- 5モデルは同じコミットから始まり、互いに別のディレクトリだけを変更する。そのため統合時に衝突しない。
- 比較トップは静的な HTML で、JavaScript を使わない。リンクは各ディレクトリの `index.html` を新しいタブで開く。画像は `benchmark/screenshots/` のプレイ画面を使う。
- 配信はビルドなしで、リポジトリ直下をそのまま公開する。公開先はサブパスになるため、ページ内のリンクと画像は相対パスで書く。
- 検証は Chrome を DevTools プロトコルで操作する。入力は実際のマウス、キー、タッチで送り、ゲームの内部状態は読むだけにする。

## 3. モジュール責務一覧

| ファイルパス | 役割 | 依存先 |
| --- | --- | --- |
| `SPEC.md` | 全モデル共通の要件、作業ルール、提出物 | なし |
| `index.html` | 比較トップ。モデル名、特徴、所要時間、スマホ対応と5つの導線 | 各ディレクトリの `index.html` |
| `opus-5-6/` `sonnet-5-6/` `opus-5-5/` `sonnet-5-5/` `gpt-6-3-astra/` | 各モデルの実装。ゲーム本体、README、計測記録（下の表） | `SPEC.md` |
| `benchmark/README.md` | 起動・計測・統合・検証・公開の手順 | Orca CLI |
| `benchmark/runs.md` | 計測値の一覧（統合担当だけが更新） | `RUN.md`、`usage.py` |
| `benchmark/usage.py` | worktree 単位でトークン使用量を集計 | Python 3 標準ライブラリ、ローカルのセッション記録 |
| `benchmark/REPORT.md` | 検証レポート | `runs.md`、`results/`、`screenshots/` |
| `benchmark/verify/lib.mjs` | Chrome の起動、サブパス配信、ゲームごとの状態の読み取り、共通の自動操縦 | Chrome、Node.js 標準機能 |
| `benchmark/verify/*.mjs` | 項目別の検証（比較トップ、機能、ミュート、スマホ、通しプレイ、WebKit） | `lib.mjs`。WebKit だけ Playwright |
| `.github/workflows/deploy-pages.yml` | main への push で GitHub Pages に配信 | GitHub 公式の Pages 用 action |
| `docs/verification-guide.html` | 使い方・動作確認ガイド | なし |

### 各実装の構成

| ディレクトリ | 描画 | 主なファイル |
| --- | --- | --- |
| `opus-5-6/` | WebGL2 | `js/` に描画、音、画面表示、進行を分割。`tests/` あり |
| `sonnet-5-6/` | WebGL2 | `js/` に描画、音、進行を分割。`tests/` あり |
| `opus-5-5/` | WebGL1 | `js/engine.js`、`js/audio.js`、`js/game.js` |
| `sonnet-5-5/` | Canvas 2D の3D射影 | `js/render3d.js`、`js/audio.js`、`js/game.js` |
| `gpt-6-3-astra/` | Canvas 2D の3D射影 | `art.js`、`game.js` |

## 4. データ構造・永続化・主要設定

### データ構造

- `RUN.md`: モデル ID、開始時刻、終了時刻、トークン使用量（任意）、補足
- `usage.py` の出力: モデル ID ごとの入力（キャッシュ以外）、キャッシュ書き込み、キャッシュ読み取り、出力、合計
  - Claude Code の記録は、同じ応答 ID の行を1件として数える。
  - Codex の記録は、セッションごとの最後の累計値を使い、入力からキャッシュ分を引く。

### 永続化

- 計測値は Git 管理の Markdown に残す。データベースはない。
- ハイスコアは各ゲームが `localStorage` に保存する。キーは `<担当ディレクトリ>:` で始まる。
- 検証の生データは `benchmark/results/*.json`、画像は `benchmark/screenshots/*.jpg`。再実行すると上書きされる。
- `usage.py` は `~/.claude/projects/` と Codex のセッション保存先を読むだけで、書き込まない。

### 主要設定

ゲームと比較トップに環境変数や設定ファイルはない。モデル ID と effort は起動時の引数で指定する（`benchmark/README.md`）。検証だけ、Chrome の場所を `CHROME`、Playwright の場所を `PLAYWRIGHT` で指定できる。

## 5. 仕様外の判断事項

| 項目 | 決めた内容 | 理由・代替案 |
| --- | --- | --- |
| 計測の記録先 | モデルは自分の `RUN.md`、統合担当は `benchmark/runs.md` | 並行作業の衝突を防ぎ、「自分のディレクトリだけに書く」ルールとも両立するため |
| 所要時間の正 | Orca の Dispatch 記録 | 自己申告より条件がそろうため。自己申告も参考に残す |
| effort | 5モデル共通で `high` を明示 | 既定値がモデルごとに違うため。提供元が違えば推論量が同じとは限らない |
| 実装前の表示 | 各ディレクトリに準備中ページを置く | `file://` でもリンク切れにならず、統合時に比較トップを直さなくて済むため |
| `localStorage` のキー | 担当ディレクトリ名で始める | `file://` では保存領域を共有することがあり、ハイスコアが混ざるため |
| ほかのエージェントの利用 | 禁止 | 指定したモデル単体の結果を比べるため |
| 実装の不具合 | 直さずにレポートに書く | モデルの出力をそのまま比べるため |
| スマホ対応の扱い | 参考として記録し、要件の判定に入れない | 仕様書になく、5モデルの起動後に検証項目として加わったため |
| 検証用の自動操縦 | 全ゲームで同じ手順にし、固有の技は使わない | 条件をそろえるため。難易度の体感は測れない |
| 検証レポートへのリンク | 比較トップから GitHub の表示画面を開く | Markdown は Pages では整形されず、スマホで読みにくいため。ほかのリンクは相対パス |
| 公開の範囲 | リポジトリ直下をそのまま配信 | ビルドを持たないため。レポートや検証スクリプトも公開される |
| 設計書などの更新 | 実装するモデルは行わない | 担当ディレクトリ外への書き込みと衝突を防ぐため。統合時に更新する |

## 6. レビューの読み順

### まず読むコアファイル

1. `benchmark/REPORT.md`
2. `index.html`
3. `.github/workflows/deploy-pages.yml`

### 重点レビュー箇所

- `benchmark/REPORT.md` の「この比較の限界」と「共通要件の実装状況」: 判定と根拠が妥当か
- `.github/workflows/deploy-pages.yml`: 権限と、公開される範囲（リポジトリ全体）
- `benchmark/verify/lib.mjs`: 自動操縦と状態の読み取りが、特定の実装に有利になっていないか

### 流し見でよい箇所

- 各モデルのディレクトリ（モデルの出力そのもの。修正しない前提）
- `benchmark/results/` と `benchmark/screenshots/`
- `docs/verification-guide.html`
