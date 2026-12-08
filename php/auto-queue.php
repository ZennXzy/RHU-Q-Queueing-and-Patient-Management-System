<?php
session_start();
header('Content-Type: application/json; charset=utf-8');

require_once '../php/connection.php';
require_once '../api/check-private.php';

authorizeRoles(['Admin', 'Doctor/Staff']);
date_default_timezone_set('Asia/Manila');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['status' => 'error', 'message' => 'Invalid request method.']);
    exit;
}

$appointment_id = isset($_POST['appointment_id']) ? intval($_POST['appointment_id']) : 0;
$target_status  = isset($_POST['target_status']) ? trim($_POST['target_status']) : 'Queued';
$allowed_statuses = ['Queued', 'Cancelled'];

if (!in_array($target_status, $allowed_statuses, true)) {
    http_response_code(400);
    echo json_encode(['status' => 'error', 'message' => 'Invalid target appointment status.']);
    exit;
}

if ($appointment_id <= 0) {
    http_response_code(400);
    echo json_encode(['status' => 'warning', 'message' => 'Invalid appointment ID.']);
    exit;
}

$blood_pressure   = isset($_POST['blood_pressure']) ? trim($_POST['blood_pressure']) : '';
$respiratory_rate = isset($_POST['respiratory_rate']) ? trim($_POST['respiratory_rate']) : '';
$temperature      = isset($_POST['temperature']) ? trim($_POST['temperature']) : '';
$pulse_rate       = isset($_POST['pulse_rate']) ? trim($_POST['pulse_rate']) : '';
$weight           = isset($_POST['weight']) ? trim($_POST['weight']) : '';
$height           = isset($_POST['height']) ? trim($_POST['height']) : '';
$complaints       = isset($_POST['complaints']) ? trim($_POST['complaints']) : '';

