import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { SessionService } from '../auth/session.service';
import { AuthenticatedRequest } from '../auth/access-token.guard';

export const demoEnabled = () => process.env.LOCAL_DEMO_ENABLED === 'true' && process.env.NODE_ENV === 'development';

@Injectable()
export class DashboardGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (request.headers.authorization) {
      try { request.user = this.sessions.verify(request.headers.authorization.replace(/^Bearer\s+/i, '')); }
      catch { throw new UnauthorizedException(); }
    } else if (demoEnabled()) {
      request.user = { sub: 'demo-dashboard', email: 'demo@example.test', kind: 'CLIENT_USER', exp: 0 };
    } else throw new UnauthorizedException();
    return true;
  }
}
