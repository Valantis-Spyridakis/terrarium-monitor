from flask import Flask, render_template, request, Response, abort, jsonify, url_for
from collections import OrderedDict
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path
from statistics import median
import csv
import gzip
import io
import json
import logging
import math
import os
import sqlite3
import threading
import time

import config

app = Flask(__name__)
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("TERRARIUM_DB", os.path.join(BASE_DIR, "database", "terrarium.db"))

FMT = "%Y-%m-%d %H:%M:%S"
MAX_POINTS = 500          # μέγιστα σημεία ανά γράφημα (πάνω από αυτά γίνεται μέσος όρος ανά διάστημα)
DEFAULT_INTERVAL = 900    # δευτερόλεπτα ανάμεσα σε μετρήσεις, αν δεν υπάρχουν αρκετά δεδομένα

# κλειδί -> (πίνακας, στήλες που εμφανίζονται στα γραφήματα)
SENSORS = {
    "scd30": ("scd30_readings", ["co2", "temperature", "humidity"]),
    "tsl":   ("tsl2591_readings", ["lux"]),
    "soil":  ("soil_moisture_readings", ["percentage"]),
}


# ---------- Βάση ----------

def connect():
    # Μόνο για ανάγνωση: το site δεν γράφει ποτέ στη βάση
    return sqlite3.connect(Path(DB_PATH).absolute().as_uri() + "?mode=ro", uri=True, timeout=10)


def query(sql, params=()):
    try:
        with closing(connect()) as conn:
            conn.row_factory = sqlite3.Row
            return [dict(r) for r in conn.execute(sql, params).fetchall()]
    except sqlite3.OperationalError:
        return []   # π.χ. ο πίνακας δεν υπάρχει ακόμη


def one(sql, params=()):
    rows = query(sql, params)
    return rows[0] if rows else {}


# ---------- Cache ----------
# Οι μετρήσεις αλλάζουν κάθε 15 λεπτά, οπότε κάθε απάντηση υπολογίζεται μία φορά και
# δίνεται έτοιμη (και συμπιεσμένη) σε όλους τους επισκέπτες, μέχρι να μπει νέα μέτρηση.

CACHE_ITEMS = 24
_cache = OrderedDict()
_cache_lock = threading.Lock()


def db_version():
    return tuple(one(f"SELECT MAX(id) AS v FROM {table}").get("v") for table, _ in SENSORS.values())


def cached_json(key, ttl, build):
    """Απάντηση JSON από την cache, ή από το build() αν υπάρχει νέα μέτρηση ή πέρασαν ttl δευτερόλεπτα."""
    version = db_version()
    with _cache_lock:   # ένας υπολογισμός τη φορά, οι υπόλοιποι περιμένουν το έτοιμο
        hit = _cache.get(key)
        if hit and hit[0] == version and time.monotonic() - hit[1] < ttl:
            _cache.move_to_end(key)
            body = hit[2]
        else:
            body = gzip.compress(json.dumps(build(), separators=(",", ":")).encode(), 5)
            _cache[key] = (version, time.monotonic(), body)
            _cache.move_to_end(key)
            while len(_cache) > CACHE_ITEMS:
                _cache.popitem(last=False)

    headers = {"Cache-Control": "no-cache", "Vary": "Accept-Encoding"}
    if "gzip" in request.headers.get("Accept-Encoding", ""):
        headers["Content-Encoding"] = "gzip"
    else:
        body = gzip.decompress(body)
    return Response(body, mimetype="application/json", headers=headers)


# ---------- Διάστημα ----------

def get_range():
    """Επιστρέφει (start, end) από ?from=&to= (τοπική ώρα) ή ?hours=N (0 = όλα)."""
    f, t = request.args.get("from"), request.args.get("to")
    if f and t:
        try:
            start, end = datetime.strptime(f, FMT), datetime.strptime(t, FMT)
        except ValueError:
            abort(400)
    else:
        try:
            hours = float(request.args.get("hours", 24))
            end = datetime.now()
            start = end - timedelta(hours=hours) if hours > 0 else None
        except (ValueError, OverflowError):
            abort(400)
        if start is None:
            firsts = []
            for table, _ in SENSORS.values():
                first = one(f"SELECT MIN(timestamp) AS m FROM {table}").get("m")
                if first:
                    firsts.append(first)
            start = datetime.strptime(min(firsts), FMT) if firsts else end - timedelta(hours=24)
    if end <= start:
        end = start + timedelta(minutes=1)
    return start, end


