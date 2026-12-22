# 実行・計測の手順

統合担当（コーディネーター）向けの手順です。実装するモデルへの指示は `SPEC.md` にあります。

## 比較対象と起動の指定

| モデル | ディレクトリ | `--agent` | `--model` |
| --- | --- | --- | --- |
| Claude Opus 5.6 | `opus-5-6` | `claude` | `claude-opus-5-6` |
| Claude Sonnet 5.6 | `sonnet-5-6` | `claude` | `claude-sonnet-5-6` |
| Claude Opus 5.5 | `opus-5-5` | `claude` | `claude-opus-5-5` |
| Claude Sonnet 5.5 | `sonnet-5-5` | `claude` | `claude-sonnet-5-5` |
| GPT-6.3 Astra | `gpt-6-3-astra` | `codex` | `gpt-6.3-astra` |

モデル ID は、2026-12-22 にこのマシンの `orca agent models --agent claude --json` と `orca agent models --agent codex --json` で5つとも確認しました。

## 条件をそろえる

- **開始コミット**: 5モデルとも同じコミットから始める。最初の起動から最後の起動まで、統合ブランチ `ryokn/model-benchmark-202612` にコミットを足さない。
- **effort**: 既定値がモデルごとに違う（確認時点で GPT-6.3 Astra は `low`、Claude Opus 5.6 は `medium`）ため、必ず `--effort` を付ける。5モデル共通で `high` を使う。同じ名前でも、提供元が違えば推論量が同じとは限らない。
- **指示文**: 下のひな形を使い、モデルごとに変えるのは担当ディレクトリ・モデル名・モデル ID だけにする。
- **途中の介入**: 実装のヒントや品質への指摘は送らない。質問には仕様の範囲で答え、送った内容を `runs.md` の特記事項に書く。
- **やり直し**: 出来が悪いことを理由にやり直さない。起動失敗や障害でやり直した場合は、特記事項に書く。

## 1. 起動

統合ブランチの worktree で、モデルごとに変数を変えて実行します。1モデルにつき1つの worktree とブランチができます。

```sh
DIR=opus-5-6
NAME='Claude Opus 5.6'
AGENT=claude
MODEL=claude-opus-5-6

orca orchestration worker-start \
  --worktree new-child --name "bench-$DIR" \
  --base-branch ryokn/model-benchmark-202612 --setup skip \
  --agent "$AGENT" --model "$MODEL" --effort high \
  --task-title "$NAME の実装" --spec-file - --json <<EOF
リポジトリ直下の SPEC.md を最初に最後まで読み、その内容に従ってゲームを実装してください。

- 担当ディレクトリ: $DIR
- モデル名: $NAME
- モデル ID: $MODEL

SPEC.md の「作業のルール」「提出物」「進め方と計測」もすべて守ってください。
EOF
```

返ってきた Dispatch ID を控えます。起動後、指定どおりのモデルと effort で動いているか確認します。

```sh
orca orchestration worker-show --dispatch <dispatch_id> --json
```

`settings.runtime` の `model` と `effort` を見ます。

## 2. 計測の記録

並行作業で衝突しないよう、書く人と場所を分けています。

| 記録先 | 書く人 | 書く時期 |
| --- | --- | --- |
| `<担当ディレクトリ>/RUN.md` | 実装したモデル | 実装中。自分の worktree のブランチで書く |
| `benchmark/runs.md` | 統合担当だけ | 統合後。統合ブランチで書く |

`runs.md` に書く値の取り方:

| 項目 | 取り方 |
| --- | --- |
| 開始・終了・所要時間 | `orca orchestration worker-show --dispatch <dispatch_id> --full --json` の `dispatchedAt` と `completedAt`（UTC）。差を所要時間とする |
| 自己申告の所要時間 | `RUN.md` の開始時刻と終了時刻の差 |
| トークン使用量 | `python3 benchmark/usage.py <worktree の絶対パス>`。モデルの worktree を削除する前に実行する |
| 結果 | 完了／一部未達／失敗 |

比較には Orca 側の所要時間を使い、自己申告は参考にします。並行実行では、互いの負荷や利用上限が所要時間に影響することがあります。

`usage.py` は、その worktree を作業ディレクトリにしたセッションをすべて合算します。モデルの worktree でほかのエージェントを動かさないでください。合計にはキャッシュ読み取りも含むため、モデル間では内訳も比べます。記録上のモデル ID が指定と違う場合は、特記事項に書きます。

## 3. 統合

5モデルすべてが終わってから、統合ブランチで1つずつ取り込みます。先に、担当ディレクトリの外に変更がないことを確認します。

```sh
DIR=opus-5-6
BRANCH=<モデルのブランチ名>

# 何も表示されなければよい
git diff --name-only "ryokn/model-benchmark-202612...$BRANCH" -- . ":(exclude)$DIR"

git merge --no-ff "$BRANCH"
```

外に変更があった場合は、担当ディレクトリの分だけを取り込み、違反として特記事項に書きます。

```sh
git checkout "$BRANCH" -- "$DIR"
```

実装の不具合は統合時に直しません。そのまま検証で記録します。比較トップは各ディレクトリの `index.html` を開くため、統合するだけで遊べるようになります。

## 4. 検証

結果は [REPORT.md](REPORT.md) にまとめます。スクリプトは Chrome と Node.js 22 以降があれば動き、`results/` と `screenshots/` の同名ファイルを上書きします。Chrome の場所が違う場合は環境変数 `CHROME` で指定します。

| コマンド | 調べること | 目安 |
| --- | --- | --- |
| `node benchmark/verify/top.mjs` | 比較トップの表示、スマホ幅、5つのリンク | 45秒 |
| `node benchmark/verify/features.mjs <dir>` | カメラ、音、ポーズ、リサイズ、fps | 1分 |
| `node benchmark/verify/mute.mjs <dir>` | ミュート中に音声処理が止まるか | 10秒 |
| `node benchmark/verify/mobile.mjs <dir>` | スマホ相当の表示とタッチ操作 | 1〜2分 |
| `node benchmark/verify/play.mjs <dir> bot` | 自動操縦でボス撃破まで | 1分半〜3分 |
| `node benchmark/verify/play.mjs <dir> idle` | ゲームオーバー、保存、リトライ | 1〜2分 |
| `node benchmark/verify/webkit.mjs` | WebKit とサブパス配信（Playwright が必要） | 2分 |

`features.mjs` は fps を測るため、ほかの検証と同時に動かさないでください。

`mute.mjs` は、`features.mjs` でミュート中の振幅が0にならなかった GPT-6.3 Astra だけに使いました。音声処理ごと停止する方式で、停止前の波形が残っていただけでした。

WebKit の検証では、Playwright をリポジトリの外に入れて場所を渡します。

```sh
PLAYWRIGHT=file:///<導入先>/node_modules/playwright/index.mjs node benchmark/verify/webkit.mjs
```

## 5. 公開

main に push すると `.github/workflows/deploy-pages.yml` が GitHub Pages に配信します。配信が終わったら、公開 URL でも比較トップを検証します。

```sh
node benchmark/verify/top.mjs https://ryokn.github.io/model-benchmark-202612/
```

ページ内のリンクと画像は必ず相対パスで書きます。`/` で始めると、サブパス配信で切れます。
