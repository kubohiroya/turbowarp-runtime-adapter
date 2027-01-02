/** The palette of an extension: headings, and a button for the less common blocks. No DOM and no VM. */
import {isJapanese} from './extension.js';

export interface PaletteSection {
  label: string;
  labelJa: string;
  /** In the order to show them. */
  opcodes: readonly string[];
  /** Shown only after the button for more blocks is pressed. */
  more?: boolean;
}

export interface PaletteHost {
  BlockType: {readonly LABEL?: string; readonly BUTTON?: string};
  translate: {readonly language?: string; (text: string): string};
}

/** A block of `getInfo`, or a heading or button between them, which has no opcode. */
export type PaletteEntry = Record<string, unknown> & {opcode?: string; hideFromPalette?: boolean};

/** The method of the extension that the button calls. TurboWarp looks it up by name on the extension. */
export const PALETTE_BUTTON_METHOD = 'toggleMoreBlocks';

/**
 * Puts the blocks that `getInfo` offers under headings. Every block given comes back once, also those that the palette
 * does not show: the VM learns the blocks of saved projects from here, so they are declared with `hideFromPalette`.
 * That is so for the sections with `more` until `showsMore`, and always for a block that is in no section.
 */
export function arrangePalette(
  scratch: PaletteHost, sections: readonly PaletteSection[], blocks: readonly PaletteEntry[], showsMore: boolean
): PaletteEntry[] {
  const {LABEL, BUTTON} = scratch.BlockType;
  const text = (en: string, ja: string) => isJapanese(scratch) ? ja : scratch.translate(en);
  const members = ({opcodes}: PaletteSection) => opcodes.flatMap((opcode) => blocks.filter((block) => block.opcode === opcode));
  const list = (more: boolean) => sections.filter((section) => Boolean(section.more) === more).flatMap((section) => {
    const found = members(section);
    // The feature of a section can be off.
    return found.length === 0 ? [] : [...(LABEL ? [{blockType: LABEL, text: text(section.label, section.labelJa)}] : []), ...found];
  });
  const common = list(false);
  const others = list(true);
  const hide = (entries: readonly PaletteEntry[]) =>
    entries.filter(({opcode}) => opcode !== undefined).map((block) => ({...block, hideFromPalette: true}));
  const listed = new Set(sections.flatMap(({opcodes}) => opcodes));
  const unlisted = hide(blocks.filter(({opcode}) => opcode !== undefined && !listed.has(opcode)));
  // Without a button nobody could open the rest, so a host that has none shows everything.
  if (!BUTTON || others.length === 0) return [...common, ...others, ...unlisted];
  const button = {
    blockType: BUTTON, func: PALETTE_BUTTON_METHOD,
    text: showsMore ? text('Hide more blocks', '詳しいブロックを隠す') : text('Show more blocks', '詳しいブロックを表示')
  };
  return [...common, button, ...(showsMore ? others : hide(others)), ...unlisted];
}

export interface PaletteManager {
  refreshBlocks?(extensionId: string): Promise<unknown> | undefined;
}

export interface Palette {
  /** For `blocks` of `getInfo`. */
  arrange(scratch: PaletteHost, blocks: readonly PaletteEntry[]): PaletteEntry[];
  /** For the method `toggleMoreBlocks` of the extension. The manager is that of the VM. */
  toggleMore(manager: PaletteManager | undefined): void;
}

/** The palette of one extension, which remembers whether it shows more blocks until the page is closed. */
export function createPalette(extensionId: string, sections: readonly PaletteSection[]): Palette {
  let showsMore = false;
  return {
    arrange: (scratch, blocks) => arrangePalette(scratch, sections, blocks, showsMore),
    toggleMore(manager) {
      showsMore = !showsMore;
      // It fails for an extension that is not loaded any more, whose palette nobody sees.
      void manager?.refreshBlocks?.(extensionId)?.catch(() => undefined);
    }
  };
}
