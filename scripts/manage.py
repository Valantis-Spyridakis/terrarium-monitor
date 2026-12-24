"""Οι εργασίες της Διαχείρισης του site που χρειάζονται δικαιώματα διαχειριστή (root).

Το site τρέχει ως απλός χρήστης και δεν μπορεί να συνδέσει ένα USB ή να κάνει επανεκκίνηση. Όταν
πατηθεί ένα κουμπί στη σελίδα «Διαχείριση», στέλνει στο /run/terrarium-manage.sock μία γραμμή
JSON, π.χ. {"do": "backup"}. Το systemd (terrarium-manage.socket) ξεκινάει τότε αυτό το πρόγραμμα,
που απαντά με μία γραμμή JSON και τελειώνει. Όσο δεν ζητιέται κάτι, δεν χρησιμοποιεί μνήμη.

Κάνει μόνο όσα υπάρχουν στο ACTIONS. Στο socket γράφει μόνο ο χρήστης του project. Τον κωδικό
της Διαχείρισης τον ελέγχει το web/admin.py.
"""
import json
import os
import pwd
import re
import subprocess
import sys
from pathlib import Path

import backup
import restore
from backup import BASE_DIR, BackupError, run

READ, BACKUP, UPDATE = "terrarium-read.service", "terrarium-backup.service", "terrarium-update.service"
READ_TIMER, UPDATE_TIMER, WEB = "terrarium-read.timer", "terrarium-update.timer", "terrarium-web.service"
UNITS = Path("/etc/systemd/system")

INTERVALS = (10, 15, 30)      # λεπτά ανάμεσα στις μετρήσεις
SENSORS = {"SCD30": "αέρα (SCD30)", "TSL2591": "φωτός (TSL2591)", "Soil": "εδάφους"}   # όπως τα γράφει το read_sensors.py


class Refused(Exception):
    """Δεν γίνεται αυτό που ζητήθηκε. Το μήνυμα το βλέπει ο χρήστης."""


def state(check, unit):
    return subprocess.run(["systemctl", check, "--quiet", unit]).returncode == 0


def running(unit):
    """True όσο τρέχει μια υπηρεσία που κάνει μία δουλειά και τελειώνει (Type=oneshot)."""
    return run("systemctl", "show", "--property=ActiveState", "--value", unit).strip() == "activating"


# ---------- Τι έγινε πρόσφατα ----------

def history(unit, lines):
    """Οι τελευταίες εκτελέσεις μιας υπηρεσίας, από το log του systemd, με την πιο πρόσφατη στο τέλος."""
    entries = [json.loads(line) for line in
               run("journalctl", "--unit", unit, "--lines", str(lines), "--output", "json", "--no-pager").splitlines()]
    runs = {}
    for entry in entries:
        number = entry.get("INVOCATION_ID") or entry.get("_SYSTEMD_INVOCATION_ID")
        item = runs.setdefault(number, {"text": [], "failed": False, "at": None})
        if entry.get("_PID") == "1":      # μηνύματα του ίδιου του systemd: πότε τελείωσε και πώς
            item["failed"] |= "UNIT_RESULT" in entry or entry.get("JOB_RESULT") == "failed"
            if "JOB_RESULT" in entry:
                item["at"] = int(entry["__REALTIME_TIMESTAMP"]) // 1_000_000
        elif isinstance(entry.get("MESSAGE"), str):
            item["text"].append(entry["MESSAGE"].strip())
    found = list(runs.values())
    if len(entries) == lines:
        found = found[1:]      # η πιο παλιά μπορεί να είναι κομμένη στη μέση
    return [item for item in found if item["at"]]


def describe_read(item):
    """(πέτυχε, κείμενο) για μία μέτρηση."""
    lines = item["text"]
    if any("παραλείπεται" in line for line in lines):
        return False, "δεν έγινε, γιατί οι αισθητήρες βαθμονομούνται"
    silent = [name for key, name in SENSORS.items()
              if any(line.startswith(key) and "Αποτυχία" in line for line in lines)]
    if item["failed"]:
        return False, "σταμάτησε από σφάλμα"
    if len(silent) == len(SENSORS):
        return False, "δεν απάντησε κανένας αισθητήρας"
    missing = ("δεν απάντησε ο αισθητήρας " if len(silent) == 1 else "δεν απάντησαν οι αισθητήρες ") + " και ".join(silent)
    # Ο αισθητήρας απάντησε, αλλά η τιμή του δεν γράφτηκε, π.χ. "DB error [scd30]: database or disk is full"
    unsaved = [name for key, name in SENSORS.items() if any(line.startswith(f"DB error [{key.lower()}]") for line in lines)]
    if unsaved:
        if len(silent) + len(unsaved) == len(SENSORS):
            lost = "δεν γράφτηκε τίποτα στη βάση"
        else:
            lost = ("δεν γράφτηκε στη βάση η μέτρηση " if len(unsaved) == 1 else "δεν γράφτηκαν στη βάση οι μετρήσεις ") + " και ".join(unsaved)
        return False, f"{missing}, και {lost}" if silent else f"απάντησαν όλοι οι αισθητήρες, αλλά {lost}"
    if silent:
        return False, missing
    if any("απορρίφθηκε" in line for line in lines):
        return False, "γράφτηκε στη βάση, αλλά το ThingSpeak δεν τη δέχτηκε. Έλεγξε το κλειδί"
    if any(line.startswith("ThingSpeak error") for line in lines):
        return False, "γράφτηκε στη βάση, αλλά δεν στάλθηκε στο ThingSpeak"
    return True, "απάντησαν όλοι οι αισθητήρες"