def range_key():
    return tuple(request.args.get(k) for k in ("from", "to", "hours"))


def reading_interval():
    """Κάθε πόσα δευτερόλεπτα γίνεται μέτρηση, από τις τελευταίες εγγραφές."""
    best = []
    for table, _ in SENSORS.values():
        rows = query(f"SELECT timestamp FROM {table} ORDER BY timestamp DESC LIMIT 12")
        if len(rows) > len(best):
            best = rows
    times = [datetime.strptime(r["timestamp"], FMT) for r in best]
    gaps = [(a - b).total_seconds() for a, b in zip(times, times[1:])]
    return max(60, round(median(gaps))) if gaps else DEFAULT_INTERVAL


# ---------- Σελίδα ----------

def asset(filename):
    """Διεύθυνση στατικού αρχείου που αλλάζει όταν αλλάζει το αρχείο, ώστε ο browser να το κρατάει για πάντα."""
    mtime = int(os.path.getmtime(os.path.join(app.static_folder, filename)))
    return url_for("static", filename=filename, v=mtime)


@app.after_request
def cache_static(resp):
    if request.endpoint == "static" and request.args.get("v") and resp.status_code in (200, 304):
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return resp


@app.route("/")
def index():
    return render_template("index.html", asset=asset, config={
        "limits": config.LIMITS,
        "lightOnLux": config.LIGHT_ON_LUX,
        "plants": config.PLANTS,
    })


# ---------- API ----------

@app.route("/api/latest")
def latest():
    """Μικρή απάντηση με ό,τι χρειάζεται η αρχική. Η σελίδα τη ζητάει κάθε λεπτό."""
    def build():
        out = {"interval": reading_interval(), "latest": {}, "hour_ago": {}, "light_hours": None}
        for key, (table, _) in SENSORS.items():
            last = one(f"SELECT * FROM {table} ORDER BY timestamp DESC LIMIT 1")
            out["latest"][key] = last
            if last:
                # Η μέτρηση πριν από περίπου μία ώρα, για τα βελάκια της τάσης
                out["hour_ago"][key] = one(
                    f"""SELECT * FROM {table}
                        WHERE timestamp BETWEEN datetime(?, '-3 hours') AND datetime(?, '-55 minutes')
                        ORDER BY timestamp DESC LIMIT 1""",
                    (last["timestamp"], last["timestamp"]),
                )
        out["light_hours"] = light_hours()
        return out

    resp = cached_json(("latest",), 300, build)
    resp.headers["X-Server-Time"] = datetime.now().strftime(FMT)   # εκτός cache: η ώρα του Pi τώρα
    return resp


def light_hours():
    """Πόσες ώρες είχε φως το τελευταίο 24ωρο (None αν δεν υπάρχουν δεδομένα για όλο το 24ωρο)."""
    now = datetime.now()
    row = one(
        """SELECT MIN(timestamp) AS first, MAX(timestamp) AS last, AVG(lux >= ?) AS part
           FROM tsl2591_readings WHERE timestamp >= ?""",
        (config.LIGHT_ON_LUX, (now - timedelta(hours=24)).strftime(FMT)),
    )
    if not row.get("first") or row["part"] is None:
        return None
    covered = datetime.strptime(row["last"], FMT) - datetime.strptime(row["first"], FMT)
    return round(row["part"] * 24, 1) if covered >= timedelta(hours=20) else None


