import {
  BadRequestException,
  CanActivate,
  ConflictException,
  Controller,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  Post,
  Body,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
  HttpException,
} from "@nestjs/common";
import { Request, Response } from "express";
import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { DatabaseService } from "../database/database.service";
import { digest, text } from "./finance.utils";
const hashPassword = (password: string) => {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(password, salt, 64).toString("hex");
};
const checkPassword = (password: string, stored: string) => {
  try {
    const [salt, hash] = stored.split(":");
    return timingSafeEqual(
      scryptSync(password, salt, 64),
      Buffer.from(hash, "hex"),
    );
  } catch {
    return false;
  }
};
const password = (value: unknown) => {
  if (typeof value !== "string" || value.length < 10 || value.length > 128)
    throw new BadRequestException("Use uma senha de 10 a 128 caracteres.");
  return value;
};
const email = (value: unknown) => {
  const e = text(value, "E-mail", 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    throw new BadRequestException("Informe um e-mail válido.");
  return e;
};
const cookieName =
  process.env.NODE_ENV === "production" ? "__Host-ls_session" : "ls_session";
function cookieToken(req: Request) {
  return (
    req.headers.cookie
      ?.split(";")
      .map((p) => p.trim())
      .find((p) => p.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1) ?? ""
  );
}
export function localTestAccess(req: Request): boolean {
  return process.env.LS_TEST_ACCESS === "true" &&
    process.env.NODE_ENV === "development" &&
    !process.env.VERCEL &&
    /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? "");
}
const testManager = () => ({
  name: "Gestor de testes",
  email: "teste@ls-embalagens.local",
  company_name: "LS Embalagens",
  document: "",
});
@Injectable()
export class FinanceAuth {
  constructor(private db: DatabaseService) {}
  async check(req: Request) {
    if (localTestAccess(req)) return;
    const token = cookieToken(req);
    if (!/^[a-f0-9]{64}$/.test(token))
      throw new UnauthorizedException("Entre para continuar.");
    const r = await this.db.query(
      "SELECT token_hash FROM ls_finance.sessions WHERE token_hash=$1 AND expires_at>now()",
      [digest(token)],
    );
    if (!r.rowCount)
      throw new UnauthorizedException("Sua sessão expirou. Entre novamente.");
  }
  async rate(req: Request, scope: string) {
    const key = digest(scope + ":" + req.ip);
    const r = await this.db.query(
      `INSERT INTO ls_finance.login_attempts(key,attempts) VALUES($1,1) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN ls_finance.login_attempts.started_at<now()-interval '15 minutes' THEN 1 ELSE ls_finance.login_attempts.attempts+1 END,started_at=CASE WHEN ls_finance.login_attempts.started_at<now()-interval '15 minutes' THEN now() ELSE ls_finance.login_attempts.started_at END RETURNING attempts`,
      [key],
    );
    if (r.rows[0].attempts > 8)
      throw new HttpException(
        "Aguarde 15 minutos antes de tentar novamente.",
        429,
      );
  }
  async session(res: Response) {
    const token = randomBytes(32).toString("hex");
    await this.db.query(
      "INSERT INTO ls_finance.sessions(token_hash,expires_at) VALUES($1,now()+interval '12 hours')",
      [digest(token)],
    );
    res.cookie(cookieName, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 12 * 3600000,
    });
  }
  async manager() {
    return (
      await this.db.query(
        "SELECT name,email,company_name,document FROM ls_finance.manager",
      )
    ).rows[0];
  }
  async setup(body: any, req: Request, res: Response) {
    await this.rate(req, "setup");
    const expected = process.env.LS_SETUP_TOKEN;
    if (
      !expected ||
      typeof body.token !== "string" ||
      digest(body.token) !== digest(expected)
    )
      throw new UnauthorizedException("Código de ativação inválido.");
    const name = text(body.name, "Nome", 120),
      address = email(body.email),
      secret = hashPassword(password(body.password));
    const recovery = randomBytes(18).toString("hex");
    await this.db.transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(7463821)");
      if ((await c.query("SELECT 1 FROM ls_finance.manager")).rowCount)
        throw new ConflictException("O gestor já foi cadastrado.");
      await c.query(
        "INSERT INTO ls_finance.manager(name,email,password_hash,recovery_hash) VALUES($1,$2,$3,$4)",
        [name, address, secret, digest(recovery)],
      );
    });
    await this.session(res);
    return { manager: await this.manager(), recoveryCode: recovery };
  }
  async login(body: any, req: Request, res: Response) {
    await this.rate(req, "login");
    const address = email(body.email);
    const value =
      typeof body.password === "string" && body.password.length <= 128
        ? body.password
        : "";
    const r = await this.db.query(
      "SELECT email,password_hash FROM ls_finance.manager",
    );
    const m = r.rows[0];
    const valid = checkPassword(
      value,
      m?.password_hash ?? "00000000000000000000000000000000:" + "00".repeat(64),
    );
    if (!m || m.email !== address || !valid)
      throw new UnauthorizedException("E-mail ou senha inválidos.");
    await this.session(res);
    return { manager: await this.manager() };
  }
  async logout(req: Request, res: Response) {
    await this.db.query("DELETE FROM ls_finance.sessions WHERE token_hash=$1", [
      digest(cookieToken(req)),
    ]);
    res.clearCookie(cookieName, {
      path: "/",
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      sameSite: "strict",
    });
    return { ok: true };
  }
  async recover(body: any, req: Request) {
    await this.rate(req, "recover");
    const r = await this.db.query(
      "SELECT email,recovery_hash FROM ls_finance.manager",
    );
    const m = r.rows[0];
    if (
      !m ||
      m.email !== email(body.email) ||
      typeof body.code !== "string" ||
      digest(body.code) !== m.recovery_hash
    )
      throw new UnauthorizedException("Dados de recuperação inválidos.");
    const secret = hashPassword(password(body.password));
    const recovery = randomBytes(18).toString("hex");
    await this.db.transaction(async (c) => {
      const r = await c.query(
        "UPDATE ls_finance.manager SET password_hash=$1,recovery_hash=$2 WHERE recovery_hash=$3",
        [secret, digest(recovery), m.recovery_hash],
      );
      if (!r.rowCount) throw new UnauthorizedException();
      await c.query("DELETE FROM ls_finance.sessions");
    });
    return { recoveryCode: recovery };
  }
}
@Injectable()
export class FinanceGuard implements CanActivate {
  constructor(private auth: FinanceAuth) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    await this.auth.check(req);
    return true;
  }
}
@Controller("session")
export class FinanceAuthController {
  constructor(private auth: FinanceAuth) {}
  @Get("status") async status(@Req() req: Request) {
    if (localTestAccess(req)) return {
      configured: false,
      authenticated: true,
      testMode: true,
      manager: testManager(),
    };
    const manager = await this.auth.manager();
    let authenticated = false;
    try {
      await this.auth.check(req);
      authenticated = true;
    } catch {}
    return {
      configured: !!manager,
      authenticated,
      testMode: false,
      manager: authenticated ? manager : null,
    };
  }
  @Post("setup") setup(
    @Body() b: any,
    @Req() q: Request,
    @Res({ passthrough: true }) r: Response,
  ) {
    return this.auth.setup(b, q, r);
  }
  @Post("login") @HttpCode(200) login(
    @Body() b: any,
    @Req() q: Request,
    @Res({ passthrough: true }) r: Response,
  ) {
    return this.auth.login(b, q, r);
  }
  @Post("logout") @HttpCode(200) logout(
    @Req() q: Request,
    @Res({ passthrough: true }) r: Response,
  ) {
    return this.auth.logout(q, r);
  }
  @Post("recover") @HttpCode(200) recover(@Body() b: any, @Req() q: Request) {
    return this.auth.recover(b, q);
  }
  @Get("me") @UseGuards(FinanceGuard) me(@Req() req: Request) {
    return localTestAccess(req) ? testManager() : this.auth.manager();
  }
}
