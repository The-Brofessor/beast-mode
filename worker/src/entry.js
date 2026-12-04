/* What Cloudflare runs. The worker itself is src/index.js, which the tests
   load under Node; this file adds the one thing Node cannot load, the door
   another of our workers calls through a service binding.

   Notify.planSent(id) is not on any web address. Only a worker in this
   Cloudflare account that is bound to it (the coach worker's PUSH binding)
   can call it, so it needs no shared secret. */

import { WorkerEntrypoint } from 'cloudflare:workers';
import worker, { notifyPlan } from './index.js';

export default worker;

export class Notify extends WorkerEntrypoint {
  async planSent(id) { return notifyPlan(this.env, id); }
}
