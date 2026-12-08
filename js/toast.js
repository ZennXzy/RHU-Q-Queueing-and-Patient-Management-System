
const toastSoundSettings = {
    enabled: true,
    volume: 0.12
};

let toastAudioContext = null;

// Initialize audio context
function getToastAudioContext() {
    const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) return null;

    if (!toastAudioContext) {
        toastAudioContext = new AudioContextClass();
    }

    return toastAudioContext;
}

// Play an individual synthesized tone
function playToastTone(
    frequency,
    startTime,
    duration,
    waveform = "sine",
    volume = 0.12
) {
    const context = getToastAudioContext();

    if (!context || context.state !== "running") return;

    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = waveform;
    oscillator.frequency.setValueAtTime(
        frequency,
        startTime
    );

    const level = Math.max(
        0.001,
        Math.min(volume, 0.5)
    );

    gain.gain.setValueAtTime(0.0001, startTime);

    gain.gain.exponentialRampToValueAtTime(
        level,
        startTime + 0.015
    );

    gain.gain.exponentialRampToValueAtTime(
        0.0001,
        startTime + duration
    );

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.start(startTime);
    oscillator.stop(startTime + duration + 0.01);

    oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
    };
}

// Play a sound based on toast type
async function playToastSound(type = "info") {
    if (!toastSoundSettings.enabled) return;

    try {
        const context = getToastAudioContext();
        if (!context) return;

        // Browsers may block audio before user interaction.
        if (context.state === "suspended") {
            await context.resume();
        }

        if (context.state !== "running") return;

        const now = context.currentTime + 0.01;
        const volume = toastSoundSettings.volume;

        switch (type) {

            case "success":
                // Pleasant ascending chime
                playToastTone(
                    523.25, now, 0.17, "sine", volume
                );
                playToastTone(
                    783.99, now + 0.13, 0.25, "sine", volume
                );
                break;

            case "error":
                // Descending alert
                playToastTone(
                    392, now, 0.17, "triangle", volume
                );
                playToastTone(
                    261.63, now + 0.15, 0.28,
                    "triangle", volume
                );
                break;

            case "warning":
                // Two attention pulses
                playToastTone(
                    440, now, 0.12, "triangle", volume
                );
                playToastTone(
                    440, now + 0.19, 0.12,
                    "triangle", volume
                );
                break;

            case "info":
            default:
                // Soft single chime
                playToastTone(
                    659.25, now, 0.22, "sine", volume
                );
                break;
        }

    } catch (error) {
        // Never interrupt a toast because audio is blocked.
        console.debug("Toast audio unavailable:", error);
    }
}

// Unlock audio after a user gesture.
// Useful for toast notifications triggered by AJAX requests.
function unlockToastAudio() {
    const context = getToastAudioContext();

    if (context && context.state === "suspended") {
        context.resume().catch(() => {});
    }
}

document.addEventListener(
    "pointerdown",
    unlockToastAudio,
    { once: true }
);

document.addEventListener(
    "keydown",
    unlockToastAudio,
    { once: true }
);

