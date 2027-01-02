import { refundUnusedInterview } from "./funding.js";
import { randomUUID } from "node:crypto";
import { prisma } from "../../../db/prisma.js";
import type { AiInterviewSession } from "../../../generated/prisma/index.js";
import type { AudioPacket, VoiceFrame } from "../../../shared/api/interviews.js";
import { AiInterviewTranscriptSchema, type AiInterviewTurn } from "../../../shared/blocks/ai-interview/schema.js";
import { AppError, ConflictError } from "../../../utils/errors.js";
import { logger } from "../../../utils/logger.js";
import { ActivityClock, graceMs } from "./activity.js";
import { attemptView, closeAttempt, deadline, ownedAttempt } from "./attempts.js";
import { connectGemini, liveEvent } from "./gemini.js";

const calls = new Map<string, Relay>();
const closingCalls = new Map<string, Promise<void>>();
const leaseMs = graceMs + 6000;

class Relay {
  readonly clock: ActivityClock;
  readonly turns: AiInterviewTurn[];
  audio: string[] = [];
  pending = Promise.resolve();
  closed = false;
  private response?: VoiceFrame;
  sequence = -1;
  connection = "";
  lastRenewal = Date.now();
  private timer: ReturnType<typeof setInterval>;
  private hasOutput = false;
  private queuedBytes = 0;
  private playbackUntil = 0;
  private resumeHandle?: string;
  private reconnecting = false;
  private connected = false;
  private lastReconnect = 0;
  private closing?: Promise<void>;

  constructor(readonly row: AiInterviewSession, private socket: WebSocket, readonly lease: string) {
    this.clock = new ActivityClock(deadline(row), row.configuredInactivitySeconds!, Date.now());
    this.turns = AiInterviewTranscriptSchema.parse(row.transcript);
    this.timer = setInterval(() => {
      if (this.reconnecting && Date.now() - this.lastReconnect >= graceMs) return void this.fail("Gemini connection ended");
      const reason = this.clock.reason(Date.now());
      if (reason) void this.fail(reason);
    }, 250);
    this.timer.unref();
    this.attach(socket);
  }

  private attach(socket: WebSocket) {
    socket.onmessage = (event) => {
      try {
        const json = typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8");
        this.receive(liveEvent.parse(JSON.parse(json)));
      } catch (error) {
        logger.warn({ err: error, sessionId: this.row.id }, "[interview-relay] malformed live event");
        void this.fail("Gemini response unavailable");
      }
    };
    socket.onerror = socket.onclose = () => void this.reconnect();
  }

  private async reconnect() {
    if (this.closed || this.reconnecting) return;
    if (!this.connected || Date.now() - this.lastReconnect < 30000) {
      this.fail("Gemini connection ended");
      return;
    }
    this.reconnecting = true;
    this.lastReconnect = Date.now();
    this.socket.onmessage = this.socket.onclose = this.socket.onerror = null;
    this.socket.close();
    try {
      await this.pending;
      const row = await ownedAttempt(this.row.userId, this.row.id);
      if (this.closed || row.status !== "ACTIVE") return this.stop();
      const next = await connectGemini(row, this.resumeHandle);
      if (this.closed) return next.close();
      this.socket = next;
      this.attach(next);
    } catch (error) {
      logger.warn({ err: error, sessionId: this.row.id }, "[interview-relay] reconnect failed");
      void this.fail("Gemini connection ended");
    }
  }

  private append(role: AiInterviewTurn["role"], text: string, now: number) {
    const last = this.turns.at(-1);
    if (last?.role === role) last.content += text;
    else this.turns.push({ role, content: text.trimStart(), at: new Date(now).toISOString() });
    const transcript = this.turns.map((turn) => ({ ...turn }));
    const turnCount = transcript.filter((turn) => turn.role === "candidate").length;
    const lastUserSpeechAt = this.clock.lastSpeech === null ? null : new Date(this.clock.lastSpeech);
    this.pending = this.pending.then(async () => {
      const result = await prisma.aiInterviewSession.updateMany({
        where: { id: this.row.id, voiceLease: this.lease, status: "ACTIVE" },
        data: { transcript, turnCount, lastUserSpeechAt },
      });
      if (!result.count) this.stop();
    }).catch((error) => {
      logger.error({ err: error, sessionId: this.row.id }, "[interview-relay] failed to persist transcript");
      void this.fail("Interview could not be saved");
    });
  }

