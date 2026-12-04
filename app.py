# Import required built-in modules only (no external packages)
import json
import os
import http.server
import hashlib
import secrets
from datetime import datetime


# Get the path of the JSON file used to store user accounts and history
def get_data_file_path():
    base_dir = os.path.dirname(os.path.abspath(__file__))
    return os.path.join(base_dir, "accounts.json")


# Load all user accounts and active sessions from the JSON file
def load_store():
    file_path = get_data_file_path()
    if not os.path.exists(file_path):
        return {"users": {}, "sessions": {}}

    try:
        f = open(file_path, "r", encoding="utf-8")
        data = json.load(f)
        f.close()
        if "users" not in data:
            data["users"] = {}
        if "sessions" not in data:
            data["sessions"] = {}
        return data
    except Exception:
        return {"users": {}, "sessions": {}}


# Save all accounts, sessions, and history safely to the JSON file
def save_store(store):
    file_path = get_data_file_path()
    f = open(file_path, "w", encoding="utf-8")
    json.dump(store, f, indent=2)
    f.close()


# Hash a password together with a per-user salt using SHA-256
def hash_password(password, salt):
    combined = (salt + password).encode("utf-8")
    return hashlib.sha256(combined).hexdigest()


# Validate basic email format using plain conditions
def is_valid_email(email_str):
    if len(email_str) < 5 or " " in email_str:
        return False
    if "@" not in email_str:
        return False
    parts = email_str.split("@")
    if len(parts) != 2:
        return False
    local_part = parts[0]
    domain_part = parts[1]
    if len(local_part) == 0 or len(domain_part) < 3:
        return False
    if "." not in domain_part:
        return False
    return True


# Calculate the total sum and validity of a card or ID number using the Luhn algorithm
def calculate_luhn(number_str):
    total = 0
    length = len(number_str)

    # Loop through each digit from left to right
    for i in range(length):
        digit = int(number_str[i])
        pos_from_right = length - 1 - i

        # Double every second digit counting from the right
        if pos_from_right % 2 == 1:
            doubled = digit * 2
            if doubled > 9:
                value = doubled - 9
            else:
                value = doubled
        else:
            value = digit

        total = total + value

    if total % 10 == 0:
        is_valid = True
    else:
        is_valid = False

    return total, is_valid


# Calculate the weighted sum and validity of a product barcode using EAN-13
def calculate_ean13(number_str):
    total = 0
    length = len(number_str)

    # Multiply digits from left to right using alternating weights 1, 3, 1, 3...
    for i in range(length):
        digit = int(number_str[i])
        if i % 2 == 0:
            weight = 1
        else:
            weight = 3

        value = digit * weight
        total = total + value

    if total % 10 == 0:
        is_valid = True
    else:
        is_valid = False

    return total, is_valid


# Run the matching check-digit algorithm based on the selected kind
def run_algorithm(kind, number_str):
    if kind == "luhn":
        return calculate_luhn(number_str)
    elif kind == "ean13":
        return calculate_ean13(number_str)
    return 0, False


# Find what the final check digit should be by trying digits 0 through 9
def find_expected_check_digit(kind, number_str):
    prefix = number_str[:-1]

    for candidate in range(10):
        test_number = prefix + str(candidate)
        total, is_valid = run_algorithm(kind, test_number)
        if is_valid:
            return str(candidate)

    return "?"


# Check input rules (non-empty, digits only, required length) and return an error message if invalid
def validate_input(kind, number_str):
    if len(number_str) == 0:
        return "You did not enter any number. Please type digits first."

    if not number_str.isdigit():
        return "Only digits (0-9) are allowed. Letters, spaces, or symbols make the number invalid."

    if kind == "ean13":
        if len(number_str) != 13:
            return "You entered " + str(len(number_str)) + " digits, but an EAN-13 product barcode must have exactly 13 digits."
    elif kind == "luhn":
        if len(number_str) < 8 or len(number_str) > 19:
            return "You entered " + str(len(number_str)) + " digits, but a Luhn card or ID number must be between 8 and 19 digits."
    else:
        return "Unknown check type. Please choose Luhn or EAN-13."

    return None


