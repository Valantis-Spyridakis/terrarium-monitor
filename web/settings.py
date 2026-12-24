"""Όσα αλλάζουν από τη Διαχείριση του site: τα όρια για όλους τους επισκέπτες.

Γράφονται στο settings.json, που μένει στο Pi, και υπερισχύουν από το web/config.py. Αν γράφονταν
στο ίδιο το config.py, το Pi θα είχε τοπικές αλλαγές και η ενημέρωση από το GitHub θα σταματούσε.
"""
import json
import math
import os

import config

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SETTINGS_FILE = os.path.join(BASE_DIR, "settings.json")

_cache = (None, {})      # (πότε άλλαξε το αρχείο, περιεχόμενο)


class SettingsError(Exception):
    """Μια τιμή δεν είναι σωστή. Το μήνυμα το βλέπει ο χρήστης."""


def write_file(path, text, mode=0o644):
    """Γράφει ένα αρχείο χωρίς να το αφήσει μισογραμμένο αν κοπεί το ρεύμα."""
    temporary = path + ".tmp"
    if os.path.exists(temporary):
        os.remove(temporary)      # αλλιώς θα κρατούσε τα παλιά δικαιώματα
    with open(temporary, "w", opener=lambda p, flags: os.open(p, flags, mode)) as fh:
        fh.write(text)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(temporary, path)


def version():
    """Αλλάζει κάθε φορά που γράφεται το settings.json."""
    try:
        return os.stat(SETTINGS_FILE).st_mtime_ns
    except OSError:
        return None


def load():
    global _cache
    now = version()
    if _cache[0] != now:
        try:
            with open(SETTINGS_FILE) as fh:
                data = json.load(fh)
        except (OSError, ValueError):
            data = {}      # χαλασμένο αρχείο: ισχύουν οι τιμές του config.py
        _cache = (now, data if isinstance(data, dict) else {})
    return _cache[1]


def limits():
    """Τα όρια που ισχύουν: του config.py, εκτός από όσα άλλαξαν από τη Διαχείριση."""
    return {**config.LIMITS, **load().get("limits", {})}


def check_limits(new):
    """Επιστρέφει τα όρια έτοιμα για αποθήκευση, ή λέει ποιο δεν είναι σωστό."""
    names = {"co2": "CO₂", "temperature": "Θερμοκρασία", "humidity": "Υγρασία αέρα", "light": "Φως", "soil": "Υγρασία εδάφους"}
    checked = {}
    for key, name in names.items():
        try:
            pairs = {side: [None if v is None else float(v) for v in new[key][side]] for side in ("good", "ok")}
            (good_low, good_high), (ok_low, ok_high) = pairs["good"], pairs["ok"]
        except (KeyError, TypeError, ValueError):
            raise SettingsError(f"{name}: κάποιο όριο δεν είναι αριθμός.")
        if any(v is not None and not math.isfinite(v) for pair in pairs.values() for v in pair):
            raise SettingsError(f"{name}: κάποιο όριο δεν είναι αριθμός.")
        low = lambda v: -math.inf if v is None else v
        high = lambda v: math.inf if v is None else v
        if low(good_low) >= high(good_high) or low(ok_low) >= high(ok_high):
            raise SettingsError(f"{name}: το «από» πρέπει να είναι μικρότερο από το «έως».")
        if low(good_low) < low(ok_low) or high(good_high) > high(ok_high):
            raise SettingsError(f"{name}: τα ιδανικά όρια πρέπει να είναι μέσα στα ανεκτά.")
        checked[key] = {side: [int(v) if v is not None and v == int(v) else v for v in pair] for side, pair in pairs.items()}
    return checked


def save_limits(new):
    """Αποθηκεύει τα όρια για όλους. Με None ισχύουν ξανά οι τιμές του config.py."""
    data = {k: v for k, v in load().items() if k != "limits"}
    if new is not None:
        data["limits"] = check_limits(new)
    write_file(SETTINGS_FILE, json.dumps(data, indent=2) + "\n")
