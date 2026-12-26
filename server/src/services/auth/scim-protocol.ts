// SCIM 2.0 request and response shapes. Pure, so they are easy to test.

export type ScimChange = { userName?: string; externalId?: string; active?: boolean };

const asBoolean = (value: unknown) => {
  const text = String(value).toLowerCase();
  return text === "true" ? true : text === "false" ? false : undefined;
};

/** Reads the attributes we keep from a User resource or a partial one. */
export function readResource(body: Record<string, unknown>): ScimChange {
  const change: ScimChange = {};
  if (typeof body.userName === "string") change.userName = body.userName.trim().toLowerCase();
  if (typeof body.externalId === "string") change.externalId = body.externalId;
  const active = body.active === undefined ? undefined : asBoolean(body.active);
  if (active !== undefined) change.active = active;
  return change;
}

/** A PatchOp body. Entra sends "Replace" and the string "False", so both are accepted. */
export function readPatch(body: { Operations?: unknown }): ScimChange {
  let change: ScimChange = {};
  for (const operation of Array.isArray(body.Operations) ? body.Operations : []) {
    const { op, path, value } = (operation ?? {}) as { op?: string; path?: string; value?: unknown };
    if (!["add", "replace"].includes(String(op).toLowerCase())) continue;
    const resource = path ? { [path]: value } : ((value ?? {}) as Record<string, unknown>);
    change = { ...change, ...readResource(resource) };
  }
  return change;
}

/** The only filter identity providers need to find a user: userName or externalId equals a value. */
export function readFilter(filter: unknown): { userName: string } | { externalId: string } | null {
  const match = typeof filter === "string" ? /^\s*(userName|externalId)\s+eq\s+"([^"]*)"\s*$/i.exec(filter) : null;
  if (!match) return null;
  return match[1]!.toLowerCase() === "username" ? { userName: match[2]!.toLowerCase() } : { externalId: match[2]! };
}

export function userResource(row: { id: string; userName: string; externalId: string | null; active: boolean }) {
  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
    id: row.id,
    userName: row.userName,
    ...(row.externalId ? { externalId: row.externalId } : {}),
    active: row.active,
    meta: { resourceType: "User" },
  };
}
