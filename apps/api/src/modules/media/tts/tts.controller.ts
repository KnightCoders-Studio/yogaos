import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { GenerateTtsSchema, SaveTtsAudioSchema, GenerateFunctionalCuesSchema } from '@yogaos/contracts';
import { AuthGuard } from '../../../common/guards/auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import { RequireRoles } from '../../../common/decorators/roles.decorator.js';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../common/decorators/current-user.decorator.js';
import { TtsService } from './tts.service.js';

@Controller('media/tts')
@UseGuards(AuthGuard, RolesGuard)
export class TtsController {
  constructor(private readonly ttsService: TtsService) {}

  @Get('voices')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  listVoices() {
    return {
      success: true,
      data: {
        provider: 'kokoro-onnx',
        license: 'MIT (code) / Apache-2.0 (model weights & voices)',
        voices: this.ttsService.listVoices(),
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Post('functional-cues')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER','MANAGER','INSTRUCTOR','THERAPIST')
  async functionalCues(@CurrentUser() user:AuthenticatedUser,@Body() body:unknown,@Req() req:FastifyRequest) {
    const input=GenerateFunctionalCuesSchema.parse(body);
    const origin={protocol:req.protocol||'http',host:req.headers.host||`localhost:${process.env.API_PORT||4000}`};
    const assets=[];
    for(const text of new Set(input.texts)){
      const result=await this.ttsService.saveGeneratedAudio(user.activeTenantId??null,{
        title:`Cue: ${text.slice(0,80)}`,text,language:input.language,voiceId:input.voiceId,speed:input.speed,
      },user.id,origin);
      const asset=result.asset;
      assets.push({text,mediaAssetId:asset.id,durationMs:Number((asset.metadata as any)?.durationMs)||Number((asset.ttsConfig as any)?.durationMs)||Math.max(1,(asset.durationSeconds??1)*1000),reused:result.reusedExisting});
    }
    return {success:true,data:{assets},timestamp:new Date().toISOString()};
  }

  @Post('generate')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async generate(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: any
  ) {
    const validated = GenerateTtsSchema.parse(body);
    const result = await this.ttsService.generatePreview(
      user.activeTenantId ?? null,
      validated
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('save')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async save(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: any,
    @Req() req: FastifyRequest
  ) {
    const validated = SaveTtsAudioSchema.parse(body);
    const host = req.headers.host || `localhost:${process.env.API_PORT || 4000}`;
    const protocol = req.protocol || 'http';
    const result = await this.ttsService.saveGeneratedAudio(
      user.activeTenantId ?? null,
      validated,
      user.id,
      { protocol, host }
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }
}
