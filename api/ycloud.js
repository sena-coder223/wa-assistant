import { waitUntil } from '@vercel/functions';
import { createYCloudApp } from '../src/app.js';

export const maxDuration = 60;

let handle;

export async function POST(request) {
  try {
    handle ??= createYCloudApp(process.env, {
      defer: (task) => {
        waitUntil(task);
      },
    });
  } catch (error) {
    console.error(error.message);
    return new Response('Service is not configured', { status: 500 });
  }
  return handle(request);
}
