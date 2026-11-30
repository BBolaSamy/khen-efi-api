import { Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SystemWork } from '../../../platform/database/system-work';
import { FEATURE_GATE, FeatureGate } from '../../../platform/ports/feature-gate';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { ProgramsService } from '../../programs';
import { SupervisionService } from '../../supervision';
import { driveFileId, isForStage, isFresh, nextReading } from '../domain/books';
import { BookAdded } from '../events';
import { BookRecord, LibraryRepository } from '../infra/library.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The push when the priest writes nothing: generic, no title or name in it. */
export const GENERIC_BOOK_TEXT = 'في كتاب جديد في المكتبة';
/** Profiles told per page when a book is added. */
const BATCH = 200;

export interface BookInput {
  opId: string;
  title: string;
  author?: string | null;
  category?: string | null;
  pages?: number | null;
  note?: string | null;
  driveUrl: string;
  /** Empty or absent: the whole church. */
  stages?: string[];
  notify?: boolean;
  /** What the push says, written by the priest; absent: a generic text. */
  notifyText?: string | null;
}

/** A book as the app shows it to one profile. */
export interface ShelfBook extends BookRecord {
  fresh: boolean;
  opened: boolean;
  finished: boolean;
  page: number | null;
  openedAt: Date | null;
  finishedAt: Date | null;
}

/** A book as Church Admin lists it, with how many opened and finished it. */
export interface AdminBook extends BookRecord {
  openedCount: number;
  finishedCount: number;
}

/**
 * The church library (S-082, owner 27 November 2026). The priest adds and removes books from
 * Church Admin; a book is a Google Drive link with its details, for the whole church or the
 * stages chosen. The Core keeps links only, never files. The app lists the profile's books
 * with its own reading; servants see counts, never who read what.
 */
@Injectable()
export class LibraryService implements OnModuleInit {
  constructor(
    private readonly repo: LibraryRepository,
    private readonly programs: ProgramsService,
    private readonly supervision: SupervisionService,
    private readonly system: SystemWork,
    private readonly outbox: Outbox,
    private readonly moduleRef: ModuleRef,
  ) {}

  onModuleInit(): void {
    this.outbox.on(BookAdded, 'library.announce', async ({ tenantId, payload }) => {
      if (!tenantId) return;
      const book = await this.repo.book(payload.book_id);
      if (book) await this.announce(book);
    });
  }

  // Church Admin.

  async add(accountId: string, input: BookInput): Promise<AdminBook> {
    return this.supervision.asChurchAdmin(accountId, 'library.add', async (who) => {
      if (!who.priest) throw new CoreError('forbidden', 'Only the priest adds books');
      const again = await this.repo.bookByOpId(who.tenantId, input.opId);
      if (again) return this.withCounts(again);
      const fileId = driveFileId(input.driveUrl);
      if (!fileId) {
        throw new CoreError('validation_failed', 'Not a Google Drive file link', {
          fields: [
            { field: 'drive_url', problems: ['drive_url must be a link to one Google Drive file'] },
          ],
        });
      }
      const stages = [...new Set(input.stages ?? [])];
      const known = await this.programs.stages();
      const unknown = stages.find((s) => !known.includes(s));
      if (unknown !== undefined) {
        throw new CoreError('validation_failed', `Unknown stage ${unknown}`, {
          fields: [{ field: 'stages', problems: [`unknown stage ${unknown}`] }],
        });
      }
      const book = await this.repo.addBook(who.tenantId, {
        opId: input.opId,
        title: input.title.trim(),
        author: clean(input.author),
        category: clean(input.category),
        pages: input.pages ?? null,
        note: clean(input.note),
        driveUrl: input.driveUrl.trim(),
        driveFileId: fileId,
        notifyText: clean(input.notifyText),
        stages,
        addedBy: who.profileId,
      });
      if (input.notify) await this.outbox.publish(BookAdded, { book_id: book.id });
      return { ...book, openedCount: 0, finishedCount: 0 };
    });
  }

  /** Removes a book from the library. Removing it again changes nothing. */
  async remove(accountId: string, bookId: string, now = new Date()): Promise<void> {
    await this.supervision.asChurchAdmin(accountId, 'library.remove', async (who) => {
      if (!who.priest) throw new CoreError('forbidden', 'Only the priest removes books');
      if (!UUID.test(bookId) || !(await this.repo.bookExists(bookId))) {
        throw new CoreError('not_found', 'Unknown book');
      }
      await this.repo.removeBook(bookId, who.profileId, now);
    });
  }

