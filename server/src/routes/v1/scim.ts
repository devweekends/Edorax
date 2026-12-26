import express, { Router, type NextFunction, type Request, type Response } from "express";
import type { SsoConnection } from "../../generated/prisma/index.js";
import { prisma } from "../../db/prisma.js";
import * as scim from "../../services/auth/scim.js";
import { readFilter, readPatch, readResource, userResource } from "../../services/auth/scim-protocol.js";

// SCIM 2.0 Users endpoint. Authenticated by the organization's bearer token, not a session.
const router = Router();

const send = (res: Response, status: number, body: unknown) => res.status(status).type("application/scim+json").send(JSON.stringify(body));
const connectionOf = (res: Response) => res.locals.connection as SsoConnection;
const idOf = (req: Request) => req.params.id as string;
const list = (resources: unknown[], total = resources.length, startIndex = 1) => ({
  schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
  totalResults: total,
  startIndex,
  itemsPerPage: resources.length,
  Resources: resources,
});

router.use(async (req, res, next) => {
  res.locals.connection = await scim.authenticateScim(req.headers.authorization);
  next();
});
router.use(express.json({ type: "application/scim+json", limit: "256kb" }));

router.get("/ServiceProviderConfig", (_req, res) => {
  send(res, 200, {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 100 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer token", description: "Organization SCIM token" }],
  });
});

router.get("/Users", async (req, res) => {
  const filter = req.query.filter === undefined ? {} : readFilter(req.query.filter);
  if (!filter) throw new scim.ScimError(400, "Unsupported filter", "invalidFilter");
  const where = { ...filter, connectionId: connectionOf(res).id };
  const startIndex = Math.max(1, Math.trunc(Number(req.query.startIndex)) || 1);
  const count = Math.min(100, Math.max(0, Math.trunc(Number(req.query.count ?? 100)) || 0));
  const [total, rows] = await Promise.all([
    prisma.scimUser.count({ where }),
    prisma.scimUser.findMany({ where, orderBy: { createdAt: "asc" }, skip: startIndex - 1, take: count }),
  ]);
  send(res, 200, list(rows.map(userResource), total, startIndex));
});

router.get("/Users/:id", async (req, res) => {
  send(res, 200, userResource(await scim.findScimUser(connectionOf(res), idOf(req))));
});
router.post("/Users", async (req, res) => {
  send(res, 201, userResource(await scim.createScimUser(connectionOf(res), readResource(req.body ?? {}))));
});
router.put("/Users/:id", async (req, res) => {
  send(res, 200, userResource(await scim.updateScimUser(connectionOf(res), idOf(req), readResource(req.body ?? {}))));
});
router.patch("/Users/:id", async (req, res) => {
  send(res, 200, userResource(await scim.updateScimUser(connectionOf(res), idOf(req), readPatch(req.body ?? {}))));
});
router.delete("/Users/:id", async (req, res) => {
  await scim.deactivateScimUser(connectionOf(res), idOf(req));
  res.status(204).end();
});

router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
  const duplicate = (error as { code?: string }).code === "P2002";
  if (!(error instanceof scim.ScimError) && !duplicate) return next(error);
  const known = duplicate ? new scim.ScimError(409, "User already exists", "uniqueness") : (error as scim.ScimError);
  send(res, known.status, {
    schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
    status: String(known.status),
    detail: known.message,
    ...(known.scimType ? { scimType: known.scimType } : {}),
  });
});

export default router;
