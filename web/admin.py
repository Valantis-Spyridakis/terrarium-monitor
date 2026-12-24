"""Η Διαχείριση του site: μέτρηση, αντίγραφα, ενημέρωση και ρυθμίσεις χωρίς τερματικό.

Ανοίγει με κωδικό, που ορίζεται στο Pi με το scripts/set_code.py. Στο admin.json αποθηκεύεται
μόνο ένα αποτύπωμα (hash) του κωδικού, από το οποίο δεν βγαίνει ο ίδιος ο κωδικός.

Όσα χρειάζονται δικαιώματα διαχειριστή τα κάνει το scripts/manage.py. Οι εργασίες που κρατούν
ώρα τρέχουν μία τη φορά στο παρασκήνιο και η σελίδα ρωτάει πώς πάνε (/api/admin/job).
"""
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
from urllib.parse import urlsplit

from flask import Blueprint, abort, jsonify, request
from itsdangerous import BadSignature, URLSafeTimedSerializer

import settings
from settings import BASE_DIR, SettingsError, write_file

CODE_FILE = os.path.join(BASE_DIR, "admin.json")
KEY_FILE = os.path.join(BASE_DIR, "thingspeak.key")
CALIBRATION_FILE = os.path.join(BASE_DIR, "calibration.json")
FETCH_FILE = os.path.join(BASE_DIR, ".git", "FETCH_HEAD")      # αλλάζει σε κάθε έλεγχο για ενημέρωση
SOCKET = "/run/terrarium-manage.sock"

COOKIE = "terrarium_admin"
IDLE = 30 * 60            # μετά από τόση ώρα χωρίς χρήση, ζητάει ξανά τον κωδικό (δευτερόλεπτα)
LONGEST = 8 * 60 * 60     # το ίδιο μετά από τόση ώρα συνολικά, ακόμα κι αν χρησιμοποιείται συνέχεια
ROUNDS = 200_000          # πόσο αργά υπολογίζεται το αποτύπωμα, ώστε να μη δοκιμάζονται γρήγορα πολλοί κωδικοί
MIN_CODE = 8
# Ό,τι μένει από τον κωδικό χωρίς αριθμούς και σύμβολα δεν πρέπει να είναι μία από αυτές τις λέξεις
COMMON = {"terrarium", "raspberry", "raspberrypi", "password", "qwerty", "qwertyuiop", "admin", "administrator",
          "school", "sxoleio", "σχολειο", "σχολείο", "kodikos", "κωδικος", "κωδικός", "diaxeirisi", "διαχειριση", "διαχείριση"}
TRIES, LOCKED = 5, 5 * 60      # μετά από τόσους λάθος κωδικούς, η ίδια συσκευή περιμένει 5 λεπτά
NO_ANSWER = 15 * 60       # αν κλείσει η σελίδα στη μέση μιας βαθμονόμησης, σταματάει μετά από τόση ώρα

bp = Blueprint("admin", __name__, url_prefix="/api/admin")


class AdminError(Exception):
    """Δεν έγινε αυτό που ζητήθηκε. Το μήνυμα το βλέπει ο χρήστης."""


def log(text):
    """Γράφεται στο log του site και εμφανίζεται στο «Τι έγινε πρόσφατα»."""
    print(f"Διαχείριση: {text}", flush=True)


# ---------- Κωδικός ----------

def digest(code, salt):
    return hashlib.pbkdf2_hmac("sha256", code.encode(), bytes.fromhex(salt), ROUNDS).hex()


def load_code():
    try:
        with open(CODE_FILE) as fh:
            data = json.load(fh)
        return data if {"salt", "hash", "secret"} <= data.keys() else None
    except (OSError, ValueError, AttributeError):
        return None


