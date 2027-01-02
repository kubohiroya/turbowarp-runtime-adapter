import {listen, type RuntimeEvents} from './extension.js';

export type Environment = Readonly<{
  mode: 'editor' | 'player' | 'packaged' | 'unknown';
  platform: 'web' | 'desktop' | 'unknown';
}>;
export type Availability =
  | {state: 'ready'; reason: 'none'}
  | {state: 'action-required'; reason: 'user-action'}
  | {state: 'unavailable'; reason: 'unsupported' | 'not-configured' | 'not-loaded' | 'disabled'}
  | {state: 'unknown'; reason: 'unknown'};
export type Capability = Readonly<{id: string} & Availability>;
export type ExtensionState = 'loaded' | 'not-loaded' | 'unknown';
type Change = Readonly<{id: string; previous: Capability; current: Capability}>;
type Listener = (current: Capability, previous: Capability) => void;
type Provider = () => Availability;
type Off = () => void;
interface EventSource {
  bind(source: object, event: string): {ok: true; value: Off} | {ok: false; code: string};
  tryEmit(source: object, change: Change): {accepted: number; full: number; unavailable: number};
}
export interface RuntimeInfo {
  environment(): Environment;
  extension(id: string): ExtensionState;
  get(id: string): Capability;
  watch(id: string, fn: Listener): Off;
  bindChange(id: string, event: string, events: EventSource): Off;
}
interface Host {
  environment?: Environment;
  isLoaded?(id: string): boolean | undefined;
}
interface Registry {
  readonly version: 1;
  readonly info: RuntimeInfo;
  register(id: string, provider: Provider): Off;
  dispose(): void;
}

const port = Symbol.for('@kubohiroya/turbowarp-runtime-adapter/capabilities/v1');
const empty = Object.freeze({mode: 'unknown', platform: 'unknown'} as const);
const noop = () => {};
const unknown = (id: string): Capability => Object.freeze({id, state: 'unknown', reason: 'unknown'});
const absent: RuntimeInfo = Object.freeze({
  environment: () => empty, extension: () => 'unknown' as const, get: unknown,
  watch: () => noop, bindChange: () => noop
});

/** Resolve on use so separately bundled extensions can find a later installation. */
export function runtimeInfo(runtime: object): RuntimeInfo {
  const registry = Reflect.get(runtime, port) as Registry | undefined;
  const info = registry?.version === 1 ? registry.info : undefined;
  return info && typeof info.get === 'function' && typeof info.watch === 'function' &&
    typeof info.extension === 'function' && typeof info.environment === 'function' &&
    typeof info.bindChange === 'function' ? info : absent;
}

// Copy only the public codes. Never forward a provider object, even if it is structurally compatible.
function read(id: string, provider?: Provider): Capability {
  try {
    const value = provider?.();
    if (!value) return unknown(id);
    const {state, reason} = value;
    if (state === 'ready' && reason === 'none') return Object.freeze({id, state, reason});
    if (state === 'action-required' && reason === 'user-action') return Object.freeze({id, state, reason});
    if (state === 'unavailable' && ['unsupported', 'not-configured', 'not-loaded', 'disabled'].includes(reason)) {
      return Object.freeze({id, state, reason});
    }
  } catch {
    // A missing or faulty provider is not proof that a feature is unsupported.
  }
  return unknown(id);
}

/** The host retains registration rights. A provider only reads already known state. */
export function installRuntimeInfo(runtime: RuntimeEvents, host: Host = {}): Registry {
  if (Reflect.has(runtime, port)) throw new Error('Runtime info is already installed');
  const {mode, platform} = host.environment ?? empty;
  const environment: Environment = Object.freeze({
    mode: ['editor', 'player', 'packaged'].includes(mode) ? mode : 'unknown',
    platform: ['web', 'desktop'].includes(platform) ? platform : 'unknown'
  });
  const providers = new Map<string, Provider>();
  const watches = new Map<string, {last: Capability; listeners: Set<Listener>}>();
  const bindings = new Set<Off>();
  const pending = new Map<object, () => void>();
  let disposed = false;
  const get = (id: string) => read(id, providers.get(id));
  function watch(id: string, fn: Listener): Off {
    if (disposed) return noop;
    let group = watches.get(id);
    if (!group) {
      group = {last: get(id), listeners: new Set()};
      watches.set(id, group);
    }
    group.listeners.add(fn);
    return () => {
      group.listeners.delete(fn);
      if (!group.listeners.size && watches.get(id) === group) watches.delete(id);
    };
  }
  function step() {
    if (!watches.size && !pending.size) return;
    for (const [id, group] of [...watches]) {
      const current = get(id);
      const previous = group.last;
      if (previous.state === current.state && previous.reason === current.reason) continue;
      group.last = current;
      for (const fn of [...group.listeners]) {
        if (!group.listeners.has(fn)) continue;
        try { fn(current, previous); } catch { /* A broken subscriber must not stop the VM step. */ }
      }
    }
    for (const send of [...pending.values()]) send();
  }
  function bindChange(id: string, event: string, events: EventSource): Off {
    if (disposed) return noop;
    const source = {};
    const bound = events.bind(source, event);
    if (!bound.ok) return noop;
    const unwatch = watch(id, (current, previous) => {
      const change = Object.freeze({id, current, previous});
      pending.set(source, () => {
        if (!pending.has(source)) return;
        let result;
        try { result = events.tryEmit(source, change); }
        catch { pending.delete(source); return; }
        // A partial acceptance must not replay deliveries. Keep only the latest full change.
        if (result.accepted || !result.full || result.unavailable || id === 'events' || id.startsWith('events.')) {
          pending.delete(source);
        }
      });
    });
    const release = () => {
      if (!bindings.delete(release)) return;
      unwatch();
      pending.delete(source);
      bound.value();
    };
    bindings.add(release);
    return release;
  }
  const reset = () => {
    for (const release of bindings) release();
    for (const group of watches.values()) group.listeners.clear();
    watches.clear();
  };
  const detach = listen(runtime, {
    AFTER_EXECUTE: step, PROJECT_STOP_ALL: reset, PROJECT_START: reset,
    PROJECT_LOADED: reset, RUNTIME_DISPOSED: reset
  });
  const info: RuntimeInfo = {
    environment: () => disposed ? empty : environment,
    extension(id) {
      try {
        const loaded = !disposed && id ? host.isLoaded?.(id) : undefined;
        return loaded === true ? 'loaded' : loaded === false ? 'not-loaded' : 'unknown';
      } catch { return 'unknown'; }
    },
    get, watch, bindChange
  };
  const registry: Registry = {
    version: 1, info: Object.freeze(info),
    register(id, provider) {
      if (disposed || !id || providers.has(id)) throw new Error('Invalid or duplicate capability registration');
      providers.set(id, provider);
      let active = true;
      return () => {
        if (active) providers.delete(id);
        active = false;
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      reset();
      detach();
      providers.clear();
      if (Reflect.get(runtime, port) === registry) Reflect.deleteProperty(runtime, port);
    }
  };
  Object.defineProperty(runtime, port, {value: Object.freeze(registry), configurable: true});
  return registry;
}
