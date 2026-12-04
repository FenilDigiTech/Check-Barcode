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

// Clear the uploaded image thumbnail preview for card or barcode
function clearUploadPreview(mode) {
  var prefix = mode === "card" ? "card" : "ean";
  var wrap = document.getElementById(prefix + "-upload-preview-wrap");
  var thumb = document.getElementById(prefix + "-upload-thumb");
  var statusEl = document.getElementById(prefix + "-upload-status");

  if (wrap) {
    wrap.hidden = true;
  }
  if (thumb) {
    if (thumb.dataset.blobUrl) {
      URL.revokeObjectURL(thumb.dataset.blobUrl);
      thumb.dataset.blobUrl = "";
    }
    thumb.src = "";
  }
  if (statusEl) {
    statusEl.textContent = "";
  }
}

// Show the Login/Sign Up screen and reset the main app state
function showAuthScreen() {
  stopCameraScanner();
  stopCardScanner();
  clearUploadPreview("card");
  clearUploadPreview("ean13");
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

// Match four bar/space run lengths against standard EAN-13 digit patterns
function matchEanPattern(runs, startIndex) {
  var total = runs[startIndex].len + runs[startIndex + 1].len + runs[startIndex + 2].len + runs[startIndex + 3].len;
  if (total <= 0) {
    return null;
  }

  var r0 = (runs[startIndex].len / total) * 7.0;
  var r1 = (runs[startIndex + 1].len / total) * 7.0;
  var r2 = (runs[startIndex + 2].len / total) * 7.0;
  var r3 = (runs[startIndex + 3].len / total) * 7.0;

  // Standard EAN-13 L-code (and R-code) module widths
  var lPatterns = [
    [3, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 2], [1, 4, 1, 1], [1, 1, 3, 2],
    [1, 2, 3, 1], [1, 1, 1, 4], [1, 3, 1, 2], [1, 2, 1, 3], [3, 1, 1, 2]
  ];

  // Standard EAN-13 G-code module widths
  var gPatterns = [
    [1, 1, 2, 3], [1, 2, 2, 2], [2, 2, 1, 2], [1, 1, 4, 1], [2, 3, 1, 1],
    [1, 3, 2, 1], [4, 1, 1, 1], [2, 1, 3, 1], [3, 1, 2, 1], [2, 1, 1, 3]
  ];

  var bestDigit = -1;
  var bestParity = "";
  var bestErr = 999;

  for (var d = 0; d < 10; d = d + 1) {
    var lp = lPatterns[d];
    var lErr =
      Math.abs(r0 - lp[0]) + Math.abs(r1 - lp[1]) +
      Math.abs(r2 - lp[2]) + Math.abs(r3 - lp[3]);
    if (lErr < bestErr) {
      bestErr = lErr;
      bestDigit = d;
      bestParity = "L";
    }

    var gp = gPatterns[d];
    var gErr =
      Math.abs(r0 - gp[0]) + Math.abs(r1 - gp[1]) +
      Math.abs(r2 - gp[2]) + Math.abs(r3 - gp[3]);
    if (gErr < bestErr) {
      bestErr = gErr;
      bestDigit = d;
      bestParity = "G";
    }
  }

  if (bestErr > 2.3 || bestDigit === -1) {
    return null;
  }

  return { digit: String(bestDigit), parity: bestParity };
}

// Search a list of black/white bar runs for a valid 13-digit EAN-13 barcode
function decodeEan13Runs(runs) {
  var parityMap = {
    "LLLLLL": "0", "LLGLGG": "1", "LLGGLG": "2", "LLGGGL": "3", "LGLLGG": "4",
    "LGGLLG": "5", "LGGGLL": "6", "LGLGLG": "7", "LGLGGL": "8", "LGGLGL": "9"
  };

  for (var s = 0; s <= runs.length - 59; s = s + 1) {
    if (runs[s].color !== 0) {
      continue;
    }

    var totalBarcodeW = 0;
    for (var k = 0; k < 59; k = k + 1) {
      totalBarcodeW = totalBarcodeW + runs[s + k].len;
    }

    var unit = totalBarcodeW / 95.0;
    if (unit < 0.7) {
      continue;
    }

    // Require a light quiet zone before the start guard when not at the edge
    if (s > 0 && runs[s - 1].len < unit * 2.5) {
      continue;
    }

    // Check start guard (3 runs) and end guard (3 runs) widths against unit size
    if (runs[s].len > unit * 2.5 || runs[s + 1].len > unit * 2.5 || runs[s + 2].len > unit * 2.5) {
      continue;
    }
    if (runs[s + 56].len > unit * 2.5 || runs[s + 57].len > unit * 2.5 || runs[s + 58].len > unit * 2.5) {
      continue;
    }

    // Decode the 6 left digits and build their L/G parity string
    var leftDigits = "";
    var parityStr = "";
    var leftOk = true;
    for (var ld = 0; ld < 6; ld = ld + 1) {
      var mLeft = matchEanPattern(runs, s + 3 + ld * 4);
      if (mLeft === null) {
        leftOk = false;
        break;
      }
      leftDigits = leftDigits + mLeft.digit;
      parityStr = parityStr + mLeft.parity;
    }

    if (!leftOk || !parityMap[parityStr]) {
      continue;
    }

    // Decode the 6 right digits (R-codes share L-pattern widths)
    var rightDigits = "";
    var rightOk = true;
    for (var rd = 0; rd < 6; rd = rd + 1) {
      var mRight = matchEanPattern(runs, s + 32 + rd * 4);
      if (mRight === null || mRight.parity !== "L") {
        rightOk = false;
        break;
      }
      rightDigits = rightDigits + mRight.digit;
    }

    if (!rightOk) {
      continue;
    }

    var fullCode = parityMap[parityStr] + leftDigits + rightDigits;
    if (calculateEan13Local(fullCode).valid) {
      return fullCode;
    }
  }

  return "";
}

// Convert a 1D luminance array to bar runs using a local sliding-window threshold and decode
function decodeEan13LumLine(lumList) {
  var n = lumList.length;
  if (n < 95) {
    return "";
  }

  var minLum = 255;
  var maxLum = 0;
  var prefix = [0];
  for (var i = 0; i < n; i = i + 1) {
    var v = lumList[i];
    if (v < minLum) {
      minLum = v;
    }
    if (v > maxLum) {
      maxLum = v;
    }
    prefix.push(prefix[i] + v);
  }

  if (maxLum - minLum < 20) {
    return "";
  }

  // Use a local window average around each pixel so shadows and glare do not break decoding
  var halfWin = Math.max(16, Math.floor(n / 18));
  var runs = [];
  var currentColor = -1;
  var currentLen = 0;

  for (var x = 0; x < n; x = x + 1) {
    var left = x - halfWin;
    if (left < 0) {
      left = 0;
    }
    var right = x + halfWin;
    if (right >= n) {
      right = n - 1;
    }
    var localMean = (prefix[right + 1] - prefix[left]) / (right - left + 1);
    var color = lumList[x] < localMean - 3 ? 0 : 1;

    if (color === currentColor) {
      currentLen = currentLen + 1;
    } else {
      if (currentColor !== -1) {
        runs.push({ color: currentColor, len: currentLen });
      }
      currentColor = color;
      currentLen = 1;
    }
  }
  if (currentColor !== -1) {
    runs.push({ color: currentColor, len: currentLen });
  }

  // Try forward direction first, then reversed (handles upside-down or mirrored cameras)
  var forward = decodeEan13Runs(runs);
  if (forward) {
    return forward;
  }

  var revRuns = [];
  for (var r = runs.length - 1; r >= 0; r = r - 1) {
    revRuns.push(runs[r]);
  }
  return decodeEan13Runs(revRuns);
}

// Scan horizontal rows and vertical columns across an ImageData frame to decode EAN-13
function decodeEan13FromImageData(imageData) {
  var width = imageData.width;
  var height = imageData.height;
  var pixels = imageData.data;

  // Scan 25 horizontal lines from 10% to 90% height
  for (var step = 0; step < 25; step = step + 1) {
    var ratio = 0.1 + (step * 0.8) / 24;
    var y = Math.floor(height * ratio);
    if (y >= 0 && y < height) {
      var rowLum = [];
      var offset = y * width * 4;
      for (var x = 0; x < width; x = x + 1) {
        var idx = offset + x * 4;
        rowLum.push(0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2]);
      }
      var decodedH = decodeEan13LumLine(rowLum);
      if (decodedH) {
        return decodedH;
      }
    }
  }

  // Also scan vertical columns in case the barcode is held sideways
  var vRatios = [0.5, 0.42, 0.58, 0.34, 0.66, 0.25, 0.75];
  for (var j = 0; j < vRatios.length; j = j + 1) {
    var colX = Math.floor(width * vRatios[j]);
    if (colX >= 0 && colX < width) {
      var colLum = [];
      for (var rowY = 0; rowY < height; rowY = rowY + 1) {
        var cIdx = (rowY * width + colX) * 4;
        colLum.push(0.299 * pixels[cIdx] + 0.587 * pixels[cIdx + 1] + 0.114 * pixels[cIdx + 2]);
      }
      var decodedV = decodeEan13LumLine(colLum);
      if (decodedV) {
        return decodedV;
      }
    }
  }

  return "";
}

