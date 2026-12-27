'use strict';

const net = require('node:net');
const receive = require('./protocol');

function batch(config, commands, complete) {
    const { ip, port = 31339, attempts = 5, timeout = 10000,
        retryDelay = 1000, commandDelay = 1000, responseWait = 1000 } = config || {};
    const queue = Array.isArray(commands) ? [...commands] : null;
    const responses = [];
    const errors = [];
    let timer;
    let socket;
    let finished = false;

    function finish(failed) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (socket) socket.destroy();
        complete(responses, failed ? [errors] : null);
    }

    function connect() {
        if (finished || (socket && !socket.destroyed)) return;
        clearTimeout(timer);
        let connected = false;
        let sentCount = 0;
        const client = new net.Socket();
        socket = client;
        receive(client, response => responses.push(response));

        function send(index) {
            if (client.destroyed) return;
            if (index === queue.length) {
                timer = setTimeout(() => finish(false), responseWait);
                return;
            }
            client.write(queue[index] + '\r', error => {
                if (!error && !client.destroyed) {
                    sentCount = index + 1;
                    timer = setTimeout(() => send(index + 1), commandDelay);
                }
            });
        }

        client.once('connect', () => {
            connected = true;
            send(0);
        });
        client.once('error', error => errors.push(error));
        client.once('close', hadError => {
            if (finished || client !== socket) return;
            clearTimeout(timer);
            // Once connected, retrying could repeat a standby toggle.
            if (!connected && errors.length < attempts && hadError) {
                timer = setTimeout(connect, retryDelay);
            } else {
                if (!hadError && sentCount < queue.length) {
                    errors.push(new Error('TiVo disconnected before command batch completed'));
                    return finish(true);
                }
                finish(hadError);
            }
        });
        try {
            client.setTimeout(timeout, () => {
                client.destroy(Object.assign(new Error('TiVo socket timeout'), { code: 'ETIMEDOUT' }));
            });
            client.connect(port, ip);
        } catch (error) {
            errors.push(error);
            finish(true);
        }
    }

    if (!queue || !queue.every(receive.validCommand)) {
        errors.push(new TypeError('Expected an array of single-line commands'));
        queueMicrotask(() => finish(true));
    } else {
        timer = setTimeout(connect, 0);
    }
    return { connect, disconnect: () => finish(false) };
}

module.exports = function sendCommands(config, commands, callback) {
    if (typeof callback === 'function') {
        const control = batch(config, commands, callback);
        if (new.target) Object.assign(this, control);
        return;
    }
    return new Promise((resolve, reject) => {
        batch(config, commands, (responses, errors) => {
            if (errors) reject(errors[0].at(-1));
            else resolve(responses);
        });
    });
};
