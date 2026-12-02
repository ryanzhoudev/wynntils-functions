import type { FunctionArgumentMetadata } from "@/lib/ide/browser-lsp/catalog";

export type ArgumentSlot = {
    argument: FunctionArgumentMetadata;
    index: number;
    isListRest: boolean;
};

export function resolveArgumentSlot(argumentsMetadata: FunctionArgumentMetadata[], argumentIndex: number): ArgumentSlot | null {
    const exactArgument = argumentsMetadata[argumentIndex];

    if (exactArgument) {
        return {
            argument: exactArgument,
            index: argumentIndex,
            isListRest: false,
        };
    }

    const lastArgumentIndex = argumentsMetadata.length - 1;
    const lastArgument = argumentsMetadata[lastArgumentIndex];

    if (!lastArgument || !isListArgument(lastArgument)) {
        return null;
    }

    return {
        argument: lastArgument,
        index: lastArgumentIndex,
        isListRest: true,
    };
}

export function isListArgument(argument: FunctionArgumentMetadata | undefined) {
    return normalizeArgumentType(argument?.type) === "list";
}

export function hasDefaultValue(argument: FunctionArgumentMetadata | undefined) {
    if (!argument) {
        return false;
    }

    return (
        argument.defaultValue !== undefined &&
        argument.defaultValue !== null &&
        String(argument.defaultValue).length > 0 &&
        String(argument.defaultValue).toLowerCase() !== "null"
    );
}

export function isOmittableArgument(argument: FunctionArgumentMetadata | undefined) {
    return Boolean(argument && (!argument.required || hasDefaultValue(argument) || isListArgument(argument)));
}

export function canOmitArgument(argument: FunctionArgumentMetadata) {
    return isOmittableArgument(argument);
}

export function formatArgumentLabel(argument: FunctionArgumentMetadata) {
    const suffix = isListArgument(argument) ? "..." : "";

    return `${argument.name}: ${argument.type}${suffix}`;
}

export function resolveCompletionType(argument: FunctionArgumentMetadata | undefined) {
    if (!argument) {
        return undefined;
    }

    if (!isListArgument(argument)) {
        return argument.type;
    }

    return inferListElementType(argument);
}

export function normalizeArgumentType(typeName: string | null | undefined) {
    return (typeName ?? "").trim().toLowerCase();
}

function inferListElementType(argument: FunctionArgumentMetadata) {
    const hint = `${argument.name} ${argument.description ?? ""}`.toLowerCase();

    if (/\b(?:numbers?|integers?|doubles?|amounts?)\b/.test(hint)) {
        return "Number";
    }

    if (/\b(?:booleans?|true|false)\b/.test(hint)) {
        return "Boolean";
    }

    if (/\bstyled\s*texts?\b/.test(hint)) {
        return "StyledText";
    }

    if (/\b(?:strings?|texts?|messages?|labels?|names?)\b/.test(hint)) {
        return "String";
    }

    return undefined;
}
