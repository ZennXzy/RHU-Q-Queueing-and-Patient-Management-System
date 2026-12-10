document.addEventListener('DOMContentLoaded', () => {
    const addBtn = document.getElementById('addBtn');
    const addModal = document.getElementById('addAppointmentModal');
    const closeAddModal = document.getElementById('closeAddModal');
    const cancelAddBtn = document.getElementById('cancelAddBtn');
    const addForm = document.getElementById('addAppointmentForm');
    const appointmentList = document.getElementById('patientAppointmentsList');
    const appointmentCount = document.getElementById('patientAppCount');

    const serviceSelect = document.getElementById('service');
    const appointmentDateInput = document.getElementById('appointment_date');
    const allServices = Array.from(serviceSelect ? serviceSelect.options : [])
        .map(opt => opt.value)
        .filter(val => val !== '');

    let isQueueing = false;
    let isRemoving = false;

    let dateHelperNote = null;
    if (appointmentDateInput && appointmentDateInput.parentElement) {
        dateHelperNote = appointmentDateInput.parentElement.querySelector('.schedule-date-helper');
        if (!dateHelperNote) {
            dateHelperNote = document.createElement('small');
            dateHelperNote.className = 'schedule-date-helper';
            dateHelperNote.style.cssText = 'display:block;margin-top:6px;font-size:12px;color:#64748b;';
            appointmentDateInput.parentElement.appendChild(dateHelperNote);
        }
    }

    function getDayNameFromDate(dateStr) {
        if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
        const [year, month, day] = dateStr.split('-').map(Number);
        const localDate = new Date(year, month - 1, day);
        const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        return dayNames[localDate.getDay()] || '';
    }

    function normalizeWeeklySchedule(raw) {
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const byDay = Object.fromEntries(days.map(d => [d, []]));

        if (!raw) return byDay;

        // Supports get_weekly_schedule.php format: { status: 'success', slots: [...] }
        if (Array.isArray(raw.slots)) {
            raw.slots.forEach(slot => {
                const day = slot && slot.day;
                if (!byDay[day] || !Array.isArray(slot.services)) return;
                slot.services.forEach(svc => {
                    const name = typeof svc === 'string' ? svc.trim() : String((svc && svc.service_name) || '').trim();
                    if (name && !byDay[day].includes(name)) {
                        byDay[day].push(name);
                    }
                });
            });
            return byDay;
        }

        // Supports day-keyed map: { Monday: ['Dental', ...] }
        days.forEach(day => {
            if (Array.isArray(raw[day])) {
                raw[day].forEach(svc => {
                    const name = String(svc || '').trim();
                    if (name && !byDay[day].includes(name)) {
                        byDay[day].push(name);
                    }
                });
            }
        });

        return byDay;
    }

    let weeklySchedule = normalizeWeeklySchedule(window.RHUQ_WEEKLY_SCHEDULE);

    function syncServicesForSelectedDate(preserveSelection = true) {
        if (!serviceSelect || !appointmentDateInput) return;

        const previousValue = preserveSelection ? serviceSelect.value : '';
        const dateValue = appointmentDateInput.value;
        const dayName = getDayNameFromDate(dateValue);

        serviceSelect.innerHTML = '';

        if (!dayName) {
            const defaultOpt = document.createElement('option');
            defaultOpt.value = '';
            defaultOpt.disabled = true;
            defaultOpt.selected = true;
            defaultOpt.textContent = '-- Select a date first --';
            serviceSelect.appendChild(defaultOpt);

            allServices.forEach(svc => {
                const opt = document.createElement('option');
                opt.value = svc;
                opt.textContent = svc;
                serviceSelect.appendChild(opt);
            });

            if (dateHelperNote) {
                dateHelperNote.textContent = 'Choose a preferred date to filter services scheduled for that day.';
                dateHelperNote.style.color = '#64748b';
            }
            return;
        }

        const scheduledForDay = Array.isArray(weeklySchedule[dayName]) ? weeklySchedule[dayName] : [];

        if (scheduledForDay.length === 0) {
            const noneOpt = document.createElement('option');
            noneOpt.value = '';
            noneOpt.disabled = true;
            noneOpt.selected = true;
            noneOpt.textContent = `No services scheduled on ${dayName}`;
            serviceSelect.appendChild(noneOpt);

            if (dateHelperNote) {
                dateHelperNote.textContent = `No clinic services are scheduled for ${dayName}. Please choose another date.`;
                dateHelperNote.style.color = '#b91c1c';
            }
            return;
        }

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.disabled = true;
        placeholder.selected = true;
        placeholder.textContent = `-- Select Service (${dayName}) --`;
        serviceSelect.appendChild(placeholder);

        scheduledForDay.forEach(svc => {
            const opt = document.createElement('option');
            opt.value = svc;
            opt.textContent = svc;
            if (previousValue && previousValue === svc) {
                opt.selected = true;
                placeholder.selected = false;
            }
            serviceSelect.appendChild(opt);
        });

        if (dateHelperNote) {
            dateHelperNote.textContent = `Showing services scheduled for ${dayName}.`;
            dateHelperNote.style.color = '#0B695D';
        }
    }

    async function fetchPatientAppointments() {
        if (isQueueing || isRemoving) return;

        try {
            const res = await fetch('../php/patient_appointment_list.php', {
                cache: 'no-store'
            });

            if (!res.ok) throw new Error('Failed to fetch appointments.');

            const data = await res.json();

            if (data.status === 'success') {
                appointmentList.innerHTML = data.html;
                appointmentCount.innerText = data.total;
            }
        } catch (err) {
            console.error('Error fetching appointments:', err);
        }
    }

    function openModal() {
        if (addModal) {
            addModal.style.display = 'flex';
            syncServicesForSelectedDate(true);
        }
    }

    function closeModal() {
        if (addModal) {
            addModal.style.display = 'none';
            if (addForm) addForm.reset();
            syncServicesForSelectedDate(false);
        }
    }

    if (addBtn) addBtn.addEventListener('click', openModal);
    if (closeAddModal) closeAddModal.addEventListener('click', closeModal);
    if (cancelAddBtn) cancelAddBtn.addEventListener('click', closeModal);

    if (appointmentDateInput) {
        appointmentDateInput.addEventListener('change', () => syncServicesForSelectedDate(true));
    }

    window.addEventListener('click', e => {
        if (e.target === addModal) closeModal();
    });

    if (addForm) {
        addForm.addEventListener('submit', async function(e) {
            e.preventDefault();

            try {
                const res = await fetch(this.action, {
                    method: 'POST',
                    body: new FormData(this)
                });

                const data = await res.json();

                if (data.status === 'success') {
                    alert(data.message || 'Appointment requested successfully!');
                    closeModal();
                    await fetchPatientAppointments();
                } else {
                    alert(data.message || 'Failed to request appointment.');
                }
            } catch (err) {
                console.error('Error submitting form:', err);
                alert('An error occurred while scheduling your appointment.');
            }
        });
    }

    if (appointmentList) {
        appointmentList.addEventListener('click', async e => {
            const removeButton = e.target.closest('.btn-patient-remove');

            if (isQueueing || isRemoving) return;

            if (removeButton && !removeButton.disabled) {
                const appointmentId = removeButton.dataset.appointmentId;
                if (!appointmentId) return;

                if (!confirm('Are you sure you want to permanently remove this appointment? This action cannot be undone.')) {
                    return;
                }

                isRemoving = true;
                removeButton.disabled = true;
                removeButton.textContent = 'Removing...';

                try {
                    const formData = new FormData();
                    formData.append('appointment_id', appointmentId);

                    const res = await fetch('../php/patient_remove_appointment.php', {
                        method: 'POST',
                        body: formData
                    });

                    const data = await res.json();

                    if (data.status !== 'success') {
                        throw new Error(data.message || 'Failed to remove appointment.');
                    }

                    alert(data.message || 'Appointment removed successfully.');
                } catch (err) {
                    console.error('Appointment removal error:', err);
                    alert(err.message || 'Failed to remove appointment.');
                } finally {
                    isRemoving = false;
                    await fetchPatientAppointments();
                }
            }
        });
    }

    syncServicesForSelectedDate(false);
    fetchPatientAppointments();

    setInterval(() => {
        if (!document.hidden && !isQueueing && !isRemoving) {
            fetchPatientAppointments();
        }
    }, 3000);
});