  private receive(event: ReturnType<typeof liveEvent.parse>) {
    if (this.closed) return;
    const now = Date.now();
    const reason = this.clock.reason(now);
    if (reason) return this.fail(reason);
    if (event.error) return this.fail("Gemini could not continue");
    const update = event.sessionResumptionUpdate;
    if (update) this.resumeHandle = update.resumable ? update.newHandle : undefined;
    if (event.goAway) void this.reconnect();
    if (event.setupComplete) {
      this.connected = true;
      const resumed = this.reconnecting && this.resumeHandle;
      this.reconnecting = false;
      if (resumed) return;
      const text = this.turns.length ? "Continue the interview from the saved conversation." : "Ask your opening question now.";
      this.socket.send(JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text }] }], turnComplete: true } }));
    }
    const data = event.serverContent;
    if (!data) return;
    const speech = data.inputTranscription?.text;
    if (speech && this.clock.speech(speech, now)) this.append("candidate", speech, now);
    const output = data.outputTranscription?.text;
    if (output) {
      this.hasOutput = true;
      this.clock.output(now, 0);
      this.append("interviewer", output, now);
    }
    for (const { inlineData } of data.modelTurn?.parts ?? []) {
      if (!inlineData?.mimeType.startsWith("audio/pcm")) continue;
      if (this.audio.length >= 500) return this.fail("Audio connection stalled");
      this.hasOutput = true;
      const size = Buffer.byteLength(inlineData.data, "base64");
      this.queuedBytes += size;
      this.clock.output(now, size);
      this.audio.push(inlineData.data);
    }
    if (data.turnComplete && data.interactionStatus !== "IN_PROGRESS" && this.hasOutput) {
      this.clock.complete(now);
      this.hasOutput = false;
    }
  }

  stop() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    calls.delete(this.row.id);
    this.socket.onclose = this.socket.onerror = this.socket.onmessage = null;
    this.socket.close();
  }

  fail(reason: string): Promise<void> {
    if (this.closing) return this.closing;
    if (this.closed) return Promise.resolve();
    this.stop();
    const task = this.pending
      .then(() => closeAttempt(this.row, reason, true))
      .then(() => undefined)
      .catch((error) => {
        // An expired lease is also recovered by the database sweep.
        logger.error({ err: error, sessionId: this.row.id, reason }, "[interview-relay] failed to close attempt");
      })
      .finally(() => {
        if (closingCalls.get(this.row.id) === task) closingCalls.delete(this.row.id);
      });
    this.closing = task;
    closingCalls.set(this.row.id, task);
    return task;
  }

  async exchange(row: AiInterviewSession, packet: AudioPacket): Promise<VoiceFrame> {
    const now = Date.now();
    const reason = this.clock.reason(now);
    if (reason) {
      await this.fail(reason);
      throw new ConflictError("Interview ended.");
    }
    if (this.connection !== packet.connection) {
      if (packet.sequence !== 0) throw new ConflictError("Reconnect from the interview page.");
      this.connection = packet.connection;
      this.sequence = -1;
    }
    if (packet.sequence === this.sequence && this.response) return this.response;
    if (packet.sequence <= this.sequence) throw new ConflictError("Duplicate audio packet.");
    this.clock.heartbeat(now);
    if (now - this.lastRenewal > 4000) {
      const renewed = await prisma.aiInterviewSession.updateMany({
        where: { id: row.id, status: "ACTIVE", voiceLease: this.lease },
        data: { voiceUntil: new Date(now + leaseMs) },
      });
      if (!renewed.count) {
        this.stop();
        throw new ConflictError("Interview ended.");
      }
      this.lastRenewal = now;
    }
    // A concurrent retry can finish while this request awaits the lease write.
    if (this.closed || this.connection !== packet.connection) throw new ConflictError("Reconnect from the interview page.");
    if (packet.sequence === this.sequence && this.response) return this.response;
    if (packet.sequence <= this.sequence) throw new ConflictError("Duplicate audio packet.");
    // Gemini may generate faster than real time. Account for audio still queued for the browser.
    if (this.queuedBytes) {
      this.playbackUntil = Math.max(now, this.playbackUntil) + this.queuedBytes / 48;
      this.queuedBytes = 0;
    }
    if (this.clock.waitingSince !== null) {
      this.clock.waitingSince = Math.max(this.clock.waitingSince, this.playbackUntil);
    }
    const listening = !this.reconnecting && this.clock.waitingSince !== null && now >= this.clock.waitingSince;
    if (listening && packet.pcm && this.socket.readyState === 1) {
      this.socket.send(JSON.stringify({ realtimeInput: { audio: { data: packet.pcm, mimeType: "audio/pcm;rate=16000" } } }));
    }
    this.sequence = packet.sequence;
    this.response = { audio: this.audio.splice(0), listening, attempt: attemptView(row) };
    return this.response;
  }
}

