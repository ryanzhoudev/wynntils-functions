import { describe, expect, it } from "vitest";
import { createCatalogFromResponse } from "@/lib/ide/browser-lsp/catalog";
import { buildDiagnostics } from "@/lib/ide/browser-lsp/diagnostics";
import { createTextDocument } from "@/lib/ide/browser-lsp/text-document";
import { compileSupersetToWynntils } from "@/lib/ide/upstream-compile";
import { createRepresentativeCatalog } from "@/tests/fixtures/catalog";

const catalog = createCatalogFromResponse(createRepresentativeCatalog());

function diagnostics(source: string) {
    return buildDiagnostics(createTextDocument("test://variables", source), catalog);
}

describe("compiler and editor variable syntax", () => {
    it("accepts multiple declarations on a line and spans nested argument separators", () => {
        const first = "let a = 1; let b = @{a}; ";
        const duplicate = 'let a = if(true; "x;y"; @{b});';
        const source = first + duplicate + " @{b}";
        const [diagnostic] = diagnostics(source);
        expect(diagnostic).toMatchObject({
            message: "Duplicate variable 'a'",
            range: {
                start: { line: 0, character: first.length },
                end: { line: 0, character: first.length + duplicate.length },
            },
        });
        expect(diagnostics(source).some((item) => item.message.includes("Undefined variable"))).toBe(false);
        const compiled = compileSupersetToWynntils(source);
        expect(compiled.code).toBe("1");
        expect(compiled.errors).toHaveLength(1);
    });

    it("removes comments from declarations and output while preserving quoted comment markers", () => {
        const source = [
            'let v = "https://example"; // @{none} &z \\q',
            'let c = if(true; // ;") @{none} &z \\q',
            '  @{v}; r"// \\\\");',
            '"quoted let hidden = 1; @{v}"',
            '@{c}// @{none} &z \\q',
        ].join("\r\n");
        expect(diagnostics(source)).toEqual([]);
        expect(compileSupersetToWynntils(source)).toEqual({
            code: '"quoted let hidden = 1; "https://example""if(true;   "https://example"; "// \\\\")',
            errors: [],
        });
    });

    it("keeps source offsets for undefined references after comments, declarations and raw prefixes", () => {
        const source = [
            '// ignored @{comment}',
            'let a = r"value"; let b = @{unknown};',
            '@{a} r"raw" @{missing}',
        ].join("\r\n");
        const doc = createTextDocument("test://errors", source);
        const expected = ["unknown", "missing"].map((name) => {
            const off = source.indexOf("@{" + name + "}");
            return { off, position: doc.positionAt(off), msg: "Undefined variable '" + name + "'" };
        });
        expect(compileSupersetToWynntils(source).errors).toEqual(expected);
        expect(diagnostics(source).map(({ message, range }) => [message, range.start])).toEqual(
            expected.map(({ msg, position }) => [msg, position]),
        );
    });

    it("resolves repeated and forward references independently", () => {
        const source = 'let a = @{b} @{b}; let b = @{c}; let c = "x"; @{a}';
        expect(compileSupersetToWynntils(source)).toEqual({ code: '"x" "x"', errors: [] });
    });

    it("keeps template expressions and declarations after measurement marks", () => {
        const source = 'Size: 12" {concat(r"hello"; "world")}\nlet n = 2;\n@{n}';
        expect(compileSupersetToWynntils(source)).toEqual({
            code: 'Size: 12" {concat("hello"; "world")}2',
            errors: [],
        });
        expect(diagnostics('Size: 12"\nlet n = 2;\n@{n}')).toEqual([]);
    });

    it("preserves prose URLs and diagnoses expressions after literal punctuation", () => {
        const prose = 'Size: 12" Visit https://wynntils.com/maps//today: ';
        const source = prose + '{from_hex("abc")} {unknown}// @{ignored}';
        expect(compileSupersetToWynntils(source)).toEqual({
            code: prose + '{from_hex("abc")} {unknown}',
            errors: [],
        });
        expect(diagnostics(source)).toEqual([
            expect.objectContaining({
                message: "Unknown function 'unknown'",
                range: expect.objectContaining({ start: { line: 0, character: source.indexOf("unknown") } }),
            }),
        ]);
    });

    it("keeps quoted prose literal while processing its embedded expressions", () => {
        const source = '"let n = 3; // literal {from_hex(r"abc")}" // @{ignored}';
        expect(compileSupersetToWynntils(source)).toEqual({
            code: '"let n = 3; // literal {from_hex("abc")}"',
            errors: [],
        });
        expect(diagnostics(source)).toEqual([]);
    });

    it("keeps ordinary string arguments in bare calls", () => {
        const source = 'from_hex (r"abc") from_hex("{literal} // text")';
        expect(diagnostics(source)).toEqual([]);
        expect(compileSupersetToWynntils(source).code).toBe('from_hex ("abc") from_hex("{literal} // text")');
    });

    it("locates errors after lone carriage returns and CRLF", () => {
        const source = '// comment\rSize: 12"\r\n@{missing}';
        const position = { line: 2, character: 0 };
        expect(compileSupersetToWynntils(source).errors[0]).toMatchObject({ position });
        expect(diagnostics(source)[0].range.start).toEqual(position);
    });
});
