"""Добавляет в data/native-words.json слова, которые написал или одобрил носитель якутского.

  python -I tools/add_native_words.py --how "откуда" слово1 слово2 ...
  python -I tools/add_native_words.py --how "откуда" --file inbox.md

Из файла берутся строки вида «- слово | откуда» (откуда необязательно).
Слова приводятся к нижнему регистру; уже записанные не трогаются.
Печатает, сколько добавлено. Ничего не выкатывает.
"""
import argparse
import datetime
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, "data", "native-words.json")
WORD = re.compile(r"^[а-яёҕҥһөүА-ЯЁҔҤҺӨҮ]+(?:-[а-яёҕҥһөүА-ЯЁҔҤҺӨҮ]+)*$")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("words", nargs="*")
    ap.add_argument("--file")
    ap.add_argument("--how", default="written by a native speaker")
    a = ap.parse_args()

    items = [(w, a.how) for w in a.words]
    if a.file:
        with open(a.file, encoding="utf-8") as f:
            for line in f:
                m = re.match(r"^\s*-\s*([^|#]+?)\s*(?:\|\s*(.+?))?\s*$", line)
                if m:
                    items.append((m.group(1), m.group(2) or a.how))

    with open(PATH, encoding="utf-8") as f:
        data = json.load(f)
    words = data.setdefault("words", {})
    today = datetime.date.today().isoformat()
    added, skipped = [], []
    for raw, how in items:
        w = raw.strip().lower()
        if not WORD.match(w):
            skipped.append(raw)
            continue
        if w in words:
            continue
        words[w] = {"date": today, "how": how.strip()}
        added.append(w)

    data["words"] = dict(sorted(words.items()))
    with open(PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"added {len(added)}: {' '.join(added)}")
    if skipped:
        print(f"skipped (not one Cyrillic word): {skipped}")
    print(f"total native words: {len(words)}")


if __name__ == "__main__":
    main()
