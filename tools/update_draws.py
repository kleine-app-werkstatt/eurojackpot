#!/usr/bin/env python3
"""Lädt Eurojackpot-Ziehungen und schreibt data/draws.json.

Läuft per GitHub Action (siehe .github/workflows/update.yml). Nur Python-Standardbibliothek.
Vorhandene Ziehungen werden nie gelöscht, nur ergänzt. Jede neue Ziehung wird geprüft
(Ziehungstag, Zahlenbereiche, keine doppelten Zahlen). Schlägt alles fehl, bleibt die Datei unverändert.

Aufruf:  python3 tools/update_draws.py            -> nur aktuelles (und ggf. letztes) Jahr
         python3 tools/update_draws.py --all      -> komplettes Archiv seit 2012
         python3 tools/update_draws.py --file X   -> HTML/JSON aus Datei parsen (Test)
"""
import datetime as dt
import html
import json
import os
import re
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "draws.json")
FIRST = dt.date(2012, 3, 23)
TUESDAY_START = dt.date(2022, 3, 25)   # Dienstagsziehung ab 29.03.2022, Eurozahlen 1-12 ab 25.03.2022
EURO10_START = dt.date(2014, 10, 10)   # Eurozahlen 1-10 ab 10.10.2014 (vorher 1-8)

UA = "Mozilla/5.0 (compatible; eurojackpot-archive-bot; private use)"

# Quellen pro Jahr. Reihenfolge = Priorität. Format wird generisch erkannt (HTML oder JSON).
SOURCES = [
    "https://www.lotto.de/api/stats/entities.eurojackpot/draws/{y}",
    "https://www.euro-jackpot.net/de/gewinnzahlen-archiv-{y}",
    "https://www.euro-jackpot.net/gewinnzahlen-archiv-{y}",
]
LATEST = [
    "https://www.lotto.de/api/stats/entities.eurojackpot/last",
    "https://www.euro-jackpot.net/de/gewinnzahlen",
]

MONTHS = {
    "januar": 1, "jan": 1, "january": 1, "februar": 2, "feb": 2, "february": 2, "märz": 3, "maerz": 3,
    "mär": 3, "mar": 3, "march": 3, "april": 4, "apr": 4, "mai": 5, "may": 5, "juni": 6, "jun": 6,
    "june": 6, "juli": 7, "jul": 7, "july": 7, "august": 8, "aug": 8, "september": 9, "sep": 9,
    "sept": 9, "oktober": 10, "okt": 10, "oct": 10, "october": 10, "november": 11, "nov": 11,
    "dezember": 12, "dez": 12, "dec": 12, "december": 12,
}


# ---------------------------------------------------------------- Prüfung

def euro_max(d):
    if d >= TUESDAY_START:
        return 12
    if d >= EURO10_START:
        return 10
    return 8


def valid(d, n, e):
    if d < FIRST or d > dt.date.today():
        return False
    wd = d.weekday()  # Mo=0
    if wd != 4 and not (wd == 1 and d >= TUESDAY_START):
        return False
    if len(n) != 5 or len(set(n)) != 5 or not all(1 <= x <= 50 for x in n):
        return False
    m = euro_max(d)
    if len(e) != 2 or len(set(e)) != 2 or not all(1 <= x <= m for x in e):
        return False
    return True


# ---------------------------------------------------------------- Parser

def parse_date(s):
    s = s.strip().lower()
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        return dt.date(int(m[1]), int(m[2]), int(m[3]))
    m = re.match(r"^(\d{1,2})\.(\d{1,2})\.(\d{4})$", s)
    if m:
        return dt.date(int(m[3]), int(m[2]), int(m[1]))
    m = re.match(r"^(\d{1,2})\.?\s*([a-zäöü]+)\.?\s*(\d{4})$", s)
    if m and m[2] in MONTHS:
        return dt.date(int(m[3]), MONTHS[m[2]], int(m[1]))
    return None


DATE_RE = re.compile(
    r"(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4}|\d{1,2}\.?\s*(?:"
    + "|".join(sorted(MONTHS, key=len, reverse=True))
    + r")\.?\s+\d{4})",
    re.I,
)


def parse_html(text):
    """Text ohne Tags: nach jedem Datum die nächsten 7 Zahlen nehmen (5 Gewinnzahlen + 2 Eurozahlen)."""
    text = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"\s+", " ", text)
    found = {}
    for m in DATE_RE.finditer(text):
        try:
            d = parse_date(m.group(1))
        except ValueError:
            d = None
        if not d:
            continue
        rest = text[m.end(): m.end() + 200]
        # Stoppen, sobald das nächste Datum kommt
        nxt = DATE_RE.search(rest)
        if nxt:
            rest = rest[: nxt.start()]
        nums = [int(x) for x in re.findall(r"(?<![\d.,])(\d{1,2})(?![\d.,])", rest)]
        if len(nums) < 7:
            continue
        n, e = nums[:5], nums[5:7]
        if valid(d, n, e):
            found[d.isoformat()] = (sorted(n), sorted(e))
    return found


