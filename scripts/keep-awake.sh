#!/usr/bin/env bash
# Keeps this computer awake (no sleep, no idle suspend, no suspend on closing the lid) while
# Sharkcrawl has scrapes running or waiting, or rows not yet sent to their push destination
# (Finders). Ends by itself, and lets the computer sleep again, once all of that is done.
#
#   scripts/keep-awake.sh            (from the sharkcrawl folder; Ctrl-C ends it early)
cd "$(dirname "$0")/.." || exit 1

busy() {
  docker compose exec -T app node -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.env.DB_FILE || "/data/sharkcrawl.db", { readOnly: true });
    const runs = db.prepare("SELECT COUNT(*) AS n FROM runs WHERE status IN (\x27queued\x27, \x27running\x27, \x27stopping\x27)").get().n;
    const unsent = db.prepare("SELECT COUNT(*) AS n FROM rows r JOIN tables t ON t.id = r.table_id WHERE t.push_url IS NOT NULL AND (r.pushed_at IS NULL OR r.pushed_at <> r.updated_at)").get().n;
    console.log(runs + " " + unsent);
  ' 2>/dev/null
}

if [ "$1" != "--inside" ]; then
  exec systemd-inhibit --what=sleep:idle:handle-lid-switch --who=Sharkcrawl --why="Scraping and sending rows to Finders" --mode=block "$0" --inside
fi

idle=0
while true; do
  read -r runs unsent <<<"$(busy)"
  if [ -z "$runs" ]; then
    # The app is restarting (a reboot, an update): keep waiting, it resumes its scrapes.
    echo "$(date '+%H:%M') Sharkcrawl is not answering; staying awake"
    idle=0
  elif [ "$runs" -eq 0 ] && [ "$unsent" -eq 0 ]; then
    idle=$((idle + 1))
    # Twice in a row, 5 minutes apart, so a moment between two runs does not end it.
    if [ "$idle" -ge 2 ]; then
      echo "$(date '+%H:%M') All scrapes finished and every row was sent. The computer may sleep again."
      exit 0
    fi
  else
    idle=0
    echo "$(date '+%H:%M') $runs scrapes running or waiting, $unsent rows still to send; staying awake"
  fi
  sleep 300
done
