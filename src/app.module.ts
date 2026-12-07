import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller";
import { DatabaseModule } from "./database/database.module";
import { FinanceModule } from "./finance/finance.module";

@Module({
  imports: [DatabaseModule, FinanceModule],
  controllers: [HealthController],
})
export class AppModule {}
