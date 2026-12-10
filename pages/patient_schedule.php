<?php
require_once '../api/check-private.php';
require_once '../php/connection.php';

// Authorize ONLY Patients
authorizeRoles(['Patient']);
$currentPage = 'schedule';

$days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
$periods = ['AM', 'PM'];
$todayName = date('l'); // e.g., Thursday

// Initialize empty weekly map
$weeklySchedule = [];
foreach ($days as $day) {
    $weeklySchedule[$day] = [
        'AM' => [],
        'PM' => []
    ];
}

// Fetch saved weekly schedule joined with services catalog
$sql = "
    SELECT
        ss.day_of_week,
        ss.period,
        ss.service_id,
        ss.slot_order,
        s.service_name,
        s.status
    FROM service_schedule ss
    INNER JOIN services s ON s.service_id = ss.service_id
    ORDER BY ss.slot_order ASC, ss.schedule_id ASC
";

$result = $conn->query($sql);
if ($result) {
    while ($row = $result->fetch_assoc()) {
        $day = $row['day_of_week'];
        $period = $row['period'];
        if (isset($weeklySchedule[$day][$period]) && count($weeklySchedule[$day][$period]) < 3) {
            $weeklySchedule[$day][$period][] = [
                'id' => (int)$row['service_id'],
                'name' => (string)$row['service_name'],
                'status' => (string)($row['status'] ?? 'Active')
            ];
        }
    }
}
?>
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>RHU-Q: Service Schedule</title>
    <link rel="icon" href="../images/rhu_logo_topNav.png" type="image/png">
    <link rel="stylesheet" href="../styles/appointment.css">
    <link rel="stylesheet" href="../styles/patient_schedule.css">
    <link rel="stylesheet" href="../styles/patient_sidebar.css">
    <link rel="stylesheet" href="../styles/logout_modal.css">
    <link rel="stylesheet" href="../styles/skeleton.css">
    <script src="../js/skeleton.js" defer></script>
    <script src="../js/submenu.js" defer></script>
    <script src="../js/logout.js" defer></script>
    <script src="../js/session-check.js" defer></script>
    <script src="../js/patient_sidebar.js" defer></script>
    <script src="../js/patient_notification.js" defer></script>
  </head>
  <body>
    <div class="workspace">
      <div class="toast-container" id="toastContainer"></div>
      <div class="content-area">
        <?php include '../pages/patient_queue_aside.php'; ?>

        <header class="top-bar">
          <div class="top-bar-left">
            <?php include '../pages/patient_sidebar.php'; ?>
            <h2>Service Schedule</h2>
          </div>
          <a href="../pages/patient_appointment.php" class="btn-book-shortcut">Book Appointment</a>
        </header>

        <!-- Advisory Note Before Schedule -->
        <div class="schedule-note-banner" role="note" aria-label="Schedule advisory note">
          <div class="schedule-note-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="16" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12.01" y2="8"></line>
            </svg>
          </div>
          <div class="schedule-note-content">
            <strong>Important Schedule Notice:</strong>
            <p>
              Please check the available services for your preferred day and session (<strong>AM: 8:00 AM – 12:00 PM</strong> | <strong>PM: 1:00 PM – 5:00 PM</strong>) before booking an appointment or joining the queue. Consultation may vary depending the availability of the Doctors.
            </p>
          </div>
        </div>

        <!-- Today's Quick-View Card -->
        <section class="schedule-card today-schedule-card" aria-labelledby="todayScheduleHeading">
          <div class="card-header">
            <div>
              <h2 class="form-title" id="todayScheduleHeading">Today's Available Services (<?= htmlspecialchars($todayName) ?>)</h2>
              <p class="card-subtitle">Live AM &amp; PM clinic assignments for today</p>
            </div>
            <span class="today-pill">Today</span>
          </div>

          <div class="today-periods-grid">
            <?php foreach ($periods as $period): ?>
              <?php $todayServices = $weeklySchedule[$todayName][$period] ?? []; ?>
              <div class="period-box">
                <div class="period-box-header">
                  <span class="period-badge period-<?= strtolower($period) ?>"><?= $period ?> Session</span>
                  <span class="period-time"><?= $period === 'AM' ? '8:00 AM – 12:00 PM' : '1:00 PM – 5:00 PM' ?></span>
                </div>
                <?php if (empty($todayServices)): ?>
                  <div class="slot-empty">No scheduled services for <?= $period ?></div>
                <?php else: ?>
                  <ul class="slot-service-list">
                    <?php foreach ($todayServices as $srv): ?>
                      <li class="slot-service-pill">
                        <span class="service-dot"></span>
                        <span><?= htmlspecialchars($srv['name']) ?></span>
                      </li>
                    <?php endforeach; ?>
                  </ul>
                <?php endif; ?>
              </div>
            <?php endforeach; ?>
          </div>
        </section>

        <!-- Full Weekly Schedule Card -->
        <section class="schedule-card weekly-schedule-card" aria-labelledby="weeklyScheduleHeading">
          <div class="card-header">
            <div>
              <h2 class="form-title" id="weeklyScheduleHeading">Weekly Service Schedule</h2>
              <p class="card-subtitle">Sunday to Saturday clinic rotation</p>
            </div>
            <span class="badge-count">AM / PM Slots</span>
          </div>

          <!-- DESKTOP VIEW: 7-Day Matrix Table -->
          <div class="desktop-schedule-matrix">
            <table class="patient-schedule-table">
              <thead>
                <tr>
                  <th class="period-col">Session</th>
                  <?php foreach ($days as $day): ?>
                    <th class="<?= $day === $todayName ? 'is-today-col' : '' ?>">
                      <?= $day ?>
                      <?php if ($day === $todayName): ?>
                        <span class="mini-today-tag">Today</span>
                      <?php endif; ?>
                    </th>
                  <?php endforeach; ?>
                </tr>
              </thead>
              <tbody>
                <?php foreach ($periods as $period): ?>
                  <tr>
                    <td class="period-label-cell">
                      <strong><?= $period ?></strong>
                      <small><?= $period === 'AM' ? '8AM–12PM' : '1PM–5PM' ?></small>
                    </td>
                    <?php foreach ($days as $day): ?>
                      <?php $slotServices = $weeklySchedule[$day][$period] ?? []; ?>
                      <td class="matrix-slot-cell <?= $day === $todayName ? 'is-today-col' : '' ?>">
                        <?php if (empty($slotServices)): ?>
                          <span class="matrix-empty-dash">—</span>
                        <?php else: ?>
                          <div class="matrix-service-stack">
                            <?php foreach ($slotServices as $srv): ?>
                              <div class="matrix-service-chip"><?= htmlspecialchars($srv['name']) ?></div>
                            <?php endforeach; ?>
                          </div>
                        <?php endif; ?>
                      </td>
                    <?php endforeach; ?>
                  </tr>
                <?php endforeach; ?>
              </tbody>
            </table>
          </div>

          <!-- MOBILE VIEW: Day Selector Tabs + Stacked AM/PM Cards -->
          <div class="mobile-schedule-browser">
            <div class="mobile-day-tabs" role="tablist" aria-label="Select day of week">
              <?php foreach ($days as $day): ?>
                <button
                  type="button"
                  role="tab"
                  class="mobile-day-tab <?= $day === $todayName ? 'active' : '' ?>"
                  aria-selected="<?= $day === $todayName ? 'true' : 'false' ?>"
                  data-target-day="<?= $day ?>"
                >
                  <?= substr($day, 0, 3) ?>
                </button>
              <?php endforeach; ?>
            </div>

            <?php foreach ($days as $day): ?>
              <div
                class="mobile-day-panel <?= $day === $todayName ? 'active' : '' ?>"
                data-day-panel="<?= $day ?>"
              >
                <div class="mobile-day-title">
                  <span><?= $day ?></span>
                  <?php if ($day === $todayName): ?>
                    <span class="today-pill">Today</span>
                  <?php endif; ?>
                </div>

                <div class="mobile-day-periods">
                  <?php foreach ($periods as $period): ?>
                    <?php $dayServices = $weeklySchedule[$day][$period] ?? []; ?>
                    <div class="period-box">
                      <div class="period-box-header">
                        <span class="period-badge period-<?= strtolower($period) ?>"><?= $period ?> Session</span>
                        <span class="period-time"><?= $period === 'AM' ? '8:00 AM – 12:00 PM' : '1:00 PM – 5:00 PM' ?></span>
                      </div>
                      <?php if (empty($dayServices)): ?>
                        <div class="slot-empty">No scheduled services</div>
                      <?php else: ?>
                        <ul class="slot-service-list">
                          <?php foreach ($dayServices as $srv): ?>
                            <li class="slot-service-pill">
                              <span class="service-dot"></span>
                              <span><?= htmlspecialchars($srv['name']) ?></span>
                            </li>
                          <?php endforeach; ?>
                        </ul>
                      <?php endif; ?>
                    </div>
                  <?php endforeach; ?>
                </div>
              </div>
            <?php endforeach; ?>
          </div>
        </section>

        <?php include '../pages/footer.php'; ?>
      </div>
    </div>

    <script>
      document.addEventListener('DOMContentLoaded', () => {
        const tabs = document.querySelectorAll('.mobile-day-tab');
        const panels = document.querySelectorAll('.mobile-day-panel');

        tabs.forEach((tab) => {
          tab.addEventListener('click', () => {
            const targetDay = tab.dataset.targetDay;

            tabs.forEach((btn) => {
              const isSelected = btn === tab;
              btn.classList.toggle('active', isSelected);
              btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            });

            panels.forEach((panel) => {
              panel.classList.toggle('active', panel.dataset.dayPanel === targetDay);
            });
          });
        });
      });
    </script>
  </body>
</html>