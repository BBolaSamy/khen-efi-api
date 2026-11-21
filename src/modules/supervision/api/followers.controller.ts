import { Controller, Get, Param, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { FollowersService } from '../application/followers.service';

export class FollowerDto {
  @ApiProperty({ example: 'بيشوي سمير حنا' }) name!: string;
  @ApiProperty({ enum: ['priest', 'service_leader', 'servant'], example: 'servant' }) role!: string;
  @ApiProperty({ enum: ['view', 'set_rule'], isArray: true, example: ['view', 'set_rule'] })
  permissions!: string[];
  @ApiProperty({
    nullable: true,
    example: '2026-11-21T09:00:00.000Z',
    description: 'null: never looked',
  })
  last_viewed_at!: string | null;
}

export class FollowerListDto {
  @ApiProperty({ type: [FollowerDto] }) items!: FollowerDto[];
  @ApiProperty({ nullable: true, example: null }) next_cursor!: string | null;
}

@ApiTags('profiles')
@ApiBearerAuth()
@RequireScopes('profiles')
@Controller('v1/profiles/:profileId/followers')
export class FollowersController {
  constructor(private readonly followers: FollowersService) {}

  /** Who follows this profile, with which permission, and when each one last looked. */
  @Get()
  @NoTransaction()
  @ApiOkResponse({ type: FollowerListDto })
  async list(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
  ): Promise<FollowerListDto> {
    const items = await this.followers.followers(req.coreScope!.tenantId!, profileId);
    return {
      items: items.map((f) => ({
        name: f.name,
        role: f.role,
        permissions: f.permissions,
        last_viewed_at: f.lastViewedAt?.toISOString() ?? null,
      })),
      next_cursor: null,
    };
  }
}
