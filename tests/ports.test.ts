import {describe, expect, it, vi} from 'vitest';
import {
  callFunction, catchesErrors, ERRORS_PORT, eventMenu, eventMenus, FUNCTION_CALLS_PORT, functionsOf, originalOf, resolveSymbol, SYMBOLS_PORT, symbolsOf
} from '../src/ports.js';

const caller = {callerTargetId: 't', use: 'event'};

describe('the ports of other extensions', () => {
  it('asks Named Values who may use a symbol', () => {
    const answer = {ok: false, code: 'OUT_OF_SCOPE'};
    const resolveFor = vi.fn(() => answer);
    expect(resolveSymbol({[SYMBOLS_PORT]: {resolveFor}}, 'x', caller)).toBe(answer);
    expect(resolveFor).toHaveBeenCalledWith('x', caller);
  });
  it('asks Named Functions to call', async () => {
    const answer = {ok: true, value: 3};
    const callResult = vi.fn(async () => answer);
    const options = {signal: new AbortController().signal};
    expect(await callFunction({[FUNCTION_CALLS_PORT]: {callResult}}, 'f', [1], 't', options)).toBe(answer);
    expect(callResult).toHaveBeenCalledWith('f', [1], 't', options);
  });
  it.each([['no provider', {}], ['no runtime', undefined],
    ['older providers', {[SYMBOLS_PORT]: {resolve() {}}, [FUNCTION_CALLS_PORT]: {call() {}}}]])(
    'is unavailable with %s', async (_, runtime) => {
      expect(resolveSymbol(runtime, 'x', caller)).toEqual({ok: false, code: 'UNAVAILABLE'});
      expect(await callFunction(runtime, 'f', [], 't')).toEqual({ok: false, code: 'UNAVAILABLE'});
      expect(functionsOf(runtime)).toBeUndefined();
    });
});

describe('the errors that a script catches', () => {
  it('asks Named Functions about the thread', () => {
    const inTry = {};
    const runtime = {[ERRORS_PORT]: {catches: (thread: object) => thread === inTry}};
    expect([inTry, {}, undefined].map((thread) => catchesErrors(runtime, thread))).toEqual([true, false, false]);
  });
  it.each([['no provider', {}], ['no runtime', undefined], ['another provider', {[ERRORS_PORT]: {}}]])(
    'are none with %s', (_, runtime) => expect(catchesErrors(runtime, {})).toBe(false));
});

describe('the menu of events', () => {
  const items = [{text: 'Goal', value: 'id:Goal'}];
  const runtime = (found = items) => ({[SYMBOLS_PORT]: {menuItems: vi.fn(() => found)}, getEditingTarget: () => ({id: 'r'})});
  it('offers the events of the sprite in the editor', () => {
    const host = runtime();
    expect(eventMenu({translate: {}, vm: {runtime: host, editingTarget: {id: 'e'}}})).toBe(items);
    expect(host[SYMBOLS_PORT].menuItems).toHaveBeenLastCalledWith('e', 'event');
    eventMenu({translate: {}, vm: {runtime: host}});
    expect(host[SYMBOLS_PORT].menuItems).toHaveBeenLastCalledWith('r', 'event');
  });
  it('is never empty', () => {
    expect(eventMenu({translate: {language: 'ja'}, vm: {runtime: runtime([])}})).toEqual([{text: 'イベントなし', value: ''}]);
    expect(eventMenu({translate: {language: 'en'}})).toEqual([{text: '(no events)', value: ''}]);
  });
  it('registers once with each provider', () => {
    const changed = vi.fn();
    const register = eventMenus([{opcode: 'o', field: 'f'}], changed);
    const first = {registerMenu: vi.fn()};
    const second = {registerMenu: vi.fn()};
    register(undefined);
    expect(changed).not.toHaveBeenCalled();
    register({[SYMBOLS_PORT]: first});
    expect(register({[SYMBOLS_PORT]: first})).toBe(first);
    register({[SYMBOLS_PORT]: second});
    expect(first.registerMenu).toHaveBeenCalledExactlyOnceWith({opcode: 'o', field: 'f', use: 'event'});
    expect(second.registerMenu).toHaveBeenCalledOnce();
    register({});
    expect(changed.mock.calls).toEqual([[first], [second], [undefined]]);
    expect(symbolsOf({})).toBeUndefined();
  });
});

describe('the original of a clone', () => {
  const original = {id: 'o', isOriginal: true as boolean};
  it('is the first of its sprite', () => {
    expect(originalOf(original)).toBe(original);
    expect(originalOf({isOriginal: undefined})).toEqual({isOriginal: undefined});
    expect(originalOf({id: 'c', isOriginal: false, sprite: {clones: [original]}} as typeof original)).toBe(original);
  });
  it('can be gone', () => {
    const clone = {id: 'c', isOriginal: false, sprite: {clones: [] as object[]}};
    expect(originalOf(clone)).toBeUndefined();
    clone.sprite.clones.push(clone);
    expect(originalOf(clone)).toBeUndefined();
  });
});
