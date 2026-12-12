#!/usr/bin/env bash
# The whole data set and the day's changes for machines, to R2 motdang-feed
# (https://motdang.net/feed/). cron 23:10 UTC = 06:10 Bangkok. Waits up to three
# hours for a build in flight, and holds the lock: a build and this do not fit in
# memory together. Source: mot-dang repo, publish/feed.py. Off: comment the cron line.
set -u
export CLOUDFLARE_API_TOKEN=$(cat ~/.tokens/CLOUDFLARE_API_TOKEN) CLOUDFLARE_ACCOUNT_ID=$(cat ~/.tokens/CLOUDFLARE_ACCOUNT_ID)
exec 9>/srv/feed/run.lock; flock -n 9 || exit 0
exec 8>>/srv/state/docs.lock; flock -s -w 10800 8 || { echo "$(date -u +%FT%TZ) docs.lock held 3 h, skipped"; exit 0; }
python3 /srv/feed/feed.py --index /srv/mot-dang/docs/api/v1/index.json --state /srv/feed/state --out /srv/feed/out --date "$(date -u +%F)" --upload motdang-feed
