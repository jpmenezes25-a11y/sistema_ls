import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AuthenticatedRequest } from '../auth/access-token.guard';
import { DashboardGuard } from './dashboard.guard';
import { DashboardService } from './dashboard.service';

export class DashboardQuery {
  @IsOptional() @IsString() @MaxLength(100) companyId?: string;
  @IsOptional() @IsString() @MaxLength(100) groupId?: string;
  @IsOptional() @IsString() @MaxLength(100) unitId?: string;
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) from!: string;
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) to!: string;
  @IsOptional() @IsIn(['payables', 'receivables']) type?: 'payables' | 'receivables';
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(['all', 'open', 'settled', 'overdue']) status?: string;
  @IsOptional() @IsString() @MaxLength(255) category?: string;
  @IsOptional() @Matches(/^\d{1,6}$/) page?: string;
}

@Controller('dashboard')
@UseGuards(DashboardGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}
  @Get('context') context(@Req() req: AuthenticatedRequest) { return this.dashboard.context(req.user.sub); }
  @Get('summary') summary(@Req() req: AuthenticatedRequest, @Query() query: DashboardQuery) { return this.dashboard.summary(req.user.sub, query); }
  @Get('titles') titles(@Req() req: AuthenticatedRequest, @Query() query: DashboardQuery) { return this.dashboard.titles(req.user.sub, query); }
}
