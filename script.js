// Global state variables for camera streams, scan timers, auth mode, and session token
var activeStream = null;
var scanTimer = null;
var activeCardStream = null;
var cardScanTimer = null;
var authMode = "login";
var tokenStorageKey = "validator_lab_session_token";
var localStoreKey = "validator_lab_local_store";
var currentHistory = [];
var audioCtx = null;

// Play a two-tone scanner error beep using the Web Audio API when a check is invalid
function playErrorSound() {
  try {
    var AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      return;
    }

    if (audioCtx === null) {
      audioCtx = new AudioContextClass();
    }

    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }

    var now = audioCtx.currentTime;

    // First low beep tone (300 Hz)
    var osc1 = audioCtx.createOscillator();
    var gain1 = audioCtx.createGain();
    osc1.type = "sawtooth";
    osc1.frequency.setValueAtTime(300, now);
    gain1.gain.setValueAtTime(0.14, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc1.connect(gain1);
    gain1.connect(audioCtx.destination);
    osc1.start(now);
    osc1.stop(now + 0.13);

    // Second lower error beep tone (200 Hz)
    var osc2 = audioCtx.createOscillator();
    var gain2 = audioCtx.createGain();
    osc2.type = "sawtooth";
    osc2.frequency.setValueAtTime(200, now + 0.15);
    gain2.gain.setValueAtTime(0.16, now + 0.15);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc2.connect(gain2);
    gain2.connect(audioCtx.destination);
    osc2.start(now + 0.15);
    osc2.stop(now + 0.36);
  } catch (err) {
    // Ignore audio errors if blocked by browser autoplay policy
  }
}

// Draw random-width vertical barcode bars in the hero scanner box
function drawHeroBarcode() {
  var container = document.getElementById("hero-barcode");
  container.innerHTML = "";

  var widths = [2, 3, 4, 6, 8];
  var totalBars = 36;

  for (var i = 0; i < totalBars; i = i + 1) {
    var bar = document.createElement("div");
    bar.className = "barcode-bar";
    var randomIndex = Math.floor(Math.random() * widths.length);
    bar.style.width = widths[randomIndex] + "px";
    container.appendChild(bar);
  }
}

// Update the live card preview on the side whenever the user types in the Luhn input
function updateCardPreview(rawText) {
  var cardBox = document.getElementById("luhn-card-preview");
  var networkEl = document.getElementById("luhn-card-network");
  var displayEl = document.getElementById("luhn-card-number-display");
  var statusPill = document.getElementById("luhn-card-status");

  var clean = rawText.trim();

  // Reset validation highlight while typing
  cardBox.classList.remove("preview-valid", "preview-invalid");
  statusPill.classList.remove("is-good", "is-bad");

  if (clean.length === 0) {
    networkEl.textContent = "CARD / ID";
    displayEl.textContent = "•••• •••• •••• ••••";
    statusPill.textContent = "READY";
    return;
  }

  // Detect common card network prefixes from the first digit
  var firstChar = clean.charAt(0);
  if (firstChar === "4") {
    networkEl.textContent = "VISA";
  } else if (firstChar === "5") {
    networkEl.textContent = "MASTERCARD";
  } else if (firstChar === "3") {
    networkEl.textContent = "AMEX";
  } else if (firstChar === "6") {
    networkEl.textContent = "DISCOVER";
  } else {
    networkEl.textContent = "CARD / ID";
  }

  // Group typed digits into blocks of 4 for card-style display
  var formatted = "";
  for (var i = 0; i < clean.length; i = i + 1) {
    if (i > 0 && i % 4 === 0) {
      formatted = formatted + " ";
    }
    formatted = formatted + clean.charAt(i);
  }

  displayEl.textContent = formatted;
  statusPill.textContent = "TYPING...";
}

// Update the live barcode label preview on the side whenever the user types in the EAN-13 input
function updateBarcodePreview(rawText) {
  var labelBox = document.getElementById("ean-label-preview");
  var barsBox = document.getElementById("ean-preview-bars");
  var digitsEl = document.getElementById("ean-preview-digits");
  var statusPill = document.getElementById("ean-label-status");

  var clean = rawText.trim();

  labelBox.classList.remove("preview-valid", "preview-invalid");
  statusPill.classList.remove("is-good", "is-bad");
  statusPill.textContent = "EAN-13";

  // Pad missing digits with '_' placeholders up to 13 characters
  var padded = clean;
  while (padded.length < 13) {
    padded = padded + "_";
  }
  if (padded.length > 13) {
    padded = padded.substring(0, 13);
  }

  var formattedDigits =
    padded.substring(0, 1) + "  " +
    padded.substring(1, 7) + "  " +
    padded.substring(7, 13);
  digitsEl.textContent = formattedDigits;

  // Draw dynamic vertical bars based on each digit
  barsBox.innerHTML = "";
  var barPatterns = [
    [2, 5, 2],
    [3, 2, 4],
    [2, 4, 3],
    [4, 2, 2],
    [2, 3, 5],
    [5, 2, 2],
    [2, 2, 5],
    [3, 4, 2],
    [4, 3, 2],
    [3, 2, 3]
  ];

  // Start guard bars
  addPreviewBar(barsBox, 2);
  addPreviewBar(barsBox, 2);

  for (var i = 0; i < 13; i = i + 1) {
    // Center guard bars before the 8th digit
    if (i === 7) {
      addPreviewBar(barsBox, 2);
      addPreviewBar(barsBox, 2);
    }

    var ch = padded.charAt(i);
    if (ch >= "0" && ch <= "9") {
      var num = parseInt(ch, 10);
      var pattern = barPatterns[num];
      for (var p = 0; p < pattern.length; p = p + 1) {
        addPreviewBar(barsBox, pattern[p]);
      }
    } else {
      addPreviewBar(barsBox, 2);
      addPreviewBar(barsBox, 3);
    }
  }

  // End guard bars
  addPreviewBar(barsBox, 2);
  addPreviewBar(barsBox, 2);
}

