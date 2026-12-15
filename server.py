"""Сервер списка задач: регистрация, вход и личные задачи.

Хранилище: Postgres (Neon), если задана переменная DATABASE_URL,
иначе локальный SQLite-файл todo.db.

Запуск:  python server.py
Открыть: http://127.0.0.1:5000
"""

import datetime
import hashlib
import os
import re
import sqlite3
import secrets
import time
from functools import wraps
from pathlib import Path

from flask import (Flask, g, jsonify, redirect, render_template, request,
                   send_from_directory, session, url_for)

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("TODO_DB", BASE_DIR / "todo.db"))
SECRET_PATH = BASE_DIR / ".secret_key"

DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
USE_POSTGRES = bool(DATABASE_URL)

if USE_POSTGRES:
    import psycopg2
    import psycopg2.extras

    if "sslmode=" not in DATABASE_URL:
        DATABASE_URL += ("&" if "?" in DATABASE_URL else "?") + "sslmode=require"

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")
MAX_TASK_LEN = 160
DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

app = Flask(__name__, static_folder=None)


# ---------------------------------------------------------------- база данных
class Database:
    """Небольшой слой совместимости: SQL пишется с placeholder-ами "?"."""

    def __init__(self, conn):
        self.conn = conn

    def execute(self, sql, params=()):
        if USE_POSTGRES:
            sql = sql.replace("?", "%s")
            if sql.lstrip().upper().startswith("INSERT") and "RETURNING" not in sql.upper():
                sql += " RETURNING id"
            cursor = self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        else:
            cursor = self.conn.cursor()
        cursor.execute(sql, params)
        return cursor

    def commit(self):
        self.conn.commit()

    def close(self):
        self.conn.close()


def get_db():
    if "db" not in g:
        if USE_POSTGRES:
            g.db = Database(psycopg2.connect(DATABASE_URL))
        else:
            conn = sqlite3.connect(DB_PATH)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            g.db = Database(conn)
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def new_id(cursor):
    """Возвращает id только что добавленной записи."""
    if USE_POSTGRES:
        return cursor.fetchone()["id"]
    return cursor.lastrowid


POSTGRES_SCHEMA = """
    CREATE TABLE IF NOT EXISTS users (
        id            SERIAL PRIMARY KEY,
        username      TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at    TIMESTAMP NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
        ON users (lower(username));
    CREATE TABLE IF NOT EXISTS tasks (
        id         SERIAL PRIMARY KEY,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text       TEXT NOT NULL,
        completed  INTEGER NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL,
        due_date   TEXT,
        due_time   TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id, created_at DESC);
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS due_date TEXT;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS due_time TEXT;
"""

SQLITE_SCHEMA = """
    CREATE TABLE IF NOT EXISTS users (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS tasks (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text       TEXT NOT NULL,
        completed  INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        due_date   TEXT,
        due_time   TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id, created_at DESC);
"""


def init_db():
    if USE_POSTGRES:
        with psycopg2.connect(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(POSTGRES_SCHEMA)
            conn.commit()
        return

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.executescript(SQLITE_SCHEMA)
        # Миграция для баз, созданных до появления планирования по датам.
        columns = {row[1] for row in conn.execute("PRAGMA table_info(tasks)")}
        if "due_date" not in columns:
            conn.execute("ALTER TABLE tasks ADD COLUMN due_date TEXT")
        if "due_time" not in columns:
            conn.execute("ALTER TABLE tasks ADD COLUMN due_time TEXT")


# ------------------------------------------------------------------ пароли
def hash_password(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 200_000)
    return f"{salt}${digest.hex()}"


def check_password(password, stored):
    try:
        salt, _digest = stored.split("$", 1)
    except ValueError:
        return False
    expected = hash_password(password, salt)
    return secrets.compare_digest(expected, stored)


def secret_key():
    if SECRET_PATH.exists():
        return SECRET_PATH.read_text().strip()
    key = secrets.token_hex(32)
    SECRET_PATH.write_text(key)
    return key


app.secret_key = os.environ.get("TODO_SECRET") or secret_key()
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax")


# -------------------------------------------------------------------- API
def current_user():
    uid = session.get("user_id")
    if uid is None:
        return None
    return get_db().execute("SELECT id, username FROM users WHERE id = ?", (uid,)).fetchone()


def api_login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        if current_user() is None:
            return jsonify(error="Требуется вход"), 401
        return view(*args, **kwargs)
    return wrapper


def task_json(row):
    return {
        "id": row["id"],
        "text": row["text"],
        "completed": bool(row["completed"]),
        "createdAt": row["created_at"],
        "dueDate": row["due_date"],
        "dueTime": row["due_time"],
    }


def parse_due_date(value):
    """Возвращает (ok, 'YYYY-MM-DD' или None)."""
    if value is None:
        return True, None
    text = str(value).strip()
    if not text:
        return True, None
    match = DATE_RE.match(text)
    if not match:
        return False, None
    year, month, day = (int(part) for part in match.groups())
    try:
        datetime.date(year, month, day)
    except ValueError:
        return False, None
    return True, text


def parse_due_time(value):
    """Возвращает (ok, 'HH:MM' или None)."""
    if value is None:
        return True, None
    text = str(value).strip()
    if not text:
        return True, None
    if not TIME_RE.match(text):
        return False, None
    return True, text


@app.post("/api/register")
def api_register():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))

    if not USERNAME_RE.match(username):
        return jsonify(error="Логин: 3–32 символа, латиница, цифры, _ . -"), 400
    if len(password) < 6:
        return jsonify(error="Пароль должен быть не короче 6 символов"), 400

    db = get_db()
    exists = db.execute(
        "SELECT 1 FROM users WHERE lower(username) = lower(?)", (username,)
    ).fetchone()
    if exists:
        return jsonify(error="Этот логин уже занят"), 409

    cur = db.execute(
        "INSERT INTO users (username, password_hash) VALUES (?, ?)",
        (username, hash_password(password)),
    )
    user_id = new_id(cur)
    db.commit()
    session.clear()
    session["user_id"] = user_id
    return jsonify(username=username), 201


