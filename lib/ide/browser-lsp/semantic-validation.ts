import type { FunctionMetadata, FunctionsCatalog } from "@/lib/ide/browser-lsp/catalog";
import { hasArgumentValue, type FunctionCall, type ParsedArgument } from "@/lib/ide/browser-lsp/parser";
import { TokenKind } from "@/lib/ide/browser-lsp/lexer";
import { isTypeCompatible, type TypeInferenceContext, inferArgumentType } from "@/lib/ide/browser-lsp/type-system";
import type { LspCompletionItem } from "@/lib/ide/types";
import { semanticConstraintsByFunction, type SemanticConstraintDescriptor } from "@/lib/semantic-validation-metadata";
import { normalizeFunctionLookupName } from "@/lib/function-names";

export type SemanticIssue = {
    offset: number;
    length: number;
    message: string;
};

export type SemanticValidationContext = {
    functionCall: FunctionCall;
    metadata: FunctionMetadata;
    sourceText: string;
    inferType(argument: ParsedArgument | undefined): string | undefined;
    isStaticallyKnownLiteral(argument: ParsedArgument | undefined): argument is ParsedArgument;
};

export type SemanticCompletionContext = {
    activeParameter: number;
    metadata: FunctionMetadata;
};

export type SemanticConstraint = {
    validate?(context: SemanticValidationContext): SemanticIssue[];
    complete?(context: SemanticCompletionContext): LspCompletionItem[];
    ownsBareIdentifier?(argumentIndex: number): boolean;
};

export type SemanticValidationRuntime = {
    callLookup: Map<number, FunctionCall>;
    catalog: FunctionsCatalog;
    sourceText: string;
    typeInferenceContext: TypeInferenceContext;
};

export type VariadicPairOptions = {
    startIndex: number;
    minimumPairs: number;
    keyConstraint?: PairKeyConstraint;
    listName: string;
};

export type PairKeyConstraint = {
    validate(keyArgument: ParsedArgument, context: SemanticValidationContext, pairIndex: number): SemanticIssue[];
};

const COMPLETION_ITEM_KIND_ENUM_MEMBER = 20;

const constraintsByFunction = new Map(
    Array.from(semanticConstraintsByFunction, ([name, descriptors]) => [name, descriptors.map(createConstraint)]),
);

function createConstraint(descriptor: SemanticConstraintDescriptor): SemanticConstraint {
    const { argumentIndex } = descriptor;
    switch (descriptor.kind) {
        case "allowedLiterals":
            return allowedLiterals(argumentIndex, descriptor.values);
        case "allowedNumbers":
            return allowedNumbers(argumentIndex, descriptor.values);
        case "listElements":
            return listElements(argumentIndex, descriptor.elementType);
        case "numberRange":
            return numberRange(argumentIndex, descriptor.minimum, descriptor.maximum);
        case "variadicPairs":
            return variadicPairs({
                startIndex: argumentIndex,
                minimumPairs: descriptor.minimumPairs,
                listName: descriptor.listName,
                keyConstraint: sameTypeAsArgument(descriptor.keyMatchesArgument),
            });
    }
}

export function validateFunctionSemantics(
    functionCall: FunctionCall,
    metadata: FunctionMetadata,
    runtime: SemanticValidationRuntime,
): SemanticIssue[] {
    const constraints = constraintsByFunction.get(normalizeFunctionLookupName(metadata.canonicalName));

    if (!constraints) {
        return [];
    }

    const context = createValidationContext(functionCall, metadata, runtime);
    return constraints.flatMap((constraint) => constraint.validate?.(context) ?? []);
}

