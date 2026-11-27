import { Injectable } from '@nestjs/common';
import { EditRequestView, IdentityService } from '../../identity';
import { CoreError } from '../../../platform/errors/core-error';
import { AccessLogRepository } from '../infra/access-log.repository';
import { SupervisionRepository } from '../infra/supervision.repository';
import { Servant, ServantAccess } from './servant-access';

/**
 * Church Admin's «تعديل بيانات» (S-083): the class servant sees what each person asked to
 * change next to what the Core holds, and approves or rejects it. Reading a request reads the
 * person's data, so each list writes access_log.
 */
@Injectable()
export class EditReviewsService {
  constructor(
    private readonly access: ServantAccess,
    private readonly identity: IdentityService,
    private readonly repo: SupervisionRepository,
    private readonly log: AccessLogRepository,
  ) {}

  async list(accountId: string, cohortId: string): Promise<EditRequestView[]> {
    return this.access.run(accountId, 'edit-requests.list', async (servant) => {
      const cohorts = await this.access.cohortSubtree(servant, cohortId);
      const views = await this.identity.pendingEditRequests(await this.repo.membersOf(cohorts));
      await this.log.record(
        views.map((v) => ({
          tenantId: servant.tenantId,
          profileId: v.profileId,
          readerProfileId: servant.profileId,
          readerAccountId: servant.accountId,
          what: 'edit_request',
          detail: v.id,
        })),
      );
      return views;
    });
  }

  async decide(
    accountId: string,
    requestId: string,
    decision: 'approved' | 'rejected',
    reason: string | null = null,
  ): Promise<EditRequestView> {
    return this.access.run(accountId, `edit-requests.${decision}`, async (servant) => {
      await this.assertReaches(servant, requestId);
      return this.identity.decideEditRequest(requestId, decision, servant.profileId, reason);
    });
  }

  private async assertReaches(servant: Servant, requestId: string): Promise<void> {
    const profileId = await this.identity.editRequestProfile(requestId);
    if (!profileId) throw new CoreError('not_found', 'Unknown request');
    const reach = this.access.reach(servant);
    if (reach.all) return;
    const cohorts = await this.repo.cohortsOf([profileId]);
    if (!cohorts.some((c) => reach.cohortIds.has(c))) {
      throw new CoreError('forbidden', 'This person is not in your cohorts');
    }
  }
}
