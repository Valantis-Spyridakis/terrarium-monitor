import fcntl
import json
import sqlite3
import time
import os
import glob
import statistics
import urllib.parse
import urllib.request
from contextlib import closing
from datetime import datetime

# Paths: η βάση βρίσκεται στο database/ του project (ή όπου δείχνει το TERRARIUM_DB)
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH  = os.environ.get("TERRARIUM_DB", os.path.join(BASE_DIR, "database", "terrarium.db"))

# Arduino (USB Serial)
BAUD_RATE = 9600
SOIL_SAMPLES = 5   # πόσες μετρήσεις διαβάζονται· κρατάται η διάμεσος

# Βαθμονόμηση: τη γράφει το calibrate.py (δεν ανεβαίνει στο GitHub).
# Αν το αρχείο λείπει, ισχύει το ποσοστό που υπολογίζει το Arduino.
CALIBRATION_FILE = os.path.join(BASE_DIR, "calibration.json")

# ThingSpeak: το Write API Key μπαίνει στο αρχείο thingspeak.key (δεν ανεβαίνει στο GitHub).
# Αν το αρχείο λείπει, οι μετρήσεις απλώς δεν στέλνονται.
THINGSPEAK_KEY_FILE = os.path.join(BASE_DIR, "thingspeak.key")
THINGSPEAK_URL = "https://api.thingspeak.com/update"

INSERTS = {
    "scd30":   "INSERT INTO scd30_readings (timestamp, co2, temperature, humidity) VALUES (?, ?, ?, ?)",
    "tsl2591": "INSERT INTO tsl2591_readings (timestamp, lux, visible, infrared) VALUES (?, ?, ?, ?)",
    "soil":    "INSERT INTO soil_moisture_readings (timestamp, raw, percentage) VALUES (?, ?, ?)",
}


def lock_sensors(wait=False):
    """Δεσμεύει τους αισθητήρες, ώστε να μην τους διαβάζουν δύο προγράμματα μαζί.

    Επιστρέφει None αν τους χρησιμοποιεί ήδη άλλο πρόγραμμα. Η δέσμευση λύνεται μόνη της
    όταν τελειώσει το πρόγραμμα.
    """
    handle = open(__file__)
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
        return handle
    except BlockingIOError:
        handle.close()
        return None


def load_calibration():
    """Ό,τι έγραψε το calibrate.py, ή {} αν δεν έχει γίνει βαθμονόμηση."""
    try:
        with open(CALIBRATION_FILE) as fh:
            return json.load(fh)
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        print(f"Το calibration.json δεν διαβάζεται και αγνοείται: {e}")
        return {}


def soil_percent(raw, dry, wet):
    """Υγρασία εδάφους: στεγνός αισθητήρας = 0%, μέσα σε νερό = 100%."""
    return max(0, min(100, round(100 * (dry - raw) / (dry - wet))))


def read_scd30():
    try:
        from scd30_i2c import SCD30
        scd30 = SCD30()
        scd30.start_periodic_measurement()
        for _ in range(10):
            time.sleep(2)
            if scd30.get_data_ready():
                co2, temp, rh = scd30.read_measurement()
                return round(co2, 2), round(temp, 2), round(rh, 2)
        print("SCD30: δεν υπήρξαν δεδομένα μετά από αρκετές προσπάθειες")
        return None
    except Exception as e:
        print(f"SCD30 error: {e}")
        return None


def read_tsl2591():
    try:
        import board
        import adafruit_tsl2591
        i2c = board.I2C()
        sensor = adafruit_tsl2591.TSL2591(i2c)
        return round(sensor.lux, 2), sensor.visible, sensor.infrared
    except Exception as e:
        print(f"TSL2591 error: {e}")
        return None


def find_arduino_port():
    ports = sorted(glob.glob("/dev/ttyACM*") + glob.glob("/dev/ttyUSB*"))
    return ports[0] if ports else None


