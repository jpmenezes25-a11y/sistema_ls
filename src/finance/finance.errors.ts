import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
@Catch()
export class FinanceErrors implements ExceptionFilter {
  catch(error: any, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    let status = error instanceof HttpException ? error.getStatus() : 500;
    let message =
      error instanceof HttpException
        ? error.message
        : "Não foi possível concluir a operação. Tente novamente.";
    if (error?.code === "23505") {
      status = 409;
      message = "Já existe um registro com esse nome ou referência.";
    }
    if (error?.code === "23503") {
      status = 400;
      message = "Um dos registros vinculados não existe mais.";
    }
    if (error?.code === "23514") {
      status = 400;
      message = "Os valores informados não atendem às regras do lançamento.";
    }
    if (status === 500)
      console.error(
        "Erro interno:",
        error?.code ?? error?.name,
        error?.message,
      );
    response.status(status).json({ statusCode: status, message });
  }
}
