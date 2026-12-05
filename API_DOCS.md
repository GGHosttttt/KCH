# KCH Tele-Health Platform: Unified API Documentation

This document provides a comprehensive specification of backend API endpoints across the **KCH Tele-Health System**, cross-referencing client implementations in the **Kiosk Portal** and **Dashboard Portal** against the **FastAPI Backend** (`kch-api-service`).

---

## 1. System Architecture & Base Routing

### 1.1 Project Overview
* **Kiosk Portal (`Frontend`)**: Desktop & touch kiosk client (React/Vite/Electron) facilitating patient checkups, biometric measurement workflows, guest provisioning, and QR mobile pairing.
* **Dashboard Portal (`KCH Portal`)**: Administrative and clinical web portal (React/Vite) used by healthcare staff and doctors to monitor kiosk telemetry, inspect patient records, and submit clinical diagnoses.
* **FastAPI Backend (`Backend/KCH-APIs`)**: High-performance asynchronous API engine powering authentication, clinical rule assessments (hypertension, diabetes, BMI, CVD risk), kiosk telemetry, and relational persistence.

### 1.2 Routing & Reverse Proxy Conventions
The production reverse proxy (Nginx) and container ingress map services under specific base prefixes:
* **FastAPI Backend Base**: `/kch-api` (e.g., `http://<host>/kch-api/api/v1/...`)
  * When communicating directly to FastAPI on port `8000`, the routes begin with `/api/v1/...`.
  * The frontend clients utilize `buildUrl()` helpers or Vite environment variable `VITE_API_BASE_URL` which prepend `/kch-api`.
* **Station Hardware Daemon Base**: `http://localhost:3000` or `http://localhost:8000` (Local serial/sensor daemon running on the kiosk PC).
* **Payment Gateway Service**: `/kch-payment/api/payway/...`
* **Khmer Voice TTS Service**: `/kch-ai/api/v1/tts/...`

### 1.3 Standard Response Format
Unless otherwise noted, all FastAPI endpoints return a standardized JSON envelope:
```typescript
interface AppResponse<T> {
  code: number;       // HTTP status code mirroring the header (e.g., 200, 400, 404, 500)
  msg: string;        // Status or error message (e.g., "success", "invalid_user_password")
  data: T | null;     // Payload object or null on failure
}
```

### 1.4 Authentication & Permissions
Authentication uses JSON Web Tokens (JWT) passed in the HTTP `Authorization` header:
```http
Authorization: Bearer <jwt_access_token>
```
* **Guest Token**: 45-minute validity scoped to `kiosk:checkup`.
* **Registered Patient Token**: User session token.
* **Doctor / Admin Token**: Granted granular RBAC permissions:
  * `Role.ADMIN`: `kiosk:create`, `kiosk:read`, `kiosk:update`, `kiosk:delete`, `user:manage`, `assessment:submit`, `assessment:read`, `assessment:admin_read`, `patient_record:read`, `record_result:update`.
  * `Role.DOCTOR`: `user:manage`, `assessment:doctor_read`, `record_result:update`.
  * `Role.USER`: `assessment:submit`, `assessment:read`, `assessment:read_own`.

---

## 2. Shared Endpoints (Called by Both Frontends)

These endpoints are consumed by both the **Kiosk Portal** (patient login/logout) and the **Dashboard Portal** (doctor/admin login/logout).

```mermaid
flowchart LR
    subgraph Clients
        Kiosk["Kiosk Portal"]
        Dash["Dashboard Portal"]
    end
    subgraph AuthRouter["FastAPI: auth_router.py"]
        Login["POST /api/v1/auth/login"]
        Logout["DELETE /api/v1/auth/logout"]
    end
    Kiosk --> Login
    Kiosk --> Logout
    Dash --> Login
    Dash --> Logout
```

