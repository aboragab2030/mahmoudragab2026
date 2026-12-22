// Server functions that replace the original backend functions
// (add-staff-user, admin-update-password, ai-chat, paymob-create-payment, paymob-settings).
// Each returns { status, body } so the browser keeps the original success/error handling.
import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validatePaymobKeys } from "@/lib/paymob/paymobHmac";
import {
  PAYMOB_BASE_URL,
  encryptSecret,
  isComplete,
  loadConfig,
  serviceClient,
  siteOrigin,
  type PaymobMode,
} from "@/lib/paymob/paymob.server";
import { reconcileBookingPaymentData } from "@/barada/bookingPaymentSummary";

type Body = Record<string, any>;
export type BackendResult = { status: number; body: any };

const asBody = (input: unknown): Body =>
  input && typeof input === "object" && !Array.isArray(input) ? (input as Body) : {};
const reply = (body: any, status = 200): BackendResult => ({ status, body });

// The sign-in service rejects common/leaked passwords; tell the admin why instead of a generic error.
const WEAK_PASSWORD_MSG =
  "كلمة المرور ضعيفة أو شائعة جداً ويرفضها النظام. اختر كلمة مرور أقوى (8 أحرف أو أكثر تجمع حروفاً وأرقاماً)";
const isWeakPasswordError = (err: { code?: string; message?: string } | null | undefined) =>
  !!err && (err.code === "weak_password" || /weak|easy to guess|password should/i.test(err.message || ""));

