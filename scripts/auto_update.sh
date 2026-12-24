#!/usr/bin/env bash
# Ενημέρωση από το GitHub. Το τρέχει κάθε νύχτα το terrarium-update.timer (ως root),
# και η Διαχείριση του site όταν το ζητήσει ο χρήστης.
#
# Αν υπάρχει νέα έκδοση στο main: εγκαθιστά νέες βιβλιοθήκες, αν άλλαξε το requirements.txt,
# κατεβάζει τον κώδικα, ξαναγράφει τις υπηρεσίες και ξαναξεκινάει το site.
# Δεν κάνει τίποτα αν υπάρχουν τοπικές αλλαγές στο Pi, για να μη χαθούν.
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="${TERRARIUM_USER:?λείπει το TERRARIUM_USER}"
as_user() { runuser -u "$USER_NAME" -- "$@"; }

cd "$DIR"
as_user git fetch --quiet origin main

OLD="$(as_user git rev-parse HEAD)"
NEW="$(as_user git rev-parse origin/main)"
if [[ "$OLD" == "$NEW" ]]; then
  echo "Καμία αλλαγή."
  exit 0
fi

if ! as_user git diff --quiet || ! as_user git diff --cached --quiet; then
  echo "Υπάρχουν τοπικές αλλαγές στο Pi: η ενημέρωση παραλείπεται." >&2
  as_user git status --short >&2
  exit 1
fi

if ! as_user git merge-base --is-ancestor "$OLD" "$NEW"; then
  echo "Το Pi έχει δικά του commits που δεν είναι στο GitHub: η ενημέρωση παραλείπεται." >&2
  exit 1
fi

# Πρώτα οι βιβλιοθήκες και μετά ο κώδικας. Αν δεν εγκατασταθούν (π.χ. κόπηκε το internet),
# το site μένει όπως ήταν και η ενημέρωση δοκιμάζεται ξανά την επόμενη νύχτα.
if ! as_user git diff --quiet "$OLD" "$NEW" -- requirements.txt; then
  echo "Νέες βιβλιοθήκες..."
  REQ="$(mktemp)"
  trap 'rm -f "$REQ"' EXIT
  as_user git show "$NEW:requirements.txt" > "$REQ"
  chmod 644 "$REQ"
  as_user "$DIR/.venv/bin/pip" install --quiet -r "$REQ"
fi

as_user git merge --ff-only --quiet "$NEW"
echo "Ενημέρωση ${OLD:0:7} → ${NEW:0:7}:"
as_user git log --oneline "$OLD..$NEW"

# Αν η ενημέρωση ζητήθηκε από τη Διαχείριση, μπορεί η αυτόματη να είναι κλειστή: μένει όπως ήταν.
AUTO=""
systemctl is-enabled --quiet terrarium-update.timer 2>/dev/null && AUTO=auto
INTERVAL="$(sed -n 's/^OnUnitActiveSec=//p' /etc/systemd/system/terrarium-read.timer 2>/dev/null || true)"
"$DIR/scripts/install_units.sh" "$USER_NAME" "${INTERVAL:-15min}" $AUTO
echo "Έτοιμο."
