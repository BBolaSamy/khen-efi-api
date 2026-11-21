import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { SessionService, SessionTokens } from '../application/session.service';
import { RefreshRequestDto, SessionTokensDto } from './auth.dto';

export function toTokensDto(tokens: SessionTokens): SessionTokensDto {
  return {
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
    token_type: 'Bearer',
    expires_in: tokens.expiresIn,
  };
}

@ApiTags('auth')
@Controller('v1/auth')
export class AuthController {
  constructor(private readonly sessions: SessionService) {}

  /** A reused refresh token revokes the whole session. */
  @Public()
  @NoTransaction()
  @Post('refresh')
  @HttpCode(200)
  @ApiOkResponse({ type: SessionTokensDto })
  async refresh(@Body() body: RefreshRequestDto): Promise<SessionTokensDto> {
    return toTokensDto(await this.sessions.refresh(body.refresh_token));
  }
}