// Match a normalized 5x7 binary digit grid (and aspect ratio) against 0-9 digit templates
function matchDigitGrid(grid, bw, bh) {
  // A thin vertical stroke (like sans-serif '1') has a very narrow bounding box
  if (bw / bh < 0.38) {
    return "1";
  }

  // Clean 5x7 digit bitmap templates (1 = foreground stroke, 0 = background)
  var templates = [
    [
      0,1,1,1,0,
      1,0,0,0,1,
      1,0,0,1,1,
      1,0,1,0,1,
      1,1,0,0,1,
      1,0,0,0,1,
      0,1,1,1,0
    ],
    [
      0,0,1,0,0,
      0,1,1,0,0,
      0,0,1,0,0,
      0,0,1,0,0,
      0,0,1,0,0,
      0,0,1,0,0,
      0,1,1,1,0
    ],
    [
      0,1,1,1,0,
      1,0,0,0,1,
      0,0,0,0,1,
      0,0,1,1,0,
      0,1,0,0,0,
      1,0,0,0,0,
      1,1,1,1,1
    ],
    [
      0,1,1,1,0,
      1,0,0,0,1,
      0,0,0,0,1,
      0,0,1,1,0,
      0,0,0,0,1,
      1,0,0,0,1,
      0,1,1,1,0
    ],
    [
      0,0,0,1,0,
      0,0,1,1,0,
      0,1,0,1,0,
      1,0,0,1,0,
      1,1,1,1,1,
      0,0,0,1,0,
      0,0,0,1,0
    ],
    [
      1,1,1,1,1,
      1,0,0,0,0,
      1,1,1,1,0,
      0,0,0,0,1,
      0,0,0,0,1,
      1,0,0,0,1,
      0,1,1,1,0
    ],
    [
      0,1,1,1,0,
      1,0,0,0,0,
      1,0,0,0,0,
      1,1,1,1,0,
      1,0,0,0,1,
      1,0,0,0,1,
      0,1,1,1,0
    ],
    [
      1,1,1,1,1,
      0,0,0,0,1,
      0,0,0,1,0,
      0,0,1,0,0,
      0,1,0,0,0,
      0,1,0,0,0,
      0,1,0,0,0
    ],
    [
      0,1,1,1,0,
      1,0,0,0,1,
      1,0,0,0,1,
      0,1,1,1,0,
      1,0,0,0,1,
      1,0,0,0,1,
      0,1,1,1,0
    ],
    [
      0,1,1,1,0,
      1,0,0,0,1,
      1,0,0,0,1,
      0,1,1,1,1,
      0,0,0,0,1,
      0,0,0,0,1,
      0,1,1,1,0
    ]
  ];

  var bestDigit = -1;
  var bestScore = -999;

  for (var d = 0; d < 10; d = d + 1) {
    var tmpl = templates[d];
    var score = 0;
    for (var i = 0; i < 35; i = i + 1) {
      if (grid[i] === tmpl[i]) {
        score = score + 1;
      } else {
        score = score - 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestDigit = d;
    }
  }

  if (bestScore < 5 || bestDigit === -1) {
    return "";
  }
  return String(bestDigit);
}

// Convert one bounding box on the binary mask into a normalized 5x7 grid and classify it
function classifyDigitBox(mask, width, dBox) {
  var grid = [];
  for (var gy = 0; gy < 7; gy = gy + 1) {
    for (var gx = 0; gx < 5; gx = gx + 1) {
      var sx0 = dBox.minX + Math.floor((gx * dBox.w) / 5);
      var sx1 = dBox.minX + Math.floor(((gx + 1) * dBox.w) / 5);
      var sy0 = dBox.minY + Math.floor((gy * dBox.h) / 7);
      var sy1 = dBox.minY + Math.floor(((gy + 1) * dBox.h) / 7);
      if (sx1 <= sx0) { sx1 = sx0 + 1; }
      if (sy1 <= sy0) { sy1 = sy0 + 1; }

      var hits = 0;
      var cells = 0;
      for (var py = sy0; py < sy1; py = py + 1) {
        for (var px = sx0; px < sx1; px = px + 1) {
          if (mask[py * width + px] === 1) {
            hits = hits + 1;
          }
          cells = cells + 1;
        }
      }
      grid.push(hits * 2 >= cells ? 1 : 0);
    }
  }
  return matchDigitGrid(grid, dBox.w, dBox.h);
}

// Read a single line of digit boxes left-to-right
function readLineDigits(mask, width, line) {
  // Sort boxes left to right
  for (var a = 0; a < line.length; a = a + 1) {
    for (var c = a + 1; c < line.length; c = c + 1) {
      if (line[c].minX < line[a].minX) {
        var tmp = line[a];
        line[a] = line[c];
        line[c] = tmp;
      }
    }
  }

  var digitsStr = "";
  for (var k = 0; k < line.length; k = k + 1) {
    var ch = classifyDigitBox(mask, width, line[k]);
    if (ch) {
      digitsStr = digitsStr + ch;
    }
  }
  return digitsStr;
}

// Extract connected digit components from a binary mask and read 1-line or 4x4 card rows
function readDigitsFromBinaryMask(mask, width, height) {
  var visited = new Uint8Array(width * height);
  var boxes = [];
  var stackX = [];
  var stackY = [];

  for (var y = 0; y < height; y = y + 1) {
    for (var x = 0; x < width; x = x + 1) {
      var idx = y * width + x;
      if (mask[idx] === 1 && visited[idx] === 0) {
        visited[idx] = 1;
        stackX.push(x);
        stackY.push(y);

        var minX = x;
        var maxX = x;
        var minY = y;
        var maxY = y;
        var count = 0;

        while (stackX.length > 0) {
          var cx = stackX.pop();
          var cy = stackY.pop();
          count = count + 1;

          if (cx < minX) { minX = cx; }
          if (cx > maxX) { maxX = cx; }
          if (cy < minY) { minY = cy; }
          if (cy > maxY) { maxY = cy; }

          if (count > 5000) {
            continue;
          }

          // Check all 8 neighbours so diagonal strokes stay connected
          for (var dy = -1; dy <= 1; dy = dy + 1) {
            var ny = cy + dy;
            if (ny < 0 || ny >= height) {
              continue;
            }
            for (var dx = -1; dx <= 1; dx = dx + 1) {
              if (dx === 0 && dy === 0) {
                continue;
              }
              var nx = cx + dx;
              if (nx < 0 || nx >= width) {
                continue;
              }
              var nIdx = ny * width + nx;
              if (mask[nIdx] === 1 && visited[nIdx] === 0) {
                visited[nIdx] = 1;
                stackX.push(nx);
                stackY.push(ny);
              }
            }
          }
        }

        var bw = maxX - minX + 1;
        var bh = maxY - minY + 1;
        var ratio = bw / bh;
        // Keep shapes with digit-like dimensions (supports small thumbnails too)
        if (bh >= 9 && bh <= Math.floor(height * 0.42) && bw >= 3 && ratio >= 0.18 && ratio <= 1.1 && count >= 10) {
          boxes.push({
            minX: minX,
            maxX: maxX,
            minY: minY,
            maxY: maxY,
            w: bw,
            h: bh,
            cy: (minY + maxY) / 2
          });
        }
      }
    }
  }

  if (boxes.length < 8) {
    return "";
  }

  // Group boxes into horizontal text lines by similar vertical center and height
  var lines = [];
  for (var b = 0; b < boxes.length; b = b + 1) {
    var box = boxes[b];
    var placed = false;
    for (var l = 0; l < lines.length; l = l + 1) {
      var ref = lines[l][0];
      if (Math.abs(box.cy - ref.cy) <= ref.h * 0.5 && Math.abs(box.h - ref.h) <= ref.h * 0.5) {
        lines[l].push(box);
        placed = true;
        break;
      }
    }
    if (!placed) {
      lines.push([box]);
    }
  }

  var bestCandidate = "";

  // 1. Check standard single-line card numbers (8 to 19 digits in one row)
  for (var li = 0; li < lines.length; li = li + 1) {
    var line = lines[li];
    if (line.length < 8 || line.length > 24) {
      continue;
    }

    var digitsStr = readLineDigits(mask, width, line);
    if (digitsStr.length >= 8 && digitsStr.length <= 19) {
      if (calculateLuhnLocal(digitsStr).valid) {
        return digitsStr;
      }
      if (digitsStr.length > bestCandidate.length) {
        bestCandidate = digitsStr;
      }
    }
  }

  // 2. Check 4x4 stacked card layout (like PNB cards with 4 rows of 4 digits)
  var fourDigitRows = [];
  for (var fi = 0; fi < lines.length; fi = fi + 1) {
    if (lines[fi].length === 4) {
      var rowDigits = readLineDigits(mask, width, lines[fi]);
      if (rowDigits.length === 4) {
        var rowMinX = lines[fi][0].minX;
        var rowMaxX = lines[fi][3].maxX;
        var rowCy = lines[fi][0].cy;
        var rowH = lines[fi][0].h;
        fourDigitRows.push({
          digits: rowDigits,
          minX: rowMinX,
          maxX: rowMaxX,
          cy: rowCy,
          h: rowH
        });
      }
    }
  }

  if (fourDigitRows.length >= 4) {
    // Sort 4-digit rows from top to bottom
    for (var r1 = 0; r1 < fourDigitRows.length; r1 = r1 + 1) {
      for (var r2 = r1 + 1; r2 < fourDigitRows.length; r2 = r2 + 1) {
        if (fourDigitRows[r2].cy < fourDigitRows[r1].cy) {
          var tmpRow = fourDigitRows[r1];
          fourDigitRows[r1] = fourDigitRows[r2];
          fourDigitRows[r2] = tmpRow;
        }
      }
    }

    // Try combining 4 consecutive aligned rows into a 16-digit card number
    for (var start = 0; start <= fourDigitRows.length - 4; start = start + 1) {
      var anchor = fourDigitRows[start];
      var combined = anchor.digits;
      var aligned = true;
      for (var step = 1; step < 4; step = step + 1) {
        var nextRow = fourDigitRows[start + step];
        if (Math.abs(nextRow.minX - anchor.minX) > anchor.h * 3.5 || Math.abs(nextRow.h - anchor.h) > anchor.h * 0.6) {
          aligned = false;
          break;
        }
        combined = combined + nextRow.digits;
      }

      if (aligned && combined.length === 16) {
        if (calculateLuhnLocal(combined).valid) {
          return combined;
        }
        if (bestCandidate.length < 16) {
          bestCandidate = combined;
        }
      }
    }
  }

  return bestCandidate;
}

// Pure JS printed card-digit recognizer supporting both dark-on-light and light-on-dark cards
function recognizeDigitsFromImageData(imageData) {
  var width = imageData.width;
  var height = imageData.height;
  var pixels = imageData.data;

  // Compute grayscale luminance and horizontal local average
  var lum = new Float32Array(width * height);
  for (var i = 0; i < width * height; i = i + 1) {
    var p = i * 4;
    lum[i] = 0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2];
  }

  var darkMask = new Uint8Array(width * height);
  var lightMask = new Uint8Array(width * height);
  var win = Math.max(12, Math.floor(width / 20));

  for (var y = 0; y < height; y = y + 1) {
    var rowStart = y * width;
    var prefix = [0];
    for (var x = 0; x < width; x = x + 1) {
      prefix.push(prefix[x] + lum[rowStart + x]);
    }
    for (var x2 = 0; x2 < width; x2 = x2 + 1) {
      var left = x2 - win;
      if (left < 0) { left = 0; }
      var right = x2 + win;
      if (right >= width) { right = width - 1; }
      var mean = (prefix[right + 1] - prefix[left]) / (right - left + 1);
      var val = lum[rowStart + x2];
      if (val < mean - 12) {
        darkMask[rowStart + x2] = 1;
      }
      if (val > mean + 12) {
        lightMask[rowStart + x2] = 1;
      }
    }
  }

  var lightTextResult = readDigitsFromBinaryMask(lightMask, width, height);
  if (lightTextResult && calculateLuhnLocal(lightTextResult).valid) {
    return lightTextResult;
  }

  var darkTextResult = readDigitsFromBinaryMask(darkMask, width, height);
  if (darkTextResult && calculateLuhnLocal(darkTextResult).valid) {
    return darkTextResult;
  }

  if (lightTextResult.length >= darkTextResult.length) {
    return lightTextResult;
  }
  return darkTextResult;
}

