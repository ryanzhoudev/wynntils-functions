export enum TokenKind {
    LeftBrace = "LeftBrace",
    RightBrace = "RightBrace",
    LeftParenthesis = "LeftParenthesis",
    RightParenthesis = "RightParenthesis",
    LeftBracket = "LeftBracket",
    RightBracket = "RightBracket",
    Semicolon = "Semicolon",
    Comma = "Comma",
    Colon = "Colon",
    Identifier = "Identifier",
    StringLiteral = "StringLiteral",
    Number = "Number",
    Boolean = "Boolean",
    HexLiteral = "HexLiteral",
    Placeholder = "Placeholder",
}

export type StructuralToken = {
    kind:
        | TokenKind.LeftBrace
        | TokenKind.RightBrace
        | TokenKind.LeftParenthesis
        | TokenKind.RightParenthesis
        | TokenKind.LeftBracket
        | TokenKind.RightBracket
        | TokenKind.Semicolon
        | TokenKind.Comma
        | TokenKind.Colon;
    offset: number;
    length: number;
};

export type ValueToken = {
    kind: Exclude<TokenKind, StructuralToken["kind"]>;
    value: string;
    offset: number;
    length: number;
};

export type Token = StructuralToken | ValueToken;

const singleCharacterTokens: Record<string, StructuralToken["kind"]> = {
    "{": TokenKind.LeftBrace,
    "}": TokenKind.RightBrace,
    "(": TokenKind.LeftParenthesis,
    ")": TokenKind.RightParenthesis,
    "[": TokenKind.LeftBracket,
    "]": TokenKind.RightBracket,
    ";": TokenKind.Semicolon,
    ",": TokenKind.Comma,
    ":": TokenKind.Colon,
};

const whitespaceExpression = /\s/;
const numericStarterExpression = /[0-9\-]/;
const numericBodyExpression = /[0-9.]/;
const identifierStarterExpression = /[A-Za-z_]/;
const identifierBodyExpression = /[A-Za-z0-9_]/;
const hexadecimalExpression = /[0-9a-fA-F]/;

export function isValueToken(token: Token): token is ValueToken {
    return "value" in token;
}

export function lex(sourceText: string): Token[] {
    const tokens: Token[] = [];
    const length = sourceText.length;
    let index = 0;

    const addStructuralToken = (kind: StructuralToken["kind"], startOffset: number, endOffset: number) => {
        tokens.push({ kind, offset: startOffset, length: endOffset - startOffset });
    };

    const addValueToken = (kind: ValueToken["kind"], value: string, startOffset: number, endOffset: number) => {
        tokens.push({ kind, value, offset: startOffset, length: endOffset - startOffset });
    };

    while (index < length) {
        const currentCharacter = sourceText[index];

        if (currentCharacter === "/" && sourceText[index + 1] === "/") {
            while (index < length && sourceText[index] !== "\n") {
                index++;
            }
            continue;
        }

        if (whitespaceExpression.test(currentCharacter)) {
            index++;
            continue;
        }

        const tokenStart = index;
        const structuralKind = singleCharacterTokens[currentCharacter];

        if (structuralKind) {
            index++;
            addStructuralToken(structuralKind, tokenStart, index);
            continue;
        }

        if ((currentCharacter === "r" || currentCharacter === "R") && sourceText[index + 1] === "\"") {
            index += 2;
            let stringValue = "";

            while (index < length && sourceText[index] !== "\"") {
                stringValue += sourceText[index];
                index++;
            }

            if (index < length) {
                index++;
            }

            addValueToken(TokenKind.StringLiteral, stringValue, tokenStart, index);
            continue;
        }

        if (currentCharacter === "\"") {
            index++;
            let stringValue = "";

            while (index < length && sourceText[index] !== "\"") {
                if (sourceText[index] === "\\" && index + 1 < length) {
                    stringValue += sourceText[index + 1];
                    index += 2;
                } else {
                    stringValue += sourceText[index];
                    index++;
                }
            }

            if (index < length) {
                index++;
            }

            addValueToken(TokenKind.StringLiteral, stringValue, tokenStart, index);
            continue;
        }

        if (currentCharacter === "#") {
            index++;
            let hexValue = "#";

            while (index < length && hexadecimalExpression.test(sourceText[index])) {
                hexValue += sourceText[index];
                index++;
            }

            addValueToken(TokenKind.HexLiteral, hexValue, tokenStart, index);
            continue;
        }

        if ((currentCharacter === "$" || currentCharacter === "@") && sourceText[index + 1] === "{") {
            index += 2;
            let placeholderName = "";

            while (index < length && identifierBodyExpression.test(sourceText[index])) {
                placeholderName += sourceText[index];
                index++;
            }

            if (sourceText[index] === "}") {
                index++;
            }

            addValueToken(TokenKind.Placeholder, placeholderName, tokenStart, index);
            continue;
        }

        if (numericStarterExpression.test(currentCharacter)) {
            if (currentCharacter === "-" && !/[0-9]/.test(sourceText[index + 1] ?? "")) {
                index++;
                continue;
            }

            let numericValue = "";

            if (currentCharacter === "-") {
                numericValue += currentCharacter;
                index++;
            }

            while (index < length && numericBodyExpression.test(sourceText[index])) {
                numericValue += sourceText[index];
                index++;
            }

            addValueToken(TokenKind.Number, numericValue, tokenStart, index);
            continue;
        }

        if (identifierStarterExpression.test(currentCharacter)) {
            let identifier = "";

            while (index < length && identifierBodyExpression.test(sourceText[index])) {
                identifier += sourceText[index];
                index++;
            }

            const kind = identifier === "true" || identifier === "false" ? TokenKind.Boolean : TokenKind.Identifier;
            addValueToken(kind, identifier, tokenStart, index);
            continue;
        }

        index++;
    }

    return tokens;
}
