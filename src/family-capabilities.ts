import {functionsOf, symbolsOf} from './ports.js';
import type {Availability, installRuntimeInfo} from './runtime-info.js';

type Registry = ReturnType<typeof installRuntimeInfo>;
export interface FamilyFeatures {
  /** Read only state the host already has. Never prompt or initiate an operation. */
  visibleArea?(): boolean | undefined;
  guide?(): boolean | undefined;
  chatView?(): boolean | undefined;
  recording?(format: 'video' | 'gif'): boolean | undefined;
  localVariables?(): boolean | undefined;
  closures?(): boolean | undefined;
}
const unknown = {state: 'unknown', reason: 'unknown'} as const;
const ready = {state: 'ready', reason: 'none'} as const;
const action = {state: 'action-required', reason: 'user-action'} as const;
const unsupported = {state: 'unavailable', reason: 'unsupported'} as const;
const missing = {state: 'unavailable', reason: 'not-configured'} as const;
const from = (supported: unknown, yes: Availability = ready, no: Availability = unsupported) =>
  supported === true ? yes : supported === false ? no : unknown;

/** Resolve separately bundled providers on each read. A missing provider may still be loading. */
export function registerFamilyCapabilities(runtime: object, registry: Registry, host: FamilyFeatures = {}) {
  const read = (name: string) => Reflect.get(runtime, Symbol.for('@kubohiroya/turbowarp-' + name + '/v1'));
  const available = (name: string, field: string) => {
    const port = read(name);
    return port?.version === 1 ? port.capabilities?.()?.[field] : undefined;
  };
  const providers: Record<string, () => Availability> = {
    symbols: () => {
      const port = symbolsOf(runtime);
      return from(port && typeof port.resolveFor === 'function');
    },
    'functions.references': () => functionsOf(runtime) ? ready : unknown,
    'scope.variables': () => from(host.localVariables?.()),
    'functions.closures': () => from(host.closures?.()),
    events: () => from(available('events/events', 'events')),
    'events.dynamicSubscription': () => from(available('events/events', 'dynamicSubscription')),
    'events.targeted': () => {
      const events = available('events/events', 'targeted');
      return events === true ? from(available('actors/actors', 'targeted')) : from(events);
    },
    'clones.keys': () => from(available('actors/actors', 'keys')),
    'stage.visible-area': () => from(host.visibleArea?.(), ready, unknown),
    'guide.stage': () => from(host.guide?.()),
    'chat.view': () => from(host.chatView?.()),
    // Calling acquire would revoke the project's current connection.
    'chat.room': () => typeof read('chat/project')?.acquire === 'function' ? action : missing,
    'record.video': () => from(host.recording?.('video'), action),
    'record.gif': () => from(host.recording?.('gif'), action),
    'input.physical-key': () => from(read('async-input/stage-keys')?.keys?.available?.(), ready, missing)
  };
  const releases: Array<() => void> = [];
  const remove = () => { for (const off of releases.splice(0)) off(); };
  try {
    for (const [id, provider] of Object.entries(providers)) releases.push(registry.register(id, provider));
  } catch (error) {
    remove();
    throw error;
  }
  return remove;
}
