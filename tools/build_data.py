"""Собирает данные коннектора в data/*.json.gz из локальных источников.

Запуск (из папки sakha-mcp):
  python -I tools/build_data.py --bot <bot repo> --data <data folder> --crosscheck <comparison.tsv>

Только данные, на которые у проекта есть права:
- словоформы Википедии с разбором Claude и сверкой Gemini: CC BY-SA 4.0;
- словарь букв бота (keyboard-index.json): Википедия CC BY-SA, FineWeb-2 и MADLAD-400 ODC-By, правки носителя;
- частоты слов веб-корпуса: только счётчики, без текстов;
- параллельный корпус СВФУ им. М. К. Аммосова и НИИ Олонхо: CC BY 4.0, с указанием авторства;
- названия статей Википедии sah↔ru: CC BY-SA 4.0.
"""
import argparse
import csv
import glob
import gzip
import json
import os
import re
import sys

WORD = re.compile(r"[А-Яа-яЁёҔҕҤҥӨөҮүҺһ]+(?:-[А-Яа-яЁёҔҕҤҥӨөҮүҺһ]+)*")
csv.field_size_limit(10**8)


def dump(path, obj):
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(path, "wb", compresslevel=9) as f:
        f.write(raw)
    print(f"{os.path.basename(path)}: {len(raw)/1e6:.1f} MB raw, {os.path.getsize(path)/1e6:.1f} MB gz")


def clip(s, n):
    s = re.sub(r"\s+", " ", str(s or "")).strip().replace("—", "-").replace("–", "-")
    return s if len(s) <= n else s[: n - 1] + "…"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bot", required=True)
    ap.add_argument("--data", required=True)
    ap.add_argument("--crosscheck", required=True)
    ap.add_argument("--out", default="data")
    ap.add_argument("--min-freq", type=int, default=5)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    # 1. Словарь букв: «упрощённая форма -> написание», как у бота и sakhaai.org/fix.
    with open(os.path.join(a.bot, "assets", "keyboard-index.json"), encoding="utf-8") as f:
        kb = json.load(f)
    dump(os.path.join(a.out, "keyboard-index.json.gz"), kb)

    # 2. Сверка двух моделей: agree yes/no по форме.
    agree = {}
    with open(a.crosscheck, encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            agree[row["form"]] = row["agree"] == "yes"

    # 3. Словоформы с разбором Claude.
    forms = {}
    for path in sorted(glob.glob(os.path.join(a.data, "wikipedia", "forms", "batch-*.json"))):
        with open(path, encoding="utf-8") as f:
            for e in json.load(f).get("entries", []):
                form = str(e.get("form", "")).lower()
                if not form or form in forms:
                    continue
                status = "agreed" if agree.get(form) is True else "disputed" if form in agree else "single_model"
                ex = (e.get("examples") or [""])[0]
                forms[form] = [
                    clip(e.get("lemma"), 60),
                    clip(e.get("pos"), 30),
                    clip(e.get("lemma_ru"), 120),
                    clip(e.get("form_ru"), 120),
                    clip(e.get("analysis_ru"), 240),
                    clip(e.get("morphemes"), 80),
                    int(e.get("frequency") or 0),
                    status,
                    1 if e.get("is_sakha") else 0,
                    clip(ex, 240),
                    clip(e.get("confidence"), 10),
                ]
    counts = {}
    for v in forms.values():
        counts[v[7]] = counts.get(v[7], 0) + 1
    print("wordforms:", len(forms), counts)
    dump(os.path.join(a.out, "wordforms.json.gz"), forms)

    # 4. Частоты слов (Википедия + веб-корпус), только счётчики.
    freq = {}
    for name in ("wordforms_freq.tsv", "wordforms_freq_web.tsv"):
        with open(os.path.join(a.data, "wikipedia", "processed", name), encoding="utf-8") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) != 2 or not parts[1].isdigit():
                    continue
                w, n = parts[0].lower(), int(parts[1])
                if WORD.fullmatch(w):
                    freq[w] = max(freq.get(w, 0), n)
    freq = {w: n for w, n in freq.items() if n >= a.min_freq}
    print("corpus words with freq >=", a.min_freq, ":", len(freq))
    dump(os.path.join(a.out, "corpus-freq.json.gz"), freq)

    # 5. Примеры из корпуса СВФУ и НИИ Олонхо (sah + ru), с грубым фильтром на сдвиг строк.
    import pyarrow.parquet as pq

    rows = pq.read_table(os.path.join(a.data, "corpora", "nefu-olonkho", "train.parquet")).to_pylist()
    pairs, index = [], {}
    for r in rows:
        sah, ru = clip(r.get("sah"), 400), clip(r.get("ru"), 400)
        if not (20 <= len(sah) <= 300) or not ru:
            continue
        # Часть корпуса набрана без якутских букв (о5о, киьи): такие примеры не показываем.
        if not re.search(r"[ҕҥһөүҔҤҺӨҮ]", sah) or re.search(r"[А-Яа-яЁё][56]|[56][А-Яа-яЁё]|[аэиоуыАЭИОУЫ][ьЬ][аэиоуыАЭИОУЫ]", sah):
            continue
        ratio = len(ru) / len(sah)
        if not (0.6 <= ratio <= 1.8):
            continue
        pid = len(pairs)
        pairs.append([sah, ru])
        for w in set(m.group(0).lower() for m in WORD.finditer(sah)):
            lst = index.setdefault(w, [])
            if len(lst) < 3:
                lst.append(pid)
    print("nefu pairs kept:", len(pairs), "of", len(rows), "indexed forms:", len(index))
    dump(os.path.join(a.out, "nefu-examples.json.gz"), {"pairs": pairs, "index": index})

    # 6. Названия статей Википедии sah -> ru.
    titles = {}
    with open(os.path.join(a.data, "wikipedia", "processed", "title_pairs_sah_ru.jsonl"), encoding="utf-8") as f:
        for line in f:
            r = json.loads(line)
            if r.get("sah") and r.get("ru"):
                titles.setdefault(r["sah"].lower(), r["ru"])
    print("titles:", len(titles))
    dump(os.path.join(a.out, "wiki-titles.json.gz"), titles)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
