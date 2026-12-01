import {
    formatSignature,
    FunctionArgumentMetadata,
    FunctionMetadata,
    FunctionsCatalog,
} from "@/lib/ide/browser-lsp/catalog";
import {
    canOmitArgument,
    isListArgument,
    isOmittableArgument,
    resolveArgumentSlot,
} from "@/lib/ide/browser-lsp/function-arguments";
import { FunctionCall, hasArgumentValue, parse } from "@/lib/ide/browser-lsp/parser";
import { BrowserTextDocument } from "@/lib/ide/browser-lsp/text-document";
import { maskSourceRanges, parseTemplateSource, variableReferencePattern, type VariableDeclaration } from "@/lib/ide/template-source";
import {
    createTypeInferenceContext,
    inferArgumentType,
    isTypeCompatible,
    type TypeInferenceContext,
} from "@/lib/ide/browser-lsp/type-system";
import { LspDiagnostic } from "@/lib/ide/types";
import {
    collectSemanticBareLiteralOffsets,
    validateFunctionSemantics,
} from "@/lib/ide/browser-lsp/semantic-validation";

const VALID_FORMATTING_CODES = new Set("0123456789abcdefklmnorABCDEFKLMNOR".split(""));
const VALID_ESCAPES = new Set(["\\", "n", "{", "}", "E", "B", "L", "M", "H", "&"]);

const DIAGNOSTIC_SEVERITY_ERROR = 1;
const DIAGNOSTIC_SEVERITY_WARNING = 2;

export function buildDiagnostics(document: BrowserTextDocument, catalog: FunctionsCatalog): LspDiagnostic[] {
    const diagnostics: LspDiagnostic[] = [];
    const documentText = document.getText();
    const { declarations, comments, rawStrings, literalProse } = parseTemplateSource(documentText);
    const uncommented = maskSourceRanges(documentText, comments);

    const declaredVariables = collectVariableDeclarations(declarations, documentText, document, diagnostics);
    reportUndefinedPlaceholders(uncommented, document, diagnostics, declaredVariables);
    reportFunctionIssues(maskSourceRanges(uncommented, literalProse), document, diagnostics, catalog);
    reportTemplateSyntaxIssues(maskSourceRanges(uncommented, rawStrings), document, diagnostics);

    return diagnostics;
}

function collectVariableDeclarations(
    declarations: VariableDeclaration[],
    documentText: string,
    document: BrowserTextDocument,
    diagnostics: LspDiagnostic[],
) {
    const names = new Set<string>();
    for (const { name, start, end } of declarations) {
        if (names.has(name)) {
            diagnostics.push(
                createDiagnostic(
                    document,
                    documentText,
                    start,
                    end - start,
                    DIAGNOSTIC_SEVERITY_WARNING,
                    `Duplicate variable '${name}'`,
                ),
            );
            continue;
        }

        names.add(name);
    }

    return names;
}

function reportUndefinedPlaceholders(
    documentText: string,
    document: BrowserTextDocument,
    diagnostics: LspDiagnostic[],
    declaredVariables: Set<string>,
) {
    for (const match of documentText.matchAll(variableReferencePattern)) {
        const variableName = match[1];
        const placeholderOffset = match.index;
        const placeholderLength = match[0].length;

        if (!declaredVariables.has(variableName)) {
            diagnostics.push(
                createDiagnostic(
                    document,
                    documentText,
                    placeholderOffset,
                    placeholderLength,
                    DIAGNOSTIC_SEVERITY_ERROR,
                    `Undefined variable '${variableName}'`,
                ),
            );
        }
    }
}