def read_soil_lines(port, count):
    """Διαβάζει έως count έγκυρες γραμμές 'raw,ποσοστό' από το Arduino, ως ζευγάρια αριθμών."""
    import serial
    pairs = []
    with serial.Serial(port, BAUD_RATE, timeout=3) as ser:
        time.sleep(2)             # το Arduino κάνει reset όταν ανοίγει η θύρα
        ser.reset_input_buffer()
        ser.readline()            # πετάμε την πρώτη (πιθανώς ημιτελή) γραμμή

        for _ in range(count * 3):
            line = ser.readline().decode(errors="ignore").strip()
            try:
                raw, pct = map(int, line.split(","))
            except ValueError:
                continue          # αγνοούμε ελλιπείς γραμμές
            pairs.append((raw, pct))
            if len(pairs) == count:
                break
    return pairs


def read_soil():
    """Επιστρέφει (raw, ποσοστό). Κρατάει τη διάμεσο από SOIL_SAMPLES μετρήσεις."""
    try:
        port = find_arduino_port()
        if not port:
            print("Soil: δεν βρέθηκε Arduino στα USB")
            return None

        pairs = read_soil_lines(port, SOIL_SAMPLES)
        if not pairs:
            print("Soil: δεν ελήφθησαν έγκυρα δεδομένα")
            return None

        raw = int(statistics.median(r for r, _ in pairs))
        calibration = load_calibration().get("soil")
        if calibration:
            return raw, soil_percent(raw, calibration["dry"], calibration["wet"])
        return raw, int(statistics.median(p for _, p in pairs))
    except Exception as e:
        print(f"Soil error: {e}")
        return None


def save_to_db(table, values):
    try:
        ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with closing(sqlite3.connect(DB_PATH)) as conn, conn:
            conn.execute(INSERTS[table], (ts, *values))
    except Exception as e:
        print(f"DB error [{table}]: {e}")


def send_to_thingspeak(fields):
    """Στέλνει τις τιμές (field1..field8) στο ThingSpeak. Οι αισθητήρες που απέτυχαν παραλείπονται."""
    if not fields:
        return
    try:
        with open(THINGSPEAK_KEY_FILE) as fh:
            key = fh.read().strip()
    except FileNotFoundError:
        return  # δεν έχει ρυθμιστεί ThingSpeak
    if not key:
        return
    try:
        body = urllib.parse.urlencode({"api_key": key, **fields}).encode()
        with urllib.request.urlopen(THINGSPEAK_URL, data=body, timeout=15) as resp:
            entry = resp.read().decode().strip()
        if entry == "0":
            print("ThingSpeak → απορρίφθηκε (λάθος κλειδί ή πολύ συχνή αποστολή)")
        else:
            print(f"ThingSpeak → εστάλη (εγγραφή {entry})")
    except Exception as e:
        print(f"ThingSpeak error: {e}")


def main():
    lock = lock_sensors()
    if not lock:
        print("Οι αισθητήρες χρησιμοποιούνται ήδη (π.χ. γίνεται βαθμονόμηση): η μέτρηση παραλείπεται.")
        return

    fields = {}

    # SCD30
    scd30_data = read_scd30()
    if scd30_data:
        co2, temp, rh = scd30_data
        save_to_db("scd30", (co2, temp, rh))
        fields.update(field1=co2, field2=temp, field3=rh)
        print(f"SCD30    → CO2: {co2} ppm | Temp: {temp}°C | Humidity: {rh}%")
    else:
        print("SCD30    → Αποτυχία ανάγνωσης")

    # TSL2591
    tsl_data = read_tsl2591()
    if tsl_data:
        lux, visible, infrared = tsl_data
        save_to_db("tsl2591", (lux, visible, infrared))
        fields.update(field4=lux, field5=visible, field6=infrared)
        print(f"TSL2591  → Lux: {lux} | Visible: {visible} | IR: {infrared}")
    else:
        print("TSL2591  → Αποτυχία ανάγνωσης")

    # Soil moisture (Arduino)
    soil_data = read_soil()
    if soil_data:
        raw, pct = soil_data
        save_to_db("soil", (raw, pct))
        fields.update(field7=raw, field8=pct)
        print(f"Soil     → Raw: {raw} | Υγρασία εδάφους: {pct}%")
    else:
        print("Soil     → Αποτυχία ανάγνωσης")

    send_to_thingspeak(fields)


if __name__ == "__main__":
    main()
