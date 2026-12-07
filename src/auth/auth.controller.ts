import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { IsEmail, IsString, Length, Matches } from 'class-validator';
import { AuthService } from './auth.service';

class RequestCodeDto {
  @IsEmail()
  email!: string;
}

class VerifyCodeDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(8, 8)
  @Matches(/^\d{8}$/)
  code!: string;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('request-code')
  @HttpCode(202)
  async requestCode(@Body() dto: RequestCodeDto) {
    await this.authService.requestCode(dto.email);
    return { message: 'Se o e-mail estiver cadastrado, o código será enviado em instantes.' };
  }

  @Post('verify-code')
  @HttpCode(200)
  async verifyCode(@Body() dto: VerifyCodeDto) {
    return this.authService.verifyCode(dto.email, dto.code);
  }
}
