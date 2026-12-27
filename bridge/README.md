# Local Medical Device Bridge Specification

This document describes how a clinic workstation bridge connects physical ophthalmology equipment (`Auto Refractometer`, `Air Puff / NCT`, `Lensmeter`, `OCT`, `Fundus Camera`, etc.) to the clinic's secure server endpoint:

```
POST /api/public/device-ingest
```

> **Important Honesty Note**: The web application provides the database schema, normalization parsers, idempotency protection, ambiguous-match pending review queue, device registry, and authenticated server ingest endpoint. Live hardware transfer is **not** marked active for any device until the clinic's actual device model, firmware, and output protocol are tested on-site with a local bridge process.

## Supported Integration Channels

1. **RS-232 / USB Serial** (common on Topcon, Nidek, Tomey, Reichert AutoRef / NCT / Lensmeter)
2. **TCP/IP / LAN Export** (folder drop / socket listener on clinic workstation)
3. **HL7 / DICOM** (for imaging modalities like OCT, Fundus Camera, Visual Field)
4. **Virtual Printer / File Watcher** (fallback when a vendor locks proprietary serial protocols)

## Authentication

Send either:
- `x-device-token: <per-device plaintext token issued once in EMR Settings>` (recommended — server stores only SHA-256 hash)
- OR `x-bridge-secret: <DEVICE_BRIDGE_SECRET>` (shared clinic workstation secret configured in server environment variables)

Never store device tokens in browser code or commit them to Git.

## Sample Request Payload

```json
{
  "deviceId": "optional-uuid-from-device-registry",
  "idempotencyKey": "AUTOREF-01|2026-12-25T10:15:00Z|refraction|OD|MRN-10023",
  "measurementType": "refraction",
  "eye": "OD",
  "measuredAt": "2026-12-25T10:15:00Z",
  "fileNumber": "MRN-10023",
  "encounterId": "optional-active-encounter-uuid",
  "payload": {
    "sph": -1.25,
    "cyl": -0.50,
    "axis": 180,
    "pd": 63,
    "deviceModel": "Verified On-Site Model"
  }
}
```

## Matching & Safety Behavior

- **Duplicate prevention**: Identical `idempotencyKey` values are ignored safely and return `{ "status": "duplicate" }` without overwriting EMR records.
- **Ambiguous or missing patient match**: Stored inside `device_measurement_imports` with `match_status = 'pending_review'`. Staff must explicitly review and approve the reading before it is saved into `emr_visual_acuity`, `emr_refraction`, or `emr_iop_measurements`.
- **Audit trail**: Raw payloads are preserved alongside normalized values and logged to `device_integration_logs`.
