import {describe, expect, it, vi} from 'vitest';
import {createCapabilityBlocks, installRuntimeInfo, registerFamilyCapabilities, runtimeInfo, type Availability} from '../src/capabilities.js';
import type {ExtensionHost} from '../src/extension.js';

const ready = {state: 'ready', reason: 'none'} as const;
const action = {state: 'action-required', reason: 'user-action'} as const;
const disabled = {state: 'unavailable', reason: 'disabled'} as const;
const id = 'record.video';

function fixture() {
  const listeners = new Map<string, Set<() => void>>();
  const startHats = vi.fn(() => [{}]);
  const runtime = {
    startHats,
    targets: [{blocks: {getScripts: () => ['hat'], getBlock: () =>
      ({opcode: 'kubohiroyaruntimeinfo_whenChanged', fields: {ID: {value: id}}})}}],
    on(name: string, fn: () => void) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
    },
    off(name: string, fn: () => void) { listeners.get(name)?.delete(fn); },
    emit(name: string) { for (const fn of listeners.get(name) ?? []) fn(); }
  };
  const step = () => { runtime.emit('BEFORE_EXECUTE'); runtime.emit('AFTER_EXECUTE'); };
  const translate = Object.assign((en: string) => en, {language: 'ja'});
  const scratch = {vm: {runtime}, translate, extensions: {}, BlockType: {COMMAND: 'command', BOOLEAN: 'Boolean',
    REPORTER: 'reporter'}, ArgumentType: {STRING: 'string'}} as unknown as ExtensionHost & {vm: {runtime: typeof runtime}};
  return {runtime, listeners, step, scratch, translate};
}

describe('capabilities', () => {
  it('returns only fixed codes, isolates providers and VMs, and never asks for access', () => {
    const {runtime, scratch, translate} = fixture();
    const other = fixture();
    const blocks = createCapabilityBlocks(scratch);
    expect(blocks.capability({ID: id})).toBe('unknown');
    const prompt = vi.fn();
    const owner = installRuntimeInfo(runtime, {environment: {mode: 'packaged', platform: 'web'},
      isLoaded: key => { if (key === 'bad') throw Error('private'); return key === 'loaded'; }});
    const state = runtimeInfo(runtime);
    expect(blocks.getInfo().name).toBe('実行環境');
    translate.language = 'en';
    expect(blocks.getInfo().name).toBe('Runtime info');
    expect(blocks.environment({FIELD: 'mode'})).toBe('packaged');
    expect(blocks.extensionState({ID: 'bad'})).toBe('unknown');
    expect(blocks.extensionState({ID: 'missing'})).toBe('not-loaded');
    expect(blocks.loaded({ID: 'loaded'})).toBe(true);
    const off = owner.register(id, () => ({...action, private: 'secret', request: prompt}));
    expect(() => owner.register(id, () => ready)).toThrow();
    expect(() => installRuntimeInfo(runtime)).toThrow();
    expect(state.get(id)).toEqual({id, ...action});
    expect(Object.isFrozen(state.get(id))).toBe(true);
    expect(blocks.supported({ID: id})).toBe(true);
    expect(blocks.ready({ID: id})).toBe(false);
    expect(runtimeInfo(other.runtime).get(id).state).toBe('unknown');
    off();
    owner.register(id, () => ready);
    off();
    owner.register('bad', () => { throw new Error('private'); });
    owner.register('broken', () => ({state: 'unavailable', reason: 'secret'} as unknown as Availability));
    for (const key of ['bad', 'broken', 'missing']) expect(state.get(key)).toEqual({id: key, state: 'unknown', reason: 'unknown'});
    expect(blocks.ready({ID: id})).toBe(true);
    expect(prompt).not.toHaveBeenCalled();
    owner.dispose();
    expect(state.get(id).state).toBe('unknown');
    expect(state.environment().mode).toBe('unknown');
    expect(blocks.ready({ID: id})).toBe(false);
    blocks.dispose();
  });

  it('coalesces per step, releases old subscriptions, and separates related features', () => {
    const {runtime, step} = fixture();
    const {register, info, dispose} = installRuntimeInfo(runtime);
    const fn = vi.fn();
    info.watch('events.targeted', fn);
    register('events', () => ready);
    register('functions.references', () => ready);
    register('functions.closures', () => disabled);
    step();
    expect(fn).not.toHaveBeenCalled();
    expect(info.get('functions.closures').state).toBe('unavailable');
    let next: Availability = disabled;
    const off = register('events.targeted', () => next);
    next = ready;
    step(); step();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({id: 'events.targeted', ...ready}, expect.objectContaining({state: 'unknown'}));
    off(); step();
    expect(fn).toHaveBeenCalledTimes(2);
    runtime.emit('PROJECT_LOADED');
    register('events.targeted', () => ready);
    step();
    expect(fn).toHaveBeenCalledTimes(2);
    dispose();
  });

  it('preserves a per-thread snapshot, including across another change, and stops with the project', () => {
    const {runtime, step, listeners, scratch} = fixture();
    const blocks = createCapabilityBlocks(scratch);
    const owner = installRuntimeInfo(runtime);
    let next: Availability = disabled;
    owner.register(id, () => next);
    runtime.emit('PROJECT_START');
    step();
    expect(runtime.startHats).not.toHaveBeenCalled();
    next = action; step();
    next = ready; step(); step();
    expect(runtime.startHats).toHaveBeenCalledTimes(2);
    const thread = runtime.startHats.mock.results[0]!.value[0]!;
    expect(blocks.change({WHEN: 'before'}, {thread, target: {}})).toBe('unavailable');
    expect(blocks.change({WHEN: 'after'}, {thread, target: {}})).toBe('action-required');
    runtime.emit('PROJECT_STOP_ALL');
    next = disabled; step();
    expect(runtime.startHats).toHaveBeenCalledTimes(2);
    runtime.emit('PROJECT_START'); step();
    next = ready; step();
    expect(runtime.startHats).toHaveBeenCalledTimes(3);
    blocks.dispose(); owner.dispose();
    expect([...listeners.values()].every(set => !set.size)).toBe(true);
  });

  it('retains only the latest full update and never replays an accepted or unavailable delivery', () => {
    const {runtime, step} = fixture();
    const {info, register} = installRuntimeInfo(runtime);
    let next: Availability = ready;
    register(id, () => next);
    const off = vi.fn();
    const tryEmit = vi.fn().mockReturnValueOnce({accepted: 0, full: 1, unavailable: 0})
      .mockReturnValueOnce({accepted: 1, full: 1, unavailable: 0})
      .mockReturnValue({accepted: 0, full: 0, unavailable: 1});
    info.bindChange(id, 'event', {bind: () => ({ok: true, value: off}), tryEmit});
    next = disabled; step();
    next = action; step(); step();
    expect(tryEmit).toHaveBeenCalledTimes(2);
    expect(tryEmit.mock.calls[1]![1].current.state).toBe('action-required');
    next = ready; step(); step();
    expect(tryEmit).toHaveBeenCalledTimes(3);
    runtime.emit('PROJECT_STOP_ALL');
    expect(off).toHaveBeenCalledTimes(1);
  });
});