// Helper function to append one vertical bar to the barcode preview container
function addPreviewBar(container, widthPx) {
  var bar = document.createElement("div");
  bar.className = "ean-bar";
  bar.style.width = widthPx + "px";
  container.appendChild(bar);
}

// Sweep the red laser line across the live barcode preview once
function sweepPreviewLaser() {
  var laser = document.getElementById("ean-preview-laser");
  laser.classList.remove("sweeping");
  void laser.offsetWidth;
  laser.classList.add("sweeping");
}

// Read the saved session token from localStorage
function getToken() {
  try {
    return localStorage.getItem(tokenStorageKey) || "";
  } catch (err) {
    return "";
  }
}

// Save or remove the session token in localStorage
function setToken(token) {
  try {
    if (token) {
      localStorage.setItem(tokenStorageKey, token);
    } else {
      localStorage.removeItem(tokenStorageKey);
    }
  } catch (err) {
    // Ignore storage errors if localStorage is restricted
  }
}

// Load the browser-side account store used when running on a static host like GitHub Pages
function loadLocalStore() {
  try {
    var raw = localStorage.getItem(localStoreKey);
    if (!raw) {
      return { users: {}, sessions: {} };
    }
    var parsed = JSON.parse(raw);
    if (!parsed.users) {
      parsed.users = {};
    }
    if (!parsed.sessions) {
      parsed.sessions = {};
    }
    return parsed;
  } catch (err) {
    return { users: {}, sessions: {} };
  }
}

// Save the browser-side account store to localStorage
function saveLocalStore(store) {
  try {
    localStorage.setItem(localStoreKey, JSON.stringify(store));
  } catch (err) {
    // Ignore storage errors if localStorage is full or blocked
  }
}

// Hash a password with a salt using the browser Web Crypto SHA-256 API
async function hashPasswordBrowser(password, salt) {
  var text = salt + password;
  if (window.crypto && window.crypto.subtle && window.TextEncoder) {
    var bytes = new TextEncoder().encode(text);
    var digest = await window.crypto.subtle.digest("SHA-256", bytes);
    var view = new Uint8Array(digest);
    var hex = "";
    for (var i = 0; i < view.length; i = i + 1) {
      var part = view[i].toString(16);
      if (part.length < 2) {
        part = "0" + part;
      }
      hex = hex + part;
    }
    return hex;
  }
  return text;
}

// Generate a random hex string in the browser for salts and session tokens
function randomHexBrowser(lengthBytes) {
  var result = "";
  var chars = "0123456789abcdef";
  for (var i = 0; i < lengthBytes * 2; i = i + 1) {
    var idx = Math.floor(Math.random() * chars.length);
    result = result + chars.charAt(idx);
  }
  return result;
}

// Run Luhn check-digit validation in JavaScript for static hosting fallback
function calculateLuhnLocal(numberStr) {
  var total = 0;
  var len = numberStr.length;
  for (var i = 0; i < len; i = i + 1) {
    var digit = parseInt(numberStr.charAt(i), 10);
    var posFromRight = len - 1 - i;
    var val = digit;
    if (posFromRight % 2 === 1) {
      var doubled = digit * 2;
      val = doubled > 9 ? doubled - 9 : doubled;
    }
    total = total + val;
  }
  return { total: total, valid: total % 10 === 0 };
}

// Run EAN-13 check-digit validation in JavaScript for static hosting fallback
function calculateEan13Local(numberStr) {
  var total = 0;
  for (var i = 0; i < numberStr.length; i = i + 1) {
    var digit = parseInt(numberStr.charAt(i), 10);
    var weight = i % 2 === 0 ? 1 : 3;
    total = total + digit * weight;
  }
  return { total: total, valid: total % 10 === 0 };
}

// Find the expected last check digit in JavaScript when an input fails validation
function findExpectedCheckDigitLocal(kind, numberStr) {
  var prefix = numberStr.substring(0, numberStr.length - 1);
  for (var d = 0; d <= 9; d = d + 1) {
    var candidate = prefix + String(d);
    var res = kind === "luhn" ? calculateLuhnLocal(candidate) : calculateEan13Local(candidate);
    if (res.valid) {
      return String(d);
    }
  }
  return "?";
}

