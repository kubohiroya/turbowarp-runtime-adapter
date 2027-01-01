/** What extensions that change blocks in the editor share. Everything here is for an editor; a player does not need it. */
export {installCascadingMenus, type MenuGroup, type MenuItem, type ReadGroups} from './cascading-menu.js';
export {drawIcon, type IconName} from './definition-icons.js';

interface ConnectionLike {
  targetBlock(): EditedBlock | null;
  setShadowDom(dom: Element | null): void;
}
export interface EditedBlock {
  getInput(name: string): {connection: ConnectionLike | null} | null;
  isShadow(): boolean;
  dispose(): void;
  unplug(): void;
  bumpNeighbours_?(): void;
  mutationToDom(): Element;
}
/** The part of ScratchBlocks that edits need. */
export interface EditingBlockly<Block extends EditedBlock> {
  Events: {
    BlockChange: new (block: Block, element: string, name: null, before: string, after: string) => unknown;
    fire(event: unknown): void;
    /** Sends what is waiting now rather than soon. */
    fireNow_?(): void;
    isEnabled(): boolean;
    enable(): void;
    disable(): void;
    getGroup(): string;
    setGroup(group: string | boolean): void;
  };
  Xml: {domToText(dom: Element): string};
}

/** Changes of blocks that the VM and undo have to follow. */
export function blockEdits<Block extends EditedBlock>({Events, Xml}: EditingBlockly<Block>) {
  return {
    /** Without telling anyone. */
    quietly(run: () => void): void {
      Events.disable();
      try {
        run();
      } finally {
        Events.enable();
      }
    },
    /** One step for undo. */
    together(run: () => void, group: string | boolean = true): void {
      const outer = Events.getGroup();
      if (!outer) Events.setGroup(group);
      try {
        run();
      } finally {
        if (!outer) Events.setGroup(false);
      }
    },
    /** Changes what a block saves, and tells the VM and undo. */
    change(block: Block, run: () => void): void {
      const before = Xml.domToText(block.mutationToDom());
      run();
      const after = Xml.domToText(block.mutationToDom());
      if (before !== after && Events.isEnabled()) Events.fire(new Events.BlockChange(block, 'mutation', null, before, after));
    },
    /** Takes what is in inputs out of them. What someone put there stays beside the block. */
    empty(block: Block, inputs: readonly string[]): void {
      for (const input of inputs) {
        const connection = block.getInput(input)?.connection;
        const child = connection?.targetBlock();
        connection?.setShadowDom(null);
        if (child?.isShadow()) child.dispose();
        else if (child) {
          child.unplug();
          child.bumpNeighbours_?.();
        }
      }
      // Undo goes backwards. The inputs must come back before what was in them, so that has to be reported first.
      Events.fireNow_?.();
    }
  };
}

/** The definition that the editor gave, kept on the extended one. */
const GIVEN = Symbol.for('@kubohiroya/turbowarp-runtime-adapter/given-definition');
/** What extends each block, kept on the blocks for other extensions that have a copy of this. */
const EXTENSIONS = Symbol.for('@kubohiroya/turbowarp-runtime-adapter/block-extensions');

type Wrap<Definition> = (given: Definition) => Definition;
interface Extended<Definition> {
  wraps: Map<string, Wrap<Definition>>;
  set(definition: Definition | undefined): void;
}

/**
 * The editor defines its blocks again after a change of language or colours, so every definition is extended. `owner` is
 * the extension: loaded again, it takes the place of what it did before, while other extensions of the block stay.
 */
export function extendBlock<Definition extends object>(
  blocks: Record<string, Definition | undefined>, type: string, owner: string, wrap: Wrap<Definition>
): void {
  const holder = blocks as unknown as Record<symbol, Map<string, Extended<Definition>> | undefined>;
  if (!holder[EXTENSIONS]) Object.defineProperty(blocks, EXTENSIONS, {value: new Map(), configurable: true});
  const all = holder[EXTENSIONS]!;
  const known = all.get(type);
  // Something else may have taken over the property since.
  if (known && Object.getOwnPropertyDescriptor(blocks, type)?.set === known.set) {
    known.wraps.set(owner, wrap);
    blocks[type] = blocks[type];
    return;
  }
  const wraps = new Map([[owner, wrap]]);
  let current: Definition | undefined;
  const set = (definition: Definition | undefined) => {
    const given = definition && ((Reflect.get(definition, GIVEN) as Definition | undefined) ?? definition);
    current = given && Object.assign([...wraps.values()].reduce((before, next) => next(before), given), {[GIVEN]: given});
  };
  set(blocks[type]);
  all.set(type, {wraps, set});
  Object.defineProperty(blocks, type, {configurable: true, enumerable: true, get: () => current, set});
}
