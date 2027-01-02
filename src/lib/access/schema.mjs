// Applied only to the selected environment. Never seed accounts or copy sessions.
export const schema = `
  SELECT pg_advisory_xact_lock(693210904);
  CREATE TABLE IF NOT EXISTS guide_access_version (
    version integer PRIMARY KEY CHECK (version = 1)
  );
  CREATE TABLE IF NOT EXISTS guide_staff (
    id uuid PRIMARY KEY,
    display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 40),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS guide_invites (
    id uuid PRIMARY KEY,
    staff_id uuid NOT NULL REFERENCES guide_staff(id),
    device_name text NOT NULL CHECK (char_length(device_name) BETWEEN 1 AND 40),
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
    used_at timestamptz,
    revoked_at timestamptz
  );
  CREATE INDEX IF NOT EXISTS guide_invites_staff ON guide_invites(staff_id);
  CREATE TABLE IF NOT EXISTS guide_devices (
    id uuid PRIMARY KEY,
    invite_id uuid NOT NULL UNIQUE REFERENCES guide_invites(id),
    token_hash text NOT NULL UNIQUE,
    last_seen timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '400 days'),
    revoked_at timestamptz
  );
  CREATE TABLE IF NOT EXISTS guide_admin_sessions (
    token_hash text PRIMARY KEY,
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '8 hours')
  );
  CREATE TABLE IF NOT EXISTS guide_login_limits (
    bucket timestamptz NOT NULL,
    source text NOT NULL,
    attempts integer NOT NULL,
    PRIMARY KEY (bucket, source)
  );
  INSERT INTO guide_access_version(version) VALUES (1) ON CONFLICT DO NOTHING;
`;
