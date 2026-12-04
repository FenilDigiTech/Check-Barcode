# Built-in Python modules only (no external libraries needed)
import json
import os
import http.server
import hashlib
import secrets
from datetime import datetime

# File path where user accounts, sessions, and check history are saved
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.path.join(BASE_DIR, "accounts.json")


# Load accounts and sessions from accounts.json
def load_store():
    if not os.path.exists(DATA_FILE):
        return {"users": {}, "sessions": {}}

    try:
        f = open(DATA_FILE, "r", encoding="utf-8")
        data = json.load(f)
        f.close()
        if "users" not in data:
            data["users"] = {}
        if "sessions" not in data:
            data["sessions"] = {}
        return data
    except Exception:
        return {"users": {}, "sessions": {}}


# Save accounts and sessions to accounts.json
def save_store(store):
    f = open(DATA_FILE, "w", encoding="utf-8")
    json.dump(store, f, indent=2)
    f.close()


# Convert a password and salt into a secure SHA-256 text string
def hash_password(password, salt):
    text = (salt + password).encode("utf-8")
    return hashlib.sha256(text).hexdigest()


# Check if an email address has a basic valid format (name@domain.com)
def is_valid_email(email):
    if len(email) < 5 or " " in email or "@" not in email:
        return False
    parts = email.split("@")
    if len(parts) != 2:
        return False
    name_part = parts[0]
    domain_part = parts[1]
    if len(name_part) == 0 or len(domain_part) < 3 or "." not in domain_part:
        return False
    return True


# Luhn algorithm: double every 2nd digit from the right, subtract 9 if > 9, valid if sum % 10 == 0
def check_luhn(number):
    total = 0
    length = len(number)

    for i in range(length):
        digit = int(number[i])
        pos_from_right = length - 1 - i

        if pos_from_right % 2 == 1:
            doubled = digit * 2
            if doubled > 9:
                value = doubled - 9
            else:
                value = doubled
        else:
            value = digit

        total = total + value

    is_valid = (total % 10 == 0)
    return total, is_valid


# EAN-13 algorithm: multiply digits from the left by 1, 3, 1, 3..., valid if sum % 10 == 0
def check_ean13(number):
    total = 0

    for i in range(len(number)):
        digit = int(number[i])
        if i % 2 == 0:
            weight = 1
        else:
            weight = 3
        total = total + (digit * weight)

    is_valid = (total % 10 == 0)
    return total, is_valid


# Run Luhn or EAN-13 based on the selected kind
def run_check(kind, number):
    if kind == "luhn":
        return check_luhn(number)
    elif kind == "ean13":
        return check_ean13(number)
    return 0, False


# Try digits 0 to 9 at the end to find what the correct check digit should be
def find_correct_last_digit(kind, number):
    front = number[:-1]
    for d in range(10):
        test_num = front + str(d)
        total, ok = run_check(kind, test_num)
        if ok:
            return str(d)
    return "?"


# Check if the user's input has only digits and the right length
def get_input_error(kind, number):
    if len(number) == 0:
        return "You did not enter any number. Please type digits first."
    if not number.isdigit():
        return "Only digits (0-9) are allowed. Letters, spaces, or symbols make the number invalid."

    if kind == "ean13":
        if len(number) != 13:
            return "You entered " + str(len(number)) + " digits, but an EAN-13 product barcode must have exactly 13 digits."
    elif kind == "luhn":
        if len(number) < 8 or len(number) > 19:
            return "You entered " + str(len(number)) + " digits, but a Luhn card or ID number must be between 8 and 19 digits."
    else:
        return "Unknown check type. Please choose Luhn or EAN-13."

    return None


# Build clear reasons explaining why an invalid number failed
def get_invalid_reasons(kind, number, total):
    actual_last = number[-1]
    expected_last = find_correct_last_digit(kind, number)

    reasons = [
        "Check digit mismatch: your number ends with " + actual_last +
        ", but based on the other digits the check digit should be " + expected_last +
        " (calculated sum is " + str(total) + ", which is not divisible by 10).",
        "Possible cause: one digit may have been typed or read wrongly.",
        "Possible cause: two neighbouring digits may have been swapped by mistake."
    ]

    if kind == "ean13":
        reasons.append("Possible cause: the printed barcode label might be scratched, blurry, or mis-scanned.")

    return reasons


# Save one checked number to the user's history and return the updated list
def save_history(email, kind, number, is_valid, reasons):
    store = load_store()
    if email not in store["users"]:
        return []

    first_reason = ""
    if not is_valid and len(reasons) > 0:
        first_reason = reasons[0]

    entry = {
        "kind": kind,
        "number": number if len(number) > 0 else "(empty)",
        "valid": is_valid,
        "reason": first_reason,
        "time": datetime.now().strftime("%d %b %Y, %I:%M:%S %p")
    }

    history = store["users"][email]["history"]
    history.insert(0, entry)
    if len(history) > 50:
        history = history[:50]

    store["users"][email]["history"] = history
    save_store(store)
    return history