// Validate basic email format in JavaScript for static hosting fallback
function isValidEmailLocal(emailStr) {
  if (!emailStr || emailStr.length < 5 || emailStr.indexOf(" ") !== -1) {
    return false;
  }
  var parts = emailStr.split("@");
  if (parts.length !== 2) {
    return false;
  }
  var localPart = parts[0];
  var domainPart = parts[1];
  if (localPart.length === 0 || domainPart.length < 3 || domainPart.indexOf(".") === -1) {
    return false;
  }
  return true;
}

// Handle API calls locally in the browser when hosted on a static server such as GitHub Pages
async function handleLocalBackend(url, method, payload, token) {
  var store = loadLocalStore();
  var data = payload || {};

  if (url === "/api/me" && method === "GET") {
    if (!token || !store.sessions[token]) {
      return { status: 401, data: { error: "Not logged in." } };
    }
    var meEmail = store.sessions[token];
    if (!store.users[meEmail]) {
      return { status: 401, data: { error: "Not logged in." } };
    }
    var userObj = store.users[meEmail];
    return {
      status: 200,
      data: {
        email: meEmail,
        name: userObj.name || meEmail,
        history: userObj.history || []
      }
    };
  }

  if (url === "/api/signup" && method === "POST") {
    var fullName = String(data.name || "").trim();
    var email = String(data.email || "").trim().toLowerCase();
    var password = String(data.password || "");

    if (fullName.length < 2) {
      return { status: 400, data: { error: "Please enter your full name (at least 2 characters)." } };
    }
    if (!isValidEmailLocal(email)) {
      return { status: 400, data: { error: "Please enter a valid email ID (e.g. name@example.com)." } };
    }
    if (password.length < 4) {
      return { status: 400, data: { error: "Password must be at least 4 characters." } };
    }
    if (store.users[email]) {
      return { status: 400, data: { error: "You have already signed up with this email ID. Please log in instead." } };
    }

    var salt = randomHexBrowser(8);
    var pwHash = await hashPasswordBrowser(password, salt);
    store.users[email] = {
      name: fullName,
      salt: salt,
      password_hash: pwHash,
      history: []
    };
    saveLocalStore(store);

    return {
      status: 200,
      data: {
        ok: true,
        email: email,
        name: fullName,
        message: "Account created successfully! Please log in with your email ID and password."
      }
    };
  }

  if (url === "/api/login" && method === "POST") {
    var loginEmail = String(data.email || "").trim().toLowerCase();
    var loginPass = String(data.password || "");

    if (loginEmail.length === 0 || loginPass.length === 0) {
      return { status: 400, data: { error: "Please enter both email ID and password." } };
    }
    if (!isValidEmailLocal(loginEmail)) {
      return { status: 400, data: { error: "Please enter a valid email ID (e.g. name@example.com)." } };
    }
    if (!store.users[loginEmail]) {
      return { status: 401, data: { error: "You have not signed up yet with this email ID. Please sign up first." } };
    }

    var record = store.users[loginEmail];
    var givenHash = await hashPasswordBrowser(loginPass, record.salt);
    if (givenHash !== record.password_hash) {
      return { status: 401, data: { error: "Incorrect password. Please try again." } };
    }

    var newToken = randomHexBrowser(16);
    store.sessions[newToken] = loginEmail;
    saveLocalStore(store);

    return {
      status: 200,
      data: {
        email: loginEmail,
        name: record.name || loginEmail,
        token: newToken,
        history: record.history || []
      }
    };
  }

  if (url === "/api/logout" && method === "POST") {
    if (token && store.sessions[token]) {
      delete store.sessions[token];
      saveLocalStore(store);
    }
    return { status: 200, data: { ok: true } };
  }

  if (url === "/api/validate" && method === "POST") {
    if (!token || !store.sessions[token] || !store.users[store.sessions[token]]) {
      return { status: 401, data: { error: "Please log in first to check numbers and save history." } };
    }
    var activeUser = store.sessions[token];
    var kind = String(data.kind || "").trim();
    var numberStr = String(data.number || "").trim();

    var inputError = null;
    if (numberStr.length === 0) {
      inputError = "You did not enter any number. Please type digits first.";
    } else if (!/^[0-9]+$/.test(numberStr)) {
      inputError = "Only digits (0-9) are allowed. Letters, spaces, or symbols make the number invalid.";
    } else if (kind === "ean13" && numberStr.length !== 13) {
      inputError = "You entered " + numberStr.length + " digits, but an EAN-13 product barcode must have exactly 13 digits.";
    } else if (kind === "luhn" && (numberStr.length < 8 || numberStr.length > 19)) {
      inputError = "You entered " + numberStr.length + " digits, but a Luhn card or ID number must be between 8 and 19 digits.";
    }

    var valid = false;
    var total = 0;
    var reasons = [];

    if (inputError !== null) {
      reasons.push(inputError);
    } else {
      var outcome = kind === "luhn" ? calculateLuhnLocal(numberStr) : calculateEan13Local(numberStr);
      total = outcome.total;
      valid = outcome.valid;

      if (!valid) {
        var actualLast = numberStr.charAt(numberStr.length - 1);
        var expectedLast = findExpectedCheckDigitLocal(kind, numberStr);
        reasons.push(
          "Check digit mismatch: your number ends with " + actualLast +
          ", but based on the other digits the check digit should be " + expectedLast +
          " (calculated sum is " + total + ", which is not divisible by 10)."
        );
        reasons.push("Possible cause: one digit may have been typed or read wrongly.");
        reasons.push("Possible cause: two neighbouring digits may have been swapped by mistake.");
        if (kind === "ean13") {
          reasons.push("Possible cause: the printed barcode label might be scratched, blurry, or mis-scanned.");
        }
      }
    }

    var historyEntry = {
      kind: kind,
      number: numberStr.length > 0 ? numberStr : "(empty)",
      valid: valid,
      reason: !valid && reasons.length > 0 ? reasons[0] : "",
      time: new Date().toLocaleString()
    };

    var userHist = store.users[activeUser].history || [];
    userHist.unshift(historyEntry);
    if (userHist.length > 50) {
      userHist = userHist.slice(0, 50);
    }
    store.users[activeUser].history = userHist;
    saveLocalStore(store);

    return {
      status: inputError !== null ? 400 : 200,
      data: {
        kind: kind,
        number: numberStr,
        total: total,
        valid: valid,
        error: inputError,
        reasons: reasons,
        history: userHist
      }
    };
  }

  if (url === "/api/history/clear" && method === "POST") {
    if (!token || !store.sessions[token] || !store.users[store.sessions[token]]) {
      return { status: 401, data: { error: "Please log in first." } };
    }
    var clearUser = store.sessions[token];
    store.users[clearUser].history = [];
    saveLocalStore(store);
    return { status: 200, data: { history: [] } };
  }

  return { status: 404, data: { error: "API endpoint not found." } };
}

