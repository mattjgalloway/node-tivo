'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const tivo = require('..');
const simulate = require('./simulator');

async function device(t, settings) {
    const box = await simulate(settings);
    t.after(() => box.close());
    return box;
}

function legacy(config, commands) {
    return new Promise(resolve => {
        tivo.sendCommands(config, commands, (responses, errors) => resolve({ responses, errors }));
    });
}

test('legacy callback receives status then channel change', async t => {
    const box = await device(t);
    const { responses, errors } = await legacy(box.config, ['SETCH 202']);
    assert.equal(errors, null);
    assert.deepEqual(box.commands, ['SETCH 202']);
    assert.deepEqual(responses.map(r => r.channel), ['101', '202']);
    assert.equal(responses[1].channelStatusReason, 'REMOTE');
});

test('partial and multiple frames, subchannels, failure and unknown messages', async t => {
    const box = await device(t, { onConnect(socket) {
        socket.write('CH_STA');
        setTimeout(() => socket.write('TUS 007 2 LOCAL\rCH_FAILED NO_LIVE\rOTHER\r'), 10);
    } });
    const { responses } = await legacy(box.config, []);
    assert.deepEqual(responses, [
        { raw: 'CH_STATUS 007 2 LOCAL', channel: '007', subChannel: '2', channelStatusReason: 'LOCAL' },
        { raw: 'CH_FAILED NO_LIVE', reason: 'NO_LIVE' },
        { raw: 'OTHER' }
    ]);
});

test('standby produces an empty response list', async t => {
    const box = await device(t, { standby: true });
    assert.deepEqual(await legacy(box.config, []), { responses: [], errors: null });
});

test('persistent remote emits channels and reports command writes', { timeout: 3000 }, async t => {
    const box = await device(t);
    const remote = new tivo.remote({ ...box.config, reconnect: 0 });
    assert.deepEqual(await once(remote, 'channel'), ['101']);
    const next = once(remote, 'channel');
    assert.equal(await new Promise(resolve => remote.sendCommand('SETCH 203', resolve)), true);
    assert.deepEqual(await next, ['203']);
});

const fast = { commandDelay: 10, responseWait: 100, attempts: 1 };

test('Promise batches preserve input, order, device state and isolation', async t => {
    const a = await device(t);
    const b = await device(t);
    const config = Object.freeze({ ...a.config, ...fast });
    const commands = Object.freeze(['IRCODE PLAY', 'SETCH 303', 'SETCH invalid']);
    const replies = await tivo.sendCommands(config, commands);
    assert.deepEqual(a.commands, commands);
    assert.equal(replies.at(-1).reason, 'INVALID_CHANNEL');
    assert.equal((await tivo.sendCommands(config, []))[0].channel, '303');
    assert.equal((await tivo.sendCommands({ ...b.config, ...fast }, []))[0].channel, '101');
    await tivo.sendCommands(config, ['IRCODE STANDBY']);
    assert.deepEqual(await tivo.sendCommands(config, []), []);
});

test('refused connections reject and retain legacy nested errors', async () => {
    const box = await simulate();
    await box.close();
    const config = { ...box.config, ...fast, attempts: 2, retryDelay: 5 };
    await assert.rejects(tivo.sendCommands(config, []), { code: 'ECONNREFUSED' });
    const { responses, errors } = await legacy(config, []);
    assert.deepEqual(responses, []);
    assert.equal(errors[0].length, 2);
});

test('timeout stops pending writes without replaying commands', async t => {
    const box = await device(t, { standby: true });
    await assert.rejects(tivo.sendCommands({
        ...box.config, timeout: 50, commandDelay: 500
    }, ['IRCODE PLAY', 'IRCODE PAUSE']), { code: 'ETIMEDOUT' });
    assert.deepEqual(box.commands, ['IRCODE PLAY']);
});

test('remote discards partial frames on reconnect and can stop permanently', { timeout: 3000 }, async t => {
    let count = 0;
    const box = await device(t, { onConnect(socket) {
        if (++count === 1) socket.end('CH_STA');
        else socket.write('CH_STATUS 205 REMOTE\r\n');
    } });
    const remote = new tivo.remote({ ...box.config, reconnect: 10 });
    t.after(() => remote.disconnect());
    assert.deepEqual(await once(remote, 'channel'), ['205']);
    const closed = once(remote, 'disconnect');
    remote.disconnect();
    await closed;
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(count, 2);
});

test('early close rejects a partially written batch without replay', async t => {
    const box = await device(t, { onConnect(socket) {
        socket.once('data', () => socket.end());
    } });
    await assert.rejects(tivo.sendCommands({ ...box.config, commandDelay: 500 },
        ['IRCODE PLAY', 'IRCODE PAUSE']), /disconnected/);
    assert.deepEqual(box.commands, ['IRCODE PLAY']);
});

test('reject invalid batches before transmitting any commands', async t => {
    const box = await device(t);
    for (const batch of ['SETCH 101', ['IRCODE PLAY', 'SETCH 202\rIRCODE UP'], [''], [42]]) {
        await assert.rejects(tivo.sendCommands(box.config, batch), TypeError);
    }
    const { errors } = await legacy(box.config, ['IRCODE UP\n']);
    assert.ok(errors[0][0] instanceof TypeError);
    assert.deepEqual(box.commands, []);
});

test('ignore partial frames and keep malformed status as raw text', async t => {
    const box = await device(t, { onConnect(socket) {
        socket.end('CH_STATUS 202\rCH_STATUS\rCH_STA');
    } });
    assert.deepEqual(await tivo.sendCommands(box.config, []),
        [{ raw: 'CH_STATUS 202' }, { raw: 'CH_STATUS' }]);
});

test('remote rejects invalid commands and handles invalid ports via events', async t => {
    const box = await device(t);
    const remote = new tivo.remote({ ...box.config, reconnect: 0 });
    t.after(() => remote.disconnect());
    await once(remote, 'connect');
    assert.equal(await new Promise(resolve => remote.sendCommand('UP\rDOWN', resolve)), false);
    const invalid = new tivo.remote({ ...box.config, port: -1, reconnect: 0 });
    const [error] = await once(invalid, 'error');
    assert.equal(error.code, 'ERR_SOCKET_BAD_PORT');
    assert.deepEqual(box.commands, []);
});
