'use strict';

const { ResponseType } = require('./constants');

function parse(raw) {
    const fields = raw.split(/ +/);
    const response = { raw };
    if (fields[0] === ResponseType.CH_STATUS && fields.length >= 3 && fields[1]) {
        response.channel = fields[1];
        response.channelStatusReason = fields[fields.length - 1];
        if (fields.length === 4) response.subChannel = fields[2];
    } else if (fields[0] === ResponseType.CH_FAILED) {
        response.reason = fields[1];
    }
    return response;
}

// Keep incomplete frames local to this socket, including during reconnects.
module.exports = function receive(socket, onResponse) {
    let pending = '';
    socket.setEncoding('utf8');
    socket.on('data', data => {
        const frames = (pending + data).split('\r');
        pending = frames.pop();
        for (const frame of frames) {
            const raw = frame.replace(/^\n/, '');
            if (raw.length > 65536) return socket.destroy(new Error('TiVo response too long'));
            if (raw) onResponse(parse(raw));
        }
        if (pending.length > 65536) socket.destroy(new Error('TiVo response too long'));
    });
};

module.exports.validCommand = function validCommand(command) {
    return typeof command === 'string' && command.trim().length > 0 && !/[\r\n]/.test(command);
};
