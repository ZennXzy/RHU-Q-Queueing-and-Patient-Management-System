<?php
session_start();
header('Content-Type: application/json; charset=utf-8');

require_once '../api/check-private.php';
require_once '../php/connection.php';

authorizeRoles(['Admin']);

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'status' => 'error',
        'message' => 'Method not allowed. Use POST.'
    ]);
    exit;
}

$rawInput = file_get_contents('php://input');
$payload = json_decode($rawInput, true);

if (!is_array($payload) || !isset($payload['slots']) || !is_array($payload['slots'])) {
    http_response_code(400);
    echo json_encode([
        'status' => 'error',
        'message' => 'Invalid schedule payload.'
    ]);
    exit;
}

$allowedDays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
$allowedPeriods = ['AM', 'PM'];
$maxServicesPerSlot = 3;

// Load valid services from catalog so IDs are verified (and name fallback works if ID is empty)
$catalogById = [];
$catalogByName = [];

$catStmt = $conn->prepare("SELECT service_id, service_name FROM services");
if (!$catStmt) {
    http_response_code(500);
    echo json_encode([
        'status' => 'error',
        'message' => 'Failed to load services catalog.'
    ]);
    exit;
}

$catStmt->execute();
$catRes = $catStmt->get_result();
while ($row = $catRes->fetch_assoc()) {
    $sid = (int)$row['service_id'];
    $sname = trim((string)$row['service_name']);
    $catalogById[$sid] = $sname;
    $lowerName = mb_strtolower($sname, 'UTF-8');
    if ($lowerName !== '' && !isset($catalogByName[$lowerName])) {
        $catalogByName[$lowerName] = $sid;
    }
}
$catStmt->close();

// Normalize and validate slots
$rowsToInsert = [];

foreach ($payload['slots'] as $slot) {
    if (!is_array($slot)) {
        continue;
    }

    $day = trim((string)($slot['day'] ?? ''));
    $period = strtoupper(trim((string)($slot['period'] ?? '')));
    $services = $slot['services'] ?? [];

    if (!in_array($day, $allowedDays, true) || !in_array($period, $allowedPeriods, true)) {
        http_response_code(400);
        echo json_encode([
            'status' => 'error',
            'message' => "Invalid day or period in schedule slot."
        ]);
        $conn->close();
        exit;
    }

    if (!is_array($services)) {
        $services = [];
    }

    if (count($services) > $maxServicesPerSlot) {
        http_response_code(400);
        echo json_encode([
            'status' => 'error',
            'message' => "Maximum of {$maxServicesPerSlot} services allowed for {$day} {$period}."
        ]);
        $conn->close();
        exit;
    }

    $seenServiceIdsInSlot = [];
    $order = 1;

    foreach ($services as $srv) {
        if (!is_array($srv)) {
            continue;
        }

        $rawId = $srv['service_id'] ?? $srv['id'] ?? null;
        $rawName = trim((string)($srv['service_name'] ?? $srv['name'] ?? ''));

        $resolvedId = null;
        if ($rawId !== null && $rawId !== '' && is_numeric($rawId)) {
            $candidateId = (int)$rawId;
            if (isset($catalogById[$candidateId])) {
                $resolvedId = $candidateId;
            }
        }

        if ($resolvedId === null && $rawName !== '') {
            $lookupKey = mb_strtolower($rawName, 'UTF-8');
            if (isset($catalogByName[$lookupKey])) {
                $resolvedId = $catalogByName[$lookupKey];
            }
        }

        if ($resolvedId === null) {
            http_response_code(400);
            echo json_encode([
                'status' => 'error',
                'message' => "Unknown service in {$day} {$period}: " . ($rawName !== '' ? $rawName : 'ID ' . (string)$rawId)
            ]);
            $conn->close();
            exit;
        }

        if (isset($seenServiceIdsInSlot[$resolvedId])) {
            continue;
        }
        $seenServiceIdsInSlot[$resolvedId] = true;

        $rowsToInsert[] = [
            'day_of_week' => $day,
            'period' => $period,
            'service_id' => $resolvedId,
            'slot_order' => $order++
        ];
    }
}

try {
    $conn->begin_transaction();

    if (!$conn->query("DELETE FROM service_schedule")) {
        throw new Exception('Failed to clear existing schedule rows.');
    }

    if (count($rowsToInsert) > 0) {
        $insertStmt = $conn->prepare("
            INSERT INTO service_schedule (day_of_week, period, service_id, slot_order)
            VALUES (?, ?, ?, ?)
        ");
        if (!$insertStmt) {
            throw new Exception('Failed to prepare schedule insert statement.');
        }

        foreach ($rowsToInsert as $entry) {
            $insertStmt->bind_param(
                'ssii',
                $entry['day_of_week'],
                $entry['period'],
                $entry['service_id'],
                $entry['slot_order']
            );
            if (!$insertStmt->execute()) {
                throw new Exception('Failed to insert schedule slot entry.');
            }
        }

        $insertStmt->close();
    }

    $conn->commit();

    $logMessage = "Modified the schedule.";
    $userId = $_SESSION['logged_id'] ?? null;
    $userType = $_SESSION['logged_role'] ?? 'Staff';

    $logstmt = $conn->prepare("INSERT INTO logs (user_id, user_type, log_message) VALUES (?, ?, ?)");
    if ($logstmt) {
        $logstmt->bind_param("iss", $userId, $userType, $logMessage);
        $logstmt->execute();
        $logstmt->close();
    }

    echo json_encode([
        'status' => 'success',
        'message' => 'Weekly schedule saved successfully.',
        'saved_count' => count($rowsToInsert)
    ]);
} catch (Throwable $e) {
    $conn->rollback();
    error_log('save_weekly_schedule.php error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'status' => 'error',
        'message' => 'Unable to save weekly schedule.'
    ]);
} finally {
    if ($conn) {
        $conn->close();
    }
}
?>