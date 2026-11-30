import { ModuleRef } from '@nestjs/core';
import { Inject, Injectable } from '@nestjs/common';
import { SignedTokens } from '../../../platform/auth/signed-token';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { SystemWork } from '../../../platform/database/system-work';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { RateLimiter } from '../../../platform/rate-limit/rate-limiter';
import { CHURCH_SETTINGS, ChurchSettingsReader } from '../../../platform/ports/church-settings';
import { type Day, cairoToday, dateToDay, dayToDate } from '../../../platform/time/day';
import { LinkRequested, ProfileLinked } from '../events';
import { decideJoin, writtenOpensExisting } from '../domain/join';
import { FULL_NAME_PROBLEM, isFullName, isPastDay, PAST_DAY_PROBLEM } from '../domain/form-fields';
import { normalizePhone } from '../domain/normalize';
import { evaluate, evaluateInCohort } from '../domain/matching';
import { matchWithTwins } from '../domain/twins';
import { AccountRepository } from '../infra/account.repository';
import { LinkRequestRepository, LinkRequestRow } from '../infra/link-request.repository';
import { PersonRepository } from '../infra/person.repository';
import { LinkReviewService } from './link-review.service';
import { PhoneHasher } from './phone-hasher';
import { ProfilesService } from './profiles.service';

const DAY_MS = 24 * 60 * 60_000;

export interface JoinEntry {
  opId: string;
  name: string;
  birthDate: Day;
  phone: string;
  /** The guardian's answer to the twin question: one of the first names offered. */
  choice?: string;
  /** A class invite token (S-035): the search stays inside that class. */
  invite?: string;
  /** "self": the child's own account (S-073), only from the church's minimum study year. */
  role?: 'self' | 'guardian';
  /**
   * A profile the person writes from a class link (S-080): sent with `invite`, it always waits
   * for the class servant, who links it to a suggested person or makes a new profile.
   */
  written?: {
    gender: 'male' | 'female';
    studyYear: number;
    fatherPhone?: string;
    motherPhone?: string;
  };
}

/** The purpose a class invite token is signed for. */
export const CLASS_INVITE = 'class-invite';

/** What the guardian is told. Never a name or anything else he did not type. */
export interface JoinResult {
  outcome: 'linked' | 'pending' | 'not_found' | 'which_one';
  profileId: string | null;
  requestId: string | null;
  /** Twins only: the first names to choose from. The one exception to "no names". */
  choices: string[] | null;
}

/**
 * A guardian links a child by typing his data once (design section 7). The match reads the
 * unlinked people of the church, so it runs as system work for that church, after the
 * caller's own limits are checked.
 */
