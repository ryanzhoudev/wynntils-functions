import { describe, expect, it } from "vitest";
import { createCatalogFromResponse } from "@/lib/ide/browser-lsp/catalog";
import { createFunctionCompletionItems } from "@/lib/ide/browser-lsp/completions";
import { createHoverForPosition } from "@/lib/ide/browser-lsp/hover";
import { createSignatureHelp } from "@/lib/ide/browser-lsp/signature-help";
import { createTextDocument } from "@/lib/ide/browser-lsp/text-document";
import { createRepresentativeCatalog, testCatalog, testFunction } from "@/tests/fixtures/catalog";

describe("completion, hover, and signature features", () => {
    const catalog = createCatalogFromResponse(createRepresentativeCatalog());

    it("creates canonical and alias completion items and ranks compatible returns first", () => {
        const items = createFunctionCompletionItems(catalog, { expectedType: "CappedValue" });
        const accessory = items.find((item) => item.label === "accessory_durability")!;
        const switchAlias = items.find((item) => item.label === "switch")!;

        expect(accessory.sortText?.startsWith("0_")).toBe(true);
        expect(accessory.insertText).toContain("accessory_durability(${1:accessory})");
        expect(switchAlias.detail).toContain("switch_case");
    });

    it("returns markdown hover details for aliases", () => {
        const document = createTextDocument("test://hover", "{switch(1; 2; [1, 2])}");
        const hover = createHoverForPosition(document, { line: 0, character: 3 }, catalog);

        expect(hover?.contents).toMatchObject({ kind: "markdown" });
        expect((hover?.contents as { value: string }).value).toContain("**switch_case**");
        expect((hover?.contents as { value: string }).value).toContain("**Aliases:** switch");
    });

    it.each([
        ["{health:F}", ":F", "formatted number output, default decimals"],
        ["{hp():F2}", ":F2", "formatted number output, 2 decimal places"],
        ["{hp:0}", ":0", "plain number output, 0 decimal places"],
    ])("documents the format suffix of %s", (source, suffix, explanation) => {
        const healthCatalog = createCatalogFromResponse(
            testCatalog([testFunction("health", "Number", [], { aliases: ["hp"] })]),
        );
        const document = createTextDocument("test://hover", source);
        const start = source.indexOf(":");
        const end = start + suffix.length;
        const contents = { value: expect.stringContaining(`**Format suffix:** \`${suffix}\` (${explanation})`) };

        expect(createHoverForPosition(document, document.positionAt(1), healthCatalog)?.contents).toMatchObject(
            contents,
        );
        for (let offset = start; offset < end; offset++) {
            expect(createHoverForPosition(document, document.positionAt(offset), healthCatalog)).toMatchObject({
                contents,
                range: { start: document.positionAt(start), end: document.positionAt(end) },
            });
        }
        expect(createHoverForPosition(document, document.positionAt(end), healthCatalog)).toBeNull();
    });

    it.each(["{parse_double():if}", '{parse_double(":F2")}', "{unknown():F2}"])(
        "leaves unrelated or invalid suffix text in %s without a hover",
        (source) => {
            const document = createTextDocument("test://hover", source);
            const position = document.positionAt(source.indexOf(":") + 1);
            expect(createHoverForPosition(document, position, catalog)).toBeNull();
        },
    );

    it("omits null argument defaults from function hover and preserves real defaults", () => {
        const fn = testFunction("round", "Number", [
            { name: "value", type: "Number", defaultValue: "null" },
            { name: "decimals", type: "Integer", defaultValue: "0", required: false },
        ]);
        const document = createTextDocument("test://hover", "{round(2)}");
        const hover = createHoverForPosition(
            document,
            document.positionAt(2),
            createCatalogFromResponse(testCatalog([fn])),
        );

        expect(hover?.contents).toMatchObject({ value: expect.stringContaining("`decimals` (Integer, optional) = 0") });
        expect(hover?.contents).toMatchObject({ value: expect.not.stringContaining(" = null") });
    });

    it("returns active nested signature and parameter", () => {
        const source = "{if(true; accessory_durability(\"Ring_1\"); false)}";
        const document = createTextDocument("test://signature", source);
        const signature = createSignatureHelp(document, document.positionAt(source.indexOf("Ring_1") + 3), catalog);

        expect(signature?.signatures[signature.activeSignature].label).toContain("accessory_durability");
        expect(signature?.activeParameter).toBe(0);
    });
});