  /**
   * Every book of the church with its counts, for any servant or the priest. A library that
   * is off everywhere the caller serves (the whole church for the priest) is not shown to him
   * either (design section 10): 403 feature_disabled.
   */
  async adminList(accountId: string): Promise<AdminBook[]> {
    return this.supervision.asChurchAdmin(accountId, 'library.list', async (who) => {
      const services = who.priest ? null : await this.supervision.servicesServedBy(who.profileId);
      const gate = this.moduleRef.get<FeatureGate>(FEATURE_GATE, { strict: false });
      if (!(await gate.isOnForServices(who.tenantId, 'library', services))) {
        throw new CoreError('feature_disabled', 'The library is off');
      }
      const books = await this.repo.books();
      const counts = await this.repo.counts(books.map((b) => b.id));
      return books.map((b) => ({
        ...b,
        openedCount: counts.get(b.id)?.opened ?? 0,
        finishedCount: counts.get(b.id)?.finished ?? 0,
      }));
    });
  }

  // The app, inside the profile's own transaction.

  async shelf(profileId: string, now = new Date()): Promise<ShelfBook[]> {
    const stage = (await this.programs.stagesOf([profileId])).get(profileId) ?? null;
    const readings = await this.repo.readingsOf(profileId);
    return (await this.repo.books())
      .filter((b) => isForStage(b.stages, stage))
      .map((b) => {
        const r = readings.get(b.id);
        return {
          ...b,
          fresh: isFresh(b.createdAt, r !== undefined, now),
          opened: r !== undefined,
          finished: r?.finishedAt != null,
          page: r?.page ?? null,
          openedAt: r?.openedAt ?? null,
          finishedAt: r?.finishedAt ?? null,
        };
      });
  }

  /**
   * The profile opened the book, reached a page, or finished it. The first call opens it.
   * The same op_id again changes nothing and answers the first result, even after newer
   * writes (every op_id is kept with its answer).
   */
  async read(
    tenantId: string,
    profileId: string,
    bookId: string,
    input: { opId: string; page?: number | null; finished?: boolean },
    now = new Date(),
  ): Promise<ShelfBook> {
    const book = UUID.test(bookId) ? await this.repo.book(bookId) : null;
    const stage = (await this.programs.stagesOf([profileId])).get(profileId) ?? null;
    if (!book || !isForStage(book.stages, stage)) throw new CoreError('not_found', 'Unknown book');
    const first = await this.repo.answerOf(profileId, input.opId);
    if (first) return storedShelfBook(first);
    if (input.page != null && book.pages != null && input.page > book.pages) {
      throw new CoreError('validation_failed', 'The book has fewer pages', {
        fields: [{ field: 'page', problems: ['page is beyond the last page of the book'] }],
      });
    }
    const before = (await this.repo.readingsOf(profileId)).get(bookId);
    if (before?.lastOpId !== input.opId) {
      const next = nextReading(
        before ? { page: before.page, finished: before.finishedAt !== null } : null,
        input,
      );
      await this.repo.saveReading(tenantId, profileId, bookId, {
        page: next.page,
        finishedAt: next.finished ? (before?.finishedAt ?? now) : null,
        opId: input.opId,
      });
    }
    const shelf = await this.shelf(profileId, now);
    const answer = shelf.find((b) => b.id === bookId)!;
    await this.repo.recordAnswer(tenantId, profileId, bookId, input.opId, answer);
    return answer;
  }

  /** LIBRARY_READER: books finished in a range, for the points board (S-086). */
  finishedBetween(profileIds: string[], from: Date, to: Date): Promise<Map<string, number>> {
    return this.repo.finishedBetween(profileIds, from, to);
  }

  private async withCounts(book: BookRecord): Promise<AdminBook> {
    const c = (await this.repo.counts([book.id])).get(book.id);
    return { ...book, openedCount: c?.opened ?? 0, finishedCount: c?.finished ?? 0 };
  }

  /** Tells every enrolled profile of the book's stages, once per book. */
  private async announce(book: BookRecord): Promise<void> {
    let after: string | null = null;
    for (;;) {
      const ids = await this.programs.enrolledProfileIds(after, BATCH);
      const stages = await this.programs.stagesOf(ids);
      for (const profileId of ids) {
        if (!isForStage(book.stages, stages.get(profileId) ?? null)) continue;
        await this.programs.requestNotification({
          profileId,
          kind: 'library',
          template: 'library_book',
          params: { message: book.notifyText ?? GENERIC_BOOK_TEXT },
          data: { book_id: book.id },
          dedupeKey: `library:${book.id}`,
        });
      }
      if (ids.length < BATCH) break;
      after = ids[ids.length - 1] ?? after;
    }
  }
}

/** A stored first answer: JSON gave its instants back as strings. */
function storedShelfBook(stored: unknown): ShelfBook {
  const b = stored as ShelfBook;
  const instant = (v: Date | string | null | undefined) => (v == null ? null : new Date(v));
  return {
    ...b,
    createdAt: new Date(b.createdAt),
    openedAt: instant(b.openedAt),
    finishedAt: instant(b.finishedAt),
  };
}

function clean(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}
