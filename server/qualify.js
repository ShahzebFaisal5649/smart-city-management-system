// The database is shared with other apps, so every table lives in the "city" schema. Names are
// qualified here because a pooled connection cannot rely on a session search_path.
const TABLE_REF = /\b(from|join|into|update|references|table if not exists|alter table)\s+(users|sessions|requests|events|rate_limits|photos|supports|invites)\b/gi;
export const qualify = (sql) => sql.replace(TABLE_REF, "$1 city.$2");

export function inCitySchema(db) {
  let ready;
  return {
    async query(sql, params) {
      ready ??= db.query("create schema if not exists city").catch((error) => { ready = null; throw error; });
      await ready;
      return db.query(qualify(sql), params);
    },
  };
}