// ---------------------------------------------------------------------------
// add-staff-user (admin only)
// ---------------------------------------------------------------------------
export const addStaffUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(asBody)
  .handler(async ({ data, context }): Promise<BackendResult> => {
    try {
      const { data: roleData, error: roleError } = await context.supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", context.userId)
        .eq("role", "admin");
      if (roleError || !roleData || roleData.length === 0) {
        return reply({ error: "Only admins can add users" }, 403);
      }

      const {
        email,
        password,
        name,
        loginUsername,
        role,
        permissions,
        branchScope,
        assignedBranchIds,
        primaryBranchId,
        managerBranchIds,
      } = data;
      const cleanName = typeof name === "string" ? name.trim() : "";
      const cleanLoginUsername = typeof loginUsername === "string" ? loginUsername.trim() : "";
      const cleanEmail = typeof email === "string" ? email.trim() : "";

      if (!cleanName || !password || (!cleanEmail && !cleanLoginUsername)) {
        return reply({ error: "الاسم واسم المستخدم للدخول وكلمة المرور مطلوبة" }, 400);
      }
      if (cleanEmail && cleanEmail.length > 255) return reply({ error: "Invalid email" }, 400);
      if (cleanLoginUsername.length > 100) return reply({ error: "اسم المستخدم طويل جداً" }, 400);
      if (typeof password !== "string" || password.length < 6 || password.length > 128) {
        return reply({ error: "Password must be between 6 and 128 characters" }, 400);
      }
      if (cleanName.length > 100) return reply({ error: "Invalid name" }, 400);

      const validRole = role === "admin" ? "admin" : "staff";
      const validPermissions = Array.isArray(permissions) ? permissions.filter((p: unknown) => typeof p === "string") : [];

      const validBranchScope: "all" | "assigned" =
        validRole === "staff" && branchScope === "assigned" ? "assigned" : "all";
      const uniqueBranchIds: string[] =
        validBranchScope === "assigned" && Array.isArray(assignedBranchIds)
          ? Array.from(
              new Set(
                assignedBranchIds
                  .filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0)
                  .map((id: string) => id.trim()),
              ),
            )
          : [];
      if (validBranchScope === "assigned" && uniqueBranchIds.length === 0) {
        return reply({ error: "يرجى تحديد فرع واحد على الأقل للموظف" }, 400);
      }
      const uniqueBranchSet = new Set(uniqueBranchIds);
      const cleanManagerBranchIds: string[] =
        validBranchScope === "assigned" && Array.isArray(managerBranchIds)
          ? Array.from(
              new Set(
                managerBranchIds
                  .filter((id: unknown): id is string => typeof id === "string" && uniqueBranchSet.has(id.trim()))
                  .map((id: string) => id.trim()),
              ),
            )
          : [];
      const cleanPrimaryBranchId =
        validBranchScope === "assigned"
          ? typeof primaryBranchId === "string" && uniqueBranchSet.has(primaryBranchId.trim())
            ? primaryBranchId.trim()
            : uniqueBranchIds[0]
          : null;

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const hasRealSupabase = Boolean(
        process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"],
      );

      if (hasRealSupabase && validBranchScope === "assigned") {
        const { data: foundBranches, error: branchLookupError } = await supabaseAdmin
          .from("clinic_locations")
          .select("id")
          .in("id", uniqueBranchIds);
        if (branchLookupError) {
          return reply({ error: "تعذر التحقق من الفروع المحددة" }, 500);
        }
        const foundSet = new Set((foundBranches || []).map((b: any) => String(b.id)));
        if (uniqueBranchIds.some((id) => !foundSet.has(id))) {
          return reply({ error: "أحد الفروع المحددة غير موجود" }, 400);
        }
      }

      if (cleanLoginUsername) {
        const { data: existingProfile } = await supabaseAdmin
          .from("profiles")
          .select("user_id")
          .eq("login_username", cleanLoginUsername)
          .maybeSingle();
        if (existingProfile) {
          return reply({ error: "اسم المستخدم للدخول مستخدم بالفعل" }, 400);
        }
      }

      const asciiSlug = cleanLoginUsername
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, "")
        .replace(/^\.+|\.+$/g, "")
        .slice(0, 40);
      const resolvedEmail =
        cleanEmail ||
        `${asciiSlug || `staff_${Buffer.from(cleanLoginUsername).toString("hex").slice(0, 12)}`}.${crypto.randomUUID().slice(0, 6)}@staff.barada.local`;

      let newUserId: string;
      const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email: resolvedEmail,
        password,
        email_confirm: true,
      });

      if (createError) {
        if (createError.message?.includes("already been registered")) {
          const { data: existingUsers, error: listError } = await supabaseAdmin.auth.admin.listUsers();
          if (listError) return reply({ error: "Failed to look up existing user" }, 400);
          const existingUser = existingUsers.users.find((u) => u.email === resolvedEmail);
          if (!existingUser) return reply({ error: "User exists but could not be found" }, 400);
          newUserId = existingUser.id;
          await supabaseAdmin.auth.admin.updateUserById(newUserId, { password });
        } else {
          if (isWeakPasswordError(createError)) return reply({ error: WEAK_PASSWORD_MSG, code: "weak_password" }, 422);
          console.error("Error creating user:", createError);
          return reply({ error: createError.message || "Failed to create user" }, 400);
        }
      } else {
        newUserId = newUser.user.id;
      }

      await supabaseAdmin.from("profiles").upsert(
        {
          user_id: newUserId,
          name: cleanName,
          username: cleanLoginUsername || null,
          login_username: cleanLoginUsername || null,
          permissions: validPermissions,
          is_active: true,
        },
        { onConflict: "user_id" },
      );

      const { error: roleInsertError } = await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: newUserId, role: validRole }, { onConflict: "user_id,role" })
        .select();

      if (roleInsertError) {
        await supabaseAdmin.from("user_roles").delete().eq("user_id", newUserId);
        await supabaseAdmin.from("user_roles").insert({ user_id: newUserId, role: validRole });
      }

      if (hasRealSupabase && validBranchScope === "assigned") {
        const { error: branchProfError } = await supabaseAdmin
          .from("profiles")
          .update({
            branch_scope: "assigned",
            default_branch_id: cleanPrimaryBranchId,
          } as any)
          .eq("user_id", newUserId);
        if (branchProfError) {
          console.error("Error saving staff branch scope:", branchProfError);
          return reply({ error: "تعذر حفظ نطاق الفروع للموظف الجديد" }, 500);
        }

        await supabaseAdmin
          .from("staff_branch_assignments" as any)
          .delete()
          .eq("user_id", newUserId);

        const managerSet = new Set(cleanManagerBranchIds);
        const assignmentRows = uniqueBranchIds.map((branchId) => ({
          id: crypto.randomUUID(),
          user_id: newUserId,
          branch_id: branchId,
          is_primary: branchId === cleanPrimaryBranchId,
          is_branch_manager: managerSet.has(branchId),
          created_by: context.userId,
        }));
        const { error: assignErr } = await supabaseAdmin
          .from("staff_branch_assignments" as any)
          .insert(assignmentRows as any);
        if (assignErr) {
          console.error("Error saving staff branch assignments:", assignErr);
          return reply({ error: "تعذر حفظ تعيين الفرع للموظف الجديد" }, 500);
        }
      }

      return reply({ success: true, userId: newUserId, email: resolvedEmail });
    } catch (error) {
      console.error("Unexpected error:", error);
      return reply({ error: "Internal server error" }, 500);
    }
  });

