"""Ρυθμίσεις της ιστοσελίδας: όρια των μετρήσεων και φυτά του τεραρίου.

Άλλαξε εδώ τις τιμές και κάνε restart το site:
    sudo systemctl restart terrarium-web

Κάθε όριο είναι (από, έως). Το None σημαίνει «χωρίς όριο» από εκείνη την πλευρά.
  good: ιδανικά (πράσινο)
  ok:   ανεκτά (κίτρινο). Έξω από αυτά θεωρείται πρόβλημα (κόκκινο).
"""

LIMITS = {
    "co2":         {"good": (None, 1000), "ok": (None, 2000)},   # ppm
    "temperature": {"good": (18, 27),     "ok": (15, 30)},       # °C
    "humidity":    {"good": (60, 95),     "ok": (45, 100)},      # %
    "light":       {"good": (8, 14),      "ok": (6, 16)},        # ώρες φωτός ανά 24ωρο
    "soil":        {"good": (50, 100),    "ok": (30, 100)},      # %
}

# Από πόσα lux και πάνω θεωρείται ότι «έχει φως»
LIGHT_ON_LUX = 50

# Το φυτολόγιο. Τα όρια είναι ενδεικτικά, από γενικές οδηγίες φροντίδας.
#   sprite: ποιο σχέδιο χρησιμοποιείται (δες web/static/js/sprites.js)
PLANTS = [
    {
        "id": "hypoestes", "sprite": "hypoestes",
        "name": "Υποέστης", "latin": "Hypoestes phyllostachya",
        "about": "Τα ροζ φύλλα με τις βούλες. Με λίγο φως χάνει το χρώμα της, και πρώτη αυτή δείχνει ότι διψάει.",
        "needs": {"temperature": (18, 27), "humidity": (50, 95), "soil": (50, 90)},
    },
    {
        "id": "pilea", "sprite": "pilea",
        "name": "Πιλέα «αλουμινίου»", "latin": "Pilea cadierei",
        "about": "Οι ασημένιες λωρίδες στα φύλλα της είναι θύλακες αέρα που ανακλούν το φως.",
        "needs": {"temperature": (16, 26), "humidity": (50, 95), "soil": (40, 85)},
    },
    {
        "id": "peperomia", "sprite": "peperomia",
        "name": "Πεπερόμια", "latin": "Peperomia obtusifolia",
        "about": "Κρατάει νερό στα χοντρά της φύλλα, γι’ αυτό αντέχει την ξηρασία πιο εύκολα από το πολύ νερό.",
        "needs": {"temperature": (18, 27), "humidity": (40, 90), "soil": (30, 75)},
    },
    {
        "id": "selaginella", "sprite": "selaginella",
        "name": "Σελαγινέλλα", "latin": "Selaginella",
        "about": "Συγγενής φυτών που υπήρχαν πριν από τους δεινόσαυρους. Θέλει πολλή υγρασία, αλλιώς οι άκρες της καφετίζουν.",
        "needs": {"temperature": (15, 27), "humidity": (70, 100), "soil": (55, 100)},
    },
    {
        "id": "fern", "sprite": "fern",
        "name": "Φτέρη", "latin": "Nephrolepis",
        "about": "Δεν κάνει άνθη ούτε σπόρους. Πολλαπλασιάζεται με σπόρια, που βγαίνουν κάτω από τα φύλλα.",
        "needs": {"temperature": (16, 26), "humidity": (60, 100), "soil": (50, 95)},
    },
    {
        "id": "moss", "sprite": "moss",
        "name": "Βρύα", "latin": "Bryophyta",
        "about": "Δεν έχουν ρίζες. Πίνουν νερό κατευθείαν με τα φύλλα τους.",
        "needs": {"temperature": (12, 26), "humidity": (70, 100), "soil": (55, 100)},
    },
]