// Check whether the app is running on a static site such as GitHub Pages
function isStaticHost() {
  var host = window.location.hostname || "";
  if (host.indexOf("github.io") !== -1 || window.location.protocol === "file:") {
    return true;
  }
  return false;
}

// Send an API request to Python backend, or fall back seamlessly to browser storage on static hosts
async function apiRequest(url, method, payload) {
  var token = getToken();
  var status = 200;
  var data = null;

  if (isStaticHost()) {
    var localRes = await handleLocalBackend(url, method, payload, token);
    status = localRes.status;
    data = localRes.data;
  } else {
    var headers = {
      "Content-Type": "application/json"
    };
    if (token) {
      headers["X-Session-Token"] = token;
    }

    var options = {
      method: method,
      headers: headers
    };
    if (payload !== null) {
      options.body = JSON.stringify(payload);
    }

    try {
      var response = await fetch(url, options);
      var contentType = response.headers.get("content-type") || "";
      if (contentType.indexOf("application/json") !== -1) {
        status = response.status;
        data = await response.json();
      } else {
        // Non-JSON response means no Python backend is running; use browser fallback
        var fallbackRes = await handleLocalBackend(url, method, payload, token);
        status = fallbackRes.status;
        data = fallbackRes.data;
      }
    } catch (netErr) {
      var offlineRes = await handleLocalBackend(url, method, payload, token);
      status = offlineRes.status;
      data = offlineRes.data;
    }
  }

  if (status === 401 && url !== "/api/login" && url !== "/api/signup") {
    showAuthScreen();
    throw new Error(data.error ? data.error : "Please log in again.");
  }

  if (status >= 400 && !data.reasons) {
    var msg = data.error ? data.error : "Request failed.";
    throw new Error(msg);
  }

  return data;
}

// Show or hide a banner message element
function showBannerError(elementId, message) {
  var box = document.getElementById(elementId);
  if (message) {
    box.textContent = message;
    box.hidden = false;
  } else {
    box.textContent = "";
    box.hidden = true;
  }
}

// Play a brief horizontal shake animation on the auth card when an error occurs
function shakeAuthCard() {
  var card = document.getElementById("auth-section");
  card.classList.remove("auth-shake");
  void card.offsetWidth;
  card.classList.add("auth-shake");
}

// Show the Login/Sign Up screen and reset the main app state
function showAuthScreen() {
  stopCameraScanner();
  stopCardScanner();
  setToken("");
  currentHistory = [];

  document.getElementById("auth-section").hidden = false;
  document.getElementById("app-section").hidden = true;
  document.getElementById("user-badge").hidden = true;
  document.getElementById("btn-logout").hidden = true;
  document.getElementById("luhn-result").hidden = true;
  document.getElementById("ean-result").hidden = true;
  document.getElementById("luhn-input").value = "";
  document.getElementById("ean-input").value = "";
  document.getElementById("luhn-card-holder").textContent = "GUEST";
  updateCardPreview("");
  updateBarcodePreview("");
  setAuthMode("login");
}

