# @connorhoehn/service-runtime

A small TypeScript library of the parts most Node backend services need: signed
service-to-service requests, JWT verification, webhook signatures, structured
logging and health checks, graceful shutdown and typed config loading. Use it
when you start a new service and don't want to rewrite these, or when two
services must prove to each other who is calling. It is a library only: it never
starts a server or opens a connection on import.

## Paste this into Claude or Codex

```text
Add @connorhoehn/service-runtime to my Node project.

1. Check that `node --version` is 20 or later and that my project has a
   package.json. No GitHub account, SSH key or token is needed.
2. Run: npm install github:connorhoehn/service-runtime
   It is a git dependency, not a package on the npm registry.
3. Save the example from https://github.com/connorhoehn/service-runtime as
   example.mts, run it with `npx tsx example.mts`, and check that it prints
   `scheduler` and then `bad-signature`.
4. Look at my project and say which parts would replace code I already have
   (request signing, JWT checks, logging, health checks, shutdown, config).
   Import Express middleware from `/express` and helpers for Node's own http
   server from `/raw-http`. Read the types in
   node_modules/@connorhoehn/service-runtime/dist before using anything.
5. Report what you installed, the example's output and your suggestions. Ask
   before changing existing code, and never write a secret into a file.

Don't deploy anything or create cloud resources.
```

## By hand

```bash
npm install github:connorhoehn/service-runtime
```

To work on the library, clone it and run `npm ci`, `npm test` and
`npm run build`. `dist/` is committed, so rebuild it with any change to `src/`.

## Example

One service signs a request, the other checks it:

```ts
import { signServiceRequest, verifyServiceRequest } from '@connorhoehn/service-runtime/signing';

const secret = process.env.SERVICE_AUTH_SECRET ?? 'local-example-secret-of-32-bytes!';
const request = { method: 'POST', target: '/jobs?dryRun=1', body: '{"name":"nightly"}' };

// Caller: send this as the X-Service-Auth header.
const header = signServiceRequest(request, { secret, serviceId: 'scheduler', audience: 'job-api' });

// Receiver: pass the raw body, before any JSON parsing.
const check = (received: typeof request) => {
  const result = verifyServiceRequest(header, received, {
    secret,
    allowedServices: ['scheduler'],
    audience: 'job-api',
  });
  return result.ok ? result.serviceId : result.reason;
};
console.log(check(request)); // scheduler
console.log(check({ ...request, body: '{"name":"other"}' })); // bad-signature
```

A signature stays valid for 60 seconds, so make handlers that change data
idempotent or use the replay-protected gate in
[docs/service-auth.md](docs/service-auth.md).

## License

[MIT](LICENSE)
