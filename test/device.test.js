'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const simulate = require('./simulator');
const { Device } = require('..');

async function setup(t, settings) {
    const box = await simulate(settings);
    t.after(() => box.close());
    const device = new Device({ ...box.config, commandDelay: 5, responseWait: 80, attempts: 1 });
    return { device, commands: box.commands };
}

test('serialize duplicate power requests and verify transitions', async t => {
    const { device, commands } = await setup(t);
    await Promise.all([device.setPower(false), device.setPower(false)]);
    assert.equal(await device.power(), false);
    await device.setPower(true);
    assert.deepEqual(commands, ['IRCODE STANDBY', 'IRCODE STANDBY']);
});

test('read padded channels, reject multiline values, and recover after errors', async t => {
    const { device, commands } = await setup(t, { channel: '0101' });
    assert.equal(await device.channel(), '0101');
    await assert.rejects(device.tune('101\rIRCODE PLAY'));
    await assert.rejects(device.key('UP\nDOWN'));
    await device.tune(202);
    await device.key('SELECT');
    assert.deepEqual(commands, ['SETCH 202', 'IRCODE SELECT']);
});

test('reject missing tuning confirmation and unexpected status', async t => {
    const { device } = await setup(t, { standby: true });
    await assert.rejects(device.tune('202'), /confirm/);
    const other = await setup(t, { onConnect: socket => socket.write('OTHER\r') });
    await assert.rejects(other.device.power(), /status/);
});
