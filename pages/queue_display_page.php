<?php
session_start();
require_once '../api/check-private.php';
authorizeRoles(['Doctor/Staff', 'Display', 'Patient']);
require_once '../php/connection.php';

date_default_timezone_set('Asia/Manila');

$role = $_SESSION['logged_role'];
$currentPage = 'queue_display';

// Color Themes
$COLOR_THEMES = [
    'dept-teal',
    'dept-blue',
    'dept-emerald',
    'dept-indigo',
    'dept-cyan',
    'dept-violet'
];

// Format Waiting Time
function formatWaitingTime($seconds) {
    $seconds = max(0, (int)round($seconds));
    return sprintf(
        '%02d:%02d:%02d',
        floor($seconds / 3600),
        floor(($seconds % 3600) / 60),
        $seconds % 60
    );
}

// Department Configuration
$DEPARTMENT_CONFIG = [];
$servicesQuery = $conn->query("SELECT service_id, service_name, status FROM services ORDER BY service_id ASC");

if ($servicesQuery) {
    $i = 0;
    while ($row = $servicesQuery->fetch_assoc()) {
        $serviceId = (int)$row['service_id'];
        $serviceName = $row['service_name'];
        $themeClass = $COLOR_THEMES[$i % count($COLOR_THEMES)];

        $DEPARTMENT_CONFIG[$serviceId] = [
            'name' => $serviceName,
            'title' => strtoupper($serviceName),
            'themeClass' => $themeClass
        ];
        $i++;
    }
}

// Active Services
$activeServices = [];
$activeQuery = $conn->query("SELECT service_id FROM services WHERE status = 'Active'");

