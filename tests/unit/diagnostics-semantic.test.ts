import { describe, expect, it } from "vitest";
import { createCatalogFromResponse } from "@/lib/ide/browser-lsp/catalog";
import { buildDiagnostics } from "@/lib/ide/browser-lsp/diagnostics";
import { createSemanticCompletionItems } from "@/lib/ide/browser-lsp/semantic-validation";
import { getSemanticValidationDescriptors, hasSemanticArgumentValidation } from "@/lib/semantic-validation-metadata";
import { createTextDocument } from "@/lib/ide/browser-lsp/text-document";
import { testCatalog, testFunction, createRepresentativeCatalog } from "@/tests/fixtures/catalog";

function diagnostics(source: string, catalogResponse = createRepresentativeCatalog()) {
    return buildDiagnostics(
        createTextDocument("test://diagnostics", source),
        createCatalogFromResponse(catalogResponse),
    );
}

function catalogForDescriptor(functionName: string, argumentIndex: number, description: string, argumentCount: number) {
    const args = Array.from({ length: argumentCount }, (_, index) => ({
        name: `arg${index + 1}`,
        type: "String",
        description: index === argumentIndex ? description : "test argument",
    }));

    return testCatalog([testFunction(functionName, "String", args)]);
}

describe("generic diagnostics", () => {
    it("reports unknown, missing, extra, and incompatible arguments", () => {
        const messages = diagnostics('{unknown}\n{from_hex}\n{from_hex(1; "extra")}').map((item) => item.message);

        expect(messages).toContain("Unknown function 'unknown'");
        expect(messages.some((message) => message.includes("missing required argument"))).toBe(true);
        expect(messages.some((message) => message.includes("expects String; received Integer"))).toBe(true);
        expect(messages.some((message) => message.includes("argument 2 is extra"))).toBe(true);
    });

    it("reports duplicate variables, undefined placeholders, and template syntax", () => {
        const source = 'let x = "a";\nlet x = "b";\n@{missing} &z \\q &#1234';
        const messages = diagnostics(source).map((item) => item.message);

        expect(messages).toContain("Duplicate variable 'x'");
        expect(messages).toContain("Undefined variable 'missing'");
        expect(messages).toContain("Unknown formatting code '&z'");
        expect(messages).toContain("Unknown escape sequence '\\q'");
        expect(messages).toContain("Hex color codes must use &#AARRGGBB");
    });

    describe("optional argument groups", () => {
        const catalog = testCatalog([
            testFunction("label", "String", [
                { name: "text", type: "String" },
                { name: "width", type: "Integer", required: false },
                { name: "height", type: "Integer", required: false },
                { name: "extras", type: "List" },
            ]),
        ]);

        it.each(['{label("x")}', '{label("x"; 2; 3)}'])("accepts the full group or none in %s", (source) => {
            expect(diagnostics(source, catalog)).toEqual([]);
        });

        it.each([
            ['{label("x"; 2)}', "argument 3 'height'"],
            ['{label("x"; ; 3)}', "argument 2 'width'"],
        ])("reports the missing optional argument in %s", (source, missing) => {
            expect(diagnostics(source, catalog)).toEqual([
                expect.objectContaining({ message: expect.stringContaining(`missing optional ${missing}`) }),
            ]);
        });
    });
});

