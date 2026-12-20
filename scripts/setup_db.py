import sqlite3
import os

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("TERRARIUM_DB", os.path.join(BASE_DIR, "database", "terrarium.db"))

def setup():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()

    c.execute('''
        CREATE TABLE IF NOT EXISTS scd30_readings (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp   DATETIME DEFAULT CURRENT_TIMESTAMP,
            co2         REAL,
            temperature REAL,
            humidity    REAL
        )
    ''')

    c.execute('''
        CREATE TABLE IF NOT EXISTS tsl2591_readings (
            id        INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            lux       REAL,
            visible   INTEGER,
            infrared  INTEGER
        )
    ''')

    # Νέος πίνακας: αισθητήρας υγρασίας εδάφους (Arduino)
    c.execute('''
        CREATE TABLE IF NOT EXISTS soil_moisture_readings (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp  DATETIME DEFAULT CURRENT_TIMESTAMP,
            raw        INTEGER,
            percentage INTEGER
        )
    ''')

    # Ευρετήρια στο timestamp: κρατούν γρήγορα τα ερωτήματα εύρους (zoom, 30 ημέρες, "όλα")
    for table in ("scd30_readings", "tsl2591_readings", "soil_moisture_readings"):
        c.execute(f"CREATE INDEX IF NOT EXISTS idx_{table}_ts ON {table}(timestamp)")

    conn.commit()
    conn.close()
    print("Database setup complete!")

if __name__ == "__main__":
    setup()
