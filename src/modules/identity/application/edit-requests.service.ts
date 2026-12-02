import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { cairoToday, dateToDay, dayToDate } from '../../../platform/time/day';
import { changedFields, checkEdit, EditValues } from '../domain/edit-request';
import { EditDecided, EditRequested } from '../events';
import { EditRequestRepository, EditRequestRow } from '../infra/edit-request.repository';
import { PersonRepository } from '../infra/person.repository';
import { ProfileContactRepository } from '../infra/profile-contact.repository';
import { CORE_REF_PREFIX } from './link-review.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A request with the profile's name, for the servant's list. */
export interface EditRequestView extends EditRequestRow {
  displayName: string;
  personRef: string | null;
}

/**
 * Edit requests (S-083, owner 27 November 2026): a person asks to change their own data and
 * the class servant decides. A profile written in the app (`core:` person) changes in the Core
 * at once; a Church Admin person's change goes to Church Admin (integration sends it on
 * edit.decided), whose sync brings it back. One waiting request per profile.
 */
@Injectable()
export class EditRequestsService {
  constructor(
    private readonly requests: EditRequestRepository,
    private readonly people: PersonRepository,
    private readonly contacts: ProfileContactRepository,
    private readonly outbox: Outbox,
  ) {}

  /** In the profile's own transaction. The same op_id returns the first request. */
  async ask(
    tenantId: string,
    accountId: string,
    profileId: string,
    input: { opId: string; changes: EditValues; note?: string | null },
    now = new Date(),
  ): Promise<EditRequestRow> {
    const earlier = await this.requests.byOp(accountId, input.opId);
    if (earlier) return earlier;
    const { values, problems } = checkEdit(input.changes, cairoToday(now));
    if (problems.length > 0) {
      throw new CoreError('validation_failed', 'A field is invalid', {
        fields: problems.map((p) => ({ ...p, field: `changes.${p.field}` })),
      });
    }
    const current = await this.current(profileId);
    const changes = changedFields(current, values);
    if (Object.keys(changes).length === 0) {
      throw new CoreError('validation_failed', 'Nothing differs from the profile', {
        fields: [{ field: 'changes', problems: ['changes must differ from the profile now'] }],
      });
    }
    if (await this.requests.pendingOf(profileId)) {
      throw new CoreError('conflict', 'An edit request is already waiting for the servant');
    }
    const note = input.note?.trim() || null;
    const row = await this.requests.create({
      tenantId,
      profileId,
      accountId,
      opId: input.opId,
      changes,
      current,
      note,
    });
    await this.outbox.publish(EditRequested, { request_id: row.id, profile_id: profileId });
    return row;
  }

  mine(profileId: string): Promise<EditRequestRow[]> {
    return this.requests.ofProfile(profileId);
  }

  /** The person withdraws a waiting request. Withdrawing it again changes nothing. */
  async withdraw(profileId: string, requestId: string, now = new Date()): Promise<EditRequestRow> {
    const row = UUID.test(requestId) ? await this.requests.find(requestId) : null;
    if (!row || row.profileId !== profileId) throw new CoreError('not_found', 'Unknown request');
    if (row.state === 'pending') {
      await this.requests.decide(row.id, {
        state: 'withdrawn',
        appliedIn: null,
        decidedBy: null,
        decidedAt: now,
        reason: null,
      });
    } else if (row.state !== 'withdrawn') {
      throw new CoreError('conflict', 'This request was decided already');
    }
    return (await this.requests.find(row.id))!;
  }

  // The servant's review: system work, after supervision checked his reach.

  async pendingFor(profileIds: string[]): Promise<EditRequestView[]> {
    const rows = await this.requests.pendingFor(profileIds);
    return Promise.all(rows.map((r) => this.view(r)));
  }

  /** The profile a request is about, or null for an unknown id. */
  async profileOf(requestId: string): Promise<string | null> {
    if (!UUID.test(requestId)) return null;
    return (await this.requests.find(requestId))?.profileId ?? null;
  }

