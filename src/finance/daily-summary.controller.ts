import { Controller, Get, Headers, UnauthorizedException, Header } from "@nestjs/common";
import { timingSafeEqual } from "crypto";
import { digest } from "./finance.utils";
import { DailySummaryService } from "./daily-summary.service";

@Controller("cron")
export class DailySummaryController {
  constructor(private summary: DailySummaryService) {}

  @Get("daily-summary")
  @Header("Cache-Control", "no-store")
  send(@Headers("authorization") authorization: string | undefined) {
    const secret = process.env.CRON_SECRET;
    if (!secret || !authorization || !timingSafeEqual(
      Buffer.from(digest(authorization)), Buffer.from(digest("Bearer " + secret)),
    )) throw new UnauthorizedException("Agendador não autorizado.");
    return this.summary.send();
  }
}
