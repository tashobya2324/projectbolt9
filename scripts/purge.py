#!/usr/bin/env python3
"""Admin script required by docs/SRS.md Section 12: delete or de-identify
raw trips older than a configured number of days.

A "raw trip" is the uploaded CSV in R2 (the actual GPS trace) plus its row
in D1's trips table. Age is measured from the trip's started_at, the time
the drive happened, not when it was uploaded, since that is what the
retention clock in Section 12 is actually about.

Needs no new credentials: like analysis/'s own note in Section 9.3 about
writing to D1 without a Worker, this shells out to the Wrangler CLI
already set up for this project (`npx wrangler` from server/), rather
than adding a Cloudflare API token just for this script.

Usage (run from the repository root):
    python scripts/purge.py --days 90 --dry-run
    python scripts/purge.py --days 90 --mode delete
    python scripts/purge.py --days 90 --mode deidentify --remote
"""

import argparse
import json
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent / "server"
DATABASE_NAME = "bolt"
BUCKET_NAME = "bolt-trips"
DEIDENTIFIED_FILE_KEY = "purged"


def run_wrangler(args: list[str]) -> str:
    result = subprocess.run(
        ["npx", "wrangler", *args],
        cwd=SERVER_DIR,
        capture_output=True,
        text=True,
        shell=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"wrangler {' '.join(args)} failed:\n{result.stderr}")
    return result.stdout


def d1_execute(sql: str, remote: bool, as_json: bool = False) -> str:
    args = ["d1", "execute", DATABASE_NAME, "--command", sql]
    args.append("--remote" if remote else "--local")
    if as_json:
        args.append("--json")
    return run_wrangler(args)


def find_old_trips(cutoff_iso: str, remote: bool) -> list[dict]:
    output = d1_execute(
        f"SELECT id, file_key FROM trips WHERE started_at < '{cutoff_iso}' AND file_key != '{DEIDENTIFIED_FILE_KEY}'",
        remote,
        as_json=True,
    )
    parsed = json.loads(output)
    # `wrangler d1 execute --json` wraps each statement's result in a list.
    results = parsed[0]["results"] if parsed else []
    return results


def purge(days: int, mode: str, remote: bool, dry_run: bool) -> None:
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    cutoff_iso = cutoff.strftime("%Y-%m-%dT%H:%M:%SZ")

    trips = find_old_trips(cutoff_iso, remote)
    if not trips:
        print(f"No raw trips older than {cutoff_iso}.")
        return

    print(f"{len(trips)} trip(s) older than {cutoff_iso}, mode={mode}, remote={remote}, dry_run={dry_run}")

    for trip in trips:
        trip_id = trip["id"]
        file_key = trip["file_key"]
        print(f"  trip {trip_id}: {file_key}")
        if dry_run:
            continue

        run_wrangler(["r2", "object", "delete", f"{BUCKET_NAME}/{file_key}", "--remote" if remote else "--local"])

        if mode == "delete":
            d1_execute(f"DELETE FROM trips WHERE id = {trip_id}", remote)
        else:
            d1_execute(
                f"UPDATE trips SET file_key = '{DEIDENTIFIED_FILE_KEY}' WHERE id = {trip_id}",
                remote,
            )

    print("Done." if not dry_run else "Dry run: nothing was deleted.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--days", type=int, required=True, help="retention period in days")
    parser.add_argument(
        "--mode",
        choices=["delete", "deidentify"],
        default="delete",
        help="delete removes the trip row and raw file entirely; deidentify keeps the row but drops the raw file (default: delete)",
    )
    parser.add_argument("--remote", action="store_true", help="act on the deployed D1 database and R2 bucket, not the local dev ones")
    parser.add_argument("--dry-run", action="store_true", help="list what would be purged without deleting anything")
    args = parser.parse_args()

    if args.days < 1:
        parser.error("--days must be at least 1")

    purge(args.days, args.mode, args.remote, args.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main())
