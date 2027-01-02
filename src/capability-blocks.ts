import {eventMenu, eventMenus} from './ports.js';
import {isJapanese, listen, projectOpcode, startHats, type ExtensionHost, type HatRuntime, type RuntimeEvents} from './extension.js';
import {runtimeInfo, type Capability, type RuntimeInfo} from './runtime-info.js';

type Host = ExtensionHost & {
  vm: {runtime: RuntimeEvents & HatRuntime; editingTarget?: {id: string}};
};
const extensionId = 'kubohiroyaruntimeinfo';
const features = [
  ['symbols', 'symbols', 'シンボル'], ['scope.variables', 'local variables', '局所変数'],
  ['functions.references', 'function references', '関数参照'], ['functions.closures', 'closures', 'クロージャ'],
  ['events', 'events', 'イベント'], ['events.dynamicSubscription', 'dynamic subscriptions', '動的購読'],
  ['events.targeted', 'targeted events', '個別配送'], ['clones.keys', 'clone keys', 'クローンのキー'],
  ['stage.visible-area', 'visible stage', 'ステージの見える範囲'], ['guide.stage', 'stage guide', '案内役'],
  ['chat.view', 'chat view', '会話画面'], ['chat.room', 'chat room', '作品用チャット'],
  ['record.video', 'video recording', '動画録画'], ['record.gif', 'GIF recording', 'GIF録画'],
  ['input.physical-key', 'physical key input', '物理キー入力']
] as const;
type Args = Record<string, string>;
type Util = {target: object; thread: object};

