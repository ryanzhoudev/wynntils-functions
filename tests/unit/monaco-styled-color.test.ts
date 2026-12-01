import type { Monaco } from "@monaco-editor/react";
import type { editor, IRange, languages } from "monaco-editor";
import { expect, it, vi } from "vitest";
import { WynntilsLspClient } from "@/lib/ide/lsp-client";
import { registerWynntilsProviders } from "@/lib/ide/monaco";
import { testCatalog } from "@/tests/fixtures/catalog";

it("preserves the styled color marker and trailing alpha when editing an opaque color", async () => {
    const registerColorProvider = vi.fn<typeof languages.registerColorProvider>();
    const monaco = {
        languages: { registerColorProvider, registerCompletionItemProvider: vi.fn(), registerHoverProvider: vi.fn() },
    };
    registerWynntilsProviders(monaco as unknown as Monaco, new WynntilsLspClient(testCatalog([])));
    const provider = registerColorProvider.mock.calls[0][1];
    const source = "Color: &#12345680";
    const model = {
        getValue: () => source,
        getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 }),
        getValueInRange: (range: IRange) => source.slice(range.startColumn - 1, range.endColumn - 1),
    } as unknown as editor.ITextModel;
    const token = { isCancellationRequested: false, onCancellationRequested: vi.fn() };
    const [match] = (await provider.provideDocumentColors(model, token))!;
    expect(match.color).toEqual({ red: 0x12 / 255, green: 0x34 / 255, blue: 0x56 / 255, alpha: 0x80 / 255 });
    const edit = { ...match, color: { ...match.color, alpha: 1 } };
    expect(await provider.provideColorPresentations(model, edit, token)).toEqual([{ label: "&#123456ff" }]);
});
