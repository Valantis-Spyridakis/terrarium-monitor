"""Αντίγραφα ασφαλείας της βάσης και των ρυθμίσεων σε USB, με οδηγίες στο τερματικό.

    sudo .venv/bin/python scripts/backup.py            μενού
    sudo .venv/bin/python scripts/backup.py setup      κατευθείαν μία επιλογή:
                                                       setup, now, status ή off
    sudo .venv/bin/python scripts/backup.py use UUID   επιλογή USB χωρίς ερωτήσεις (για τη Διαχείριση του site)

Μετά τη ρύθμιση, το terrarium-backup.timer τρέχει κάθε νύχτα την επιλογή now.
Χρειάζεται sudo, γιατί μόνο ο διαχειριστής μπορεί να συνδέσει (mount) ένα USB.

Στο USB γράφει μόνο στον φάκελο terrarium-backup. Δεν διαμορφώνει ποτέ (format) το USB
και δεν πειράζει τα υπόλοιπα αρχεία του.
"""
import fcntl
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import time
from contextlib import closing, contextmanager
from datetime import datetime, timedelta
from pathlib import Path

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("TERRARIUM_DB", os.path.join(BASE_DIR, "database", "terrarium.db"))

# Ποιο USB διάλεξε ο χρήστης (δεν ανεβαίνει στο GitHub)
CONFIG_FILE = os.path.join(BASE_DIR, "backup.json")

TIMER = "terrarium-backup.timer"
SERVICE = "terrarium-backup.service"
COMMAND = "cd ~/terrarium-monitor && sudo .venv/bin/python scripts/backup.py"

FOLDER = "terrarium-backup"              # ο φάκελος των αντιγράφων μέσα στο USB
MOUNT_POINT = "/run/terrarium-backup"    # εδώ συνδέεται το USB όσο γράφεται το αντίγραφο
COPY_NAME = re.compile(r"terrarium_(\d{4}-\d\d-\d\d)_\d\d-\d\d-\d\d\.db")

# Τα υπόλοιπα αρχεία που μπαίνουν στο USB: όνομα εκεί -> (αρχείο του project, δικαιώματα)
EXTRA_FILES = {
    "calibration.json": ("calibration.json", 0o644),     # η βαθμονόμηση, αν έχει γίνει
    "settings.json":    ("settings.json", 0o644),        # τα όρια, αν άλλαξαν από τη Διαχείριση
    "thingspeak.key":   ("thingspeak.key", 0o600),       # το Write API Key, αν έχει δοθεί
    "README.txt":       ("docs/RECOVERY.md", 0o644),     # οδηγίες για νέα κάρτα SD
}

KEEP_DAYS = 30                           # από τις παλιότερες ημέρες μένει ένα αντίγραφο ανά μήνα
KEEP_ALWAYS = 3                          # τα πιο πρόσφατα, που δεν σβήνονται ούτε όταν γεμίσει το USB
USB_WAIT = 15                            # δευτερόλεπτα που περιμένει να εμφανιστεί το USB

FILESYSTEMS = {"vfat": "FAT", "exfat": "exFAT", "ntfs": "NTFS", "ext2": "ext2", "ext3": "ext3", "ext4": "ext4"}
EFI_PARTITION = "c12a7328-f81f-11d2-ba4b-00a0c93ec93b"
SYSTEM_MOUNTS = {"/", "/boot", "/boot/firmware", "/home", "/usr", "/var", "[SWAP]"}


class BackupError(Exception):
    """Κάτι δεν πήγε καλά. Το μήνυμα εξηγεί στον χρήστη τι να κάνει."""


def run(*command):
    """Τρέχει μια εντολή του συστήματος και επιστρέφει ό,τι τύπωσε."""
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode:
        raise BackupError(f"Η εντολή {command[0]} απέτυχε: {result.stderr.strip()}")
    return result.stdout


def confirm(question):
    return input(f"{question} Γράψε ναι ή όχι: ").strip().lower() in ("ναι", "ναί", "ν", "nai", "yes", "y")


