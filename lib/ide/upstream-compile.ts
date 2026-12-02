// Adapted from wynntils-functions-tools/src/compile.ts (MIT License).

import { createTextDocument } from "@/lib/ide/browser-lsp/text-document";
import { parseTemplateSource, variableReferencePattern, type VariableDeclaration } from "@/lib/ide/template-source";
import type { CompileResult } from "@/lib/ide/types";

export function compileSupersetToWynntils(sourceText: string): CompileResult {
    const { body, declarations } = parseTemplateSource(sourceText);
    const variables = new Map<string, VariableDeclaration>();
    const errors: { off: number; msg: string }[] = [];
    for (const declaration of declarations) {
        if (variables.has(declaration.name)) {
            errors.push({ off: declaration.start, msg: `Duplicate variable '${declaration.name}'` });
        } else {
            variables.set(declaration.name, declaration);
        }
    }

    const resolved = new Map<string, string>();
    const resolving = new Set<string>();

    function substitute(parts: typeof body): string {
        return parts.map(({ start, end }) =>
            sourceText.slice(start, end).replace(variableReferencePattern, (reference, name: string, offset: number) => {
                if (!variables.has(name)) {
                    errors.push({ off: start + offset, msg: `Undefined variable '${name}'` });
                    return reference;
                }
                return resolve(name) ?? reference;
            }),
        ).join("");
    }

    function resolve(name: string): string | undefined {
        if (resolved.has(name)) return resolved.get(name);
        const declaration = variables.get(name)!;
        if (resolving.has(name)) {
            errors.push({ off: declaration.start, msg: `Circular variable reference involving '${name}'` });
            return undefined;
        }

        resolving.add(name);
        const value = substitute(declaration.value).trim();
        resolving.delete(name);
        resolved.set(name, value);
        return value;
    }

    for (const name of variables.keys()) resolve(name);
    const code = substitute(body).replace(/[\r\n]/g, "").trim();
    const source = createTextDocument("", sourceText);
    return { code, errors: errors.map((error) => ({ ...error, position: source.positionAt(error.off) })) };
}