def _num_list(v):
    if isinstance(v, list) and v and all(isinstance(x, (int, str)) and str(x).isdigit() for x in v):
        return [int(x) for x in v]
    if isinstance(v, list) and v and all(isinstance(x, dict) for x in v):
        out = []
        for x in v:
            for k in ("number", "value", "n", "zahl"):
                if k in x and str(x[k]).isdigit():
                    out.append(int(x[k]))
                    break
        return out if len(out) == len(v) else None
    return None


def _json_date(obj):
    for k, v in obj.items():
        kl = k.lower()
        if "date" not in kl and "datum" not in kl:
            continue
        if isinstance(v, (int, float)) and v > 1e9:
            ts = v / 1000 if v > 1e11 else v
            return dt.datetime.fromtimestamp(ts, dt.timezone(dt.timedelta(hours=1))).date()
        if isinstance(v, str):
            try:
                d = parse_date(v)
            except ValueError:
                d = None
            if d:
                return d
    return None


def parse_json(data):
    """Sucht rekursiv nach Objekten mit Datum + 5 Gewinnzahlen + 2 Eurozahlen (Feldnamen egal)."""
    found = {}

    def walk(o):
        if isinstance(o, dict):
            d = _json_date(o)
            if d:
                lists = []
                stack = [o]
                while stack:  # Zahlenlisten auch in Unterobjekten suchen (eine Ebene tief genügt meist)
                    cur = stack.pop()
                    for k, v in cur.items():
                        lst = _num_list(v)
                        if lst:
                            lists.append((k.lower(), lst))
                        elif isinstance(v, dict) and cur is o:
                            stack.append(v)
                five = [l for k, l in lists if len(l) == 5]
                two = [l for k, l in lists if len(l) == 2 and ("euro" in k or "extra" in k or "additional" in k)]
                two = two or [l for k, l in lists if len(l) == 2]
                seven = [l for k, l in lists if len(l) == 7]
                n = e = None
                if five and two:
                    n, e = five[0], two[0]
                elif seven:
                    n, e = seven[0][:5], seven[0][5:]
                if n and valid(d, n, e):
                    found[d.isoformat()] = (sorted(n), sorted(e))
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(data)
    return found


def parse_any(text):
    t = text.lstrip()
    if t[:1] in "[{":
        try:
            return parse_json(json.loads(t))
        except ValueError:
            pass
    return parse_html(text)


# ---------------------------------------------------------------- Abruf

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json,text/html,*/*"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
        cs = r.headers.get_content_charset() or "utf-8"
    return raw.decode(cs, errors="replace")


def try_sources(urls):
    for url in urls:
        try:
            got = parse_any(fetch(url))
            print(f"  {url}: {len(got)} Ziehungen")
            if got:
                return got
        except Exception as ex:  # noqa: BLE001
            print(f"  {url}: Fehler {ex}")
        time.sleep(1)
    return {}


# ---------------------------------------------------------------- Hauptprogramm

def load():
    if not os.path.exists(OUT):
        return {}
    with open(OUT, encoding="utf-8") as f:
        data = json.load(f)
    return {x["d"]: (x["n"], x["e"]) for x in data.get("draws", [])}


def save(draws):
    items = [{"d": d, "n": n, "e": e} for d, (n, e) in sorted(draws.items())]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    out = {"updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "count": len(items), "draws": items}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")


def main(argv):
    if "--file" in argv:
        with open(argv[argv.index("--file") + 1], encoding="utf-8") as f:
            got = parse_any(f.read())
        for d, (n, e) in sorted(got.items()):
            print(d, n, e)
        print(len(got), "Ziehungen")
        return 0

    draws = load()
    before = dict(draws)
    today = dt.date.today()
    years = range(2012, today.year + 1) if ("--all" in argv or not draws) else sorted({today.year, (today - dt.timedelta(days=10)).year})
    for y in years:
        print(f"Jahr {y}:")
        got = try_sources([u.format(y=y) for u in SOURCES])
        conflicts = [d for d in got if d in draws and draws[d] != got[d]]
        if conflicts:
            print(f"  Abweichung zu gespeicherten Daten bei {conflicts} – gespeicherte Werte bleiben.")
        for d, v in got.items():
            draws.setdefault(d, v)
    print("Letzte Ziehung:")
    for d, v in try_sources(LATEST).items():
        draws.setdefault(d, v)

    new = sorted(set(draws) - set(before))
    print(f"Neu: {len(new)} {new[-5:]}  gesamt: {len(draws)}")
    if not draws:
        print("Keine Daten gefunden – Abbruch.")
        return 1
    if new or not os.path.exists(OUT):
        save(draws)
    # Warnung, wenn die neueste Ziehung zu alt ist (Quelle defekt?)
    last = dt.date.fromisoformat(max(draws))
    if (today - last).days > 8:
        print(f"WARNUNG: letzte Ziehung {last} ist älter als 8 Tage.")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