@app.route("/api/history")
def history():
    def build():
        start, end = get_range()
        s, e = start.strftime(FMT), end.strftime(FMT)
        bucket = max(1, math.ceil((end - start).total_seconds() / MAX_POINTS))

        data, stats, last_rows = {}, {}, {}
        for key, (table, cols) in SENSORS.items():
            avg_cols = ", ".join(f"ROUND(AVG({c}), 2) AS {c}" for c in cols)
            data[key] = query(
                f"""SELECT MIN(timestamp) AS timestamp, {avg_cols}
                    FROM {table}
                    WHERE timestamp BETWEEN ? AND ?
                    GROUP BY CAST(strftime('%s', timestamp) AS INTEGER) / ?
                    ORDER BY 1""",
                (s, e, bucket),
            )

            stat_cols = ", ".join(
                f"MIN({c}) AS {c}_min, ROUND(AVG({c}), 2) AS {c}_avg, MAX({c}) AS {c}_max" for c in cols
            )
            row = one(f"SELECT COUNT(*) AS n, {stat_cols} FROM {table} WHERE timestamp BETWEEN ? AND ?", (s, e))
            stats[key] = {
                c: {"min": row.get(f"{c}_min"), "avg": row.get(f"{c}_avg"), "max": row.get(f"{c}_max")} for c in cols
            }
            last_rows[key] = one(f"SELECT * FROM {table} ORDER BY timestamp DESC LIMIT 1")

        return {"range": {"from": s, "to": e, "bucket": bucket}, "data": data, "stats": stats, "latest": last_rows}

    get_range()   # λάθος παράμετροι: απάντηση 400 πριν μπει κάτι στην cache
    return cached_json(("history", *range_key()), 60, build)


@app.route("/api/hourly")
def hourly():
    """Μέσος όρος ανά ώρα για τις τελευταίες N ημέρες (για τον χάρτη ημέρας-ώρας)."""
    try:
        days = min(60, max(1, int(request.args.get("days", 14))))
    except ValueError:
        abort(400)

    def build():
        today = datetime.now().date()
        first = today - timedelta(days=days - 1)
        out = {"days": [(first + timedelta(days=i)).isoformat() for i in range(days)], "data": {}}
        for table, cols in SENSORS.values():
            avg_cols = ", ".join(f"ROUND(AVG({c}), 2) AS {c}" for c in cols)
            rows = query(
                f"""SELECT substr(timestamp, 1, 13) AS hour, {avg_cols}
                    FROM {table} WHERE timestamp >= ? GROUP BY 1 ORDER BY 1""",
                (first.isoformat(),),
            )
            for c in cols:
                out["data"][c] = [[r["hour"], r[c]] for r in rows]
        return out

    return cached_json(("hourly", days), 600, build)


# ---------- Σύνοψη: ρεκόρ, παράσημα, ποτίσματα ----------

def daily_rows():
    """Μία γραμμή ανά ημέρα και αισθητήρα. Ένα πέρασμα ανά πίνακα."""
    scd = query(
        """SELECT substr(timestamp, 1, 10) AS day, COUNT(*) AS n,
                  MIN(CASE WHEN co2 > 0 THEN co2 END) AS co2_min, MAX(co2) AS co2_max,
                  MIN(temperature) AS temperature_min, MAX(temperature) AS temperature_max,
                  MIN(humidity) AS humidity_min, MAX(humidity) AS humidity_max, AVG(humidity) AS humidity_avg
           FROM scd30_readings GROUP BY 1 ORDER BY 1""")
    tsl = query(
        """SELECT substr(timestamp, 1, 10) AS day, COUNT(*) AS n,
                  MIN(lux) AS lux_min, MAX(lux) AS lux_max, AVG(lux >= ?) * 24 AS light_hours
           FROM tsl2591_readings GROUP BY 1 ORDER BY 1""", (config.LIGHT_ON_LUX,))
    # raw >= 1000: ο αισθητήρας εδάφους είναι αποσυνδεδεμένος, όχι στεγνός
    soil = query(
        """SELECT substr(timestamp, 1, 10) AS day, COUNT(*) AS n,
                  MIN(percentage) AS percentage_min, MAX(percentage) AS percentage_max
           FROM soil_moisture_readings WHERE raw < 1000 GROUP BY 1 ORDER BY 1""")
    return {"scd30": scd, "tsl": tsl, "soil": soil}


def record(rows, table, col, side):
    """Το ρεκόρ (min ή max) μιας στήλης και πότε έγινε."""
    rows = [r for r in rows if r[f"{col}_{side}"] is not None]
    if not rows:
        return None
    best = (min if side == "min" else max)(rows, key=lambda r: r[f"{col}_{side}"])
    value = best[f"{col}_{side}"]
    when = one(
        f"SELECT timestamp FROM {table} WHERE timestamp BETWEEN ? AND ? AND {col} = ? ORDER BY timestamp LIMIT 1",
        (best["day"], best["day"] + " 23:59:59", value),
    )
    return {"value": value, "timestamp": when.get("timestamp", best["day"] + " 00:00:00")}


