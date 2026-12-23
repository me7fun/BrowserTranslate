'use strict';

const NO_CHILD_BOX = new Set(['IMG', 'CANVAS', 'VIDEO', 'INPUT', 'TEXTAREA', 'SELECT', 'SVG']);
const up = (n) => n.parentNode || n.host || null;

function addPopover(dom) {
  const pop = { calls: [], throws: false, refuse: false };
  const P = dom.El.prototype;
  const { matches, removeAttribute, removeChild } = P;
  Object.assign(P, {
    showPopover() {
      pop.calls.push(this);
      if (this.getAttribute('popover') === null || !this.isConnected || pop.throws) throw new Error('InvalidStateError');
      if (!pop.refuse) this._popOpen = true;
    },
    hidePopover() {
      if (this.getAttribute('popover') === null) throw new Error('NotSupportedError');
      this._popOpen = false;
    },
    matches(sel) {
      if (sel === ':popover-open') return this._popOpen === true;
      if (sel === ':modal') return this._modal === true && this.getAttribute('open') !== null && this.isConnected;
      return matches.call(this, sel);
    },
    removeAttribute(k) {
      if (k === 'popover') this._popOpen = false;
      return removeAttribute.call(this, k);
    },
    removeChild(c) {
      const closed = (n) => { n._popOpen = false; for (const k of n.childNodes || []) closed(k); };
      closed(c);
      return removeChild.call(this, c);
    },
    getClientRects() {
      if (!this.isConnected || NO_CHILD_BOX.has(this.parentNode && this.parentNode.tagName)) return [];
      for (let n = this; n; n = up(n)) if (n.noBox) return [];
      return [this.getBoundingClientRect()];
    },
    getRootNode() {
      let n = this;
      while (n.parentNode) n = n.parentNode;
      return n === dom.html ? dom.document : n;
    },
  });
  return pop;
}

module.exports = { addPopover };
