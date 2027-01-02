# Changelog

## 0.8.4

- `./ports` に `catchesErrors(runtime, thread)` を追加。Named Functions 0.36.0 以降の `try` が、そのスクリプトで今起きた失敗を受け取るかを返す。失敗を `last error` などに残して続ける機能拡張は、これが `true` のときだけエラーを投げる。提供元がなければいつも `false` なので、これまでの動作は変わらない。切り戻しは 0.8.3 に固定。

## 0.8.3

- `registerFamilyCapabilities` で15項目の機能状態を一括登録・解除できるようにした。照会でチャット参加や録画開始は行わない。切り戻す場合は登録を解除して 0.8.2 に固定する。

## 0.8.2

- `./palette` を追加。機能拡張のブロックを見出しで分け、あまり使わないものを「詳しいブロックを表示」ボタンの後ろに置く。見せないブロックも `hideFromPalette` 付きで宣言するので、保存済みの作品はそのまま動く。元になったのは WebRTC と Teachable Machine の同じ処理。既存の入口の API と動作は変わらない。

## 0.8.1

- `./capabilities` に VM ごとの機能状態の照会と変更通知を追加した。全停止と作品切替で購読を解除する。切り戻す場合は新しい接続を外し、0.8.0 に固定する。

## 0.8.0

- **互換性のない変更**: `./block-editor` から `registerInputEditors` と、その型 `InputEditors`・`EditorLifetime` を削除。代わりに `@kubohiroya/turbowarp-extension-data-editor` の `registerBlockEditors` を使う。同じ処理が2つのパッケージにあったため、そちらに一本化した。ほかの API と動作は変わらない。切り戻しは `@kubohiroya/turbowarp-runtime-adapter@0.7.2` に固定。

## 0.7.2

- `./block-editor` の `registerInputEditors` が、作品の読み込み時に入力エディターを登録し直せなくても、例外で読み込みを止めないように修正。失敗は `console.error` に出し、次に作品を読み込んだときに登録し直す。最初の登録と `again()` の失敗は、これまでどおり例外になる。

## 0.7.1

- `./ports` の `callFunction` と `functionsOf` が、公開済みの Named Functions 0.30.0 の `callResult` を使うように修正。0.7.0 は公開されなかった名前 `tryCall` を探すため、関数の呼び出しがいつも `UNAVAILABLE` になる。

## 0.7.0

- 機能拡張どうしで複製していた処理をまとめた入口を追加: `./extension`、`./ports`、`./block-editor`。元になったのは Named Values・Named Functions・Structured Data・Events・Chat・Chat UI・Table・Data Observer・Clones の同じ処理。既存の入口（`.`）の API と動作は変わらない。

## 0.6.1

- Node.js 22.18.0 以降で使えるようにした（`engines.node` を `^22.18.0 || >=24` に広げ、CI に Node.js 22.18.0 のジョブを追加）。API と実行時の動作は変わらない。切り戻しは `@kubohiroya/turbowarp-runtime-adapter@0.6.0` に固定。

## 0.6.0

- `createTurboWarpDebuggerLog` と `redactDebuggerLogText` を追加。機能拡張の警告とエラーを、エディターのデバッガーアドオンの Logs タブへ書く（コンソールにも出す）。アドオンの log・warn・error ブロックを使うので、VM と GUI は変更しない。書き出せる Logs には URL のクエリー・ローカルのパス・資格情報を伏せて渡す。行はブロックに結び付けない（アドオンのプレビューが多くのブロックで失敗し、一覧が描かれなくなるため）。既存の公開 API の動作は変えない。

## 0.4.0

- Node.js 26・pnpm 11.28.8の検証済みツールチェーンとTrusted Publisherリリースに追従。

## 0.3.0 - 2026-10-26

- パッケージ名変更後の文書参照を整理したmainを公開します。
- 0.2.0の公開APIと実行時動作を維持します。切り戻しは `@kubohiroya/turbowarp-runtime-adapter@0.2.0` へ固定します。

## 0.2.0

- Add target enumeration to the runtime host: `targets()` returns a copy of every loaded target and `spriteTargets()` drops the Stage. An absent target list reads as empty; a non-array one is a runtime fault.
- Add renderer access: `getRenderer()` returns the attached renderer and throws when there is none, while `requestRedraw()` stays a no-op on a runtime that does not provide it.
- Add monitor access: `getMonitorBlocks()` and `getMonitorState()` validate the `data_showvariable` / `data_hidevariable` block store and monitor record map before handing them back. `getMonitorState` is invoked with the runtime as its receiver.
- Add `createBlockSurfaceBuilder`, which builds the repetitive parts of an extension `getInfo()` block list from an injected `Scratch.BlockType` / `Scratch.ArgumentType` pair. It owns record shape, palette visibility, reporter monitor defaults, and duplicate-opcode detection; opcodes, block text, and menu items stay with the caller.
- Add `coerceScalarBlockValue` for the string/number/boolean coercion a writable scalar block surface needs, with the same injectable `errorCodePrefix` the broadcast port uses.
- No behavior change to any 0.1.0 export.

## 0.1.0

- Initial public package shape for app-neutral TurboWarp runtime host adapters.
- Add broadcast action port support with exact Stage broadcast lookup, owned-thread waiting, abort, and dispose behavior.
- Add compatibility-oriented error code prefixing for consumers that need stable app-specific error codes.
