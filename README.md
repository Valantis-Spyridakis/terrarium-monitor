# terrarium-monitor
Smart terrarium monitoring and data logging with Arduino and Raspberry Pi.

Μετράει CO₂, θερμοκρασία και υγρασία αέρα (SCD30), φως (TSL2591) και υγρασία
εδάφους (χωρητικός αισθητήρας, capacitive, μέσω Arduino), τα αποθηκεύει σε βάση SQLite,
και τα δείχνει σε ιστοσελίδα pixel art: ένα ζωντανό τεράριουμ που αλλάζει μαζί
με τις μετρήσεις.

Το τεράριουμ είναι σφραγισμένο: δεν θέλει πότισμα, γιατί το νερό ανακυκλώνεται.

![Η αρχική σελίδα του site](docs/images/site-home.png)

![Το τεράριουμ με τους αισθητήρες](docs/images/terrarium.jpg)

Αναλυτική τεκμηρίωση (υλικά, συνδεσμολογία, βάση, site, ThingSpeak,
αντιμετώπιση προβλημάτων): [docs/DOCUMENTATION.md](docs/DOCUMENTATION.md)

## Η κατασκευή

| | | |
|---|---|---|
| <img src="docs/images/sensors-inside.jpg" width="260" alt="Το σπιτάκι των αισθητήρων μέσα στο τεράριουμ"> | <img src="docs/images/arduino-and-breadboard.jpg" width="260" alt="Arduino και breadboard πάνω στο καπάκι"> | <img src="docs/images/scd30-enclosure.jpg" width="260" alt="Ο SCD30 στο σπιτάκι"> |
| Το σπιτάκι με τους αισθητήρες αέρα και φωτός, πάνω στον κορμό | Arduino Uno και breadboard με T-Cobbler στο καπάκι | Το σπιτάκι (3D εκτύπωση): κάτω ο SCD30, με σχισμές αερισμού |
| <img src="docs/images/tsl2591-enclosure-back.jpg" width="260" alt="Ο TSL2591 από πίσω"> | <img src="docs/images/tsl2591-enclosure-window.jpg" width="260" alt="Το παράθυρο του TSL2591"> | |
| Ο TSL2591X βιδωμένος στη σκεπή, από κάτω | Η σκεπή από πάνω: το παράθυρο του αισθητήρα φωτός, σφραγισμένο με κόλλα | |

## Το site

| | | |
|---|---|---|
| <img src="docs/images/site-charts.png" width="380" alt="Γραφήματα στο θέμα Νύχτα"> | <img src="docs/images/site-phone.png" width="170" alt="Το site στο κινητό"> | <img src="docs/images/site-gameboy.png" width="170" alt="Το θέμα Game Boy"> |
| Γραφήματα με μεγέθυνση, σύγκριση και αρχεία CSV | Στο κινητό | Θέμα Game Boy |

*(Οι εικόνες έχουν δοκιμαστικά δεδομένα.)*

- Η σκηνή δείχνει τις πραγματικές τιμές: λάμπα, βρεγμένο χώμα, σταγόνες στο τζάμι.
- Κάθε μέτρηση έχει μια σύντομη εξήγηση: τι είναι και γιατί αλλάζει.
- Ημέρες χωρίς προβλήματα, με ημερολόγιο και με το τι έγινε κάθε φορά.
- Περιγραφή, φροντίδα και ιδανικές συνθήκες για κάθε φυτό.
- Ρεκόρ μετρήσεων και επιτεύγματα.
- Τα γραφικά σχεδιάζονται στον browser του επισκέπτη, οπότε το Pi (1 GB RAM) δεν επιβαρύνεται.
- Δουλεύει και χωρίς internet, αφού όλα βρίσκονται στο Pi.

Τα όρια και τα φυτά αλλάζουν στο [`web/config.py`](web/config.py).

