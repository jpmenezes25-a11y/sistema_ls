import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { FinanceErrors } from "./finance/finance.errors";
import { json } from "express";
import { resolve } from "path";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    cors: {
      origin: process.env.CORS_ORIGIN?.split(",") ?? false,
      credentials: true,
    },
  });
  app.use(json({ limit: "6mb" }));
  app.use((req: any, res: any, next: any) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    );
    if (req.path.startsWith("/api/"))
      res.setHeader("Cache-Control", "no-store");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers.origin
    ) {
      const allowed = new Set([
        ...(process.env.CORS_ORIGIN ?? "").split(","),
        "http://localhost:18091",
        "http://127.0.0.1:18091",
        ...(process.env.VERCEL_URL
          ? ["https://" + process.env.VERCEL_URL]
          : []),
      ]);
      const origin = req.headers.origin;
      if (
        !allowed.has(origin) &&
        origin !==
          (process.env.NODE_ENV === "production" ? "https://" : "http://") +
            req.headers.host
      )
        return res.status(403).json({ message: "Origem não autorizada." });
    }
    next();
  });
  app.useGlobalFilters(new FinanceErrors());
  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.disable("x-powered-by");
  expressApp.set("trust proxy", process.env.VERCEL ? 1 : false);
  expressApp.use(
    require("express").static(resolve(process.cwd(), "public"), {
      index: "index.html",
    }),
  );
  app.setGlobalPrefix("api");
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  await app.listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
}
bootstrap();
