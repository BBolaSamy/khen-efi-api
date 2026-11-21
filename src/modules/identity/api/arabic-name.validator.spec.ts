import { validate } from 'class-validator';
import { IsArabicName } from './arabic-name.validator';

class Entry {
  @IsArabicName()
  name!: string;
}

const check = async (name: unknown) => {
  const entry = Object.assign(new Entry(), { name });
  return (await validate(entry)).map((e) => e.constraints);
};

describe('@IsArabicName', () => {
  it('accepts an Arabic name', async () => {
    await expect(check('مينا عادل جرجس')).resolves.toEqual([]);
  });

  it('refuses a name with non-Arabic letters, with a message naming the field', async () => {
    await expect(check('Mina عادل')).resolves.toEqual([
      { isArabicName: 'name must be written in Arabic letters' },
    ]);
    await expect(check(42)).resolves.toHaveLength(1);
  });
});
