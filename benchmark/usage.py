#!/usr/bin/env python3
"""worktree のセッション記録から、モデル別のトークン使用量を集計する。

使い方: python3 benchmark/usage.py <worktree の絶対パス>

その worktree を作業ディレクトリにした全セッションを合算する。
読むのはローカルの記録だけで、会話の内容は出力しない。
"""
import collections
import json
import pathlib
import re
import sys

HOME = pathlib.Path.home()
CODEX_ROOTS = [
    HOME / ".codex",
    HOME / "Library/Application Support/orca/codex-runtime-home/home",
]
FIELDS = ["input", "cache_write", "cache_read", "output"]


def records(path):
    with path.open(encoding="utf-8") as f:
        for line in f:
            try:
                yield json.loads(line)
            except json.JSONDecodeError:
                continue  # 書き込み途中の行


def claude(worktree, totals, sessions):
    project = HOME / ".claude/projects" / re.sub(r"[^A-Za-z0-9]", "-", worktree)
    messages = {}
    for path in project.rglob("*.jsonl"):
        for r in records(path):
            m = r.get("message")
            if r.get("type") != "assistant" or not isinstance(m, dict) or not m.get("usage"):
                continue
            # 1つの応答が複数行に分かれて同じ usage を持つため、ID ごとに最後の値だけ使う
            messages[m.get("id")] = (m.get("model"), m["usage"])
            sessions.add(str(path))
    for model, u in messages.values():
        if model == "<synthetic>":
            continue
        t = totals[model]
        t["input"] += u.get("input_tokens") or 0
        t["cache_write"] += u.get("cache_creation_input_tokens") or 0
        t["cache_read"] += u.get("cache_read_input_tokens") or 0
        t["output"] += u.get("output_tokens") or 0


def codex(worktree, totals, sessions):
    seen = set()
    for root in CODEX_ROOTS:
        for path in root.glob("*sessions/**/rollout-*.jsonl"):
            if path.name in seen:
                continue
            first = next(records(path), {})
            if (first.get("payload") or {}).get("cwd") != worktree:
                continue
            seen.add(path.name)
            models, usage = [], None
            for r in records(path):
                p = r.get("payload") or {}
                if r.get("type") == "turn_context" and p.get("model") not in models:
                    models.append(p.get("model"))
                if p.get("type") == "token_count" and p.get("info"):
                    usage = p["info"]["total_token_usage"]  # セッション内の累計
            if not usage:
                continue
            sessions.add(str(path))
            t = totals[" + ".join(map(str, models)) or "不明"]
            read = usage.get("cached_input_tokens") or 0
            write = usage.get("cache_write_input_tokens") or 0
            # Codex の input_tokens はキャッシュ分を含む
            t["input"] += usage["input_tokens"] - read - write
            t["cache_write"] += write
            t["cache_read"] += read
            t["output"] += usage["output_tokens"]


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    worktree = str(pathlib.Path(sys.argv[1]).resolve())
    totals = collections.defaultdict(lambda: dict.fromkeys(FIELDS, 0))
    sessions = set()
    claude(worktree, totals, sessions)
    codex(worktree, totals, sessions)
    if not totals:
        sys.exit(f"セッション記録が見つかりません: {worktree}")
    print("| モデル ID | 入力（キャッシュ以外） | キャッシュ書き込み | キャッシュ読み取り | 出力 | 合計 |")
    print("| --- | --- | --- | --- | --- | --- |")
    for model, t in sorted(totals.items()):
        values = [t[f] for f in FIELDS]
        print("| " + " | ".join([model] + [f"{v:,}" for v in values + [sum(values)]]) + " |")
    print(f"\n集計したセッション記録: {len(sessions)} 件")
    for s in sorted(sessions):
        print(f"- {s}")


if __name__ == "__main__":
    main()
