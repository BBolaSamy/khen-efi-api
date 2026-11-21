import { Controller, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { ProfilesService } from '../application/profiles.service';
import { ProfileListDto, toProfileDto } from './profiles.dto';

@ApiTags('profiles')
@ApiBearerAuth()
@Controller('v1/profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  /** The profiles this account may open, with the stage, program and features of each. */
  @Get()
  @RequireScopes('profiles')
  @ApiOkResponse({ type: ProfileListDto })
  @ApiHeader({
    name: 'X-App-Version',
    required: false,
    description: 'e.g. 1.4.0: features this version cannot show are left out',
  })
  async list(@Req() req: AuthRequest): Promise<ProfileListDto> {
    const appVersion = req.headers['x-app-version'];
    const version =
      typeof appVersion === 'string' && /^\d+\.\d+\.\d+$/.test(appVersion) ? appVersion : undefined;
    const items = await this.profiles.list(req.auth!.accountId, version);
    return { items: items.map(toProfileDto), next_cursor: null };
  }
}
