# terrarium-monitor
Smart terrarium monitoring and data logging with Arduino and Raspberry Pi.

Παρακολούθηση ενός **σφραγισμένου terrarium** σε σχολείο. Κάθε 15 λεπτά ένα Raspberry Pi
μετράει το CO₂, τη θερμοκρασία και την υγρασία του αέρα, το φως και την υγρασία του
χώματος. Οι μετρήσεις φαίνονται σε μια ιστοσελίδα pixel art, με ένα terrarium που
αλλάζει μαζί με τις πραγματικές τιμές.

Το terrarium δεν χρειάζεται πότισμα, γιατί το νερό ανακυκλώνεται μέσα του. Στα
γραφήματα φαίνεται πώς ζει: το CO₂ αυξάνεται τη νύχτα και μειώνεται με το φως, χάρη
στη φωτοσύνθεση.

![Η αρχική σελίδα του site](docs/images/site-home.png)

![Το terrarium με τους αισθητήρες](docs/images/terrarium.jpg)

**[Δες το site](https://valantis-spyridakis.github.io/terrarium-monitor/)**: η δημόσια
έκδοση, με τις μετρήσεις από το ThingSpeak.

**[Αναλυτική τεκμηρίωση](docs/DOCUMENTATION.md)**: υλικά, συνδεσμολογία, 3D μοντέλα,
βάση δεδομένων, site, ThingSpeak, αντίγραφα ασφαλείας, αντιμετώπιση προβλημάτων και δοκιμές σε
υπολογιστή.

**[Οδηγίες επαναφοράς](docs/RECOVERY.md)**: τι κάνεις αν χαλάσει η κάρτα SD του Pi.

## Πώς δουλεύει

1. **Μέτρηση:** κάθε 15 λεπτά το Pi διαβάζει τους αισθητήρες και γράφει τις τιμές σε βάση SQLite.
2. **Site στο σχολείο:** το Pi δείχνει τις μετρήσεις στο τοπικό δίκτυο, ακόμα και χωρίς internet.
3. **Site από παντού:** το Pi στέλνει τις μετρήσεις στο ThingSpeak, και από εκεί τις διαβάζει η
   δημόσια έκδοση στο GitHub Pages. Το Pi δεν ανοίγει στο internet.
4. **Αντίγραφα:** κάθε νύχτα στις 03:30 η βάση αντιγράφεται σε USB, αν έχεις διαλέξει ένα.
5. **Ενημέρωση:** γύρω στις 04:00 το Pi παίρνει τη νέα έκδοση από το GitHub, αν το έχεις
   ενεργοποιήσει.

## Το terrarium

- **Φυτά:** δύο κόκκινες φιτόνιες, φυτό νεύρων, μικρή φτέρη, σελαγινέλλα και βρύα.
- **Στρώσεις:** χαλίκι στον πυθμένα και χώμα από πάνω.
- **Φως:** λάμπα LED ενυδρείου.
- **Αισθητήρες:** SCD30 (CO₂, θερμοκρασία, υγρασία αέρα), TSL2591 (φως) και χωρητικός
  αισθητήρας υγρασίας εδάφους, που διαβάζεται μέσω Arduino.

## Η κατασκευή

| | | |
|---|---|---|
| <img src="docs/images/sensors-inside.jpg" width="260" alt="Το σπιτάκι των αισθητήρων μέσα στο terrarium"> | <img src="docs/images/arduino-and-breadboard.jpg" width="260" alt="Arduino και breadboard πάνω στο καπάκι"> | <img src="docs/images/scd30-enclosure.jpg" width="260" alt="Ο SCD30 στο σπιτάκι"> |
| Το σπιτάκι με τους αισθητήρες αέρα και φωτός, πάνω στον κορμό | Arduino Uno και breadboard με T-Cobbler στο καπάκι | Το σπιτάκι (3D εκτύπωση): κάτω ο SCD30, με σχισμές αερισμού |
| <img src="docs/images/tsl2591-enclosure-back.jpg" width="260" alt="Ο TSL2591 από πίσω"> | <img src="docs/images/tsl2591-enclosure-window.jpg" width="260" alt="Το παράθυρο του TSL2591"> | |
| Ο TSL2591X βιδωμένος στη σκεπή, από κάτω | Η σκεπή από πάνω: το παράθυρο του αισθητήρα φωτός, σφραγισμένο με κόλλα | |

## Το site

| | | |
|---|---|---|
| <img src="docs/images/site-charts.png" width="380" alt="Γραφήματα στο θέμα Νύχτα"> | <img src="docs/images/site-phone.png" width="170" alt="Το site στο κινητό"> | <img src="docs/images/site-retro.png" width="170" alt="Το θέμα Ρετρό"> |
| Γραφήματα με μεγέθυνση, σύγκριση και αρχεία CSV | Στο κινητό | Θέμα Ρετρό |

*(Οι εικόνες έχουν δοκιμαστικά δεδομένα.)*

- Η σκηνή δείχνει τις πραγματικές τιμές: λάμπα, βρεγμένο χώμα, σταγόνες στο τζάμι.
- Κάθε μέτρηση έχει μια σύντομη εξήγηση: τι είναι και γιατί αλλάζει.
- Ημέρες χωρίς προβλήματα, με ημερολόγιο και με το τι έγινε κάθε φορά.
- Περιγραφή, φροντίδα και ιδανικές συνθήκες για κάθε φυτό.
- Ρεκόρ μετρήσεων και, στο site του Pi, επιτεύγματα και κατάσταση του συστήματος.
- Τα γραφικά σχεδιάζονται στον browser του επισκέπτη, οπότε το Pi (1 GB RAM) δεν επιβαρύνεται.
- Δουλεύει και χωρίς internet, αφού όλα βρίσκονται στο Pi.
- Η [δημόσια έκδοση](docs/DOCUMENTATION.md#δημόσια-έκδοση-github-pages) ανοίγει από οπουδήποτε και
  ενημερώνεται μόνη της όταν αλλάζει το site στο `main`.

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
| `scripts/backup.py` | Αντίγραφα ασφαλείας σε USB, με οδηγίες |
| `scripts/build_public.py` | Φτιάχνει τη δημόσια έκδοση του site. Τρέχει στο GitHub, όχι στο Pi |
| `scripts/auto_update.sh` | Αυτόματη ενημέρωση του Pi από το GitHub |
| `web/` | Η ιστοσελίδα (Flask) στη θύρα 5000. Όρια και φυτά στο `web/config.py` |
| `enclosure/` | Το σπιτάκι των αισθητήρων για 3D εκτύπωση (STL) |
| `systemd/` | Ρυθμίσεις για αυτόματη εκκίνηση (τις εγκαθιστά το `install.sh`) |
| `docs/` | Τεκμηρίωση, οδηγίες επαναφοράς και εικόνες |
| `.github/workflows/` | Δημοσιεύει τη δημόσια έκδοση στο GitHub Pages |
| `install.sh` | Εγκατάσταση με μία εντολή |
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

Στο τέλος, το `install.sh` ρωτάει αν θέλεις [αντίγραφα ασφαλείας σε
USB](#αντίγραφα-ασφαλείας-σε-usb). Μπορείς να τα ρυθμίσεις και αργότερα.

Για άλλο διάστημα μέτρησης: `READ_EVERY=10min ./install.sh`. Το θυμάται και στις
επόμενες ενημερώσεις.

### Arduino
Ανέβασε το `arduino/moisture/moisture.ino` με το Arduino IDE και σύνδεσε
το Arduino στο Pi με USB.

### Βαθμονόμηση

```bash
cd ~/terrarium-monitor && .venv/bin/python scripts/calibrate.py
```

Δίνει οδηγίες βήμα-βήμα για το CO₂, τη θερμοκρασία και την υγρασία εδάφους. Στο τέλος
κλείνει την αυτόματη βαθμονόμηση του SCD30, που δεν ταιριάζει σε σφραγισμένο terrarium.
[Περισσότερα](docs/DOCUMENTATION.md#64-βαθμονόμηση-scriptscalibratepy)

### Συνδεσμολογία
Ο SCD30 και ο TSL2591 συνδέονται στα ίδια 4 pins του Pi (I2C, **μόνο 3.3V**) και ο
αισθητήρας εδάφους στο Arduino. Οι πίνακες με τα pins και οι έλεγχοι είναι στην
[τεκμηρίωση](docs/DOCUMENTATION.md#3-συνδεσμολογία).

## ThingSpeak (προβολή από έξω)
Μετά από κάθε μέτρηση το `read_sensors.py` στέλνει τις τιμές στο κανάλι ThingSpeak,
ώστε να φαίνονται από οπουδήποτε χωρίς να ανοίξει το Pi στο internet. Τι περιέχει κάθε
field γράφεται στην [τεκμηρίωση](docs/DOCUMENTATION.md#9-thingspeak). Από εκεί τις διαβάζει
και το [δημόσιο site](https://valantis-spyridakis.github.io/terrarium-monitor/).

Το `install.sh` ζητάει το **Write API Key** και το αποθηκεύει στο αρχείο
`thingspeak.key`, που δεν ανεβαίνει ποτέ στο GitHub. Αν δεν δοθεί κλειδί,
όλα δουλεύουν κανονικά χωρίς αποστολή.

## Αντίγραφα ασφαλείας σε USB
Οι κάρτες SD χαλάνε, οπότε η βάση, η βαθμονόμηση και το κλειδί του ThingSpeak μπορούν να
αντιγράφονται κάθε νύχτα σε ένα USB stick ή εξωτερικό δίσκο. Φτάνει ένα USB 8 GB. Η ρύθμιση
γίνεται στην εγκατάσταση ή όποτε θέλεις με την εντολή:

```bash
cd ~/terrarium-monitor && sudo .venv/bin/python scripts/backup.py setup
```

Δείχνει τα USB που είναι συνδεδεμένα και ρωτάει σε ποιο να αποθηκεύονται τα αντίγραφα. Αν
δεν βρει κανένα, ρωτάει αν θέλεις να συνδέσεις ένα. Γράφει αμέσως το πρώτο αντίγραφο και από
εκεί και πέρα ένα κάθε νύχτα στις 03:30, όσο το USB είναι συνδεδεμένο. Τα υπόλοιπα αρχεία
του USB δεν πειράζονται.
[Περισσότερα](docs/DOCUMENTATION.md#αντίγραφα-ασφαλείας-σε-usb)

Πότε έγινε το τελευταίο αντίγραφο:

```bash
cd ~/terrarium-monitor && sudo .venv/bin/python scripts/backup.py status
```

**Χάλασε η κάρτα SD;** Ακολούθησε τις [οδηγίες επαναφοράς](docs/RECOVERY.md). Υπάρχουν και μέσα
στο USB, στο αρχείο `terrarium-backup/README.txt`.

## Χρήσιμες εντολές

Τρέχουν το site και οι μετρήσεις;

```bash
systemctl status terrarium-web terrarium-read.timer --no-pager
```

Τελευταίες μετρήσεις και σφάλματα:

```bash
journalctl -u terrarium-read -n 20 --no-pager
```

Ενημέρωση από το GitHub. Εγκαθιστά ξανά τις υπηρεσίες χωρίς να πειράξει τη βάση:

```bash
cd ~/terrarium-monitor && git pull && ./install.sh
```

Για **αυτόματη ενημέρωση κάθε νύχτα** από το GitHub:

```bash
cd ~/terrarium-monitor && AUTO_UPDATE=1 ./install.sh
```

Κάτι δεν δουλεύει; Δες την [αντιμετώπιση προβλημάτων](docs/DOCUMENTATION.md#13-αντιμετώπιση-προβλημάτων).
Για αλλαγές στον κώδικα, το site τρέχει και
[σε υπολογιστή, χωρίς αισθητήρες](docs/DOCUMENTATION.md#16-δοκιμές-και-αλλαγές-στον-κώδικα).

## Μεταφορά των μετρήσεων από παλιό Pi
Αν έχεις αντίγραφα σε USB, ακολούθησε τις [οδηγίες επαναφοράς](docs/RECOVERY.md). Αλλιώς, μετά
το `git clone` και πριν από το `install.sh`, φτιάξε τον φάκελο της βάσης:

```bash
mkdir -p ~/terrarium-monitor/database
```

Αντέγραψε εκεί το `database/terrarium.db` από το παλιό Pi.
[Αναλυτικά βήματα](docs/DOCUMENTATION.md#μεταφορά-σε-νέο-pi)

## Άδεια
Το project διατίθεται με την άδεια [MIT](LICENSE). Οι γραμματοσειρές Handjet και Press
Start 2P έχουν άδεια SIL OFL (`web/static/fonts/`).