// ---------------------------------------------------------------------------
// admin-update-password (admin only)
// ---------------------------------------------------------------------------
export const adminUpdatePassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(asBody)
  .handler(async ({ data, context }): Promise<BackendResult> => {
    try {
      const { data: roleData, error: roleError } = await context.supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", context.userId)
        .eq("role", "admin");
      if (roleError || !roleData || roleData.length === 0) {
        return reply({ error: "Only admins can change passwords" }, 403);
      }

      const { userId, newPassword } = data;
      if (!userId || !newPassword) return reply({ error: "userId and newPassword are required" }, 400);
      if (typeof userId !== "string" || typeof newPassword !== "string") return reply({ error: "Invalid input" }, 400);
      if (newPassword.length < 6) return reply({ error: "Password must be at least 6 characters" }, 400);

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(userId, { password: newPassword });
      if (updateError) {
        if (isWeakPasswordError(updateError)) return reply({ error: WEAK_PASSWORD_MSG, code: "weak_password" }, 422);
        console.error("Error updating password:", updateError);
        return reply({ error: "Failed to update password" }, 500);
      }
      return reply({ success: true, message: "Password updated successfully" });
    } catch (error) {
      console.error("Unexpected error:", error);
      return reply({ error: "Internal server error" }, 500);
    }
  });

// ---------------------------------------------------------------------------
// ai-chat (public, rate limited per server instance like the original)
// ---------------------------------------------------------------------------
const rateLimitMap = new Map<string, { count: number; windowStart: number }>();
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60000;
const MAX_MESSAGE_LENGTH = 500;

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(key);
  if (!entry || now - entry.windowStart >= RATE_WINDOW_MS) {
    rateLimitMap.set(key, { count: 1, windowStart: now });
    return true;
  }
  if (entry.count >= RATE_LIMIT) return false;
  entry.count++;
  return true;
}

export const aiChat = createServerFn({ method: "POST" })
  .validator(asBody)
  .handler(async ({ data }): Promise<BackendResult> => {
    try {
      const forwarded = getRequestHeader("cf-connecting-ip") || getRequestHeader("x-forwarded-for");
      const ip = forwarded ? forwarded.split(",")[0].trim() : "unknown";
      if (!checkRateLimit(`ip:${ip}`)) return reply({ error: "Rate limit exceeded. Please try again later." }, 429);

      const { message, language } = data;
      if (!message || typeof message !== "string") return reply({ error: "Message is required" }, 400);
      if (message.length > MAX_MESSAGE_LENGTH) {
        return reply({ error: "Message too long. Maximum length is 500 characters." }, 400);
      }
      const sanitizedMessage = message.trim();
      if (!sanitizedMessage) return reply({ error: "Message cannot be empty" }, 400);

      const { generateClinicReply, sanitizeHistory, GeminiApiError } = await import("@/lib/aiChat.server");
      try {
        const result = await generateClinicReply(
          sanitizedMessage,
          language === "en" ? "en" : "ar",
          sanitizeHistory(data.history),
        );
        return reply({ response: result.text, sources: result.sources });
      } catch (innerError) {
        if (innerError instanceof GeminiApiError) {
          console.error(`ai-chat error (${innerError.status}${innerError.reason ? `/${innerError.reason}` : ""}): ${innerError.message}`);
          return reply({ error: innerError.message, code: innerError.reason ?? "GEMINI_ERROR" }, innerError.status);
        }
        throw innerError;
      }
    } catch (error) {
      console.error("ai-chat error:", error instanceof Error ? error.message.replace(/\s+/g, " ") : "Unknown error");
      return reply({ error: "An unexpected error occurred" }, 500);
    }
  });

// ---------------------------------------------------------------------------
// paymob-create-payment (public; amount is always calculated on the server)
// ---------------------------------------------------------------------------
function safeReturnOrigin(request: Request, requested: unknown): string {
  const header = request.headers.get("origin");
  const candidate = typeof requested === "string" ? requested : header;
  try {
    const u = new URL(candidate ?? "");
    const host = u.hostname;
    const site = process.env["SITE_URL"];
    const allowed =
      u.protocol === "https:" &&
      (host.endsWith(".lovable.app") ||
        host.endsWith(".lovableproject.com") ||
        host.endsWith(".lovable.dev") ||
        (site && host === new URL(site).hostname));
    if (allowed) return u.origin;
  } catch {
    /* fall through */
  }
  return siteOrigin(request);
}

function splitName(full: string): { first: string; last: string } {
  const parts = (full || "").trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] || "NA", last: parts.slice(1).join(" ") || "NA" };
}

