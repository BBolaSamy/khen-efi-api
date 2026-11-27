import { driveFileId, FRESH_DAYS, isForStage, isFresh, nextReading } from './books';

describe('library rules', () => {
  const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz_-123';

  it('takes the file id from the share links Drive gives', () => {
    expect(driveFileId(`https://drive.google.com/file/d/${ID}/view?usp=sharing`)).toBe(ID);
    expect(driveFileId(`https://drive.google.com/file/d/${ID}`)).toBe(ID);
    expect(driveFileId(`https://drive.google.com/open?id=${ID}`)).toBe(ID);
    expect(driveFileId(`https://drive.google.com/uc?id=${ID}&export=download`)).toBe(ID);
    expect(driveFileId(`https://docs.google.com/document/d/${ID}/edit`)).toBe(ID);
    expect(driveFileId(`  https://drive.google.com/file/d/${ID}/view  `)).toBe(ID);
  });

  it('refuses anything that is not one Drive file over https', () => {
    expect(driveFileId(`http://drive.google.com/file/d/${ID}/view`)).toBeNull();
    expect(driveFileId(`https://drive.google.com/drive/folders/${ID}`)).toBeNull();
    expect(driveFileId(`https://evil.example/file/d/${ID}/view`)).toBeNull();
    expect(driveFileId(`https://drive.google.com.evil.example/file/d/${ID}`)).toBeNull();
    expect(driveFileId(`https://user:pw@drive.google.com/file/d/${ID}`)).toBeNull();
    expect(driveFileId('https://drive.google.com/file/d/short/view')).toBeNull();
    expect(driveFileId('https://drive.google.com/open')).toBeNull();
    expect(driveFileId('not a url')).toBeNull();
  });

  it('shows a book to the whole church, or to the stages chosen', () => {
    expect(isForStage([], 'prep')).toBe(true);
    expect(isForStage([], null)).toBe(true);
    expect(isForStage(['prep', 'secondary'], 'prep')).toBe(true);
    expect(isForStage(['prep'], 'primary')).toBe(false);
    expect(isForStage(['prep'], null)).toBe(false);
  });

  it('is new for a week, until opened', () => {
    const added = new Date('2026-11-20T10:00:00Z');
    const within = new Date(added.getTime() + (FRESH_DAYS * 24 - 1) * 3600_000);
    const after = new Date(added.getTime() + FRESH_DAYS * 24 * 3600_000);
    expect(isFresh(added, false, within)).toBe(true);
    expect(isFresh(added, true, within)).toBe(false);
    expect(isFresh(added, false, after)).toBe(false);
  });

  it('keeps the page and the finish unless the profile changes them', () => {
    expect(nextReading(null, {})).toEqual({ page: null, finished: false });
    expect(nextReading(null, { page: 12 })).toEqual({ page: 12, finished: false });
    expect(nextReading({ page: 12, finished: false }, { finished: true })).toEqual({
      page: 12,
      finished: true,
    });
    expect(nextReading({ page: 12, finished: true }, { page: 30 })).toEqual({
      page: 30,
      finished: true,
    });
    expect(nextReading({ page: 30, finished: true }, { finished: false })).toEqual({
      page: 30,
      finished: false,
    });
  });
});
