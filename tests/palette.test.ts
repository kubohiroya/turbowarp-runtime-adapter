import {describe, expect, it, vi} from 'vitest';
import {arrangePalette, createPalette, type PaletteEntry, type PaletteHost, type PaletteSection} from '../src/palette.js';

const host = (language = 'en', BlockType: PaletteHost['BlockType'] = {LABEL: 'label', BUTTON: 'button'}): PaletteHost =>
  ({BlockType, translate: Object.assign((text: string) => `t:${text}`, {language})});
const sections: readonly PaletteSection[] = [
  {label: 'First', labelJa: '最初', opcodes: ['b', 'a']},
  {label: 'Rest', labelJa: '残り', opcodes: ['c'], more: true},
  {label: 'Off', labelJa: 'なし', opcodes: ['gone'], more: true}
];
const blocks: readonly PaletteEntry[] = ['a', 'b', 'c', 'old'].map((opcode) => ({opcode, text: opcode}));
const brief = (entries: readonly PaletteEntry[]) =>
  entries.map(({opcode, text, hideFromPalette}) => opcode ? `${hideFromPalette ? '-' : ''}${opcode}` : `[${String(text)}]`);

describe('arrangePalette', () => {
  it('shows the common blocks in the order of the section and declares the others hidden', () => {
    expect(brief(arrangePalette(host('ja'), sections, blocks, false)))
      .toEqual(['[最初]', 'b', 'a', '[詳しいブロックを表示]', '-c', '-old']);
  });

  it('shows more blocks under their headings, without the heading of a feature that is off', () => {
    expect(brief(arrangePalette(host(), sections, blocks, true)))
      .toEqual(['[t:First]', 'b', 'a', '[t:Hide more blocks]', '[t:Rest]', 'c', '-old']);
  });

  it('declares every block exactly once, whatever it shows', () => {
    for (const scratch of [host(), host('ja'), host('en', {})]) for (const showsMore of [false, true]) {
      const opcodes = arrangePalette(scratch, sections, blocks, showsMore).flatMap(({opcode}) => opcode ? [opcode] : []);
      expect(opcodes.sort()).toEqual(['a', 'b', 'c', 'old']);
    }
  });

  it('shows everything on a host without headings and buttons', () => {
    expect(brief(arrangePalette(host('en', {}), sections, blocks, false))).toEqual(['b', 'a', 'c', '-old']);
  });

  it('has no button when there is nothing more to show', () => {
    expect(brief(arrangePalette(host(), sections, blocks.slice(0, 2), false))).toEqual(['[t:First]', 'b', 'a']);
  });

  it('keeps several blocks of one opcode together and does not change what it is given', () => {
    const shapes = [{opcode: 'a', text: '1'}, {opcode: 'c', text: 'x'}, {opcode: 'a', text: '2'}];
    const before = structuredClone(shapes);
    const arranged = arrangePalette(host(), sections, shapes, false);
    expect(arranged.filter(({opcode}) => opcode === 'a').map(({text}) => text)).toEqual(['1', '2']);
    expect(shapes).toEqual(before);
  });
});

describe('createPalette', () => {
  it('remembers for each palette whether it shows more, and refreshes its extension', () => {
    const refreshBlocks = vi.fn(() => Promise.reject(new Error('not loaded')));
    const [one, two] = [createPalette('one', sections), createPalette('two', sections)];
    one.toggleMore({refreshBlocks});
    expect(refreshBlocks).toHaveBeenCalledExactlyOnceWith('one');
    expect(brief(one.arrange(host(), blocks))).toContain('c');
    expect(brief(two.arrange(host(), blocks))).toContain('-c');
    one.toggleMore(undefined);
    expect(brief(one.arrange(host(), blocks))).toContain('-c');
  });
});