export function collectSemanticBareLiteralOffsets(
    functionCalls: FunctionCall[],
    catalog: FunctionsCatalog,
): Set<number> {
    const offsets = new Set<number>();

    for (const functionCall of functionCalls) {
        const metadata = catalog.findByName(functionCall.name);

        if (!metadata) {
            continue;
        }

        const constraints = constraintsByFunction.get(normalizeFunctionLookupName(metadata.canonicalName));

        if (!constraints) {
            continue;
        }

        for (let argumentIndex = 0; argumentIndex < functionCall.arguments.length; argumentIndex++) {
            const argument = functionCall.arguments[argumentIndex];

            if (
                argument.tokens.length === 1 &&
                argument.tokens[0].kind === TokenKind.Identifier &&
                constraints.some((constraint) => constraint.ownsBareIdentifier?.(argumentIndex))
            ) {
                offsets.add(argument.tokens[0].offset);
            }
        }
    }

    return offsets;
}

export function createSemanticCompletionItems(
    metadata: FunctionMetadata | undefined,
    activeParameter: number,
): LspCompletionItem[] {
    if (!metadata) {
        return [];
    }

    const constraints = constraintsByFunction.get(normalizeFunctionLookupName(metadata.canonicalName));

    if (!constraints) {
        return [];
    }

    const context = { activeParameter, metadata };
    return constraints.flatMap((constraint) => constraint.complete?.(context) ?? []);
}

function allowedLiterals(argumentIndex: number, values: readonly string[]): SemanticConstraint {
    const allowedValues = new Set(values);
    const expectedValues = values.map((value) => `'${value}'`).join(", ");

    return {
        ownsBareIdentifier(activeArgumentIndex) {
            return activeArgumentIndex === argumentIndex;
        },
        validate(context) {
            const argument = context.functionCall.arguments[argumentIndex];

            if (!context.isStaticallyKnownLiteral(argument)) {
                return [];
            }

            const token = argument.tokens[0];
            const value = "value" in token ? token.value : "";

            if (allowedValues.has(value)) {
                return [];
            }

            return [
                issueForArgument(
                    argument,
                    `'${context.metadata.canonicalName}' argument ${argumentIndex + 1} must be one of ${expectedValues}.`,
                ),
            ];
        },
        complete(context) {
            if (context.activeParameter !== argumentIndex) {
                return [];
            }

            return values.map((value, index) => ({
                label: value,
                kind: COMPLETION_ITEM_KIND_ENUM_MEMBER,
                detail: `${context.metadata.canonicalName} allowed value`,
                insertText: value,
                sortText: `00_${String(index).padStart(3, "0")}_${value}`,
            }));
        },
    };
}

function allowedNumbers(argumentIndex: number, values: readonly number[]): SemanticConstraint {
    const allowedValues = new Set(values);
    const expectedValues = values.join(", ");

    return {
        validate(context) {
            const argument = context.functionCall.arguments[argumentIndex];

            if (!argument) {
                return [];
            }

            const value = staticNumberValue(argument);

            if (value === undefined || allowedValues.has(value)) {
                return [];
            }

            return [
                issueForArgument(
                    argument,
                    `'${context.metadata.canonicalName}' argument ${argumentIndex + 1} must be one of ${expectedValues}.`,
                ),
            ];
        },
        complete(context) {
            if (context.activeParameter !== argumentIndex) {
                return [];
            }

            return values.map((value, index) => ({
                label: String(value),
                kind: COMPLETION_ITEM_KIND_ENUM_MEMBER,
                detail: `${context.metadata.canonicalName} allowed value`,
                insertText: String(value),
                sortText: `00_${String(index).padStart(3, "0")}_${value}`,
            }));
        },
    };
}

function numberRange(argumentIndex: number, minimum?: number, maximum?: number): SemanticConstraint {
    return {
        validate(context) {
            const argument = context.functionCall.arguments[argumentIndex];

            if (!argument) {
                return [];
            }

            const value = staticNumberValue(argument);

            if (
                value === undefined ||
                ((minimum === undefined || value >= minimum) && (maximum === undefined || value <= maximum))
            ) {
                return [];
            }

            return [
                issueForArgument(
                    argument,
                    `'${context.metadata.canonicalName}' argument ${argumentIndex + 1} must be ${formatNumberRange(minimum, maximum)}.`,
                ),
            ];
        },
    };
}