def describe_backup(item):
    if item["failed"]:
        return False, (item["text"] or ["σταμάτησε από σφάλμα"])[-1].removeprefix("Δεν έγινε αντίγραφο, γιατί ")
    return True, "γράφτηκε στο USB"


def describe_update(item):
    text = "\n".join(item["text"])
    if "Καμία αλλαγή" in text:
        return True, "δεν υπήρχε νέα έκδοση"
    if not item["failed"]:
        return True, "εγκαταστάθηκε νέα έκδοση"
    if "τοπικές αλλαγές" in text:
        return False, "δεν έγινε, γιατί κάποιο αρχείο του project άλλαξε πάνω στο Pi"
    if "δικά του commits" in text:
        return False, "δεν έγινε, γιατί το Pi έχει αλλαγές που δεν είναι στο GitHub"
    if "unable to access" in text or "Could not resolve" in text:
        return False, "δεν έγινε, γιατί το GitHub δεν απαντά"
    return False, "δεν ολοκληρώθηκε"


KINDS = {"read": (READ, describe_read, 60), "backup": (BACKUP, describe_backup, 40), "update": (UPDATE, describe_update, 80)}


def events(kind, most):
    unit, describe, lines = KINDS[kind]
    found = []
    for item in history(unit, lines)[-most:]:
        ok, text = describe(item)
        found.append({"kind": kind, "at": item["at"], "ok": ok, "text": text})
    return found


def web_events(most):
    """Όσα έγιναν από τη Διαχείριση. Τα γράφει το web/admin.py στο log του site."""
    lines = subprocess.run(["journalctl", "--unit", WEB, "--grep", "^Διαχείριση: ", "--lines", str(most), "--output", "json",
                            "--no-pager"], capture_output=True, text=True).stdout.splitlines()
    entries = [entry for entry in map(json.loads, lines) if isinstance(entry.get("MESSAGE"), str)]
    return [{"kind": "admin", "at": int(entry["__REALTIME_TIMESTAMP"]) // 1_000_000, "ok": True,
             "text": entry["MESSAGE"].partition(": ")[2]} for entry in entries]


def last_event(kind):
    found = events(kind, 1)
    if not found:
        raise Refused("Τελείωσε, αλλά δεν βρέθηκε το αποτέλεσμα στο log.")
    return found[-1]


# ---------- Κατάσταση ----------

def interval_minutes():
    """Κάθε πόσα λεπτά γίνεται μέτρηση, ή None αν ο χρόνος είναι γραμμένος αλλιώς στο READ_EVERY."""
    match = re.search(r"^OnUnitActiveSec=(\d+) ?(min|m|h)$", (UNITS / READ_TIMER).read_text(), re.M)
    return int(match[1]) * (60 if match[2] == "h" else 1) if match else None


def backup_status():
    try:
        config = backup.load_config()
        if not config:
            return None
        connected = any(device["uuid"] == config["uuid"] for device in backup.find_usb()[0])
        return {"uuid": config["uuid"], "name": config["name"], "last": config["last"], "connected": connected}
    except BackupError as e:
        return {"error": str(e)}


def status(request):
    return {
        "interval": interval_minutes(),
        "auto_update": state("is-enabled", UPDATE_TIMER),
        "backup": backup_status(),
        "events": sorted(events("read", 3) + events("backup", 3) + events("update", 3) + web_events(5), key=lambda e: e["at"]),
    }


# ---------- Μέτρηση και αντίγραφα ----------

def start(unit):
    """Ξεκινάει μια υπηρεσία και περιμένει να τελειώσει. Αν αποτύχει, το λέει το log της."""
    subprocess.run(["systemctl", "start", unit], capture_output=True)


def read_now(request):
    start(READ)
    return last_event("read")


def backup_now(request):
    start(BACKUP)
    return last_event("backup")


def list_usb(request):
    usable, unusable = backup.wait_for_usb()
    return {"usable": [{"uuid": usb["uuid"], "name": usb["name"]} for usb in usable], "unusable": unusable}


