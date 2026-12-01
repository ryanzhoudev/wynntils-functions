import type { Monaco } from "@monaco-editor/react";
import type { editor, languages, Position } from "monaco-editor";
import { describe, expect, it, vi } from "vitest";
import { WynntilsLspClient } from "@/lib/ide/lsp-client";
import { registerWynntilsProviders } from "@/lib/ide/monaco";
import { testCatalog } from "@/tests/fixtures/catalog";

function setupCompletionProvider() {
    const registerCompletionItemProvider = vi.fn<typeof languages.registerCompletionItemProvider>();
    const monaco = {
        languages: {
            registerCompletionItemProvider,
            registerHoverProvider: vi.fn(),
            registerColorProvider: vi.fn(),
            CompletionItemKind: { Function: 1 },
            CompletionItemInsertTextRule: { None: 0, InsertAsSnippet: 4 },
        },
    };
    const client = new WynntilsLspClient(testCatalog([]));
    const requestCompletion = vi.spyOn(client, "requestCompletion").mockResolvedValue([]);
    registerWynntilsProviders(monaco as unknown as Monaco, client);
    const [, provider] = registerCompletionItemProvider.mock.calls[0];

    // The cursor is at the end of a single line of editor text.
    function complete(text: string, triggerCharacter?: string) {
        const column = text.length + 1;
        const word = /\w*$/.exec(text)![0];
        const model = {
            uri: "test://monaco",
            getValue: () => text,
            getWordUntilPosition: () => ({ word, startColumn: column - word.length, endColumn: column }),
            getOffsetAt: (position: Position) => position.column - 1,
        };
        return provider.provideCompletionItems(
            model as unknown as editor.ITextModel,
            { lineNumber: 1, column } as Position,
            { triggerKind: triggerCharacter ? 1 : 0, triggerCharacter },
            { isCancellationRequested: false, onCancellationRequested: vi.fn() },
        );
    }

    return { complete, requestCompletion };
}

describe("Monaco completion provider", () => {
    it("uses the current word as the replacement range for a catalog completion", async () => {
        const { complete, requestCompletion } = setupCompletionProvider();
        requestCompletion.mockResolvedValue([{ label: "health" }]);

        const result = await complete("{hea");

        expect(requestCompletion).toHaveBeenCalledWith("test://monaco", { line: 0, character: 4 }, undefined);
        expect(result?.suggestions).toMatchObject([
            {
                label: "health",
                insertText: "health",
                range: { startLineNumber: 1, startColumn: 2, endLineNumber: 1, endColumn: 5 },
            },
        ]);
    });

    it("forwards trigger characters and honors the worker's text edit", async () => {
        const { complete, requestCompletion } = setupCompletionProvider();
        requestCompletion.mockResolvedValue([
            {
                label: "Ring_1",
                textEdit: {
                    newText: '("Ring_1")',
                    range: { start: { line: 0, character: 5 }, end: { line: 0, character: 6 } },
                },
            },
        ]);

        const result = await complete("{slot(", "(");

        expect(requestCompletion).toHaveBeenCalledWith("test://monaco", { line: 0, character: 6 }, "(");
        expect(result?.suggestions).toMatchObject([
            {
                insertText: '("Ring_1")',
                range: { startLineNumber: 1, startColumn: 6, endLineNumber: 1, endColumn: 7 },
            },
        ]);
    });

    it.each(["ordinary text", "{health:F", "{concat(@{var"])("skips function suggestions in %s", async (source) => {
        const { complete, requestCompletion } = setupCompletionProvider();
        expect(await complete(source)).toEqual({ suggestions: [] });
        expect(requestCompletion).not.toHaveBeenCalled();
    });
});
