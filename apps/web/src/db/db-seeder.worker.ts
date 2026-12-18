/// <reference lib="webworker" />
import { db } from './schema.js';
import { runSeedPipeline } from './seeder.core.js';
import type { SeederCommand, SeederEvent } from './seeder.protocol.js';

let activeController: AbortController | null = null;

function postEvent(event: SeederEvent): void {
  self.postMessage(event);
}

self.onmessage = (event: MessageEvent<SeederCommand>) => {
  const command = event.data;

  if (command.type === 'ABORT') {
    activeController?.abort();
    activeController = null;
    return;
  }

  if (command.type === 'START_SEED') {
    activeController?.abort();
    activeController = new AbortController();
    void runSeedPipeline(db, command, postEvent, activeController.signal);
  }
};
