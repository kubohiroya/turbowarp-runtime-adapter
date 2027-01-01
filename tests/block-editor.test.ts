import {describe, expect, it} from 'vitest';
import {blockEdits, extendBlock} from '../src/block-editor.js';

function editor() {
  const log: unknown[] = [];
  let group = '';
  let enabled = true;
  const Events = {
    BlockChange: class { constructor(...args: unknown[]) { log.push(['change', ...args.slice(1)]); } },
    fire: () => log.push('fire'), fireNow_: () => log.push('now'), isEnabled: () => enabled,
    enable: () => { enabled = true; }, disable: () => { enabled = false; },
    getGroup: () => group, setGroup: (next: string | boolean) => { group = next === true ? 'new' : next || ''; }
  };
  let saved = 'a';
  const child = (shadow: boolean) => ({isShadow: () => shadow, dispose: () => log.push('dispose'), unplug: () => log.push('unplug'),
    getInput: () => null, mutationToDom: () => ({}) as Element});
  const inputs: Record<string, object> = {};
  for (const [name, shadow] of [['S', true], ['B', false]] as const) {
    inputs[name] = {connection: {targetBlock: () => child(shadow), setShadowDom: () => log.push(`no shadow ${name}`)}};
  }
  const block = {...child(false), getInput: (name: string) => (inputs[name] ?? null) as never, mutationToDom: () => saved as unknown as Element};
  return {log, block, group: () => group, enabled: () => enabled, save: (text: string) => { saved = text; },
    edits: blockEdits({Events, Xml: {domToText: String}} as never)};
}

describe('edits of blocks', () => {
  it('tells of a change, and only of a change', () => {
    const {log, block, save, edits} = editor();
    edits.change(block, () => {});
    expect(log).toEqual([]);
    edits.change(block, () => save('b'));
    expect(log).toEqual([['change', 'mutation', null, 'a', 'b'], 'fire']);
    edits.quietly(() => edits.change(block, () => save('c')));
    expect(log).toHaveLength(2);
  });
  it('makes one step for undo, and ends it after an error', () => {
    const {group, enabled, edits} = editor();
    expect(() => edits.together(() => {
      expect(group()).toBe('new');
      edits.together(() => expect(group()).toBe('new'), 'inner');
      expect(group()).toBe('new');
      throw Error('x');
    })).toThrow('x');
    expect(group()).toBe('');
    expect(() => edits.quietly(() => { throw Error('y'); })).toThrow('y');
    expect(enabled()).toBe(true);
  });
  it('keeps what someone put in an input', () => {
    const {log, block, edits} = editor();
    edits.empty(block, ['S', 'none', 'B']);
    expect(log).toEqual(['no shadow S', 'dispose', 'no shadow B', 'unplug', 'now']);
  });
});

describe('extending a block', () => {
  it('extends what the editor gives each time, once for each extension', () => {
    type Definition = {names: string[]};
    const blocks: Record<string, Definition | undefined> = {x: {names: ['a']}};
    const add = (name: string) => extendBlock(blocks, 'x', name.toUpperCase(), given => ({names: [...given.names, name]}));
    add('one');
    add('two');
    expect(blocks.x?.names).toEqual(['a', 'one', 'two']);
    blocks.x = {names: ['b']};
    expect(blocks.x?.names).toEqual(['b', 'one', 'two']);
    blocks.x = blocks.x;
    expect(blocks.x?.names).toEqual(['b', 'one', 'two']);
    extendBlock(blocks, 'x', 'ONE', given => ({names: [...given.names, 'one again']}));
    expect(blocks.x?.names).toEqual(['b', 'one again', 'two']);
    expect(Object.keys(blocks)).toEqual(['x']);
  });
});
