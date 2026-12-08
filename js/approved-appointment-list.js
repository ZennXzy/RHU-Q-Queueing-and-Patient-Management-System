document.addEventListener("DOMContentLoaded", () => {
    const approvedContainer = document.getElementById("approvedAppointmentsList");
    const approvedCountBadge = document.getElementById("approvedCount");
    let isLoading = false;
    let isAutoQueueing = false;
    const queuedInFlight = new Set();
    const removingInFlight = new Set();

    const notify = (message, type) => {
        if (typeof showToast === "function") showToast(message, type);
        else if (type === "error") console.error(message);
    };

    const addToQueue = async (patientId, service) => {
        const payload = new URLSearchParams({
            patient_id: patientId,
            service_name: service
        });

        const response = await fetch("../php/add-to-queue.php", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            credentials: "same-origin",
            body: payload.toString()
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        if (result.status !== "success") throw new Error(result.message || "Failed to add patient to queue.");
        return result;
    };

    const updateAppointmentStatus = async (appointmentId) => {
        const payload = new URLSearchParams({ appointment_id: appointmentId });

        const response = await fetch("../php/remove_approved_appointment.php", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            credentials: "same-origin",
            body: payload.toString()
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        if (result.status !== "success") throw new Error(result.message || "Failed to update appointment status.");
        return result;
    };

    const processDueAppointments = async (todayStr) => {
        if (!approvedContainer || !todayStr || isAutoQueueing) return;

        const dueItems = Array.from(approvedContainer.querySelectorAll(".appointment-item")).filter((item) => {
            const appointmentId = item.dataset.id;
            const status = item.dataset.status;
            const appointmentDate = item.dataset.appointmentDate;
            const patientId = item.dataset.patientId;
            const service = item.dataset.service;

            return (
                appointmentId &&
                patientId &&
                service &&
                status === "Approved" &&
                appointmentDate &&
                appointmentDate <= todayStr &&
                !queuedInFlight.has(appointmentId)
            );
        });

        if (dueItems.length === 0) return;

        isAutoQueueing = true;
        let anySucceeded = false;

        try {
            for (const item of dueItems) {
                const appointmentId = item.dataset.id;
                const patientId = item.dataset.patientId;
                const service = item.dataset.service;
                const patientName = item.dataset.patientName || `Patient #${patientId}`;

                queuedInFlight.add(appointmentId);

                try {
                    await addToQueue(patientId, service);

                    try {
                        await updateAppointmentStatus(appointmentId);
                        anySucceeded = true;
                        notify(`${patientName} was automatically added to the queue.`, "success");
                    } catch (statusError) {
                        console.error("Appointment status update error:", statusError);
                        notify(`${patientName} was added to queue, but appointment status was not updated.`, "error");
                    }
                } catch (queueError) {
                    console.error("Auto-queue error:", queueError);
                    notify(queueError.message || `Failed to auto-queue ${patientName}.`, "error");
                } finally {
                    queuedInFlight.delete(appointmentId);
                }
            }
        } finally {
            isAutoQueueing = false;
            if (anySucceeded) {
                await loadApprovedAppointments(true);
                if (typeof window.refreshAppointmentNotification === "function") {
                    window.refreshAppointmentNotification();
                }
            }
        }
    };

    const loadApprovedAppointments = async (force = false) => {
        if (!approvedContainer || isLoading || (isAutoQueueing && !force)) return;
        isLoading = true;

        try {
            const response = await fetch("../php/approved_appointment_list.php", {
                credentials: "same-origin",
                cache: "no-store"
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const data = await response.json();
            if (data.status !== "success") throw new Error(data.message || "Unable to load appointments.");

            approvedContainer.innerHTML = data.html;
            if (approvedCountBadge) approvedCountBadge.textContent = data.total;

            await processDueAppointments(data.today);
        } catch (error) {
            console.error("Approved appointments error:", error);
        } finally {
            isLoading = false;
        }
    };

    if (approvedContainer) {
        approvedContainer.addEventListener("click", async (event) => {
            const removeBtn = event.target.closest(".btn-remove-queued");
            if (!removeBtn || removeBtn.disabled || removingInFlight.has(removeBtn.dataset.id)) return;

            const appointmentId = removeBtn.dataset.id;
            const patientName = removeBtn.dataset.patientName || `Appointment #${appointmentId}`;
            if (!appointmentId) return;

            removingInFlight.add(appointmentId);
            removeBtn.disabled = true;

            try {
                await updateAppointmentStatus(appointmentId);
                notify(`Removed ${patientName} from the appointments list.`, "success");
                await loadApprovedAppointments(true);
                if (typeof window.refreshAppointmentNotification === "function") {
                    window.refreshAppointmentNotification();
                }
            } catch (error) {
                console.error("Remove queued appointment error:", error);
                notify(error.message || "Failed to remove appointment.", "error");
                if (removeBtn.isConnected) removeBtn.disabled = false;
            } finally {
                removingInFlight.delete(appointmentId);
            }
        });
    }

    loadApprovedAppointments();

    setInterval(() => {
        if (!document.hidden) loadApprovedAppointments();
    }, 3000);

    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) loadApprovedAppointments();
    });

    window.reloadApprovedAppointments = loadApprovedAppointments;
});