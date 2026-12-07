import { Module, OnModuleInit } from "@nestjs/common";
import {
  FinanceAuth,
  FinanceAuthController,
  FinanceGuard,
} from "./finance.auth";
import { FinanceService } from "./finance.service";
import { FinanceController } from "./finance.controller";
import { FinanceFiles } from "./finance.files";
import { BrevoService } from "../auth/brevo.service";
import { DailySummaryService } from "./daily-summary.service";
import { DailySummaryController } from "./daily-summary.controller";
@Module({
  controllers: [FinanceAuthController, FinanceController, DailySummaryController],
  providers: [FinanceAuth, FinanceGuard, FinanceService, FinanceFiles, BrevoService, DailySummaryService],
})
export class FinanceModule implements OnModuleInit {
  constructor(private finance: FinanceService) {}
  async onModuleInit() {
    await this.finance.seedCategories();
  }
}