// Show the main validator workspace after login and load the user's account history
function showAppScreen(email, fullName, historyList) {
  var displayName = fullName ? fullName : email;

  document.getElementById("auth-section").hidden = true;
  document.getElementById("app-section").hidden = false;

  document.getElementById("current-username").textContent = displayName + " (" + email + ")";
  document.getElementById("history-owner").textContent = displayName;
  document.getElementById("luhn-card-holder").textContent = displayName.toUpperCase();
  document.getElementById("user-badge").hidden = false;
  document.getElementById("btn-logout").hidden = false;

  currentHistory = historyList ? historyList : [];
  renderHistory(currentHistory);
  updateCardPreview(document.getElementById("luhn-input").value);
  updateBarcodePreview(document.getElementById("ean-input").value);
}

// Switch the authentication card between Login and Sign Up modes with a smooth transition
function setAuthMode(mode) {
  authMode = mode;
  var loginTab = document.getElementById("auth-tab-login");
  var signupTab = document.getElementById("auth-tab-signup");
  var nameGroup = document.getElementById("auth-name-group");
  var titleEl = document.getElementById("auth-title");
  var btnSubmit = document.getElementById("btn-auth-submit");
  var passwordInput = document.getElementById("auth-password");
  var authBody = document.getElementById("auth-body");

  showBannerError("auth-error", "");
  showBannerError("auth-success", "");

  authBody.classList.remove("tab-switch-anim");
  void authBody.offsetWidth;
  authBody.classList.add("tab-switch-anim");

  if (mode === "login") {
    loginTab.classList.add("active");
    loginTab.setAttribute("aria-selected", "true");
    signupTab.classList.remove("active");
    signupTab.setAttribute("aria-selected", "false");
    nameGroup.hidden = true;
    titleEl.textContent = "Login to Your Account";
    btnSubmit.textContent = "Login";
    passwordInput.setAttribute("autocomplete", "current-password");
  } else {
    signupTab.classList.add("active");
    signupTab.setAttribute("aria-selected", "true");
    loginTab.classList.remove("active");
    loginTab.setAttribute("aria-selected", "false");
    nameGroup.hidden = false;
    titleEl.textContent = "Create a New Account";
    btnSubmit.textContent = "Sign Up";
    passwordInput.setAttribute("autocomplete", "new-password");
  }
}

// Submit the Login or Sign Up form and handle the server or local store response
async function handleAuthSubmit() {
  var fullName = document.getElementById("auth-fullname").value.trim();
  var email = document.getElementById("auth-email").value.trim();
  var password = document.getElementById("auth-password").value;
  var btnSubmit = document.getElementById("btn-auth-submit");

  showBannerError("auth-error", "");
  showBannerError("auth-success", "");
  btnSubmit.disabled = true;

  try {
    if (authMode === "signup") {
      var signupData = await apiRequest("/api/signup", "POST", {
        name: fullName,
        email: email,
        password: password
      });

      // After signing up, redirect to the Login tab so the user must log in
      document.getElementById("auth-fullname").value = "";
      document.getElementById("auth-password").value = "";
      setAuthMode("login");
      showBannerError("auth-success", signupData.message);
    } else {
      var loginData = await apiRequest("/api/login", "POST", {
        email: email,
        password: password
      });

      setToken(loginData.token);
      document.getElementById("auth-password").value = "";
      showAppScreen(loginData.email, loginData.name, loginData.history);
    }
  } catch (err) {
    showBannerError("auth-error", err.message);
    shakeAuthCard();
  } finally {
    btnSubmit.disabled = false;
  }
}

// Log out the current user and return to the Login screen
async function handleLogout() {
  try {
    await apiRequest("/api/logout", "POST", {});
  } catch (err) {
    // Even if the request fails, clear the local session
  }
  showAuthScreen();
}

// Check on page load whether a saved session token is still valid
async function restoreSession() {
  var token = getToken();
  if (!token) {
    showAuthScreen();
    return;
  }

  try {
    var data = await apiRequest("/api/me", "GET", null);
    showAppScreen(data.email, data.name, data.history);
  } catch (err) {
    showAuthScreen();
  }
}

// Attach click handlers for the three main navigation tabs
function setupTabs() {
  var tabButtons = document.querySelectorAll(".tab-btn");

  for (var i = 0; i < tabButtons.length; i = i + 1) {
    tabButtons[i].addEventListener("click", function () {
      var targetTab = this.getAttribute("data-tab");
      switchTab(targetTab);
    });
  }
}

// Show the selected tab panel and hide the others
function switchTab(tabName) {
  if (tabName !== "ean13") {
    stopCameraScanner();
  }
  if (tabName !== "luhn") {
    stopCardScanner();
  }

  var tabButtons = document.querySelectorAll(".tab-btn");
  var panels = document.querySelectorAll(".tab-panel");

  for (var i = 0; i < tabButtons.length; i = i + 1) {
    var btn = tabButtons[i];
    var name = btn.getAttribute("data-tab");
    if (name === tabName) {
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
    } else {
      btn.classList.remove("active");
      btn.setAttribute("aria-selected", "false");
    }
  }

  for (var j = 0; j < panels.length; j = j + 1) {
    var panel = panels[j];
    if (panel.id === "panel-" + tabName) {
      panel.classList.add("active");
      panel.hidden = false;
    } else {
      panel.classList.remove("active");
      panel.hidden = true;
    }
  }
}

