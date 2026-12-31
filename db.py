"""Database layer for the Student Registration Web Application.

All SQLite setup and SQL queries live here so app.py only handles
HTTP requests, validation, and responses.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "students.db"

PASSWORD_ITERATIONS = 200_000
SESSION_HOURS = 24

SAMPLE_STUDENTS = [
    ("Aarav Mehta", "aarav.mehta@example.edu", "REG-2026-001", "B.Sc. Computer Science"),
    ("Clara Bennett", "clara.bennett@example.edu", "REG-2026-002", "B.Sc. Data Science"),
    ("Daniel Okafor", "daniel.okafor@example.edu", "REG-2026-003", "B.Tech Information Technology"),
    ("Hannah Sato", "hannah.sato@example.edu", "REG-2026-004", "B.Des. Interaction Design"),
    ("Lucas Morales", "lucas.morales@example.edu", "REG-2026-005", "B.A. Economics"),
    ("Priya Nair", "priya.nair@example.edu", "REG-2026-006", "BBA Business Management"),
]


class DuplicateRegisterNumberError(Exception):
    """Raised when a register number already exists in the database."""


class AdminPasswordAlreadySetError(Exception):
    """Raised when trying to set the initial admin password a second time."""


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@contextmanager
def get_connection() -> Iterator[sqlite3.Connection]:
    """Open SQLite connection, commit on success, rollback on error, and close."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Create database tables and seed fictional sample records once."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS students (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                register_number TEXT NOT NULL UNIQUE COLLATE NOCASE,
                course TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS admin_sessions (
                token TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            )
            """
        )
        seeded = conn.execute(
            "SELECT value FROM meta WHERE key = 'seeded'"
        ).fetchone()
        if not seeded:
            now = utc_now_iso()
            conn.executemany(
                """
                INSERT INTO students (name, email, register_number, course, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                [
                    (name, email, reg_no, course, now, now)
                    for name, email, reg_no, course in SAMPLE_STUDENTS
                ],
            )
            conn.execute(
                "INSERT INTO meta (key, value) VALUES ('seeded', '1')"
            )


def serialize_student(row: sqlite3.Row) -> dict[str, Any]:
    """Convert a SQLite row into a JSON-friendly dictionary."""
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "register_number": row["register_number"],
        "course": row["course"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_students() -> list[dict[str, Any]]:
    """Return all registered students, newest first."""
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM students ORDER BY id DESC").fetchall()
    return [serialize_student(row) for row in rows]


def get_student(student_id: int) -> dict[str, Any] | None:
    """Return one student by ID, or None if not found."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM students WHERE id = ?",
            (student_id,),
        ).fetchone()
    return serialize_student(row) if row is not None else None


def create_student(data: dict[str, str]) -> dict[str, Any]:
    """Insert a new student row and return the saved record."""
    now = utc_now_iso()
    try:
        with get_connection() as conn:
            cursor = conn.execute(
                """
                INSERT INTO students (name, email, register_number, course, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    data["name"],
                    data["email"],
                    data["register_number"],
                    data["course"],
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM students WHERE id = ?",
                (cursor.lastrowid,),
            ).fetchone()
    except sqlite3.IntegrityError as exc:
        raise DuplicateRegisterNumberError(data["register_number"]) from exc

    return serialize_student(row)


def update_student(student_id: int, data: dict[str, str]) -> dict[str, Any] | None:
    """Update a student row. Returns None if not found."""
    now = utc_now_iso()
    try:
        with get_connection() as conn:
            existing = conn.execute(
                "SELECT id FROM students WHERE id = ?",
                (student_id,),
            ).fetchone()
            if existing is None:
                return None

            conn.execute(
                """
                UPDATE students
                SET name = ?, email = ?, register_number = ?, course = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    data["name"],
                    data["email"],
                    data["register_number"],
                    data["course"],
                    now,
                    student_id,
                ),
            )
            row = conn.execute(
                "SELECT * FROM students WHERE id = ?",
                (student_id,),
            ).fetchone()
    except sqlite3.IntegrityError as exc:
        raise DuplicateRegisterNumberError(data["register_number"]) from exc

    return serialize_student(row)


def delete_student(student_id: int) -> dict[str, Any] | None:
    """Delete a student row and return the deleted record, or None if not found."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM students WHERE id = ?",
            (student_id,),
        ).fetchone()
        if row is None:
            return None
        conn.execute("DELETE FROM students WHERE id = ?", (student_id,))
    return serialize_student(row)


# ---- Admin password & session helpers ----

def _hash_password(password: str, salt_hex: str) -> str:
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        bytes.fromhex(salt_hex),
        PASSWORD_ITERATIONS,
    )
    return digest.hex()


def has_admin_password() -> bool:
    """Return True if an admin password has already been configured."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT value FROM meta WHERE key = 'admin_password_hash'"
        ).fetchone()
    return row is not None


def set_admin_password(password: str) -> None:
    """Set the admin password once (only allowed before first setup)."""
    salt_hex = secrets.token_hex(16)
    pw_hash = _hash_password(password, salt_hex)
    with get_connection() as conn:
        existing = conn.execute(
            "SELECT value FROM meta WHERE key = 'admin_password_hash'"
        ).fetchone()
        if existing is not None:
            raise AdminPasswordAlreadySetError("Admin password is already set.")
        conn.execute(
            "INSERT INTO meta (key, value) VALUES ('admin_password_salt', ?)",
            (salt_hex,),
        )
        conn.execute(
            "INSERT INTO meta (key, value) VALUES ('admin_password_hash', ?)",
            (pw_hash,),
        )


def verify_admin_password(password: str) -> bool:
    """Verify a password against the stored salted PBKDF2-SHA256 hash."""
    with get_connection() as conn:
        salt_row = conn.execute(
            "SELECT value FROM meta WHERE key = 'admin_password_salt'"
        ).fetchone()
        hash_row = conn.execute(
            "SELECT value FROM meta WHERE key = 'admin_password_hash'"
        ).fetchone()
    if salt_row is None or hash_row is None:
        return False
    candidate_hash = _hash_password(password, salt_row["value"])
    return hmac.compare_digest(candidate_hash, hash_row["value"])


def create_admin_session() -> str:
    """Create a 24-hour admin session token and store it in SQLite."""
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=SESSION_HOURS)
    now_iso = now.isoformat(timespec="seconds")
    expires_iso = expires.isoformat(timespec="seconds")
    with get_connection() as conn:
        conn.execute("DELETE FROM admin_sessions WHERE expires_at <= ?", (now_iso,))
        conn.execute(
            "INSERT INTO admin_sessions (token, created_at, expires_at) VALUES (?, ?, ?)",
            (token, now_iso, expires_iso),
        )
    return token


def is_valid_admin_session(token: str | None) -> bool:
    """Return True if the session token exists and has not expired."""
    if not token:
        return False
    now_iso = utc_now_iso()
    with get_connection() as conn:
        row = conn.execute(
            "SELECT expires_at FROM admin_sessions WHERE token = ?",
            (token,),
        ).fetchone()
        if row is None:
            return False
        if row["expires_at"] <= now_iso:
            conn.execute("DELETE FROM admin_sessions WHERE token = ?", (token,))
            return False
    return True


def delete_admin_session(token: str | None) -> None:
    """Remove an admin session token from SQLite."""
    if not token:
        return
    with get_connection() as conn:
        conn.execute("DELETE FROM admin_sessions WHERE token = ?", (token,))
