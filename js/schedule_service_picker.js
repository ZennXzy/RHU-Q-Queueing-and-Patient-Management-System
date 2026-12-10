(function () {
  const SERVICES_ENDPOINT = "../api/get_services.php";
  const MODAL_ID = "rhuqScheduleServiceModal";

  let cachedServices = null;
  let isLoadingServices = false;
  let currentContext = null; // { day, period, maxServices }

  function getMaxServices(day, period) {
    if (window.RhuqScheduleManager && typeof window.RhuqScheduleManager.maxServicesPerSlot === "number") {
      return window.RhuqScheduleManager.maxServicesPerSlot;
    }
    const cell = document.querySelector(
      `.schedule-slot-cell[data-day="${day}"][data-period="${period}"]`
    );
    return Number(cell?.dataset.maxServices || 3);
  }

  function getAssignedServiceKeys(day, period) {
    const cell = document.querySelector(
      `.schedule-slot-cell[data-day="${day}"][data-period="${period}"]`
    );
    const keys = new Set();
    if (!cell) return keys;

    cell.querySelectorAll(".schedule-service-item").forEach((item) => {
      const id = String(item.dataset.serviceId || "").trim();
      const name = String(item.querySelector("span")?.textContent || "").trim().toLowerCase();
      if (id) keys.add(`id:${id}`);
      if (name) keys.add(`name:${name}`);
    });

    return keys;
  }

  function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = MODAL_ID;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "rhuqScheduleModalTitle");
    modal.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:10000",
      "display:none",
      "align-items:center",
      "justify-content:center",
      "padding:16px",
      "background:rgba(15, 23, 42, 0.5)",
      "backdrop-filter:blur(2px)"
    ].join(";");

    modal.innerHTML = `
      <div class="rhuq-picker-dialog" style="width:100%;max-width:440px;background:#ffffff;border-radius:12px;box-shadow:0 20px 45px rgba(15,23,42,0.22);overflow:hidden;border:1px solid #e2e8f0;display:flex;flex-direction:column;max-height:85vh;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e2e8f0;background:#f8fafc;">
          <div>
            <h3 id="rhuqScheduleModalTitle" style="margin:0;font-size:1.05rem;font-weight:700;color:#0f172a;">Select Services</h3>
            <p id="rhuqScheduleModalSubtitle" style="margin:2px 0 0;font-size:0.82rem;color:#64748b;"></p>
          </div>
          <button type="button" id="rhuqScheduleModalCloseBtn" aria-label="Close modal" style="border:none;background:transparent;font-size:1.35rem;line-height:1;color:#64748b;cursor:pointer;padding:4px 8px;border-radius:6px;">&times;</button>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 18px;border-bottom:1px solid #f1f5f9;background:#ffffff;">
          <div style="display:flex;gap:8px;">
            <button type="button" id="rhuqSelectAllServicesBtn" style="padding:6px 12px;font-size:0.8rem;font-weight:600;color:#0B695D;background:#f0fdfa;border:1px solid #99f6e4;border-radius:6px;cursor:pointer;">Select All</button>
            <button type="button" id="rhuqUnselectAllServicesBtn" style="padding:6px 12px;font-size:0.8rem;font-weight:600;color:#475569;background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;cursor:pointer;">Unselect All</button>
          </div>
          <span id="rhuqSelectedCountLabel" style="font-size:0.8rem;font-weight:600;color:#475569;">0 selected</span>
        </div>

        <div id="rhuqScheduleServiceList" style="padding:12px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;flex:1;"></div>

        <div id="rhuqScheduleModalNotice" style="display:none;padding:8px 18px;font-size:0.8rem;color:#b45309;background:#fffbeb;border-top:1px solid #fde68a;"></div>

        <div style="display:flex;justify-content:flex-end;gap:10px;padding:12px 18px;border-top:1px solid #e2e8f0;background:#f8fafc;">
          <button type="button" id="rhuqCancelScheduleSelectionBtn" style="padding:8px 14px;font-size:0.85rem;font-weight:600;color:#334155;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;cursor:pointer;">Cancel</button>
          <button type="button" id="rhuqApplyScheduleSelectionBtn" style="padding:8px 16px;font-size:0.85rem;font-weight:600;color:#ffffff;background:#0B695D;border:none;border-radius:6px;cursor:pointer;">Apply Selection</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        closeModal();
      }
    });

    modal.querySelector("#rhuqScheduleModalCloseBtn").addEventListener("click", closeModal);
    modal.querySelector("#rhuqCancelScheduleSelectionBtn").addEventListener("click", closeModal);

    modal.querySelector("#rhuqSelectAllServicesBtn").addEventListener("click", () => {
      if (!currentContext) return;
      const checkboxes = Array.from(modal.querySelectorAll('input[type="checkbox"].rhuq-service-checkbox'));
      const maxAllowed = currentContext.maxServices;

      if (checkboxes.length > maxAllowed) {
        setNotice(`Only the first ${maxAllowed} services can be selected for ${currentContext.day} ${currentContext.period} (max ${maxAllowed} per slot).`);
      } else {
        clearNotice();
      }

      checkboxes.forEach((cb, index) => {
        cb.checked = index < maxAllowed;
      });
      updateSelectionSummary();
    });

    modal.querySelector("#rhuqUnselectAllServicesBtn").addEventListener("click", () => {
      modal.querySelectorAll('input[type="checkbox"].rhuq-service-checkbox').forEach((cb) => {
        cb.checked = false;
      });
      clearNotice();
      updateSelectionSummary();
    });

    modal.querySelector("#rhuqApplyScheduleSelectionBtn").addEventListener("click", applySelection);

    return modal;
  }

  function setNotice(text) {
    const modal = ensureModal();
    const notice = modal.querySelector("#rhuqScheduleModalNotice");
    if (!notice) return;
    notice.textContent = text;
    notice.style.display = "block";
  }

  function clearNotice() {
    const modal = ensureModal();
    const notice = modal.querySelector("#rhuqScheduleModalNotice");
    if (!notice) return;
    notice.textContent = "";
    notice.style.display = "none";
  }

  function updateSelectionSummary() {
    const modal = ensureModal();
    const label = modal.querySelector("#rhuqSelectedCountLabel");
    if (!label || !currentContext) return;

    const checkedCount = modal.querySelectorAll('input[type="checkbox"].rhuq-service-checkbox:checked').length;
    label.textContent = `${checkedCount} / ${currentContext.maxServices} selected`;
  }

  function closeModal() {
    const modal = document.getElementById(MODAL_ID);
    if (modal) {
      modal.style.display = "none";
    }
    currentContext = null;
    clearNotice();
  }

  async function fetchAllServices(forceRefresh = false) {
    if (!forceRefresh && Array.isArray(cachedServices)) {
      return cachedServices;
    }

    if (isLoadingServices) {
      await new Promise((resolve) => setTimeout(resolve, 120));
      return Array.isArray(cachedServices) ? cachedServices : [];
    }

    isLoadingServices = true;
    try {
      const response = await fetch(SERVICES_ENDPOINT, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store"
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      if (data.status !== "success" || !Array.isArray(data.services)) {
        throw new Error("Invalid services response");
      }

      cachedServices = data.services.map((srv) => ({
        id: srv.service_id,
        name: srv.service_name,
        status: srv.status || ""
      }));

      return cachedServices;
    } catch (error) {
      console.error("Failed to fetch services for schedule modal:", error);
      if (typeof window.showToast === "function") {
        window.showToast("Unable to load services list.", "error");
      }
      return [];
    } finally {
      isLoadingServices = false;
    }
  }

  function renderCheckboxList(services, day, period, maxServices) {
    const modal = ensureModal();
    const listContainer = modal.querySelector("#rhuqScheduleServiceList");
    const subtitle = modal.querySelector("#rhuqScheduleModalSubtitle");

    const cell = document.querySelector(
      `.schedule-slot-cell[data-day="${day}"][data-period="${period}"]`
    );
    const existingCount = cell ? cell.querySelectorAll(".schedule-service-item").length : 0;
    const remainingCapacity = Math.max(0, maxServices - existingCount);
    const assignedKeys = getAssignedServiceKeys(day, period);

    if (subtitle) {
      subtitle.textContent = `${day} ${period} — Current: ${existingCount}/${maxServices} (Can add up to ${remainingCapacity})`;
    }

    currentContext = {
      day,
      period,
      maxServices: remainingCapacity
    };

    listContainer.innerHTML = "";
    clearNotice();

    if (!services.length) {
      listContainer.innerHTML = `<div style="padding:16px;text-align:center;color:#64748b;font-size:0.88rem;">No services found in the database.</div>`;
      updateSelectionSummary();
      return;
    }

    services.forEach((srv, idx) => {
      const byId = srv.id !== undefined && srv.id !== null && assignedKeys.has(`id:${String(srv.id)}`);
      const byName = assignedKeys.has(`name:${String(srv.name || "").trim().toLowerCase()}`);
      const alreadyInSlot = byId || byName;

      const row = document.createElement("label");
      row.style.cssText = [
        "display:flex",
        "align-items:center",
        "justify-content:space-between",
        "gap:10px",
        "padding:10px 12px",
        "border:1px solid #e2e8f0",
        "border-radius:8px",
        alreadyInSlot ? "background:#f8fafc;opacity:0.65;cursor:not-allowed;" : "background:#ffffff;cursor:pointer;"
      ].join(";");

      const left = document.createElement("span");
      left.style.cssText = "display:flex;align-items:center;gap:10px;min-width:0;flex:1;";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "rhuq-service-checkbox";
      checkbox.value = srv.id ?? "";
      checkbox.dataset.serviceId = srv.id ?? "";
      checkbox.dataset.serviceName = srv.name;
      checkbox.disabled = alreadyInSlot || remainingCapacity === 0;
      checkbox.style.cssText = "width:16px;height:16px;accent-color:#0B695D;cursor:inherit;flex-shrink:0;";

      checkbox.addEventListener("change", () => {
        const checkedBoxes = Array.from(
          listContainer.querySelectorAll('input[type="checkbox"].rhuq-service-checkbox:checked')
        );

        if (checkedBoxes.length > currentContext.maxServices) {
          checkbox.checked = false;
          setNotice(
            `You can only add up to ${currentContext.maxServices} more service(s) for ${day} ${period} (max ${maxServices} per slot).`
          );
        } else {
          clearNotice();
        }
        updateSelectionSummary();
      });

      const nameSpan = document.createElement("span");
      nameSpan.textContent = srv.name;
      nameSpan.style.cssText = "font-size:0.9rem;font-weight:500;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

      left.append(checkbox, nameSpan);

      const statusBadge = document.createElement("span");
      if (alreadyInSlot) {
        statusBadge.textContent = "Added";
        statusBadge.style.cssText = "font-size:0.75rem;font-weight:600;color:#0B695D;background:#f0fdfa;padding:2px 8px;border-radius:999px;";
      } else if (srv.status && String(srv.status).toLowerCase() !== "active") {
        statusBadge.textContent = srv.status;
        statusBadge.style.cssText = "font-size:0.75rem;font-weight:600;color:#64748b;background:#f1f5f9;padding:2px 8px;border-radius:999px;";
      }

      row.append(left);
      if (statusBadge.textContent) {
        row.appendChild(statusBadge);
      }

      listContainer.appendChild(row);
    });

    if (remainingCapacity === 0) {
      setNotice(`This ${day} ${period} slot already has the maximum of ${maxServices} services.`);
    }

    updateSelectionSummary();
  }

  function applySelection() {
    if (!currentContext) return;
    const modal = ensureModal();
    const { day, period } = currentContext;

    const selected = Array.from(
      modal.querySelectorAll('input[type="checkbox"].rhuq-service-checkbox:checked:not(:disabled)')
    ).map((cb) => ({
      id: cb.dataset.serviceId || null,
      name: cb.dataset.serviceName || ""
    }));

    if (selected.length && window.RhuqScheduleManager && typeof window.RhuqScheduleManager.addServiceToSlot === "function") {
      selected.forEach((srv) => {
        window.RhuqScheduleManager.addServiceToSlot(day, period, srv);
      });
    }

    closeModal();
  }

  async function openServiceModal(day, period) {
    const modal = ensureModal();
    const listContainer = modal.querySelector("#rhuqScheduleServiceList");
    const subtitle = modal.querySelector("#rhuqScheduleModalSubtitle");
    const maxServices = getMaxServices(day, period);

    currentContext = { day, period, maxServices };
    if (subtitle) {
      subtitle.textContent = `${day} ${period} — Loading services...`;
    }
    listContainer.innerHTML = `<div style="padding:16px;text-align:center;color:#64748b;font-size:0.88rem;">Loading all services...</div>`;
    clearNotice();
    updateSelectionSummary();

    modal.style.display = "flex";

    const services = await fetchAllServices();
    if (!currentContext || currentContext.day !== day || currentContext.period !== period) {
      return;
    }

    renderCheckboxList(services, day, period, maxServices);
  }

  document.addEventListener("click", (e) => {
    const addBtn = e.target.closest(".btn-add-slot-service");
    if (!addBtn) return;

    e.preventDefault();
    const cell = addBtn.closest(".schedule-slot-cell");
    const maxServices = getMaxServices(addBtn.dataset.day, addBtn.dataset.period);
    const currentCount = cell ? cell.querySelectorAll(".schedule-service-item").length : 0;

    if (currentCount >= maxServices) {
      if (typeof window.showToast === "function") {
        window.showToast(
          `Maximum of ${maxServices} services already reached for ${addBtn.dataset.day} ${addBtn.dataset.period}.`,
          "warning"
        );
      }
      return;
    }

    openServiceModal(addBtn.dataset.day, addBtn.dataset.period);
  });

  document.addEventListener("keydown", (e) => {
    const modal = document.getElementById(MODAL_ID);
    if (e.key === "Escape" && modal && modal.style.display === "flex") {
      closeModal();
    }
  });

  window.RhuqScheduleServicePicker = {
    open: openServiceModal,
    close: closeModal,
    refreshServices: () => fetchAllServices(true)
  };
})();