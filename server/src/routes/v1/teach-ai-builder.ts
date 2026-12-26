import { Router } from "express";
import { validate, validateBody, validateParams } from "../../middlewares/validate.js";
import { requireZipImport } from "../../middlewares/require-zip-import.js";
import * as controller from "../../controllers/ai-builder.js";
import {
  builderArtifactQuery, builderEventsQuery, builderGateBody, builderGateParams, builderIdParams, builderIntakeBody,
  builderLaunchBody, builderMessageBody, builderSourcesBody,
} from "../../validations/ai-builder.js";

// The AI course builder. Mounted inside the instructor router, so authenticate, requireVerified and
// requireInstructor have already run. Only the calls listed here reach the course engine.
const router = Router();

router.get("/status", controller.status);

router.get("/sources", controller.listSourceSets);
// Files arrive as multipart and are streamed on; links and pasted text arrive as JSON.
router.post("/sources", (req, res, next) => {
  if (/^multipart\/form-data/i.test(String(req.headers["content-type"] ?? ""))) return next();
  return validateBody(builderSourcesBody)(req, res, next);
}, controller.addSources);
router.get("/knowledge", controller.listKnowledgeBases);

router.post("/intake", validateBody(builderIntakeBody), controller.startIntake);
router.get("/intake/:id", validateParams(builderIdParams), controller.getIntake);
router.post("/intake/:id/messages", validate({ params: builderIdParams, body: builderMessageBody }), controller.sendIntakeMessage);
router.post("/intake/:id/launch", validate({ params: builderIdParams, body: builderLaunchBody }), controller.launchIntake);
router.post("/intake/:id/cancel", validateParams(builderIdParams), controller.cancelIntake);

router.get("/runs", controller.listRuns);
router.get("/runs/:id", validateParams(builderIdParams), controller.getRun);
router.get("/runs/:id/gates", validateParams(builderIdParams), controller.listGates);
router.post("/runs/:id/gates/:gateId", validate({ params: builderGateParams, body: builderGateBody }), controller.decideGate);
router.get("/runs/:id/events", validate({ params: builderIdParams, query: builderEventsQuery }), controller.listEvents);
router.get("/runs/:id/costs", validateParams(builderIdParams), controller.listCosts);
router.get("/runs/:id/artifact", validate({ params: builderIdParams, query: builderArtifactQuery }), controller.readArtifact);
router.post("/runs/:id/cancel", validateParams(builderIdParams), controller.cancelRun);
router.post("/runs/:id/import", requireZipImport, validateParams(builderIdParams), controller.importRun);

export default router;