# Build a list of clear reasons explaining why an invalid number failed
def build_invalid_reasons(kind, number_str, total):
    reasons = []
    actual_last = number_str[-1]
    expected_last = find_expected_check_digit(kind, number_str)

    reasons.append(
        "Check digit mismatch: your number ends with " + actual_last +
        ", but based on the other digits the check digit should be " + expected_last +
        " (calculated sum is " + str(total) + ", which is not divisible by 10)."
    )
    reasons.append("Possible cause: one digit may have been typed or read wrongly.")
    reasons.append("Possible cause: two neighbouring digits may have been swapped by mistake.")

    if kind == "ean13":
        reasons.append("Possible cause: the printed barcode label might be scratched, blurry, or mis-scanned.")

    return reasons


# Save a newly checked number into the logged-in user's account history
def add_history_to_user(email, kind, number_str, is_valid, reasons):
    store = load_store()
    if email not in store["users"]:
        return

    display_number = number_str if len(number_str) > 0 else "(empty)"
    first_reason = ""
    if not is_valid and len(reasons) > 0:
        first_reason = reasons[0]

    # Format the current timestamp in a readable format
    now_str = datetime.now().strftime("%d %b %Y, %I:%M:%S %p")

    entry = {
        "kind": kind,
        "number": display_number,
        "valid": is_valid,
        "reason": first_reason,
        "time": now_str
    }

    # Insert the newest entry at the top and keep at most 50 entries
    user_history = store["users"][email]["history"]
    user_history.insert(0, entry)
    if len(user_history) > 50:
        user_history = user_history[:50]
    store["users"][email]["history"] = user_history
    save_store(store)


