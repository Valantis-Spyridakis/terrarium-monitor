"""Ερωτήσεις στο τερματικό, που δέχονται και ελληνικές απαντήσεις."""
import sys
import termios
from contextlib import suppress

IUTF8 = getattr(termios, "IUTF8", 0o40000)     # παλιότερες εκδόσεις της Python δεν έχουν το όνομα

YES = ("ναι", "ναί", "ν", "nai", "yes", "y")
NO = ("όχι", "οχι", "ο", "oxi", "ohi", "no", "n", "")


def accept_greek():
    """Κάνει το Backspace να σβήνει ολόκληρο γράμμα και όχι το μισό.

    Κάθε ελληνικό γράμμα πιάνει δύο bytes. Σε μερικές συνδέσεις το τερματικό δεν το ξέρει, το Backspace
    σβήνει μόνο το ένα και η απάντηση δεν διαβάζεται.
    """
    with suppress(termios.error):       # δεν είναι τερματικό
        settings = termios.tcgetattr(sys.stdin)
        settings[0] |= IUTF8
        termios.tcsetattr(sys.stdin, termios.TCSANOW, settings)


def ask(prompt):
    accept_greek()
    # Ό,τι δεν διαβάζεται γίνεται «�» αντί να σταματήσει το πρόγραμμα
    sys.stdin.reconfigure(errors="replace")
    return input(prompt)


def confirm(question):
    while True:
        answer = ask(f"{question} Γράψε ναι ή όχι: ").strip().lower()
        if answer in YES:
            return True
        if answer in NO:
            return False
        print("Δεν κατάλαβα την απάντηση. Μπορείς να γράψεις και με λατινικά γράμματα: nai ή oxi.")
