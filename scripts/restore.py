"""Επαναφορά μετρήσεων και ρυθμίσεων από USB που έχει αντίγραφα ασφαλείας (δες το backup.py).

    sudo .venv/bin/python scripts/restore.py

Το τρέχει και το install.sh σε νέα εγκατάσταση, π.χ. αν χάλασε η κάρτα SD, και η Διαχείριση του site.

Στη βάση του Pi προσθέτει όσες μετρήσεις του USB λείπουν. Δεν σβήνει και δεν αλλάζει καμία από
αυτές που υπάρχουν ήδη. Από τα υπόλοιπα αρχεία επαναφέρει μόνο όσα λείπουν. Στο USB δεν γράφει τίποτα.
"""
import json
import os
import sqlite3
import sys
import time
from contextlib import closing
from datetime import datetime
from pathlib import Path

import backup
from backup import BASE_DIR, COPY_NAME, DB_PATH, EXTRA_FILES, FOLDER, BackupError, find_usb, mounted, read_only
from read_sensors import lock_sensors

COMMAND = "cd ~/terrarium-monitor && sudo .venv/bin/python scripts/restore.py"
SENSORS_WAIT = 90      # δευτερόλεπτα που περιμένει να τελειώσει μια μέτρηση που γίνεται ήδη

# Όσα από τα EXTRA_FILES γυρίζουν στο Pi, και πώς τα λέει το μήνυμα στο τέλος
RESTORED = {
    "calibration.json": "η βαθμονόμηση",
    "settings.json":    "τα όρια των μετρήσεων",
    "thingspeak.key":   "το κλειδί του ThingSpeak",
}

FOR_RESTORE = {
    "which": "Από ποιο USB να γίνει η επαναφορά;",
    "none": "Δεν βρέθηκε USB με αντίγραφα του terrarium.",
    "connect": "Έχεις ένα τέτοιο USB και θέλεις να το συνδέσεις τώρα;",
    "unusable": "Αλλιώς δοκίμασέ το σε υπολογιστή. Μην κάνεις format, γιατί σβήνει όλα τα αρχεία του.",
    "zero": "Κανένα, συνέχεια χωρίς επαναφορά",
}


def day(text):
    return datetime.fromisoformat(text).strftime("%d/%m/%Y")


# ---------- Τα αντίγραφα του USB ----------

def copies_in(usb):
    """Επιστρέφει (φάκελος, ονόματα αντιγράφων με τη σειρά που έγιναν), ή (None, []) αν δεν υπάρχουν.

    Ψάχνει και έξω από τον φάκελο terrarium-backup, γιατί κάποιος μπορεί να αντέγραψε μόνο τα αρχεία του.
    """
    for folder in (os.path.join(usb, FOLDER), usb):
        names = sorted(filter(COPY_NAME.fullmatch, os.listdir(folder))) if os.path.isdir(folder) else []
        if names:
            return folder, names
    return None, []


def latest_copy(device):
    """Πότε έγινε το νεότερο αντίγραφο του USB (2026-12-24 03:30), ή None αν δεν έχει κανένα."""
    try:
        with mounted(device, "ro") as usb:
            names = copies_in(usb)[1]
    except (BackupError, OSError):
        return None      # το USB δεν ανοίγει
    return f"{datetime.strptime(names[-1], 'terrarium_%Y-%m-%d_%H-%M-%S.db'):%Y-%m-%d %H:%M}" if names else None


def find_copies(wait):
    """Όπως το backup.find_usb, αλλά μόνο για όσα USB έχουν αντίγραφα. Περιμένει ώσπου να βρεθεί κάποιο."""
    deadline, latest = time.monotonic() + wait, {}
    while True:
        usable, unusable = find_usb()
        for device in usable:
            if device["uuid"] not in latest:
                latest[device["uuid"]] = latest_copy(device)
        found = [{**device, "latest": latest[device["uuid"]]} for device in usable if latest[device["uuid"]]]
        if found or time.monotonic() >= deadline:
            return found, unusable
        time.sleep(1)


def is_sound(path):
    try:
        with closing(read_only(path)) as copy:
            return copy.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    except sqlite3.DatabaseError:
        return False