function variadicPairs(options: VariadicPairOptions): SemanticConstraint {
    return {
        validate(context) {
            const listArgument = context.functionCall.arguments[options.startIndex];
            const elements = listArgument
                ? (parseListElements(listArgument, context.sourceText) ??
                  context.functionCall.arguments.slice(options.startIndex))
                : [];
            const minimumElements = options.minimumPairs * 2;
            const issues: SemanticIssue[] = [];

            if (elements.length === 0 || elements.every((argument) => !hasArgumentValue(argument))) {
                return [
                    issueForCall(
                        context.functionCall,
                        `'${context.metadata.canonicalName}' requires at least ${options.minimumPairs} complete ${formatPairCount(options.minimumPairs)} in '${options.listName}'.`,
                    ),
                ];
            }

            if (elements.length < minimumElements) {
                const unmatchedArgument = elements.at(-1);

                return [
                    unmatchedArgument && hasArgumentValue(unmatchedArgument)
                        ? issueForArgument(
                              unmatchedArgument,
                              `'${context.metadata.canonicalName}' ${options.listName} value must be followed by its paired result.`,
                          )
                        : issueForCall(
                              context.functionCall,
                              `'${context.metadata.canonicalName}' requires at least ${options.minimumPairs} complete ${formatPairCount(options.minimumPairs)} in '${options.listName}'.`,
                          ),
                ];
            }

            if (elements.length % 2 !== 0) {
                const unmatchedArgument = elements[elements.length - 1];
                issues.push(
                    hasArgumentValue(unmatchedArgument)
                        ? issueForArgument(
                              unmatchedArgument,
                              `'${context.metadata.canonicalName}' ${options.listName} value must be followed by its paired result.`,
                          )
                        : issueForCall(
                              context.functionCall,
                              `'${context.metadata.canonicalName}' '${options.listName}' must contain complete value/result pairs.`,
                          ),
                );
            }

            for (let elementIndex = 0; elementIndex < elements.length; elementIndex++) {
                const argument = elements[elementIndex];
                const role = elementIndex % 2 === 0 ? "test value" : "result";

                if (!hasArgumentValue(argument)) {
                    issues.push(
                        issueForCall(
                            context.functionCall,
                            `'${context.metadata.canonicalName}' ${options.listName} pair ${Math.floor(elementIndex / 2) + 1} is missing its ${role}.`,
                        ),
                    );
                    continue;
                }

                if (elementIndex % 2 === 0 && options.keyConstraint) {
                    issues.push(...options.keyConstraint.validate(argument, context, Math.floor(elementIndex / 2)));
                }
            }

            return issues;
        },
    };
}

function listElements(argumentIndex: number, elementType: string): SemanticConstraint {
    return {
        validate(context) {
            const listArgument = context.functionCall.arguments[argumentIndex];

            if (!listArgument) {
                return [];
            }

            const elements =
                parseListElements(listArgument, context.sourceText) ??
                context.functionCall.arguments.slice(argumentIndex);
            const argumentName = context.metadata.arguments[argumentIndex]?.name ?? "values";

            return elements.flatMap((element, elementIndex) => {
                if (!hasArgumentValue(element)) {
                    return [];
                }

                const actualType = context.inferType(element);

                if (!actualType || isTypeCompatible(elementType, actualType)) {
                    return [];
                }

                return [
                    issueForArgument(
                        element,
                        `'${context.metadata.canonicalName}' list argument ${argumentIndex + 1} '${argumentName}' expects ${elementType} elements; element ${elementIndex + 1} received ${actualType}.`,
                    ),
                ];
            });
        },
    };
}

function sameTypeAsArgument(referenceArgumentIndex: number): PairKeyConstraint {
    return {
        validate(keyArgument, context, pairIndex) {
            const referenceArgument = context.functionCall.arguments[referenceArgumentIndex];
            const referenceType = context.inferType(referenceArgument);
            const keyType = context.inferType(keyArgument);

            if (!referenceType || !keyType || isTypeCompatible(referenceType, keyType)) {
                return [];
            }

            return [
                issueForArgument(
                    keyArgument,
                    `'${context.metadata.canonicalName}' case ${pairIndex + 1} expects ${referenceType} to match argument ${referenceArgumentIndex + 1}; received ${keyType}.`,
                ),
            ];
        },
    };
}

