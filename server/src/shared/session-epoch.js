// Every sign-in token carries the session epoch of its user. Bumping the epoch on the user row signs that
// user out everywhere at once; the device that asked for it gets a fresh token stamped with the new value.
// Password changes bump it too, on top of the password stamp, so the two mechanisms agree.
//
// This check fails closed. If the epoch cannot be read or is not a sane number, the session is refused:
// a security value nobody can read must never authenticate anyone.
export const tokenEpoch = payload => {
  const raw = payload?.ep;
  if (raw === undefined || raw === null) return 0; // tokens minted before the epoch existed
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? n : NaN;
};

export const userEpoch = user => {
  const n = Number(user?.sessionEpoch ?? 0);
  return Number.isSafeInteger(n) && n >= 0 ? n : NaN;
};

export const sessionEpochValid = (payload, user) => {
  if (!user) return false; // no user row: never valid
  const fromToken = tokenEpoch(payload), fromUser = userEpoch(user);
  if (!Number.isSafeInteger(fromToken) || !Number.isSafeInteger(fromUser)) return false;
  return fromToken === fromUser;
};

// Loaded lazily so the pure checks above can be imported without a database connection.
export const ensureSessionEpochSchema = async () => {
  const { sequelize } = await import('../config/db.js');
  await sequelize.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS "sessionEpoch" integer NOT NULL DEFAULT 0');
};
