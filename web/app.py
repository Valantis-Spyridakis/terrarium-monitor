from flask import Flask, render_template, jsonify, request, Response, abort
from contextlib import closing
from datetime import datetime, timedelta
import sqlite3
import os
import math
import csv
import io

app = Flask(__name__)
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("TERRARIUM_DB", os.path.join(BASE_DIR, "database", "terrarium.db"))

FMT = "%Y-%m-%d %H:%M:%S"
MAX_POINTS = 500   # μέγιστα σημεία ανά γράφημα (πάνω από αυτά γίνεται μέσος όρος ανά διάστημα)

# κλειδί -> (πίνακας, στήλες που εμφανίζονται στα γραφήματα)
SENSORS = {
    "scd30": ("scd30_readings", ["co2", "temperature", "humidity"]),
    "tsl":   ("tsl2591_readings", ["lux"]),
    "soil":  ("soil_moisture_readings", ["percentage"]),
}


def query(sql, params=()):
    try:
        with closing(sqlite3.connect(DB_PATH)) as conn:
            conn.row_factory = sqlite3.Row
            return [dict(r) for r in conn.execute(sql, params).fetchall()]
    except sqlite3.OperationalError:
        return []   # π.χ. ο πίνακας δεν υπάρχει ακόμη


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
        except ValueError:
            abort(400)
        end = datetime.now()
        if hours > 0:
            start = end - timedelta(hours=hours)
        else:
            firsts = []
            for table, _ in SENSORS.values():
                rows = query(f"SELECT MIN(timestamp) AS m FROM {table}")
                if rows and rows[0]["m"]:
                    firsts.append(rows[0]["m"])
            start = datetime.strptime(min(firsts), FMT) if firsts else end - timedelta(hours=24)
    if end <= start:
        end = start + timedelta(minutes=1)
    return start, end


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/history")
def history():
    start, end = get_range()
    s, e = start.strftime(FMT), end.strftime(FMT)
    bucket = max(1, math.ceil((end - start).total_seconds() / MAX_POINTS))

    data, stats, latest = {}, {}, {}
    for key, (table, cols) in SENSORS.items():
        avg_cols = ", ".join(f"ROUND(AVG({c}), 2) AS {c}" for c in cols)
        data[key] = query(
            f"""SELECT datetime((CAST(strftime('%s', timestamp) AS INTEGER) / ?) * ?, 'unixepoch') AS timestamp,
                       {avg_cols}
                FROM {table}
                WHERE timestamp BETWEEN ? AND ?
                GROUP BY 1 ORDER BY 1""",
            (bucket, bucket, s, e),
        )

        stat_cols = ", ".join(
            f"MIN({c}) AS {c}_min, ROUND(AVG({c}), 2) AS {c}_avg, MAX({c}) AS {c}_max" for c in cols
        )
        row = query(f"SELECT COUNT(*) AS n, {stat_cols} FROM {table} WHERE timestamp BETWEEN ? AND ?", (s, e))
        row = row[0] if row else {}
        stats[key] = {c: {"min": row.get(f"{c}_min"), "avg": row.get(f"{c}_avg"), "max": row.get(f"{c}_max")} for c in cols}

        last = query(f"SELECT * FROM {table} ORDER BY timestamp DESC LIMIT 1")
        latest[key] = last[0] if last else {}

    return jsonify({
        "range": {"from": s, "to": e, "bucket": bucket},
        "data": data,
        "stats": stats,
        "latest": latest,
    })


@app.route("/api/export/<key>")
def export(key):
    if key not in SENSORS:
        abort(404)
    table = SENSORS[key][0]
    start, end = get_range()
    rows = query(
        f"SELECT * FROM {table} WHERE timestamp BETWEEN ? AND ? ORDER BY timestamp",
        (start.strftime(FMT), end.strftime(FMT)),
    )
    out = io.StringIO()
    if rows:
        writer = csv.DictWriter(out, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    return Response(
        out.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment; filename={table}.csv"},
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
