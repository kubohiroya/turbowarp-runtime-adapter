import {describe, expect, it, vi} from 'vitest';
import {
  describeExtension, isJapanese, listen, moduleMetadata, projectBoundaries, projectOpcode, requireUnsandboxed, startHats, type ExtensionHost
} from '../src/extension.js';

const translate = (language?: string) => Object.assign(
  (message: string | {default: string}) => `t:${typeof message === 'string' ? message : message.default}`, {language}
) as ExtensionHost['translate'];
const host = (language?: string, types: object = {LOOP: 'loop', EVENT: 'event'}): ExtensionHost => ({
  extensions: {unsandboxed: true, register() {}},
  BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', ...types},
  ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean'},
  Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
  translate: translate(language)
});
const block = (blockType: string) =>
  ({opcode: 'x', blockType, text: 'text', ja: '文', arguments: {A: {type: 'NUMBER', defaultValue: 1}}});
const describeOne = (blockType: string, scratch = host('en')) =>
  describeExtension(scratch, {id: 'ext', docsURI: 'd'}, {extensionName: 'Name', blocks: [block(blockType)]}, '名前');

describe('the description of an extension', () => {
  it('translates the names and the types', () => {
    expect(describeOne('COMMAND')).toEqual({
      id: 'ext', name: 't:Name', docsURI: 'd', blockIconURI: undefined,
      blocks: [{opcode: 'x', blockType: 'command', text: 't:text', arguments: {A: {type: 'number', defaultValue: 1}}}]
    });
    const japanese = describeOne('COMMAND', host('ja-Hira'));
    expect([japanese.name, japanese.blocks[0]?.text]).toEqual(['名前', '文']);
  });
  it.each([['LOOP', {blockType: 'loop', branchCount: 1}], ['EVENT', {blockType: 'event', isEdgeActivated: false}]])(
    'describes %s, also for a host without a name for it', (type, expected) => {
      expect(describeOne(type).blocks[0]).toMatchObject(expected);
      expect(describeOne(type, host('en', {})).blocks[0]).toMatchObject(expected);
    });
  it('knows Japanese by the language alone', () => {
    expect(['ja', 'ja-Hira', 'JA', 'jam', 'en', undefined].map(language => isJapanese({translate: translate(language)})))
      .toEqual([true, true, true, false, false, false]);
  });
  it('gives the opcode of a renamed block', () => {
    expect(projectOpcode(host(), 'ext', 'x')).toBe('ext_x');
    expect(projectOpcode({extensions: {projectOpcode: (opcode: string) => `p_${opcode}`}}, 'ext', 'x')).toBe('p_x');
  });
  it('gives the metadata of a module', () => {
    expect(moduleMetadata({id: 'ext', unsandboxed: true})).toEqual({formatVersion: 1, id: 'ext', unsandboxed: 'required'});
    expect(moduleMetadata({id: 'ext', unsandboxed: false}).unsandboxed).toBe('not-needed');
  });
});

it('says what to do in the sandbox', () => {
  const check = (given: boolean, unsandboxed: boolean) => () =>
    requireUnsandboxed({extensions: {unsandboxed: given}}, {name: 'Name', unsandboxed});
  expect(check(false, true)).toThrow(/^Name must run unsandboxed\./);
  expect(check(true, true)).not.toThrow();
  expect(check(false, false)).not.toThrow();
});

describe('the runtime', () => {
  it.each(['off', 'removeListener'])('stops listening with %s', (name) => {
    const remove = vi.fn();
    const on = vi.fn();
    const reset = () => {};
    const stop = listen({on, [name]: remove}, projectBoundaries(reset));
    const events = ['PROJECT_STOP_ALL', 'PROJECT_START', 'PROJECT_LOADED', 'RUNTIME_DISPOSED'].map(event => [event, reset]);
    expect(on.mock.calls).toEqual(events);
    expect(remove).not.toHaveBeenCalled();
    stop();
    expect(remove.mock.calls).toEqual(events);
  });
  it('does nothing without a runtime', () => expect(listen(undefined, {A() {}})).not.toThrow());

  it('starts each script under a hat in a thread of its own', () => {
    const scripts: Record<string, {opcode: string; fields?: Record<string, {value: string}>}> = {
      a: {opcode: 'hat', fields: {KIND: {value: 'joined'}}}, b: {opcode: 'hat', fields: {KIND: {value: 'left'}}}, c: {opcode: 'other'}
    };
    const target = {blocks: {getScripts: () => Object.keys(scripts), getBlock: (id: string) => scripts[id]}};
    const startScript = vi.fn((id: string) => ({id}));
    const started: object[] = [];
    const runtime = {targets: [target, {}], getThreadExecutionPort: () => ({startScript})};
    startHats(runtime, 'hat', {KIND: 'joined'}, thread => started.push(thread));
    expect(started).toEqual([{id: 'a'}]);
    startHats(runtime, 'hat', undefined, thread => started.push(thread));
    expect(started).toEqual([{id: 'a'}, {id: 'a'}, {id: 'b'}]);
  });
  it('starts hats the usual way in the stock VM', () => {
    const thread = {};
    const attach = vi.fn();
    const start = vi.fn(() => [thread]);
    startHats({targets: [], startHats: start}, 'hat', {KIND: 'x'}, attach);
    expect(start).toHaveBeenCalledWith('hat', {KIND: 'x'});
    expect(attach).toHaveBeenCalledExactlyOnceWith(thread);
  });
});
