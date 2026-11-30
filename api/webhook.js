import { createApp } from '../src/app.js';

export const maxDuration = 60;

let handle;

async function respond(request) {
  try {
    handle ??= createApp(process.env);
  } catch (error) {
    console.error(error.message);
    return new Response('Service is not configured', { status: 500 });
  }
  return handle(request);
}

export const GET = respond;
export const POST = respond;
