#!/usr/bin/env python3
"""Builds data/sample.csv from the travel-time table of the 6th Inter-Regional
Travel Survey (2015), Ministry of Land, Infrastructure, Transport and Tourism.

    python3 scripts/build-sample.py

Input:  data/source/2015DW_050SL_TM.xlsx (as downloaded; see data/provenance/README.md)
Output: data/sample.csv

Standard library only. The output depends on the input alone.
"""
import csv
import hashlib
import html
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data/source/2015DW_050SL_TM.xlsx"
SHA256 = "8a42dddc48b02c732e030cb9763d8f900c9a57de129ee61ad9fcae3b73f2c640"
OUTPUT = ROOT / "data/sample.csv"

# Hokkaido has four zones in the survey. The one with the prefectural capital stands for it.
HOKKAIDO_ZONES = {"道北", "道東", "道央", "道南"}
HOKKAIDO = "道央"
MODES = ["鉄道", "航空", "乗用車等"]
HEADER = ["起点", "行き先", "鉄道か航空の速い方（分）", "鉄道（分）", "航空（分）", "乗用車等（分）"]


def column_index(ref):
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def read_sheets(path):
    """{sheet name: {row number: {column index: str | float}}}"""
    z = zipfile.ZipFile(path)
    strings = []
    for si in re.findall(r"<si>(.*?)</si>", z.read("xl/sharedStrings.xml").decode("utf-8"), flags=re.S):
        si = re.sub(r"<rPh.*?</rPh>", "", si, flags=re.S)  # phonetic readings are not part of the text
        strings.append(html.unescape("".join(re.findall(r"<t[^>]*>([^<]*)</t>", si))).strip())
    targets = {}
    for m in re.finditer(r"<Relationship ([^>]*)/>", z.read("xl/_rels/workbook.xml.rels").decode("utf-8")):
        a = dict(re.findall(r'(\w+)="([^"]*)"', m.group(1)))
        targets[a["Id"]] = a["Target"]
    sheets = {}
    for m in re.finditer(r"<sheet ([^>]*)/>", z.read("xl/workbook.xml").decode("utf-8")):
        a = dict(re.findall(r'([\w:]+)="([^"]*)"', m.group(1)))
        xml = z.read("xl/" + targets[a["r:id"]]).decode("utf-8")
        rows = {}
        for rm in re.finditer(r'<row [^>]*r="(\d+)"[^>]*>(.*?)</row>', xml, flags=re.S):
            cells = {}
            for cm in re.finditer(r"<c ([^>]*?)(?:/>|>(.*?)</c>)", rm.group(2), flags=re.S):
                at = dict(re.findall(r'(\w+)="([^"]*)"', cm.group(1)))
                v = re.search(r"<v>([^<]*)</v>", cm.group(2) or "")
                if v:
                    cells[column_index(at["r"])] = strings[int(v.group(1))] if at.get("t") == "s" else float(v.group(1))
            rows[int(rm.group(1))] = cells
        sheets[html.unescape(a["name"])] = rows
    return sheets


def read_mode(rows):
    """({(origin zone, destination zone): minutes or None}, zones in sheet order)"""
    top = min(r for r, cells in rows.items() if "道北" in cells.values() and "沖縄" in cells.values())
    zones = {c: v for c, v in rows[top].items() if isinstance(v, str) and v != "出発地"}
    name_column = min(zones) - 1  # the origin's name is left of the first destination
    table = {}
    for r in sorted(rows):
        origin = rows[r].get(name_column)
        if r <= top or origin not in zones.values() or (origin, origin) in table:
            continue
        for c, destination in zones.items():
            v = rows[r].get(c)
            # "-" marks a pair outside the survey. 0 appears for the same pairs in the car sheet.
            table[(origin, destination)] = v if isinstance(v, float) and v > 0 else None
    return table, [zones[c] for c in sorted(zones)]


def main():
    digest = hashlib.sha256(SOURCE.read_bytes()).hexdigest()
    if digest != SHA256:
        raise SystemExit(f"{SOURCE.name}: SHA-256 is {digest}, expected {SHA256}")
    sheets = read_sheets(SOURCE)
    tables, order = {}, None
    for mode in MODES:
        tables[mode], zones = read_mode(sheets[mode])
        order = order or zones
        assert zones == order, mode
    zones = [z for z in order if z not in HOKKAIDO_ZONES or z == HOKKAIDO]
    assert len(zones) == 47, len(zones)
    name = lambda z: "北海道" if z == HOKKAIDO else z
    text = lambda v: "" if v is None else str(round(v))
    out = [HEADER]
    for a in zones:
        for b in zones:
            if a == b:
                continue
            rail, air, car = (tables[m][(a, b)] for m in MODES)
            if rail is None and air is None and car is None:
                continue
            fastest = min((v for v in (rail, air) if v is not None), default=None)
            out.append([name(a), name(b), text(fastest), text(rail), text(air), text(car)])
    with open(OUTPUT, "w", encoding="utf-8", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows(out)
    print(f"{OUTPUT.relative_to(ROOT)}: {len(out) - 1} rows, {len(zones)} prefectures")


if __name__ == "__main__":
    main()
