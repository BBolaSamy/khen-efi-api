import { Controller, Delete, HttpCode, Param, ParseUUIDPipe, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { AllowLockedProfile, RequireScopes } from '../../../platform/auth/decorators';
import { CoreError } from '../../../platform/errors/core-error';
import { LinksService } from '../application/links.service';

@ApiTags('profiles')
@ApiBearerAuth()
@RequireScopes('profiles')
@Controller('v1/profiles/:profileId/links')
export class LinksController {
  constructor(private readonly links: LinksService) {}

  /**
   * Removes your own link to the profile: it leaves your picker. The last link of a profile
   * cannot be removed (409). Works on a profile locked by its PIN: it reveals nothing.
   */
  @Delete(':accountId')
  @HttpCode(204)
  @AllowLockedProfile()
  @ApiNoContentResponse()
  async remove(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Param(
      'accountId',
      new ParseUUIDPipe({ exceptionFactory: () => new CoreError('not_found', 'Unknown account') }),
    )
    accountId: string,
  ): Promise<void> {
    await this.links.removeOwn(req.auth!.accountId, profileId, accountId);
  }
}
