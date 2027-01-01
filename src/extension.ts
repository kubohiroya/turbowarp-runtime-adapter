/** What every extension of the family needs to describe itself to TurboWarp. No DOM and no VM. */

export interface TurboWarpExtension {
  getInfo(): Record<string, unknown>;
}

export interface ScratchTranslate {
  /** The language the editor shows, when the host tells it. */
  readonly language?: string;
  (text: string): string;
  (message: {default: string; description?: string}, placeholders?: Record<string, string | number>): string;
}

export interface ScratchExtensions {
  unsandboxed: boolean;
  register(extension: TurboWarpExtension): void;
  /** Only in a bundle made by sb3-toolchain: the opcode a block of this extension has in the project. */
  projectOpcode?(opcode: string): string;
}

/**
 * The part of `Scratch` that all extensions use. An extension adds the `vm` it needs, and names the block and argument
 * types beyond the basic ones that it cannot do without.
 */
export interface ExtensionHost<Block extends string = never, Argument extends string = never> {
  extensions: ScratchExtensions;
  BlockType: Record<'COMMAND' | 'REPORTER' | 'BOOLEAN' | 'HAT' | Block, string> &
    Partial<Record<'LOOP' | 'EVENT' | 'BUTTON' | 'LABEL' | 'XML', string>>;
  ArgumentType: Record<'STRING' | 'NUMBER' | 'BOOLEAN' | Argument, string>;
  Cast: {
    toString(value: unknown): string;
    toNumber(value: unknown): number;
    toBoolean(value: unknown): boolean;
  };
  translate: ScratchTranslate;
}

export interface ExtensionModuleMetadata {
  readonly formatVersion: 1;
  readonly id: string;
  readonly unsandboxed: 'required' | 'optional' | 'not-needed';
}

/** What an entry for bundles says about the extension before there is a host. */
export const moduleMetadata = ({id, unsandboxed}: {id: string; unsandboxed: boolean}): ExtensionModuleMetadata =>
  Object.freeze({formatVersion: 1, id, unsandboxed: unsandboxed ? 'required' : 'not-needed'});

/** For a standalone script, before it registers an extension that cannot work in the sandbox. */
export function requireUnsandboxed(
  {extensions}: {extensions: {unsandboxed: boolean}}, {name, unsandboxed}: {name: string; unsandboxed: boolean}
): void {
  if (unsandboxed && !extensions.unsandboxed) {
    throw new Error(`${name} must run unsandboxed. When TurboWarp asks to load it, choose to run it without the sandbox.`);
  }
}

export const isJapanese = ({translate}: {translate?: {readonly language?: string}}): boolean =>
  /^ja(?:-|$)/i.test(translate?.language ?? '');

/** The opcode that a block has in a project, also in a bundle that renames it. */
export const projectOpcode = ({extensions}: {extensions: Pick<ScratchExtensions, 'projectOpcode'>}, id: string, opcode: string): string =>
  extensions.projectOpcode?.(opcode) ?? `${id}_${opcode}`;

export interface BlockDefinition {
  opcode: string;
  blockType: string;
  text: string;
  ja: string;
  arguments: object;
}
export interface DescribedArgument {
  type: string | undefined;
  defaultValue?: unknown;
  menu?: string;
}
export interface ExtensionText {
  extensionName: string;
  blocks: readonly BlockDefinition[];
}

/** `getInfo` without the menus, from `extension-config.json` and `block-definitions.json`. */
export function describeExtension(
  scratch: ExtensionHost,
  config: {id: string; docsURI?: string; blockIconURI?: string},
  definitions: ExtensionText,
  japaneseName: string
) {
  const japanese = isJapanese(scratch);
  const typeIn = (types: object, type: string) => (types as Record<string, string | undefined>)[type];
  return {
    id: config.id,
    name: japanese ? japaneseName : scratch.translate(definitions.extensionName),
    docsURI: config.docsURI,
    blockIconURI: config.blockIconURI,
    blocks: definitions.blocks.map((block) => ({
      opcode: block.opcode,
      ...(block.blockType === 'EVENT' ? {isEdgeActivated: false} : {}),
      ...(block.blockType === 'LOOP' ? {branchCount: 1} : {}),
      // Older hosts have no name for a loop or an event.
      blockType: typeIn(scratch.BlockType, block.blockType) ?? block.blockType.toLowerCase(),
      text: japanese ? block.ja : scratch.translate(block.text),
      arguments: Object.fromEntries(Object.entries(block.arguments as Record<string, {type: string}>).map(([name, argument]) =>
        [name, {...argument, type: typeIn(scratch.ArgumentType, argument.type)}])) as Record<string, DescribedArgument>
    }))
  };
}

export interface RuntimeEvents {
  on?(event: string, listener: (...args: any[]) => void): unknown;
  off?(event: string, listener: (...args: any[]) => void): unknown;
  removeListener?(event: string, listener: (...args: any[]) => void): unknown;
}

type Listener = (...args: any[]) => void;

/** Listens until the returned function is called. Does nothing without a runtime. */
export function listen(runtime: RuntimeEvents | undefined, listeners: Readonly<Record<string, Listener>>): () => void {
  for (const [event, listener] of Object.entries(listeners)) runtime?.on?.(event, listener);
  return () => {
    const off = runtime?.off ?? runtime?.removeListener;
    for (const [event, listener] of Object.entries(listeners)) off?.call(runtime, event, listener);
  };
}

/**
 * For `listen`: when what belongs to one run or one project ends. The VM disposes the runtime for each project, but
 * keeps the extensions for the next one, so this is the time to forget and not to stop listening.
 */
export const projectBoundaries = (reset: () => void) => ({
  PROJECT_STOP_ALL: reset, PROJECT_START: reset, PROJECT_LOADED: reset, RUNTIME_DISPOSED: reset
});

interface HatTarget {
  blocks?: {
    getScripts(): readonly string[];
    getBlock(id: string): {opcode: string; fields?: Record<string, {value: unknown} | undefined>} | undefined;
  };
}
export interface HatRuntime<Target extends HatTarget = HatTarget> {
  targets?: readonly Target[];
  startHats?(opcode: string, fields?: Record<string, string>): readonly object[] | undefined;
  /** Only the TurboWarp Plus VM. */
  getThreadExecutionPort?(): {startScript(id: string, target: Target): object} | undefined;
}

/**
 * Starts the scripts under a hat and gives each thread before it runs. With the Plus VM each delivery has threads of its
 * own, so what belongs to an earlier delivery stays with its scripts; elsewhere a hat that still runs starts again.
 */
export function startHats<Target extends HatTarget>(
  runtime: HatRuntime<Target>, opcode: string, fields: Readonly<Record<string, string>> | undefined,
  attach: (thread: object) => void
): void {
  const engine = runtime.getThreadExecutionPort?.();
  if (!engine || !runtime.targets) {
    for (const thread of runtime.startHats?.(opcode, fields) ?? []) attach(thread);
    return;
  }
  const wanted = Object.entries(fields ?? {});
  for (const target of runtime.targets) {
    for (const id of target.blocks?.getScripts() ?? []) {
      const block = target.blocks?.getBlock(id);
      if (block?.opcode !== opcode || wanted.some(([name, value]) => block.fields?.[name]?.value !== value)) continue;
      attach(engine.startScript(id, target));
    }
  }
}

/** The two outcomes of an operation that does not throw. */
export const success = <T>(value: T) => ({ok: true as const, value});
export const failure = (code: string) => ({ok: false as const, code});