describe("semantic registry", () => {
    const descriptors = getSemanticValidationDescriptors();
    const literalDescriptors = descriptors.filter((descriptor) => descriptor.kind === "allowedLiterals");
    const listDescriptors = descriptors.filter((descriptor) => descriptor.kind === "listElements");
    const allowedNumberDescriptors = descriptors.filter((descriptor) => descriptor.kind === "allowedNumbers");
    const numberRangeDescriptors = descriptors.filter((descriptor) => descriptor.kind === "numberRange");

    function validArgumentsFor(descriptor: (typeof literalDescriptors)[number], targetValue: string) {
        const siblingDescriptors = literalDescriptors.filter(
            (candidate) => candidate.functionName === descriptor.functionName,
        );
        const argumentCount = Math.max(...siblingDescriptors.map((candidate) => candidate.argumentIndex)) + 1;

        return Array.from({ length: argumentCount }, (_, argumentIndex) => {
            if (argumentIndex === descriptor.argumentIndex) {
                return JSON.stringify(targetValue);
            }

            const sibling = siblingDescriptors.find((candidate) => candidate.argumentIndex === argumentIndex);
            return JSON.stringify(sibling?.values[0] ?? "x");
        });
    }

    function numericArguments(argumentIndex: number, targetValue: number | string) {
        return Array.from({ length: argumentIndex + 1 }, (_, index) =>
            index === argumentIndex ? String(targetValue) : "0",
        );
    }

    function catalogForNumericDescriptor(functionName: string, argumentIndex: number, description: string) {
        const args = Array.from({ length: argumentIndex + 1 }, (_, index) => ({
            name: `arg${index + 1}`,
            type: "Number",
            description: index === argumentIndex ? description : "test argument",
        }));

        return testCatalog([testFunction(functionName, "Object", args)]);
    }

    it("describes every registered constraint for generated tests and docs badges", () => {
        expect(new Set(descriptors.map((descriptor) => descriptor.functionName)).size).toBe(49);
        expect(literalDescriptors).toHaveLength(34);
        expect(listDescriptors).toHaveLength(8);
        expect(allowedNumberDescriptors).toHaveLength(3);
        expect(numberRangeDescriptors).toHaveLength(11);
        expect(descriptors).toContainEqual({
            functionName: "switch_case",
            kind: "variadicPairs",
            argumentIndex: 2,
            minimumPairs: 1,
            listName: "cases",
            keyMatchesArgument: 0,
        });
    });

    it.each(literalDescriptors)("accepts all $functionName argument $argumentIndex literals", (descriptor) => {
        const validArguments = validArgumentsFor(descriptor, descriptor.values[0]);
        const response = catalogForDescriptor(
            descriptor.functionName,
            descriptor.argumentIndex,
            descriptor.values.join(", "),
            validArguments.length,
        );

        for (const value of descriptor.values) {
            const source = `{${descriptor.functionName}(${validArgumentsFor(descriptor, value).join("; ")})}`;
            expect(diagnostics(source, response), `${descriptor.functionName}: ${value}`).toEqual([]);
        }
    });

    it.each(literalDescriptors)("rejects invalid $functionName argument $argumentIndex literals", (descriptor) => {
        const args = validArgumentsFor(descriptor, "__INVALID__");
        const response = catalogForDescriptor(
            descriptor.functionName,
            descriptor.argumentIndex,
            descriptor.values.join(", "),
            args.length,
        );
        const result = diagnostics(`{${descriptor.functionName}(${args.join("; ")})}`, response);

        expect(result).toHaveLength(1);
        expect(result[0].message).toContain("must be one of");
        expect(hasSemanticArgumentValidation(descriptor.functionName, descriptor.argumentIndex)).toBe(true);
    });

    it.each(literalDescriptors)("offers ranked completions for $functionName argument $argumentIndex", (descriptor) => {
        const response = catalogForDescriptor(
            descriptor.functionName,
            descriptor.argumentIndex,
            descriptor.values.join(", "),
            descriptor.argumentIndex + 1,
        );
        const metadata = createCatalogFromResponse(response).findByName(descriptor.functionName)!;
        const items = createSemanticCompletionItems(metadata, descriptor.argumentIndex);

        expect(items.map((item) => item.label)).toEqual(descriptor.values);
        expect(items.every((item) => item.sortText?.startsWith("00_"))).toBe(true);
    });

    it.each(listDescriptors)("validates every $elementType element passed to $functionName", (descriptor) => {
        const validValues: Record<string, string> = {
            Boolean: "true",
            Number: "1",
            String: '"value"',
            StyledText: 'styled_text("value")',
        };
        const invalidValues: Record<string, string> = {
            Boolean: "1",
            Number: '"value"',
            String: "true",
            StyledText: '"value"',
        };
        const response = testCatalog([
            testFunction(descriptor.functionName, "Object", [
                { name: "values", type: "List", description: `${descriptor.elementType} values` },
            ]),
            testFunction("styled_text", "StyledText", [{ name: "value", type: "String" }]),
            testFunction("dynamic_value", "Any"),
        ]);
        const valid = validValues[descriptor.elementType];
        const invalid = invalidValues[descriptor.elementType];

        expect(diagnostics(`{${descriptor.functionName}(${valid}; ${valid})}`, response)).toEqual([]);
        expect(diagnostics(`{${descriptor.functionName}([${valid}, ${valid}])}`, response)).toEqual([]);
        expect(diagnostics(`{${descriptor.functionName}(dynamic_value)}`, response)).toEqual([]);

        const variadicResult = diagnostics(`{${descriptor.functionName}(${valid}; ${invalid})}`, response);
        const listResult = diagnostics(`{${descriptor.functionName}([${valid}, ${invalid}])}`, response);

        expect(variadicResult).toHaveLength(1);
        expect(variadicResult[0].message).toContain(`expects ${descriptor.elementType} elements`);
        expect(listResult).toHaveLength(1);
        expect(listResult[0].message).toContain(`expects ${descriptor.elementType} elements`);
        expect(hasSemanticArgumentValidation(descriptor.functionName, descriptor.argumentIndex)).toBe(true);
    });

    it.each(allowedNumberDescriptors)(
        "validates and completes numeric choices for $functionName argument $argumentIndex",
        (descriptor) => {
            const response = catalogForNumericDescriptor(
                descriptor.functionName,
                descriptor.argumentIndex,
                descriptor.values.join(", "),
            );

            for (const value of descriptor.values) {
                const source = `{${descriptor.functionName}(${numericArguments(descriptor.argumentIndex, value).join("; ")})}`;
                expect(diagnostics(source, response), `${descriptor.functionName}: ${value}`).toEqual([]);
            }

            const invalid = Math.max(...descriptor.values) + 1;
            const invalidSource = `{${descriptor.functionName}(${numericArguments(descriptor.argumentIndex, invalid).join("; ")})}`;
            const result = diagnostics(invalidSource, response);
            const metadata = createCatalogFromResponse(response).findByName(descriptor.functionName)!;
            const items = createSemanticCompletionItems(metadata, descriptor.argumentIndex);

            expect(result).toHaveLength(1);
            expect(result[0].message).toContain("must be one of");
            expect(items.map((item) => item.label)).toEqual(descriptor.values.map(String));
            expect(hasSemanticArgumentValidation(descriptor.functionName, descriptor.argumentIndex)).toBe(true);
        },
    );

    it.each(numberRangeDescriptors)(
        "validates the documented range for $functionName argument $argumentIndex",
        (descriptor) => {
            const description = [descriptor.minimum, descriptor.maximum]
                .filter((value) => value !== undefined)
                .join(", ");
            const response = catalogForNumericDescriptor(
                descriptor.functionName,
                descriptor.argumentIndex,
                description,
            );
            const validValues = [
                ...new Set([descriptor.minimum, descriptor.maximum].filter((value) => value !== undefined)),
            ];
            const invalidValues = [
                descriptor.minimum === undefined ? undefined : descriptor.minimum - 1,
                descriptor.maximum === undefined ? undefined : descriptor.maximum + 1,
            ].filter((value) => value !== undefined);

            for (const value of validValues) {
                const source = `{${descriptor.functionName}(${numericArguments(descriptor.argumentIndex, value).join("; ")})}`;
                expect(diagnostics(source, response), `${descriptor.functionName}: ${value}`).toEqual([]);
            }

            for (const value of invalidValues) {
                const source = `{${descriptor.functionName}(${numericArguments(descriptor.argumentIndex, value).join("; ")})}`;
                const result = diagnostics(source, response);

                expect(result).toHaveLength(1);
                expect(result[0].message).toMatch(/must be (?:between|at least|at most)/);
            }

            const dynamicArguments = numericArguments(descriptor.argumentIndex, "@{dynamic}");
            expect(
                diagnostics(`{${descriptor.functionName}(${dynamicArguments.join("; ")})}\nlet dynamic = 0;`, response),
            ).toEqual([]);
            expect(hasSemanticArgumentValidation(descriptor.functionName, descriptor.argumentIndex)).toBe(true);
        },
    );

    it("validates switch pairs, aliases, empty slots, type mismatches, and unknown values", () => {
        expect(diagnostics('{switch(1; "default"; [1, "one", 2, "two"])}')).toEqual([]);
        expect(diagnostics('{switch_case(1; "default"; 1; "one"; 2; "two")}')).toEqual([]);
        expect(diagnostics('{switch_case(@{dynamic}; "default"; [true, "yes"])}\nlet dynamic = true;')).toEqual([]);

        expect(diagnostics('{switch_case(1; "default")}')[0].message).toContain("requires at least");
        expect(diagnostics('{switch_case(1; "default"; [1, "one", 2])}')[0].message).toContain("paired result");
        expect(diagnostics('{switch_case(1; "default"; [1, , 2, "two"])}')[0].message).toContain("missing its result");
        expect(diagnostics('{switch_case(1; "default"; ["1", "one"])}')[0].message).toContain("expects Integer");
    });
});