// Update the Valid/Invalid visual state on the side card or barcode preview
function updatePreviewResult(prefix, isValid) {
  if (prefix === "luhn") {
    var cardBox = document.getElementById("luhn-card-preview");
    var cardPill = document.getElementById("luhn-card-status");
    cardBox.classList.remove("preview-valid", "preview-invalid");
    cardPill.classList.remove("is-good", "is-bad");
    void cardBox.offsetWidth;

    if (isValid) {
      cardBox.classList.add("preview-valid");
      cardPill.classList.add("is-good");
      cardPill.textContent = "VALID";
    } else {
      cardBox.classList.add("preview-invalid");
      cardPill.classList.add("is-bad");
      cardPill.textContent = "INVALID";
    }
  } else {
    var labelBox = document.getElementById("ean-label-preview");
    var labelPill = document.getElementById("ean-label-status");
    labelBox.classList.remove("preview-valid", "preview-invalid");
    labelPill.classList.remove("is-good", "is-bad");
    void labelBox.offsetWidth;

    sweepPreviewLaser();

    if (isValid) {
      labelBox.classList.add("preview-valid");
      labelPill.classList.add("is-good");
      labelPill.textContent = "VALID";
    } else {
      labelBox.classList.add("preview-invalid");
      labelPill.classList.add("is-bad");
      labelPill.textContent = "INVALID";
    }
  }
}

// Render the validation result card, playing an error sound and showing reasons only when invalid
function renderResult(prefix, data) {
  var card = document.getElementById(prefix + "-result");
  var badge = document.getElementById(prefix + "-badge");
  var statusText = document.getElementById(prefix + "-status-text");
  var whyBox = document.getElementById(prefix + "-why-box");
  var reasonsList = document.getElementById(prefix + "-reasons");

  card.hidden = false;
  card.classList.remove("is-valid", "is-invalid");
  badge.classList.remove("is-good", "is-bad");
  reasonsList.innerHTML = "";

  updatePreviewResult(prefix, data.valid);

  if (data.valid) {
    card.classList.add("is-valid");
    badge.classList.add("is-good");
    badge.textContent = "VALID";

    if (prefix === "luhn") {
      statusText.textContent = "Your number is valid!";
    } else {
      statusText.textContent = "This product barcode is valid!";
    }

    whyBox.hidden = true;
  } else {
    // Play error beep sound when the number or barcode is invalid
    playErrorSound();

    card.classList.add("is-invalid");
    badge.classList.add("is-bad");
    badge.textContent = "INVALID";

    if (prefix === "luhn") {
      statusText.textContent = "Your number is invalid.";
    } else {
      statusText.textContent = "This product barcode is invalid.";
    }

    if (data.reasons && data.reasons.length > 0) {
      for (var i = 0; i < data.reasons.length; i = i + 1) {
        var li = document.createElement("li");
        li.textContent = data.reasons[i];
        reasonsList.appendChild(li);
      }
      whyBox.hidden = false;
    } else {
      whyBox.hidden = true;
    }
  }
}

// Render the list of checked numbers stored in the user's account history
function renderHistory(list) {
  var emptyBox = document.getElementById("history-empty");
  var ul = document.getElementById("history-list");

  ul.innerHTML = "";

  if (!list || list.length === 0) {
    emptyBox.hidden = false;
    ul.hidden = true;
    return;
  }

  emptyBox.hidden = true;
  ul.hidden = false;

  for (var i = 0; i < list.length; i = i + 1) {
    var item = list[i];

    var li = document.createElement("li");
    li.className = "history-item";

    var topRow = document.createElement("div");
    topRow.className = "history-item-top";

    var meta = document.createElement("div");
    meta.className = "history-meta";

    var kindSpan = document.createElement("span");
    kindSpan.className = "history-kind";
    kindSpan.textContent = item.kind === "luhn" ? "LUHN" : "EAN-13";

    var numSpan = document.createElement("span");
    numSpan.className = "history-number";
    numSpan.textContent = item.number;

    var timeSpan = document.createElement("span");
    timeSpan.className = "history-time";
    timeSpan.textContent = item.time;

    meta.appendChild(kindSpan);
    meta.appendChild(numSpan);
    meta.appendChild(timeSpan);

    var badge = document.createElement("span");
    badge.className = "status-badge";
    if (item.valid) {
      badge.classList.add("is-good");
      badge.textContent = "VALID";
    } else {
      badge.classList.add("is-bad");
      badge.textContent = "INVALID";
    }

    topRow.appendChild(meta);
    topRow.appendChild(badge);
    li.appendChild(topRow);

    if (!item.valid && item.reason) {
      var reasonP = document.createElement("p");
      reasonP.className = "history-reason";
      reasonP.textContent = item.reason;
      li.appendChild(reasonP);
    }

    ul.appendChild(li);
  }
}

