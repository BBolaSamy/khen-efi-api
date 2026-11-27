import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing';

/**
 * S-082 the church library: the priest adds books from Church Admin as Google Drive links (no
 * file is kept), for the whole church or the stages chosen. The app lists the profile's books
 * with its own reading; servants see counts only.
 */
describe('S-082 the library', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class8: string;
  let servant: string;
  let priest: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object) => integrationPut(app, path, body).expect(200);
    await put('cohorts/class-8', {
      name: 'فصل مار مرقس',
      kind: 'class',
      study_year: 8,
      updated_at: AT,
    });
    await put('people/5512', personBody({ study_year: 8 }));
    await put('people/900', personBody({ name: 'مينا سامح جرجس', family_ref: null, phones: {} }));
    await put('people/950', personBody({ name: 'أبونا بيشوي', family_ref: null, phones: {} }));
    const assign = (ref: string, body: object) =>
      put(`assignments/${ref}`, { updated_at: AT, ...body });
    await assign('m-5512', { kind: 'membership', person_ref: '5512', cohort_ref: 'class-8' });
    await assign('a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-8',
      permissions: ['view'],
    });
    await assign('a-950', { kind: 'priest', person_ref: '950' });
    class8 = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-8' } }),
      )
    ).id;
    servant = await servantSession(app, 'uid-900', '900');
    priest = await servantSession(app, 'uid-950', '950');
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  /** Mina (prep, school year 8) joins from the class link. */
  async function mina() {
    const invite = await http(app)
      .post(`/v1/cohorts/${class8}/invite`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    const me = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', me.bearer)
      .send({
        op_id: randomUUID(),
        invite: invite.body.token,
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '01012345678',
        gender: 'male',
        study_year: 8,
      })
      .expect(200);
    await app.get(OutboxWorker).drain(200);
    return { bearer: me.bearer, profileId: res.body.profile_id as string };
  }

  function add(by: string, body: object) {
    return http(app)
      .post('/v1/library/books')
      .set('Authorization', by)
      .send({ op_id: randomUUID(), title: 'بستان الرهبان', drive_url: DRIVE, ...body });
  }

  it('the priest adds a book as a link; the app shows it to the stages chosen, new', async () => {
    const m = await mina();
    const all = await add(priest, {
      title: 'بستان الرهبان',
      author: 'آباء البرية',
      category: 'سير القديسين',
      pages: 240,
      note: 'اقرأوا فصل كل يوم',
    }).expect(200);
    expect(all.body).toMatchObject({
      title: 'بستان الرهبان',
      author: 'آباء البرية',
      pages: 240,
      drive_url: DRIVE,
      drive_file_id: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
      stages: [],
      opened_count: 0,
      finished_count: 0,
    });
    await add(priest, { title: 'كتاب الثانوي', stages: ['secondary'] }).expect(200);
    await add(priest, { title: 'كتاب الإعدادي', stages: ['prep'] }).expect(200);

    const shelf = await http(app)
      .get(`/v1/profiles/${m.profileId}/library`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(shelf.body.items.map((b: { title: string }) => b.title)).toEqual([
      'كتاب الإعدادي',
      'بستان الرهبان',
    ]);
    expect(shelf.body.items[1]).toEqual({
      id: all.body.id,
      title: 'بستان الرهبان',
      author: 'آباء البرية',
      category: 'سير القديسين',
      pages: 240,
      note: 'اقرأوا فصل كل يوم',
      drive_url: DRIVE,
      drive_file_id: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
      stages: [],
      added_at: expect.any(String),
      fresh: true,
      opened: false,
      finished: false,
      page: null,
      opened_at: null,
      finished_at: null,
    });
    // Only the link: no file, nothing else stored.
    await expect(asSystem(owner, CHURCH_ID, (tx) => tx.libraryBook.count())).resolves.toBe(3);
  });

  it('only the priest adds or removes; a servant sees the books with counts', async () => {
    await add(servant, {}).expect(403);
    const book = await add(priest, {}).expect(200);
    await http(app)
      .delete(`/v1/library/books/${book.body.id}`)
      .set('Authorization', servant)
      .expect(403);
    const list = await http(app).get('/v1/library/books').set('Authorization', servant).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ id: book.body.id, opened_count: 0 });
    // A makhdoum's session has no supervision scope.
    const m = await mina();
    await http(app).get('/v1/library/books').set('Authorization', m.bearer).expect(403);
  });

  it('refuses a link that is not one Drive file, and an unknown stage', async () => {
    const folder = await add(priest, {
      drive_url: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz',
    }).expect(422);
    expect(folder.body.error.details.fields[0].field).toBe('drive_url');
    const other = await add(priest, { drive_url: 'https://example.com/book.pdf' }).expect(422);
    expect(other.body.error.details.fields[0].field).toBe('drive_url');
    const stage = await add(priest, { stages: ['kindergarten'] }).expect(422);
    expect(stage.body.error.details.fields[0].field).toBe('stages');
    await add(priest, { title: '' }).expect(422);
  });

  it('the same op_id adds one book', async () => {
    const opId = randomUUID();
    const first = await add(priest, { op_id: opId }).expect(200);
    const again = await add(priest, { op_id: opId, title: 'غيره' }).expect(200);
    expect(again.body.id).toBe(first.body.id);
    expect(again.body.title).toBe('بستان الرهبان');
    await expect(asSystem(owner, CHURCH_ID, (tx) => tx.libraryBook.count())).resolves.toBe(1);
  });

  it('opening, a page and finishing are the profile’s own; servants see the counts', async () => {
    const m = await mina();
    const book = await add(priest, { pages: 100 }).expect(200);
    const read = (body: object) =>
      http(app)
        .post(`/v1/profiles/${m.profileId}/library/${book.body.id}/reading`)
        .set('Authorization', m.bearer)
        .send({ op_id: randomUUID(), ...body });

    const opened = await read({}).expect(200);
    expect(opened.body).toMatchObject({ opened: true, fresh: false, finished: false, page: null });
    expect(opened.body.opened_at).toEqual(expect.any(String));
    await read({ page: 40 }).expect(200);
    await read({ page: 101 }).expect(422);
    const opId = randomUUID();
    const done = await read({ op_id: opId, finished: true }).expect(200);
    expect(done.body).toMatchObject({ page: 40, finished: true });
    // The same op_id again changes nothing, even with other values.
    const replay = await read({ op_id: opId, finished: false, page: 5 }).expect(200);
    expect(replay.body).toMatchObject({ page: 40, finished: true });
    expect(replay.body.finished_at).toBe(done.body.finished_at);

    const list = await http(app).get('/v1/library/books').set('Authorization', servant).expect(200);
    expect(list.body.items[0]).toMatchObject({ opened_count: 1, finished_count: 1 });
  });

  it('a book of another stage, a removed or unknown book: 404', async () => {
    const m = await mina();
    const secondary = await add(priest, { stages: ['secondary'] }).expect(200);
    const read = (id: string) =>
      http(app)
        .post(`/v1/profiles/${m.profileId}/library/${id}/reading`)
        .set('Authorization', m.bearer)
        .send({ op_id: randomUUID() });
    await read(secondary.body.id).expect(404);
    await read(randomUUID()).expect(404);
    await read('not-a-uuid').expect(404);

    const book = await add(priest, {}).expect(200);
    const remove = () =>
      http(app).delete(`/v1/library/books/${book.body.id}`).set('Authorization', priest);
    await remove().expect(204);
    await remove().expect(204);
    await read(book.body.id).expect(404);
    const shelf = await http(app)
      .get(`/v1/profiles/${m.profileId}/library`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(shelf.body.items).toEqual([]);
    await http(app)
      .delete(`/v1/library/books/${randomUUID()}`)
      .set('Authorization', priest)
      .expect(404);
  });

  it('with notify, tells the readers of its stages once, by push', async () => {
    const m = await mina();
    await add(priest, { title: 'كتاب الثانوي', stages: ['secondary'], notify: true }).expect(200);
    const book = await add(priest, {
      title: 'بستان الرهبان',
      notify: true,
      notify_text: 'كتاب جميل للصوم، اقروه سوا',
    }).expect(200);
    expect(book.body.notify_text).toBe('كتاب جميل للصوم، اقروه سوا');
    const plain = await add(priest, { title: 'كتاب تاني', notify: true }).expect(200);
    expect(plain.body.notify_text).toBeNull();
    await add(priest, { title: 'من غير إشعار' }).expect(200);
    await app.get(OutboxWorker).drain(200);
    const items = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.inboxItem.findMany({ where: { profileId: m.profileId, kind: 'library' } }),
    );
    expect(items.map((i) => [i.data, i.body])).toEqual(
      expect.arrayContaining([
        [{ book_id: book.body.id }, 'مينا، كتاب جميل للصوم، اقروه سوا'],
        [{ book_id: plain.body.id }, 'مينا، في كتاب جديد في المكتبة'],
      ]),
    );
    expect(items).toHaveLength(2);
  });
});