@Injectable()
export class JoinService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly system: SystemWork,
    private readonly limiter: RateLimiter,
    private readonly hasher: PhoneHasher,
    private readonly people: PersonRepository,
    private readonly requests: LinkRequestRepository,
    private readonly accounts: AccountRepository,
    private readonly profiles: ProfilesService,
    private readonly outbox: Outbox,
    private readonly tokens: SignedTokens,
    private readonly moduleRef: ModuleRef,
    private readonly reviews: LinkReviewService,
  ) {}

  /** The church's settings are features' (design section 10), read through their port. */
  private get settings(): ChurchSettingsReader {
    return this.moduleRef.get<ChurchSettingsReader>(CHURCH_SETTINGS, { strict: false });
  }

  async join(
    accountId: string,
    ip: string,
    entry: JoinEntry,
    now = new Date(),
  ): Promise<JoinResult> {
    const invite = entry.invite === undefined ? null : this.readInvite(entry.invite, now);
    const tenantId = invite?.tenantId ?? this.config.integrationTenantId;
    if (!tenantId) throw new CoreError('conflict', 'Joining is not open yet');
    const phoneHash = this.hasher.hash(entry.phone);
    if (!phoneHash) {
      throw new CoreError('validation_failed', 'Not a mobile number', {
        fields: [{ field: 'phone', problems: ['phone must be an Egyptian mobile number'] }],
      });
    }
    // A birth date that has not come is impossible on any join, as on the edit form.
    if (!isPastDay(entry.birthDate, cairoToday(now))) {
      throw new CoreError('validation_failed', 'Not a birth date', {
        fields: [{ field: 'birth_date', problems: [PAST_DAY_PROBLEM] }],
      });
    }
    const written = entry.written ? this.writtenOf(entry, invite) : null;
    this.limiter.consume(`join:ip:${ip}`, this.config.rateLimits.join_per_ip_per_day, DAY_MS);

    return this.system.forTenantInRequest(tenantId, 'profiles.join', async () => {
      const earlier = await this.requests.findByOp(accountId, entry.opId);
      if (earlier) return this.resultOf(earlier);
      const tries = await this.requests.attemptsSince(accountId, new Date(now.getTime() - DAY_MS));
      if (tries >= this.config.rateLimits.join_per_account_per_day) {
        throw new CoreError('rate_limited', 'Too many attempts today', {
          retry_after_seconds: 24 * 60 * 60,
        });
      }

      const rows = invite
        ? await this.people.candidatesAmong(
            tenantId,
            await this.profiles.cohortMembers(invite.cohortId),
            accountId,
          )
        : await this.people.candidates(tenantId, dayToDate(entry.birthDate), phoneHash, accountId);
      const result = matchWithTwins(
        { name: entry.name, birthDate: entry.birthDate, phoneHash },
        rows.map((r) => ({
          personRef: r.personRef,
          name: r.name,
          birthDate: r.birthDate ? dateToDay(r.birthDate) : null,
          phoneHashes: r.phoneHashes,
        })),
        entry.choice,
        invite ? evaluateInCohort : evaluate,
      );
      const byRef = new Map(rows.map((r) => [r.personRef, r]));
      // A written profile is the person's own unless they say a guardian fills it.
      const role = entry.role ?? (written ? 'self' : 'guardian');
      if (role === 'self') {
        const min = await this.settings.get(tenantId, 'min_independent_study_year');
        const years = written
          ? [written.studyYear]
          : result.candidates.map((c) => byRef.get(c.personRef)?.studyYear);
        const young = years.some((year) => year !== null && year !== undefined && year < min);
        if (young) {
          throw new CoreError(
            'validation_failed',
            'Below this study year a guardian links the child',
            {
              fields: [{ field: 'role', problems: [`role self needs study year ${min} or above`] }],
            },
          );
        }
      }
      const target = result.candidate ? byRef.get(result.candidate.personRef)! : null;
      if (written) {
        // The servant gave the link: it opens at once (owner, 27 November 2026). It continues
        // the person Church Admin holds only when that is safe on an unverified number.
        const existing =
          target &&
          writtenOpensExisting(result, {
            linked: target.linked,
            hasData: await this.profiles.hasSpiritualData(target.profileId),
          })
            ? target.profileId
            : null;
        const request = await this.requests.create({
          tenantId,
          accountId,
          opId: entry.opId,
          profileId: null,
          candidateIds: result.candidates.map((c) => byRef.get(c.personRef)!.profileId),
          tier: result.tier,
          state: 'pending',
          twin: result.twin,
          source: 'written',
          role,
          typedName: entry.name.trim(),
          typedBirthDate: dayToDate(entry.birthDate),
          phoneHash,
          linkedAt: null,
          written,
        });
        await this.reviews.openWritten(request, written, existing, now);
        return this.resultOf((await this.requests.find(request.id))!);
      }
      const state = result.question
        ? ('question' as const)
        : decideJoin(
            result,
            target && {
              linked: target.linked,
              hasData: await this.profiles.hasSpiritualData(target.profileId),
            },
          );

      const linked = state === 'provisional';
      const request = await this.requests.create({
        tenantId,
        accountId,
        opId: entry.opId,
        profileId: target?.profileId ?? null,
        candidateIds: result.candidates.map((c) => byRef.get(c.personRef)!.profileId),
        tier: result.tier,
        state,
        twin: result.twin,
        role,
        typedName: entry.name.trim(),
        typedBirthDate: dayToDate(entry.birthDate),
        phoneHash,
        linkedAt: linked ? now : null,
      });
      if (state === 'pending') {
        await this.outbox.publish(LinkRequested, {
          request_id: request.id,
          profile_ids: request.profileId ? [request.profileId] : request.candidateIds,
        });
      }
      if (linked && target) {
        await this.accounts.addLink(accountId, tenantId, target.profileId, role);
        await this.outbox.publish(ProfileLinked, {
          profile_id: target.profileId,
          person_ref: target.personRef,
          account_id: accountId,
        });
      }
      return this.resultOf(request);
    });
  }

  /** The written profile, checked: it is sent from a class link, with valid numbers. */
  private writtenOf(entry: JoinEntry, invite: { cohortId: string } | null) {
    const w = entry.written!;
    if (!invite) {
      throw new CoreError('validation_failed', 'A written profile is sent from a class link', {
        fields: [{ field: 'invite', problems: ['invite is required with gender and study_year'] }],
      });
    }
    const problems: { field: string; problems: string[] }[] = [];
    // No Church Admin record will correct it: the full name is taken at the form.
    if (!isFullName(entry.name)) problems.push({ field: 'name', problems: [FULL_NAME_PROBLEM] });
    const number = (field: string, raw: string | undefined): string | null => {
      if (raw === undefined || raw.trim() === '') return null;
      const normalized = normalizePhone(raw);
      if (!normalized)
        problems.push({ field, problems: [`${field} must be an Egyptian mobile number`] });
      return normalized;
    };
    const phone = number('phone', entry.phone);
    const fatherPhone = number('father_phone', w.fatherPhone);
    const motherPhone = number('mother_phone', w.motherPhone);
    if (problems.length > 0 || !phone) {
      throw new CoreError('validation_failed', 'The written profile is not valid', {
        fields: problems,
      });
    }
    return {
      cohortId: invite.cohortId,
      gender: w.gender,
      studyYear: w.studyYear,
      phone,
      fatherPhone,
      motherPhone,
    };
  }

  private readInvite(token: string, now: Date): { tenantId: string; cohortId: string } {
    const payload = this.tokens.verify(CLASS_INVITE, token, now);
    if (!payload || typeof payload.t !== 'string' || typeof payload.c !== 'string') {
      throw new CoreError('validation_failed', 'The invite link is not valid or has expired', {
        fields: [{ field: 'invite', problems: ['invite is altered or expired'] }],
      });
    }
    return { tenantId: payload.t, cohortId: payload.c };
  }

  /** The answer for a stored attempt: the same one on every repeat of its op_id. */
  async resultOf(r: LinkRequestRow): Promise<JoinResult> {
    switch (r.state) {
      case 'provisional':
      case 'approved':
        return { outcome: 'linked', profileId: r.profileId, requestId: r.id, choices: null };
      case 'pending':
        return { outcome: 'pending', profileId: null, requestId: r.id, choices: null };
      case 'question': {
        const held = await this.people.held(r.candidateIds);
        const first = (name: string) => name.trim().split(/\s+/)[0] ?? '';
        const order = new Map(r.candidateIds.map((id, i) => [id, i]));
        const choices = held
          .sort((a, b) => order.get(a.id)! - order.get(b.id)!)
          .map((p) => first(p.displayName));
        return { outcome: 'which_one', profileId: null, requestId: null, choices };
      }
      default:
        return { outcome: 'not_found', profileId: null, requestId: null, choices: null };
    }
  }
}
