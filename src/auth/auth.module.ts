import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BrevoService } from './brevo.service';
import { SessionService } from './session.service';
import { AccessTokenGuard } from './access-token.guard';

@Module({
  controllers: [AuthController],
  providers: [AuthService, BrevoService, SessionService, AccessTokenGuard],
  exports: [AuthService, SessionService, AccessTokenGuard],
})
export class AuthModule {}