def best_streak(rows, test):
    """Οι περισσότερες συνεχόμενες ημέρες που ισχύει το test."""
    best = run = 0
    prev = None
    for r in rows:
        day = datetime.strptime(r["day"], "%Y-%m-%d").date()
        good = test(r)
        run = (run + 1 if prev and (day - prev).days == 1 else 1) if good else 0
        prev = day if good else None
        best = max(best, run)
    return best


def inside(low, high, limits):
    """True αν όλο το εύρος low–high βρίσκεται μέσα στα όρια."""
    if low is None or high is None:
        return False
    lo, hi = limits
    return (lo is None or low >= lo) and (hi is None or high <= hi)


def find_waterings():
    """Ποτίσματα των τελευταίων 90 ημερών: απότομη άνοδος της υγρασίας εδάφους (8 μονάδες και πάνω)."""
    rows = query(
        """SELECT timestamp, prev, percentage FROM (
               SELECT timestamp, percentage, LAG(percentage) OVER (ORDER BY timestamp) AS prev
               FROM soil_moisture_readings WHERE timestamp >= ? AND raw < 1000)
           WHERE percentage - prev >= 8 ORDER BY timestamp""",
        ((datetime.now() - timedelta(days=90)).strftime(FMT),),
    )
    events = []
    for r in rows:
        when = datetime.strptime(r["timestamp"], FMT)
        if events and when - events[-1]["when"] < timedelta(hours=6):
            events[-1].update(when=when, to=r["percentage"])    # συνέχεια του ίδιου ποτίσματος
        else:
            events.append({"timestamp": r["timestamp"], "when": when, "from": r["prev"], "to": r["percentage"]})
    return events


def soil_forecast(events):
    """Σε πόσες ημέρες θα φτάσει το έδαφος στο κάτω όριο, με ευθεία από το τελευταίο πότισμα και μετά."""
    since = datetime.now() - timedelta(days=14)
    if events:
        since = max(since, events[-1]["when"] + timedelta(hours=3))
    rows = query(
        """SELECT timestamp, percentage FROM soil_moisture_readings
           WHERE timestamp >= ? AND raw < 1000 AND percentage IS NOT NULL ORDER BY timestamp""",
        (since.strftime(FMT),),
    )
    if len(rows) < 12:
        return None
    times = [datetime.strptime(r["timestamp"], FMT) for r in rows]
    if times[-1] - times[0] < timedelta(hours=24) or datetime.now() - times[-1] > timedelta(hours=6):
        return None
    x = [(t - times[0]).total_seconds() / 86400 for t in times]
    y = [r["percentage"] for r in rows]
    mx, my = sum(x) / len(x), sum(y) / len(y)
    slope = sum((a - mx) * (b - my) for a, b in zip(x, y)) / sum((a - mx) ** 2 for a in x)
    out = {"slope": round(slope, 2), "days_left": None, "limit": config.LIMITS["soil"]["ok"][0]}
    if slope <= -0.3 and out["limit"] is not None:   # πιο αργό στέγνωμα χάνεται μέσα στον θόρυβο
        now_value = my + slope * (x[-1] - mx)
        out["days_left"] = round(max(0, (now_value - out["limit"]) / -slope), 1)
    return out


