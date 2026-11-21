import { ValidationError } from 'class-validator';
import { fieldProblems } from './validation';

describe('fieldProblems', () => {
  it('names each failing field, including nested ones', () => {
    const errors = [
      Object.assign(new ValidationError(), {
        property: 'op_id',
        constraints: { isUuid: 'op_id must be a UUID' },
      }),
      Object.assign(new ValidationError(), {
        property: 'marks',
        children: [
          Object.assign(new ValidationError(), {
            property: '0',
            children: [
              Object.assign(new ValidationError(), {
                property: 'item',
                constraints: { isString: 'item must be a string' },
              }),
            ],
          }),
        ],
      }),
    ];
    expect(fieldProblems(errors)).toEqual([
      { field: 'op_id', problems: ['op_id must be a UUID'] },
      { field: 'marks.0.item', problems: ['item must be a string'] },
    ]);
  });
});
