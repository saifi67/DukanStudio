// lib/renderQueue.js
// FIFO promise queue with a bounded number of concurrently active tasks
// (Requirement 11.3, Property 9). A task is a function returning a promise.

import { getRenderConcurrency } from '../config/env.js';

export function makeQueue(concurrency = 1) {
  const limit = Math.max(1, Math.floor(Number(concurrency)) || 1);
  const waiting = [];
  let active = 0;

  function pump() {
    while (active < limit && waiting.length > 0) {
      const { task, resolve, reject } = waiting.shift();
      active += 1;
      let result;
      try {
        result = Promise.resolve(task());
      } catch (err) {
        result = Promise.reject(err);
      }
      result.then(resolve, reject).finally(() => {
        active -= 1;
        pump();
      });
    }
  }

  return {
    add(task) {
      return new Promise((resolve, reject) => {
        waiting.push({ task, resolve, reject });
        pump();
      });
    },
    get active() {
      return active;
    },
    get pending() {
      return waiting.length;
    },
  };
}

// Shared instance used by the render service.
export const renderQueue = makeQueue(getRenderConcurrency());
export default renderQueue;
