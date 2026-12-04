# Barcode and Card Number Validator Lab

A beginner-friendly web application built with **pure Python** (standard library only) and **vanilla HTML, CSS, and JavaScript**. It validates bank card and ID numbers using the **Luhn algorithm** and retail product barcodes using the **EAN-13 algorithm**, plays an error beep and explains why invalid numbers fail, and saves every user's check history to their account.

## Features

- **Account Authentication (Sign Up & Login)**
  - Users sign up with **Full Name**, **Username**, and **Password**, then log in to access the validator.
  - Login is blocked for unregistered accounts, and duplicate usernames cannot sign up twice.
  - Passwords are salted and hashed with SHA-256 (`hashlib`), and user accounts, sessions, and check history are persisted in `accounts.json` at runtime.
- **Luhn Card / ID Validator + Live Card Preview**
  - Validates 8–19 digit numbers using the Luhn check-digit formula.
  - Live card preview formats digits in groups of 4, detects card prefixes (`VISA`, `MASTERCARD`, `AMEX`, `DISCOVER`, or `CARD / ID`), displays the logged-in user's name as the cardholder, and highlights `VALID` or `INVALID`.
- **EAN-13 Barcode Validator + Live Barcode Tag + Camera Scanner**
  - Validates 13-digit product barcodes using alternating weights (`1, 3, 1, 3...`).
  - Live product tag preview draws dynamic vertical bars, formats the 13 digits, and sweeps a red laser line on validation.
  - Built-in **Scan Product Barcode** camera scanner uses the browser's `getUserMedia` and `BarcodeDetector` APIs (supported in Chrome and Edge).
- **Error Sound & Failure Reasons**
  - Valid numbers show a clean **VALID** badge.
  - Invalid numbers play a two-tone scanner error beep via the Web Audio API and explain why they failed (expected check digit mismatch, wrong length, non-digits, or common typing/swap/label-read causes).
- **Automatic Per-Account History**
  - Every validation is saved automatically under the logged-in user's account and restored on future logins, with a **Clear History** button.

## Project Structure

```text
validator-lab/
├── app.py       # Python HTTP server (http.server, json, os, hashlib, secrets, datetime)
├── index.html   # Login/Sign Up view and Luhn, EAN-13, and History tabs
├── style.css    # Retail barcode scanner theme, background animations, and responsive layout
└── script.js    # Vanilla JS for auth, fetch API calls, live previews, audio beep, and camera scan
```

## How the Algorithms Work

- **Luhn**: Counting from the right, double every second digit (subtract 9 if above 9), sum all values, and check if `total % 10 == 0`.
- **EAN-13**: From the left, multiply digits by alternating weights `1, 3, 1, 3...`, sum all values, and check if `total % 10 == 0`.

## API Endpoints

- `POST /api/signup` — Create a new account (`{name, username, password}`)
- `POST /api/login` — Log into an existing account (`{username, password}`)
- `POST /api/logout` — End the active session
- `GET /api/me` — Restore the current session and account history
- `POST /api/validate` — Validate a `luhn` or `ean13` number and save it to account history
- `POST /api/history/clear` — Clear saved history for the logged-in account

## How to Run

1. Open a terminal in the `validator-lab` folder:
   ```zsh
   cd validator-lab
   python3 app.py
   ```
2. Open your browser and visit:
   ```text
   http://localhost:8000
   ```
3. Sign up with your name, username, and password, then log in to start checking cards and scanning product barcodes.

## Sample Test Numbers

- **Valid Luhn**: `79927398713`
- **Valid EAN-13**: `4006381333931`
