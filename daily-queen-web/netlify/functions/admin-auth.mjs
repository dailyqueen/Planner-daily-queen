import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

const STORE_NAME = "daily-queen-cms";
const AUTH_KEY = "admin-auth";

function defaultPasscodeHash() {
  return crypto.createHash("sha256").update("DQ_SALT_V2::1234", "utf8").digest("hex");
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate"
    }
  });
}

async function getOrInitAuthRecord(store) {
  const existing = await store.get(AUTH_KEY, { type: "json", consistency: "strong" });
  if (existing && existing.passcodeHash) {
    return existing;
  }
  const initial = {
    passcodeHash: defaultPasscodeHash(),
    isDefaultPasscode: true,
    failedAttempts: 0,
    lockedUntil: 0,
    updatedAt: new Date().toISOString()
  };
  await store.setJSON(AUTH_KEY, initial);
  return initial;
}

export default async (req) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed" }, 405);
  }

  try {
    const store = getStore({ name: STORE_NAME, consistency: "strong" });
    const body = await req.json();
    const action = body?.action;
    const rec = await getOrInitAuthRecord(store);

    if (action === "status") {
      return jsonResponse({
        ok: true,
        cloudEnabled: true,
        isDefaultPasscode: Boolean(rec.isDefaultPasscode)
      });
    }

    if (action === "login") {
      const now = Date.now();
      if (rec.lockedUntil && now < rec.lockedUntil) {
        const waitSec = Math.ceil((rec.lockedUntil - now) / 1000);
        return jsonResponse({ ok: false, error: `กรอกรหัสผิดเกินกำหนด กรุณารออีก ${waitSec} วินาที` }, 429);
      }

      const inputHash = String(body?.passcodeHash || "").trim();
      if (inputHash && inputHash === rec.passcodeHash) {
        rec.failedAttempts = 0;
        rec.lockedUntil = 0;
        await store.setJSON(AUTH_KEY, rec);
        return jsonResponse({
          ok: true,
          isDefaultPasscode: Boolean(rec.isDefaultPasscode)
        });
      } else {
        rec.failedAttempts = (rec.failedAttempts || 0) + 1;
        if (rec.failedAttempts >= 5) {
          rec.lockedUntil = now + 30 * 1000;
          rec.failedAttempts = 0;
          await store.setJSON(AUTH_KEY, rec);
          return jsonResponse({ ok: false, error: "กรอกรหัสผิดครบ 5 ครั้ง ระบบล็อกชั่วคราว 30 วินาที" }, 429);
        }
        await store.setJSON(AUTH_KEY, rec);
        return jsonResponse(
          { ok: false, error: `รหัสผ่านไม่ถูกต้อง (เหลือโอกาสอีก ${5 - rec.failedAttempts} ครั้ง)` },
          401
        );
      }
    }

    if (action === "change-passcode") {
      const currentHash = String(body?.currentPasscodeHash || "").trim();
      const newHash = String(body?.newPasscodeHash || "").trim();
      if (!currentHash || currentHash !== rec.passcodeHash) {
        return jsonResponse({ ok: false, error: "รหัสผ่านปัจจุบันไม่ถูกต้อง" }, 401);
      }
      if (!newHash || newHash.length !== 64) {
        return jsonResponse({ ok: false, error: "รูปแบบรหัสผ่านใหม่ไม่ถูกต้อง" }, 400);
      }
      rec.passcodeHash = newHash;
      rec.isDefaultPasscode = newHash === defaultPasscodeHash();
      rec.failedAttempts = 0;
      rec.lockedUntil = 0;
      rec.updatedAt = new Date().toISOString();
      await store.setJSON(AUTH_KEY, rec);
      return jsonResponse({ ok: true, isDefaultPasscode: rec.isDefaultPasscode });
    }

    return jsonResponse({ ok: false, error: "ไม่รู้จักคำสั่งที่ร้องขอ" }, 400);
  } catch (err) {
    return jsonResponse({ ok: false, error: "เกิดข้อผิดพลาดฝั่งเซิร์ฟเวอร์", detail: String(err.message || err) }, 500);
  }
};

export const config = {
  path: "/api/admin-auth"
};
