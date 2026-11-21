import { findBreakingChanges } from './diff';

/** A small contract: one read and one write, the shared error codes. */
function contract() {
  return {
    paths: {
      '/v1/profiles/{id}/days/{day}': {
        get: {
          parameters: [
            { in: 'path', name: 'id', required: true, schema: { type: 'string' } },
            { in: 'path', name: 'day', required: true, schema: { type: 'string', format: 'date' } },
          ],
          responses: {
            '200': {
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Day' } } },
            },
          },
        },
        post: {
          requestBody: {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Mark' } } },
          },
          responses: {
            '201': {
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Day' } } },
            },
          },
        },
      },
      '/health': { get: { responses: { '200': {} } } },
    },
    components: {
      schemas: {
        Day: {
          type: 'object',
          properties: {
            day: { type: 'string', format: 'date' },
            complete: { type: 'boolean' },
            marks: { type: 'array', items: { $ref: '#/components/schemas/Item' } },
          },
        },
        Item: {
          type: 'object',
          properties: { key: { type: 'string' }, done: { type: 'boolean' } },
        },
        Mark: {
          type: 'object',
          required: ['op_id'],
          properties: { op_id: { type: 'string' }, item: { type: 'string' } },
        },
        ErrorCode: { type: 'string', enum: ['not_found', 'conflict', 'validation_failed'] },
      },
    },
  };
}

type Contract = ReturnType<typeof contract>;
const changed = (edit: (c: Contract) => void) => {
  const head = contract();
  edit(head);
  return findBreakingChanges(contract(), head);
};

describe('findBreakingChanges', () => {
  it('finds nothing for an identical contract', () => {
    expect(findBreakingChanges(contract(), contract())).toEqual([]);
  });

  it('allows additions: a new path, a new optional field, a new error code', () => {
    expect(
      changed((c) => {
        (c.paths as Record<string, unknown>)['/v1/streak'] = { get: { responses: {} } };
        (c.components.schemas.Day.properties as Record<string, unknown>).streak = {
          type: 'integer',
        };
        c.components.schemas.ErrorCode.enum.push('rate_limited');
      }),
    ).toEqual([]);
  });

  it('fails on a removed path or operation', () => {
    expect(
      changed((c) => delete (c.paths as Record<string, unknown>)['/v1/profiles/{id}/days/{day}']),
    ).toEqual([
      'GET /v1/profiles/{id}/days/{day}: operation removed',
      'POST /v1/profiles/{id}/days/{day}: operation removed',
    ]);
  });

  it('fails on a removed response field, also inside arrays', () => {
    expect(
      changed((c) => delete (c.components.schemas.Item.properties as Record<string, unknown>).done),
    ).toContain('GET /v1/profiles/{id}/days/{day} response 200.marks[].done: field removed');
  });

  it('fails on a changed type or format', () => {
    const problems = changed((c) => {
      c.components.schemas.Day.properties.complete = { type: 'string' } as never;
      c.paths['/v1/profiles/{id}/days/{day}'].get.parameters[1]!.schema = {
        type: 'string',
      } as never;
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        'GET /v1/profiles/{id}/days/{day} response 200.complete: type changed from boolean to string',
        'GET /v1/profiles/{id}/days/{day} parameter path:day: format changed from date to undefined',
      ]),
    );
  });

  it('fails on a removed error code', () => {
    expect(
      changed((c) => (c.components.schemas.ErrorCode.enum = ['not_found', 'conflict'])),
    ).toEqual(['error code "validation_failed" removed']);
  });

  it('fails on a new required request field or parameter', () => {
    const problems = changed((c) => {
      c.components.schemas.Mark.required.push('item');
      c.paths['/v1/profiles/{id}/days/{day}'].get.parameters.push({
        in: 'query',
        name: 'tz',
        required: true,
        schema: { type: 'string' },
      });
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        'POST /v1/profiles/{id}/days/{day} request.item: new required field',
        'GET /v1/profiles/{id}/days/{day}: new required parameter query:tz',
      ]),
    );
  });

  it('ignores paths outside /v1', () => {
    expect(changed((c) => delete (c.paths as Record<string, unknown>)['/health'])).toEqual([]);
  });
});