def save_code(code):
    """Αποθηκεύει νέο κωδικό. Αλλάζει και το secret, οπότε όσοι είχαν μπει πρέπει να ξαναμπούν."""
    salt = secrets.token_hex(16)
    write_file(CODE_FILE, json.dumps({"salt": salt, "hash": digest(code, salt), "secret": secrets.token_hex(32)}) + "\n", 0o600)


def weakness(code):
    """Γιατί ένας νέος κωδικός βρίσκεται εύκολα, ή None αν είναι εντάξει."""
    if len(code) < MIN_CODE:
        return f"Είναι πολύ μικρός. Χρειάζονται τουλάχιστον {MIN_CODE} χαρακτήρες."
    if not any(map(str.isalpha, code)):
        return "Έχει μόνο αριθμούς ή σύμβολα. Βάλε και γράμματα."
    if len(set(code)) < 4 or re.sub(r"[\W\d_]", "", code.lower()) in COMMON:
        return "Είναι από τους πρώτους που θα δοκίμαζε κάποιος. Διάλεξε κάτι λιγότερο προφανές."
    return None


_tries = {}      # διεύθυνση συσκευής -> [λάθος κωδικοί, πότε έγινε ο τελευταίος]
_tries_lock = threading.Lock()


def seconds_to_wait(address):
    count, last = _tries.get(address, (0, 0))
    return max(0, math.ceil(last + LOCKED - time.monotonic())) if count >= TRIES else 0


def signer(data):
    return URLSafeTimedSerializer(data["secret"], salt="terrarium-admin")


_closed = {}     # όσες συνδέσεις έκλεισαν με το «Κλείδωμα»: αριθμός -> πότε είχαν ανοίξει


def session():
    """Η σύνδεση αυτού του browser, ως [αριθμός, πότε δόθηκε ο κωδικός], ή None αν δεν ισχύει."""
    data, token = load_code(), request.cookies.get(COOKIE)
    if not data or not token:
        return None
    try:
        number, started = signer(data).loads(token, max_age=IDLE)
    except (BadSignature, TypeError):      # TypeError: cookie από παλιότερη έκδοση
        return None
    return None if number in _closed or time.time() - started > LONGEST else [number, started]


def set_cookie(resp, current):
    """Η σύνδεση μένει στον browser και όχι στη μνήμη του Pi, ώστε να αντέχει την επανεκκίνηση του site."""
    data = load_code()
    if data and current:
        resp.set_cookie(COOKIE, signer(data).dumps(current), httponly=True, samesite="Strict", path=bp.url_prefix)
    return resp


@bp.before_request
def guard():
    if request.method == "POST":
        # Μια άλλη ιστοσελίδα δεν μπορεί να στείλει εντολές από τον browser κάποιου που έχει συνδεθεί
        origin = request.headers.get("Origin")
        if not request.is_json or (origin and urlsplit(origin).netloc != request.host):
            abort(403)
        if not isinstance(request.get_json(silent=True), dict):
            abort(400)
    if request.endpoint not in ("admin.state", "admin.login") and not session():
        return jsonify(error="Η σύνδεση έληξε. Γράψε ξανά τον κωδικό.", locked=True), 401


@bp.after_request
def after(resp):
    resp.headers["Cache-Control"] = "no-store"
    if resp.status_code == 200 and request.endpoint not in ("admin.state", "admin.login", "admin.logout"):
        set_cookie(resp, session())      # όσο χρησιμοποιείται, η σύνδεση ανανεώνεται
    return resp


@bp.errorhandler(AdminError)
@bp.errorhandler(SettingsError)
def refused(e):
    return jsonify(error=str(e)), 409


@bp.route("/state")
def state():
    return jsonify(code=bool(load_code()), open=bool(session()))


