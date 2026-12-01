import { Injectable, OnModuleInit } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { cairoToday, dayToDate } from '../../../platform/time/day';
import { ProfileFacet, ProfileRef, Stage, IdentityService } from '../../identity';
import { logger } from '../../../platform/logging/logger';
import { NotificationRequested } from '../../../platform/ports/notification-request';
import { parseDefinition, PointValues, ProgramDefinition } from '../domain/definition';
import { DEFAULT_TEMPLATES, render, TemplateKind } from '../domain/templates';
import { EnrollmentRecord, EnrollmentRepository } from '../infra/enrollment.repository';
import { ProgramRepository, ProgramVersionRecord } from '../infra/program.repository';
import { EnrollmentChanged } from '../events';

export interface ProgramVersion {
  id: string;
  programId: string;
  stage: string;
  skin: string;
  version: number;
  definition: ProgramDefinition;
}

export interface CurrentEnrollment {
  level: number;
  part: number;
  levelSince: Date;
  version: ProgramVersion;
}

function toVersion(record: ProgramVersionRecord): ProgramVersion {
  return { ...record, definition: parseDefinition(record.definition) };
}

/** Programs of each stage, their immutable versions, and which version each profile follows. */
@Injectable()
export class ProgramsService implements OnModuleInit {
  constructor(
    private readonly programs: ProgramRepository,
    private readonly enrollments: EnrollmentRepository,
    private readonly identity: IdentityService,
    private readonly outbox: Outbox,
  ) {}

  /** The dashboard (S-101): profiles of a church per current stage (system mode). */
  profilesPerStage(tenantId: string): Promise<{ stage: string; profiles: number }[]> {
    return this.enrollments.currentPerStage(tenantId);
  }

  /** The dashboard (S-102): the church's profiles currently on this stage (system mode). */
  profileIdsInStage(tenantId: string, stage: string): Promise<string[]> {
    return this.enrollments.profileIdsInStage(tenantId, stage);
  }

  onModuleInit(): void {
    this.identity.registerFacet('programs', (refs) => this.facets(refs));
    this.identity.onProfileCreated('programs.enroll', (p) => this.enroll(p, p.stage));
  }

  /** The current version of a program. */
  async latestVersion(programId: string): Promise<ProgramVersion> {
    const record = await this.programs.latestVersionOfProgram(programId);
    if (!record) throw new CoreError('not_found', 'Unknown program');
    return toVersion(record);
  }

  async versionById(id: string): Promise<ProgramVersion> {
    const record = await this.programs.versionById(id);
    if (!record) throw new CoreError('not_found', 'Unknown program version');
    return toVersion(record);
  }

  /** Enrolls a profile in its stage's current version, unless it already follows that program. */
  async enroll(ref: ProfileRef, stage: Stage, now = new Date()): Promise<void> {
    const version = await this.programs.latestVersionForStage(stage);
    if (!version) throw new CoreError('not_found', `No program for stage ${stage}`);
    const current = (await this.enrollments.currentFor([ref.profileId])).get(ref.profileId);
    if (current?.programId === version.programId) return;
    // A move to another stage (S-074): the old enrollment closes and the new one keeps the
    // level, the part and its start, so nothing of the profile's progress changes.
    if (current) await this.enrollments.closeOpen(ref.profileId, now);
    await this.enrollments.create({
      tenantId: ref.tenantId,
      profileId: ref.profileId,
      programVersionId: version.id,
      levelSince: current?.levelSince ?? dayToDate(cairoToday(now)),
      level: current?.level,
      part: current?.part,
    });
    await this.outbox.publish(EnrollmentChanged, {
      profile_id: ref.profileId,
      program_version_id: version.id,
      stage,
    });
  }

  /** What each profile follows, in one query (follow-up screens). */
  async currentMany(
    profileIds: string[],
  ): Promise<Map<string, { programVersionId: string; stage: Stage; level: number; part: number }>> {
    const rows = await this.enrollments.currentFor(profileIds);
    return new Map(
      [...rows].map(([id, e]) => [
        id,
        {
          programVersionId: e.programVersionId,
          stage: e.stage as Stage,
          level: e.level,
          part: e.part,
        },
      ]),
    );
  }

  /** Every stage that has a program. */
  async stages(): Promise<string[]> {
    return this.programs.stages();
  }

  /** The stage of the program the profile follows, or null when it follows none. */
  async currentStage(profileId: string): Promise<Stage | null> {
    const current = (await this.enrollments.currentFor([profileId])).get(profileId);
    return current ? (current.stage as Stage) : null;
  }