function reportFunctionIssues(
    documentText: string,
    document: BrowserTextDocument,
    diagnostics: LspDiagnostic[],
    catalog: FunctionsCatalog,
) {
    const parseResult = parse(documentText);
    const callLookup = new Map<number, FunctionCall>();
    const typeInferenceContext = createTypeInferenceContext();
    const semanticBareLiteralOffsets = collectSemanticBareLiteralOffsets(parseResult.calls, catalog);

    for (const functionCall of parseResult.calls) {
        callLookup.set(functionCall.startOffset, functionCall);
    }

    for (const parseError of parseResult.errors) {
        diagnostics.push(
            createDiagnostic(
                document,
                documentText,
                parseError.offset,
                parseError.length,
                DIAGNOSTIC_SEVERITY_ERROR,
                parseError.message,
            ),
        );
    }

    for (const functionCall of parseResult.calls) {
        const metadata = catalog.findByName(functionCall.name);

        if (functionCall.formatSuffix && !functionCall.formatSuffix.isValid) {
            diagnostics.push(
                createDiagnostic(
                    document,
                    documentText,
                    functionCall.formatSuffix.startOffset,
                    functionCall.formatSuffix.endOffset - functionCall.formatSuffix.startOffset,
                    DIAGNOSTIC_SEVERITY_ERROR,
                    functionCall.formatSuffix.error ?? "Invalid format suffix",
                ),
            );
        }

        if (!metadata) {
            if (semanticBareLiteralOffsets.has(functionCall.startOffset)) {
                continue;
            }

            diagnostics.push(
                createDiagnostic(
                    document,
                    documentText,
                    functionCall.startOffset,
                    functionCall.name.length,
                    DIAGNOSTIC_SEVERITY_ERROR,
                    `Unknown function '${functionCall.name}'`,
                ),
            );
            continue;
        }

        validateArguments(
            functionCall,
            metadata,
            document,
            documentText,
            diagnostics,
            callLookup,
            catalog,
            typeInferenceContext,
        );

        for (const issue of validateFunctionSemantics(functionCall, metadata, {
            callLookup,
            catalog,
            sourceText: documentText,
            typeInferenceContext,
        })) {
            diagnostics.push(
                createDiagnostic(
                    document,
                    documentText,
                    issue.offset,
                    issue.length,
                    DIAGNOSTIC_SEVERITY_ERROR,
                    issue.message,
                ),
            );
        }
    }
}

function validateArguments(
    functionCall: FunctionCall,
    metadata: FunctionMetadata,
    document: BrowserTextDocument,
    documentText: string,
    diagnostics: LspDiagnostic[],
    callLookup: Map<number, FunctionCall>,
    catalog: FunctionsCatalog,
    typeInferenceContext: TypeInferenceContext,
) {
    const expectedArguments = metadata.arguments;
    const providedArguments = functionCall.arguments;
    const expectedCount = expectedArguments.length;
    const firstOptionalIndex = expectedArguments.findIndex(
        (argument) => isOmittableArgument(argument) && !isListArgument(argument),
    );
    const hasProvidedOptionalArgument =
        firstOptionalIndex >= 0 &&
        providedArguments.some((argument, index) => index >= firstOptionalIndex && hasArgumentValue(argument));

    for (let index = 0; index < expectedCount; index++) {
        const expectedArgument = expectedArguments[index];
        const providedArgument = providedArguments[index];

        if (!hasArgumentValue(providedArgument)) {
            if (
                !canOmitArgument(expectedArgument) ||
                (isOmittableArgument(expectedArgument) &&
                    !isListArgument(expectedArgument) &&
                    hasProvidedOptionalArgument)
            ) {
                diagnostics.push(
                    createDiagnostic(
                        document,
                        documentText,
                        functionCall.startOffset,
                        functionCall.endOffset - functionCall.startOffset,
                        DIAGNOSTIC_SEVERITY_ERROR,
                        createMissingArgumentMessage(functionCall.name, metadata, expectedArgument, index),
                    ),
                );
            }
            continue;
        }

        if (isListArgument(expectedArgument)) {
            continue;
        }

        const inferredType = inferArgumentType(providedArgument, callLookup, catalog, typeInferenceContext);

        if (!inferredType) {
            continue;
        }

        if (!isTypeCompatible(expectedArgument.type, inferredType)) {
            const startOffset =
                providedArgument.startOffset >= 0 ? providedArgument.startOffset : functionCall.startOffset;
            const endOffset =
                providedArgument.endOffset >= 0
                    ? providedArgument.endOffset
                    : functionCall.startOffset + functionCall.name.length;

            diagnostics.push(
                createDiagnostic(
                    document,
                    documentText,
                    startOffset,
                    endOffset - startOffset,
                    DIAGNOSTIC_SEVERITY_ERROR,
                    `'${functionCall.name}' argument ${index + 1} '${expectedArgument.name}' expects ${expectedArgument.type}; received ${inferredType}.`,
                ),
            );
        }
    }

    for (let index = expectedCount; index < providedArguments.length; index++) {
        const extraArgument = providedArguments[index];
        const expectedArgumentSlot = resolveArgumentSlot(expectedArguments, index);

        if (expectedArgumentSlot) {
            continue;
        }

        if (!hasArgumentValue(extraArgument)) {
            continue;
        }

        const startOffset = extraArgument.startOffset >= 0 ? extraArgument.startOffset : functionCall.startOffset;
        const endOffset = extraArgument.endOffset >= 0 ? extraArgument.endOffset : functionCall.endOffset;

        diagnostics.push(
            createDiagnostic(
                document,
                documentText,
                startOffset,
                endOffset - startOffset,
                DIAGNOSTIC_SEVERITY_ERROR,
                `'${functionCall.name}' expects ${expectedCount} argument${expectedCount === 1 ? "" : "s"}; argument ${index + 1} is extra.`,
            ),
        );
    }
}