function createValidationContext(
    functionCall: FunctionCall,
    metadata: FunctionMetadata,
    runtime: SemanticValidationRuntime,
): SemanticValidationContext {
    return {
        functionCall,
        metadata,
        sourceText: runtime.sourceText,
        inferType(argument) {
            if (!argument || !hasArgumentValue(argument)) {
                return undefined;
            }

            return inferArgumentType(argument, runtime.callLookup, runtime.catalog, runtime.typeInferenceContext);
        },
        isStaticallyKnownLiteral(argument): argument is ParsedArgument {
            if (!argument || argument.tokens.length !== 1) {
                return false;
            }

            const token = argument.tokens[0];

            if (token.kind !== TokenKind.Identifier && token.kind !== TokenKind.StringLiteral) {
                return false;
            }

            if (token.kind !== TokenKind.Identifier) {
                return true;
            }

            const possibleCall = runtime.callLookup.get(token.offset);

            return !possibleCall || !runtime.catalog.findByName(possibleCall.name);
        },
    };
}

function staticNumberValue(argument: ParsedArgument | undefined): number | undefined {
    if (!argument || argument.tokens.length !== 1 || argument.tokens[0].kind !== TokenKind.Number) {
        return undefined;
    }

    const value = Number(argument.tokens[0].value);

    return Number.isFinite(value) ? value : undefined;
}

function parseListElements(argument: ParsedArgument, sourceText: string): ParsedArgument[] | null {
    if (
        argument.tokens[0]?.kind !== TokenKind.LeftBracket ||
        argument.tokens[argument.tokens.length - 1]?.kind !== TokenKind.RightBracket
    ) {
        return null;
    }

    const elementTokenGroups: ParsedArgument["tokens"][] = [];
    let currentTokens: ParsedArgument["tokens"] = [];
    let bracketDepth = 0;
    let parenthesisDepth = 0;

    for (const token of argument.tokens.slice(1, -1)) {
        if (token.kind === TokenKind.Comma && bracketDepth === 0 && parenthesisDepth === 0) {
            elementTokenGroups.push(currentTokens);
            currentTokens = [];
            continue;
        }

        currentTokens.push(token);

        if (token.kind === TokenKind.LeftBracket) {
            bracketDepth++;
        } else if (token.kind === TokenKind.RightBracket) {
            bracketDepth--;
        } else if (token.kind === TokenKind.LeftParenthesis) {
            parenthesisDepth++;
        } else if (token.kind === TokenKind.RightParenthesis) {
            parenthesisDepth--;
        }
    }

    if (currentTokens.length > 0 || elementTokenGroups.length > 0) {
        elementTokenGroups.push(currentTokens);
    }

    return elementTokenGroups.map((tokens) => {
        if (tokens.length === 0) {
            return { text: "", startOffset: -1, endOffset: -1, tokens };
        }

        const startOffset = tokens[0].offset;
        const lastToken = tokens[tokens.length - 1];
        const endOffset = lastToken.offset + lastToken.length;

        return {
            text: sourceText.slice(startOffset, endOffset).trim(),
            startOffset,
            endOffset,
            tokens,
        };
    });
}

function issueForArgument(argument: ParsedArgument, message: string): SemanticIssue {
    return {
        offset: argument.startOffset,
        length: Math.max(argument.endOffset - argument.startOffset, 1),
        message,
    };
}

function issueForCall(functionCall: FunctionCall, message: string): SemanticIssue {
    return {
        offset: functionCall.startOffset,
        length: Math.max(functionCall.endOffset - functionCall.startOffset, 1),
        message,
    };
}

function formatPairCount(count: number) {
    return count === 1 ? "case/result pair" : "case/result pairs";
}

function formatNumberRange(minimum?: number, maximum?: number) {
    if (minimum !== undefined && maximum !== undefined) {
        return `between ${minimum} and ${maximum}`;
    }

    return minimum !== undefined ? `at least ${minimum}` : `at most ${maximum}`;
}
