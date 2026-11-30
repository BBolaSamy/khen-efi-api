import { Controller, Get, Param, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { ProfileAboutService } from '../application/profile-about.service';

export class ProfileClassDto {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'فصل مار مرقس' }) name!: string;
}

/** The account screen («بياناتي»): the profile's facts, its class and its servants. */
export class ProfileAboutDto {
  @ApiProperty({ type: String, nullable: true, example: 'كاترين فادي لطيف' })
  display_name!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['male', 'female'],
    example: 'female',
    description: "For the app's wording (كمّلت / كمّلتي)",
  })
  gender!: string | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 8,
    description: '1-6 primary, 7-9 prep, 10-12 secondary, 13-18 university',
  })
  study_year!: number | null;
  @ApiProperty({ type: Number, nullable: true, example: 9, description: 'After the next Nayrouz' })
  next_study_year!: number | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2027-09-12',
    description: 'The next Nayrouz, when school years move up («هتطلع … في عيد النيروز»)',
  })
  moves_up_on!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'كنيسة السيدة العذراء' })
  church!: string | null;
  @ApiProperty({ type: [ProfileClassDto] }) classes!: ProfileClassDto[];
  @ApiProperty({ type: [String], example: ['مينا سامح'], description: 'Its servants («خادمك»)' })
  servants!: string[];
  @ApiProperty({ type: Boolean, nullable: true, example: null, description: 'Set by the person' })
  deacon!: boolean | null;
  @ApiProperty({ type: Boolean, nullable: true, example: null, description: 'Set by the person' })
  married!: boolean | null;
  @ApiProperty({ type: String, nullable: true, example: null }) marriage_date!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '/v1/profiles/0193b1c2-…/photo',
    description: 'The photo the person set (GET with the session); null without one',
  })
  photo_url!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'When the photo last changed' })
  photo_updated_at!: string | null;
}

@ApiTags('profiles')
@ApiBearerAuth()
@RequireScopes('profiles')
@NoTransaction()
@Controller('v1/profiles/:profileId/about')
export class ProfileAboutController {
  constructor(private readonly about: ProfileAboutService) {}

  /** The profile's own facts, class, servants and church, for the account screen. */
  @Get()
  @ApiOkResponse({ type: ProfileAboutDto })
  async read(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
  ): Promise<ProfileAboutDto> {
    const a = await this.about.about(req.coreScope!.tenantId!, profileId);
    return {
      display_name: a.displayName,
      gender: a.gender,
      study_year: a.studyYear,
      next_study_year: a.nextStudyYear,
      moves_up_on: a.movesUpOn,
      church: a.church,
      classes: a.classes,
      servants: a.servants,
      deacon: a.deacon,
      married: a.married,
      marriage_date: a.marriageDate,
      photo_url: a.photoUpdatedAt ? `/v1/profiles/${profileId}/photo` : null,
      photo_updated_at: a.photoUpdatedAt?.toISOString() ?? null,
    };
  }
}