// Validate a Luhn card or ID number and update account history
async function checkLuhnNumber() {
  var input = document.getElementById("luhn-input");
  var btn = document.getElementById("btn-check-luhn");
  var numberValue = input.value.trim();

  showBannerError("luhn-net-error", "");
  btn.disabled = true;

  try {
    var data = await apiRequest("/api/validate", "POST", {
      kind: "luhn",
      number: numberValue
    });
    renderResult("luhn", data);
    if (data.history) {
      currentHistory = data.history;
      renderHistory(currentHistory);
    }
  } catch (err) {
    showBannerError("luhn-net-error", err.message);
  } finally {
    btn.disabled = false;
  }
}

// Validate an EAN-13 product barcode and update account history
async function checkEanNumber() {
  var input = document.getElementById("ean-input");
  var btn = document.getElementById("btn-check-ean");
  var numberValue = input.value.trim();

  showBannerError("ean-net-error", "");
  btn.disabled = true;

  try {
    var data = await apiRequest("/api/validate", "POST", {
      kind: "ean13",
      number: numberValue
    });
    renderResult("ean", data);
    if (data.history) {
      currentHistory = data.history;
      renderHistory(currentHistory);
    }
  } catch (err) {
    showBannerError("ean-net-error", err.message);
  } finally {
    btn.disabled = false;
  }
}

// Extract an 8-to-19 digit card or ID number from scanned text or barcode values
function extractCardDigits(rawText) {
  if (!rawText) {
    return "";
  }
  var collapsed = String(rawText).replace(/[\s-]+/g, "");
  var match = collapsed.match(/[0-9]{8,19}/);
  if (match) {
    return match[0];
  }
  return "";
}

// Open the device camera in the Luhn tab to scan a card/ID barcode or printed card digits
async function startCardScanner() {
  var cameraBox = document.getElementById("card-camera-box");
  var video = document.getElementById("card-scanner-video");
  var statusEl = document.getElementById("card-scanner-status");
  var btnScan = document.getElementById("btn-open-card-scanner");

  showBannerError("luhn-net-error", "");
  stopCameraScanner();
  stopCardScanner();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showBannerError("luhn-net-error", "Camera access is not supported in this browser. Please type the card number manually.");
    return;
  }

  btnScan.disabled = true;
  cameraBox.hidden = false;
  statusEl.textContent = "Starting card scanner camera...";

  try {
    activeCardStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" }
    });
    video.srcObject = activeCardStream;
    await video.play();

    var hasBarcodeApi = "BarcodeDetector" in window;
    var hasTextApi = "TextDetector" in window;

    if (!hasBarcodeApi && !hasTextApi) {
      statusEl.textContent = "Camera is on, but automatic card reading requires Chrome/Edge BarcodeDetector or TextDetector. Read the digits in the frame and type them above.";
      btnScan.disabled = false;
      return;
    }

    var barcodeDetector = hasBarcodeApi ? new window.BarcodeDetector({ formats: ["code_128", "code_39", "qr_code", "ean_13"] }) : null;
    var textDetector = hasTextApi ? new window.TextDetector() : null;

    statusEl.textContent = "Align your card or ID barcode inside the yellow frame...";

    cardScanTimer = setInterval(async function () {
      if (!activeCardStream || video.readyState < 2) {
        return;
      }

      try {
        var foundDigits = "";

        if (barcodeDetector !== null) {
          var codes = await barcodeDetector.detect(video);
          for (var i = 0; i < codes.length; i = i + 1) {
            var candidate = extractCardDigits(codes[i].rawValue);
            if (candidate) {
              foundDigits = candidate;
              break;
            }
          }
        }

        if (!foundDigits && textDetector !== null) {
          var blocks = await textDetector.detect(video);
          for (var j = 0; j < blocks.length; j = j + 1) {
            var textCandidate = extractCardDigits(blocks[j].rawValue);
            if (textCandidate) {
              foundDigits = textCandidate;
              break;
            }
          }
        }

        if (foundDigits) {
          stopCardScanner();
          document.getElementById("luhn-input").value = foundDigits;
          updateCardPreview(foundDigits);
          await checkLuhnNumber();
        }
      } catch (scanErr) {
        // Ignore temporary frame detection errors and continue scanning
      }
    }, 300);
  } catch (camErr) {
    stopCardScanner();
    showBannerError("luhn-net-error", "Could not open camera (" + camErr.message + "). Please allow camera permission or type the number.");
  } finally {
    btnScan.disabled = false;
  }
}

// Stop the Luhn card scanner camera stream and interval cleanly
function stopCardScanner() {
  if (cardScanTimer !== null) {
    clearInterval(cardScanTimer);
    cardScanTimer = null;
  }

  if (activeCardStream !== null) {
    var tracks = activeCardStream.getTracks();
    for (var i = 0; i < tracks.length; i = i + 1) {
      tracks[i].stop();
    }
    activeCardStream = null;
  }

  var video = document.getElementById("card-scanner-video");
  if (video) {
    video.srcObject = null;
  }

  var cameraBox = document.getElementById("card-camera-box");
  if (cameraBox) {
    cameraBox.hidden = true;
  }
}