### 2.1 Authenticate User (Login)
* **Method**: `POST`
* **Path**: `/api/v1/auth/login` (Full proxy URL: `/kch-api/api/v1/auth/login`)
* **Consuming Components**:
  * Kiosk Portal: [PatientLoginPage.tsx](file:///E:/E%20Gen/Frontend/src/app/components/patient-portal/PatientLoginPage.tsx#L58-L67)
  * Dashboard Portal: [LoginPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/auth/LoginPage.tsx#L146-L150) via [apiService.auth.login](file:///E:/E%20Gen/KCH%20Portal/src/services/apiService.js#L151-L177)
* **Auth**: None required (Public)
* **Headers**:
  * `Content-Type: application/x-www-form-urlencoded` or `multipart/form-data` (also supports fallback JSON via client probing)
* **Request Parameters**:
  * Form Body (`AuthData`):
    | Parameter | Type | Required | Description |
    | :--- | :--- | :--- | :--- |
    | `phone_number` | `string` | **Yes** | User/Staff registered phone number (e.g. `"0123456777"`) |
    | `password` | `string` | **Yes** | Plaintext password |
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "success",
    "data": {
      "user": {
        "id": "e4b1a134-8b83-4a1b-bf78-1b2c3d4e5f60",
        "name": "Narith Chea",
        "email": "narith@kch.gov.kh",
        "phone": "0123456777",
        "gender": "male",
        "dob": "2000-01-01",
        "role": "admin"
      },
      "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    }
  }
  ```
* **Error Status Codes**:
  * `400 Bad Request`: `user_not_found`
  * `400 Bad Request`: `account_is_guest_please_register`
  * `400 Bad Request`: `invalid_user_password`
  * `500 Internal Server Error`: Database connection or unexpected runtime exception

---

### 2.2 Logout & Token Revocation
* **Method**: `DELETE`
* **Path**: `/api/v1/auth/logout` (Full proxy URL: `/kch-api/api/v1/auth/logout`)
* **Consuming Components**:
  * Kiosk Portal: [LogoutModal.tsx](file:///E:/E%20Gen/Frontend/src/app/components/patient-portal/LogoutModal.tsx#L20-L24)
  * Dashboard Portal: [apiService.auth.logout](file:///E:/E%20Gen/KCH%20Portal/src/services/apiService.js#L190-L198)
* **Auth**: `Authorization: Bearer <token>`
* **Request Body**: None
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "Logged out successfully",
    "data": null
  }
  ```
* **Error Status Codes**:
  * `401 Unauthorized`: Missing or malformed Bearer token
  * `500 Internal Server Error`: Failure committing token to `TokenBlacklist`

---

## 3. Kiosk Portal Endpoints

These endpoints are exclusively invoked during kiosk hardware operations, anonymous guest intake, mobile QR handshakes, and on-site clinical screenings.

```mermaid
sequenceDiagram
    autonumber
    actor Patient as Walk-in Patient
    participant Kiosk as Kiosk UI
    participant Backend as FastAPI Backend
    participant Mobile as Patient Phone

    Patient->>Kiosk: Tap "Guest Checkup"
    Kiosk->>Backend: POST /api/v1/auth/guest
    Backend-->>Kiosk: 200 OK (Guest JWT + User Record)
    
    Patient->>Kiosk: Or Tap "Mobile Pairing"
    Kiosk->>Backend: POST /api/v1/kiosk/session/init
    Backend-->>Kiosk: 200 OK (session_id: sess_123)
    Kiosk->>Backend: WS Connect /ws/kiosk/sess_123
    
    Patient->>Mobile: Scan Kiosk QR Code
    Mobile->>Backend: POST /api/v1/kiosk/session/claim
    Backend-->>Kiosk: WS Broadcast: {event: AUTHENTICATED, token}
    
    Patient->>Kiosk: Complete Vitals & Questionnaire
    Kiosk->>Backend: POST /api/v1/assessment/submit?lang=km
    Backend-->>Kiosk: 200 OK (ScreeningResult + Clinical Notes)
```

### 3.1 Provision Walk-in Guest User
* **Method**: `POST`
* **Path**: `/api/v1/auth/guest` (Full proxy URL: `/kch-api/api/v1/auth/guest`)
* **Consuming Component**: [PersonalQuestionsScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/PersonalQuestionsScreen.tsx#L128-L138)
* **Auth**: None required (Public)
* **Headers**: `Content-Type: application/json`
* **Request Body (`GuestProvisionRequest`)**:
  ```typescript
  interface GuestProvisionRequest {
    fullname?: string;        // Default: "Walk-in Guest"
    phone_number?: string;    // Optional phone number for deduplication
    gender?: "male" | "female"; // Default: "male"
    date_of_birth?: string;   // Format: "YYYY-MM-DD"
  }
  ```
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "success",
    "data": {
      "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "user": {
        "id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
        "fullname": "Sokha Mean",
        "phone_number": "098765432",
        "gender": "male",
        "is_guest": true
      }
    }
  }
  ```
* **Error Status Codes**:
  * `500 Internal Server Error`: Database rollback or default role configuration failure

---

### 3.2 Public User Self-Registration
* **Method**: `POST`
* **Path**: `/api/v1/auth/register` (Full proxy URL: `/kch-api/api/v1/auth/register`)
* **Consuming Component**: [RegisterProfilePage.tsx](file:///E:/E%20Gen/Frontend/src/app/components/patient-portal/RegisterProfilePage.tsx#L68-L81)
* **Auth**: None required (Public)
* **Headers**: `Content-Type: multipart/form-data` or `application/x-www-form-urlencoded`
* **Request Parameters (`PublicRegisterData`)**:
  | Parameter | Type | Required | Description |
  | :--- | :--- | :--- | :--- |
  | `fullname` | `string` | **Yes** | Full legal name |
  | `phone_number` | `string` | **Yes** | Unique primary mobile number |
  | `password` | `string` | **Yes** | Account password (hashed on backend using bcrypt) |
  | `gender` | `string` | **Yes** | `"male"` or `"female"` |
  | `date_of_birth` | `date` | No | Date of birth (`YYYY-MM-DD`) |
  | `email` | `string` | No | Optional email address |
* **Behavior**: If the phone number matches an existing guest account, it seamlessly upgrades `is_guest = false`, hashes the new password, and links prior checkup records.
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "User registered successfully",
    "data": null
  }
  ```
* **Error Status Codes**:
  * `409 Conflict`: `phone_already_registered` (account exists and is not a guest)
  * `500 Internal Server Error`: Default role `"user"` not found in database

---

### 3.3 Initialize Kiosk Pairing Session
* **Method**: `POST`
* **Path**: `/api/v1/kiosk/session/init` (Full proxy URL: `/kch-api/api/v1/kiosk/session/init`)
* **Consuming Component**: [AuthScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/AuthScreen.tsx#L77-L99)
* **Auth**: None required
* **Headers**: `Content-Type: application/json`
* **Request Body (`InitSessionRequest`)**:
  ```json
  {
    "kiosk_id": "c0a80101-0000-0000-0000-000000000001"
  }
  ```
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "success",
    "data": {
      "session_id": "sess_89a1f4b23c10",
      "expires_in_seconds": 300
    }
  }
  ```
* **Error Status Codes**:
  * `422 Unprocessable Entity`: Invalid UUID format for `kiosk_id`
  * `500 Internal Server Error`: Failed to commit session record

---

### 3.4 Claim Kiosk Session (Mobile Pairing)
* **Method**: `POST`
* **Path**: `/api/v1/kiosk/session/claim` (Full proxy URL: `/kch-api/api/v1/kiosk/session/claim`)
* **Consuming Component**: [MobilePairingPage.tsx](file:///E:/E%20Gen/Frontend/src/app/components/MobilePairingPage.tsx#L77-L89)
* **Auth**: `Authorization: Bearer <mobile_user_token>`
* **Headers**: `Content-Type: application/json`
* **Request Body (`ClaimSessionRequest`)**:
  ```json
  {
    "session_id": "sess_89a1f4b23c10"
  }
  ```
* **Behavior**: Validates session freshness, binds `user_id = current_user.id`, generates a scoped `kiosk_checkup` JWT, and broadcasts the authenticated user profile to the open WebSocket channel on the physical kiosk.
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "Session claimed successfully",
    "data": null
  }
  ```
* **Error Status Codes**:
  * `400 Bad Request`: `session_already_claimed_or_completed`
  * `400 Bad Request`: `session_expired`
  * `404 Not Found`: `session_not_found`
  * `401 Unauthorized`: Missing or invalid mobile patient Bearer token

---

### 3.5 Kiosk Real-Time WebSocket Channel
* **Protocol**: `WebSocket (WS/WSS)`
* **Path**: `/ws/kiosk/{session_id}` (Full proxy URL: `/kch-api/ws/kiosk/{session_id}`)
* **Consuming Component**: [AuthScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/AuthScreen.tsx#L111-L140)
* **Path Parameters**:
  * `session_id`: `string` (e.g. `"sess_89a1f4b23c10"`)
* **Message Traffic**:
  * **Client -> Server**: Keep-alive ping text frames.
  * **Server -> Client (Broadcast on Claim)**:
    ```json
    {
      "event": "AUTHENTICATED",
      "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "user": {
        "id": "e4b1a134-8b83-4a1b-bf78-1b2c3d4e5f60",
        "name": "Narith Chea",
        "phone": "0123456777",
        "gender": "male",
        "dob": "2000-01-01"
      },
      "status": "READY_FOR_CHECKUP"
    }
    ```

---

### 3.6 Submit Screening Vitals & Questionnaire
* **Method**: `POST`
* **Path**: `/api/v1/assessment/submit` (Full proxy URL: `/kch-api/api/v1/assessment/submit?lang=km`)
* **Consuming Components**:
  * [PaymentCheckoutPage.tsx](file:///E:/E%20Gen/Frontend/src/app/components/PaymentCheckoutPage.tsx#L142-L158)
  * Payload generator: [useCheckupStore.ts](file:///E:/E%20Gen/Frontend/src/stores/useCheckupStore.ts#L103-L156)
* **Auth**: `Authorization: Bearer <token>` (Required permission: `assessment:submit`)
* **Headers**: `Content-Type: application/json`
* **Query Parameters**:
  * `lang`: `"en"` | `"km"` (Default: `"en"`. Kiosk passes `lang=km` for Khmer localized rule text)
* **Request Body (`ScreeningSubmission`)**:
  ```typescript
  interface ScreeningSubmission {
    kiosk_id: string;               // Kiosk UUID or Hardware Code (e.g. "KCH-001")
    session_id?: string | null;     // Optional pairing session string
    vitals: {
      height_cm?: number;           // ge: 40, le: 260
      weight_kg?: number;           // ge: 2, le: 400
      systolic_mmhg?: number;       // ge: 50, le: 260
      diastolic_mmhg?: number;      // ge: 30, le: 180 (diastolic < systolic validated)
      pulse_bpm?: number;           // ge: 30, le: 250
      heart_rate_bpm?: number;      // ge: 30, le: 250
      spo2_percent?: number;        // ge: 50, le: 100
      fpg_mgdl?: number | null;     // Fasting Plasma Glucose (ge: 20, le: 700)
      rpg_mgdl?: number | null;     // Random Plasma Glucose (ge: 20, le: 700)
      is_fasting?: boolean;
    };
    questionnaire: {
      age?: number;                 // ge: 1, le: 125
      gender?: "male" | "female";
      waist_circumference_cm?: number | null;
      is_pregnant?: boolean;
      smoking_status?: "never" | "former" | "current";
      alcohol_use?: boolean;
      activity_level?: "sedentary" | "moderate" | "active";
      family_history_hypertension?: boolean;
      family_history_diabetes_or_kidney?: boolean;
      family_history_premature_cvd?: boolean;
      known_hypertension?: boolean;
      known_diabetes?: boolean;
      on_antihypertensive_meds?: boolean;
      on_antidiabetic_meds?: boolean;
      symptoms_polyuria?: boolean;
      symptoms_polydipsia?: boolean;
      symptoms_unexplained_weight_loss?: boolean;
    };
  }
  ```
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "success",
    "data": {
      "record_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
      "patient_record_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
      "bp_category": "Stage 1 Hypertension",
      "glucose_category": "Normal",
      "bmi": 24.22,
      "bmi_category": "Normal weight",
      "cvd_risk_band": "Low (<10%)",
      "referral_urgency": "none",
      "referral_reasons": [],
      "health_recommendation": "រក្សារបៀបរស់នៅដែលមានសុខភាពល្អ និងបរិភោគអាហារមានតុល្យភាព...",
      "workout_recommendation": "ហាត់ប្រាណកម្រិតមធ្យមយ៉ាងតិច ១៥០ នាទីក្នុងមួយសប្តាហ៍...",
      "diagnosis_confirmed": false,
      "notes": [
        "ការតាមដានសម្ពាធឈាម (BP): ពិនិត្យឡើងវិញក្នុងរយៈពេល ៣ ទៅ ៦ ខែ"
      ]
    }
  }
  ```
* **Error Status Codes**:
  * `400 Bad Request`: Validation failure (e.g., `diastolic_mmhg >= systolic_mmhg`)
  * `403 Forbidden`: User role lacks permission `assessment:submit`
  * `404 Not Found`: `kiosk_not_found`
  * `500 Internal Server Error`: `Age must have` (if missing from both questionnaire and user profile)

---

### 3.7 Get Own Screening History (Patient Portal)
* **Method**: `GET`
* **Path**: `/api/v1/assessment/me` (Full proxy URL: `/kch-api/api/v1/assessment/me?page=1&page_size=10`)
* **Consuming Component**: [PatientProfilePage.tsx](file:///E:/E%20Gen/Frontend/src/app/components/patient-portal/PatientProfilePage.tsx#L153-L166)
* **Auth**: `Authorization: Bearer <token>` (Required permission: `assessment:read_own`)
* **Query Parameters**:
  | Parameter | Type | Default | Description |
  | :--- | :--- | :--- | :--- |
  | `page` | `integer` | `1` | Page number (min: 1) |
  | `page_size` | `integer` | `10` | Page size (min: 1, max: 100) |
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "success",
    "data": {
      "items": [
        {
          "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
          "user_id": "e4b1a134-8b83-4a1b-bf78-1b2c3d4e5f60",
          "kiosk_id": "c0a80101-0000-0000-0000-000000000001",
          "session_id": null,
          "status": "completed",
          "patient_name": "Narith Chea",
          "age": 25,
          "gender": "male",
          "created_at": "2026-11-19T20:45:00",
          "updated_at": "2026-11-19T20:45:00",
          "vitals": {
            "height_cm": 172.5,
            "weight_kg": 68.0,
            "systolic_mmhg": 120,
            "diastolic_mmhg": 80,
            "pulse_bpm": 74,
            "heart_rate_bpm": 74,
            "spo2_percent": 99.0,
            "fpg_mgdl": 92.0,
            "rpg_mgdl": null
          },
          "questionnaire": {
            "fullname": "Narith Chea",
            "family_history_hypertension": false,
            "family_history_diabetes_or_kidney": false,
            "family_history_premature_cvd": false,
            "smoking_status": "never",
            "alcohol_use": false,
            "activity_level": "moderate",
            "known_hypertension": false,
            "known_diabetes": false,
            "on_antihypertensive_meds": false,
            "on_antidiabetic_meds": false,
            "symptoms_polyuria": false,
            "symptoms_polydipsia": false,
            "symptoms_unexplained_weight_loss": false,
            "is_pregnant": false,
            "waist_circumference_cm": 82.0
          },
          "result": {
            "bp_category": "Normal",
            "glucose_category": "Normal",
            "bmi": 22.85,
            "cvd_risk_band": "Low (<10%)",
            "referral_urgency": "none",
            "referral_reasons": [],
            "diagnosis_confirmed": false,
            "health_recommendation": "...",
            "workout_recommendation": "...",
            "notes": [],
            "doctor_note": null,
            "prescription": null
          }
        }
      ],
      "total": 1,
      "page": 1,
      "page_size": 10
    }
  }
  ```

---

### 3.8 Kiosk Companion & Peripheral Services (Non-FastAPI)
The Kiosk Portal interfaces with adjacent hardware daemons and microservices:
1. **Local Station Daemon (`http://localhost:3000` via [stationApi.js](file:///E:/E%20Gen/Frontend/services/stationApi.js#L5-L72))**:
   * `GET /api/station`: Status telemetry (sensors online, battery level, current weight/height).
   * `GET /api/station/events`: SSE event stream for interactive measurements.
   * `POST /api/station/command`: Direct device actuation (`{ cmd: "TARE" | "CALIBRATE", arg?: any }`).
   * `POST /api/station/reset`: Reset scale and sensor state machines.
   * `POST /api/bp/start` & `POST /api/bp/stop`: Blood pressure cuff inflation controls.
   * `POST /api/height/start?wait=1&seconds=5`: Ultrasonic distance measurement.
   * `POST /api/hx/start?wait=1`: HX711 load cell weight measurement.
   * `POST /api/vitals/start?wait=1&seconds=10` & `POST /api/vitals/stop`: MAX30102 pulse oximeter measurement.
2. **ABA PayWay Gateway (`/kch-payment/api/payway/...`)**:
   * `POST /kch-payment/api/payway/purchase`: Generates transaction hash and ABA checkout QR.
   * `GET /kch-payment/api/payway/check-transaction/{tranId}`: Polls payment confirmation status.
3. **Khmer AI TTS Service (`/kch-ai/api/v1/tts/...`)**:
   * `POST /kch-ai/api/v1/tts/checkup-narration`: Generates Base64 Khmer audio guidance from clinical scores.

---

## 4. Dashboard Portal Endpoints

These endpoints are used exclusively by healthcare administrators and doctors within **KCH Portal** to inspect triage results, manage kiosk stations, and write clinical notes.

```mermaid
flowchart TD
    Admin["Dashboard User (Admin / Doctor)"]
    
    subgraph Kiosks["Kiosk Management (/api/v1/kiosks)"]
        KList["GET /api/v1/kiosks"]
        KCreate["POST /api/v1/kiosks"]
        KUpdate["PATCH /api/v1/kiosks/{id}"]
        KDelete["DELETE /api/v1/kiosks/{id}"]
    end
    
    subgraph Clinical["Clinical Records & Triage"]
        AdminRecords["GET /api/v1/assessment/admin/records"]
        PatientRecord["GET /api/v1/patient-records/{id}"]
        UpdateResult["PATCH /api/v1/record-results/{id}"]
    end
    
    Admin --> KList
    Admin --> KCreate
    Admin --> KUpdate
    Admin --> KDelete
    Admin --> AdminRecords
    Admin --> PatientRecord
    Admin --> UpdateResult
```

### 4.1 Get Current Authenticated Profile
* **Method**: `GET`
* **Path**: `/api/v1/auth/me` (Full proxy URL: `/kch-api/api/v1/auth/me`)
* **Consuming Component**: [TopBar.tsx](file:///E:/E%20Gen/KCH%20Portal/src/components/common/TopBar.tsx#L24-L35)
* **Auth**: `Authorization: Bearer <token>`
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "Get profile successfully",
    "data": {
      "id": "e4b1a134-8b83-4a1b-bf78-1b2c3d4e5f60",
      "fullname": "Dr. Narith Chea",
      "phone_number": "0123456777",
      "gender": "male",
      "date_of_birth": "1992-04-15",
      "created_at": "2026-08-10 14:30:00",
      "role": {
        "id": "b3e0c000-0000-0000-0000-000000000002",
        "name": "doctor"
      }
    }
  }
  ```

---

### 4.2 List All Kiosks
* **Method**: `GET`
* **Path**: `/api/v1/kiosks` (Full proxy URL: `/kch-api/api/v1/kiosks`)
* **Consuming Component**: [KioskTelemetryPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/kiosks/KioskTelemetryPage.tsx#L394-L402)
* **Auth**: Optional / Bearer token
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "success",
    "data": [
      {
        "id": "c0a80101-0000-0000-0000-000000000001",
        "name": "KCH-001 (Wat Phnom)",
        "description": "Primary community kiosk stationed at Wat Phnom health center",
        "location": "Phnom Penh",
        "ip_address": "10.10.1.14",
        "status": "active",
        "created_at": "2026-08-01T10:00:00",
        "updated_at": "2026-11-15T08:30:00"
      }
    ]
  }
  ```

---

### 4.3 Create Kiosk Station
* **Method**: `POST`
* **Path**: `/api/v1/kiosks` (Full proxy URL: `/kch-api/api/v1/kiosks`)
* **Consuming Component**: [KioskTelemetryPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/kiosks/KioskTelemetryPage.tsx#L463-L472)
* **Auth**: `Authorization: Bearer <token>` (Required permission: `kiosk:create`)
* **Headers**: `Content-Type: application/json`
* **Request Body (`KioskCreate`)**:
  ```json
  {
    "name": "KCH-014 (Boeung Keng Kang)",
    "description": "BKK1 Community Center Kiosk",
    "location": "Phnom Penh",
    "ip_address": "10.10.1.28",
    "status": "active"
  }
  ```
* **Response Payload (`200 OK`)**: Returns created `KioskOut` object with generated `id`, `created_at`, `updated_at`.

---

### 4.4 Update Kiosk Configuration
* **Method**: `PATCH` (Dashboard client attempts `PUT` then falls back to `PATCH`)
* **Path**: `/api/v1/kiosks/{kiosk_id}` (Full proxy URL: `/kch-api/api/v1/kiosks/{kiosk_id}`)
* **Consuming Component**: [KioskTelemetryPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/kiosks/KioskTelemetryPage.tsx#L495-L502)
* **Auth**: `Authorization: Bearer <token>` (Required permission: `kiosk:manage`)
* **Headers**: `Content-Type: application/json`
* **Path Parameters**: `kiosk_id: UUID`
* **Request Body (`KioskUpdate`)**:
  ```json
  {
    "name": "KCH-014 (Boeung Keng Kang - Main Hall)",
    "status": "maintenance"
  }
  ```
* **Response Payload (`200 OK`)**: Updated `KioskOut` model.

---

### 4.5 Delete Kiosk Station
* **Method**: `DELETE`
* **Path**: `/api/v1/kiosks/{kiosk_id}` (Full proxy URL: `/kch-api/api/v1/kiosks/{kiosk_id}`)
* **Consuming Component**: [KioskTelemetryPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/kiosks/KioskTelemetryPage.tsx#L527-L534)
* **Auth**: `Authorization: Bearer <token>` (Required permission: `kiosk:manage`)
* **Path Parameters**: `kiosk_id: UUID`
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "success",
    "data": {
      "deleted": true
    }
  }
  ```

---

### 4.6 List All Clinical Screening Records (Admin View)
* **Method**: `GET`
* **Path**: `/api/v1/assessment/admin/records` (Full proxy URL: `/kch-api/api/v1/assessment/admin/records`)
* **Consuming Components**:
  * [PatientListPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/patients/PatientListPage.tsx#L56-L65)
  * [PatientDetailPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/patients/PatientDetailPage.tsx#L291-L325)
* **Auth**: `Authorization: Bearer <token>` (Required permission: `assessment:admin_read`)
* **Query Parameters**:
  | Parameter | Type | Required | Description |
  | :--- | :--- | :--- | :--- |
  | `page` | `integer` | No | Page number (Default: `1`) |
  | `page_size` | `integer` | No | Page size (Default: `10`, Max: `100`) |
  | `kiosk_id` | `string` | No | Optional filter by kiosk UUID |
  | `user_id` | `UUID` | No | Optional filter by user UUID |
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "success",
    "data": {
      "items": [
        {
          "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
          "user_id": "e4b1a134-8b83-4a1b-bf78-1b2c3d4e5f60",
          "kiosk_id": "c0a80101-0000-0000-0000-000000000001",
          "session_id": null,
          "status": "completed",
          "patient_name": "Sokha Mean",
          "age": 54,
          "gender": "male",
          "created_at": "2026-11-19T18:20:00",
          "updated_at": "2026-11-19T18:20:00",
          "vitals": {
            "height_cm": 164.0,
            "weight_kg": 76.5,
            "systolic_mmhg": 158,
            "diastolic_mmhg": 96,
            "pulse_bpm": 88,
            "heart_rate_bpm": 88,
            "spo2_percent": 96.0,
            "fpg_mgdl": 142.0,
            "rpg_mgdl": null
          },
          "questionnaire": {
            "fullname": "Sokha Mean",
            "family_history_hypertension": true,
            "family_history_diabetes_or_kidney": true,
            "family_history_premature_cvd": false,
            "smoking_status": "current",
            "alcohol_use": true,
            "activity_level": "sedentary",
            "known_hypertension": true,
            "known_diabetes": false,
            "on_antihypertensive_meds": true,
            "on_antidiabetic_meds": false,
            "symptoms_polyuria": true,
            "symptoms_polydipsia": true,
            "symptoms_unexplained_weight_loss": false,
            "is_pregnant": false,
            "waist_circumference_cm": 94.0
          },
          "result": {
            "bp_category": "Stage 2 Hypertension",
            "glucose_category": "Impaired Fasting Glucose (Pre-diabetes)",
            "bmi": 28.44,
            "cvd_risk_band": "High (20-30%)",
            "referral_urgency": "urgent",
            "referral_reasons": [
              "Stage 2 Hypertension with symptoms",
              "Elevated fasting glucose > 126 mg/dL"
            ],
            "diagnosis_confirmed": false,
            "health_recommendation": "...",
            "workout_recommendation": "...",
            "notes": ["..."],
            "doctor_note": "Advised adherence to antihypertensive therapy. Schedule laboratory follow-up.",
            "prescription": "Amlodipine 5mg PO daily"
          }
        }
      ],
      "total": 56,
      "page": 1,
      "page_size": 10
    }
  }
  ```

---

### 4.7 Get Patient Record Detail
* **Method**: `GET`
* **Path**: `/api/v1/patient-records/{record_id}` (Full proxy URL: `/kch-api/api/v1/patient-records/{record_id}`)
* **Consuming Components**:
  * [apiService.patients.getById](file:///E:/E%20Gen/KCH%20Portal/src/services/apiService.js#L274-L287)
  * [ClinicalReviewDrawer.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/patients/components/ClinicalReviewDrawer.tsx#L53-L57)
* **Auth**: `Authorization: Bearer <token>` (Required permission: `patient_record:read`)
* **Path Parameters**: `record_id: UUID`
* **Response Payload (`200 OK`)**: Returns the `PatientRecord` model joined with its `record_result` and `vitals` entities.

---

### 4.8 Update Clinical Notes & Prescriptions
* **Method**: `PATCH`
* **Path**: `/api/v1/record-results/{record_result_id}` (Full proxy URL: `/kch-api/api/v1/record-results/{record_result_id}`)
* **Consuming Component**: [PatientDetailPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/patients/PatientDetailPage.tsx#L364-L368) via [apiService.patients.updateRecordResult](file:///E:/E%20Gen/KCH%20Portal/src/services/apiService.js#L345-L377)
* **Auth**: `Authorization: Bearer <token>` (Required permission: `record_result:update`)
* **Headers**: `Content-Type: application/json`
* **Path Parameters**: `record_result_id: UUID`
* **Request Body (`RecordResultUpdate`)**:
  ```typescript
  interface RecordResultUpdate {
    doctor_note?: string;         // Doctor's clinical comments and observations
    prescription?: string;        // Medication prescription details
    cvd_risk_band?: string;       // Overridden risk tier if clinically warranted
    referal_urgency?: string;     // Overridden referral level ("none" | "routine" | "urgent")
  }
  ```
* **Response Payload (`200 OK`)**:
  ```json
  {
    "code": 200,
    "msg": "success",
    "data": {
      "id": "7b2e1050-0000-0000-0000-000000000001",
      "patient_record_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
      "bp_category": "Stage 2 Hypertension",
      "glucose_category": "Normal",
      "bmi": 28.44,
      "cvd_risk_band": "High (20-30%)",
      "referal_urgency": "urgent",
      "doctor_note": "Patient counseled on sodium restriction and medication compliance.",
      "prescription": "Losartan 50mg daily",
      "created_at": "2026-11-19T18:20:00",
      "updated_at": "2026-11-19T21:10:00"
    }
  }
  ```
* **Error Status Codes**:
  * `403 Forbidden`: Authenticated user lacks `record_result:update` permission (must be Doctor or Admin)
  * `404 Not Found`: `record_result_not_found`

---

## 5. Client Endpoint Calling Matrix & Discrepancies

| Endpoint | Method | Kiosk Portal | Dashboard Portal | Matched FastAPI Route | Status / Compatibility Note |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `/api/v1/auth/login` | `POST` | [x] | [x] | `/api/v1/auth/login` | **Full Match**: Consumed by both portals for role-differentiated login. |
| `/api/v1/auth/logout` | `DELETE` | [x] | [x] | `/api/v1/auth/logout` | **Full Match**: Revokes token in database blacklist. |
| `/api/v1/auth/guest` | `POST` | [x] | [ ] | `/api/v1/auth/guest` | **Full Match**: Provisions walk-in kiosk guest. |
| `/api/v1/auth/register` | `POST` | [x] | [ ] | `/api/v1/auth/register` | **Full Match**: Patient self-registration & guest claim. |
| `/api/v1/auth/me` | `GET` | [ ] | [x] | `/api/v1/auth/me` | **Full Match**: Staff profile retrieval on TopBar. |
| `/api/v1/kiosk/session/init` | `POST` | [x] | [ ] | `/api/v1/kiosk/session/init` | **Full Match**: Session token initialization. |
| `/api/v1/kiosk/session/claim` | `POST` | [x] | [ ] | `/api/v1/kiosk/session/claim` | **Full Match**: Mobile handshake claim. |
| `/ws/kiosk/{session_id}` | `WS` | [x] | [ ] | `/ws/kiosk/{session_id}` | **Full Match**: Real-time WebSocket pairing stream. |
| `/api/v1/assessment/submit` | `POST` | [x] | [ ] | `/api/v1/assessment/submit` | **Full Match**: Core screening submission & rule engine. |
| `/api/v1/assessment/me` | `GET` | [x] | [ ] | `/api/v1/assessment/me` | **Full Match**: Patient portal history view. |
| `/api/v1/assessment/admin/records` | `GET` | [ ] | [x] | `/api/v1/assessment/admin/records` | **Full Match**: Doctor/Admin screening list and detail probe. |
| `/api/v1/kiosks` | `GET` | [ ] | [x] | `/api/v1/kiosks` | **Full Match**: Telemetry page kiosk table list. |
| `/api/v1/kiosks` | `POST` | [ ] | [x] | `/api/v1/kiosks` | **Full Match**: New kiosk unit registration. |
| `/api/v1/kiosks/{id}` | `PATCH` | [ ] | [x] | `/api/v1/kiosks/{kiosk_id}` | **Full Match**: Dashboard tries `PUT` then falls back to `PATCH`. |
| `/api/v1/kiosks/{id}` | `DELETE` | [ ] | [x] | `/api/v1/kiosks/{kiosk_id}` | **Full Match**: Deletes kiosk hardware unit. |
| `/api/v1/patient-records/{id}` | `GET` | [ ] | [x] | `/api/v1/patient-records/{record_id}` | **Full Match**: Raw record retrieval by ID. |
| `/api/v1/record-results/{id}` | `PATCH` | [ ] | [x] | `/api/v1/record-results/{record_result_id}` | **Full Match**: Updates doctor note & prescriptions. |
| `/api/v1/records/{id}` | `GET` | [x] | [ ] | *None (Misrouted)* | **Discrepancy in Kiosk**: [ReceiptScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/ReceiptScreen.tsx#L234) and [ProcessingScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/ProcessingScreen.tsx#L85) probe `/api/v1/records/{id}` and `/api/v1/assessment/records/{id}`. The backend route is actually `/api/v1/assessment/admin/records/{record_id}` or `/api/v1/patient-records/{record_id}`. |
| `/api/v1/record-results/{id}` | `GET` | [ ] | [x] | *None (Misrouted)* | **Discrepancy in Dashboard**: [apiService.patients.getRecordResult](file:///E:/E%20Gen/KCH%20Portal/src/services/apiService.js#L386) probes `GET /api/v1/record-results/{id}`. The backend defines `GET /api/v1/record-results/patient/{patient_record_id}`. |
| `/api/v1/patient/screenings/history` | `GET` | [x] | [ ] | *None (Legacy V1)* | **Discrepancy in Kiosk**: [PatientProfilePage_V1.tsx](file:///E:/E%20Gen/Frontend/src/app/components/patient-portal/PatientProfilePage_V1.tsx#L88) calls legacy route; superseded by `/api/v1/assessment/me`. |
| `/kch-payment/api/payway/*` | `*` | [x] | [ ] | *External Service* | External PayWay payment gateway proxy. |
| `/kch-ai/api/v1/tts/*` | `*` | [x] | [ ] | *External Service* | External Khmer TTS audio synthesis proxy. |
| `/api/station/*` | `*` | [x] | [ ] | *Local Hardware* | Local Express station daemon (`http://localhost:3000`). |
