import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, Res } from '@nestjs/common';
import { ApiAcceptedResponse, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { IntegrationRoute } from '../../../platform/auth/decorators';
import { CoreError } from '../../../platform/errors/core-error';
import { IntegrationService } from '../application/integration.service';
import { ReconcileService } from '../application/reconcile.service';
import { SacramentExchange } from '../application/sacrament-exchange';
import {
  AssignmentDto,
  AssignmentSyncDto,
  CohortDto,
  CohortSyncDto,
  CountsDto,
  PersonDto,
  PersonSyncDto,
  ReconcileDto,
  ReconcileResultDto,
  SacramentsDto,
  SacramentsResultDto,
  UserDto,
  UserSyncDto,
} from './integration.dto';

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
  constructor(
    private readonly integration: IntegrationService,
    private readonly reconcile: ReconcileService,
    private readonly sacraments: SacramentExchange,
  ) {}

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
   * Confession and communion dates from Church Admin. Repeating them changes nothing. For a
   * person not synced yet they are kept (202) and recorded when the person arrives.
   */
  @Put('people/:ref/sacraments')
  @HttpCode(200)
  @ApiOkResponse({ type: SacramentsResultDto })
  @ApiAcceptedResponse({ type: SacramentsResultDto, description: 'Kept until the person arrives' })
  async putSacraments(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
    @Param('ref') ref: string,
    @Body() body: SacramentsDto,
  ): Promise<SacramentsResultDto> {
    const personRef = refParam(ref);
    const result = await this.sacraments.fromChurchAdmin(
      req.coreScope!.tenantId!,
      personRef,
      body.sacraments,
    );
    if (result.waiting) res.status(202);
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
      { uid: userUid, personRef: body.person_ref, state: body.state, admin: body.admin ?? false },
      new Date(body.updated_at),
    );
    if (result.state === 'waiting_for_person') res.status(202);
    return { uid: userUid, ...result };
  }

  /** Creates or updates a service, class or group. A deleted one is archived. */
  @Put('cohorts/:ref')
  @HttpCode(200)
  @ApiOkResponse({ type: CohortSyncDto })
  async putCohort(
    @Req() req: AuthRequest,
    @Param('ref') ref: string,
    @Body() body: CohortDto,
  ): Promise<CohortSyncDto> {
    const cohortRef = refParam(ref);
    const result = await this.integration.syncCohort(
      req.coreScope!.tenantId!,
      {
        ref: cohortRef,
        name: body.name,
        kind: body.kind,
        parentRef: body.parent_ref ?? null,
        studyYear: body.study_year ?? null,
        deleted: body.deleted ?? false,
      },
      new Date(body.updated_at),
    );
    return { ref: cohortRef, ...result };
  }

  /**
   * A membership puts the makhdoum in the cohort and on its stage. A servant's assignment
   * lets him follow the cohort's members within its scope. Removing one removes it at once.
   * One that points to a person or cohort not yet here is kept and answered with 202.
   */
  @Put('assignments/:ref')
  @HttpCode(200)
  @ApiOkResponse({ type: AssignmentSyncDto })
  @ApiAcceptedResponse({
    type: AssignmentSyncDto,
    description: 'Kept until what it points to arrives',
  })
  async putAssignment(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
    @Param('ref') ref: string,
    @Body() body: AssignmentDto,
  ): Promise<AssignmentSyncDto> {
    const assignmentRef = refParam(ref);
    const result = await this.integration.syncAssignment(
      req.coreScope!.tenantId!,
      {
        ref: assignmentRef,
        kind: body.kind,
        personRef: body.person_ref,
        cohortRef: body.cohort_ref ?? null,
        gender: body.scope?.gender ?? null,
        studyYear: body.scope?.study_year ?? null,
        permissions: body.permissions ?? [],
        deleted: body.deleted ?? false,
      },
      new Date(body.updated_at),
    );
    if (result.state?.startsWith('waiting_')) res.status(202);
    return { ref: assignmentRef, ...result };
  }

  /**
   * The nightly reconciliation, one page at a time: what is missing or stale in the Core,
   * and on the last page what the Core holds that was not sent.
   */
  @Post('reconcile')
  @HttpCode(200)
  @ApiOkResponse({ type: ReconcileResultDto })
  async reconcilePage(
    @Req() req: AuthRequest,
    @Body() body: ReconcileDto,
  ): Promise<ReconcileResultDto> {
    return this.reconcile.page(req.coreScope!.tenantId!, {
      runId: body.run_id,
      kind: body.kind,
      items: body.items.map((i) => ({ ref: i.ref, updatedAt: new Date(i.updated_at) })),
      lastPage: body.last_page,
      afterResend: body.after_resend ?? false,
    });
  }

  /** How many records of each kind the Core holds, to compare with Church Admin. */
  @Get('counts')
  @ApiOkResponse({ type: CountsDto })
  async counts(@Req() req: AuthRequest): Promise<CountsDto> {
    const c = await this.reconcile.counts(req.coreScope!.tenantId!);
    return { people: c.person, users: c.user, cohorts: c.cohort, assignments: c.assignment };
  }
}
