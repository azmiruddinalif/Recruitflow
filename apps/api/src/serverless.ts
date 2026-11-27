import type { IncomingMessage, ServerResponse } from 'http';
import { createApp } from './app.factory';

type RequestListener = (req: IncomingMessage, res: ServerResponse) => void;

// Booting Nest takes a moment, so it happens once per function instance and
// is reused by every request that instance serves. A failed boot is not
// cached, so the next request retries instead of failing forever.
let listener: Promise<RequestListener> | null = null;

async function boot(): Promise<RequestListener> {
  const app = await createApp();
  await app.init();
  return app.getHttpAdapter().getInstance() as RequestListener;
}

/** Vercel Function entry: hands each request to the Nest/Express app. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!listener) {
    listener = boot().catch((error: unknown) => {
      listener = null;
      throw error;
    });
  }
  const app = await listener;
  // Express answers asynchronously; keep the invocation alive until the
  // response is fully sent so the platform does not freeze it mid-request.
  await new Promise<void>((resolve) => {
    res.once('finish', resolve);
    res.once('close', resolve);
    app(req, res);
  });
}
