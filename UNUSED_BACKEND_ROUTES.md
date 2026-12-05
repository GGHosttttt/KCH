# KCH Tele-Health Platform: Unused Backend Routes Analysis

This document identifies all FastAPI backend routes defined within **`kch-api-service`** (`Backend/KCH-APIs`) that are **not called** by either the **Kiosk Portal** (`Frontend`) or the **Dashboard Portal** (`KCH Portal`).

It also analyzes architectural reasons for their disuse, client-side route discrepancies, and actionable recommendations for API cleanup and consolidation.

---

## 1. Summary of Endpoint Utilization

| Category | Count | Percentage | Description |
| :--- | :---: | :---: | :--- |
| **Total Mounted Routes** | **20** | 100% | Registered across the 8 routers in `app/main.py` |
| **Active Routes (Called)** | **9** | 45.0% | Actively consumed by Kiosk Portal, Dashboard Portal, or both |
| **Unused Routes** | **11** | 55.0% | Defined in mounted routers but never invoked by frontends |
| **Unmounted Legacy Routes** | **4** | N/A | Defined in `old_authentication_route.py` but excluded from `app/main.py` |
| **Client Misaligned Probes** | **4** | N/A | Routes called by frontends that mismatch backend paths |

```mermaid
pie title FastAPI Route Utilization (Mounted Routes)
    "Active in Kiosk & Dashboard (Shared)" : 2
    "Active in Kiosk Portal Only" : 4
    "Active in Dashboard Portal Only" : 3
    "Unused Backend Routes" : 11
```

---

## 2. Comprehensive Inventory of Unused FastAPI Routes

Below is the complete list of mounted routes defined in FastAPI routers that have **zero inbound calls** from either frontend application:

### 2.1 Authentication Router (`auth_router.py`)

#### 1. `POST /api/v1/auth/admin/register`
* **Handler**: `admin_register` in `app/controller/api/backend/auth/auth_controller.py`
* **Router Prefix**: `/api/v1/auth`
* **Access Control**: Requires permission `"user:manage"` (Admin / Doctor)
* **Request Schema**: `AdminRegisterData` (`fullname`, `password`, `gender`, `phone_number`, `role_id: UUID`, optional `email`, optional `date_of_birth`)
* **Why Unused**:
  * The Kiosk Portal exclusively uses public self-registration (`POST /api/v1/auth/register`) and anonymous guest intake (`POST /api/v1/auth/guest`).
  * The Dashboard Portal does not currently feature a User Management or Staff Provisioning screen to create new accounts with explicit `role_id` assignment.

---

### 2.2 Kiosk Management Router (`kiosk_router.py`)