// Detect a barcode or card number from a canvas element using native APIs and pure JS fallback
async function detectFromCanvas(canvas, mode) {
  if ("BarcodeDetector" in window) {
    try {
      var formats = mode === "card"
        ? ["code_128", "code_39", "qr_code", "ean_13"]
        : ["ean_13", "ean_8", "upc_a", "upc_e"];
      var detector = new window.BarcodeDetector({ formats: formats });
      var codes = await detector.detect(canvas);
      for (var i = 0; i < codes.length; i = i + 1) {
        var raw = codes[i].rawValue;
        if (mode === "card") {
          var cardDigits = extractCardDigits(raw);
          if (cardDigits) {
            return cardDigits;
          }
        } else if (raw) {
          return raw;
        }
      }
    } catch (err) {
      // Fall back to pure JS scanline decoder below
    }
  }

  if (mode === "card" && "TextDetector" in window) {
    try {
      var textDetector = new window.TextDetector();
      var blocks = await textDetector.detect(canvas);
      for (var j = 0; j < blocks.length; j = j + 1) {
        var digits = extractCardDigits(blocks[j].rawValue);
        if (digits) {
          return digits;
        }
      }
    } catch (textErr) {
      // Ignore TextDetector errors
    }
  }

  // Pure JS EAN-13 scanline decoder and card digit recognizer fallback
  var ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx) {
    var imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    var eanCode = decodeEan13FromImageData(imgData);
    if (eanCode) {
      if (mode === "card") {
        return extractCardDigits(eanCode);
      }
      return eanCode;
    }

    if (mode === "card") {
      var ocrDigits = recognizeDigitsFromImageData(imgData);
      if (ocrDigits) {
        return ocrDigits;
      }
    }
  }

  return "";
}

