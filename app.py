"""Simple Student Registration Web Application backend.

Handles HTTP requests, static file serving, and input validation.
All SQLite database operations live in db.py.
"""

from __future__ import annotations

import json
import mimetypes
import os
import re
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import db

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8000"))

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
REGISTER_NO_RE = re.compile(r"^[A-Za-z0-9\-_/]+$")


def validate_student_payload(payload: Any) -> tuple[dict[str, str] | None, dict[str, str]]:
    """Validate and normalize student fields. Returns (clean_data, field_errors)."""
    if not isinstance(payload, dict):
        return None, {"_form": "Request body must be a JSON object."}

    name = str(payload.get("name") or "").strip()
    email = str(payload.get("email") or "").strip().lower()
    register_number = str(payload.get("register_number") or "").strip().upper()
    course = str(payload.get("course") or "").strip()

    errors: dict[str, str] = {}

    if not name:
        errors["name"] = "Student name is required."
    elif len(name) < 2:
        errors["name"] = "Student name must be at least 2 characters."
    elif len(name) > 100:
        errors["name"] = "Student name must be 100 characters or fewer."

    if not email:
        errors["email"] = "Email address is required."
    elif len(email) > 150 or not EMAIL_RE.match(email):
        errors["email"] = "Please enter a valid email address."

    if not register_number:
        errors["register_number"] = "Register number is required."
    elif len(register_number) < 3 or len(register_number) > 30:
        errors["register_number"] = "Register number must be between 3 and 30 characters."
    elif not REGISTER_NO_RE.match(register_number):
        errors["register_number"] = (
            "Use only letters, numbers, hyphens (-), underscores (_), or slashes (/)."
        )

    if not course:
        errors["course"] = "Please select or enter a course."
    elif len(course) < 2 or len(course) > 100:
        errors["course"] = "Course name must be between 2 and 100 characters."

    if errors:
        return None, errors

    return {
        "name": name,
        "email": email,
        "register_number": register_number,
        "course": course,
    }, {}


class RegistrationHandler(BaseHTTPRequestHandler):
    """Handles REST API requests under /api/students and serves static files."""

    server_version = "StudentRegistry/1.0"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        print(f"[{self.log_date_time_string()}] {format % args}")

    def send_json(self, status: HTTPStatus, data: dict[str, Any]) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self) -> tuple[Any | None, str | None]:
        length_header = self.headers.get("Content-Length")
        if length_header is None:
            return None, "Missing Content-Length header."
        try:
            length = int(length_header)
        except ValueError:
            return None, "Invalid Content-Length header."
        if length <= 0 or length > 1_000_000:
            return None, "Request body size is invalid."
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8")), None
        except (UnicodeDecodeError, json.JSONDecodeError):
            return None, "Invalid JSON payload."

    def parse_student_id(self, path: str) -> int | None:
        parts = path.strip("/").split("/")
        if len(parts) == 3 and parts[0] == "api" and parts[1] == "students":
            if parts[2].isdigit():
                return int(parts[2])
        return None

    def serve_static(self, path: str) -> None:
        if path in ("", "/"):
            target = STATIC_DIR / "index.html"
        else:
            rel = path.lstrip("/")
            candidate = (STATIC_DIR / rel).resolve()
            try:
                candidate.relative_to(STATIC_DIR.resolve())
            except ValueError:
                self.send_json(HTTPStatus.FORBIDDEN, {"error": "Access denied."})
                return
            target = candidate

        if not target.is_file():
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "File not found."})
            return

        content_type, _ = mimetypes.guess_type(str(target))
        if not content_type:
            content_type = "application/octet-stream"
        if content_type.startswith("text/") or content_type == "application/javascript":
            content_type += "; charset=utf-8"

        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ---- HTTP verb handlers ----

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/students":
            self.handle_list_students()
            return

        student_id = self.parse_student_id(path)
        if student_id is not None:
            self.handle_get_student(student_id)
            return

        if path.startswith("/api/"):
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
            return

        self.serve_static(path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/students":
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
            return
        self.handle_create_student()

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        student_id = self.parse_student_id(parsed.path)
        if student_id is None:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
            return
        self.handle_update_student(student_id)

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        student_id = self.parse_student_id(parsed.path)
        if student_id is None:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
            return
        self.handle_delete_student(student_id)

    # ---- CRUD operations ----

    def handle_list_students(self) -> None:
        self.send_json(HTTPStatus.OK, {"students": db.list_students()})

    def handle_get_student(self, student_id: int) -> None:
        student = db.get_student(student_id)
        if student is None:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Student not found."})
            return
        self.send_json(HTTPStatus.OK, {"student": student})

    def handle_create_student(self) -> None:
        payload, err = self.read_json_body()
        if err:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": err})
            return

        data, field_errors = validate_student_payload(payload)
        if field_errors or data is None:
            self.send_json(
                HTTPStatus.BAD_REQUEST,
                {
                    "error": "Please fix the highlighted validation errors.",
                    "fields": field_errors,
                },
            )
            return

        try:
            student = db.create_student(data)
        except db.DuplicateRegisterNumberError:
            self.send_json(
                HTTPStatus.CONFLICT,
                {
                    "error": f"Register number {data['register_number']} is already registered.",
                    "fields": {
                        "register_number": f"Register number {data['register_number']} already exists."
                    },
                },
            )
            return

        self.send_json(
            HTTPStatus.CREATED,
            {
                "message": "Student registered successfully.",
                "student": student,
            },
        )

    def handle_update_student(self, student_id: int) -> None:
        payload, err = self.read_json_body()
        if err:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": err})
            return

        data, field_errors = validate_student_payload(payload)
        if field_errors or data is None:
            self.send_json(
                HTTPStatus.BAD_REQUEST,
                {
                    "error": "Please fix the highlighted validation errors.",
                    "fields": field_errors,
                },
            )
            return

        try:
            student = db.update_student(student_id, data)
        except db.DuplicateRegisterNumberError:
            self.send_json(
                HTTPStatus.CONFLICT,
                {
                    "error": f"Register number {data['register_number']} is already assigned to another student.",
                    "fields": {
                        "register_number": f"Register number {data['register_number']} already exists."
                    },
                },
            )
            return

        if student is None:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Student not found."})
            return

        self.send_json(
            HTTPStatus.OK,
            {
                "message": "Student registration updated successfully.",
                "student": student,
            },
        )

    def handle_delete_student(self, student_id: int) -> None:
        deleted = db.delete_student(student_id)
        if deleted is None:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Student not found."})
            return

        self.send_json(
            HTTPStatus.OK,
            {
                "message": f"Deleted registration for {deleted['name']}.",
                "deleted_id": student_id,
            },
        )


def run_server(host: str = HOST, port: int = PORT) -> None:
    db.init_db()
    server = ThreadingHTTPServer((host, port), RegistrationHandler)
    print(f"Student Registration Web App running at http://{host}:{port}")
    print(f"SQLite database: {db.DB_PATH}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()
