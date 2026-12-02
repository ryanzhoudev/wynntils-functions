// The compiler and diagnostics share source ranges so removing declarations and comments
// never changes the offsets reported in the editor.
type SourceRange = { start: number; end: number };
export type VariableDeclaration = SourceRange & { name: string; value: SourceRange[] };

export const variableReferencePattern = /[@$]\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

export function parseTemplateSource(source: string) {
    const body: SourceRange[] = [];
    const declarations: VariableDeclaration[] = [];
    const comments: SourceRange[] = [];
    const rawStrings: SourceRange[] = [];
    const literalProse: SourceRange[] = [];
    const declarationHeader = /let\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*/y;
    let declaration: VariableDeclaration | undefined;
    let valueStart = 0;
    let depth = 0;
    let bareCallDepth = 0;
    let quotedProse = false;
    let parts = body;
    let start = 0;

    function appendUntil(end: number) {
        if (start < end) parts.push({ start, end });
    }

    function markLiteral(start: number, end: number) {
        const previous = literalProse.at(-1);
        if (previous?.end === start) previous.end = end;
        else literalProse.push({ start, end });
    }

    for (let index = 0; index < source.length; index++) {
        const character = source[index];
        const inExpression = declaration !== undefined || depth > 0 || bareCallDepth > 0;
        const previous = source[index - 1] ?? "";
        if (!inExpression) {
            if (character === "\n" || character === "\r") quotedProse = false;
            if (character === "\\" && ["{", "}", '"', "\\"].includes(source[index + 1])) {
                markLiteral(index, index + 2);
                index++;
                continue;
            }
            if (character === '"') {
                // A quote after a word or number can be punctuation, as in 12".
                if (quotedProse || !/\w/.test(previous)) quotedProse = !quotedProse;
                markLiteral(index, index + 1);
                continue;
            }
            const opensPlaceholder = (character === "@" || character === "$") && source[index + 1] === "{";
            if (quotedProse && character !== "{" && !opensPlaceholder) {
                markLiteral(index, index + 1);
                continue;
            }
        }

        if (source.startsWith("//", index)) {
            // Keep slashes in ordinary prose tokens such as URLs and paths.
            if (!inExpression && index > 0 && !/[\s;}]/.test(previous)) {
                markLiteral(index, index + 2);
                index++;
                continue;
            }
            appendUntil(index);
            let end = index + 2;
            while (end < source.length && source[end] !== "\n" && source[end] !== "\r") end++;
            comments.push({ start: index, end });
            start = end;
            index = end - 1;
            continue;
        }

        const isRaw = (character === "r" || character === "R") && source[index + 1] === '"' && !/\w/.test(previous);
        if (isRaw || (inExpression && character === '"') || (declaration && character === "'")) {
            const openingQuote = isRaw ? index + 1 : index;
            const delimiter = source[openingQuote];
            let end = openingQuote + 1;
            while (end < source.length && source[end] !== delimiter) {
                if (!isRaw && source[end] === "\\") end++;
                end++;
            }
            end = Math.min(end + 1, source.length);
            if (isRaw) {
                appendUntil(index);
                rawStrings.push({ start: index, end });
                start = openingQuote;
            }
            index = end - 1;
            continue;
        }

        if (declaration) {
            if ("([{".includes(character)) depth++;
            else if (")]}".includes(character)) depth = Math.max(0, depth - 1);
            else if (character === ";" && depth === 0) {
                appendUntil(index);
                declaration.end = index + 1;
                declarations.push(declaration);
                declaration = undefined;
                parts = body;
                start = index + 1;
            }
        } else if (character === "{") {
            depth++;
        } else if (character === "}") {
            depth = Math.max(0, depth - 1);
        } else if (depth === 0 && character === "(") {
            let before = index - 1;
            while (before >= 0 && /\s/.test(source[before])) before--;
            if (bareCallDepth > 0 || (before >= 0 && /[A-Za-z_0-9]/.test(source[before]))) bareCallDepth++;
        } else if (depth === 0 && character === ")" && bareCallDepth > 0) {
            bareCallDepth--;
        } else if (!inExpression && character === "l" && (index === 0 || /[\s;]/.test(previous))) {
            declarationHeader.lastIndex = index;
            const header = declarationHeader.exec(source);
            if (header) {
                appendUntil(index);
                declaration = { name: header[1], start: index, end: 0, value: [] };
                parts = declaration.value;
                valueStart = declarationHeader.lastIndex;
                start = valueStart;
                index = valueStart - 1;
            }
        }
    }

    appendUntil(source.length);
    if (declaration) {
        // An incomplete declaration is still template text.
        body.push({ start: declaration.start, end: valueStart }, ...declaration.value);
    }
    return { body, declarations, comments, rawStrings, literalProse };
}

export function maskSourceRanges(source: string, ranges: SourceRange[]) {
    if (ranges.length === 0) return source;
    let result = "";
    let previousEnd = 0;
    for (const { start, end } of ranges) {
        result += source.slice(previousEnd, start) + source.slice(start, end).replace(/[^\n\r]/g, " ");
        previousEnd = end;
    }
    return result + source.slice(previousEnd);
}
