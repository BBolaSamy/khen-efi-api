/**
 * Breaking changes between two OpenAPI documents, under /v1 only:
 * a removed path or operation, a removed field, a changed type or format, a removed enum
 * value (including error codes), a new required parameter or request field.
 */
type Json = Record<string, unknown>;
export interface Doc {
  paths?: Record<string, Record<string, Json>>;
  components?: { schemas?: Record<string, Json> };
}

const METHODS = ['get', 'put', 'post', 'delete', 'patch'];

const show = (v: unknown): string =>
  typeof v === 'string' ? v : (JSON.stringify(v) ?? 'undefined');

export function findBreakingChanges(base: Doc, head: Doc): string[] {
  const problems: string[] = [];
  const resolve = (doc: Doc, schema: Json | undefined): Json | undefined => {
    const ref = schema?.$ref;
    if (typeof ref !== 'string') return schema;
    return doc.components?.schemas?.[ref.split('/').pop() ?? ''];
  };

  const compareSchema = (
    b: Json | undefined,
    h: Json | undefined,
    where: string,
    direction: 'request' | 'response',
    seen: Set<string>,
  ): void => {
    const key = `${where}|${JSON.stringify(b?.$ref)}|${JSON.stringify(h?.$ref)}`;
    if (seen.has(key)) return;
    seen.add(key);
    const bs = resolve(base, b);
    const hs = resolve(head, h);
    if (!bs) return;
    if (!hs) {
      problems.push(`${where}: schema removed`);
      return;
    }
    for (const attr of ['type', 'format']) {
      if (bs[attr] !== undefined && bs[attr] !== hs[attr]) {
        problems.push(`${where}: ${attr} changed from ${show(bs[attr])} to ${show(hs[attr])}`);
      }
    }
    if (Array.isArray(bs.enum)) {
      const headValues = new Set(Array.isArray(hs.enum) ? hs.enum : []);
      for (const v of bs.enum) {
        if (!headValues.has(v)) problems.push(`${where}: enum value ${JSON.stringify(v)} removed`);
      }
    }
    const bProps = (bs.properties ?? {}) as Record<string, Json>;
    const hProps = (hs.properties ?? {}) as Record<string, Json>;
    for (const [name, prop] of Object.entries(bProps)) {
      if (!(name in hProps)) problems.push(`${where}.${name}: field removed`);
      else compareSchema(prop, hProps[name], `${where}.${name}`, direction, seen);
    }
    if (direction === 'request') {
      const before = new Set((bs.required ?? []) as string[]);
      for (const name of (hs.required ?? []) as string[]) {
        if (!before.has(name)) problems.push(`${where}.${name}: new required field`);
      }
    }
    if (bs.items) compareSchema(bs.items as Json, hs.items as Json, `${where}[]`, direction, seen);
  };

  for (const [path, baseItem] of Object.entries(base.paths ?? {})) {
    if (!path.startsWith('/v1/')) continue;
    const headItem = head.paths?.[path];
    for (const method of METHODS) {
      const bOp = baseItem[method];
      if (!bOp) continue;
      const op = `${method.toUpperCase()} ${path}`;
      const hOp = headItem?.[method];
      if (!hOp) {
        problems.push(`${op}: operation removed`);
        continue;
      }
      const params = (o: Json) =>
        new Map(
          ((o.parameters ?? []) as Json[]).map((p) => [`${String(p.in)}:${String(p.name)}`, p]),
        );
      const bParams = params(bOp);
      const hParams = params(hOp);
      for (const [name, p] of bParams) {
        const hp = hParams.get(name);
        if (!hp) problems.push(`${op}: parameter ${name} removed`);
        else
          compareSchema(
            p.schema as Json,
            hp.schema as Json,
            `${op} parameter ${name}`,
            'request',
            new Set(),
          );
      }
      for (const [name, p] of hParams) {
        if (!bParams.has(name) && p.required === true)
          problems.push(`${op}: new required parameter ${name}`);
      }
      const body = (o: Json) =>
        ((o.requestBody as Json | undefined)?.content as Record<string, Json> | undefined)?.[
          'application/json'
        ]?.schema as Json | undefined;
      compareSchema(body(bOp), body(hOp), `${op} request`, 'request', new Set());

      const bResponses = (bOp.responses ?? {}) as Record<string, Json>;
      const hResponses = (hOp.responses ?? {}) as Record<string, Json>;
      for (const [status, r] of Object.entries(bResponses)) {
        const hr = hResponses[status];
        if (!hr) {
          if (/^2/.test(status)) problems.push(`${op}: response ${status} removed`);
          continue;
        }
        const schema = (x: Json) =>
          (x.content as Record<string, Json> | undefined)?.['application/json']?.schema as
            Json | undefined;
        compareSchema(schema(r), schema(hr), `${op} response ${status}`, 'response', new Set());
      }
    }
  }

  // Error codes are part of the contract wherever they are used.
  const codes = (doc: Doc) => new Set((doc.components?.schemas?.ErrorCode?.enum ?? []) as string[]);
  const headCodes = codes(head);
  for (const code of codes(base)) {
    if (!headCodes.has(code)) problems.push(`error code "${code}" removed`);
  }
  return [...new Set(problems)];
}