try {
    $conn->begin_transaction();

    // Lock and fetch the appointment row so concurrent requests cannot double-process it
    $apptStmt = $conn->prepare(
        "SELECT appointments_id, patient_id, service, appointment_date, status
         FROM appointments
         WHERE appointments_id = ?
         FOR UPDATE"
    );
    if (!$apptStmt) {
        throw new Exception('Unable to prepare appointment lookup.');
    }
    $apptStmt->bind_param("i", $appointment_id);
    $apptStmt->execute();
    $apptRes = $apptStmt->get_result();

    if ($apptRes->num_rows === 0) {
        $apptStmt->close();
        $conn->rollback();
        http_response_code(404);
        echo json_encode(['status' => 'error', 'message' => 'Appointment not found.']);
        exit;
    }

    $apptRow = $apptRes->fetch_assoc();
    $apptStmt->close();

    if ($apptRow['status'] !== 'Approved') {
        $conn->rollback();
        http_response_code(409);
        echo json_encode([
            'status' => 'warning',
            'message' => 'Appointment is no longer Approved (current status: ' . $apptRow['status'] . ').'
        ]);
        exit;
    }

    $patient_id   = intval($apptRow['patient_id']);
    $service_name = !empty($_POST['service_name']) ? trim($_POST['service_name']) : trim((string)$apptRow['service']);

    if ($patient_id <= 0 || $service_name === '') {
        $conn->rollback();
        http_response_code(400);
        echo json_encode(['status' => 'warning', 'message' => 'Appointment is missing valid patient or service details.']);
        exit;
    }

    // If cancelling an approved appointment, update status directly without queuing
    if ($target_status === 'Cancelled') {
        $cancelStmt = $conn->prepare(
            "UPDATE appointments SET status = 'Cancelled' WHERE appointments_id = ? AND status = 'Approved'"
        );
        if (!$cancelStmt) {
            throw new Exception('Unable to prepare appointment cancellation.');
        }
        $cancelStmt->bind_param("i", $appointment_id);
        if (!$cancelStmt->execute() || $cancelStmt->affected_rows !== 1) {
            $cancelStmt->close();
            throw new Exception('Failed to cancel approved appointment.');
        }
        $cancelStmt->close();
        $conn->commit();

        echo json_encode([
            'status' => 'success',
            'message' => 'Approved appointment marked as Cancelled.',
            'appointment_id' => $appointment_id,
            'appointment_status' => 'Cancelled'
        ]);
        exit;
    }

    // Validate service and resolve service_id
    $serviceCheck = $conn->prepare("SELECT service_id FROM services WHERE service_name = ? LIMIT 1");
    if (!$serviceCheck) {
        throw new Exception('Unable to prepare service lookup.');
    }
    $serviceCheck->bind_param("s", $service_name);
    $serviceCheck->execute();
    $serviceRes = $serviceCheck->get_result();

    if ($serviceRes->num_rows === 0) {
        $serviceCheck->close();
        $conn->rollback();
        http_response_code(400);
        echo json_encode(['status' => 'warning', 'message' => 'Invalid service for appointment: ' . $service_name]);
        exit;
    }

    $service_id = intval($serviceRes->fetch_assoc()['service_id']);
    $serviceCheck->close();

    // Prevent duplicate active queue tickets for the same patient today
    $dupCheck = $conn->prepare(
        "SELECT queue_code, status
         FROM queue_information
         WHERE patient_id = ? AND DATE(created_at) = CURDATE() AND status IN ('Waiting', 'In Progress')
         LIMIT 1"
    );
    if (!$dupCheck) {
        throw new Exception('Unable to prepare duplicate queue check.');
    }
    $dupCheck->bind_param("i", $patient_id);
    $dupCheck->execute();
    $dupRes = $dupCheck->get_result();

    if ($dupRes->num_rows > 0) {
        $dupRow = $dupRes->fetch_assoc();
        $dupCheck->close();

        // Mark appointment as Queued so it stops retrying on future polls
        $markQueued = $conn->prepare(
            "UPDATE appointments SET status = 'Queued' WHERE appointments_id = ? AND status = 'Approved'"
        );
        if ($markQueued) {
            $markQueued->bind_param("i", $appointment_id);
            $markQueued->execute();
            $markQueued->close();
        }
        $conn->commit();

        echo json_encode([
            'status' => 'warning',
            'message' => 'Patient already has an active queue ticket (' . $dupRow['queue_code'] . ') with status: ' . $dupRow['status'] . '.',
            'queue_code' => $dupRow['queue_code'],
            'appointment_id' => $appointment_id,
            'appointment_status' => 'Queued'
        ]);
        exit;
    }
    $dupCheck->close();

    // Determine service prefix A-Z in service_id order
    $services_res = $conn->query("SELECT service_name FROM services ORDER BY service_id ASC");
    $prefix = 'Z';
    $index = 0;

    if ($services_res && $services_res->num_rows > 0) {
        while ($row = $services_res->fetch_assoc()) {
            if (strcasecmp($row['service_name'], $service_name) === 0) {
                if ($index < 26) {
                    $prefix = chr(65 + $index);
                }
                break;
            }
            $index++;
        }
    }

    // Fetch patient name for toast / response
    $p_stmt = $conn->prepare(
        "SELECT CONCAT(firstname, ' ', lastname, ' ', COALESCE(suffix, '')) AS fullname
         FROM patient_records
         WHERE patient_id = ?"
    );
    if (!$p_stmt) {
        throw new Exception('Unable to prepare patient lookup.');
    }
    $p_stmt->bind_param("i", $patient_id);
    $p_stmt->execute();
    $p_res = $p_stmt->get_result();
    $patient_name = ($p_row = $p_res->fetch_assoc()) ? trim($p_row['fullname']) : "Patient #{$patient_id}";
    $p_stmt->close();

    // Get next sequential queue number for this prefix today
    $code_sql = "SELECT MAX(CAST(SUBSTRING(queue_code, 2) AS UNSIGNED)) AS max_num
                 FROM queue_information
                 WHERE queue_code LIKE CONCAT(?, '%')
                   AND DATE(`created_at`) = CURDATE()";

    $stmt_code = $conn->prepare($code_sql);
    if (!$stmt_code) {
        throw new Exception('Unable to prepare queue code sequence.');
    }
    $stmt_code->bind_param("s", $prefix);
    $stmt_code->execute();
    $code_result = $stmt_code->get_result();

    $next_number = 1;
    if ($row = $code_result->fetch_assoc()) {
        if (!is_null($row['max_num'])) {
            $next_number = intval($row['max_num']) + 1;
        }
    }
    $stmt_code->close();

    $queue_code       = sprintf("%s%03d", $prefix, $next_number);
    $initial_status   = 'Waiting';
    $current_datetime = date('F j, Y, g:i A');
    $transaction_date = date('Y-m-d H:i:s');

    $insert_sql = "INSERT INTO queue_information
                   (queue_code, patient_id, service_id, service_snapshot, blood_pressure, respiratory_rate, temperature, pulse_rate, weight, height, chief_complaint, status, `created_at`)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

    $stmt_insert = $conn->prepare($insert_sql);
    if (!$stmt_insert) {
        throw new Exception('Unable to prepare queue insert.');
    }
    $stmt_insert->bind_param(
        "siissididdsss",
        $queue_code, $patient_id, $service_id, $service_name,
        $blood_pressure, $respiratory_rate, $temperature, $pulse_rate, $weight, $height, $complaints, $initial_status, $transaction_date
    );

    if (!$stmt_insert->execute()) {
        throw new Exception($stmt_insert->error);
    }
    $stmt_insert->close();

    // Update appointment status from Approved to Queued
    $updateAppt = $conn->prepare(
        "UPDATE appointments SET status = 'Queued' WHERE appointments_id = ? AND status = 'Approved'"
    );
    if (!$updateAppt) {
        throw new Exception('Unable to prepare appointment status update.');
    }
    $updateAppt->bind_param("i", $appointment_id);
    if (!$updateAppt->execute() || $updateAppt->affected_rows !== 1) {
        $updateAppt->close();
        throw new Exception('Failed to update appointment status to Queued.');
    }
    $updateAppt->close();

    $conn->commit();

    echo json_encode([
        'status' => 'success',
        'message' => 'Patient auto-queued successfully.',
        'queue_code' => $queue_code,
        'patient_name' => $patient_name,
        'service_name' => $service_name,
        'datetime' => $current_datetime,
        'appointment_id' => $appointment_id,
        'appointment_status' => 'Queued'
    ]);
} catch (Throwable $e) {
    if ($conn && $conn->errno) {
        $conn->rollback();
    } elseif ($conn) {
        @$conn->rollback();
    }
    if (http_response_code() === 200) {
        http_response_code(500);
    }
    echo json_encode([
        'status' => 'error',
        'message' => 'Database error: ' . $e->getMessage()
    ]);
} finally {
    if ($conn) {
        $conn->close();
    }
}
?>