def run_backup_script(*choice):
    result = subprocess.run([sys.executable, backup.__file__, *choice], capture_output=True, text=True)
    if result.returncode:
        raise Refused(result.stderr.strip() or "Το πρόγραμμα των αντιγράφων σταμάτησε από σφάλμα.")
    return {}


def use_usb(request):
    return run_backup_script("use", str(request.get("uuid")))


def stop_backups(request):
    return run_backup_script("off")


def find_copies(request):
    backup.only_one()
    usable, unusable = restore.find_copies(backup.USB_WAIT)
    return {"usable": [{"uuid": usb["uuid"], "name": usb["name"], "latest": usb["latest"]} for usb in usable], "unusable": unusable}


def restore_usb(request):
    backup.only_one()
    return {"text": restore.restore(backup.connected(str(request.get("uuid"))))}


# ---------- Ενημέρωση ----------

def git(*command):
    """Το git τρέχει ως ο χρήστης του project, όπως και στο auto_update.sh."""
    user = pwd.getpwuid(os.stat(BASE_DIR).st_uid).pw_name
    result = subprocess.run(["runuser", "-u", user, "--", "git", "-C", BASE_DIR, *command], capture_output=True, text=True)
    if result.returncode:
        raise Refused("Δεν έγινε έλεγχος, γιατί το GitHub δεν απαντά. Έλεγξε ότι το Pi έχει internet."
                      if command[0] == "fetch" else f"Η εντολή git {command[0]} απέτυχε: {result.stderr.strip()}")
    return result.stdout.strip()


def check_update(request):
    git("fetch", "--quiet", "origin", "main")
    new = int(git("rev-list", "--count", "HEAD..origin/main"))
    blocked = None
    if git("status", "--short", "--untracked-files=no"):
        blocked = "Κάποιο αρχείο του project άλλαξε πάνω στο Pi, γι' αυτό δεν μπορεί να εγκατασταθεί."
    elif int(git("rev-list", "--count", "origin/main..HEAD")):
        blocked = "Το Pi έχει αλλαγές που δεν είναι στο GitHub, γι' αυτό δεν μπορεί να εγκατασταθεί."
    return {"new": new, "date": int(git("log", "-1", "--format=%ct", "origin/main")), "blocked": blocked if new else None}


def update_now(request):
    # Το site ξεκινάει ξανά στη μέση, οπότε συνήθως δεν θα διαβάσει αυτή την απάντηση
    start(UPDATE)
    return last_event("update")


# ---------- Ρυθμίσεις ----------

def set_interval(request):
    minutes = request.get("minutes")
    if minutes not in INTERVALS:
        raise Refused("Αυτό το διάστημα δεν υπάρχει στις επιλογές.")
    # Μόνο αυτός ο timer: το install_units.sh θα ξεκινούσε ξανά και το site
    text = Path(BASE_DIR, "systemd", READ_TIMER).read_text().replace("@INTERVAL@", f"{minutes}min")
    temporary = UNITS / (READ_TIMER + ".tmp")
    temporary.write_text(text)
    os.replace(temporary, UNITS / READ_TIMER)
    run("systemctl", "daemon-reload")
    run("systemctl", "restart", READ_TIMER)
    return {}


def set_auto_update(request):
    run("systemctl", "enable" if request.get("on") is True else "disable", "--now", UPDATE_TIMER)
    return {}


# ---------- Επανεκκίνηση και σβήσιμο ----------

def power(command):
    def action(request):
        for unit, name in ((BACKUP, "αντίγραφο"), (UPDATE, "ενημέρωση")):
            if running(unit):
                raise Refused(f"Γίνεται {name} αυτή τη στιγμή. Δοκίμασε ξανά σε λίγα λεπτά.")
        run("systemctl", "--no-block", command)
        return {}
    return action


ACTIONS = {
    "status": status,
    "read": read_now,
    "backup": backup_now,
    "usb": list_usb,
    "use_usb": use_usb,
    "stop_backups": stop_backups,
    "find_copies": find_copies,
    "restore": restore_usb,
    "check_update": check_update,
    "update": update_now,
    "interval": set_interval,
    "auto_update": set_auto_update,
    "reboot": power("reboot"),
    "poweroff": power("poweroff"),
}


def main():
    request = json.loads(sys.stdin.readline(4096))
    action = ACTIONS.get(request.get("do"))
    try:
        answer = action(request) if action else {"error": "Άγνωστη εντολή."}
    except (Refused, BackupError) as e:
        answer = {"error": str(e)}
    try:
        print(json.dumps(answer, ensure_ascii=False), flush=True)
    except BrokenPipeError:      # το site έκλεισε στο μεταξύ, π.χ. σε ενημέρωση
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())


if __name__ == "__main__":
    main()
