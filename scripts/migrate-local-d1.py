#!/usr/bin/env python3
"""Migrate local D1 SQLite files from plaintext tokens to token hashes."""
import hashlib
import sqlite3
import sys
from pathlib import Path


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def column_names(cur: sqlite3.Cursor, table: str) -> list[str]:
    cur.execute(f"PRAGMA table_info({table})")
    return [row[1] for row in cur.fetchall()]


def migrate_db(path: Path) -> None:
    print(f"Checking {path}")
    conn = sqlite3.connect(str(path))
    cur = conn.cursor()

    # Check if tokens table exists
    cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='tokens'")
    if not cur.fetchone():
        print("  - no tokens table, skipping")
        conn.close()
        return

    cols = column_names(cur, "tokens")
    if "token" not in cols:
        print("  - already migrated (no plaintext token column)")
        conn.close()
        return

    if "token_hash" not in cols:
        print("  - adding token_hash column")
        cur.execute("ALTER TABLE tokens ADD COLUMN token_hash TEXT")

    # Hash existing plaintext tokens
    cur.execute("SELECT id, token FROM tokens WHERE token_hash IS NULL AND token IS NOT NULL")
    rows = cur.fetchall()
    if rows:
        print(f"  - hashing {len(rows)} plaintext token(s)")
        for row_id, token in rows:
            cur.execute(
                "UPDATE tokens SET token_hash = ? WHERE id = ?",
                (sha256_hex(token), row_id),
            )
        conn.commit()

    # Recreate table without plaintext token column
    print("  - recreating tokens table without plaintext token column")
    cur.execute("""
        CREATE TABLE tokens_new (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            name TEXT NOT NULL,
            prefix TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL,
            revoked_at TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    """)
    cur.execute("""
        INSERT INTO tokens_new (id, user_id, name, prefix, token_hash, created_at, revoked_at)
        SELECT id, user_id, name, prefix, token_hash, created_at, revoked_at FROM tokens
    """)
    cur.execute("DROP TABLE tokens")
    cur.execute("ALTER TABLE tokens_new RENAME TO tokens")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_tokens_user ON tokens(user_id)")
    cur.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_tokens_hash ON tokens(token_hash)")
    conn.commit()
    conn.close()
    print("  - done")


def main() -> int:
    state_dir = Path(".wrangler/state/v3/d1/miniflare-D1DatabaseObject")
    if not state_dir.exists():
        print(f"State directory not found: {state_dir}")
        return 0

    files = sorted(state_dir.glob("*.sqlite"))
    if not files:
        print("No local D1 SQLite files found")
        return 0

    for f in files:
        migrate_db(f)
    return 0


if __name__ == "__main__":
    sys.exit(main())
