/**
 * Counts the Git requests in flight so an update can stop new ones and wait
 * for the rest to finish, instead of failing while Auto sync is mid-fetch.
 */
function createRequestGate() {
  let active = 0;
  let closed = false;
  let waiters = [];
  return {
    get closed() {
      return closed;
    },
    enter() {
      active++;
    },
    leave() {
      active--;
      if (active) return;
      const ready = waiters;
      waiters = [];
      for (const resolve of ready) resolve(true);
    },
    /**
     * Refuses new requests until open(), and resolves true once the ones in
     * flight finish, or false if they are still running after limit ms.
     */
    close(limit) {
      closed = true;
      if (!active) return Promise.resolve(true);
      return new Promise((resolve) => {
        const done = (finished) => {
          clearTimeout(timer);
          resolve(finished);
        };
        const timer = setTimeout(() => {
          waiters = waiters.filter((waiter) => waiter !== done);
          resolve(false);
        }, limit);
        waiters.push(done);
      });
    },
    open() {
      closed = false;
    },
  };
}
module.exports = { createRequestGate };