  /**
   * Approves or rejects a waiting request. The same decision again returns it; the other
   * decision on a decided request is 409. An approved change of a profile written in the app
   * is made now; a Church Admin person's goes to Church Admin.
   */
  async decide(
    requestId: string,
    decision: 'approved' | 'rejected',
    deciderProfileId: string,
    reason: string | null,
    now = new Date(),
  ): Promise<EditRequestView> {
    const row = UUID.test(requestId) ? await this.requests.find(requestId) : null;
    if (!row) throw new CoreError('not_found', 'Unknown request');
    if (row.state !== 'pending') {
      if (row.state === decision) return this.view(row);
      throw new CoreError('conflict', `This request is ${row.state}`);
    }
    let appliedIn: 'core' | 'church_admin' | null = null;
    if (decision === 'approved') {
      const held = await this.people.editable(row.profileId);
      appliedIn = held?.personRef?.startsWith(CORE_REF_PREFIX) ? 'core' : 'church_admin';
      if (appliedIn === 'core') await this.apply(row);
    }
    await this.requests.decide(row.id, {
      state: decision,
      appliedIn,
      decidedBy: deciderProfileId,
      decidedAt: now,
      reason: decision === 'rejected' ? reason?.trim() || null : null,
    });
    await this.outbox.publish(EditDecided, {
      request_id: row.id,
      profile_id: row.profileId,
      state: decision,
      applied_in: appliedIn,
    });
    return this.view((await this.requests.find(row.id))!);
  }

  /**
   * For integration: what to send Church Admin for an approved request (system work).
   * `decidedBy` is the profile of the servant who approved it (S-109).
   */
  async approvedForChurchAdmin(
    requestId: string,
  ): Promise<{ personRef: string; changes: EditValues; decidedBy: string | null } | null> {
    const row = await this.requests.find(requestId);
    if (!row || row.state !== 'approved' || row.appliedIn !== 'church_admin') return null;
    const held = await this.people.editable(row.profileId);
    if (!held?.personRef || held.personRef.startsWith(CORE_REF_PREFIX)) return null;
    return { personRef: held.personRef, changes: row.changes, decidedBy: row.decidedBy };
  }

  /** The profile's values now. A Church Admin person's numbers are kept as HMAC only: null. */
  private async current(profileId: string): Promise<EditValues> {
    const [held, contact] = await Promise.all([
      this.people.editable(profileId),
      this.contacts.find(profileId),
    ]);
    if (!held) throw new CoreError('not_found', 'Unknown profile');
    const out: EditValues = {
      name: held.displayName,
      father_phone: contact?.fatherPhone ?? null,
      mother_phone: contact?.motherPhone ?? null,
    };
    if (held.birthDate) out.birth_date = dateToDay(held.birthDate);
    if (held.gender === 'male' || held.gender === 'female') out.gender = held.gender;
    if (held.studyYear !== null) out.study_year = held.studyYear;
    if (contact?.phone) out.phone = contact.phone;
    return out;
  }

  private async apply(row: EditRequestRow): Promise<void> {
    const c = row.changes;
    await this.people.patch(row.profileId, {
      ...(c.name !== undefined && { displayName: c.name }),
      ...(c.gender !== undefined && { gender: c.gender }),
      ...(c.birth_date !== undefined && { birthDate: dayToDate(c.birth_date) }),
      ...(c.study_year !== undefined && { studyYear: c.study_year }),
    });
    if (c.phone !== undefined || c.father_phone !== undefined || c.mother_phone !== undefined) {
      const before = await this.contacts.find(row.profileId);
      await this.contacts.save(row.tenantId, row.profileId, {
        phone: c.phone ?? before?.phone ?? null,
        fatherPhone: c.father_phone !== undefined ? c.father_phone : (before?.fatherPhone ?? null),
        motherPhone: c.mother_phone !== undefined ? c.mother_phone : (before?.motherPhone ?? null),
      });
    }
  }

  private async view(row: EditRequestRow): Promise<EditRequestView> {
    const held = await this.people.editable(row.profileId);
    return { ...row, displayName: held?.displayName ?? '', personRef: held?.personRef ?? null };
  }
}