@bp.route("/login", methods=["POST"])
def login():
    data, address = load_code(), request.remote_addr
    if not data:
        raise AdminError("Δεν έχει οριστεί κωδικός.")
    with _tries_lock:      # ένας έλεγχος τη φορά, ώστε οι πολλές προσπάθειες μαζί να μη βαραίνουν το Pi
        wait = seconds_to_wait(address)
        if not wait:
            for old in [a for a, (_, last) in _tries.items() if time.monotonic() - last > LOCKED]:
                del _tries[old]
            if hmac.compare_digest(digest(str(request.json.get("code", "")), data["salt"]), data["hash"]):
                _tries.pop(address, None)
                return set_cookie(jsonify(ok=True), [secrets.token_hex(8), int(time.time())])
            _tries[address] = (_tries.get(address, (0, 0))[0] + 1, time.monotonic())
            wait = seconds_to_wait(address)
            if wait:
                log(f"{TRIES} λάθος κωδικοί από τη συσκευή {address}")
    if wait:
        minutes = math.ceil(wait / 60)
        raise AdminError(f"Δόθηκαν πολλοί λάθος κωδικοί. Δοκίμασε ξανά σε {minutes} {'λεπτό' if minutes == 1 else 'λεπτά'}.")
    raise AdminError("Ο κωδικός δεν είναι σωστός.")


@bp.route("/logout", methods=["POST"])
def logout():
    # Το cookie σβήνεται από τον browser, αλλά κάποιος μπορεί να έχει κρατήσει αντίγραφό του
    number, started = session()
    for old in [n for n, opened in _closed.items() if time.time() - opened > LONGEST]:
        del _closed[old]
    _closed[number] = started
    resp = jsonify(ok=True)
    resp.delete_cookie(COOKIE, path=bp.url_prefix)
    return resp


# ---------- Εργασίες με δικαιώματα διαχειριστή ----------

def manage(do, **details):
    """Ζητάει μια εργασία από το scripts/manage.py και περιμένει την απάντηση."""
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
            conn.connect(SOCKET)
            conn.sendall(json.dumps({"do": do, **details}).encode() + b"\n")
            answer = b""
            while part := conn.recv(65536):
                answer += part
        answer = json.loads(answer)
    except (FileNotFoundError, ConnectionRefusedError, PermissionError):
        raise AdminError("Λείπει η υπηρεσία της Διαχείρισης. Τρέξε στο Pi: cd ~/terrarium-monitor && ./install.sh")
    except (OSError, ValueError):
        raise AdminError("Η εργασία σταμάτησε από σφάλμα. Δες γιατί με: journalctl -u 'terrarium-manage@*' -n 30")
    if "error" in answer:
        raise AdminError(answer["error"])
    return answer


# ---------- Εργασίες στο παρασκήνιο ----------

class Job:
    """Μία εργασία που τρέχει στο παρασκήνιο. Η τελευταία μένει στη μνήμη, για να φαίνεται το αποτέλεσμα."""

    def __init__(self, do, work, details=None):
        self.id, self.do, self.work, self.details = secrets.token_hex(4), do, work, details or {}
        self.state, self.text, self.data = "running", "", {}
        # Μόνο για τη βαθμονόμηση: τι έγραψε το βήμα, τι ρωτάει και πού βρίσκεται η αναμονή
        self.lines, self.question, self.progress, self.process = [], None, None, None
        self.seen = time.monotonic()

    def run(self):
        try:
            self.state, self.text = self.work(self)
        except AdminError as e:
            self.state, self.text = "failed", str(e)
        except Exception as e:
            self.state, self.text = "failed", f"Η εργασία σταμάτησε από σφάλμα: {e}"
        self.question = self.progress = self.process = None

    def public(self):
        return {k: getattr(self, k) for k in ("id", "do", "state", "text", "data", "lines", "question", "progress")}


_job = None
_job_lock = threading.Lock()


def do_read(job):
    event = manage("read")
    return ("done" if event["ok"] else "failed"), f"Μέτρηση: {event['text']}."


def do_backup(job):
    event = manage("backup")
    return ("done", "Η βάση γράφτηκε στο USB.") if event["ok"] else ("failed", event["text"][:1].upper() + event["text"][1:])


