'use strict';

const send = require('./send_commands');

// Keep the read/toggle/verify sequence together on DVRs accepting one connection.
class Device {
    constructor(config) {
        if (!config?.ip) throw new Error('TiVo IP address required');
        this.config = { attempts: 1, timeout: 3000, ...config };
        this.pending = Promise.resolve();
    }

    run(operation) {
        const result = this.pending.then(operation);
        this.pending = result.catch(() => {});
        return result;
    }

    async status() {
        const replies = await send(this.config, []);
        if (!replies.length) return null;
        const current = replies.filter(r => r.channel).at(-1);
        if (!current) throw new Error('Unexpected TiVo status');
        return current;
    }

    power() {
        return this.run(async () => Boolean(await this.status()));
    }

    setPower(active) {
        return this.run(async () => {
            if (typeof active !== 'boolean') throw new TypeError('Expected boolean power state');
            if (Boolean(await this.status()) === active) return;
            await send(this.config, ['IRCODE STANDBY']);
            if (Boolean(await this.status()) !== active) throw new Error('Power change unconfirmed');
        });
    }

    channel() {
        return this.run(async () => (await this.status())?.channel ?? null);
    }

    tune(value) {
        return this.run(async () => {
            if (!['number', 'string'].includes(typeof value) || !/^\d{1,5}$/.test(value)) {
                throw new TypeError('Expected a numeric channel');
            }
            const last = (await send(this.config, ['SETCH ' + value])).at(-1);
            if (!last?.channel || Number(last.channel) !== Number(value)) {
                throw new Error('Channel change unconfirmed');
            }
        });
    }

    key(code) {
        return this.run(async () => {
            if (typeof code !== 'string' || !/^[A-Z0-9_]+$/.test(code)) throw new TypeError('Invalid key');
            const replies = await send(this.config, ['IRCODE ' + code]);
            if (replies.some(r => r.raw.startsWith('INVALID_KEY'))) throw new Error('Unsupported key');
        });
    }
}

module.exports = Device;
