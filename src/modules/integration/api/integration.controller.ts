import { Body, Controller, HttpCode, Param, Put, Req, Res } from '@nestjs/common';
import { ApiAcceptedResponse, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { IntegrationRoute } from '../../../platform/auth/decorators';
import { CoreError } from '../../../platform/errors/core-error';
import { IntegrationService } from '../application/integration.service';
import { PersonDto, PersonSyncDto, UserDto, UserSyncDto } from './integration.dto';

/** Church Admin ids and Firebase uids: letters, digits and _ . : - only. */
export const REF = /^[A-Za-z0-9_.:-]{1,128}$/;

function refParam(ref: string): string {
  if (!REF.test(ref)) throw new CoreError('not_found', 'Unknown reference');
  return ref;
}

/** Church Admin's backend only, with the server key. Each PUT carries the full record. */
@ApiTags('integration')
@ApiHeader({ name: 'X-Integration-Key', required: true, description: 'The server key' })
@IntegrationRoute()
@Controller('v1/integration')
export class IntegrationController {
  constructor(private readonly integration: IntegrationService) {}

  /** Creates or updates the profile of this person. An older updated_at changes nothing. */
  @Put('people/:ref')
  @HttpCode(200)
  @ApiOkResponse({ type: PersonSyncDto })
  async putPerson(
    @Req() req: AuthRequest,
    @Param('ref') ref: string,
    @Body() body: PersonDto,
  ): Promise<PersonSyncDto> {
    const personRef = refParam(ref);
    const result = await this.integration.syncPerson(
      req.coreScope!.tenantId!,
      {
        personRef,
        name: body.name,
        gender: body.gender ?? null,
        birthDate: body.birth_date ?? null,
        studyYear: body.study_year ?? null,
        familyRef: body.family_ref ?? null,
        phones: {
          self: body.phones?.self ?? [],
          father: body.phones?.father ?? [],
          mother: body.phones?.mother ?? [],
        },
        deleted: body.deleted ?? false,
      },
      new Date(body.updated_at),
    );
    return { person_ref: personRef, ...result };
  }

  /**
   * An approved user gets an account that can sign in, linked to his person's profile on the
   * "servant" program. A disabled or unapproved one loses every session. A user whose person
   * has not arrived is kept and answered with 202.
   */
  @Put('users/:uid')
  @HttpCode(200)
  @ApiOkResponse({ type: UserSyncDto })
  @ApiAcceptedResponse({ type: UserSyncDto, description: 'Kept until the person arrives' })
  async putUser(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
    @Param('uid') uid: string,
    @Body() body: UserDto,
  ): Promise<UserSyncDto> {
    const userUid = refParam(uid);
    const result = await this.integration.syncUser(
      req.coreScope!.tenantId!,
      { uid: userUid, personRef: body.person_ref, state: body.state },
      new Date(body.updated_at),
    );
    if (result.state === 'waiting_for_person') res.status(202);
    return { uid: userUid, ...result };
  }
}