def do_usb(job):
    job.data = manage("usb")
    return "done", ""


def do_use_usb(job):
    manage("use_usb", uuid=job.details.get("uuid"))
    log("επιλέχθηκε USB για τα αντίγραφα")
    return "done", "Γράφτηκε το πρώτο αντίγραφο. Από εδώ και πέρα γίνεται ένα κάθε νύχτα στις 03:30. Άφησε το USB συνδεδεμένο."


def do_stop_backups(job):
    manage("stop_backups")
    log("τα αυτόματα αντίγραφα σταμάτησαν")
    return "done", "Τα αυτόματα αντίγραφα σταμάτησαν. Όσα υπάρχουν στο USB μένουν στη θέση τους."


def do_find_copies(job):
    job.data = manage("find_copies")
    return "done", ""


def do_restore(job):
    text = manage("restore", uuid=job.details.get("uuid"))["text"]
    log("επαναφορά από USB")
    return "done", text


def do_check_update(job):
    job.data = manage("check_update")
    return "done", ""


def do_update(job):
    event = manage("update")
    return ("done" if event["ok"] else "failed"), f"Ενημέρωση: {event['text']}."


CALIBRATIONS = {"co2": "CO₂", "temperature": "θερμοκρασία", "soil": "υγρασία εδάφους"}


def do_calibrate(job):
    """Τρέχει το scripts/calibrate.py, που στέλνει μία γραμμή JSON για κάθε μήνυμα ή ερώτηση."""
    name = job.details.get("sensor")
    if name not in CALIBRATIONS:
        raise AdminError("Αυτή η βαθμονόμηση δεν υπάρχει.")
    job.process = process = subprocess.Popen(
        [sys.executable, os.path.join(BASE_DIR, "scripts", "calibrate.py"), name], cwd=BASE_DIR, text=True, encoding="utf-8",
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, env={**os.environ, "TERRARIUM_WEB": "1", "PYTHONIOENCODING": "utf-8"})
    threading.Thread(target=stop_if_forgotten, args=(job, process), daemon=True).start()
    error, last = None, ""
    for line in process.stdout:
        try:
            message = json.loads(line)
        except ValueError:
            continue      # κάτι που τύπωσε μια βιβλιοθήκη
        if "say" in message:
            last = message["say"]
            job.lines = job.lines + [last]
        elif "progress" in message:
            job.progress = message
        elif "error" in message:
            error = message["error"]
            job.lines, job.progress = job.lines + [error], None
        elif "ask" in message:
            job.progress, job.question = None, {"kind": message["ask"], "text": message["text"]}
    if process.wait():
        return "stopped", "Η βαθμονόμηση σταμάτησε πριν τελειώσει. Βάλε τον αισθητήρα ξανά στη θέση του."
    log(f"βαθμονόμηση, {CALIBRATIONS[name]}: " + ("δεν ολοκληρώθηκε" if error else "τελείωσε"))
    return ("failed", error) if error else ("done", last)


def stop_if_forgotten(job, process):
    """Όσο γίνεται βαθμονόμηση, οι μετρήσεις παραλείπονται. Αν κανείς δεν απαντά πια, τη σταματάει."""
    while process.poll() is None:
        time.sleep(5)
        if job.question and time.monotonic() - job.seen > NO_ANSWER:
            process.terminate()


JOBS = {
    "read": do_read, "backup": do_backup, "usb": do_usb, "use_usb": do_use_usb, "stop_backups": do_stop_backups,
    "find_copies": do_find_copies, "restore": do_restore,
    "check_update": do_check_update, "update": do_update, "calibrate": do_calibrate,
}


@bp.route("/run", methods=["POST"])
def run_job():
    global _job
    do = request.json.get("do")
    if do not in JOBS:
        abort(400)
    with _job_lock:
        if _job and _job.state == "running":
            raise AdminError("Γίνεται ήδη μια άλλη εργασία. Περίμενε να τελειώσει.")
        _job = Job(do, JOBS[do], request.json)
        threading.Thread(target=_job.run, daemon=True).start()
    return jsonify(_job.public())


