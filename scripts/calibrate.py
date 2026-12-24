"""Βαθμονόμηση των αισθητήρων, με οδηγίες βήμα-βήμα στο τερματικό.

    .venv/bin/python scripts/calibrate.py            μενού
    .venv/bin/python scripts/calibrate.py co2        κατευθείαν μία επιλογή:
                                                     co2, temperature, soil ή status

Όσο τρέχει, οι αυτόματες μετρήσεις παραλείπονται, ώστε να μη γραφτούν στη βάση τιμές
από το ανοιχτό παράθυρο ή από το ποτήρι με το νερό.

Τα ίδια βήματα δείχνει και η Διαχείριση του site. Τότε τρέχει με TERRARIUM_WEB=1: γράφει μία
γραμμή JSON για κάθε μήνυμα ή ερώτηση και διαβάζει μία γραμμή για κάθε απάντηση.
"""
import json
import os
import statistics
import sys
import time
from datetime import datetime

import terminal
from read_sensors import (CALIBRATION_FILE, find_arduino_port, load_calibration, lock_sensors,
                          read_soil_lines)

# CO₂
FRESH_AIR = 420          # ppm του καθαρού εξωτερικού αέρα. Το SCD30 δέχεται 400 έως 2000.
CO2_OK = 60              # ως τόσα ppm διαφορά, ο αισθητήρας θεωρείται σωστός
CO2_SUSPICIOUS = 1000    # από εδώ και πάνω, μάλλον ο αέρας δεν είναι καθαρός

# Πότε θεωρείται σταθερή μια τιμή του SCD30: κοιτάμε τα τελευταία 5 λεπτά
WINDOW = 150             # μετρήσεις (μία κάθε 2 δευτερόλεπτα)
TIME_LIMIT = 30 * 60     # δευτερόλεπτα

# Έδαφος
SOIL_LINES = 20          # μία κάθε μισό δευτερόλεπτο
SOIL_MIN_RANGE = 100     # ελάχιστη διαφορά ανάμεσα σε αέρα και νερό
SOIL_MAX_NOISE = 20      # μέγιστη διακύμανση όσο ο αισθητήρας μένει ακίνητος

# Εντολές του SCD30 που δεν έχει η βιβλιοθήκη scd30_i2c
CMD_INTERVAL = 0x4600
CMD_FORCED_RECALIBRATION = 0x5204


class CalibrationError(Exception):
    """Κάτι δεν πήγε καλά. Το μήνυμα εξηγεί στον χρήστη τι να κάνει."""


# ---------- Μηνύματα και ερωτήσεις, στο τερματικό ή στο site ----------

WEB = os.environ.get("TERRARIUM_WEB") == "1"


def send(**message):
    print(json.dumps(message, ensure_ascii=False), flush=True)


def ask(kind, question, prompt):
    if not WEB:
        return terminal.ask(prompt)
    send(ask=kind, text=question.strip())
    return input()


def say(text):
    send(say=text.strip()) if WEB else print(text)


def wait_ready(text="", prompt="Πάτα Enter όταν είναι έτοιμο. "):
    """Περιμένει να πει ο χρήστης ότι έκανε όσα γράφει το text."""
    ask("ready", text, f"{text} {prompt}".lstrip(" "))


def confirm(question):
    if not WEB:
        return terminal.confirm(question)
    return ask("confirm", question, "").strip().lower() in terminal.YES


def progress(seconds, text):
    """Η τωρινή τιμή, στην ίδια γραμμή, όσο περιμένουμε."""
    clock = f"{seconds // 60}:{seconds % 60:02d}"
    if WEB:
        send(progress=text, clock=clock)
    else:
        print(f"\r  {clock:>5}  {text}   ", end="", flush=True)


def end_progress():
    if not WEB:
        print()


def save_calibration(name, values):
    """Προσθέτει μια βαθμονόμηση στο calibration.json. Δεν αφήνει μισογραμμένο αρχείο αν κοπεί το ρεύμα."""
    data = load_calibration()
    data[name] = {**values, "date": datetime.now().strftime("%Y-%m-%d %H:%M")}
    temporary = CALIBRATION_FILE + ".tmp"
    with open(temporary, "w") as fh:
        json.dump(data, fh, indent=2)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(temporary, CALIBRATION_FILE)


# ---------- SCD30 ----------

def open_scd30():
    from scd30_i2c import SCD30
    try:
        scd = SCD30()
        interval = scd.get_measurement_interval()
        if interval != 2:     # ο κατασκευαστής ζητά μέτρηση κάθε 2 δευτερόλεπτα στη βαθμονόμηση
            scd._send_command(CMD_INTERVAL, 0, [2])
        scd.start_periodic_measurement()
        return scd
    except OSError as e:
        raise CalibrationError(f"Το SCD30 δεν απαντά ({e}). Έλεγξε τα καλώδια με την εντολή: i2cdetect -y 1")


