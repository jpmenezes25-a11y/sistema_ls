import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsString, IsUrl } from 'class-validator';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { Req } from '@nestjs/common';
import { IntegrationsService, OAuthSource } from './integrations.service';

class OmieConnectionDto {
  @IsString() appKey!: string;
  @IsString() appSecret!: string;
}

class GoogleConnectionDto {
  @IsUrl() spreadsheetUrl!: string;
}

@Controller('integrations')
@UseGuards(AccessTokenGuard)
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Get(':source/authorize')
  authorize(
    @Param('source') source: OAuthSource,
    @Query('companyId') companyId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.integrations.getAuthorizationUrl(source, companyId, request.user);
  }

  @Get(':source/callback')
  async callback(@Param('source') source: OAuthSource, @Query('code') code: string, @Query('state') state: string) {
    await this.integrations.completeOAuth(source, code, state);
    return { connected: true };
  }

  @Post('omie')
  async connectOmie(@Query('companyId') companyId: string, @Body() dto: OmieConnectionDto, @Req() request: AuthenticatedRequest) {
    await this.integrations.connectOmie(companyId, dto, request.user);
    return { connected: true };
  }

  @Post('google-sheets')
  async connectGoogleSheets(@Query('companyId') companyId: string, @Body() dto: GoogleConnectionDto, @Req() request: AuthenticatedRequest) {
    await this.integrations.saveGoogleSheet(companyId, dto.spreadsheetUrl, request.user);
    return { connected: true };
  }
}
