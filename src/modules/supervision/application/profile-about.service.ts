import { Injectable } from '@nestjs/common';
import { SystemWork } from '../../../platform/database/system-work';
import { cairoToday, Day, nextNayrouz } from '../../../platform/time/day';
import { IdentityService } from '../../identity';
import { SupervisionRepository } from '../infra/supervision.repository';

/** What the account screen shows about a profile («بياناتي»). */
export interface ProfileAbout {
  displayName: string | null;
  gender: string | null;
  /** School year 1-18 (1-6 primary, 7-9 prep, 10-12 secondary, 13-18 university). */
  studyYear: number | null;
  /** The year it moves up to at the next Nayrouz, and when; null at the last year. */
  nextStudyYear: number | null;
  movesUpOn: Day | null;
  church: string | null;
  classes: { id: string; name: string }[];
  /** The servants of those classes, by name («خادمك»). */
  servants: string[];
}

/**
 * The profile's own facts with its class and servants (the app's account screen). Class and
 * servants are other people's rows, so it runs as system work for the profile's church, after
 * the guard checked the account opens the profile. Names only: no one else's data.
 */
@Injectable()
export class ProfileAboutService {
  constructor(
    private readonly system: SystemWork,
    private readonly identity: IdentityService,
    private readonly repo: SupervisionRepository,
  ) {}

  async about(tenantId: string, profileId: string, now = new Date()): Promise<ProfileAbout> {
    return this.system.forTenantInRequest(tenantId, 'profiles.about', async () => {
      const [names, facts, church, memberOf] = await Promise.all([
        this.identity.profileNames([profileId]),
        this.identity.personFacts(tenantId, [profileId]),
        this.identity.tenantName(tenantId),
        this.repo.memberOf(profileId),
      ]);
      const classes = (await this.repo.cohorts(memberOf))
        .filter((c) => c.kind === 'class')
        .map((c) => ({ id: c.id, name: c.name }));
      const servantIds = await this.repo.servantsIn(classes.map((c) => c.id));
      const servantNames = await this.identity.profileNames(servantIds);
      const fact = facts.get(profileId);
      const studyYear = fact?.studyYear ?? null;
      const movesUp = studyYear !== null && studyYear < 18;
      return {
        displayName: names.get(profileId) ?? null,
        gender: fact?.gender ?? null,
        studyYear,
        nextStudyYear: movesUp ? studyYear + 1 : null,
        movesUpOn: movesUp ? nextNayrouz(cairoToday(now)) : null,
        church,
        classes,
        servants: servantIds.flatMap((id) => {
          const name = servantNames.get(id);
          return name ? [name] : [];
        }),
      };
    });
  }
}
