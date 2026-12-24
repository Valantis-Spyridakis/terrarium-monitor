#!/usr/bin/env bash
# Γράφει και ενεργοποιεί τις υπηρεσίες systemd του terrarium.
# Τρέχει ως root. Το καλούν το install.sh και το auto_update.sh.
#
#   install_units.sh ΧΡΗΣΤΗΣ ΔΙΑΣΤΗΜΑ_ΜΕΤΡΗΣΗΣ [auto]
#
# Με "auto" ενεργοποιείται και η αυτόματη ενημέρωση από το GitHub.
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="$1"
INTERVAL="$2"
AUTO="${3:-}"

# Όλες οι υπηρεσίες εγκαθίστανται πάντα. Τα αντίγραφα ασφαλείας τα ενεργοποιεί το backup.py, αφού
# επιλεγεί USB. Η αυτόματη ενημέρωση ενεργοποιείται πιο κάτω ή από τη Διαχείριση του site.
units=(terrarium-web.service terrarium-read.service terrarium-read.timer
       terrarium-backup.service terrarium-backup.timer
       terrarium-update.service terrarium-update.timer
       terrarium-manage.socket terrarium-manage@.service)

for u in "${units[@]}"; do
  sed -e "s|@USER@|$USER_NAME|g" -e "s|@DIR@|$DIR|g" -e "s|@INTERVAL@|$INTERVAL|g" \
    "$DIR/systemd/$u" > "/etc/systemd/system/$u"
done

systemctl daemon-reload
systemctl enable --now terrarium-web.service terrarium-read.timer
systemctl enable terrarium-manage.socket
systemctl restart terrarium-manage.socket terrarium-web.service

if [[ "$AUTO" == "auto" ]]; then
  systemctl enable --now terrarium-update.timer
elif systemctl is-enabled --quiet terrarium-update.timer 2>/dev/null; then
  systemctl disable --now terrarium-update.timer
fi
