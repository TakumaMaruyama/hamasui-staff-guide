import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { database } from "./database";
import { adminHash, cookie, digest, newToken, tokenPattern } from "./session";

export class InvalidAction extends Error {}
export class StaffChanged extends Error {}

async function transaction<T>(run: (client: PoolClient) => Promise<T>) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function register(token: string, headers: Headers) {
  if (!tokenPattern.test(token)) throw new InvalidAction();
  const device = newToken();
  return transaction(async db => {
    // All account changes lock the staff row first. A concurrent stop either
    // prevents registration or revokes the device created by this transaction.
    const staff = await db.query(`
      SELECT s.id FROM guide_staff s JOIN guide_invites i ON s.id = i.staff_id
      WHERE i.token_hash = $1 AND s.active FOR UPDATE OF s`, [digest(token)]);
    if (!staff.rowCount) throw new InvalidAction();
    const invite = await db.query(`
      UPDATE guide_invites SET used_at = now()
      WHERE token_hash = $1 AND expires_at > clock_timestamp() AND used_at IS NULL
        AND revoked_at IS NULL RETURNING id`, [digest(token)]);
    if (!invite.rowCount) throw new InvalidAction();
    const oldDevice = cookie(headers, "staff");
    if (oldDevice) {
      await db.query("UPDATE guide_devices SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL",
        [digest(oldDevice)]);
    }
    await db.query("INSERT INTO guide_devices(id, invite_id, token_hash) VALUES ($1, $2, $3)",
      [randomUUID(), invite.rows[0].id, digest(device)]);
    return device;
  });
}

export type Staff = { id: string; name: string; active: boolean };
export type Device = { id: string; staff: string; name: string; lastSeen: string; active: boolean };
export type Invite = { id: string; staff: string; name: string; expires: string };

export async function accounts() {
  const db = database();
  const [staff, devices, invites] = await Promise.all([
    db.query<Staff>("SELECT id, display_name AS name, active FROM guide_staff ORDER BY created_at, id"),
    db.query<Device>(`
      SELECT d.id, i.staff_id AS staff, i.device_name AS name, d.last_seen AS "lastSeen",
        d.revoked_at IS NULL AND d.expires_at > now() AND s.active AS active
      FROM guide_devices d JOIN guide_invites i ON d.invite_id = i.id
      JOIN guide_staff s ON i.staff_id = s.id ORDER BY d.last_seen DESC`),
    db.query<Invite>(`
      SELECT id, staff_id AS staff, device_name AS name, expires_at AS expires
      FROM guide_invites WHERE revoked_at IS NULL AND used_at IS NULL AND expires_at > now()
      ORDER BY expires_at DESC`),
  ]);
  return { staff: staff.rows, devices: devices.rows, invites: invites.rows };
}

function name(value: unknown) {
  if (typeof value !== "string" || !value.trim() || [...value.trim()].length > 40
    || /[\p{Cc}\p{Cf}]/u.test(value)) throw new InvalidAction();
  return value.trim();
}

function id(value: unknown) {
  if (typeof value !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)) throw new InvalidAction();
  return value;
}

export async function manage(headers: Headers, input: Record<string, unknown>) {
  const session = cookie(headers, "admin");
  if (!session) throw new InvalidAction();
  return transaction(async db => {
    const auth = await db.query(`
      SELECT 1 FROM guide_admin_sessions WHERE token_hash = $1 AND expires_at > clock_timestamp() FOR UPDATE`,
    [adminHash(session)]);
    if (!auth.rowCount) throw new InvalidAction();
    if (input.action === "logout") {
      await db.query("DELETE FROM guide_admin_sessions WHERE token_hash = $1", [adminHash(session)]);
      return {};
    }
    if (input.action === "add") {
      await db.query("INSERT INTO guide_staff(id, display_name) VALUES ($1, $2)", [randomUUID(), name(input.name)]);
      return {};
    }
    const staff = id(input.staff);
    const account = await db.query<{ active: boolean; display_name: string }>(
      "SELECT active, display_name FROM guide_staff WHERE id = $1 FOR UPDATE", [staff]);
    if (input.action === "delete") {
      if (input.confirm !== true || typeof input.name !== "string" || name(input.name) !== input.name
        || Object.keys(input).some(key => !["action", "staff", "name", "confirm"].includes(key))) {
        throw new InvalidAction();
      }
      if (!account.rowCount || account.rows[0].display_name !== input.name) throw new StaffChanged();
      // Keep the existing account lock through all three deletions. Devices
      // refer to invitations, so remove them before their parent rows.
      await db.query(`
        DELETE FROM guide_devices WHERE invite_id IN (SELECT id FROM guide_invites WHERE staff_id = $1)`, [staff]);
      await db.query("DELETE FROM guide_invites WHERE staff_id = $1", [staff]);
      const removed = await db.query("DELETE FROM guide_staff WHERE id = $1", [staff]);
      if (removed.rowCount !== 1) throw new StaffChanged();
      return {};
    }
    if (!account.rowCount) throw new InvalidAction();
    if (input.action === "rename") {
      await db.query("UPDATE guide_staff SET display_name = $2 WHERE id = $1", [staff, name(input.name)]);
      return {};
    }
    if (input.action === "resume" && !account.rows[0].active) {
      await db.query("UPDATE guide_staff SET active = true WHERE id = $1", [staff]);
      return {};
    }
    if (!account.rows[0].active) throw new InvalidAction();
    if (input.action === "stop") {
      await db.query("UPDATE guide_staff SET active = false WHERE id = $1", [staff]);
      await db.query(`
        UPDATE guide_devices SET revoked_at = now() WHERE revoked_at IS NULL
          AND invite_id IN (SELECT id FROM guide_invites WHERE staff_id = $1)`, [staff]);
      await db.query(`
        UPDATE guide_invites SET revoked_at = now() WHERE staff_id = $1
          AND used_at IS NULL AND revoked_at IS NULL`, [staff]);
      return {};
    }
    if (input.action === "disable") {
      const result = await db.query(`
        UPDATE guide_devices SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL
          AND invite_id IN (SELECT id FROM guide_invites WHERE staff_id = $2)`, [id(input.id), staff]);
      if (!result.rowCount) throw new InvalidAction();
      return {};
    }
    let deviceName: string;
    if (input.action === "cancel" || input.action === "reissue") {
      const result = await db.query(`
        UPDATE guide_invites SET revoked_at = now() WHERE id = $1 AND staff_id = $2
          AND used_at IS NULL AND revoked_at IS NULL RETURNING device_name`, [id(input.id), staff]);
      if (!result.rowCount) throw new InvalidAction();
      if (input.action === "cancel") return {};
      deviceName = result.rows[0].device_name;
    } else if (input.action === "issue") {
      // The staff row is locked through the insert. Include the entire history
      // so even cancelled and expired numbers stay reserved for this staff member.
      const next = await db.query<{ device_name: string }>(`
        SELECT '端末' || (COALESCE(MAX(substring(normalize(device_name, NFKC)
          FROM '^端末 *([0-9]+)$')::numeric), 0) + 1)::text AS device_name
        FROM guide_invites WHERE staff_id = $1`, [staff]);
      deviceName = next.rows[0].device_name;
    } else {
      throw new InvalidAction();
    }
    const token = newToken();
    const issued = await db.query(`
      INSERT INTO guide_invites(id, staff_id, device_name, token_hash) VALUES ($1, $2, $3, $4)
      RETURNING expires_at AS expires`, [randomUUID(), staff, deviceName, digest(token)]);
    return { token, expires: issued.rows[0].expires, staffName: account.rows[0].display_name, deviceName };
  });
}
