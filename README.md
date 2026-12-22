# model-benchmark-202612

5つのモデルに同じ要件の「3D 軌道防衛シミュレーション＆ミニゲーム」を作らせ、空間認識・物理シミュレーション・フロントエンド品質・自己検証などの違いを比べるリポジトリです。

## 遊ぶ

- **ブラウザやスマホで**: <https://ryokn.github.io/model-benchmark-202612/>（main に取り込むと自動で配信されます）
- **手元で**: 直下の `index.html` をブラウザで開きます。サーバーやビルドは不要です。

スマホでは、Claude Opus 5.5 と Claude Sonnet 5.5 はカメラを動かせません（射撃はできます）。

## 結果

5つとも起動し、自動操縦でボスの撃破まで進めました。詳しい比較は [検証レポート](benchmark/REPORT.md) にあります。

| モデル | 所要時間 | 出力トークン | 本体の行数 | 共通要件（25項目） | スマホでのカメラ操作 |
| --- | --- | --- | --- | --- | --- |
| [Claude Opus 5.6](opus-5-6/README.md) | 24分44秒 | 148,893 | 2,928 | すべて実装済み | できる |
| [Claude Sonnet 5.6](sonnet-5-6/README.md) | 12分37秒 | 94,239 | 2,751 | すべて実装済み | できる |
| [Claude Opus 5.5](opus-5-5/README.md) | 21分56秒 | 108,712 | 2,136 | すべて実装済み | できない |
| [Claude Sonnet 5.5](sonnet-5-5/README.md) | 18分13秒 | 128,713 | 2,908 | 24項目が実装済み、1項目が一部 | できない |
| [GPT-6.3 Astra](gpt-6-3-astra/README.md) | 10分56秒 | 25,119 | 943 | すべて実装済み | できる |

各モデル1回だけの試行です。検証したモデルは比較対象と同じ Claude Opus 5.6 です。スマホ対応は仕様書に含めていなかったため、参考としてご覧ください。

## 比較するモデル

| モデル | モデル ID | エージェント | ディレクトリ |
| --- | --- | --- | --- |
| Claude Opus 5.6 | `claude-opus-5-6` | Claude Code | `opus-5-6/` |
| Claude Sonnet 5.6 | `claude-sonnet-5-6` | Claude Code | `sonnet-5-6/` |
| Claude Opus 5.5 | `claude-opus-5-5` | Claude Code | `opus-5-5/` |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | Claude Code | `sonnet-5-5/` |
| GPT-6.3 Astra | `gpt-6.3-astra` | Codex | `gpt-6-3-astra/` |

## ディレクトリ構成

```text
.
├── SPEC.md                 全モデルに渡す共通仕様
├── index.html              比較トップ（5つの実装への入口）
├── opus-5-6/ ほか4つ       各モデルの実装。index.html / README.md / RUN.md
├── benchmark/
│   ├── README.md           モデルの起動・計測・統合・検証の手順
│   ├── REPORT.md           検証レポート（比較表、要件ごとの判定、総評）
│   ├── runs.md             5モデルの計測値の一覧
│   ├── usage.py            セッション記録からトークン使用量を集計するスクリプト
│   ├── verify/             検証スクリプト
│   ├── results/            検証の生データ（JSON）
│   └── screenshots/        検証時のスクリーンショット
├── .github/workflows/      GitHub Pages への配信
└── docs/
    ├── architecture.md     設計書
    └── verification-guide.html  使い方・動作確認ガイド
```
