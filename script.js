// Global state variables for camera stream, scan timer, auth mode, and session token
var activeStream = null;
var scanTimer = null;
var authMode = "login";
var tokenStorageKey = "validator_lab_session_token";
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

// Send an HTTP request using fetch and async/await, attaching the session token header
async function apiRequest(url, method, payload) {
  var headers = {
    "Content-Type": "application/json"
  };

  var token = getToken();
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

  var response = await fetch(url, options);
  var data = await response.json();

  if (response.status === 401 && url !== "/api/login" && url !== "/api/signup") {
    showAuthScreen();
    throw new Error(data.error ? data.error : "Please log in again.");
  }

  if (!response.ok && !data.reasons) {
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

// Show the Login/Sign Up screen and reset the main app state
function showAuthScreen() {
  stopCameraScanner();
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
function showAppScreen(username, fullName, historyList) {
  var displayName = fullName ? fullName : username;

  document.getElementById("auth-section").hidden = true;
  document.getElementById("app-section").hidden = false;

  document.getElementById("current-username").textContent = displayName + " (@" + username + ")";
  document.getElementById("history-owner").textContent = displayName;
  document.getElementById("luhn-card-holder").textContent = displayName.toUpperCase();
  document.getElementById("user-badge").hidden = false;
  document.getElementById("btn-logout").hidden = false;

  currentHistory = historyList ? historyList : [];
  renderHistory(currentHistory);
  updateCardPreview(document.getElementById("luhn-input").value);
  updateBarcodePreview(document.getElementById("ean-input").value);
}

// Switch the authentication card between Login and Sign Up modes
function setAuthMode(mode) {
  authMode = mode;
  var loginTab = document.getElementById("auth-tab-login");
  var signupTab = document.getElementById("auth-tab-signup");
  var nameGroup = document.getElementById("auth-name-group");
  var titleEl = document.getElementById("auth-title");
  var btnSubmit = document.getElementById("btn-auth-submit");
  var passwordInput = document.getElementById("auth-password");

  showBannerError("auth-error", "");
  showBannerError("auth-success", "");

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

// Submit the Login or Sign Up form and handle the server response
async function handleAuthSubmit() {
  var fullName = document.getElementById("auth-fullname").value.trim();
  var username = document.getElementById("auth-username").value.trim();
  var password = document.getElementById("auth-password").value;
  var btnSubmit = document.getElementById("btn-auth-submit");

  showBannerError("auth-error", "");
  showBannerError("auth-success", "");
  btnSubmit.disabled = true;

  try {
    if (authMode === "signup") {
      var signupData = await apiRequest("/api/signup", "POST", {
        name: fullName,
        username: username,
        password: password
      });

      // After signing up, redirect to the Login tab so the user must log in
      document.getElementById("auth-fullname").value = "";
      document.getElementById("auth-password").value = "";
      setAuthMode("login");
      showBannerError("auth-success", signupData.message);
    } else {
      var loginData = await apiRequest("/api/login", "POST", {
        username: username,
        password: password
      });

      setToken(loginData.token);
      document.getElementById("auth-password").value = "";
      showAppScreen(loginData.username, loginData.name, loginData.history);
    }
  } catch (err) {
    showBannerError("auth-error", err.message);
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
    showAppScreen(data.username, data.name, data.history);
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

// Open the device camera and scan product barcodes using the BarcodeDetector API
async function startCameraScanner() {
  var cameraBox = document.getElementById("camera-box");
  var video = document.getElementById("scanner-video");
  var statusEl = document.getElementById("scanner-status");
  var btnScan = document.getElementById("btn-open-scanner");

  showBannerError("ean-net-error", "");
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

  document.getElementById("auth-username").addEventListener("keydown", function (event) {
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
