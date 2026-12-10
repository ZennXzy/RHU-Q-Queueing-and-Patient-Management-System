<?php
session_start();
header('Content-Type: application/json; charset=utf-8');

require_once '../api/check-private.php';
require_once '../php/connection.php';

authorizeRoles(['Admin','Patient']);

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    echo json_encode([
        'status' => 'error',
        'message' => 'Method not allowed. Use GET.'
    ]);
    exit;
}

$days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
$periods = ['AM', 'PM'];

$slotMap = [];
foreach ($periods as $period) {
    foreach ($days as $day) {
        $slotMap["{$day}|{$period}"] = [
            'day' => $day,
            'period' => $period,
            'services' => []
        ];
    }
}

try {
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

    $stmt = $conn->prepare($sql);
    if (!$stmt) {
        throw new Exception('Failed to prepare schedule query.');
    }

    $stmt->execute();
    $res = $stmt->get_result();

    while ($row = $res->fetch_assoc()) {
        $key = $row['day_of_week'] . '|' . $row['period'];
        if (!isset($slotMap[$key])) {
            continue;
        }
        if (count($slotMap[$key]['services']) >= 3) {
            continue;
        }

        $slotMap[$key]['services'][] = [
            'service_id' => (int)$row['service_id'],
            'service_name' => (string)$row['service_name'],
            'status' => (string)($row['status'] ?? '')
        ];
    }

    $stmt->close();

    echo json_encode([
        'status' => 'success',
        'slots' => array_values($slotMap)
    ]);
} catch (Throwable $e) {
    error_log('get_weekly_schedule.php error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'status' => 'error',
        'message' => 'Unable to load weekly schedule.'
    ]);
} finally {
    if ($conn) {
        $conn->close();
    }
}
?>