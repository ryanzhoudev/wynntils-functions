import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerMessage, WorkerRequest } from "@/lib/ide/browser-lsp/protocol";
import { WynntilsLspClient } from "@/lib/ide/lsp-client";
import { createRepresentativeCatalog } from "@/tests/fixtures/catalog";

class FakeWorker {
    static instances: FakeWorker[] = [];

    readonly messages: WorkerRequest[] = [];
    readonly manualMethods = new Set<WorkerRequest["method"]>();
    onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    terminated = false;

    constructor() {
        FakeWorker.instances.push(this);
    }

    postMessage(message: WorkerRequest) {
        this.messages.push(message);

        if (!this.manualMethods.has(message.method)) {
            const result = message.method === "requestCompletion" ? [] : undefined;
            queueMicrotask(() => this.respond(message.id, result));
        }
    }

    respond(id: number, result?: unknown) {
        this.onmessage?.({ data: { type: "response", id, result } } as MessageEvent<WorkerMessage>);
    }

    async waitForMessage(method: WorkerRequest["method"], index = 0) {
        return vi.waitFor(() => {
            const message = this.messages.filter((entry) => entry.method === method)[index];
            expect(message).toBeDefined();
            return message;
        });
    }

    terminate() {
        this.terminated = true;
    }
}

