import { randomBytes } from 'node:crypto';
import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, Param, ParseUUIDPipe, Post, Req, Res, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { getLogger } from '@yogaos/logger';
import { LeoChatRequestSchema, LeoVoiceSessionRequestSchema, type LeoStatus, type LeoVoiceSession } from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, type AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { LeadsService } from '../leads/leads.service.js';
import { BatchEnrollmentsService } from '../classes/batch-enrollments.service.js';
import { SessionAttendanceService } from '../classes/session-attendance.service.js';
import { buildAssistantCtx } from './context.js';
import { runChat } from './chat.js';
import { cancelAction, executeAction } from './actions.js';
import { NOT_CONFIGURED, assistantEnabled, envProvider } from './providers/config.js';
import type { ChatEvent } from './providers/types.js';
import { VoiceProviderError, buildPersona, buildSetup, checkRate, isAsyncToolModel, mintToken, voiceKey, voiceLanguage, voiceModels, voiceName } from './voice/gemini.js';

const STAFF = ['OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR', 'THERAPIST', 'ACCOUNTANT'] as const;
const logger = getLogger('AssistantController');

const intEnv = (k: string, d: number) => {
  const n = Math.trunc(Number(process.env[k]));
  return Number.isFinite(n) && n > 0 ? n : d;
};

function rateLimit(key: string, max: number, windowSec: number) {
  const wait = checkRate(key, max, windowSec);
  if (wait) throw new HttpException(`Too many requests to Leo. Please wait about ${wait} seconds.`, HttpStatus.TOO_MANY_REQUESTS);
}

@Controller('assistant')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
@RequireRoles(...STAFF)
export class AssistantController {
  constructor(
    private readonly leads: LeadsService,
    private readonly enrollments: BatchEnrollmentsService,
    private readonly attendance: SessionAttendanceService
  ) {}

  @Get('status')
  async status(@CurrentUser() user: AuthenticatedUser): Promise<{ success: true; data: LeoStatus }> {
    await buildAssistantCtx(user);
    const p = assistantEnabled() ? envProvider() : null;
    const key = voiceKey();
    return {
      success: true,
      data: {
        configured: !!p,
        provider: p ? { label: p.label, model: p.model } : null,
        message: !assistantEnabled() ? 'Leo is turned off on this server.' : p ? null : NOT_CONFIGURED,
        voice: { available: !!p, engine: key ? 'gemini_live' : 'browser', reason: p ? null : 'Leo is not set up yet.' },
      },
    };
  }

  /** POST /assistant/chat: NDJSON stream of ChatEvent lines. */
  @Post('chat')
  async chat(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    const parsed = LeoChatRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((i) => i.message).join('; '));
    if (!assistantEnabled()) throw new ForbiddenException('Leo is turned off on this server.');
    const provider = envProvider();
    if (!provider) throw new ServiceUnavailableException(NOT_CONFIGURED);
    const ctx = await buildAssistantCtx(user);
    rateLimit(`chat:m:${user.id}`, intEnv('ASSISTANT_CHAT_RATE_PER_MINUTE', 20), 60);
    rateLimit(`chat:h:${user.id}`, intEnv('ASSISTANT_CHAT_RATE_PER_HOUR', 300), 3600);

    const ctrl = new AbortController();
    const onClose = () => {
      if (!reply.raw.writableEnded) ctrl.abort(new Error('client closed'));
    };
    req.raw.on('close', onClose);

    // take over the response so events stream as they happen (CORS headers set by hooks are kept)
    reply.hijack();
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(reply.getHeaders())) if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(', ') : String(v);
    reply.raw.writeHead(200, {
      ...headers,
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
    });
    const emit = (e: ChatEvent) => {
      if (!reply.raw.writableEnded && !reply.raw.destroyed) reply.raw.write(JSON.stringify(e) + '\n');
    };
    try {
      await runChat(ctx, provider, parsed.data.messages, { leads: this.leads, enrollments: this.enrollments, attendance: this.attendance }, emit, ctrl.signal);
    } catch (e) {
      logger.error({ err: e }, 'Leo chat stream failed');
      emit({ type: 'error', message: 'Something went wrong while generating the answer.' });
    } finally {
      req.raw.off('close', onClose);
      if (!reply.raw.writableEnded) reply.raw.end();
    }
  }

  @Post('actions/:id/execute')
  @HttpCode(HttpStatus.OK)
  async execute(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    const ctx = await buildAssistantCtx(user);
    rateLimit(`exec:m:${user.id}`, 30, 60);
    return { success: true, data: await executeAction(ctx, id, { leads: this.leads, enrollments: this.enrollments, attendance: this.attendance }) };
  }

  @Post('actions/:id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    const ctx = await buildAssistantCtx(user);
    await cancelAction(ctx, id);
    return { success: true, data: { status: 'cancelled' as const } };
  }

  /** POST /assistant/voice/session: a single-use Gemini Live token with the locked Leo persona. */
  @Post('voice/session')
  @HttpCode(HttpStatus.OK)
  async voiceSession(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown): Promise<{ success: true; data: LeoVoiceSession }> {
    const parsed = LeoVoiceSessionRequestSchema.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Invalid voice session request');
    if (!assistantEnabled() || !envProvider()) throw new ServiceUnavailableException(NOT_CONFIGURED);
    const key = voiceKey();
    if (!key) throw new ServiceUnavailableException('Realtime voice is not set up (GEMINI_VOICE_API_KEY). Leo will use the browser voice.');
    const ctx = await buildAssistantCtx(user);
    rateLimit(`voice:m:${user.id}`, intEnv('VOICE_SESSION_RATE_PER_MINUTE', 6), 60);
    rateLimit(`voice:h:${user.id}`, intEnv('VOICE_SESSION_RATE_PER_HOUR', 60), 3600);
    rateLimit(`voice:org:${ctx.tenantId}`, intEnv('VOICE_ORG_SESSION_RATE_PER_HOUR', 600), 3600);
    const handle = parsed.data.resume_handle ?? null;
    const sessionId = parsed.data.session_id ?? 'vs_' + randomBytes(8).toString('hex');
    const language = voiceLanguage();
    const voice = voiceName();
    try {
      const minted = await mintToken(key, voiceModels(), (model) =>
        buildSetup({
          model,
          voice,
          language,
          resumeHandle: handle,
          systemInstruction: buildPersona({ orgName: ctx.org.name, userName: user.fullName, role: ctx.role, timezone: ctx.org.timezone, asyncTool: isAsyncToolModel(model), language }),
        })
      );
      logger.info(`voice token minted tenant=${ctx.tenantId} user=${user.id} session=${sessionId} model=${minted.model} resume=${!!handle}`);
      return {
        success: true,
        data: {
          engine: 'gemini_live',
          token: minted.token,
          expires_at: minted.expires_at,
          new_session_expires_at: minted.new_session_expires_at,
          model: minted.model,
          voice,
          ws_url: minted.ws_url,
          setup: { setup: { model: `models/${minted.model}` } },
          session_id: sessionId,
          async_tool: isAsyncToolModel(minted.model),
          resumed: !!handle,
        },
      };
    } catch (e) {
      if (e instanceof VoiceProviderError) throw new HttpException({ message: e.message, error: e.reason }, e.status);
      throw e;
    }
  }
}
