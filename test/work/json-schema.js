// A small checker of JSON Schema (draft 2020-12), for the tests only: the part of it that
// schemas/*.json use. A keyword it does not know is an error, so that a schema cannot
// say something this checker would silently pass.

const NOTES = new Set(['$schema', '$id', '$defs', '$comment', 'title', 'description', 'examples', 'default']);

const typeOf = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'number' && Number.isInteger(value) ? 'integer' : typeof value);
const isObject = (value) => typeOf(value) === 'object';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The errors of `value` against `schema`: `["/path: what"]`, empty when it is accepted. */
export function validate(schema, value) {
  const root = schema;
  const resolve = (ref) => {
    if (!ref.startsWith('#/')) throw new Error(`a $ref this checker does not follow: ${ref}`);
    return ref.slice(2).split('/').reduce((at, part) => {
      if (!isObject(at) || !(part in at)) throw new Error(`$ref to nothing: ${ref}`);
      return at[part];
    }, root);
  };

  function check(rule, v, path) {
    if (rule === true) return [];
    if (rule === false) return [`${path}: nothing is allowed here`];
    const errors = [];
    const fail = (what) => errors.push(`${path || '/'}: ${what}`);
    const passes = (sub, at = v, where = path) => check(sub, at, where).length === 0;
    for (const [keyword, arg] of Object.entries(rule)) {
      if (NOTES.has(keyword)) continue;
      switch (keyword) {
        case '$ref': errors.push(...check(resolve(arg), v, path)); break;
        case 'type': {
          const got = typeOf(v);
          if (![arg].flat().some((type) => type === got || (type === 'number' && got === 'integer'))) fail(`is ${got}, not ${[arg].flat().join(' or ')}`);
          break;
        }
        case 'const': if (!same(v, arg)) fail('is not the one value allowed'); break;
        case 'enum': if (!arg.some((one) => same(v, one))) fail('is none of the values allowed'); break;
        case 'pattern': if (typeof v === 'string' && !new RegExp(arg, 'u').test(v)) fail('does not match its pattern'); break;
        case 'maxLength': if (typeof v === 'string' && v.length > arg) fail(`is longer than ${arg}`); break;
        case 'minLength': if (typeof v === 'string' && v.length < arg) fail(`is shorter than ${arg}`); break;
        case 'minimum': if (typeof v === 'number' && v < arg) fail(`is under ${arg}`); break;
        case 'maximum': if (typeof v === 'number' && v > arg) fail(`is over ${arg}`); break;
        case 'exclusiveMinimum': if (typeof v === 'number' && v <= arg) fail(`is not over ${arg}`); break;
        case 'items': if (Array.isArray(v)) v.forEach((item, i) => errors.push(...check(arg, item, `${path}/${i}`))); break;
        case 'minItems': if (Array.isArray(v) && v.length < arg) fail(`has under ${arg} items`); break;
        case 'maxItems': if (Array.isArray(v) && v.length > arg) fail(`has over ${arg} items`); break;
        case 'uniqueItems': if (arg && Array.isArray(v) && v.some((item, i) => v.findIndex((other) => same(item, other)) !== i)) fail('has the same item twice'); break;
        case 'properties': if (isObject(v)) for (const [name, sub] of Object.entries(arg)) if (Object.hasOwn(v, name)) errors.push(...check(sub, v[name], `${path}/${name}`)); break;
        case 'patternProperties': if (isObject(v)) for (const [source, sub] of Object.entries(arg)) for (const name of Object.keys(v)) if (new RegExp(source, 'u').test(name)) errors.push(...check(sub, v[name], `${path}/${name}`)); break;
        case 'additionalProperties': {
          if (!isObject(v)) break;
          const named = Object.keys(rule.properties ?? {});
          const shaped = Object.keys(rule.patternProperties ?? {}).map((source) => new RegExp(source, 'u'));
          for (const name of Object.keys(v)) if (!named.includes(name) && !shaped.some((re) => re.test(name))) errors.push(...check(arg, v[name], `${path}/${name}`));
          break;
        }
        case 'propertyNames': if (isObject(v)) for (const name of Object.keys(v)) errors.push(...check(arg, name, `${path}/${name} (the key)`)); break;
        case 'required': if (isObject(v)) for (const name of arg) if (!Object.hasOwn(v, name)) fail(`${name} is missing`); break;
        case 'dependentRequired': if (isObject(v)) for (const [name, needs] of Object.entries(arg)) if (Object.hasOwn(v, name)) for (const need of needs) if (!Object.hasOwn(v, need)) fail(`${need} is missing, ${name} needs it`); break;
        case 'minProperties': if (isObject(v) && Object.keys(v).length < arg) fail(`has under ${arg} keys`); break;
        case 'maxProperties': if (isObject(v) && Object.keys(v).length > arg) fail(`has over ${arg} keys`); break;
        case 'allOf': for (const sub of arg) errors.push(...check(sub, v, path)); break;
        case 'anyOf': if (!arg.some((sub) => passes(sub))) fail('fits none of the shapes allowed'); break;
        case 'oneOf': {
          const fits = arg.filter((sub) => passes(sub)).length;
          if (fits !== 1) fail(fits ? 'fits several of the shapes, one is allowed' : 'fits none of the shapes allowed');
          break;
        }
        case 'not': if (passes(arg)) fail('is of a shape that is refused'); break;
        default: throw new Error(`a keyword this checker does not know: ${keyword}`);
      }
    }
    return errors;
  }
  return check(schema, value, '');
}

/** Every `pattern` of a schema, wherever it is. */
export function patternsOf(schema) {
  if (Array.isArray(schema)) return schema.flatMap(patternsOf);
  if (!isObject(schema)) return [];
  return Object.entries(schema).flatMap(([key, value]) => (key === 'pattern' && typeof value === 'string' ? [value] : key === 'patternProperties' ? [...Object.keys(value), ...patternsOf(Object.values(value))] : patternsOf(value)));
}
