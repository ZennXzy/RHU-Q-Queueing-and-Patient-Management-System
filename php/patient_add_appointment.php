<?php
session_start();
header('Content-Type: application/json');

// 1. Include system connection and authorization guards
require_once '../php/connection.php';
require_once '../api/check-private.php';
date_default_timezone_set('Asia/Manila');

// Authorize patient role
authorizeRoles(['Patient']);

// 2. Ensure request method is POST
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode([
        'status' => 'error',
        'message' => 'Invalid request method.'
    ]);
    exit();
}

// 3. Extract and sanitize inputs
$patient_id       = (int)($_SESSION['patient_id'] ?? 0);
$username         = trim((string)($_SESSION['logged_account'] ?? $_SESSION['username'] ?? 'Patient'));
$service          = isset($_POST['service']) ? trim((string)$_POST['service']) : (isset($_POST['service_name']) ? trim((string)$_POST['service_name']) : '');
$appointment_date = isset($_POST['appointment_date']) ? trim((string)$_POST['appointment_date']) : '';
$remarks          = isset($_POST['remarks']) ? trim((string)$_POST['remarks']) : (isset($_POST['reason']) ? trim((string)$_POST['reason']) : '');

// 4. Validate required fields
if ($patient_id <= 0) {
    echo json_encode([
        'status' => 'error',
        'message' => 'Unauthorized or invalid session patient account.'
    ]);
    exit();
}

if ($service === '') {
    echo json_encode([
        'status' => 'error',
        'message' => 'Please select a valid health service.'
    ]);
    exit();
}

if ($appointment_date === '') {
    echo json_encode([
        'status' => 'error',
        'message' => 'Please select a preferred appointment date.'
    ]);
    exit();
}

$dateParts = explode('-', $appointment_date);
if (
    !preg_match('/^\d{4}-\d{2}-\d{2}$/', $appointment_date) ||
    count($dateParts) !== 3 ||
    !checkdate((int)$dateParts[1], (int)$dateParts[2], (int)$dateParts[0])
) {
    echo json_encode([
        'status' => 'error',
        'message' => 'Please provide a valid appointment date.'
    ]);
    exit();
}

// Ensure the appointment date is not in the past
if (strtotime($appointment_date) < strtotime(date('Y-m-d'))) {
    echo json_encode([
        'status' => 'error',
        'message' => 'Appointment date cannot be in the past.'
    ]);
    exit();
}

// Validate that the chosen service is scheduled for the selected day of week
$dayOfWeek = date('l', strtotime($appointment_date));
$allowedStmt = $conn->prepare("
    SELECT 1
    FROM service_schedule ss
    INNER JOIN services s ON s.service_id = ss.service_id
    WHERE LOWER(TRIM(ss.day_of_week)) = LOWER(TRIM(?))
      AND LOWER(TRIM(s.service_name)) = LOWER(TRIM(?))
    LIMIT 1
");

if (!$allowedStmt) {
    echo json_encode([
        'status' => 'error',
        'message' => 'Failed to validate service schedule.'
    ]);
    exit();
}

$allowedStmt->bind_param("ss", $dayOfWeek, $service);
$allowedStmt->execute();
$allowedRes = $allowedStmt->get_result();
$isScheduledForDay = ($allowedRes && $allowedRes->num_rows > 0);

if (!$isScheduledForDay) {
    echo json_encode([
        'status' => 'error',
        'message' => "{$service} is not scheduled on {$dayOfWeek}. Please choose a scheduled date for this service."
    ]);
    exit();
}
$allowedStmt->bind_param("ss", $dayOfWeek, $service);
$allowedStmt->execute();
$allowedRes = $allowedStmt->get_result();
$isScheduledForDay = ($allowedRes && $allowedRes->num_rows > 0);
$allowedStmt->close();

if (!$isScheduledForDay) {
    echo json_encode([
        'status' => 'error',
        'message' => "{$service} is not scheduled on {$dayOfWeek}. Please choose a scheduled date for this service."
    ]);
    exit();
}

try {
    $transaction_date = date('Y-m-d H:i:s');
    $sql = "INSERT INTO appointments (patient_id, service, remarks, appointment_date, status, created_at)
            VALUES (?, ?, ?, ?, 'Pending', ?)";

    $stmt = $conn->prepare($sql);

    if (!$stmt) {
        throw new Exception("Failed to prepare statement: " . $conn->error);
    }

    $stmt->bind_param("issss", $patient_id, $service, $remarks, $appointment_date, $transaction_date);

    if ($stmt->execute()) {
        $new_appointment_id = $stmt->insert_id;

        $logMessage = "Requested an Appointment. (" . $username . ")";
        $userId = null;
        $userType = 'Patient';

        $logstmt = $conn->prepare("INSERT INTO logs (user_id, user_type, log_message) VALUES (?, ?, ?)");
        if ($logstmt) {
            $logstmt->bind_param("iss", $userId, $userType, $logMessage);
            $logstmt->execute();
            $logstmt->close();
        }

        echo json_encode([
            'status' => 'success',
            'message' => 'Appointment request submitted successfully!',
            'appointment_id' => $new_appointment_id
        ]);
    } else {
        throw new Exception("Execution error: " . $stmt->error);
    }

    $stmt->close();
} catch (Exception $e) {
    echo json_encode([
        'status' => 'error',
        'message' => 'Database error: ' . $e->getMessage()
    ]);
}

$conn->close();
?>