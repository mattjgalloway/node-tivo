# node-tivo

Control a TiVo DVR over TCP. This branch requires Node.js 18 or later and has no runtime dependencies. Enable network remote control on the DVR and use its LAN address.

## Try it locally

Run `npm test` to launch isolated simulators on ephemeral loopback ports. To try the interactive remote, run `npm run simulator` in one terminal and `node example-loop.js 127.0.0.1` in another. Enter `SETCH 202` to change channel. Stop with Ctrl+C.

The simulator binds to 127.0.0.1 and defaults to port 31339. Use `npm run simulator -- 31340` to run a second box. It remembers channel and standby across connections. It models standby as silence, toggles it with `IRCODE STANDBY`, and accepts numeric channels. Other commands are recorded without simulating playback. This is a test model. Real firmware, standby behaviour and timing still need hardware verification.

## Command batches

```js
const tivo = require('node-tivo');
const box = { ip: '127.0.0.1', port: 31339 };

async function tune() {
    const replies = await tivo.sendCommands(box, ['SETCH 202']);
    console.log(replies);
}
tune().catch(console.error);
```

Pass an empty array to listen for the initial status. Replies include the raw line, plus channel and optional subchannel for CH_STATUS or a reason for CH_FAILED. A device refusal is a reply. Transport errors reject the Promise. An empty array means no complete replies arrived and does not prove power state.

The callback API remains available. Its arguments are responses first and errors second. Errors are null on success or a nested array containing the connection errors.

```js
tivo.sendCommands(box, [], (responses, errors) => {
    if (errors) return console.error(errors);
    console.log(responses);
});
```

Use one command per string without line terminators. The client defaults to five connection attempts, 1000 ms between retries (`retryDelay`), and 10000 ms socket inactivity timeout (`timeout`). Once connected it never retries a batch. It waits 1000 ms after each write (`commandDelay`), then another 1000 ms for replies (`responseWait`). Adjust these options in the box configuration.

## Persistent remote

```js
const remote = new tivo.remote({ ...box, reconnect: 5000 });
remote.on('error', console.error);
remote.on('channel', channel => console.log(channel));
remote.on('connect', () => console.log('Connected'));
process.once('SIGINT', () => remote.disconnect());
```

Call `remote.sendCommand('IRCODE PLAY', callback)` while connected. The callback reports whether the socket write succeeded. A reconnect interval of zero disables automatic reconnects. Calling `disconnect()` stops retries until you call `connect()`.

## Shared device operations

Use one `new tivo.Device(box)` per DVR. Its Promise methods `power()`, `setPower(boolean)`, `channel()`, `tune(202)` and `key('PLAY')` run serially. A silent connection is interpreted as standby, while connection errors reject. Power changes send one STANDBY toggle and verify the result. Test this assumption on your model. A device defaults to one connection attempt and a 3000 ms inactivity timeout.

## Release checks

Run the Test workflow manually on GitHub or push a version tag starting with `v`. After all test jobs succeed, the workflow attaches an npm archive to the run. Publication is a separate step.
