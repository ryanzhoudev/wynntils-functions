import type { Monaco } from "@monaco-editor/react";
import type { editor, IPosition, IRange, languages, Position } from "monaco-editor";
import { vi } from "vitest";
import { createTextDocument } from "@/lib/ide/browser-lsp/text-document";
import { WynntilsLspClient } from "@/lib/ide/lsp-client";
import { registerWynntilsProviders } from "@/lib/ide/monaco";
import { testCatalog } from "@/tests/fixtures/catalog";

export function createMonacoModel(text: string) {
    const document = createTextDocument("test://monaco", text);
    function getOffsetAt({ lineNumber, column }: IPosition) {
        return document.offsetAt({ line: lineNumber - 1, character: column - 1 });
    }
    return {
        uri: document.uri,
        getValue: document.getText,
        getOffsetAt,
        getPositionAt(offset: number) {
            const { line, character } = document.positionAt(offset);
            return { lineNumber: line + 1, column: character + 1 } as Position;
        },
        getWordUntilPosition(position: IPosition) {
            const word = /\w*$/.exec(text.slice(0, getOffsetAt(position)))![0];
            return { word, startColumn: position.column - word.length, endColumn: position.column };
        },
        getValueInRange(range: IRange) {
            return text.slice(
                getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn }),
                getOffsetAt({ lineNumber: range.endLineNumber, column: range.endColumn }),
            );
        },
    } as unknown as editor.ITextModel;
}

export function setupMonacoProviders() {
    const registerCompletionItemProvider = vi.fn<typeof languages.registerCompletionItemProvider>();
    const registerHoverProvider = vi.fn<typeof languages.registerHoverProvider>();
    const registerColorProvider = vi.fn<typeof languages.registerColorProvider>();
    const monaco = {
        languages: {
            registerCompletionItemProvider,
            registerHoverProvider,
            registerColorProvider,
            CompletionItemKind: { Function: 1 },
            CompletionItemInsertTextRule: { None: 0, InsertAsSnippet: 4 },
        },
    };
    const client = new WynntilsLspClient(testCatalog([]));
    const requestCompletion = vi.spyOn(client, "requestCompletion").mockResolvedValue([]);
    const requestHover = vi.spyOn(client, "requestHover").mockResolvedValue(null);
    registerWynntilsProviders(monaco as unknown as Monaco, client);
    const completionProvider = registerCompletionItemProvider.mock.calls[0][1];
    const token = { isCancellationRequested: false, onCancellationRequested: vi.fn() };

    function complete(textWithCursor: string, triggerCharacter?: string) {
        const offset = textWithCursor.indexOf("|");
        if (offset < 0) throw new Error("Mark the completion position with |");
        const model = createMonacoModel(textWithCursor.replace("|", ""));
        return completionProvider.provideCompletionItems(
            model,
            model.getPositionAt(offset),
            { triggerKind: triggerCharacter ? 1 : 0, triggerCharacter },
            token,
        );
    }

    return {
        complete,
        requestCompletion,
        requestHover,
        hoverProvider: registerHoverProvider.mock.calls[0][1],
        colorProvider: registerColorProvider.mock.calls[0][1],
        token,
    };
}
