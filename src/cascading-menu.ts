import {drawIcon, type IconName} from './definition-icons.js';

export interface MenuItem {text: string; value: string; icon?: IconName | undefined}
/** The items of one owner. */
export interface MenuGroup {text: string; icon: IconName; items: MenuItem[]}

/** The part of ScratchBlocks this uses. The names are those that ScratchBlocks itself uses for its own menus. */
interface FieldLike {
  name?: string;
  sourceBlock_?: BlockLike | null;
  fieldGroup_?: Element;
  box_?: Element;
  dropDownOpen_?: boolean;
  getValue(): string;
  setValue(value: string): void;
  callValidator?(value: string): string | null;
  onHide?(): void;
  showEditor_(this: FieldLike, ...args: unknown[]): unknown;
}
interface BlockLike {
  type: string;
  RTL?: boolean;
  getColour(): string;
  getColourTertiary(): string;
  getColourQuaternary?(): string;
  getCategory?(): string | null;
  workspace: {getParentSvg(): Element};
}
interface BlocklyLike {
  FieldDropdown?: {prototype: FieldLike};
  DropDownDiv?: {
    hideWithoutAnimation(): void;
    clearContent(): void;
    getContentDiv(): HTMLElement;
    setColour(background: string, border: string): void;
    setCategory?(category: string | null): void;
    setBoundsElement(element: Node | null): void;
    show(owner: unknown, x: number, y: number, secondaryX: number, secondaryY: number, onHide?: () => void): unknown;
    hide(): void;
  };
  Events?: {setGroup(group: boolean): void};
}

/** Gives the groups for a menu, or undefined for a menu that is not this extension's. */
export type ReadGroups = (opcode: string, field: string) => MenuGroup[] | undefined;

const STYLE = `
.kubohiroya-cascade{display:flex;max-height:300px;color:#fff;font:bold 13px "Helvetica Neue",Helvetica,sans-serif}
.kubohiroya-cascade ul{list-style:none;margin:0;padding:4px 0;overflow-y:auto;min-width:96px;max-width:240px}
.kubohiroya-cascade ul+ul{border-inline-start:1px solid rgba(255,255,255,.4)}
.kubohiroya-cascade li{padding:7px 12px;cursor:pointer;white-space:nowrap;border-radius:4px;outline:none}
.kubohiroya-cascade li{display:flex;align-items:center;gap:7px}
.kubohiroya-cascade li span{flex:1;overflow:hidden;text-overflow:ellipsis}
.kubohiroya-cascade svg{flex:none}
.kubohiroya-cascade li[aria-expanded]::after{content:"\\25B8";padding-inline-start:10px;opacity:.8}
.kubohiroya-cascade li[aria-expanded=true],.kubohiroya-cascade li[aria-checked]:hover,.kubohiroya-cascade li[aria-checked]:focus{background:rgba(0,0,0,.22)}
.kubohiroya-cascade li[aria-checked]::before{content:"";width:12px}
.kubohiroya-cascade li[aria-checked=true]::before{content:"\\2713"}`;

/**
 * Opens the menus that hold definitions by owner: the owners on one side, and beside them what the chosen one
 * defines. The menu itself, what it saves and what it shows stay those of ScratchBlocks, so a project is the same in an
 * editor without this. Returns how to undo it, or undefined where ScratchBlocks does not have what this needs.
 */
export function installCascadingMenus(blockly: unknown, read: ReadGroups): (() => void) | undefined {
  const {FieldDropdown, DropDownDiv} = (blockly ?? {}) as BlocklyLike;
  const prototype = FieldDropdown?.prototype;
  if (typeof prototype?.showEditor_ !== 'function' || typeof DropDownDiv?.show !== 'function') return undefined;
  const original = prototype.showEditor_;
  let installed = true;
  const showEditor: FieldLike['showEditor_'] = function (...args) {
    const {sourceBlock_: block, name, fieldGroup_} = this;
    const groups = installed && block && name && fieldGroup_ ? read(block.type, name) : undefined;
    // One group needs no choice of an owner.
    if (!groups || groups.length < 2) return original.apply(this, args);
    open(this, block!, fieldGroup_!, groups, blockly as Required<BlocklyLike>);
  };
  prototype.showEditor_ = showEditor;
  return () => {
    installed = false;
    if (prototype.showEditor_ === showEditor) prototype.showEditor_ = original;
  };
}

