// Just enough of a document to test h.js without a browser.
class Node {
  childNodes = []; parentNode = null;
  get firstChild() { return this.childNodes[0] ?? null; }
  get nextSibling() { const l = this.parentNode.childNodes; return l[l.indexOf(this) + 1] ?? null; }
  remove() { const l = this.parentNode?.childNodes; l?.splice(l.indexOf(this), 1); this.parentNode = null; }
  insertBefore(node, before) {
    node.remove(); node.moves = (node.moves ?? 0) + 1;
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at, 0, node); node.parentNode = this;
  }
}
class Text extends Node { constructor(data) { super(); this.data = data; } get text() { return this.data; } }
class Element extends Node {
  constructor(tag) { super(); this.tag = tag; }
  attrs = {}; props = {};
  style = { set: {}, setProperty(k, v) { this.set[k] = v; }, removeProperty(k) { delete this.set[k]; } };
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute(k) { delete this.attrs[k]; }
  get text() { return this.childNodes.map((n) => n.text).join(''); }
}
export const fakeDocument = { createElement: (tag) => new Element(tag), createTextNode: (t) => new Text(t) };

/** All the words of a view. */
export const textOf = (v) => (v === null || v === undefined || typeof v === 'boolean' ? '' : Array.isArray(v) ? v.map(textOf).join(' ') : typeof v === 'object' ? textOf(v.kids) : String(v));
export const findAll = (v, test) => (Array.isArray(v) ? v.flatMap((x) => findAll(x, test)) : typeof v !== 'object' || v === null ? [] : [...(test(v) ? [v] : []), ...findAll(v.kids, test)]);
