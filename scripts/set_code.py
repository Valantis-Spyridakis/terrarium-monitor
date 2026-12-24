"""Ορίζει ή αλλάζει τον κωδικό της Διαχείρισης του site.

    .venv/bin/python scripts/set_code.py          νέος κωδικός
    .venv/bin/python scripts/set_code.py off      χωρίς κωδικό: η Διαχείριση κλείνει για όλους

Όποιος ξέχασε τον κωδικό ορίζει νέο με την πρώτη εντολή. Ο παλιός δεν χρειάζεται.
"""
import getpass
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "web"))

import admin  # noqa: E402
from terminal import accept_greek  # noqa: E402


def set_code():
    accept_greek()
    print(f"Ο κωδικός πρέπει να έχει τουλάχιστον {admin.MIN_CODE} χαρακτήρες. Όσο γράφεις δεν εμφανίζεται τίποτα.")
    while True:
        code = getpass.getpass("Νέος κωδικός για τη Διαχείριση (ή Enter για παράλειψη): ").strip()
        if not code:
            print("Δεν άλλαξε τίποτα.")
            return
        if len(code) < admin.MIN_CODE:
            print(f"Είναι πολύ μικρός. Χρειάζονται τουλάχιστον {admin.MIN_CODE} χαρακτήρες.")
        elif getpass.getpass("Γράψε τον ξανά: ").strip() != code:
            print("Οι δύο κωδικοί δεν είναι ίδιοι. Δοκίμασε ξανά.")
        else:
            break
    admin.save_code(code)
    print("Ο κωδικός αποθηκεύτηκε. Η Διαχείριση ανοίγει από τη σελίδα «Σύστημα» του site.")


def main():
    choice = sys.argv[1] if len(sys.argv) > 1 else None
    if choice not in (None, "off"):
        sys.exit(f"Άγνωστη επιλογή «{choice}». Διάλεξε: off, ή τίποτα για νέο κωδικό")
    if os.geteuid() == 0:
        sys.exit("Τρέξε το χωρίς sudo, αλλιώς το site δεν θα μπορεί να διαβάσει τον κωδικό.")
    if choice != "off":
        return set_code()
    if os.path.exists(admin.CODE_FILE):
        os.remove(admin.CODE_FILE)
    print("Ο κωδικός αφαιρέθηκε. Η Διαχείριση είναι κλειστή ώσπου να οριστεί νέος.")


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print("\nΔεν άλλαξε τίποτα.")
    except UnicodeDecodeError:
        sys.exit("\nΟ κωδικός δεν διαβάστηκε και δεν άλλαξε τίποτα. Δοκίμασε ξανά με λατινικά γράμματα και αριθμούς.")
