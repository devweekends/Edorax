import type { Request, Response } from "express";
import { created, ok } from "../utils/responses.js";
import { BadRequestError } from "../utils/errors.js";
import * as builder from "../services/ai-builder/service.js";
import { resolveBuilderScope } from "../services/ai-builder/scope.js";

// Every handler resolves the scope from the signed-in user first. Nothing here reads an org id from the request.
const scopeOf = (req: Request) => resolveBuilderScope(req.user!);
const param = (req: Request, name: string) => String(req.params[name]);

export async function status(req: Request, res: Response) {
  ok(res, await builder.builderStatus(req.user!));
}

export async function addSources(req: Request, res: Response) {
  const scope = await scopeOf(req);
  const contentType = String(req.headers["content-type"] ?? "");
  if (/^multipart\/form-data/i.test(contentType)) {
    const length = req.headers["content-length"] ? Number(req.headers["content-length"]) : undefined;
    if (length === undefined) throw new BadRequestError("Send the files with a content length.");
    return created(res, await builder.uploadSourceFiles(scope, req, contentType, length));
  }
  created(res, await builder.addSources(scope, req.body, req.user!));
}

export async function listSourceSets(req: Request, res: Response) {
  ok(res, await builder.listSourceSets(await scopeOf(req)));
}

export async function listKnowledgeBases(req: Request, res: Response) {
  ok(res, await builder.listKnowledgeBases(await scopeOf(req)));
}

export async function startIntake(req: Request, res: Response) {
  created(res, await builder.startIntake(await scopeOf(req), req.user!, req.body));
}

export async function getIntake(req: Request, res: Response) {
  ok(res, await builder.getIntake(await scopeOf(req), param(req, "id")));
}

export async function sendIntakeMessage(req: Request, res: Response) {
  ok(res, await builder.sendIntakeMessage(await scopeOf(req), param(req, "id"), req.body.text));
}

export async function launchIntake(req: Request, res: Response) {
  created(res, await builder.launchIntake(await scopeOf(req), req.user!, param(req, "id"), req.body));
}

export async function cancelIntake(req: Request, res: Response) {
  ok(res, await builder.cancelIntake(await scopeOf(req), param(req, "id")));
}

export async function listRuns(req: Request, res: Response) {
  ok(res, await builder.listRuns(await scopeOf(req)));
}

export async function getRun(req: Request, res: Response) {
  ok(res, await builder.getRun(await scopeOf(req), param(req, "id")));
}

export async function listGates(req: Request, res: Response) {
  ok(res, await builder.listGates(await scopeOf(req), param(req, "id")));
}

export async function listEvents(req: Request, res: Response) {
  const { after } = req.query as unknown as { after: number };
  ok(res, await builder.listEvents(await scopeOf(req), param(req, "id"), after));
}

export async function listCosts(req: Request, res: Response) {
  ok(res, await builder.listCosts(await scopeOf(req), param(req, "id")));
}

export async function readArtifact(req: Request, res: Response) {
  const { path } = req.query as unknown as { path: string };
  ok(res, await builder.readArtifact(await scopeOf(req), param(req, "id"), path));
}

export async function decideGate(req: Request, res: Response) {
  ok(res, await builder.decideGate(await scopeOf(req), req.user!, param(req, "id"), param(req, "gateId"), req.body));
}

export async function cancelRun(req: Request, res: Response) {
  ok(res, await builder.cancelRun(await scopeOf(req), param(req, "id")));
}

export async function importRun(req: Request, res: Response) {
  created(res, await builder.importFinishedRun(await scopeOf(req), req.user!, param(req, "id")));
}
