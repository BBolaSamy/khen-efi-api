import { Injectable } from '@nestjs/common';
import { EditRequestView, IdentityService } from '../../identity';
import { CoreError } from '../../../platform/errors/core-error';
import { AccessLogRepository } from '../infra/access-log.repository';
import { SupervisionRepository } from '../infra/supervision.repository';
import { Servant, ServantAccess } from './servant-access';

/**
 * Church Admin's «تعديل بيانات» (S-083): the class servant sees what each person he follows
 * (within his assignment's scope) asked to change next to what the Core holds, and approves
 * or rejects it. Reading a request reads the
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
      // Only the people he follows: a member within his assignment's scope (design section 9).
      const members = await this.repo.membersOf(cohorts);
      const followed = await this.access.followed(servant, members);
      const views = await this.identity.pendingEditRequests(
        members.filter((id) => followed.has(id)),
      );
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

  /** The request is a person's he follows: in a cohort he reaches, within his scope. */
  private async assertReaches(servant: Servant, requestId: string): Promise<void> {
    const profileId = await this.identity.editRequestProfile(requestId);
    if (!profileId) throw new CoreError('not_found', 'Unknown request');
    if (!(await this.access.followed(servant, [profileId])).has(profileId)) {
      throw new CoreError('forbidden', 'This person is not in your cohorts');
    }
  }
}