@bp.route("/job")
def job_status():
    if not _job:
        return jsonify(None)
    _job.seen = time.monotonic()
    return jsonify(_job.public())


@bp.route("/answer", methods=["POST"])
def answer():
    """Απάντηση σε ερώτηση της βαθμονόμησης, ή διακοπή της."""
    job, text = _job, str(request.json.get("text", ""))[:40].replace("\n", " ")
    process = job and job.process
    if not process or request.json.get("id") != job.id:
        raise AdminError("Η βαθμονόμηση έχει ήδη τελειώσει.")
    if request.json.get("stop"):
        process.terminate()
    elif job.question:
        job.question, job.lines, job.seen = None, [], time.monotonic()
        try:
            process.stdin.write(text + "\n")
            process.stdin.flush()
        except OSError:
            raise AdminError("Η βαθμονόμηση έχει ήδη τελειώσει.")
    return jsonify(job.public())


# ---------- Κατάσταση και ρυθμίσεις ----------

def file_time(path):
    try:
        return int(os.path.getmtime(path))
    except OSError:
        return None


def calibrations():
    """Πότε έγινε κάθε βαθμονόμηση."""
    try:
        with open(CALIBRATION_FILE) as fh:
            data = json.load(fh)
        return {name: data.get(name, {}).get("date") for name in CALIBRATIONS}
    except (OSError, ValueError, AttributeError):
        return {}


@bp.route("/status")
def status():
    return jsonify(
        **manage("status"),
        now=int(time.time()),
        checked=file_time(FETCH_FILE),
        key=bool(file_time(KEY_FILE)) and os.path.getsize(KEY_FILE) > 1,
        calibrated=calibrations(),
        limits=settings.limits(),
        own_limits="limits" in settings.load(),
        job=_job.public() if _job else None,
    )


def save_interval(minutes):
    manage("interval", minutes=minutes)
    log(f"μέτρηση κάθε {minutes} λεπτά")


def save_auto_update(on):
    manage("auto_update", on=on is True)
    log(f"αυτόματη ενημέρωση: {'ναι' if on is True else 'όχι'}")


def save_limits(limits):
    settings.save_limits(limits)
    log("άλλαξαν τα όρια" if limits else "ισχύουν ξανά τα αρχικά όρια")


def save_key(key):
    if key is None:
        if os.path.exists(KEY_FILE):
            os.remove(KEY_FILE)
        log("αφαιρέθηκε το κλειδί του ThingSpeak")
        return
    if not re.fullmatch(r"[A-Za-z0-9]{16}", str(key).strip()):
        raise AdminError("Το Write API Key έχει 16 λατινικά γράμματα και αριθμούς. Αντέγραψέ το ξανά από το ThingSpeak.")
    write_file(KEY_FILE, str(key).strip() + "\n", 0o600)
    log("άλλαξε το κλειδί του ThingSpeak")


SETTINGS = {"interval": save_interval, "auto_update": save_auto_update, "limits": save_limits, "key": save_key}


@bp.route("/settings", methods=["POST"])
def save_setting():
    if len(request.json) != 1 or not request.json.keys() <= SETTINGS.keys():
        abort(400)
    (name, value), = request.json.items()
    SETTINGS[name](value)
    return jsonify(limits=settings.limits())


@bp.route("/power", methods=["POST"])
def power():
    do = request.json.get("do")
    if do not in ("reboot", "poweroff"):
        abort(400)
    if _job and _job.state == "running":
        raise AdminError("Γίνεται μια άλλη εργασία. Περίμενε να τελειώσει.")
    manage(do)
    log("επανεκκίνηση του Pi" if do == "reboot" else "σβήσιμο του Pi")
    return jsonify(ok=True)
