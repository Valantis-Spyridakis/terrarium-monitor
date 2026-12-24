"""Φτιάχνει τη δημόσια έκδοση του site, που δεν χρειάζεται server.

Γράφει σε έναν φάκελο την ίδια σελίδα με το web/app.py, αλλά με τις μετρήσεις από το ThingSpeak.
Τον φάκελο τον ανεβάζει στο GitHub Pages το .github/workflows/pages.yml. Στο Pi δεν χρειάζεται.

    python scripts/build_public.py [φάκελος]      (αν δεν δοθεί φάκελος: _site)
"""

import hashlib
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "web"))

from flask import render_template  # noqa: E402
import app as site  # noqa: E402
import config  # noqa: E402

STATIC = Path(site.app.static_folder)


def asset(filename):
    """Σχετική διεύθυνση, γιατί το site βρίσκεται σε υποφάκελο. Αλλάζει μόνο όταν αλλάζει το αρχείο."""
    digest = hashlib.sha256((STATIC / filename).read_bytes()).hexdigest()[:10]
    return f"static/{filename}?v={digest}"


def build(out):
    if out.exists():
        if any(out.iterdir()) and not (out / "index.html").exists():
            sys.exit(f"Ο φάκελος {out} έχει άλλα αρχεία. Διάλεξε άλλον.")
        shutil.rmtree(out)
    shutil.copytree(STATIC, out / "static", ignore=shutil.ignore_patterns("admin.js"))      # η Διαχείριση υπάρχει μόνο στο Pi
    with site.app.test_request_context():
        page = render_template("index.html", asset=asset, public=True, config={
            **site.page_config(),
            "thingspeak": {"channel": config.THINGSPEAK_CHANNEL, "timezone": config.TIMEZONE},
        })
    (out / "index.html").write_text(page, encoding="utf-8")
    print(f"Η δημόσια έκδοση είναι έτοιμη: {out}")


if __name__ == "__main__":
    build(Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "_site").resolve())
