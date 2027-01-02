import {failure, isJapanese, type ScratchTranslate} from './extension.js';

/**
 * How an extension uses the symbols of Named Values and the functions of Named Functions. Those two decide who may use
 * what; nothing here repeats their rules. Ports are looked up at each use, so the order of loading does not matter.
 */
export const SYMBOLS_PORT = Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1');
export const FUNCTION_CALLS_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1');
export const ERRORS_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/errors/v1');

export type PortResult<T> = {ok: true; value: T} | {ok: false; code: string; message?: string};

export interface SymbolDefinition {
  readonly id: string;
  readonly kind: string;
  readonly use: string;
}
export interface SymbolsClient {
  /** Since Named Values 0.11.0. Without it nothing can tell who may use a symbol. */
  resolveFor?(value: unknown, caller: {callerTargetId: string; use?: string}): PortResult<SymbolDefinition>;
  valueOf(id: string): string;
  menuItems?(targetId: string, use?: string): {text: string; value: string}[];
  registerMenu?(menu: {opcode: string; field: string; use?: string}): void;
  onChange?(listener: () => void): () => void;
}
export interface FunctionIdentity {
  readonly targetId: string;
  readonly blockId: string;
}
/** Named Functions 0.30.0 or later. */
export interface FunctionsClient {
  resolve(callee: string, targetId: string): (FunctionIdentity & {parameters?: {properties?: object}}) | undefined;
  callResult(callee: unknown, args: unknown, targetId: string, options?: CallOptions): Promise<PortResult<unknown>>;
}
export interface CallOptions {
  /** Ends this call alone. */
  signal?: AbortSignal;
  /** Told of the thread of the function before its first block runs. */
  onThread?(thread: object): void;
}

/** Undefined without Named Values. */
export const symbolsOf = (runtime: object | undefined): SymbolsClient | undefined =>
  runtime && Reflect.get(runtime, SYMBOLS_PORT) as SymbolsClient | undefined;

/** Undefined when Named Functions is missing or too old to report failure and cancellation. */
export function functionsOf(runtime: object | undefined): FunctionsClient | undefined {
  const port = runtime && (Reflect.get(runtime, FUNCTION_CALLS_PORT) as Partial<FunctionsClient> | undefined);
  return typeof port?.callResult === 'function' ? port as FunctionsClient : undefined;
}

/** The symbol that the value stands for, if a script of the target may use it. */
export function resolveSymbol(
  runtime: object | undefined, value: unknown, caller: {callerTargetId: string; use?: string}
): PortResult<SymbolDefinition> {
  return symbolsOf(runtime)?.resolveFor?.(value, caller) ?? failure('UNAVAILABLE');
}

/** Calls a function as a script of the target would. Never rejects. */
export function callFunction(
  runtime: object | undefined, callee: unknown, args: unknown, targetId: string, options?: CallOptions
): Promise<PortResult<unknown>> {
  return functionsOf(runtime)?.callResult(callee, args, targetId, options) ?? Promise.resolve(failure('UNAVAILABLE'));
}

/**
 * Whether the `try` block of Named Functions 0.36.0 or later would catch an error of a block that this thread runs now.
 * An extension that keeps its failures for a block such as `last error` throws the error instead, or rejects its
 * promise, when this is true. Ask when the block fails: after a wait, the script can have left the `try`.
 */
export function catchesErrors(runtime: object | undefined, thread: object | undefined): boolean {
  const port = runtime && (Reflect.get(runtime, ERRORS_PORT) as {catches?(thread: object): boolean} | undefined);
  return thread !== undefined && port?.catches?.(thread) === true;
}

interface EditingTarget {
  id: string;
}
/** The events that the sprite in the editor can use, for a dynamic menu. Never empty, as ScratchBlocks needs an item. */
export function eventMenu(scratch: {
  translate: Pick<ScratchTranslate, 'language'>;
  vm?: {runtime?: object; editingTarget?: EditingTarget | null};
}): {text: string; value: string}[] {
  const {vm} = scratch;
  const runtime = vm?.runtime as {getEditingTarget?(): EditingTarget | null | undefined} | undefined;
  const target = vm?.editingTarget ?? runtime?.getEditingTarget?.();
  const items = target && symbolsOf(runtime)?.menuItems?.(target.id, 'event');
  return items?.length ? items : [{text: isJapanese(scratch) ? 'イベントなし' : '(no events)', value: ''}];
}

/**
 * Registers the menus of events once with each Named Values that turns up. Call the returned function whenever the
 * blocks may be shown; it gives the port. The editor then offers to make an event from those menus.
 */
export function eventMenus(
  menus: readonly {opcode: string; field: string}[], onProvider?: (port: SymbolsClient | undefined) => void
): (runtime: object | undefined) => SymbolsClient | undefined {
  let known: SymbolsClient | undefined;
  return (runtime) => {
    const port = symbolsOf(runtime);
    if (port !== known) {
      known = port;
      onProvider?.(port);
      for (const menu of menus) port?.registerMenu?.({...menu, use: 'event'});
    }
    return port;
  };
}

export interface ClonableTarget {
  readonly isOriginal?: boolean | undefined;
}
/** The sprite or stage whose blocks a target runs. Undefined for a clone whose original is gone. */
export function originalOf<T extends ClonableTarget>(target: T): T | undefined {
  if (target.isOriginal !== false) return target;
  // The VM has the original first.
  const first = (target as {sprite?: {clones?: readonly T[]}}).sprite?.clones?.[0];
  return first?.isOriginal === false ? undefined : first;
}
