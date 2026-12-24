#!/usr/bin/env bash
# Στήνει το terrarium σε ένα καινούριο Raspberry Pi.
#
# Χρήση (μέσα στον φάκελο του project):
#   ./install.sh              όλα, με μέτρηση κάθε 15 λεπτά
#   READ_EVERY=10min ./install.sh   μέτρηση κάθε 10 λεπτά (ισχύει και στις επόμενες εκτελέσεις)
#   AUTO_UPDATE=1 ./install.sh      + αυτόματη ενημέρωση από το GitHub κάθε νύχτα
#   AUTO_UPDATE=0 ./install.sh      απενεργοποίηση της αυτόματης ενημέρωσης
#
# Μπορείς να το ξανατρέξεις όσες φορές θέλεις: δεν σβήνει τη βάση.
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
USER_NAME="${SUDO_USER:-$USER}"
# Αν δεν οριστούν τα READ_EVERY και AUTO_UPDATE, κρατάει ό,τι ίσχυε ήδη στο Pi.
READ_EVERY="${READ_EVERY:-$(sed -n 's/^OnUnitActiveSec=//p' /etc/systemd/system/terrarium-read.timer 2>/dev/null || true)}"
READ_EVERY="${READ_EVERY:-15min}"
if [[ -z "${AUTO_UPDATE:-}" ]]; then
  AUTO_UPDATE=0
  systemctl is-enabled --quiet terrarium-update.timer 2>/dev/null && AUTO_UPDATE=1
fi

if [[ "$USER_NAME" == "root" ]]; then
  echo "Τρέξε το ως κανονικός χρήστης (χωρίς sudo): ./install.sh" >&2
  exit 1
fi

echo "==> 1/6 Πακέτα συστήματος"
sudo apt-get update
sudo apt-get install -y python3-venv python3-pip i2c-tools sqlite3

echo "==> 2/6 Ενεργοποίηση I2C"
if command -v raspi-config >/dev/null; then
  sudo raspi-config nonint do_i2c 0
else
  echo "   (δεν βρέθηκε raspi-config: ενεργοποίησε το I2C με το χέρι)"
fi

echo "==> 3/6 Δικαιώματα για I2C και USB (Arduino)"
sudo usermod -aG i2c,dialout "$USER_NAME"

echo "==> 4/6 Python περιβάλλον (.venv) και βιβλιοθήκες"
python3 -m venv "$DIR/.venv"
"$DIR/.venv/bin/pip" install --upgrade pip
"$DIR/.venv/bin/pip" install -r "$DIR/requirements.txt"

echo "==> 5/6 Βάση δεδομένων"
"$DIR/.venv/bin/python" "$DIR/scripts/setup_db.py"

# Μόνο σε νέα εγκατάσταση, όσο η βάση δεν έχει καμία μέτρηση. Αργότερα γίνεται από τη Διαχείριση του site.
MEASURED="$(sqlite3 "$DIR/database/terrarium.db" "SELECT EXISTS (SELECT 1 FROM scd30_readings)
  OR EXISTS (SELECT 1 FROM tsl2591_readings) OR EXISTS (SELECT 1 FROM soil_moisture_readings)" || true)"
if [[ -t 0 && "$MEASURED" == 0 ]]; then
  echo "==> Παλιές μετρήσεις από USB (προαιρετικό)"
  sudo "$DIR/.venv/bin/python" "$DIR/scripts/restore.py" \
    || echo "   Η επαναφορά δεν ολοκληρώθηκε. Μπορεί να γίνει αργότερα από τη Διαχείριση του site."
fi

echo "==> ThingSpeak (προαιρετικό)"
KEY_FILE="$DIR/thingspeak.key"
if [[ -s "$KEY_FILE" ]]; then
  echo "   Υπάρχει ήδη κλειδί ThingSpeak."
elif [[ -t 0 ]]; then
  read -rsp "   Επικόλλησε το Write API Key του ThingSpeak (ή Enter για παράλειψη): " TS_KEY; echo
  if [[ -n "$TS_KEY" ]]; then
    (umask 077; printf '%s\n' "$TS_KEY" > "$KEY_FILE")
    echo "   Αποθηκεύτηκε."
  fi
fi

echo "==> 6/6 Αυτόματη εκκίνηση (systemd)"
if [[ "$AUTO_UPDATE" == 1 ]]; then
  sudo "$DIR/scripts/install_units.sh" "$USER_NAME" "$READ_EVERY" auto
  echo "   Αυτόματη ενημέρωση από το GitHub: ενεργή (κάθε νύχτα ~04:00)"
else
  sudo "$DIR/scripts/install_units.sh" "$USER_NAME" "$READ_EVERY"
fi
echo "   Μέτρηση κάθε $READ_EVERY"

echo "==> Αντίγραφα ασφαλείας σε USB (προαιρετικό)"
if [[ -s "$DIR/backup.json" ]]; then
  echo "   Υπάρχει ήδη ρύθμιση."
elif [[ -t 0 ]]; then
  sudo "$DIR/.venv/bin/python" "$DIR/scripts/backup.py" setup \
    || echo "   Η ρύθμιση των αντιγράφων δεν ολοκληρώθηκε. Η υπόλοιπη εγκατάσταση είναι εντάξει."
fi

echo "==> Διαχείριση από το site (προαιρετικό)"
if [[ -s "$DIR/admin.json" ]]; then
  echo "   Υπάρχει ήδη κωδικός."
elif [[ -t 0 ]]; then
  "$DIR/.venv/bin/python" "$DIR/scripts/set_code.py"
fi

IP="$(hostname -I | awk '{print $1}')"
echo
echo "Έτοιμο! Το site: http://$IP:5000"
echo "Κάνε μία επανεκκίνηση (sudo reboot) ώστε να ισχύσουν το I2C και τα δικαιώματα."
