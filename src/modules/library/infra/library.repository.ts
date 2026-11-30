import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface BookRecord {
  id: string;
  title: string;
  author: string | null;
  category: string | null;
  pages: number | null;
  note: string | null;
  driveUrl: string;
  driveFileId: string;
  notifyText: string | null;
  stages: string[];
  addedBy: string;
  createdAt: Date;
}

export interface NewBook {
  opId: string;
  title: string;
  author: string | null;
  category: string | null;
  pages: number | null;
  note: string | null;
  driveUrl: string;
  driveFileId: string;
  notifyText: string | null;
  stages: string[];
  addedBy: string;
}

export interface ReadingRecord {
  bookId: string;
  openedAt: Date;
  page: number | null;
  finishedAt: Date | null;
  lastOpId: string;
}

const BOOK = {
  id: true,
  title: true,
  author: true,
  category: true,
  pages: true,
  note: true,
  driveUrl: true,
  driveFileId: true,
  notifyText: true,
  stages: true,
  addedBy: true,
  createdAt: true,
} as const;

/**
 * library_book (the church's books, links only) and library_reading (each profile's reading).
 * Books are written as system work; a reading is the profile's own row (row-level security).
 */
@Injectable()
export class LibraryRepository {
  constructor(private readonly db: Db) {}

  async bookByOpId(tenantId: string, opId: string): Promise<BookRecord | null> {
    return this.db.client.libraryBook.findUnique({
      where: { tenantId_opId: { tenantId, opId } },
      select: BOOK,
    });
  }

  async addBook(tenantId: string, book: NewBook): Promise<BookRecord> {
    return this.db.client.libraryBook.create({ data: { tenantId, ...book }, select: BOOK });
  }

  /** A book of the church that was not removed. */
  async book(id: string): Promise<BookRecord | null> {
    return this.db.client.libraryBook.findFirst({ where: { id, removedAt: null }, select: BOOK });
  }

  /** Removes it from the library; the row and its readings stay. False when already removed. */
  async removeBook(id: string, by: string, at: Date): Promise<boolean> {
    const res = await this.db.client.libraryBook.updateMany({
      where: { id, removedAt: null },
      data: { removedAt: at, removedBy: by },
    });
    return res.count > 0;
  }

  async bookExists(id: string): Promise<boolean> {
    return (await this.db.client.libraryBook.count({ where: { id } })) > 0;
  }

  /** The church's books, newest first. */
  async books(): Promise<BookRecord[]> {
    return this.db.client.libraryBook.findMany({
      where: { removedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: BOOK,
    });
  }

  async readingsOf(profileId: string): Promise<Map<string, ReadingRecord>> {
    const rows = await this.db.client.libraryReading.findMany({
      where: { profileId },
      select: { bookId: true, openedAt: true, page: true, finishedAt: true, lastOpId: true },
    });
    return new Map(rows.map((r) => [r.bookId, r]));
  }

  async saveReading(
    tenantId: string,
    profileId: string,
    bookId: string,
    r: { page: number | null; finishedAt: Date | null; opId: string },
  ): Promise<void> {
    await this.db.client.libraryReading.upsert({
      where: { profileId_bookId: { profileId, bookId } },
      update: { page: r.page, finishedAt: r.finishedAt, lastOpId: r.opId },
      create: {
        tenantId,
        profileId,
        bookId,
        page: r.page,
        finishedAt: r.finishedAt,
        lastOpId: r.opId,
      },
    });
  }

  /** The first answer of a reading write with this op_id, if the profile sent it before. */
  async answerOf(profileId: string, opId: string): Promise<unknown> {
    const row = await this.db.client.libraryReadingOp.findUnique({
      where: { profileId_opId: { profileId, opId } },
      select: { response: true },
    });
    return row?.response ?? null;
  }

  /** Keeps a reading write's op_id with its answer (a concurrent twin keeps the first). */
  async recordAnswer(
    tenantId: string,
    profileId: string,
    bookId: string,
    opId: string,
    response: object,
  ): Promise<void> {
    await this.db.client.libraryReadingOp.createMany({
      data: [
        {
          tenantId,
          profileId,
          bookId,
          opId,
          response: response,
        },
      ],
      skipDuplicates: true,
    });
  }

  /** Books each profile finished in [from, to) (system work: every profile's row). */
  async finishedBetween(profileIds: string[], from: Date, to: Date): Promise<Map<string, number>> {
    if (profileIds.length === 0) return new Map();
    const rows = await this.db.client.libraryReading.groupBy({
      by: ['profileId'],
      where: { profileId: { in: profileIds }, finishedAt: { gte: from, lt: to } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.profileId, r._count._all]));
  }

  async eraseReadings(profileId: string): Promise<number> {
    return (await this.db.client.libraryReading.deleteMany({ where: { profileId } })).count;
  }

  /** How many profiles opened and finished each book (system work: every profile's row). */
  async counts(bookIds: string[]): Promise<Map<string, { opened: number; finished: number }>> {
    if (bookIds.length === 0) return new Map();
    const rows = await this.db.client.$queryRaw<
      { book_id: string; opened: bigint; finished: bigint }[]
    >`
      SELECT book_id, count(*) AS opened, count(finished_at) AS finished
        FROM library_reading
       WHERE book_id = ANY(${bookIds}::uuid[])
       GROUP BY book_id`;
    return new Map(
      rows.map((r) => [r.book_id, { opened: Number(r.opened), finished: Number(r.finished) }]),
    );
  }
}