function showToast(message, type = "info", options = {}) {
    const container = document.getElementById("toastContainer");

    if (!container) return null;

    const persistent = Boolean(options && options.persistent);

    // Supported toast types
    const toastTypes = {
        success: {
            title: "Success",
            icon: `
                <circle cx="12" cy="12" r="10"/>
                <path d="m8 12 3 3 5-6"/>
            `
        },
        error: {
            title: "Error",
            icon: `
                <circle cx="12" cy="12" r="10"/>
                <path d="M12 8v4"/>
                <path d="M12 16h.01"/>
            `
        },
        info: {
            title: "Information",
            icon: `
                <circle cx="12" cy="12" r="10"/>
                <path d="M12 11v5"/>
                <path d="M12 8h.01"/>
            `
        },
        warning: {
            title: "Warning",
            icon: `
                <path d="M10.3 3.5 1.8 18.2
                         A2 2 0 0 0 3.5 21h17
                         a2 2 0 0 0 1.7-2.8L13.7 3.5
                         a2 2 0 0 0-3.4 0Z"/>
                <path d="M12 9v4"/>
                <path d="M12 17h.01"/>
            `
        }
    };

    // Fallback to info if unknown type
    type = String(type || "info").toLowerCase();
    if (!toastTypes[type]) type = "info";

    const config = toastTypes[type];
    const duration = 4000;
    playToastSound(type);

    // Create toast
    const toast = document.createElement("div");
    toast.className = persistent ? `toast ${type} toast-persistent` : `toast ${type}`;
    toast.setAttribute("role", type === "error" ? "alert" : "status");
    if (!persistent) {
        toast.style.setProperty("--toast-duration", `${duration}ms`);
    }

    // Icon
    const icon = document.createElement("div");
    icon.className = "toast-icon";
    icon.innerHTML = `
        <svg viewBox="0 0 24 24"
             xmlns="http://www.w3.org/2000/svg"
             aria-hidden="true">
            ${config.icon}
        </svg>
    `;

    // Content
    const content = document.createElement("div");
    content.className = "toast-content";

    const title = document.createElement("strong");
    title.className = "toast-title";
    title.textContent = config.title;

    const description = document.createElement("span");
    description.className = "toast-message";
    description.textContent = String(message ?? "");

    content.append(title, description);

    // Close button
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "toast-close";
    closeButton.setAttribute("aria-label", "Dismiss notification");
    closeButton.innerHTML = `
        <svg viewBox="0 0 24 24"
             aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
        </svg>
    `;

    // Progress bar
    const progress = document.createElement("div");
    progress.className = "toast-progress";
    progress.setAttribute("aria-hidden", "true");
    if (persistent) {
        progress.style.animation = "none";
        progress.style.width = "100%";
    }

    toast.append(icon, content, closeButton, progress);
    container.appendChild(toast);

    let isClosing = false;
    let removalTimer = null;

    // Smooth removal
    function removeToast() {
        if (isClosing) return;
        isClosing = true;

        if (removalTimer) {
            clearTimeout(removalTimer);
        }

        toast.style.animation =
            "toast-out 300ms ease forwards";

        setTimeout(() => {
            toast.remove();
        }, 300);
    }

    // Close manually
    closeButton.addEventListener("click", removeToast);

    // Automatically close after 4 seconds unless persistent
    if (!persistent) {
        removalTimer = setTimeout(removeToast, duration);
    }

    return {
        element: toast,
        dismiss: removeToast
    };
}
(function initNetworkStatusToasts() {
    const SLOW_DOWNLINK_MBPS = 1.5;
    const HIGH_RTT_MS = 500;
    const SLOW_FETCH_MS = 4000;
    const WARNING_COOLDOWN_MS = 30000;

    let wasOffline = !navigator.onLine;
    let lastSlowWarningAt = 0;
    let activeConnectionToast = null;
    let activeConnectionState = null; // "offline" | "slow" | null

    function dismissActiveConnectionToast() {
        if (activeConnectionToast && typeof activeConnectionToast.dismiss === "function") {
            activeConnectionToast.dismiss();
        }
        activeConnectionToast = null;
        activeConnectionState = null;
    }

    function showPersistentConnectionAlert(state, message, toastType) {
        if (activeConnectionState === state && activeConnectionToast?.element?.isConnected) {
            const msgEl = activeConnectionToast.element.querySelector(".toast-message");
            if (msgEl && message) {
                msgEl.textContent = message;
            }
            return;
        }

        dismissActiveConnectionToast();
        activeConnectionState = state;
        activeConnectionToast = showToast(message, toastType, { persistent: true });
    }

    function notifySlowConnection(customMessage) {
        if (!navigator.onLine) return;

        const now = Date.now();
        if (activeConnectionState !== "slow" && now - lastSlowWarningAt < WARNING_COOLDOWN_MS) {
            return;
        }

        lastSlowWarningAt = now;
        showPersistentConnectionAlert(
            "slow",
            customMessage || "Low internet connection detected. Will stay visible until connection stabilizes.",
            "warning"
        );
    }

    function evaluateConnectionQuality() {
        if (!navigator.onLine) return;

        const conn =
            navigator.connection ||
            navigator.mozConnection ||
            navigator.webkitConnection;

        if (!conn) return;

        const slowTypes = ["slow-2g", "2g", "3g"];
        const isSlowType = slowTypes.includes(String(conn.effectiveType || "").toLowerCase());
        const isLowDownlink = typeof conn.downlink === "number" && conn.downlink > 0 && conn.downlink < SLOW_DOWNLINK_MBPS;
        const isHighRtt = typeof conn.rtt === "number" && conn.rtt > HIGH_RTT_MS;

        if (isSlowType || isLowDownlink || isHighRtt) {
            notifySlowConnection("Low internet connection detected. Updates may be delayed until restored.");
        } else if (activeConnectionState === "slow") {
            dismissActiveConnectionToast();
            showToast("Internet connection speed improved.", "success");
        }
    }

    function handleConnectionRestored() {
        const hadAlert = wasOffline || activeConnectionState !== null;
        wasOffline = false;
        lastSlowWarningAt = 0;

        dismissActiveConnectionToast();

        if (hadAlert) {
            showToast("Internet connection restored.", "success");
        }

        evaluateConnectionQuality();
    }

    // 1. Offline / Online browser events
    window.addEventListener("offline", () => {
        wasOffline = true;
        showPersistentConnectionAlert(
            "offline",
            "No internet connection. This notice stays until connection is restored.",
            "error"
        );
    });

    window.addEventListener("online", handleConnectionRestored);

    // 2. Network Information API listener (Chromium / Android / Edge)
    const connection =
        navigator.connection ||
        navigator.mozConnection ||
        navigator.webkitConnection;

    if (connection && typeof connection.addEventListener === "function") {
        connection.addEventListener("change", () => {
            if (navigator.onLine) {
                evaluateConnectionQuality();
            }
        });
    }

    // 3. Fallback: Detect slow or failed fetch() calls
    if (typeof window.fetch === "function") {
        const originalFetch = window.fetch.bind(window);

        window.fetch = async function (...args) {
            const startedAt = performance.now();

            try {
                const response = await originalFetch(...args);
                const elapsed = performance.now() - startedAt;

                if (navigator.onLine) {
                    if (elapsed >= SLOW_FETCH_MS) {
                        notifySlowConnection("Slow internet connection detected. Will stay visible until restored.");
                    } else if (activeConnectionState === "slow") {
                        dismissActiveConnectionToast();
                        showToast("Internet connection restored.", "success");
                    }
                }

                return response;
            } catch (error) {
                if (!navigator.onLine) {
                    wasOffline = true;
                    showPersistentConnectionAlert(
                        "offline",
                        "No internet connection. This notice stays until connection is restored.",
                        "warning"
                    );
                } else if (error && error.name !== "AbortError") {
                    notifySlowConnection("Low or unstable internet connection detected. Retrying...");
                }
                throw error;
            }
        };
    }

    // Initial check on page load
    if (wasOffline) {
        showPersistentConnectionAlert(
            "offline",
            "You are currently offline. This notice stays until connection is restored.",
            "error"
        );
    } else {
        evaluateConnectionQuality();
    }
})();