function open(field: FieldLike, block: BlockLike, anchor: Element, groups: MenuGroup[], {DropDownDiv, Events}: Required<BlocklyLike>): void {
  DropDownDiv.hideWithoutAnimation();
  DropDownDiv.clearContent();
  const content = DropDownDiv.getContentDiv();
  const {ownerDocument: document} = content;
  const current = field.getValue();
  const style = document.createElement('style');
  style.textContent = STYLE;
  const menu = document.createElement('div');
  menu.className = 'kubohiroya-cascade';
  menu.dir = block.RTL ? 'rtl' : 'ltr';
  const owners = list(document, menu);
  const items = list(document, menu);

  const choose = (value: string) => {
    const valid = field.callValidator ? field.callValidator(value) : value;
    if (valid !== null) field.setValue(valid);
    DropDownDiv.hide();
    Events?.setGroup(false);
  };
  const ownerRows = groups.map((group) => {
    const row = add(owners, group.text, 'aria-expanded', group.icon);
    const show = () => {
      if (row.getAttribute('aria-expanded') === 'true') return;
      for (const other of ownerRows) other.setAttribute('aria-expanded', String(other === row));
      items.replaceChildren();
      items.setAttribute('aria-label', group.text);
      for (const {text, value, icon} of group.items) {
        const item = add(items, text, 'aria-checked', icon);
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', String(value === current));
        item.addEventListener('click', () => choose(value));
      }
    };
    row.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') row.focus();
    });
    row.addEventListener('click', show);
    row.addEventListener('focus', show);
    return row;
  });
  menu.addEventListener('keydown', (event) => {
    const row = document.activeElement as HTMLElement | null;
    const inItems = row?.parentElement === items;
    const step = (to: Element | null | undefined) => (to as HTMLElement | null | undefined)?.focus();
    const [forward, back] = block.RTL ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
    if (event.key === 'ArrowDown') step(row?.nextElementSibling);
    else if (event.key === 'ArrowUp') step(row?.previousElementSibling);
    else if (event.key === back && inItems) step(owners.querySelector('[aria-expanded=true]'));
    else if ([forward, 'Enter', ' '].includes(event.key) && !inItems) step(items.querySelector('[aria-checked=true]') ?? items.firstElementChild);
    else if (event.key === 'Enter' || event.key === ' ') row?.click();
    else if (event.key === 'Escape') DropDownDiv.hide();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });

  content.append(style, menu);
  const chosen = Math.max(0, groups.findIndex((group) => group.items.some(({value}) => value === current)));
  // The widest group decides the size, so that the menu does not move away from the pointer.
  let width = 0;
  let height = 0;
  for (const row of [...ownerRows, ownerRows[chosen]!]) {
    row.click();
    width = Math.max(width, items.offsetWidth);
    height = Math.max(height, items.offsetHeight);
  }
  items.style.minWidth = `${width}px`;
  menu.style.minHeight = `${Math.max(height, owners.offsetHeight)}px`;

  field.dropDownOpen_ = true;
  DropDownDiv.setColour(block.getColour(), block.getColourTertiary());
  DropDownDiv.setCategory?.(block.getCategory?.() ?? null);
  DropDownDiv.setBoundsElement(block.workspace.getParentSvg().parentNode);
  const {left, top, width: across, bottom} = anchor.getBoundingClientRect();
  DropDownDiv.show(field, left + across / 2, bottom, left + across / 2, top, () => field.onHide?.());
  ownerRows[chosen]!.focus();
  if (block.getColourQuaternary) field.box_?.setAttribute('fill', block.getColourQuaternary());
}

function list(document: Document, menu: HTMLElement): HTMLUListElement {
  const element = document.createElement('ul');
  element.setAttribute('role', 'menu');
  menu.append(element);
  return element;
}

function add(parent: HTMLElement, text: string, state: string, icon: IconName | undefined): HTMLLIElement {
  const row = parent.ownerDocument.createElement('li');
  const label = parent.ownerDocument.createElement('span');
  label.textContent = text;
  if (icon) row.append(drawIcon(parent.ownerDocument, icon));
  row.append(label);
  row.title = text;
  row.tabIndex = -1;
  row.setAttribute('role', 'menuitem');
  row.setAttribute(state, 'false');
  parent.append(row);
  return row;
}
