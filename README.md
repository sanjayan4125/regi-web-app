# Student Registration Web Application

A simple, responsive Student Registration prototype built with **HTML, CSS, JavaScript**, and a zero-dependency **Python + SQLite** backend (`http.server` and `sqlite3`).

## Features

- **Responsive registration form** with Student Name, Email, Register Number, and Course.
- **Client-side & server-side validation** for required fields, email format, and register number format/length.
- **Duplicate register number prevention** (case-insensitive) enforced both in the UI and by a SQLite `UNIQUE COLLATE NOCASE` constraint.
- **SQLite persistence** (`data/students.db`), automatically created and seeded once with 6 fictional sample students.
- **Live directory** with search, course filter, and desktop table / mobile card responsive layout.
- **Edit & Delete with confirmation**:
  - Clicking **Edit** opens a modal pre-filled with the student's details and asks for confirmation before saving updates.
  - Clicking **Delete** opens a confirmation dialog before permanently deleting the record.

## Project Structure

```text
regi-web-app/
├── app.py             # Python HTTP server, REST API routes, and validation
├── db.py              # SQLite database setup, seeding, and CRUD queries
├── data/
│   └── students.db    # Auto-generated SQLite database (git-ignored)
├── static/
│   ├── index.html     # Semantic HTML layout and modals
│   ├── styles.css     # Responsive styles (table on desktop, cards on mobile)
│   └── app.js         # Fetch API CRUD calls, validation, search/filter, modals
└── README.md
```

## How to Run

Requires **Python 3** (no `pip install` needed).

### Option 1: One-click launcher (Windows)
Double-click **`start.bat`** in this folder. It starts `python app.py` and automatically opens [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser.

### Option 2: Terminal
```bash
python app.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser.

> **Tip:** Don't use VS Code's **Go Live** (Live Server) button for this project — it cannot run the Python backend or SQLite database.

### Option 3: Auto-start with Windows
1. Press `Win + R`, type `shell:startup`, and press **Enter**.
2. Create a shortcut to `start.bat` inside that folder.

### Option 4: Host online 24/7 (Render / Railway)
`app.py` reads `HOST` and `PORT` from environment variables and includes a `Procfile` (`web: python app.py`):
- Push this repo to GitHub.
- Create a new Web Service on [Render](https://render.com) or [Railway](https://railway.app).
- Set environment variable `HOST=0.0.0.0` (the platform sets `PORT` automatically).
- Start command: `python app.py`.

## API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/students` | List all registered students |
| `GET` | `/api/students/<id>` | Fetch a single student by ID |
| `POST` | `/api/students` | Create a new registration (`409` on duplicate register number) |
| `PUT` | `/api/students/<id>` | Update an existing registration (`409` on duplicate register number) |
| `DELETE` | `/api/students/<id>` | Delete a registration by ID |

## How It Works (Quick Explanation)

1. **Frontend → Backend**: The browser submits JSON requests via `fetch()` to `/api/students` endpoints handled by `RegistrationHandler` in `app.py`.
2. **Validation**: `app.js` validates fields immediately for fast feedback, and `validate_student_payload()` in `app.py` re-validates every request so invalid data can never bypass the UI.
3. **Database Layer (`db.py`)**: All SQLite setup and queries (`init_db`, `list_students`, `get_student`, `create_student`, `update_student`, `delete_student`) are separated into `db.py`. Queries use parameterized placeholders (`?`) to prevent SQL injection, and the UI renders user text with `textContent` to prevent XSS.
4. **One-time Seeding**: A `meta` table stores `seeded = 1` after inserting the fictional sample rows, so deleting records will not unexpectedly re-insert them on restart.