def size_text(size):
    value, unit = next(((size / n, u) for n, u in ((1e9, "GB"), (1e6, "MB")) if size >= n), (size / 1e3, "KB"))
    return f"{value:.0f} {unit}" if value >= 10 else f"{value:.1f} {unit}".replace(".", ",")


def give_to_user(path):
    """Ό,τι γράφεται στο Pi ανήκει στον χρήστη του project και όχι στον root. Δέχεται και ανοιχτό αρχείο (fileno)."""
    owner = os.stat(BASE_DIR)
    os.chown(path, owner.st_uid, owner.st_gid)


def write_file(path, data, mode, on_pi=False):
    """Γράφει ένα αρχείο χωρίς να το αφήσει μισογραμμένο αν κοπεί το ρεύμα."""
    temporary = path + ".tmp"
    if os.path.lexists(temporary):      # έμεινε από προσπάθεια που διακόπηκε
        os.remove(temporary)
    # O_EXCL: μόνο νέο αρχείο. Αλλιώς ένας σύνδεσμος με αυτό το όνομα θα έστελνε τον root να γράψει αλλού.
    with open(temporary, "wb", opener=lambda p, flags: os.open(p, flags | os.O_EXCL, mode)) as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())
        if on_pi:
            give_to_user(fh.fileno())
    os.replace(temporary, path)


_lock = None


