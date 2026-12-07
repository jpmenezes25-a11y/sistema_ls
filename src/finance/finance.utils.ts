import { BadRequestException } from "@nestjs/common";
import { createHash } from "crypto";

export const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function text(value: unknown, name = "Descrição", max = 300): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new BadRequestException(`${name}: informe de 1 a ${max} caracteres.`);
  return value.trim();
}
export function choice(value: unknown, values: string[], name: string): string {
  if (typeof value !== "string" || !values.includes(value))
    throw new BadRequestException(`${name} inválido.`);
  return value;
}
export function date(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(new Date(value).getTime()) ||
    new Date(value).toISOString().slice(0, 10) !== value ||
    value < "2000-01-01" ||
    value > "2100-12-31"
  )
    throw new BadRequestException("Informe uma data válida entre 2000 e 2100.");
  return value;
}
export function month(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}$/.test(value))
    throw new BadRequestException("Informe um mês válido.");
  return date(value + "-01");
}
export function cents(
  value: unknown,
  allowZero = false,
  signed = false,
): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new BadRequestException("Informe um valor numérico.");
  const amount = Math.round(value * 100);
  if (
    !Number.isSafeInteger(amount) ||
    Math.abs(amount) > 9000000000000 ||
    (!signed && amount < (allowZero ? 0 : 1)) ||
    (!allowZero && amount === 0)
  )
    throw new BadRequestException("Valor fora do intervalo permitido.");
  return amount;
}
export function uuid(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    throw new BadRequestException("Identificador inválido.");
  return value;
}
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const number = (value: unknown) => Number(value ?? 0);
export const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
export function addMonths(value: string, increment: number): string {
  const d = new Date(value + "T12:00:00Z"),
    day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + increment);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}
export function count(value: unknown, fallback = 1, max = 120) {
  const n = value ?? fallback;
  if (!Number.isInteger(n) || Number(n) < 1 || Number(n) > max)
    throw new BadRequestException(`Quantidade deve estar entre 1 e ${max}.`);
  return Number(n);
}
