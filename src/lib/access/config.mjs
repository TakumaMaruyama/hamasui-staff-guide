export function databaseUrl() {
  const url = process.env.DATABASE_URL;
  if (!url || !["postgres:", "postgresql:"].includes(new URL(url).protocol)) throw new Error("Invalid database configuration");
  return url;
}

export function accessConfig() {
  const password = process.env.GUIDE_ADMIN_PASSWORD;
  const database = databaseUrl();
  const origin = process.env.GUIDE_ORIGIN ?? "https://hamasui-staff-guide.replit.app";
  if (!password || [...password].length < 16 || password.trim() !== password
    || Buffer.byteLength(password) > 512 || !database || !origin) {
    throw new Error("Missing or invalid access configuration");
  }
  const url = new URL(origin);
  if (url.origin !== origin || (url.protocol !== "https:"
    && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)))) {
    throw new Error("Invalid guide origin");
  }
  return { password, database, origin, secure: url.protocol === "https:" };
}