export async function waitClosingVoice(id: string) {
  const closing = closingCalls.get(id);
  if (closing) await closing;
}

export async function exchangeAudio(userId: string, id: string, packet: AudioPacket): Promise<VoiceFrame> {
  await waitClosingVoice(id);
  const row = await ownedAttempt(userId, id);
  let call = calls.get(id);
  if (row.status !== "ACTIVE") {
    call?.stop();
    return { audio: [], listening: false, attempt: attemptView(row) };
  }
  if (!call) {
    if (packet.sequence !== 0) throw new ConflictError("Reconnect from the interview page.");
    const lease = randomUUID();
    const claimed = await prisma.aiInterviewSession.updateMany({
      where: { id, userId, status: "ACTIVE", voiceLease: null },
      data: { voiceLease: lease, voiceUntil: new Date(Date.now() + leaseMs) },
    });
    if (!claimed.count) throw new ConflictError("This interview is already connected.");
    try {
      const socket = await connectGemini(row);
      call = new Relay(row, socket, lease);
      calls.set(id, call);
      const current = await ownedAttempt(userId, id);
      if (current.status !== "ACTIVE") throw new ConflictError("Interview ended.");
    } catch (error) {
      call?.stop();
      await closeAttempt(row, "Voice initialization failed", true);
      if (error instanceof AppError) throw error;
      throw new AppError("Unable to connect to Gemini.", 502, "VOICE_CONNECTION_FAILED");
    }
  }
  return call.exchange(row, packet);
}

export async function flushVoice(userId: string, id: string) {
  const call = calls.get(id);
  if (call?.row.userId === userId) await call.pending;
  await waitClosingVoice(id);
}

export function stopVoice(id: string) {
  calls.get(id)?.stop();
}

export function stopLearnerVoice(userId: string) {
  for (const call of calls.values()) {
    if (call.row.userId === userId) call.fail("Voice credential changed");
  }
}

// Covers a crashed worker, a disconnected client, and attempts that never opened a microphone.
export function expireDisconnectedAttempts() {
  return prisma.$transaction(async (tx) => {
    const closed = await tx.$queryRaw<{ id: string; userId: string; turnCount: number }[]>`
      UPDATE "AiInterviewSession" SET status = 'ABANDONED', "finishedAt" = NOW(), "cancelledAt" = NOW(),
        "updatedAt" = NOW(), "endReason" = CASE
          WHEN "createdAt" + "configuredDurationSeconds" * interval '1 second' <= NOW() THEN 'Time expired'
          ELSE 'Connection lost' END
      WHERE ("trackId" IS NOT NULL OR "assignedInterviewId" IS NOT NULL OR "customTopic" IS NOT NULL)
        AND "requestId" IS NOT NULL AND status = 'ACTIVE'
        AND ("voiceUntil" < NOW() OR "createdAt" + "configuredDurationSeconds" * interval '1 second' <= NOW())
      RETURNING id, "userId", "turnCount"
    `;
    for (const row of closed) {
      if (!row.turnCount) await refundUnusedInterview(tx, row.userId, row.id);
    }
    return closed.length;
  });
}

export function monitorInterviews() {
  const timer = setInterval(() => {
    void expireDisconnectedAttempts().catch(() => { /* Retry at the next sweep. */ });
  }, 3000);
  timer.unref();
  return () => {
    clearInterval(timer);
    for (const call of calls.values()) call.stop();
  };
}
