export interface BroadcastMessage {
  type: string;
  payload: unknown;
}

interface Client {
  controller: ReadableStreamDefaultController<Uint8Array>;
  orgIds: string[];
}

const encoder = new TextEncoder();

export class SseBroadcaster {
  private clients = new Set<Client>();

  add(controller: ReadableStreamDefaultController<Uint8Array>, orgIds: string[]): void {
    this.clients.add({ controller, orgIds });
  }

  remove(controller: ReadableStreamDefaultController<Uint8Array>): void {
    for (const client of this.clients) {
      if (client.controller === controller) {
        this.clients.delete(client);
        break;
      }
    }
  }

  broadcast(message: BroadcastMessage, orgId: string): void {
    const data = encoder.encode(`data: ${JSON.stringify(message)}\n\n`);
    for (const client of this.clients) {
      if (!client.orgIds.includes(orgId)) continue;
      try {
        client.controller.enqueue(data);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  byteStream(orgIds: string[]): ReadableStream<Uint8Array> {
    const broadcaster = this;
    let clientRef: Client | null = null;
    return new ReadableStream<Uint8Array>({
      start(controller) {
        const client: Client = { controller, orgIds };
        clientRef = client;
        broadcaster.add(controller, orgIds);
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'connected' })}\n\n`));
      },
      cancel(controller) {
        if (clientRef) {
          broadcaster.clients.delete(clientRef);
        } else {
          broadcaster.remove(controller);
        }
      },
    });
  }
}
