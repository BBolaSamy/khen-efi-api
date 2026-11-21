import { Body, Controller, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { ProfilesService } from '../application/profiles.service';
import { CreateDevProfileDto, ProfileDto, toProfileDto } from './profiles.dto';

/** Registered only when ENVIRONMENT is not production (see identity.module.ts). */
@ApiTags('dev')
@ApiBearerAuth()
@Controller('v1/dev/profiles')
export class DevProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Post()
  @NoTransaction()
  @RequireScopes('profiles')
  @ApiOperation({
    summary: 'Create a test profile linked to the caller (not in production)',
    description:
      'For building the app before linking exists. The profile is enrolled in its stage at once. ' +
      'This route does not exist when ENVIRONMENT=production.',
  })
  @ApiCreatedResponse({ type: ProfileDto })
  async create(@Req() req: AuthRequest, @Body() body: CreateDevProfileDto): Promise<ProfileDto> {
    const profile = await this.profiles.createDevProfile(req.auth!.accountId, {
      opId: body.op_id,
      displayName: body.display_name,
      stage: body.stage,
      role: body.role,
      birthDate: body.birth_date ? new Date(`${body.birth_date}T00:00:00Z`) : undefined,
      gender: body.gender,
    });
    return toProfileDto(profile);
  }
}
