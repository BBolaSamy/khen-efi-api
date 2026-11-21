import { Body, Controller, HttpCode, Param, Put, Req } from '@nestjs/common';
import { ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { IntegrationRoute } from '../../../platform/auth/decorators';
import { CoreError } from '../../../platform/errors/core-error';
import { IntegrationService } from '../application/integration.service';
import { PersonDto, PersonSyncDto } from './integration.dto';

const REF = /^[A-Za-z0-9_.:-]{1,100}$/;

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
}
