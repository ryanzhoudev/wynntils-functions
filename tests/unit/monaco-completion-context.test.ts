import type { Monaco } from "@monaco-editor/react";
import type { CancellationToken, editor, Position } from "monaco-editor";
import { describe, expect, it, vi } from "vitest";
import { createTextDocument } from "@/lib/ide/browser-lsp/text-document";
import type { WynntilsLspClient } from "@/lib/ide/lsp-client";
import { registerWynntilsProviders } from "@/lib/ide/monaco";

async function requestsCompletions(markedSource: string) {
    const offset = markedSource.indexOf("|");
    const source = markedSource.replace("|", "");
    const document = createTextDocument("test://completion", source);
    const cursor = document.positionAt(offset);
    const word = source.slice(0, offset).match(/\w*$/)![0];
    const model = {
        uri: document.uri,
        getValue: document.getText,
        getWordUntilPosition: () => ({
            word,
            startColumn: cursor.character + 1 - word.length,
            endColumn: cursor.character + 1,
        }),
        getOffsetAt: ({ lineNumber, column }: Position) =>
            document.offsetAt({ line: lineNumber - 1, character: column - 1 }),
    };
    const registerCompletionItemProvider = vi.fn<Monaco["languages"]["registerCompletionItemProvider"]>();
    const monaco = {
        languages: { registerCompletionItemProvider, registerColorProvider: vi.fn(), registerHoverProvider: vi.fn() },
    };
    const requestCompletion = vi.fn().mockResolvedValue([]);
    registerWynntilsProviders(monaco as unknown as Monaco, { requestCompletion } as unknown as WynntilsLspClient);
    const provider = registerCompletionItemProvider.mock.calls[0][1];
    await provider.provideCompletionItems(
        model as unknown as editor.ITextModel,
        { lineNumber: cursor.line + 1, column: cursor.character + 1 } as Position,
        { triggerKind: 0 },
        {} as CancellationToken,
    );
    return requestCompletion.mock.calls.length > 0;
}

describe("Monaco expression completions", () => {
    it.each([
        "{|}",
        '{to_background_text("Hello Wynntils!"; @{textColor}; he|)}',
        "{outer(${var}; he|)}",
        '{outer("}"; he|)}',
        '{outer("escaped \\"}"; he|)}',
        '{outer(r"raw \\"; he|)}',
        "{outer( // } and ;\n he|)}",
        "{outer({inner}; he|)}",
        'Player says "{he|}"',
        "let value = he|;",
        "let color = outer(\n @{one}; [1, 2]; he|);",
        "let value = outer('a;b'; he|);",
        "let one = health; let two = he|;",
    ])("requests suggestions at %s", async (source) => {
        expect(await requestsCompletions(source)).toBe(true);
    });

    it.each([
        "Health: he|",
        "{health} he|",
        "{outer(@{col|or})}",
        "{outer(${co|",
        '{outer("a { he|")}',
        '{outer(R"a } he|")}',
        "{health:F2|}",
        "{health():|}",
        "{outer(// he|\n)}",
        "{\\he|}",
        "\\{he|}",
        "let va|lue = health;",
        "let value = 'a;he|';",
        "let value = 'a;b'; he|",
        "let value = outer(health; 2); he|",
        "// let value = he|",
    ])("suppresses suggestions at %s", async (source) => {
        expect(await requestsCompletions(source)).toBe(false);
    });
});
