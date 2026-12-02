import {
    LspCompletionItem,
    LspHover,
    LspPosition,
    LspPublishDiagnosticsParams,
    LspSignatureHelp,
} from "@/lib/ide/types";
import type {
    WorkerMessage,
    WorkerRequestFor,
    WorkerRequestMethod,
    WorkerRequestParams,
    WorkerResultByMethod,
} from "@/lib/ide/browser-lsp/protocol";
import { FunctionCatalogResponse } from "@/lib/types";

type DiagnosticsHandler = (params: LspPublishDiagnosticsParams) => void;

type PendingRequest = {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timeoutId: ReturnType<typeof setTimeout>;
};

type OpenDocument = {
    pendingText?: string;
    sync?: Promise<void>;
};

export class WynntilsLspClient {
    private static readonly REQUEST_TIMEOUT_MS = 30_000;
    private worker: Worker | null = null;
    private requestId = 1;
    private connectPromise: Promise<void> | null = null;
    private readonly pendingRequests = new Map<number, PendingRequest>();
    private readonly documents = new Map<string, OpenDocument>();
    private readonly diagnosticsHandlers = new Set<DiagnosticsHandler>();

    constructor(private catalog: FunctionCatalogResponse) {}

    async connect() {
        if (this.connectPromise) {
            return this.connectPromise;
        }

        const worker = new Worker(new URL("./browser-lsp/worker.ts", import.meta.url), {
            type: "module",
        });
        this.worker = worker;

        worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
            if (worker === this.worker) {
                this.handleWorkerMessage(event.data);
            }
        };

        worker.onerror = (event) => {
            this.handleWorkerFailure(new Error(event.message || "Browser LSP worker failed"), worker);
        };

        worker.onmessageerror = () => {
            this.handleWorkerFailure(new Error("Browser LSP worker returned an unreadable message"), worker);
        };

        this.connectPromise = this.request("initialize", { catalog: this.catalog }).catch((error) => {
            this.handleWorkerFailure(
                error instanceof Error ? error : new Error("Browser LSP initialization failed"),
                worker,
            );
            throw error;
        });

        return this.connectPromise;
    }

    async updateCatalog(catalog: FunctionCatalogResponse) {
        this.catalog = catalog;
        await this.connect();
        await this.request("updateCatalog", { catalog });
    }

    syncDocument(uri: string, text: string) {
        const document = this.documents.get(uri) ?? {};
        this.documents.set(uri, document);
        document.pendingText = text;
        document.sync ??= this.flushDocumentSync(uri, document);
        return document.sync;
    }

    async closeDocument(uri: string) {
        this.documents.delete(uri);
        await this.connect();
        await this.request("closeDocument", { uri });
    }

    async requestCompletion(
        uri: string,
        position: LspPosition,
        triggerCharacter?: string,
    ): Promise<LspCompletionItem[]> {
        return this.withSyncedDocument(uri, [], () =>
            this.request("requestCompletion", { uri, position, triggerCharacter }),
        );
    }

    async requestHover(uri: string, position: LspPosition): Promise<LspHover | null> {
        return this.withSyncedDocument(uri, null, () => this.request("requestHover", { uri, position }));
    }

    async requestSignatureHelp(uri: string, position: LspPosition): Promise<LspSignatureHelp | null> {
        return this.withSyncedDocument(uri, null, () => this.request("requestSignatureHelp", { uri, position }));
    }

    onDiagnostics(handler: DiagnosticsHandler) {
        this.diagnosticsHandlers.add(handler);

        return () => {
            this.diagnosticsHandlers.delete(handler);
        };
    }

    dispose() {
        this.documents.clear();

        this.pendingRequests.forEach((pending) => {
            clearTimeout(pending.timeoutId);
            pending.reject(new Error("LSP client disposed"));
        });
        this.pendingRequests.clear();
        this.diagnosticsHandlers.clear();

        if (this.worker) {
            this.worker.terminate();
        }

        this.worker = null;
        this.connectPromise = null;
    }

    private request<Method extends WorkerRequestMethod>(
        method: Method,
        params: WorkerRequestParams<Method>,
    ): Promise<WorkerResultByMethod[Method]> {
        if (!this.worker) {
            return Promise.reject(new Error("Browser LSP worker is not running"));
        }

        const id = this.requestId++;

        return new Promise<WorkerResultByMethod[Method]>((resolve, reject) => {
            const timeoutId = setTimeout(() => {
                this.pendingRequests.delete(id);
                reject(new Error(`Browser LSP request '${method}' timed out`));
            }, WynntilsLspClient.REQUEST_TIMEOUT_MS);

            this.pendingRequests.set(id, {
                resolve: (value) => resolve(value as WorkerResultByMethod[Method]),
                reject,
                timeoutId,
            });
            const message = { id, method, ...params } as WorkerRequestFor<Method>;
            this.worker?.postMessage(message);
        });
    }

    private async flushDocumentSync(uri: string, document: OpenDocument) {
        try {
            await this.connect();
            while (this.documents.get(uri) === document && document.pendingText !== undefined) {
                const text = document.pendingText;
                await this.request("syncDocument", { uri, text });
                if (document.pendingText === text) {
                    break;
                }
            }
        } finally {
            document.pendingText = undefined;
            document.sync = undefined;
        }
    }

    private async withSyncedDocument<T>(uri: string, emptyResult: T, query: () => Promise<T>): Promise<T> {
        const document = this.documents.get(uri);
        await this.connect();
        while (document?.sync && this.documents.get(uri) === document) {
            await document.sync;
        }

        if (this.documents.get(uri) !== document) {
            return emptyResult;
        }
        const result = await query();
        return this.documents.get(uri) === document ? result : emptyResult;
    }

    private handleWorkerMessage(message: WorkerMessage) {
        if (message.type === "diagnostics") {
            this.diagnosticsHandlers.forEach((handler) => handler(message.params));
            return;
        }

        const pending = this.pendingRequests.get(message.id);

        if (!pending) {
            return;
        }

        this.pendingRequests.delete(message.id);
        clearTimeout(pending.timeoutId);

        if (message.error) {
            pending.reject(new Error(message.error));
            return;
        }

        pending.resolve(message.result);
    }

    private handleWorkerFailure(error: Error, failedWorker = this.worker) {
        if (failedWorker !== this.worker) {
            return;
        }

        this.pendingRequests.forEach((pending) => {
            clearTimeout(pending.timeoutId);
            pending.reject(error);
        });
        this.pendingRequests.clear();

        this.documents.clear();

        this.worker?.terminate();
        this.worker = null;
        this.connectPromise = null;
    }
}