def only_one():
    """Δεν αφήνει δύο προγράμματα να χρησιμοποιούν USB μαζί. Λύνεται μόνο του όταν τελειώσει το πρόγραμμα."""
    global _lock
    _lock = open(__file__)
    try:
        fcntl.flock(_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise BackupError("Το πρόγραμμα των αντιγράφων τρέχει ήδη. Δοκίμασε ξανά σε λίγο.")


# ---------- Ρύθμιση ----------

def load_config():
    """Ό,τι αποθηκεύτηκε στη ρύθμιση, ή {} αν δεν έχει γίνει."""
    try:
        with open(CONFIG_FILE) as fh:
            return json.load(fh)
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        raise BackupError(f"Το backup.json δεν διαβάζεται ({e}). Κάνε ξανά τη ρύθμιση: {COMMAND} setup")


def save_config(config):
    write_file(CONFIG_FILE, json.dumps(config, indent=2, ensure_ascii=False).encode(), 0o644, on_pi=True)


# ---------- Συσκευές USB ----------

def partitions(node):
    """Ο δίσκος μαζί με όλα τα τμήματά του (partitions)."""
    yield node
    for child in node.get("children", []):
        yield from partitions(child)


def find_usb():
    """Επιστρέφει (συσκευές, ακατάλληλα).

    Συσκευές είναι όσα USB μπορούν να κρατήσουν αντίγραφα. Ακατάλληλα είναι τα ονόματα όσων
    δεν έχουν διαμόρφωση που διαβάζεται. Ο δίσκος του ίδιου του συστήματος δεν εμφανίζεται ποτέ.
    """
    # Χωρίς τη στήλη NAME, το lsblk δεν βάζει τα τμήματα κάθε δίσκου στα children του
    columns = "NAME,PATH,TYPE,TRAN,SIZE,FSTYPE,LABEL,UUID,PARTTYPE,VENDOR,MODEL,MOUNTPOINTS"
    usable, unusable = [], []
    for disk in json.loads(run("lsblk", "--json", "--bytes", "--output", columns))["blockdevices"]:
        if disk["tran"] != "usb" or disk["type"] != "disk" or not disk["size"]:
            continue
        parts = list(partitions(disk))
        if SYSTEM_MOUNTS & {mount for part in parts for mount in part["mountpoints"]}:
            continue
        model = " ".join(f"{disk['vendor'] or ''} {disk['model'] or ''}".replace("_", " ").split()) or "USB"
        found = [part for part in parts
                 if part["fstype"] in FILESYSTEMS and part["uuid"] and part["parttype"] != EFI_PARTITION]
        for part in found:
            label = f" «{part['label']}»" if part["label"] else ""
            usable.append({
                "path": part["path"],
                "uuid": part["uuid"],
                "fstype": part["fstype"],
                "name": f"{model}{label}, {size_text(part['size'])}, {FILESYSTEMS[part['fstype']]}",
                "mounts": [mount for mount in part["mountpoints"] if mount],
            })
        if not found:
            unusable.append(f"{model}, {size_text(disk['size'])} ({disk['path']})")
    return usable, unusable


def wait_for_usb(uuid=None, wait=USB_WAIT):
    """Όπως το find_usb, αλλά περιμένει λίγο να εμφανιστεί το USB με αυτό το uuid, ή οποιοδήποτε.

    Μόλις συνδεθεί ένα USB, η διαμόρφωσή του αναγνωρίζεται λίγα δευτερόλεπτα αργότερα.
    """
    deadline = time.monotonic() + wait
    while True:
        usable, unusable = find_usb()
        if any(uuid in (None, device["uuid"]) for device in usable) or time.monotonic() >= deadline:
            return usable, unusable
        time.sleep(1)


@contextmanager
def mounted(device, *options):
    """Δίνει τον φάκελο όπου φαίνονται τα αρχεία του USB. Με "ro" το συνδέει μόνο για ανάγνωση.

    Αν το έχει ήδη συνδέσει η επιφάνεια εργασίας, χρησιμοποιεί εκείνον τον φάκελο. Αλλιώς το
    συνδέει μόνο για όσο χρειάζεται, οπότε μετά το USB μπορεί να αφαιρεθεί με ασφάλεια.
    """
    others = [mount for mount in device["mounts"] if mount != MOUNT_POINT]
    if others:
        yield others[0]
        return
    if not device["mounts"]:
        os.makedirs(MOUNT_POINT, exist_ok=True)
        # Στα NTFS γράφει το ntfs-3g ή ο οδηγός ntfs3 του πυρήνα, που πρέπει να ζητηθεί με το όνομά του
        driver = ["-t", "ntfs3"] if device["fstype"] == "ntfs" and not shutil.which("mount.ntfs") else []
        run("mount", *driver, "-o", ",".join(("nosuid", "nodev", "noexec", *options)), device["path"], MOUNT_POINT)
    try:
        yield MOUNT_POINT
    finally:
        run("umount", MOUNT_POINT)


# ---------- Αντίγραφο ----------

def read_only(path):
    return sqlite3.connect(Path(path).absolute().as_uri() + "?mode=ro", uri=True, timeout=30)


def copy_database(target):
    """Αντιγράφει τη βάση με ασφάλεια, ακόμα κι αν γράφεται μέτρηση, και ελέγχει το αντίγραφο."""
    with closing(read_only(DB_PATH)) as source, closing(sqlite3.connect(target)) as copy:
        # Η βάση μένει κλειδωμένη όσο αντιγράφεται. Χωρίς αυτό θα περίμενε και το αργό USB.
        copy.execute("PRAGMA synchronous = OFF")
        copy.execute("PRAGMA journal_mode = OFF")
        source.backup(copy)
    with open(target, "rb+") as fh:
        os.fsync(fh.fileno())
        # Ο έλεγχος να διαβάσει το ίδιο το USB και όχι ό,τι έμεινε στη μνήμη
        os.posix_fadvise(fh.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
    with closing(read_only(target)) as copy:
        if copy.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise BackupError("Το αντίγραφο δεν πέρασε τον έλεγχο και δεν κρατήθηκε. Τα προηγούμενα αντίγραφα "
                              "δεν άλλαξαν. Μπορεί να έχει πρόβλημα το USB ή η βάση.")


def copy_extra_files(folder):
    """Αντιγράφει τα EXTRA_FILES που υπάρχουν και επιστρέφει τα ονόματά τους. Στο USB μένουν τα πιο πρόσφατα.

    Ό,τι λείπει ή έχει χαλάσει στο Pi δεν αντιγράφεται, ώστε να μη χαθεί το σωστό που έχει ήδη το USB.
    """
    copied = []
    for name, (source, mode) in EXTRA_FILES.items():
        try:
            data = Path(BASE_DIR, source).read_bytes()
            if name.endswith(".json"):
                json.loads(data)
        except FileNotFoundError:
            continue
        except (OSError, ValueError) as e:
            print(f"Το {source} δεν διαβάζεται και δεν αντιγράφηκε: {e}")
            continue
        if not data.strip():
            continue
        write_file(os.path.join(folder, name), data, mode)
        copied.append(name)
    return copied


def remove_old_copies(folder, newest):
    """Κρατάει ένα αντίγραφο για καθεμία από τις τελευταίες KEEP_DAYS ημέρες και ένα για κάθε μήνα.

    Η βάση μόνο μεγαλώνει. Αν ένα παλιό αντίγραφο είναι μεγαλύτερο από το καινούριο, έχει
    μετρήσεις που λείπουν πια από το Pi (π.χ. έγινε νέα εγκατάσταση), οπότε δεν σβήνεται.
    """
    days, months = {}, {}
    for name in sorted(os.listdir(folder)):
        match = COPY_NAME.fullmatch(name)
        if match:
            days[match[1]] = months[match[1][:7]] = name
    keep = {newest, *months.values(), *(days[day] for day in sorted(days)[-KEEP_DAYS:])}
    limit = os.path.getsize(os.path.join(folder, newest))
    for name in os.listdir(folder):
        path = os.path.join(folder, name)
        if COPY_NAME.fullmatch(name) and name not in keep and os.path.getsize(path) <= limit:
            os.remove(path)


def make_room(folder, size):
    """Αν δεν χωράει ένα αντίγραφο αυτού του μεγέθους, σβήνει τα πιο παλιά ώσπου να χωρέσει.

    Δεν σβήνει ποτέ άλλα αρχεία του USB, τα KEEP_ALWAYS πιο πρόσφατα αντίγραφα ή όσα είναι
    μεγαλύτερα από το καινούριο (δες remove_old_copies). Αν ούτε έτσι χωράει, δεν σβήνει τίποτα.
    """
    needed = size + 1_000_000      # λίγος χώρος και για τα υπόλοιπα αρχεία
    missing = needed - shutil.disk_usage(folder).free
    if missing <= 0:
        return
    old, freed = [], 0
    for name in sorted(filter(COPY_NAME.fullmatch, os.listdir(folder)))[:-KEEP_ALWAYS]:
        path = os.path.join(folder, name)
        if freed < missing and os.path.getsize(path) <= size:
            old.append(path)
            freed += os.path.getsize(path)
    if freed < missing:
        raise BackupError(f"Δεν χωράει το αντίγραφο ({size_text(size)}) στο USB, ούτε αν σβηστούν παλιά αντίγραφα. "
                          "Σβήσε άλλα αρχεία από το USB ή διάλεξε μεγαλύτερο.")
    for path in old:
        os.remove(path)
    print(f"Το USB γέμισε και σβήστηκαν τα πιο παλιά αντίγραφα: {', '.join(map(os.path.basename, old))}")


def make_backup(device):
    """Γράφει ένα νέο αντίγραφο στο USB και μετά σβήνει όσα παλιά δεν χρειάζονται."""
    if not os.path.exists(DB_PATH):
        raise BackupError(f"Δεν βρέθηκε η βάση: {DB_PATH}")
    with mounted(device) as usb:
        if os.statvfs(usb).f_flag & os.ST_RDONLY:
            raise BackupError("Το USB δέχεται μόνο ανάγνωση. Αν έχει διακόπτη προστασίας από εγγραφή, άλλαξέ "
                              "του θέση. Αλλιώς έλεγξέ το για σφάλματα σε υπολογιστή.")
        folder = os.path.join(usb, FOLDER)
        temporary = os.path.join(folder, "terrarium.db.tmp")
        try:
            os.makedirs(folder, exist_ok=True)
            if os.path.exists(temporary):      # έμεινε από προσπάθεια που διακόπηκε
                os.remove(temporary)
            size = os.path.getsize(DB_PATH)
            make_room(folder, size)
            copy_database(temporary)

            now = datetime.now()
            while os.path.exists(os.path.join(folder, name := f"terrarium_{now:%Y-%m-%d_%H-%M-%S}.db")):
                now += timedelta(seconds=1)
            os.rename(temporary, os.path.join(folder, name))
            remove_old_copies(folder, name)
            extra = copy_extra_files(folder)
            os.sync()
        except (BackupError, OSError, sqlite3.Error) as e:
            try:
                os.remove(temporary)
            except OSError:
                pass
            if isinstance(e, BackupError):
                raise
            raise BackupError(f"Το αντίγραφο δεν γράφτηκε στο USB: {e}")
    print(f"Το αντίγραφο αποθηκεύτηκε στο USB: {FOLDER}/{name} ({size_text(size)})")
    if extra:
        print(f"Στον ίδιο φάκελο αντιγράφηκαν: {', '.join(extra)}")


# ---------- Επιλογές ----------

FOR_BACKUPS = {
    "which": "Σε ποιο USB να αποθηκεύονται τα αντίγραφα;",
    "none": "Δεν βρέθηκε USB για αντίγραφα ασφαλείας.",
    "connect": "Θέλεις να συνδέσεις ένα USB τώρα, για να ρυθμιστούν;",
    "unusable": "Αλλιώς χρειάζεται format ως FAT32 ή exFAT σε υπολογιστή, που σβήνει όλα τα αρχεία του.",
    "zero": "Κανένα, έξοδος",
}


def choose_usb(text=FOR_BACKUPS, search=wait_for_usb):
    """Ρωτάει ποιο USB θα χρησιμοποιηθεί. Επιστρέφει None αν ο χρήστης δεν θέλει κανένα."""
    just_connected = False
    while True:
        usable, unusable = search(wait=0)
        if not usable and (just_connected or unusable):
            print("Ψάχνω για το USB…")
            usable, unusable = search(wait=USB_WAIT)
        for name in unusable:
            print(f"\nΔεν αναγνωρίστηκε η διαμόρφωση του {name}. Αν το σύνδεσες μόλις τώρα, κάνε νέα αναζήτηση. "
                  + text["unusable"])
        if not usable:
            print("\n" + text["none"])
            if not confirm(text["connect"]):
                return None
            input("Σύνδεσε το USB στο Raspberry Pi και πάτα Enter. ")
            just_connected = True
            continue
        just_connected = False

        print("\n" + text["which"])
        for number, device in enumerate(usable, 1):
            print(f"  {number}. {device['name']} ({device['path']})")
        print(f"  0. {text['zero']}")
        answer = input("Γράψε τον αριθμό, ή πάτα Enter για νέα αναζήτηση: ").strip()
        if answer == "0":
            return None
        if answer.isdecimal() and int(answer) <= len(usable):
            return usable[int(answer) - 1]
        if answer:
            print(f"Γράψε έναν αριθμό από το 0 έως το {len(usable)}.")


def check_installed():
    if not os.path.exists(f"/etc/systemd/system/{TIMER}"):
        raise BackupError("Λείπει η υπηρεσία των αντιγράφων. Τρέξε πρώτα: cd ~/terrarium-monitor && ./install.sh")


def start_using(device):
    """Γράφει το πρώτο αντίγραφο στο USB και, αν πετύχει, το κρατάει για τα αντίγραφα κάθε νύχτας."""
    make_backup(device)
    save_config({"uuid": device["uuid"], "name": device["name"], "last": f"{datetime.now():%Y-%m-%d %H:%M}"})
    run("systemctl", "enable", "--now", TIMER)


def connected(uuid):
    device = next((usb for usb in find_usb()[0] if usb["uuid"] == uuid), None)
    if not device:
        raise BackupError("Αυτό το USB δεν είναι πια συνδεδεμένο. Κάνε νέα αναζήτηση.")
    return device


def use(uuid):
    check_installed()
    start_using(connected(uuid))


def setup():
    check_installed()
    print(f"""
Αντίγραφα ασφαλείας σε USB

Κάθε νύχτα θα αντιγράφονται στο USB που θα διαλέξεις η βάση με τις μετρήσεις, η βαθμονόμηση
και το κλειδί του ThingSpeak. Μπαίνουν στον φάκελο {FOLDER} και τα υπόλοιπα αρχεία του
USB δεν πειράζονται. Το κλειδί δεν είναι κρυπτογραφημένο, οπότε φύλαξε το USB σε ασφαλές μέρος.""")
    while device := choose_usb():
        print(f"\nΓράφω το πρώτο αντίγραφο στο {device['name']}…")
        try:
            start_using(device)
        except BackupError as e:
            print(f"{e}\nΔοκίμασε ξανά ή διάλεξε άλλο USB.")
            continue
        print("Η ρύθμιση ολοκληρώθηκε. Από εδώ και πέρα γίνεται αντίγραφο κάθε νύχτα στις 03:30. "
              "Άφησε το USB συνδεδεμένο.")
        return
    print(f"Δεν άλλαξε τίποτα. Η ρύθμιση γίνεται όποτε θέλεις με την εντολή:\n  {COMMAND} setup")


def backup_now():
    config = load_config()
    if not config:
        raise BackupError(f"Δεν έχει οριστεί USB για τα αντίγραφα. Κάνε πρώτα τη ρύθμιση: {COMMAND} setup")
    device = next((usb for usb in wait_for_usb(config["uuid"])[0] if usb["uuid"] == config["uuid"]), None)
    if not device:
        raise BackupError(f"Δεν έγινε αντίγραφο, γιατί το USB δεν είναι συνδεδεμένο: {config['name']}")
    make_backup(device)
    save_config({**config, "last": f"{datetime.now():%Y-%m-%d %H:%M}"})


def show_status():
    config = load_config()
    if not config:
        print("\nΔεν έχει οριστεί USB για τα αντίγραφα.")
        return
    connected = any(device["uuid"] == config["uuid"] for device in find_usb()[0])
    state = lambda check, unit: subprocess.run(["systemctl", check, "--quiet", unit]).returncode == 0
    print("\nΑντίγραφα ασφαλείας")
    print(f"  USB:                 {config['name']}")
    print(f"  Συνδεδεμένο τώρα:    {'ναι' if connected else 'όχι'}")
    print(f"  Τελευταίο αντίγραφο: {config['last']}")
    print(f"  Αυτόματα:            {'κάθε νύχτα στις 03:30' if state('is-enabled', TIMER) else 'όχι'}")
    if state("is-failed", SERVICE):
        print(f"  ΠΡΟΣΟΧΗ: η τελευταία αυτόματη προσπάθεια απέτυχε. Δες γιατί: journalctl -u {SERVICE} -n 20")


def turn_off():
    run("systemctl", "disable", "--now", TIMER)
    if os.path.exists(CONFIG_FILE):
        os.remove(CONFIG_FILE)
    print("Τα αυτόματα αντίγραφα σταμάτησαν. Όσα υπάρχουν στο USB μένουν στη θέση τους.")


ACTIONS = {
    "setup":  ("Επιλογή USB", setup),
    "now":    ("Αντίγραφο τώρα", backup_now),
    "status": ("Κατάσταση", show_status),
    "off":    ("Απενεργοποίηση", turn_off),
}


def main():
    choice = sys.argv[1] if len(sys.argv) > 1 else None
    uuid = sys.argv[2] if choice == "use" and len(sys.argv) == 3 else None
    if choice and choice not in ACTIONS and not uuid:
        sys.exit(f"Άγνωστη επιλογή «{choice}». Διάλεξε: {', '.join(ACTIONS)}")
    if os.geteuid() != 0:
        sys.exit(f"Χρειάζονται δικαιώματα διαχειριστή. Τρέξε: {COMMAND}{' ' + choice if choice else ''}")
    only_one()

    if uuid:
        return use(uuid)
    if choice:
        return ACTIONS[choice][1]()
    names = list(ACTIONS)
    while True:
        print("\nΑντίγραφα ασφαλείας σε USB")
        for number, name in enumerate(names, 1):
            print(f"  {number}. {ACTIONS[name][0]}")
        print("  0. Έξοδος")
        answer = input("Επιλογή: ").strip()
        if answer == "0":
            return
        if answer.isdecimal() and int(answer) <= len(names):
            try:
                ACTIONS[names[int(answer) - 1]][1]()
            except BackupError as e:
                print(f"\n{e}")
        else:
            print(f"Γράψε έναν αριθμό από το 0 έως το {len(names)}.")


if __name__ == "__main__":
    try:
        main()
    except BackupError as e:
        sys.exit(str(e))
    except (KeyboardInterrupt, EOFError):
        print("\nΤο πρόγραμμα σταμάτησε.")