if ($activeQuery) {
    while ($row = $activeQuery->fetch_assoc()) {
        $activeServices[] = (int)$row['service_id'];
    }
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>RHU-Q: Queue Display</title>
    <link rel="icon" href="../images/rhu_logo_topNav.png" type="image/png">
    <link rel="stylesheet" href="../styles/queue_display.css">

    <?php if ($role === 'Patient'): ?>
        <link rel="stylesheet" href="../styles/patient_sidebar.css">
        <script src="../js/patient_sidebar.js" defer></script>
    <?php endif; ?>

    <script src="../js/logout.js" defer></script>
    <script src="../js/patient_notification.js" defer></script>
    <script src="../js/queue-display.js" defer></script>

    <style>
        /* Medical Themes */
        .queue-card.dept-teal {
            border-top: 5px solid #0d9488;
            background: #f0fdfa;
        }
        .queue-card.dept-blue {
            border-top: 5px solid #2563eb;
            background: #eff6ff;
        }
        .queue-card.dept-emerald {
            border-top: 5px solid #059669;
            background: #ecfdf5;
        }
        .queue-card.dept-indigo {
            border-top: 5px solid #4f46e5;
            background: #eef2ff;
        }
        .queue-card.dept-cyan {
            border-top: 5px solid #0891b2;
            background: #ecfeff;
        }
        .queue-card.dept-violet {
            border-top: 5px solid #7c3aed;
            background: #f5f3ff;
        }

        /* Department Title */
        .dept-column .dept-title {
            font-size: 1.1rem;
            font-weight: 700;
            color: #1e293b;
            padding: 14px 16px;
            background: #ffffff;
            border-bottom: 1px solid #e2e8f0;
            text-align: center;
            letter-spacing: 0.5px;
            border-top-left-radius: 10px;
            border-top-right-radius: 10px;
        }
    </style>
</head>
<body>
    <div class="page-container">
        <div class="toast-container" id="toastContainer"></div>
        <?php
        if ($role === 'Patient') {
            include '../pages/patient_queue_aside.php';
        }
        ?>

        <div class="top-brand">
            <div class="rhu_logo_topNav">
                <?php
                if ($role === 'Patient') {
                    include '../pages/patient_sidebar.php';
                }
                ?>
                <img src="../images/rhu_logo_topNav.png" alt="rhu_logo">
            </div>
            <div style="text-shadow: 1px 1px 3px rgba(0, 0, 0, 0.6);">
                RHU-Q: Queuing and Patient Management System
            </div>
        </div>

        <h1 class="page-title">Queue Display</h1>

        <div class="display-card grid-dynamic">
            <div id="no-services-msg" class="no-services-message" style="display: <?php echo empty($activeServices) ? 'flex' : 'none'; ?>;">
                <h3>No Selected Services</h3>
                <p>Please select at least one service card from the display settings.</p>
            </div>

            <?php foreach ($DEPARTMENT_CONFIG as $serviceId => $config):
                $isVisible = in_array($serviceId, $activeServices, true);

                // Now Serving
                $sqlActive = "SELECT queue_code FROM queue_information WHERE service_id = ? AND status = 'In Progress' ORDER BY created_at ASC";
                $stmtActive = $conn->prepare($sqlActive);
                $stmtActive->bind_param("i", $serviceId);
                $stmtActive->execute();
                $resActive = $stmtActive->get_result();

                // Waiting
                $sqlWaiting = "SELECT queue_code FROM queue_information WHERE service_id = ? AND status = 'Waiting' ORDER BY created_at ASC";
                $stmtWaiting = $conn->prepare($sqlWaiting);
                $stmtWaiting->bind_param("i", $serviceId);
                $stmtWaiting->execute();
                $resWaiting = $stmtWaiting->get_result();

                // Average Waiting Time Today
                $sqlAverage = "
                    SELECT AVG(service_duration) AS average_seconds
                    FROM transactions
                    WHERE service_id = ?
                      AND transaction_date >= CURDATE()
                      AND transaction_date < CURDATE() + INTERVAL 1 DAY
                      AND service_duration IS NOT NULL
                ";
                $stmtAverage = $conn->prepare($sqlAverage);
                $stmtAverage->bind_param("i", $serviceId);
                $stmtAverage->execute();
                $averageResult = $stmtAverage->get_result();
                $averageRow = $averageResult->fetch_assoc();

                $averageSeconds = $averageRow['average_seconds'] ?? 0;
                $avgFormatted = formatWaitingTime($averageSeconds);
                $stmtAverage->close();
            ?>
                <div class="dept-column" data-service="<?php echo htmlspecialchars($config['name']); ?>" style="display: <?php echo $isVisible ? 'flex' : 'none'; ?>;">
                    <div class="queue-card <?php echo $config['themeClass']; ?>">
                        <!-- Department Header -->
                        <div class="dept-title">
                            <?php echo htmlspecialchars($config['title']); ?>
                        </div>

                        <!-- Waiting Queue -->
                        <div class="queue-col queue-col-waiting">
                            <div class="queue-col-header">Waiting</div>
                            <div class="ticket-box-container waiting-list">
                                <?php if ($resWaiting && $resWaiting->num_rows > 0): ?>
                                    <?php while ($waitingRow = $resWaiting->fetch_assoc()): ?>
                                        <div class="ticket-box is-waiting">
                                            <?php echo htmlspecialchars($waitingRow['queue_code']); ?>
                                        </div>
                                    <?php endwhile; ?>
                                <?php else: ?>
                                    <div class="no-queue">No Waiting</div>
                                <?php endif; ?>
                            </div>
                        </div>

                        <!-- Now Serving Queue -->
                        <div class="queue-col queue-col-serving">
                            <div class="queue-col-header">Now Serving</div>
                            <div class="ticket-box-container serving-list">
                                <?php if ($resActive && $resActive->num_rows > 0): ?>
                                    <?php while ($activeRow = $resActive->fetch_assoc()): ?>
                                        <div class="ticket-box">
                                            <?php echo htmlspecialchars($activeRow['queue_code']); ?>
                                        </div>
                                    <?php endwhile; ?>
                                <?php else: ?>
                                    <div class="no-queue">No Queue</div>
                                <?php endif; ?>
                            </div>
                        </div>

                        <!-- Average Waiting Time -->
                        <div class="time-stat">
                            <div class="label">Average Waiting Time</div>
                            <div class="value avg-time-val"><?php echo $avgFormatted; ?></div>
                        </div>
                    </div>
                </div>
            <?php
                $stmtActive->close();
                $stmtWaiting->close();
            endforeach;
            ?>
        </div>
    </div>
</body>
</html>