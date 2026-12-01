// Views return descriptions, `render` makes the page match them. Nodes that stay
// are kept, so focus, scroll and selection survive an update.

export const h = (tag, props, ...kids) => ({ tag, props: props ?? {}, kids: flat(kids) });

const flat = (kids) => kids.flat(Infinity).filter((k) => k !== null && k !== undefined && typeof k !== 'boolean').map((k) => (typeof k === 'object' ? k : String(k)));

const drawn = new WeakMap(); // node -> its description

export function render(parent, kids) {
  const before = [...parent.childNodes];
  const keyOf = (v) => (typeof v === 'object' ? v?.props.key : undefined);
  const keyed = new Map(before.filter((n) => keyOf(drawn.get(n)) !== undefined).map((n) => [keyOf(drawn.get(n)), n]));
  const free = before.filter((n) => keyOf(drawn.get(n)) === undefined);

  const wanted = flat(kids).map((v) => {
    const key = keyOf(v);
    const old = key === undefined ? free.shift() : keyed.get(key);
    const same = old && fits(drawn.get(old), v);
    const node = same ? old : create(v);
    update(node, same ? drawn.get(old) : null, v);
    return node;
  });
  const kept = new Set(wanted);
  for (const node of before) if (!kept.has(node)) node.remove();
  let here = parent.firstChild;
  for (const node of wanted) {
    if (node === here) here = node.nextSibling;
    else parent.insertBefore(node, here);
  }
}

const fits = (old, v) => (typeof v === 'string' ? typeof old === 'string' : old?.tag === v.tag);
const create = (v) => (typeof v === 'string' ? document.createTextNode(v) : document.createElement(v.tag));

function update(node, old, v) {
  drawn.set(node, v);
  if (typeof v === 'string') {
    if (old !== v) node.data = v;
    return;
  }
  for (const name of Object.keys(old?.props ?? {})) if (!(name in v.props)) set(node, name, null, old.props[name]);
  for (const [name, value] of Object.entries(v.props)) set(node, name, value, old?.props[name]);
  render(node, v.kids);
  if (!old) v.props.ref?.(node);
}

function set(node, name, value, old) {
  if (name === 'key' || name === 'ref') return;
  if (name === 'style') return setStyle(node.style, value ?? {}, old ?? {});
  if (name === 'value') return void (node.value !== value && (node.value = value ?? ''));
  if (value === old) return;
  if (name.startsWith('on')) node[name] = value ?? null;
  else if (value === null || value === undefined || value === false) node.removeAttribute(name);
  else node.setAttribute(name, value === true ? '' : String(value));
}

function setStyle(style, value, old) {
  for (const name of Object.keys(old)) if (!(name in value)) style.removeProperty(name);
  for (const [name, v] of Object.entries(value)) if (v !== old[name]) style.setProperty(name, v);
}
