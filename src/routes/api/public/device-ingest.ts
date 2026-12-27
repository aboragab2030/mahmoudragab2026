// Public medical device bridge ingest endpoint.
// Authenticates strictly via per-device hashed token (x-device-token) or server DEVICE_BRIDGE_SECRET (x-bridge-secret).
import { createFileRoute } from "@tanstack/react-router";
import { createHash } from "node:crypto";
import {
  buildDeviceIdempotencyKey,
  evaluatePatientMatchStatus,
  normalizeDevicePayload,
} from "@/barada/deviceIntegrationService";
import type { DeviceMeasurementType } from "@/barada/deviceIntegrationTypes";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-device-token, x-bridge-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_TYPES = new Set<DeviceMeasurementType>([
  "visual_acuity",
  "refraction",
  "iop",
  "lensmeter",
  "keratometry",
  "other",
]);

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export const Route = createFileRoute("/api/public/device-ingest")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: corsHeaders }),
      POST: async ({ request }) => {
        try {
          const bridgeSecret = process.env["DEVICE_BRIDGE_SECRET"] || "";
          const providedBridgeSecret = request.headers.get("x-bridge-secret") || "";
          const providedDeviceToken = request.headers.get("x-device-token") || "";

          if (!providedBridgeSecret && !providedDeviceToken) {
            return json({ error: "Missing device authentication header" }, 401);
          }

          const body = await request.json().catch(() => null);
          if (!body || typeof body !== "object") {
            return json({ error: "Invalid JSON payload" }, 400);
          }
          const rawBody = JSON.stringify(body);
          if (rawBody.length > 64_000) {
            return json({ error: "Payload too large" }, 413);
          }

          const input = body as Record<string, any>;
          const { supabaseAdmin: supabase } = await import("@/integrations/supabase/client.server");

          let authenticatedDevice: {
            id: string;
            branch_id: string | null;
            name: string;
            is_active: boolean;
            token_hash: string | null;
          } | null = null;
          let authOk = false;

          if (providedDeviceToken) {
            const tokenHash = sha256Hex(providedDeviceToken);
            const { data: dev } = await supabase
              .from("medical_devices" as any)
              .select("id, branch_id, name, is_active, token_hash")
              .eq("token_hash", tokenHash)
              .eq("is_active", true)
              .maybeSingle();
            if (dev && (dev as any).token_hash && safeEqual(tokenHash, String((dev as any).token_hash))) {
              authenticatedDevice = dev as any;
              authOk = true;
            }
          } else if (providedBridgeSecret) {
            if (!bridgeSecret) {
              return json({ error: "Device bridge secret is not configured on server" }, 503);
            }
            if (safeEqual(providedBridgeSecret, bridgeSecret)) {
              authOk = true;
              if (typeof input.deviceId === "string" && UUID_RE.test(input.deviceId)) {
                const { data: dev } = await supabase
                  .from("medical_devices" as any)
                  .select("id, branch_id, name, is_active, token_hash")
                  .eq("id", input.deviceId)
                  .maybeSingle();
                if (dev) authenticatedDevice = dev as any;
              }
            }
          }

          if (!authOk) {
            return json({ error: "Unauthorized device credentials" }, 401);
          }

          const measurementTypeRaw = String(input.measurementType || "refraction").trim();
          const measurementType: DeviceMeasurementType = VALID_TYPES.has(
            measurementTypeRaw as DeviceMeasurementType,
          )
            ? (measurementTypeRaw as DeviceMeasurementType)
            : "other";

          const rawMeasurementPayload =
            input.payload && typeof input.payload === "object" && !Array.isArray(input.payload)
              ? (input.payload as Record<string, unknown>)
              : {};

          const normalized = normalizeDevicePayload(
            measurementType,
            { ...rawMeasurementPayload, eye: input.eye ?? rawMeasurementPayload.eye },
            authenticatedDevice?.name,
          );

          const measuredAt =
            typeof input.measuredAt === "string" && !Number.isNaN(Date.parse(input.measuredAt))
              ? new Date(input.measuredAt).toISOString()
              : new Date().toISOString();

          const idempotencyKey =
            typeof input.idempotencyKey === "string" && input.idempotencyKey.trim().length > 0
              ? input.idempotencyKey.trim().slice(0, 240)
              : buildDeviceIdempotencyKey({
                  deviceId: authenticatedDevice?.id || String(input.deviceId || "bridge"),
                  measuredAt,
                  measurementType,
                  eye: normalized.eye,
                  externalRef: String(input.fileNumber || input.externalPatientRef || ""),
                  signatureValue: JSON.stringify(normalized),
                }).slice(0, 240);

          // Duplicate / idempotency protection
          const { data: existingImport } = await supabase
            .from("device_measurement_imports" as any)
            .select("id, match_status")
            .eq("idempotency_key", idempotencyKey)
            .maybeSingle();

          if (existingImport) {
            await supabase.from("device_integration_logs" as any).insert({
              device_id: authenticatedDevice?.id || null,
              branch_id: authenticatedDevice?.branch_id || null,
              level: "info",
              event_type: "duplicate_ignored",
              message: `Ignored duplicate device payload (${idempotencyKey.slice(0, 48)})`,
              details: { existingId: (existingImport as any).id },
            } as any);
            return json({ status: "duplicate", id: (existingImport as any).id }, 200);
          }

          // Patient matching (strictly never auto-saves ambiguous matches into EMR)
          const matchedIds: string[] = [];
          if (typeof input.patientId === "string" && UUID_RE.test(input.patientId)) {
            matchedIds.push(input.patientId);
          } else if (typeof input.fileNumber === "string" && input.fileNumber.trim()) {
            const { data: pats } = await supabase
              .from("patients" as any)
              .select("id")
              .eq("file_number", input.fileNumber.trim())
              .limit(3);
            if (Array.isArray(pats)) {
              for (const p of pats) matchedIds.push(String((p as any).id));
            }
          }

          const explicitEncounterId =
            typeof input.encounterId === "string" && UUID_RE.test(input.encounterId)
              ? input.encounterId
              : null;

          const matchEval = evaluatePatientMatchStatus({
            matchedPatientIds: matchedIds,
            hasExplicitEncounterId: Boolean(explicitEncounterId),
          });

          const branchId =
            authenticatedDevice?.branch_id ||
            (typeof input.branchId === "string" && UUID_RE.test(input.branchId)
              ? input.branchId
              : null);

          const { data: inserted, error: insertError } = await supabase
            .from("device_measurement_imports" as any)
            .insert({
              device_id: authenticatedDevice?.id || null,
              branch_id: branchId,
              idempotency_key: idempotencyKey,
              patient_id: matchedIds.length === 1 ? matchedIds[0] : null,
              encounter_id: explicitEncounterId,
              booking_id:
                typeof input.bookingId === "string" && UUID_RE.test(input.bookingId)
                  ? input.bookingId
                  : null,
              queue_entry_id:
                typeof input.queueEntryId === "string" && UUID_RE.test(input.queueEntryId)
                  ? input.queueEntryId
                  : null,
              file_number:
                typeof input.fileNumber === "string" ? input.fileNumber.trim().slice(0, 64) : null,
              external_patient_ref:
                typeof input.externalPatientRef === "string"
                  ? input.externalPatientRef.trim().slice(0, 120)
                  : null,
              measured_at: measuredAt,
              eye: normalized.eye,
              measurement_type: measurementType,
              normalized_payload: normalized,
              raw_payload: rawMeasurementPayload,
              match_status: matchEval.status,
              match_reason: matchEval.reason,
            } as any)
            .select("id, match_status, match_reason")
            .single();

          if (insertError || !inserted) {
            return json({ error: insertError?.message || "Failed to persist measurement" }, 500);
          }

          if (authenticatedDevice?.id) {
            await supabase
              .from("medical_devices" as any)
              .update({
                connection_status: "connected",
                last_transfer_at: new Date().toISOString(),
                last_error: null,
              } as any)
              .eq("id", authenticatedDevice.id);
          }

          await supabase.from("device_integration_logs" as any).insert({
            device_id: authenticatedDevice?.id || null,
            branch_id: branchId,
            level: matchEval.status === "pending_review" ? "warning" : "info",
            event_type: "measurement_received",
            message: `Received ${measurementType} (${normalized.eye}) — ${matchEval.status}`,
            details: { importId: (inserted as any).id, matchReason: matchEval.reason },
          } as any);

          return json(
            {
              status: "accepted",
              id: (inserted as any).id,
              matchStatus: (inserted as any).match_status,
              matchReason: (inserted as any).match_reason,
            },
            201,
          );
        } catch (err: any) {
          console.error("device-ingest error:", err);
          return json({ error: "Internal server error" }, 500);
        }
      },
    },
  },
});