def next_measurement(scd):
    """Η επόμενη μέτρηση (CO₂, θερμοκρασία, υγρασία). Ανέχεται στιγμιαία σφάλματα στο I2C."""
    for _ in range(60):
        time.sleep(0.5)
        try:
            if scd.get_data_ready():
                values = scd.read_measurement()
                if values and values[0] > 0:
                    return values
        except OSError:
            continue
    raise CalibrationError("Το SCD30 δεν στέλνει μετρήσεις. Έλεγξε τα καλώδια με την εντολή: i2cdetect -y 1")


def wait_until_stable(scd, index, label, drift, spread):
    """Περιμένει να σταθεροποιηθεί μια τιμή και επιστρέφει τον πρόσφατο μέσο όρο της.

    Σταθερή σημαίνει ότι στα τελευταία 5 λεπτά ο μέσος όρος άλλαξε λιγότερο από drift
    και καμία τιμή δεν ξέφυγε περισσότερο από spread.
    """
    say("Περιμένω να σταθεροποιηθεί η τιμή: τουλάχιστον 5 λεπτά, το πολύ 30." + ("" if WEB else " Διακοπή με Ctrl+C."))
    values, start = [], time.monotonic()
    while (elapsed := time.monotonic() - start) < TIME_LIMIT:
        values = (values + [next_measurement(scd)[index]])[-WINDOW:]
        progress(int(elapsed), label.format(values[-1]))
        if len(values) == WINDOW:
            older, newer = statistics.mean(values[:WINDOW // 2]), statistics.mean(values[WINDOW // 2:])
            if abs(newer - older) <= drift and max(values) - min(values) <= spread:
                end_progress()
                return newer
    end_progress()
    raise CalibrationError("Η τιμή δεν σταθεροποιήθηκε σε 30 λεπτά, γι' αυτό δεν έγινε βαθμονόμηση. "
                           "Δοκίμασε σε σημείο χωρίς ρεύματα αέρα και χωρίς ανθρώπους κοντά.")


def turn_off_auto_calibration(scd):
    """Κλείνει την αυτόματη βαθμονόμηση και επιβεβαιώνει ότι έκλεισε. Η ρύθμιση μένει και χωρίς ρεύμα."""
    scd.set_auto_self_calibration(False)
    time.sleep(0.1)
    if scd.get_auto_self_calibration_active() != 0:
        raise CalibrationError("Η αυτόματη βαθμονόμηση δεν έκλεισε. Τρέξε ξανά το πρόγραμμα.")
    say("Η αυτόματη βαθμονόμηση του SCD30 είναι πλέον κλειστή.")


def calibrate_co2():
    say(f"""
Βαθμονόμηση CO₂ (SCD30)

Ο αισθητήρας θα μάθει πόσο είναι τα {FRESH_AIR} ppm, δηλαδή ο καθαρός εξωτερικός αέρας.
  1. Βγάλε το σπιτάκι με τον αισθητήρα από το terrarium, χωρίς να αποσυνδέσεις τα καλώδια.
  2. Βάλ' το δίπλα σε ορθάνοιχτο παράθυρο, μακριά από ήλιο και βροχή.
  3. Απομακρύνσου: η αναπνοή έχει πολύ CO₂ και χαλάει τη βαθμονόμηση.
""")
    wait_ready()
    scd = open_scd30()
    before = wait_until_stable(scd, 0, "CO₂: {:.0f} ppm", drift=10, spread=80)
    say(f"Ο αισθητήρας δείχνει {before:.0f} ppm. Ο καθαρός αέρας έχει περίπου {FRESH_AIR} ppm.")

    if abs(before - FRESH_AIR) <= CO2_OK:
        say("Η διαφορά είναι μέσα στην ακρίβεια του αισθητήρα, άρα δεν χρειάζεται βαθμονόμηση.")
        if not confirm("Θέλεις να τον βαθμονομήσεις παρ' όλα αυτά;"):
            turn_off_auto_calibration(scd)
            return
    else:
        if before > CO2_SUSPICIOUS:
            say("ΠΡΟΣΟΧΗ: η τιμή είναι πολύ υψηλή για καθαρό αέρα. Συνέχισε μόνο αν είσαι σίγουρος "
                "ότι ο αισθητήρας βρίσκεται σε καθαρό αέρα.")
        if not confirm(f"Η αλλαγή μένει μόνιμα στον αισθητήρα. Να οριστεί η τιμή του σε {FRESH_AIR} ppm;"):
            say("Δεν έγινε βαθμονόμηση και δεν άλλαξε τίποτα.")
            return

    scd._send_command(CMD_FORCED_RECALIBRATION, 0, [FRESH_AIR])
    turn_off_auto_calibration(scd)
    after = statistics.mean([next_measurement(scd)[0] for _ in range(15)][5:])
    save_calibration("co2", {"reference": FRESH_AIR, "before": round(before), "after": round(after)})
    say(f"Τώρα ο αισθητήρας δείχνει {after:.0f} ppm.")
    if abs(after - FRESH_AIR) <= CO2_OK:
        say("Η βαθμονόμηση του CO₂ ολοκληρώθηκε.")
    else:
        say("ΠΡΟΣΟΧΗ: η τιμή δεν πλησίασε τα αναμενόμενα. Περίμενε λίγα λεπτά και επανάλαβε τη βαθμονόμηση.")


def calibrate_temperature():
    say("""
Βαθμονόμηση θερμοκρασίας (SCD30)

Τα ηλεκτρονικά ζεσταίνουν λίγο τον αισθητήρα, οπότε μπορεί να δείχνει μεγαλύτερη θερμοκρασία
από την πραγματική. Αυτό επηρεάζει και την υγρασία του αέρα. Χρειάζεσαι ένα αξιόπιστο θερμόμετρο.
  1. Βάλε το θερμόμετρο δίπλα στον αισθητήρα, χωρίς να τον ακουμπά.
  2. Άφησέ τα μακριά από ήλιο, καλοριφέρ και ρεύματα αέρα.
""")
    wait_ready()
    scd = open_scd30()
    measured = wait_until_stable(scd, 1, "Θερμοκρασία: {:.1f} °C", drift=0.1, spread=1)
    try:
        question = f"Ο αισθητήρας δείχνει {measured:.1f} °C. Τι δείχνει το θερμόμετρο;"
        real = float(ask("number", question, question + " ").replace(",", "."))
    except ValueError:
        raise CalibrationError("Δεν δόθηκε αριθμός, γι' αυτό δεν άλλαξε τίποτα.")

    old = scd.get_temperature_offset()
    if old is None:
        raise CalibrationError("Δεν διαβάστηκε η τωρινή διόρθωση θερμοκρασίας. Δοκίμασε ξανά.")
    new = round(measured + old - real, 2)
    if new < 0:
        raise CalibrationError("Ο αισθητήρας δείχνει μικρότερη θερμοκρασία από το θερμόμετρο και το SCD30 μπορεί να "
                               "διορθώσει μόνο προς τα κάτω. Δεν άλλαξε τίποτα. Έλεγξε το θερμόμετρο.")
    if new > 10:
        raise CalibrationError(f"Η διόρθωση θα ήταν {new:.1f} °C, που δεν είναι λογική. Δεν άλλαξε τίποτα. "
                               "Έλεγξε το θερμόμετρο.")
    if not confirm(f"Η διόρθωση θα αλλάξει από {old:.1f} σε {new:.1f} °C. Να αποθηκευτεί στον αισθητήρα;"):
        say("Δεν άλλαξε τίποτα.")
        return
    scd.set_temperature_offset(new)
    turn_off_auto_calibration(scd)
    save_calibration("temperature", {"offset": new, "measured": round(measured, 1), "real": real})
    say("Η βαθμονόμηση της θερμοκρασίας ολοκληρώθηκε. Η τιμή θα διορθωθεί σταδιακά, μέσα σε λίγα λεπτά.")


# ---------- Έδαφος ----------

def measure_soil(where):
    """Η τιμή raw του αισθητήρα εδάφους, αφού ελεγχθεί ότι είναι σταθερή."""
    port = find_arduino_port()
    if not port:
        raise CalibrationError("Δεν βρέθηκε Arduino στις θύρες USB. Έλεγξε το καλώδιο.")
    say("Μετρώ για 15 δευτερόλεπτα, κράτησέ τον ακίνητο…")
    raws = [raw for raw, _ in read_soil_lines(port, SOIL_LINES)]
    if len(raws) < SOIL_LINES:
        raise CalibrationError("Το Arduino δεν στέλνει αρκετές μετρήσεις. Έλεγξε ότι έχει το moisture.ino.")
    if max(raws) - min(raws) > SOIL_MAX_NOISE:
        raise CalibrationError(f"Η τιμή δεν ήταν σταθερή (από {min(raws)} έως {max(raws)}). Δεν άλλαξε τίποτα, δοκίμασε ξανά.")
    value = int(statistics.median(raws))
    say(f"  Τιμή {where}: {value}")
    return value


def calibrate_soil():
    say("""
Βαθμονόμηση υγρασίας εδάφους

Χρειάζεσαι ένα πανί και ένα ποτήρι νερό. Τα ηλεκτρονικά στο πάνω μέρος δεν πρέπει να βραχούν.
""")
    wait_ready("Βγάλε τον αισθητήρα από το χώμα, σκούπισέ τον να στεγνώσει καλά και κράτησέ τον στον αέρα.", "Πάτα Enter. ")
    dry = measure_soil("στον αέρα (0%)")
    wait_ready("Βάλε τον αισθητήρα στο νερό, μόνο μέχρι τη γραμμή που έχει τυπωμένη.", "Πάτα Enter. ")
    wet = measure_soil("στο νερό (100%)")
    if dry - wet < SOIL_MIN_RANGE:
        raise CalibrationError("Οι δύο τιμές είναι πολύ κοντά ή ανάποδα, γι' αυτό δεν άλλαξε τίποτα. "
                               "Έλεγξε τα καλώδια AOUT, VCC και GND.")
    save_calibration("soil", {"dry": dry, "wet": wet})
    say("Η βαθμονόμηση του εδάφους ολοκληρώθηκε. Ισχύει από την επόμενη μέτρηση.")


# ---------- Κατάσταση και μενού ----------

def show_status():
    done = load_calibration()
    when = lambda name: done.get(name, {}).get("date", "δεν έχει γίνει")
    print("\nΚατάσταση βαθμονόμησης")
    print(f"  CO₂:             {when('co2')}")
    print(f"  Θερμοκρασία:     {when('temperature')}")
    soil = done.get("soil")
    print(f"  Έδαφος:          {when('soil')}" + (f" (αέρας {soil['dry']}, νερό {soil['wet']})" if soil
                                                  else ", ισχύουν οι τιμές του moisture.ino"))
    print("  Φως (TSL2591):   δεν χρειάζεται, δεν έχει ρύθμιση βαθμονόμησης")
    try:
        from scd30_i2c import SCD30
        scd = SCD30()
        state = {0: "κλειστή", 1: "ανοιχτή"}.get(scd.get_auto_self_calibration_active(), "δεν διαβάστηκε")
        print(f"  Αυτόματη βαθμονόμηση του SCD30: {state}")
    except (ImportError, OSError) as e:
        print(f"  Αυτόματη βαθμονόμηση του SCD30: ο αισθητήρας δεν απαντά ({e})")


ACTIONS = {
    "co2":         ("CO₂ (SCD30), σε καθαρό αέρα", calibrate_co2),
    "temperature": ("Θερμοκρασία (SCD30), με δεύτερο θερμόμετρο", calibrate_temperature),
    "soil":        ("Υγρασία εδάφους, στον αέρα και σε νερό", calibrate_soil),
    "status":      ("Κατάσταση βαθμονόμησης", show_status),
}


def run(name):
    try:
        ACTIONS[name][1]()
    except (CalibrationError, OSError) as e:
        send(error=str(e)) if WEB else print(f"\n{e}")
    if name != "status":
        ask("ready", "Βάλε τον αισθητήρα ξανά στη θέση του, για να συνεχιστούν οι αυτόματες μετρήσεις.",
            "\nΒάλε τον αισθητήρα ξανά στη θέση του και πάτα Enter, για να συνεχιστούν οι αυτόματες μετρήσεις. ")


def main():
    choice = sys.argv[1] if len(sys.argv) > 1 else None
    if choice and choice not in ACTIONS:
        sys.exit(f"Άγνωστη επιλογή «{choice}». Διάλεξε: {', '.join(ACTIONS)}")

    lock = lock_sensors()
    if not lock:
        say("Γίνεται μέτρηση αυτή τη στιγμή. Περιμένω να τελειώσει…")
        lock = lock_sensors(wait=True)

    if choice:
        return run(choice)
    names = list(ACTIONS)
    while True:
        print("\nΒαθμονόμηση αισθητήρων")
        for number, name in enumerate(names, 1):
            print(f"  {number}. {ACTIONS[name][0]}")
        print("  0. Έξοδος")
        answer = terminal.ask("Επιλογή: ").strip()
        if answer == "0":
            return
        if answer.isdigit() and int(answer) <= len(names):
            run(names[int(answer) - 1])
        else:
            print(f"Γράψε έναν αριθμό από το 0 έως το {len(names)}.")


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print("\nΤο πρόγραμμα σταμάτησε πριν ολοκληρωθεί η βαθμονόμηση.")
