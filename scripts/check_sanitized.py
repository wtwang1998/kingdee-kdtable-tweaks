#!/usr/bin/env python3
"""脱敏检查：仓库内任何文本文件都不得命中敏感串。

用法：python scripts/check_sanitized.py [仓库根目录]
退出码：0 = 干净；1 = 有命中（逐条打印 文件:行号:内容）
"""
import os
import sys

# 单位/客户/项目相关，一律不得出现在开源仓库里
BLOCKLIST = [
    "erpzgcsm",
    "皮尔法伯",
    "智愈医疗",
    "中玖闪光",
    "温州明辉",
    "成都铭杰",
    "磐升瑞祥",
    "水木菁创",
    "水木医疗",
    "中关村水木",
    "王文涛",
    "统计部",
    "PERB-CTO",
    "BJZY-CTO",
    "ZJSG-REG",
    "WZMHSG-CTO",
    "JNPS-CTO",
    "SMTS-YW",
    "GDSM-GSDJ",
]

TEXT_EXT = {
    ".js", ".mjs", ".json", ".html", ".htm", ".css", ".md",
    ".txt", ".yml", ".yaml", ".py", ".sh", ".bat", ".ps1",
    ".gitignore", "",
}
SKIP_DIRS = {".git", "node_modules", "__pycache__"}
SKIP_FILES = {"check_sanitized.py"}   # 检查器自身含黑名单词，跳过


def is_text(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == "":
        return True
    return ext in TEXT_EXT


def main():
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    hits = []
    scanned = 0

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            if name in SKIP_FILES:
                continue
            path = os.path.join(dirpath, name)
            if not is_text(path):
                continue
            try:
                with open(path, encoding="utf-8", errors="ignore") as f:
                    lines = f.read().splitlines()
            except OSError:
                continue
            scanned += 1
            for lineno, line in enumerate(lines, 1):
                for word in BLOCKLIST:
                    if word in line:
                        hits.append((path, lineno, word, line.strip()[:120]))

    print(f"扫描 {scanned} 个文本文件，命中 {len(hits)} 处")
    for path, lineno, word, snippet in hits[:60]:
        rel = os.path.relpath(path, root)
        print(f"  {rel}:{lineno}  [{word}]  {snippet}")
    if len(hits) > 60:
        print(f"  … 其余 {len(hits) - 60} 处省略")

    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