// Open the device camera and scan product barcodes using the BarcodeDetector API
async function startCameraScanner() {
  var cameraBox = document.getElementById("camera-box");
  var video = document.getElementById("scanner-video");
  var statusEl = document.getElementById("scanner-status");
  var btnScan = document.getElementById("btn-open-scanner");

  showBannerError("ean-net-error", "");
  stopCardScanner();
  stopCameraScanner();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showBannerError("ean-net-error", "Camera access is not supported in this browser. Please type the barcode number manually.");
    return;
  }

  btnScan.disabled = true;
  cameraBox.hidden = false;
  statusEl.textContent = "Starting camera...";

  try {
    activeStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" }
    });
    video.srcObject = activeStream;
    await video.play();

    if (!("BarcodeDetector" in window)) {
      statusEl.textContent = "Camera is on, but automatic barcode reading requires Chrome or Edge. You can still type the 13 digits above.";
      btnScan.disabled = false;
      return;
    }

    var detector = new window.BarcodeDetector({
      formats: ["ean_13", "ean_8", "upc_a", "upc_e"]
    });

    statusEl.textContent = "Point your camera at any product barcode...";

    scanTimer = setInterval(async function () {
      if (!activeStream || video.readyState < 2) {
        return;
      }

      try {
        var barcodes = await detector.detect(video);
        if (barcodes && barcodes.length > 0) {
          var detectedCode = barcodes[0].rawValue;
          if (detectedCode) {
            stopCameraScanner();
            document.getElementById("ean-input").value = detectedCode;
            updateBarcodePreview(detectedCode);
            await checkEanNumber();
          }
        }
      } catch (scanErr) {
        // Ignore temporary frame detection errors and continue scanning
      }
    }, 250);
  } catch (camErr) {
    stopCameraScanner();
    showBannerError("ean-net-error", "Could not open camera (" + camErr.message + "). Please allow camera permission or type the barcode.");
  } finally {
    btnScan.disabled = false;
  }
}

// Stop the camera stream and scanning interval cleanly
function stopCameraScanner() {
  if (scanTimer !== null) {
    clearInterval(scanTimer);
    scanTimer = null;
  }

  if (activeStream !== null) {
    var tracks = activeStream.getTracks();
    for (var i = 0; i < tracks.length; i = i + 1) {
      tracks[i].stop();
    }
    activeStream = null;
  }

  var video = document.getElementById("scanner-video");
  if (video) {
    video.srcObject = null;
  }

  var cameraBox = document.getElementById("camera-box");
  if (cameraBox) {
    cameraBox.hidden = true;
  }
}

// Clear all saved history entries for the logged-in user
async function handleClearHistory() {
  var btnClear = document.getElementById("btn-clear-history");
  btnClear.disabled = true;

  try {
    var data = await apiRequest("/api/history/clear", "POST", {});
    currentHistory = data.history ? data.history : [];
    renderHistory(currentHistory);
  } catch (err) {
    // Ignore errors when clearing history
  } finally {
    btnClear.disabled = false;
  }
}

// Wire up event listeners for auth controls, live previews, buttons, and Enter key
function setupControls() {
  document.getElementById("auth-tab-login").addEventListener("click", function () {
    setAuthMode("login");
  });

  document.getElementById("auth-tab-signup").addEventListener("click", function () {
    setAuthMode("signup");
  });

  document.getElementById("btn-auth-submit").addEventListener("click", function () {
    handleAuthSubmit();
  });

  document.getElementById("auth-fullname").addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      handleAuthSubmit();
    }
  });

  document.getElementById("auth-password").addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      handleAuthSubmit();
    }
  });

  document.getElementById("auth-email").addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      handleAuthSubmit();
    }
  });

  document.getElementById("btn-logout").addEventListener("click", function () {
    handleLogout();
  });

  // Update live card preview as the user types in the Luhn input
  var luhnInput = document.getElementById("luhn-input");
  luhnInput.addEventListener("input", function () {
    updateCardPreview(luhnInput.value);
  });
  document.getElementById("btn-check-luhn").addEventListener("click", function () {
    checkLuhnNumber();
  });
  luhnInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      checkLuhnNumber();
    }
  });

  document.getElementById("btn-open-card-scanner").addEventListener("click", function () {
    startCardScanner();
  });
  document.getElementById("btn-stop-card-scanner").addEventListener("click", function () {
    stopCardScanner();
  });

  // Update live barcode label preview as the user types in the EAN-13 input
  var eanInput = document.getElementById("ean-input");
  eanInput.addEventListener("input", function () {
    updateBarcodePreview(eanInput.value);
  });
  document.getElementById("btn-check-ean").addEventListener("click", function () {
    checkEanNumber();
  });
  eanInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      checkEanNumber();
    }
  });

  document.getElementById("btn-open-scanner").addEventListener("click", function () {
    startCameraScanner();
  });

  document.getElementById("btn-stop-scanner").addEventListener("click", function () {
    stopCameraScanner();
  });

  document.getElementById("btn-clear-history").addEventListener("click", function () {
    handleClearHistory();
  });
}

// Initialize UI, previews, event handlers, and saved session once the page loads
document.addEventListener("DOMContentLoaded", function () {
  drawHeroBarcode();
  updateCardPreview("");
  updateBarcodePreview("");
  setupTabs();
  setupControls();
  restoreSession();
});
