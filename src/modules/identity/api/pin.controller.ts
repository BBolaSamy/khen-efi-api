import { Body, Controller, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { AllowLockedProfile, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { PinService } from '../application/pin.service';
import { PinStateDto, SetPinDto, UnlockDto, UnlockedDto } from './profiles.dto';

@ApiTags('profiles')
@ApiBearerAuth()
@RequireScopes('profiles')
@Controller('v1/profiles/:profileId')
export class PinController {
  constructor(private readonly pins: PinService) {}

  @Put('pin')
  @ApiOperation({
    summary: 'Set or remove the PIN of a profile',
    description:
      'The profile must be open (unlocked if it already has a PIN). Other sessions must ' +
      'unlock again. pin: null removes it.',
  })
  @ApiOkResponse({ type: PinStateDto })
  async setPin(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Body() body: SetPinDto,
  ): Promise<PinStateDto> {
    const state = await this.pins.setPin(profileId, req.auth!.sessionId, body.pin);
    return { pin_protected: state.pinProtected };
  }

  @Post('unlock')
  @HttpCode(200)
  @AllowLockedProfile()
  @NoTransaction()
  @ApiOperation({
    summary: 'Unlock a PIN-protected profile for this session',
    description:
      'Wrong PIN: 403 with tries_before_lock. After 3 wrong PINs the profile locks for a ' +
      'growing delay: 429 rate_limited with retry_after_seconds.',
  })
  @ApiOkResponse({ type: UnlockedDto })
  async unlock(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Body() body: UnlockDto,
  ): Promise<UnlockedDto> {
    const scope = { ...req.coreScope, profileId };
    const result = await this.pins.unlock(
      scope,
      req.auth!.sessionId,
      body.pin,
      new Date(),
      req.ip ?? 'unknown',
    );
    return { unlocked_until: result.unlockedUntil?.toISOString() ?? null };
  }
}