// Open the rear camera when available, falling back to any default camera
async function openCameraStream(videoElement) {
  videoElement.setAttribute("playsinline", "true");
  videoElement.muted = true;

  var stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    });
  } catch (err) {
    // Retry with simple constraints if the ideal rear-camera config is rejected
    stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: false
    });
  }

  videoElement.srcObject = stream;
  await videoElement.play();
  return stream;
}

// Scan an uploaded or captured photo file at multiple scales for a barcode or card number
function handlePhotoScan(file, mode) {
  if (!file) {
    return;
  }

  var isCard = mode === "card";
  var errorBoxId = isCard ? "luhn-net-error" : "ean-net-error";
  var prefix = isCard ? "card" : "ean";
  var previewWrap = document.getElementById(prefix + "-upload-preview-wrap");
  var thumbEl = document.getElementById(prefix + "-upload-thumb");
  var uploadStatusEl = document.getElementById(prefix + "-upload-status");

  showBannerError(errorBoxId, "");
  if (thumbEl.dataset.blobUrl) {
    URL.revokeObjectURL(thumbEl.dataset.blobUrl);
  }
  previewWrap.hidden = false;
  uploadStatusEl.textContent = "Scanning uploaded image...";

  var img = new Image();
  var objectUrl = URL.createObjectURL(file);
  thumbEl.dataset.blobUrl = objectUrl;
  thumbEl.src = objectUrl;

  img.onload = async function () {
    try {
      var targetWidths = [1280, 800];
      if (img.width < 600) {
        // Upscale small card/barcode thumbnails so thin strokes become readable
        targetWidths.unshift(img.width * 2);
      } else if (img.width <= 1600 && img.width !== 1280 && img.width !== 800) {
        targetWidths.unshift(img.width);
      }

      var detected = "";
      for (var wIdx = 0; wIdx < targetWidths.length; wIdx = wIdx + 1) {
        var maxW = targetWidths[wIdx];
        var scale = maxW / img.width;
        if (img.width >= 600 && scale > 1) {
          scale = 1;
        }
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(img.width * scale));
        canvas.height = Math.max(1, Math.floor(img.height * scale));
        var ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        detected = await detectFromCanvas(canvas, mode);
        if (detected) {
          break;
        }
      }

      if (detected) {
        uploadStatusEl.textContent = "Detected: " + detected;
        if (isCard) {
          document.getElementById("luhn-input").value = detected;
          updateCardPreview(detected);
          await checkLuhnNumber();
        } else {
          document.getElementById("ean-input").value = detected;
          updateBarcodePreview(detected);
          await checkEanNumber();
        }
      } else {
        if (isCard) {
          uploadStatusEl.textContent = "Image uploaded. No barcode/OCR auto-detected — read the digits on your card image and type them above.";
        } else {
          uploadStatusEl.textContent = "Could not decode barcode from this image. Try a clearer close-up or type the 13 digits above.";
        }
      }
    } catch (err) {
      uploadStatusEl.textContent = "Failed to scan this image.";
    }
  };

  img.onerror = function () {
    URL.revokeObjectURL(objectUrl);
    clearUploadPreview(mode);
    showBannerError(errorBoxId, "Could not load the selected image file.");
  };

  img.src = objectUrl;
}