@app.post("/api/login")
def api_login():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))

    row = get_db().execute(
        "SELECT id, username, password_hash FROM users WHERE lower(username) = lower(?)",
        (username,),
    ).fetchone()
    if row is None or not check_password(password, row["password_hash"]):
        return jsonify(error="Неверный логин или пароль"), 401

    session.clear()
    session["user_id"] = row["id"]
    return jsonify(username=row["username"])


@app.post("/api/logout")
def api_logout():
    session.clear()
    return jsonify(ok=True)


@app.get("/api/me")
def api_me():
    user = current_user()
    if user is None:
        return jsonify(username=None), 200
    return jsonify(username=user["username"])


@app.get("/api/tasks")
@api_login_required
def api_tasks():
    rows = get_db().execute(
        "SELECT * FROM tasks WHERE user_id = ? ORDER BY created_at DESC, id DESC",
        (current_user()["id"],),
    ).fetchall()
    return jsonify(tasks=[task_json(r) for r in rows])


@app.post("/api/tasks")
@api_login_required
def api_add_task():
    data = request.get_json(silent=True) or {}
    text = str(data.get("text", "")).strip()[:MAX_TASK_LEN]
    if not text:
        return jsonify(error="Пустая задача"), 400

    ok_date, due_date = parse_due_date(data.get("dueDate"))
    if not ok_date:
        return jsonify(error="Неверный формат даты"), 400
    ok_time, due_time = parse_due_time(data.get("dueTime"))
    if not ok_time:
        return jsonify(error="Неверный формат времени"), 400
    if due_date is None:
        due_time = None

    db = get_db()
    cur = db.execute(
        "INSERT INTO tasks (user_id, text, completed, created_at, due_date, due_time)"
        " VALUES (?, ?, 0, ?, ?, ?)",
        (current_user()["id"], text, int(time.time() * 1000), due_date, due_time),
    )
    task_id = new_id(cur)
    db.commit()
    row = db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    return jsonify(task=task_json(row)), 201


@app.patch("/api/tasks/<int:task_id>")
@api_login_required
def api_update_task(task_id):
    data = request.get_json(silent=True) or {}
    db = get_db()
    uid = current_user()["id"]
    row = db.execute("SELECT * FROM tasks WHERE id = ? AND user_id = ?", (task_id, uid)).fetchone()
    if row is None:
        return jsonify(error="Задача не найдена"), 404

    completed = bool(data.get("completed", row["completed"]))

    if "dueDate" in data:
        ok_date, due_date = parse_due_date(data.get("dueDate"))
        if not ok_date:
            return jsonify(error="Неверный формат даты"), 400
    else:
        due_date = row["due_date"]

    if "dueTime" in data:
        ok_time, due_time = parse_due_time(data.get("dueTime"))
        if not ok_time:
            return jsonify(error="Неверный формат времени"), 400
    else:
        due_time = row["due_time"]

    if due_date is None:
        due_time = None

    db.execute(
        "UPDATE tasks SET completed = ?, due_date = ?, due_time = ? WHERE id = ? AND user_id = ?",
        (int(completed), due_date, due_time, task_id, uid),
    )
    db.commit()
    row = db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    return jsonify(task=task_json(row))


@app.delete("/api/tasks/<int:task_id>")
@api_login_required
def api_delete_task(task_id):
    db = get_db()
    cur = db.execute("DELETE FROM tasks WHERE id = ? AND user_id = ?",
                     (task_id, current_user()["id"]))
    db.commit()
    if cur.rowcount == 0:
        return jsonify(error="Задача не найдена"), 404
    return jsonify(ok=True)


@app.delete("/api/tasks")
@api_login_required
def api_clear_completed():
    db = get_db()
    cur = db.execute("DELETE FROM tasks WHERE user_id = ? AND completed = 1",
                     (current_user()["id"],))
    db.commit()
    return jsonify(deleted=cur.rowcount)


# ------------------------------------------------------- страницы и статика
@app.get("/")
def index():
    return send_from_directory(BASE_DIR, "index.html")


@app.get("/login")
def login_page():
    if current_user() is not None:
        return redirect(url_for("index"))
    return render_template("login.html")


@app.get("/<path:filename>")
def static_files(filename):
    allowed = {"styles.css", "app.js", "auth.js", "auth.css",
               "favicon.svg", "favicon.ico", "apple-touch-icon.png"}
    if filename not in allowed:
        return ("Not found", 404)
    return send_from_directory(BASE_DIR, filename)


init_db()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("TODO_DEBUG", "1") == "1" and not os.environ.get("RENDER")
    print(f"База данных: {DB_PATH}")
    print(f"Сервер: http://127.0.0.1:{port}")
    app.run(host="0.0.0.0", port=port, debug=debug)
