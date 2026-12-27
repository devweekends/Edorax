import type { Request, Response } from "express";
import type {
  StartVoiceSessionInput,
  VoiceLiveTokenInput,
  VoiceSyncTurnsInput,
  VoiceTranscribeInput,
  VoiceTtsInput,
  VoiceTurnInput,
} from "../shared/voice/schema.js";
import { mintVoiceLiveToken, syncVoiceLiveTurns } from "../services/ai/voice/live.js";
import {
  abandonVoiceSession,
  finishVoiceSession,
  getVoiceSession,
  getVoiceStatus,
  listRecentVoiceSessions,
  startVoiceSession,
  submitVoiceTurn,
} from "../services/ai/voice/service.js";
import { transcribeVoiceAudio } from "../services/ai/voice/stt.js";
import { synthesizeVoiceSpeech } from "../services/ai/voice/tts.js";
import { normalizeError, publicMessage } from "../middlewares/error-handler.js";
import { created, ok } from "../utils/responses.js";
import type { ListVoiceSessionsQuery } from "../validations/voice.js";

// GET /api/v1/voice/status
export async function status(req: Request, res: Response) {
  ok(res, await getVoiceStatus(req.user!.id));
}

// GET /api/v1/voice/sessions
export async function listSessions(req: Request, res: Response) {
  const query = req.query as unknown as ListVoiceSessionsQuery;
  const sessions = await listRecentVoiceSessions(req.user!, query);
  ok(res, { sessions });
}

// POST /api/v1/voice/sessions
export async function createSession(req: Request, res: Response) {
  const body = req.body as StartVoiceSessionInput;
  const session = await startVoiceSession(req.user!, body);
  created(res, { session });
}

// GET /api/v1/voice/sessions/:sessionId
export async function getSession(req: Request, res: Response) {
  const session = await getVoiceSession(req.user!, req.params.sessionId as string);
  ok(res, { session });
}

// POST /api/v1/voice/sessions/:sessionId/turn
export async function sendTurn(req: Request, res: Response) {
  const body = req.body as VoiceTurnInput;
  const sessionId = req.params.sessionId as string;

  if (!body.stream) {
    const session = await submitVoiceTurn(req.user!, sessionId, body);
    ok(res, { session });
    return;
  }

  let headersSent = false;
  const writeEvent = (payload: unknown) => {
    if (!headersSent) {
      headersSent = true;
      res.status(200);
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();
    }
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    await submitVoiceTurn(req.user!, sessionId, body, writeEvent);
    if (headersSent) res.end();
  } catch (error) {
    if (!headersSent) throw error;
    const appError = normalizeError(error);
    writeEvent({ type: "error", code: appError.code, message: publicMessage(appError) });
    res.end();
  }
}

// POST /api/v1/voice/sessions/:sessionId/finish
export async function finishSession(req: Request, res: Response) {
  const session = await finishVoiceSession(req.user!, req.params.sessionId as string);
  ok(res, { session });
}

// POST /api/v1/voice/sessions/:sessionId/abandon
export async function abandonSession(req: Request, res: Response) {
  const session = await abandonVoiceSession(req.user!, req.params.sessionId as string);
  ok(res, { session });
}

// POST /api/v1/voice/tts
export async function synthesizeTts(req: Request, res: Response) {
  const body = req.body as VoiceTtsInput;
  const { audio, contentType } = await synthesizeVoiceSpeech(req.user!.id, body.text, {
    voiceName: body.voiceName,
    model: body.model,
  });
  res.status(200);
  res.setHeader("Content-Type", contentType);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(audio);
}

// POST /api/v1/voice/transcribe
export async function transcribeAudio(req: Request, res: Response) {
  const body = req.body as VoiceTranscribeInput;
  const result = await transcribeVoiceAudio(req.user!.id, body);
  ok(res, result);
}

// POST /api/v1/voice/sessions/:sessionId/live-token
export async function issueLiveToken(req: Request, res: Response) {
  const sessionId = req.params.sessionId as string;
  const body = (req.body ?? {}) as VoiceLiveTokenInput;
  const token = await mintVoiceLiveToken(req.user!, sessionId, body);
  ok(res, token);
}

// POST /api/v1/voice/sessions/:sessionId/sync
export async function syncLiveTurns(req: Request, res: Response) {
  const sessionId = req.params.sessionId as string;
  const body = req.body as VoiceSyncTurnsInput;
  const session = await syncVoiceLiveTurns(req.user!, sessionId, body);
  ok(res, { session });
}