export const paymobCreatePayment = createServerFn({ method: "POST" })
  .validator(asBody)
  .handler(async ({ data }): Promise<BackendResult> => {
    try {
      const request = getRequest();
      const { booking_id, phone, return_origin } = data;
      if (typeof booking_id !== "string" || typeof phone !== "string") return reply({ error: "بيانات غير مكتملة" }, 400);

      const db = await serviceClient();
      const cfg = await loadConfig(db);
      if (!cfg.enabled || !isComplete(cfg)) return reply({ error: "الدفع الإلكتروني غير متاح حالياً" }, 400);

      const { data: booking } = await db.from("bookings").select("*").eq("id", booking_id).maybeSingle();
      const b = booking as Record<string, any> | null;
      if (!b || (b.phone !== phone.trim() && b.phone2 !== phone.trim()) || b.payment_method !== "paymob") {
        return reply({ error: "الحجز غير موجود" }, 404);
      }
      if (b.payment_status === "paid") return reply({ error: "تم دفع هذا الحجز بالفعل" }, 400);
      if (new Date(b.created_at).getTime() < Date.now() - 2 * 60 * 60 * 1000) {
        return reply({ error: "انتهت مهلة الدفع لهذا الحجز، يرجى التواصل مع المركز" }, 400);
      }

      const { data: due, error: dueError } = await db.rpc("instapay_amount_due", {
        _service: b.service,
        _doctor_id: b.doctor_id,
        _doctor_name: b.doctor_name,
      });
      if (dueError) throw dueError;
      const amountCents = Math.round(Number(due) * 100);
      if (!Number.isFinite(amountCents) || amountCents <= 0) {
        return reply({ error: "لا يمكن تحديد قيمة الكشف، يرجى التواصل مع المركز" }, 400);
      }

      const reference = "PM-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
      const origin = safeReturnOrigin(request, return_origin);
      const name = splitName(b.patient_name);

      const payload = {
        amount: amountCents,
        currency: "EGP",
        payment_methods: [cfg.cardIntegrationId, cfg.walletIntegrationId].filter(Boolean),
        items: [
          {
            name: String(b.service || "كشف").slice(0, 50),
            amount: amountCents,
            description: `حجز ${b.date} ${b.time}`.slice(0, 50),
            quantity: 1,
          },
        ],
        billing_data: {
          first_name: name.first,
          last_name: name.last,
          phone_number: b.phone,
          email: b.patient_email || "no-email@barradaluxoreyecenter.lovable.app",
          apartment: "NA",
          floor: "NA",
          street: "NA",
          building: "NA",
          city: b.governorate || "NA",
          state: b.governorate || "NA",
          country: "EG",
        },
        special_reference: reference,
        notification_url: `${siteOrigin(request)}/api/public/paymob-webhook`,
        redirection_url: `${origin}/?paymob_ref=${reference}`,
      };

      const res = await fetch(`${PAYMOB_BASE_URL}/v1/intention/`, {
        method: "POST",
        headers: { Authorization: `Token ${cfg.secretKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      if (!res.ok) {
        console.error("Paymob intention failed:", res.status, text.slice(0, 1000));
        return reply({ error: "تعذر بدء عملية الدفع، يرجى المحاولة لاحقاً أو اختيار طريقة دفع أخرى" }, 502);
      }
      const intention = JSON.parse(text);
      if (!intention.client_secret) {
        console.error("Paymob intention without client_secret:", text.slice(0, 1000));
        return reply({ error: "تعذر بدء عملية الدفع" }, 502);
      }

      const { error: insertError } = await db.from("paymob_payments").insert({
        booking_id: b.id,
        reference,
        intention_id: intention.id ? String(intention.id) : null,
        paymob_order_id: intention.intention_order_id ?? null,
        amount_cents: amountCents,
        mode: cfg.mode,
      });
      if (insertError) throw insertError;

      const checkoutUrl = `${PAYMOB_BASE_URL}/unifiedcheckout/?publicKey=${encodeURIComponent(cfg.publicKey!)}&clientSecret=${encodeURIComponent(intention.client_secret)}`;
      return reply({ checkout_url: checkoutUrl, reference, amount: amountCents / 100 });
    } catch (e) {
      console.error("paymob-create-payment error:", e instanceof Error ? e.message : e);
      return reply({ error: "حدث خطأ غير متوقع، يرجى المحاولة مرة أخرى" }, 500);
    }
  });

// ---------------------------------------------------------------------------
// paymob-settings (admin only). Secret values are encrypted and never returned.
// ---------------------------------------------------------------------------
const last4 = (s: string) => s.slice(-4);
const cleanText = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const cleanId = (v: unknown): number | null | "invalid" => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : "invalid";
};

export const paymobSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const b = asBody(input);
    return { method: b.method === "POST" ? ("POST" as const) : ("GET" as const), body: asBody(b.body) };
  })
  .handler(async ({ data, context }): Promise<BackendResult> => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (isAdmin !== true) return reply({ error: "غير مصرح لك بهذه الصفحة" }, 403);
    const adminId = context.userId;

    const request = getRequest();
    const db = await serviceClient();
    const webhookUrl = `${siteOrigin(request)}/api/public/paymob-webhook`;

    const describe = async () => {
      const { data: settings } = await db.from("payment_gateway_settings").select("*").eq("id", 1).maybeSingle();
      const { data: secrets } = await db
        .from("payment_gateway_secrets")
        .select("mode, secret_key_last4, hmac_last4, secret_key_enc, hmac_secret_enc");
      const secretInfo: Record<string, unknown> = {};
      for (const mode of ["test", "live"]) {
        const row = ((secrets ?? []) as any[]).find((r) => r.mode === mode);
        secretInfo[mode] = {
          has_secret_key: Boolean(row?.secret_key_enc),
          has_hmac: Boolean(row?.hmac_secret_enc),
          secret_key_last4: row?.secret_key_last4 ?? null,
          hmac_last4: row?.hmac_last4 ?? null,
        };
      }
      return { settings, secrets: secretInfo, webhook_url: webhookUrl };
    };

    try {
      if (data.method === "GET") return reply(await describe());

      const body = data.body;
      const mode: PaymobMode = body.mode === "live" ? "live" : "test";
      const enabled = body.enabled === true;

      const update: Record<string, unknown> = { enabled, mode, updated_by: adminId, updated_at: new Date().toISOString() };
      for (const m of ["test", "live"] as const) {
        const publicKey = cleanText(body[`${m}_public_key`]);
        const secretKey = cleanText(body[`${m}_secret_key`]);
        const err = validatePaymobKeys(m, { publicKey, secretKey });
        if (err) return reply({ error: err }, 400);
        const card = cleanId(body[`${m}_card_integration_id`]);
        const wallet = cleanId(body[`${m}_wallet_integration_id`]);
        if (card === "invalid" || wallet === "invalid") return reply({ error: "رقم الـ Integration ID يجب أن يكون رقماً صحيحاً" }, 400);
        update[`${m}_public_key`] = publicKey;
        update[`${m}_card_integration_id`] = card;
        update[`${m}_wallet_integration_id`] = wallet;
      }

      for (const m of ["test", "live"] as const) {
        const secretKey = cleanText(body[`${m}_secret_key`]);
        const hmac = cleanText(body[`${m}_hmac_secret`]);
        if (!secretKey && !hmac) continue;
        const row: Record<string, unknown> = { mode: m, updated_at: new Date().toISOString() };
        if (secretKey) { row.secret_key_enc = await encryptSecret(secretKey); row.secret_key_last4 = last4(secretKey); }
        if (hmac) { row.hmac_secret_enc = await encryptSecret(hmac); row.hmac_last4 = last4(hmac); }
        const { error } = await db.from("payment_gateway_secrets").upsert(row as any, { onConflict: "mode" });
        if (error) throw error;
      }

      const { error: saveError } = await db.from("payment_gateway_settings").update({ ...update, enabled: false } as any).eq("id", 1);
      if (saveError) throw saveError;

      if (enabled) {
        const cfg = await loadConfig(db, mode);
        if (!isComplete(cfg)) {
          const label = mode === "live" ? "الحقيقي" : "التجريبي";
          return reply(
            {
              error: `لا يمكن التفعيل: بيانات الوضع ${label} ناقصة (Public Key و Secret Key و HMAC ورقم Integration واحد على الأقل). تم حفظ باقي البيانات والدفع الإلكتروني متوقف.`,
              saved: await describe(),
            },
            400,
          );
        }
        const { error } = await db.from("payment_gateway_settings").update({ enabled: true }).eq("id", 1);
        if (error) throw error;
      }

      return reply({ ok: true, ...(await describe()) });
    } catch (e) {
      console.error("paymob-settings error:", e instanceof Error ? e.message : e);
      return reply({ error: "حدث خطأ أثناء حفظ الإعدادات" }, 500);
    }
  });

// ---------------------------------------------------------------------------
// staff-setup (public): an invited staff member chooses their password.
// The account only gets its role after the email confirmation link is opened
// (database trigger claim_staff_invite). The reply is the same whether or not
// the email is invited, so it cannot be used to discover staff emails.
// ---------------------------------------------------------------------------
const SETUP_SENT = {
  ok: true,
  message: "إذا كان هذا البريد مسجلاً كموظف لدينا ستصلك رسالة تأكيد خلال دقائق. افتح الرابط في الرسالة ثم سجّل الدخول بكلمة المرور الجديدة.",
};

export const staffSetup = createServerFn({ method: "POST" })
  .validator(asBody)
  .handler(async ({ data }): Promise<BackendResult> => {
    try {
      const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
      const password = typeof data.password === "string" ? data.password : "";
      if (!email || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return reply({ error: "يرجى إدخال بريد إلكتروني صحيح" }, 400);
      }
      if (password.length < 8 || password.length > 128) {
        return reply({ error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل" }, 400);
      }

      const db = await serviceClient();
      const { data: invite } = await db
        .from("staff_invites")
        .select("email, claimed_at")
        .eq("email", email)
        .maybeSingle();
      if (!invite || (invite as any).claimed_at) return reply(SETUP_SENT);

      const url = process.env["SUPABASE_URL"]!;
      const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
      const { createClient } = await import("@supabase/supabase-js");
      const publicClient = createClient(url, key, {
        auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
        global: {
          fetch: (input, init) => {
            const headers = new Headers(init?.headers);
            if (headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
            headers.set("apikey", key);
            return fetch(input, { ...init, headers });
          },
        },
      });

      const origin = safeReturnOrigin(getRequest(), data.return_origin);
      const { error } = await publicClient.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: origin },
      });
      if (error) {
        const msg = error.message || "";
        if (/password/i.test(msg)) {
          return reply({ error: "كلمة المرور ضعيفة أو شائعة، اختر كلمة مرور أقوى" }, 400);
        }
        if (/rate|too many/i.test(msg)) {
          return reply({ error: "محاولات كثيرة، يرجى المحاولة بعد قليل" }, 429);
        }
        console.error("staff-setup signUp error:", msg);
        return reply({ error: "تعذر إرسال رسالة التأكيد، يرجى المحاولة لاحقاً" }, 500);
      }
      return reply(SETUP_SENT);
    } catch (e) {
      console.error("staff-setup error:", e instanceof Error ? e.message : e);
      return reply({ error: "حدث خطأ غير متوقع، يرجى المحاولة مرة أخرى" }, 500);
    }
  });

// ---------------------------------------------------------------------------
// ensure-offers-schema (staff/admin only): applies offers migration if DB URL is present
// ---------------------------------------------------------------------------
export const ensureOffersSchema = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(asBody)
  .handler(async ({ context }): Promise<BackendResult> => {
    try {
      const { data: isStaff } = await context.supabase.rpc("is_staff_or_admin", { _user_id: context.userId });
      if (isStaff !== true) return reply({ error: "Unauthorized" }, 403);
      const { tryApplyOffersMigration } = await import("@/lib/offersMigration.server");
      const result = await tryApplyOffersMigration();
      return reply(result);
    } catch {
      return reply({ ok: true, migrated: false });
    }
  });

// ---------------------------------------------------------------------------
// ensure-medical-videos-schema (staff/admin only)
// ---------------------------------------------------------------------------
export const ensureMedicalVideosSchema = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(asBody)
  .handler(async ({ context }): Promise<BackendResult> => {
    try {
      const { data: isStaff } = await context.supabase.rpc("is_staff_or_admin", { _user_id: context.userId });
      if (isStaff !== true) return reply({ error: "Unauthorized" }, 403);
      const { tryApplyMedicalVideosMigration } = await import("@/lib/medicalVideosMigration.server");
      const result = await tryApplyMedicalVideosMigration();
      return reply(result);
    } catch {
      return reply({ ok: true, migrated: false });
    }
  });

// ---------------------------------------------------------------------------
// get-medical-video-url (public for published+active, or staff with view permission)
// ---------------------------------------------------------------------------
export const getMedicalVideoUrl = createServerFn({ method: "POST" })
  .validator(asBody)
  .handler(async ({ data }): Promise<BackendResult> => {
    try {
      const videoId = typeof data?.videoId === "string" ? data.videoId.trim() : "";
      const authHeader = getRequestHeader("authorization");
      const { getSignedMedicalVideoUrlServer } = await import("@/lib/medicalVideosMigration.server");
      const res = await getSignedMedicalVideoUrlServer(videoId, authHeader);
      return reply(res.body, res.status);
    } catch {
      return reply({ error: "تعذر تحميل رابط الفيديو" }, 500);
    }
  });

// ---------------------------------------------------------------------------
// ensure-partners-schema (staff/admin only)
// ---------------------------------------------------------------------------
export const ensurePartnersSchema = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(asBody)
  .handler(async ({ context }): Promise<BackendResult> => {
    try {
      const { data: isStaff } = await context.supabase.rpc("is_staff_or_admin", { _user_id: context.userId });
      if (isStaff !== true) return reply({ error: "Unauthorized" }, 403);
      const { tryApplyPartnersMigration } = await import("@/lib/partnersMigration.server");
      const result = await tryApplyPartnersMigration();
      return reply(result);
    } catch {
      return reply({ ok: true, migrated: false });
    }
  });

// ---------------------------------------------------------------------------
// get-partner-document-url (authenticated authorized staff/admin only)
// ---------------------------------------------------------------------------
export const getPartnerDocumentUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(asBody)
  .handler(async ({ data, context }): Promise<BackendResult> => {
    try {
      const path = typeof data?.path === "string" ? data.path.trim() : "";
      const { getSignedPartnerDocumentUrlServer } = await import("@/lib/partnersMigration.server");
      const res = await getSignedPartnerDocumentUrlServer(path, context.userId);
      return reply(res.body, res.status);
    } catch {
      return reply({ error: "تعذر تحميل رابط المستند" }, 500);
    }
  });

// ---------------------------------------------------------------------------
// lookup-patient-bookings (public lookup by exact booking phone number only)
// Returns patient booking details, payment status, and booking history
// without exposing cancellation_token or unrelated bookings.
// ---------------------------------------------------------------------------
export const lookupPatientBookings = createServerFn({ method: "POST" })
  .validator(asBody)
  .handler(async ({ data }): Promise<BackendResult> => {
    try {
      const rawPhone = typeof data?.phone === "string" ? data.phone : "";
      const cleanPhone = rawPhone.replace(/\D/g, "").trim();
      if (!/^\d{11,15}$/.test(cleanPhone)) {
        return reply({ error: "يرجى إدخال رقم هاتف صحيح" }, 400);
      }

      const db = await serviceClient();
      const { data: rows, error } = await db
        .from("bookings")
        .select(
          "id, patient_id, patient_name, phone, phone2, patient_email, address, age, governorate, center, notes, booking_type, doctor_id, doctor_name, service, date, time, status, created_at, reminder_sent, reminder_type, contracting_company_id, contracting_docs, payment_method, payment_status",
        )
        .or(`phone.eq.${cleanPhone},phone2.eq.${cleanPhone}`)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("lookupPatientBookings error:", error);
        return reply({ error: "تعذر البحث عن الحجوزات حالياً" }, 500);
      }

      const list = Array.isArray(rows) ? (rows as Record<string, any>[]) : [];
      if (list.length === 0) {
        return reply({ bookings: [] });
      }

      const bookingIds = list.map((b) => String(b.id));
      const missingAgePatientIds = [
        ...new Set(
          list
            .filter((b) => (b.age === null || b.age === undefined) && b.patient_id)
            .map((b) => String(b.patient_id)),
        ),
      ];
      const companyIds = [
        ...new Set(
          list
            .map((b) => b.contracting_company_id)
            .filter((id): id is number => typeof id === "number" && Number.isFinite(id)),
        ),
      ];

      const [
        { data: instapayRows },
        { data: paymobRows },
        { data: billingRows },
        { data: paymentRows },
        { data: companyRows },
        { data: patientAgeRows },
      ] = await Promise.all([
        db
          .from("instapay_submissions" as any)
          .select("booking_id, booking_ref, amount_due, status, reason, created_at")
          .in("booking_id", bookingIds)
          .order("created_at", { ascending: false }),
        db
          .from("paymob_payments" as any)
          .select("booking_id, reference, amount_cents, status, created_at")
          .in("booking_id", bookingIds)
          .order("created_at", { ascending: false }),
        db
          .from("patient_billing_records" as any)
          .select(
            "booking_id, financial_status, final_amount_due, paid_amount, refunded_amount, remaining_balance, last_payment_method, updated_at",
          )
          .in("booking_id", bookingIds),
        db
          .from("payments")
          .select("booking_id, status, payment_type, payment_type_detail, amount, refunded_amount, created_at")
          .in("booking_id", bookingIds)
          .order("created_at", { ascending: false }),
        companyIds.length > 0
          ? db.from("contracting_companies").select("id, name").in("id", companyIds)
          : Promise.resolve({ data: [] as any[] }),
        missingAgePatientIds.length > 0
          ? db.from("patients" as any).select("id, age, date_of_birth").in("id", missingAgePatientIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      const instapayByBooking = new Map<string, Record<string, any>>();
      for (const row of (instapayRows ?? []) as Record<string, any>[]) {
        const key = String(row.booking_id);
        if (!instapayByBooking.has(key)) instapayByBooking.set(key, row);
      }

      const paymobByBooking = new Map<string, Record<string, any>>();
      for (const row of (paymobRows ?? []) as Record<string, any>[]) {
        const key = String(row.booking_id);
        if (!paymobByBooking.has(key)) paymobByBooking.set(key, row);
      }

      const billingByBooking = new Map<string, Record<string, any>>();
      for (const row of (billingRows ?? []) as Record<string, any>[]) {
        const key = String(row.booking_id);
        if (!billingByBooking.has(key)) billingByBooking.set(key, row);
      }

      const paymentsByBooking = new Map<string, Record<string, any>[]>();
      for (const row of (paymentRows ?? []) as Record<string, any>[]) {
        if (!row.booking_id) continue;
        const key = String(row.booking_id);
        const existing = paymentsByBooking.get(key) || [];
        existing.push(row);
        paymentsByBooking.set(key, existing);
      }

      const companyNameById = new Map<number, string>();
      for (const row of (companyRows ?? []) as Record<string, any>[]) {
        if (typeof row.id === "number" && typeof row.name === "string") {
          companyNameById.set(row.id, row.name);
        }
      }

      const patientAgeById = new Map<string, number>();
      const resolveAgeFromPatient = (dobRaw: unknown, ageRaw: unknown): number | undefined => {
        if (typeof dobRaw === "string") {
          const match = dobRaw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
          if (match) {
            const year = Number(match[1]);
            const month = Number(match[2]);
            const day = Number(match[3]);
            if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
              const now = new Date();
              let years = now.getFullYear() - year;
              const nowMonth = now.getMonth() + 1;
              if (nowMonth < month || (nowMonth === month && now.getDate() < day)) {
                years -= 1;
              }
              if (years >= 0 && years <= 130) return years;
            }
          }
        }
        if (ageRaw !== null && ageRaw !== undefined && ageRaw !== "" && Number.isFinite(Number(ageRaw))) {
          const rounded = Math.round(Number(ageRaw));
          if (rounded >= 0 && rounded <= 130) return rounded;
        }
        return undefined;
      };
      for (const row of (patientAgeRows ?? []) as Record<string, any>[]) {
        if (!row?.id) continue;
        const resolved = resolveAgeFromPatient(row.date_of_birth, row.age);
        if (resolved !== undefined) patientAgeById.set(String(row.id), resolved);
      }

      const bookings = list.map((b) => {
        const bookingId = String(b.id);
        const instapay = instapayByBooking.get(bookingId);
        const paymob = paymobByBooking.get(bookingId);
        const billing = billingByBooking.get(bookingId);
        const bookingPayments = paymentsByBooking.get(bookingId) || [];
        const reconciledPayment = reconcileBookingPaymentData({
          booking: b,
          instapay,
          paymob,
          billing,
          payments: bookingPayments,
        });
        const companyName =
          typeof b.contracting_company_id === "number"
            ? companyNameById.get(b.contracting_company_id)
            : undefined;
        return {
          id: parseInt(bookingId.slice(-8), 16) || Date.now(),
          databaseId: bookingId,
          patientName: b.patient_name,
          phone: b.phone,
          phone2: b.phone2 || undefined,
          patientEmail: b.patient_email || undefined,
          address: b.address || "",
          age: b.age ?? (b.patient_id ? patientAgeById.get(String(b.patient_id)) : undefined) ?? undefined,
          governorate: b.governorate || undefined,
          center: b.center || undefined,
          notes: b.notes || undefined,
          bookingType: b.booking_type || "cash",
          doctorId: b.doctor_id ? parseInt(String(b.doctor_id).slice(-8), 16) || 0 : 0,
          doctorName: b.doctor_name,
          service: b.service,
          date: b.date,
          time: b.time,
          status: b.status === "cancelled" ? "cancelled" : "confirmed",
          createdAt: b.created_at,
          reminderSent: !!b.reminder_sent,
          reminderType: b.reminder_type || undefined,
          contractingCompanyId: b.contracting_company_id ?? undefined,
          contractingCompanyName: companyName,
          contractingDocs: b.contracting_docs || undefined,
          locationId: b.location_id || undefined,
          locationName: b.location_name || undefined,
          locationAddress: b.location_address || undefined,
          locationGovernorate: b.location_governorate || undefined,
          locationCity: b.location_city || undefined,
          ...reconciledPayment,
        };
      });

      return reply({ bookings });
    } catch (error) {
      console.error("lookupPatientBookings unexpected error:", error);
      return reply({ error: "حدث خطأ غير متوقع" }, 500);
    }
  });

// ---------------------------------------------------------------------------
// ensure-clinic-erp-schema (staff/admin only)
// ---------------------------------------------------------------------------
export const ensureClinicErpSchema = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(asBody)
  .handler(async ({ context }): Promise<BackendResult> => {
    try {
      const { data: isStaff } = await context.supabase.rpc("is_staff_or_admin", {
        _user_id: context.userId,
      });
      if (isStaff !== true) return reply({ error: "Unauthorized" }, 403);
      const { tryApplyClinicErpMigration } = await import("@/lib/accountingMigration.server");
      const result = await tryApplyClinicErpMigration();
      return reply(result);
    } catch {
      return reply({ ok: true, migrated: false });
    }
  });