# Web server handler class for pages (GET) and API requests (POST)
class ValidatorHandler(http.server.BaseHTTPRequestHandler):

    # Send a JSON response to the browser
    def send_json(self, status_code, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    # Send an HTML, CSS, or JS file to the browser
    def send_file(self, filename, content_type):
        path = os.path.join(BASE_DIR, filename)
        if not os.path.exists(path):
            self.send_error(404, "File not found")
            return

        f = open(path, "rb")
        content = f.read()
        f.close()

        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    # Read JSON data sent in a POST request
    def read_body(self):
        length = self.headers.get("Content-Length")
        if length is None:
            return {}
        raw = self.rfile.read(int(length)).decode("utf-8")
        data = json.loads(raw)
        if isinstance(data, dict):
            return data
        return {}

    # Get the email of the currently logged-in user from the X-Session-Token header
    def current_user(self):
        token = self.headers.get("X-Session-Token")
        if not token:
            return None
        store = load_store()
        if token in store["sessions"]:
            email = store["sessions"][token]
            if email in store["users"]:
                return email
        return None

    # Create a new user account (/api/signup)
    def handle_signup(self, data):
        name = str(data.get("name", "")).strip()
        email = str(data.get("email", "")).strip().lower()
        password = str(data.get("password", ""))

        if len(name) < 2:
            self.send_json(400, {"error": "Please enter your full name (at least 2 characters)."})
            return
        if not is_valid_email(email):
            self.send_json(400, {"error": "Please enter a valid email ID (e.g. name@example.com)."})
            return
        if len(password) < 4:
            self.send_json(400, {"error": "Password must be at least 4 characters."})
            return

        store = load_store()
        if email in store["users"]:
            self.send_json(400, {"error": "You have already signed up with this email ID. Please log in instead."})
            return

        salt = secrets.token_hex(8)
        store["users"][email] = {
            "name": name,
            "salt": salt,
            "password_hash": hash_password(password, salt),
            "history": []
        }
        save_store(store)

        self.send_json(200, {
            "ok": True,
            "email": email,
            "name": name,
            "message": "Account created successfully! Please log in with your email ID and password."
        })

    # Log in an existing user (/api/login)
    def handle_login(self, data):
        email = str(data.get("email", "")).strip().lower()
        password = str(data.get("password", ""))

        if len(email) == 0 or len(password) == 0:
            self.send_json(400, {"error": "Please enter both email ID and password."})
            return
        if not is_valid_email(email):
            self.send_json(400, {"error": "Please enter a valid email ID (e.g. name@example.com)."})
            return

        store = load_store()
        if email not in store["users"]:
            self.send_json(401, {"error": "You have not signed up yet with this email ID. Please sign up first."})
            return

        user = store["users"][email]
        if hash_password(password, user["salt"]) != user["password_hash"]:
            self.send_json(401, {"error": "Incorrect password. Please try again."})
            return

        token = secrets.token_hex(16)
        store["sessions"][token] = email
        save_store(store)

        self.send_json(200, {
            "email": email,
            "name": user.get("name", email),
            "token": token,
            "history": user["history"]
        })

    # Log out the current user (/api/logout)
    def handle_logout(self):
        token = self.headers.get("X-Session-Token")
        if token:
            store = load_store()
            if token in store["sessions"]:
                del store["sessions"][token]
                save_store(store)
        self.send_json(200, {"ok": True})

    # Validate a card number or barcode and save it to history (/api/validate)
    def handle_validate(self, data):
        email = self.current_user()
        if email is None:
            self.send_json(401, {"error": "Please log in first to check numbers and save history."})
            return

        kind = str(data.get("kind", "")).strip()
        number = str(data.get("number", "")).strip()

        error_msg = get_input_error(kind, number)
        if error_msg is not None:
            reasons = [error_msg]
            history = save_history(email, kind, number, False, reasons)
            self.send_json(400, {
                "kind": kind,
                "number": number,
                "valid": False,
                "error": error_msg,
                "reasons": reasons,
                "history": history
            })
            return

        total, is_valid = run_check(kind, number)
        reasons = [] if is_valid else get_invalid_reasons(kind, number, total)
        history = save_history(email, kind, number, is_valid, reasons)

        self.send_json(200, {
            "kind": kind,
            "number": number,
            "total": total,
            "valid": is_valid,
            "reasons": reasons,
            "history": history
        })

    # Clear all saved history for the current user (/api/history/clear)
    def handle_clear_history(self):
        email = self.current_user()
        if email is None:
            self.send_json(401, {"error": "Please log in first."})
            return

        store = load_store()
        store["users"][email]["history"] = []
        save_store(store)
        self.send_json(200, {"history": []})

    # Handle GET requests (web page, CSS, JS, and session check)
    def do_GET(self):
        if self.path == "/" or self.path == "/index.html":
            self.send_file("index.html", "text/html; charset=utf-8")
        elif self.path == "/style.css":
            self.send_file("style.css", "text/css; charset=utf-8")
        elif self.path == "/script.js":
            self.send_file("script.js", "application/javascript; charset=utf-8")
        elif self.path == "/api/me":
            email = self.current_user()
            if email is None:
                self.send_json(401, {"error": "Not logged in."})
                return
            store = load_store()
            user = store["users"][email]
            self.send_json(200, {
                "email": email,
                "name": user.get("name", email),
                "history": user["history"]
            })
        else:
            self.send_error(404, "Page not found")

    # Route POST requests to the matching handler method
    def do_POST(self):
        try:
            data = self.read_body()
        except Exception:
            self.send_json(400, {"error": "Invalid JSON request body."})
            return

        if self.path == "/api/signup":
            self.handle_signup(data)
        elif self.path == "/api/login":
            self.handle_login(data)
        elif self.path == "/api/logout":
            self.handle_logout()
        elif self.path == "/api/validate":
            self.handle_validate(data)
        elif self.path == "/api/history/clear":
            self.handle_clear_history()
        else:
            self.send_json(404, {"error": "API endpoint not found."})


# Start the server on http://localhost:8000
def start_server():
    http.server.HTTPServer.allow_reuse_address = True
    httpd = http.server.HTTPServer(("", 8000), ValidatorHandler)
    print("Barcode and Card Number Validator Lab running at http://localhost:8000")
    httpd.serve_forever()


if __name__ == "__main__":
    start_server()
