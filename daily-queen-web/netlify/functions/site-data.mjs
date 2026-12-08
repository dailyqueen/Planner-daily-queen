import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

const STORE_NAME = "daily-queen-cms";
const SITE_DATA_KEY = "site-data";
const AUTH_KEY = "admin-auth";

function defaultPasscodeHash() {
  return crypto.createHash("sha256").update("DQ_SALT_V2::1234", "utf8").digest("hex");
}

async function getStoredAuthHash(store) {
  const rec = await store.get(AUTH_KEY, { type: "json", consistency: "strong" });
  if (rec && rec.passcodeHash) return rec.passcodeHash;
  return defaultPasscodeHash();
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

export default async (req) => {
  const store = getStore({ name: STORE_NAME, consistency: "strong" });

  // GET /api/site-data -> Public read (used by website & Feel Planner for live auto-refresh)
  if (req.method === "GET") {
    try {
      const record = await store.get(SITE_DATA_KEY, { type: "json", consistency: "strong" });
      if (!record) {
        return jsonResponse({
          cloudEnabled: true,
          siteData: null,
          version: 0,
          updatedAt: null
        });
      }
      return jsonResponse({
        cloudEnabled: true,
        siteData: record.siteData || null,
        version: Number(record.version || 1),
        updatedAt: record.updatedAt || null
      });
    } catch (err) {
      return jsonResponse({ error: "ไม่สามารถโหลดข้อมูลจากคลาวด์ได้", detail: String(err.message || err) }, 500);
    }
  }

  // PUT /api/site-data -> Admin-only write
  if (req.method === "PUT") {
    try {
      const providedHash = (req.headers.get("x-admin-passcode-hash") || "").trim();
      const expectedHash = await getStoredAuthHash(store);

      if (!providedHash || providedHash !== expectedHash) {
        return jsonResponse({ ok: false, error: "ไม่มีสิทธิ์เข้าถึง กรุณาเข้าสู่ระบบแอดมินใหม่" }, 401);
      }

      const body = await req.json();
      if (!body || !body.siteData || typeof body.siteData !== "object") {
        return jsonResponse({ ok: false, error: "รูปแบบข้อมูลไม่ถูกต้อง" }, 400);
      }

      const existing = await store.get(SITE_DATA_KEY, { type: "json", consistency: "strong" });
      const nextVersion = Number(existing?.version || 0) + 1;
      const updatedAt = new Date().toISOString();

      await store.setJSON(SITE_DATA_KEY, {
        siteData: body.siteData,
        version: nextVersion,
        updatedAt
      });

      return jsonResponse({
        ok: true,
        version: nextVersion,
        updatedAt
      });
    } catch (err) {
      return jsonResponse({ ok: false, error: "ไม่สามารถบันทึกข้อมูลขึ้นคลาวด์ได้", detail: String(err.message || err) }, 500);
    }
  }

  return jsonResponse({ error: "Method Not Allowed" }, 405);
};

export const config = {
  path: "/api/site-data"
};
