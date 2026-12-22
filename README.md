# model-benchmark-202612

5つのモデルに同じ要件の「3D 軌道防衛シミュレーション＆ミニゲーム」を作らせ、空間認識・物理シミュレーション・フロントエンド品質・自己検証などの違いを比べるリポジトリです。

直下の `index.html` をブラウザで開くと、5つの実装を選んで遊べます。サーバーやビルドは不要です。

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
│   ├── README.md           モデルの起動・計測・統合の手順
│   ├── runs.md             5モデルの計測値の一覧
│   └── usage.py            セッション記録からトークン使用量を集計するスクリプト
└── docs/
    ├── architecture.md     設計書
    └── verification-guide.html  使い方・動作確認ガイド
```

各モデルのディレクトリには、実装が入るまで「準備中」ページを置いています。
