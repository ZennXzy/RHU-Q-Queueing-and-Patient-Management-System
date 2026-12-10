(function () {
  const MAX_SERVICES_PER_SLOT = 3;
  const tableBody = document.getElementById("scheduleTableBody");
  const toggleBtn = document.getElementById("toggleScheduleBtn");
  const cardBody = document.getElementById("scheduleCardBody");
  const clearBtn = document.getElementById("clearScheduleBtn");
  const saveBtn = document.getElementById("saveScheduleBtn");

  if (!tableBody) return;

  if (toggleBtn && cardBody) {
    toggleBtn.addEventListener("click", () => {
      const isHidden = cardBody.style.display === "none";
      cardBody.style.display = isHidden ? "" : "none";
      toggleBtn.textContent = isHidden ? "Hide Schedule" : "Show Schedule";
    });
  }

  function getCell(day, period) {
    return tableBody.querySelector(
      `.schedule-slot-cell[data-day="${day}"][data-period="${period}"]`
    );
  }

  function syncAddButtonState(cell) {
    if (!cell) return;

    const listEl = cell.querySelector(".schedule-slot-services");
    const addBtn = cell.querySelector(".btn-add-slot-service");
    if (!listEl || !addBtn) return;

    const count = listEl.querySelectorAll(".schedule-service-item").length;
    const atCap = count >= MAX_SERVICES_PER_SLOT;

    addBtn.disabled = atCap;
    addBtn.style.opacity = atCap ? "0.5" : "1";
    addBtn.style.cursor = atCap ? "not-allowed" : "pointer";
    addBtn.textContent = atCap
      ? `Max (${MAX_SERVICES_PER_SLOT}/${MAX_SERVICES_PER_SLOT})`
      : `+ Add Service (${count}/${MAX_SERVICES_PER_SLOT})`;
  }

  function addServiceToSlot(day, period, service) {
    const cell = getCell(day, period);
    if (!cell || !service || !service.name) return false;

    const listEl = cell.querySelector(".schedule-slot-services");
    if (!listEl) return false;

    const currentCount = listEl.querySelectorAll(".schedule-service-item").length;
    if (currentCount >= MAX_SERVICES_PER_SLOT) {
      if (typeof window.showToast === "function") {
        window.showToast(
          `Maximum of ${MAX_SERVICES_PER_SLOT} services allowed for ${day} ${period}.`,
          "warning"
        );
      }
      return false;
    }

    const item = document.createElement("div");
    item.className = "schedule-service-item";
    item.dataset.serviceId = service.id ?? "";
    item.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;font-size:0.82rem;color:#0f172a;";

    const label = document.createElement("span");
    label.textContent = service.name;
    label.style.cssText =
      "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.textContent = "×";
    removeBtn.setAttribute("aria-label", `Remove ${service.name}`);
    removeBtn.style.cssText =
      "border:none;background:transparent;color:#dc2626;font-weight:700;cursor:pointer;padding:0 2px;line-height:1;";
    removeBtn.addEventListener("click", () => {
      item.remove();
      syncAddButtonState(cell);
    });

    item.append(label, removeBtn);
    listEl.appendChild(item);
    syncAddButtonState(cell);
    return true;
  }

  function getScheduleData() {
    const slots = [];
    tableBody.querySelectorAll(".schedule-slot-cell").forEach((cell) => {
      const day = cell.dataset.day;
      const period = cell.dataset.period;
      const services = Array.from(cell.querySelectorAll(".schedule-service-item")).map(
        (item) => ({
          service_id: item.dataset.serviceId || null,
          service_name: item.querySelector("span")?.textContent || ""
        })
      );
      slots.push({ day, period, services });
    });
    return slots;
  }

  function setScheduleData(slots = []) {
    tableBody.querySelectorAll(".schedule-slot-services").forEach((listEl) => {
      listEl.innerHTML = "";
    });

    if (Array.isArray(slots)) {
      slots.forEach((slot) => {
        if (!slot || !Array.isArray(slot.services)) return;
        slot.services.slice(0, MAX_SERVICES_PER_SLOT).forEach((srv) => {
          addServiceToSlot(slot.day, slot.period, {
            id: srv.service_id ?? srv.id ?? null,
            name: srv.service_name ?? srv.name ?? ""
          });
        });
      });
    }

    tableBody.querySelectorAll(".schedule-slot-cell").forEach(syncAddButtonState);
  }

  async function loadWeeklySchedule() {
    try {
      const response = await fetch('../api/get_weekly_schedule.php', {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store"
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      if (data.status === "success" && Array.isArray(data.slots)) {
        setScheduleData(data.slots);
      }
    } catch (error) {
      console.error("Failed to load weekly schedule:", error);
      if (typeof window.showToast === "function") {
        window.showToast("Unable to load saved weekly schedule.", "error");
      }
    }
  }

  loadWeeklySchedule();

  function clearSchedule() {
    tableBody.querySelectorAll(".schedule-slot-services").forEach((listEl) => {
      listEl.innerHTML = "";
    });
    tableBody.querySelectorAll(".schedule-slot-cell").forEach(syncAddButtonState);

    if (typeof window.showToast === "function") {
      window.showToast("Schedule slots cleared. Click Save Schedule to persist.", "info");
    }
  }

  async function saveSchedule() {
    if (!saveBtn) return;

    const payload = {
      slots: getScheduleData()
    };

    const originalText = saveBtn.textContent;
    saveBtn.disabled = true;
    if (clearBtn) clearBtn.disabled = true;
    saveBtn.textContent = "Saving...";

    try {
      const response = await fetch('../php/manage_schedule.php', {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "same-origin",
        body: JSON.stringify(payload)
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok || data.status !== "success") {
        throw new Error(data.message || `Failed to save schedule (HTTP ${response.status})`);
      }

      if (typeof window.showToast === "function") {
        window.showToast(data.message || "Weekly schedule saved successfully.", "success");
      }
    } catch (error) {
      console.error("Error saving weekly schedule:", error);
      if (typeof window.showToast === "function") {
        window.showToast(error.message || "Unable to save schedule.", "error");
      }
    } finally {
      saveBtn.disabled = false;
      if (clearBtn) clearBtn.disabled = false;
      saveBtn.textContent = originalText;
    }
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", clearSchedule);
  }

  if (saveBtn) {
    saveBtn.addEventListener("click", saveSchedule);
  }

  tableBody.querySelectorAll(".schedule-slot-cell").forEach(syncAddButtonState);

  window.RhuqScheduleManager = {
    addServiceToSlot,
    getScheduleData,
    setScheduleData,
    clearSchedule,
    saveSchedule,
    maxServicesPerSlot: MAX_SERVICES_PER_SLOT
  };
})();