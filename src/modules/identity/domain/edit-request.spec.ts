import { changedFields, checkEdit } from './edit-request';

const TODAY = '2026-11-27';

describe('edit requests: what a person may ask to change', () => {
  it('normalizes a name, a past birth date, a school year and mobile numbers', () => {
    expect(
      checkEdit(
        {
          name: '  مينا   عادل فهيم ',
          birth_date: '2015-03-14',
          gender: 'male',
          study_year: 9,
          phone: '010 1234 5678',
          father_phone: '٠١١١٢٣٤٥٦٧٨',
          mother_phone: null,
        },
        TODAY,
      ),
    ).toEqual({
      values: {
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        gender: 'male',
        study_year: 9,
        phone: '+201012345678',
        father_phone: '+201112345678',
        mother_phone: null,
      },
      problems: [],
    });
  });

  it('names each field it refuses', () => {
    const { problems } = checkEdit(
      {
        name: 'Mina',
        birth_date: '2027-01-01',
        study_year: 19,
        phone: '12345',
        gender: 'other' as never,
      },
      TODAY,
    );
    expect(problems.map((p) => p.field)).toEqual([
      'name',
      'birth_date',
      'gender',
      'study_year',
      'phone',
    ]);
    expect(checkEdit({ name: 'مينا' }, TODAY).problems[0]?.field).toBe('name');
    expect(checkEdit({ birth_date: '2015-02-30' }, TODAY).problems[0]?.field).toBe('birth_date');
    expect(checkEdit({ phone: null as never }, TODAY).problems[0]?.field).toBe('phone');
  });

  it('keeps only what differs from the profile now', () => {
    expect(
      changedFields(
        { name: 'مينا عادل فهيم', study_year: 8, father_phone: null },
        { name: 'مينا عادل فهيم', study_year: 9, father_phone: null, mother_phone: null },
      ),
    ).toEqual({ study_year: 9 });
    expect(changedFields({ phone: '+201012345678' }, { phone: '+201012345678' })).toEqual({});
  });
});