  /** The stage each profile follows now; a profile with no program is left out. */
  async stagesOf(profileIds: string[]): Promise<Map<string, string>> {
    const current = await this.enrollments.currentFor(profileIds);
    return new Map([...current].map(([id, e]) => [id, e.stage]));
  }

  /** What each thing is worth on the points board for each profile, by its current version. */
  async pointValuesOf(profileIds: string[]): Promise<Map<string, PointValues>> {
    const current = await this.enrollments.currentFor(profileIds);
    const byVersion = new Map<string, PointValues>();
    const out = new Map<string, PointValues>();
    for (const [id, e] of current) {
      if (!byVersion.has(e.programVersionId)) {
        byVersion.set(
          e.programVersionId,
          (await this.versionById(e.programVersionId)).definition.points,
        );
      }
      out.set(id, byVersion.get(e.programVersionId)!);
    }
    return out;
  }

  /** What the profile follows today: its version (with the rules) and its level. */
  async currentEnrollment(profileId: string): Promise<CurrentEnrollment> {
    const current = (await this.enrollments.currentFor([profileId])).get(profileId);
    if (!current) throw new CoreError('conflict', 'This profile is not enrolled in a program yet');
    return {
      level: current.level,
      part: current.part,
      levelSince: current.levelSince,
      version: await this.versionById(current.programVersionId),
    };
  }

  /**
   * Writes a notification text from the profile's stage template, the owner's first name
   * first. A template the version lacks falls back to the default, with a warning.
   */
  async compose(
    profileId: string,
    template: TemplateKind,
    params: Record<string, string | number> = {},
  ): Promise<{ title: string; body: string }> {
    const { version } = await this.currentEnrollment(profileId);
    let text = version.definition.notifications?.[template];
    if (!text) {
      logger.warn(
        { profile_id: profileId, template, program_version: version.id },
        'notification template missing: using the default',
      );
      text = DEFAULT_TEMPLATES[template];
    }
    const firstName = await this.identity.firstName(profileId);
    return { title: firstName, body: render(firstName, text, params) };
  }

  /** NOTIFICATION_TEXTS: the stage's items with their default reminder time (version 4). */
  async reminderTimes(profileId: string): Promise<{ key: string; time: string | null }[]> {
    const { version } = await this.currentEnrollment(profileId);
    return version.definition.items.map((i) => ({ key: i.key, time: i.reminder_time ?? null }));
  }

  /** Composes a notification and asks notifications to deliver it (after the commit). */
  async requestNotification(input: {
    profileId: string;
    kind: string;
    template: TemplateKind;
    params?: Record<string, string | number>;
    data?: Record<string, string>;
    dedupeKey?: string;
    groupTemplate?: TemplateKind;
    groupParams?: Record<string, string | number>;
    atHour?: string;
  }): Promise<void> {
    const { title, body } = await this.compose(input.profileId, input.template, input.params);
    const group = input.groupTemplate
      ? await this.compose(input.profileId, input.groupTemplate, input.groupParams)
      : null;
    await this.outbox.publish(NotificationRequested, {
      profile_id: input.profileId,
      kind: input.kind,
      title,
      body,
      data: input.data ?? {},
      dedupe_key: input.dedupeKey ?? null,
      group_body: group?.body ?? null,
      at_hour: input.atHour ?? null,
    });
  }

  /** Sets the level and part of the current enrollment; the part starts on `since`. */
  async setLevel(
    profileId: string,
    level: number,
    part: number,
    since: Date,
    opId?: string,
  ): Promise<void> {
    await this.enrollments.updateCurrentLevel(profileId, level, part, since, opId);
  }

  /** A level set by hand with this op_id already (S-063). */
  async levelOpIdUsed(profileId: string, opId: string): Promise<boolean> {
    return this.enrollments.levelOpIdUsed(profileId, opId);
  }

  /** Enrolled profiles of the current church, a batch at a time (system mode). */
  enrolledProfileIds(after: string | null, limit: number): Promise<string[]> {
    return this.enrollments.profileIdsAfter(after, limit);
  }

  /** The Cairo day the profile's first enrollment started. */
  async firstEnrollmentDay(profileId: string): Promise<string> {
    const startedAt = await this.enrollments.firstStartedAt(profileId);
    if (!startedAt)
      throw new CoreError('conflict', 'This profile is not enrolled in a program yet');
    return cairoToday(startedAt);
  }

  private async facets(refs: ProfileRef[]): Promise<Map<string, Partial<ProfileFacet>>> {
    const current = await this.enrollments.currentFor(refs.map((r) => r.profileId));
    const facet = (e: EnrollmentRecord): Partial<ProfileFacet> => ({
      stage: e.stage as Stage,
      programId: e.programId,
    });
    return new Map([...current].map(([id, e]) => [id, facet(e)]));
  }
}