// Wire up click, keyboard, file input, and drag-and-drop handlers for an upload zone
function setupUploadZone(zoneId, inputId, clearBtnId, mode) {
  var zone = document.getElementById(zoneId);
  var input = document.getElementById(inputId);
  var clearBtn = document.getElementById(clearBtnId);

  // Prevent synthetic input.click() from bubbling back into the zone click handler
  input.addEventListener("click", function (event) {
    event.stopPropagation();
  });

  zone.addEventListener("click", function (event) {
    if (event.target === input || event.target === clearBtn || clearBtn.contains(event.target)) {
      return;
    }
    input.click();
  });

  zone.addEventListener("keydown", function (event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      input.click();
    }
  });

  clearBtn.addEventListener("click", function (event) {
    event.stopPropagation();
    clearUploadPreview(mode);
  });

  input.addEventListener("change", function () {
    if (this.files && this.files.length > 0) {
      handlePhotoScan(this.files[0], mode);
      this.value = "";
    }
  });

  zone.addEventListener("dragover", function (event) {
    event.preventDefault();
    zone.classList.add("is-dragover");
  });

  zone.addEventListener("dragleave", function () {
    zone.classList.remove("is-dragover");
  });

  zone.addEventListener("drop", function (event) {
    event.preventDefault();
    zone.classList.remove("is-dragover");
    if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      handlePhotoScan(event.dataTransfer.files[0], mode);
    }
  });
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
    showBannerError("luhn-net-error", "Live camera requires HTTPS or localhost. Tap 'Upload Card Photo' to scan using your camera app.");
    return;
  }

  btnScan.disabled = true;
  cameraBox.hidden = false;
  statusEl.textContent = "Starting card scanner camera...";

  try {
    activeCardStream = await openCameraStream(video);
    var baseCardMsg = "Camera on — align card digits or ID barcode inside the yellow frame (best in bright, even light)...";
    statusEl.textContent = baseCardMsg;

    var scanCanvas = document.createElement("canvas");
    var cardFrames = 0;

    cardScanTimer = setInterval(async function () {
      if (!activeCardStream || video.readyState < 2 || video.videoWidth === 0) {
        return;
      }

      try {
        cardFrames = cardFrames + 1;
        scanCanvas.width = video.videoWidth;
        scanCanvas.height = video.videoHeight;
        var ctx = scanCanvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, scanCanvas.width, scanCanvas.height);

        var foundDigits = await detectFromCanvas(scanCanvas, "card");
        if (foundDigits) {
          stopCardScanner();
          document.getElementById("luhn-input").value = foundDigits;
          updateCardPreview(foundDigits);
          await checkLuhnNumber();
        } else if (cardFrames % 4 === 0) {
          statusEl.textContent = baseCardMsg + " (" + scanCanvas.width + "x" + scanCanvas.height + ", scan #" + cardFrames + ")";
        }
      } catch (scanErr) {
        // Ignore temporary frame detection errors and continue scanning
      }
    }, 300);
  } catch (camErr) {
    stopCardScanner();
    showBannerError("luhn-net-error", "Could not open camera (" + camErr.message + "). Allow camera permission or use 'Upload Card Photo'.");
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

// Open the device camera and scan product barcodes using BarcodeDetector and pure JS fallback
async function startCameraScanner() {
  var cameraBox = document.getElementById("camera-box");
  var video = document.getElementById("scanner-video");
  var statusEl = document.getElementById("scanner-status");
  var btnScan = document.getElementById("btn-open-scanner");

  showBannerError("ean-net-error", "");
  stopCardScanner();
  stopCameraScanner();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showBannerError("ean-net-error", "Live camera requires HTTPS or localhost. Tap 'Scan from Photo' to take a picture with your camera.");
    return;
  }

  btnScan.disabled = true;
  cameraBox.hidden = false;
  statusEl.textContent = "Starting camera...";

  try {
    activeStream = await openCameraStream(video);
    statusEl.textContent = "Point your camera steadily at any product barcode...";

    var scanCanvas = document.createElement("canvas");
    var eanFrames = 0;

    scanTimer = setInterval(async function () {
      if (!activeStream || video.readyState < 2 || video.videoWidth === 0) {
        return;
      }

      try {
        eanFrames = eanFrames + 1;
        scanCanvas.width = video.videoWidth;
        scanCanvas.height = video.videoHeight;
        var ctx = scanCanvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, scanCanvas.width, scanCanvas.height);

        var detectedCode = await detectFromCanvas(scanCanvas, "ean13");
        if (detectedCode) {
          stopCameraScanner();
          document.getElementById("ean-input").value = detectedCode;
          updateBarcodePreview(detectedCode);
          await checkEanNumber();
        } else if (eanFrames % 4 === 0) {
          statusEl.textContent = "Scanning barcode... (" + scanCanvas.width + "x" + scanCanvas.height + ", frame #" + eanFrames + ")";
        }
      } catch (scanErr) {
        // Ignore temporary frame detection errors and continue scanning
      }
    }, 250);
  } catch (camErr) {
    stopCameraScanner();
    showBannerError("ean-net-error", "Could not open camera (" + camErr.message + "). Allow camera permission or use 'Scan from Photo'.");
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
  setupUploadZone("card-upload-zone", "card-photo-input", "btn-clear-card-upload", "card");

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

  setupUploadZone("ean-upload-zone", "ean-photo-input", "btn-clear-ean-upload", "ean13");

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