Υπεύθυνος του site και προγραμματιστής: **Χρυσοβαλάντης Σπυριδάκης** ·
[Μετρήσεις στο ThingSpeak](https://thingspeak.mathworks.com/channels/3625538) ·
[Αναφορά προβλήματος](https://github.com/Valantis-Spyridakis/terrarium-monitor/issues/new)

## Φάκελοι

| Φάκελος | Τι έχει |
|---|---|
| `arduino/moisture/` | Κώδικας για το Arduino (αισθητήρας εδάφους → USB) |
| `scripts/read_sensors.py` | Διαβάζει όλους τους αισθητήρες και γράφει στη βάση |
| `scripts/setup_db.py` | Φτιάχνει τη βάση και τους πίνακες |
| `scripts/calibrate.py` | Βαθμονόμηση των αισθητήρων, με οδηγίες |
| `web/` | Η ιστοσελίδα (Flask) στη θύρα 5000. Όρια και φυτά στο `web/config.py` |
| `systemd/` | Ρυθμίσεις για αυτόματη εκκίνηση (τις εγκαθιστά το `install.sh`) |
| `database/` | Η βάση `terrarium.db`. Φτιάχνεται στην εγκατάσταση, δεν ανεβαίνει στο GitHub |

## Εγκατάσταση σε καινούριο Raspberry Pi

Χρειάζεται Raspberry Pi OS. Στο τερματικό του Pi:

```bash
sudo apt install -y git
```

```bash
git clone https://github.com/Valantis-Spyridakis/terrarium-monitor.git ~/terrarium-monitor
```

```bash
cd ~/terrarium-monitor && ./install.sh
```

```bash
sudo reboot
```

Μετά την επανεκκίνηση όλα ξεκινάνε μόνα τους:
- το site στο `http://<ip-του-pi>:5000`,
- μέτρηση των αισθητήρων κάθε 15 λεπτά.

Για άλλο διάστημα μέτρησης: `READ_EVERY=10min ./install.sh`.

### Arduino
Ανέβασε το `arduino/moisture/moisture.ino` με το Arduino IDE και σύνδεσε
το Arduino στο Pi με USB.

### Βαθμονόμηση

```bash
cd ~/terrarium-monitor && .venv/bin/python scripts/calibrate.py
```

Δίνει οδηγίες βήμα-βήμα για το CO₂, τη θερμοκρασία και την υγρασία εδάφους. Στο τέλος
κλείνει την αυτόματη βαθμονόμηση του SCD30, που δεν ταιριάζει σε σφραγισμένο τεράριουμ.
[Περισσότερα](docs/DOCUMENTATION.md#64-βαθμονόμηση-scriptscalibratepy)

### Συνδεσμολογία (I2C, όλα στα ίδια pins)

| Αισθητήρας | Pi |
|---|---|
| VCC | 3.3V (pin 1) |
| GND | GND (pin 6) |
| SDA | GPIO2 (pin 3) |
| SCL | GPIO3 (pin 5) |

Έλεγχος: `i2cdetect -y 1` πρέπει να δείχνει `29` (TSL2591) και `61` (SCD30).

Αν το SCD30 δίνει σφάλματα, πρόσθεσε στο `/boot/firmware/config.txt` τη γραμμή
`dtparam=i2c_arm_baudrate=10000` και κάνε επανεκκίνηση.

## ThingSpeak (προβολή από έξω)
Μετά από κάθε μέτρηση το `read_sensors.py` στέλνει τις τιμές στο κανάλι ThingSpeak,
ώστε να φαίνονται από οπουδήποτε χωρίς να ανοίξει το Pi στο internet.

| Field | Τιμή |
|---|---|
| 1 | CO2 (ppm) |
| 2 | Θερμοκρασία (°C) |
| 3 | Υγρασία αέρα (%) |
| 4 | Φως (lux) |
| 5 | Visible |
| 6 | Infrared |
| 7 | Έδαφος raw |
| 8 | Υγρασία εδάφους (%) |

Το `install.sh` ζητάει το **Write API Key** και το αποθηκεύει στο αρχείο
`thingspeak.key`, που δεν ανεβαίνει ποτέ στο GitHub. Αν δεν δοθεί κλειδί,
όλα δουλεύουν κανονικά χωρίς αποστολή.

## Χρήσιμες εντολές

```bash
systemctl status terrarium-web terrarium-read.timer
```

```bash
journalctl -u terrarium-read -n 20
```

```bash
cd ~/terrarium-monitor && git pull && ./install.sh
```

Η τελευταία φέρνει τις αλλαγές από το GitHub και εγκαθιστά ξανά τις υπηρεσίες
χωρίς να πειράξει τη βάση.

Για **αυτόματη ενημέρωση κάθε νύχτα** από το GitHub:

```bash
cd ~/terrarium-monitor && AUTO_UPDATE=1 ./install.sh
```

## Μεταφορά των μετρήσεων από παλιό Pi
Αντέγραψε το αρχείο `database/terrarium.db` από το παλιό Pi στον φάκελο
`~/terrarium-monitor/database/` του καινούριου, πριν τρέξεις το `install.sh`.