export function createCapabilityBlocks(scratch: Host) {
  const runtime = scratch.vm.runtime;
  const op = (name: string) => projectOpcode(scratch, extensionId, name);
  const hat = op('whenChanged');
  const menus = eventMenus([{opcode: op('menu_events'), field: 'events'}]);
  let context = new WeakMap<object, {before: Capability; after: Capability}>();
  const watching = new Map<string, () => void>();
  const bound = new Map<object, Map<string, () => void>>();
  let active = false;
  let dirty = false;
  let info: RuntimeInfo | undefined;
  const clear = () => {
    for (const off of watching.values()) off();
    watching.clear();
    for (const bindings of bound.values()) for (const off of bindings.values()) off();
    bound.clear();
  };
  const stop = () => {
    active = false;
    clear();
    context = new WeakMap();
  };
  // Scan hats only after a change. The end-of-step sampler reads only watched IDs.
  function sync() {
    if (!active) return;
    const next = runtimeInfo(runtime);
    if (next !== info) {
      clear();
      info = next;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    const wanted = new Set<string>();
    for (const target of runtime.targets ?? []) {
      for (const id of target.blocks?.getScripts() ?? []) {
        const block = target.blocks?.getBlock(id);
        const value = block?.fields?.ID?.value;
        if (block?.opcode === hat && typeof value === 'string') wanted.add(value);
      }
    }
    for (const [id, off] of watching) {
      if (!wanted.has(id)) { off(); watching.delete(id); }
    }
    for (const id of wanted) {
      if (!watching.has(id)) watching.set(id, next.watch(id, (after, before) => {
        if (active) startHats(runtime, hat, {ID: id}, thread => context.set(thread, {before, after}));
      }));
    }
  }
  const invalidate = () => { dirty = true; };
  const detach = listen(runtime, {
    PROJECT_START() { stop(); active = true; dirty = true; },
    BEFORE_EXECUTE: sync, PROJECT_CHANGED: invalidate, targetWasCreated: invalidate,
    targetWasRemoved(target: object) {
      for (const off of bound.get(target)?.values() ?? []) off();
      bound.delete(target);
      dirty = true;
    },
    PROJECT_STOP_ALL: stop, PROJECT_LOADED: stop, RUNTIME_DISPOSED: stop
  });
  const read = (args: Args) => runtimeInfo(runtime).get(String(args.ID));
  return {
    dispose() { stop(); detach(); },
    getInfo() {
      menus(runtime);
      const t = (en: string, ja: string) => isJapanese(scratch) ? ja : en;
      const menu = (rows: readonly (readonly [string, string, string])[], acceptReporters = false) =>
        ({acceptReporters, items: rows.map(([value, en, ja]) => ({value, text: t(en, ja)}))});
      const {REPORTER, BOOLEAN, COMMAND, EVENT} = scratch.BlockType;
      const block = (opcode: string, blockType: string, en: string, ja: string, args: Record<string, string>) => ({
        opcode, blockType, text: t(en, ja),
        arguments: Object.fromEntries(Object.entries(args).map(([name, menu]) =>
          [name, {type: scratch.ArgumentType.STRING, ...(menu && {menu})}]))
      });
      return {
        id: extensionId, name: t('Runtime info', '実行環境'),
        blocks: [
          block('environment', REPORTER, 'runtime [FIELD]', '実行環境の [FIELD]', {FIELD: 'environment'}),
          block('extensionState', REPORTER, 'load state of [ID]', '機能拡張 [ID] の読み込み状態', {ID: ''}),
          block('loaded', BOOLEAN, '[ID] loaded?', '機能拡張 [ID] は読み込み済み', {ID: ''}),
          block('supported', BOOLEAN, '[ID] supported?', '[ID] に対応している', {ID: 'features'}),
          block('ready', BOOLEAN, '[ID] ready?', '[ID] を今すぐ使える', {ID: 'features'}),
          block('capability', REPORTER, '[FIELD] of [ID]', '機能 [ID] の [FIELD]', {ID: 'features', FIELD: 'details'}),
          {...block('whenChanged', EVENT ?? 'event', 'when [ID] changes', '[ID] の状態が変わったとき',
            {ID: 'fixed'}), isEdgeActivated: false},
          block('change', REPORTER, 'state [WHEN] change', '変更 [WHEN] の状態', {WHEN: 'when'}),
          block('notify', COMMAND, 'send [EVENT] on change of [ID]', '[ID] の状態が変わったら [EVENT] を送る',
            {ID: 'fixed', EVENT: 'events'})
        ],
        menus: {
          features: menu(features, true), fixed: menu(features),
          environment: menu([['mode','mode','実行モード'], ['platform','platform','プラットフォーム']]),
          details: menu([['state','state','状態'], ['reason','reason','理由']]),
          when: menu([['before','before','前'], ['after','after','後']]),
          events: {acceptReporters: true, items: 'eventMenu'}
        }
      };
    },
    eventMenu() { menus(runtime); return eventMenu(scratch); },
    environment(a: Args) { return runtimeInfo(runtime).environment()[a.FIELD === 'platform' ? 'platform' : 'mode']; },
    loaded(a: Args) { return runtimeInfo(runtime).extension(String(a.ID)) === 'loaded'; },
    extensionState(a: Args) { return runtimeInfo(runtime).extension(String(a.ID)); },
    supported(a: Args) { return ['ready', 'action-required'].includes(read(a).state); },
    ready(a: Args) { return read(a).state === 'ready'; },
    capability(a: Args) { return read(a)[a.FIELD === 'reason' ? 'reason' : 'state']; },
    change(a: Args, u: Util) { return context.get(u.thread)?.[a.WHEN === 'before' ? 'before' : 'after'].state ?? 'unknown'; },
    notify(a: Args, u: Util) {
      const service = Reflect.get(runtime, Symbol.for('@kubohiroya/turbowarp-events/events/v1'));
      if (service?.version !== 1 || typeof service.forTarget !== 'function') return;
      const events = service.forTarget(u.target);
      if (typeof events?.bind !== 'function' || typeof events.tryEmit !== 'function') return;
      const id = String(a.ID), event = String(a.EVENT);
      const key = JSON.stringify([id, event]);
      const bindings = bound.get(u.target) ?? new Map();
      bindings.get(key)?.();
      bindings.set(key, runtimeInfo(runtime).bindChange(id, event, events));
      bound.set(u.target, bindings);
    }
  };
}