@app.route("/api/summary")
def summary():
    def build():
        days = daily_rows()
        events = find_waterings()
        records = {
            col: {side: record(days[key], table, col, side) for side in ("min", "max")}
            for key, (table, cols) in SENSORS.items() for col in cols
        }
        total = max(sum(r["n"] for r in rows) for rows in days.values())
        firsts = [rows[0]["day"] for rows in days.values() if rows]

        week_ago = (datetime.now() - timedelta(days=7)).strftime(FMT)
        week = max((one(f"SELECT COUNT(*) AS n FROM {t} WHERE timestamp >= ?", (week_ago,)).get("n", 0)
                    for t, _ in SENSORS.values()), default=0)
        uptime = min(100, round(100 * week / (7 * 86400 / reading_interval())))

        limits = config.LIMITS
        soil_min = limits["soil"]["ok"][0] or 0
        # παράσημο -> [πού βρίσκεται, στόχος]
        badges = {
            "first":  [min(total, 1), 1],
            "k1":     [total, 1000],
            "k10":    [total, 10000],
            "month":  [max(len(rows) for rows in days.values()), 30],
            "soil":   [best_streak(days["soil"], lambda r: r["percentage_min"] is not None
                                   and r["percentage_min"] >= soil_min), 7],
            "temp":   [best_streak(days["scd30"], lambda r: inside(
                                   r["temperature_min"], r["temperature_max"], limits["temperature"]["good"])), 7],
            "humid":  [best_streak(days["scd30"], lambda r: (r["humidity_avg"] or 0) >= 70), 7],
            "light":  [best_streak(days["tsl"], lambda r: inside(
                                   r["light_hours"], r["light_hours"], limits["light"]["good"])), 7],
            "uptime": [uptime, 95],
            "water":  [len(events), 5],
        }
        return {
            "total": total,
            "since": min(firsts) if firsts else None,
            "records": records,
            "badges": badges,
            "waterings": [{k: ev[k] for k in ("timestamp", "from", "to")} for ev in reversed(events[-12:])],
            "forecast": soil_forecast(events),
        }

    return cached_json(("summary",), 900, build)


# ---------- Κατάσταση του Raspberry Pi ----------

def read_file(path):
    try:
        with open(path) as fh:
            return fh.read()
    except OSError:
        return ""


def proc_kb(text, name):
    for line in text.splitlines():
        if line.startswith(name + ":"):
            return int(line.split()[1])
    return None


@app.route("/api/pi")
def pi_status():
    mem = read_file("/proc/meminfo")
    temp = read_file("/sys/class/thermal/thermal_zone0/temp").strip()
    uptime = read_file("/proc/uptime").split()
    disk = os.statvfs(BASE_DIR)
    return jsonify({
        "model": read_file("/proc/device-tree/model").strip("\x00\n ") or None,
        "cpu_temp": round(int(temp) / 1000, 1) if temp.lstrip("-").isdigit() else None,
        "load": round(os.getloadavg()[0], 2),
        "cores": os.cpu_count(),
        "mem_total_mb": (proc_kb(mem, "MemTotal") or 0) // 1024,
        "mem_free_mb": (proc_kb(mem, "MemAvailable") or 0) // 1024,
        "site_mb": (proc_kb(read_file("/proc/self/status"), "VmRSS") or 0) // 1024,
        "disk_total_gb": round(disk.f_blocks * disk.f_frsize / 1e9, 1),
        "disk_free_gb": round(disk.f_bavail * disk.f_frsize / 1e9, 1),
        "db_mb": round(os.path.getsize(DB_PATH) / 1e6, 2) if os.path.exists(DB_PATH) else None,
        "uptime_s": int(float(uptime[0])) if uptime else None,
    })


# ---------- CSV ----------

@app.route("/api/export/<key>")
def export(key):
    if key not in SENSORS:
        abort(404)
    table = SENSORS[key][0]
    start, end = get_range()

    def rows():
        # Στέλνεται σε κομμάτια, ώστε ένα μεγάλο αρχείο να μη φορτώνεται ολόκληρο στη μνήμη του Pi
        out = io.StringIO()
        writer = csv.writer(out)
        try:
            with closing(connect()) as conn:
                cur = conn.execute(
                    f"SELECT * FROM {table} WHERE timestamp BETWEEN ? AND ? ORDER BY timestamp",
                    (start.strftime(FMT), end.strftime(FMT)),
                )
                writer.writerow([c[0] for c in cur.description])
                while chunk := cur.fetchmany(500):
                    writer.writerows(chunk)
                    yield out.getvalue()
                    out.seek(0)
                    out.truncate()
        except sqlite3.OperationalError:
            pass   # π.χ. ο πίνακας δεν υπάρχει ακόμη
        yield out.getvalue()

    return Response(
        rows(),
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment; filename={table}.csv"},
    )


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    try:
        from waitress import serve
    except ImportError:   # δεν έχει τρέξει ακόμη το ./install.sh με το νέο requirements.txt
        app.run(host="0.0.0.0", port=port, debug=False)
    else:
        logging.getLogger("waitress.queue").setLevel(logging.ERROR)   # λιγότερες εγγραφές στην κάρτα SD
        serve(app, host="0.0.0.0", port=port, threads=4)
