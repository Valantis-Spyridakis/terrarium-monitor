#!/usr/bin/env bash
# Αυτόματη ενημέρωση από το GitHub. Το τρέχει το terrarium-update.timer (ως root).
#
# Αν υπάρχει νέα έκδοση στο main: την κατεβάζει, εγκαθιστά νέες βιβλιοθήκες
# αν άλλαξε το requirements.txt, ξαναγράφει τις υπηρεσίες και ξαναξεκινάει το site.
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

if ! as_user git merge --ff-only --quiet origin/main; then
  echo "Το Pi έχει δικά του commits που δεν είναι στο GitHub: η ενημέρωση παραλείπεται." >&2
  exit 1
fi
echo "Ενημέρωση ${OLD:0:7} → ${NEW:0:7}:"
as_user git log --oneline "$OLD..$NEW"

if as_user git diff --name-only "$OLD" "$NEW" | grep -qx requirements.txt; then
  echo "Νέες βιβλιοθήκες..."
  as_user "$DIR/.venv/bin/pip" install --quiet -r "$DIR/requirements.txt"
fi

INTERVAL="$(sed -n 's/^OnUnitActiveSec=//p' /etc/systemd/system/terrarium-read.timer 2>/dev/null || true)"
"$DIR/scripts/install_units.sh" "$USER_NAME" "${INTERVAL:-15min}" auto
echo "Έτοιμο."
