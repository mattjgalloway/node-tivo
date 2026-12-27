'use strict';

const net = require('node:net');
const { EventEmitter } = require('node:events');
const receive = require('./protocol');

class TiVoRemote extends EventEmitter {
    constructor(config) {
        super();
        this.config = { port: 31339, reconnect: 5000, ...config };
        this.timer = setTimeout(() => this.connect(), 0);
    }

    connect() {
        clearTimeout(this.timer);
        if (this.socket) return;
        this.stopped = false;
        const socket = new net.Socket();
        this.socket = socket;
        socket.on('connect', () => {
            this.connected = true;
            this.emit('connect');
        });
        socket.on('error', error => {
            this.connected = false;
            this.emit('error', error);
        });
        socket.on('close', () => {
            this.socket = null;
            this.connected = false;
            if (!this.stopped && this.config.reconnect > 0) {
                this.timer = setTimeout(() => this.connect(), this.config.reconnect);
            }
            this.emit('disconnect');
        });
        receive(socket, response => {
            if (response.channel) this.emit('channel', response.channel);
            else this.emit('error', 'Unhandled command! (' + response.raw + ')');
        });
        this.emit('connecting');
        if (this.stopped) return;
        try {
            socket.connect(this.config.port, this.config.ip);
        } catch (error) {
            this.stopped = true;
            socket.destroy(error);
        }
    }

    disconnect() {
        this.stopped = true;
        this.connected = false;
        clearTimeout(this.timer);
        if (this.socket) this.socket.destroy();
    }

    sendCommand(command, callback) {
        if (!this.connected || !receive.validCommand(command)) {
            if (callback) callback(false);
            return;
        }
        this.socket.write(command + '\r', error => {
            if (callback) callback(!error);
        });
    }
}

module.exports = TiVoRemote;
