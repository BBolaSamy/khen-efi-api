import { Body, Controller, Delete, HttpCode, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsString, IsUUID, Length } from 'class-validator';
import { AllowLockedProfile, RequireScopes } from '../../../platform/auth/decorators';
import { DataDeletionService } from '../application/data-deletion.service';

export class DeleteDataDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 'مينا', description: "The profile's first name, typed by the user" })
  @IsString()
  @Length(1, 60)
  confirm!: string;
}

export class RemovedDto {
  @ApiProperty({
    example: {
      days: 40,
      marks: 112,
      rule_versions: 1,
      progress: 1,
      medals: 3,
      sacraments: 2,
      inbox: 9,
      notification_prefs: 1,
      daily_summaries: 40,
      links: 2,
    },
    description: 'How many rows of each kind were deleted',
  })
  removed!: Record<string, number>;
}

@ApiTags('profiles')
@ApiBearerAuth()
@RequireScopes('profiles')
@Controller('v1/profiles/:profileId/data')
export class DataDeletionController {
  constructor(private readonly deletion: DataDeletionService) {}

  /**
   * Deletes the profile's spiritual data and every account's link to it, for good. The person
   * stays in Church Admin's records, empty. Only an account linked to the profile (a guardian
   * for his child); a follower cannot.
   */
  @Delete()
  @HttpCode(200)
  @AllowLockedProfile()
  @ApiOkResponse({ type: RemovedDto })
  async delete(
    @Param('profileId') profileId: string,
    @Body() body: DeleteDataDto,
  ): Promise<RemovedDto> {
    return { removed: await this.deletion.deleteData(profileId, body.confirm) };
  }
}
