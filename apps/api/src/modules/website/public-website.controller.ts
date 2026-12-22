import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PublicWebsiteInquirySchema } from '@yogaos/contracts';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { WebsiteService } from './website.service.js';

@Controller('public/website')
@UseGuards(RateLimitGuard)
@RateLimit(60, 60)
export class PublicWebsiteController {
  constructor(private readonly websiteService: WebsiteService) {}

  @Get()
  async getLatestPublished() {
    const data = await this.websiteService.getLatestPublishedWebsite();
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':slug/showcase')
  async getShowcase(@Param('slug') slug: string) {
    const data = await this.websiteService.getPublicShowcase(slug);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Get(':slug')
  async getPublishedWebsite(@Param('slug') slug: string) {
    const data = await this.websiteService.getPublicWebsite(slug);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':slug/batches/:batchId')
  async getPublicBatch(
    @Param('slug') slug: string,
    @Param('batchId') batchId: string
  ) {
    const data = await this.websiteService.getPublicBatchDetail(slug, batchId);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':slug/inquiries')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit(10, 60)
  async submitInquiry(@Param('slug') slug: string, @Body() body: unknown) {
    const validated = PublicWebsiteInquirySchema.parse(body);
    const data = await this.websiteService.submitPublicInquiry(slug, validated);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
