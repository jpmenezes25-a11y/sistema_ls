import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { DashboardGuard } from './dashboard.guard';

@Module({ imports: [AuthModule], controllers: [DashboardController], providers: [DashboardService, DashboardGuard] })
export class DashboardModule {}
