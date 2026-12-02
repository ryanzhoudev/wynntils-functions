import { describe, expect, it } from "vitest";
import { createMonacoModel, setupMonacoProviders } from "@/tests/fixtures/monaco";

describe("Monaco completion provider", () => {
    it("uses the current word as the replacement range for a catalog completion", async () => {
        const { complete, requestCompletion } = setupMonacoProviders();
        requestCompletion.mockResolvedValue([{ label: "health" }]);

        const result = await complete("{hea|");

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
        const { complete, requestCompletion } = setupMonacoProviders();
        requestCompletion.mockResolvedValue([
            {
                label: "Ring_1",
                textEdit: {
                    newText: '("Ring_1")',
                    range: { start: { line: 0, character: 5 }, end: { line: 0, character: 6 } },
                },
            },
        ]);

        const result = await complete("{slot(|", "(");

        expect(requestCompletion).toHaveBeenCalledWith("test://monaco", { line: 0, character: 6 }, "(");
        expect(result?.suggestions).toMatchObject([
            {
                insertText: '("Ring_1")',
                range: { startLineNumber: 1, startColumn: 6, endLineNumber: 1, endColumn: 7 },
            },
        ]);
    });

    it.each(["ordinary text|", "{health:F|", "{concat(@{var|"])("skips function suggestions in %s", async (source) => {
        const { complete, requestCompletion } = setupMonacoProviders();
        expect(await complete(source)).toEqual({ suggestions: [] });
        expect(requestCompletion).not.toHaveBeenCalled();
    });
});

describe("Monaco hover provider", () => {
    it("forwards the cursor position and maps the worker's markdown and range", async () => {
        const { hoverProvider, requestHover, token } = setupMonacoProviders();
        const model = createMonacoModel("Stats\n{health:F2}");
        requestHover.mockResolvedValue({
            contents: { kind: "markdown", value: "**Format suffix:** two decimal places" },
            range: { start: { line: 1, character: 7 }, end: { line: 1, character: 10 } },
        });

        const hover = await hoverProvider.provideHover(model, model.getPositionAt(14), token);

        expect(requestHover).toHaveBeenCalledWith("test://monaco", { line: 1, character: 8 });
        expect(hover).toEqual({
            contents: [{ value: "**Format suffix:** two decimal places" }],
            range: { startLineNumber: 2, startColumn: 8, endLineNumber: 2, endColumn: 11 },
        });
    });

    it("leaves the editor without a hover when the worker has no documentation", async () => {
        const { hoverProvider, token } = setupMonacoProviders();
        const model = createMonacoModel("ordinary text");
        expect(await hoverProvider.provideHover(model, model.getPositionAt(4), token)).toBeNull();
    });
});

describe("Monaco color provider", () => {
    it("decodes shorthand, RGB, and RGBA and identifies their exact ranges", async () => {
        const { colorProvider, token } = setupMonacoProviders();
        const model = createMonacoModel("Color #3aF\n#112233 #ABCDEF80");

        expect(await colorProvider.provideDocumentColors(model, token)).toEqual([
            {
                color: { red: 0x33 / 255, green: 0xaa / 255, blue: 1, alpha: 1 },
                range: { startLineNumber: 1, startColumn: 7, endLineNumber: 1, endColumn: 11 },
            },
            {
                color: { red: 0x11 / 255, green: 0x22 / 255, blue: 0x33 / 255, alpha: 1 },
                range: { startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 8 },
            },
            {
                color: { red: 0xab / 255, green: 0xcd / 255, blue: 0xef / 255, alpha: 0x80 / 255 },
                range: { startLineNumber: 2, startColumn: 9, endLineNumber: 2, endColumn: 18 },
            },
        ]);
    });

    it("ignores incomplete hex colors and hex prefixes within longer words", async () => {
        const { colorProvider, token } = setupMonacoProviders();
        const model = createMonacoModel("# #12 #12345 #abcdefghi");
        expect(await colorProvider.provideDocumentColors(model, token)).toEqual([]);
    });

    it.each([
        { literal: "#ffffff", alpha: 1, expected: "#ff8000" },
        { literal: "#ffffffff", alpha: 0.5, expected: "#ff800080" },
    ])("serializes the edited color for $literal", async ({ literal, alpha, expected }) => {
        const { colorProvider, token } = setupMonacoProviders();
        const model = createMonacoModel(literal);
        const range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: literal.length + 1 };
        const color = { red: 1, green: 0.5, blue: 0, alpha };

        expect(await colorProvider.provideColorPresentations(model, { range, color }, token)).toMatchObject([
            { label: expected },
        ]);
    });
});