describe("WynntilsLspClient", () => {
    beforeEach(() => {
        FakeWorker.instances = [];
        vi.stubGlobal("Worker", FakeWorker);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("uses the typed worker protocol for requests", async () => {
        const client = new WynntilsLspClient(createRepresentativeCatalog());
        await client.connect();

        const worker = FakeWorker.instances[0];
        expect(worker.messages[0].method).toBe("initialize");

        const completionPromise = client.requestCompletion("inmemory://test", { line: 0, character: 1 });
        await expect(completionPromise).resolves.toEqual([]);
        expect(worker.messages.at(-1)?.method).toBe("requestCompletion");

        client.dispose();
        expect(worker.terminated).toBe(true);
    });

    it("coalesces document text without resolving until the newest sync finishes", async () => {
        const client = new WynntilsLspClient(createRepresentativeCatalog());
        await client.connect();
        const worker = FakeWorker.instances[0];
        worker.manualMethods.add("syncDocument");

        let firstResolved = false;
        const first = client.syncDocument("inmemory://test", "first").then(() => {
            firstResolved = true;
        });
        await vi.waitFor(() => expect(worker.messages.at(-1)?.method).toBe("syncDocument"));
        const firstRequest = worker.messages.at(-1)!;

        const second = client.syncDocument("inmemory://test", "second");
        await new Promise((resolve) => setTimeout(resolve, 0));
        worker.respond(firstRequest.id);
        await vi.waitFor(() => expect(worker.messages.at(-1)).not.toBe(firstRequest));

        expect(firstResolved).toBe(false);
        const secondRequest = worker.messages.at(-1)!;
        expect(secondRequest).toMatchObject({ method: "syncDocument", text: "second" });

        worker.respond(secondRequest.id);
        await Promise.all([first, second]);
        expect(firstResolved).toBe(true);
        client.dispose();
    });

    it("rejects queued synchronization when the worker fails", async () => {
        const client = new WynntilsLspClient(createRepresentativeCatalog());
        await client.connect();
        const worker = FakeWorker.instances[0];
        worker.manualMethods.add("syncDocument");

        const sync = client.syncDocument("inmemory://test", "content");
        await vi.waitFor(() => expect(worker.messages.at(-1)?.method).toBe("syncDocument"));
        worker.onerror?.({ message: "worker exploded" } as ErrorEvent);

        await expect(sync).rejects.toThrow("worker exploded");
        expect(worker.terminated).toBe(true);
    });

    it("waits for coalesced edits before querying the same document", async () => {
        const client = new WynntilsLspClient(createRepresentativeCatalog());
        const uri = "inmemory://test";
        const position = { line: 0, character: 1 };
        await client.connect();
        const worker = FakeWorker.instances[0];
        worker.manualMethods.add("syncDocument");

        const first = client.syncDocument(uri, "first");
        const initialRequest = await worker.waitForMessage("syncDocument");
        const latest = client.syncDocument(uri, "second");
        const queries = [
            client.requestCompletion(uri, position),
            client.requestHover(uri, position),
            client.requestSignatureHelp(uri, position),
        ];

        // A query for a different URI can still finish while this edit is pending.
        await client.requestHover("inmemory://other", position);
        worker.respond(initialRequest.id);
        const lastRequest = await worker.waitForMessage("syncDocument", 1);
        expect(lastRequest).toMatchObject({ uri, text: "second" });
        expect(worker.messages.filter((message) => "uri" in message && message.uri === uri)).toEqual([
            initialRequest, lastRequest,
        ]);
        worker.respond(lastRequest.id);
        await Promise.all([first, latest, ...queries]);
        expect(worker.messages.slice(-3).map(({ method }) => method).sort()).toEqual([
            "requestCompletion", "requestHover", "requestSignatureHelp",
        ]);
        client.dispose();
    });

    it("discards queued edits and queries when a URI is closed and reopened", async () => {
        const client = new WynntilsLspClient(createRepresentativeCatalog());
        const uri = "inmemory://test";
        await client.connect();
        const worker = FakeWorker.instances[0];
        worker.manualMethods.add("syncDocument");

        const first = client.syncDocument(uri, "old file");
        const oldRequest = await worker.waitForMessage("syncDocument");
        const discarded = client.syncDocument(uri, "unsent edit");
        const oldQuery = client.requestCompletion(uri, { line: 0, character: 1 });
        const close = client.closeDocument(uri);
        const reopen = client.syncDocument(uri, "new file");
        const reopenedRequest = await worker.waitForMessage("syncDocument", 1);
        expect(worker.messages.slice(2)).toMatchObject([
            { method: "closeDocument", uri },
            { method: "syncDocument", uri, text: "new file" },
        ]);

        // The old acknowledgment must not flush or resolve the new document's queue.
        worker.respond(oldRequest.id);
        await Promise.all([first, discarded, close]);
        await expect(oldQuery).resolves.toEqual([]);
        expect(worker.messages).toHaveLength(4);
        worker.respond(reopenedRequest.id);
        await reopen;
        client.dispose();
    });

    it("ignores an in-flight hover result after the document closes", async () => {
        const client = new WynntilsLspClient(createRepresentativeCatalog());
        const uri = "inmemory://test";
        await client.syncDocument(uri, "old file");
        const worker = FakeWorker.instances[0];
        worker.manualMethods.add("requestHover");

        const query = client.requestHover(uri, { line: 0, character: 1 });
        const request = await worker.waitForMessage("requestHover");
        await client.closeDocument(uri);
        worker.respond(request.id, { contents: "old hover" });
        await expect(query).resolves.toBeNull();
        client.dispose();
    });

    it("rejects waiting queries on disposal and permits a clean reconnect", async () => {
        const client = new WynntilsLspClient(createRepresentativeCatalog());
        const uri = "inmemory://test";
        await client.connect();
        const worker = FakeWorker.instances[0];
        worker.manualMethods.add("syncDocument");

        const sync = client.syncDocument(uri, "old");
        const query = client.requestSignatureHelp(uri, { line: 0, character: 1 });
        await worker.waitForMessage("syncDocument");
        client.dispose();
        await expect(sync).rejects.toThrow("disposed");
        await expect(query).rejects.toThrow("disposed");

        await client.syncDocument(uri, "new");
        expect(FakeWorker.instances[1].messages.at(-1)).toMatchObject({ method: "syncDocument", text: "new" });
        client.dispose();
    });
});