#### 2. `GET /api/v1/kiosks/{kiosk_id}`
* **Handler**: `read_kiosk` in `app/controller/api/backend/kiosk/kiosk_controller.py`
* **Router Prefix**: `/api/v1/kiosks`
* **Access Control**: None / Public
* **Path Parameters**: `kiosk_id: UUID`
* **Why Unused**:
  * In the Dashboard Portal ([KioskTelemetryPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/kiosks/KioskTelemetryPage.tsx#L394-L402)), the entire list of kiosks is loaded in bulk via `GET /api/v1/kiosks`.
  * Selection, drawer inspection, and editing operate entirely against the in-memory client list. The single kiosk detail endpoint is never called independently.

---

### 2.3 Clinical Assessment Router (`assessment_router.py`)

#### 3. `GET /api/v1/assessment/admin/records/{record_id}`
* **Handler**: `get_screening_record_by_id` in `app/controller/api/backend/assessment/assessment_controller.py`
* **Router Prefix**: `/api/v1/assessment`
* **Access Control**: Requires `"assessment:admin_read"` or `"assessment:doctor_read"`
* **Path Parameters**: `record_id: UUID`
* **Why Unused (Critical Discrepancy)**:
  * **Dashboard Portal**: When opening a patient record ([PatientDetailPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/patients/PatientDetailPage.tsx#L67)), the client calls `GET /api/v1/patient-records/{id}` and falls back to matching inside the list returned by `GET /api/v1/assessment/admin/records?page=1&page_size=100`.
  * **Kiosk Portal**: When loading receipt/result details ([ReceiptScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/ReceiptScreen.tsx#L236) and [ResultScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/ResultScreen.tsx#L397)), the client queries `/kch-api/api/v1/assessment/records/{recordId}` or `/kch-api/api/v1/records/{recordId}`, **omitting the `/admin/` path segment**. As a result, requests return `404 Not Found`.

---

### 2.4 Low-Level Session Router (`session_router.py`)

The three direct CRUD endpoints on `session_router.py` are completely bypassed by both frontends:

#### 4. `POST /api/v1/sessions`
* **Handler**: `add_session`
* **Request Schema**: `SessionCreate` (`session_id: str`, `expires_at: datetime`, `user_id: UUID`, `kiosk_id: UUID`, `status: str`)
* **Why Unused**: High-level kiosk session initiation is handled via `POST /api/v1/kiosk/session/init` in `kiosk_socket_router.py`, which generates pairing tokens and manages TTL automatically.

#### 5. `GET /api/v1/sessions/{session_id}`
* **Handler**: `read_session`
* **Path Parameters**: `session_id: UUID`
* **Why Unused**: Frontend clients do not poll session state via HTTP GET. Instead, session lifecycle events (`AUTHENTICATED`) are streamed in real time over the WebSocket channel `/ws/kiosk/{session_id}`.

#### 6. `PATCH /api/v1/sessions/{session_id}`
* **Handler**: `edit_session`
* **Request Schema**: `SessionUpdate` (`status: Optional[str]`, `expires_at: Optional[datetime]`)
* **Why Unused**: Session status updates (e.g. from `"pending"` to `"active"`) are triggered server-side when a mobile patient executes `POST /api/v1/kiosk/session/claim`.

---

### 2.5 Low-Level Patient Record Router (`patient_record_router.py`)

#### 7. `POST /api/v1/patient-records`
* **Handler**: `add_patient_record`
* **Request Schema**: `PatientRecordCreate` (`user_id: UUID`, `kiosk_id: UUID`, `session_id: Optional[UUID]`)
* **Why Unused**: In production, patient records are created atomically during screening submission via `POST /api/v1/assessment/submit`. That composite endpoint writes `PatientRecord`, `Vitals`, `QuestionnaireResponse`, and `RecordResult` in a single database transaction.

#### 8. `GET /api/v1/patient-records/user/{user_id}`
* **Handler**: `read_patient_records_for_user`
* **Path Parameters**: `user_id: UUID`
* **Why Unused**:
  * Patients view their own screening history via `GET /api/v1/assessment/me`, which includes joined vitals, questionnaire answers, and clinical risk bands.
  * Doctors view patient history via `GET /api/v1/assessment/admin/records?user_id={id}`.

---

### 2.6 Record Results Router (`record_result_router.py`)

#### 9. `POST /api/v1/record-results`
* **Handler**: `create_record_result`
* **Request Schema**: `RecordResultCreate`
* **Why Unused**: Clinical evaluation results are calculated and persisted automatically by the clinical rule engine during `POST /api/v1/assessment/submit`.

#### 10. `GET /api/v1/record-results/patient/{patient_record_id}`
* **Handler**: `get_record_result_by_patient`
* **Path Parameters**: `patient_record_id: UUID`
* **Why Unused (Discrepancy)**:
  * In the Dashboard Portal ([apiService.patients.getRecordResult](file:///E:/E%20Gen/KCH%20Portal/src/services/apiService.js#L386)), the client probes candidate URLs:
    * `/api/v1/record-results/{id}`
    * `/api/v1/record_results/{id}`
    * `/api/v1/record-result/{id}`
    * `/api/v1/assessment/record-results/{id}`
  * The backend router strictly exposes `GET /api/v1/record-results/patient/{patient_record_id}`. The client probes `/record-results/{id}` with the `record_result_id` rather than `/patient/{patient_record_id}`. Furthermore, the record results are already returned inside `GET /api/v1/assessment/admin/records`.

---

### 2.7 Raw Vitals Router (`vitals_router.py`)

#### 11. `POST /api/v1/vitals`
* **Handler**: `add_vitals`
* **Request Schema**: `VitalsCreate`
* **Why Unused**: Vitals ingestion is handled exclusively as part of `POST /api/v1/assessment/submit`.

#### 12. `GET /api/v1/vitals/patient/{patient_record_id}`
* **Handler**: `get_vitals_by_patient`
* **Path Parameters**: `patient_record_id: UUID`
* **Why Unused**: Vitals are eagerly loaded as a nested relation (`selectinload(PatientRecordModel.vitals)`) in `GET /api/v1/assessment/admin/records`, `GET /api/v1/assessment/me`, and `GET /api/v1/patient-records/{id}`. Standalone vitals queries are never needed.

---

## 3. Unmounted Legacy Router (`old_authentication_route.py`)

In `Backend/KCH-APIs/app/routers/old_authentication_route.py`, four legacy endpoints are defined under prefix `/kch-api/auths`, but are **never registered** in `app/main.py`:

| Method | Legacy Path | Status | Replaced By |
| :--- | :--- | :---: | :--- |
| `POST` | `/kch-api/auths/login` | **Dead Code** | `POST /api/v1/auth/login` |
| `POST` | `/kch-api/auths/register` | **Dead Code** | `POST /api/v1/auth/register` |
| `DELETE` | `/kch-api/auths/logout` | **Dead Code** | `DELETE /api/v1/auth/logout` |
| `GET` | `/kch-api/auths/me` | **Dead Code** | `GET /api/v1/auth/me` |

---

## 4. Frontend Route Misalignments & Failed Probes

The audit discovered several endpoints that the frontend code attempts to call, but which fail because the backend path or method does not match:

```mermaid
flowchart LR
    subgraph FrontendCalls["Frontend Invocations"]
        K1["ReceiptScreen: GET /api/v1/records/{id}"]
        K2["ResultScreen: GET /api/v1/assessment/records/{id}"]
        D1["Dashboard: GET /api/v1/record-results/{id}"]
        D2["Dashboard: PUT /api/v1/kiosks/{id}"]
    end

    subgraph BackendTruth["FastAPI Route Reality"]
        B1["GET /api/v1/assessment/admin/records/{id}"]
        B2["GET /api/v1/patient-records/{id}"]
        B3["GET /api/v1/record-results/patient/{patient_id}"]
        B4["PATCH /api/v1/kiosks/{id}"]
    end

    K1 -.->|Missing Route: 404| B2
    K2 -.->|Missing '/admin/': 404| B1
    D1 -.->|Missing '/patient/': 404| B3
    D2 -->|Catches 405, retries| B4
```

### Detailed Misalignment Breakdown:

1. **Kiosk Result Lookup (`/records/{id}` and `/assessment/records/{id}`)**:
   * **Called in**: [ReceiptScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/ReceiptScreen.tsx#L234-L238), [ResultScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/ResultScreen.tsx#L397), [ProcessingScreen.tsx](file:///E:/E%20Gen/Frontend/src/app/components/ProcessingScreen.tsx#L85).
   * **Problem**: The backend route in `assessment_router.py` is `/api/v1/assessment/admin/records/{record_id}`. The client omits `/admin/` or calls `/records/{id}`, producing a 404.
   * **Fix**: Either add a router alias `@router.get("/records/{record_id}")` in `assessment_router.py` or update the frontend to call `/kch-api/api/v1/assessment/admin/records/${recordId}` (or `/kch-api/api/v1/patient-records/${recordId}`).

2. **Dashboard Record Result Probing (`/record-results/{id}`)**:
   * **Called in**: [PatientDetailPage.tsx](file:///E:/E%20Gen/KCH%20Portal/src/features/patients/PatientDetailPage.tsx#L90) via [apiService.patients.getRecordResult](file:///E:/E%20Gen/KCH%20Portal/src/services/apiService.js#L386).
   * **Problem**: The backend exposes `GET /api/v1/record-results/patient/{patient_record_id}`, not `GET /api/v1/record-results/{record_result_id}`.
   * **Fix**: Add `@router.get("/{record_result_id}")` to `record_result_router.py`, or have the frontend call `/api/v1/record-results/patient/${patientRecordId}`.

3. **Dashboard Kiosk Update Method (`PUT` vs `PATCH`)**:
   * **Called in**: [apiService.kiosks.update](file:///E:/E%20Gen/KCH%20Portal/src/services/apiService.js#L221-L225).
   * **Behavior**: Dashboard sends `PUT /api/v1/kiosks/{id}` first, catches the 405 Method Not Allowed, and retries with `PATCH /api/v1/kiosks/{id}`.
   * **Fix**: Remove the speculative `PUT` attempt and directly issue `PATCH /api/v1/kiosks/${id}`.

4. **Legacy Patient Screening History (`/api/v1/patient/screenings/history`)**:
   * **Called in**: [PatientProfilePage_V1.tsx](file:///E:/E%20Gen/Frontend/src/app/components/patient-portal/PatientProfilePage_V1.tsx#L88).
   * **Status**: Obsolete prototype component. Replaced by `GET /api/v1/assessment/me` in `PatientProfilePage.tsx`.

---

## 5. Architectural Recommendations

### 5.1 Route Cleanup & Removal
* **Delete `app/routers/old_authentication_route.py`**: Completely unreferenced file containing obsolete route definitions.
* **Deprecate or Internalize Low-Level CRUD Routers**:
  * `vitals_router.py`: `POST /api/v1/vitals` and `GET /api/v1/vitals/patient/{id}` can be retired or reserved strictly for internal microservice ingestion.
  * `session_router.py`: Direct CRUD routes (`POST /api/v1/sessions`, `GET /sessions/{id}`, `PATCH /sessions/{id}`) duplicate the specialized workflows in `kiosk_socket_router.py`.

### 5.2 Add Missing Aliases in FastAPI
To resolve 404 errors on Kiosk receipt and result pages without breaking older kiosk deployments:
```python
# In app/routers/assessment_router.py
@router.get("/records/{record_id}", include_in_schema=True)
async def get_screening_record_alias(
    record_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: UserModel = Depends(get_current_user),
):
    return await fetch_assessment_record_detail(
        record_id=record_id,
        current_user=current_user,
        db=db,
    )
```

And in `record_result_router.py`:
```python
# In app/routers/record_result_router.py
@router.get("/{record_result_id}")
async def read_record_result_by_id(
    record_result_id: UUID,
    db: AsyncSession = Depends(get_db),
    _=Depends(require_permission("record_result:read")),
):
    result = await db.get(RecordResultModel, record_result_id)
    if result is None:
        return app_error(msg="record_result_not_found", status_code=404)
    return app_success(data=result)
```
