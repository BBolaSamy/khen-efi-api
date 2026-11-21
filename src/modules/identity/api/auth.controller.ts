import { Body, Controller, HttpCode, Ip, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { ExchangeService } from '../application/exchange.service';
import { SessionService, SessionTokens } from '../application/session.service';
import { ExchangeRequestDto, RefreshRequestDto, SessionTokensDto } from './auth.dto';

export function toTokensDto(tokens: SessionTokens): SessionTokensDto {
  return {
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
    token_type: 'Bearer',
    expires_in: tokens.expiresIn,
    account_id: tokens.accountId,
  };
}

@ApiTags('auth')
@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly sessions: SessionService,
    private readonly exchanges: ExchangeService,
  ) {}

  /**
   * Firebase ID token in, Core session out. The makhdoum app's first sign-in creates the
   * account; Church Admin users must have been synced first (403 user_not_provisioned).
   */
  @Public()
  @NoTransaction()
  @Post('exchange')
  @HttpCode(200)
  @ApiOkResponse({ type: SessionTokensDto })
  async exchange(@Body() body: ExchangeRequestDto, @Ip() ip: string): Promise<SessionTokensDto> {
    return toTokensDto(await this.exchanges.exchange(body.id_token, body.client_app, ip));
  }

  /** A reused refresh token revokes the whole session. */
  @Public()
  @NoTransaction()
  @Post('refresh')
  @HttpCode(200)
  @ApiOkResponse({ type: SessionTokensDto })
  async refresh(@Body() body: RefreshRequestDto, @Ip() ip: string): Promise<SessionTokensDto> {
    this.exchanges.limitRefresh(ip);
    return toTokensDto(await this.sessions.refresh(body.refresh_token));
  }
}
