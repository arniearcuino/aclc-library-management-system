"""
Lightweight SQLite Database Layer for ACLC College Ormoc City Library Server.
Initializes schema from db/schema.sql plus admins, sessions, and scan_events tables.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional


def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 100_000)
    return f"{salt_hex}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if "$" not in stored_hash:
        return False
    salt_hex, expected_hex = stored_hash.split("$", 1)
    try:
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 100_000)
    except ValueError:
        return False
    return hmac.compare_digest(dk.hex(), expected_hex)


class LibraryDB:
    def __init__(self, db_path: Path, schema_path: Optional[Path] = None) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema(schema_path)

    def _init_schema(self, schema_path: Optional[Path]) -> None:
        with self._lock:
            if schema_path and schema_path.exists():
                self._conn.executescript(schema_path.read_text(encoding="utf-8"))
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS admins (
                  id INTEGER PRIMARY KEY AUTOINCREMENT,
                  email TEXT NOT NULL UNIQUE,
                  password_hash TEXT NOT NULL,
                  role TEXT NOT NULL DEFAULT 'admin',
                  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS sessions (
                  token TEXT PRIMARY KEY,
                  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
                  expires_at REAL NOT NULL,
                  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS scan_events (
                  seq INTEGER PRIMARY KEY AUTOINCREMENT,
                  code TEXT NOT NULL,
                  target TEXT NOT NULL DEFAULT 'auto',
                  source TEXT NOT NULL DEFAULT 'phone',
                  cover_url TEXT NOT NULL DEFAULT '',
                  ts REAL NOT NULL
                );
                """
            )
            self._conn.commit()

    def ensure_admin(self, email: str, password: str) -> None:
        clean_email = str(email or "").strip().lower()
        clean_pw = str(password or "")
        if not clean_email or not clean_pw:
            return
        with self._lock:
            row = self._conn.execute("SELECT id FROM admins WHERE email = ?", (clean_email,)).fetchone()
            pw_hash = hash_password(clean_pw)
            if row:
                self._conn.execute("UPDATE admins SET password_hash = ? WHERE id = ?", (pw_hash, row["id"]))
            else:
                self._conn.execute(
                    "INSERT INTO admins (email, password_hash, role) VALUES (?, ?, 'admin')",
                    (clean_email, pw_hash),
                )
            self._conn.commit()

    def authenticate_admin(self, email: str, password: str, ttl_seconds: int = 86400) -> Optional[Dict[str, Any]]:
        clean_email = str(email or "").strip().lower()
        clean_pw = str(password or "")
        if not clean_email or not clean_pw:
            return None
        with self._lock:
            row = self._conn.execute(
                "SELECT id, email, password_hash, role FROM admins WHERE email = ?",
                (clean_email,),
            ).fetchone()
            if not row or not verify_password(clean_pw, row["password_hash"]):
                return None
            token = secrets.token_urlsafe(32)
            expires_at = time.time() + ttl_seconds
            self._conn.execute(
                "INSERT INTO sessions (token, admin_id, expires_at) VALUES (?, ?, ?)",
                (token, row["id"], expires_at),
            )
            self._conn.commit()
            return {
                "token": token,
                "expires_at": expires_at,
                "admin": {"id": row["id"], "email": row["email"], "role": row["role"]},
            }

    def get_session(self, token: str) -> Optional[Dict[str, Any]]:
        clean_token = str(token or "").strip()
        if not clean_token:
            return None
        now = time.time()
        with self._lock:
            row = self._conn.execute(
                """
                SELECT s.token, s.expires_at, a.id AS admin_id, a.email, a.role
                FROM sessions s
                JOIN admins a ON a.id = s.admin_id
                WHERE s.token = ?
                """,
                (clean_token,),
            ).fetchone()
            if not row:
                return None
            if float(row["expires_at"]) < now:
                self._conn.execute("DELETE FROM sessions WHERE token = ?", (clean_token,))
                self._conn.commit()
                return None
            return {
                "token": row["token"],
                "admin": {"id": row["admin_id"], "email": row["email"], "role": row["role"]},
            }

    def delete_session(self, token: str) -> None:
        clean_token = str(token or "").strip()
        if not clean_token:
            return
        with self._lock:
            self._conn.execute("DELETE FROM sessions WHERE token = ?", (clean_token,))
            self._conn.commit()

    def record_scan_event(self, code: str, target: str, source: str, cover_url: str, ts: float) -> int:
        with self._lock:
            cur = self._conn.execute(
                "INSERT INTO scan_events (code, target, source, cover_url, ts) VALUES (?, ?, ?, ?, ?)",
                (code, target, source, cover_url, ts),
            )
            self._conn.commit()
            return int(cur.lastrowid or 0)

    def recent_scan_events(self, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT seq, code, target, source, cover_url, ts FROM scan_events ORDER BY seq DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def close(self) -> None:
        with self._lock:
            self._conn.close()
