import { isValueToken, lex, Token, TokenKind } from "@/lib/ide/browser-lsp/lexer";
import { parse } from "@/lib/ide/browser-lsp/parser";
import { BrowserTextDocument } from "@/lib/ide/browser-lsp/text-document";
import { LspPosition } from "@/lib/ide/types";

export type CallContext = {
    functionName: string;
    activeParameter: number;
    openParenthesisOffset: number;
    argumentStartOffset: number;
};

export function findActiveCallContext(document: BrowserTextDocument, position: LspPosition): CallContext | null {
    return findCallContextStack(document.getText(), document.offsetAt(position)).at(-1) ?? null;
}

export function findFunctionIdentifierContext(document: BrowserTextDocument, position: LspPosition): CallContext | null {
    const text = document.getText();
    return findFunctionIdentifierCallContext(text, lex(text), document.offsetAt(position));
}

export function findCallContext(text: string, offset: number): CallContext | null {
    return findCallContextStack(text, offset).at(-1) ?? null;
}

export function findCallContextStack(text: string, offset: number): CallContext[] {
    const safeOffset = Math.max(0, Math.min(offset, text.length));
    const tokens = lex(text);
    const parentheses: Array<CallContext | null> = [];
    const braceDepths: number[] = [];

    for (let index = 0; index < tokens.length && tokens[index].offset < safeOffset; index++) {
        const token = tokens[index];
        if (token.kind === TokenKind.LeftBrace) {
            braceDepths.push(parentheses.length);
        } else if (token.kind === TokenKind.RightBrace) {
            parentheses.length = braceDepths.pop() ?? 0;
        } else if (token.kind === TokenKind.LeftParenthesis) {
            const name = tokens[index - 1];
            parentheses.push(name && isIdentifierToken(name) ? createCallContext(name.value, token) : null);
        } else if (token.kind === TokenKind.RightParenthesis) {
            if (parentheses.length > (braceDepths.at(-1) ?? 0)) {
                parentheses.pop();
            }
        } else if (token.kind === TokenKind.Semicolon && parentheses.length > (braceDepths.at(-1) ?? 0)) {
            const activeCall = parentheses.at(-1);
            if (activeCall) {
                activeCall.activeParameter++;
                activeCall.argumentStartOffset = token.offset + token.length;
            }
        }
    }

    const callStack = parentheses.filter((frame) => frame !== null);
    const identifier = findFunctionIdentifierCallContext(text, tokens, safeOffset);
    if (identifier) {
        callStack.push(identifier);
    }
    return callStack;
}

function createCallContext(functionName: string, openParenthesis: Token): CallContext {
    return {
        functionName,
        activeParameter: 0,
        openParenthesisOffset: openParenthesis.offset,
        argumentStartOffset: openParenthesis.offset + openParenthesis.length,
    };
}

function findFunctionIdentifierCallContext(text: string, tokens: Token[], offset: number): CallContext | null {
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        const nextToken = tokens[index + 1];

        if (!isIdentifierToken(token)) {
            continue;
        }

        const tokenEndOffset = token.offset + token.length;
        const cursorIsOnIdentifier = offset >= token.offset && offset <= tokenEndOffset;

        if (!cursorIsOnIdentifier) {
            continue;
        }

        if (nextToken?.kind !== TokenKind.LeftParenthesis) {
            const bareCall = parse(text, tokens).calls.some(
                (call) => !call.hasArgumentList && call.startOffset === token.offset,
            );

            if (!bareCall) {
                continue;
            }

            return {
                functionName: token.value,
                activeParameter: 0,
                openParenthesisOffset: tokenEndOffset,
                argumentStartOffset: tokenEndOffset,
            };
        }

        return createCallContext(token.value, nextToken);
    }

    return null;
}

function isIdentifierToken(token: Token): token is Token & { kind: TokenKind.Identifier; value: string } {
    return isValueToken(token) && token.kind === TokenKind.Identifier;
}