# Request handler class that handles HTTP GET and POST requests
class ValidatorHandler(http.server.BaseHTTPRequestHandler):

    # Send a JSON response with proper headers and status code
    def send_json(self, status_code, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    # Read and serve static files (HTML, CSS, JS) from disk
    def serve_file(self, filename, content_type):
        base_dir = os.path.dirname(os.path.abspath(__file__))
        file_path = os.path.join(base_dir, filename)

        if not os.path.exists(file_path):
            self.send_error(404, "File not found")
            return

        f = open(file_path, "rb")
        content = f.read()
        f.close()

        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    # Read and parse the JSON body from a POST request
    def read_json_body(self):
        length_header = self.headers.get("Content-Length")
        if length_header is None:
            return None
        content_length = int(length_header)
        raw_data = self.rfile.read(content_length)
        text_data = raw_data.decode("utf-8")
        return json.loads(text_data)

    # Verify the X-Session-Token header and return the logged-in user's email
    def get_logged_in_user(self):
        token = self.headers.get("X-Session-Token")
        if token is None or len(token.strip()) == 0:
            return None

        store = load_store()
        if token in store["sessions"]:
            email = store["sessions"][token]
            if email in store["users"]:
                return email

        return None

    # Handle all GET requests (static pages and /api/me)
    def do_GET(self):
        if self.path == "/" or self.path == "/index.html":
            self.serve_file("index.html", "text/html; charset=utf-8")
        elif self.path == "/style.css":
            self.serve_file("style.css", "text/css; charset=utf-8")
        elif self.path == "/script.js":
            self.serve_file("script.js", "application/javascript; charset=utf-8")
        elif self.path == "/api/me":
            email = self.get_logged_in_user()
            if email is None:
                self.send_json(401, {"error": "Not logged in."})
                return

            store = load_store()
            user_data = store["users"][email]
            full_name = user_data.get("name", email)
            self.send_json(200, {
                "email": email,
                "name": full_name,
                "history": user_data["history"]
            })
        else:
            self.send_error(404, "Page not found")

    # Handle all POST API requests (signup, login, logout, validate, clear history)
    def do_POST(self):
        try:
            data = self.read_json_body()
        except Exception:
            self.send_json(400, {"error": "Invalid JSON request body."})
            return

        if data is None or not isinstance(data, dict):
            data = {}

        # 1. Create a new account (/api/signup) - user must log in afterward
        if self.path == "/api/signup":
            full_name = str(data.get("name", "")).strip()
            email = str(data.get("email", "")).strip().lower()
            password = str(data.get("password", ""))

            if len(full_name) < 2:
                self.send_json(400, {"error": "Please enter your full name (at least 2 characters)."})
                return

            if not is_valid_email(email):
                self.send_json(400, {"error": "Please enter a valid email ID (e.g. name@example.com)."})
                return

            if len(password) < 4:
                self.send_json(400, {"error": "Password must be at least 4 characters."})
                return

            store = load_store()
            # Reject duplicate signups and prompt the user to log in instead
            if email in store["users"]:
                self.send_json(400, {"error": "You have already signed up with this email ID. Please log in instead."})
                return

            # Generate a random salt and hash the password before saving (no session token issued here)
            salt = secrets.token_hex(8)
            pw_hash = hash_password(password, salt)

            store["users"][email] = {
                "name": full_name,
                "salt": salt,
                "password_hash": pw_hash,
                "history": []
            }
            save_store(store)

            self.send_json(200, {
                "ok": True,
                "email": email,
                "name": full_name,
                "message": "Account created successfully! Please log in with your email ID and password."
            })

        # 2. Log into an existing account (/api/login) - reject unregistered email IDs
        elif self.path == "/api/login":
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

            user_record = store["users"][email]
            expected_hash = user_record["password_hash"]
            given_hash = hash_password(password, user_record["salt"])

            if given_hash != expected_hash:
                self.send_json(401, {"error": "Incorrect password. Please try again."})
                return

            token = secrets.token_hex(16)
            store["sessions"][token] = email
            save_store(store)

            full_name = user_record.get("name", email)
            self.send_json(200, {
                "email": email,
                "name": full_name,
                "token": token,
                "history": user_record["history"]
            })

        # 3. Log out and remove the active session token (/api/logout)
        elif self.path == "/api/logout":
            token = self.headers.get("X-Session-Token")
            if token:
                store = load_store()
                if token in store["sessions"]:
                    del store["sessions"][token]
                    save_store(store)
            self.send_json(200, {"ok": True})

        # 4. Validate a number and automatically save it to the user's account history (/api/validate)
        elif self.path == "/api/validate":
            email = self.get_logged_in_user()
            if email is None:
                self.send_json(401, {"error": "Please log in first to check numbers and save history."})
                return

            kind = str(data.get("kind", "")).strip()
            number_str = str(data.get("number", "")).strip()

            input_error = validate_input(kind, number_str)
            if input_error is not None:
                reasons = [input_error]
                add_history_to_user(email, kind, number_str, False, reasons)
                store = load_store()
                self.send_json(400, {
                    "kind": kind,
                    "number": number_str,
                    "valid": False,
                    "error": input_error,
                    "reasons": reasons,
                    "history": store["users"][email]["history"]
                })
                return

            total, is_valid = run_algorithm(kind, number_str)

            if is_valid:
                reasons = []
                add_history_to_user(email, kind, number_str, True, reasons)
                store = load_store()
                self.send_json(200, {
                    "kind": kind,
                    "number": number_str,
                    "total": total,
                    "valid": True,
                    "reasons": [],
                    "history": store["users"][email]["history"]
                })
            else:
                reasons = build_invalid_reasons(kind, number_str, total)
                add_history_to_user(email, kind, number_str, False, reasons)
                store = load_store()
                self.send_json(200, {
                    "kind": kind,
                    "number": number_str,
                    "total": total,
                    "valid": False,
                    "reasons": reasons,
                    "history": store["users"][email]["history"]
                })

        # 5. Clear all saved check history for the logged-in user (/api/history/clear)
        elif self.path == "/api/history/clear":
            email = self.get_logged_in_user()
            if email is None:
                self.send_json(401, {"error": "Please log in first."})
                return

            store = load_store()
            store["users"][email]["history"] = []
            save_store(store)
            self.send_json(200, {"history": []})

        else:
            self.send_json(404, {"error": "API endpoint not found."})


# Start the local web server on port 8000
def start_server():
    # Allow immediate port reuse when restarting the server
    http.server.HTTPServer.allow_reuse_address = True
    server_address = ("", 8000)
    httpd = http.server.HTTPServer(server_address, ValidatorHandler)
    print("Barcode and Card Number Validator Lab running at http://localhost:8000")
    httpd.serve_forever()


# Start the server when this script is run directly
if __name__ == "__main__":
    start_server()