function createMissingArgumentMessage(
    functionName: string,
    metadata: FunctionMetadata,
    expectedArgument: FunctionArgumentMetadata,
    index: number,
) {
    const requirement = expectedArgument.required ? "required" : "optional";

    return `'${functionName}' is missing ${requirement} argument ${index + 1} '${expectedArgument.name}'. Expected ${formatSignature(metadata, true, true)}.`;
}

function reportTemplateSyntaxIssues(documentText: string, document: BrowserTextDocument, diagnostics: LspDiagnostic[]) {
    for (let index = 0; index < documentText.length; index++) {
        const character = documentText[index];

        if (character === "\\") {
            const nextCharacter = documentText[index + 1];

            if (!nextCharacter) {
                diagnostics.push(
                    createDiagnostic(
                        document,
                        documentText,
                        index,
                        1,
                        DIAGNOSTIC_SEVERITY_WARNING,
                        "Trailing escape character",
                    ),
                );
                continue;
            }

            if (!VALID_ESCAPES.has(nextCharacter)) {
                diagnostics.push(
                    createDiagnostic(
                        document,
                        documentText,
                        index,
                        2,
                        DIAGNOSTIC_SEVERITY_WARNING,
                        `Unknown escape sequence '\\${nextCharacter}'`,
                    ),
                );
            }

            index++;
            continue;
        }

        if (character !== "&") {
            continue;
        }

        const nextCharacter = documentText[index + 1];

        if (!nextCharacter) {
            diagnostics.push(
                createDiagnostic(
                    document,
                    documentText,
                    index,
                    1,
                    DIAGNOSTIC_SEVERITY_WARNING,
                    "Dangling formatting marker '&'",
                ),
            );
            continue;
        }

        if (nextCharacter === "#") {
            const hexValue = documentText.slice(index + 2, index + 10);

            if (!/^[0-9A-Fa-f]{8}$/.test(hexValue)) {
                diagnostics.push(
                    createDiagnostic(
                        document,
                        documentText,
                        index,
                        Math.min(10, documentText.length - index),
                        DIAGNOSTIC_SEVERITY_ERROR,
                        "Hex color codes must use &#AARRGGBB",
                    ),
                );
                continue;
            }

            index += 9;
            continue;
        }

        if (!VALID_FORMATTING_CODES.has(nextCharacter)) {
            diagnostics.push(
                createDiagnostic(
                    document,
                    documentText,
                    index,
                    2,
                    DIAGNOSTIC_SEVERITY_WARNING,
                    `Unknown formatting code '&${nextCharacter}'`,
                ),
            );
            continue;
        }

        index++;
    }
}

function createDiagnostic(
    document: BrowserTextDocument,
    documentText: string,
    offset: number,
    length: number,
    severity: number,
    message: string,
): LspDiagnostic {
    const start = document.positionAt(offset);
    const safeLength = Math.max(length, 1);
    const end = document.positionAt(Math.min(offset + safeLength, documentText.length));

    return {
        range: { start, end },
        message,
        severity,
        source: "wynntils",
    };
}