it('keeps reports usable after a broken listener and rejects incompatible ports', () => {
  const {runtime, step} = fixture();
  const symbol = Symbol.for('@kubohiroya/turbowarp-runtime-adapter/capabilities/v1');
  Reflect.set(runtime, symbol, {version: 2, info: {}});
  expect(runtimeInfo(runtime).get('events').state).toBe('unknown');
  Reflect.deleteProperty(runtime, symbol);
  const owner = installRuntimeInfo(runtime);
  const fn = vi.fn();
  owner.info.watch(id, () => { throw Error('broken'); });
  owner.info.watch(id, fn);
  owner.register(id, () => ready);
  step();
  expect(fn).toHaveBeenCalledTimes(1);
  owner.dispose();
});

it('retains a full delivery until accepted, but does not retry Events itself', () => {
  const {runtime, step} = fixture();
  const {info, register} = installRuntimeInfo(runtime);
  const emit = vi.fn().mockReturnValueOnce({accepted: 0, full: 1, unavailable: 0})
    .mockReturnValue({accepted: 1, full: 0, unavailable: 0});
  const full = vi.fn().mockReturnValue({accepted: 0, full: 1, unavailable: 0});
  const bind = () => ({ok: true as const, value: vi.fn()});
  info.bindChange(id, 'a', {bind, tryEmit: emit});
  info.bindChange('events', 'b', {bind, tryEmit: full});
  register(id, () => ready);
  register('events', () => ready);
  step(); step(); step();
  expect(emit).toHaveBeenCalledTimes(2);
  expect(full).toHaveBeenCalledTimes(1);
});

describe('family capability providers', () => {
  it('tracks late ports and removed ports, and does not acquire a room or infer device presence', () => {
    const {runtime} = fixture();
    const registry = installRuntimeInfo(runtime);
    const state = (id: string) => registry.info.get(id).state;
    let measured = false;
    const off = registerFamilyCapabilities(runtime, registry, {
      recording: format => format === 'video', visibleArea: () => measured,
      chatView: () => true, guide: () => { throw Error('disposed'); }
    });
    expect(state('events')).toBe('unknown');
    expect(state('stage.visible-area')).toBe('unknown');
    measured = true;
    expect(state('stage.visible-area')).toBe('ready');
    expect(state('guide.stage')).toBe('unknown');
    expect(state('record.video')).toBe('action-required');
    expect(state('record.gif')).toBe('unavailable');
    expect(state('chat.view')).toBe('ready');
    expect(registry.info.get('chat.room').reason).toBe('not-configured');
    const attach = (name: string, port: object) => Reflect.set(runtime, Symbol.for('@kubohiroya/turbowarp-' + name + '/v1'), port);
    const acquire = vi.fn();
    attach('chat/project', {acquire});
    expect(state('chat.room')).toBe('action-required');
    expect(acquire).not.toHaveBeenCalled();
    attach('async-input/stage-keys', {keys: {available: () => true, acceptsInput: () => false}});
    expect(state('input.physical-key')).toBe('ready');
    attach('events/events', {version: 1, capabilities: () => ({events:true, targeted:true, dynamicSubscription:false})});
    expect(state('events')).toBe('ready');
    expect(state('events.dynamicSubscription')).toBe('unavailable');
    expect(state('events.targeted')).toBe('unknown');
    attach('actors/actors', {version:1, capabilities: () => ({keys:true, targeted:false})});
    expect(state('clones.keys')).toBe('ready');
    expect(state('events.targeted')).toBe('unavailable');
    attach('actors/actors', {version:1, capabilities: () => ({keys:true, targeted:true})});
    expect(state('events.targeted')).toBe('ready');
    Reflect.deleteProperty(runtime, Symbol.for('@kubohiroya/turbowarp-actors/actors/v1'));
    expect(state('events.targeted')).toBe('unknown');
    off(); off();
    expect(state('events')).toBe('unknown');
    registry.dispose();
  });
  it('rolls back only its own registrations on a duplicate', () => {
    const {runtime} = fixture();
    const registry = installRuntimeInfo(runtime);
    registry.register('record.gif', () => ready);
    expect(() => registerFamilyCapabilities(runtime, registry)).toThrow();
    expect(registry.info.get('record.gif').state).toBe('ready');
    expect(registry.info.get('chat.room').state).toBe('unknown');
    registry.dispose();
  });
});