def choose_copies(folder, names):
    """Επιστρέφει (αντίγραφα που έχουν μαζί όλες τις μετρήσεις του USB, πόσα ήταν χαλασμένα).

    Η βάση μόνο μεγαλώνει, οπότε το νεότερο αντίγραφο έχει ό,τι και τα προηγούμενα. Αν όμως κάποιο είναι
    μικρότερο από το προηγούμενό του, εκεί άρχισε άλλη βάση (π.χ. νέα εγκατάσταση χωρίς επαναφορά) και
    χρειάζεται το νεότερο και από τις δύο. Στη θέση ενός χαλασμένου μπαίνει το αμέσως προηγούμενό του.
    """
    series, last = [], None      # μία λίστα για κάθε βάση, με το νεότερο αντίγραφο πρώτο
    for path in (os.path.join(folder, name) for name in names):
        size = os.path.getsize(path)
        if last is None or size < last:
            series.append([])
        series[-1].insert(0, path)
        last = size

    chosen, broken = [], 0
    for paths in series:
        for path in paths:
            if is_sound(path):
                chosen.append(path)
                break
            broken += 1
    return chosen, broken


# ---------- Επαναφορά ----------

def has_measurements():
    with closing(read_only(DB_PATH)) as db:
        tables = [name for name, in db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%_readings'")]
        return any(db.execute(f"SELECT EXISTS (SELECT 1 FROM {table})").fetchone()[0] for table in tables)


def add_missing(db):
    """Προσθέτει στη βάση όσες μετρήσεις της βάσης usb λείπουν, σύμφωνα με την ώρα τους. Ή όλες ή καμία.

    Επιστρέφει (πίνακας, πόσες, πρώτη, τελευταία) για κάθε πίνακα όπου προστέθηκαν.
    """
    added = []
    tables = [name for name, in db.execute("SELECT name FROM usb.sqlite_master WHERE type = 'table' AND name IN "
                                           "(SELECT name FROM main.sqlite_master WHERE name LIKE '%_readings')")]
    with db:
        for table in tables:
            here, there = ([name for name, in db.execute("SELECT name FROM pragma_table_info(?, ?)", (table, schema))]
                           for schema in ("main", "usb"))
            columns = ", ".join(name for name in here if name in there and name != "id")
            last_id = db.execute(f"SELECT IFNULL(MAX(id), 0) FROM main.{table}").fetchone()[0]
            db.execute(f"INSERT INTO main.{table} ({columns}) SELECT {columns} FROM usb.{table} "
                       f"WHERE timestamp NOT IN (SELECT timestamp FROM main.{table}) ORDER BY timestamp, id")
            count, first, last = db.execute(f"SELECT COUNT(*), MIN(timestamp), MAX(timestamp) FROM main.{table} WHERE id > ?",
                                            (last_id,)).fetchone()
            if count:
                added.append((table, count, first, last))
    return added


def restore_measurements(copies):
    added = []
    with closing(sqlite3.connect(Path(DB_PATH).absolute().as_uri() + "?mode=rw", uri=True, timeout=60)) as db:
        for path in copies:
            db.execute("ATTACH ? AS usb", (Path(path).as_uri() + "?mode=ro",))
            added += add_missing(db)
            db.execute("DETACH usb")
    return added


def restore_files(folder):
    """Επαναφέρει όσα από τα RESTORED λείπουν από το Pi και επιστρέφει τα ονόματά τους."""
    restored = []
    for name in RESTORED:
        source, mode = EXTRA_FILES[name]
        target = Path(BASE_DIR, source)
        if target.exists() and target.read_bytes().strip():
            continue
        try:
            data = Path(folder, name).read_bytes()
            if name.endswith(".json"):
                json.loads(data)
        except (FileNotFoundError, ValueError):
            continue      # λείπει ή έχει χαλάσει
        if data.strip():
            backup.write_file(str(target), data, mode, on_pi=True)
            restored.append(name)
    return restored


def wait_for_sensors():
    """Δεσμεύει τους αισθητήρες, ώστε να μη γραφτεί μέτρηση την ώρα που αλλάζει η βάση."""
    deadline = time.monotonic() + SENSORS_WAIT
    while not (lock := lock_sensors()):
        if time.monotonic() > deadline:
            raise BackupError("Οι αισθητήρες χρησιμοποιούνται, π.χ. γίνεται βαθμονόμηση. Δοκίμασε ξανά όταν τελειώσει.")
        time.sleep(1)
    return lock


def keep_current():
    """Κρατάει στο Pi τη βάση όπως είναι τώρα, για να μπορεί να αναιρεθεί η επαναφορά, π.χ. αν ήταν λάθος USB."""
    path = os.path.join(os.path.dirname(DB_PATH), f"before-restore_{datetime.now():%Y-%m-%d_%H-%M-%S}.db")
    try:
        backup.copy_database(path)
        backup.give_to_user(path)
    except (BackupError, OSError, sqlite3.Error) as e:
        if os.path.exists(path):
            os.remove(path)
        raise BackupError(f"Δεν έγινε επαναφορά, γιατί δεν μπόρεσε να κρατηθεί αντίγραφο της τωρινής βάσης: {e}")
    return path


def restore(device):
    """Προσθέτει στο Pi ό,τι λείπει από τα αντίγραφα του USB. Επιστρέφει κείμενο με όσα έγιναν."""
    if not os.path.exists(DB_PATH):
        raise BackupError("Δεν υπάρχει ακόμη βάση στο Pi. Τρέξε πρώτα: cd ~/terrarium-monitor && ./install.sh")
    try:
        with mounted(device, "ro") as usb:
            folder, names = copies_in(usb)
            if not names:
                raise BackupError("Σε αυτό το USB δεν υπάρχουν αντίγραφα του terrarium.")
            copies, broken = choose_copies(folder, names)
            if not copies:
                raise BackupError("Τα αντίγραφα του USB είναι χαλασμένα. Στο Pi δεν άλλαξε τίποτα.")
            lock = wait_for_sensors()
            kept = keep_current() if has_measurements() else None
            added = restore_measurements(copies)
            lock.close()
            files = restore_files(folder)
    except (OSError, sqlite3.Error) as e:
        raise BackupError(f"Η επαναφορά σταμάτησε από σφάλμα ({e}). Όσες μετρήσεις υπήρχαν στο Pi έμειναν όπως ήταν.")
    if kept and not added:
        os.remove(kept)

    text = "Όλες οι μετρήσεις του USB υπάρχουν ήδη στο Pi."
    if added:
        tables, counts, first, last = zip(*added)
        per_sensor = max(sum(count for name, count in zip(tables, counts) if name == table) for table in tables)
        text = f"Προστέθηκαν {f'{per_sensor:,}'.replace(',', '.')} μετρήσεις, από {day(min(first))} έως {day(max(last))}."
    if files:
        text += f" Επανήλθαν επίσης: {', '.join(RESTORED[name] for name in files)}."
    if broken:
        text += f" Χαλασμένα αντίγραφα που δεν χρησιμοποιήθηκαν: {broken}."
    if kept and added:
        text += f" Η προηγούμενη βάση κρατήθηκε στο database/{os.path.basename(kept)}."
    return text


# ---------- Τερματικό ----------

def find_named(wait):
    """Το find_copies για τη λίστα του τερματικού, με την ημερομηνία του αντιγράφου δίπλα στο όνομα."""
    found, unusable = find_copies(wait)
    return [{**device, "name": f"{device['name']}, αντίγραφο από {day(device['latest'])}"} for device in found], unusable


def main():
    if os.geteuid() != 0:
        sys.exit(f"Χρειάζονται δικαιώματα διαχειριστή. Τρέξε: {COMMAND}")
    backup.only_one()
    print("""
Επαναφορά από USB

Αν έχεις USB με αντίγραφα από προηγούμενη εγκατάσταση, π.χ. επειδή χάλασε η κάρτα SD, οι παλιές
μετρήσεις και ρυθμίσεις μπαίνουν ξανά στο Pi. Όσες μετρήσεις υπάρχουν ήδη στο Pi δεν πειράζονται.""")
    while device := backup.choose_usb(FOR_RESTORE, find_named):
        print("\nΓίνεται επαναφορά. Μη βγάλεις το USB…")
        try:
            print(restore(device))
            return
        except BackupError as e:
            print(f"{e}\nΔοκίμασε ξανά ή διάλεξε άλλο USB.")
    print(f"Δεν έγινε επαναφορά. Γίνεται όποτε θέλεις από τη Διαχείριση του site ή με την εντολή:\n  {COMMAND}")


if __name__ == "__main__":
    try:
        main()
    except BackupError as e:
        sys.exit(str(e))
    except (KeyboardInterrupt, EOFError):
        print("\nΤο πρόγραμμα σταμάτησε.")
