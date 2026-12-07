import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import { Response } from "express";
import { FinanceGuard } from "./finance.auth";
import { FinanceService } from "./finance.service";
import { FinanceFiles } from "./finance.files";
@Controller("finance")
@UseGuards(FinanceGuard)
export class FinanceController {
  constructor(
    private finance: FinanceService,
    private files: FinanceFiles,
  ) {}
  @Get("catalogs") catalogs() {
    return this.finance.catalogs();
  }
  @Get("data") data() {
    return this.finance.data();
  }
  @Get("history") history() {
    return this.finance.history();
  }
  @Post("catalogs/:table") catalog(@Param("table") t: string, @Body() b: any) {
    return this.finance.saveCatalog(t, undefined, b);
  }
  @Patch("catalogs/:table/:id") updateCatalog(
    @Param("table") t: string,
    @Param("id") id: string,
    @Body() b: any,
  ) {
    return this.finance.saveCatalog(t, id, b);
  }
  @Post("entries") create(@Body() b: any) {
    return this.finance.create(b);
  }
  @Patch("entries/:id") update(@Param("id") id: string, @Body() b: any) {
    return this.finance.updateEntry(id, b);
  }
  @Post("entries/:id/action") action(@Param("id") id: string, @Body() b: any) {
    return this.finance.entryAction(id, b);
  }
  @Post("settlements") settle(@Body() b: any) {
    return this.finance.settle(b);
  }
  @Post("movements/:id/reverse") reverse(
    @Param("id") id: string,
    @Body() b: any,
  ) {
    return this.finance.reverse(id, b);
  }
  @Post("transfers") transfer(@Body() b: any) {
    return this.finance.transfer(b);
  }
  @Post("advances") advance(@Body() b: any) {
    return this.finance.advance(b);
  }
  @Post("advances/apply") apply(@Body() b: any) {
    return this.finance.applyAdvance(b);
  }
  @Post("advances/:id/reverse") reverseAdvance(
    @Param("id") id: string,
    @Body() b: any,
  ) {
    return this.finance.reverseAdvance(id, b);
  }
  @Post("refunds") refund(@Body() b: any) {
    return this.finance.refund(b);
  }
  @Post("loans") loan(@Body() b: any) {
    return this.finance.loan(b);
  }
  @Post("costs") cost(@Body() b: any) {
    return this.finance.saveCost(b);
  }
  @Post("targets") target(@Body() b: any) {
    return this.finance.saveTarget(b);
  }
  @Post("matches") match(@Body() b: any) {
    return this.finance.match(b);
  }
  @Post("statements/:id/unmatch") unmatch(@Param("id") id: string) {
    return this.finance.unmatch(id);
  }
  @Post("statements/:id/record") record(
    @Param("id") id: string,
    @Body() b: any,
  ) {
    return this.finance.recordStatement(id, b);
  }
  @Post("adjustments") adjust(@Body() b: any) {
    return this.finance.adjustment(b);
  }
  @Patch("movements/:id/category") classify(
    @Param("id") id: string,
    @Body() b: any,
  ) {
    return this.finance.classifyMovement(id, b);
  }
  @Post("imports/entries/preview") preview(@Body() b: any) {
    return this.files.previewEntries(b);
  }
  @Post("imports/entries/confirm") import(@Body() b: any) {
    return this.files.importEntries(b);
  }
  @Post("imports/statements/preview") previewStatement(@Body() b: any) {
    return this.files.previewStatement(b);
  }
  @Post("imports/statements/confirm") statement(@Body() b: any) {
    return this.files.importStatement(b);
  }
  @Get("template") async template(
    @Query("type") type: string,
    @Res() res: Response,
  ) {
    if (type === "statement") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="modelo-extrato.csv"',
      );
      res.send(
        "\uFEFFdata;descricao;valor;identificador\r\n2026-12-04;Movimentacao exemplo;100,00;EXEMPLO-001\r\n",
      );
      return;
    }
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="modelo-lancamentos.xlsx"',
    );
    res.send(Buffer.from(await this.files.template()));
  }
  @Get("export") async export(
    @Query("from") from: string,
    @Query("to") to: string,
    @Res() res: Response,
  ) {
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="LS-Embalagens.xlsx"',
    );
    res.send(Buffer.from(await this.files.export(from, to)));
  }
}
