// DFRobot Capacitive Soil Moisture Sensor v1.0 -> USB Serial -> Raspberry Pi
// Στέλνει μία γραμμή ανά 500ms στη μορφή:  raw,ποσοστό   (π.χ. 380,58)

const int SENSOR_PIN = A0;

// Αρχικές τιμές: 246 = βρεγμένο (100%), 483 = στεγνό (0%).
// Ισχύουν ώσπου να γίνει βαθμονόμηση στο Pi με το scripts/calibrate.py.
const int WET_VALUE = 246;
const int DRY_VALUE = 483;

void setup() {
  Serial.begin(9600);
}

void loop() {
  // Μέσος όρος 10 μετρήσεων για να μειωθεί ο θόρυβος
  long sum = 0;
  for (int i = 0; i < 10; i++) {
    sum += analogRead(SENSOR_PIN);
    delay(5);
  }
  int rawValue = sum / 10;

  int cleanValue = constrain(rawValue, WET_VALUE, DRY_VALUE);
  int percentage = map(cleanValue, WET_VALUE, DRY_VALUE, 100, 0);

  Serial.print(rawValue);
  Serial.print(",");
  Serial.println(percentage);

  delay(500);
}
